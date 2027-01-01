"use client";

/**
 * Publier en lot sur SeLoger (MAV, 15/12/26). La liste reprend les contrôles
 * du bouton de la fiche — mandat qui autorise la publication en ligne,
 * statut 6 ou 7, annonce complète et conforme. MAV coche, puis lance : les
 * biens partent un par un (même envoi qu'un clic sur la fiche), la fenêtre dit
 * le sort de chacun. Un bien « sous offre » arrive décoché.
 *
 * MAV, 15/12 (nouvelle première photo, R2) : « tu mets à jour toutes les
 * annonces ». Les annonces déjà en ligne sont listées, cochées : les relancer
 * refait l'envoi sur le même identifiant SeLoger (pas de doublon), avec la
 * nouvelle photo et le texte du jour.
 */
import { useState } from "react";
import Link from "next/link";
import { Modale } from "@/components/modale";
import { biensPretsSeLoger, publierSeLogerEnLot, type BienPretSeLoger } from "@/lib/bo/portails-actions";

type Sort = { ok: boolean; message: string };

export function PublierSeLogerEnLot({ env, desactive }: { env: "sandbox" | "production"; desactive: boolean }) {
  const [ouvert, setOuvert] = useState(false);
  const [charge, setCharge] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [biens, setBiens] = useState<BienPretSeLoger[] | null>(null);
  const [coches, setCoches] = useState<Set<string>>(new Set());
  const [sorts, setSorts] = useState<Record<string, Sort | "en cours">>({});
  const [enCours, setEnCours] = useState(false);

  const ouvrir = async () => {
    setOuvert(true); setErr(null); setBiens(null); setSorts({}); setCharge(true);
    const r = await biensPretsSeLoger().catch((e) => ({ ok: false as const, message: e instanceof Error ? e.message : String(e) }));
    setCharge(false);
    if (!r.ok) { setErr(r.message); return; }
    setBiens(r.biens);
    setCoches(new Set(r.biens.filter((b) => (b.pret && !b.enLigne && b.statut.startsWith("6")) || b.enLigne).map((b) => b.id)));
  };

  const lancer = async () => {
    setEnCours(true);
    for (const id of [...coches]) {
      setSorts((s) => ({ ...s, [id]: "en cours" }));
      const r = await publierSeLogerEnLot(id).catch((e) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }));
      setSorts((s) => ({ ...s, [id]: { ok: r.ok, message: r.message } }));
      if (r.ok) setCoches((c) => { const n = new Set(c); n.delete(id); return n; });
    }
    setEnCours(false);
  };

  const prets = biens?.filter((b) => b.pret && !b.enLigne) ?? [];
  const deja = biens?.filter((b) => b.enLigne) ?? [];
  const pasPrets = biens?.filter((b) => !b.pret && !b.enLigne) ?? [];
  const nPub = prets.filter((b) => coches.has(b.id)).length, nMaj = deja.filter((b) => coches.has(b.id)).length;
  const libelle = [nPub ? `publier ${nPub} annonce${nPub > 1 ? "s" : ""}` : "", nMaj ? `mettre à jour ${nMaj}` : ""].filter(Boolean).join(" et ");
  const ou = env === "production" ? "en production — les annonces seront publiques" : "dans le bac à sable — rien de public";

  return (
    <>
      <button type="button" className="fchip" disabled={desactive} onClick={ouvrir}>Publier ou mettre à jour en lot…</button>
      {ouvert && (
        <Modale titre={<b>SeLoger : publier les biens prêts, mettre à jour les annonces en ligne</b>} onFermer={() => !enCours && setOuvert(false)} largeur={760} fermeDehors={false}
          pied={<>
            <span style={{ flex: 1 }} className="mhint">SeLoger {ou}.</span>
            <button type="button" className="fadd" disabled={enCours} onClick={() => setOuvert(false)}>Fermer</button>
            <button type="button" className="kgo" disabled={enCours || coches.size === 0} onClick={lancer}>
              {enCours ? "Envoi en cours…" : libelle ? libelle.charAt(0).toUpperCase() + libelle.slice(1) : "Rien de coché"}
            </button>
          </>}>
          {charge && <p className="mhint"><i className="asst-spin" aria-hidden /> Contrôle de chaque bien (mandat, informations, format SeLoger)…</p>}
          {err && <p className="qc-ko">{err}</p>}
          {biens && (
            <div className="sll">
              <p className="mhint">
                Mêmes contrôles que le bouton « Publier » d&apos;une fiche : statut 6 ou 7, mandat en cours qui autorise la publication en ligne,
                annonce complète et conforme. Un bien sous offre arrive décoché. Chaque bien part l&apos;un après l&apos;autre ; la case SeLoger
                de sa fiche est cochée au passage.
              </p>
              <h4>Prêts ({prets.length})</h4>
              {prets.length === 0 && <p className="mhint">Aucun bien prêt.</p>}
              {prets.map((b) => {
                const s = sorts[b.id];
                return (
                  <label key={b.id} className="sll-l">
                    <input type="checkbox" checked={coches.has(b.id)} disabled={enCours || (typeof s === "object" && s.ok)}
                      onChange={(e) => setCoches((c) => { const n = new Set(c); if (e.target.checked) n.add(b.id); else n.delete(b.id); return n; })} />
                    <span className="sll-v"><Link href={`/bien/${b.id}?ecran=diffusion`} target="_blank">{b.ville}{b.cp ? ` (${b.cp})` : ""}</Link></span>
                    <span className="sll-p">{b.prix.replace(" honoraires inclus", "")}</span>
                    <span className={`sll-s${b.statut.startsWith("7") ? " offre" : ""}`}>{b.statut.startsWith("7") ? "sous offre" : "en vente"}</span>
                    <span className="sll-r">{s === "en cours" ? <i className="asst-spin" aria-hidden /> : s ? <span className={s.ok ? "ok" : "ko"}>{s.ok ? "envoyée" : s.message}</span> : null}</span>
                  </label>
                );
              })}
              {deja.length > 0 && (<>
                <h4>Déjà en ligne ({deja.length})</h4>
                <p className="mhint">Cochées : elles repartent avec la nouvelle première photo et le texte du jour, sur la même annonce SeLoger.</p>
                {deja.map((b) => {
                  const s = sorts[b.id];
                  return (
                    <label key={b.id} className="sll-l">
                      <input type="checkbox" checked={coches.has(b.id)} disabled={enCours || (typeof s === "object" && s.ok)}
                        onChange={(e) => setCoches((c) => { const n = new Set(c); if (e.target.checked) n.add(b.id); else n.delete(b.id); return n; })} />
                      <span className="sll-v"><Link href={`/bien/${b.id}?ecran=diffusion`} target="_blank">{b.ville}{b.cp ? ` (${b.cp})` : ""}</Link></span>
                      <span className="sll-p">{b.prix.replace(" honoraires inclus", "")}</span>
                      <span className="sll-s">en ligne</span>
                      <span className="sll-r">{s === "en cours" ? <i className="asst-spin" aria-hidden /> : s ? <span className={s.ok ? "ok" : "ko"}>{s.ok ? "mise à jour" : s.message}</span> : null}</span>
                    </label>
                  );
                })}
              </>)}
              {pasPrets.length > 0 && (
                <details className="sll-non">
                  <summary>Pas prêts ({pasPrets.length}) — ce qui manque</summary>
                  {pasPrets.map((b) => (
                    <div key={b.id} className="sll-n">
                      <Link href={`/bien/${b.id}`} target="_blank">{b.ville}{b.cp ? ` (${b.cp})` : ""}</Link> — {b.prix.replace(" honoraires inclus", "")}
                      <span>{b.raisons.join(" · ")}</span>
                    </div>
                  ))}
                </details>
              )}
            </div>
          )}
        </Modale>
      )}
    </>
  );
}

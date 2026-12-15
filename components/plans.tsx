"use client";

/**
 * L'onglet Plans de la fiche (MAV, 11/12/26, cadrage « Locaux, copro et
 * plans ») : déposer des plans — images ou PDF, chaque page d'un PDF devient
 * un plan —, leur donner le titre qui s'imprimera au-dessus (« RDC »,
 * « 1er étage », « Appartement 3 — F3, 22 m² ») et l'ordre. Le dossier les
 * met sur une page « Plans », un ou deux par page selon leur format.
 *
 * Le dépôt et la suppression partent tout de suite, comme les photos. Les
 * titres et l'ordre se règlent puis s'enregistrent avec la barre, comme tout
 * formulaire du BO (saisie gardée en mémoire, CLAUDE.md §10 nonies).
 */
import { useMemo, useRef, useState, useTransition } from "react";
import type { BienData } from "@/lib/bubble/server";
import { deletePhoto, deposerPlan, enregistrerPlans, rafraichirFiche, tournerPlan, type MetaPlan } from "@/lib/bo/actions";
import { NIVEAUX, pagesDePlans, titreDuLot, titrePlan, type GenrePlan, type LotPourPlan } from "@/lib/bo/plans";
import { reduireImage } from "@/lib/reduire-image";
import { BarreEnregistrer } from "@/components/barre-enregistrer";
import { useQuestion } from "@/components/modale";

type Ligne = MetaPlan & { id: string };
const COTE_PLAN = 3000;

const ligneDe = (p: BienData["plans"][number]): Ligne => ({
  id: p.id, legende: p.legende ?? "", genre: p.genre, niveau: p.niveau ?? "", lotId: p.lotId ?? "",
});

export function PlansEcran({ b }: { b: BienData }) {
  const immeubleId = String(b.im._id);
  const base = useMemo(() => b.plans.map(ligneDe), [b.plans]);
  const [lignes, setLignes] = useState<Ligne[]>(base);
  const [cle, setCle] = useState(JSON.stringify(base));
  /* La fiche a changé (dépôt, suppression) : on repart d'elle, en gardant ce
     que l'agent avait retouché sur les plans encore là. */
  if (JSON.stringify(base) !== cle) {
    const avant = new Map(lignes.map((l) => [l.id, l]));
    setCle(JSON.stringify(base));
    setLignes(base.map((l) => avant.get(l.id) ?? l));
  }
  const [pending, start] = useTransition();
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { confirmer, question } = useQuestion();
  const input = useRef<HTMLInputElement>(null);
  const parId = new Map(b.plans.map((p) => [p.id, p]));
  const lots: LotPourPlan[] = b.lots.map((l) => ({ ...l, id: String(l._id) }));
  const modifie = JSON.stringify(lignes) !== JSON.stringify(base);

  /* Les plans du coffre : un PDF ou une image dont le nom parle de plan
     (ceux que le propriétaire envoie du site arrivent rangés « Plan »). */
  const coffre = b.documents.filter((d) => {
    const nom = `${d.name ?? ""} ${d.file_name ?? ""} ${d.site_categorie ?? ""}`;
    return /plan/i.test(nom) && /pdf|image/i.test(String(d.format ?? d.file_name ?? "")) && typeof d.path === "string";
  });

  const deposer = (fichiers: File[]) => {
    if (!fichiers.length) return;
    setErr(null);
    start(async () => {
      const rate: string[] = [];
      let rang = lignes.length;
      for (const f of fichiers) {
        let images: File[] = [];
        try {
          if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
            setEnvoi(`${f.name} : lecture du PDF…`);
            const { pagesPdfEnImages } = await import("@/lib/pdf-en-images");
            images = await pagesPdfEnImages(f, COTE_PLAN, (n, t) => setEnvoi(`${f.name} : page ${n} sur ${t}…`));
          } else images = [await reduireImage(f, COTE_PLAN)];
        } catch (e) {
          rate.push(`${f.name} — illisible (${e instanceof Error ? e.message : String(e)})`);
          continue;
        }
        for (let i = 0; i < images.length; i++) {
          setEnvoi(`Envoi de ${images[i].name}…`);
          const fd = new FormData();
          fd.set("file", images[i]);
          try {
            const r = await deposerPlan(immeubleId, fd, {}, rang++, true);
            if (!r.ok) rate.push(r.message);
          } catch (e) {
            rate.push(`${images[i].name} — ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      }
      await rafraichirFiche(immeubleId);
      setEnvoi(null);
      if (rate.length) setErr(`${rate.length} plan(s) refusé(s) :\n${rate.join("\n")}`);
      if (input.current) input.current.value = "";
    });
  };

  const depuisCoffre = (d: Record<string, unknown>) => start(async () => {
    setErr(null);
    setEnvoi(`${String(d.file_name ?? d.name)} : récupération au coffre…`);
    try {
      const r = await fetch(`/api/photo?s=${encodeURIComponent(String(d.path))}`);
      if (!r.ok) throw new Error(`coffre ${r.status}`);
      const blob = await r.blob();
      const nom = String(d.file_name ?? d.name ?? "plan");
      setEnvoi(null);
      deposer([new File([blob], nom, { type: blob.type || String(d.format ?? "") })]);
    } catch (e) {
      setEnvoi(null);
      setErr(`Le document du coffre n'a pas pu être lu : ${e instanceof Error ? e.message : String(e)}`);
    }
  });

  const maj = (id: string, patch: Partial<Ligne>) => setLignes((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  /* L'ordre (MAV, 15/12 : « quelque chose de plus gros pour changer
     l'ordre ») : de grosses flèches, et la ligne se glisse à sa place. */
  const deplacer = (de: number, vers: number) => setLignes((ls) => {
    if (de === vers || vers < 0 || vers >= ls.length) return ls;
    const n = [...ls];
    const [x] = n.splice(de, 1);
    n.splice(vers, 0, x);
    return n;
  });
  const bouger = (i: number, d: -1 | 1) => deplacer(i, i + d);
  const [glisse, setGlisse] = useState<number | null>(null);
  const [survol, setSurvol] = useState<number | null>(null);
  /* Tourner : l'image est tournée et redéposée tout de suite, comme un dépôt. */
  const [tourne, setTourne] = useState<string | null>(null);
  const tourner = (id: string, sens: 1 | -1) => {
    setErr(null);
    setTourne(id);
    start(async () => {
      const r = await tournerPlan(immeubleId, id, sens).catch((e) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }));
      if (!r.ok) setErr(`Le plan n'a pas pu être tourné : ${r.message ?? "erreur"}`);
      setTourne(null);
    });
  };
  /* Le titre vient du niveau ou du lot : pas de champ libre à remplir, sauf
     à vouloir en changer (MAV, 15/12 : « j'ai sélectionné RDC et il me
     propose quand même de rajouter du texte »). */
  const [titreLibre, setTitreLibre] = useState<Set<string>>(new Set());
  const supprimer = async (id: string) => {
    if (!(await confirmer("Supprimer ce plan ? Il sortira du dossier.", { oui: "Supprimer", danger: true }))) return;
    start(() => deletePhoto(immeubleId, id));
  };

  const pages = pagesDePlans(lignes.map((l) => ({ ...l, largeur: parId.get(l.id)?.largeur, hauteur: parId.get(l.id)?.hauteur })));

  return (
    <div className="pln">
      <div className="pln-depot">
        <button type="button" className="fadd" disabled={pending} onClick={() => input.current?.click()}>+ Ajouter des plans</button>
        <span className="pln-aide">Images ou PDF ; chaque page d&apos;un PDF devient un plan.</span>
        <input ref={input} type="file" accept="image/*,.heic,.heif,application/pdf,.pdf" multiple hidden
          onChange={(e) => deposer(Array.from(e.target.files ?? []))} />
      </div>
      {coffre.length > 0 && (
        <div className="pln-coffre">
          <span>Au coffre :</span>
          {coffre.map((d) => (
            <button key={String(d._id)} type="button" className="pln-doc" disabled={pending} onClick={() => depuisCoffre(d)}
              title="Ajouter ce document aux plans">
              {String(d.file_name ?? d.name)} ›
            </button>
          ))}
        </div>
      )}
      {envoi && <p className="pln-envoi"><i className="asst-spin" aria-hidden /> {envoi}</p>}
      {err && <p className="pln-err">{err}</p>}

      {lignes.length === 0 ? (
        <div className="pln-vide">Aucun plan. Le dossier n&apos;aura pas de page Plans tant qu&apos;il n&apos;y en a pas.</div>
      ) : (
        <>
          <p className="pln-aide">
            Dans le dossier : {pages.length} page{pages.length > 1 ? "s" : ""} « Plans » — un plan debout par page,
            deux plans couchés qui se suivent par page.
          </p>
          <div className="pln-liste">
            {lignes.map((l, i) => {
              const p = parId.get(l.id);
              const titre = titrePlan(l, lots);
              return (
                <div key={l.id} className={`pln-l${glisse === i ? " glisse" : ""}${survol === i && glisse !== null && glisse !== i ? " cible" : ""}`}
                  draggable onDragStart={(ev) => { setGlisse(i); ev.dataTransfer.effectAllowed = "move"; }}
                  onDragOver={(ev) => { if (glisse === null) return; ev.preventDefault(); setSurvol(i); }}
                  onDragLeave={() => setSurvol((v) => (v === i ? null : v))}
                  onDrop={(ev) => { ev.preventDefault(); if (glisse !== null) deplacer(glisse, i); setGlisse(null); setSurvol(null); }}
                  onDragEnd={() => { setGlisse(null); setSurvol(null); }}>
                  <div className="pln-ordre">
                    <span className="pln-poignee" title="Glisser pour changer l'ordre" aria-hidden>
                      <svg viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
                    </span>
                    <button type="button" className="pln-fl" disabled={i === 0} onClick={() => bouger(i, -1)} title="Monter d'un rang" aria-label="Monter">
                      <svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6" /></svg>
                    </button>
                    <b className="pln-rang">{i + 1}</b>
                    <button type="button" className="pln-fl" disabled={i === lignes.length - 1} onClick={() => bouger(i, 1)} title="Descendre d'un rang" aria-label="Descendre">
                      <svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></svg>
                    </button>
                  </div>
                  <div className="pln-vue">
                    <a className="pln-img" href={p?.urlPleine ?? p?.url} target="_blank" rel="noreferrer" title="Voir le plan en grand" draggable={false}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {p?.url ? <img src={p.url} alt={titre || "Plan"} loading="lazy" draggable={false} /> : null}
                      {tourne === l.id && <span className="pln-tourne"><i className="asst-spin" aria-hidden /></span>}
                    </a>
                    <div className="pln-rot">
                      <button type="button" className="pln-b" disabled={pending} onClick={() => tourner(l.id, -1)} title="Tourner d'un quart de tour vers la gauche (sens anti-horaire)" aria-label="Tourner à gauche">
                        <svg viewBox="0 0 24 24"><path d="M4 9a8 8 0 1 1 1.5 8" /><path d="M4 4v5h5" /></svg>
                      </button>
                      <button type="button" className="pln-b" disabled={pending} onClick={() => tourner(l.id, 1)} title="Tourner d'un quart de tour vers la droite (sens horaire)" aria-label="Tourner à droite">
                        <svg viewBox="0 0 24 24"><path d="M20 9a8 8 0 1 0-1.5 8" /><path d="M20 4v5h-5" /></svg>
                      </button>
                    </div>
                  </div>
                  <div className="pln-champs">
                    <div className="pln-ligne">
                      <select className="min" value={l.genre ?? ""} aria-label="Ce que montre le plan"
                        onChange={(e) => maj(l.id, { genre: (e.target.value || undefined) as GenrePlan | undefined })}>
                        <option value="">Ce que montre le plan…</option>
                        <option value="etage">Un étage</option>
                        <option value="lot">Un lot</option>
                        <option value="autre">Autre</option>
                      </select>
                      {l.genre === "etage" && (
                        <select className="min" value={l.niveau ?? ""} aria-label="Niveau" onChange={(e) => maj(l.id, { niveau: e.target.value })}>
                          <option value="">Niveau…</option>
                          {NIVEAUX.map((n) => <option key={n}>{n}</option>)}
                        </select>
                      )}
                      {l.genre === "lot" && (
                        <select className="min" value={l.lotId ?? ""} aria-label="Lot" onChange={(e) => maj(l.id, { lotId: e.target.value })}>
                          <option value="">Lot de l&apos;état locatif…</option>
                          {lots.map((x) => <option key={x.id} value={x.id}>{titreDuLot(x)}</option>)}
                        </select>
                      )}
                    </div>
                    {(() => {
                      const propose = titrePlan({ ...l, legende: "" }, lots);
                      const libre = !propose || !!(l.legende ?? "").trim() || titreLibre.has(l.id);
                      return libre ? (
                        <div className="pln-ligne">
                          <input className="min" value={l.legende ?? ""} maxLength={140} autoFocus={titreLibre.has(l.id) && !(l.legende ?? "")}
                            placeholder={propose || "Titre libre, ex. : Appartement 3 — F3, 22 m²"}
                            aria-label="Titre imprimé au-dessus du plan" onChange={(e) => maj(l.id, { legende: e.target.value })} />
                          {propose && (
                            <button type="button" className="pln-lien" onClick={() => { maj(l.id, { legende: "" }); setTitreLibre((s) => { const n = new Set(s); n.delete(l.id); return n; }); }}>
                              Reprendre « {propose} »
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="pln-titre">
                          <span>Titre imprimé : <b>{propose}</b></span>
                          <button type="button" className="pln-lien" onClick={() => setTitreLibre((s) => new Set(s).add(l.id))}>Changer le titre</button>
                        </div>
                      );
                    })()}
                    {!titre && <div className="pln-manque">Sans titre : il ne s&apos;imprimera pas de titre</div>}
                  </div>
                  <div className="pln-gestes">
                    <button type="button" className="xdel" disabled={pending} onClick={() => supprimer(l.id)} title="Supprimer le plan">✕</button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      <BarreEnregistrer modifie={modifie} pending={pending}
        onEnregistrer={() => start(async () => { await enregistrerPlans(immeubleId, lignes); })}
        onAnnuler={() => setLignes(base)}
        brouillon={{ fiche: immeubleId, ecran: "plans", etat: lignes, base, restaurer: setLignes }} />
      {question}
    </div>
  );
}

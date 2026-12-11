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
import { deletePhoto, deposerPlan, enregistrerPlans, rafraichirFiche, type MetaPlan } from "@/lib/bo/actions";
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
  const bouger = (i: number, d: -1 | 1) => setLignes((ls) => {
    const j = i + d;
    if (j < 0 || j >= ls.length) return ls;
    const n = [...ls];
    [n[i], n[j]] = [n[j], n[i]];
    return n;
  });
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
                <div key={l.id} className="pln-l">
                  <a className="pln-img" href={p?.urlPleine ?? p?.url} target="_blank" rel="noreferrer" title="Voir le plan en grand">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {p?.url ? <img src={p.url} alt={titre || "Plan"} loading="lazy" /> : null}
                  </a>
                  <div className="pln-champs">
                    <div className="pln-titre">{titre || <span className="pln-manque">Sans titre : il ne s&apos;imprimera pas de titre</span>}</div>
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
                    <input className="min" value={l.legende ?? ""} maxLength={140}
                      placeholder={titrePlan({ ...l, legende: "" }, lots) || "Titre libre, ex. : Appartement 3 — F3, 22 m²"}
                      aria-label="Titre imprimé au-dessus du plan" onChange={(e) => maj(l.id, { legende: e.target.value })} />
                  </div>
                  <div className="pln-gestes">
                    <button type="button" className="pln-b" disabled={i === 0} onClick={() => bouger(i, -1)} title="Monter">↑</button>
                    <button type="button" className="pln-b" disabled={i === lignes.length - 1} onClick={() => bouger(i, 1)} title="Descendre">↓</button>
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

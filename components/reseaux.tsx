"use client";

// Les réseaux sociaux sur la fiche d'un bien (fiche › Diffusion, sous les
// portails) : cocher un réseau, relire la publication, publier d'un clic.
//
// MAV, 01/12 puis 04/12 : la page Facebook, Instagram et la page LinkedIn de
// France Immeuble. Mêmes règles que les portails ; un réseau décoché au départ.
import { useCallback, useEffect, useState, useTransition } from "react";
import type { Reseau } from "@/lib/bo/reseaux";
import {
  apercuReseaux, cocherReseau, enregistrerTexteReseau, publierSurReseau, retirerDeReseau,
} from "@/lib/bo/reseaux-actions";
import type { PreparationReseaux, ResultatReseau } from "@/lib/bo/reseaux-serveur";
import { useQuestion } from "@/components/modale";

const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "");

export function PanneauReseaux({ immeubleId }: { immeubleId: string }) {
  const [prep, setPrep] = useState<PreparationReseaux | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<Reseau>("facebook");
  const [saisies, setSaisies] = useState<Partial<Record<Reseau, string>>>({});
  const [retour, setRetour] = useState<ResultatReseau | null>(null);
  const [pending, start] = useTransition();
  const { confirmer, saisir, question } = useQuestion();

  const relire = useCallback(async () => {
    const r = await apercuReseaux(immeubleId).catch(() => ({ ok: false as const, message: "Le BO n'a pas répondu." }));
    if (!r.ok) { setErreur(r.message); return; }
    setPrep(r.prep);
    setSaisies(Object.fromEntries(r.prep.reseaux.map((x) => [x.reseau, x.texte ?? x.auto.texte])));
  }, [immeubleId]);
  useEffect(() => { void relire(); }, [relire]);

  if (erreur) return <div className="dif-bloc ko"><b>Réseaux sociaux</b> {erreur}</div>;
  if (!prep) return <div className="fempty">Préparation des publications pour les réseaux sociaux…</div>;

  const r = prep.reseaux.find((x) => x.reseau === onglet) ?? prep.reseaux[0];
  const texte = saisies[r.reseau] ?? r.auto.texte;
  const enregistre = (r.texte ?? r.auto.texte) === texte;
  const pret = r.coche && prep.droit.ok && !prep.blocages.length && !r.auto.manques.length && !r.manquePhotos && r.branchement.pret && !r.publie;

  const cocher = (reseau: Reseau, coche: boolean) => start(async () => { await cocherReseau(immeubleId, reseau, coche); await relire(); });
  const enregistrer = (t: string) => start(async () => {
    const x = await enregistrerTexteReseau(immeubleId, r.reseau, t === r.auto.texte ? "" : t);
    setRetour(x.ok ? { ok: true, message: "Texte enregistré." } : { ok: false, message: x.message });
    await relire();
  });
  /* La question se pose AVANT la transition (voir components/modale.tsx). */
  const publier = async () => {
    const oui = await confirmer(
      `Publier ce bien sur ${r.nom} ? Le texte et les ${r.photos} photo${r.photos > 1 ? "s" : ""} affichés partent tels quels, sur la page de France Immeuble.`,
      { titre: `Publier sur ${r.nom}`, oui: "Publier" },
    );
    if (!oui) return;
    start(async () => { setRetour(await publierSurReseau(immeubleId, r.reseau)); await relire(); });
  };
  const retirer = async () => {
    const motif = await saisir(`Pourquoi retirer la publication de ${r.nom} ?`, { titre: "Retirer la publication", oui: "Retirer", obligatoire: true, placeholder: "Vendu, mandat terminé…" });
    if (motif === null) return;
    start(async () => { setRetour(await retirerDeReseau(immeubleId, r.reseau, motif)); await relire(); });
  };

  return (
    <div className="ptl">
      <div className="dif-tete">
        <div className="t">
          <b>Réseaux sociaux</b>
          <span>La page Facebook, Instagram et la page LinkedIn de France Immeuble : un texte court, les chiffres, l&apos;agent à appeler</span>
        </div>
      </div>

      <div className="dif-dest">
        {prep.reseaux.map((x) => (
          <div key={x.reseau} className={`dif-dest-c${x.coche ? "" : " off"}`}>
            <label className="h">
              <input type="checkbox" checked={x.coche} disabled={pending} onChange={(e) => cocher(x.reseau, e.target.checked)} />
              <span className="t">{x.nom}<small>{x.branchement.pret ? (x.branchement.compte?.pageNom ?? x.branchement.compte?.instagramNom ?? x.branchement.compte?.organisationNom ?? "Connecté") : "Non connecté"}</small></span>
              <span className={`dif-pastille ${x.publie ? "online" : "hors"}`}>{x.publie ? "Publié" : "Non publié"}</span>
            </label>
            <div className="n">
              {x.publie
                ? <>Publié le {date(x.publie.le)}{x.publie.par ? ` par ${x.publie.par}` : ""}. {x.publie.url && <a href={x.publie.url} target="_blank" rel="noreferrer">Voir la publication</a>}</>
                : !x.branchement.pret ? x.branchement.manque
                  : !x.coche ? `Case décochée : rien ne part sur ${x.nom}.` : prep.droit.motif ?? "Prêt à publier."}
              {x.publie && !prep.droit.ok && <> <b>Le bien n&apos;est plus en vente en ligne</b> : retirez la publication si elle ne doit plus se voir.</>}
            </div>
          </div>
        ))}
      </div>

      <div className="ptl-onglets" role="tablist">
        {prep.reseaux.map((x) => (
          <button key={x.reseau} type="button" role="tab" aria-selected={x.reseau === r.reseau}
            className={x.reseau === r.reseau ? "on" : undefined} onClick={() => { setOnglet(x.reseau); setRetour(null); }}>
            {x.nom}{x.texte ? " · retouché" : ""}
          </button>
        ))}
      </div>

      <div className="ptl-corps">
        <div className="ptl-texte">
          <label className="ptl-l" htmlFor={`rs-texte-${r.reseau}`}>Texte <i>{texte.length} / {r.texteMax}</i></label>
          <textarea id={`rs-texte-${r.reseau}`} className="ptl-zone" value={texte} rows={18} maxLength={r.texteMax}
            onChange={(e) => setSaisies((s) => ({ ...s, [r.reseau]: e.target.value }))} />
          <div className="ptl-gestes">
            <button type="button" className="savebar-go" disabled={pending || enregistre} onClick={() => enregistrer(texte)}>
              {pending ? "Enregistrement…" : "Enregistrer ce texte"}
            </button>
            {texte !== r.auto.texte && (
              <button type="button" className="fadd" disabled={pending}
                onClick={() => { setSaisies((s) => ({ ...s, [r.reseau]: r.auto.texte })); if (r.texte) enregistrer(r.auto.texte); }}>
                Revenir au texte automatique
              </button>
            )}
          </div>
          <p className="ptl-note">
            {r.reseau === "instagram"
              ? "Instagram ne rend pas les liens cliquables : la publication renvoie vers l'agent, pas vers le site."
              : prep.lien ? "Le lien mène à la page du bien sur le site France Immeuble." : "Le bien n'est pas en ligne sur le site France Immeuble : la publication n'a pas de lien."}
            {" "}Les mentions obligatoires d&apos;une publicité d&apos;agence (honoraires, DPE, Géorisques, mandat) restent en bas du texte.
          </p>
        </div>

        <div className="ptl-cote">
          <div className="ptl-l">Première photo</div>
          {prep.premierePhoto ? (
            /* eslint-disable-next-line @next/next/no-img-element -- image fabriquée à la demande, hors du redimensionneur */
            <img className="ptl-photo" src={`/api/photo-portail?im=${encodeURIComponent(immeubleId)}`} alt="Première photo, avec le rendement" />
          ) : <div className="ptl-vide">Aucune photo retenue pour la diffusion.</div>}
          <p className="ptl-note">{r.photos} photo{r.photos > 1 ? "s" : ""} partiront, la première avec son étiquette de rendement, comme sur les portails.</p>
          {(r.auto.manques.length > 0 || r.manquePhotos) && (
            <div className="dif-bloc ko">
              <b>À régler avant de publier</b>
              <ul>{[...r.auto.manques, ...(r.manquePhotos ? [r.manquePhotos] : [])].map((m) => <li key={m}>{m}</li>)}</ul>
            </div>
          )}
          {prep.blocages.length > 0 && (
            <div className="dif-bloc ko">
              <b>Le bien n&apos;est pas publiable</b>
              <ul>{prep.blocages.map((x) => <li key={x.cle}>{x.label}{x.ou ? <i> — {x.ou}</i> : null}</li>)}</ul>
            </div>
          )}
          {!prep.droit.ok && <div className="dif-bloc att"><b>Pas encore en ligne</b>{prep.droit.motif}</div>}
        </div>
      </div>

      <div className="ptl-gestes">
        <button type="button" className="savebar-go" disabled={pending || !pret || !enregistre} onClick={publier}>
          {pending ? "En cours…" : `Publier sur ${r.nom}`}
        </button>
        {r.publie && <button type="button" className="fadd" disabled={pending} onClick={retirer}>Retirer la publication</button>}
        {!r.coche && <span className="ptl-msg">Cochez {r.nom} pour ce bien avant de publier.</span>}
        {r.coche && !enregistre && <span className="ptl-msg">Enregistrez d&apos;abord le texte.</span>}
      </div>
      {retour && (
        <div className={`dif-bloc ${retour.ok ? "ok" : "att"}`}>
          <b>{retour.ok ? "Fait" : "Rien n'est parti"}</b>
          {retour.message}{retour.url && <> <a href={retour.url} target="_blank" rel="noreferrer">Voir</a></>}
          {retour.details && retour.details.length > 0 && <ul>{retour.details.slice(0, 8).map((d) => <li key={d}>{d}</li>)}</ul>}
        </div>
      )}
      {question}
    </div>
  );
}

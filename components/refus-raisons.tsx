"use client";

/* La fenêtre « Refuser » commune (MAV, 30–31/12/26) : des boutons de
 * raisons, dont « Autre », une précision facultative sur chacune — texte
 * prérempli d'un clic ou ses mots — et, sur « Prix / rendement », l'e-mail
 * « à combien vous positionneriez-vous ? », coché au départ, visible avant
 * de partir. Fiche du bien, carte de proposition, fiche contact et cloche
 * l'ouvrent toutes. */

import { useEffect, useState, useTransition } from "react";
import { Modale } from "@/components/modale";
import { RAISONS, raisonDuTexte, type CleRaison, type RaisonSaisie } from "@/lib/bo/raisons-refus";
import { apercuDemandePrix, corrigerRaisons, refuserAvecRaisons, type ResultatRefus } from "@/lib/bo/refus-actions";

/* Les fermetures administratives de l'ancien menu : elles ne comptent ni comme
   refus ni dans les raisons (motifAdministratif du rapport les écarte). */
const ADMINISTRATIFS = ["Doublon — dossier déjà envoyé", "Mise à jour du dossier — nouvel envoi", "Ancienne commercialisation"];

export function FenetreRefus({
  propositionId, immeubleId, contactId, reponseId, nom, texteRecu, onFermer, onFini, avecCorriger, corriger,
}: {
  propositionId: string;
  immeubleId: string;
  contactId?: string;
  /** Depuis la cloche : sa réponse, pour écrire dans son fil et la traiter. */
  reponseId?: string;
  nom?: string;
  /** Ce qu'il a écrit : la raison qu'il suggère est proposée d'office (mots-clés, sans IA). */
  texteRecu?: string;
  onFermer: () => void;
  /** Après le refus : le résultat (e-mail parti ou non) et, si demandé, l'ouverture de sa recherche. */
  onFini: (r: ResultatRefus & { corriger?: boolean }) => void;
  /** Le bouton « Refuser et corriger la recherche » (retour #402). */
  avecCorriger?: boolean;
  /** Corriger les raisons d'un refus déjà fait (onglet Retours) : pas d'e-mail, pas de fermeture administrative. */
  corriger?: RaisonSaisie[];
}) {
  const proposee = raisonDuTexte(texteRecu);
  const [on, setOn] = useState<CleRaison[]>(corriger ? corriger.map((r) => r.cle) : proposee && proposee !== "autre" ? [proposee] : []);
  const [textes, setTextes] = useState<Partial<Record<CleRaison, string>>>(
    corriger ? Object.fromEntries(corriger.filter((r) => r.texte).map((r) => [r.cle, r.texte])) : {},
  );
  const [demander, setDemander] = useState(true);
  const [apercu, setApercu] = useState<{ a: string; objet: string; corps: string } | { erreur: string } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  /* Le refus fait mais l'e-mail pas parti : la fenêtre le dit avant de se fermer. */
  const [fin, setFin] = useState<(ResultatRefus & { corriger?: boolean }) | null>(null);
  const [pending, start] = useTransition();
  const prix = on.includes("prix") && !corriger;

  useEffect(() => {
    if (!prix || apercu) return;
    let vivant = true;
    apercuDemandePrix(propositionId)
      .then((r) => { if (vivant) setApercu(r.ok ? { a: r.a, objet: r.objet, corps: r.corps } : { erreur: r.message }); })
      .catch(() => { if (vivant) setApercu({ erreur: "Aperçu indisponible." }); });
    return () => { vivant = false; };
  }, [prix, apercu, propositionId]);

  const basculer = (k: CleRaison) => setOn((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]));
  const peutEnvoyer = !!apercu && !("erreur" in apercu);

  const fermer = (motif: string) => start(async () => {
    setErreur(null);
    const r = await refuserAvecRaisons({ propositionId, immeubleId, contactId, reponseId, raisons: [], administratif: motif })
      .catch((e) => ({ ok: false as const, message: e instanceof Error ? e.message : String(e) }));
    if (!r.ok) { setErreur(r.message); return; }
    onFini(r);
  });

  const valider = (corriger: boolean) => start(async () => {
    setErreur(null);
    const raisons: RaisonSaisie[] = on.map((cle) => ({ cle, ...(textes[cle]?.trim() ? { texte: textes[cle]!.trim() } : {}) }));
    if (on.includes("autre") && !textes.autre?.trim()) { setErreur("Dites en quelques mots pourquoi (« Autre »)."); return; }
    if (corriger) {
      const c = await corrigerRaisons(propositionId, immeubleId, raisons).catch((e) => ({ ok: false as const, message: e instanceof Error ? e.message : String(e) }));
      if (!c.ok) { setErreur(c.message); return; }
      onFini({ ok: true });
      return;
    }
    const r = await refuserAvecRaisons({
      propositionId, immeubleId, contactId, reponseId, raisons,
      demanderPrix: prix && demander && peutEnvoyer,
    }).catch((e) => ({ ok: false as const, message: e instanceof Error ? e.message : String(e) }));
    if (!r.ok) { setErreur(r.message); return; }
    if (r.erreurMail) {
      setFin({ ...r, corriger });
      setErreur(`Refus enregistré. L'e-mail sur le prix n'est pas parti : ${r.erreurMail}`);
      return;
    }
    onFini({ ...r, corriger });
  });

  return (
    <Modale
      titre={`${corriger ? "Raisons du refus" : "Refuser"}${nom ? ` — ${nom}` : corriger ? "" : " la proposition"}`} onFermer={onFermer} largeur={640} fermeDehors={false}
      pied={fin ? (
        <><span style={{ flex: 1 }} /><button className="kgo" type="button" onClick={() => onFini(fin)}><span className="ch">›</span> Fermer</button></>
      ) : (
        <>
          <button className="fadd" type="button" onClick={onFermer}>Annuler</button>
          <span style={{ flex: 1 }} />
          {avecCorriger && (
            <button className="fadd" type="button" disabled={pending || !on.length}
              title="Enregistre le refus, puis ouvre la recherche de la personne pour la corriger"
              onClick={() => valider(true)}>Refuser et corriger la recherche</button>
          )}
          <button className="kgo" type="button" disabled={pending || !on.length} onClick={() => valider(false)}>
            <span className="ch">›</span> {pending ? "En cours…" : corriger ? "Enregistrer" : "Refuser"}
          </button>
        </>
      )}
    >
      <div className="rr">
        <div className="rr-aide">Pourquoi ? Une ou plusieurs raisons ; la précision est facultative.{proposee && proposee !== "autre" ? " La raison que suggère son message est déjà choisie." : ""}</div>
        <div className="rr-btns">
          {RAISONS.map((r) => (
            <button key={r.cle} type="button" className={`rr-b${on.includes(r.cle) ? " on" : ""}${r.famille === "acquereur" ? " acq" : ""}${r.cle === "autre" ? " autre" : ""}`}
              aria-pressed={on.includes(r.cle)} onClick={() => basculer(r.cle)}>
              {r.cle === "autre" ? "Autre…" : r.libelle}
            </button>
          ))}
        </div>
        {RAISONS.filter((r) => on.includes(r.cle)).map((r) => (
          <div key={r.cle} className="rr-det">
            <div className="rr-lb">{r.libelle}</div>
            {r.textes.length > 0 && (
              <div className="rr-pre">
                {r.textes.map((t) => (
                  <button key={t} type="button" className={textes[r.cle] === t ? "on" : ""}
                    onClick={() => setTextes((x) => ({ ...x, [r.cle]: x[r.cle] === t ? "" : t }))}>{t}</button>
                ))}
              </div>
            )}
            {r.cle !== "sans" && (
              <input className="min" value={textes[r.cle] ?? ""} placeholder={r.cle === "autre" ? "Dites-le en quelques mots" : "Précision facultative"}
                onChange={(e) => setTextes((x) => ({ ...x, [r.cle]: e.target.value }))} />
            )}
            {r.cle === "prix" && (
              <div className="rr-mail">
                <label className="rr-ck">
                  <input type="checkbox" checked={demander && peutEnvoyer} disabled={!peutEnvoyer} onChange={(e) => setDemander(e.target.checked)} />
                  <span>Lui demander à combien il se positionnerait — l&apos;e-mail part de votre boîte avec le refus{reponseId ? ", dans le fil de son message" : ""}</span>
                </label>
                {apercu === null && <div className="rr-ap muted">Préparation de l&apos;e-mail…</div>}
                {apercu && "erreur" in apercu && <div className="rr-ap muted">Pas d&apos;e-mail possible : {apercu.erreur}</div>}
                {apercu && !("erreur" in apercu) && demander && (
                  <div className="rr-ap"><b>À : {apercu.a} · Objet : {apercu.objet}</b>{"\n\n"}{apercu.corps}</div>
                )}
              </div>
            )}
          </div>
        ))}
        {erreur && <p className="rm-avert" role="alert">{erreur}</p>}
        {!fin && !corriger && (
          <div className="rr-adm">
            Ce n&apos;est pas un refus de l&apos;acquéreur ? Fermer sans raison :
            {ADMINISTRATIFS.map((m) => <button key={m} type="button" disabled={pending} onClick={() => fermer(m)}>{m}</button>)}
          </div>
        )}
      </div>
    </Modale>
  );
}

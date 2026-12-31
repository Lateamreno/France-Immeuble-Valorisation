"use client";

/* La cloche « Réponses » du menu de gauche (MAV, 12/11 : « il faut que la
 * cloche soit sur la sidebar de gauche afin qu'elle soit toujours apparente »).
 *
 * Elle compte les réponses des acquéreurs aux dossiers que la personne
 * connectée a envoyés — e-mail, SMS, carte RCS, compte du site — et ouvre leur
 * liste. Sur chaque réponse, des gestes : traiter, noter un retour, refuser,
 * appeler, voir la proposition ; le nom ouvre la fiche contact habituelle.
 * Une réponse reste là jusqu'au clic « Traité ». Le son vient de sons.tsx. */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { Modale, useQuestion } from "@/components/modale";
import { avecDossiers, type AutreDossier } from "@/lib/bo/remerciement";
import { VignetteContact } from "@/components/vignette-contact";
import { chargerMesReponses, compterMesReponses, envoyerRemerciement, noterEtTraiter, preparerRemerciement, traiterReponses, marquerInteresse } from "@/lib/bo/reponses-actions";
import { confirmerPrixIndicatif } from "@/lib/bo/refus-actions";
import { FenetreRefus } from "@/components/refus-raisons";
import type { Canal, Reponse } from "@/lib/bo/reponses";

export const CANAUX: Record<Canal, { court: string; ton: string }> = {
  email: { court: "E-mail", ton: "mail" },
  sms: { court: "SMS", ton: "sms" },
  rcs_interesse: { court: "Intéressé · RCS", ton: "oui" },
  rcs_dossier: { court: "Dossier téléchargé · RCS", ton: "rcs" },
  rcs_non: { court: "Pas intéressé · RCS", ton: "non" },
  rcs_visite: { court: "Demande de visite · RCS", ton: "visite" },
  site: { court: "Compte du site", ton: "site" },
};

/** « il y a 4 min », « hier 19:12 », « 08/11 ». */
export function ilYa(iso: string, maintenant = Date.now()): string {
  const d = new Date(iso);
  const s = Math.max(0, (maintenant - d.getTime()) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  const heure = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const jour = (x: Date) => x.toLocaleDateString("fr-FR");
  if (jour(d) === jour(new Date(maintenant))) return `aujourd'hui ${heure}`;
  if (jour(d) === jour(new Date(maintenant - 86_400_000))) return `hier ${heure}`;
  return `${d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })} ${heure}`;
}

const initiales = (nom?: string) =>
  (nom ?? "?").replace(/^(M\.|Mme|Monsieur|Madame)\s+/, "").split(/\s+/).filter(Boolean).slice(0, 2).map((m) => m[0]).join("").toUpperCase() || "?";

/** Une réponse et ses gestes : partagée par la cloche, la fiche du bien et le tableau de bord. */
export function LigneReponse({ r, onFait, compacte, sansBien }: {
  r: Reponse;
  /** Après un geste : relire la liste. */
  onFait: () => void;
  compacte?: boolean;
  /** Sur la fiche du bien, inutile de répéter le bien. */
  sansBien?: boolean;
}) {
  const { confirmer, saisir, question } = useQuestion();
  const [pending, start] = useTransition();
  const [ouvert, setOuvert] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  /* La fenêtre de réponse (MAV, 18/12) : ouverte par « Répondre », par
     « Traité » (avec « Traiter sans répondre ») ou juste après un refus. La
     ligne reste affichée tant qu'elle est ouverte ; la liste se recharge à sa
     fermeture. */
  const [voirAuto, setVoirAuto] = useState(false);
  const [interesse, setInteresse] = useState(false);
  const peutRemercier = !!(r.contact?.email || r.canal === "email");
  const c = CANAUX[r.canal];
  const avecTexte = r.texte && (r.canal === "email" || r.canal === "sms" || r.canal === "site");
  const prevenir = () => { window.dispatchEvent(new Event("bo:reponses")); onFait(); };
  const geste = (f: () => Promise<{ ok: boolean; message?: string } | void>) =>
    start(async () => {
      setErreur(null);
      const res = await f().catch((e) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }));
      if (res && !res.ok) { setErreur(res.message ?? "Échec."); return; }
      prevenir();
    });
  const lienBien = r.immeubleId ? `/bien/${r.immeubleId}?ecran=propositions` : undefined;
  return (
    <div className={`rep-l${r.traiteLe ? " traitee" : ""}${compacte ? " compacte" : ""}`}>
      <span className="rep-av" aria-hidden>{initiales(r.contact?.nom)}</span>
      <div className="rep-c">
        <div className="rep-1">
          {/* #620 : le nom ouvre la vignette contact habituelle du BO, sur place. */}
          {r.contactId && r.contact
            ? <span className="rep-nom"><VignetteContact v={{ id: r.contactId, ...r.contact }} immeuble={r.bien?.libelle} /></span>
            : <b className="rep-nom">{r.contact?.nom ?? "Contact"}</b>}
          <span className={`rep-canal ${c.ton}`}>{c.court}</span>
          <span className="rep-quand" title={new Date(r.recuLe).toLocaleString("fr-FR")}>{ilYa(r.recuLe)}</span>
        </div>
        {!sansBien && r.bien && (
          <div className="rep-bien">
            {lienBien ? <Link href={lienBien}>{r.bien.libelle}</Link> : r.bien.libelle}
            {r.bien.prix && <> · {r.bien.prix}</>}
            {r.statut && r.statut !== "Envoyée" && <> · <i>{r.statut}</i></>}
          </div>
        )}
        {avecTexte && (
          <button type="button" className={`rep-txt${ouvert ? " ouvert" : ""}`} onClick={() => setOuvert((v) => !v)}
            title={ouvert ? "Replier" : "Lire tout"}>
            « {r.texte} »
          </button>
        )}
        {/* MAV, 18/12 : l'e-mail parti d'office après un « intéressé », lisible comme une réponse. */}
        {r.autoMail?.envoyeLe && (
          <button type="button" className={`rep-auto${voirAuto ? " ouvert" : ""}`} onClick={() => setVoirAuto((v) => !v)}
            title={voirAuto ? "Replier" : "Lire l'e-mail envoyé"}>
            <b>E-mail envoyé {ilYa(r.autoMail.envoyeLe)}</b> à {r.autoMail.a} — {r.autoMail.objet}
            {voirAuto && <span className="rep-auto-t">{r.autoMail.texte}</span>}
          </button>
        )}
        {r.autoMail?.saute && <span className="rep-auto-n">Pas d&apos;e-mail envoyé d&apos;office : {r.autoMail.saute}.</span>}
        {/* MAV, 31/12 : le prix qu'il donne en réponse à « à combien ? », confirmé d'un clic. */}
        {r.prixIndicatif ? (
          <span className="prix-ind" title="Prix indicatif confirmé : il apparaît dans l'onglet Retours et le rapport au propriétaire">Prix indicatif : {r.prixIndicatif.toLocaleString("fr-FR")} €</span>
        ) : r.montant ? (
          <span className="prix-ind">
            Prix indicatif : {r.montant.toLocaleString("fr-FR")} € ?
            <button type="button" className="rep-b" disabled={pending}
              title="Le montant repéré dans sa réponse : confirmé, il va dans l'onglet Retours et le rapport au propriétaire"
              onClick={() => geste(() => confirmerPrixIndicatif(r.propositionId, r.montant!, r.id))}>Confirmer</button>
          </span>
        ) : null}
        {!r.traiteLe && (
          <div className="rep-gestes">
            {/* MAV, 18/12 : « si je clique sur traiter j'aimerais pouvoir répondre à l'e-mail ». */}
            <button type="button" className="rep-b ok" disabled={pending}
              onClick={() => (peutRemercier ? ouvrirReponse(r, "traiter") : geste(() => traiterReponses([r.id], r.immeubleId)))}>Traité</button>
            {/* #691 (MAV, 17/12) : répondre sans quitter la liste, dans une petite fenêtre. */}
            {peutRemercier && (
              <button type="button" className="rep-b" disabled={pending} onClick={() => ouvrirReponse(r, "repondre")}
                title="Un e-mail prérempli, dans le fil de son message, à relire avant l'envoi">Répondre</button>
            )}
            <button type="button" className="rep-b" disabled={pending} onClick={async () => {
              const t = await saisir(`Ce que ${r.contact?.nom ?? "l'acquéreur"} a répondu (la note va sur la proposition) :`, {
                titre: "Noter un retour", oui: "Noter et traiter", obligatoire: true, multiligne: true, placeholder: "Il veut visiter la semaine prochaine…",
              });
              if (t) geste(() => noterEtTraiter({ propositionId: r.propositionId, immeubleId: r.immeubleId, texte: t }));
            }}>Noter un retour</button>
            {/* MAV, 22/12 : un e-mail « je suis intéressé » ne se reconnaît pas d'office ;
                ce bouton le fait entrer dans la relance des intéressés. */}
            {(r.canal === "email" || r.canal === "site") && r.propositionId && r.statut === "Envoyée" && (
              interesse ? <span className="rep-b ok" title="Relancé tant qu'il n'a pas fait d'offre">Intéressé ✓</span> : (
                <button type="button" className="rep-b" disabled={pending}
                  title="Il se dit intéressé : relancé tant qu'il n'a pas fait d'offre (J+2, J+2, J+7, puis chaque lundi)"
                  onClick={() => start(async () => {
                    setErreur(null);
                    const res = await marquerInteresse(r.propositionId).catch((e) => ({ ok: false as const, message: e instanceof Error ? e.message : String(e) }));
                    if (!res.ok) setErreur(res.message); else setInteresse(true);
                  })}>Intéressé</button>
              )
            )}
            {r.contact?.tel && <a className="rep-b" href={`tel:${r.contact.tel.replace(/[^\d+]/g, "")}`}>Appeler {r.contact.tel}</a>}
            {lienBien && !sansBien && <Link className="rep-b" href={lienBien}>Voir la proposition</Link>}
            {r.immeubleId && r.statut === "Envoyée" && (
              /* MAV, 31/12 : la fenêtre à raisons ; elle vit dans la cloche du
                 menu, comme la fenêtre de réponse (18/12). */
              <button type="button" className="rep-b danger" disabled={pending} onClick={() => ouvrirReponse(r, "raisons")}>Refuser</button>
            )}
          </div>
        )}
        {erreur && <span className="rep-err" role="alert">{erreur}</span>}
      </div>
      {question}

    </div>
  );
}

type ModeReponse = "repondre" | "traiter" | "refus" | "raisons";
/* MAV, 18/12 : « j'ai cliqué sur refuser, ça fait une fenêtre qui a fini par
   disparaître avant que je fasse quoi que ce soit ». La fenêtre vivait dans la
   ligne de la réponse : une fois la réponse traitée, la liste se rechargeait,
   la ligne disparaissait et la fenêtre avec. Elle vit désormais dans la
   cloche du menu, montée sur toutes les pages, qui ne se recharge jamais. */
const EVT_REPONDRE = "bo:repondre";
function ouvrirReponse(r: Reponse, mode: ModeReponse) {
  window.dispatchEvent(new CustomEvent(EVT_REPONDRE, { detail: { r, mode } }));
}

function HoteReponse() {
  const [ouverte, setOuverte] = useState<{ r: Reponse; mode: ModeReponse } | null>(null);
  useEffect(() => {
    const ouvrir = (e: Event) => setOuverte((e as CustomEvent<{ r: Reponse; mode: ModeReponse }>).detail);
    window.addEventListener(EVT_REPONDRE, ouvrir);
    return () => window.removeEventListener(EVT_REPONDRE, ouvrir);
  }, []);
  if (!ouverte) return null;
  const prevenir = () => window.dispatchEvent(new Event("bo:reponses"));
  if (ouverte.mode === "raisons") {
    const r = ouverte.r;
    const peutRemercier = !!(r.contact?.email || r.canal === "email");
    return (
      <FenetreRefus key={r.id + "raisons"} propositionId={r.propositionId} immeubleId={r.immeubleId ?? ""} contactId={r.contactId}
        reponseId={r.id} nom={r.contact?.nom} texteRecu={r.texte}
        onFermer={() => setOuverte(null)}
        onFini={(res) => {
          /* L'e-mail « à combien » est parti : c'est déjà la réponse. Sinon,
             la fenêtre de réponse s'ouvre pour remercier (MAV, 18/12). */
          if (res.ok && !res.mail && peutRemercier) { setOuverte({ r, mode: "refus" }); return; }
          setOuverte(null); prevenir();
        }} />
    );
  }
  return (
    <FenetreRemerciement key={ouverte.r.id + ouverte.mode} r={ouverte.r} mode={ouverte.mode}
      onFermer={() => { const m = ouverte.mode; setOuverte(null); if (m === "refus") prevenir(); }}
      onFait={() => { setOuverte(null); prevenir(); }} />
  );
}

/** La petite fenêtre du remerciement (#691) : préremplie, retouchable, envoyée de la boîte de l'agent. */
function FenetreRemerciement({ r, mode, onFermer, onFait }: {
  r: Reponse; mode: "repondre" | "traiter" | "refus"; onFermer: () => void; onFait: () => void;
}) {
  const [m, setM] = useState<{ to: string; objet: string; corps: string; dansLeFil: boolean; autres: AutreDossier[]; cite: string } | null>(null);
  const [voirCite, setVoirCite] = useState(true);
  /* Les autres dossiers sans réponse (MAV, 18/12) : décocher ôte sa ligne du texte, même retouché. */
  const [coches, setCoches] = useState<Set<string>>(new Set());
  const basculer = (id: string) => {
    if (!m) return;
    const n = new Set(coches);
    if (n.has(id)) n.delete(id); else n.add(id);
    setCoches(n);
    setM({ ...m, corps: avecDossiers(m.corps, m.autres.filter((a) => n.has(a.immeubleId)), m.autres) });
  };
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    let vivant = true;
    preparerRemerciement(r.id)
      .then((x) => {
        if (!vivant) return;
        if (x.ok) { setM(x); setCoches(new Set(x.autres.map((a) => a.immeubleId))); } else setErreur(x.message);
      })
      .catch((e) => { if (vivant) setErreur(e instanceof Error ? e.message : String(e)); });
    return () => { vivant = false; };
  }, [r.id]);
  return (
    <Modale titre={`${mode === "refus" ? "Refusé — répondre à" : "Répondre à"} ${r.contact?.nom ?? "l'acquéreur"}`} onFermer={onFermer} largeur={820} fermeDehors={false}
      pied={(
        <>
          <button type="button" className="fbtn" onClick={onFermer}>{mode === "refus" ? "Fermer sans répondre" : "Annuler"}</button>
          {mode === "traiter" && (
            <button type="button" className="fbtn" disabled={pending}
              onClick={() => start(async () => { await traiterReponses([r.id], r.immeubleId); onFait(); })}>Traiter sans répondre</button>
          )}
          <button type="button" className="kgo" disabled={pending || !m || !m.corps.trim()}
            onClick={() => start(async () => {
              setErreur(null);
              const res = await envoyerRemerciement(r.id, { objet: m!.objet, corps: m!.corps });
              if (!res.ok) { setErreur(res.message); return; }
              onFait();
            })}>
            <span className="ch">›</span> {pending ? "Envoi…" : "Envoyer et traiter"}
          </button>
        </>
      )}>
      {!m && !erreur && <p className="rep-merci-n">Préparation du message…</p>}
      {m && (
        <div className="rep-merci">
          <div className="rep-merci-a">À : <b>{m.to}</b>{m.dansLeFil && <i> · en réponse à son e-mail</i>}</div>
          <input className="mi" value={m.objet} onChange={(e) => setM({ ...m, objet: e.target.value })} aria-label="Objet" />
          {m.autres.length > 0 && (
            <fieldset className="rep-merci-autres">
              <legend>Lui demander son avis sur {m.autres.length > 1 ? `ses ${m.autres.length} autres dossiers sans réponse` : "son autre dossier sans réponse"}</legend>
              {m.autres.map((a) => (
                <label key={a.immeubleId}>
                  <input type="checkbox" checked={coches.has(a.immeubleId)} onChange={() => basculer(a.immeubleId)} />
                  <span>{a.resume}{!a.lien && <i> · sans lien transfer.it</i>}</span>
                </label>
              ))}
            </fieldset>
          )}
          <textarea className="mi" rows={m.autres.length ? 16 : 11} value={m.corps} onChange={(e) => setM({ ...m, corps: e.target.value })} aria-label="Message" />
          {/* MAV, 18/12 : « comme si je répondais à son e-mail » — son message part cité dessous. */}
          {m.cite && (
            <div className="rep-merci-cite">
              <button type="button" onClick={() => setVoirCite((v) => !v)}>{voirCite ? "▾" : "▸"} Son message, cité sous votre réponse</button>
              {voirCite && <pre>{m.cite}</pre>}
            </div>
          )}
          <p className="rep-merci-n">Part de votre boîte e-mail, noté au suivi du contact ; la réponse passe en « Traité » et son e-mail reçu en « lu ».</p>
        </div>
      )}
      {erreur && <p className="rep-err" role="alert">{erreur}</p>}
    </Modale>
  );
}

const CLOCHE = <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />;

/** L'entrée du menu et son panneau. */
export function Cloche() {
  const router = useRouter();
  const params = useSearchParams();
  /* Le lien du récapitulatif par e-mail (« ?reponses=1 ») ouvre le panneau. */
  const [ouvert, setOuvert] = useState(() => params.get("reponses") === "1");
  const [total, setTotal] = useState(0);
  const [quoi, setQuoi] = useState<"a_traiter" | "toutes">("a_traiter");
  const [liste, setListe] = useState<Reponse[] | null>(null);
  const [pending, start] = useTransition();
  const panneau = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);

  const compter = useCallback(() => { compterMesReponses().then(setTotal).catch(() => undefined); }, []);
  /* Retour #621 : le bloc du tableau de bord, calculé au chargement de la
     page, restait sur l'ancien compte quand la cloche avait déjà vu passer une
     réponse (2 à gauche, 1 à droite). Chaque changement du compte le prévient. */
  const vu = useRef<number | null>(null);
  useEffect(() => {
    if (vu.current !== null && vu.current !== total) window.dispatchEvent(new Event("bo:reponses-compte"));
    vu.current = total;
  }, [total]);
  const charger = useCallback((q: "a_traiter" | "toutes") => {
    chargerMesReponses(q).then((r) => { setListe(r.reponses); setTotal(r.total); }).catch(() => setListe([]));
  }, []);

  /* Le compte : au chargement, à chaque son de réponse, au retour sur l'onglet, et toutes les deux minutes. */
  useEffect(() => {
    compter();
    const relire = () => { compter(); if (ouvert) charger(quoi); };
    window.addEventListener("bo:reponses", relire);
    window.addEventListener("focus", compter);
    const t = setInterval(compter, 120_000);
    return () => { window.removeEventListener("bo:reponses", relire); window.removeEventListener("focus", compter); clearInterval(t); };
  }, [compter, charger, ouvert, quoi]);

  useEffect(() => { if (ouvert) charger(quoi); }, [ouvert, quoi, charger]);

  /* Échap, ou un clic hors du panneau (hors d'une fenêtre de saisie), le ferme. */
  useEffect(() => {
    if (!ouvert) return;
    const touche = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".modal-ov")) setOuvert(false); };
    const clic = (e: MouseEvent) => {
      const cible = e.target as Node;
      if (panneau.current?.contains(cible) || bouton.current?.contains(cible)) return;
      if ((cible as Element).closest?.(".modal-ov")) return;
      setOuvert(false);
    };
    window.addEventListener("keydown", touche);
    window.addEventListener("mousedown", clic);
    return () => { window.removeEventListener("keydown", touche); window.removeEventListener("mousedown", clic); };
  }, [ouvert]);

  /* Le panneau vit hors du menu (portail) : sinon il hérite des styles des
     liens du menu et de sa pile d'affichage. Rien côté serveur. */
  const monte = useSyncExternalStore(() => () => undefined, () => true, () => false);
  const aTraiter = (liste ?? []).filter((r) => !r.traiteLe);
  return (
    <>
      <button ref={bouton} type="button" className={`rail-cloche${ouvert ? " sel" : ""}${total > 0 ? " actif" : ""}`}
        aria-expanded={ouvert} aria-haspopup="dialog" onClick={() => setOuvert((v) => !v)}
        title={total > 0 ? `${total} réponse${total > 1 ? "s" : ""} d'acquéreur à traiter` : "Réponses des acquéreurs"}>
        <span className="sic"><svg viewBox="0 0 24 24">{CLOCHE}</svg></span>
        Réponses
        {total > 0 && <span className="rail-badge">{total > 99 ? "99+" : total}</span>}
      </button>
      <HoteReponse />
      {ouvert && monte && createPortal(
        <div ref={panneau} className="rep-panneau" role="dialog" aria-label="Réponses des acquéreurs">
          <div className="rep-h">
            <b>Réponses aux envois de dossier</b>
            {quoi === "a_traiter" && aTraiter.length > 1 && (
              <button type="button" className="rep-lien" disabled={pending}
                onClick={() => start(async () => { await traiterReponses(aTraiter.map((r) => r.id)); charger(quoi); window.dispatchEvent(new Event("bo:reponses")); router.refresh(); })}>
                Tout marquer traité
              </button>
            )}
            <button type="button" className="rep-x" aria-label="Fermer" onClick={() => setOuvert(false)}>×</button>
          </div>
          <div className="rep-onglets" role="tablist">
            <button type="button" role="tab" aria-selected={quoi === "a_traiter"} className={quoi === "a_traiter" ? "on" : undefined} onClick={() => setQuoi("a_traiter")}>
              À traiter{total > 0 && <span>{total}</span>}
            </button>
            <button type="button" role="tab" aria-selected={quoi === "toutes"} className={quoi === "toutes" ? "on" : undefined} onClick={() => setQuoi("toutes")}>
              Toutes (30 jours)
            </button>
          </div>
          <div className="rep-liste">
            {liste === null && <div className="rep-vide">Lecture…</div>}
            {liste && liste.length === 0 && (
              <div className="rep-vide">{quoi === "a_traiter" ? "Aucune réponse à traiter. Les réponses aux dossiers que vous envoyez arrivent ici, avec un son." : "Aucune réponse depuis trente jours."}</div>
            )}
            {liste?.map((r) => <LigneReponse key={r.id} r={r} onFait={() => { charger(quoi); router.refresh(); }} />)}
          </div>
          <p className="rep-pied">Vous recevez aussi un récapitulatif par e-mail à 8 h et à 14 h.</p>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Sur la fiche du bien, à côté de « Propositions » : les réponses encore à traiter (MAV, 12/11). */
export function PastilleReponsesBien({ immeubleId }: { immeubleId: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let vivant = true;
    const relire = () => {
      import("@/lib/bo/reponses-actions")
        .then((m) => m.chargerReponsesDuBien(immeubleId))
        .then((r) => { if (vivant) setN(r.length); })
        .catch(() => undefined);
    };
    relire();
    window.addEventListener("bo:reponses", relire);
    return () => { vivant = false; window.removeEventListener("bo:reponses", relire); };
  }, [immeubleId]);
  if (n === 0) return null;
  return <span className="rep-pastille" title={`${n} réponse${n > 1 ? "s" : ""} d'acquéreur à traiter`}>{n}</span>;
}

/** Le bloc replié ou ouvert, mémorisé sur le poste (#619 : « repliable pour pas qu'il prenne toute la place »). */
const CLE_BLOC = "fi_reponses_bloc";
const abonnesBloc = new Set<() => void>();
const lireBlocOuvert = () => { try { return localStorage.getItem(CLE_BLOC) === "ouvert"; } catch { return false; } };
function poserBlocOuvert(v: boolean) {
  try { localStorage.setItem(CLE_BLOC, v ? "ouvert" : "replie"); } catch { /* navigation privée */ }
  abonnesBloc.forEach((f) => f());
}

/** Le bloc « Réponses à traiter » du tableau de bord (MAV, 12/11). Replié par défaut. */
export function BlocReponses({ reponses, total, qui }: { reponses: Reponse[]; total: number; qui?: string }) {
  const router = useRouter();
  /* Retour #621 : le bloc suit la cloche — il se relit quand une réponse
     arrive ou est traitée ailleurs. Pas à chaque retour sur l'onglet : la
     cloche recompte alors, et ne prévient que si le compte a bougé. */
  useEffect(() => {
    let attente: ReturnType<typeof setTimeout> | undefined;
    const relire = () => { clearTimeout(attente); attente = setTimeout(() => router.refresh(), 400); };
    window.addEventListener("bo:reponses", relire);
    window.addEventListener("bo:reponses-compte", relire);
    return () => {
      clearTimeout(attente);
      window.removeEventListener("bo:reponses", relire);
      window.removeEventListener("bo:reponses-compte", relire);
    };
  }, [router]);
  const ouvert = useSyncExternalStore((f) => { abonnesBloc.add(f); return () => { abonnesBloc.delete(f); }; }, lireBlocOuvert, () => false);
  if (total === 0) return null;
  const n = (f: (r: Reponse) => boolean) => reponses.filter(f).length;
  const compteurs = ([
    ["Demandes de visite", n((r) => r.canal === "rcs_visite")],
    ["Intéressés", n((r) => r.canal === "rcs_interesse")],
    ["E-mails", n((r) => r.canal === "email")],
    ["SMS", n((r) => r.canal === "sms")],
    ["Compte du site", n((r) => r.canal === "site")],
    ["Pas intéressés", n((r) => r.canal === "rcs_non")],
  ] as [string, number][]).filter(([, v]) => v > 0);
  return (
    <section className={`rep-bloc${ouvert ? "" : " replie"}`} aria-label="Réponses à traiter">
      <button type="button" className="rep-bloc-h" aria-expanded={ouvert} onClick={() => poserBlocOuvert(!ouvert)}
        title={ouvert ? "Replier" : "Déplier"}>
        <svg className="rep-chev" viewBox="0 0 24 24" aria-hidden><path d="m9 6 6 6-6 6" /></svg>
        <b>Réponses à traiter{qui ? ` · ${qui}` : ""}</b>
        <span className="rail-badge">{total}</span>
        <span className="rep-bloc-c">{compteurs.map(([l, v]) => <span key={l}><b>{v}</b> {l}</span>)}</span>
      </button>
      {ouvert && (
        <>
          <div className="rep-bloc-l">
            {reponses.slice(0, 6).map((r) => <LigneReponse key={r.id} r={r} compacte onFait={() => router.refresh()} />)}
          </div>
          {total > 6 && <p className="rep-pied">Et {total - 6} autre{total - 6 > 1 ? "s" : ""} : la cloche « Réponses » du menu les montre toutes.</p>}
        </>
      )}
    </section>
  );
}

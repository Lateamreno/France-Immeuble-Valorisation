"use client";

/* Fenêtre « Nouveau message » (retour #108).
 *
 * Un envoi unitaire. On peut partir d'un message type, et à la fin enregistrer
 * ce qu'on vient d'écrire comme nouveau message type — c'est le moment où on
 * sait que le texte est bon.
 */

import { useState, useTransition } from "react";
import type { Brouillon, MessageType } from "@/lib/mails/serveur";
import { ZoneRedaction } from "@/components/mails/editeur";
import {
  creerBrouillon, creerMessageType, envoyerUnMessage, majBrouillon,
} from "@/lib/bo/mails-actions";
import { repondre } from "@/lib/bo/boite-actions";
import { ChampDestinataires } from "@/components/mails/destinataires";
import { PiecesJointes, type PieceDeposee } from "@/components/pieces-jointes";
import { contactParEmail, type ContactTrouve } from "@/lib/bo/actions";
import { champParCle, fusionner, type Valeurs } from "@/lib/mails/fusion";

/** Aperçu : on ne connaît pas encore le destinataire réel dans une fenêtre
 *  d'envoi unitaire, on montre donc l'exemple de chaque champ. */
const APERCU_UNITAIRE = {
  civilite: "Monsieur", prenom: "Nicolas", nom: "LANSKI",
  nom_complet: "M. Nicolas LANSKI", politesse: "Bonjour Monsieur LANSKI",
  societe: "SCI LLA",
};

/**
 * Le message auquel on répond.
 *
 * Sans lui, une réponse repart comme un message neuf : le fil se casse chez le
 * destinataire, le chevron « répondu » ne s'allume pas dans la boîte, et le
 * jeton de rattachement ne revient pas. On le transporte donc jusqu'à l'envoi.
 */
export type Reponse = {
  role: "reception" | "envoyes" | "brouillons" | "indesirables" | "corbeille";
  uid: number;
  messageId?: string;
  references: string[];
};

export function FenetreRedaction({
  agent, modeles, brouillon, modele, reponse, amorce, flottante, destinataire, immeuble, pieces, onClose, onEnvoye, rang = 0,
}: {
  /** Place parmi les fenêtres flottantes ouvertes (0 = la plus à droite),
   *  pour qu'elles se rangent côte à côte comme dans Gmail (MAV, 21/12). */
  rang?: number;
  /** Pièces jointes déjà dans le coffre (l'offre en PDF, #448) : montrées,
   *  et jointes à l'envoi. */
  pieces?: { nom: string; path?: string; url?: string }[];
  agent: { id: string; nom: string; email?: string; telephone?: string };
  modeles: MessageType[];
  brouillon?: Brouillon;
  modele?: MessageType;
  /** Renseigné quand la fenêtre est ouverte depuis « Répondre ». */
  reponse?: Reponse;
  /** Message déjà rédigé par un autre écran, à relire puis envoyer. */
  amorce?: { to: string; objet: string; corps: string };
  /** Retour #370 : en fenêtre flottante, réductible, posée en bas à droite
   *  comme dans Gmail — avec, en titre, l'initiale et le nom du destinataire. */
  flottante?: { titre: string };
  /** Retour #371 : le destinataire est connu d'avance (vignette, fiche) — les
   *  champs de fusion partent de SA fiche, pas d'un exemple. */
  destinataire?: ContactTrouve | null;
  /** L'immeuble dont on parle, quand la fenêtre s'ouvre depuis un bien. */
  immeuble?: string;
  onClose: () => void;
  /** Prévient l'écran qu'un message est parti, pour qu'il se rafraîchisse. */
  onEnvoye?: () => void;
}) {
  const [reduit, setReduit] = useState(false);
  /* MAV, 08/12 : des pièces jointes dans tous les e-mails. */
  const [ajouts, setAjouts] = useState<PieceDeposee[]>([]);
  const [a, setA] = useState(
    amorce?.to ?? brouillon?.destinataires.map((d) => d.email).join(", ") ?? "",
  );
  const [objet, setObjet] = useState(amorce?.objet ?? brouillon?.objet ?? modele?.objet ?? "");
  const [corps, setCorps] = useState(amorce?.corps ?? brouillon?.corps ?? modele?.corps ?? "");
  const [enregistrerType, setEnregistrerType] = useState(false);
  const [libelleType, setLibelleType] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  /* Le destinataire réel, quand il est dans le fichier : l'aperçu doit montrer
     CE qu'il recevra, pas un exemple (retour #131). */
  const [qui, setQui] = useState<ContactTrouve | null>(destinataire ?? null);
  const [pending, start] = useTransition();

  const appliquer = (id: string) => {
    const m = modeles.find((x) => x.id === id);
    /* Retour #372 : revenir à « Partir de zéro » vide l'objet ET le message,
       pas seulement la liste. */
    if (!m) { setObjet(""); setCorps(""); return; }
    setObjet(m.objet);
    setCorps(m.corps);
  };

  /* Ce qui ne dépend pas du destinataire. */
  const communes: Valeurs = {
    immeuble: immeuble ?? "",
    agent: agent.nom, agent_prenom: agent.nom.split(" ")[0],
    agent_email: agent.email, agent_tel: agent.telephone,
    agence: "France Immeuble", site: "france-immeuble.fr",
  };
  /* Les valeurs de fusion d'une fiche : les mêmes pour l'aperçu et pour
     l'envoi, sinon l'aperçu ment. */
  const valeursPour = (c: ContactTrouve): Valeurs => {
    const civilite = c.civilite === "Madame" || c.civilite === "Monsieur" ? c.civilite : undefined;
    const nomFamille = (c.nomFamille ?? "").toUpperCase();
    return {
      civilite: civilite ?? "",
      prenom: c.prenom ?? "",
      nom: nomFamille,
      nom_complet: [civilite === "Madame" ? "Mme" : civilite === "Monsieur" ? "M." : "", c.prenom, nomFamille]
        .filter(Boolean).join(" "),
      politesse: civilite ? `Bonjour ${civilite} ${nomFamille}` : "Bonjour",
      societe: c.societe ?? "",
      email: c.email ?? a.split(",")[0]?.trim(),
      telephone: c.tel ?? "",
      ...communes,
    };
  };
  const nomFamille = (qui?.nomFamille ?? "").toUpperCase();
  const valeurs: Valeurs = qui
    ? valeursPour(qui)
    : { ...APERCU_UNITAIRE, email: a.split(",")[0]?.trim(), ...communes };

  const envoyer = () =>
    start(async () => {
      setErreur(null);
      try {
        /* Les champs de fusion se remplissent ICI, au départ — l'aperçu les
           montrait remplis, le message partait avec « {{prenom}} » en toutes
           lettres (MAV, 15/10). La fiche du premier destinataire fait foi ; si
           le champ « À » n'a pas encore été vérifié, on la cherche maintenant
           plutôt que d'envoyer un exemple inventé. */
        const premiere = a.split(",")[0]?.trim() ?? "";
        const fiche = qui ?? (premiere ? await contactParEmail(premiere).catch(() => null) : null);
        const pourEnvoi: Valeurs = fiche
          ? valeursPour(fiche)
          : { email: premiere, ...communes };
        const o = fusionner(objet, pourEnvoi);
        const c = fusionner(corps, pourEnvoi);
        /* Un trou qui n'a pas de repli (prénom, nom, civilité…) ne part pas :
           « Salut , » est pire qu'un message retardé. */
        const trous = [...new Set([...o.manquants, ...c.manquants])]
          .filter((m) => !champParCle.get(m)?.repli);
        if (trous.length) {
          const liste = trous.map((m) => `{{${m}}}`).join(", ");
          setErreur(fiche
            ? `Impossible de remplir ${liste} : la fiche de ${fiche.nom} ne renseigne pas ${trous.map((m) => (champParCle.get(m)?.label ?? m).toLowerCase()).join(", ")}. Complétez la fiche ou retirez ce${trous.length > 1 ? "s" : ""} champ${trous.length > 1 ? "s" : ""}.`
            : `Impossible de remplir ${liste} : « ${premiere} » n'est dans aucune fiche. Créez le contact (sous le champ « À ») ou retirez ce${trous.length > 1 ? "s" : ""} champ${trous.length > 1 ? "s" : ""}.`);
          return;
        }

        /* Une réponse passe par la boîte de l'agent avec le fil : c'est ce qui
           allume le chevron « répondu » et garde la conversation groupée. */
        let copie: boolean | undefined;
        let copieErreur: string | undefined;
        if (reponse) {
          const r = await repondre(agent.id, {
            to: a, objet: o.texte, texte: c.texte,
            inReplyTo: reponse.messageId,
            references: [...reponse.references, reponse.messageId].filter(Boolean) as string[],
            role: reponse.role, uid: reponse.uid,
            ajouts: ajouts.length ? ajouts : undefined,
          });
          copie = r.copieDansEnvoyes;
          copieErreur = r.copieErreur;
        } else {
          const r = await envoyerUnMessage({
            to: a, objet: o.texte, corps: c.texte, repondreA: agent.email, agentId: agent.id,
            brouillonId: brouillon?.id || undefined,
            pieces: pieces?.length ? pieces : undefined,
            ajouts: ajouts.length ? ajouts : undefined,
          });
          copie = r?.copieDansEnvoyes;
          copieErreur = r?.copieErreur;
        }
        /* Le message type garde les champs, pas leurs valeurs. */
        if (enregistrerType && libelleType.trim()) {
          await creerMessageType({ libelle: libelleType, objet, corps, agentId: agent.id });
        }
        onEnvoye?.();
        if (copie === false) {
          /* Parti, mais absent des « Envoyés » : ça se lit, la fenêtre reste
             ouverte jusqu'à la croix (#475). */
          setFait(`Message envoyé — mais impossible de le copier dans « Envoyés »${copieErreur ? ` (${copieErreur})` : ""} : il est parti, il n'apparaîtra pas dans votre boîte.`);
          return;
        }
        setFait("Message envoyé.");
        setTimeout(onClose, 900);
      } catch (e) {
        setErreur(e instanceof Error ? e.message : String(e));
      }
    });

  const garder = () =>
    start(async () => {
      setErreur(null);
      try {
        const dest = a.split(",").map((x) => x.trim()).filter(Boolean).map((email) => ({ email }));
        if (brouillon?.id) await majBrouillon(brouillon.id, { objet, corps, destinataires: dest });
        else await creerBrouillon({ objet, corps, destinataires: dest, agentId: agent.id });
        setFait("Brouillon enregistré.");
        setTimeout(onClose, 700);
      } catch (e) {
        setErreur(e instanceof Error ? e.message : String(e));
      }
    });

  const corpsFenetre = (
    <>
        <div className="modal-b">
          <div className="mred-entete">
            <ChampDestinataires valeur={a} onChange={setA} agentId={agent.id}
              onDestinataire={setQui} />
            {modeles.length > 0 && (
              <label className="mred-l court">
                <span>Message type</span>
                <select defaultValue="" onChange={(e) => appliquer(e.target.value)}>
                  <option value="">— Partir de zéro —</option>
                  {modeles.map((m) => <option key={m.id} value={m.id}>{m.libelle}</option>)}
                </select>
              </label>
            )}
          </div>

          <ZoneRedaction
            objet={objet} corps={corps} setObjet={setObjet} setCorps={setCorps}
            valeursApercu={valeurs}
            nomApercu={qui ? [qui.prenom, nomFamille].filter(Boolean).join(" ") || qui.email || "" : "un destinataire type"}
          />

          {pieces && pieces.length > 0 && (
            <div className="mred-pj">
              <span>Pièce{pieces.length > 1 ? "s" : ""} jointe{pieces.length > 1 ? "s" : ""}</span>
              {pieces.map((p) => (
                <a key={p.path ?? p.url ?? p.nom} className="fchip"
                  href={p.path ? `/api/photo?s=${encodeURIComponent(p.path)}` : p.url} target="_blank" rel="noreferrer">
                  <svg viewBox="0 0 24 24"><path d="m16.5 6.5-7.8 7.8a2.2 2.2 0 0 0 3.1 3.1l8.2-8.2a4 4 0 0 0-5.7-5.7L5.9 12a5.8 5.8 0 0 0 8.2 8.2l7-7" /></svg>
                  {p.nom}
                </a>
              ))}
            </div>
          )}

          <PiecesJointes valeur={ajouts} onChange={setAjouts} titre={pieces?.length ? "Autres pièces" : "Pièces jointes"} desactive={pending} />

          {/* Le moment où on sait que le texte est bon, c'est maintenant. */}
          <label className="mred-garder">
            <input type="checkbox" checked={enregistrerType}
              onChange={() => setEnregistrerType(!enregistrerType)} />
            Enregistrer ce texte comme message type
          </label>
          {enregistrerType && (
            <input className="mred-nom" value={libelleType} onChange={(e) => setLibelleType(e.target.value)}
              placeholder="Nom du message type (ex. « Relance propriétaire — 1re relance »)" />
          )}

          {erreur && <div className="dif-avis" style={{ marginTop: 10 }}>{erreur}</div>}
          {fait && <div className="mred-ok">{fait}</div>}
        </div>

        <div className="modal-f">
          <button type="button" className="fadd" disabled={pending} onClick={garder}>
            Enregistrer comme brouillon
          </button>
          <span style={{ flex: 1 }} />
          <button type="button" className="savebar-go" disabled={pending || !a.trim() || !objet.trim()}
            onClick={envoyer}>
            <span className="ch">›</span> Envoyer
          </button>
        </div>
    </>
  );

  /* Réduite, la fenêtre — flottante ou non — devient une barre en bas à
     droite, comme dans Gmail (#474). Ce qui est écrit reste écrit. */
  const titreReduit = flottante?.titre ?? (objet.trim() || a.split(",")[0]?.trim() || "Nouveau message");
  if (flottante || reduit) {
    return (
      <div className={`mail-flot${reduit ? " reduit" : ""}`} role="dialog" aria-label={`Message à ${titreReduit}`}
        style={rang > 0 ? { right: 24 + rang * 316 } : undefined}>
        <div className="mf-h" onClick={() => reduit && setReduit(false)}>
          <b>{titreReduit}</b>
          <span style={{ flex: 1 }} />
          <button type="button" title={reduit ? "Agrandir" : "Réduire"} onClick={(e) => { e.stopPropagation(); setReduit((r) => !r); }}>
            {reduit ? "▢" : "—"}
          </button>
          <button type="button" title="Fermer" onClick={(e) => { e.stopPropagation(); onClose(); }}>✕</button>
        </div>
        {!reduit && <div className="mf-c">{corpsFenetre}</div>}
      </div>
    );
  }

  /* Un clic à côté ne ferme plus rien : seule la croix ferme (#474). */
  return (
    <div className="modal-ov">
      <div className="modal mail-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">
          <b>Nouveau message</b>
          <span className="modal-h-b">
            <button type="button" title="Réduire" onClick={() => setReduit(true)}>—</button>
            <button type="button" title="Fermer" onClick={onClose}>✕</button>
          </span>
        </div>
        {corpsFenetre}
      </div>
    </div>
  );
}

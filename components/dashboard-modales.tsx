"use client";

// Modales du dashboard reprises du BO (retours MAV #25, #26, #29) :
//   • « Validation du formulaire » — par quel moyen le contact a été joint,
//     avant de faire passer le bien à l'étape suivante (donnée de statistique) ;
//   • fiche contact en survol — coordonnées seules, sans ouvrir le bien ;
//   • « Transférer à un collègue » — agent destinataire + transfert éventuel
//     du propriétaire, avec les droits du BO.
import { useEffect, useState, useTransition } from "react";
import { apercuMailHorsSecteur } from "@/lib/bo/actions";
import { Modale } from "@/components/modale";
import { MOTIF_TEST } from "@/lib/referentiels";
import { VICTOIRE } from "@/lib/bo/victoire";
import { PiecesJointes, type PieceDeposee } from "@/components/pieces-jointes";
import { signatureMail } from "@/lib/signature";
import { useSession } from "@/components/session";

/* ---------- Validation du formulaire (mode de contact) ---------- */

const MOYENS = [
  { key: "Téléphone", icon: <path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /> },
  { key: "SMS", icon: <><rect x="7" y="3" width="10" height="18" rx="2" /><path d="M11 18.5h2" /></> },
  { key: "E-mail", icon: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 8 9 5 9-5" /></> },
];

export function ModaleMoyenContact({
  onAnnuler, onConfirmer,
}: {
  onAnnuler: () => void;
  /** Reçoit le moyen retenu ; c'est l'appelant qui fait avancer le statut. */
  onConfirmer: (moyen: string) => void;
}) {
  const [moyen, setMoyen] = useState<string | null>(null);
  const [pending, start] = useTransition();

  /* Bandeau sombre et croix à nous : la fenêtre partagée ne pose que le fond,
     Échap et le portail. Le clic dehors ne ferme pas, comme avant. */
  return (
    <Modale onFermer={onAnnuler} className="vf" fermeDehors={false} entete={false} brut>
      <button type="button" className="mod-x" title="Fermer" aria-label="Fermer" onClick={onAnnuler}>✕</button>

      <div className="vf-head">Validation du formulaire</div>
      <div className="vf-body">
        <p>Indiquez par quel moyen vous avez réussi à joindre le contact :</p>
        <div className="vf-choix">
          {MOYENS.map((m) => (
            <button key={m.key} type="button" className={`vf-opt${moyen === m.key ? " on" : ""}`}
              onClick={() => setMoyen(m.key)}>
              <svg viewBox="0 0 24 24">{m.icon}</svg>
              {m.key}
            </button>
          ))}
        </div>
      </div>
      <div className="vf-foot">
        <button type="button" className="vf-annuler" onClick={onAnnuler}>Annuler</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="vf-go" disabled={!moyen || pending}
          onClick={() => moyen && start(() => onConfirmer(moyen))}>
          <svg viewBox="0 0 24 24"><rect x="6" y="10" width="12" height="10" rx="2" /><path d="M9 10V7a3 3 0 0 1 6 0v3" /></svg>
          Confirmer
        </button>
      </div>
    </Modale>
  );
}

/* ---------- Fiche contact en survol ---------- */

export type ContactBref = {
  nom: string;
  type?: string;
  tel?: string;
  email?: string;
  initiales?: string;
  /** Couleur de l'agent (#344), pour la pastille d'initiales. */
  initialesCouleur?: string;
  nbImmeubles?: number;
  nbRecherches?: number;
  /** Classe A–D et silhouette d'agent immobilier, pour la vignette (24/09). */
  note?: string;
  estAgent?: boolean;
};

/* ---------- Transférer à un collègue ---------- */

export function ModaleTransfert({
  bien, agents, peutTransferer, onAnnuler, onTransferer, victoire = false,
}: {
  /** Proposer « Victoire Vauclair — relances automatiques » (fiches à l'estimation, MAV 04/12). */
  victoire?: boolean;
  bien: { ville: string; adresse: string; contact?: string; photoUrl?: string; initiales?: string; initialesCouleur?: string; statut?: string; note?: string };
  agents: { id: string; name: string }[];
  /** Un agent ne transfère que ses propres biens ; l'admin transfère tout. */
  peutTransferer: boolean;
  onAnnuler: () => void;
  onTransferer: (agentId: string, avecProprietaire: boolean) => void;
}) {
  const [dest, setDest] = useState("");
  const [avecProprio, setAvecProprio] = useState(true);
  const [pending, start] = useTransition();

  return (
    <Modale onFermer={onAnnuler} className="tr" fermeDehors={false} entete={false} brut>
      <button type="button" className="mod-x" title="Fermer" aria-label="Fermer" onClick={onAnnuler}>✕</button>

      <div className="tr-head">
        <svg viewBox="0 0 24 24"><path d="M4 12h14M13 7l5 5-5 5" /></svg>
        Transférer à un collègue
      </div>
      <div className="tr-body">
        <div className="tr-lab">
          <svg viewBox="0 0 24 24"><path d="M5 2h11v20H5z" /><path d="M8 6h2M12 6h2M8 10h2M12 10h2" /></svg>
          Immeuble
        </div>
        <div className="tr-bien">
          <span className="tr-photo">
            {bien.photoUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={bien.photoUrl} alt="" />
              : <svg viewBox="0 0 24 24"><path d="M5 2h11v20H5z" /></svg>}
            {bien.initiales && <b style={bien.initialesCouleur ? { background: bien.initialesCouleur } : undefined}>{bien.initiales}</b>}
          </span>
          <div className="tr-info">
            <div className="tr-t">
              {bien.ville} <span>- {bien.adresse}</span>
              {bien.contact && (
                <span className="tr-c">
                  <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.4" /><path d="M5.5 20c.7-4 3.6-5.6 6.5-5.6s5.8 1.6 6.5 5.6" /></svg>
                  {bien.contact}
                </span>
              )}
            </div>
            {bien.note && <div className="tr-n">{bien.note}</div>}
          </div>
        </div>

        <div className="tr-row">
          <span className="tr-lab dim">
            <svg viewBox="0 0 24 24"><path d="M4 12h14M13 7l5 5-5 5" /></svg>
            Transférer à
          </span>
          <select className={`tr-sel${dest ? "" : " vide"}`} value={dest} onChange={(e) => setDest(e.target.value)}>
            <option value="" />
            {victoire && <option value={VICTOIRE.id}>Victoire Vauclair — relances automatiques</option>}
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        {dest === VICTOIRE.id && (
          <p className="mhint">
            La fiche reste la vôtre. Victoire, votre assistante, relance le propriétaire par e-mail à J+2, J+7 et J+15
            après l&apos;estimation, depuis sa boîte, et vous rend la fiche avec une alerte dès que quelqu&apos;un répond.
          </p>
        )}

        {dest !== VICTOIRE.id && <div className="tr-row">
          <span className="tr-lab">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.4" /><path d="M5.5 20c.7-4 3.6-5.6 6.5-5.6s5.8 1.6 6.5 5.6" /></svg>
            Transférer également le propriétaire
          </span>
          <span className="tr-radios">
            <button type="button" className={avecProprio ? "on" : ""} onClick={() => setAvecProprio(true)}>
              <i /> Oui
            </button>
            <button type="button" className={!avecProprio ? "on" : ""} onClick={() => setAvecProprio(false)}>
              <i /> Non
            </button>
          </span>
        </div>}

        {!peutTransferer && (
          <div className="warnbox">
            Vous ne pouvez transférer que les immeubles que vous suivez.
          </div>
        )}
      </div>
      <div className="tr-foot">
        <button type="button" className="vf-annuler" onClick={onAnnuler}>Annuler</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="vf-go" disabled={!dest || pending || !peutTransferer}
          onClick={() => dest && start(() => onTransferer(dest, avecProprio))}>
          <span className="ch">›</span> Transférer
        </button>
      </div>
    </Modale>
  );
}

/**
 * Archiver un dossier (retour #362).
 *
 * MAV : « le bouton archivage ne montre pas la liste déroulante qu'affiche le
 * BO actuel mais une page du navigateur ». C'était un `prompt()` avec « Ne
 * souhaite pas vendre » pré-rempli : un clic sur OK archivait la fiche sans
 * qu'on ait rien choisi — sept fiches y sont passées en vingt-trois secondes.
 *
 * Même moule que le transfert : le bien rappelé, le motif dans une vraie liste
 * (vide au départ, le bouton reste fermé tant qu'on n'a pas choisi), et la
 * précision libre que le BO range dans `motif_archivage_txt`.
 */
export function ModaleArchivage({
  bien, motifs, immeubleId, onAnnuler, onArchiver,
}: {
  bien: { ville: string; adresse: string; contact?: string; photoUrl?: string; initiales?: string; initialesCouleur?: string; note?: string };
  motifs: readonly string[];
  /** Avec lui, le motif « Hors Secteur » propose l'e-mail au propriétaire (retour #443). */
  immeubleId?: string;
  onAnnuler: () => void;
  onArchiver: (motif: string, precision: string, mail?: { to: string; objet: string; corps: string; ajouts?: PieceDeposee[] }) => void;
}) {
  const [motif, setMotif] = useState("");
  const [precision, setPrecision] = useState("");
  const [pending, start] = useTransition();
  /* Retour #443 — « quand j'archive un formulaire pour le motif "hors
     secteur", j'aimerais que le BO m'affiche le choix envoyer un e-mail oui
     ou non (oui coché), et l'objet et le corps modifiables ». */
  const horsSecteur = immeubleId !== undefined && /hors\s*secteur/i.test(motif);
  const [apercu, setApercu] = useState<{ to?: string; objet: string; corps: string } | null>(null);
  const [envoyerMail, setEnvoyerMail] = useState(true);
  const [to, setTo] = useState<string | null>(null);
  const [objet, setObjet] = useState<string | null>(null);
  const [corps, setCorps] = useState<string | null>(null);
  useEffect(() => {
    if (!horsSecteur || apercu || !immeubleId) return;
    let vivant = true;
    apercuMailHorsSecteur(immeubleId).then((a) => { if (vivant) setApercu(a); }).catch(() => undefined);
    return () => { vivant = false; };
  }, [horsSecteur, apercu, immeubleId]);
  const mailTo = to ?? apercu?.to ?? "";
  const mailObjet = objet ?? apercu?.objet ?? "";
  const mailCorps = corps ?? apercu?.corps ?? "";
  const [ajouts, setAjouts] = useState<PieceDeposee[]>([]);
  const mail = horsSecteur && envoyerMail && mailTo.trim() ? { to: mailTo.trim(), objet: mailObjet, corps: mailCorps, ajouts: ajouts.length ? ajouts : undefined } : undefined;
  const pret = !!motif && !pending && !(horsSecteur && envoyerMail && (!apercu || !mailTo.trim()));

  return (
    <Modale onFermer={onAnnuler} className="tr" fermeDehors={false} entete={false} brut>
      <button type="button" className="mod-x" title="Fermer" aria-label="Fermer" onClick={onAnnuler}>✕</button>

      <div className="tr-head">
        <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="4" /><path d="M5 8v12h14V8M10 12h4" /></svg>
        Archivage
      </div>
      <div className="tr-body">
        <div className="tr-lab">
          <svg viewBox="0 0 24 24"><path d="M5 2h11v20H5z" /><path d="M8 6h2M12 6h2M8 10h2M12 10h2" /></svg>
          Immeuble
        </div>
        <div className="tr-bien">
          <span className="tr-photo">
            {bien.photoUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={bien.photoUrl} alt="" />
              : <svg viewBox="0 0 24 24"><path d="M5 2h11v20H5z" /></svg>}
            {bien.initiales && <b style={bien.initialesCouleur ? { background: bien.initialesCouleur } : undefined}>{bien.initiales}</b>}
          </span>
          <div className="tr-info">
            <div className="tr-t">
              {bien.ville} <span>- {bien.adresse}</span>
              {bien.contact && (
                <span className="tr-c">
                  <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.4" /><path d="M5.5 20c.7-4 3.6-5.6 6.5-5.6s5.8 1.6 6.5 5.6" /></svg>
                  {bien.contact}
                </span>
              )}
            </div>
            {bien.note && <div className="tr-n">{bien.note}</div>}
          </div>
        </div>

        <div className="tr-row">
          <span className="tr-lab dim">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 8v4M12 16h.01" /></svg>
            Motif
          </span>
          <select className={`tr-sel${motif ? "" : " vide"}`} value={motif} onChange={(e) => setMotif(e.target.value)}>
            <option value="" />
            {motifs.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>

        <div className="tr-row">
          <span className="tr-lab dim">
            <svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h10M4 18h7" /></svg>
            Précision
          </span>
          <input className="tr-sel" value={precision} placeholder="Facultatif — un mot pour la prochaine fois"
            onChange={(e) => setPrecision(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && pret) start(() => onArchiver(motif, precision.trim(), mail)); }} />
        </div>

        {motif === MOTIF_TEST && (
          <div className="tr-mail-att rouge">
            Ce motif supprime le bien au lieu de l&apos;archiver, avec ses lots, ses formulaires et le contact créé pour l&apos;essai s&apos;il n&apos;a rien d&apos;autre. Il ne comptera dans aucune statistique.
          </div>
        )}

        {horsSecteur && (
          <div className="tr-mail">
            <label className="tr-mail-oui">
              <input type="checkbox" checked={envoyerMail} onChange={() => setEnvoyerMail((v) => !v)} />
              <b>Envoyer un e-mail au propriétaire</b> — l&apos;estimation en ligne sur Plein Bail, et la page de sa commune.
            </label>
            {envoyerMail && (
              !apercu ? <div className="tr-mail-att">Préparation du message…</div> : (
                <>
                  <label className="tr-mail-c"><span>À</span>
                    <input className="min" type="email" value={mailTo} placeholder="adresse du propriétaire"
                      onChange={(e) => setTo(e.target.value)} />
                  </label>
                  {!apercu.to && <div className="tr-mail-att rouge">Aucune adresse e-mail sur la fiche du propriétaire : indiquez-la, ou décochez l&apos;envoi.</div>}
                  <label className="tr-mail-c"><span>Objet</span>
                    <input className="min" value={mailObjet} onChange={(e) => setObjet(e.target.value)} />
                  </label>
                  <textarea className="min" rows={12} value={mailCorps} onChange={(e) => setCorps(e.target.value)} />
                  <PiecesJointes immeubleId={immeubleId} valeur={ajouts} onChange={setAjouts} />
                  <div className="tr-mail-att">Vous êtes en copie cachée de chaque envoi, pour voir qu&apos;il est parti et que les liens fonctionnent.</div>
                </>
              )
            )}
          </div>
        )}
      </div>
      <div className="tr-foot">
        <button type="button" className="vf-annuler" onClick={onAnnuler}>Annuler</button>
        <span style={{ flex: 1 }} />
        {/* Fermé tant qu'aucun motif n'est choisi : archiver n'est pas un
            geste par défaut, c'est le retour #362 tout entier. */}
        <button type="button" className="vf-go" disabled={!pret}
          onClick={() => pret && start(() => onArchiver(motif, precision.trim(), mail))}>
          <span className="ch">›</span> {motif === MOTIF_TEST ? "Supprimer l'essai" : mail ? "Envoyer et archiver" : "Archiver"}
        </button>
      </div>
    </Modale>
  );
}

/**
 * Mettre un dossier en attente (retours #139 et #141).
 *
 * MAV : « passer en "en attente car peu important" et du coup ils sont dans le
 * "en attente" et ils sortent du "en cours" ». Ce n'est pas un archivage : le
 * dossier n'est pas mort, il est repoussé. La date de déblocage est donc
 * obligatoire dans l'esprit, même quand elle vaut « indéfiniment ».
 *
 * L'e-mail au propriétaire est proposé, jamais imposé : « ça permet de mettre
 * le propriétaire dans la boucle ». Il n'est pas envoyé d'ici — l'écran le
 * prépare, l'agent l'envoie depuis sa boîte, comme partout ailleurs.
 */
const DELAIS = [
  { label: "1 mois", mois: 1 },
  { label: "3 mois", mois: 3 },
  { label: "6 mois", mois: 6 },
  { label: "1 an", mois: 12 },
  { label: "Indéfiniment", mois: 0 },
] as const;

const MOTIFS_ATTENTE = [
  "Peu important",
  "Prix trop élevé pour le marché",
  "Propriétaire pas décidé",
  "À revoir après travaux",
  "Succession / indivision en cours",
];

/** yyyy-mm-dd, n mois plus tard. */
function dansNMois(mois: number) {
  const d = new Date();
  d.setMonth(d.getMonth() + mois);
  return d.toISOString().slice(0, 10);
}

export function ModaleAttente({
  bien, onAnnuler, onValider,
}: {
  bien: { ville: string; adresse: string; proprietaire?: string; email?: string };
  onAnnuler: () => void;
  onValider: (v: { motif: string; dateRelance?: string; email?: { to: string; objet: string; corps: string } }) => void;
}) {
  const [motif, setMotif] = useState(MOTIFS_ATTENTE[0]);
  const [choix, setChoix] = useState(2); // 6 mois par défaut
  const [date, setDate] = useState(dansNMois(6));
  const [prevenir, setPrevenir] = useState(false);
  const [pending, start] = useTransition();
  /* La signature de qui écrit (MAV, 10/12). */
  const moi = useSession();

  const indefini = DELAIS[choix].mois === 0;
  const quand = date.split("-").reverse().join("/");
  const objet = `Votre bien ${bien.ville} — nous restons à votre disposition`;
  const corps = [
    `Bonjour${bien.proprietaire ? ` ${bien.proprietaire}` : ""},`,
    "",
    `Comme convenu, nous mettons votre dossier${bien.adresse ? ` (${bien.adresse}, ${bien.ville})` : ""} en attente.`,
    indefini
      ? "Nous restons évidemment disponibles : dites-nous simplement quand vous souhaitez que nous reprenions le sujet."
      : `Nous vous recontacterons autour du ${quand}. N'hésitez pas à nous proposer une date si vous préférez en reparler plus tôt.`,
    "",
    ...signatureMail({ nom: moi.nom, tel: moi.tel }),
  ].join("\n");

  return (
    <Modale onFermer={onAnnuler} className="att" fermeDehors={false} entete={false} brut>
      <button type="button" className="mod-x" title="Fermer" aria-label="Fermer" onClick={onAnnuler}>✕</button>

      <div className="tr-head">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
        Mettre en attente
      </div>

      <div className="tr-body">
        <div className="att-bien">
          <b>{bien.ville}</b> <span>— {bien.adresse}</span>
        </div>

        <label className="att-ch">
          <span>Motif</span>
          <input list="att-motifs" value={motif} onChange={(e) => setMotif(e.target.value)} />
          <datalist id="att-motifs">
            {MOTIFS_ATTENTE.map((m) => <option key={m} value={m} />)}
          </datalist>
        </label>

        <div className="att-ch">
          <span>On y revient dans</span>
          <div className="att-delais">
            {DELAIS.map((d, i) => (
              <button key={d.label} type="button" className={choix === i ? "on" : ""}
                onClick={() => { setChoix(i); if (d.mois) setDate(dansNMois(d.mois)); }}>
                {d.label}
              </button>
            ))}
          </div>
        </div>

        {!indefini && (
          <label className="att-ch">
            {/* La date exacte en plus des raccourcis (retour #141). */}
            <span>Date exacte</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        )}

        <label className="att-prev">
          <input type="checkbox" checked={prevenir} disabled={!bien.email}
            onChange={() => setPrevenir(!prevenir)} />
          Prévenir le propriétaire par e-mail
          {!bien.email && <i> — pas d&apos;adresse e-mail sur la fiche</i>}
        </label>

        {prevenir && bien.email && (
          <div className="att-mail">
            <b>{objet}</b>
            <pre>{corps}</pre>
            <span>Le message s&apos;ouvrira dans la fenêtre de rédaction : rien ne part sans vous.</span>
          </div>
        )}
      </div>

      <div className="tr-foot">
        <button type="button" className="vf-annuler" onClick={onAnnuler}>Annuler</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="vf-go" disabled={pending || !motif.trim()}
          onClick={() => start(() => onValider({
            motif: motif.trim(),
            dateRelance: indefini ? undefined : date,
            email: prevenir && bien.email ? { to: bien.email, objet, corps } : undefined,
          }))}>
          <span className="ch">›</span> Mettre en attente
        </button>
      </div>
    </Modale>
  );
}

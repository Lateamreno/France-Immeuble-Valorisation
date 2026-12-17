// Les relances automatiques des dossiers envoyés — les règles, sans réseau.
//
// Cadrage validé par MAV le 04/12/26 (CLAUDE.md §7.7, artifact « Relances et
// décisions »), cadence revue le 17/12/26 :
//   • un dossier envoyé et resté sans réponse est relancé tout seul à J+2,
//     J+4 et J+7 (jours calendaires depuis l'envoi, un jour ouvré), puis
//     chaque lundi (le premier jour ouvré de la semaine), tant que le bien est
//     en vente — chaque relance demande déjà si l'on peut archiver ;
//   • les relances hebdomadaires d'une personne partent le même jour, donc
//     en un seul e-mail, ses dossiers numérotés ;
//   • plus de quatrième « puis-je classer ? » (MAV, 17/12) ;
//   • JAMAIS de relance à quelqu'un qui a répondu (e-mail, SMS, carte RCS),
//     même la nuit d'avant : la vérification se refait juste avant l'envoi,
//     et ces personnes sont gardées pour la fenêtre « Relancer » ;
//   • classer reste à la main ; la carte dit « n relances sans réponse ».
//
// C'est une exception assumée à la règle « validation humaine avant tout
// envoi » (§7.1) : les messages sont validés une fois, l'interrupteur est
// éteint au départ et c'est MAV qui l'allume.
//
// Ce fichier ne parle à personne : les lectures et la file sont dans
// lib/bo/relances-auto-serveur.ts.
import { dateParis, jourOuvre, minutesParis } from "./creneau-legal";
import type { ClientRelance, ImmeubleRelance } from "./relances";
import { signatureMail } from "../signature";

/** Les trois premières relances, en jours calendaires depuis l'envoi (MAV, 17/12). */
export const JOURS_DEBUT = [2, 4, 7] as const;
/** Au-delà, une première relance manquée n'est plus rattrapée : on passe au lundi. */
export const FIN_DEBUT = 14;
/** Entre deux relances hebdomadaires, au moins six jours. */
export const ECART_HEBDO = 6;

/** La fenêtre de lecture : tout dossier encore en vente (MAV, 17/12 : « tant que le bien est en vente »). */
export const FENETRE_AUTO = 3650;

/** L'heure du passage : 9 h 30 de Paris, rattrapé jusqu'à 18 h si le cron a manqué. */
export const OUVERTURE_MIN = 9 * 60 + 30;
export const FERMETURE_MIN = 18 * 60;

const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const date = (v: unknown) => {
  const s = S(v);
  const t = s ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? new Date(t) : undefined;
};

/**
 * Le nombre de relances déjà parties sur une proposition. `relances_n` est
 * tenu depuis le 05/12 ; avant, seule la date de la dernière relance existait :
 * elle vaut une relance.
 */
export function relancesFaites(p: Record<string, unknown>): number {
  const n = Number(p.relances_n);
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  return S(p.date_last_relance) ? 1 : 0;
}

/** « 3 relances sans réponse » — la phrase de la carte (MAV, 04/12). */
export function phraseRelances(p: Record<string, unknown>): string | undefined {
  if (String(p.Statut ?? "") !== "Envoyée") return undefined;
  const n = relancesFaites(p);
  return n > 0 ? `${n} relance${n > 1 ? "s" : ""} sans réponse` : undefined;
}

/** Le jour et l'heure sont-ils ceux d'un passage ? */
export function heureDePassage(maintenant: Date): string | null {
  if (!jourOuvre(maintenant)) return "pas un jour ouvré";
  const m = minutesParis(maintenant);
  if (m < OUVERTURE_MIN) return "avant 9 h 30";
  if (m >= FERMETURE_MIN) return "après 18 h";
  return null;
}

/**
 * La personne a-t-elle répondu depuis l'envoi du dossier ? Rend le canal, ou
 * rien. `reponses` : les dates de ses réponses connues (fi_reponse, e-mails
 * reçus de son adresse), tous biens confondus — quelqu'un qui écrit est en
 * conversation avec l'agent, la machine se tait.
 */
export function aRepondu(
  p: Record<string, unknown>,
  reponses: { le: string; canal: string }[],
): string | undefined {
  const envoi = date(p.date_envoi) ?? date(p["Created Date"]);
  if (!envoi) return "date d'envoi inconnue";
  /* Ce que la proposition porte elle-même : un SMS reçu, un bouton touché. */
  for (const [cle, canal] of [["retour_sms_le", "SMS"], ["rcs_interesse_le", "RCS « Intéressé »"], ["rcs_dossier_le", "RCS « Télécharger le dossier »"]] as const) {
    const d = date(p[cle]);
    if (d && d >= envoi) return canal;
  }
  const r = reponses.find((x) => { const d = date(x.le); return !!d && d >= envoi; });
  return r?.canal;
}

export type EtapeDue = { etape: number; finale: boolean; depuis: string; jours: number; hebdo: boolean };

/** Les jours calendaires entre deux instants, lus à Paris. */
export function joursDepuis(depuis: Date, maintenant: Date): number {
  return Math.round((Date.parse(`${dateParis(maintenant)}T12:00:00Z`) - Date.parse(`${dateParis(depuis)}T12:00:00Z`)) / 86_400_000);
}

/** Aujourd'hui est-il le premier jour ouvré de la semaine (le lundi, ou le mardi après un lundi férié) ? */
export function premierJourOuvreDeLaSemaine(maintenant: Date): boolean {
  if (!jourOuvre(maintenant)) return false;
  const midi = Date.parse(`${dateParis(maintenant)}T12:00:00Z`);
  const jour = new Date(midi).getUTCDay(); // 1 = lundi
  for (let k = 1; k <= (jour + 6) % 7; k++) if (jourOuvre(new Date(midi - k * 86_400_000))) return false;
  return true;
}

/**
 * L'étape due aujourd'hui pour une proposition, ou la raison de n'en rien
 * faire. On ne regarde pas encore les réponses ni le bien : ce sont les
 * lectures du serveur qui les ajoutent.
 */
export function etapeDue(
  p: Record<string, unknown>,
  maintenant: Date,
  activeDepuis?: string,
): EtapeDue | { raison: string } {
  if (String(p.Statut ?? "") !== "Envoyée") return { raison: `statut « ${String(p.Statut ?? "")} »` };
  if (p.stop_relances_yn === true) return { raison: "relances coupées" };
  if (!S(p.mail_adresse)) return { raison: "sans adresse e-mail" };
  const envoi = date(p.date_envoi);
  if (!envoi) return { raison: "jamais envoyée" };
  /* Seuls les dossiers envoyés depuis l'allumage : la machine ne reprend pas
     l'historique d'office. */
  const borne = date(activeDepuis);
  if (borne && envoi < borne) return { raison: "envoyée avant l'allumage" };
  const n = relancesFaites(p);
  const dernier = date(p.date_last_relance) ?? envoi;
  const ref = dernier > envoi ? dernier : envoi;
  if (dateParis(ref) >= dateParis(maintenant)) return { raison: "déjà relancé aujourd'hui" };
  const d = joursDepuis(envoi, maintenant);
  /* J+2, J+4, J+7 : une relance par jour au plus, rattrapée le jour ouvré suivant. */
  if (n < JOURS_DEBUT.length && d < FIN_DEBUT) {
    if (d < JOURS_DEBUT[n]) return { raison: `J+${d} : prochaine relance à J+${JOURS_DEBUT[n]}` };
    return { etape: n + 1, finale: false, depuis: ref.toISOString(), jours: d, hebdo: false };
  }
  if (d < JOURS_DEBUT[JOURS_DEBUT.length - 1]) return { raison: `J+${d}` };
  /* Puis chaque lundi, tant que le bien est en vente. */
  if (!premierJourOuvreDeLaSemaine(maintenant)) return { raison: "relance hebdomadaire : le lundi" };
  const ecart = joursDepuis(ref, maintenant);
  if (ecart < ECART_HEBDO) return { raison: `relancé il y a ${ecart} jour${ecart > 1 ? "s" : ""}` };
  return { etape: n + 1, finale: false, depuis: ref.toISOString(), jours: d, hebdo: true };
}

/* --------------------------------------------------------- Le message */

/**
 * La quatrième relance : un autre objet, deux lignes (MAV, 04/12 : « la 4e
 * change d'objet et demande, très court, si l'on peut classer »). Texte à
 * faire valider par MAV avant l'allumage.
 */
export function objetClasser(c: ClientRelance): string {
  if (c.immeubles.length === 1) {
    const i = c.immeubles[0];
    return `${i.court || `Immeuble de ${i.libelle}`} : puis-je classer le dossier ?`;
  }
  return `Vos ${c.immeubles.length} dossiers : puis-je les classer ?`;
}

const nomCourt = (i: ImmeubleRelance) =>
  ((i.court ?? "").replace(/^Immeuble de /, "").split(" - ")[0] || i.libelle).trim();

export function messageClasser(c: ClientRelance, agent?: { nom?: string; tel?: string }): string {
  const un = c.immeubles.length === 1;
  return [
    "Bonjour,",
    "",
    un
      ? `Sans retour de votre part, puis-je classer le dossier de l'immeuble de ${nomCourt(c.immeubles[0])} ?`
      : `Sans retour de votre part, puis-je classer les dossiers de ${c.immeubles.map(nomCourt).join(", ")} ?`,
    "",
    "Un simple oui ou non me suffit.",
    "",
    ...signatureMail({ nom: agent?.nom, tel: agent?.tel }),
  ].join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}

/**
 * Ce qui part à une personne, signé par UN agent, le jour du passage : les
 * relances ordinaires d'abord ; les quatrièmes attendent le jour ouvré suivant
 * si elles tombent avec une ordinaire — un seul e-mail par personne et par
 * jour, et une quatrième ne se noie pas dans une relance ordinaire.
 */
export function partager<T extends { finale: boolean }>(lignes: T[]): { genre: "relance" | "classer"; lignes: T[]; reportees: T[] } {
  const ordinaires = lignes.filter((l) => !l.finale);
  if (ordinaires.length) return { genre: "relance", lignes: ordinaires, reportees: lignes.filter((l) => l.finale) };
  return { genre: "classer", lignes, reportees: [] };
}

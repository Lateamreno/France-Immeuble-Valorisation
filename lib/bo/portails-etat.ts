/**
 * Ce qu'une annonce devient sur un portail — l'état gardé sur la fiche
 * (`portails.<portail>.publie`), et ce qu'en disent les retours du portail :
 * statut de traitement, adresse publique, note de qualité, statistiques.
 *
 * Pur, testé. Les retours de SeLoger arrivent par webhook
 * (`/api/seloger/...`) ou à la demande ; ceux de Leboncoin suivront le même
 * chemin quand leur documentation sera lue.
 */

export type TonEtat = "ok" | "attente" | "erreur" | "neutre";

export type ConseilQualite = { texte: string; gain: number };

export type StatsPortail = {
  /** Quand ces chiffres ont été relevés. */
  le: string;
  depuis: string;
  jusquA: string;
  /** Affichages dans les résultats de recherche (SeLoger seulement). */
  affichages?: number;
  /** Ouvertures de l'annonce. */
  vues: number;
  /** E-mails chez SeLoger, messages de la messagerie chez Leboncoin. */
  emails: number;
  appels: number;
  /** Leboncoin seulement : appels restés sans réponse, affichages du numéro, mises en favori. */
  appelsManques?: number;
  telephones?: number;
  favoris?: number;
};

/**
 * L'annonce de CET environnement. Une annonce envoyée dans le bac à sable n'est
 * pas une annonce de production, et l'inverse : le jour où le portail bascule,
 * l'annonce d'essai ne doit être ni mise à jour, ni retirée, ni relevée chez
 * le vrai portail — elle n'y existe pas. Une publication sans environnement
 * noté (ancienne) est tenue pour la nôtre.
 */
export function publieIci<P extends { env?: "sandbox" | "production" }>(publie: P | undefined, env: "sandbox" | "production" | undefined): P | undefined {
  if (!publie) return undefined;
  return !publie.env || !env || publie.env === env ? publie : undefined;
}

export type PublicationPortail = {
  /** L'identifiant de l'annonce chez le portail. */
  id?: string;
  /** Bac à sable ou production : une annonce d'essai ne se confond jamais avec une vraie. */
  env?: "sandbox" | "production";
  /** Dernier envoi : quand, par qui, et l'empreinte de ce qui est parti. */
  le?: string;
  par?: string;
  empreinte?: string;
  statut?: string;
  statutLe?: string;
  message?: string;
  photosEnErreur?: number;
  /** Les adresses publiques de l'annonce, une par site du groupe. */
  urls?: { site: string; url: string; etat?: string; message?: string }[];
  /** Note de qualité sur 100, et ce que le portail conseille pour la monter. */
  note?: number;
  conseils?: ConseilQualite[];
  stats?: StatsPortail;
  retireLe?: string;
  retireMotif?: string;
  /** Un retrait demandé que le portail a refusé parce qu'il traitait encore le dernier envoi : à refaire. */
  retraitEnAttente?: { le: string; motif: string };
};

/** Leboncoin refuse toute action sur une annonce qu'il est en train de traiter (« Action on progressing ad refused »). */
export const enTraitement = (message: string | undefined): boolean => /progress/i.test(message ?? "");

/** Leboncoin ne connaît pas (ou plus) l'annonce : « Deleting a nonexistent ad refused », en 400 et non en 404 (vu le 01/12). Elle est donc déjà hors ligne. */
export const annonceAbsente = (message: string | undefined): boolean => /nonexistent|not found|does not exist/i.test(message ?? "");

const STATUTS: Record<string, { libelle: string; ton: TonEtat }> = {
  RECEIVING: { libelle: "Envoyée, en cours de réception", ton: "attente" },
  RECEIVED: { libelle: "Reçue, en cours de traitement", ton: "attente" },
  RECEIVING_FAILED: { libelle: "Refusée à la réception", ton: "erreur" },
  CREATING: { libelle: "Mise en ligne en cours", ton: "attente" },
  CREATED: { libelle: "En ligne", ton: "ok" },
  CREATED_WITH_MEDIA_ERROR: { libelle: "En ligne, mais des photos n'ont pas pu être chargées", ton: "erreur" },
  CREATING_FAILED: { libelle: "Mise en ligne refusée", ton: "erreur" },
  UPDATING: { libelle: "Mise à jour en cours", ton: "attente" },
  UPDATED: { libelle: "En ligne, à jour", ton: "ok" },
  UPDATED_WITH_MEDIA_ERROR: { libelle: "À jour, mais des photos n'ont pas pu être chargées", ton: "erreur" },
  UPDATING_FAILED: { libelle: "Mise à jour refusée", ton: "erreur" },
  DELETING: { libelle: "Retrait en cours", ton: "attente" },
  DELETED: { libelle: "Retirée", ton: "neutre" },
  DELETING_FAILED: { libelle: "Retrait refusé", ton: "erreur" },
  /* Leboncoin : les statuts de sa notification, et « online » de sa route de statut. */
  ad_online: { libelle: "En ligne", ton: "ok" },
  online: { libelle: "En ligne", ton: "ok" },
  /* Ce que leur route de statut répond tant que l'annonce n'est pas (encore) visible. */
  offline: { libelle: "Reçue par Leboncoin, pas encore en ligne", ton: "attente" },
  ad_edited: { libelle: "En ligne, à jour", ton: "ok" },
  ad_deleted: { libelle: "Retirée", ton: "neutre" },
  ad_rejected_technical: { libelle: "Refusée par Leboncoin : erreur technique", ton: "erreur" },
  ad_rejected_moderation: { libelle: "Retirée par la modération de Leboncoin", ton: "erreur" },
};

/** Les statuts qui disent que l'annonce n'est pas (ou plus) chez le portail. */
const HORS_LIGNE = /FAILED$|^DELET|^ad_deleted$|^ad_rejected_/;

/** Le statut en français, et sa couleur. Un statut inconnu s'affiche tel quel, jamais « en ligne » par défaut. */
export function libelleStatut(p: PublicationPortail | undefined): { libelle: string; ton: TonEtat } {
  if (!p?.id) return { libelle: "Pas encore envoyée", ton: "neutre" };
  if (p.retireLe && (!p.statut || p.statut.startsWith("DELET") || p.statut === "ad_deleted")) return STATUTS[p.statut ?? "DELETED"] ?? STATUTS.DELETED;
  if (p.retraitEnAttente && !p.retireLe) return { libelle: "Retrait demandé, en attente chez le portail", ton: "attente" };
  if (!p.statut) return { libelle: "Envoyée, en attente du retour du portail", ton: "attente" };
  return STATUTS[p.statut] ?? { libelle: p.statut, ton: "attente" };
}

/** L'annonce est-elle (ou sera-t-elle sous peu) visible sur le portail ? */
export function enLigne(p: PublicationPortail | undefined): boolean {
  return !!p?.id && !p.retireLe && !HORS_LIGNE.test(p.statut ?? "");
}

type StatutRecu = {
  status?: string;
  message?: string;
  statusDate?: string;
  subStatusDetails?: string;
  mediaStatuses?: { url?: string; status?: string }[];
};

/**
 * Range un statut reçu. Les notifications n'arrivent pas forcément dans
 * l'ordre : un statut plus ancien que celui qu'on a déjà ne l'écrase pas.
 */
export function appliquerStatut(p: PublicationPortail, s: StatutRecu): PublicationPortail {
  if (!s.status) return p;
  if (p.statutLe && s.statusDate && s.statusDate < p.statutLe) return p;
  const enErreur = (s.mediaStatuses ?? []).filter((m) => /FAILED$/.test(m.status ?? "")).length;
  const message = [s.message, s.subStatusDetails].map((x) => (x ?? "").trim()).filter(Boolean).join(" — ");
  return {
    ...p,
    statut: s.status,
    statutLe: s.statusDate ?? new Date().toISOString(),
    message: message || undefined,
    photosEnErreur: enErreur || undefined,
  };
}

/**
 * Range un retour de Leboncoin sur une annonce : son statut, son adresse
 * quand elle est en ligne, et la raison d'un refus. Un retrait par la
 * modération ou un refus technique ne « retire » pas l'annonce de notre côté :
 * l'écran le dit, l'agent corrige et renvoie.
 */
export function appliquerRetourLeboncoin(p: PublicationPortail, r: { status?: string; url?: string; note?: string }, le = new Date().toISOString()): PublicationPortail {
  if (!r.status) return p;
  const suivant: PublicationPortail = { ...p, statut: r.status, statutLe: le, message: r.note?.trim() || undefined };
  if (r.url && /^https:\/\//.test(r.url)) suivant.urls = [{ site: "Leboncoin", url: r.url }];
  if (HORS_LIGNE.test(r.status)) suivant.urls = undefined;
  return suivant;
}

type UrlRecue = { portal?: string; url?: string; publicationState?: string; message?: string };

/** Range les adresses publiques : la dernière reçue pour un site remplace la précédente. */
export function appliquerUrls(p: PublicationPortail, recues: UrlRecue[]): PublicationPortail {
  const urls = [...(p.urls ?? [])];
  for (const r of recues) {
    if (!r.portal || !r.url || !/^https:\/\//.test(r.url)) continue;
    const ligne = { site: r.portal, url: r.url, etat: r.publicationState, message: r.message?.trim() || undefined };
    const i = urls.findIndex((u) => u.site === r.portal);
    if (i >= 0) urls[i] = ligne;
    else urls.push(ligne);
  }
  return urls.length ? { ...p, urls } : p;
}

type Conseil = {
  action?: string;
  potentialGain?: number;
  actionParams?: { currentCount?: number; needed?: number; targetCount?: number; fieldPath?: string; charsNeeded?: number };
};

const CHAMPS: Record<string, string> = {
  "data.energy": "le diagnostic de performance énergétique",
  "data.spaces": "les surfaces",
  "data.structure.rooms": "le nombre de pièces",
  "data.conditions": "l'année de construction et l'état",
  "data.location": "l'adresse",
};

function conseilEnClair(c: Conseil): string {
  const a = c.actionParams ?? {};
  switch (c.action) {
    case "ADD_PHOTOS":
      return a.targetCount
        ? `Ajouter des photos : ${a.currentCount ?? 0} sur ${a.targetCount} attendues.`
        : `Ajouter ${a.needed ?? "des"} photos.`;
    case "ADD_DESCRIPTION":
      return a.charsNeeded ? `Allonger le texte de ${a.charsNeeded} caractères.` : "Allonger le texte de l'annonce.";
    case "ADD_VIRTUAL_TOUR":
      return "Ajouter une visite virtuelle.";
    case "SHOW_ADDRESS":
      return "Afficher l'adresse du bien (contraire à la règle de la maison : à ne pas suivre).";
    case "ADD_FIELD": {
      const chemin = a.fieldPath ?? "";
      const connu = Object.entries(CHAMPS).find(([k]) => chemin.startsWith(k))?.[1];
      return `Renseigner ${connu ?? `le champ « ${chemin} »`}.`;
    }
    default:
      return c.action ?? "Conseil du portail";
  }
}

/** Range la note de qualité et ses conseils, du plus payant au moins payant. */
export function appliquerNote(p: PublicationPortail, n: { qualityScore?: number; hints?: Conseil[] }): PublicationPortail {
  if (typeof n.qualityScore !== "number") return p;
  const conseils = (n.hints ?? [])
    .map((h) => ({ texte: conseilEnClair(h), gain: Math.round(h.potentialGain ?? 0) }))
    .sort((x, y) => y.gain - x.gain);
  return { ...p, note: Math.round(n.qualityScore), conseils: conseils.length ? conseils : undefined };
}

/** Lecture de la plaquette SeLoger : moins de 50 « à compléter », 50 à 79 « à améliorer », 80 et plus « bonne ». */
export function lectureNote(note: number | undefined): { libelle: string; ton: TonEtat } | undefined {
  if (note === undefined) return undefined;
  if (note >= 80) return { libelle: "bonne", ton: "ok" };
  if (note >= 50) return { libelle: "à améliorer", ton: "attente" };
  return { libelle: "à compléter", ton: "erreur" };
}

/** Le taux de contact : contacts pour 100 ouvertures de l'annonce. Rien en dessous de 20 vues, le chiffre ne dirait rien. */
export function tauxContact(s: StatsPortail | undefined): number | undefined {
  if (!s || s.vues < 20) return undefined;
  return Math.round(((s.emails + s.appels + (s.appelsManques ?? 0)) / s.vues) * 1000) / 10;
}

/** Une retouche dont le texte automatique de départ a changé depuis (prix,
 *  état locatif : MAV, 16/12). Sans repère (retouche d'avant le 16/12), on la
 *  garde. */
export function textePerime(
  m: { titre?: string; texte?: string; titreAuto?: string; texteAuto?: string },
  auto: { titre: string; texte: string },
) {
  const t = m.texte !== undefined && m.texteAuto !== undefined && m.texteAuto !== auto.texte;
  const ti = m.titre !== undefined && m.titreAuto !== undefined && m.titreAuto !== auto.titre;
  return t || ti;
}

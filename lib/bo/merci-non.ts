// L'e-mail d'office à l'acquéreur qui répond « pas intéressé » (MAV, 18/12/26) :
// « pour ceux qui répondent négativement par SMS ce serait bien que l'e-mail
// soit envoyé automatiquement car ça prend beaucoup de temps à traiter. Il doit
// toujours partir de la boîte e-mail des agents. »
//
// Trois versions validées par MAV le 18/12 (« J'aime la mienne et la B et la
// D ») : une même personne ne reçoit jamais deux fois de suite la même, pour
// que ça n'ait pas l'air automatique. La phrase sur la recherche ne sort que
// s'il y a plus de cinq autres dossiers (ou aucun), et au plus une fois par
// mois pour une même personne. Pur, testé.
import { LIGNE_RAISON_NON } from "./raisons-refus";
import { signatureMail } from "../signature";
import { ligneDossier, type AutreDossier } from "./remerciement";

const plat = (t: string) =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * La réponse dit-elle « pas intéressé » ? Le bouton de la carte RCS (ou « 2 »
 * au SMS de repli, rangé comme lui), ou un SMS court qui le dit : « 2 »,
 * « non », « non merci », « pas intéressé », « pas pour moi », « ça ne
 * m'intéresse pas ». Un long message, ou une question, se lit à la main.
 */
export function estNon(canal: string, texte: string | null | undefined): boolean {
  if (canal === "rcs_non") return true;
  if (canal !== "sms") return false;
  const brut = (texte ?? "").trim();
  if (!brut || brut.includes("?")) return false;
  const t = plat(brut);
  if (!t) return false;
  if (["2", "non", "non merci", "pas interesse", "pas interessee", "pas interesses"].includes(t)) return true;
  if (t.split(" ").length > 15) return false;
  const nie = /\bpas\b.{0,20}\binteress/.test(t) || /\bne m ?interesse(nt)? pas\b/.test(t);
  if (/\binteress/.test(t) && !nie) return false;
  return nie || /\bpas pour (moi|nous)\b/.test(t) || /^non\b/.test(t) || /\bnon merci\b/.test(t);
}

export const VERSIONS_NON = ["A", "B", "D"] as const;
export type VersionNon = (typeof VERSIONS_NON)[number];

/**
 * La version à envoyer : une qu'il n'a jamais reçue, sinon celle qu'il a
 * reçue il y a le plus longtemps. `recues` va de la plus récente à la plus
 * ancienne.
 */
export function choisirVersion(recues: string[]): VersionNon {
  const jamais = VERSIONS_NON.find((v) => !recues.includes(v));
  if (jamais) return jamais;
  return [...VERSIONS_NON].sort((a, b) => recues.lastIndexOf(b) - recues.lastIndexOf(a))[0];
}

/** « Paris 18e (75) », « Paris 18e (75) et Sarcelles (95) », « A (1), B (2) et C (3) ». */
export function lesLieux(lieux: string[]): string {
  const l = [...new Set(lieux.map((x) => x.trim()).filter(Boolean))];
  if (l.length <= 1) return l[0] ?? "";
  return `${l.slice(0, -1).join(", ")} et ${l[l.length - 1]}`;
}

/** L'objet : au-delà de deux biens, « Paris 18e (75) et 2 autres dossiers ». */
export function objetNon(version: VersionNon, lieux: string[]): string {
  const l = [...new Set(lieux.map((x) => x.trim()).filter(Boolean))];
  const quoi = l.length > 2 ? `${l[0]} et ${l.length - 1} autres dossiers` : lesLieux(l) || "notre dossier";
  if (version === "B") return `Votre retour sur ${quoi}`;
  if (version === "D") return `Suite à votre réponse — ${quoi}`;
  return `Merci pour votre retour — ${quoi}`;
}

/** Plus de cinq autres dossiers, ou aucun ; et pas déjà dite depuis trente jours. */
export function avecPhraseRecherche(nbAutres: number, derniereFois?: string | null, maintenant = new Date()): boolean {
  if (!(nbAutres > 5 || nbAutres === 0)) return false;
  if (!derniereFois) return true;
  const t = new Date(derniereFois).getTime();
  return Number.isNaN(t) || maintenant.getTime() - t >= 30 * 86_400_000;
}

/** Le plus d'autres dossiers listés dans un e-mail. */
export const MAX_AUTRES = 15;

export type MerciNon = {
  politesse?: string;
  version: VersionNon;
  /** Les biens refusés : « Paris 18e (75) ». */
  lieux: string[];
  /** Par SMS (texte) ou par le bouton de la carte RCS. */
  sms: boolean;
  autres: AutreDossier[];
  phraseRecherche: boolean;
  agent?: { nom?: string; tel?: string };
};

export function messageNon(m: MerciNon): string {
  const lieux = lesLieux(m.lieux) || "notre dossier";
  const plusieurs = new Set(m.lieux.map((x) => x.trim()).filter(Boolean)).size > 1;
  const leDossier = `${plusieurs ? "les dossiers" : "le dossier"} de ${lieux}`;
  const par = m.sms ? "par SMS" : "par message";
  const autres = m.autres.slice(0, MAX_AUTRES);
  const un = autres.length === 1;

  const merci = m.version === "B"
    ? `Merci d'avoir pris le temps de répondre sur ${lieux}, c'est bien noté. Ces retours nous sont très utiles pour informer les propriétaires, et ils nous évitent de vous relancer pour rien.`
    : m.version === "D"
      ? `Merci pour votre retour sur ${lieux}. C'est ce qui nous permet de répondre précisément aux propriétaires, et de vous relancer moins souvent.`
      : `Merci beaucoup pour votre retour ${par} sur ${leDossier}. Cela nous aide beaucoup pour les retours aux propriétaires, et nous permet de ne vous relancer que sur les dossiers qui vous intéressent vraiment.`;

  const intro = m.version === "B"
    ? (un ? "Pourriez-vous me donner aussi votre avis sur le dossier suivant ? Quelques mots me rendraient service :"
      : "Pourriez-vous me donner aussi votre avis sur les dossiers suivants ? Quelques mots sur chacun me rendraient service :")
    : m.version === "D"
      ? (un ? "Puis-je vous demander la même chose pour l'autre dossier que je vous ai transmis ? Une raison, même courte, m'aiderait beaucoup :"
        : "Puis-je vous demander la même chose pour les autres dossiers que je vous ai transmis ? Une raison, même courte, pour chacun m'aiderait beaucoup :")
      : (un ? "J'en profite pour vous demander votre retour sur l'autre dossier que je vous ai adressé. Un mot m'aiderait beaucoup :"
        : "J'en profite pour vous demander votre retour sur les autres dossiers que je vous ai adressés. Un mot sur chacun m'aiderait beaucoup :");

  const fin = m.version === "B"
    ? "Si vos critères ont évolué, dites-le-moi : je mettrai votre recherche à jour pour ne vous envoyer que ce qui vous correspond."
    : m.version === "D"
      ? "Votre recherche a peut-être évolué depuis : n'hésitez pas à me le dire, je ciblerai mes envois en conséquence."
      : "N'hésitez pas à me l'indiquer si votre recherche a changé, pour que je puisse l'adapter et mieux cibler mes prochains envois.";

  /* Ni autre dossier ni phrase sur la recherche (déjà dite dans le mois) :
     une dernière ligne, pour ne pas finir sur le merci seul (MAV, 18/12). */
  const seul = m.version === "B"
    ? "Je vous tiens informé dès qu'un bien pourrait vous intéresser."
    : m.version === "D"
      ? "Je ne manquerai pas de vous faire signe pour le prochain dossier qui vous correspond."
      : "Je reviens vers vous dès qu'un dossier correspond à votre recherche.";

  return [
    `${(m.politesse ?? "").trim() || "Bonjour"},`,
    "",
    merci,
    /* MAV, 31/12 : « oui, une ligne » — la raison de son refus, pour l'onglet Retours. */
    "",
    LIGNE_RAISON_NON,
    ...(autres.length ? ["", intro, "", ...autres.map(ligneDossier)] : []),
    ...(m.phraseRecherche ? ["", fin] : autres.length ? [] : ["", seul]),
    "",
    ...signatureMail({ nom: m.agent?.nom, tel: m.agent?.tel }),
  ].join("\n");
}

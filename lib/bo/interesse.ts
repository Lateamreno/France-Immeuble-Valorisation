// Répondre à un acquéreur qui s'est dit intéressé (MAV, 18/12/26) : « envoyer
// un e-mail directement aux gens qui tapent 1 ou écrivent intéressé par RCS,
// depuis la boîte de l'agent, pas SendGrid, pour leur dire qu'on vient de voir
// qu'ils avaient répondu être intéressés. On leur renvoie le lien et le
// dossier, et on leur demande s'ils sont disponibles pour échanger sur le
// dossier dans la journée. » Pur, testé.
//
// Aussi : la citation du message reçu sous une réponse, « comme si je
// répondais à son e-mail ».
import { signatureMail } from "../signature";

const plat = (t: string) =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * La réponse dit-elle « intéressé » ? Le bouton de la carte RCS, ou un SMS :
 * « 1 » (le SMS de repli dit « Répondez 1 si intéressé »), « oui »,
 * « intéressé », une phrase courte qui le dit sans le nier.
 */
export function estInteresse(canal: string, texte: string | null | undefined): boolean {
  if (canal === "rcs_interesse") return true;
  if (canal !== "sms") return false;
  const t = plat(texte ?? "");
  if (!t) return false;
  if (t === "1" || t === "oui" || t === "ok") return true;
  if (/\bpas\b.{0,20}\binteress/.test(t) || /\bpas pour (moi|nous)\b/.test(t) || /\bnon\b/.test(t)) return false;
  /* Une phrase courte qui le dit : « Intéressé », « Oui intéressé », « Je suis
     intéressé, appelez-moi ». Un long message se lit à la main. */
  return /\binteress(e|ee|es|ees)?\b/.test(t) && t.split(" ").length <= 12;
}

export type DossierInteresse = {
  /** « Grigny (91), 725 m², 8,4 %, 1,6 M€ HAI ». */
  resume: string;
  /** Le lien transfer.it, s'il est valable. */
  lien?: string;
  /** Le PDF du dossier part en pièce jointe. */
  pdf: boolean;
};

/** L'objet : celui des relances, « Immeuble de Grigny (91) - 8,4 % - 1,6 M€ ». */
export function objetInteresse(court: string | undefined, resume: string): string {
  return (court ?? "").trim() || resume.split(",")[0].trim() || "Votre intérêt pour notre dossier";
}

export function messageInteresse(
  politesse: string | undefined,
  d: DossierInteresse,
  agent?: { nom?: string; tel?: string },
): string {
  const ou = d.pdf && d.lien
    ? `Vous trouverez le dossier en pièce jointe, et le dossier complet avec les photos et les plans ici : ${d.lien}`
    : d.pdf ? "Vous trouverez le dossier en pièce jointe."
    : d.lien ? `Vous trouverez le dossier complet, avec les photos et les plans, ici : ${d.lien}`
    : "";
  return [
    `${(politesse ?? "").trim() || "Bonjour"},`,
    "",
    `Je viens de voir que vous avez répondu être intéressé par SMS pour ce dossier : ${d.resume}.`,
    ...(ou ? ["", ou] : []),
    "",
    "Seriez-vous disponible dans la journée pour échanger sur ce dossier ?",
    "",
    ...signatureMail({ nom: agent?.nom, tel: agent?.tel }),
  ].join("\n");
}

/**
 * La citation du message reçu, sous la réponse : « Le 18/12/2026 à 10:12,
 * Jean DUPONT <j@x.fr> a écrit : » puis ses lignes précédées de « > ». Sa
 * propre citation (ce qu'il citait de nous) est déjà ôtée par l'appelant.
 */
export function citation(m: { de?: string; deNom?: string; recuLe?: string; texte: string }, maxLignes = 60): string {
  const lignes = m.texte.replace(/\r/g, "").trim().split("\n");
  if (!lignes.join("").trim()) return "";
  const quand = m.recuLe ? new Date(m.recuLe) : undefined;
  const date = quand && !Number.isNaN(quand.getTime())
    ? `Le ${quand.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })} à ${quand.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })}, `
    : "";
  const qui = [m.deNom?.trim(), m.de ? `<${m.de.trim()}>` : undefined].filter(Boolean).join(" ") || "votre correspondant";
  const corps = lignes.slice(0, maxLignes).map((l) => (l.trim() ? `> ${l}` : ">"));
  if (lignes.length > maxLignes) corps.push("> […]");
  return [`${date}${qui} a écrit :`, ...corps].join("\n");
}

/** La réponse et, dessous, le message cité. */
export const avecCitation = (texte: string, cite: string) => (cite ? `${texte.trimEnd()}\n\n${cite}` : texte);

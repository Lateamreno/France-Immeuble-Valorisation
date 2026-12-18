// Remercier un acquéreur qui a répondu (retour #691, MAV, 17/12) : « dans les
// réponses à traiter, répondre directement depuis le BO au client pour le
// remercier, avec un bouton qui génère le mail automatique. Genre bonjour,
// merci beaucoup pour votre retour, c'est bien noté. » Pur, testé.
import { signatureMail } from "../signature";

/**
 * L'objet d'une réponse, comme le fait une messagerie (MAV, 18/12 : « je veux
 * que ce soit la réponse à son e-mail ») : l'objet reçu tel quel s'il commence
 * déjà par une marque de réponse (« Re: », « RE : », « Réf. : », « AW: »…),
 * sinon « RE: » devant. On ne le réécrit pas : Gmail et Outlook rangent la
 * conversation d'après lui. À défaut d'objet reçu, le bien.
 */
export function objetRemerciement(objetRecu?: string, bien?: string): string {
  const o = (objetRecu ?? "").trim();
  if (o) return /^(re|r[ée]f\.?|aw|sv|antw)\s*:/i.test(o) ? o : `RE: ${o}`;
  return bien ? `Votre retour — ${bien}` : "Votre retour";
}

/** Le sujet de la conversation, sans ses marques de réponse ni de transfert (en-tête « Thread-Topic »). */
export const sujetConversation = (objet: string) =>
  objet.trim().replace(/^((re|r[ée]f\.?|aw|sv|antw|tr|fw|fwd)\s*:\s*)+/i, "").trim();

/**
 * Un autre dossier envoyé au même acquéreur, resté sans réponse (MAV, 18/12 :
 * « dans les messages de remerciement, demande en plus leur avis sur tous les
 * immeubles sur lesquels ils n'ont pas répondu », avec une case pour en ôter).
 */
export type AutreDossier = {
  immeubleId: string;
  /** « Grigny (91), 725 m², 8,4 %, 1,6 M€ HAI » : la ligne des relances. */
  resume: string;
  /** Le lien transfer.it, s'il est encore valable. */
  lien?: string;
};

const INTRO_UN = "Je profite de ce message pour vous demander votre avis sur l'autre dossier que je vous ai adressé :";
const INTRO_N = "Je profite de ce message pour vous demander votre avis sur les autres dossiers que je vous ai adressés :";
const EST_INTRO = /^Je profite de ce message pour vous demander votre avis sur/;
const EST_PUCE = /^\s*•\s/;

export const ligneDossier = (d: AutreDossier) =>
  `  • ${d.resume}${d.lien ? `. Dossier, photos et plans : ${d.lien}` : "."}`;

/** Le paragraphe des autres dossiers, ou rien. */
export function blocAutres(autres: AutreDossier[]): string[] {
  if (!autres.length) return [];
  return [autres.length === 1 ? INTRO_UN : INTRO_N, ...autres.map(ligneDossier)];
}

export function messageRemerciement(
  politesse: string | undefined,
  agent?: { nom?: string; tel?: string },
  autres: AutreDossier[] = [],
): string {
  const bloc = blocAutres(autres);
  return [
    `${(politesse ?? "").trim() || "Bonjour"},`,
    "",
    "Merci beaucoup pour votre retour, c'est bien noté.",
    "",
    ...(bloc.length ? [...bloc, ""] : []),
    ...signatureMail({ nom: agent?.nom, tel: agent?.tel }),
  ].join("\n");
}

/**
 * Le texte avec les seuls dossiers cochés, même retouché à la main : le
 * paragraphe des autres dossiers est retiré puis remis à sa place (avant
 * « Cordialement », sinon à la fin), le reste du texte ne bouge pas.
 */
export function avecDossiers(texte: string, choisis: AutreDossier[]): string {
  const lignes = texte.split("\n");
  /* La liste se reconnaît à ses puces, pas à la phrase qui l'introduit : MAV
     réécrit souvent cette phrase (18/12, « Suite à notre conversation, je me
     permets de vous envoyer… »), et le BO, qui ne la retrouvait plus, ajoutait
     une seconde liste à chaque case touchée. Toutes les puces partent ; la
     liste revient à la place de la première, sous la phrase de l'agent si
     elle est à lui. */
  let place = -1;
  let introAgent: string | undefined;
  for (let i = 0; i < lignes.length; ) {
    if (!EST_PUCE.test(lignes[i])) { i++; continue; }
    let debut = i, fin = i;
    while (fin < lignes.length && EST_PUCE.test(lignes[fin])) fin++;
    /* La phrase juste au-dessus, si elle annonce la liste (« … : »). */
    const avant = debut > 0 ? lignes[debut - 1] : "";
    if (EST_INTRO.test(avant) || /:\s*$/.test(avant)) {
      if (place < 0 && !EST_INTRO.test(avant)) introAgent = avant;
      debut--;
    }
    /* La ligne vide qui suivait le paragraphe part avec lui. */
    if (fin < lignes.length && !lignes[fin].trim()) fin++;
    lignes.splice(debut, fin - debut);
    if (place < 0) place = debut;
    i = debut;
  }
  if (place < 0) {
    /* Une phrase d'annonce restée seule (toutes les cases décochées puis une recochée). */
    const intro = lignes.findIndex((l) => EST_INTRO.test(l));
    if (intro >= 0) {
      lignes.splice(intro, intro + 1 < lignes.length && !lignes[intro + 1].trim() ? 2 : 1);
      place = intro;
    } else {
      const sig = lignes.findIndex((l) => /^Cordialement\b/.test(l.trim()));
      place = sig >= 0 ? sig : lignes.length;
    }
  }
  const bloc = blocAutres(choisis);
  if (bloc.length) {
    if (introAgent) bloc[0] = introAgent;
    const avant = place > 0 && lignes[place - 1].trim() ? [""] : [];
    lignes.splice(place, 0, ...avant, ...bloc, "");
  }
  return lignes.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}

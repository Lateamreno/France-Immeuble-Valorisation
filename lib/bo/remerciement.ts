// Remercier un acquéreur qui a répondu (retour #691, MAV, 17/12) : « dans les
// réponses à traiter, répondre directement depuis le BO au client pour le
// remercier, avec un bouton qui génère le mail automatique. Genre bonjour,
// merci beaucoup pour votre retour, c'est bien noté. » Pur, testé.
import { signatureMail } from "../signature";

/** « RE : <objet reçu> », sans doubler le « RE » ; à défaut, le bien. */
export function objetRemerciement(objetRecu?: string, bien?: string): string {
  const o = (objetRecu ?? "").trim();
  /* Tous les « Re : », « RE: », « TR : » de tête ôtés, puis un seul « RE : ». */
  if (o) return `RE : ${o.replace(/^((re|tr|fw|fwd)\s*:\s*)+/i, "")}`;
  return bien ? `Votre retour — ${bien}` : "Votre retour";
}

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
  const debut = lignes.findIndex((l) => EST_INTRO.test(l));
  let place: number;
  if (debut >= 0) {
    let fin = debut + 1;
    while (fin < lignes.length && EST_PUCE.test(lignes[fin])) fin++;
    /* La ligne vide qui suivait le paragraphe part avec lui. */
    if (fin < lignes.length && !lignes[fin].trim()) fin++;
    lignes.splice(debut, fin - debut);
    place = debut;
  } else {
    const sig = lignes.findIndex((l) => /^Cordialement\b/.test(l.trim()));
    place = sig >= 0 ? sig : lignes.length;
  }
  const bloc = blocAutres(choisis);
  if (bloc.length) {
    const avant = place > 0 && lignes[place - 1].trim() ? [""] : [];
    lignes.splice(place, 0, ...avant, ...bloc, "");
  }
  return lignes.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}

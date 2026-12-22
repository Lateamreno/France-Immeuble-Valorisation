// La relance des acquéreurs intéressés, tant qu'ils n'ont pas fait d'offre —
// les règles, sans réseau (MAV, 22/12/26).
//
// « Il faut relancer les clients quand ils sont intéressés tant qu'ils n'ont
// pas fait d'offre. On peut peut-être préparer un e-mail genre : vous avez
// marqué votre intérêt par e-mail ou RCS pour ce dossier, êtes-vous disponible
// dans la journée pour échanger sur ce dernier ? » — et, à la question « je
// compte aussi ceux qui ont seulement cliqué Télécharger le dossier ? » :
// « oui bien sûr ».
//
// Cadence revue par MAV le 22/12 au soir (voir DELAIS_SUIVANTS).
//
// Jusqu'ici, la relance automatique des dossiers écartait QUICONQUE avait
// répondu (§7.7), intéressés compris : ils ne recevaient que l'e-mail d'office
// « intéressé » (une fois), puis plus rien. Désormais :
//   • l'intérêt : le bouton RCS « Intéressé » ou « Télécharger le dossier »,
//     un SMS « 1 » / « intéressé », ou le bouton « Intéressé » posé à la main
//     sur une réponse (un e-mail ne se reconnaît pas d'office) ;
//   • la cadence (MAV, 22/12 au soir : « pas tous les jours ») : le jour même
//     d'un « Intéressé », le lendemain d'un téléchargement, puis 2 jours,
//     2 jours et 7 jours après le message précédent (une note de l'agent sur
//     ce contact et ce bien fait repartir le compte), puis chaque lundi ; un
//     jour ouvré, de la boîte de l'agent du dossier ;
//   • l'arrêt : une offre, un refus, une visite (la proposition n'est plus
//     « Envoyée »), « pas intéressé », relances coupées, contact supprimé,
//     bien qui n'est plus à proposer — et une nouvelle réponse de sa part sur
//     ce dossier depuis notre dernier message : il est en conversation avec
//     l'agent, la machine se tait.
//
// C'est une exception voulue par MAV à la validation humaine avant tout envoi
// (§7.1), sous l'interrupteur des relances automatiques.
import { dateParis } from "./creneau-legal";
import { joursDepuis, premierJourOuvreDeLaSemaine } from "./relances-auto";
import { estInteresse } from "./interesse";
import { signatureMail } from "../signature";

const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const date = (v: unknown) => {
  const s = S(v);
  const t = s ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? new Date(t) : undefined;
};
const plusTard = (...ds: (Date | undefined)[]) =>
  ds.filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];

/**
 * La cadence (MAV, 22/12 : « pas relancés tous les jours : le jour même quand
 * il indique un intérêt, le lendemain du téléchargement, puis J+2, J+2, J+7 ») :
 * le premier message part le jour même d'un « Intéressé » (c'est l'e-mail
 * d'office de `passageInteresses`, ou à défaut le premier passage qui suit),
 * le lendemain d'un simple téléchargement ; ensuite 2 jours, encore 2 jours,
 * puis 7 jours après le message précédent ; au-delà, chaque lundi, tant qu'il
 * n'a pas fait d'offre.
 */
export const DELAIS_SUIVANTS = [2, 2, 7] as const;
export const ECART_HEBDO = 6;

/** Une réponse connue sur ce dossier (fi_reponse). */
export type ReponseDossier = { le: string; canal: string; texte?: string | null };

export type Interet = { le: string; canal: "rcs_interesse" | "rcs_dossier" | "sms" | "manuel"; seulementDossier: boolean };

/**
 * La marque d'intérêt la plus récente sur une proposition : ses propres champs
 * (`rcs_interesse_le`, `rcs_dossier_le`, `interet_le` posé à la main) et ses
 * réponses (bouton RCS, SMS « 1 » / « intéressé »). `seulementDossier` : la
 * personne n'a fait que télécharger le dossier, elle ne s'est pas dite
 * intéressée — le message n'est pas le même.
 */
export function marqueInteret(p: Record<string, unknown>, reponses: ReponseDossier[]): Interet | undefined {
  const marques: { le: Date; canal: Interet["canal"] }[] = [];
  const pousser = (v: unknown, canal: Interet["canal"]) => { const d = date(v); if (d) marques.push({ le: d, canal }); };
  pousser(p.rcs_interesse_le, "rcs_interesse");
  pousser(p.rcs_dossier_le, "rcs_dossier");
  pousser(p.interet_le, "manuel");
  for (const r of reponses) {
    if (r.canal === "rcs_interesse") pousser(r.le, "rcs_interesse");
    else if (r.canal === "rcs_dossier") pousser(r.le, "rcs_dossier");
    else if (r.canal === "sms" && estInteresse("sms", r.texte)) pousser(r.le, "sms");
  }
  if (!marques.length) return undefined;
  marques.sort((a, b) => b.le.getTime() - a.le.getTime());
  return {
    le: marques[0].le.toISOString(), canal: marques[0].canal,
    seulementDossier: marques.every((m) => m.canal === "rcs_dossier"),
  };
}

/** Les relances d'intérêt déjà parties sur une proposition. */
export function relancesInteret(p: Record<string, unknown>): { le: string }[] {
  const l = p.interet_relances;
  return Array.isArray(l) ? l.filter((x): x is { le: string } => !!x && typeof x === "object" && !!S((x as { le?: unknown }).le)) : [];
}

export type EtapeInteret = { n: number; depuis: string; hebdo: boolean };

/**
 * Le message d'intérêt dû aujourd'hui, ou la raison de n'en rien faire.
 * `nosMessages` : nos envois sur ce dossier depuis l'intérêt hors relances
 * d'intérêt (l'e-mail d'office « intéressé », une réponse de l'agent) ;
 * `notesAgent` : les suivis écrits par un agent sur ce contact et ce bien. Le
 * bien, l'offre et le contact sont vérifiés par le serveur.
 */
export function etapeInteret(
  p: Record<string, unknown>,
  interet: Interet | undefined,
  reponses: ReponseDossier[],
  maintenant: Date,
  autres: { nosMessages?: string[]; notesAgent?: string[] } = {},
): EtapeInteret | { raison: string } {
  if (!interet) return { raison: "pas de marque d'intérêt" };
  if (String(p.Statut ?? "") !== "Envoyée") return { raison: `statut « ${String(p.Statut ?? "")} »` };
  if (p.stop_relances_yn === true) return { raison: "relances coupées" };
  if (!S(p.mail_adresse)) return { raison: "sans adresse e-mail" };
  const debut = date(interet.le)!;
  /* Nos messages sur ce dossier depuis sa marque d'intérêt, dans l'ordre. */
  const messages = [...relancesInteret(p).map((r) => r.le), ...(autres.nosMessages ?? [])]
    .map(date).filter((d): d is Date => !!d && d.getTime() >= debut.getTime() - 60_000)
    .sort((a, b) => a.getTime() - b.getTime());
  const dernier = messages[messages.length - 1];
  const ref = plusTard(debut, dernier, ...(autres.notesAgent ?? []).map(date))!;
  /* Il a écrit depuis notre dernier message sur ce dossier (ou depuis sa marque
     d'intérêt) : la conversation est entre ses mains et celles de l'agent. */
  const depuisNous = dernier ?? debut;
  const ecrit = reponses.find((r) => {
    const d = date(r.le);
    if (!d || d.getTime() <= depuisNous.getTime() + 60_000) return false;
    /* Un clic RCS de plus n'est pas une conversation : c'est encore de l'intérêt. */
    return !["rcs_interesse", "rcs_dossier"].includes(r.canal) && !(r.canal === "sms" && estInteresse("sms", r.texte));
  });
  if (ecrit) return { raison: `a répondu depuis (${ecrit.canal})` };
  if (dernier && dateParis(dernier) >= dateParis(maintenant)) return { raison: "déjà écrit aujourd'hui" };
  const jours = joursDepuis(ref, maintenant);
  const n = messages.length;
  if (n === 0) {
    /* Le premier : le jour même d'un « Intéressé », le lendemain d'un téléchargement. */
    const delai = interet.seulementDossier ? 1 : 0;
    if (jours < delai) return { raison: "téléchargé aujourd'hui : premier message demain" };
    return { n: 1, depuis: ref.toISOString(), hebdo: false };
  }
  if (n <= DELAIS_SUIVANTS.length) {
    const delai = DELAIS_SUIVANTS[n - 1];
    if (jours < delai) return { raison: `J+${jours} : prochain message à J+${delai}` };
    return { n: n + 1, depuis: ref.toISOString(), hebdo: false };
  }
  if (!premierJourOuvreDeLaSemaine(maintenant)) return { raison: "relance hebdomadaire : le lundi" };
  if (jours < ECART_HEBDO) return { raison: `relancé il y a ${jours} jour${jours > 1 ? "s" : ""}` };
  return { n: n + 1, depuis: ref.toISOString(), hebdo: true };
}

/* --------------------------------------------------------- Le message */

export type DossierInteret = {
  /** « Grigny (91), 725 m², 8,4 %, 1,6 M€ HAI ». */
  resume: string;
  /** « Immeuble de Grigny (91) - 8,4 % - 1,6 M€ ». */
  court?: string;
  lien?: string;
  seulementDossier: boolean;
};

const phraseDossier = (d: DossierInteret) => `${d.resume}${d.lien ? `. Dossier, photos et plans : ${d.lien}` : "."}`;

/** L'objet : celui du dossier pour un seul, le nombre de dossiers sinon. */
export function objetInteret(ds: DossierInteret[]): string {
  if (ds.length === 1) return `Re : ${(ds[0].court ?? "").trim() || ds[0].resume.split(",")[0].trim()}`;
  return `Re : Vos ${ds.length} dossiers en cours`;
}

/**
 * Le texte de MAV (22/12) : « vous avez marqué votre intérêt […] pour ce
 * dossier. Êtes-vous disponible dans la journée pour échanger sur ce
 * dernier ? ». Pour qui n'a fait que télécharger le dossier : « vous avez
 * consulté le dossier ». Plusieurs dossiers : numérotés, comme les relances.
 */
export function messageInteret(
  politesse: string | undefined,
  ds: DossierInteret[],
  agent?: { nom?: string; tel?: string },
): string {
  const un = ds.length === 1;
  const tousTelecharges = ds.every((d) => d.seulementDossier);
  const intro = un
    ? (ds[0].seulementDossier
      ? `Vous avez consulté le dossier de ${phraseDossier(ds[0])}`
      : `Vous avez marqué votre intérêt pour le dossier de ${phraseDossier(ds[0])}`)
    : `${tousTelecharges ? "Vous avez consulté" : "Vous avez marqué votre intérêt pour"} ces ${ds.length} dossiers :`;
  return [
    `${(politesse ?? "").trim() || "Bonjour"},`,
    "",
    intro,
    ...(un ? [] : ["", ds.map((d, k) => `  ${k + 1}. ${phraseDossier(d)}`).join("\n")]),
    "",
    un
      ? "Êtes-vous disponible dans la journée pour échanger sur ce dernier ?"
      : "Êtes-vous disponible dans la journée pour échanger à leur sujet ? Pour me répondre sur l'un d'eux, il suffit d'indiquer son numéro.",
    "",
    ...signatureMail({ nom: agent?.nom, tel: agent?.tel }),
  ].join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}

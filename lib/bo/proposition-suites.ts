/**
 * Ce qu'une proposition est devenue : une visite, une offre.
 *
 * MAV, 23/11/26 (retours #629 et #630) : « ce client a fait une offre : à côté
 * de "Proposition du 16/11/26" ce serait bien d'indiquer que le client a fait
 * une offre et à combien. Genre "Offre à 450 k€ le xx/xx/xxxx" » ; « de la même
 * façon, afficher ceux qui ont visité : "Visite (prévue / effectuée) le
 * xx/xx/xxxx" ».
 *
 * La visite et l'offre vivent dans leurs propres fiches (`bo_visite`,
 * `bo_offre`), rattachées au contact et à l'immeuble — pas à la proposition.
 * On les rapproche ici par le couple contact + immeuble, et la carte de la
 * proposition n'a plus qu'à écrire la phrase.
 *
 * Fichier pur, sans import : c'est ce qui le rend testable.
 */

type Doc = Record<string, unknown>;

export type Suites = {
  /** « Offre à 450 k€ le 18/11/26 », avec son issue quand elle en a une. */
  offre?: string;
  /** « Visite effectuée le 20/11/26 », « Visite prévue le 02/12/26 ». */
  visite?: string;
  /** La visite pas encore marquée effectuée ni annulée : la carte l'ouvre d'un
   *  clic pour la dire effectuée, avec son retour (MAV, 09/12, retour #664). */
  visiteOuverte?: VisiteOuverte;
  /** La date de la dernière visite ou offre (ISO) : elle fait remonter la
   *  proposition en tête, comme un retour écrit (MAV, 11/12, retour #673). */
  suiteLe?: string;
};

export type VisiteOuverte = { id: string; immeubleId: string; date?: string };

const liste = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String).filter(Boolean) : typeof v === "string" && v ? [v] : [];
const texte = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** « 18/11/26 » depuis une date ISO, lue telle qu'elle est écrite (pas de fuseau). */
export function jourCourt(iso: unknown): string | undefined {
  const s = texte(iso);
  const m = s && /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : undefined;
}

/** « 450 k€ », « 1,25 M€ » — la façon dont un prix se dit au téléphone. */
export function montantCourt(n: unknown): string | undefined {
  if (typeof n !== "number" || !(n > 0)) return undefined;
  if (n >= 1_000_000) {
    const m = Math.round(n / 10_000) / 100;
    return `${String(m).replace(".", ",")} M€`;
  }
  return `${Math.round(n / 1000)} k€`;
}

/** L'issue d'une offre, quand elle en a une : rien tant qu'elle est en cours. */
function issueOffre(statut: string | undefined): string {
  const s = (statut ?? "").toLowerCase();
  if (s.startsWith("refus")) return " — refusée";
  if (s.startsWith("vendu")) return " — vendu";
  if (s.startsWith("contre")) return " — contre-offre";
  if (s.startsWith("accept") || s.startsWith("vente") || s.startsWith("compromis")) return " — acceptée";
  return "";
}

/** « Offre à 450 k€ le 18/11/26 — acceptée ». Le prix est celui de l'offre, honoraires inclus. */
export function mentionOffre(o: Doc): string {
  const prix = montantCourt(o.prix_hai) ?? montantCourt(o.prix_nv);
  const le = jourCourt(o.date) ?? jourCourt(o["Created Date"]);
  return `Offre${prix ? ` à ${prix}` : ""}${le ? ` le ${le}` : ""}${issueOffre(texte(o.Statut))}`;
}

/**
 * « Visite effectuée le … », « Visite prévue le … » ; rien pour une visite
 * annulée. Une visite dont la date est passée et que personne n'a marquée
 * « effectuée » ne se dit pas « prévue » : on ne sait pas si elle a eu lieu.
 */
export function mentionVisite(v: Doc, aujourdhui = new Date().toISOString().slice(0, 10)): string | undefined {
  const s = (texte(v.Statut) ?? "").toLowerCase();
  if (s.startsWith("annul")) return undefined;
  const le = jourCourt(v.date);
  if (s.startsWith("effectu")) return `Visite effectuée${le ? ` le ${le}` : ""}`;
  const jour = texte(v.date)?.slice(0, 10);
  if (jour && jour < aujourdhui) return `Visite du ${le} — à confirmer`;
  return `Visite prévue${le ? ` le ${le}` : ""}`;
}

export const cleSuite = (contactId: string, immeubleId: string) => `${contactId}|${immeubleId}`;

/** Le motif qui sort une proposition des relances (MAV, 24/11/26 : « dès
 *  qu'il fait une offre il est décoché des relances automatiques »). */
export const MOTIF_OFFRE_DEPOSEE = "Offre déposée";

/**
 * Les couples contact + immeuble qui ont une offre, quelle qu'en soit l'issue :
 * celui qui a fait une offre sur un bien n'y est plus relancé — acceptée, on
 * est en vente ; en cours ou refusée, c'est une négociation, pas une relance.
 */
export function couplesAvecOffre(offres: Doc[]): Set<string> {
  const out = new Set<string>();
  for (const o of offres) for (const c of liste(o.ACHETEURs)) for (const im of liste(o.IMMEUBLEs)) out.add(cleSuite(c, im));
  return out;
}

/**
 * Pour chaque couple contact + immeuble : sa dernière offre et sa dernière
 * visite. Une offre peut porter plusieurs acquéreurs et plusieurs immeubles ;
 * une visite, plusieurs visiteurs.
 */
export function suitesDesPropositions(offres: Doc[], visites: Doc[], aujourdhui?: string): Map<string, Suites> {
  const out = new Map<string, Suites>();
  const poser = (cle: string, champ: keyof Suites, valeur: string) => out.set(cle, { ...out.get(cle), [champ]: valeur });
  const parDate = (a: Doc, b: Doc) =>
    String(a.date ?? a["Created Date"] ?? "").localeCompare(String(b.date ?? b["Created Date"] ?? ""));
  // Du plus ancien au plus récent : le dernier écrit gagne.
  const quand = (d: Doc) => texte(d.date) ?? texte(d["Created Date"]);
  const plusTard = (cle: string, le?: string) => {
    if (le && le > (out.get(cle)?.suiteLe ?? "")) poser(cle, "suiteLe", le);
  };
  for (const o of [...offres].sort(parDate)) {
    for (const c of liste(o.ACHETEURs)) for (const im of liste(o.IMMEUBLEs)) {
      poser(cleSuite(c, im), "offre", mentionOffre(o));
      plusTard(cleSuite(c, im), quand(o));
    }
  }
  for (const v of [...visites].sort(parDate)) {
    const m = mentionVisite(v, aujourdhui);
    if (!m) continue;
    const effectuee = (texte(v.Statut) ?? "").toLowerCase().startsWith("effectu");
    for (const c of liste(v.VISITEURs)) for (const im of liste(v.IMMEUBLE)) {
      const cle = cleSuite(c, im);
      const avant: Suites = { ...out.get(cle) };
      delete avant.visiteOuverte;
      const id = texte(v._id);
      const le = quand(v);
      out.set(cle, {
        ...avant,
        ...(le && le > (avant.suiteLe ?? "") ? { suiteLe: le } : {}),
        visite: m,
        ...(effectuee || !id ? {} : { visiteOuverte: { id, immeubleId: im, ...(texte(v.date) ? { date: texte(v.date) } : {}) } }),
      });
    }
  }
  return out;
}

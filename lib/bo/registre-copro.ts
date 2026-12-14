/**
 * Le registre national d'immatriculation des copropriétés (RNIC, Anah), lu
 * pour préremplir la page Copropriété (cadrage du 11/12, MAV : « nombre de
 * lots / syndic / immatriculation préremplis depuis le registre »).
 *
 * Le registre est publié en données ouvertes ; on l'interroge par la
 * plateforme Koumoul (data-fair), qui le rend cherchable par distance autour
 * d'un point. Plusieurs copropriétés peuvent partager une adresse (deux au
 * 74 rue Damrémont) : on en propose plusieurs, celles de la même adresse
 * d'abord, et l'agent choisit. Rien n'est écrit sans lui.
 */

export type CoproRegistre = {
  nom: string;
  adresse: string;
  immatriculation: string;
  lots?: number;
  /** Lots à usage d'habitation, de bureaux ou de commerce : les lots principaux. */
  lotsPrincipaux?: number;
  lotsHabitation?: number;
  syndic?: string;
  reglement?: string;
  construction?: string;
  distance: number;
  memeAdresse: boolean;
};

export const SOURCE_REGISTRE = "Registre national d'immatriculation des copropriétés (Anah)";

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const t = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** « 74 Rue Damrémont » et « 74 r damremont » : même adresse. */
export function cleAdresse(a: string): string {
  return a.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/\b(\d+)\s*(bis|ter|b|t)\b/g, "$1$2")
    .replace(/\b(rue|r)\b/g, "r").replace(/\b(avenue|av)\b/g, "av").replace(/\b(boulevard|bd)\b/g, "bd")
    .replace(/\b(place|pl)\b/g, "pl").replace(/\b(\d{5})\b.*$/, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

const PERIODES: Record<string, string> = {
  AVANT_1949: "avant 1949", DE_1949_A_1960: "1949 à 1960", DE_1961_A_1974: "1961 à 1974",
  DE_1975_A_1993: "1975 à 1993", DE_1994_A_2000: "1994 à 2000", DE_2001_A_2010: "2001 à 2010", A_COMPTER_DE_2011: "depuis 2011",
};

/** Le syndic tel qu'on peut l'écrire : le nom du cabinet, sinon « bénévole ». */
function syndicDe(r: Record<string, unknown>): string | undefined {
  const nom = t(r.raison_sociale_representant);
  if (nom && !/non partag/i.test(nom)) return nom;
  if (/b[ée]n[ée]vole/i.test(t(r.type_syndic) ?? "")) return "Syndic bénévole";
  if (r.syndicat_cooperatif === true) return "Syndicat coopératif";
  return undefined;
}

/** Relit les lignes rendues par le registre, la même adresse d'abord, puis la plus proche. */
export function lireRegistreCopro(lignes: Record<string, unknown>[], adresseBien: string): CoproRegistre[] {
  const cle = cleAdresse(adresseBien);
  return lignes
    .filter((r) => t(r.immatriculation))
    .map((r) => {
      const adresse = t(r.adresse_complete) ?? t(r.adresse) ?? "";
      return {
        nom: t(r.nom_copropriete) ?? "",
        adresse,
        immatriculation: t(r.immatriculation)!,
        lots: n(r.nb_total_lots),
        lotsPrincipaux: n(r.nb_total_lots_usage),
        lotsHabitation: n(r.nb_lots_habitation),
        syndic: syndicDe(r),
        reglement: t(r.date_reglement),
        construction: PERIODES[t(r.periode_construction) ?? ""],
        distance: Math.round(n(r._geo_distance) ?? 0),
        memeAdresse: !!cle && cleAdresse(adresse) === cle,
      };
    })
    .sort((a, b) => Number(b.memeAdresse) - Number(a.memeAdresse) || a.distance - b.distance);
}

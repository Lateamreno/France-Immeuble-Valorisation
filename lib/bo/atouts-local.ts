/**
 * Les atouts d'un local commercial (MAV, 11-14/12/26) : un catalogue fixe de
 * dix-sept repères, chacun avec son picto. L'agent en coche quatre à six sur
 * l'écran « Emplacement commercial » et écrit la valeur ; le dossier les
 * imprime en cases, sur la page « Le local ». Une case cochée sans valeur
 * s'imprime avec son seul libellé (« Climatisation »).
 *
 * Pur et testé (atouts-local.test.mts).
 */

export const ATOUTS = [
  { cle: "vitrine", libelle: "Vitrine", exemple: "4,5 m de linéaire" },
  { cle: "hauteur", libelle: "Hauteur sous plafond", exemple: "3,20 m" },
  { cle: "extraction", libelle: "Extraction", exemple: "conduit en toiture" },
  { cle: "erp", libelle: "ERP", exemple: "5e catégorie, type N" },
  { cle: "places", libelle: "Places assises", exemple: "40" },
  { cle: "pmr", libelle: "Accessibilité", exemple: "PMR conforme" },
  { cle: "reserve", libelle: "Réserve", exemple: "au sous-sol" },
  { cle: "cuisine", libelle: "Cuisine", exemple: "équipée" },
  { cle: "terrasse", libelle: "Terrasse", exemple: "8 places" },
  { cle: "licence", libelle: "Licence", exemple: "IV" },
  { cle: "clim", libelle: "Climatisation", exemple: "réversible" },
  { cle: "rideau", libelle: "Rideau métallique", exemple: "électrique" },
  { cle: "livraison", libelle: "Livraison", exemple: "aire à 20 m" },
  { cle: "lumiere", libelle: "Lumière naturelle", exemple: "verrière" },
  { cle: "angle", libelle: "Situation", exemple: "local d'angle" },
  { cle: "etat", libelle: "État", exemple: "bon état" },
  { cle: "sanitaires", libelle: "Sanitaires", exemple: "2, dont PMR" },
] as const;

export type CleAtout = (typeof ATOUTS)[number]["cle"];
export type AtoutSaisi = { cle: string; valeur?: string };

/** Les atouts cochés, dans l'ordre du catalogue, au plus six (la page n'en tient pas plus). */
export function atoutsDuDossier(saisis: unknown, max = 6): { cle: CleAtout; libelle: string; valeur: string }[] {
  const liste = Array.isArray(saisis) ? (saisis as AtoutSaisi[]) : [];
  const par = new Map(liste.filter((a) => a && typeof a.cle === "string").map((a) => [a.cle, (a.valeur ?? "").trim()]));
  return ATOUTS.filter((a) => par.has(a.cle)).slice(0, max).map((a) => ({ cle: a.cle, libelle: a.libelle, valeur: par.get(a.cle) ?? "" }));
}

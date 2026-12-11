/**
 * Les annonces concurrentes d'un lot (MAV, 10/12/26, retour #667) :
 *
 * « J'aimerais un lien leboncoin et seloger sur chaque ligne des lots avec la
 * recherche préremplie d'un appartement de la même typologie avec + ou - 5 m²
 * autour de sa surface actuelle et dans la même commune à la vente. Ça me
 * permettra de voir directement la concurrence et de voir si sur DVF c'est
 * pareil que les annonces en ligne. »
 *
 * Des liens, rien d'autre : le BO ne lit pas les portails (pas de copie
 * d'annonces), il ouvre leur page de recherche dans un nouvel onglet.
 * Logements seulement (appartement ou maison) : un local, une cave ou un
 * parking n'ont pas de « typologie » à comparer.
 *
 * Fichier pur, sans import : c'est ce qui le rend testable.
 */

export type LieuLot = { ville?: string; cp?: string; insee?: string };
export type LienAnnonces = { cle: "leboncoin" | "seloger"; label: string; href: string; titre: string };

/** Écart de surface autour du lot, en m². */
export const ECART_SURFACE_M2 = 5;

const S = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const slug = (v: string) =>
  v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Appartement ou maison, et son nombre de pièces quand le type le dit. */
export function logementDuLot(lot: Record<string, unknown>): { maison: boolean; pieces?: number } | null {
  const dest = S(lot.Destination);
  const type = S(lot.Type_lot);
  if (dest !== "Logement") return null;
  const maison = /maison/i.test(type);
  if (/studio|chambre/i.test(type)) return { maison, pieces: 1 };
  const p = Number(/T(\d)/i.exec(type)?.[1] ?? 0);
  return p > 0 ? { maison, pieces: p } : { maison };
}

/**
 * Les deux liens d'un lot : même commune, même nature (appartement / maison),
 * même nombre de pièces, surface ± 5 m², à la vente. Rien sans commune ou sans
 * surface : une recherche sur toute la France ne montrerait pas la concurrence.
 */
export function liensConcurrence(lot: Record<string, unknown>, surface: number, lieu: LieuLot): LienAnnonces[] {
  const logement = logementDuLot(lot);
  const ville = S(lieu.ville);
  const cp = S(lieu.cp);
  if (!logement || !ville || !(surface > 0)) return [];
  const min = Math.max(1, Math.floor(surface - ECART_SURFACE_M2));
  const max = Math.ceil(surface + ECART_SURFACE_M2);
  const p = logement.pieces;
  const nature = logement.maison ? "maison" : "appartement";
  const quoi = `${nature}${p ? ` ${p >= 5 ? "5 pièces et plus" : `${p} pièce${p > 1 ? "s" : ""}`}` : ""}, ${min} à ${max} m², ${ville}`;

  const lbc = "https://www.leboncoin.fr/recherche?category=9"
    + `&locations=${encodeURIComponent(cp ? `${ville}_${cp}` : ville)}`
    + `&real_estate_type=${logement.maison ? 1 : 2}`
    + `&square=${min}-${max}`
    + (p ? `&rooms=${p >= 5 ? "5-max" : `${p}-${p}`}` : "");

  /* SeLoger désigne une commune par son code INSEE à six chiffres (le
     département, un zéro, la commune : 92050 → 920050 ; Paris 18e, 75118 →
     750118). Sans code INSEE, la page de la ville, filtres à cocher. */
  const insee = S(lieu.insee);
  const ci = /^\d[\dAB]\d{3}$/i.test(insee) ? `${insee.slice(0, 2)}0${insee.slice(2)}` : "";
  const dep = cp.startsWith("97") || cp.startsWith("98") ? cp.slice(0, 3) : cp.slice(0, 2);
  const seloger = ci
    ? "https://www.seloger.com/list.htm?projects=2"
      + `&types=${logement.maison ? 2 : 1}`
      + `&places=${encodeURIComponent(JSON.stringify([{ ci: Number.isFinite(Number(ci)) ? Number(ci) : ci }]))}`
      + `&surface=${min}%2F${max}`
      + (p ? `&rooms=${p >= 5 ? "5%2C6%2C7%2C8%2C9%2C10" : p}` : "")
      + "&qsVersion=1.0"
    : `https://www.seloger.com/immobilier/achat/immo-${slug(ville)}${dep ? `-${dep}` : ""}/`;

  return [
    { cle: "leboncoin", label: "leboncoin", href: lbc, titre: `Annonces leboncoin : ${quoi}` },
    { cle: "seloger", label: "SeLoger", href: seloger, titre: ci ? `Annonces SeLoger : ${quoi}` : `SeLoger, ventes à ${ville} (filtres à cocher)` },
  ];
}

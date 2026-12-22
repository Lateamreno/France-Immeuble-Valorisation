// La vente au détail (MAV, 18/12/26) : les lots d'un immeuble découpé, les
// appartements et les maisons, loués ou vides, vendus surtout par les
// portails, dans un espace à part du BO. Pur, testé.
//
// Une fiche est « de détail » quand elle est née de la scission d'un immeuble
// (`lot_de`) ou qu'elle a été créée comme telle (`vente_detail`). Elle quitte
// alors le tableau de bord des immeubles (BO Bloc) pour celui du mode Détail,
// et ne part qu'aux recherches qui acceptent les lots (`ok_lots`).

import { situationLot } from "../referentiels";

const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const N = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export function estDetail(im: Record<string, unknown> | null | undefined): boolean {
  if (!im) return false;
  return !!S(im.lot_de) || im.vente_detail === true || im.vente_detail === "true";
}

/** Le rang du statut (« 6 - Commercialisé (all) » → 6). */
export const rangStatut = (v: unknown) => {
  const n = parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) ? n : 0;
};

/**
 * La colonne d'une fiche de lot au tableau de bord Détail (MAV, 18/12 : « une
 * carte par lot dès la commercialisation, sous son immeuble ») :
 *   - jusqu'au statut 5 (pas encore sur les portails) : « Lots à préparer » ;
 *   - au statut 6, une visite dans les 30 derniers jours : « Visites », sinon
 *     « Lots en ligne » ;
 *   - 7, sous offre : « Offres acceptées » ;
 *   - 8 à 10, compromis programmé ou signé, acte programmé : « Compromis » ;
 *   - 11 (vendu), ou archivée « vendu » : « Vendus ».
 * Une fiche archivée pour une autre raison sort du tableau.
 */
export type ColonneLot = "commercialisation" | "d-en-ligne" | "d-visites" | "d-offres" | "d-compromis" | "d-vendus";

export function colonneDuLot(
  im: Record<string, unknown>,
  visites: string[] = [],
  maintenant = new Date(),
): ColonneLot | null {
  const r = rangStatut(im.Statut);
  const motif = `${S(im.Motif_archivage) ?? ""} ${S(im.motif_archivage_txt) ?? ""}`.toLowerCase();
  if (im.archived === true) return /vendu/.test(motif) || r >= 11 ? "d-vendus" : null;
  if (r >= 11) return "d-vendus";
  if (r >= 8) return "d-compromis";
  if (r >= 7) return "d-offres";
  if (r >= 6) {
    const depuis = maintenant.getTime() - 30 * 86_400_000;
    return visites.some((d) => new Date(d).getTime() >= depuis) ? "d-visites" : "d-en-ligne";
  }
  return "commercialisation";
}

/** Ce qui manque à un lot pour partir en ligne : prix, photos, dossier, DPE. */
export function manquesDuLot(x: { prix?: number; photos: number; dossier: boolean; dpeManquant: boolean }): string[] {
  const m: string[] = [];
  if (!x.prix) m.push("prix");
  if (x.photos < 2) m.push("photos");
  if (!x.dossier) m.push("dossier");
  if (x.dpeManquant) m.push("DPE");
  return m;
}

/** Un logement du lot sans DPE (la loi l'exige dans l'annonce d'un logement). */
export function dpeManquant(lots: Record<string, unknown>[]): boolean {
  const logements = lots.filter((l) => /^(logement|habitation)/i.test(String(l.Destination ?? "")));
  return logements.length > 0 && logements.some((l) => !S(l.Type_dpe));
}

/**
 * Le site France Immeuble (MAV, 18/12) : « aucun lot à la découpe, loué ou
 * non, ne doit aller sur notre site, sauf les murs occupés, qui iront dans la
 * partie du site qui correspond aux murs occupés ». Rend la raison de ne pas
 * publier, ou rien.
 */
export function horsSite(im: Record<string, unknown>, lots: Record<string, unknown>[]): string | undefined {
  if (!estDetail(im)) return undefined;
  const commerceLoue = lots.some((l) => {
    const d = String(l.Destination ?? "").toLowerCase();
    if (d !== "commerce") return false;
    /* La règle de l'occupation (#634) : un bail en cours, ou un loyer saisi. */
    return situationLot(l.Type_bail) === "loue" || (N(l.loyer) ?? 0) > 0;
  });
  return commerceLoue ? undefined : "Vente au détail : pas sur le site France Immeuble (seuls les murs occupés y vont).";
}

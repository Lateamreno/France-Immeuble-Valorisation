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

const ANNEXES = new Set(["cave", "parking", "annexe"]);
const principaux = (lots: Record<string, unknown>[]) =>
  lots.filter((l) => !ANNEXES.has(String(l.Destination ?? "").toLowerCase()) && situationLot(l.Type_bail) !== "rattache");
const loue = (l: Record<string, unknown>) => situationLot(l.Type_bail) === "loue" || (N(l.loyer) ?? 0) > 0;

/**
 * Plein Bail, la place de marché des biens loués (MAV, 18/12 : « Plein Bail :
 * les lots loués seulement ») : une fiche de détail n'y va que si un de ses
 * lots principaux est loué. Rend la raison de ne pas publier, ou rien. Un lot
 * qui se libère sort donc de Plein Bail au prochain rapprochement.
 */
export function horsPleinBail(im: Record<string, unknown>, lots: Record<string, unknown>[]): string | undefined {
  if (!estDetail(im)) return undefined;
  return principaux(lots).some(loue) ? undefined : "Vente au détail : Plein Bail ne prend que les lots loués.";
}

/**
 * La publication d'un logement de la vente au détail est bloquée sans DPE
 * (décision du 18/12 : « publication bloquée sans DPE pour un logement » ; la
 * loi l'exige dans toute annonce de vente d'un logement). Deux niveaux :
 *   - `dpeLot` : la classe DPE de chaque logement à l'état locatif, pour toute
 *     publication en ligne (Plein Bail compris) ;
 *   - `dpeAnnonce` : la case « DPE de la case des annonces » (lettre et
 *     consommation) pour SeLoger et Leboncoin, qui veulent les deux.
 */
export function dpeExige(
  im: Record<string, unknown>,
  lots: Record<string, unknown>[],
  annonceComplete: boolean,
): { dpeLot?: string; dpeAnnonce?: string } {
  if (!estDetail(im)) return {};
  const logements = principaux(lots).filter((l) => /^(logement|habitation)/i.test(String(l.Destination ?? "")));
  if (!logements.length) return {};
  return {
    dpeLot: logements.some((l) => !S(l.Type_dpe))
      ? "Logement sans DPE à l'état locatif : une annonce de logement ne part pas sans lui"
      : undefined,
    dpeAnnonce: annonceComplete
      ? undefined
      : "DPE du logement à reporter dans « DPE de la case des annonces » (lettre et consommation) : obligatoire pour l'annonce d'un logement",
  };
}

/**
 * Ce que l'offre d'un lot fait à son immeuble (MAV, 20/11 : « l'immeuble reste
 * proposé en bloc pendant que ses lots sont en vente. À la première offre
 * acceptée sur un lot, le bloc passe sous offre ; ce lot vendu, le bloc est
 * retiré et l'immeuble devient vendu à la découpe »). Rien ne recule : un
 * immeuble que la vente en bloc a déjà fait avancer ne bouge pas.
 */
export function effetSurLImmeuble(
  statutOffre: string,
  immeuble: Record<string, unknown> | null | undefined,
  maintenant: Date,
  lotLibelle?: string,
): Record<string, unknown> | undefined {
  if (!immeuble || immeuble.archived === true) return undefined;
  const r = rangStatut(immeuble.Statut);
  if (statutOffre === "Vendu") {
    if (r > 7 || immeuble.vendu_decoupe) return undefined;
    return {
      Statut: "0 - RETIRé",
      vendu_decoupe: true,
      vendu_decoupe_le: maintenant.toISOString(),
      vendu_decoupe_lot: lotLibelle ?? null,
    };
  }
  if (["Acceptée", "Compromis programmé", "Compromis signé", "Vente prévue"].includes(statutOffre)) {
    if (r !== 5 && r !== 6) return undefined;
    return { Statut: "7 - Sous offre", sous_offre_par_lot: lotLibelle ?? true, sous_offre_par_lot_le: maintenant.toISOString() };
  }
  return undefined;
}

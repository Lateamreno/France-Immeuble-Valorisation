// La vente au détail (MAV, 18/12/26) : les lots d'un immeuble découpé, les
// appartements et les maisons, loués ou vides, vendus « quasi exclusivement
// sur Leboncoin et SeLoger », dans un espace à part du BO, avec une base
// d'acquéreurs séparée. Cadrage : artifact « Vente au détail », validé par
// MAV le 18/12 (« Valider et lancer »). Pur, testé.
//
// Une fiche est « de détail » quand elle est née de la scission d'un immeuble
// (`lot_de`) ou qu'elle a été créée comme telle (`vente_detail` : une maison,
// un appartement vendu seul). Elle quitte alors le tableau de bord des
// immeubles pour celui de la vente au détail.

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

export const ETAPES = [
  { cle: "preparer", titre: "À préparer" },
  { cle: "en_ligne", titre: "En ligne" },
  { cle: "visites", titre: "Visites" },
  { cle: "offre", titre: "Offre · compromis" },
  { cle: "vendu", titre: "Vendu" },
] as const;
export type Etape = (typeof ETAPES)[number]["cle"];

export type LotDetail = {
  id: string;
  /** L'immeuble d'où vient le lot, absent pour une maison vendue seule. */
  lotDe?: string;
  libelle: string;
  statut: number;
  archive: boolean;
  /** Prix HAI de la fiche. */
  prix?: number;
  /** Prix de l'offre vendue, s'il y en a une. */
  prixVendu?: number;
  photos: number;
  dossier: boolean;
  /** Un logement sans DPE sur ses lots (la loi l'exige dans l'annonce). */
  dpeManquant: boolean;
  loue: boolean;
  /** Visites non annulées : dates ISO. */
  visites: string[];
};

/** Où en est le lot. */
export function etapeDetail(l: LotDetail, maintenant = new Date()): Etape {
  if (l.statut >= 11 || l.prixVendu !== undefined) return "vendu";
  if (l.statut >= 7) return "offre";
  if (l.statut >= 5) {
    const depuis = maintenant.getTime() - 30 * 86_400_000;
    return l.visites.some((d) => new Date(d).getTime() >= depuis) ? "visites" : "en_ligne";
  }
  return "preparer";
}

/** Ce qui manque à un lot pour partir en ligne. */
export function manques(l: LotDetail): string[] {
  const m: string[] = [];
  if (!l.prix) m.push("prix");
  if (l.photos < 2) m.push("photos");
  if (!l.dossier) m.push("dossier");
  if (l.dpeManquant) m.push("DPE");
  return m;
}

export type OperationDetail = {
  /** L'immeuble parent, ou la fiche elle-même pour un bien vendu seul. */
  id: string;
  titre: string;
  sousTitre?: string;
  /** Une maison ou un appartement vendu seul, sans immeuble parent. */
  seul: boolean;
  lots: (LotDetail & { etape: Etape; manques: string[] })[];
  totaux: { lots: number; vendus: number; enLigne: number; offres: number; realise: number; vise: number };
};

/**
 * Les fiches réunies par opération : un immeuble et ses lots, ou un bien vendu
 * seul. Une opération dont tous les lots sont vendus et archivés reste
 * affichée (elle sort quand l'immeuble parent est archivé : à l'appelant).
 */
export function regrouperOperations(
  lots: LotDetail[],
  parents: Map<string, { titre: string; sousTitre?: string }>,
  maintenant = new Date(),
): OperationDetail[] {
  const groupes = new Map<string, OperationDetail>();
  for (const l of lots) {
    const cle = l.lotDe ?? l.id;
    let g = groupes.get(cle);
    if (!g) {
      const p = l.lotDe ? parents.get(l.lotDe) : undefined;
      g = {
        id: cle,
        titre: p?.titre ?? l.libelle,
        sousTitre: p?.sousTitre,
        seul: !l.lotDe,
        lots: [],
        totaux: { lots: 0, vendus: 0, enLigne: 0, offres: 0, realise: 0, vise: 0 },
      };
      groupes.set(cle, g);
    }
    const etape = etapeDetail(l, maintenant);
    g.lots.push({ ...l, etape, manques: etape === "preparer" ? manques(l) : [] });
    const t = g.totaux;
    t.lots++;
    t.vise += l.prix ?? 0;
    if (etape === "vendu") { t.vendus++; t.realise += l.prixVendu ?? l.prix ?? 0; }
    if (etape === "en_ligne" || etape === "visites") t.enLigne++;
    if (etape === "offre") t.offres++;
  }
  for (const g of groupes.values()) g.lots.sort((a, b) => a.libelle.localeCompare(b.libelle, "fr", { numeric: true }));
  /* Les opérations les plus avancées d'abord, puis par nom. */
  return [...groupes.values()].sort((a, b) =>
    (b.totaux.offres + b.totaux.enLigne) - (a.totaux.offres + a.totaux.enLigne) || a.titre.localeCompare(b.titre, "fr"));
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

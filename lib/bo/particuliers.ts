// La base des acquéreurs particuliers (vente au détail, MAV 18/12/26). Pur, testé.
//
// « Faut vraiment que ce soit séparé » : ce ne sont pas des acheteurs
// d'immeubles, ils achètent un appartement, une maison ou un local pour y
// habiter ou pour le louer, rarement deux fois. Une recherche de particulier
// (`particulier: true` sur `bo_recherche`) ne reçoit que des fiches de la
// vente au détail, et un contact de cette base (`particulier: true` sur
// `bo_contact`) ne reçoit aucune communication France Immeuble : ni campagne,
// ni salve d'immeuble, ni relance automatique. Base gardée trois ans après le
// dernier échange (MAV, 18/12).
//
// Les critères viennent de la maquette du 18/12 (« penser acquéreur de lots
// individuels ») : type de bien, chambres, étage, extérieur, cave, parking,
// budget, surface — ni rendement ni occupation. Le BO ne sait pas tout d'un
// lot (balcon, ascenseur) : ce qu'il ne sait pas n'écarte rien, la carte le
// dit « à vérifier ».

import { situationLot } from "../referentiels";

const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const N = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v
  : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);
const A = (v: unknown) => (Array.isArray(v) ? (v as unknown[]).map(String).filter(Boolean) : []);
const vrai = (v: unknown) => v === true || v === "true";

export const TYPES_BIEN = [
  { cle: "appartement", label: "Appartement" },
  { cle: "maison", label: "Maison" },
  { cle: "local", label: "Local commercial" },
] as const;
export type TypeBien = (typeof TYPES_BIEN)[number]["cle"];

export const PROJETS = [
  { cle: "habiter", label: "Pour y habiter" },
  { cle: "louer", label: "Pour louer" },
] as const;
export type Projet = (typeof PROJETS)[number]["cle"];

/** « au moins » : 0 = un studio suffit. */
export const CHAMBRES = [
  { n: 0, label: "Studio" }, { n: 1, label: "1" }, { n: 2, label: "2" }, { n: 3, label: "3" }, { n: 4, label: "4 et +" },
] as const;

export const EXTERIEURS = ["Balcon", "Terrasse", "Jardin"] as const;
export const ANNEXES = ["Cave", "Parking"] as const;
export const FINANCEMENTS = [
  { cle: "accord", label: "Accord de principe de la banque" },
  { cle: "comptant", label: "Achat comptant" },
] as const;

/** Ce que le BO sait d'une fiche de détail, lu sur ses lots. */
export type BienDetail = {
  type?: TypeBien;
  /** Le nombre de chambres (T3 → 2, studio → 0). Absent : on ne sait pas. */
  chambres?: number;
  /** L'étage du lot principal (0 = rez-de-chaussée, -1 = sous-sol). */
  etage?: number;
  loue?: boolean;
  cave: boolean;
  parking: boolean;
  /** Un type « + ext » à l'état locatif : un balcon, une terrasse ou un jardin. */
  exterieur: boolean;
  surface?: number;
};

const ANNEXE = /^(cave|parking|annexe)$/i;

/** « T3 », « Duplex T3 », « T3 + ext » → 2 chambres ; « Studio », « T1 », « Chambre » → 0. */
export function chambresDuType(typeLot: unknown): number | undefined {
  const t = S(typeLot)?.toLowerCase();
  if (!t) return undefined;
  if (/studio|chambre|^t1\b/.test(t)) return 0;
  const m = /\bt(\d+)\b/.exec(t);
  if (m) return Math.max(0, Number(m[1]) - 1);
  return undefined;
}

/** « 0 », « RDC », « RDJ » → 0 ; « 1er » → 1 ; « 104 » (un numéro saisi là) → rien. */
export function etageDe(v: unknown): number | undefined {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return undefined;
  if (/^rd[cj]/.test(s)) return 0;
  const m = /^(-?\d+)/.exec(s);
  if (!m) return undefined;
  const n = Number(m[1]);
  return n >= -3 && n <= 60 ? n : undefined;
}

export function detailDesLots(lots: Record<string, unknown>[]): BienDetail {
  const principaux = lots.filter((l) => !ANNEXE.test(S(l.Destination) ?? "") && situationLot(l.Type_bail) !== "rattache" && S(l.Destination));
  const p = principaux[0];
  const dest = S(p?.Destination)?.toLowerCase() ?? "";
  const tl = S(p?.Type_lot)?.toLowerCase() ?? "";
  const type: TypeBien | undefined = !p ? undefined
    : /^(commerce|bureau|logistique)/.test(dest) ? "local"
    : tl.includes("maison") ? "maison"
    : /^(logement|habitation)/.test(dest) ? "appartement" : undefined;
  const surf = principaux.reduce((s, l) => s + (N(l.surface_carrez) || N(l.surface_sol) || 0), 0);
  return {
    type,
    chambres: p && type !== "local" ? chambresDuType(p.Type_lot) : undefined,
    etage: p ? etageDe(p.etage) : undefined,
    loue: principaux.length ? principaux.some((l) => situationLot(l.Type_bail) === "loue" || (N(l.loyer) ?? 0) > 0) : undefined,
    cave: lots.some((l) => /cave/i.test(S(l.Destination) ?? "") || /cave/i.test(S(l.Type_lot) ?? "")),
    parking: lots.some((l) => /parking|box/i.test(S(l.Destination) ?? "") || /parking|box/i.test(S(l.Type_lot) ?? "")),
    exterieur: principaux.some((l) => /\+\s*ext/i.test(S(l.Type_lot) ?? "")),
    surface: surf > 0 ? surf : undefined,
  };
}

export const estRechercheParticulier = (r: Record<string, unknown> | null | undefined) => !!r && vrai(r.particulier);
export const estContactParticulier = (c: Record<string, unknown> | null | undefined) => !!c && vrai(c.particulier);

const dansFourchette = (v: number | undefined, min: unknown, max: unknown) => {
  const a = N(min), b = N(max);
  if (v === undefined) return true;
  if (a !== undefined && v < a) return false;
  if (b !== undefined && v > b) return false;
  return true;
};

export type BienParticulier = { prix?: number; travaux?: number; detail?: BienDetail };

/**
 * Une fiche de détail convient-elle à la recherche d'un particulier ?
 * La géographie se juge à part (`geoOk` de matching.ts, la même que pour les
 * immeubles). Ce que la fiche ne dit pas (étage, chambres…) n'écarte rien.
 */
export function convientAuParticulier(r: Record<string, unknown>, bien: BienParticulier): boolean {
  const d = bien.detail;
  if (!dansFourchette(bien.prix, r.prix_min, r.prix_max)) return false;
  if (!dansFourchette(d?.surface, r.surface_min, r.surface_max)) return false;
  const types = A(r.types_bien);
  if (types.length && d?.type && !types.includes(d.type)) return false;
  const ch = N(r.chambres_min);
  if (ch !== undefined && d?.chambres !== undefined && d.chambres < ch) return false;
  if (vrai(r.pas_rdc) && d?.etage !== undefined && d.etage <= 0) return false;
  const annexes = A(r.annexes).map((x) => x.toLowerCase());
  if (d && annexes.includes("cave") && !d.cave) return false;
  if (d && annexes.includes("parking") && !d.parking) return false;
  /* Un logement loué ne se visite pas pour y habiter demain : il ne part qu'à
     qui veut louer, ou à qui l'accepte (case « Accepte un logement loué »). */
  if (d?.loue && S(r.projet) !== "louer" && !vrai(r.accepte_loue)) return false;
  if (vrai(r.sans_travaux) && (N(bien.travaux) ?? 0) > 0) return false;
  return true;
}

/** Ce qu'il faut vérifier à la main : demandé, mais pas lisible sur la fiche. */
export function aVerifier(r: Record<string, unknown>, d: BienDetail | undefined): string[] {
  const out: string[] = [];
  const ext = A(r.exterieurs);
  if (ext.length && !d?.exterieur) out.push(ext.join(" ou ").toLowerCase());
  if (vrai(r.ascenseur)) out.push("ascenseur");
  if (vrai(r.dernier_etage)) out.push("dernier étage");
  if (vrai(r.pas_rdc) && d?.etage === undefined) out.push("étage");
  if (N(r.chambres_min) !== undefined && d?.chambres === undefined) out.push("chambres");
  return out;
}

/** Les puces d'une carte de recherche de particulier. */
export function pucesParticulier(r: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (vrai(r.pas_rdc)) out.push("Pas de RDC");
  if (vrai(r.ascenseur)) out.push("Ascenseur");
  if (vrai(r.dernier_etage)) out.push("Dernier étage");
  out.push(...A(r.exterieurs), ...A(r.annexes));
  if (vrai(r.sans_travaux)) out.push("Sans travaux");
  if (vrai(r.accepte_loue)) out.push("Accepte loué");
  const f = S(r.financement);
  if (f === "accord") out.push("Accord bancaire");
  if (f === "comptant") out.push("Comptant");
  return out;
}

export function libelleChambres(v: unknown): string | undefined {
  const n = N(v);
  if (n === undefined) return undefined;
  if (n === 0) return "Studio et +";
  return n >= 4 ? "4 et +" : `${n} et +`;
}

/* ---------- Conservation : trois ans après le dernier échange ---------- */

export const ANNEES_CONSERVATION = 3;

const jour = (v: unknown) => {
  const s = S(v);
  if (!s) return undefined;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : undefined;
};

/** La date du dernier échange : la plus récente des dates connues (création,
 *  proposition, réponse, note de suivi, e-mail reçu…). */
export function dernierEchange(dates: unknown[]): string | undefined {
  const ts = dates.map(jour).filter((t): t is number => t !== undefined);
  return ts.length ? new Date(Math.max(...ts)).toISOString() : undefined;
}

/** Gardé jusqu'au … (même jour, trois ans plus tard). */
export function gardeJusquAu(dernier: string | undefined): string | undefined {
  const t = jour(dernier);
  if (t === undefined) return undefined;
  const d = new Date(t);
  d.setUTCFullYear(d.getUTCFullYear() + ANNEES_CONSERVATION);
  return d.toISOString();
}

export function aEffacer(dernier: string | undefined, maintenant: Date): boolean {
  const g = gardeJusquAu(dernier);
  return !!g && Date.parse(g) <= maintenant.getTime();
}

/** Ce qui reste d'une fiche effacée : rien qui identifie la personne. */
export const CHAMPS_IDENTITE = [
  "prénom", "Civilité", "email", "email_alt", "portable", "portable_formatted", "fixe", "fixe_formatted",
  "remarques", "adresse_geo", "date_naissance", "lieu_naissance_geo", "cni", "searchfield",
] as const;

export function patchEffacement(maintenant: Date): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  for (const k of CHAMPS_IDENTITE) p[k] = null;
  return {
    ...p,
    nom: "Particulier effacé",
    notif_email: false,
    notif_sms: false,
    archived: true,
    motif_archivage: `Effacé : ${ANNEES_CONSERVATION} ans sans échange`,
    date_archivage: maintenant.toISOString(),
    efface_le: maintenant.toISOString(),
  };
}

// Le dossier d'un logement vide vendu seul (MAV, 18/12/26 : « comme celui d'un
// lot de copropriété, mais pour un logement vide ni locataire ni état
// financier — axé sur les photos, la proximité des commerces et écoles, les
// plans ; la taxe foncière passe dans la partie copropriété, avec les
// charges » ; « la page Copropriété et les Conditions fusionnent en
// Conditions financières et copropriété, qui récapitule tout »). Pur, testé.

import type { Caracteristiques } from "./caracteristiques";
import { situationLot } from "../referentiels";
import type { PointQuartier, ReleveQuartier } from "./quartier";

type Doc = Record<string, unknown>;
const S = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const N = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v
  : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);
const fr = (n: number, d = 0) => n.toLocaleString("fr-FR", { maximumFractionDigits: d }).replace(/\u202f/g, " ");

const ANNEXE = /^(cave|parking|annexe)$/i;
const principaux = (lots: Doc[]) =>
  lots.filter((l) => S(l.Destination) && !ANNEXE.test(S(l.Destination)) && situationLot(l.Type_bail) !== "rattache");
const loue = (l: Doc) => situationLot(l.Type_bail) === "loue" || (N(l.loyer) ?? 0) > 0;

/**
 * Le dossier est-il celui d'un logement vide vendu seul ? Un bien en
 * copropriété (ou une fiche de la vente au détail) dont tous les lots
 * principaux sont des logements, et aucun loué. Un logement loué garde le
 * dossier de l'investisseur (état locatif, rendement).
 */
export function estLogementVide(im: Doc, lots: Doc[]): boolean {
  return estLogementSeul(im, lots) && !principaux(lots).some(loue);
}

/**
 * Un logement vendu seul, loué ou non : un bien en copropriété ou une fiche de
 * la vente au détail dont tous les lots principaux sont des logements. Ouvre
 * l'onglet « Le logement » (caractéristiques des annonces, 28/12).
 */
export function estLogementSeul(im: Doc, lots: Doc[]): boolean {
  const detail = !!S(im.lot_de) || im.vente_detail === true || im.vente_detail === "true";
  if (im.en_copropriete !== true && !detail) return false;
  const p = principaux(lots);
  if (p.length === 0) return false;
  return p.every((l) => /^(logement|habitation)/i.test(S(l.Destination)));
}

/** Les seuils du DPE (décret de 2021, énergie primaire, kWh/m²/an). */
const SEUILS_DPE: Record<string, string> = {
  A: "moins de 70", B: "de 71 à 110", C: "de 111 à 180", D: "de 181 à 250",
  E: "de 251 à 330", F: "de 331 à 420", G: "plus de 420",
};

/** « D — consommation de 181 à 250 kWh/m²/an », et ce que la loi en dit pour F et G. */
export function dpeExplique(lettre: unknown): string | undefined {
  const l = S(lettre).toUpperCase().slice(0, 1);
  if (!SEUILS_DPE[l]) return undefined;
  const base = `${l} — consommation ${SEUILS_DPE[l]} kWh/m²/an`;
  if (l === "G") return `${base} ; ne peut plus être mis en location depuis 2025`;
  if (l === "F") return `${base} ; ne pourra plus être mis en location à partir de 2028`;
  return base;
}

/** « 2e étage », « Rez-de-chaussée », « 1er étage ». */
export function etageLisible(v: unknown): string | undefined {
  const s = S(v).toLowerCase();
  if (!s) return undefined;
  if (/^rd[cj]/.test(s) || s === "0") return "Rez-de-chaussée";
  const n = parseInt(s, 10);
  if (!Number.isFinite(n) || n < -3 || n > 60) return undefined;
  if (n < 0) return "Sous-sol";
  return n === 1 ? "1er étage" : `${n}e étage`;
}

/** « T3 » → « 3 pièces · 2 chambres » ; « Studio » → « Studio ». */
export function pieces(typeLot: unknown): string | undefined {
  const t = S(typeLot);
  if (!t) return undefined;
  if (/studio/i.test(t)) return "Studio";
  const m = /\bT(\d+)\b/i.exec(t);
  if (!m) return t;
  const n = Number(m[1]);
  if (n <= 1) return "1 pièce";
  return `${n} pièces · ${n - 1} chambre${n - 1 > 1 ? "s" : ""}`;
}

/** Ce que l'agent saisit sur la fiche (onglet « Le logement », 23/12 ; les
 *  caractéristiques des portails s'y ajoutent le 28/12). */
export type InfosLogement = Caracteristiques & {
  /** Orientations des pièces principales : « Sud », « Ouest »… */
  exposition?: string[];
  traversant?: boolean;
  /** « Sur cour », « Sur rue »… */
  donne_sur?: string;
  vue?: string;
  /** Un mot de l'agent sur les écoles et les commerces, imprimé sous le tableau. */
  quotidien_note?: string;
};

export const ORIENTATIONS = ["Nord", "Nord-Est", "Est", "Sud-Est", "Sud", "Sud-Ouest", "Ouest", "Nord-Ouest"] as const;
export const DONNE_SUR = ["Sur cour", "Sur rue", "Sur rue et cour", "Sur jardin", "Dégagée"] as const;

export const infosLogementDe = (im: Doc): InfosLogement =>
  im.logement && typeof im.logement === "object" && !Array.isArray(im.logement) ? (im.logement as InfosLogement) : {};

/** « Sud-Ouest, traversant » ; dans l'ordre de la rose des vents. */
export function expositionEnClair(i: InfosLogement): string | undefined {
  const o = ORIENTATIONS.filter((x) => (i.exposition ?? []).includes(x));
  const t = [o.join(" et "), i.traversant ? (o.length ? "traversant" : "Traversant") : ""].filter(Boolean).join(", ");
  return t || undefined;
}

/** Minutes à pied (80 m par minute, comme les repères de l'emplacement). */
export const minutesAPied = (m: number) => Math.max(1, Math.round(m / 80));
const aPied = (m: number) => `${minutesAPied(m)} min à pied`;

/** Le rayon des comptes « autour » : 300 m, cinq minutes à pied. */
export const RAYON_QUOTIDIEN = 300;

/**
 * « Au quotidien » : les écoles et les commerces autour du logement, lus dans
 * le relevé du quartier (OpenStreetMap, onglet Emplacement). Une ligne par
 * besoin, seulement ce que le relevé a trouvé. Vide sans relevé.
 */
export function auQuotidien(r: ReleveQuartier | undefined): [string, string][] {
  if (!r) return [];
  const de = (...t: string[]) => r.points.filter((p) => t.includes(p.t)).sort((a, b) => a.d - b.d);
  const lignes: [string, string][] = [];
  const plusProche = (libelle: string, pts: PointQuartier[], rayon: number, mot: [string, string]) => {
    if (!pts.length) return;
    const p = pts[0];
    const n = pts.filter((x) => x.d <= rayon).length;
    const autour = n > 1 ? ` (${n} ${mot[1]} à moins de ${rayon} m)` : "";
    lignes.push([libelle, `${p.nom ? `${p.nom} · ` : ""}${aPied(p.d)}${autour}`]);
  };
  const compte = (libelle: string, pts: PointQuartier[], mot: [string, string]) => {
    const proches = pts.filter((x) => x.d <= RAYON_QUOTIDIEN);
    if (!proches.length) {
      if (pts.length) lignes.push([libelle, `le plus proche à ${aPied(pts[0].d)}`]);
      return;
    }
    lignes.push([libelle, `${proches.length} ${proches.length > 1 ? mot[1] : mot[0]} à moins de ${RAYON_QUOTIDIEN} m, le plus proche à ${aPied(proches[0].d)}`]);
  };
  plusProche("École maternelle et primaire", de("ecole_prim"), 500, ["école", "écoles"]);
  plusProche("Collège, lycée", de("ecole_sec"), 500, ["établissement", "établissements"]);
  plusProche("Supermarché", de("supermarche"), RAYON_QUOTIDIEN, ["supermarché", "supermarchés"]);
  compte("Boulangerie, boucherie, primeur", de("bouche"), ["commerce de bouche", "commerces de bouche"]);
  compte("Épicerie", de("epicerie"), ["épicerie", "épiceries"]);
  plusProche("Pharmacie", de("pharmacie"), RAYON_QUOTIDIEN, ["pharmacie", "pharmacies"]);
  compte("Restaurants et cafés", de("restaurant", "cafe", "bar", "rapide"), ["restaurant ou café", "restaurants et cafés"]);
  compte("Boutiques, coiffeurs", de("boutique"), ["boutique", "boutiques"]);
  return lignes;
}

export type DossierLogement = {
  /** « Appartement », « Maison ». */
  nature: string;
  /** « T3 · 2e étage », pour la couverture. */
  resume: string;
  etage?: string;
  dpe?: string;
  /** Les lignes de la page « Le logement ». */
  lignes: [string, string][];
  /** « Au quotidien » : écoles et commerces (relevé du quartier). */
  quotidien: [string, string][];
  quotidienNote?: string;
  /** Date du relevé du quartier, pour la source. */
  releveLe?: string;
};

export function dossierLogement(im: Doc, lots: Doc[], travaux: number, releve?: ReleveQuartier): DossierLogement {
  const infos = infosLogementDe(im);
  const p = principaux(lots);
  const l = p[0] ?? {};
  const maison = /maison/i.test(S(l.Type_lot));
  const nature = maison ? "Maison" : "Appartement";
  const etage = maison ? undefined : etageLisible(l.etage);
  const annexes = lots.filter((x) => ANNEXE.test(S(x.Destination)) || situationLot(x.Type_bail) === "rattache");
  const carrez = p.reduce((t, x) => t + (N(x.surface_carrez) ?? 0), 0);
  const sol = p.reduce((t, x) => t + (N(x.surface_sol) ?? 0), 0);
  const exterieur = p.some((x) => /\+\s*ext/i.test(S(x.Type_lot)));
  const typeCourt = S(l.Type_lot).replace(/\s*\+\s*ext/i, "") || nature;
  const lignes: [string, string][] = [];
  const ajouter = (k: string, v: string | undefined) => { if (v) lignes.push([k, v]); };
  ajouter("Type", typeCourt === nature ? nature : `${nature} ${typeCourt}`);
  ajouter("Pièces", pieces(l.Type_lot));
  ajouter("Étage", etage);
  ajouter("Surface Carrez", carrez > 0 ? `${fr(carrez, 1)} m²` : undefined);
  ajouter("Surface au sol", sol > 0 && Math.round(sol) !== Math.round(carrez) ? `${fr(sol, 1)} m²` : undefined);
  ajouter("Exposition", expositionEnClair(infos));
  ajouter("Donne sur", S(infos.donne_sur) || undefined);
  ajouter("Vue", S(infos.vue) || undefined);
  ajouter("Extérieur", exterieur ? "Oui (balcon, terrasse ou jardin)" : undefined);
  ajouter("Annexes", annexes.length
    ? annexes.map((a) => [S(a.Destination) || "Annexe", N(a.surface_sol) ?? N(a.surface_carrez)].filter(Boolean).join(" ").replace(/(\d)$/, "$1 m²")).join(", ")
    : undefined);
  ajouter("État", S(l.Etat) || undefined);
  ajouter("DPE", dpeExplique(l.Type_dpe) ?? "à venir");
  ajouter("Occupation", "Libre à la vente");
  ajouter("Travaux à prévoir", travaux > 0 ? `${fr(travaux)} €` : "Aucun");
  return {
    nature,
    resume: [typeCourt === nature ? undefined : typeCourt, etage].filter(Boolean).join(" · ") || nature,
    etage,
    dpe: S(l.Type_dpe).toUpperCase().slice(0, 1) || undefined,
    lignes,
    quotidien: auQuotidien(releve),
    quotidienNote: S(infos.quotidien_note) || undefined,
    releveLe: releve?.le,
  };
}

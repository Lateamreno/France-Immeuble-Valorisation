/**
 * Les plans d'un bien (MAV, 11/12/26, cadrage « Locaux, copro et plans ») :
 * un onglet Plans sur la fiche, des PDF acceptés (chaque page devient un
 * plan), un titre au-dessus de chaque plan — « RDC », « 1er étage »,
 * « Appartement 3 — F3, 22 m² » — et une page « Plans » dans le dossier, un
 * ou deux plans par page selon leur format.
 *
 * Un plan est rangé comme une photo (`bo_photo`, Type « Plan ») : même seau,
 * même traitement d'image. Il n'entre ni dans la galerie, ni dans les pages
 * Photos du dossier, ni dans les annonces (BienData les sépare).
 *
 * Fichier pur, sans import : c'est ce qui le rend testable.
 */

export const TYPE_PLAN = "Plan";

/** Ce que montre le plan : un niveau de l'immeuble, un lot, ou autre chose. */
export type GenrePlan = "etage" | "lot" | "autre";

export const NIVEAUX = [
  "Sous-sol -2", "Sous-sol", "Rez-de-chaussée", "Entresol", "1er étage", "2e étage", "3e étage", "4e étage",
  "5e étage", "6e étage", "7e étage", "8e étage", "Combles", "Toiture", "Coupe", "Façade", "Plan masse",
] as const;

export type Plan = {
  id: string;
  url?: string;
  urlPleine?: string;
  /** Le titre imprimé au-dessus du plan ; vide, on le compose. */
  legende?: string;
  genre?: GenrePlan;
  niveau?: string;
  lotId?: string;
  largeur?: number;
  hauteur?: number;
  ordre: number;
};

export type LotPourPlan = { id: string; numero?: unknown; Type_lot?: unknown; surface_carrez?: unknown; surface_sol?: unknown; etage?: unknown };

const S = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const N = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);
const m2 = (n: number) => `${String(Math.round(n * 10) / 10).replace(".", ",")} m²`;

/** « Lot 3 — T2, 34 m² » : le titre qu'un lot de l'état locatif propose. */
export function titreDuLot(l: LotPourPlan): string {
  const num = S(l.numero);
  const type = S(l.Type_lot);
  const surface = N(l.surface_carrez) ?? N(l.surface_sol);
  const detail = [type, surface ? m2(surface) : ""].filter(Boolean).join(", ");
  return [num ? `Lot ${num}` : "Lot", detail].filter(Boolean).join(" — ");
}

/** Le titre imprimé : celui saisi, sinon celui que donnent le niveau ou le lot. */
export function titrePlan(p: Pick<Plan, "legende" | "genre" | "niveau" | "lotId">, lots: LotPourPlan[] = []): string {
  const saisi = S(p.legende);
  if (saisi) return saisi;
  if (p.genre === "etage" && S(p.niveau)) return S(p.niveau);
  if (p.genre === "lot" && p.lotId) {
    const l = lots.find((x) => x.id === p.lotId);
    if (l) return titreDuLot(l);
  }
  return "";
}

/** Un plan plus large que haut (de 15 % au moins) se lit couché. */
export const estPaysage = (p: Pick<Plan, "largeur" | "hauteur">) =>
  !!p.largeur && !!p.hauteur && p.largeur >= p.hauteur * 1.15;

/**
 * Les pages « Plans » du dossier (MAV : « selon le format du plan ») : un plan
 * debout prend une page entière ; deux plans couchés qui se suivent se
 * partagent une page, l'un au-dessus de l'autre. Un plan au format inconnu
 * compte comme debout. L'ordre de l'onglet est gardé.
 */
export function pagesDePlans<T extends Pick<Plan, "largeur" | "hauteur">>(plans: T[]): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < plans.length; i++) {
    const p = plans[i];
    const suivant = plans[i + 1];
    if (estPaysage(p) && suivant && estPaysage(suivant)) {
      pages.push([p, suivant]);
      i++;
    } else pages.push([p]);
  }
  return pages;
}

/** Les plans dans l'ordre de l'onglet (rang, puis date de dépôt via l'ordre reçu). */
export const ordonnerPlans = <T extends Pick<Plan, "ordre">>(plans: T[]) =>
  plans.map((p, i) => ({ p, i })).sort((a, b) => a.p.ordre - b.p.ordre || a.i - b.i).map((x) => x.p);

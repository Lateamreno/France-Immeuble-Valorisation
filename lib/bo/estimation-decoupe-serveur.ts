// L'estimation de découpe telle qu'elle sortirait aujourd'hui, sans rien
// écrire sur la fiche : la grille de l'état locatif (prix retenu de la vue
// Valeurs, à défaut la prédiction de l'étude de découpe), le prix en bloc de
// la fiche, les réglages gardés ou par défaut. Sert l'aperçu (`?apercu=1`).
import type { BienData } from "@/lib/bubble/server";
import { netVendeurDepuisHai } from "@/lib/bareme";
import { calculerEtude } from "./etude-decoupe";
import { etudeGardee } from "./etude-decoupe-serveur";
import { lireGardee, lireReglages, unitesDeVente, type EstimationDecoupeGardee, type LigneGrille } from "./estimation-decoupe";

const N = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

export async function apercuEstimationDecoupe(b: BienData): Promise<EstimationDecoupeGardee> {
  const unites = unitesDeVente(b.lots);
  let prediction = new Map<string, number>();
  try {
    const d = await etudeGardee(b.im, b.adr ?? undefined, false);
    if (d.ok) {
      const etude = calculerEtude(b.lots, d.ventes, d.finDonnees, d.reglages);
      prediction = new Map(etude.lots.map((l) => [l.id, l.valeurLibre]));
    }
  } catch { /* sans prédictions : les lots sans prix retenu restent à chiffrer */ }
  const lignes: LigneGrille[] = unites.map((u) => {
    const ids = [u.id, ...u.annexesIds];
    const retenu = ids.map((id) => N(b.lots.find((l) => String(l._id) === id)?.prix_retenu));
    if ((retenu[0] ?? 0) > 0) return { ...u, prixHai: retenu.reduce<number>((t, x) => t + (x ?? 0), 0), source: "retenu" };
    const p = ids.reduce((t, id) => t + (prediction.get(id) ?? 0), 0);
    return p > 0 ? { ...u, prixHai: Math.round(p / 1000) * 1000, source: "prediction" } : { ...u, prixHai: 0, source: "aucun" };
  });
  const gardee = lireGardee(b.im.estimation_decoupe);
  const hai = gardee?.bloc.hai || N(b.im.prix_hai_estim) || N(b.im.prix_hai) || 0;
  const { frais, formules } = lireReglages(gardee);
  return { le: new Date().toISOString(), lignes, bloc: { hai, nv: hai > 0 ? netVendeurDepuisHai(hai).nv : 0 }, frais, formules };
}

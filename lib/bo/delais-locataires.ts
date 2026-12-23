// Les délais des offres de vente aux locataires, au tableau de bord Détail
// (CLAUDE.md §7.11, lot C3 : « l'alerte du tableau de bord sur les délais qui
// courent »). Ce qui demande un geste ou une date à tenir : un pli à faire
// signifier, une réception à noter, un délai de réponse qui court, une vente
// au locataire à signer avant la date. Pur, testé.

import { etatOffre, lireSuivi, regimeDe } from "./offre-locataire";

export type AlerteOffre = {
  lotId: string;
  numero: string;
  /** « Réponse du locataire avant le 12/02/2027 ». */
  texte: string;
  /** Jours restants quand un délai court (0 = dernier jour). */
  jours?: number;
  ton: "rouge" | "or";
};

/** Rouge à dix jours, comme l'écran Locataires de la fiche. */
export const SEUIL_ROUGE = 10;

const fr = (iso: string) => {
  const [a, m, j] = iso.split("-");
  return `${j}/${m}/${a}`;
};

/**
 * Les alertes d'une opération, d'après les suivis gardés sur la fiche
 * (`offres_locataires[lot]`) et les lots de l'état locatif. Les plus pressées
 * d'abord ; rien pour un lot sans droit, à préparer ou à notifier (ces
 * gestes-là ne courent pas encore), refusé, purgé, caduc ou vendu.
 */
export function alertesOffres(
  suivis: unknown,
  lots: { id: string; numero?: string; destination?: string }[],
  aujourdHui: string,
): AlerteOffre[] {
  const s = suivis && typeof suivis === "object" ? (suivis as Record<string, unknown>) : {};
  const out: AlerteOffre[] = [];
  for (const [lotId, brut] of Object.entries(s)) {
    const lot = lots.find((l) => l.id === lotId);
    const regime = regimeDe(lot?.destination ?? "");
    const suivi = lireSuivi(brut);
    const e = etatOffre(regime, suivi, suivi.prix ?? 1, aujourdHui);
    const numero = lot?.numero ?? "";
    const jours = e.joursRestants;
    const ton = jours !== undefined && jours <= SEUIL_ROUGE ? "rouge" : "or";
    if (e.etape === "non_retiree") out.push({ lotId, numero, texte: "Pli non retiré : faire signifier par commissaire de justice", ton: "rouge" });
    else if (e.etape === "envoyee") out.push({ lotId, numero, texte: "Offre envoyée : noter la date de réception", ton: "or" });
    else if (e.etape === "en_cours" && e.finOffre) out.push({ lotId, numero, texte: `Réponse du locataire avant le ${fr(e.finOffre)}`, jours, ton });
    else if (e.etape === "acceptee" && e.finRealisation) out.push({ lotId, numero, texte: `Vente au locataire à signer avant le ${fr(e.finRealisation)}`, jours, ton });
  }
  const poids = (a: AlerteOffre) => (a.ton === "rouge" ? 0 : 1) * 1000 + (a.jours ?? 500);
  return out.sort((a, b) => poids(a) - poids(b));
}

/** La pastille de la carte : l'alerte la plus pressée, en court. */
export function pastilleOffres(alertes: AlerteOffre[]): { texte: string; ton: "rouge" | "or" } | undefined {
  const a = alertes[0];
  if (!a) return undefined;
  const plus = alertes.length > 1 ? ` · +${alertes.length - 1}` : "";
  const lot = a.numero ? `Lot ${a.numero} : ` : "";
  if (a.jours !== undefined) return { texte: `${lot}locataire J-${a.jours}${plus}`, ton: a.ton };
  return { texte: `${lot}${a.texte.startsWith("Pli") ? "pli non retiré" : "réception à noter"}${plus}`, ton: a.ton };
}

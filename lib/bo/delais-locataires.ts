// Les délais des offres de vente aux locataires, au tableau de bord Détail
// (CLAUDE.md §7.11, lot C3 : « l'alerte du tableau de bord sur les délais qui
// courent »). Ce qui demande un geste ou une date à tenir : un pli à faire
// signifier, une réception à noter, un délai de réponse qui court, une vente
// au locataire à signer avant la date. Pur, testé.

import { aRenotifier, etatOffre, etatRenotif, lireSuivi, prixNotifie, regimeDe, type OffreTiers } from "./offre-locataire";

export type AlerteOffre = {
  lotId: string;
  numero: string;
  /** « Réponse du locataire avant le 12/02/2027 ». */
  texte: string;
  /** Jours restants quand un délai court (0 = dernier jour). */
  jours?: number;
  ton: "rouge" | "or";
  /** Le geste attendu est une nouvelle notification au locataire. */
  renotifier?: boolean;
};

/** Rouge à dix jours, comme l'écran Locataires de la fiche. */
export const SEUIL_ROUGE = 10;

const fr = (iso: string) => {
  const [a, m, j] = iso.split("-");
  return `${j}/${m}/${a}`;
};

/**
 * Les alertes d'une opération, d'après les suivis gardés sur la fiche
 * (`offres_locataires[lot]`), les lots de l'état locatif et les offres des
 * tiers sur les fiches de lots (re-notification, 24/12). Les plus pressées
 * d'abord ; rien pour un lot sans droit, à préparer ou à notifier (ces
 * gestes-là ne courent pas encore), refusé, purgé, caduc ou vendu — sauf si
 * une offre d'un tiers passe sous le prix notifié.
 */
export function alertesOffres(
  suivis: unknown,
  lots: { id: string; numero?: string; destination?: string }[],
  aujourdHui: string,
  offresTiers: OffreTiers[] = [],
): AlerteOffre[] {
  const s = suivis && typeof suivis === "object" ? (suivis as Record<string, unknown>) : {};
  const out: AlerteOffre[] = [];
  const ids = Object.keys(s);
  for (const [lotId, brut] of Object.entries(s)) {
    const lot = lots.find((l) => l.id === lotId);
    const regime = regimeDe(lot?.destination ?? "");
    if (regime === "aucun") continue;
    const suivi = lireSuivi(brut);
    const premiere = etatOffre(regime, suivi, suivi.prix ?? 1, aujourdHui);
    const derniere = suivi.renotifs?.[suivi.renotifs.length - 1];
    const e = derniere && premiere.libreAuxTiers ? etatRenotif(regime, derniere, aujourdHui) : premiere;
    const nouvelle = derniere && premiere.libreAuxTiers ? "nouvelle offre" : "";
    const numero = lot?.numero ?? "";
    const jours = e.joursRestants;
    const ton = jours !== undefined && jours <= SEUIL_ROUGE ? "rouge" : "or";
    const r = aRenotifier({ lotId, etat: e, prixNotifie: prixNotifie(suivi, suivi.prix), offres: offresTiers, autresUnites: ids.filter((x) => x !== lotId) });
    if (r.due && r.offre) out.push({ lotId, numero, texte: `Offre d'un tiers à ${euros(r.offre.prixNv)} net, sous le prix notifié : notifier à nouveau le locataire`, ton: "rouge", renotifier: true });
    else if (e.etape === "non_retiree") out.push({ lotId, numero, texte: `Pli non retiré${nouvelle ? ` (${nouvelle})` : ""} : faire signifier par commissaire de justice`, ton: "rouge" });
    else if (e.etape === "envoyee") out.push({ lotId, numero, texte: `${nouvelle ? "Nouvelle offre" : "Offre"} envoyée : noter la date de réception`, ton: "or" });
    else if (e.etape === "a_envoyer" && nouvelle) out.push({ lotId, numero, texte: "Nouvelle offre à notifier au locataire", ton: "rouge", renotifier: true });
    else if (e.etape === "en_cours" && e.finOffre) out.push({ lotId, numero, texte: `Réponse du locataire${nouvelle ? " à la nouvelle offre" : ""} avant le ${fr(e.finOffre)}`, jours, ton });
    else if (e.etape === "acceptee" && e.finRealisation) out.push({ lotId, numero, texte: `Vente au locataire à signer avant le ${fr(e.finRealisation)}`, jours, ton });
  }
  const poids = (a: AlerteOffre) => (a.ton === "rouge" ? 0 : 1) * 1000 + (a.jours ?? 500);
  return out.sort((a, b) => poids(a) - poids(b));
}

const euros = (n: number) => `${Math.round(n).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ")} €`;

/** La pastille de la carte : l'alerte la plus pressée, en court (la place
 *  est celle d'un statut ; le détail est dans le bandeau). */
export function pastilleOffres(alertes: AlerteOffre[]): { texte: string; ton: "rouge" | "or" } | undefined {
  const a = alertes[0];
  if (!a) return undefined;
  const qui = alertes.length > 1 ? "Locataires" : "Locataire";
  if (a.renotifier) return { texte: "À re-notifier", ton: a.ton };
  if (a.jours !== undefined) return { texte: `${qui} J-${a.jours}`, ton: a.ton };
  return { texte: a.texte.startsWith("Pli") ? "Pli non retiré" : "Réception à noter", ton: a.ton };
}

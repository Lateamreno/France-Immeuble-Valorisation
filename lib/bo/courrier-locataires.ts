/**
 * Le courrier d'information aux locataires (vente au détail, lot C — modèle
 * de Nanterre, lot 1, reçu le 18/12/26). Un courrier par lot principal
 * occupé : la mise en copropriété, les deux visites techniques à organiser,
 * la continuité du bail, le droit du locataire, un prix indicatif s'il est
 * coché, l'interlocuteur.
 *
 * Ce courrier n'est PAS l'offre de vente valant droit de préemption : il le
 * dit (« ne vaut pas proposition »). L'offre elle-même, notifiée par le
 * notaire ou le commissaire de justice, est un autre document.
 *
 * Prix indicatif : le NET VENDEUR du lot (§8.2 : jamais d'honoraires sur le
 * prix proposé au locataire), arrondi au millier.
 *
 * Pur et testé.
 */
import type { LigneGrille } from "./estimation-decoupe";

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

export type Intervenant = { nom?: string; tel?: string; email?: string };

/** Ce qui se règle une fois pour tous les courriers de l'immeuble (`courrier_locataires` sur la fiche). */
export type ReglagesCourrier = {
  /** Le paragraphe d'ouverture, retouchable (celui de Nanterre racontait l'échec de la vente en bloc). */
  intro?: string;
  geometre?: Intervenant;
  diagnostiqueur?: Intervenant;
  /** Imprimer le prix indicatif du lot (net vendeur). */
  prixIndicatif?: boolean;
};

export type CourrierLot = {
  lotId: string;
  numero: string;
  designation: string;
  /** « Logement », « Commerce »… : décide du paragraphe sur le droit du locataire. */
  nature: "logement" | "commerce" | "autre";
  destinataires: string[];
  /** Sans nom de locataire à l'état locatif, le courrier part « Au locataire du lot n° … ». */
  anonyme: boolean;
  prixNet?: number;
};

/** L'intro par défaut, neutre. */
export function introParDefaut(nomClient: string, adresse: string, ville: string): string {
  return `${nomClient.charAt(0).toUpperCase()}${nomClient.slice(1)}, propriétaire de l'immeuble situé ${adresse} à ${ville}, a décidé de le mettre en copropriété en vue de vendre les lots un par un. France Immeuble l'accompagne dans cette opération et sera votre interlocuteur tout au long de celle-ci.`;
}

const natureDe = (destination: string): CourrierLot["nature"] =>
  destination === "Logement" ? "logement" : destination === "Commerce" || destination === "Bureau" ? "commerce" : "autre";

/**
 * Les courriers à faire : un par unité de vente principale OCCUPÉE de la grille,
 * avec le nom de ses locataires (`bo_locataire.LOTs`).
 */
export function courriersDesLots(
  lignes: LigneGrille[],
  locataires: Record<string, unknown>[],
  tauxVente: number,
): CourrierLot[] {
  return lignes.filter((l) => !l.annexeSeule && l.occupe).map((l) => {
    const noms = locataires
      .filter((x) => Array.isArray(x.LOTs) && (x.LOTs as unknown[]).map(String).includes(l.id))
      .map((x) => S(x.formatted_name) || S(x.pm_nom))
      .filter(Boolean);
    return {
      lotId: l.id, numero: l.numero, designation: l.designation, nature: natureDe(l.destination),
      destinataires: noms.length ? noms : [`Au locataire du lot n° ${l.numero || "…"}`],
      anonyme: noms.length === 0,
      prixNet: l.prixHai > 0 ? Math.round(l.prixHai / (1 + tauxVente / 100) / 1000) * 1000 : undefined,
    };
  });
}

/** Le paragraphe sur le droit du locataire, selon la nature du lot. */
export function paragrapheDroit(nature: CourrierLot["nature"]): { titre: string; texte: string } {
  if (nature === "logement") {
    return {
      titre: "Votre droit de préemption",
      texte: "Lors de la première vente de votre logement après la division de l'immeuble, la loi impose au propriétaire de vous proposer l'achat en priorité, avant tout autre acquéreur (article 10 de la loi n° 75-1351 du 31 décembre 1975). Vous recevrez alors une offre écrite, à prix ferme, notifiée par lettre recommandée avec avis de réception ou par commissaire de justice, et un délai de deux mois pour y répondre.",
    };
  }
  if (nature === "commerce") {
    return {
      titre: "Votre droit de préférence",
      texte: "En cas de vente de votre local, le propriétaire doit vous en informer en priorité et vous proposer de l'acquérir (article L. 145-46-1 du code de commerce). Vous disposerez d'un délai d'un mois pour répondre à cette offre.",
    };
  }
  return {
    titre: "Vos droits",
    texte: "Si votre lot est mis en vente, nous vous en informerons au préalable et vous ferons connaître les droits que la loi vous reconnaît, le cas échéant.",
  };
}

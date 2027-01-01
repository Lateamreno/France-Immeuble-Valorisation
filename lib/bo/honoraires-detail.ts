// Les honoraires du tableau de bord « Vente au détail » (MAV, 18/12/26 : « les
// honoraires de montage comptent dans le réalisé » ; « l'agent qui a rentré le
// mandat a droit à 20 % des honoraires de montage ; l'agent vendeur d'un lot
// n'a rien sur le montage »). Pur, testé.
//
// Le montage vient de l'estimation de découpe enregistrée (formule
// forfaitaire : forfait par lot occupé ou libre, acompte à la signature). Le
// contrat de mission (art. 6) le rend exigible en deux temps : l'acompte à la
// signature, le solde au premier acte d'un lot. Montants TTC ramenés au HT,
// comme les honoraires de vente du tableau de bord.

import { calculerEstimationDecoupe, lireGardee } from "./estimation-decoupe";

export const TVA_HONORAIRES = 0.2;
/** La part de l'agent qui a rentré le mandat sur le montage. */
export const PART_AGENT_MONTAGE = 0.2;

const ht = (ttc: number) => Math.round(ttc / (1 + TVA_HONORAIRES));

/** Le montage d'une opération, d'après l'estimation de découpe gardée sur la fiche. */
export function montageDeLaFiche(estimationDecoupe: unknown): { total: number; acompte: number; solde: number } | null {
  const g = lireGardee(estimationDecoupe);
  if (!g) return null;
  const f = calculerEstimationDecoupe(g).forfait;
  if (!(f.montage > 0)) return null;
  const acompte = ht(f.signature);
  const total = ht(f.montage);
  return { total, acompte, solde: total - acompte };
}

/** Les étapes où le contrat de mission (et le mandat) est signé. */
const SIGNEE = new Set(["prestataires", "prestations", "locataires", "commercialisation"]);

export type EtatMontage = {
  /** Acquis : l'acompte une fois signé, le solde une fois un lot vendu. */
  acquis: number;
  /** À venir : le solde d'une opération signée sans lot vendu. */
  aVenir: number;
  /** Tant que rien n'est signé : le montage espéré (pour la pastille de colonne). */
  espere: number;
};

export function etatMontage(
  m: { total: number; acompte: number; solde: number } | null,
  etape: string | null,
  unLotVendu: boolean,
): EtatMontage {
  if (!m) return { acquis: 0, aVenir: 0, espere: 0 };
  if (!etape || !SIGNEE.has(etape)) return { acquis: 0, aVenir: 0, espere: m.total };
  return unLotVendu ? { acquis: m.total, aVenir: 0, espere: 0 } : { acquis: m.acompte, aVenir: m.solde, espere: 0 };
}

export type Lecteur = {
  /** Vue de tous les agents : l'affaire entière. */
  tous: boolean;
  /** Celui dont on lit le tableau de bord. */
  id?: string;
  /** Un agent commercial (rémunéré à la part) ; la direction lit la part de l'agence. */
  agentCo: boolean;
};

/** Ce que le lecteur touche sur un montage. */
export function partMontage(montant: number, lecteur: Lecteur, agentOperation: string | undefined, agentOperationCo: boolean): number {
  if (!montant || lecteur.tous) return montant;
  const partAgent = agentOperationCo ? Math.round(montant * PART_AGENT_MONTAGE) : 0;
  if (lecteur.agentCo) return agentOperation && agentOperation === lecteur.id ? partAgent : 0;
  return montant - partAgent;
}

/** Ce que le lecteur touche sur la vente d'un lot (répartition du BO Bloc). */
export function partVente(h: { total: number; agence: number; parts: Record<string, number> } | undefined, lecteur: Lecteur): number {
  if (!h) return 0;
  if (lecteur.tous) return h.total;
  return lecteur.agentCo ? (lecteur.id ? h.parts[lecteur.id] ?? 0 : 0) : h.agence;
}

const keur = (n: number) => `${Math.round(n / 1000)} k€ HT`;

/** La barre du bloc « Ventes » : réalisé à gauche, à venir à droite (comme le BO Bloc). */
export function barreDetail(t: { venteRealise: number; venteAVenir: number; montageAcquis: number; montageAVenir: number }) {
  const realise = t.venteRealise + t.montageAcquis;
  const aVenir = t.venteAVenir + t.montageAVenir;
  return {
    left: keur(realise),
    right: keur(aVenir),
    pctGreen: realise + aVenir > 0 ? Math.max(1.5, (100 * realise) / (realise + aVenir)) : 1.5,
    detail: t.montageAcquis + t.montageAVenir > 0
      ? `dont montage : ${keur(t.montageAcquis)} acquis, ${keur(t.montageAVenir)} à venir`
      : undefined,
  };
}

export const feeColonne = (n: number) => (n > 0 ? keur(n) : undefined);

// Les frais d'acte d'une vente dans l'ancien, au barème réel (MAV, 23/12/26 :
// « Go frais d'acte au barème réel ») — à la place des 7,5 % forfaitaires.
// Pur, testé.
//
//   droits de mutation = taux du département + 1,20 % de taxe communale
//                        + 2,37 % du droit départemental (frais d'assiette)
//   émoluments du notaire = barème proportionnel par tranches, TVA 20 %
//   contribution de sécurité immobilière = 0,10 % (15 € au moins)
//   formalités et débours = un forfait (ils dépendent du dossier)
//
// Sources : tableau de la DGFiP « Droits d'enregistrement et taxe de publicité
// foncière : taux applicables au 1er juin 2026 » (impots.gouv.fr, espace
// notaires, dmto_2026-06.pdf — le dernier publié au 23/12/2026) ; tarif des
// notaires (art. A444-91 du code de commerce), reconduit pour 2026-2028.
// À refaire quand la DGFiP publie un nouveau tableau (les délibérations
// notifiées avant le 30/11 valent pour les actes du 1er janvier).

/** Date du tableau de la DGFiP dont viennent les taux des départements. */
export const TAUX_DEPARTEMENTS_AU = "2026-06-01";

/**
 * Taux départemental des droits de mutation (en %), quand il n'est pas de
 * 5 % : 5 % est le taux voté par tous les autres départements (taux relevé
 * permis du 1er avril 2025 au 31 mars 2028, loi de finances pour 2025, art. 116).
 */
const TAUX_HORS_5: Record<string, number> = {
  "05": 4.5, "06": 4.5, "07": 4.5, "16": 4.5, "26": 4.5, "36": 3.8, "48": 4.5,
  "60": 4.5, "65": 4.5, "71": 4.5, "971": 4.5, "976": 4.5,
};
const TAUX_PAR_DEFAUT = 5;

export const TAXE_COMMUNALE = 1.2;
export const FRAIS_ASSIETTE = 2.37;
export const TVA = 20;
export const CSI = 0.1;
/** Formalités et débours (état hypothécaire, cadastre, urbanisme…) : un forfait. */
export const FORFAIT_FORMALITES = 1200;

/** Tranches des émoluments proportionnels d'une vente (HT). */
const TRANCHES: [number, number][] = [[6500, 3.87], [17000, 1.596], [60000, 1.064], [Infinity, 0.799]];

/** « 75 », « 2A », « 971 » d'après le code postal. */
export function departementDuCp(cp: unknown): string | undefined {
  const s = String(cp ?? "").replace(/\s/g, "");
  if (!/^\d{5}$/.test(s)) return undefined;
  if (s.startsWith("97")) return s.slice(0, 3);
  if (s.startsWith("20")) return Number(s) < 20200 ? "2A" : "2B";
  return s.slice(0, 2);
}

export const tauxDepartemental = (dep?: string): number =>
  (dep ? TAUX_HORS_5[dep] : undefined) ?? TAUX_PAR_DEFAUT;

/** Le taux global des droits de mutation : 6,3185 % à 5 %, 5,80665 % à 4,5 %. */
export const tauxDroits = (tauxDep: number) =>
  Math.round((tauxDep + TAXE_COMMUNALE + tauxDep * FRAIS_ASSIETTE / 100) * 1e5) / 1e5;

/** Émoluments proportionnels du notaire, HT. */
export function emolumentsHT(base: number): number {
  let reste = Math.max(0, base);
  let bas = 0;
  let total = 0;
  for (const [haut, taux] of TRANCHES) {
    const part = Math.min(reste, haut - bas);
    total += part * taux / 100;
    reste -= part;
    bas = haut;
    if (reste <= 0) break;
  }
  return Math.round(total * 100) / 100;
}

export type FraisActe = {
  base: number;
  departement?: string;
  tauxDepartemental: number;
  tauxDroits: number;
  droits: number;
  emoluments: number;
  csi: number;
  formalites: number;
  total: number;
  /** Le total en % de la base. */
  taux: number;
};

/**
 * Les frais d'acte d'une vente dans l'ancien. `base` = le prix porté à l'acte :
 * le net vendeur quand les honoraires sont à la charge de l'acquéreur (ils ne
 * sont pas dans le prix), le prix honoraires inclus quand ils sont à la charge
 * du vendeur.
 */
export function fraisActe(base: number, cp?: unknown): FraisActe {
  const b = Math.max(0, Math.round(base));
  const departement = departementDuCp(cp);
  const tDep = tauxDepartemental(departement);
  const tDroits = tauxDroits(tDep);
  const droits = Math.round(b * tDroits / 100);
  const emoluments = Math.round(emolumentsHT(b) * (1 + TVA / 100));
  const csi = b > 0 ? Math.max(15, Math.round(b * CSI / 100)) : 0;
  const formalites = b > 0 ? FORFAIT_FORMALITES : 0;
  const total = droits + emoluments + csi + formalites;
  return {
    base: b, departement, tauxDepartemental: tDep, tauxDroits: tDroits,
    droits, emoluments, csi, formalites, total,
    taux: b > 0 ? Math.round((total / b) * 1000) / 10 : 0,
  };
}

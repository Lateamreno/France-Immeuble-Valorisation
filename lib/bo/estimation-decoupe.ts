/**
 * L'estimation de découpe (vente au détail, lot B — MAV, 19/12/26).
 *
 * « Deux PDF dans le même e-mail (d'ailleurs il faut la grille de prix quelque
 * part) et la possibilité de faire chaque estimation à part. » L'estimation
 * de découpe reprend la structure de la proposition V2 de Nanterre : l'écart
 * de valeur bloc contre découpe, les frais d'opération, les deux formules de
 * montage, le déroulé, le bilan net vendeur ; la grille de prix lot par lot en
 * dernière page, et en document à part.
 *
 * Décisions de MAV tenues ici :
 *   · honoraires de vente : un pourcentage DU NET VENDEUR (5 %), pas du HAI —
 *     la V2 de Nanterre les calculait sur le HAI (141 750 € au lieu de
 *     138 695 €) ;
 *   · montage : 2 000 € par lot occupé, 1 500 € par lot libre, plus 5 % sur la
 *     vente des lots (formule forfaitaire) ; « au succès » : un forfait à la
 *     signature et 7 % ;
 *   · le prix d'un lot est son prix HAI (prix retenu de la vue Valeurs, à
 *     défaut la prédiction de l'étude de découpe), annexes vendues avec lui
 *     comprises.
 *
 * Pur : pas de base, pas de date courante. Tout ce qui varie entre en entrée.
 */

const N = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

/* ------------------------------------------------------------------ */
/* Les unités de vente : un lot et ses annexes                          */
/* ------------------------------------------------------------------ */

export type UniteVente = {
  /** Identifiant du lot principal (ou de l'annexe vendue seule). */
  id: string;
  /** « 1 », « 10 »… le numéro de l'état locatif. */
  numero: string;
  /** « T3 — 1er étage », « Commerce — RDC », « Cave ». */
  designation: string;
  /** « Logement », « Commerce », « Cave »… */
  destination: string;
  surface: number;
  occupe: boolean;
  /** Loyer annuel hors charges en cours (0 si libre). */
  loyerAnnuel: number;
  /** Annexes vendues avec le lot : « cave 24 », « parking 14 ». */
  annexes: string[];
  /** Les identifiants des annexes rattachées (pour relire leurs prix). */
  annexesIds: string[];
  /** Vrai pour une cave ou un parking vendu seul. */
  annexeSeule: boolean;
};

const DEST_ANNEXE = new Set(["Cave", "Parking", "Annexe"]);

export const estAnnexe = (l: Record<string, unknown>) =>
  DEST_ANNEXE.has(S(l.Destination)) || /^(cave|parking|box)$/i.test(S(l.Type_lot));

/** Occupé : un loyer saisi, ou un bail en cours (règle #634). */
export function lotOccupe(l: Record<string, unknown>): boolean {
  if ((N(l.loyer) ?? 0) > 0) return true;
  const bail = S(l.Type_bail);
  return !!bail && !["Vide", "n.c.", "Rattaché à un lot"].includes(bail);
}

const etageLibelle = (e: unknown) => {
  const n = N(e);
  if (n === undefined) return "";
  if (n === 0) return "RDC";
  if (n < 0) return `${n === -1 ? "1er" : `${-n}e`} sous-sol`;
  return n === 1 ? "1er étage" : `${n}e étage`;
};

const nomAnnexe = (l: Record<string, unknown>) =>
  `${(S(l.Destination) || S(l.Type_lot) || "annexe").toLowerCase()}${S(l.numero) ? ` ${S(l.numero)}` : ""}`;

/**
 * Les unités de vente de l'état locatif : chaque lot principal avec les
 * caves et parkings qui lui sont rattachés (« Rattaché à un lot », ou « vendu
 * avec » de la vue Copropriété), puis les annexes libres, vendues seules.
 */
export function unitesDeVente(lots: Record<string, unknown>[]): UniteVente[] {
  const actifs = lots.filter((l) => l.archived !== true);
  const rattache = (l: Record<string, unknown>) => S(l.vente_avec) || S(l.lot_rattache);
  const principaux = actifs.filter((l) => !estAnnexe(l));
  const ids = new Set(principaux.map((l) => S(l._id)));
  const annexesDe = new Map<string, Record<string, unknown>[]>();
  const seules: Record<string, unknown>[] = [];
  for (const l of actifs.filter(estAnnexe)) {
    const p = rattache(l);
    if (p && ids.has(p)) annexesDe.set(p, [...(annexesDe.get(p) ?? []), l]);
    else seules.push(l);
  }
  const num = (l: Record<string, unknown>) => {
    const n = Number(S(l.numero));
    return Number.isFinite(n) ? n : 9999;
  };
  const tri = (a: Record<string, unknown>, b: Record<string, unknown>) => num(a) - num(b) || S(a.numero).localeCompare(S(b.numero));
  const unites: UniteVente[] = [...principaux].sort(tri).map((l) => {
    const ax = (annexesDe.get(S(l._id)) ?? []).sort(tri);
    const type = S(l.Type_lot);
    const dest = S(l.Destination);
    const nature = dest === "Logement" ? (type || "Logement") : type && type !== dest ? `${dest} (${type})` : dest || type || "Lot";
    return {
      id: S(l._id), numero: S(l.numero),
      designation: [nature, etageLibelle(l.etage)].filter(Boolean).join(" — "),
      destination: dest,
      surface: N(l.surface_carrez) || N(l.surface_sol) || 0,
      occupe: lotOccupe(l),
      loyerAnnuel: Math.round((N(l.loyer) ?? 0) * 12),
      annexes: ax.map(nomAnnexe),
      annexesIds: ax.map((a) => S(a._id)),
      annexeSeule: false,
    };
  });
  for (const l of seules.sort(tri)) {
    unites.push({
      id: S(l._id), numero: S(l.numero),
      designation: S(l.Destination) || S(l.Type_lot) || "Annexe",
      destination: S(l.Destination),
      surface: N(l.surface_carrez) || N(l.surface_sol) || 0,
      occupe: lotOccupe(l),
      loyerAnnuel: Math.round((N(l.loyer) ?? 0) * 12),
      annexes: [], annexesIds: [], annexeSeule: true,
    });
  }
  return unites;
}

/**
 * La grille sans estimation de découpe enregistrée : les unités de vente au
 * prix retenu de la vue Valeurs (lot et annexes), « à chiffrer » sinon.
 */
export function grilleDepuisRetenus(lots: Record<string, unknown>[]): LigneGrille[] {
  return unitesDeVente(lots).map((u) => {
    const prix = [u.id, ...u.annexesIds].map((id) => N(lots.find((l) => S(l._id) === id)?.prix_retenu));
    return (prix[0] ?? 0) > 0
      ? { ...u, prixHai: prix.reduce<number>((t, x) => t + (x ?? 0), 0), source: "retenu" as const }
      : { ...u, prixHai: 0, source: "aucun" as const };
  });
}

/* ------------------------------------------------------------------ */
/* Les paramètres et le calcul                                          */
/* ------------------------------------------------------------------ */

/** Une ligne de la grille, telle qu'elle part dans le document. */
export type LigneGrille = UniteVente & {
  /** Prix HAI de l'unité (annexes comprises). */
  prixHai: number;
  /** D'où vient le prix : saisi ici, prix retenu de la vue Valeurs, prédiction de l'étude. */
  source: "saisi" | "retenu" | "prediction" | "aucun";
};

export type FraisOperation = {
  geometre: number;
  notaire: number;
  dtg: number;
  dpeImmeuble: number;
  /** Par lot principal. */
  diagnosticLot: number;
  /** Par lot occupé (signification des congés ou des offres). */
  huissierActe: number;
  /** Par lot principal et par an. */
  syndicLotAn: number;
  /** Durée de gestion du syndic provisoire comptée, en mois. */
  syndicMois: number;
  /** Budget d'indemnités d'éviction (0 par défaut). */
  evictions: number;
};

/** Les prix médians des fourchettes de la V2 (Île-de-France, hors travaux). */
export const FRAIS_DEFAUT: FraisOperation = {
  geometre: 6000, notaire: 3500, dtg: 2100, dpeImmeuble: 1750,
  diagnosticLot: 375, huissierActe: 150, syndicLotAn: 200, syndicMois: 18, evictions: 0,
};

export type Formules = {
  /** Montage forfaitaire, par lot occupé et par lot libre. */
  montageOccupe: number;
  montageLibre: number;
  /** Tranche payée à la signature du contrat de mission (formule 1). */
  signature: number;
  /** Commission de vente de la formule 1, % TTC du net vendeur. */
  tauxForfait: number;
  /** Forfait de montage de la formule 2, à la signature. */
  forfaitSucces: number;
  /** Commission de vente de la formule 2, % TTC du net vendeur. */
  tauxSucces: number;
};

export const FORMULES_DEFAUT: Formules = {
  montageOccupe: 2000, montageLibre: 1500, signature: 5000, tauxForfait: 5, forfaitSucces: 5000, tauxSucces: 7,
};

export type EntreeEstimationDecoupe = {
  lignes: LigneGrille[];
  /** L'estimation en bloc : prix HAI et net vendeur (barème appliqué par l'appelant). */
  bloc: { hai: number; nv: number };
  frais: FraisOperation;
  formules: Formules;
};

export type LigneFrais = { cle: keyof FraisOperation | "syndic"; libelle: string; detail: string; montant: number };

export type ColonneBilan = { titre: string; prix: number; honoraires: number; frais: number; net: number };

export type EstimationDecoupe = {
  /** Lots principaux (hors annexes vendues seules). */
  lotsPrincipaux: number;
  occupes: number;
  libres: number;
  surface: number;
  loyerAnnuel: number;
  decoupeHai: number;
  bloc: { hai: number; nv: number; honoraires: number; prixM2?: number; rendement?: number };
  decoupe: { prixM2?: number; rendement?: number };
  surplus: number;
  surplusPct?: number;
  frais: LigneFrais[];
  totalFrais: number;
  forfait: { montage: number; signature: number; solde: number; commission: number; total: number; nv: number };
  succes: { forfait: number; commission: number; total: number; nv: number };
  bilan: { bloc: ColonneBilan; forfait: ColonneBilan; succes: ColonneBilan };
  gainForfait: number;
  gainSucces: number;
  /** Lignes sans prix : le document le dit au lieu de compter zéro en silence. */
  sansPrix: LigneGrille[];
};

/** Honoraires d'un pourcentage TTC du net vendeur, sur un prix HAI : HAI − HAI / (1 + t). */
export function honorairesSurNet(hai: number, tauxPct: number): number {
  if (!(hai > 0) || !(tauxPct > 0)) return 0;
  return Math.round(hai - hai / (1 + tauxPct / 100));
}

const arr = (x: number) => Math.round(x);

export function calculerEstimationDecoupe(e: EntreeEstimationDecoupe): EstimationDecoupe {
  const principales = e.lignes.filter((l) => !l.annexeSeule);
  const occupes = principales.filter((l) => l.occupe).length;
  const libres = principales.length - occupes;
  const surface = principales.reduce((t, l) => t + (l.surface || 0), 0);
  const loyerAnnuel = e.lignes.reduce((t, l) => t + (l.loyerAnnuel || 0), 0);
  const decoupeHai = e.lignes.reduce((t, l) => t + (l.prixHai > 0 ? l.prixHai : 0), 0);
  const f = e.frais;

  const frais: LigneFrais[] = [
    { cle: "geometre", libelle: "Géomètre — EDD et règlement de copropriété", detail: "forfait", montant: f.geometre },
    { cle: "notaire", libelle: "Notaire — enregistrement du règlement", detail: "forfait", montant: f.notaire },
    { cle: "dtg", libelle: "DTG — diagnostic technique global", detail: "forfait", montant: f.dtg },
    { cle: "dpeImmeuble", libelle: "DPE de l'immeuble (collectif)", detail: "forfait", montant: f.dpeImmeuble },
    { cle: "diagnosticLot", libelle: `Diagnostics par lot (× ${principales.length})`, detail: `${f.diagnosticLot} € / lot`, montant: f.diagnosticLot * principales.length },
    { cle: "huissierActe", libelle: `Commissaire de justice — significations (× ${occupes})`, detail: `${f.huissierActe} € / acte`, montant: f.huissierActe * occupes },
    { cle: "syndic", libelle: `Syndic provisoire (${principales.length} lots · ${f.syndicMois} mois)`, detail: `${f.syndicLotAn} € / lot / an`, montant: arr(f.syndicLotAn * principales.length * (f.syndicMois / 12)) },
    { cle: "evictions", libelle: "Indemnités d'éviction (budget)", detail: "", montant: f.evictions },
  ];
  const totalFrais = frais.reduce((t, l) => t + l.montant, 0);

  const fo = e.formules;
  const montage = fo.montageOccupe * occupes + fo.montageLibre * libres;
  const signature = Math.min(fo.signature, montage);
  const commissionF = honorairesSurNet(decoupeHai, fo.tauxForfait);
  const commissionS = honorairesSurNet(decoupeHai, fo.tauxSucces);
  const forfait = {
    montage, signature, solde: montage - signature, commission: commissionF,
    total: montage + commissionF, nv: decoupeHai - commissionF,
  };
  const succes = { forfait: fo.forfaitSucces, commission: commissionS, total: fo.forfaitSucces + commissionS, nv: decoupeHai - commissionS };

  const honorairesBloc = Math.max(0, e.bloc.hai - e.bloc.nv);
  const colBloc: ColonneBilan = { titre: "Vente en bloc", prix: e.bloc.hai, honoraires: honorairesBloc, frais: 0, net: e.bloc.hai - honorairesBloc };
  const colF: ColonneBilan = { titre: "Découpe — forfaitaire", prix: decoupeHai, honoraires: forfait.total, frais: totalFrais, net: decoupeHai - forfait.total - totalFrais };
  const colS: ColonneBilan = { titre: "Découpe — au succès", prix: decoupeHai, honoraires: succes.total, frais: totalFrais, net: decoupeHai - succes.total - totalFrais };

  const surplus = decoupeHai - e.bloc.hai;
  return {
    lotsPrincipaux: principales.length, occupes, libres, surface, loyerAnnuel, decoupeHai,
    bloc: {
      hai: e.bloc.hai, nv: e.bloc.nv, honoraires: honorairesBloc,
      prixM2: surface > 0 && e.bloc.hai > 0 ? arr(e.bloc.hai / surface) : undefined,
      rendement: e.bloc.hai > 0 && loyerAnnuel > 0 ? (loyerAnnuel / e.bloc.hai) * 100 : undefined,
    },
    decoupe: {
      prixM2: surface > 0 && decoupeHai > 0 ? arr(decoupeHai / surface) : undefined,
      rendement: decoupeHai > 0 && loyerAnnuel > 0 ? (loyerAnnuel / decoupeHai) * 100 : undefined,
    },
    surplus,
    surplusPct: e.bloc.hai > 0 ? (surplus / e.bloc.hai) * 100 : undefined,
    frais, totalFrais, forfait, succes,
    bilan: { bloc: colBloc, forfait: colF, succes: colS },
    gainForfait: colF.net - colBloc.net,
    gainSucces: colS.net - colBloc.net,
    sansPrix: e.lignes.filter((l) => !(l.prixHai > 0)),
  };
}

/* ------------------------------------------------------------------ */
/* Ce qui est gardé sur la fiche                                        */
/* ------------------------------------------------------------------ */

/** `estimation_decoupe` sur la fiche : les réglages et la grille au moment de
 *  la dernière fabrication. Le PDF figé est au coffre. */
export type EstimationDecoupeGardee = {
  le: string;
  par?: string;
  lignes: LigneGrille[];
  bloc: { hai: number; nv: number };
  frais: FraisOperation;
  formules: Formules;
};

const nombre = (v: unknown, defaut: number) => {
  const n = N(v);
  return n !== undefined && n >= 0 ? n : defaut;
};

/** Relit les réglages gardés, en complétant par les valeurs par défaut. */
export function lireReglages(v: unknown): { frais: FraisOperation; formules: Formules } {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const fr = o.frais && typeof o.frais === "object" ? (o.frais as Record<string, unknown>) : {};
  const fo = o.formules && typeof o.formules === "object" ? (o.formules as Record<string, unknown>) : {};
  const frais = Object.fromEntries(
    (Object.keys(FRAIS_DEFAUT) as (keyof FraisOperation)[]).map((k) => [k, nombre(fr[k], FRAIS_DEFAUT[k])]),
  ) as FraisOperation;
  const formules = Object.fromEntries(
    (Object.keys(FORMULES_DEFAUT) as (keyof Formules)[]).map((k) => [k, nombre(fo[k], FORMULES_DEFAUT[k])]),
  ) as Formules;
  return { frais, formules };
}

/** Relit une estimation de découpe gardée sur la fiche, ou rien. */
export function lireGardee(v: unknown): EstimationDecoupeGardee | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.lignes) || !o.bloc || typeof o.bloc !== "object") return null;
  const b = o.bloc as Record<string, unknown>;
  const { frais, formules } = lireReglages(o);
  return {
    le: S(o.le), par: S(o.par) || undefined,
    lignes: (o.lignes as Record<string, unknown>[]).map((l) => ({
      id: S(l.id), numero: S(l.numero), designation: S(l.designation), destination: S(l.destination),
      surface: N(l.surface) ?? 0, occupe: l.occupe === true, loyerAnnuel: N(l.loyerAnnuel) ?? 0,
      annexes: Array.isArray(l.annexes) ? (l.annexes as unknown[]).map(S) : [],
      annexesIds: Array.isArray(l.annexesIds) ? (l.annexesIds as unknown[]).map(S) : [],
      annexeSeule: l.annexeSeule === true,
      prixHai: N(l.prixHai) ?? 0,
      source: (["saisi", "retenu", "prediction", "aucun"] as const).find((s) => s === l.source) ?? "aucun",
    })),
    bloc: { hai: N(b.hai) ?? 0, nv: N(b.nv) ?? 0 },
    frais, formules,
  };
}

/**
 * L'offre de vente au locataire en place (lot C, troisième tranche).
 *
 * Décisions de MAV (04/12 et 19/12) :
 * - le locataire se voit proposer le NET VENDEUR (§8.2 : jamais d'honoraires
 *   sur le prix notifié), éventuellement un prix plus avantageux ;
 * - recommandé d'abord, commissaire de justice si le pli n'est pas retiré ;
 * - le compte à rebours part de la RÉCEPTION du recommandé, ou de la remise
 *   par le commissaire de justice ;
 * - vendu ensuite à un tiers à des conditions plus avantageuses, le locataire
 *   doit être re-notifié.
 *
 * Deux régimes :
 * - logement (loi n° 75-1351 du 31 décembre 1975, article 10, I) : offre
 *   valable DEUX mois ; acceptée, deux mois pour réaliser la vente, quatre
 *   avec un prêt ;
 * - local commercial ou artisanal (article L. 145-46-1 du code de commerce) :
 *   UN mois pour se prononcer ; mêmes délais de réalisation. Pas de droit pour
 *   des bureaux (« à l'exclusion des locaux à usage exclusif de bureau »).
 *
 * L'offre est notifiée PAR LE BAILLEUR (les mandants), signée d'eux ; France
 * Immeuble la prépare (mandat n° 2106, article 5.2). Pur et testé.
 */

import { numerosAuMandat } from "./scission";

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const N = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
};

export type Regime = "loi1975" | "commerce" | "aucun";

/** Le régime d'un lot, d'après sa destination à l'état locatif. */
export function regimeDe(destination: string): Regime {
  const d = destination.toLowerCase();
  if (d === "logement") return "loi1975";
  if (d === "commerce" || d === "activité" || d === "activite" || d === "crèche" || d === "creche") return "commerce";
  return "aucun";
}

export const DELAI_OFFRE_MOIS: Record<Exclude<Regime, "aucun">, number> = { loi1975: 2, commerce: 1 };

/** Ce que l'agent note, lot par lot, sur la fiche (`offres_locataires[lotId]`). */
export type SuiviOffre = {
  /** Prix offert, net vendeur ; à défaut, celui de la grille. */
  prix?: number;
  /** Désignation des lots selon l'état descriptif de division (« lots n° 12 et 45 »). */
  lotsEdd?: string;
  envoyeeLe?: string;
  mode?: "lrar" | "commissaire" | "main_propre";
  reference?: string;
  /** Date de réception (avis de réception signé) ou de remise par le commissaire. */
  recueLe?: string;
  /** Le pli n'a pas été retiré : il faut passer par le commissaire de justice. */
  nonRetire?: boolean;
  reponse?: "acceptee" | "acceptee_pret" | "refusee";
  /** Date d'ENVOI de la réponse du locataire (point de départ de la réalisation). */
  reponseLe?: string;
  /** La vente au locataire est signée : le droit est épuisé. */
  venteLe?: string;
  notes?: string;
  /** Les nouvelles notifications, la plus récente en dernier (voir `Renotif`). */
  renotifs?: Renotif[];
};

/**
 * La re-notification (MAV, 04/12 ; « Go re-notification du locataire », 24/12) :
 * l'offre purgée, le propriétaire décide de vendre à un tiers « à des
 * conditions ou à un prix plus avantageux pour l'acquéreur » — le locataire
 * doit en recevoir notification, à peine de nullité de la vente (loi de 1975,
 * article 10, I, alinéa 4 ; code de commerce, article L. 145-46-1, alinéa 3).
 * Elle vaut offre, valable UN mois à compter de sa réception dans les deux
 * régimes ; acceptée, deux mois pour réaliser, quatre avec un prêt. Le notaire
 * la fait si le bailleur ne l'a pas faite : le BO la prépare pour le bailleur.
 */
export type Renotif = {
  /** Le nouveau prix offert, net vendeur. */
  prix?: number;
  /** Les conditions plus avantageuses, en clair (« sans condition suspensive de prêt »…). */
  conditions?: string;
  envoyeeLe?: string;
  mode?: "lrar" | "commissaire" | "main_propre";
  reference?: string;
  recueLe?: string;
  nonRetire?: boolean;
  reponse?: "acceptee" | "acceptee_pret" | "refusee";
  reponseLe?: string;
  venteLe?: string;
};

export const DELAI_RENOTIF_MOIS = 1;

function lireNotification(o: Record<string, unknown>) {
  const mode = S(o.mode);
  const rep = S(o.reponse);
  return {
    prix: N(o.prix) || undefined,
    envoyeeLe: S(o.envoyeeLe).slice(0, 10) || undefined,
    mode: mode === "lrar" || mode === "commissaire" || mode === "main_propre" ? mode as Renotif["mode"] : undefined,
    reference: S(o.reference) || undefined,
    recueLe: S(o.recueLe).slice(0, 10) || undefined,
    nonRetire: o.nonRetire === true || undefined,
    reponse: rep === "acceptee" || rep === "acceptee_pret" || rep === "refusee" ? rep as Renotif["reponse"] : undefined,
    reponseLe: S(o.reponseLe).slice(0, 10) || undefined,
    venteLe: S(o.venteLe).slice(0, 10) || undefined,
  };
}

export function lireRenotif(v: unknown): Renotif {
  if (!v || typeof v !== "object") return {};
  const o = v as Record<string, unknown>;
  return { ...lireNotification(o), conditions: S(o.conditions) || undefined };
}

export function lireSuivi(v: unknown): SuiviOffre {
  if (!v || typeof v !== "object") return {};
  const o = v as Record<string, unknown>;
  const mode = S(o.mode);
  const rep = S(o.reponse);
  const renotifs = Array.isArray(o.renotifs) ? o.renotifs.map(lireRenotif) : [];
  return {
    prix: N(o.prix) || undefined,
    lotsEdd: S(o.lotsEdd) || undefined,
    envoyeeLe: S(o.envoyeeLe).slice(0, 10) || undefined,
    mode: mode === "lrar" || mode === "commissaire" || mode === "main_propre" ? mode : undefined,
    reference: S(o.reference) || undefined,
    recueLe: S(o.recueLe).slice(0, 10) || undefined,
    nonRetire: o.nonRetire === true || undefined,
    reponse: rep === "acceptee" || rep === "acceptee_pret" || rep === "refusee" ? rep : undefined,
    reponseLe: S(o.reponseLe).slice(0, 10) || undefined,
    venteLe: S(o.venteLe).slice(0, 10) || undefined,
    notes: S(o.notes) || undefined,
    ...(renotifs.length ? { renotifs } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Les délais                                                           */
/* ------------------------------------------------------------------ */

/**
 * Ajoute des mois à une date « AAAA-MM-JJ », à la française : le délai
 * expire le jour du dernier mois qui porte le même quantième, ou le dernier
 * jour du mois s'il n'y en a pas (article 641 du code de procédure civile).
 */
export function ajouterMois(jour: string, mois: number): string {
  const [a, m, j] = jour.split("-").map(Number);
  const cible = new Date(Date.UTC(a, m - 1 + mois, 1));
  const dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate();
  cible.setUTCDate(Math.min(j, dernier));
  return cible.toISOString().slice(0, 10);
}

export const joursEntre = (de: string, a: string) =>
  Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86400000);

export type EtapeOffre =
  | "sans_droit"   // bureaux, annexes : pas d'offre à faire
  | "a_preparer"   // pas de prix
  | "a_envoyer"    // prix connu, rien d'envoyé
  | "envoyee"      // partie, réception pas encore notée
  | "non_retiree"  // pli non retiré : commissaire de justice
  | "en_cours"     // reçue, le délai pour répondre court
  | "acceptee"     // acceptée, le délai de réalisation court
  | "refusee"      // refusée : le lot est libre pour un tiers
  | "purgee"       // pas de réponse dans le délai : purgée
  | "caduque"      // acceptée, mais vente non réalisée dans le délai
  | "vendue";      // vendue au locataire

export type EtatOffre = {
  regime: Regime;
  etape: EtapeOffre;
  libelle: string;
  /** Fin du délai pour répondre (inclus). */
  finOffre?: string;
  /** Fin du délai de réalisation (inclus), après acceptation. */
  finRealisation?: string;
  /** Jours restants sur le délai qui court (0 = dernier jour). */
  joursRestants?: number;
  /** Le lot peut-il être vendu à un tiers ? */
  libreAuxTiers: boolean;
};

export function etatOffre(regime: Regime, s: SuiviOffre, prix: number | undefined, aujourdHui: string): EtatOffre {
  if (regime === "aucun") {
    return { regime, etape: "sans_droit", libelle: "Pas de droit de préemption ni de préférence", libreAuxTiers: true };
  }
  const delai = DELAI_OFFRE_MOIS[regime];
  if (s.venteLe) return { regime, etape: "vendue", libelle: `Vendu au locataire le ${fr(s.venteLe)}`, libreAuxTiers: false };
  if (!s.envoyeeLe) {
    return prix
      ? { regime, etape: "a_envoyer", libelle: "Offre à notifier", libreAuxTiers: false }
      : { regime, etape: "a_preparer", libelle: "Prix à fixer", libreAuxTiers: false };
  }
  if (!s.recueLe) {
    return s.nonRetire
      ? { regime, etape: "non_retiree", libelle: "Pli non retiré : faire signifier par commissaire de justice", libreAuxTiers: false }
      : { regime, etape: "envoyee", libelle: `Envoyée le ${fr(s.envoyeeLe)} — réception à noter`, libreAuxTiers: false };
  }
  const finOffre = ajouterMois(s.recueLe, delai);
  if (s.reponse === "refusee") {
    return { regime, etape: "refusee", libelle: "Refusée par le locataire", finOffre, libreAuxTiers: true };
  }
  if (s.reponse === "acceptee" || s.reponse === "acceptee_pret") {
    const depart = s.reponseLe ?? s.recueLe;
    const finRealisation = ajouterMois(depart, s.reponse === "acceptee_pret" ? 4 : 2);
    const reste = joursEntre(aujourdHui, finRealisation);
    return reste < 0
      ? { regime, etape: "caduque", libelle: `Acceptée, vente non réalisée au ${fr(finRealisation)} : acceptation sans effet`, finOffre, finRealisation, libreAuxTiers: true }
      : { regime, etape: "acceptee", libelle: `Acceptée${s.reponse === "acceptee_pret" ? " avec prêt" : ""} — vente à réaliser au plus tard le ${fr(finRealisation)}`, finOffre, finRealisation, joursRestants: reste, libreAuxTiers: false };
  }
  const reste = joursEntre(aujourdHui, finOffre);
  return reste < 0
    ? { regime, etape: "purgee", libelle: `Sans réponse au ${fr(finOffre)} : droit purgé`, finOffre, libreAuxTiers: true }
    : { regime, etape: "en_cours", libelle: `Le locataire a jusqu'au ${fr(finOffre)} pour répondre`, finOffre, joursRestants: reste, libreAuxTiers: false };
}

/**
 * L'état d'une nouvelle notification : un mois pour répondre à compter de la
 * réception, dans les deux régimes ; acceptée, deux mois pour réaliser
 * (quatre avec un prêt) depuis l'envoi de la réponse ; sans réponse, caduque.
 */
export function etatRenotif(regime: Exclude<Regime, "aucun">, r: Renotif, aujourdHui: string): EtatOffre {
  if (r.venteLe) return { regime, etape: "vendue", libelle: `Vendu au locataire le ${fr(r.venteLe)} (nouvelle offre)`, libreAuxTiers: false };
  if (!r.envoyeeLe) {
    return r.prix || r.conditions
      ? { regime, etape: "a_envoyer", libelle: "Nouvelle offre à notifier", libreAuxTiers: false }
      : { regime, etape: "a_preparer", libelle: "Nouvelle offre : prix ou conditions à fixer", libreAuxTiers: false };
  }
  if (!r.recueLe) {
    return r.nonRetire
      ? { regime, etape: "non_retiree", libelle: "Nouvelle offre : pli non retiré, faire signifier par commissaire de justice", libreAuxTiers: false }
      : { regime, etape: "envoyee", libelle: `Nouvelle offre envoyée le ${fr(r.envoyeeLe)} — réception à noter`, libreAuxTiers: false };
  }
  const finOffre = ajouterMois(r.recueLe, DELAI_RENOTIF_MOIS);
  if (r.reponse === "refusee") return { regime, etape: "refusee", libelle: "Nouvelle offre refusée par le locataire", finOffre, libreAuxTiers: true };
  if (r.reponse === "acceptee" || r.reponse === "acceptee_pret") {
    const finRealisation = ajouterMois(r.reponseLe ?? r.recueLe, r.reponse === "acceptee_pret" ? 4 : 2);
    const reste = joursEntre(aujourdHui, finRealisation);
    return reste < 0
      ? { regime, etape: "caduque", libelle: `Nouvelle offre acceptée, vente non réalisée au ${fr(finRealisation)} : acceptation sans effet`, finOffre, finRealisation, libreAuxTiers: true }
      : { regime, etape: "acceptee", libelle: `Nouvelle offre acceptée${r.reponse === "acceptee_pret" ? " avec prêt" : ""} — vente à réaliser au plus tard le ${fr(finRealisation)}`, finOffre, finRealisation, joursRestants: reste, libreAuxTiers: false };
  }
  const reste = joursEntre(aujourdHui, finOffre);
  return reste < 0
    ? { regime, etape: "purgee", libelle: `Nouvelle offre sans réponse au ${fr(finOffre)} : caduque`, finOffre, libreAuxTiers: true }
    : { regime, etape: "en_cours", libelle: `Le locataire a jusqu'au ${fr(finOffre)} pour répondre à la nouvelle offre`, finOffre, joursRestants: reste, libreAuxTiers: false };
}

/** Une offre d'un tiers sur la fiche qui vend le lot (vente au détail). */
export type OffreTiers = { ficheId: string; lotsOrigine: string[]; prixNv: number; statut: string; le?: string };

/** Le prix le plus bas déjà notifié au locataire (offre puis nouvelles offres envoyées). */
export function prixNotifie(s: SuiviOffre, prixPremiere?: number): number | undefined {
  const prix = [
    s.envoyeeLe ? prixPremiere : undefined,
    ...(s.renotifs ?? []).filter((r) => r.envoyeeLe).map((r) => r.prix),
  ].filter((x): x is number => !!x && x > 0);
  return prix.length ? Math.min(...prix) : undefined;
}

/**
 * Faut-il notifier à nouveau ? Le droit du locataire est purgé (le lot est
 * libre aux tiers) et une offre d'un tiers, non refusée, porte sur ce lot à un
 * net vendeur plus bas que le dernier prix notifié. Une offre sur plusieurs
 * lots à un prix global ne se compare pas lot par lot : elle est signalée
 * « à vérifier ». Les conditions (sans prêt, délai…) ne se lisent pas dans
 * une offre : l'agent ouvre une nouvelle notification à la main.
 */
export function aRenotifier(p: {
  lotId: string;
  etat: EtatOffre;
  prixNotifie?: number;
  offres: OffreTiers[];
  /** Les lots principaux des autres unités : une fiche qui en contient un est une fiche réunie. */
  autresUnites: string[];
}): { due: boolean; aVerifier: boolean; offre?: OffreTiers } {
  if (!p.etat.libreAuxTiers || !p.prixNotifie) return { due: false, aVerifier: false };
  const vivantes = p.offres.filter((o) => o.lotsOrigine.includes(p.lotId) && !/refus|annul/i.test(o.statut) && o.prixNv > 0);
  const seules = vivantes.filter((o) => !o.lotsOrigine.some((l) => p.autresUnites.includes(l)));
  const plusBasse = seules.filter((o) => o.prixNv < p.prixNotifie!).sort((a, b) => a.prixNv - b.prixNv)[0];
  if (plusBasse) return { due: true, aVerifier: false, offre: plusBasse };
  const globale = vivantes.find((o) => o.lotsOrigine.some((l) => p.autresUnites.includes(l)));
  return globale ? { due: false, aVerifier: true, offre: globale } : { due: false, aVerifier: false };
}

const fr = (iso: string) => {
  const [a, m, j] = iso.split("-");
  return `${j}/${m}/${a}`;
};

/* ------------------------------------------------------------------ */
/* Le texte de l'offre                                                  */
/* ------------------------------------------------------------------ */

/** Le paragraphe de l'offre : ce qui est offert, à quel prix, à quelles conditions. */
export function paragrapheOffre(p: {
  regime: Exclude<Regime, "aucun">;
  designation: string;
  annexes: string[];
  lotsEdd?: string;
  adresse: string;
  prix: number;
  prixLettres: string;
}): string[] {
  const lots = p.lotsEdd ? ` (${p.lotsEdd} de l'état descriptif de division)` : "";
  const annexes = p.annexes.length ? `, avec ${p.annexes.join(" et ")}` : "";
  const base = p.regime === "loi1975"
    ? "Conformément à l'article 10, I, de la loi n° 75-1351 du 31 décembre 1975, nous vous notifions notre intention de vendre le logement que vous occupez"
    : "Conformément à l'article L. 145-46-1 du code de commerce, nous vous notifions notre intention de vendre le local que vous occupez";
  return [
    `${base} dans l'immeuble situé ${p.adresse} : ${p.designation}${annexes}${lots}.`,
    `Le prix de la vente est de <b>${p.prixLettres}</b>, payable comptant le jour de la signature de l'acte authentique. `
      + "Aucun honoraire de négociation n'est à votre charge. Les frais de l'acte (droits de mutation, émoluments du notaire) sont à la charge de l'acquéreur, comme dans toute vente. "
      + "Le bien est vendu en l'état, dans le cadre du règlement de copropriété de l'immeuble.",
    `La présente notification vaut <b>offre de vente à votre profit</b>. Vous disposez d'un délai ${p.regime === "loi1975" ? "de deux mois" : "d'un mois"} `
      + "à compter de sa réception pour nous faire connaître votre réponse, par lettre recommandée avec demande d'avis de réception. "
      + "Si vous entendez recourir à un prêt pour financer cette acquisition, merci de le préciser dans votre réponse.",
  ];
}

/** Le texte de la nouvelle notification : ce qui change, et le délai d'un mois. */
export function paragrapheRenotif(p: {
  regime: Exclude<Regime, "aucun">;
  designation: string;
  annexes: string[];
  lotsEdd?: string;
  adresse: string;
  premiereLe?: string;
  prixPremiereLettres?: string;
  prixLettres: string;
  conditions?: string;
}): string[] {
  const lots = p.lotsEdd ? ` (${p.lotsEdd} de l'état descriptif de division)` : "";
  const annexes = p.annexes.length ? `, avec ${p.annexes.join(" et ")}` : "";
  const texte = p.regime === "loi1975"
    ? "l'article 10, I, alinéa 4, de la loi n° 75-1351 du 31 décembre 1975"
    : "l'article L. 145-46-1, alinéa 3, du code de commerce";
  const avant = p.premiereLe
    ? `Par lettre du ${fr(p.premiereLe)}, nous vous avons notifié une offre de vente${p.prixPremiereLettres ? ` au prix de ${p.prixPremiereLettres}` : ""}, à laquelle il n'a pas été donné suite. `
    : "";
  return [
    `${avant}Nous avons décidé de vendre le ${p.regime === "loi1975" ? "logement" : "local"} que vous occupez dans l'immeuble situé ${p.adresse} : ${p.designation}${annexes}${lots}, `
      + "à des conditions ou à un prix plus avantageux pour l'acquéreur. "
      + `Conformément à ${texte}, nous vous notifions ces nouvelles conditions.`,
    `Le prix de la vente est désormais de <b>${p.prixLettres}</b>, payable comptant le jour de la signature de l'acte authentique. `
      + (p.conditions ? `${p.conditions.charAt(0).toUpperCase()}${p.conditions.slice(1).replace(/\.?\s*$/, ".")} ` : "")
      + "Aucun honoraire de négociation n'est à votre charge. Les frais de l'acte (droits de mutation, émoluments du notaire) sont à la charge de l'acquéreur, comme dans toute vente. "
      + "Le bien est vendu en l'état, dans le cadre du règlement de copropriété de l'immeuble.",
    "La présente notification vaut <b>offre de vente à votre profit</b>. Elle est valable <b>un mois</b> à compter de sa réception ; "
      + "l'offre qui n'a pas été acceptée dans ce délai est caduque. Votre réponse est à faire connaître par lettre recommandée avec demande d'avis de réception. "
      + "Si vous entendez recourir à un prêt pour financer cette acquisition, merci de le préciser dans votre réponse.",
  ];
}

/* ------------------------------------------------------------------ */
/* Les offres d'un immeuble                                             */
/* ------------------------------------------------------------------ */

type UniteGrille = {
  id: string; numero: string; designation: string; annexes: string[]; destination: string;
  occupe: boolean; annexeSeule: boolean; prixHai: number;
};

export type LigneOffre = {
  lotId: string;
  numero: string;
  designation: string;
  annexes: string[];
  destination: string;
  regime: Regime;
  locataires: string[];
  /** Le net vendeur de la grille (mandat par lots d'abord, sinon l'opération). */
  prixGrille?: number;
  /** D'où vient le prix de la grille. */
  sourcePrix?: "mandat" | "operation";
  /** La ligne du mandat par lots qui donne le prix (numéro, annexes comprises dans le prix). */
  ligneMandat?: { numero: string; annexes: string[] };
  /** Le prix retenu pour l'offre : saisi, sinon celui de la grille. */
  prix?: number;
  suivi: SuiviOffre;
  /** L'état de la notification en cours : la dernière nouvelle offre s'il y en a une, sinon la première. */
  etat: EtatOffre;
  /** L'état de la première offre, gardé quand une nouvelle offre a pris le relais. */
  etatPremiere: EtatOffre;
  /** Le prix le plus bas déjà notifié. */
  prixNotifie?: number;
  /** Une offre d'un tiers sous le prix notifié : notifier à nouveau. */
  renotifDue: boolean;
  /** Une offre globale sur plusieurs lots : à vérifier à la main. */
  renotifAVerifier: boolean;
  offreTiers?: OffreTiers;
};

/**
 * Une ligne par unité de vente principale OCCUPÉE : son régime, ses
 * locataires, son prix (net vendeur du mandat par lots quand le numéro y
 * figure, sinon de la grille de l'opération au taux de vente), son suivi.
 */
export function offresDuBien(p: {
  unites: UniteGrille[];
  mandat?: { numero: string; nv: number; annexes?: string[] }[];
  tauxVente: number;
  /** Les lots de l'état locatif : leur « N° copro » peut porter le numéro du mandat (Nanterre : 10 → 101). */
  lots?: Record<string, unknown>[];
  locataires: Record<string, unknown>[];
  suivis: unknown;
  aujourdHui: string;
  /** Les offres des tiers sur les fiches de lots de l'immeuble. */
  offresTiers?: OffreTiers[];
}): LigneOffre[] {
  const principaux = p.unites.filter((u) => !u.annexeSeule).map((u) => u.id);
  const suivis = p.suivis && typeof p.suivis === "object" ? (p.suivis as Record<string, unknown>) : {};
  return p.unites.filter((u) => u.occupe && !u.annexeSeule).map((u) => {
    const regime = regimeDe(u.destination);
    const lot = p.lots?.find((l) => S(l._id) === u.id);
    const numeros = lot ? numerosAuMandat(lot) : [u.numero];
    const m = numeros.map((n) => p.mandat?.find((x) => x.numero === n && x.nv > 0)).find(Boolean);
    const prixGrille = m ? m.nv : u.prixHai > 0 ? Math.round(u.prixHai / (1 + p.tauxVente / 100)) : undefined;
    const suivi = lireSuivi(suivis[u.id]);
    const prix = suivi.prix ?? prixGrille;
    const locataires = p.locataires
      .filter((x) => Array.isArray(x.LOTs) && (x.LOTs as unknown[]).map(String).includes(u.id))
      .map((x) => S(x.formatted_name) || S(x.pm_nom))
      .filter(Boolean);
    const etatPremiere = etatOffre(regime, suivi, prix, p.aujourdHui);
    const derniere = suivi.renotifs?.[suivi.renotifs.length - 1];
    /* Une nouvelle offre ne prend le relais qu'une fois la première purgée. */
    const etat = regime !== "aucun" && derniere && etatPremiere.libreAuxTiers
      ? etatRenotif(regime, derniere, p.aujourdHui)
      : etatPremiere;
    const notifie = prixNotifie(suivi, prix);
    const r = regime === "aucun"
      ? { due: false, aVerifier: false }
      : aRenotifier({ lotId: u.id, etat, prixNotifie: notifie, offres: p.offresTiers ?? [], autresUnites: principaux.filter((x) => x !== u.id) });
    return {
      lotId: u.id, numero: u.numero, designation: u.designation, annexes: u.annexes, destination: u.destination,
      regime, locataires, prixGrille, sourcePrix: m ? "mandat" : prixGrille ? "operation" : undefined,
      ...(m ? { ligneMandat: { numero: m.numero, annexes: m.annexes ?? [] } } : {}),
      prix, suivi, etat, etatPremiere, prixNotifie: notifie,
      renotifDue: r.due, renotifAVerifier: r.aVerifier, offreTiers: r.offre,
    };
  });
}

/** Le résumé pour la liste des pièces : « 3 notifiées sur 11 · 2 en cours · 1 purgée ». */
export function resumeOffres(ls: LigneOffre[]): { aFaire: number; total: number; texte: string } {
  const avecDroit = ls.filter((l) => l.regime !== "aucun");
  const n = (e: EtapeOffre[]) => avecDroit.filter((l) => e.includes(l.etat.etape)).length;
  const notifiees = avecDroit.filter((l) => !!l.suivi.envoyeeLe).length;
  const morceaux = [
    `${notifiees} notifiée${notifiees > 1 ? "s" : ""} sur ${avecDroit.length}`,
    n(["en_cours"]) ? `${n(["en_cours"])} en cours` : "",
    n(["acceptee", "vendue"]) ? `${n(["acceptee", "vendue"])} acceptée${n(["acceptee", "vendue"]) > 1 ? "s" : ""}` : "",
    n(["purgee", "refusee", "caduque"]) ? `${n(["purgee", "refusee", "caduque"])} purgée${n(["purgee", "refusee", "caduque"]) > 1 ? "s" : ""}` : "",
  ].filter(Boolean);
  return { aFaire: avecDroit.length - notifiees, total: avecDroit.length, texte: morceaux.join(" · ") };
}

/* ------------------------------------------------------------------ */
/* Avant d'accepter une offre sur une fiche de lot                       */
/* ------------------------------------------------------------------ */

/**
 * La question posée avant d'accepter une offre sur une fiche de la vente au
 * détail (MAV, 24/12 : « poser une question » plutôt que bloquer). Pour
 * chaque lot vendu par la fiche qui ouvre un droit au locataire : droit pas
 * encore purgé (offre à notifier, délai qui court, pli non retiré…), ou purgé
 * mais à un prix plus haut que celui de cette offre (re-notifier). Une offre
 * sur plusieurs lots à un prix global ne se compare pas lot par lot : elle
 * le dit. Rien : la liste est vide, on accepte sans question.
 */
export function avantAcceptation(p: {
  lots: { id: string; numero?: string; destination?: string; occupe: boolean }[];
  suivis: unknown;
  prixNv?: number;
  aujourdHui: string;
}): string[] {
  const suivis = p.suivis && typeof p.suivis === "object" ? (p.suivis as Record<string, unknown>) : {};
  const avecDroit = p.lots.filter((l) => l.occupe && regimeDe(l.destination ?? "") !== "aucun");
  const global = avecDroit.length > 1;
  const out: string[] = [];
  for (const l of avecDroit) {
    const regime = regimeDe(l.destination ?? "") as Exclude<Regime, "aucun">;
    const nom = `Lot ${l.numero || "?"}`;
    const s = lireSuivi(suivis[l.id]);
    if (!s.envoyeeLe) { out.push(`${nom} : l'offre au locataire n'a pas été notifiée — son droit n'est pas purgé.`); continue; }
    const premiere = etatOffre(regime, s, s.prix ?? 1, p.aujourdHui);
    const derniere = s.renotifs?.[s.renotifs.length - 1];
    const e = derniere && premiere.libreAuxTiers ? etatRenotif(regime, derniere, p.aujourdHui) : premiere;
    if (!e.libreAuxTiers) { out.push(`${nom} : ${e.libelle.charAt(0).toLowerCase()}${e.libelle.slice(1)} — le droit du locataire n'est pas purgé.`); continue; }
    const notifie = prixNotifie(s, s.prix);
    if (global) { if (notifie) out.push(`${nom} : offre globale sur plusieurs lots — vérifier que la part de ce lot ne passe pas sous les ${Math.round(notifie).toLocaleString("fr-FR")} € notifiés.`); continue; }
    if (notifie && p.prixNv && p.prixNv < notifie) {
      out.push(`${nom} : ${Math.round(p.prixNv).toLocaleString("fr-FR")} € net, sous les ${Math.round(notifie).toLocaleString("fr-FR")} € notifiés au locataire — il faut lui notifier ce nouveau prix (un mois pour répondre), sinon la vente est nulle.`);
    }
  }
  return out.map((x) => x.replace(/[\u202f\u00a0]/g, " "));
}

// Diffusion Plein Bail — la fiche devient une annonce.
//
// Le principe tient en une phrase : l'annonce est une FONCTION de la fiche.
// On ne pousse pas des changements au fil de l'eau — on calcule ce que
// l'annonce devrait être, on en tire une empreinte, et on republie quand
// l'empreinte diffère de celle qui est en ligne. Un seul endroit où se
// tromper, et une annonce désynchronisée se rattrape au tour suivant.
//
// Ce fichier ne parle à personne : il transforme, il ne transmet pas.
// Les appels réseau sont dans lib/bo/diffusion.ts.

import { masquerNoms } from "./masquer-noms";
import { dpeExige, estDetail, horsPleinBail, horsSite } from "./bo/vente-detail";
import type { BienData } from "./bubble/server";
import { synthese } from "./mandat";
import { BAUX_LIBRES, situationLot } from "./referentiels";

const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

const N = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * Une SURFACE, où le zéro vaut absence.
 *
 * Plein Bail refuse le zéro : `listing_lots_surface_carrez_check` impose
 * `surface_carrez > 0`, et `surface_m2` impose `NULL OR > 0`. Un `NULL` passe,
 * un `0` casse toute la publication — c'est l'erreur rencontrée sur Nanterre,
 * « new row for relation "listing_lots" violates check constraint
 * "listing_lots_surface_carrez_check" ».
 *
 * Et ce n'est pas un accident de saisie : le BO pose délibérément 0 sur les
 * caves et les parkings, qui ne se comptent qu'au lot (§4 du contexte, et
 * `DEST_AU_LOT`). Les 17 caves et parkings de Nanterre suffisaient donc à
 * bloquer l'immeuble entier. Sémantiquement les deux bases sont d'accord :
 * « pas de Carrez » n'est pas « zéro mètre carré ».
 */
const SURF = (v: unknown) => {
  const n = N(v);
  return n !== undefined && n > 0 ? n : undefined;
};
/** Le miroir Bubble stocke les numéros tantôt en texte, tantôt en nombre. */
const T = (v: unknown) =>
  typeof v === "number" ? String(v) : typeof v === "string" && v.trim() ? v.trim() : undefined;

/* --------------------------------------------------------------- Statuts */

/** Les statuts d'annonce de Plein Bail (énumération `listing_status`). */
export type StatutAnnonce =
  | "draft" | "pending_review" | "online" | "rejected"
  | "sous_offre" | "vendu" | "expired" | "suspended";

/**
 * Ce que l'annonce devrait être, vu du BO.
 *
 * C'est ici que se joue « ça doit s'enlever quand le mandat prend fin » :
 * le statut ne se saisit jamais, il se déduit. Personne ne clique quand un
 * mandat arrive à échéance — d'où le calcul plutôt que le bouton.
 */
/**
 * Une fiche archivée n'a plus rien à faire en ligne, quel que soit son statut
 * (MAV, 11/12/26 : Montereau et Melun, archivées « vendu » au statut 6, sont
 * restées sur le site et sur Plein Bail plus d'un mois). Le statut d'une fiche
 * archivée n'est pas remis à jour : c'est l'archivage qu'il faut lire.
 */
export function ficheArchivee(im: Record<string, unknown>): boolean {
  return im.archived === true || im.archived === "true";
}

export function statutCible(b: BienData, mandat: Record<string, unknown> | null): {
  statut: StatutAnnonce | null;
  motif: string;
} {
  const statutBien = String(b.im.Statut ?? "");
  const rang = parseInt(statutBien, 10);

  if (ficheArchivee(b.im)) return { statut: null, motif: "Fiche archivée." };
  /* MAV, 18/12 : la vente au détail ne va sur Plein Bail que pour un lot loué. */
  const horsPb = horsPleinBail(b.im, b.lots ?? []);
  if (horsPb) return { statut: null, motif: horsPb };
  if (b.im.pb_coche === false) return { statut: null, motif: "Case « Plein Bail » décochée." };
  if (!mandat) return { statut: null, motif: "Aucun mandat de vente signé." };
  if (mandat.publication_web_yn === false) {
    return { statut: null, motif: "Le mandant a refusé la publication en ligne (article 6.4)." };
  }
  const statutMandat = String(mandat.Statut ?? "");
  if (statutMandat === "Annulé") {
    return { statut: "suspended", motif: "Mandat annulé — retrait immédiat." };
  }
  if (statutMandat === "Expiré") {
    return { statut: "expired", motif: "Mandat expiré." };
  }
  const fin = S(mandat.date_fin);
  if (fin && new Date(fin) < new Date()) {
    return { statut: "expired", motif: `Mandat arrivé à échéance le ${new Date(fin).toLocaleDateString("fr-FR")}.` };
  }
  if (rang === 0) return { statut: "suspended", motif: "Immeuble retiré." };
  if (rang === 11) return { statut: "vendu", motif: "Bien vendu." };
  /* La frontière est l'ACCEPTATION de l'offre, pas sa réception. Une offre
     reçue ne change rien : le bien reste en ligne, marqué « sous offre », ce
     qui attire des acquéreurs de repli si elle tombe. Dès que le vendeur
     accepte, on passe en compromis et l'annonce sort de la diffusion. */
  if (rang >= 8 && rang <= 10) {
    return { statut: "suspended", motif: "Offre acceptée, dossier au compromis — l'annonce est retirée." };
  }
  if (rang === 7) {
    return { statut: "sous_offre", motif: "Offre reçue, non encore acceptée — l'annonce reste en ligne, marquée." };
  }
  /* Le statut 5 est la commercialisation réservée au fichier clients : jamais
     en ligne, ni ici ni sur le site (décision MAV du 21/10, contrat §3). La
     mise en ligne se décide à la main, une fois le bien passé au statut 6. */
  if (rang === 5) {
    return { statut: null, motif: "Commercialisé auprès du fichier clients (A/B) : jamais publié en ligne." };
  }
  if (rang >= 6) return { statut: "online", motif: "Commercialisé." };
  return { statut: null, motif: "Le bien n'est pas encore au stade de la commercialisation." };
}

/**
 * Le mandat de vente en vigueur sur ce bien, s'il y en a un : un mandat signé
 * et non annulé prime ; à défaut, le plus récent.
 */
export function mandatEnVigueur(mandats: Record<string, unknown>[]): Record<string, unknown> | null {
  /* Une délégation de mandat reçue compte comme un mandat de vente (MAV, 10/11). */
  const vente = mandats.filter((m) => ["Vente", "Délégation"].includes(String(m.Type ?? "Vente")));
  const signes = vente.filter(
    (m) => (m.date_signature || m.pdf_signed) && String(m.Statut ?? "") !== "Annulé",
  );
  const pool = signes.length ? signes : vente;
  return (
    [...pool].sort((a, b) =>
      String(b.date_effet ?? b["Created Date"] ?? "").localeCompare(String(a.date_effet ?? a["Created Date"] ?? "")),
    )[0] ?? null
  );
}

/** Le mandat permet-il encore une publication en ligne ? Signé, en cours, et
 *  sans refus du mandant (article 6.4). Sert au site et au compteur off-market. */
export function mandatPermetLigne(mandat: Record<string, unknown> | null): boolean {
  if (!mandat) return false;
  if (!S(mandat.date_signature) && !S(mandat.pdf_signed)) return false;
  if (mandat.publication_web_yn === false) return false;
  const st = String(mandat.Statut ?? "");
  if (st === "Annulé" || st === "Expiré") return false;
  const fin = S(mandat.date_fin);
  if (fin && new Date(fin) < new Date()) return false;
  return true;
}

/* ------------------------------------------------- Site France Immeuble */

/** Les deux statuts que connaît `biens_a_vendre` côté site. */
export type StatutSite = "en_vente" | "sous_offre";

/**
 * Ce que le bien devrait être sur le site (contrat §3).
 *
 * La différence avec Plein Bail tient en une ligne : sur le site, un bien DÉJÀ
 * publié reste affiché « Sous offre » de l'offre reçue à l'acte programmé
 * (statuts 7 à 10). Un bien qui n'a jamais été publié, lui, reste off-market
 * jusqu'à la vente : il n'apparaît pas parce qu'il passe sous offre.
 */
export function statutSite(
  b: BienData,
  mandat: Record<string, unknown> | null,
  dejaPublie: boolean,
): { statut: StatutSite | null; motif: string } {
  if (ficheArchivee(b.im)) return { statut: null, motif: "Fiche archivée." };
  /* MAV, 18/12 : aucun lot de la vente au détail sur le site, sauf les murs occupés. */
  const hors = horsSite(b.im, b.lots ?? []);
  if (hors) return { statut: null, motif: hors };
  if (b.im.site_coche === false) return { statut: null, motif: "Case « Site France Immeuble » décochée." };
  if (!mandat) return { statut: null, motif: "Aucun mandat de vente signé." };
  if (mandat.publication_web_yn === false) {
    return { statut: null, motif: "Le mandant a refusé la publication en ligne (article 6.4)." };
  }
  if (!mandatPermetLigne(mandat)) return { statut: null, motif: "Le mandat n'est plus en cours." };
  const rang = parseInt(String(b.im.Statut ?? ""), 10);
  if (rang === 6) return { statut: "en_vente", motif: "Commercialisé." };
  if (rang >= 7 && rang <= 10) {
    return dejaPublie
      ? { statut: "sous_offre", motif: "Sous offre jusqu'à l'acte : le bien reste affiché, marqué." }
      : { statut: null, motif: "Jamais publié : le bien reste off-market jusqu'à la vente." };
  }
  if (rang === 11) return { statut: null, motif: "Vendu : il rejoindra les ventes après validation." };
  if (rang === 5) return { statut: null, motif: "Commercialisé auprès du fichier clients (A/B) : jamais publié en ligne." };
  if (rang === 0) return { statut: null, motif: "Immeuble retiré." };
  return { statut: null, motif: "Le bien n'est pas encore au stade de la commercialisation." };
}

/** Une ligne de `biens_a_vendre`, sans les champs que la base ou le dépôt fixent
 *  (slug, photos, dates). */
export type LigneSite = {
  id: string;
  statut: StatutSite;
  titre: string;
  description: string | null;
  ville: string;
  dept: string;
  type: string;
  surface: number | null;
  lots: number | null;
  annee_construction: number | null;
  loyer_hc_an: number | null;
  prix_hai: number;
  rendement: number | null;
  occupation: number | null;
  prix_m2: number | null;
  /** La PIRE classe des lots (contrat §3.1, 02/11) ; `dpe_min` la meilleure. */
  dpe: string | null;
  travaux: string | null;
  /* ---- « Au niveau de Plein Bail » (demande du site, 02/11). Tout est
     facultatif côté site : il affiche ce qui arrive et cache le reste. */
  code_postal: string | null;
  commune_population: number | null;
  loyer_hc_an_potentiel: number | null;
  rendement_potentiel: number | null;
  travaux_total: number;
  dpe_min: string | null;
  occupation_lots: number | null;
  type_dominant: "habitation" | "commercial" | "bureau" | null;
  mixte: boolean;
  monopropriete: boolean;
  taxe_fonciere: number | null;
  taxe_fonciere_recuperable: number | null;
  charges_copro: number | null;
  charges_copro_recuperables: number | null;
  prix_net_vendeur: number | null;
  honoraires: number | null;
  prix_precedent: number | null;
  prix_baisse_le: string | null;
  /** À qui s'adresse le bien (le site, 02/11) : « Investisseur »,
   *  « Marchand de biens », les deux, ou vide = non précisé. */
  operations: ("Investisseur" | "Marchand de biens")[];
};

/** Une ligne de `biens_lots` : l'état locatif, sans un nom (contrat §3.2). */
export type LotSite = {
  bien: string;
  numero: string;
  ordre: number;
  type: "habitation" | "commerce" | "bureau" | "activite" | "parking" | "cave" | "autre";
  typologie: string | null;
  etage: number | null;
  statut: "occupe" | "libre";
  bail: "nu" | "meuble" | "commercial" | "professionnel" | "derogatoire" | "mixte" | "saisonnier" | "autre" | null;
  bail_debut: string | null;
  bail_fin: string | null;
  surface: number | null;
  loyer_hc_mois: number | null;
  charges_mois: number | null;
  loyer_marche_mois: number | null;
  disponible_le: string | null;
  etat: "bon" | "a_rafraichir" | "a_renover" | null;
  travaux: number | null;
  dpe: string | null;
};

/** Le département sur deux caractères, Corse comprise. */
export function departement(cp: string | undefined): string {
  const c = (cp ?? "").replace(/\s/g, "");
  if (/^20/.test(c)) return /^20[01]/.test(c) ? "2A" : "2B";
  if (/^97/.test(c)) return c.slice(0, 3);
  return c.slice(0, 2);
}

/** Le type affiché sur le site, déduit des destinations des lots. */
/**
 * Ce qui est en vente, vu des annonces (MAV, 17/12 : « pour les locaux
 * commerciaux ça ne soit pas dans Immeuble mais dans local commercial, et que
 * le texte de l'annonce corresponde »). Un immeuble entier reste un immeuble,
 * quelle que soit sa destination (revirement du 16/12 pour SeLoger) ; un bien
 * en copropriété vendu seul prend la nature de son premier lot d'usage —
 * la même lecture que les portails (`typeSeLoger`, `typeLeboncoin`,
 * `natureDuBien`). `categorie` est celle de Plein Bail (`listing_category`).
 */
export type NatureVente = {
  categorie: "immeuble" | "commerce" | "bureau" | "appartement" | "maison" | "stationnement" | "autre";
  libelle: string;
  /** Un bien en copropriété vendu seul : ni « immeuble », ni « lots ». */
  seul: boolean;
};
const ANNEXES_VENTE = new Set(["cave", "parking", "parking_ext", "parking_ss", "box", "box_ss"]);
/** `venduSeul` : en copropriété, ou une maison de la vente au détail (28/12). */
export function natureVente(venduSeul: boolean, lots: { type_lot: string }[]): NatureVente {
  if (!venduSeul) return { categorie: "immeuble", libelle: "Immeuble de rapport", seul: false };
  const t = (lots.find((l) => !ANNEXES_VENTE.has(l.type_lot)) ?? lots[0])?.type_lot ?? "";
  if (t === "commerce") return { categorie: "commerce", libelle: "Local commercial", seul: true };
  if (t === "bureau") return { categorie: "bureau", libelle: "Bureaux", seul: true };
  if (t === "habitation_maison") return { categorie: "maison", libelle: "Maison", seul: true };
  if (t.startsWith("habitation_")) return { categorie: "appartement", libelle: "Appartement", seul: true };
  if (t.startsWith("parking") || t.startsWith("box")) return { categorie: "stationnement", libelle: "Parking", seul: true };
  return { categorie: "autre", libelle: "Local", seul: true };
}

/**
 * Les noms qui ne sortent jamais dans une annonce (MAV, 17/12 ; §8.3) :
 * l'enseigne et la société du local, les locataires de l'état locatif, et ce
 * que l'agent a ajouté sur la fiche (Diffusion › « Noms cachés »,
 * `noms_caches`). Le descriptif écrit à la main en est nettoyé avant de
 * partir sur Plein Bail, le site, les portails et les réseaux.
 */
export function nomsACacher(b: Pick<BienData, "im" | "locataires">): string[] {
  const im = b.im;
  const loc = (im.locataire_local && typeof im.locataire_local === "object" ? im.locataire_local : {}) as Record<string, unknown>;
  const texte = (v: unknown) => (typeof v === "string" && v.trim() ? [v.trim()] : []);
  return [
    ...texte(loc.enseigne), ...texte(loc.societe),
    ...(b.locataires ?? []).flatMap((l) => [...texte(l.formatted_name), ...texte(l.societe), ...texte(l.raison_sociale), ...texte(l.enseigne)]),
    ...(Array.isArray(im.noms_caches) ? (im.noms_caches as unknown[]).flatMap(texte) : []),
  ];
}

export function typeImmeuble(lots: Record<string, unknown>[]): string {
  const dests = new Set(lots.map((l) => String(l.Destination ?? "")));
  const logement = dests.has("Logement");
  const pro = dests.has("Commerce") || dests.has("Bureau");
  if (!logement && dests.has("Bureau") && !dests.has("Commerce")) return "Immeuble de bureaux";
  if (logement && pro) return "Immeuble mixte";
  return "Immeuble de rapport";
}

const arrondi = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * La fiche, telle que la reçoit `biens_a_vendre`. Mêmes informations que
 * Plein Bail, sans l'adresse : la commune et le département seulement.
 * Rendement et occupation partent EN POURCENTAGE (contrat §3).
 */
export function ligneSite(b: BienData, charge: ChargeUtile, statut: StatutSite): LigneSite {
  const im = b.im;
  const surfaceLot = (l: LotAnnonce) => l.surface_carrez ?? l.surface_m2 ?? 0;
  const surface = charge.lots.reduce((s, l) => s + surfaceLot(l), 0);
  const surfaceOcc = charge.lots.filter((l) => l.statut === "occupe").reduce((s, l) => s + surfaceLot(l), 0);
  const loyerAn = charge.lots.reduce((s, l) => s + (l.statut === "occupe" ? l.loyer_mensuel_hc ?? 0 : 0), 0) * 12;
  const prix = N(im.prix_hai) ?? 0;
  const rendement = prix > 0 && loyerAn > 0 ? arrondi((loyerAn / prix) * 100) : null;
  /* Une seule lettre pour tout l'immeuble : on ne la donne que si tous les lots
     renseignés ont la même. Choisir la meilleure serait flatteur, la pire
     injuste ; mieux vaut se taire. */
  /* La pire et la meilleure lettre, désormais (le site, 02/11) : l'acquéreur
     filtre sur la pire, et la fourchette se lit d'un coup d'œil. */
  const dpes = [...new Set(charge.lots.map((l) => l.dpe_lot).filter((d): d is string => !!d))].sort();
  const ville = S(im.adresse_ville) ?? "";
  /* Un local commercial vendu seul est un « Local commercial », pas un
     immeuble de rapport d'un lot (MAV, 17/12). */
  const nature = natureVente(im.en_copropriete === true || estDetail(im), charge.lots);
  const type = nature.seul ? nature.libelle : typeImmeuble(b.lots);
  const nbLots = b.lots.length;

  /* Le loyer potentiel est CELUI DU BO (MAV, 02/11) : chaque lot reloué à
     son loyer max, occupé ou non — à défaut de loyer max, le loyer en place.
     C'est le potentiel de la fiche, des recherches et des cartes, et le
     rendement potentiel se calcule comme `out_rbm` : ÷ (prix HAI + travaux). */
  const loyerPot = charge.lots.reduce(
    (s, l) => s + (l.loyer_marche_estime ?? l.loyer_mensuel_hc ?? 0), 0,
  ) * 12;
  const travauxTotal = Math.round(N(charge.travaux.travaux_estimation_eur) ?? 0);
  const rendPot = prix > 0 && loyerPot > 0 ? arrondi((loyerPot / (prix + travauxTotal)) * 100) : null;

  /* Occupation par nombre de lots : les caves, parkings et annexes ne
     comptent pas (même règle que les recherches, MAV 02/11), ni les lots
     rattachés à un autre, qui n'ont pas de loyer propre. */
  const principaux = b.lots.filter(
    (l) => !HORS_USAGE.has(String(l.Destination ?? "")) && situationLot(l.Type_bail) !== "rattache"
      /* Sans bail ni loyer, un lot n'est pas renseigné : il ne compte pas (01/12). */
      && !(["", "n.c."].includes(String(l.Type_bail ?? "").trim()) && !((N(l.loyer) ?? 0) > 0)),
  );
  const occupesNb = principaux.filter((l) => situationLot(l.Type_bail) === "loue" || (N(l.loyer) ?? 0) > 0).length;

  /* Usage dominant : plus de 70 % de la surface des lots d'usage. */
  const surfUsage = new Map<string, number>();
  for (const l of b.lots) {
    const d = String(l.Destination ?? "");
    if (!USAGE[d]) continue;
    surfUsage.set(USAGE[d], (surfUsage.get(USAGE[d]) ?? 0) + (SURF(l.surface_carrez) ?? SURF(l.surface_sol) ?? 0));
  }
  const surfTotale = [...surfUsage.values()].reduce((s, v) => s + v, 0);
  const [dominant, partDominante] = [...surfUsage.entries()].sort((x, y) => y[1] - x[1])[0] ?? [];
  const typeDominant = surfTotale > 0 && partDominante! / surfTotale > 0.7 && dominant !== "activite"
    ? (dominant as "habitation" | "commercial" | "bureau") : null;
  const usages = new Set(b.lots.map((l) => USAGE[String(l.Destination ?? "")]).filter(Boolean));

  const ch = charge.charges;
  const pop = N(im.emp_population);
  const cp = S(im.adresse_zipcode)?.replace(/\s/g, "");
  const baisse = baisseDePrix(b);
  return {
    id: String(im._id),
    statut,
    titre: nature.seul
      ? `${type}${surface > 0 ? ` de ${Math.round(surface)} m²` : ""} à ${ville}`
      : `${type} de ${nbLots} lot${nbLots > 1 ? "s" : ""} à ${ville}`,
    description: S(im.descriptif) ? masquerNoms(S(im.descriptif)!, nomsACacher(b)) : null,
    ville,
    dept: departement(S(im.adresse_zipcode)),
    type,
    surface: surface > 0 ? Math.round(surface) : null,
    lots: nbLots || null,
    annee_construction: N(im.year_constru) ?? null,
    loyer_hc_an: loyerAn > 0 ? Math.round(loyerAn) : null,
    prix_hai: prix,
    /* La base du site refuse un rendement hors de 1 à 40 % : un chiffre
       aberrant ne part pas, plutôt que de faire échouer tout le dépôt. */
    rendement: rendement !== null && rendement >= 1 && rendement <= 40 ? rendement : null,
    occupation: surface > 0 ? Math.min(100, arrondi((surfaceOcc / surface) * 100, 1)) : null,
    prix_m2: prix > 0 && surface > 0 ? Math.round(prix / surface) : null,
    dpe: dpes.at(-1) ?? null,
    travaux: S(charge.travaux.travaux_a_prevoir) ?? null,
    /* Le code postal passe désormais (le site, 02/11, relayé par MAV) : il
       situe la commune, jamais le bien. L'adresse, elle, ne part toujours pas. */
    code_postal: cp && /^\d{5}$/.test(cp) ? cp : null,
    /* `emp_population` est la population INSEE saisie à l'onglet Emplacement
       (pour Paris, celle de l'arrondissement). Un chiffre aberrant ne part pas. */
    commune_population: pop !== undefined && pop >= 50 ? Math.round(pop) : null,
    loyer_hc_an_potentiel: loyerPot > 0 ? Math.round(loyerPot) : null,
    rendement_potentiel: rendPot !== null && rendPot >= 1 && rendPot <= 40 ? rendPot : null,
    travaux_total: travauxTotal,
    dpe_min: dpes[0] ?? null,
    occupation_lots: principaux.length ? Math.round((occupesNb / principaux.length) * 1000) / 10 : null,
    type_dominant: typeDominant,
    mixte: usages.size > 1,
    /* Un immeuble entier est en monopropriété ; un local ou un logement
       vendu seul est en copropriété (17/12). */
    monopropriete: !nature.seul,
    taxe_fonciere: N(ch.taxe_fonciere_eur) ? Math.round(N(ch.taxe_fonciere_eur)!) : null,
    /* La part récupérable de la taxe foncière, c'est la TEOM. */
    taxe_fonciere_recuperable: N(ch.taxe_fonciere_recuperable_eur) ? Math.round(N(ch.taxe_fonciere_recuperable_eur)!) : null,
    /* Un immeuble en monopropriété n'a pas de syndic : ce sont les charges
       d'exploitation de l'immeuble (eau, électricité, entretien, assurance…),
       hors taxe foncière — le seul équivalent qui ait un sens. */
    charges_copro: chargesHorsTf(b) || null,
    charges_copro_recuperables: N(ch.charges_recuperables_eur) ? Math.round(N(ch.charges_recuperables_eur)!) : null,
    prix_net_vendeur: N(im.prix_nv) && N(im.prix_nv)! > 0 ? Math.round(N(im.prix_nv)!) : null,
    honoraires: N(im.prix_honos_ttc) && N(im.prix_honos_ttc)! > 0 ? Math.round(N(im.prix_honos_ttc)!) : null,
    prix_precedent: baisse?.prix ?? null,
    prix_baisse_le: baisse?.le ?? null,
    operations: operationsDuBien(im.Cibles),
  };
}

/**
 * Le type d'opération d'un bien, au sens de la barre du site (02/11) :
 * Investissement ou Marchand de biens. Il vient des « Cibles » que l'agent
 * coche sur le bien (estimation et fiche) — une saisie, pas une déduction.
 * Les deux autres cibles du BO se rangent chez leur plus proche voisin :
 * un acquéreur patrimonial INVESTIT (il achète pour garder et louer), un
 * promoteur fait une OPÉRATION de marchand (il achète pour transformer et
 * revendre). Aucune cible cochée : vide, et le site garde le bien partout.
 */
export function operationsDuBien(cibles: unknown): ("Investisseur" | "Marchand de biens")[] {
  const liste = Array.isArray(cibles) ? cibles.map(String) : [];
  const out = new Set<"Investisseur" | "Marchand de biens">();
  for (const c of liste) {
    if (c === "Investisseur" || c === "Patrimonial") out.add("Investisseur");
    if (c === "Marchand de biens" || c === "Promoteur") out.add("Marchand de biens");
  }
  return (["Investisseur", "Marchand de biens"] as const).filter((x) => out.has(x));
}

/** Usage d'un lot, au sens du site. Caves, parkings et annexes n'en ont pas. */
const USAGE: Record<string, string> = {
  Logement: "habitation", Commerce: "commercial", Bureau: "bureau", Logistique: "activite",
};
const HORS_USAGE = new Set(["Cave", "Parking", "Annexe"]);

/** Le total annuel des charges hors taxe foncière (récupérables comprises). */
function chargesHorsTf(b: BienData): number {
  return Math.round(
    b.charges
      .filter((c) => String(c.Type_charge ?? "") !== "Taxe Foncière")
      .reduce((s, c) => s + (N(c.total_an) ?? 0), 0),
  );
}

/**
 * La dernière baisse de prix, si elle a eu lieu une fois le bien en ligne.
 *
 * Le prix d'une estimation qui descend avant le mandat n'est pas une « baisse »
 * pour le public : il ne l'a jamais vu. On ne retient donc que le changement
 * daté d'après la première mise en ligne (site ou Plein Bail).
 */
export function baisseDePrix(b: BienData): { prix: number; le: string } | null {
  const actuel = N(b.im.prix_hai);
  const debuts = [S(b.im.site_publie_le), S(b.im.pb_publie_le)].filter((d): d is string => !!d).sort();
  if (!actuel || !debuts.length) return null;
  const h = b.prixHisto
    .map((p) => ({ prix: N(p.in_prix_hai), le: S(p["Created Date"]) }))
    .filter((p): p is { prix: number; le: string } => !!p.prix && !!p.le)
    .sort((x, y) => y.le.localeCompare(x.le));
  const egal = (v: number) => Math.abs(v - actuel) < 1;
  const i = h.findIndex((p) => egal(p.prix));
  if (i < 0) return null;
  let j = i;
  while (j + 1 < h.length && egal(h[j + 1].prix)) j++;
  const avant = h[j + 1];
  if (!avant || avant.prix <= actuel || h[j].le < debuts[0]) return null;
  return { prix: Math.round(avant.prix), le: h[j].le.slice(0, 10) };
}

const TYPE_LOT_SITE: Record<string, LotSite["type"]> = {
  Logement: "habitation", Commerce: "commerce", Bureau: "bureau", Logistique: "activite",
  Parking: "parking", Cave: "cave",
};
const BAIL_SITE: Record<string, NonNullable<LotSite["bail"]>> = {
  "Nu": "nu", "Loi 89": "nu", "Loi 48": "nu", "Meuble": "meuble", "Airbnb": "saisonnier",
  "3/6/9": "commercial", "Précaire": "derogatoire", "Professionnel": "professionnel",
  "Civil": "autre", "Ferme": "autre",
};
const ETAT_SITE: Record<string, NonNullable<LotSite["etat"]>> = {
  Neuf: "bon", Renove: "bon", "Bon etat": "bon", "Etat d'usage": "a_rafraichir", Travaux: "a_renover",
};

/**
 * L'état locatif tel que le reçoit `biens_lots`.
 *
 * RGPD, garde-fou n°1 : aucun nom de locataire, aucune enseigne. La typologie
 * d'un commerce est son ACTIVITÉ (« Pharmacie »), jamais son nom ; et la table
 * du site n'a de toute façon aucune colonne pour en recevoir un.
 */
export function lotsSite(b: BienData): LotSite[] {
  const id = String(b.im._id);
  const vus = new Set<string>();
  return b.lots.map((l, i) => {
    const bail = String(l.Type_bail ?? "");
    const situation = situationLot(bail);
    const loue = situation !== "libre" || (N(l.loyer) ?? 0) > 0;
    const dest = String(l.Destination ?? "");
    /* La clé du site est (bien, numéro) : deux lots sans numéro, ou sous le
       même, ne doivent pas se marcher dessus. */
    let numero = `Lot ${T(l.numero) ?? i + 1}`;
    for (let k = 2; vus.has(numero); k++) numero = `Lot ${T(l.numero) ?? i + 1} (${k})`;
    vus.add(numero);
    const typo = S(l.Type_lot);
    const baux = b.baux.filter((x) => Array.isArray(x.LOTs) && (x.LOTs as unknown[]).includes(l._id));
    const actif = baux.find((x) => x.activ === true) ?? baux[0];
    const jour = (v: unknown) => S(v)?.slice(0, 10) ?? null;
    return {
      bien: id,
      numero,
      ordre: i + 1,
      type: TYPE_LOT_SITE[dest] ?? "autre",
      typologie: typo && typo !== "Autre" && typo !== "n.c." ? typo : null,
      etage: N(l.etage) ?? null,
      statut: loue ? "occupe" : "libre",
      bail: loue && situation === "loue" ? BAIL_SITE[bail] ?? "autre" : null,
      bail_debut: loue && actif ? jour(actif.date_start) : null,
      bail_fin: loue && actif ? jour(actif.date_end) : null,
      surface: SURF(l.surface_carrez) ?? SURF(l.surface_sol) ?? null,
      loyer_hc_mois: loue ? N(l.loyer) ?? null : null,
      /* Le BO ne tient pas les charges au lot : elles sont à l'immeuble. */
      charges_mois: null,
      /* Site, 05/11 (Sin-le-Noble) : le loyer potentiel de l'annonce est la
         somme des potentiels des lots. Un lot occupé dont le potentiel diffère
         de son loyer le porte donc aussi, sinon les lignes ne font pas le total.
         Le site le lit comme potentiel du lot, même occupé. */
      loyer_marche_mois: loue
        ? (N(l.loyer_max) !== undefined && N(l.loyer_max) !== N(l.loyer) ? N(l.loyer_max)! : null)
        : N(l.loyer_max) ?? null,
      disponible_le: null,
      etat: ETAT_SITE[String(l.Etat ?? "")] ?? null,
      travaux: N(l.travaux) ?? null,
      dpe: classeEnergie(l.Type_dpe) ?? null,
    };
  });
}

/** L'état de la diffusion sur le site, tel que le BO l'a mémorisé. */
export type EtatSite = {
  /** La case est-elle cochée ? Cochée par défaut (contrat §3). */
  coche: boolean;
  publie: boolean;
  statut?: StatutSite;
  slug?: string;
  publieLe?: string;
  empreinte?: string;
  derniereSynchro?: string;
  derniereErreur?: string;
  retireLe?: string;
};

export function lireEtatSite(im: Record<string, unknown>): EtatSite {
  const statut = S(im.site_statut) as StatutSite | undefined;
  return {
    coche: im.site_coche !== false,
    publie: statut === "en_vente" || statut === "sous_offre",
    statut,
    slug: S(im.site_slug),
    publieLe: S(im.site_publie_le),
    empreinte: S(im.site_empreinte),
    derniereSynchro: S(im.site_synchro_le),
    derniereErreur: S(im.site_erreur),
    retireLe: S(im.site_retire_le),
  };
}

/* ------------------------------------------------------------- Blocages */

export type Blocage = { cle: string; label: string; ou: string };

/**
 * Ce qui interdit de publier. Volontairement court : Plein Bail ne bloque
 * lui-même que sur un titre et un prix (son trigger `controles_soumission`).
 * Le reste de la liste, c'est notre propre exigence — un mandat qui autorise
 * la diffusion, et de quoi faire une annonce qui ne soit pas indigente.
 */
export function blocages(b: BienData, mandat: Record<string, unknown> | null): Blocage[] {
  const out: Blocage[] = [];
  const im = b.im;

  if (!mandat) {
    out.push({ cle: "mandat", label: "Aucun mandat de vente signé sur ce bien", ou: "Mandats" });
  } else {
    if (!S(mandat.date_signature) && !S(mandat.pdf_signed)) {
      out.push({ cle: "signature", label: "Le mandat n'est pas signé", ou: "Mandats" });
    }
    // Le numéro de registre est stocké tantôt en texte, tantôt en nombre :
    // ne le lire que comme texte le faisait passer pour manquant.
    if (mandat.numero === undefined || mandat.numero === null || mandat.numero === "") {
      out.push({ cle: "numero", label: "Le mandat n'a pas de numéro de registre", ou: "Mandats" });
    }
    if (mandat.publication_web_yn === false) {
      out.push({ cle: "web", label: "Le mandant a refusé la publication en ligne", ou: "Mandats" });
    }
  }

  if (!N(im.prix_hai)) out.push({ cle: "prix", label: "Prix de vente HAI manquant", ou: "Description et prix" });
  if ((S(im.descriptif) ?? "").length < 100) {
    out.push({ cle: "descriptif", label: "Descriptif trop court (100 caractères minimum)", ou: "Description et prix" });
  }
  const photos = b.photos.filter((p) => p.dossier || p.type === "Principale");
  if (photos.length === 0) out.push({ cle: "photos", label: "Aucune photo retenue pour la diffusion", ou: "Photos" });
  if (b.lots.length === 0) out.push({ cle: "lots", label: "Aucun lot dans l'état locatif", ou: "Etat locatif" });
  /* Vente au détail : pas d'annonce de logement sans DPE (décision du 18/12). */
  const dpe = dpeExige(im, b.lots, true).dpeLot;
  if (dpe) out.push({ cle: "dpe", label: dpe, ou: "Etat locatif" });

  /* Le numéro affiché sur l'annonce est celui de l'agent en charge, jamais le
     standard (décision MAV 20/10/26). Plein Bail révèle le contact envoyé
     avec l'annonce et ne retombe sur le téléphone du compte France Immeuble
     qu'à défaut : un dossier sans agent, ou dont l'agent n'a pas de portable
     sur sa fiche, partirait donc avec le standard. On ne publie pas comme ça. */
  if (!b.agentNom) {
    out.push({ cle: "agent", label: "Aucun agent en charge du dossier : l'annonce afficherait le standard", ou: "Tableau de bord › Transférer" });
  } else if (!b.agentTel) {
    out.push({ cle: "agent_tel", label: `${b.agentNom} n'a pas de portable sur sa fiche agent : l'annonce afficherait le standard`, ou: "Fiche agent" });
  }

  return out;
}

/* --------------------------------------------------------- Alertes */

export type Alerte = { cle: string; texte: string };

/**
 * Ce qui n'empêche pas de publier mais mérite un regard avant.
 *
 * L'adresse d'abord. Plein Bail garantit qu'en « ville / quartier » l'adresse
 * exacte ne sort ni du HTML, ni des données structurées, ni de son API
 * publique — elle ne vit même plus dans la ligne publique de l'annonce. Il
 * reste UN chemin : le texte libre, affiché tel quel. Or notre descriptif est
 * écrit à la main, et un descriptif d'immeuble mentionne volontiers sa rue.
 *
 * La règle de maison est sans exception — l'adresse exacte ne s'affiche
 * jamais — donc on la cherche dans le descriptif et on la signale. Sans
 * réécrire le texte de l'agent à sa place : c'est lui qui tranche.
 */
export function alertes(b: BienData): Alerte[] {
  const out: Alerte[] = [];
  const texte = S(b.im.descriptif) ?? "";
  const rue = S(b.im.adresse_rue);

  if (rue && texte) {
    // « 12 rue de la Paix » : on cherche le nom de voie, la partie qui
    // identifie. Le numéro seul est trop courant pour valoir un signal.
    const noyau = rue
      .replace(/^\s*(rue|avenue|av\.?|boulevard|bd\.?|place|impasse|all[ée]e|quai|chemin|route|cours)\s+(de\s+la\s+|de\s+l'|des\s+|du\s+|de\s+|la\s+|le\s+)?/i, "")
      .trim();
    if (noyau.length >= 4) {
      const motif = new RegExp(noyau.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      if (motif.test(texte)) {
        out.push({
          cle: "adresse_texte",
          texte: `Le descriptif cite « ${noyau} ». L'adresse exacte n'est jamais publiée par la marketplace, mais le texte libre est affiché tel quel : cette mention, elle, sortira.`,
        });
      }
    }
  }

  return out;
}

/* --------------------------------------------------------- Charge utile */

export type PhotoAnnonce = { url: string; position: number; is_cover: boolean; empreinte: string };

export type LotAnnonce = {
  designation: string;
  type_lot: string;
  etage?: number;
  surface_m2?: number;
  surface_carrez?: number;
  statut: "occupe" | "libre";
  type_bail?: string;
  /** Date d'effet du bail en cours (ISO). Voir `dateBail` plus bas. */
  date_signature_bail?: string;
  loyer_mensuel_hc?: number;
  loyer_marche_estime?: number;
  dpe_lot?: string;
  etat?: string;
  travaux_previsionnels_eur?: number;
  /** Nature seule : jamais de nom. Garde-fou RGPD, voir plus bas. */
  locataire_nature?: "personne_physique" | "personne_morale";
};

export type ChargeUtile = {
  reference: string;
  statut_cible: StatutAnnonce;
  bien: Record<string, unknown>;
  prix: Record<string, unknown>;
  charges: Record<string, unknown>;
  travaux: Record<string, unknown>;
  contact: Record<string, unknown>;
  lots: LotAnnonce[];
  photos: PhotoAnnonce[];
  /* Pas de clé `documents`, jamais. Le coffre documentaire est un outil
     interne — diagnostics, plans, taxe foncière, PV d'AG servent à monter le
     dossier et à répondre aux acquéreurs qu'on a qualifiés, pas à garnir une
     annonce publique. Décision de MAV, et elle nous arrange : Plein Bail ne
     touche à rien quand la clé est absente, alors qu'une clé présente
     déclenche une synchronisation complète. Ne rien envoyer est donc aussi le
     geste le plus sûr. */
};

/* ---- Correspondances avec les énumérations RÉELLES de Plein Bail ----
   Relevées sur `listing_lots` le 21/08. Attention : ce ne sont pas celles
   qu'on devine. `type_lot` ne connaît ni « appartement », ni « stationnement »,
   ni « local_activite » ; le statut d'un lot loué est `occupe`, pas `loue` ;
   et la nature du preneur s'écrit `personne_physique`. Une seule valeur
   fausse et l'insertion entière est rejetée. */

/** Type de lot : `habitation_t1 | … | t5plus | commerce | bureau | parking |
 *  cave | autre | habitation_maison | parking_ext | parking_ss | box |
 *  box_ss | hotel`. On combine la destination ET la typologie du BO. */
function typeLot(destination: string, typeBo: string | undefined): string {
  const t = (typeBo ?? "").toLowerCase();
  if (destination === "Commerce") return "commerce";
  if (destination === "Bureau") return "bureau";
  if (destination === "Cave") return "cave";
  if (destination === "Parking") return t.includes("box") ? "box" : "parking";
  // Pas de « local d'activité » côté marketplace : la logistique tombe en autre.
  if (destination === "Logistique" || destination === "Annexe") return "autre";

  // Logement : la marketplace veut le nombre de pièces, pas le libellé.
  if (t.includes("maison")) return "habitation_maison";
  if (/t5|t6|t7/.test(t)) return "habitation_t5plus";
  if (t.includes("t4")) return "habitation_t4";
  if (t.includes("t3") || t.includes("loft")) return "habitation_t3";
  if (t.includes("t2")) return "habitation_t2";
  if (t.includes("t1") || t.includes("studio") || t.includes("chambre")) return "habitation_t1";
  return "autre";
}

/** Type de bail : `nu_89 | nu_48 | meuble | mobilite | commercial_369 |
 *  professionnel | derogatoire | civil | precaire`. La loi de 48 a désormais sa
 *  valeur et son libellé côté marketplace : on cesse de la rabattre sur le
 *  bail 89, ce qui était faux — un bail 48 ne se reprend pas comme un bail 89,
 *  et c'est la première chose qu'un investisseur regarde sur un immeuble
 *  ancien. */
const TYPE_BAIL: Record<string, string> = {
  "Nu": "nu_89",
  "Loi 89": "nu_89",
  "Loi 48": "nu_48",
  "Meuble": "meuble",
  "Airbnb": "meuble",
  "3/6/9": "commercial_369",
  "Précaire": "precaire",
  /* Bail professionnel (professions libérales, 26/10) : ni commercial ni
     d'habitation ; la marketplace n'a pas de case à lui, le civil est le plus
     proche. */
  "Professionnel": "civil",
  "Civil": "civil",
  "Ferme": "civil",
};

/** État du LOT : `bon | moyen | rafraichissement | travaux` — à ne pas
 *  confondre avec `etat_general` de l'annonce, qui a d'autres valeurs. */
const ETAT_LOT: Record<string, string> = {
  Neuf: "bon",
  Renove: "bon",
  "Bon etat": "bon",
  "Etat d'usage": "moyen",
  Travaux: "travaux",
};

/** État de l'IMMEUBLE : énumération `etat_general` de `listings`. */
const ETAT: Record<string, string> = {
  Neuf: "neuf",
  Renove: "renove",
  "Bon etat": "bon_etat",
  "Etat d'usage": "rafraichissement",
  Travaux: "a_renover",
};

/** DPE : la marketplace ne connaît que A à G. « G+ » retombe sur G, le reste tombe. */
function classeEnergie(v: unknown): string | undefined {
  const s = S(v);
  if (!s) return undefined;
  if (s === "G+") return "G";
  return /^[A-G]$/.test(s) ? s : undefined;
}

/* La liste vit maintenant dans le référentiel : l'état locatif imprimable en
   avait besoin, et une seconde copie écrite de mémoire s'était déjà trompée. */
const LIBRE = BAUX_LIBRES;

/**
 * La date du bail en cours sur un lot.
 *
 * Le contrat Plein Bail appelle ce champ `date_signature_bail`. Le BO ne stocke
 * PAS de date de signature : `bo_bail` n'a que `date_start`, la date d'effet.
 * Sur un bail d'habitation les deux coïncident presque toujours, et c'est bien
 * l'ancienneté de l'occupation que l'acquéreur cherche à lire — on envoie donc
 * `date_start`, plutôt que de laisser la case vide.
 *
 * Un lot peut porter plusieurs baux successifs : on retient le plus récent
 * encore actif, et à défaut le plus récent tout court.
 */
function dateBail(lotId: string, baux: Record<string, unknown>[]): string | undefined {
  const siens = baux.filter((x) => {
    const lots = x.LOTs;
    return Array.isArray(lots) && lots.includes(lotId);
  });
  if (!siens.length) return undefined;
  const actifs = siens.filter((x) => x.activ === true);
  const pool = actifs.length ? actifs : siens;
  const debuts = pool.map((x) => S(x.date_start)).filter(Boolean) as string[];
  if (!debuts.length) return undefined;
  return debuts.sort().at(-1);
}

/** Plafond du plan partenaire de France Immeuble (Plein Bail). */
export const MAX_PHOTOS = 15;
/** Plafond des annonces SeLoger et Leboncoin (MAV, 29/12 : « 16 max pour le
 *  dossier mais 30 max pour les annonces en ligne »). */
export const MAX_PHOTOS_EN_LIGNE = 30;

const versAnnonce = (ps: BienData["photos"]): Omit<PhotoAnnonce, "position" | "is_cover">[] =>
  ps.map((p) => ({ url: p.urlPleine ?? p.url ?? "", empreinte: empreinte(p.urlPleine ?? p.url ?? p.id) })).filter((p) => p.url);

/**
 * Les photos des annonces SeLoger et Leboncoin : toutes celles de la fiche
 * (les plans sont à part), la principale d'abord, puis celles cochées « au
 * dossier » dans leur ordre, puis les autres dans leur ordre — 30 au plus.
 * Le dossier garde ses 16, Plein Bail ses 15.
 */
export function photosEnLigne(b: Pick<BienData, "photos">): PhotoAnnonce[] {
  const rang = (p: BienData["photos"][number]) => (p.type === "Principale" ? 0 : p.dossier ? 1 : 2);
  const triees = [...b.photos].sort((x, y) => rang(x) - rang(y) || x.ordre - y.ordre);
  return versAnnonce(triees).slice(0, MAX_PHOTOS_EN_LIGNE).map((p, i) => ({ ...p, position: i, is_cover: i === 0 }));
}

/** Empreinte courte et stable d'une valeur — sert à détecter les écarts. */
export function empreinte(v: unknown): string {
  const texte = JSON.stringify(v);
  // FNV-1a 32 bits, doublé sur deux graines : suffisant pour comparer deux
  // versions d'une même annonce, et lisible dans les journaux.
  const fnv = (graine: number) => {
    let h = graine;
    for (let i = 0; i < texte.length; i++) {
      h ^= texte.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  };
  return fnv(0x811c9dc5) + fnv(0x9e3779b9);
}

/**
 * La fiche, telle que Plein Bail doit la recevoir.
 *
 * Deux choses volontairement absentes :
 *   • les loyers annuels, taux d'occupation et rendements — le déclencheur
 *     `listing_lots_recalcul` les recalcule depuis les lots. Les envoyer,
 *     c'est risquer de contredire ce que la marketplace calcule elle-même ;
 *   • le moindre nom de locataire. Voir `locataire_nature`.
 */
export function chargeUtile(
  b: BienData,
  mandat: Record<string, unknown> | null,
  agent: Record<string, unknown> | null,
  statut: StatutAnnonce,
  /** Le barème d'honoraires, obligation Hoguet sur toute annonce en ligne.
   *  Il vient de l'environnement et non d'ici : ce module est aussi chargé
   *  côté navigateur pour l'aperçu. */
  baremeUrl?: string,
): ChargeUtile {
  const im = b.im;
  const s = synthese(b.lots);

  /* L'adresse exacte est transmise — Plein Bail en a besoin pour situer le
     bien et calculer ses repères — mais elle n'est JAMAIS publiée. Règle de
     maison sans exception, occupé ou pas : un immeuble de rapport en vente
     ne s'affiche pas au numéro près, ni pour les locataires, ni pour les
     confrères. D'où `ville_quartier`, toujours. */
  const affichage = "ville_quartier";

  /* Le plan partenaire plafonne à 15 photos. On coupe ICI plutôt que de
     laisser Plein Bail décider lesquelles sacrifier : l'ordre du BO est
     celui que MAV a rangé à la main, et la 16ᵉ photo n'est pas celle qu'on
     veut voir tomber au hasard. */
  const photos = b.photos
    .filter((p) => p.dossier || p.type === "Principale")
    .sort((x, y) => (x.type === "Principale" ? -1 : y.type === "Principale" ? 1 : x.ordre - y.ordre))
    .map((p) => ({
      url: p.urlPleine ?? p.url ?? "",
      empreinte: empreinte(p.urlPleine ?? p.url ?? p.id),
    }))
    .filter((p) => p.url)
    .slice(0, MAX_PHOTOS)
    .map((p, i) => ({ ...p, position: i, is_cover: i === 0 }));

  const lots: LotAnnonce[] = b.lots.map((l) => {
    const bail = String(l.Type_bail ?? "");
    /* Règle du 01/12 (#634), la même que l'occupation : un lot au bail
       « n.c. » (ou vide) dont le loyer est saisi est loué. Sans elle,
       Corbeil-Essonnes, dix logements loués, partait « libre de toute
       occupation » et sans loyer sur les portails et Plein Bail. */
    const loue = !LIBRE.has(bail) || (["", "n.c."].includes(bail.trim()) && (N(l.loyer) ?? 0) > 0);
    const dest = String(l.Destination ?? "Annexe");
    return {
      designation: `Lot ${T(l.numero) ?? "?"}${S(l.Type_lot) ? ` — ${S(l.Type_lot)}` : ""}`,
      type_lot: typeLot(dest, S(l.Type_lot)),
      etage: N(l.etage),
      surface_m2: SURF(l.surface_sol) ?? SURF(l.surface_carrez),
      surface_carrez: SURF(l.surface_carrez),
      statut: loue ? "occupe" : "libre",
      type_bail: loue ? TYPE_BAIL[bail] : undefined,
      date_signature_bail: loue ? dateBail(String(l._id), b.baux) : undefined,
      loyer_mensuel_hc: loue ? N(l.loyer) : undefined,
      /* Le loyer de marché part sur TOUS les lots. Plein Bail ne s'en sert
         que pour les lots libres — son `loyer_annuel_hc_potentiel` garde le
         loyer en place sur les lots loués — mais l'envoyer partout permet au
         BO d'afficher le potentiel « tout reloué », qui est celui que France
         Immeuble annonce dans ses descriptifs. */
      loyer_marche_estime: N(l.loyer_max),
      dpe_lot: classeEnergie(l.Type_dpe),
      etat: ETAT_LOT[String(l.Etat ?? "")],
      travaux_previsionnels_eur: N(l.travaux),
      /* RGPD, garde-fou n°1 du projet : le nom du locataire ne franchit
         jamais la frontière. Plein Bail a bien un champ pour ça — il est
         fait pour les annonceurs tiers, pas pour nous. On n'envoie que la
         nature, et encore, seulement quand le lot est loué. */
      locataire_nature: loue
        ? (bail === "3/6/9" || dest === "Commerce" || dest === "Bureau"
            ? "personne_morale"
            : "personne_physique")
        : undefined,
    };
  });

  /* Charges : le BO distingue déjà récupérable et non récupérable, ce que
     presque aucun flux annonceur ne sait faire. */
  const chargeParType = (predicat: (t: string) => boolean, champ: "recup_an" | "non_recup_an" | "total_an") =>
    b.charges.filter((c) => predicat(String(c.Type_charge ?? ""))).reduce((sum, c) => sum + (N(c[champ]) ?? 0), 0);
  const tf = (t: string) => t === "Taxe Foncière";
  const horsTf = (t: string) => t !== "Taxe Foncière";
  const detailCharges = Object.fromEntries(
    b.charges
      .filter((c) => horsTf(String(c.Type_charge ?? "")) && (N(c.total_an) ?? 0) > 0)
      .map((c) => [String(c.Type_charge ?? "Autre"), N(c.total_an) ?? 0]),
  );

  /* Travaux : la liste réelle de l'état technique, pas une estimation en
     bloc. C'est ce qui permet à un acquéreur de chiffrer son projet.

     Chaque ligne dit si elle est PORTÉE PAR DES LOTS ou non. La distinction
     n'est pas cosmétique : une toiture, un ravalement, une cage d'escalier
     n'appartiennent à aucun lot, et la marketplace doit pouvoir les ranger
     à part — sinon ils disparaissent du calcul du rendement potentiel, qu'ils
     gonflent alors artificiellement. */
  const travaux = b.travaux.map((t) => ({
    description: S(t.description) ?? S(t.commentaire) ?? "Travaux",
    montant: N(t.montant),
    urgence: S(t.Urgence),
    devis: t.YN_devis === true,
    porte_par_lots: Array.isArray(t.LOTs) && (t.LOTs as unknown[]).length > 0,
  }));
  const travauxTotal = travaux.reduce((sum, t) => sum + (t.montant ?? 0), 0);
  /** Ce qui ne se rattache à aucun lot : les travaux supplémentaires. */
  const travauxSupplementaires = travaux
    .filter((t) => !t.porte_par_lots)
    .reduce((sum, t) => sum + (t.montant ?? 0), 0);

  return {
    reference: `FI:${String(im._id)}`,
    statut_cible: statut,
    bien: {
      /* MAV, 17/12 : un local commercial vendu seul part en « commerce »
         (Plein Bail en tire « murs occupés / libres »), plus en « immeuble ». */
      categorie: natureVente(im.en_copropriete === true || estDetail(im), lots).categorie,
      titre: titreAnnonce(b, s, natureVente(im.en_copropriete === true || estDetail(im), lots)),
      /* Sans l'enseigne ni le locataire (MAV, 17/12 ; §8.3). */
      description: S(im.descriptif) ? masquerNoms(S(im.descriptif)!, nomsACacher(b)) : undefined,
      adresse: [S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" "),
      code_postal: S(im.adresse_zipcode),
      ville: S(im.adresse_ville),
      lat: N((b.adr?.geo as Record<string, unknown> | undefined)?.lat),
      lng: N((b.adr?.geo as Record<string, unknown> | undefined)?.lng),
      affichage_adresse: affichage,
      annee_construction: N(im.year_constru),
      etat_general: ETAT[String(im.Etat ?? "")],
      copropriete: im.en_copropriete === true,
      /* Surface totale, nombre de lots et taux d'occupation ne sont PAS
         envoyés : les déclencheurs de Plein Bail les recalculent depuis les
         lots, et un champ envoyé pour l'un d'eux est ignoré sans erreur.
         Les envoyer quand même, c'est entretenir l'illusion qu'on les
         pilote — et prendre le risque d'afficher un chiffre qui contredit
         celui de la marketplace le jour où nos deux formules divergent. */
    },
    prix: {
      /* Même piège qu'aux surfaces : `listings_prix_eur_check` impose
         « NULL OR > 0 ». Un immeuble sans prix renseigné aurait envoyé 0 et
         cassé la publication au même endroit. */
      prix_eur: SURF(im.prix_hai),
      honoraires_charge: String(im.prix_Charge_honos ?? "Acheteur") === "Vendeur" ? "vendeur" : "acquereur",
      honoraires_eur: N(im.prix_honos_ttc),
      /* Obligation Hoguet : le barème doit être accessible depuis toute
         annonce. Plein Bail prévoit le champ ; encore faut-il le remplir. */
      honoraires_bareme_url: baremeUrl,
      mandat_numero: T(mandat?.numero),
    },
    charges: {
      taxe_fonciere_eur: chargeParType(tf, "total_an") || undefined,
      taxe_fonciere_recuperable_eur: chargeParType(tf, "recup_an") || undefined,
      charges_expl_eur: chargeParType(horsTf, "non_recup_an") || undefined,
      charges_recuperables_eur: chargeParType(horsTf, "recup_an") || undefined,
      charges_exploitation_detail: Object.keys(detailCharges).length ? detailCharges : undefined,
    },
    travaux: {
      travaux_a_prevoir: travaux.length
        ? travaux.map((t) => `${t.description}${t.montant ? ` — ${Math.round(t.montant)} €` : ""}`).join(" · ")
        : undefined,
      travaux_estimation_eur: travauxTotal || undefined,
      /* `travaux_prevus_total_eur` n'est pas envoyé : c'est un agrégat que
         `recalculer_agregats_listing()` réécrit. On envoie les deux sources
         qui l'alimentent, à elle de faire la somme.

         Les deux sources, séparées : ce que les lots portent déjà, et ce qui
         reste à la charge de l'immeuble. `recalculer_agregats_listing` ne
         voit aujourd'hui que la première — d'où l'envoi explicite de la
         seconde, pour qu'elle puisse être réintégrée au dénominateur du
         rendement potentiel. */
      travaux_lots_eur: Math.round(lots.reduce((sum, l) => sum + (l.travaux_previsionnels_eur ?? 0), 0)) || undefined,
      travaux_parties_communes_eur: Math.round(travauxSupplementaires) || undefined,
      travaux_devis: travaux.some((t) => t.devis),
      detail: travaux,
    },
    /* Le contact affiché est l'AGENT du dossier, pas le standard de l'agence :
       l'acquéreur doit tomber sur la personne qui connaît l'immeuble. */
    contact: {
      nom: [S(agent?.["prénom"]), S(agent?.nom)].filter(Boolean).join(" ") || undefined,
      poste: S(agent?.Poste),
      email: S(agent?.email),
      /* « portable (TXT) » d'abord, comme partout ailleurs : un agent créé dans le
         BO n'avait que lui, et ses annonces partaient sans numéro (#702). */
      telephone: S(agent?.["portable (TXT)"]) ?? S(agent?.portable) ?? S(agent?.fixe),
      initiales: S(agent?.initiales),
    },
    lots,
    photos,
  };
}

/** Le titre de l'annonce, composé — jamais saisi à la main. */
function titreAnnonce(b: BienData, s: ReturnType<typeof synthese>, nature?: NatureVente): string {
  const ville = S(b.im.adresse_ville) ?? "France";
  const cp = S(b.im.adresse_zipcode);
  const seul = nature?.seul === true;
  const bouts = [
    seul ? nature!.libelle : "Immeuble de rapport",
    !seul && b.lots.length ? `${b.lots.length} lots` : undefined,
    s.surface ? `${Math.round(s.surface)} m²` : undefined,
    `${ville}${cp ? ` (${cp.slice(0, 2)})` : ""}`,
  ].filter(Boolean);
  return bouts.join(" — ");
}

/* ------------------------------------------------------- État de diffusion */

export type EtatDiffusion = {
  /** L'annonce existe-t-elle côté Plein Bail ? */
  publiee: boolean;
  listingId?: string;
  url?: string;
  statutEnLigne?: StatutAnnonce;
  publieLe?: string;
  /** L'empreinte de ce qui est en ligne. */
  empreintePubliee?: string;
  /** Des changements attendent d'être publiés ? */
  aResynchroniser: boolean;
  derniereSynchro?: string;
  derniereErreur?: string;
};

export function lireEtat(im: Record<string, unknown>): EtatDiffusion {
  const id = S(im.pb_listing_id);
  return {
    publiee: !!id,
    listingId: id,
    url: S(im.pb_url),
    statutEnLigne: S(im.pb_statut) as StatutAnnonce | undefined,
    publieLe: S(im.pb_publie_le),
    empreintePubliee: S(im.pb_empreinte),
    aResynchroniser: im.pb_a_resynchroniser === true,
    derniereSynchro: S(im.pb_synchro_le),
    derniereErreur: S(im.pb_erreur),
  };
}

/** Le libellé lisible d'un statut d'annonce. */
export const LIBELLE_STATUT: Record<StatutAnnonce, string> = {
  draft: "Brouillon",
  pending_review: "En relecture",
  online: "En ligne",
  rejected: "Refusée",
  sous_offre: "Sous offre",
  vendu: "Vendue",
  expired: "Expirée",
  suspended: "Retirée",
};

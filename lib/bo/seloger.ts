/**
 * L'annonce au format de SeLoger — API « Classifieds Management » v4.
 *
 * Ce module ne fait que CALCULER (pur, testé) : il transforme la charge utile
 * de la diffusion (`lib/diffusion.ts`, déjà nettoyée de tout nom de locataire
 * et de l'adresse au numéro) et le texte de l'annonce (`lib/bo/portails.ts`)
 * en l'objet que SeLoger attend. Le test le fait valider par le schéma publié
 * par SeLoger (`lib/bo/seloger-caas-v4.schemas.json`) : c'est la seule
 * vérification possible tant que nous n'avons pas d'accès à leur bac à sable.
 *
 * Lecture complète de leur documentation : `docs/PORTAILS-SELOGER.md`.
 */
import { champsSeLoger } from "./caracteristiques";
import type { InfosLogement } from "./dossier-logement";
import { energieSeLoger, lireDpeAnnonce, resumeDpe } from "./dpe-annonce";
import type { ChargeUtile, LotAnnonce } from "../diffusion";
import { chiffresAnnonce } from "./portails";

const N = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const S = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const arrondi2 = (v: number) => Math.round(v * 100) / 100;

const ANNEXES = new Set(["cave", "parking", "parking_ext", "parking_ss", "box", "box_ss"]);

/** Les portails du groupe. `BUCOM` = bureaux-commerces.seloger.com. */
export type PortailSeLoger = "SL" | "BUCOM" | "BD" | "SLC" | "SLN";

export type ReglagesSeLoger = {
  /** Portails où publier un bien d'habitation ou un immeuble. */
  portails: PortailSeLoger[];
  /** Portails où publier des murs de commerce ou des bureaux. */
  portailsPro: PortailSeLoger[];
  /** Nom et version du logiciel émetteur, déclarés à SeLoger. */
  logiciel: string;
  version: string;
  /**
   * Ce qu'on dit du lieu. MAV, 01/12 : « ok pour la rue » — `quartier` est
   * devenu le réglage courant : la rue sans numéro, sans point sur la carte.
   * `ville` : code postal et commune, rien d'autre —
   * la règle de la maison (un immeuble de rapport ne s'affiche jamais au
   * numéro près). `quartier` : on ajoute le nom de la rue, sans numéro, et le
   * point de la carte ; SeLoger place alors une épingle au hasard dans le
   * quartier, à condition que le compte MySeLoger Pro soit en « Localisation
   * partielle ». À n'allumer qu'une fois ce réglage vérifié.
   */
  lieu: "ville" | "quartier";
};

export const REGLAGES_DEFAUT: ReglagesSeLoger = {
  portails: ["SL"],
  portailsPro: ["SL"],
  logiciel: "Back-office France Immeuble",
  version: "1.0.0",
  lieu: "ville",
};

export type MandatSeLoger = { numero?: string; exclusif?: boolean; debut?: string; fin?: string };

export type OptionsSeLoger = {
  /** Bien en copropriété vendu seul. */
  enCopropriete?: boolean;
  /** Vendu seul sans être en copropriété : une maison (vente au détail, 28/12). */
  venduSeul?: boolean;
  /** Les caractéristiques du logement (onglet « Le logement ») et le type de sa ligne d'état locatif (« T3 », « Maison »). */
  logement?: { infos: InfosLogement; typeLot?: string };
  /** Adresses publiques des photos, dans l'ordre ; la première est déjà étiquetée. */
  photos: string[];
  /** Nom de la rue : ne part que si `reglages.lieu` vaut `quartier`. */
  rue?: string;
  /** Numéro dans la rue et point GPS : partent avec la rue. SeLoger ne les
   *  affiche jamais en précision partielle (leur réponse du 04/12). */
  numero?: string;
  coordonnees?: { lat: number; lng: number };
  codeInsee?: string;
  mandat?: MandatSeLoger;
  reglages?: Partial<ReglagesSeLoger>;
  /** Le DPE saisi par l'agent pour la case de l'annonce (`dpe_annonce`, MAV
   *  09/12) ; sans lui, la case reste vide. */
  dpe?: unknown;
};

export type TypeSeLoger = {
  estateType: string;
  estateSubType?: Record<string, string>;
  /** Ce que cela veut dire, pour l'écran. */
  libelle: string;
  /** Le rangement n'est pas confirmé par SeLoger : à dire à l'écran. */
  aConfirmer?: string;
};

const estHabitation = (l: LotAnnonce) => l.type_lot.startsWith("habitation_");
const estPro = (l: LotAnnonce) => l.type_lot === "commerce" || l.type_lot === "bureau" || l.type_lot === "hotel";

/**
 * Le type du bien dans le vocabulaire de SeLoger, d'après ses propres
 * définitions : `APARTMENT_HOUSE` = « a building containing multiple
 * apartments with a common entrance », `LIVING_AND_COMMERCIAL` = « a building
 * that contains units for living and for commercial ». SeLoger n'a pas de
 * type « immeuble de rapport » : reste à leur faire confirmer que ces deux
 * sous-types rangent bien l'annonce sous « Immeuble » dans leur recherche.
 */
export function typeSeLoger(c: ChargeUtile, enCopropriete: boolean): TypeSeLoger {
  const usage = c.lots.filter((l) => !ANNEXES.has(l.type_lot));
  if (!enCopropriete) {
    /* MAV, 16/12 : « pour tous les immeubles de bureau ou commerce (Grigny,
       Argenteuil) la destination qu'on envoie à SeLoger, ce soit immeuble, de
       telle sorte qu'ils ressortent dans la recherche des acquéreurs ». Un
       immeuble entier part toujours en HOUSE / APARTMENT_HOUSE — « Bâtiment »
       et « Immeuble » sont la même chose chez SeLoger (04/12) —, quelle que
       soit sa destination ; le libellé et le texte disent ce qu'il contient.
       Avant : OFFICE / OFFICE_BUILDING (bureaux) et OFFICE /
       LIVING_AND_COMMERCIAL_BUILDING (surtout commercial). */
    const hab = usage.some(estHabitation);
    const pro = usage.some(estPro);
    const libelle = !pro ? "Immeuble d'habitation"
      : !hab ? (usage.every((l) => l.type_lot === "bureau") ? "Immeuble (bureaux)" : "Immeuble (bureaux et commerces)")
      : "Immeuble mixte (habitation et commerce)";
    return { estateType: "HOUSE", estateSubType: { house: "APARTMENT_HOUSE" }, libelle };
  }
  const premier = usage[0] ?? c.lots[0];
  const t = premier?.type_lot ?? "";
  if (t === "commerce") return { estateType: "TRADING", estateSubType: { trading: "STORE" }, libelle: "Local commercial" };
  if (t === "bureau") return { estateType: "OFFICE", estateSubType: { office: "OFFICE_SPACE" }, libelle: "Bureaux" };
  if (t === "habitation_maison")
    return { estateType: "HOUSE", estateSubType: { house: "SINGLE_FAMILY_HOUSE" }, libelle: "Maison" };
  if (t === "habitation_t1") return { estateType: "APARTMENT", estateSubType: { apartment: "STUDIO" }, libelle: "Studio" };
  if (t.startsWith("habitation_")) return { estateType: "APARTMENT", libelle: "Appartement" };
  if (t === "box" || t === "box_ss") return { estateType: "PARKING", estateSubType: { parking: "GARAGE" }, libelle: "Box" };
  if (t === "parking_ss")
    return { estateType: "PARKING", estateSubType: { parking: "UNDERGROUND_PARKING_SPACE" }, libelle: "Parking en sous-sol" };
  if (t === "parking" || t === "parking_ext")
    return { estateType: "PARKING", estateSubType: { parking: "OUTSIDE" }, libelle: "Parking" };
  return { estateType: "MISCELLANEOUS", libelle: "Autre local" };
}

/** Le type d'un lot, pour l'état locatif structuré. */
function typePartie(l: LotAnnonce): string {
  if (estHabitation(l)) return l.type_lot === "habitation_maison" ? "HOUSE" : "APARTMENT";
  if (l.type_lot === "commerce") return "TRADING";
  if (l.type_lot === "bureau") return "OFFICE";
  if (l.type_lot === "hotel") return "GASTRONOMY_HOTEL";
  if (l.type_lot.startsWith("parking") || l.type_lot.startsWith("box")) return "PARKING";
  return "MISCELLANEOUS";
}

/** « 06 12 34 56 78 » → « +33612345678 ». Un numéro déjà international est gardé. */
export function telephoneInternational(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const brut = v.replace(/[^\d+]/g, "");
  if (brut.startsWith("+")) return brut.length >= 8 ? brut : undefined;
  if (brut.startsWith("00")) return `+${brut.slice(2)}`;
  if (/^0\d{9}$/.test(brut)) return `+33${brut.slice(1)}`;
  return undefined;
}

export type AnnonceSeLoger = {
  /** Le corps de la requête `POST /classifieds` ou `PUT /classifieds/{id}`. */
  corps: Record<string, unknown>;
  type: TypeSeLoger;
  /** L'identifiant du bien chez nous : `metaData.source.offererEstateId`. */
  identifiant: string;
  /** Ce qui empêche d'envoyer. */
  manques: string[];
  /** Ce qu'il faut savoir, sans que cela bloque. */
  remarques: string[];
};

/** Longueur maximale d'une adresse de photo, imposée par SeLoger. */
export const URL_PHOTO_MAX = 256;

export function annonceSeLoger(
  c: ChargeUtile,
  annonce: { titre: string; texte: string },
  o: OptionsSeLoger,
): AnnonceSeLoger {
  const r: ReglagesSeLoger = { ...REGLAGES_DEFAUT, ...o.reglages };
  const enCopro = o.enCopropriete === true;
  /* Une maison vendue seule n'est pas un immeuble, même hors copropriété. */
  const seul = o.venduSeul ?? enCopro;
  const ch = chiffresAnnonce(c);
  const type = typeSeLoger(c, seul);
  const manques: string[] = [];
  const remarques: string[] = [];
  if (type.aConfirmer) remarques.push(type.aConfirmer);

  const usage = c.lots.filter((l) => !ANNEXES.has(l.type_lot));
  const hab = usage.filter(estHabitation);
  const pro = usage.filter(estPro);
  const surf = (ls: LotAnnonce[]) => Math.round(ls.reduce((s, l) => s + (l.surface_carrez ?? l.surface_m2 ?? 0), 0));

  /* ------------------------------------------------------------------ Lieu */
  const cp = S(c.bien.code_postal);
  const ville = S(c.bien.ville);
  if (!cp || !ville) manques.push("Le code postal et la commune du bien.");
  const location: Record<string, unknown> = {
    postalcode: cp ?? "",
    city: ville ?? "",
    /* Requis par le schéma. Avec le réglage `quartier`, la rue, le numéro et
       le point GPS partent : SeLoger le demande pour une adresse complète à
       100 %, et garantit qu'en précision PARTIELLE ni le numéro ni le point
       exact ne s'affichent (réponse du 04/12, relayée par MAV). Avec `ville`,
       rien de plus que la commune. */
    street: r.lieu === "quartier" ? (o.rue ?? "").replace(/^\s*\d+\s*(bis|ter|quater)?[\s,]+/i, "").trim() : "",
    houseNumber: r.lieu === "quartier" ? (o.numero ?? "").trim().slice(0, 64) : "",
    country: "FRA",
    mapdisplayprecision: "PARTIAL",
  };
  if (o.codeInsee) location.countrySpecific = { fr: { inseeCode: o.codeInsee } };
  /* GeoJSON : la longitude d'abord, puis la latitude. */
  if (r.lieu === "quartier" && o.coordonnees) location.geometry = { type: "Point", coordinates: [o.coordonnees.lng, o.coordonnees.lat] };

  /* ------------------------------------------------------------------ Prix */
  const prix = ch.prix;
  if (!prix) manques.push("Le prix de vente honoraires inclus.");
  const chargeVendeur = c.prix.honoraires_charge === "vendeur";
  const honos = N(c.prix.honoraires_eur);
  const bareme = S(c.prix.honoraires_bareme_url);
  const brokerageFee: Record<string, unknown> = {
    hasFee: "YES",
    feeFor: chargeVendeur ? "SELLER_OR_LANDLORD" : "BUYER_OR_TENANT",
    isFeeIncluded: true,
  };
  if (chargeVendeur) {
    brokerageFee.feeNote = { fr: "Honoraires à la charge du vendeur." };
  } else if (prix && honos && honos > 0 && honos < prix) {
    /* Arrêté du 10 janvier 2017 : prix honoraires inclus, pourcentage des
       honoraires rapporté au prix hors honoraires, et ce prix hors honoraires. */
    const net = prix - honos;
    const pct = arrondi2((honos / net) * 100);
    /* Livry-Gargan (MAV, 15/12) : 1 500 000 € HAI, 50 000 € d'honoraires, et
       SeLoger affichait 1 449 976 € hors honoraires et 50 024 € d'honoraires —
       il refait les montants à partir du pourcentage, qui partait arrondi à
       3,45 %. Pas de champ pour le montant : `brokerageFee` refuse toute clé
       hors de sa liste (`additionalProperties: false`, `amount` n'y est pas).
       Le pourcentage part donc à six décimales : SeLoger retombe sur le
       montant exact, à l'euro, jusqu'à des prix de plusieurs dizaines de M€. */
    brokerageFee.feePercentage = Math.round((honos / net) * 1e8) / 1e6;
    brokerageFee.feeNote = {
      fr: `Honoraires de ${String(pct).replace(".", ",")} % TTC à la charge de l'acquéreur, inclus dans le prix affiché. Prix hors honoraires : ${Math.round(net).toLocaleString("fr-FR").replace(/[  ]/g, " ")} €.`,
    };
  } else {
    manques.push("Le montant des honoraires (charge acquéreur) : il doit figurer dans l'annonce.");
  }
  if (bareme) brokerageFee.countrySpecific = { fr: { feeScheduleLink: bareme } };
  else manques.push("L'adresse du barème d'honoraires.");

  const buy: Record<string, unknown> = { price: { amount: prix ?? 0 } };
  if (ch.loyersAn > 0) {
    buy.rentalIncome = { amount: ch.loyersAn, priceTimeUnit: "YEAR" };
    /* Pas de `yieldFactor` (prix ÷ loyers EN PLACE) : il ferait afficher le
       rendement actuel, et MAV veut le potentiel sur les annonces (04/12).
       Les loyers en place restent, comme les loyers au prix de marché. */
  }
  if (ch.loyersPotentielsAn > ch.loyersAn) buy.rentalIncomeExpect = { amount: ch.loyersPotentielsAn, priceTimeUnit: "YEAR" };

  /* -------------------------------------------------------------- Surfaces */
  const spaces: Record<string, unknown> = { spaceMeasureUnit: "SQUARE_METER" };
  if (ch.surface) spaces.overallSpace = ch.surface;
  if (surf(hab) > 0) spaces.residential = { livingSpace: surf(hab) };
  if (surf(pro) > 0) spaces.commercial = { commercialSpace: surf(pro) };
  if (!ch.surface) manques.push("La surface des lots.");

  /* ------------------------------------------------------------------- DPE */
  /* SeLoger, 08/12 (Céline Raynaud) : le DPE et le GES partent « lettre +
     valeur, soit rien » ; pour un immeuble à plusieurs DPE, rien. Le BO n'a
     que la lettre de chaque lot (pas la consommation) : la case reste donc
     vide, l'annonce est acceptée, et le texte détaille le DPE lot par lot.
     (Avant le 08/12 : la meilleure lettre, seule — ce qu'ils ne veulent pas.) */
  /* MAV, 09/12 : l'agent peut la remplir lui-même (lettre + valeur), bien par
     bien, quand il a un DPE qui vaut pour tout le bien. */
  const saisi = lireDpeAnnonce(o.dpe);
  const energy = energieSeLoger(saisi);
  if (saisi.incomplet.length) remarques.push(`DPE de l'annonce incomplet, rien ne part dans la case : il manque ${saisi.incomplet.join(" et ")}.`);
  if (energy) {
    remarques.push(`La case DPE de SeLoger porte le DPE saisi pour l'annonce : ${resumeDpe(saisi)}.`);
  } else if (ch.dpe) {
    remarques.push(
      ch.dpe.meilleur !== ch.dpe.pire
        ? `Les lots vont de ${ch.dpe.meilleur} à ${ch.dpe.pire} : la case DPE de SeLoger reste vide (lettre + valeur, ou rien) ; le texte détaille chaque lot.`
        : `DPE ${ch.dpe.meilleur} : la case DPE de SeLoger reste vide (elle veut la lettre et la consommation) ; le texte le donne.`,
    );
  } else if (hab.length) {
    /* MAV, 15/12 : pas de DPE sur les lots ne bloque plus l'annonce — la case
       reste vide, comme SeLoger l'a dit le 08/12 (« lettre + valeur, soit
       rien »). */
    remarques.push("Aucun DPE saisi sur les lots : la case DPE de SeLoger reste vide, l'annonce part quand même.");
  }

  /* ------------------------------------------------------- Usage, location */
  const management: Record<string, unknown> = {
    isRented: ch.loues > 0,
    isForInvestment: true,
    useFor: hab.length && pro.length ? "MIXED" : pro.length ? (pro.every((l) => l.type_lot === "bureau") ? "OFFICE" : "COMMERCIAL") : "LIVING",
    countrySpecific: { fr: { isCondo: enCopro } },
  };

  /* État locatif structuré : un lot par ligne, SANS aucun nom (§8.3). Ce que
     SeLoger en affiche n'est pas documenté ; le texte de l'annonce le porte de
     toute façon. */
  const parts = c.lots.map((l) => {
    const p: Record<string, unknown> = { partName: l.designation.replace(/\s+—\s+/g, " - ").slice(0, 60), partType: typePartie(l) };
    if (l.etage !== undefined) p.partLevel = l.etage;
    const s = l.surface_carrez ?? l.surface_m2;
    if (s) p.partArea = s;
    if (l.statut === "occupe" && l.loyer_mensuel_hc) {
      p.partRentPrice = l.loyer_mensuel_hc;
      p.partRentPeriod = "MONTHLY";
    }
    return p;
  });

  const fr: Record<string, unknown> = {};
  if (!seul && parts.length > 1) fr.subdivisions = { buildings: [{ parts }] };
  if (o.mandat?.numero) {
    const m: Record<string, unknown> = { mandateNumber: o.mandat.numero, mandateType: o.mandat.exclusif ? "EXCLUSIVE" : "SIMPLE" };
    if (o.mandat.debut) m.startDate = o.mandat.debut;
    if (o.mandat.fin) m.endDate = o.mandat.fin;
    fr.agentMandate = m;
  } else {
    manques.push("Le numéro du mandat de vente.");
  }

  /* ---------------------------------------------------------------- Textes */
  const titre = annonce.titre.trim();
  const texte = annonce.texte.trim();
  if (!titre) manques.push("Le titre de l'annonce.");
  if (texte.length < 160) manques.push("Un texte d'au moins 160 caractères.");

  /* ---------------------------------------------------------------- Photos */
  const photos = o.photos.filter(Boolean);
  if (!photos.length) manques.push("Au moins une photo.");
  const tropLongue = photos.find((u) => u.length > URL_PHOTO_MAX);
  if (tropLongue) manques.push(`Une adresse de photo dépasse ${URL_PHOTO_MAX} caractères (limite de SeLoger).`);
  if (photos.some((u) => !/^https:\/\//.test(u))) manques.push("Une photo n'a pas d'adresse publique en https.");
  if (photos.length && photos.length < 10)
    remarques.push(`${photos.length} photo${photos.length > 1 ? "s" : ""} : SeLoger en attend une dizaine pour sa note de qualité.`);
  const media = photos.map((url, i) => ({
    url,
    mediaType: "PICTURE",
    ...(i === 0 ? { category: "COVER_PICTURE" } : {}),
  }));

  /* --------------------------------------------------------------- Contact */
  const contact: Record<string, unknown> = {};
  const nom = S(c.contact.nom);
  const tel = telephoneInternational(S(c.contact.telephone));
  const email = S(c.contact.email);
  if (nom) contact.name = nom;
  if (tel) contact.mobilePhoneNumber = tel;
  if (email) contact.email = email;
  if (!nom || !tel) manques.push("L'agent en charge et son portable : c'est son numéro que l'annonce affiche.");

  /* --------------------------------------------- Le logement vendu seul (28/12) */
  /* Maison ou appartement vendu seul : pièces, chambres, extérieurs,
     équipements, état, chauffage — ce que l'agent a saisi dans « Le logement ». */
  const logementSeul = seul && usage.length === 1 && estHabitation(usage[0]);
  const cl = logementSeul && o.logement ? champsSeLoger(o.logement.infos, {
    typeLot: o.logement.typeLot,
    maison: usage[0].type_lot === "habitation_maison",
    etage: usage[0].etage,
    surfaceHabitable: surf(hab) || undefined,
    caves: c.lots.filter((l) => l.type_lot === "cave").length,
    parkings: c.lots.filter((l) => l.type_lot.startsWith("parking") || l.type_lot.startsWith("box")).length,
  }) : undefined;
  if (cl?.residential) spaces.residential = { ...(spaces.residential as object), ...cl.residential };
  if (cl?.plotSpace) spaces.plotSpace = cl.plotSpace;
  if (cl?.floorNumber !== undefined) location.floorNumber = cl.floorNumber;
  const structure = cl ? Object.fromEntries(Object.entries({ rooms: cl.rooms, building: cl.building, parkingLots: cl.parkingLots }).filter(([, v]) => v)) : {};
  const conditions: Record<string, unknown> = { ...(cl?.conditions ?? {}) };
  if (N(c.bien.annee_construction)) conditions.yearOfConstruction = N(c.bien.annee_construction);
  const energie = cl?.energyType ? { ...(energy ?? {}), energyType: cl.energyType } : energy;

  const identifiant = c.reference;
  const data: Record<string, unknown> = {
    estateType: type.estateType,
    /* MAV, 29/12 : maison jumelée ou en bande, duplex, loft — la saisie précise le sous-type. */
    ...(cl?.sousType ? { estateSubType: cl.sousType } : type.estateSubType ? { estateSubType: type.estateSubType } : {}),
    distributionType: "BUY",
    location,
    prices: { currency: "EUR", buy, brokerageFee, showPrice: true },
    spaces,
    texts: { headline: { fr: titre }, description: { fr: texte } },
    ...(energie ? { energy: energie } : {}),
    management,
    ...(!seul && usage.length ? { structure: { rooms: { numberOfUnits: usage.length } } } : {}),
    ...(Object.keys(structure).length ? { structure } : {}),
    ...(cl?.features ? { features: cl.features } : {}),
    ...(Object.keys(conditions).length ? { conditions } : {}),
    ...(Object.keys(fr).length ? { countrySpecific: { fr } } : {}),
    metaData: {
      source: {
        sourceSystem: r.logiciel,
        sourceSystemVersion: r.version,
        /* La référence lisible : le numéro de mandat, celui que l'acquéreur cite au téléphone. */
        offererMarketingKey: o.mandat?.numero ? `FI-${o.mandat.numero}` : identifiant,
        offererEstateId: identifiant,
      },
    },
  };

  const bienPro = type.estateType === "TRADING" || type.estateType === "OFFICE";
  return {
    corps: {
      portals: bienPro ? r.portailsPro : r.portails,
      data,
      ...(Object.keys(contact).length ? { specific: { gsl: { mainContactPerson: contact } } } : {}),
      media,
    },
    type,
    identifiant,
    manques,
    remarques,
  };
}

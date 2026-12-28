// Les caractéristiques d'une maison ou d'un appartement vendu seul, pour
// SeLoger et Leboncoin (MAV, 28/12/26 : « qu'on puisse rentrer toutes les
// infos dont SeLoger et Leboncoin ont besoin quand on vend à la découpe une
// maison ou un appartement, c'est-à-dire les balcons, exposition etc. Cherche
// les inputs communs entre les deux plateformes »).
//
// Ne sont retenus que les champs que les DEUX portails acceptent (relevé dans
// leurs schémas, `seloger-caas-v4.schemas.json` et
// `leboncoin-annonces.schemas.json`), plus l'exposition, la cuisine, l'état et
// le chauffage que SeLoger nomme en clair — Leboncoin les code par des
// chiffres dont le sens n'est pas publié : ils ne lui partent pas, le texte
// les donne. Saisi dans l'onglet « Le logement » de la fiche (`logement`).
//
// Pur, testé : rien ne se lit ni ne s'écrit ici.

import type { InfosLogement } from "./dossier-logement";

export const ETATS = ["Neuf", "Rénové", "Bon état", "À rafraîchir", "À rénover"] as const;
export const CUISINES = ["Séparée", "Ouverte", "Kitchenette"] as const;
export const CHAUFFAGES = ["Individuel", "Collectif"] as const;
export const ENERGIES = ["Gaz", "Électricité", "Pompe à chaleur", "Fioul", "Bois", "Réseau urbain", "Solaire"] as const;
export const JARDINS = ["Privatif", "Commun"] as const;

/** Ce que l'agent coche ou tape, ajouté aux infos du logement (onglet « Le logement »). */
export type Caracteristiques = {
  pieces?: number;
  chambres?: number;
  salles_bain?: number;
  salles_eau?: number;
  wc?: number;
  /** Niveaux de la maison, ou étages de l'immeuble d'un appartement. */
  niveaux?: number;
  ascenseur?: boolean;
  balcons?: number;
  surface_balcon?: number;
  terrasses?: number;
  surface_terrasse?: number;
  jardin?: (typeof JARDINS)[number];
  surface_jardin?: number;
  surface_terrain?: number;
  cave?: boolean;
  surface_cave?: number;
  garages?: number;
  places_parking?: number;
  piscine?: boolean;
  cheminee?: boolean;
  climatisation?: boolean;
  gardien?: boolean;
  digicode?: boolean;
  interphone?: boolean;
  alarme?: boolean;
  meuble?: boolean;
  calme?: boolean;
  lumineux?: boolean;
  chauffage?: (typeof CHAUFFAGES)[number];
  energies?: (typeof ENERGIES)[number][];
  cuisine?: (typeof CUISINES)[number];
  cuisine_equipee?: boolean;
  etat?: (typeof ETATS)[number];
  annee_renovation?: number;
};

/** Ce que les portails savent déjà du bien par l'état locatif. */
export type DuLot = {
  /** Le type de la ligne de l'état locatif : « T3 », « Maison »… */
  typeLot?: string;
  maison: boolean;
  etage?: number;
  surfaceHabitable?: number;
  /** Caves et parkings vendus avec, lignes de l'état locatif. */
  caves: number;
  parkings: number;
};

const vide = (v: unknown) => v === undefined || v === null || (typeof v === "string" && !v.trim());
const ent = (v: unknown, min = 0, max = 9999): number | undefined => {
  if (vide(v)) return undefined;
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : undefined;
};
const surf = (v: unknown): number | undefined => {
  if (vide(v)) return undefined;
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
};

/** Pièces et chambres : la saisie, sinon le « T » de l'état locatif (T4 → 4 pièces, 3 chambres). */
export function piecesEtChambres(c: Caracteristiques, l: Pick<DuLot, "typeLot">): { pieces?: number; chambres?: number } {
  const m = /\bT(\d+)\b/i.exec(l.typeLot ?? "");
  const studio = /studio/i.test(l.typeLot ?? "");
  const duType = m ? Number(m[1]) : studio ? 1 : undefined;
  const pieces = ent(c.pieces, 1, 99) ?? duType;
  const chambres = ent(c.chambres, 0, 99) ?? (duType !== undefined ? Math.max(0, duType - 1) : undefined);
  return { pieces, chambres };
}

/* Les huit directions du BO vers celles de SeLoger ; deux opposées font un
   traversant (EAST_WEST, SOUTH_NORTH). */
const DIRECTIONS: Record<string, string> = {
  Nord: "NORTH", "Nord-Est": "NORTH_EAST", Est: "EAST", "Sud-Est": "SOUTH_EAST",
  Sud: "SOUTH", "Sud-Ouest": "SOUTH_WEST", Ouest: "WEST", "Nord-Ouest": "NORTH_WEST",
};
export function orientationSeLoger(expo: string[] = []): string | undefined {
  const s = new Set(expo);
  if (s.has("Est") && s.has("Ouest")) return "EAST_WEST";
  if (s.has("Nord") && s.has("Sud")) return "SOUTH_NORTH";
  /* Une seule valeur : la plus ensoleillée d'abord. */
  for (const o of ["Sud", "Sud-Ouest", "Sud-Est", "Ouest", "Est", "Nord-Ouest", "Nord-Est", "Nord"]) if (s.has(o)) return DIRECTIONS[o];
  return undefined;
}

const ETAT_SELOGER: Record<string, string> = {
  Neuf: "FIRST_TIME_USE", Rénové: "FULLY_RENOVATED", "Bon état": "WELL_KEPT", "À rafraîchir": "PARTLY_RENOVATED", "À rénover": "NEED_OF_RENOVATION",
};
const ENERGIE_SELOGER: Record<string, string> = {
  Gaz: "gas", Électricité: "electric", "Pompe à chaleur": "geothermal", Fioul: "oil", Bois: "wood", "Réseau urbain": "districtHeating", Solaire: "solarHeat",
};
const oui = (v: boolean | undefined) => (v ? "YES" : undefined);
const sans = <T extends Record<string, unknown>>(o: T): T | undefined => {
  const p = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length === 0)));
  return Object.keys(p).length ? (p as T) : undefined;
};

/**
 * Les morceaux du corps SeLoger que les caractéristiques remplissent, à
 * fusionner dans `data` (`structure`, `spaces.residential`, `spaces.plotSpace`,
 * `features`, `conditions`, `energy.energyType`, `location.floorNumber`).
 */
export function champsSeLoger(i: InfosLogement & Caracteristiques, l: DuLot) {
  const { pieces, chambres } = piecesEtChambres(i, l);
  const bains = (ent(i.salles_bain, 0, 99) ?? 0) + (ent(i.salles_eau, 0, 99) ?? 0);
  const cuisine = i.cuisine === "Séparée" ? { separated: true } : i.cuisine === "Ouverte" ? { open: true } : i.cuisine === "Kitchenette" ? { kitchenette: true } : undefined;
  const sources = Object.fromEntries((i.energies ?? []).map((e) => [ENERGIE_SELOGER[e], true]).filter(([k]) => !!k));
  return {
    rooms: sans({
      numberOfRooms: pieces,
      numberOfBedRooms: chambres,
      numberOfBathRooms: bains || undefined,
      numberOfToilets: ent(i.wc, 0, 99),
      numberOfBalconies: ent(i.balcons, 0, 99),
      numberOfTerraces: ent(i.terrasses, 0, 99),
    }),
    building: sans({
      numberOfFloors: ent(i.niveaux, 1, 999),
      elevator: i.ascenseur ? { person: "YES" } : undefined,
      cellar: i.cave || l.caves > 0 ? "YES" : undefined,
      calm: oui(i.calme),
      luminous: oui(i.lumineux),
      kitchen: sans({ kitchenType: cuisine, kitchenEquipment: i.cuisine_equipee ? "FULLY_EQUIPPED" : undefined }),
    }),
    parkingLots: sans({ garage: ent(i.garages, 1, 99), outside: ent(i.places_parking, 1, 99) }),
    residential: sans({
      balconySpace: surf(i.surface_balcon),
      terraceSpace: surf(i.surface_terrasse),
      gardenSpace: surf(i.surface_jardin),
      cellarSpace: surf(i.surface_cave),
    }),
    plotSpace: surf(i.surface_terrain),
    features: sans({
      propertyOrientation: orientationSeLoger(i.exposition),
      garden: i.jardin === "Privatif" ? { private: true } : i.jardin === "Commun" ? { shared: true } : undefined,
      furnished: i.meuble ? "FULL" : undefined,
      aircondition: oui(i.climatisation),
      residential: sans({ swimmingPool: oui(i.piscine), chimney: oui(i.cheminee) }),
      security: sans({ buildingIntercom: oui(i.interphone), digitalLock: oui(i.digicode), custodian: oui(i.gardien), intruderAlarm: oui(i.alarme) }),
    }),
    conditions: sans({ buildState: i.etat ? ETAT_SELOGER[i.etat] : undefined, lastModernisation: ent(i.annee_renovation, 1800, 2100) }),
    energyType: sans({
      heatMethod: i.chauffage === "Individuel" ? "INDIVIDUAL" : i.chauffage === "Collectif" ? "CENTRAL" : undefined,
      energySource: Object.keys(sources).length ? sources : undefined,
    }),
    floorNumber: !l.maison && l.etage !== undefined && l.etage >= -999 && l.etage <= 999 ? l.etage : undefined,
  };
}

/**
 * Les morceaux du corps Leboncoin (`real_estate.rooms`, `surfaces`, `details`,
 * `is_furnished`). Leurs bornes : 1 à 99 pour les pièces, chambres, salles de
 * bains et balcons (0 n'est pas permis), 0 à 99 pour salles d'eau et WC.
 */
export function champsLeboncoin(i: InfosLogement & Caracteristiques, l: DuLot) {
  const { pieces, chambres } = piecesEtChambres(i, l);
  const parkings = l.parkings + (ent(i.places_parking, 0, 99) ?? 0) + (ent(i.garages, 0, 99) ?? 0);
  return {
    rooms: sans({
      nb_rooms: pieces !== undefined && pieces >= 1 ? Math.min(pieces, 99) : undefined,
      nb_bedrooms: chambres ? Math.min(chambres, 99) : undefined,
      nb_bathrooms: ent(i.salles_bain, 1, 99),
      nb_shower_room: ent(i.salles_eau, 0, 99),
      nb_toilets: ent(i.wc, 0, 99),
      nb_balconies: ent(i.balcons, 1, 99),
      nb_cellars: l.caves ? Math.min(l.caves, 99) : i.cave ? 1 : undefined,
      nb_parkings: parkings ? Math.min(parkings, 10000) : undefined,
      has_garage: (ent(i.garages, 1, 99) ?? 0) > 0 ? true : undefined,
      has_garden: i.jardin ? true : undefined,
      has_pool: i.piscine || undefined,
    }),
    surfaces: sans({
      living_surface: surf(l.surfaceHabitable),
      land_plot_surface: surf(i.surface_terrain),
      cellar_surface: surf(i.surface_cave),
    }),
    details: sans({
      floor_number: !l.maison && l.etage !== undefined && l.etage >= 0 && l.etage <= 99 ? l.etage : undefined,
      nb_floors: ent(i.niveaux, 0, 99),
      has_elevator: i.ascenseur || undefined,
      has_fireplace: i.cheminee || undefined,
      has_air_conditioning: i.climatisation || undefined,
      has_caretaker: i.gardien || undefined,
      has_digital_code: i.digicode || undefined,
      has_intercom: i.interphone || undefined,
      has_burglar_alarm: i.alarme || undefined,
      is_quiet: i.calme || undefined,
      has_kitchen: i.cuisine ? true : undefined,
      renovation_date: ent(i.annee_renovation, 1800, 2100),
    }),
    is_furnished: i.meuble || undefined,
  };
}

const m2 = (n: number) => `${String(n).replace(".", ",")} m²`;
const pl = (n: number, un: string, plusieurs = `${un}s`) => `${n} ${n > 1 ? plusieurs : un}`;

/** Les lignes du paragraphe « LE LOGEMENT » des annonces : ce que Leboncoin ne sait pas coder s'y lit. */
export function lignesLogement(i: InfosLogement & Caracteristiques, l: DuLot): string[] {
  const { pieces, chambres } = piecesEtChambres(i, l);
  const lignes: string[] = [];
  if (pieces) lignes.push(`${pl(pieces, "pièce")}${chambres ? `, dont ${pl(chambres, "chambre")}` : ""}${l.surfaceHabitable ? ` · ${m2(Math.round(l.surfaceHabitable))} habitables` : ""}`);
  const eau = [ent(i.salles_bain, 1, 99) ? pl(ent(i.salles_bain)!, "salle de bains", "salles de bains") : "", ent(i.salles_eau, 1, 99) ? pl(ent(i.salles_eau)!, "salle d'eau", "salles d'eau") : "", ent(i.wc, 1, 99) ? pl(ent(i.wc)!, "WC", "WC") : ""].filter(Boolean);
  if (eau.length) lignes.push(eau.join(", "));
  if (l.maison && ent(i.niveaux, 1, 99)) lignes.push(`Maison sur ${pl(ent(i.niveaux)!, "niveau", "niveaux")}`);
  if (!l.maison && l.etage !== undefined) lignes.push(`${l.etage === 0 ? "Rez-de-chaussée" : l.etage === 1 ? "1er étage" : `${l.etage}e étage`}${ent(i.niveaux, 1, 999) ? ` sur ${ent(i.niveaux)}` : ""}${i.ascenseur ? ", avec ascenseur" : ""}`);
  const dehors = [
    ent(i.balcons, 1, 99) ? `${pl(ent(i.balcons)!, "balcon")}${surf(i.surface_balcon) ? ` (${m2(surf(i.surface_balcon)!)})` : ""}` : "",
    ent(i.terrasses, 1, 99) || surf(i.surface_terrasse) ? `terrasse${surf(i.surface_terrasse) ? ` de ${m2(surf(i.surface_terrasse)!)}` : ""}` : "",
    i.jardin ? `jardin ${i.jardin === "Privatif" ? "privatif" : "commun"}${surf(i.surface_jardin) ? ` de ${m2(surf(i.surface_jardin)!)}` : ""}` : "",
    surf(i.surface_terrain) ? `terrain de ${m2(surf(i.surface_terrain)!)}` : "",
  ].filter(Boolean);
  if (dehors.length) lignes.push(dehors.join(", ").replace(/^./, (c) => c.toUpperCase()));
  const expo = (i.exposition ?? []).length ? `Exposition ${(i.exposition ?? []).join(" et ")}${i.traversant ? ", traversant" : ""}` : i.traversant ? "Traversant" : "";
  if (expo) lignes.push(expo);
  if (i.cuisine) lignes.push(`Cuisine ${i.cuisine === "Kitchenette" ? "en kitchenette" : i.cuisine.toLowerCase()}${i.cuisine_equipee ? " équipée" : ""}`);
  if (i.chauffage || (i.energies ?? []).length) lignes.push(`Chauffage${i.chauffage ? ` ${i.chauffage.toLowerCase()}` : ""}${(i.energies ?? []).length ? ` (${(i.energies ?? []).join(", ").toLowerCase()})` : ""}`);
  const garer = [ent(i.garages, 1, 99) ? pl(ent(i.garages)!, "garage") : "", ent(i.places_parking, 1, 99) ? pl(ent(i.places_parking)!, "place de parking", "places de parking") : "", i.cave && !l.caves ? "cave" : ""].filter(Boolean);
  if (garer.length) lignes.push(garer.join(", ").replace(/^./, (c) => c.toUpperCase()));
  const plus = [i.piscine ? "piscine" : "", i.cheminee ? "cheminée" : "", i.climatisation ? "climatisation" : "", i.gardien ? "gardien" : "", i.digicode ? "digicode" : "", i.interphone ? "interphone" : "", i.alarme ? "alarme" : "", i.calme ? "calme" : "", i.lumineux ? "lumineux" : "", i.meuble ? "vendu meublé" : ""].filter(Boolean);
  if (plus.length) lignes.push(plus.join(", ").replace(/^./, (c) => c.toUpperCase()));
  if (i.etat) lignes.push(`État : ${i.etat.toLowerCase()}${ent(i.annee_renovation, 1800, 2100) ? ` (travaux en ${ent(i.annee_renovation)})` : ""}`);
  return lignes;
}

/** Ce qu'il est conseillé de remplir avant de publier (rien n'est bloquant). */
export function aCompleter(i: InfosLogement & Caracteristiques, l: DuLot): string[] {
  const { pieces, chambres } = piecesEtChambres(i, l);
  return [
    pieces === undefined ? "le nombre de pièces" : "",
    chambres === undefined ? "le nombre de chambres" : "",
    i.salles_bain === undefined && i.salles_eau === undefined ? "les salles de bains ou d'eau" : "",
    l.maison && i.surface_terrain === undefined ? "la surface du terrain" : "",
    !l.maison && i.ascenseur === undefined && (l.etage ?? 0) > 0 ? "l'ascenseur (s'il y en a un)" : "",
    !(i.exposition ?? []).length ? "l'exposition" : "",
    !i.chauffage ? "le chauffage" : "",
    !i.etat ? "l'état" : "",
  ].filter(Boolean);
}

/**
 * Le quartier d'un local commercial (lot 2, MAV, 14/12/26) : ce qu'il y a
 * autour, pour la carte de la page Emplacement, le bloc « Le local dans sa
 * rue » et la page « Le secteur ».
 *
 * Tout est pur : la requête OpenStreetMap se fabrique ici, part du navigateur
 * de l'agent (`interrogerOverpass`, comme les vignettes de l'Emplacement), et
 * sa réponse est relue ici. Le relevé est gardé sur la fiche
 * (`emp_commerce.quartier`) : le dossier ne dépend d'aucun appel au moment de
 * sa fabrication, et l'agent voit ce qui partira.
 *
 * MAV, 14/12 : « métro tu mets rond blanc et M bleu comme le vrai logo de
 * métro. Parking tu mets fond bleu lettre blanche. Pharmacies et tout tu mets
 * en rose pour bien différencier. » Pas de Vélib, le supermarché à part de la
 * poste.
 */

/** Ce qu'on place sur la carte du quartier. */
export const SORTES_QUARTIER = ["metro", "rer", "train", "tram", "bus", "parking", "supermarche", "pharmacie", "banque", "poste"] as const;
/** Ce qu'on place sur la carte du secteur (restauration, quatre couleurs). */
export const SORTES_SECTEUR = ["restaurant", "cafe", "bar", "rapide"] as const;
/** Le reste du commerce, en petits points (MAV, 16/12) : épiceries, commerces de bouche, boutiques. */
export const SORTES_COMMERCE = ["epicerie", "bouche", "boutique"] as const;
/** Les écoles, par niveau, pour la carte d'un immeuble (MAV, 16/12). */
export const SORTES_ECOLE = ["ecole_prim", "ecole_sec", "ecole_sup"] as const;
export type SortePoint = (typeof SORTES_QUARTIER)[number] | (typeof SORTES_SECTEUR)[number]
  | (typeof SORTES_COMMERCE)[number] | (typeof SORTES_ECOLE)[number];

export const LIBELLE_SORTE: Record<SortePoint, string> = {
  metro: "Métro", rer: "RER", train: "Gare", tram: "Tramway", bus: "Bus", parking: "Parking",
  supermarche: "Supermarché", pharmacie: "Pharmacie", banque: "Banque", poste: "Poste",
  restaurant: "Restaurants", cafe: "Cafés", bar: "Bars", rapide: "Restauration rapide",
  epicerie: "Épiceries", bouche: "Boulangeries, boucheries, primeurs", boutique: "Boutiques, coiffeurs",
  ecole_prim: "Écoles primaires et maternelles", ecole_sec: "Collèges et lycées", ecole_sup: "Enseignement supérieur",
};

/** Ce qui se dessine en gros, quelle que soit la distance (MAV, 16/12). */
export const SORTES_GROSSES: readonly SortePoint[] = ["metro", "rer", "train", "tram", "bus", "parking", "supermarche"];

/**
 * Les enseignes de supermarché et de supérette : une épicerie d'enseigne passe
 * en gros avec les supermarchés (MAV, 16/12 : « si ça correspond à la liste
 * dans le code ça le passe en gros »). Une simple liste, pas d'IA.
 */
const ENSEIGNES_SUPERMARCHE = /carrefour|franprix|monoprix|monop'|g20|u express|super u|hyper u|march[ée] u|intermarch|leclerc|auchan|casino|spar\b|vival|proxi|lidl|aldi|leader price|netto|picard|naturalia|bio c'? ?bon|biocoop|la vie claire|grand frais|cora\b|match\b|coccinelle|diagonal|sitis|ed\b|dia\b|8 ?à ?huit|simply|atac/i;
export const enseigneSupermarche = (t: Record<string, string>) =>
  ENSEIGNES_SUPERMARCHE.test(`${t.brand ?? ""} ${t.name ?? ""}`);

export type PointQuartier = { t: SortePoint; nom?: string; lat: number; lon: number; d: number };

export type ReleveQuartier = {
  /** Jour du relevé (AAAA-MM-JJ). */
  le: string;
  lat: number;
  lon: number;
  points: PointQuartier[];
  /** Commerces (boutiques, restaurants, cafés, pharmacies, banques…) à moins de 150 m. */
  commerces150: number;
  /** Enseignes nationales à moins de 150 m (une marque connue d'OpenStreetMap), sans doublon. */
  enseignes150: string[];
  /** Les repères que l'agent a retirés de la carte (MAV, 16/12 : « pouvoir choisir »), par `cleRepere`. */
  masques?: string[];
};

/** La clé d'un repère du relevé, stable d'un relevé à l'autre : sa nature, son nom, sa position arrondie. */
export const cleRepere = (p: { t: string; nom?: string; lat: number; lon: number }) =>
  `${p.t}|${p.nom ?? ""}|${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;

/** Rayons, en mètres. */
export const RAYON_RUE = 150;
export const RAYON_SECTEUR = 300;
const RAYON_QUARTIER = 500;
/** Ce que la carte montre : elle est cadrée sur 300 m de haut, un peu plus en large (MAV, 16/12). */
const RAYON_CARTE = 450;

/** Distance à vol d'oiseau, en mètres. */
export function distance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6371000, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

/** La requête OpenStreetMap : une seule, toutes natures confondues. */
export function requeteQuartier(lat: number, lon: number): string {
  const a = (r: number) => `(around:${r},${lat},${lon})`;
  return "[out:json][timeout:25];("
    + `nwr${a(700)}[railway=station];`
    + `nwr${a(RAYON_QUARTIER)}[railway=tram_stop];`
    + `node${a(300)}[highway=bus_stop];`
    + `nwr${a(RAYON_QUARTIER)}[amenity=parking][access!=private][access!=customers];`
    + `nwr${a(RAYON_QUARTIER)}[amenity~"^(pharmacy|bank|post_office)$"];`
    + `nwr${a(RAYON_QUARTIER)}[shop~"^(supermarket|convenience)$"];`
    + `nwr${a(RAYON_CARTE)}[amenity~"^(restaurant|cafe|bar|pub|fast_food)$"];`
    + `nwr${a(RAYON_CARTE)}[shop];`
    + `nwr${a(RAYON_QUARTIER)}[amenity~"^(school|college|university)$"];`
    + ");out center tags;";
}

type Element = { tags?: Record<string, string>; lat?: number; lon?: number; center?: { lat: number; lon: number } };

/** La nature d'un point OpenStreetMap, ou rien s'il ne se dessine pas. */
/** Une gare desservie par le RER, d'après ses étiquettes OpenStreetMap. */
const estRer = (t: Record<string, string>) =>
  /\bRER\b/i.test(`${t.network ?? ""} ${t["network:short"] ?? ""} ${t.route_ref ?? ""} ${t.name ?? ""} ${t.operator ?? ""} ${t.line ?? ""}`);

export function sorteDe(t: Record<string, string>): SortePoint | undefined {
  if (t.railway === "station") {
    if (t.station === "subway" || t.subway === "yes") return "metro";
    if (t.station === "light_rail" && /tram/i.test(t.network ?? "")) return "tram";
    /* MAV, 16/12 : « RER que quand c'est RER, train quand c'est autre chose ». */
    if (estRer(t)) return "rer";
    return "train";
  }
  if (t.railway === "tram_stop") return "tram";
  if (t.highway === "bus_stop") return "bus";
  if (t.amenity === "parking") return "parking";
  if (t.amenity === "pharmacy") return "pharmacie";
  if (t.amenity === "bank") return "banque";
  if (t.amenity === "post_office") return "poste";
  if (t.shop === "supermarket" || t.shop === "hypermarket") return "supermarche";
  if (t.shop === "convenience") return enseigneSupermarche(t) ? "supermarche" : "epicerie";
  if (t.amenity === "restaurant") return "restaurant";
  if (t.amenity === "cafe") return "cafe";
  if (t.amenity === "bar" || t.amenity === "pub") return "bar";
  if (t.amenity === "fast_food") return "rapide";
  if (t.amenity === "university" || t.amenity === "college") return "ecole_sup";
  if (t.amenity === "school") {
    const niveau = `${t["school:FR"] ?? ""} ${t.name ?? ""}`.toLowerCase();
    return /coll[eè]ge|lyc[ée]e/.test(niveau) ? "ecole_sec" : "ecole_prim";
  }
  if (t.shop && /^(bakery|pastry|butcher|greengrocer|cheese|deli|seafood|wine|alcohol|confectionery|chocolate|coffee|tea|farm|frozen_food|beverages)$/.test(t.shop)) return "bouche";
  if (t.shop && !/^(vacant|no|yes)$/.test(t.shop)) return "boutique";
  return undefined;
}

/** Ce qui compte comme un commerce de la rue : une boutique, ou un lieu qui reçoit du public pour vendre. */
const estCommerce = (t: Record<string, string>) =>
  !!t.shop || /^(restaurant|cafe|bar|pub|fast_food|pharmacy|bank)$/.test(t.amenity ?? "");

/** Combien de points d'une même nature on garde, les plus proches d'abord (la carte doit rester lisible). */
/* MAV, 16/12 : métros, gares, bus, parkings et supermarchés s'affichent tous,
   quelle que soit la distance — la carte borne déjà. Plus de plafond. */
const PLAFOND: Partial<Record<SortePoint, number>> = {};

/** Relit la réponse d'OpenStreetMap. */
export function lireQuartier(elements: Element[], lat: number, lon: number, le: string): ReleveQuartier {
  const points: PointQuartier[] = [];
  const vus = new Set<string>();
  let commerces150 = 0;
  const dejaPlaces = new Set<string>();
  const enseignes = new Map<string, string>();
  for (const el of elements) {
    const t = el.tags;
    const pLat = el.lat ?? el.center?.lat, pLon = el.lon ?? el.center?.lon;
    if (!t || pLat === undefined || pLon === undefined) continue;
    const d = Math.round(distance(lat, lon, pLat, pLon));
    /* La même boutique arrive une fois comme point, une fois comme bâtiment :
       on la compte une fois. */
    const cle = `${t.name ?? ""}|${t.shop ?? t.amenity ?? ""}|${Math.round(pLat * 2000)}|${Math.round(pLon * 2000)}`;
    if (d <= RAYON_RUE && estCommerce(t) && !vus.has(cle)) {
      vus.add(cle);
      commerces150 += 1;
      const marque = (t.brand ?? "").trim();
      if (marque || t["brand:wikidata"]) {
        const nom = marque || (t.name ?? "").trim();
        if (nom) enseignes.set(nom.toLowerCase(), nom);
      }
    }
    const s = sorteDe(t);
    if (!s) continue;
    if (dejaPlaces.has(`${s}|${cle}`)) continue;
    dejaPlaces.add(`${s}|${cle}`);
    /* Le nom ne sert qu'aux repères et aux écoles : les petits points n'en gardent pas (le relevé reste léger). */
    const nom = SORTES_GROSSES.includes(s) || s.startsWith("ecole") ? (t.name ?? "").trim() || undefined : undefined;
    points.push({ t: s, nom, lat: Math.round(pLat * 1e6) / 1e6, lon: Math.round(pLon * 1e6) / 1e6, d });
  }
  /* Une station de métro a souvent plusieurs points (une par ligne, une par
     accès) : le plus proche par nom suffit. */
  const parNom = new Map<string, PointQuartier>();
  const autres: PointQuartier[] = [];
  for (const p of points.sort((a, b) => a.d - b.d)) {
    if (p.nom && (p.t === "metro" || p.t === "rer" || p.t === "train" || p.t === "tram" || p.t === "bus")) {
      const k = `${p.t}|${p.nom.toLowerCase()}`;
      if (!parNom.has(k)) parNom.set(k, p);
    } else autres.push(p);
  }
  const tries = [...parNom.values(), ...autres].sort((a, b) => a.d - b.d);
  const compte = new Map<SortePoint, number>();
  const gardes = tries.filter((p) => {
    const n = (compte.get(p.t) ?? 0) + 1;
    compte.set(p.t, n);
    return n <= (PLAFOND[p.t] ?? Infinity);
  });
  return {
    le, lat, lon,
    points: gardes,
    commerces150,
    enseignes150: [...enseignes.values()].sort((a, b) => a.localeCompare(b, "fr")),
  };
}

/* ------------------------------------------------- Stations et trafic --- */

export type Station = { id: string; nom: string; modes: string[]; lat: number; lon: number; entrees: number };

/**
 * La station de métro, RER ou tramway la plus proche, avec ses entrées sur
 * douze mois (Île-de-France Mobilités) et son rang parmi les stations du
 * réseau. Au-delà de 800 m, ce n'est plus la station du local : rien.
 */
export function stationProche(lat: number, lon: number, stations: Station[]) {
  let mieux: { s: Station; d: number } | undefined;
  for (const s of stations) {
    const d = distance(lat, lon, s.lat, s.lon);
    if (!mieux || d < mieux.d) mieux = { s, d };
  }
  if (!mieux || mieux.d > 800) return undefined;
  const rang = stations.filter((s) => s.entrees > mieux!.s.entrees).length + 1;
  return { ...mieux.s, distance: Math.round(mieux.d), rang, sur: stations.length };
}

/** « 2,6 millions », « 850 000 ». */
export function entreesEnClair(n: number): string {
  if (n >= 1_000_000) return `${(Math.round(n / 100_000) / 10).toLocaleString("fr-FR")} million${n >= 2_000_000 ? "s" : ""}`;
  return (Math.round(n / 1000) * 1000).toLocaleString("fr-FR").replace(/[  ]/g, " ");
}

/* ------------------------------------------------------------ La carte --- */

/** Le cadre d'une carte : centre, zoom et taille en pixels (ceux de l'image Google, avant le `scale`). */
export type CadreCarte = { lat: number; lon: number; z: number; w: number; h: number };
/* La carte du local tient toute la largeur de la page Emplacement (une seule
   carte, comme sur la maquette validée par MAV) : 640 × 340, zoom 16 —
   environ un kilomètre sur cinq cents mètres autour du local. */
export const CADRE_QUARTIER = { z: 16, w: 640, h: 340 } as const;
/**
 * La carte de la page Emplacement (MAV, 16/12) : cadrée sur 300 m de haut
 * autour du bien, la légende posée en bas, dans la carte. Le bien est centré
 * sur la partie visible, au-dessus de la légende (`BANDEAU_LEGENDE` de la
 * hauteur), pas sur l'image entière.
 */
export const CADRE_EMPLACEMENT = { z: 16, w: 640, h: 470 } as const;
export const BANDEAU_LEGENDE = 0.13;

/** Le cadre dont le centre est décalé vers le bas, pour que le bien tombe au milieu de la partie visible. */
export function cadreEmplacement(lat: number, lon: number, bandeau = BANDEAU_LEGENDE): CadreCarte {
  const { z, w, h } = CADRE_EMPLACEMENT;
  const p = mercator(lat, lon, z);
  const y = p.y + (h * bandeau) / 2;
  const s = 256 * 2 ** z;
  const latC = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / s))) * 180) / Math.PI;
  return { lat: Math.round(latC * 1e6) / 1e6, lon, z, w, h };
}

const mercator = (lat: number, lon: number, z: number) => {
  const s = 256 * 2 ** z;
  const sin = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
};

/**
 * Où tombe un point sur la carte, en pourcentage de sa largeur et de sa
 * hauteur. `null` s'il sort du cadre (avec une petite marge pour que le
 * picto ne soit pas coupé).
 */
export function placer(c: CadreCarte, lat: number, lon: number): { x: number; y: number } | null {
  const o = mercator(c.lat, c.lon, c.z), p = mercator(lat, lon, c.z);
  const x = 50 + ((p.x - o.x) / c.w) * 100, y = 50 + ((p.y - o.y) / c.h) * 100;
  return x < 3 || x > 97 || y < 4 || y > 96 ? null : { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

/** Le relevé tel que la fiche le garde, relu sans se fier à sa forme. */
export function releveDe(v: unknown): ReleveQuartier | undefined {
  if (!v || typeof v !== "object") return undefined;
  const r = v as Record<string, unknown>;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
  const lat = n(r.lat), lon = n(r.lon);
  if (lat === undefined || lon === undefined || !Array.isArray(r.points)) return undefined;
  const sortes = new Set<string>([...SORTES_QUARTIER, ...SORTES_SECTEUR, ...SORTES_COMMERCE, ...SORTES_ECOLE]);
  const points = (r.points as unknown[]).flatMap((p) => {
    const q = p as Record<string, unknown>;
    const plat = n(q?.lat), plon = n(q?.lon);
    return q && typeof q.t === "string" && sortes.has(q.t) && plat !== undefined && plon !== undefined
      ? [{ t: q.t as SortePoint, nom: typeof q.nom === "string" ? q.nom : undefined, lat: plat, lon: plon, d: n(q.d) ?? 0 }]
      : [];
  });
  return {
    le: typeof r.le === "string" ? r.le : "",
    lat, lon, points,
    commerces150: n(r.commerces150) ?? 0,
    enseignes150: Array.isArray(r.enseignes150) ? r.enseignes150.filter((x): x is string => typeof x === "string") : [],
    ...(Array.isArray(r.masques) && r.masques.length ? { masques: r.masques.filter((x): x is string => typeof x === "string") } : {}),
  };
}

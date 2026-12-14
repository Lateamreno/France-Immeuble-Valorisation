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
export const SORTES_QUARTIER = ["metro", "train", "tram", "bus", "parking", "supermarche", "pharmacie", "banque", "poste"] as const;
/** Ce qu'on place sur la carte du secteur (restauration, quatre couleurs). */
export const SORTES_SECTEUR = ["restaurant", "cafe", "bar", "rapide"] as const;
export type SortePoint = (typeof SORTES_QUARTIER)[number] | (typeof SORTES_SECTEUR)[number];

export const LIBELLE_SORTE: Record<SortePoint, string> = {
  metro: "Métro", train: "RER, train", tram: "Tramway", bus: "Bus", parking: "Parking",
  supermarche: "Supermarché", pharmacie: "Pharmacie", banque: "Banque", poste: "Poste",
  restaurant: "Restaurants", cafe: "Cafés", bar: "Bars", rapide: "Restauration rapide",
};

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
};

/** Rayons, en mètres. */
export const RAYON_RUE = 150;
export const RAYON_SECTEUR = 300;
const RAYON_QUARTIER = 500;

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
    + `nwr${a(RAYON_SECTEUR)}[amenity~"^(restaurant|cafe|bar|pub|fast_food)$"];`
    + `nwr${a(RAYON_RUE)}[shop];`
    + ");out center tags;";
}

type Element = { tags?: Record<string, string>; lat?: number; lon?: number; center?: { lat: number; lon: number } };

/** La nature d'un point OpenStreetMap, ou rien s'il ne se dessine pas. */
export function sorteDe(t: Record<string, string>): SortePoint | undefined {
  if (t.railway === "station") {
    if (t.station === "subway" || t.subway === "yes") return "metro";
    if (t.station === "light_rail" && /tram/i.test(t.network ?? "")) return "tram";
    return "train";
  }
  if (t.railway === "tram_stop") return "tram";
  if (t.highway === "bus_stop") return "bus";
  if (t.amenity === "parking") return "parking";
  if (t.amenity === "pharmacy") return "pharmacie";
  if (t.amenity === "bank") return "banque";
  if (t.amenity === "post_office") return "poste";
  if (t.shop === "supermarket" || t.shop === "convenience") return "supermarche";
  if (t.amenity === "restaurant") return "restaurant";
  if (t.amenity === "cafe") return "cafe";
  if (t.amenity === "bar" || t.amenity === "pub") return "bar";
  if (t.amenity === "fast_food") return "rapide";
  return undefined;
}

/** Ce qui compte comme un commerce de la rue : une boutique, ou un lieu qui reçoit du public pour vendre. */
const estCommerce = (t: Record<string, string>) =>
  !!t.shop || /^(restaurant|cafe|bar|pub|fast_food|pharmacy|bank)$/.test(t.amenity ?? "");

/** Combien de points d'une même nature on garde, les plus proches d'abord (la carte doit rester lisible). */
const PLAFOND: Partial<Record<SortePoint, number>> = { bus: 4, parking: 3, metro: 3, train: 2, tram: 3, supermarche: 3, banque: 3, poste: 2, pharmacie: 3 };

/** Relit la réponse d'OpenStreetMap. */
export function lireQuartier(elements: Element[], lat: number, lon: number, le: string): ReleveQuartier {
  const points: PointQuartier[] = [];
  const vus = new Set<string>();
  let commerces150 = 0;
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
    const nom = (t.name ?? "").trim() || undefined;
    points.push({ t: s, nom, lat: Math.round(pLat * 1e6) / 1e6, lon: Math.round(pLon * 1e6) / 1e6, d });
  }
  /* Une station de métro a souvent plusieurs points (une par ligne, une par
     accès) : le plus proche par nom suffit. */
  const parNom = new Map<string, PointQuartier>();
  const autres: PointQuartier[] = [];
  for (const p of points.sort((a, b) => a.d - b.d)) {
    if (p.nom && (p.t === "metro" || p.t === "train" || p.t === "tram" || p.t === "bus")) {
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
  const sortes = new Set<string>([...SORTES_QUARTIER, ...SORTES_SECTEUR]);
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
  };
}

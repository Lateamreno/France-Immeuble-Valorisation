/**
 * La carte de la page Emplacement du dossier (MAV, 16/12/26, maquette A1 pour
 * le local commercial, I2 pour l'immeuble). Pur et testé.
 *
 * - Cadrée sur 300 m de haut autour du bien, le bien centré sur la partie
 *   visible (au-dessus de la légende posée dans la carte).
 * - En gros, toujours : métros, gares, trams, arrêts de bus, parkings,
 *   supermarchés et supérettes d'enseigne. En petits points de couleur : le
 *   reste du commerce.
 * - Local : comptes à 150 m dans la légende, banques comprises. Immeuble : ni
 *   comptes ni distances, pas de banques, les écoles par niveau.
 */
import { cadreEmplacement, placer, type CadreCarte, type ReleveQuartier, type SortePoint } from "./quartier";

export type PointCarte = { t: SortePoint; nom?: string; x: number; y: number; gros: boolean };
export type EntreeLegende = { cle: string; libelle: string; n?: number };
export type CarteEmplacement = {
  cadre: CadreCarte; points: PointCarte[]; legende: EntreeLegende[]; bien: { x: number; y: number };
  /** Le cercle pointillé de 150 m d'un local, en % de la largeur et de la hauteur de la carte. */
  cercle?: { rx: number; ry: number };
};

const GROS: readonly SortePoint[] = ["metro", "train", "tram", "bus", "parking", "supermarche"];

/** Les groupes de la légende, dans l'ordre où ils s'écrivent. */
export const GROUPES: { cle: string; libelle: (n: number) => string; sortes: SortePoint[]; local: boolean; immeuble: boolean }[] = [
  { cle: "resto", libelle: (n) => (n > 1 ? "restaurants, cafés" : "restaurant, café"), sortes: ["restaurant", "cafe", "bar", "rapide"], local: true, immeuble: true },
  { cle: "supermarche", libelle: (n) => (n > 1 ? "supermarchés, supérettes" : "supermarché"), sortes: ["supermarche"], local: true, immeuble: true },
  { cle: "epicerie", libelle: (n) => (n > 1 ? "épiceries" : "épicerie"), sortes: ["epicerie"], local: true, immeuble: true },
  { cle: "bouche", libelle: () => "boulangeries, boucheries, primeurs", sortes: ["bouche"], local: true, immeuble: true },
  { cle: "boutique", libelle: (n) => (n > 1 ? "boutiques, coiffeurs" : "boutique"), sortes: ["boutique"], local: true, immeuble: true },
  { cle: "pharmacie", libelle: (n) => (n > 1 ? "pharmacies" : "pharmacie"), sortes: ["pharmacie"], local: true, immeuble: true },
  { cle: "banque", libelle: (n) => (n > 1 ? "banques" : "banque"), sortes: ["banque"], local: true, immeuble: false },
  { cle: "poste", libelle: () => "poste", sortes: ["poste"], local: true, immeuble: true },
  { cle: "ecole_prim", libelle: () => "écoles primaires et maternelles", sortes: ["ecole_prim"], local: false, immeuble: true },
  { cle: "ecole_sec", libelle: () => "collèges et lycées", sortes: ["ecole_sec"], local: false, immeuble: true },
  { cle: "ecole_sup", libelle: () => "enseignement supérieur", sortes: ["ecole_sup"], local: false, immeuble: true },
];

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Le rayon des comptes de la légende d'un local. */
export const RAYON_COMPTE = 150;

export function carteEmplacement(q: ReleveQuartier, o: { local: boolean }): CarteEmplacement {
  const cadre = cadreEmplacement(q.lat, q.lon);
  const groupes = GROUPES.filter((g) => (o.local ? g.local : g.immeuble));
  const permises = new Set<SortePoint>([...GROS, ...groupes.flatMap((g) => g.sortes)]);
  const points: PointCarte[] = [];
  for (const p of q.points) {
    if (!permises.has(p.t)) continue;
    const pos = placer(cadre, p.lat, p.lon);
    if (pos) points.push({ t: p.t, nom: p.nom, ...pos, gros: GROS.includes(p.t) });
  }
  /* Les petits d'abord : les gros pictos se dessinent par-dessus. */
  points.sort((a, b) => Number(a.gros) - Number(b.gros));
  const legende: EntreeLegende[] = [];
  for (const g of groupes) {
    if (o.local) {
      const n = q.points.filter((p) => g.sortes.includes(p.t) && p.d <= RAYON_COMPTE).length;
      if (n > 0) legende.push({ cle: g.cle, libelle: g.libelle(n), n });
    } else if (points.some((p) => g.sortes.includes(p.t))) {
      legende.push({ cle: g.cle, libelle: capital(g.libelle(2)) });
    }
  }
  const bien = placer(cadre, q.lat, q.lon) ?? { x: 50, y: 50 };
  const mpp = (156543.03392 * Math.cos((q.lat * Math.PI) / 180)) / 2 ** cadre.z;
  const r = RAYON_COMPTE / mpp;
  const cercle = o.local ? { rx: Math.round((r / cadre.w) * 1000) / 10, ry: Math.round((r / cadre.h) * 1000) / 10 } : undefined;
  return { cadre, points, legende, bien, cercle };
}

/** La même carte sans relevé du quartier : le fond, le bien, rien d'autre. */
export function carteSansReleve(lat: number, lon: number): CarteEmplacement {
  const cadre = cadreEmplacement(lat, lon);
  return { cadre, points: [], legende: [], bien: placer(cadre, lat, lon) ?? { x: 50, y: 50 } };
}

/** L'adresse du fond Google épuré qui va sous la carte. */
export const fondEmplacement = (c: CadreCarte) =>
  `/api/staticmap?lat=${c.lat}&lon=${c.lon}&z=${c.z}&w=${c.w}&h=${c.h}&pin=0&epure=1`;

/**
 * L'encart de situation d'un immeuble (I2) : la France autour du bien, sans
 * cadre, le pion du bien posé par le dossier (MAV, 16/12 : « on doit voir
 * quasi toute la France, ou au moins un tiers ou la moitié »).
 */
export const CADRE_FRANCE = { z: 5, w: 300, h: 270 } as const;
/** Le centre de la France métropolitaine : l'encart montre tout le pays, le bien dedans. */
const CENTRE_FRANCE = { lat: 46.6, lon: 2.45 };
export function encartFrance(lat: number, lon: number) {
  const enMetropole = lat > 41 && lat < 51.5 && lon > -5.5 && lon < 9.8;
  const c = enMetropole ? CENTRE_FRANCE : { lat, lon };
  const cadre: CadreCarte = { ...c, ...CADRE_FRANCE };
  return { cadre, fond: `/api/staticmap?lat=${c.lat}&lon=${c.lon}&z=${CADRE_FRANCE.z}&w=${CADRE_FRANCE.w}&h=${CADRE_FRANCE.h}&pin=0` };
}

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
import { cadreEmplacement, cleRepere, placer, type CadreCarte, type ReleveQuartier, type SortePoint } from "./quartier";

export type PointCarte = { t: SortePoint | "autre"; nom?: string; x: number; y: number; gros: boolean };
export type EntreeLegende = { cle: string; libelle: string; n?: number };
export type CarteEmplacement = {
  cadre: CadreCarte; points: PointCarte[]; legende: EntreeLegende[]; bien: { x: number; y: number };
  /** Le cercle pointillé de 150 m d'un local, en % de la largeur et de la hauteur de la carte. */
  cercle?: { rx: number; ry: number };
};

const GROS: readonly SortePoint[] = ["metro", "rer", "train", "tram", "bus", "parking", "supermarche"];

/** Les repères qu'on peut retirer de la carte, un à un : ceux qui se dessinent en gros, et les écoles d'un immeuble. */
export function reperesChoisissables(q: ReleveQuartier, local: boolean) {
  return q.points.filter((p) => GROS.includes(p.t) || (!local && p.t.startsWith("ecole")));
}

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

/** Un point ajouté à la main dans l'onglet, que l'agent a mis « sur la carte » (MAV, 16/12). */
export type PointAjoute = { t: SortePoint | "autre"; nom?: string; lat: number; lon: number };

export function carteEmplacement(q: ReleveQuartier, o: { local: boolean; ajoutes?: PointAjoute[] }): CarteEmplacement {
  const cadre = cadreEmplacement(q.lat, q.lon);
  const groupes = GROUPES.filter((g) => (o.local ? g.local : g.immeuble));
  const permises = new Set<SortePoint>([...GROS, ...groupes.flatMap((g) => g.sortes)]);
  const points: PointCarte[] = [];
  const masques = new Set(q.masques ?? []);
  for (const p of q.points) {
    if (!permises.has(p.t) || masques.has(cleRepere(p))) continue;
    const pos = placer(cadre, p.lat, p.lon);
    if (pos) points.push({ t: p.t, nom: p.nom, ...pos, gros: GROS.includes(p.t) });
  }
  for (const a of o.ajoutes ?? []) {
    const pos = placer(cadre, a.lat, a.lon);
    if (pos) points.push({ t: a.t, nom: a.nom, ...pos, gros: true });
  }
  /* Les petits d'abord : les gros pictos se dessinent par-dessus. */
  points.sort((a, b) => Number(a.gros) - Number(b.gros));
  const legende: EntreeLegende[] = [];
  for (const g of groupes) {
    if (o.local) {
      /* Un repère retiré de la carte reste compté : la légende dit ce qu'il y a à 150 m. */
      const n = q.points.filter((p) => g.sortes.includes(p.t) && p.d <= RAYON_COMPTE).length;
      if (n > 0) legende.push({ cle: g.cle, libelle: g.libelle(n), n });
    } else if (points.some((p) => p.t !== "autre" && g.sortes.includes(p.t))) {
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
export function carteSansReleve(lat: number, lon: number, ajoutes: PointAjoute[] = []): CarteEmplacement {
  const cadre = cadreEmplacement(lat, lon);
  const points = ajoutes.flatMap((a) => { const pos = placer(cadre, a.lat, a.lon); return pos ? [{ t: a.t, nom: a.nom, ...pos, gros: true }] : []; });
  return { cadre, points, legende: [], bien: placer(cadre, lat, lon) ?? { x: 50, y: 50 } };
}

/** Les pictos qu'un point ajouté à la main peut prendre (MAV, 16/12 : « pouvoir choisir son picto »). */
export const CHOIX_PICTO: { v: SortePoint | "autre"; l: string }[] = [
  { v: "metro", l: "Métro" }, { v: "rer", l: "RER" }, { v: "train", l: "Gare" }, { v: "tram", l: "Tramway" }, { v: "bus", l: "Bus" },
  { v: "parking", l: "Parking" }, { v: "supermarche", l: "Supermarché" }, { v: "ecole_prim", l: "École" },
  { v: "ecole_sec", l: "Collège, lycée" }, { v: "ecole_sup", l: "Enseignement supérieur" }, { v: "pharmacie", l: "Pharmacie" },
  { v: "poste", l: "Poste" }, { v: "banque", l: "Banque" }, { v: "autre", l: "Autre" },
];
const PICTOS_PERMIS = new Set(CHOIX_PICTO.map((c) => c.v));
/** Le picto par défaut d'un point ajouté, d'après son ancien type (gare, bus, école, commerce…). */
export function pictoDuPoint(p: { picto?: unknown; type?: unknown }): SortePoint | "autre" {
  if (typeof p.picto === "string" && PICTOS_PERMIS.has(p.picto as SortePoint)) return p.picto as SortePoint | "autre";
  const t = String(p.type ?? "");
  return t === "gare" ? "metro" : t === "bus" ? "bus" : t === "parking" ? "parking" : t === "school" ? "ecole_prim" : t === "com" ? "supermarche" : "autre";
}

/** Les points ajoutés que l'agent a mis sur la carte, avec leur position (« lat,lon »). */
export function pointsAjoutes(v: unknown): PointAjoute[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((p) => {
    if (!p || typeof p !== "object" || (p as { carte?: unknown }).carte !== true) return [];
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(String((p as { geo?: unknown }).geo ?? ""));
    if (!m) return [];
    const nom = typeof (p as { name?: unknown }).name === "string" ? (p as { name: string }).name : undefined;
    return [{ t: pictoDuPoint(p as { picto?: unknown; type?: unknown }), nom, lat: Number(m[1]), lon: Number(m[2]) }];
  });
}

const simple = (x: string) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
/** La nature du repère « gare » de l'onglet Emplacement : son nom, sinon le relevé du quartier, sinon Paris = métro. */
export function sorteDeGare(nom: string, points: readonly { t: string; nom?: string }[], cp: string): "metro" | "rer" | "train" | "tram" | undefined {
  if (!nom) return undefined;
  if (/\bM\s?\d|m[ée]tro/i.test(nom)) return "metro";
  if (/\bRER\b/i.test(nom)) return "rer";
  if (/\bgare\b|transilien|\bTER\b|sncf/i.test(nom)) return "train";
  if (/\btram|\bT\s?\d/i.test(nom)) return "tram";
  const n = simple(nom);
  const st = points.find((p) => (p.t === "metro" || p.t === "rer" || p.t === "train" || p.t === "tram") && p.nom && (n.includes(simple(p.nom)) || simple(p.nom).includes(n)));
  if (st) return st.t as "metro" | "rer" | "train" | "tram";
  return cp.startsWith("75") ? "metro" : "train";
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

/** Le niveau d'une école d'après son nom : de quoi choisir son picto (É, C, U). */
export function sorteEcole(nom: string): "ecole_prim" | "ecole_sec" | "ecole_sup" {
  if (/universit|facult|iut\b|campus|grande [ée]cole|[ée]cole (sup|nationale|normale|d'ing|de commerce)|institut|business school|sciences ?po/i.test(nom)) return "ecole_sup";
  if (/coll[eè]ge|lyc[ée]e/i.test(nom)) return "ecole_sec";
  return "ecole_prim";
}

/** Une ligne de « À pied du local / de l'immeuble ». */
export type LigneAPied = { cle: string; t: SortePoint | "autre"; libelle: string; nom: string; minutes?: number; moyen: string };

/** Les cases du BO qu'un dossier peut lister, dans l'ordre de l'onglet. */
const CASES_LOCAL = ["gare", "bus", "parking", "com"] as const;
const CASES_IMMEUBLE = ["gare", "bus", "parking", "school", "com", "autre"] as const;
/** Une case vide se lit « n.c. » ; celles-ci ne s'impriment que remplies. */
const CASES_FACULTATIVES = new Set(["parking", "autre"]);
/** Au-delà, la page Emplacement déborde (le local a « Le local dans sa rue » dessous). */
export const LIGNES_A_PIED_MAX = { immeuble: 6, local: 5 } as const;

const texte = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const nombre = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Les repères de la liste « À pied » (MAV, 16/12 : « sélectionner ce qui va
 * dans la liste »). Les cases du BO que l'agent n'a pas retirées
 * (`emp_hors_dossier`), puis les points qu'il a ajoutés et laissés « dans la
 * liste », chacun avec son picto. Pur.
 */
export function lignesAPied(im: Record<string, unknown>, o: { local: boolean; points: readonly { t: SortePoint; nom?: string }[]; cp: string }): LigneAPied[] {
  return lignesAPiedToutes(im, o).slice(0, LIGNES_A_PIED_MAX[o.local ? "local" : "immeuble"]);
}

/** Toutes les lignes voulues, avant la limite de la page : l'onglet prévient quand il y en a trop. */
export function lignesAPiedToutes(im: Record<string, unknown>, o: { local: boolean; points: readonly { t: SortePoint; nom?: string }[]; cp: string }): LigneAPied[] {
  const hors = new Set(Array.isArray(im.emp_hors_dossier) ? im.emp_hors_dossier.map(String) : []);
  const lignes: LigneAPied[] = [];
  for (const cle of o.local ? CASES_LOCAL : CASES_IMMEUBLE) {
    if (hors.has(cle)) continue;
    const nom = texte(im[`emp_${cle}_name`]);
    if (!nom && CASES_FACULTATIVES.has(cle)) continue;
    const ligne = { cle, nom, minutes: nombre(im[`emp_${cle}_time`]), moyen: texte(im[`emp_${cle}_moyen`]) || "à pied" };
    if (cle === "gare") {
      const t = nom ? sorteDeGare(nom, o.points, o.cp) : undefined;
      lignes.push({ ...ligne, t: t ?? "metro", libelle: t === "rer" ? "RER" : t === "train" ? "Gare" : t === "tram" ? "Tramway" : t === "metro" ? "Métro" : "Métro, gare" });
    } else if (cle === "bus") lignes.push({ ...ligne, t: "bus", libelle: "Bus" });
    else if (cle === "parking") lignes.push({ ...ligne, t: "parking", libelle: "Parking" });
    else if (cle === "school") {
      const t = sorteEcole(nom);
      lignes.push({ ...ligne, t, libelle: t === "ecole_sup" ? "Enseignement supérieur" : t === "ecole_sec" ? "Collège, lycée" : "École" });
    } else if (cle === "com") lignes.push({ ...ligne, t: "supermarche", libelle: "Supermarché" });
    else lignes.push({ ...ligne, t: "autre", libelle: "Autres" });
  }
  if (Array.isArray(im.emp_points)) {
    im.emp_points.forEach((p, i) => {
      if (!p || typeof p !== "object") return;
      const r = p as Record<string, unknown>;
      const nom = texte(r.name);
      if (!nom || r.dossier === false) return;
      const t = pictoDuPoint(r);
      lignes.push({ cle: `pt${i}`, t, nom, minutes: nombre(r.time), moyen: texte(r.moyen) || "à pied", libelle: CHOIX_PICTO.find((c) => c.v === t)?.l ?? "Autre" });
    });
  }
  return lignes;
}

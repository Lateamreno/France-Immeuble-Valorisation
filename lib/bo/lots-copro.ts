/**
 * Les lots de copropriété d'un bien, et qui les porte (MAV, 15/12/26, retour
 * #675 : « ajouter des tantièmes et les attribuer soit au lot qui est donc un
 * bail, soit au sous-lot s'ils composent le bien loué »).
 *
 * Une ligne de l'état locatif est un bail. Le n° de lot de copropriété et les
 * tantièmes se posent soit sur la ligne (tout est porté par le lot), soit sur
 * ses parties (`niveaux`) : un sous-sol peut être un lot de copro à part, ou
 * pas ; deux parties du même lot (une cave et une cuisine au même niveau,
 * pondérées différemment) n'ont qu'un seul montant de tantièmes — celui de la
 * première qui en porte. Chaque montant dit « sur combien ».
 *
 * La page Copropriété et le dossier lisent cette liste : les lots tirés de
 * l'état locatif d'abord, complétés par ceux saisis sur la page, puis les
 * lots saisis seulement sur la page. Pur et testé (lots-copro.test.mts).
 */
import { coproDe, type LotCopro } from "./lot-copro";
import { LIBELLE_NIVEAU, niveauxDuLot, type Niveau } from "./ponderation";

export type LigneLotCopro = {
  numero?: string;
  designation?: string;
  tantiemes?: number;
  sur?: number;
  /** Qui le porte : « Lot 1 — Restaurant » ou « Lot 1 — Restaurant › Cuisine, Cave ». */
  porte?: string;
  /** D'où il vient : l'état locatif (lecture seule sur la page) ou la page. */
  source: "etat" | "page";
};

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/\s/g, "").replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
};
const S = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

/** « 12, 13 », « 12 et 13 », « n° 12 » → la clé « 12, 13 ». */
export function cleLotsCopro(s?: string): string {
  return (s ?? "")
    .split(/[,;/]|\bet\b/i)
    .map((x) => x.replace(/^\s*(lots?|n°|no)\s*/i, "").trim())
    .filter(Boolean)
    .join(", ");
}

const ajouter = (liste: string[], x?: string) => {
  const v = (x ?? "").trim();
  if (v && !liste.some((y) => y.toLowerCase() === v.toLowerCase())) liste.push(v);
};

/** « Cuisine et cave (sous-sol) » : les usages réunis, puis les niveaux hors rez-de-chaussée. */
function designationDe(noms: string[], niveaux: string[]): string | undefined {
  if (!noms.length) return undefined;
  const n = noms.map((x, i) => (i === 0 ? x : x.charAt(0).toLowerCase() + x.slice(1)));
  const liste = n.length > 1 ? `${n.slice(0, -1).join(", ")} et ${n[n.length - 1]}` : n[0];
  return niveaux.length ? `${liste} (${niveaux.join(", ")})` : liste;
}

export function lotsCoproDuBien(im: Record<string, unknown>, lots: Record<string, unknown>[]): LigneLotCopro[] {
  type Acc = { cle: string; designations: string[]; niveaux: string[]; porteurs: string[]; tantiemes?: number; sur?: number };
  const parCle = new Map<string, Acc>();
  const sansNumero: LigneLotCopro[] = [];
  const acc = (cle: string) => {
    let a = parCle.get(cle);
    if (!a) { a = { cle, designations: [], niveaux: [], porteurs: [] }; parCle.set(cle, a); }
    return a;
  };
  const poser = (a: Acc, t?: number, sur?: number) => {
    if (a.tantiemes === undefined && t !== undefined) { a.tantiemes = t; a.sur = sur; }
  };

  for (const l of lots) {
    const libLot = [S(l.numero) ? `Lot ${S(l.numero)}` : "Lot", S(l.Type_lot) || S(l.Destination)].filter(Boolean).join(" — ");
    const cleLot = cleLotsCopro(S(l.lots_copro));
    const tLot = num(l.tantiemes);
    const surLot = num(l.tantiemes_sur);
    if (cleLot) {
      const a = acc(cleLot);
      ajouter(a.designations, S(l.Type_lot) || S(l.Destination));
      ajouter(a.porteurs, libLot);
      poser(a, tLot, surLot);
    }
    const parties = niveauxDuLot(l.niveaux);
    /* Retour #678 (Damrémont, 15/12) : 193 sur la ligne, 158 et 35 sur ses
       parties. Quand les parties portent leurs tantièmes, le montant de la
       ligne n'en est que la somme : le compter aussi doublait le total. */
    const partiesPortent = parties.some((p) => num(p.tantiemes) !== undefined || cleLotsCopro(p.lots_copro));
    if (!cleLot && tLot !== undefined && !partiesPortent) {
      sansNumero.push({ designation: S(l.Type_lot) || S(l.Destination) || undefined, tantiemes: tLot, sur: surLot, porte: libLot, source: "etat" });
    }
    parties.forEach((p) => {
      const t = num(p.tantiemes);
      const sur = num(p.tantiemes_sur);
      const nom = p.utilisation || (p.niveau ? LIBELLE_NIVEAU[p.niveau as Niveau] : "") || "partie";
      const cle = cleLotsCopro(p.lots_copro);
      if (cle) {
        const a = acc(cle);
        ajouter(a.designations, p.utilisation);
        if (p.niveau && p.niveau !== "RDC") ajouter(a.niveaux, LIBELLE_NIVEAU[p.niveau as Niveau]?.toLowerCase());
        ajouter(a.porteurs, `${libLot} › ${nom}`);
        poser(a, t, sur);
      } else if (t !== undefined) {
        sansNumero.push({ designation: p.utilisation, tantiemes: t, sur, porte: `${libLot} › ${nom}`, source: "etat" });
      }
    });
  }

  /* La page complète l'état locatif (désignation, tantièmes non saisis), puis
     ajoute les lots qu'elle seule connaît. */
  const page: LotCopro[] = (coproDe(im).lots ?? []).filter((l) => S(l.numero) || S(l.designation) || num(l.tantiemes));
  const vus = new Set<number>();
  const depuisEtat: LigneLotCopro[] = [...parCle.values()].map((a) => {
    const i = page.findIndex((l, j) => !vus.has(j) && cleLotsCopro(S(l.numero)) === a.cle);
    const p = i >= 0 ? page[i] : undefined;
    if (i >= 0) vus.add(i);
    const tantiemes = a.tantiemes ?? num(p?.tantiemes);
    return {
      numero: a.cle,
      designation: S(p?.designation) || designationDe(a.designations, a.niveaux),
      tantiemes,
      sur: a.tantiemes !== undefined ? a.sur : num(p?.sur),
      porte: a.porteurs.join(" ; "),
      source: "etat",
    };
  });
  /* Une partie sans n° de lot qui porte exactement les tantièmes d'un lot de
     la page EST ce lot (#678 : RDC 158 = lot 1, sous-sol 35 = lot 13) : elle
     prend son numéro, et le lot n'est pas compté une seconde fois. */
  for (const e of sansNumero) {
    const i = page.findIndex((l, j) => !vus.has(j) && num(l.tantiemes) === e.tantiemes
      && (num(l.sur) === undefined || e.sur === undefined || num(l.sur) === e.sur));
    if (i < 0) continue;
    vus.add(i);
    e.numero = cleLotsCopro(S(page[i].numero)) || undefined;
    e.designation = S(page[i].designation) || e.designation;
  }
  const seulsPage: LigneLotCopro[] = page
    .filter((_, j) => !vus.has(j))
    .map((l) => ({ numero: S(l.numero) || undefined, designation: S(l.designation) || undefined, tantiemes: num(l.tantiemes), sur: num(l.sur), source: "page" }));
  return [...depuisEtat, ...sansNumero, ...seulsPage];
}

/**
 * Les tantièmes vendus, et sur combien : la somme des lots, sur leur base
 * commune, à défaut celle de la copropriété. Des bases différentes ne
 * s'additionnent pas : `sur` reste alors vide et `bases` le dit.
 */
export function tantiemesDuBien(lignes: LigneLotCopro[], baseCopro?: number): { total?: number; sur?: number; bases: number } {
  const avec = lignes.filter((l) => l.tantiemes !== undefined);
  if (!avec.length) return { bases: 0 };
  const bases = new Set(avec.map((l) => l.sur ?? baseCopro).filter((x): x is number => x !== undefined));
  return {
    total: avec.reduce((s, l) => s + (l.tantiemes ?? 0), 0),
    sur: bases.size === 1 ? [...bases][0] : bases.size === 0 ? undefined : undefined,
    bases: bases.size,
  };
}

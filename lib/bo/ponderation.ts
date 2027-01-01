/**
 * La surface pondérée d'un local commercial (MAV, 11/12/26 : « une
 * pondération pour chaque niveau, pas pour chaque pièce », celle des baux
 * commerciaux).
 *
 * Aucun texte ne fixe de barème : experts et tribunaux suivent la Charte de
 * l'expertise en évaluation immobilière (boutiques de moins de 600 m²). Le
 * coefficient proposé ici en est tiré ; l'agent peut toujours le corriger, et
 * c'est le sien qui compte.
 *
 *   · rez-de-chaussée : 100 % (la surface pondérée n'est jamais inférieure à
 *     celle du rez-de-chaussée) ;
 *   · 1er sous-sol de vente ou de salle : 35 % s'il est relié au
 *     rez-de-chaussée par un escalier intérieur, 25 % sinon ; de réserves : 20 % ;
 *   · 2e sous-sol et au-delà : 10 % ;
 *   · 1er étage de vente relié : 50 %, sinon 30 % ; de réserves : 20 % (à
 *     confirmer avec MAV) ; 2e étage : 20 % ; 3e et au-delà : 10 %.
 *
 * Pur et testé (ponderation.test.mts).
 */

export const NIVEAUX = ["R-2", "R-1", "RDC", "R+1", "R+2", "R+3"] as const;
export type Niveau = (typeof NIVEAUX)[number];
export const LIBELLE_NIVEAU: Record<Niveau, string> = {
  "R-2": "2e sous-sol", "R-1": "Sous-sol", RDC: "Rez-de-chaussée", "R+1": "1er étage", "R+2": "2e étage", "R+3": "3e étage et au-delà",
};

/** À quoi sert le niveau : ouvert au public (vente, salle) ou réserves et annexes. */
export const USAGES = { vente: "Vente ou salle ouverte au public", reserve: "Réserves, annexes" } as const;
export type Usage = keyof typeof USAGES;

export type EntreePonderation = { niveau?: string; usage?: string; relie?: boolean };

/** Le coefficient que la Charte propose pour ce niveau, en %, et pourquoi. */
export function coefPropose(e: EntreePonderation): { coef: number; raison: string } | null {
  const n = e.niveau as Niveau | undefined;
  if (!n || !NIVEAUX.includes(n)) return null;
  const reserve = e.usage === "reserve";
  switch (n) {
    case "RDC": return { coef: 100, raison: "rez-de-chaussée" };
    case "R-1":
      if (reserve) return { coef: 20, raison: "sous-sol de réserves" };
      return e.relie ? { coef: 35, raison: "sous-sol ouvert au public, relié au rez-de-chaussée" } : { coef: 25, raison: "sous-sol ouvert au public, non relié" };
    case "R-2": return { coef: 10, raison: "2e sous-sol" };
    case "R+1":
      if (reserve) return { coef: 20, raison: "1er étage de réserves" };
      return e.relie ? { coef: 50, raison: "1er étage ouvert au public, relié" } : { coef: 30, raison: "1er étage ouvert au public, non relié" };
    case "R+2": return { coef: 20, raison: "2e étage" };
    case "R+3": return { coef: 10, raison: "3e étage et au-delà" };
  }
}

export type LotPondere = EntreePonderation & { surface?: number; ponderation?: number };

/**
 * Le coefficient retenu : celui de l'agent, à défaut celui de la Charte, à
 * défaut 100 % — une surface sans niveau compte pour ce qu'elle mesure (MAV,
 * 14/12 : la première ligne de la composition « devient une surface avec un
 * coef de 1 »).
 */
export function coefRetenu(l: LotPondere): number {
  if (typeof l.ponderation === "number" && l.ponderation >= 0 && l.ponderation <= 100) return l.ponderation;
  return coefPropose(l)?.coef ?? 100;
}

export function surfacePonderee(l: LotPondere): number | undefined {
  const c = coefRetenu(l);
  return typeof l.surface === "number" && l.surface > 0 ? Math.round(l.surface * c) / 100 : undefined;
}

const sousSol = (n?: string) => n === "R-1" || n === "R-2";

/**
 * Les totaux du local : surface réelle, pondérée, coefficient moyen, et la
 * répartition entre « rez-de-chaussée et étages » et « sous-sol » (MAV, 14/12).
 * `null` tant qu'aucune surface n'est saisie.
 */
export function totauxPonderation(lots: LotPondere[]) {
  const avec = lots.filter((l) => typeof l.surface === "number" && l.surface > 0);
  if (!avec.length) return null;
  const surface = avec.reduce((s, l) => s + (l.surface ?? 0), 0);
  const ponderees = avec.map(surfacePonderee);
  const complet = ponderees.every((p) => p !== undefined);
  const ponderee = complet ? Math.round(ponderees.reduce((s: number, p) => s + (p ?? 0), 0) * 10) / 10 : undefined;
  const bas = avec.filter((l) => sousSol(l.niveau)).reduce((s, l) => s + (l.surface ?? 0), 0);
  const haut = surface - bas;
  const repartition = [
    { libelle: avec.some((l) => l.niveau && l.niveau.startsWith("R+")) ? "Rez-de-chaussée et étages" : "Rez-de-chaussée", surface: haut },
    { libelle: "Sous-sol", surface: bas },
  ].filter((r) => r.surface > 0).map((r) => ({ ...r, pct: Math.round((r.surface / surface) * 100) }));
  const niveaux = [...new Set(avec.map((l) => l.niveau).filter((n): n is Niveau => !!n && NIVEAUX.includes(n as Niveau)))]
    .sort((a, b) => NIVEAUX.indexOf(b) - NIVEAUX.indexOf(a));
  return {
    surface: Math.round(surface * 100) / 100,
    ponderee,
    coefMoyen: ponderee !== undefined ? Math.round((ponderee / surface) * 100) : undefined,
    repartition,
    niveaux,
  };
}

/** « RDC et sous-sol », « RDC, R+1 et sous-sol » : les niveaux en clair. */
export function niveauxEnClair(niveaux: string[]): string {
  const court = (n: string) => (n === "RDC" ? "RDC" : n === "R-1" ? "sous-sol" : n === "R-2" ? "2e sous-sol" : n);
  const t = niveaux.map(court);
  return t.length <= 1 ? t.join("") : `${t.slice(0, -1).join(", ")} et ${t[t.length - 1]}`;
}

/* --------------------------------------------------------------------------
 * Les niveaux d'une ligne de l'état locatif (MAV, 14/12 : « il faut que je
 * mette quelque part la surface pondérée […] peut-être dans l'état locatif
 * quand je mets les différents étages »). Une ligne « Commerce » porte ses
 * niveaux (`niveaux` sur `bo_lot`) ; c'est la source de la surface pondérée
 * du dossier. Les lots de copropriété ne gardent que numéros et tantièmes.
 * ------------------------------------------------------------------------ */

export type NiveauLot = LotPondere & {
  utilisation?: string;
  /** Les lots de copropriété que couvre cette partie (« 12 », « 12, 13 ») ;
   *  vide quand la partie n'en est pas un (un sous-sol relié, par exemple). */
  lots_copro?: string;
  /** Les tantièmes de ce lot de copro, et sur combien (MAV, 15/12) : posés sur
   *  une seule des parties qui partagent un n°. */
  tantiemes?: number;
  tantiemes_sur?: number;
};

/**
 * L'usage d'une partie se lit dans sa désignation (MAV, 14/12 : la ligne
 * reste celle de l'état locatif, sans colonne de plus) : réserve, cave,
 * parking, stockage, local technique → « réserves, annexes » ; le reste est
 * ouvert au public.
 */
export function usageDe(designation?: string): Usage | undefined {
  const d = (designation ?? "").trim();
  if (!d) return undefined;
  return /r[ée]serve|cave|parking|box|stock|annexe|technique|cellier|grenier|vestiaire/i.test(d) ? "reserve" : "vente";
}

const nombreOuRien = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Lit `niveaux` tel que la base le rend, sans se fier à sa forme. */
export function niveauxDuLot(v: unknown): NiveauLot[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => ({
      niveau: typeof x.niveau === "string" ? x.niveau : undefined,
      usage: typeof x.usage === "string" ? x.usage : undefined,
      relie: x.relie === true ? true : undefined,
      surface: nombreOuRien(x.surface),
      ponderation: nombreOuRien(x.ponderation),
      utilisation: typeof x.utilisation === "string" && x.utilisation.trim() ? x.utilisation.trim() : undefined,
      lots_copro: typeof x.lots_copro === "string" && x.lots_copro.trim() ? x.lots_copro.trim() : undefined,
      tantiemes: nombreOuRien(x.tantiemes),
      tantiemes_sur: nombreOuRien(x.tantiemes_sur),
    }))
    .filter((x) => x.niveau || x.surface !== undefined || x.utilisation || x.lots_copro || x.tantiemes !== undefined);
}

/** Tous les niveaux saisis à l'état locatif, lignes Commerce comprises seulement. */
export function niveauxDesLots(lots: Record<string, unknown>[]): NiveauLot[] {
  return lots
    .filter((l) => String(l.Destination ?? "") === "Commerce")
    .flatMap((l) => niveauxDuLot(l.niveaux));
}

/* --------------------------------------------------------------------------
 * La composition d'un lot (MAV, 14/12 : « 1 lot c'est un bail et je rajoute
 * de quoi il est composé »). Une ligne de l'état locatif = un bail ; sous
 * elle, en cascade, ce qu'il loue : la salle, le sous-sol, une cave ou un
 * parking compris dans le même bail. Chaque partie a sa surface et son
 * coefficient ; le lot prend la somme des surfaces (« au sol », la surface
 * totale) et la somme pondérée (la case Carrez devient la pondérée). Deux
 * places de parking louées par un autre bail restent une autre ligne.
 * Même champ que les niveaux d'un commerce (`niveaux` sur `bo_lot`).
 * ------------------------------------------------------------------------ */

/** La première partie : la surface déjà saisie sur le lot, à 100 %. */
export function premierePartie(lot: { Destination?: string; Type_lot?: string; surface_sol?: number; surface_carrez?: number }): NiveauLot {
  const s = lot.surface_sol || lot.surface_carrez;
  return {
    utilisation: lot.Type_lot || lot.Destination || undefined,
    niveau: lot.Destination === "Commerce" ? "RDC" : undefined,
    usage: lot.Destination === "Commerce" ? "vente" : undefined,
    surface: s && s > 0 ? s : undefined,
    ponderation: 100,
  };
}

/** Ce que la composition donne au lot : surface totale (au sol) et pondérée (Carrez). */
export function surfacesDuLot(parties: NiveauLot[]): { totale: number; ponderee: number } | null {
  const avec = parties.filter((p) => typeof p.surface === "number" && p.surface > 0);
  if (!avec.length) return null;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    totale: r2(avec.reduce((s, p) => s + (p.surface ?? 0), 0)),
    ponderee: r2(avec.reduce((s, p) => s + (surfacePonderee(p) ?? 0), 0)),
  };
}

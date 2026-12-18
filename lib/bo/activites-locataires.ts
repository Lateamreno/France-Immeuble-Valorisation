// Le type de locataire d'un lot, pour les exclusions d'une recherche
// (MAV, 18/12 : « je veux pouvoir exclure les crèches et les restaurants pour
// un client »).
//
// Le BO n'a pas de case « activité du locataire » sur l'état locatif : il la
// lit dans le type du lot (« Restaurant », « Pizzeria », « Café »…) et dans
// son commentaire (« micro-crèche », « restauration rapide »). Pour un bien en
// copropriété vendu seul, l'activité et le code NAF du locataire (page Bail et
// locataire, préremplis du registre) s'y ajoutent.
//
// Pur, testé.

export const ACTIVITES_LOCATAIRE = [
  "Crèche",
  "Restaurant",
  "Café / bar",
  "Alimentation",
  "Coiffure / beauté",
  "Pharmacie / santé",
  "Banque / assurance",
  "Association",
] as const;
export type ActiviteLocataire = (typeof ACTIVITES_LOCATAIRE)[number];

type Regle = { mots: RegExp; naf?: RegExp };

const REGLES: Record<ActiviteLocataire, Regle> = {
  "Crèche": {
    mots: /(?:micro[- ]?)?cr[eèé]ches?\b|garderie|petite[- ]enfance|multi[- ]?accueil|jardin d'enfants/,
    naf: /^88\.91/,
  },
  Restaurant: {
    mots: /restau|pizz|kebab|brasserie|snack|fast[- ]?food|sandwich|traiteur|sushi|burger|cr[eê]perie|chicha|rotisserie|r[ôo]tisserie/,
    naf: /^56\.(?:10|21)/,
  },
  "Café / bar": {
    mots: /\bcaf[eé]s?(?![a-zà-ÿ])|\bbars?\b|\btabac\b|\bpmu\b|d[eé]bit de boissons?/,
    naf: /^56\.30/,
  },
  Alimentation: {
    mots: /[eé]picerie|supermarch|sup[eé]rette|boulang|p[aâ]tisserie|boucherie|charcuterie|fromagerie|poissonnerie|primeur|alimentation/,
    naf: /^(?:47\.[12]|10\.71)/,
  },
  "Coiffure / beauté": {
    mots: /coiff|esth[eé]ti|onglerie|\bnails?\b|manucure|barbier|institut de beaut|body minute/,
    naf: /^96\.02/,
  },
  "Pharmacie / santé": {
    mots: /pharmac|cabinet m[eé]dical|m[eé]decin|dentaire|kin[eé]|infirmi|laboratoire d'analyses|centre de sant[eé]|radiolog/,
    naf: /^(?:47\.73|86\.)/,
  },
  "Banque / assurance": {
    mots: /banque|bancaire|assuran|mutuelle/,
    naf: /^6[456]\./,
  },
  Association: {
    mots: /associati/,
    naf: /^94\./,
  },
};

/** Les lots qui ne disent rien d'un locataire professionnel. */
const HORS = ["logement", "cave", "parking", "annexe"];

const bas = (s: string) => s.toLowerCase();

/** Un mot précédé d'une négation (« pas de restaurant », « sans extraction
 *  ni restauration », « restaurant interdit ») ne classe pas le lot. */
function nie(texte: string, debut: number, fin: number): boolean {
  const avant = texte.slice(Math.max(0, debut - 24), debut);
  if (/\b(?:pas d[e']|sans|non|ni|aucune?|hors|interdit[es]*|ex-|ancien(?:ne)?)\s*(?:\S+\s+)?$/.test(avant)) return true;
  const apres = texte.slice(fin, fin + 16);
  return /^\S*\s+(?:interdit|exclu|impossible)/.test(apres);
}

function trouve(re: RegExp, texte: string): boolean {
  const g = new RegExp(re.source, "g");
  for (const m of texte.matchAll(g)) {
    if (!nie(texte, m.index ?? 0, (m.index ?? 0) + m[0].length)) return true;
  }
  return false;
}

/** Les activités d'un texte libre (type de lot, commentaire, activité). */
export function activitesDuTexte(...textes: unknown[]): ActiviteLocataire[] {
  const t = bas(textes.filter((x) => typeof x === "string" && x.trim()).join(" · "));
  if (!t) return [];
  return ACTIVITES_LOCATAIRE.filter((a) => trouve(REGLES[a].mots, t));
}

/** L'activité désignée par un code NAF (« 88.91A »). */
export function activiteDuNaf(naf: unknown): ActiviteLocataire | undefined {
  const n = typeof naf === "string" ? naf.trim() : "";
  if (!n) return undefined;
  return ACTIVITES_LOCATAIRE.find((a) => REGLES[a].naf?.test(n));
}

/**
 * Les activités d'un lot de l'état locatif. Un logement, une cave, un parking
 * ou une annexe n'en a pas : « au-dessus du restaurant » dans le commentaire
 * d'un T2 ne fait pas du T2 un restaurant.
 */
export function activitesDuLot(lot: { Destination?: unknown; Type_lot?: unknown; commentaire?: unknown }): ActiviteLocataire[] {
  const d = typeof lot.Destination === "string" ? bas(lot.Destination.trim()) : "";
  if (!d || HORS.includes(d)) return [];
  return activitesDuTexte(lot.Type_lot, lot.commentaire);
}

/** Les activités du locataire d'un bien en copropriété (page Bail et locataire). */
export function activitesDuLocataire(loc: unknown): ActiviteLocataire[] {
  if (!loc || typeof loc !== "object") return [];
  const l = loc as Record<string, unknown>;
  const out = new Set<ActiviteLocataire>(activitesDuTexte(l.activite));
  const n = activiteDuNaf(l.naf);
  if (n) out.add(n);
  return [...out];
}

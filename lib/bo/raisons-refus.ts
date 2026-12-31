// Les raisons d'un refus d'acquéreur (MAV, 30/12/26 : « des boutons dont un
// "Autre", et qu'on puisse mettre du texte sur chaque, facultatif, ou un texte
// pré-rempli »). Huit raisons en deux familles, plus « Autre » :
//   · le bien — elles disent ce qui bloque, et nourrissent la phrase du
//     rapport « Ce que ça dit du prix » ;
//   · l'acquéreur — elles ne disent rien du bien.
// Le classement d'un texte libre se fait par mots-clés, sans IA (MAV, 31/12 :
// « est-ce que ça bouffe du token ? »). C'est la méthode qui a rangé les
// 7 715 motifs du fichier.
//
// Pur, testé (raisons-refus.test.mts) : rien ne se lit ni ne s'écrit ici.

export type CleRaison = "prix" | "emp" | "loc" | "etat" | "imm" | "hors" | "plus" | "sans" | "autre";
export type Famille = "bien" | "acquereur" | "autre";

export type Raison = {
  cle: CleRaison;
  libelle: string;
  famille: Famille;
  /** Les textes qu'un clic met dans la précision. */
  textes: string[];
};

export const RAISONS: Raison[] = [
  { cle: "prix", libelle: "Prix / rendement", famille: "bien", textes: ["Trop cher", "Rendement insuffisant", "Cherche une marge de marchand"] },
  { cle: "emp", libelle: "Emplacement", famille: "bien", textes: ["Ville / secteur qui ne l'intéresse pas", "Trop loin de Paris", "Rue / environnement"] },
  /* Les quatre derniers textes valent pour des murs (demande du site, 30/12 :
     motifs « locataire » et « bail » distincts). */
  { cle: "loc", libelle: "Locatif / composition", famille: "bien", textes: ["Trop de commerce", "Pas assez d'habitation", "Trop de petites surfaces", "Loué nu (fait du meublé)", "Pas assez occupé", "Bail trop court", "Loyer au-dessus du marché", "Locataire fragile"] },
  { cle: "etat", libelle: "État / travaux", famille: "bien", textes: ["Trop de travaux", "Pas assez de travaux (veut rénover)"] },
  { cle: "imm", libelle: "Immeuble / produit", famille: "bien", textes: ["Trop petit", "Trop grand", "Copropriété", "Pas de potentiel (surélévation…)"] },
  { cle: "hors", libelle: "Hors de sa recherche", famille: "acquereur", textes: ["Ne fait pas d'habitation", "Budget", "Zone"] },
  { cle: "plus", libelle: "N'achète plus", famille: "acquereur", textes: ["En pause", "Plus de fonds", "Déjà sur un dossier"] },
  { cle: "sans", libelle: "Sans justification", famille: "acquereur", textes: [] },
  { cle: "autre", libelle: "Autre", famille: "autre", textes: [] },
];

const PAR_CLE = new Map(RAISONS.map((r) => [r.cle, r]));
export const raison = (cle: string): Raison | undefined => PAR_CLE.get(cle as CleRaison);

/** Ce qui est gardé sur la proposition (`refus_raisons`). */
export type RaisonSaisie = {
  cle: CleRaison;
  /** La précision, facultative : un texte prérempli ou ses mots. */
  texte?: string;
  /** Classée par le BO d'après un texte (historique, SMS) ; pas encore confirmée. */
  auto?: boolean;
};

const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Lit `refus_raisons` d'une proposition : une liste propre, sans doublon de clé. */
export function lireRaisons(v: unknown): RaisonSaisie[] {
  if (!Array.isArray(v)) return [];
  const vu = new Set<string>();
  const out: RaisonSaisie[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const cle = S(o.cle);
    if (!cle || !PAR_CLE.has(cle as CleRaison) || vu.has(cle)) continue;
    vu.add(cle);
    out.push({ cle: cle as CleRaison, ...(S(o.texte) ? { texte: S(o.texte) } : {}), ...(o.auto === true ? { auto: true } : {}) });
  }
  return out;
}

/** Le motif écrit, lisible partout où `motif_refus` est affiché : « Prix / rendement : Trop cher · Emplacement ». */
export function resumeRaisons(rs: RaisonSaisie[]): string {
  return rs.map((r) => {
    const l = raison(r.cle)?.libelle ?? r.cle;
    if (r.cle === "autre") return r.texte ?? "Autre";
    return r.texte ? `${l} : ${r.texte}` : l;
  }).join(" · ");
}

/** La raison principale qui parle du bien (la première cochée), sinon aucune. */
export const raisonBien = (rs: RaisonSaisie[]) => rs.find((r) => raison(r.cle)?.famille === "bien");

/* ---------------------------------------------------- Classer un texte libre */

/* L'ordre compte : « plus en recherche » avant le prix (« cher » est dans
   « recherche » — d'où les bornes de mot), le prix avant le locatif. Les mêmes
   règles que le tri des 7 715 motifs du 30/12. */
const REGLES: [CleRaison, RegExp][] = [
  ["plus", /(plus en recherche|ne recherche plus|plus de recherche|fin de recherche|n.ach[eè]te plus|en attente|\bpause\b|d[ée]sabonn|retirer de|plus de fonds|pas les fonds|plus investir|hausse des taux|\bacquis\b|d[ée]j[aà] sur un dossier|momentan|chang[ée] de projet|plus [àa] la recherche|ne fais plus|l[eè]vent le pied|arr[eê]t[ée] (les|toutes leurs) (recherches|acquisitions))/i],
  ["prix", /(\brenta|rendement|\bcher\b|\bprix\b|\b\d{1,2}(?:[.,]\d)? ?% ?(?:net|brut|mini|minimum|aem)|survaloris|trop haut|\bmarge\b|marchand)/i],
  ["etat", /(travaux|\b[ée]tat\b|r[ée]nov|v[ée]tust|structure|toiture|fa[çc]ade|humidit|\bdpe\b|passoire|sinistre|fissur)/i],
  ["loc", /(commerce|commercial|petites? surfaces?|studios?\b|\boccup|vacant|\blibre\b|locataire|\bbail\b|\bbaux\b|\bloyers?\b|mixte|bureaux?\b|colocation|meubl|\bnu\b)/i],
  ["emp", /(emplacement|localisation|localit|quartier|\bville\b|secteur|trop loin|[ée]loign|\bzone\b|environnement|banlieue|province|commune|plus proche|(nord|sud|est|ouest) de paris)/i],
  ["imm", /(trop petit|trop grand|\btaille\b|copro|construire|sur[ée]l[ée]vation|extension|terrain|typologie|organisation de l.actif)/i],
  ["hors", /(\bhors\b|budget|k€|m€|minimum|ne regarde pas|ne correspond|\bcible\b|type de bien|scope|recherche (modifi|[àa]|en|que|uniquement)|\bidf\b|habitation|r[ée]sidentiel)/i],
  ["sans", /(pas int[ée]ress|pas d.int[ée]r|^nc$|^aucun|justification|ne l.int[ée]resse|r[ée]pond pas|bouton rcs|sms de repli|^non\b|pas pour (moi|nous|lui))/i],
];

/** Le motif écrit est-il une fermeture administrative (offre acceptée ailleurs, doublon, nouvelle version) ? */
export const motifAdministratifRefus = (t: string) =>
  /(annul[ée]e automatiquement|refus[ée]e automatiquement|doublon|ancien dossier|mise [àa] jour du dossier|ancienne commercialisation|ancien backoffice|renvoy|nouvel envoi|v2\))/i.test(t);

/**
 * La raison qu'un texte suggère, pour le proposer à l'agent ou classer
 * l'historique. Un « pas d'habitation » est un critère de l'acquéreur : il va
 * en « Hors de sa recherche », pas en « Locatif ».
 */
export function raisonDuTexte(texte: string | undefined): CleRaison | undefined {
  const t = S(texte)?.toLowerCase();
  if (!t || motifAdministratifRefus(t)) return undefined;
  if (/(pas d.habitation|ne fait pas d.habitation|font pas d.habitation|pas de r[ée]sidentiel|ne veut plus d.habitation)/i.test(t)) return "hors";
  for (const [cle, re] of REGLES) if (re.test(t)) return cle;
  return "autre";
}

/** Le refus d'un texte libre, classé d'office (historique, SMS « non »). */
export function classerTexte(texte: string | undefined): RaisonSaisie[] {
  const cle = raisonDuTexte(texte);
  if (!cle) return [];
  return [{ cle, texte: S(texte)?.slice(0, 200), auto: true }];
}

/* -------------------------------------------- Le montant d'une réponse écrite */

/**
 * Le prix qu'un acquéreur donne en réponse à « à combien vous
 * positionneriez-vous ? » : « 850 000 », « 850 000 € », « 850k », « 850 k€ »,
 * « 0,85 M€ », « 1,2 million ». Entre 30 000 € et 200 M€ ; ni un pourcentage, ni
 * une année, ni un téléphone. Le premier montant plausible l'emporte.
 */
export function montantCite(texte: string | undefined): number | undefined {
  const t = S(texte);
  if (!t) return undefined;
  const sans = t.replace(/(\+33|0)[1-9](?:[ .-]?\d{2}){4}/g, " ");
  const re = /(\d{1,3}(?:[  .]\d{3})+|\d+(?:[.,]\d+)?)\s*(m€|millions?|mio|m\b|k€|k\b|ke\b|000\s*€|€|euros?)?/gi;
  for (const m of sans.matchAll(re)) {
    const brut = m[1];
    const unite = (m[2] ?? "").toLowerCase().replace(/\s/g, "");
    const apres = sans.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 2);
    if (/^\s?%/.test(apres)) continue;
    const groupe = /[  .]\d{3}/.test(brut) && !/[.,]\d{1,2}$/.test(brut);
    let n = groupe ? Number(brut.replace(/[  .]/g, "")) : Number(brut.replace(",", "."));
    if (!Number.isFinite(n)) continue;
    if (/^(m€|millions?|mio|m)$/.test(unite)) n *= 1_000_000;
    else if (/^(k€|k|ke)$/.test(unite)) n *= 1000;
    else if (/^000€$/.test(unite)) n *= 1000;
    else if (!unite && !groupe) continue;
    if (n >= 1900 && n <= 2100 && !unite) continue;
    if (n >= 30_000 && n <= 200_000_000) return Math.round(n);
  }
  return undefined;
}

/* ------------------------------------------- L'e-mail « à combien ? » */

export function objetPrix(ville: string | undefined): string {
  return `${ville ? `${ville} — ` : ""}votre avis sur le prix`;
}

/** « Bonjour Monsieur D., Merci pour votre retour… à quel prix vous positionneriez-vous ? » */
export function messagePrix(politesse: string, bien: string | undefined, signature: string[]): string {
  const sur = bien ? ` sur l'immeuble de ${bien}` : "";
  return [
    `${politesse || "Bonjour"},`,
    "",
    `Merci pour votre retour${sur}. Vous le trouvez trop cher : à quel prix vous positionneriez-vous ? Une indication, même approximative, nous aide à faire le point avec le propriétaire.`,
    "",
    ...signature,
  ].join("\n");
}

/** La ligne que l'e-mail automatique « pas intéressé » ajoute (MAV, 31/12 : « oui, une ligne »). */
export const LIGNE_RAISON_NON =
  "Si vous avez une seconde : qu'est-ce qui vous a arrêté — le prix, l'emplacement, l'état locatif, les travaux ? Un mot suffit.";

/* -------------------------------------------- Les motifs du site (murs) */

export type MotifSite = "prix" | "rendement" | "emplacement" | "locataire" | "bail" | "travaux" | "taille";

/**
 * Le motif principal d'un refus de murs, dans les mots du site France
 * Immeuble (demande du 30/12) : la première raison qui parle du bien,
 * précisée par son texte. Un refus sans raison du bien ne compte pas.
 */
export function motifSite(rs: RaisonSaisie[]): MotifSite | undefined {
  const r = raisonBien(rs);
  if (!r) return undefined;
  const t = (r.texte ?? "").toLowerCase();
  switch (r.cle) {
    case "prix": return /(renta|rendement|\d ?%)/.test(t) ? "rendement" : "prix";
    case "emp": return "emplacement";
    case "etat": return "travaux";
    case "loc": return /(\bbail\b|\bbaux\b|loyer|dur[ée]e|ferme|pr[ée]caire)/.test(t) ? "bail" : "locataire";
    case "imm": return /(petit|grand|taille|surface|montant)/.test(t) ? "taille" : undefined;
    default: return undefined;
  }
}

/* -------------------------------------------- Le décompte d'un bien */

export type Decompte = {
  /** Refus avec au moins une raison, hors fermetures administratives. */
  total: number;
  bien: number;
  parCle: Partial<Record<CleRaison, number>>;
};

/** Combien de refus par raison (une proposition compte une fois par raison cochée). */
export function decompter(propositions: { raisons: RaisonSaisie[] }[]): Decompte {
  const d: Decompte = { total: 0, bien: 0, parCle: {} };
  for (const p of propositions) {
    if (!p.raisons.length) continue;
    d.total++;
    if (raisonBien(p.raisons)) d.bien++;
    for (const r of p.raisons) d.parCle[r.cle] = (d.parCle[r.cle] ?? 0) + 1;
  }
  return d;
}

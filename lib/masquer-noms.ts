// Cacher le nom de l'enseigne (et du locataire) dans ce qui part en public.
//
// MAV, 17/12 : « On peut cacher le nom de l'enseigne dans les annonces
// SeLoger, Leboncoin et Plein Bail. Même sur notre site internet. » Le §8.3
// le disait déjà pour les noms de locataires ; le descriptif écrit à la main
// (« occupés par un restaurant (l'Osteria) ») le faisait passer quand même.
//
// Une seule fonction, pure : on lui donne le texte et les noms à cacher
// (enseigne, société, locataires, noms ajoutés à la main sur la fiche). Un nom
// seul entre parenthèses ou guillemets disparaît avec eux ; ailleurs, il
// devient « l'enseigne en place ». Majuscules, accents, apostrophes et article
// (« l' », « le », « la », « les ») ne comptent pas.

const ARTICLE = String.raw`(?:(?:l['’]\s?|le\s+|la\s+|les\s+))?`;
const LETTRE = String.raw`[\p{L}\p{N}]`;

const VARIANTES: Record<string, string> = {
  a: "aàâä", e: "eéèêë", i: "iîï", o: "oôö", u: "uùûü", c: "cç", y: "yÿ",
};

const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Le nom tel qu'on le cherche : sans article de tête, au moins trois signes. */
export function nomCherche(nom: string): string | null {
  const n = nom.trim().replace(/^(l['’]\s?|le\s+|la\s+|les\s+)/i, "").trim();
  return sansAccent(n).replace(/[^\p{L}\p{N}]/gu, "").length >= 3 ? n : null;
}

function motif(nom: string): string {
  return [...sansAccent(nom).toLowerCase()].map((ch) => {
    if (/\s/.test(ch)) return String.raw`\s+`;
    if (ch === "'" || ch === "’") return "['’]";
    if (ch === "-") return String.raw`[-\s]?`;
    const v = VARIANTES[ch];
    if (v) return `[${v}${v.toUpperCase()}]`;
    return ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("");
}

export function masquerNoms(texte: string, noms: (string | null | undefined)[]): string {
  if (!texte) return texte;
  const liste = [...new Set(noms.map((n) => (n ? nomCherche(n) : null)).filter((n): n is string => !!n))]
    .sort((a, b) => b.length - a.length);
  let t = texte;
  for (const nom of liste) {
    const m = motif(nom);
    /* Seul dans ses parenthèses ou ses guillemets : on ôte le tout. */
    t = t.replace(new RegExp(String.raw`\s*[(«"“]\s*${ARTICLE}${m}\s*[)»"”]`, "giu"), "");
    /* Ailleurs : un mot neutre à sa place. */
    t = t.replace(new RegExp(String.raw`(?<!${LETTRE})${ARTICLE}${m}(?!${LETTRE})`, "giu"), "l'enseigne en place");
  }
  /* Rien d'autre ne bouge : la ponctuation et les espaces du texte restent
     ceux de l'agent (« Loyer : 345 000 € » garde son espace). */
  return t;
}

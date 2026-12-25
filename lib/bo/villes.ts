/**
 * Une ville de recherche, nommée sans ambiguïté (MAV, 13/11) : « quand
 * j'ajoute la ville de Saint-Denis, c'est cette ville et pas une autre. Si j'ai
 * choisi Saint-Denis 974, c'est Saint-Denis 974. »
 *
 * La recherche garde une liste de textes (`villes`, format hérité de Bubble).
 * Une ville choisie dans les prédictions s'y écrit avec son département :
 * « Saint-Denis (93) ». C'est lisible tel quel partout où la liste s'affiche
 * (carte de recherche, compte du site, mailing), et le matching sait la lire :
 * même nom ET même département.
 *
 * Les villes saisies avant, sans département, gardent la règle d'avant
 * (« Saint-Denis » vaut pour toutes les Saint-Denis) : on ne devine pas après
 * coup laquelle l'agent voulait.
 */

const MOTIF = /^(.+?)\s*\((\d{2,3}|2[AB])\)$/i;

/** « Saint-Denis » + « 93 » → « Saint-Denis (93) ». */
export const etiquetteVille = (nom: string, departement: string) => `${nom.trim()} (${departement.trim().toUpperCase()})`;

/** « Saint-Denis (93) » → { nom: « Saint-Denis », departement: « 93 » } ; sans département, departement absent. */
export function lireVille(v: string): { nom: string; departement?: string } {
  const m = MOTIF.exec(v.trim());
  return m ? { nom: m[1].trim(), departement: m[2].toUpperCase() } : { nom: v.trim() };
}

/** Comparaison à plat : accents, traits d'union, apostrophes et casse ne comptent pas. */
export const aPlatVille = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[’'`-]/g, " ").replace(/\s+/g, " ").trim();

/* -------------------------------------------------------- Arrondissements
 *
 * Retour #636 (MAV, 25/11) : « dans la création de ma recherche je n'ai pas
 * les arrondissements de Paris en prédiction ». Les fiches disent « Paris » et
 * leur arrondissement se lit dans le code postal (75018) : une recherche peut
 * donc viser « Paris 18e (75) », et le matching la compare au code postal.
 * Lyon et Marseille suivent la même règle.
 */
const VILLES_A_ARRONDISSEMENTS: Record<string, { nom: string; departement: string; nombre: number }> = {
  paris: { nom: "Paris", departement: "75", nombre: 20 },
  lyon: { nom: "Lyon", departement: "69", nombre: 9 },
  marseille: { nom: "Marseille", departement: "13", nombre: 16 },
};

/** « Paris 18e », « Paris 18 », « Paris 1er », « Paris 18e Arrondissement » → { ville: « paris », numero: 18 }. */
export function arrondissementDe(nom: string): { ville: string; numero: number } | undefined {
  const m = /^(paris|lyon|marseille) (\d{1,2}) ?(?:er|e|eme)?(?: arrondissement)?$/.exec(aPlatVille(nom));
  if (!m) return undefined;
  const numero = Number(m[2]);
  return numero >= 1 && numero <= VILLES_A_ARRONDISSEMENTS[m[1]].nombre ? { ville: m[1], numero } : undefined;
}

/** L'arrondissement que dit un code postal : 75018 → 18, 75116 → 16, 69003 → 3, 13008 → 8. */
export function arrondissementDuCodePostal(ville: string, codePostal: string | undefined): number | undefined {
  const cp = (codePostal ?? "").trim();
  const v = VILLES_A_ARRONDISSEMENTS[aPlatVille(ville)];
  if (!v || !/^\d{5}$/.test(cp)) return undefined;
  if (v.departement === "75" && /^75(0|1)\d\d$/.test(cp)) { const n = Number(cp.slice(3)); return n >= 1 && n <= 20 ? n : undefined; }
  if (v.departement === "69" && /^6900\d$/.test(cp)) { const n = Number(cp.slice(4)); return n >= 1 && n <= 9 ? n : undefined; }
  if (v.departement === "13" && /^130\d\d$/.test(cp)) { const n = Number(cp.slice(3)); return n >= 1 && n <= 16 ? n : undefined; }
  return undefined;
}

const rang = (n: number) => (n === 1 ? "1er" : `${n}e`);

/**
 * Les arrondissements à proposer pour une saisie : « paris » les donne tous,
 * « paris 1 » le 1er et les 10e à 19e, « 75018 » le 18e. Rien pour une autre ville.
 */
export function arrondissementsPredits(saisie: string): { nom: string; departement: string }[] {
  const q = aPlatVille(saisie);
  if (/^\d{5}$/.test(q)) {
    for (const v of Object.values(VILLES_A_ARRONDISSEMENTS)) {
      const n = arrondissementDuCodePostal(v.nom, q);
      if (n) return [{ nom: `${v.nom} ${rang(n)}`, departement: v.departement }];
    }
    return [];
  }
  const m = /^(paris|lyon|marseille)(?: (\d{0,2}))? ?(?:e|er|em|eme)?$/.exec(q);
  if (!m) return [];
  const v = VILLES_A_ARRONDISSEMENTS[m[1]];
  const debut = m[2] ?? "";
  return Array.from({ length: v.nombre }, (_, i) => i + 1)
    .filter((n) => String(n).startsWith(debut))
    .map((n) => ({ nom: `${v.nom} ${rang(n)}`, departement: v.departement }));
}

/**
 * La ville de la recherche désigne-t-elle la ville de l'immeuble ?
 * - avec département : même nom (à plat) et même département ;
 * - un arrondissement (« Paris 18e ») : la même ville, et l'arrondissement du
 *   code postal de l'immeuble — sans code postal, on n'écarte pas ;
 * - sans département (saisie ancienne) : la règle d'avant, nom égal ou contenu.
 */
export function memeVille(entree: string, villeBien: string | undefined, dptBien: string | undefined, cpBien?: string): boolean {
  const bien = aPlatVille(villeBien ?? "");
  if (!bien) return false;
  const { nom, departement } = lireVille(entree);
  const v = aPlatVille(nom);
  if (!v) return false;
  const arr = arrondissementDe(nom);
  if (arr) {
    /* La fiche peut dire « Paris » ou « Paris 18e » : dans les deux cas, c'est la ville qui compte d'abord. */
    const duBien = arrondissementDe(villeBien ?? "");
    if ((duBien?.ville ?? bien) !== arr.ville) return false;
    const n = duBien?.numero ?? arrondissementDuCodePostal(arr.ville, cpBien);
    return n === undefined || n === arr.numero;
  }
  if (departement) {
    const d = (dptBien ?? "").replace(/^0/, "").toUpperCase();
    /* « Paris (75) » vaut pour une fiche « Paris 18e » comme pour « Paris ». */
    const base = arrondissementDe(villeBien ?? "")?.ville ?? bien;
    return (v === bien || v === base) && !!d && departement.replace(/^0/, "") === d;
  }
  return v === bien || v.includes(bien) || bien.includes(v);
}

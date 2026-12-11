/**
 * Les lots déclarés au formulaire Vendre / Estimer du site (MAV, 02/12 :
 * « quand le client rentre le nombre de lots dans le site, j'aimerais que
 * l'immeuble soit prérempli avec le bon nombre de lots et la bonne
 * occupation »).
 *
 * Le formulaire ne donne que des nombres par usage (`lotsHabitation`,
 * `lotsCommerces`, `lotsBureaux`, `lotsActivite`) et une occupation d'ensemble
 * (« Entièrement loué », « Partiellement loué », « Libre »). On en tire des
 * lignes d'état locatif PROVISOIRES : l'état locatif détaillé que le vendeur
 * envoie ensuite (`etat: "dossier"`) les remplace, tant qu'un agent n'y a pas
 * touché.
 *
 * Rien n'est inventé : ni surface, ni loyer, ni type de bail précis. Un
 * immeuble « partiellement loué » ne dit pas quels lots le sont : ses lignes
 * restent « n.c. », et l'occupation reste inconnue plutôt que fausse.
 *
 * Pur, testé (lots-formulaire.test.mts).
 */

export type Occupation = "entier" | "partiel" | "libre" | "inconnue";

export type LotProvisoire = {
  numero: number;
  ordre: number;
  Destination: "Logement" | "Commerce" | "Bureau" | "Logistique";
  Type_lot?: string;
  Type_bail: string;
  commentaire: string;
};

/** Au-delà, ce n'est plus une déclaration plausible : on n'en crée aucun. */
export const MAX_LOTS_FORMULAIRE = 200;

const USAGES: [cle: string, dest: LotProvisoire["Destination"], typeLot: string | undefined][] = [
  ["lotsHabitation", "Logement", undefined],
  ["lotsCommerces", "Commerce", "Local commercial"],
  ["lotsBureaux", "Bureau", "Bureaux"],
  ["lotsActivite", "Logistique", "Local d'activites"],
];

const entier = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".").trim()) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/** « Entièrement loué », « Partiellement loué », « Libre » — et leurs variantes. */
export function occupationDeclaree(v: unknown): Occupation {
  const t = typeof v === "string" ? v.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase() : "";
  if (!t) return "inconnue";
  if (t.startsWith("entier") || t.startsWith("totalement") || t === "loue" || t === "occupe") return "entier";
  if (t.startsWith("partiel")) return "partiel";
  if (t.startsWith("libre") || t.startsWith("vide") || t.startsWith("vacant")) return "libre";
  return "inconnue";
}

const MOTS: Record<Occupation, string> = {
  entier: "entièrement loué — bail et loyer à préciser",
  partiel: "partiellement loué — occupation de ce lot à préciser",
  libre: "libre",
  inconnue: "occupation non précisée",
};

/**
 * Les lignes provisoires et ce qu'elles disent de l'immeuble. `occupation`
 * (en %) n'est rendue que quand elle est connue : 100 entièrement loué, 0
 * libre ; rien sinon.
 */
export function lotsDuFormulaire(b: Record<string, unknown>): {
  lots: LotProvisoire[];
  total: number;
  occupes: number;
  occupation?: number;
  empreinte: string;
} {
  const occ = occupationDeclaree(b.occupation);
  const nombres = USAGES.map(([cle]) => entier(b[cle]));
  const total = nombres.reduce((s, n) => s + n, 0);
  const empreinte = `${nombres.join("-")}:${occ}`;
  if (!total || total > MAX_LOTS_FORMULAIRE) return { lots: [], total, occupes: 0, empreinte };

  const lots: LotProvisoire[] = [];
  USAGES.forEach(([, Destination, Type_lot], i) => {
    for (let k = 0; k < nombres[i]; k++) {
      const rang = lots.length + 1;
      const Type_bail = occ === "entier" ? (Destination === "Logement" ? "Nu" : "3/6/9")
        : occ === "libre" ? "Vide"
        : "n.c.";
      lots.push({
        numero: rang, ordre: rang, Destination,
        ...(Type_lot ? { Type_lot } : {}),
        Type_bail,
        commentaire: `Déclaré par le vendeur sur le site (formulaire : ${MOTS[occ]})`,
      });
    }
  });
  const occupes = occ === "entier" ? total : 0;
  const occupation = occ === "entier" ? 100 : occ === "libre" ? 0 : undefined;
  return { lots, total, occupes, ...(occupation === undefined ? {} : { occupation }), empreinte };
}

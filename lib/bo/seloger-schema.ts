/**
 * Vérifier une annonce contre le schéma publié par SeLoger.
 *
 * Pur : le schéma est passé en argument (le serveur l'importe, le test le
 * lit sur le disque).
 *
 * Une particularité de leur fichier impose `fusionnerAllOf`. SeLoger compose
 * ses objets par `allOf` entre des morceaux qui déclarent CHACUN
 * `additionalProperties: false` — par exemple un prix = `PriceCommon`
 * (`amount`…) + `{ priceTimeUnit }`. Lu à la lettre par un validateur JSON
 * Schema, plus rien ne passe : chaque morceau refuse les champs de l'autre.
 * La lecture voulue, celle des générateurs de code et forcément celle de leur
 * serveur, est la réunion des champs ; c'est elle qu'on reconstruit ici. Le
 * schéma reste fermé : un champ mal orthographié est toujours refusé.
 */
import Ajv from "ajv";
import addFormats from "ajv-formats";

type Schema = Record<string, unknown>;
const objet = (v: unknown): v is Schema => !!v && typeof v === "object" && !Array.isArray(v);

export function fusionnerAllOf(schemas: Record<string, Schema>): Record<string, Schema> {
  const resoudre = (noeud: unknown, pile: string[]): unknown => {
    if (Array.isArray(noeud)) return noeud.map((n) => resoudre(n, pile));
    if (!objet(noeud)) return noeud;
    if (typeof noeud.$ref === "string") {
      const nom = noeud.$ref.replace("#/components/schemas/", "");
      /* Une référence à soi-même : on la laisse ouverte plutôt que de boucler. */
      if (pile.includes(nom) || !schemas[nom]) return {};
      return resoudre(schemas[nom], [...pile, nom]);
    }
    const sortie: Schema = {};
    for (const [k, v] of Object.entries(noeud)) {
      if (k === "allOf") continue;
      if (k === "properties" && objet(v))
        sortie.properties = Object.fromEntries(Object.entries(v).map(([p, s]) => [p, resoudre(s, pile)]));
      else if (k === "required" || k === "enum") sortie[k] = v;
      else sortie[k] = resoudre(v, pile);
    }
    if (Array.isArray(noeud.allOf)) {
      for (const membre of noeud.allOf) {
        const m = resoudre(membre, pile);
        if (!objet(m)) continue;
        for (const [k, v] of Object.entries(m)) {
          if (k === "properties" && objet(v)) sortie.properties = { ...v, ...(objet(sortie.properties) ? sortie.properties : {}) };
          else if (k === "required" && Array.isArray(v))
            sortie.required = [...new Set([...(Array.isArray(sortie.required) ? sortie.required : []), ...v])];
          else if (k === "additionalProperties") sortie.additionalProperties = sortie.additionalProperties === false ? false : v;
          else if (!(k in sortie)) sortie[k] = v;
        }
      }
    }
    return sortie;
  };
  return Object.fromEntries(Object.entries(schemas).map(([nom, s]) => [nom, resoudre(s, [nom]) as Schema]));
}

export type Verification = { conforme: boolean; erreurs: string[] };

const MESSAGE: Record<string, (p: Record<string, unknown>) => string> = {
  additionalProperties: (p) => `champ inconnu du portail : « ${String(p.additionalProperty)} »`,
  required: (p) => `champ obligatoire absent : « ${String(p.missingProperty)} »`,
  enum: (p) => `valeur hors de la liste admise (${(p.allowedValues as unknown[]).slice(0, 8).join(", ")}…)`,
  maxLength: (p) => `texte trop long (${String(p.limit)} caractères au plus)`,
  minLength: (p) => `texte trop court (${String(p.limit)} caractères au moins)`,
  type: (p) => `mauvais type (attendu : ${String(p.type)})`,
  minimum: (p) => `valeur trop petite (minimum ${String(p.limit)})`,
  maximum: (p) => `valeur trop grande (maximum ${String(p.limit)})`,
  maxItems: (p) => `trop d'éléments (${String(p.limit)} au plus)`,
  minItems: (p) => `pas assez d'éléments (${String(p.limit)} au moins)`,
  format: (p) => `format attendu : ${String(p.format)}`,
};

/** Un vérificateur prêt à servir ; la compilation du schéma ne se fait qu'une fois. */
export function verificateur(schemas: Record<string, Schema>, racine = "AvivClassified"): (corps: unknown) => Verification {
  const ajv = new Ajv({ strict: false, allErrors: true });
  addFormats(ajv);
  ajv.addFormat("url", true);
  ajv.addFormat("float", true);
  const fusion = fusionnerAllOf(schemas);
  const valider = ajv.compile(fusion[racine]);
  return (corps) => {
    const conforme = valider(corps) as boolean;
    const erreurs = (valider.errors ?? []).map((e) => {
      const ou = e.instancePath.replace(/^\//, "").replace(/\//g, ".") || "annonce";
      const quoi = MESSAGE[e.keyword]?.(e.params as Record<string, unknown>) ?? e.message ?? e.keyword;
      return `${ou} : ${quoi}`;
    });
    return { conforme, erreurs: [...new Set(erreurs)] };
  };
}

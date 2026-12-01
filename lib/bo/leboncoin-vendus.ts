/**
 * Un bien vendu, au format de Leboncoin — « import-ads-real-estate API » v1.
 *
 * Leboncoin affiche les biens qu'une agence a vendus (c'est sa vitrine de
 * références). Ce module ne fait que CALCULER (pur, testé) ; le test le fait
 * valider par le schéma remis par Leboncoin
 * (`lib/bo/leboncoin-vendus.schemas.json`).
 *
 * Trois choses à savoir avant de s'en servir :
 *  - Leboncoin ne connaît que QUATRE types de biens vendus : maison,
 *    appartement, terrain, bureau. Aucun ne désigne un immeuble. Rien n'est
 *    deviné : sans réponse de Leboncoin (`typeImmeuble`), un immeuble entier
 *    ne se déclare pas ;
 *  - une adresse est exigée. Seule la RUE part, jamais le numéro ;
 *  - le prix de vente est exigé, mais son affichage est un choix
 *    (`is_price_displayed`), décoché au départ : c'est le prix réel d'une
 *    vente, il regarde le vendeur et l'acquéreur.
 */
import type { ChargeUtile } from "../diffusion";
import { chiffresAnnonce } from "./portails";
import { referenceLeboncoin } from "./leboncoin";

export type TypeVendu = "house" | "apartment" | "land" | "office";

const N = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const S = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const ANNEXES = new Set(["cave", "parking", "parking_ext", "parking_ss", "box", "box_ss"]);
const PIECES: Record<string, number> = { habitation_t1: 1, habitation_t2: 2, habitation_t3: 3, habitation_t4: 4, habitation_t5plus: 5 };

export type VenteDeclaree = {
  /** Le prix de vente réel, honoraires inclus. */
  prix: number;
  /** La date de l'acte (ISO). Leboncoin n'en garde que le mois. */
  date?: string;
  /** Afficher le prix au public. Décoché au départ. */
  prixAffiche?: boolean;
  /** Un texte court, facultatif. Jamais de nom : ni vendeur, ni acquéreur, ni locataire. */
  description?: string;
};

export type OptionsVendu = {
  enCopropriete?: boolean;
  /** Adresses publiques des photos, sans étiquette de rendement. */
  photos: string[];
  /** La rue, sans le numéro. */
  rue?: string;
  userId?: string;
  /** Le type que Leboncoin nous aura dit d'employer pour un immeuble entier. */
  typeImmeuble?: TypeVendu;
};

/** Le type du bien vendu dans le vocabulaire de Leboncoin, ou ce qui empêche de le dire. */
export function typeVendu(c: ChargeUtile, enCopropriete: boolean, typeImmeuble?: TypeVendu): { type?: TypeVendu; remarque?: string; manque?: string } {
  if (!enCopropriete) {
    if (typeImmeuble) return { type: typeImmeuble, remarque: `Immeuble déclaré comme « ${typeImmeuble} » : Leboncoin n'a pas de type « immeuble » pour un bien vendu.` };
    return { manque: "Leboncoin ne connaît que quatre types de biens vendus (maison, appartement, terrain, bureau) : aucun ne désigne un immeuble. À faire trancher par Leboncoin." };
  }
  const t = (c.lots.find((l) => !ANNEXES.has(l.type_lot)) ?? c.lots[0])?.type_lot ?? "";
  if (t === "habitation_maison") return { type: "house" };
  if (t.startsWith("habitation_")) return { type: "apartment" };
  if (t === "bureau") return { type: "office" };
  if (t === "commerce") return { type: "office", remarque: "Local commercial déclaré comme « office » : c'est le seul type professionnel de la liste de Leboncoin." };
  return { manque: "Ce bien (cave, parking ou autre) n'a pas de type dans la liste des biens vendus de Leboncoin." };
}

export type BienVendu = {
  /** Le corps de `POST …/sold-properties`. */
  corps: Record<string, unknown>;
  /** Le corps de `PUT …/sold-properties/{user_id}/{external_id}` : le même, sans les deux identifiants. */
  corpsMaj: Record<string, unknown>;
  reference: string;
  manques: string[];
  remarques: string[];
};

export function bienVenduLeboncoin(c: ChargeUtile, vente: VenteDeclaree, o: OptionsVendu): BienVendu {
  const enCopro = o.enCopropriete === true;
  const ch = chiffresAnnonce(c);
  const manques: string[] = [];
  const remarques: string[] = [];
  const reference = referenceLeboncoin(c.reference);

  const t = typeVendu(c, enCopro, o.typeImmeuble);
  if (t.manque) manques.push(t.manque);
  if (t.remarque) remarques.push(t.remarque);
  if (!o.userId) manques.push("L'identifiant du compte Leboncoin de l'agence.");

  const prix = N(vente.prix);
  if (!prix || prix <= 0) manques.push("Le prix de vente.");

  const cp = S(c.bien.code_postal);
  const ville = S(c.bien.ville);
  if (!cp || !ville) manques.push("Le code postal et la commune du bien.");
  /* Garde-fou : une rue saisie avec son numéro part sans lui. */
  const rue = S(o.rue)?.replace(/^\s*\d+\s*(bis|ter|quater)?[\s,]+/i, "").trim();
  if (!rue) manques.push("La rue du bien : Leboncoin exige une adresse pour un bien vendu (seule la rue est transmise, jamais le numéro).");

  const photos = o.photos.filter(Boolean);
  if (!photos.length) manques.push("Au moins une photo.");
  if (photos.some((u) => !/^https:\/\//.test(u))) manques.push("Une photo n'a pas d'adresse publique en https.");

  const commun: Record<string, unknown> = {
    property_type: t.type ?? "",
    sale_price: prix ?? 0,
    is_price_displayed: vente.prixAffiche === true,
    images: photos,
    address: rue ?? "",
    postal_code: cp ?? "",
    city: ville ?? "",
  };
  const description = S(vente.description);
  if (description) commun.description = description.slice(0, 2000);
  if (ch.surface) commun.living_area = ch.surface;
  const premier = c.lots.find((l) => !ANNEXES.has(l.type_lot));
  if (enCopro && premier) {
    if (PIECES[premier.type_lot]) commun.rooms = PIECES[premier.type_lot];
    if (premier.etage !== undefined && Number.isInteger(premier.etage)) commun.floor = premier.etage;
  }
  const annee = N(c.bien.annee_construction);
  if (annee && annee >= 1800 && annee <= 2100) commun.construction_year = Math.round(annee);
  /* « MM/YYYY » : le mois de l'acte, lu dans la date telle qu'elle est écrite (pas de fuseau). */
  const m = S(vente.date)?.match(/^(\d{4})-(\d{2})/);
  if (m) commun.sale_date = `${m[2]}/${m[1]}`;
  /* `sale_duration` (très courte … très longue) n'est pas renseignée : Leboncoin ne dit pas où passent les seuils. */

  return {
    corps: { external_id: reference, user_id: o.userId ?? "", ...commun },
    corpsMaj: commun,
    reference,
    manques,
    remarques,
  };
}

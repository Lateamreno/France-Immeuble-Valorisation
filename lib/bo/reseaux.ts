/**
 * Publications sur les réseaux sociaux — page Facebook, Instagram, page
 * LinkedIn de France Immeuble (MAV, 01/12 puis 04/12 : « je suis OK pour les
 * réseaux sociaux »).
 *
 * Ce module ne fait que CALCULER (pur, testé : reseaux.test.mts). Il part de
 * la même charge utile que les portails (`lib/diffusion.ts`), déjà nettoyée :
 * ni nom de locataire (§8.3), ni numéro dans la rue. Une publication est une
 * publicité d'agence comme une annonce : mêmes droits (statut 6 ou 7, mandat
 * qui autorise la publication en ligne), mêmes mentions obligatoires.
 *
 * Ce qui change d'un portail : un texte court, qui se lit dans un fil, et
 * Instagram n'a pas de lien cliquable dans une publication.
 */
import type { ChargeUtile } from "../diffusion";
import {
  chiffresAnnonce, droitPortail, etiquettePhoto, euros, lieu, mentionsAnnonce, natureDuBien, pourcent, telephone,
  type ChiffresAnnonce,
} from "./portails";

export type Reseau = "facebook" | "instagram" | "linkedin";

export const RESEAUX: Record<Reseau, {
  nom: string;
  /** Limite du texte chez le réseau. */
  texteMax: number;
  /** Photos par publication : Instagram et LinkedIn en veulent au moins 2 pour un carrousel. */
  photosMax: number;
  /** Un lien dans le texte est-il cliquable ? Pas sur Instagram. */
  lien: boolean;
  /** Mots-dièse : Instagram en vit, LinkedIn en tolère quelques-uns, Facebook peu. */
  diesesMax: number;
}> = {
  facebook: { nom: "Facebook", texteMax: 5000, photosMax: 10, lien: true, diesesMax: 3 },
  instagram: { nom: "Instagram", texteMax: 2200, photosMax: 10, lien: false, diesesMax: 12 },
  linkedin: { nom: "LinkedIn", texteMax: 3000, photosMax: 10, lien: true, diesesMax: 5 },
};

/** Mêmes règles que les portails : un réseau social est une publication en ligne. */
export const droitReseau = droitPortail;

const S = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** « Cachan » → « cachan », « Saint-Ouen-sur-Seine » → « saintouensurseine ». */
export function motDiese(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function dieses(c: ChargeUtile, ch: ChiffresAnnonce, enCopropriete: boolean, max: number): string {
  const { ville, nomDep } = lieu(c);
  /* Un local commercial a ses propres mots (MAV, 17/12) : pas « immeuble ». */
  const local = enCopropriete && c.lots.some((l) => l.type_lot === "commerce");
  const mots = [
    local ? "localcommercial" : enCopropriete ? "investissementlocatif" : "immeublederapport",
    local ? "murscommerciaux" : undefined,
    "investissementimmobilier",
    ville !== "Île-de-France" ? motDiese(ville) : undefined,
    nomDep && nomDep !== ville ? motDiese(nomDep) : undefined,
    "immobilier",
    ch.rendementPotentiel !== undefined ? "rendementlocatif" : undefined,
    !enCopropriete ? "marchanddebiens" : undefined,
    "franceimmeuble",
    "iledefrance",
    local ? "investissementlocatif" : "immeuble",
    "achatimmobilier",
    "patrimoine",
  ].filter((m): m is string => !!m);
  return [...new Set(mots)].slice(0, max).map((m) => `#${m}`).join(" ");
}

export type OptionsPublication = {
  enCopropriete?: boolean;
  /** Vendu seul sans être en copropriété : une maison (vente au détail, 28/12). */
  venduSeul?: boolean;
  /** La page du bien sur le site, si elle existe : mise en lien là où il est cliquable. */
  lien?: string;
};

export type Publication = {
  texte: string;
  chiffres: ChiffresAnnonce;
  /** Ce qui s'écrit sur la première photo, comme pour les portails. */
  etiquette?: { libelle: string; valeur: string };
  /** À régler avant de publier. */
  manques: string[];
};

const couper = (t: string, max: number) => (t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

/**
 * Le texte d'une publication. Trois blocs : l'accroche (quoi, où, combien
 * ça rapporte), les chiffres en quatre lignes, l'appel à l'agent. Les
 * mentions obligatoires suivent, puis les mots-dièse.
 */
export function publicationReseau(c: ChargeUtile, reseau: Reseau, o: OptionsPublication = {}): Publication {
  const r = RESEAUX[reseau];
  const ch = chiffresAnnonce(c);
  const enCopro = o.enCopropriete === true;
  const seul = o.venduSeul ?? enCopro;
  const { ville, dep } = lieu(c);
  const nature = natureDuBien(c, ch, { enCopropriete: enCopro, venduSeul: seul });
  const manques: string[] = [];

  const accroche = [
    `À vendre à ${ville}${dep ? ` (${dep})` : ""} : ${nature.toLowerCase()}`,
    !seul && ch.lots > 1 ? ` de ${ch.lots} lots` : "",
    ch.surface ? `, ${ch.surface} m²` : "",
    ".",
  ].join("");

  const occupation = ch.lots > 0
    ? ch.loues === ch.lots ? "Entièrement loué" : ch.loues === 0 ? "Libre de toute occupation" : `${ch.loues} lot${ch.loues > 1 ? "s" : ""} loué${ch.loues > 1 ? "s" : ""} sur ${ch.lots}`
    : undefined;
  const lignes = [
    ch.prix ? `Prix : ${euros(ch.prix)} honoraires inclus` : undefined,
    /* MAV, 04/12 : le rendement potentiel, jamais le rendement actuel. */
    ch.rendementPotentiel !== undefined ? `Rendement potentiel : ${pourcent(ch.rendementPotentiel)} au loyer de marché` : undefined,
    ch.loyersAn > 0 ? `Loyers en place : ${euros(ch.loyersAn)} par an` : undefined,
    occupation,
    ch.taxeFonciere ? `Taxe foncière : ${euros(ch.taxeFonciere)} par an` : undefined,
  ].filter(Boolean).map((l) => `• ${l}`);

  const nom = S(c.contact.nom);
  const tel = telephone(S(c.contact.telephone));
  if (!nom) manques.push("Aucun agent sur la fiche : la publication n'a pas de nom à appeler.");
  if (!tel) manques.push("L'agent n'a pas de portable : la publication n'a pas de numéro à appeler.");
  const lien = r.lien ? S(o.lien) : undefined;
  const appel = [
    `Dossier complet sur demande${nom ? ` auprès de ${nom}, France Immeuble` : " auprès de France Immeuble"}${tel ? ` : ${tel}` : ""}.`,
    lien ? `\n${lien}` : "",
  ].join("");

  const m = mentionsAnnonce(c, ch, { enCopropriete: enCopro, venduSeul: seul });
  /* Le DPE manquant ou la copropriété sans ses chiffres : mêmes manques que
     pour un portail, une publication est une publicité. */
  manques.push(...m.manques);

  const corps = [accroche, lignes.join("\n"), appel].filter(Boolean).join("\n\n");
  const pied = m.mentions.join("\n");
  const tags = dieses(c, ch, seul, r.diesesMax);
  /* Les mentions ne se coupent jamais : si la place manque, c'est le corps qui cède. */
  const place = r.texteMax - pied.length - tags.length - 4;
  const texte = [couper(corps, Math.max(200, place)), pied, tags].filter(Boolean).join("\n\n");

  return { texte, chiffres: ch, etiquette: etiquettePhoto(ch), manques };
}

/** Le nombre de photos qu'un réseau accepte pour une publication. */
export function photosPour(reseau: Reseau, urls: string[]): { urls: string[]; manque?: string } {
  const garde = urls.slice(0, RESEAUX[reseau].photosMax);
  if (!garde.length) return { urls: [], manque: "Aucune photo : une publication sans image ne se voit pas, et Instagram la refuse." };
  return { urls: garde };
}

/**
 * Le texte d'un post LinkedIn est en « little text » : certains caractères
 * ont un sens et doivent être échappés. Les mots-dièse deviennent de vrais
 * mots-dièse cliquables.
 */
export function texteLinkedin(t: string): string {
  return t
    .split(/(#[a-z0-9]+)/gi)
    .map((bout) => (/^#[a-z0-9]+$/i.test(bout)
      ? `{hashtag|\\#|${bout.slice(1)}}`
      : bout.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`)))
    .join("");
}

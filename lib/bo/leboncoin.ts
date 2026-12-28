/**
 * L'annonce au format de Leboncoin — « Real estate ads API » v1.
 *
 * Ce module ne fait que CALCULER (pur, testé). Il part de la charge utile de
 * la diffusion (`lib/diffusion.ts`, déjà nettoyée de tout nom de locataire et
 * de l'adresse au numéro) et du texte de l'annonce (`lib/bo/portails.ts`). Le
 * test le fait valider par le schéma remis par Leboncoin
 * (`lib/bo/leboncoin-annonces.schemas.json`).
 *
 * Leboncoin n'a aucun champ pour les loyers ni pour le rendement : c'est le
 * texte qui les porte, et la première photo. Lecture de leur documentation :
 * `docs/PORTAILS-LEBONCOIN.md`.
 */
import { champsLeboncoin } from "./caracteristiques";
import type { InfosLogement } from "./dossier-logement";
import { energieLeboncoin, lireDpeAnnonce, resumeDpe } from "./dpe-annonce";
import type { ChargeUtile, LotAnnonce } from "../diffusion";
import { chiffresAnnonce } from "./portails";

const N = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const S = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const arrondi2 = (v: number) => Math.round(v * 100) / 100;

const ANNEXES = new Set(["cave", "parking", "parking_ext", "parking_ss", "box", "box_ss"]);
const estHabitation = (l: LotAnnonce) => l.type_lot.startsWith("habitation_");

export type AgenceLeboncoin = { nom: string; adresse?: string; codePostal: string; ville: string; telephone?: string; email?: string };

export type ReglagesLeboncoin = {
  /** L'identifiant du compte Leboncoin de l'agence, donné par Leboncoin. */
  userId?: string;
  agence: AgenceLeboncoin;
  /** `quartier` : la rue, sans numéro ni point sur la carte (MAV, 01/12 : « ok pour la rue »). `ville` : code postal et commune seulement. */
  lieu: "ville" | "quartier";
  /** Le type d'un immeuble entier : « 21 » Immeuble (MAV, 04/12), ou « 22 » Autre (`LBC_TYPE_IMMEUBLE=22`). */
  typeImmeuble?: "21" | "22";
};

export type OptionsLeboncoin = {
  enCopropriete?: boolean;
  /** Vendu seul sans être en copropriété : une maison (vente au détail, 28/12). */
  venduSeul?: boolean;
  /** Les caractéristiques du logement (onglet « Le logement ») et le type de sa ligne d'état locatif. */
  logement?: { infos: InfosLogement; typeLot?: string };
  /** Adresses publiques des photos, dans l'ordre ; la première est déjà étiquetée. */
  photos: string[];
  rue?: string;
  mandat?: { numero?: string; regime?: "simple" | "semi_exclusif" | "exclusif" };
  reglages: ReglagesLeboncoin;
  /** Le DPE saisi par l'agent pour la case de l'annonce (MAV, 09/12). */
  dpe?: unknown;
};

export type TypeLeboncoin = {
  /** 1 Vente, 4 Bureaux et commerces. */
  categorie: 1 | 4;
  /** `real_estate_type` : 22 Autre, 21 Immeuble, 2 Appartement, 1 Maison, 4 Parking, 14 Local commercial, 19 Bureau. */
  type: string;
  activite?: "offices" | "shops&kiosks" | "othershops";
  libelle: string;
  aConfirmer?: string;
};

/**
 * Le type du bien dans le vocabulaire de Leboncoin. Pour un immeuble entier :
 * « Immeuble » (21). Revirement du 04/12 : le 01/12 c'était « Autre » (22),
 * mais MAV, côté acquéreur, ne peut filtrer que sur « Immeuble » — une
 * annonce rangée en « Autre » échappait à ce filtre.
 * `LBC_TYPE_IMMEUBLE=22` revient à « Autre ».
 */
export function typeLeboncoin(c: ChargeUtile, enCopropriete: boolean, typeImmeuble: "21" | "22" = "21"): TypeLeboncoin {
  if (!enCopropriete) return typeImmeuble === "21" ? { categorie: 1, type: "21", libelle: "Immeuble" } : { categorie: 1, type: "22", libelle: "Autre (immeuble)" };
  const usage = c.lots.filter((l) => !ANNEXES.has(l.type_lot));
  const t = (usage[0] ?? c.lots[0])?.type_lot ?? "";
  if (t === "commerce")
    return {
      categorie: 4,
      type: "14",
      activite: "shops&kiosks",
      libelle: "Local commercial",
      /* Leur liste dit « 14 Commercial premises », leur exemple de local commercial envoie « 15 » (« Workshop »). */
      aConfirmer: "Type du local commercial à faire confirmer par Leboncoin : leur liste dit 14, leur exemple envoie 15.",
    };
  if (t === "bureau") return { categorie: 4, type: "19", activite: "offices", libelle: "Bureaux" };
  if (t === "habitation_maison") return { categorie: 1, type: "1", libelle: "Maison" };
  if (t.startsWith("habitation_")) return { categorie: 1, type: "2", libelle: "Appartement" };
  if (t.startsWith("parking") || t.startsWith("box")) return { categorie: 1, type: "4", libelle: "Parking" };
  return { categorie: 1, type: "22", libelle: "Autre" };
}

/** « +33612345678 » ou « 06 12 34 56 78 » → « 0612345678 » : Leboncoin veut dix chiffres. */
export function telephoneNational(v: string | undefined): string | undefined {
  if (!v) return undefined;
  let n = v.replace(/[^\d+]/g, "");
  if (n.startsWith("+33")) n = `0${n.slice(3)}`;
  else if (n.startsWith("0033")) n = `0${n.slice(4)}`;
  return /^0\d{9}$/.test(n) ? n : undefined;
}

/** Notre référence chez Leboncoin : lettres, chiffres, tiret et souligné seulement. */
export const referenceLeboncoin = (reference: string) => reference.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 255);

const PIECES: Record<string, number> = { habitation_t1: 1, habitation_t2: 2, habitation_t3: 3, habitation_t4: 4, habitation_t5plus: 5 };

export type AnnonceLeboncoin = {
  /** Le corps de `POST /api/ad/real_estate` ou de `PUT /api/ad/real_estate/{référence}`. */
  corps: Record<string, unknown>;
  type: TypeLeboncoin;
  /** `partner_unique_reference`. */
  reference: string;
  manques: string[];
  remarques: string[];
};

export const TITRE_MAX = 200;
export const TEXTE_MAX = 10_000;

export function annonceLeboncoin(c: ChargeUtile, annonce: { titre: string; texte: string }, o: OptionsLeboncoin): AnnonceLeboncoin {
  const r = o.reglages;
  const enCopro = o.enCopropriete === true;
  const seul = o.venduSeul ?? enCopro;
  const ch = chiffresAnnonce(c);
  const type = typeLeboncoin(c, seul, r.typeImmeuble);
  const manques: string[] = [];
  const remarques: string[] = [];
  if (type.aConfirmer) remarques.push(type.aConfirmer);
  if (!r.userId) manques.push("L'identifiant du compte Leboncoin de l'agence (LBC_USER_ID).");

  const usage = c.lots.filter((l) => !ANNEXES.has(l.type_lot));
  const hab = usage.filter(estHabitation);

  /* ------------------------------------------------------------------ Prix */
  const prix = ch.prix;
  if (!prix) manques.push("Le prix de vente honoraires inclus.");
  const chargeVendeur = c.prix.honoraires_charge === "vendeur";
  const honos = N(c.prix.honoraires_eur);
  const outgoings: Record<string, unknown> = { fees_at_the_expanse_of: chargeVendeur ? "2" : "1" };
  /* « always false if fees are the expense of the seller » */
  const price_details: Record<string, unknown> = { agency_fees_included: !chargeVendeur };
  if (!chargeVendeur) {
    if (prix && honos && honos > 0 && honos < prix) {
      const net = Math.round(prix - honos);
      outgoings.negotiating_fees = Math.round(honos);
      /* Le pourcentage et le prix hors honoraires ne sont décrits que pour la catégorie Vente. */
      if (type.categorie === 1) {
        outgoings.fees_ratio = arrondi2((honos / net) * 100);
        price_details.price_except_fees = net;
      }
    } else {
      manques.push("Le montant des honoraires (charge acquéreur) : Leboncoin exige le prix hors honoraires.");
    }
  }
  if (ch.taxeFonciere) outgoings.property_tax = Math.round(ch.taxeFonciere);
  if (ch.charges) outgoings.annual_charges = arrondi2(ch.charges);
  if (ch.loues > 0) outgoings.is_sold_rented = true;

  /* -------------------------------------------------------------- Le bien */
  const real_estate: Record<string, unknown> = {
    real_estate_type: type.type,
    ...(type.activite ? { business_type: type.activite } : {}),
    is_condominium: enCopro,
    /* 1 exclusif, 2 semi-exclusif, 3 simple. */
    mandate_type: o.mandat?.regime === "exclusif" ? "1" : o.mandat?.regime === "semi_exclusif" ? "2" : "3",
    outgoings,
    price_details,
  };
  const bareme = S(c.prix.honoraires_bareme_url);
  if (bareme) real_estate.pro_rates_link = bareme;
  else manques.push("L'adresse du barème d'honoraires.");
  if (!o.mandat?.numero) manques.push("Le numéro du mandat de vente.");

  /* Maison ou appartement vendu seul (28/12) : ce que l'agent a saisi dans
     « Le logement ». Leboncoin code l'exposition, l'état, la cuisine et le
     chauffage par des chiffres dont le sens n'est pas publié : ils restent
     dans le texte. */
  const usageSeul = c.lots.filter((l) => !ANNEXES.has(l.type_lot));
  const logementSeul = seul && usageSeul.length === 1 && usageSeul[0].type_lot.startsWith("habitation_");
  const habitable = usageSeul.reduce((s, l) => s + (l.surface_carrez ?? l.surface_m2 ?? 0), 0);
  const cl = logementSeul && o.logement ? champsLeboncoin(o.logement.infos, {
    typeLot: o.logement.typeLot,
    maison: usageSeul[0].type_lot === "habitation_maison",
    etage: usageSeul[0].etage,
    surfaceHabitable: habitable || undefined,
    caves: c.lots.filter((l) => l.type_lot === "cave").length,
    parkings: c.lots.filter((l) => l.type_lot.startsWith("parking") || l.type_lot.startsWith("box")).length,
  }) : undefined;
  if (cl?.is_furnished) real_estate.is_furnished = true;

  if (ch.surface) real_estate.surfaces = { surface: ch.surface, ...(cl?.surfaces ?? {}) };
  else manques.push("La surface des lots.");

  const rooms: Record<string, unknown> = {};
  const premier = usage[0];
  if (seul && premier && PIECES[premier.type_lot]) rooms.nb_rooms = PIECES[premier.type_lot];
  const caves = c.lots.filter((l) => l.type_lot === "cave").length;
  const parkings = c.lots.filter((l) => l.type_lot.startsWith("parking") || l.type_lot.startsWith("box")).length;
  if (caves) rooms.nb_cellars = Math.min(caves, 99);
  if (parkings && type.type !== "4") rooms.nb_parkings = parkings;
  if (cl?.rooms) Object.assign(rooms, cl.rooms);
  if (Object.keys(rooms).length) real_estate.rooms = rooms;

  const details: Record<string, unknown> = {};
  const annee = N(c.bien.annee_construction);
  if (annee && annee >= 1000 && annee <= 2999) details.building_year = Math.round(annee);
  if (seul && premier?.etage !== undefined && premier.etage >= 0 && premier.etage <= 99) details.floor_number = premier.etage;
  if (cl?.details) Object.assign(details, cl.details);
  /* Une maison n'a pas d'étage dans l'immeuble. */
  if (cl && usageSeul[0].type_lot === "habitation_maison") delete details.floor_number;
  if (Object.keys(details).length) real_estate.details = details;

  /* MAV, 09/12 (revirement du 01/12, qui mettait la meilleure lettre des
     lots) : la case DPE reste VIDE par défaut, comme chez SeLoger ; le texte
     donne le DPE de chaque lot et la mention des logements F et G. L'agent
     peut la remplir lui-même, lettre + valeur, quand un DPE vaut pour tout le
     bien. */
  const saisi = lireDpeAnnonce(o.dpe);
  const energie = energieLeboncoin(saisi);
  if (saisi.incomplet.length) remarques.push(`DPE de l'annonce incomplet, rien ne part dans la case : il manque ${saisi.incomplet.join(" et ")}.`);
  if (energie) {
    real_estate.energy_performance_diagnostic = energie;
    remarques.push(`La case DPE de Leboncoin porte le DPE saisi pour l'annonce : ${resumeDpe(saisi)}.`);
  } else if (ch.dpe) {
    remarques.push(
      ch.dpe.meilleur !== ch.dpe.pire
        ? `Les lots vont de ${ch.dpe.meilleur} à ${ch.dpe.pire} : la case DPE de Leboncoin reste vide ; le texte détaille chaque lot.`
        : `DPE ${ch.dpe.meilleur} : la case DPE de Leboncoin reste vide ; le texte le donne.`,
    );
  } else if (hab.length) {
    /* MAV, 15/12 : pas de DPE sur les lots ne bloque plus l'annonce — la case
       reste vide, comme SeLoger l'a dit le 08/12 (« lettre + valeur, soit
       rien »). */
    remarques.push("Aucun DPE saisi sur les lots : la case DPE de Leboncoin reste vide, l'annonce part quand même.");
  }

  /* ---------------------------------------------------------------- Textes */
  const titre = annonce.titre.trim();
  const texte = annonce.texte.trim();
  if (!titre) manques.push("Le titre de l'annonce.");
  if (titre.length > TITRE_MAX) manques.push(`Le titre dépasse ${TITRE_MAX} caractères.`);
  if (texte.length < 15) manques.push("Le texte de l'annonce.");
  if (texte.length > TEXTE_MAX) manques.push(`Le texte dépasse ${TEXTE_MAX.toLocaleString("fr-FR")} caractères.`);

  /* --------------------------------------------------------------- Contact */
  const nom = S(c.contact.nom);
  const tel = telephoneNational(S(c.contact.telephone));
  const email = S(c.contact.email);
  if (!email) manques.push("L'e-mail de l'agent en charge : Leboncoin l'exige sur toute annonce.");
  if (!nom || !tel) manques.push("L'agent en charge et son portable : c'est son numéro que l'annonce affiche.");
  const ad_reply: Record<string, unknown> = {};
  if (email) ad_reply.email = email;
  if (tel) ad_reply.phone_number = tel;
  if (nom) ad_reply.displayed_contact = `${nom} - ${r.agence.nom}`.slice(0, 150);

  const client: Record<string, unknown> = { contact: r.agence.nom.slice(0, 100), zip_code: r.agence.codePostal, city: r.agence.ville };
  if (r.agence.adresse) client.address = r.agence.adresse.slice(0, 255);
  const telAgence = telephoneNational(r.agence.telephone);
  if (telAgence) client.phone_number = telAgence;
  if (r.agence.email) client.email = r.agence.email;
  if (!/^\d{4,5}$/.test(r.agence.codePostal) || !r.agence.ville) manques.push("Le code postal et la ville de l'agence (Réglages › Agence).");

  /* ------------------------------------------------------------------ Lieu */
  const cp = S(c.bien.code_postal);
  const ville = S(c.bien.ville);
  if (!cp || !/^\d{4,5}$/.test(cp) || !ville) manques.push("Le code postal et la commune du bien.");
  const location: Record<string, unknown> = { zip_code: cp ?? "", city: ville ?? "" };
  /* La rue, jamais le numéro, et pas de point sur la carte : Leboncoin situe l'annonce d'après la rue. */
  if (r.lieu === "quartier" && o.rue) location.address_name = o.rue.replace(/^\s*\d+\s*(bis|ter|quater)?[\s,]+/i, "").trim().slice(0, 100);

  /* ---------------------------------------------------------------- Photos */
  const photos = o.photos.filter(Boolean);
  if (!photos.length) manques.push("Au moins une photo.");
  if (photos.some((u) => !/^https:\/\//.test(u))) manques.push("Une photo n'a pas d'adresse publique en https.");
  /* « Should have only one principal media per type » */
  const media = photos.map((url, i) => ({ url, is_principal: i === 0, type: 1 }));

  const reference = referenceLeboncoin(c.reference);
  return {
    corps: {
      user_id: r.userId ?? "",
      partner_unique_reference: reference,
      site: ["leboncoin"],
      ad: {
        type: "1",
        category: type.categorie,
        ...(o.mandat?.numero ? { client_reference: `FI-${o.mandat.numero}`.slice(0, 100) } : {}),
        title: titre,
        body: texte,
        price: [prix ?? 0],
        real_estate,
      },
      ad_reply,
      client,
      location,
      media,
    },
    type,
    reference,
    manques,
    remarques,
  };
}

/** « 66 avenue des Champs-Élysées, 75008 Paris » → adresse, code postal, ville. */
export function decouperSiege(siege: string): { adresse?: string; codePostal: string; ville: string } {
  const m = siege.trim().match(/^(.*?)[,\s]+(\d{5})\s+(.+)$/);
  if (!m) return { codePostal: "", ville: "" };
  return { adresse: m[1].replace(/[,\s]+$/, "") || undefined, codePostal: m[2], ville: m[3].trim() };
}


/**
 * La signature des retours de Leboncoin sur une annonce (leur réponse du
 * 23/12) : `X-Auth-Hmac` = HMAC-SHA256 de la date UTC transmise dans
 * `X-Auth-Date`, avec la clé d'API de l'environnement comme secret ;
 * `X-Auth-Identity` dit qui signe. Hexadécimal ou base64, comparé en temps
 * constant. Une date lisible de plus de quinze minutes est refusée (un vieux
 * message rejoué) ; une date d'un format inconnu ne l'est pas.
 */
export function signatureRetourValide(
  date: string | null | undefined, hmac: string | null | undefined, cle: string | undefined,
  maintenant: Date, calculer: (cle: string, date: string) => Buffer,
): boolean {
  const d = date?.trim(), h = hmac?.trim();
  if (!d || !h || !cle) return false;
  const t = /^\d{9,13}$/.test(d) ? Number(d) * (d.length > 11 ? 1 : 1000) : Date.parse(d);
  if (Number.isFinite(t) && Math.abs(maintenant.getTime() - t) > 15 * 60 * 1000) return false;
  const brut = calculer(cle, d);
  return egalTempsConstant(brut.toString("hex"), h.toLowerCase()) || egalTempsConstant(brut.toString("base64"), h);
}

/** Compare deux chaînes sans s'arrêter au premier écart. */
function egalTempsConstant(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

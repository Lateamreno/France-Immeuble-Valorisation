// Socle métier du mandat — tout ce qui se déduit, rien qui s'affiche.
//
// Trois idées structurent ce fichier :
//   1. Les mandants sont des CONTACTS, pas des chaînes de caractères. Le modèle
//      plat du BO (prénom_m1/nom_m1, prénom_m2/nom_m2) plafonne à deux ; on le
//      garde alimenté pour Bubble mais la vérité est la liste `mandants`.
//   2. L'objet du mandat ne se saisit pas : il se lit dans l'état locatif.
//      Occupation, surface bâtie, nombre de lots, baux — tout est déjà là, et
//      le recopier à la main c'est se garantir un mandat qui ment.
//   3. Le prix a quatre cases et deux degrés de liberté. On résout selon les
//      deux dernières cases touchées (retour #104).

import { lireGrilleMandat } from "./bo/mandat-lots";
import { group } from "./format";
import { RATTACHE } from "./referentiels";
import { honorairesBareme, honorairesDepuisNv, netVendeurDepuisHai, ventilerHai, type Tranche } from "./bareme";

/* ---------------------------------------------------------------- Mandants */

export type Societe = {
  nom?: string;
  siren?: string;
  rcs?: string;
  capital?: number;
  siege?: string;
  /**
   * Ce que la fiche contact retient EN PLUS, société par société (retour du
   * 21/09) : la holding qui la représente, et son Kbis. Sans ça, un contact à
   * deux sociétés perdait le Kbis de la première en déposant celui de la
   * seconde, et la chaîne de représentation d'une holding se ressaisissait à
   * chaque mandat.
   */
  representante?: Omit<Societe, "representante" | "kbis" | "kbisLe">;
  kbis?: string;
  kbisLe?: string;
};

export type Mandant = {
  /** Identifiant local de la ligne (les contacts peuvent manquer). */
  uid: string;
  contactId?: string;
  qualite?: string;
  prenom?: string;
  nom?: string;
  dateNaissance?: string;
  lieuNaissance?: string;
  adresse?: string;
  email?: string;
  /** Personne physique, ou personne morale représentée par ce contact. */
  personne: "physique" | "morale";
  /** Sa qualité dans CE mandat : gérant, indivisaire, usufruitier… */
  fonction?: string;
  societe?: Societe;
  /** La fiche société du BO (`bo_societe`) que ce mandant représente — retour
   *  #489 : la société est une entité, le mandat la cite plutôt que de la
   *  recopier. `societe` reste rempli pour le document et pour Bubble. */
  societeId?: string;
  /**
   * La société qui représente la société mandante (retour #292).
   *
   * MAV : « il se peut qu'une société soit représentée par une société
   * elle-même représentée par une personne physique, c'est le cas des
   * holdings ; il faudrait donc pouvoir intégrer ce cas de figure. »
   *
   * Sans elle, le mandat écrivait « SCI X, représentée par M. Untel, gérant »
   * alors qu'Untel ne gère pas la SCI mais la holding qui la gère. La chaîne
   * de représentation était fausse, et c'est exactement ce qu'un notaire
   * vérifie avant l'acte. Quand elle est renseignée, la personne physique
   * représente CETTE société-là, pas la mandante.
   */
  representante?: Societe;
  /** Pièces déposées : URL de lecture. */
  cni?: string;
  kbis?: string;
};

/**
 * Les qualités rencontrées, relevées sur les 253 mandats du BO — le champ
 * `qualité_m1` y porte « Gérant », « Président », « Directeur Général »… et
 * pas la civilité. La liste ci-dessous n'est qu'une aide à la saisie : le
 * champ reste libre, parce qu'un mandant peut aussi être « gérant dûment
 * habilité » ou « co-indivisaire ».
 */
export const FONCTIONS_MANDANT = [
  "Propriétaire",
  "Indivisaire",
  "Usufruitier",
  "Nu-propriétaire",
  "Gérant",
  "Gérante",
  "Cogérant",
  "Président",
  "Présidente",
  "Directeur Général",
  "Associé",
  "Mandataire",
  "Tuteur / curateur",
];

const uid = (i: number) => `m${i}-${Math.random().toString(36).slice(2, 8)}`;

const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const N = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * Lit les mandants du document. Priorité à la liste moderne ; à défaut on
 * reconstitue depuis les champs plats, pour que les 253 mandats déjà en base
 * s'affichent sans migration.
 */
export function lireMandants(m: Record<string, unknown>): Mandant[] {
  const liste = m.mandants;
  if (Array.isArray(liste) && liste.length) {
    return (liste as Record<string, unknown>[]).map((x, i) => ({
      uid: S(x.uid) ?? uid(i),
      contactId: S(x.contactId),
      qualite: S(x.qualite),
      prenom: S(x.prenom),
      nom: S(x.nom),
      dateNaissance: S(x.dateNaissance),
      lieuNaissance: S(x.lieuNaissance),
      adresse: S(x.adresse),
      email: S(x.email),
      personne: x.personne === "morale" ? "morale" : "physique",
      fonction: S(x.fonction),
      societe: (x.societe as Societe | undefined) ?? undefined,
      societeId: S(x.societeId),
      representante: (x.representante as Societe | undefined) ?? undefined,
      cni: S(x.cni),
      kbis: S(x.kbis),
    }));
  }

  // Repli : modèle plat hérité de Bubble.
  const morale = String(m.Type_personne ?? "").toLowerCase().includes("moral");
  const societe: Societe | undefined = morale
    ? {
        nom: S(m.raison_sociale),
        siren: S(m.siren),
        rcs: S(m.rcs),
        capital: N(m.capital),
        siege: S(geoTexte(m.siege_geo)),
      }
    : undefined;
  const out: Mandant[] = [];
  const contacts = Array.isArray(m.MANDANTs) ? (m.MANDANTs as unknown[]).map(String) : [];
  if (S(m.nom_m1) || S(m["prénom_m1"]) || societe?.nom) {
    out.push({
      uid: "m1",
      contactId: contacts[0],
      // Piège du modèle Bubble : `qualité_m1` porte « Gérant », « Président »,
      // « Directeur Général »… c'est la QUALITÉ AU MANDAT, pas la civilité.
      // Le prendre pour une civilité produisait « représentée par Gerant Eric
      // BRIARD » dans le mandat généré.
      fonction: S(m["qualité_m1"]),
      prenom: S(m["prénom_m1"]),
      nom: S(m.nom_m1),
      dateNaissance: S(m.date_naissance_m1),
      lieuNaissance: geoTexte(m.lieu_naissance_geo_m1),
      adresse: geoTexte(m.adresse_m1_geo),
      personne: morale ? "morale" : "physique",
      societe,
      cni: S(m.cni_m1),
      kbis: S(m.kbis),
    });
  }
  if (S(m.nom_m2) || S(m["prénom_m2"])) {
    out.push({
      uid: "m2",
      contactId: contacts[1],
      prenom: S(m["prénom_m2"]),
      nom: S(m.nom_m2),
      dateNaissance: S(m.date_naissance_m2),
      lieuNaissance: geoTexte(m.lieu_naissance_geo_m2),
      adresse: geoTexte(m.adresse_m2_geo),
      personne: "physique",
      cni: S(m.cni_m2),
    });
  }
  return out;
}

/** Les champs « adresse » de Bubble sont soit du texte, soit un objet geo. */
export function geoTexte(v: unknown): string | undefined {
  if (typeof v === "string") return v.trim() || undefined;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return S(o.address) ?? S(o.adresse) ?? undefined;
  }
  return undefined;
}

export const mandantVide = (i: number): Mandant => ({ uid: uid(i), personne: "physique" });

/** « M. Jean DUPONT » ou « SCI DU MOULIN ». */
export function nomMandant(x: Mandant): string {
  if (x.personne === "morale") return x.societe?.nom ?? "Société à renseigner";
  return [x.qualite, x.prenom, x.nom].filter(Boolean).join(" ") || "Mandant à renseigner";
}

/**
 * Ce que le mandat rédigé ÉCRIT d'un mandant — et donc ce qu'on lui demande,
 * rien de plus (retour MAV du 21/09 : « si dans le mandat rédigé il n'y a pas
 * la date de naissance ou d'autres informations, on ne les demande pas »).
 *
 * La source est `lib/bo/mandat-doc.ts`, à la lettre :
 *   · personne physique → nom, date et lieu de naissance, adresse ;
 *   · personne morale   → raison sociale, capital, SIREN/RCS, siège, et pour
 *     le représentant son nom et sa qualité — ni sa naissance ni son adresse.
 * Demander la date de naissance du gérant, c'était réclamer une donnée que
 * l'acte n'imprime nulle part.
 */
export function champsDuDocument(x: Mandant): { naissance: boolean; adresse: boolean } {
  const physique = x.personne !== "morale";
  return { naissance: physique, adresse: physique };
}

/** Les pièces d'identité obligatoires pour ce mandant. */
export function piecesMandant(x: Mandant): { cle: "cni" | "kbis"; label: string; url?: string }[] {
  const pieces: { cle: "cni" | "kbis"; label: string; url?: string }[] = [
    { cle: "cni", label: x.personne === "morale" ? "Pièce d'identité du représentant (gérant)" : "Pièce d'identité", url: x.cni },
  ];
  if (x.personne === "morale") pieces.push({ cle: "kbis", label: "Kbis (moins de 3 mois)", url: x.kbis });
  return pieces;
}

/* -------------------------------------------------- Objet servi par les lots */

export type SyntheseLocative = {
  lots: number;
  occupes: number;
  libres: number;
  surface: number;
  loyerMensuel: number;
  /** Détail par destination, pour le descriptif légal — avec ses typologies
   *  (« 2 T2, 1 T3 »), que le mandat doit nommer (#490). */
  parDestination: { destination: string; nb: number; surface: number; types: { type: string; nb: number }[] }[];
  baux: string[];
  /** Un seul lot libre suffit à interdire « vendu occupé » sans réserve. */
  occupation: "occupe" | "libre" | "mixte";
};

const LIBRE = new Set(["Vide", "", "n.c."]);

/**
 * Un lot est-il occupé ? (retours #170 et #171)
 *
 * Le type de bail ne suffit pas : MAV avait saisi des loyers sur des lots
 * restés « Vide » faute d'avoir choisi le type, et le mandat annonçait un
 * immeuble « vendu libre de toute occupation » alors qu'il rapportait. Le
 * loyer en cours est le fait le plus sûr — un lot qui encaisse un loyer est
 * loué, quoi que dise la case d'à côté.
 *
 * L'inverse est vrai aussi : un loyer POTENTIEL seul ne rend pas le lot
 * occupé, c'est justement ce qu'il rapporterait s'il l'était.
 */
export function lotOccupe(l: Record<string, unknown>): boolean {
  if ((N(l.loyer) ?? 0) > 0) return true;
  return !LIBRE.has(String(l.Type_bail ?? ""));
}

/** Ce que l'état locatif dit du bien — la seule source de l'onglet Objet. */
export function synthese(lots: Record<string, unknown>[]): SyntheseLocative {
  let occupes = 0;
  let surface = 0;
  let loyerMensuel = 0;
  const parDest = new Map<string, { nb: number; surface: number; types: Map<string, number> }>();
  const baux = new Set<string>();

  for (const l of lots) {
    const bail = String(l.Type_bail ?? "");
    const occupe = lotOccupe(l);
    if (occupe) {
      occupes++;
      /* Un lot loué dont le type de bail n'a pas encore été choisi ne doit pas
         faire écrire « (Vide) » dans le descriptif du mandat. */
      if (bail && !LIBRE.has(bail)) baux.add(bail);
      loyerMensuel += N(l.loyer) ?? 0;
    }
    const s = N(l.surface_carrez) ?? N(l.surface_sol) ?? 0;
    surface += s;
    const d = String(l.Destination ?? "Autre");
    const acc = parDest.get(d) ?? { nb: 0, surface: 0, types: new Map<string, number>() };
    const t = S(l.Type_lot);
    if (t) acc.types.set(t, (acc.types.get(t) ?? 0) + 1);
    parDest.set(d, { nb: acc.nb + 1, surface: acc.surface + s, types: acc.types });
  }

  return {
    lots: lots.length,
    occupes,
    libres: lots.length - occupes,
    surface: Math.round(surface),
    loyerMensuel: Math.round(loyerMensuel),
    parDestination: [...parDest.entries()]
      .map(([destination, v]) => ({
        destination,
        nb: v.nb,
        surface: Math.round(v.surface),
        types: [...v.types.entries()].map(([type, nb]) => ({ type, nb })).sort((a, b) => b.nb - a.nb || a.type.localeCompare(b.type)),
      }))
      .sort((a, b) => b.nb - a.nb),
    baux: [...baux].sort(),
    occupation: occupes === 0 ? "libre" : occupes === lots.length ? "occupe" : "mixte",
  };
}

const pluriel = (n: number, un: string, plusieurs = `${un}s`) => `${n} ${n > 1 ? plusieurs : un}`;

/* Le nom courant de chaque destination, au singulier et au pluriel (#622). */
const NOM_DESTINATION: Record<string, [string, string]> = {
  Logement: ["logement", "logements"],
  Commerce: ["local commercial", "locaux commerciaux"],
  Bureau: ["bureau", "bureaux"],
  Logistique: ["local d'activité", "locaux d'activité"],
  Parking: ["parking", "parkings"],
  Cave: ["cave", "caves"],
  Annexe: ["annexe", "annexes"],
};
const HORS_TYPOLOGIE = new Set(["Parking", "Cave", "Annexe"]);
const nommer = (destination: string, n: number) => {
  const nom = NOM_DESTINATION[destination];
  return nom ? pluriel(n, nom[0], nom[1]) : `${pluriel(n, "lot")} à destination ${destination.toLowerCase()}`;
};
/** « Bureaux » pour des lots « Bureau », « Commerce » pour « Commerce » : le type ne dit rien de plus. */
const sansAccent = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const redit = (type: string, destination: string) => {
  const t = sansAccent(type).replace(/[sx]$/, ""), d = sansAccent(destination).replace(/[sx]$/, "");
  return t === d || (NOM_DESTINATION[destination] ?? []).some((n) => sansAccent(n).replace(/[sx]$/, "") === t);
};
/** « a, b et c ». */
const enumerer = (xs: string[]) => xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} et ${xs[xs.length - 1]}`;

/**
 * La nature de l'immeuble telle qu'on l'annonce : « mixte », « d'habitation »,
 * « commercial », « de bureaux »… (retour #323).
 *
 * Les caves, parkings et annexes ne comptent pas : un immeuble d'habitation
 * avec des caves n'est pas mixte pour autant, et l'écrire ferait fuir
 * l'acquéreur qui ne cherche que du résidentiel.
 */
const NATURE_PAR_DESTINATION: Record<string, string> = {
  Logement: "d'habitation",
  Commerce: "commercial",
  Bureau: "de bureaux",
  Logistique: "logistique",
};

export function natureImmeuble(lots: Record<string, unknown>[]): string {
  const natures = new Set(
    lots
      .map((l) => NATURE_PAR_DESTINATION[String(l.Destination ?? "")])
      .filter(Boolean),
  );
  if (natures.size === 0) return "";
  if (natures.size > 1) return "mixte";
  return [...natures][0];
}

/**
 * Le descriptif que la loi attend dans un mandat : désignation du bien,
 * consistance, situation locative. Rédigé depuis l'état locatif, modifiable à
 * la main si l'agent veut le préciser (retour #103).
 *
 * `discret` (retour #323) retire de la première phrase l'adresse exacte et la
 * référence cadastrale, et n'annonce que la nature de l'immeuble et sa ville.
 * MAV : « dans la description on indique l'adresse et le cadastre de
 * l'immeuble, pas besoin, et surtout ce sera préjudiciable pour les annonces
 * en ligne ». Le mandat, lui, garde la désignation complète : c'est un acte,
 * il doit dire quel bien il vise. La même fonction sert donc les deux usages
 * — le contrat et l'annonce — sans que le texte diverge sur tout le reste.
 */
export function descriptifLegal(
  im: Record<string, unknown>,
  lots: Record<string, unknown>[],
  refCadastre?: string,
  surfaceTerrain?: number,
  discret = false,
): string {
  const s = synthese(lots);
  const adresse = adresseImmeuble(im);
  const phrases: string[] = [];

  const nature = natureImmeuble(lots);
  const ville = String(im.adresse_ville ?? "").trim();
  /* Retour #490 — « n'oublie pas de mettre environ pour les surfaces, pour ne
     pas être lié par le document » : toute surface du descriptif est donnée
     « environ ». Les loyers, eux, sont ceux des baux : ils restent exacts. */
  const terrain = surfaceTerrain ? `, sur un terrain d'environ ${group(surfaceTerrain)} m²` : "";

  phrases.push(
    discret
      ? `Un immeuble de rapport${nature ? ` ${nature}` : ""}${ville ? ` situé à ${ville}` : ""}${terrain}.`
      : `Un immeuble de rapport situé ${adresse}` +
        (refCadastre ? `, cadastré ${refCadastre}` : "") +
        terrain +
        ".",
  );

  if (s.lots > 0) {
    /* Les typologies se nomment (#490) : « 4 logements (2 T2, 2 T3, environ
       180 m²) ». Retour #622 : un type qui redit la destination (« 36 lots à
       destination bureau (36 Bureaux…) ») n'est plus répété, chaque
       destination prend son nom courant (« 36 bureaux et 30 parkings »), et la
       surface n'est « habitable » que s'il y a de l'habitation. */
    const parts = s.parDestination.map((d) => {
      const types = d.types
        .filter((t) => !redit(t.type, d.destination))
        .map((t) => `${t.nb} ${t.type}`)
        .join(", ");
      const entre = [types, d.surface ? `environ ${group(d.surface)} m²` : ""].filter(Boolean).join(", ");
      return `${nommer(d.destination, d.nb)}${entre ? ` (${entre})` : ""}`;
    });
    const vraies = s.parDestination.map((d) => d.destination).filter((d) => !HORS_TYPOLOGIE.has(d));
    const habitation = vraies.includes("Logement");
    const qualite = !habitation ? "utile" : vraies.every((d) => d === "Logement") ? "habitable" : "habitable et utile";
    const surface = s.surface ? ` pour une surface ${qualite} totale d'environ ${group(s.surface)} m²` : "";
    phrases.push(`L'immeuble comporte ${pluriel(s.lots, "lot")}${surface} : ${enumerer(parts)}.`);
  }

  /* #171 — les lots loués avec un autre sous un loyer unique. Sans cette
     phrase, le lecteur du mandat compte un lot occupé sans loyer et croit à
     une erreur. */
  const rattaches = lots.filter((l) => String(l.Type_bail ?? "") === RATTACHE);
  if (rattaches.length > 0) {
    const num = (l: Record<string, unknown>) => (l.numero ? `n° ${String(l.numero)}` : "sans numéro");
    const paires = rattaches.map((l) => {
      const cible = lots.find((x) => String(x._id) === String(l.lot_rattache ?? ""));
      return cible ? `le lot ${num(l)} avec le lot ${num(cible)}` : `le lot ${num(l)} avec un autre lot`;
    });
    phrases.push(
      `${paires.length > 1 ? "Certains lots sont loués ensemble" : "Un lot est loué avec un autre"} sous un loyer global unique : ${paires.join(", ")}.`,
    );
  }

  if (s.occupation === "libre") {
    phrases.push("L'immeuble est vendu libre de toute occupation.");
  } else {
    const bail = s.baux.length ? ` (${s.baux.join(", ")})` : "";
    const loyer = s.loyerMensuel
      ? ` Le montant total des loyers en cours s'élève à ${group(s.loyerMensuel)} € hors charges par mois, soit ${group(s.loyerMensuel * 12)} € par an.`
      : "";
    phrases.push(
      s.occupation === "occupe"
        ? `L'immeuble est vendu occupé : l'ensemble des lots est loué${bail}.${loyer}`
        : `L'immeuble est vendu partiellement occupé : ${pluriel(s.occupes, "lot")} ${s.occupes > 1 ? "sont loués" : "est loué"}${bail} et ${pluriel(s.libres, "lot")} ${s.libres > 1 ? "sont libres" : "est libre"} de toute occupation.${loyer}`,
    );
    /* Retour #301 — MAV a fait retirer la déclaration sur les baux (« le
       mandant déclare que les baux en cours seront transmis à l'acquéreur et
       qu'aucun congé, ni aucune procédure, n'est en cours… »). Elle n'a rien à
       faire dans un DESCRIPTIF : c'est un engagement du vendeur, pas une
       description du bien. Elle se retrouvait recopiée telle quelle dans
       l'annonce et dans le dossier envoyé aux acquéreurs, où elle faisait
       promettre au mandant, hors de tout contrat, quelque chose qu'il n'avait
       pas relu. Les obligations du mandant restent où elles sont opposables :
       dans les articles du mandat. */
  }

  return phrases.join("\n\n");
}

/**
 * Le descriptif rédigé à la main dans l'onglet Objet du mandat, ou rien.
 *
 * Retour #564 — « la désignation n'indique pas ce que j'ai écrit dans le BO ».
 * Le mandat imprimé rédigeait toujours sa désignation lui-même, depuis l'état
 * locatif. Un texte saisi à la main (une répartition du prix entre
 * indivisaires, par exemple) doit au contraire passer tel quel. On le
 * reconnaît comme l'écran le reconnaît : ni le texte que le BO rédige, ni le
 * descriptif commercial que Bubble recopiait à la création (#490).
 */
export function descriptifManuscrit(
  m: Record<string, unknown>,
  im: Record<string, unknown>,
  lots: Record<string, unknown>[],
): string | undefined {
  const ecrit = S(m.description);
  if (!ecrit) return undefined;
  const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
  const auto = descriptifLegal(im, lots, S(m.ref_cadastre), N(m.surface_terrain));
  if (norm(ecrit) === norm(auto)) return undefined;
  const fiche = norm(S(im.descriptif) ?? "");
  if (fiche.length > 40 && (norm(ecrit) === fiche || fiche.startsWith(norm(ecrit).slice(0, 60)))) return undefined;
  return ecrit;
}

export function adresseImmeuble(im: Record<string, unknown>): string {
  const rue = [S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" ");
  const ville = [S(im.adresse_zipcode), S(im.adresse_ville)].filter(Boolean).join(" ");
  return [rue, ville].filter(Boolean).join(", ") || "adresse à renseigner";
}

/* ------------------------------------------------------------------- Prix */

export type Prix = { nv?: number; hai?: number; taux?: number; honos?: number };

/* --------------------------------------------------------------- Avenants */

/**
 * Un avenant au mandat (retour MAV du 22/09 : « ce serait bien qu'on puisse
 * faire des avenants aussi côté mandat, pour la baisse de prix par exemple »).
 *
 * Il ne modifie que le prix : net vendeur, honoraires, HAI. La durée, le
 * régime et les parties restent ceux du mandat — c'est ce que le document
 * dit noir sur blanc, et c'est ce qui le distingue d'un nouveau mandat. Il
 * porte son propre numéro dans le mandat (n° 1, n° 2…), est inscrit en marge
 * du numéro de registre, et suit le même chemin que le mandat : rédigé,
 * généré, envoyé, signé.
 */
export type Avenant = {
  n: number;
  creeLe: string;
  /** Date à compter de laquelle le nouveau prix s'applique. */
  dateEffet: string;
  motif?: string;
  avant: Prix;
  apres: Prix;
  /** Charge des honoraires au moment de l'avenant, reprise du mandat. */
  charge?: string;
  pdf?: string;
  genereLe?: string;
  envoyeLe?: string;
  signeLe?: string;
  pdfSigne?: string;
};

export function lireAvenants(m: Record<string, unknown>): Avenant[] {
  const liste = Array.isArray(m.avenants) ? (m.avenants as Record<string, unknown>[]) : [];
  const prix = (v: unknown): Prix => {
    const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    return { nv: N(o.nv), hai: N(o.hai), taux: N(o.taux), honos: N(o.honos) };
  };
  return liste
    .map((a) => ({
      n: N(a.n) ?? 0,
      creeLe: S(a.creeLe) ?? "",
      dateEffet: S(a.dateEffet) ?? "",
      motif: S(a.motif),
      avant: prix(a.avant),
      apres: prix(a.apres),
      charge: S(a.charge),
      pdf: S(a.pdf),
      genereLe: S(a.genereLe),
      envoyeLe: S(a.envoyeLe),
      signeLe: S(a.signeLe),
      pdfSigne: S(a.pdfSigne),
    }))
    .filter((a) => a.n > 0)
    .sort((a, b) => a.n - b.n);
}

/** Le prix en vigueur : celui du dernier avenant signé, sinon celui du mandat. */
export function prixEnVigueur(m: Record<string, unknown>): Prix {
  const signes = lireAvenants(m).filter((a) => a.signeLe);
  const dernier = signes[signes.length - 1];
  if (dernier) return dernier.apres;
  return { nv: N(m.prix_nv), hai: N(m.prix_hai), taux: N(m.honos_taux), honos: N(m.honos_ttc) };
}
export type ChampPrix = keyof Prix;

const arrondi = (n: number) => Math.round(n * 100) / 100;

/**
 * L'ancre du prix : le dernier MONTANT saisi à la main, net vendeur ou HAI.
 *
 * Retour MAV du 22/09 : « il devait y avoir en HAI le prix de l'estimation,
 * 2 310 000 €. J'ai mis 2 300 000 € net vendeur, puis 4 % d'honoraires, et il
 * a modifié instantanément le net vendeur et pas le HAI. La base de calcul
 * doit toujours être le chiffre que je rentre à la main. Si je n'avais pas
 * touché au net vendeur et seulement passé les honoraires à 4 %, alors il
 * aurait fallu faire remonter le net vendeur. »
 *
 * Tant qu'aucun montant n'a été tapé, l'ancre est le HAI (retour #190 : c'est
 * lui qu'on annonce, il vient de l'estimation). Dès qu'un montant est tapé,
 * c'est lui qui tient, et l'autre se déduit.
 */
export function ancrePrix(pilotes: ChampPrix[]): "nv" | "hai" {
  for (let i = pilotes.length - 1; i >= 0; i--) {
    if (pilotes[i] === "nv" || pilotes[i] === "hai") return pilotes[i] as "nv" | "hai";
  }
  return "hai";
}

/**
 * Résolution du prix — le montant saisi à la main est l'ancre (22/09).
 *
 * `pilotes` est l'ordre des cases touchées ; `ancrePrix` en tire le montant
 * qui tient (net vendeur ou HAI), le dernier élément dit ce qui vient d'être
 * saisi. Quatre cases, deux degrés de liberté :
 *
 *   · on saisit le HAI      → il devient l'ancre ; taux saisi s'il y en a un,
 *                             sinon le barème ; net vendeur déduit ;
 *   · on saisit le net vend.→ il devient l'ancre ; taux saisi ou barème ;
 *                             honoraires = net × taux, HAI = net + honoraires ;
 *   · on saisit le taux     → l'ancre ne bouge pas : sur HAI, le net vendeur
 *                             descend ; sur net vendeur, le HAI monte ;
 *   · on saisit les honos   → même chose, en montant : sur HAI le net vendeur
 *                             se déduit, sur net vendeur le HAI se déduit.
 *
 * Avant : le HAI était l'ancre quoi qu'on tape, et taper un net vendeur puis
 * un taux faisait réécrire le net vendeur qu'on venait d'écrire.
 */
/* MAV (03/11) : « il faut que tu respectes le barème des honos tout le temps,
   que ce soit les minimums ou les pourcentages ». Un TAUX saisi est borné par
   le barème (jamais au-dessus) et ses honoraires ne descendent jamais sous le
   minimum de la tranche (ventilerHai, honorairesDepuisNv). Des HONORAIRES
   tapés en euros restent ceux tapés — les forcer pendant la frappe rendrait la
   case inutilisable — mais l'écran signale en rouge un montant sous le
   minimum (`sousMinimum`). */
export function resoudrePrix(p: Prix, pilotes: ChampPrix[], bareme?: Tranche[]): Prix {
  const dernier = pilotes[pilotes.length - 1] ?? "hai";
  const ancre = ancrePrix(pilotes);
  const tauxSaisi = pilotes.includes("taux");
  const v = (k: ChampPrix) => (typeof p[k] === "number" && p[k]! > 0 ? p[k]! : undefined);
  const nv = v("nv"), hai = v("hai"), taux = v("taux"), honos = v("honos");

  const out = (r: Prix): Prix => ({
    nv: r.nv !== undefined ? Math.round(r.nv) : undefined,
    hai: r.hai !== undefined ? Math.round(r.hai) : undefined,
    honos: r.honos !== undefined ? Math.round(r.honos) : undefined,
    taux: r.taux !== undefined ? arrondi(r.taux) : undefined,
  });

  /* Un montant vient d'être saisi : il devient l'ancre. Le taux tient s'il a
     été saisi, sinon c'est le barème qui le donne. */
  if (dernier === "hai") {
    if (!hai) return out({ nv, hai, taux, honos });
    if (tauxSaisi && taux) { const r = ventilerHai(hai, taux, bareme); return out({ hai, taux: r.taux, nv: r.nv, honos: r.honos }); }
    const r = netVendeurDepuisHai(hai, bareme);
    return out({ hai, nv: r.nv, honos: r.honos, taux: r.taux });
  }
  if (dernier === "nv") {
    if (!nv) return out({ nv, hai, taux, honos });
    if (tauxSaisi && taux) { const r = honorairesDepuisNv(nv, taux, bareme); return out({ nv, taux: r.taux, honos: r.honos, hai: nv + r.honos }); }
    const r = honorairesBareme(nv, bareme);
    return out({ nv, honos: r.honos, taux: r.taux, hai: nv + r.honos });
  }

  /* Un taux ou des honoraires viennent d'être saisis : l'ancre ne bouge pas,
     l'autre montant se déduit. */
  if (ancre === "nv" && nv) {
    if (dernier === "taux" && taux !== undefined) { const r = honorairesDepuisNv(nv, taux, bareme); return out({ nv, taux: r.taux, honos: r.honos, hai: nv + r.honos }); }
    if (dernier === "honos" && honos !== undefined) return out({ nv, honos, hai: nv + honos, taux: (honos / nv) * 100 });
  }
  if (hai) {
    if (dernier === "taux" && taux !== undefined) { const r = ventilerHai(hai, taux, bareme); return out({ hai, taux: r.taux, nv: r.nv, honos: r.honos }); }
    if (dernier === "honos" && honos !== undefined) { const n = hai - honos; return out({ hai, honos, nv: n, taux: n > 0 ? (honos / n) * 100 : undefined }); }
    /* Rien de saisi encore : le HAI seul renseigné se décline au barème. */
    if (!nv && !honos && !taux) { const r = netVendeurDepuisHai(hai, bareme); return out({ hai, nv: r.nv, honos: r.honos, taux: r.taux }); }
    return out({ nv, hai, taux, honos });
  }
  /* Sans HAI : on le fabrique depuis ce qu'on a. */
  if (nv && taux) { const r = honorairesDepuisNv(nv, taux, bareme); return out({ nv, taux: r.taux, honos: r.honos, hai: nv + r.honos }); }
  if (nv && honos) return out({ nv, honos, taux: (honos / nv) * 100, hai: nv + honos });
  if (nv) { const r = honorairesBareme(nv, bareme); return out({ nv, honos: r.honos, taux: r.taux, hai: nv + r.honos }); }
  return out({ nv, hai, taux, honos });
}

/* ------------------------------------------- Doctrine « charge des honoraires »

   Règle maison, dictée par le droit de préemption du locataire — et par rien
   d'autre. Le réflexe « lot occupé donc charge vendeur » est FAUX : sur les
   253 mandats du BO, 243 sont en charge acquéreur, et ce sont des immeubles
   de rapport loués. Vendre un immeuble multi-locataires EN BLOC n'ouvre aucun
   droit de préemption individuel : les honoraires restent charge acquéreur.

   Deux cas, et deux seulement, imposent la charge vendeur :

     • la vente À LA DÉCOUPE — chaque locataire est titulaire d'un droit de
       préemption sur son lot (loi du 31 décembre 1975, baux commerciaux) ;
     • l'immeuble MONO-LOCATAIRE vendu en bloc — le locataire unique préempte
       sur l'ensemble, c'est le cas où l'on se ferait avoir.

   Dans ces deux cas le prix notifié au locataire doit être le net vendeur non
   majoré : d'où la charge vendeur, qui laisse les honoraires dans le prix. */

export type Mode = "bloc" | "decoupe";

export const modeVente = (m: Record<string, unknown>): Mode =>
  m.vente_mode === "decoupe" ? "decoupe" : "bloc";

export type RegimeHonoraires = {
  /** Charge imposée par la doctrine, ou `null` si l'agent reste libre. */
  impose: "Vendeur" | null;
  /** Charge à appliquer, imposée ou choisie. */
  charge: "Vendeur" | "Acheteur";
  motif: string;
  /** Le mandat porte-t-il la clause préemption locataire (art. 4.3) ? */
  clauseLocataire: boolean;
  /** La direction est passée outre une charge imposée (#558). */
  force?: boolean;
  /** La charge que la doctrine aurait imposée, quand on est passé outre. */
  doctrine?: "Vendeur";
};

/**
 * Retour #558 : « sur ma session admin tu devrais me laisser un overright :
 * si quelque part on me dit que c'est pas permis, comme je suis admin je
 * décide ». Quand MAV force la charge acquéreur, la doctrine cède — le mandat
 * le garde (`Charge_forcee`) et l'écran rappelle ce qu'elle aurait imposé.
 */
export function regimeHonoraires(
  lots: Record<string, unknown>[],
  mode: Mode,
  choix: string | undefined,
  force?: boolean,
): RegimeHonoraires {
  const base = regimeDoctrine(lots, mode, choix);
  if (!force || !base.impose || choix !== "Acheteur") return base;
  return {
    impose: null,
    charge: "Acheteur",
    clauseLocataire: false,
    force: true,
    doctrine: base.impose,
    motif: `Charge acquéreur décidée par la direction, au-delà de la doctrine. Ce qu'elle disait : ${base.motif}`,
  };
}

function regimeDoctrine(
  lots: Record<string, unknown>[],
  mode: Mode,
  choix: string | undefined,
): RegimeHonoraires {
  const s = synthese(lots);
  if (mode === "decoupe") {
    return {
      impose: "Vendeur",
      charge: "Vendeur",
      clauseLocataire: true,
      motif:
        "Vente à la découpe : chaque locataire est titulaire d'un droit de préemption sur son lot. Le prix qui lui est notifié doit être le net vendeur non majoré — d'où la charge vendeur.",
    };
  }
  if (s.occupes === 1) {
    return {
      impose: "Vendeur",
      charge: "Vendeur",
      clauseLocataire: true,
      motif:
        "Immeuble mono-locataire vendu en bloc : le locataire unique préempte sur l'ensemble. Charge acquéreur, la notification tombe et les honoraires avec.",
    };
  }
  return {
    impose: null,
    charge: choix === "Vendeur" ? "Vendeur" : "Acheteur",
    clauseLocataire: false,
    motif:
      s.occupes > 1
        ? `Vente en bloc, ${s.occupes} locataires : aucun droit de préemption individuel, honoraires charge acquéreur comme d'usage. À vérifier tout de même — si l'acquéreur ne s'engage pas à proroger les baux d'habitation six ans, l'article 10-1 de la loi du 31 décembre 1975 rouvre un droit de préemption d'ensemble.`
        : "Immeuble libre de toute occupation : aucun droit de préemption, la charge se négocie librement.",
  };
}

/* ------------------------------------------- Vente directe au locataire

   Règle maison, dictée par MAV : « une réduction sur les honoraires concédée
   au vendeur, sans modification du prix de vente pour l'acquéreur. Si c'est
   300 k€ HAI dans le mandat avec 5 % d'honos TTC calculés sur le net vendeur
   à la charge vendeur, alors le locataire recevra une offre à 300 k€ et les
   propriétaires n'auront à verser que 4 % d'honos si on arrive à faire la
   vente avec eux directement. »

   Deux conséquences, et il faut les tenir toutes les deux :

     • le PRIX NE BOUGE PAS. C'est un point de droit autant que de commerce :
       sur un lot préemptable, le prix notifié au locataire est le net vendeur
       non majoré (§8.2 de la doctrine) ; le faire varier selon l'acheteur
       ouvrirait une discussion qu'on n'a pas envie d'avoir ;
     • la remise porte sur le TAUX, pas sur le montant. 5 % moins un cinquième
       font 4 %, appliqués au net vendeur recalculé à prix HAI constant. D'où
       un net vendeur qui MONTE : c'est bien le mandant qui empoche la remise.

   Sur l'exemple de MAV : 300 000 € HAI, 5 % → net 285 714 € et 14 286 € de
   commission ; à 4 % → net 288 462 € et 11 538 €. Le mandant gagne 2 748 €,
   l'acquéreur paie le même prix. */

/** La part d'honoraires abandonnée quand le locataire achète en direct. */
export const REMISE_LOCATAIRE = 0.2;

export type PrixRemise = {
  /** Taux réduit, en %. */
  taux: number;
  /** Honoraires TTC correspondants. */
  honos: number;
  /** Net vendeur, mécaniquement plus élevé — le prix HAI ne bouge pas. */
  nv: number;
  /** Ce que la remise rapporte au mandant. */
  gain: number;
};

/**
 * Le prix, si le locataire en place achète en direct.
 *
 * Rend `null` tant qu'on n'a pas de quoi calculer : sans prix HAI ni taux, il
 * n'y a rien à écrire dans le mandat — mieux vaut taire la clause que
 * l'imprimer avec des trous.
 */
export function venteDirecteLocataire(p: Prix): PrixRemise | null {
  const hai = p.hai && p.hai > 0 ? p.hai : undefined;
  const taux =
    p.taux && p.taux > 0
      ? p.taux
      : p.honos && p.nv && p.nv > 0
        ? (p.honos / p.nv) * 100
        : undefined;
  if (!hai || !taux) return null;

  const reduit = taux * (1 - REMISE_LOCATAIRE);
  const nv = hai / (1 + reduit / 100);
  const honos = hai - nv;
  const nvPlein = hai / (1 + taux / 100);
  return {
    taux: arrondi(reduit),
    honos: Math.round(honos),
    nv: Math.round(nv),
    gain: Math.round(nv - nvPlein),
  };
}

/* -------------------------------------------------------- Pièces & blocages */

export type Manque = { cle: string; label: string; onglet: string };

/**
 * Ce qui empêche de générer le mandat (retour #105). On ne bloque QUE sur ce
 * qui rend le document faux ou incomplet : identité des parties, pièces
 * justificatives, objet, prix, durée. Le reste est facultatif.
 */
export function manques(
  m: Record<string, unknown>,
  mandants: Mandant[],
  im: Record<string, unknown> | null,
  /* Les parcelles de la fiche (retour #204). La référence cadastrale a deux
     sources légitimes — la case du mandat, et l'onglet Emplacement qui fait
     foi quand il la connaît (retour #202). La réclamer alors qu'elle est déjà
     sur la fiche ferait dire à l'écran le contraire de ce qu'il affiche. */
  parcelles: Record<string, unknown>[] = [],
): Manque[] {
  const out: Manque[] = [];
  const push = (cle: string, label: string, onglet: string) => out.push({ cle, label, onglet });

  if (mandants.length === 0) push("mandants", "Aucun mandant renseigné", "Mandants");
  mandants.forEach((x, i) => {
    const qui = nomMandant(x);
    const rang = mandants.length > 1 ? ` (mandant ${i + 1})` : "";
    if (x.personne === "physique" && !(x.prenom && x.nom)) push(`m${i}-nom`, `Nom et prénom manquants${rang}`, "Mandants");
    if (x.personne === "morale" && !x.societe?.nom) push(`m${i}-rs`, `Raison sociale manquante${rang}`, "Mandants");
    /* Retour #210 : « il faut que le RCS et le capital soient obligatoires
       avant de passer à la suite ». Ce sont deux mentions que l'acte reprend
       mot pour mot — une société y est désignée par sa raison sociale, son
       capital et son immatriculation. */
    if (x.personne === "morale" && !x.societe?.rcs) push(`m${i}-rcs`, `RCS de ${x.societe?.nom ?? qui}`, "Mandants");
    if (x.personne === "morale" && !x.societe?.capital) push(`m${i}-cap`, `Capital social de ${x.societe?.nom ?? qui}`, "Mandants");
    /* L'adresse que l'acte imprime : celle de la personne physique, ou le
       SIÈGE de la société. On exigeait l'adresse personnelle du gérant, que
       le mandat n'écrit nulle part (retour du 21/09). */
    if (x.personne === "morale" && !x.societe?.siege) push(`m${i}-siege`, `Siège social de ${x.societe?.nom ?? qui}`, "Mandants");
    if (x.personne === "morale" && !(x.prenom && x.nom)) push(`m${i}-rep`, `Représentant de ${x.societe?.nom ?? qui}`, "Mandants");
    if (champsDuDocument(x).adresse && !x.adresse) push(`m${i}-adr`, `Adresse de ${qui}`, "Mandants");
    /* Retour #429 : « NIM c'est une société, c'est forcément la pièce
       d'identité du gérant ». */
    if (!x.cni) push(`m${i}-cni`, x.personne === "morale"
      ? `Pièce d'identité du représentant de ${x.societe?.nom ?? qui}${x.prenom || x.nom ? ` (${[x.prenom, x.nom].filter(Boolean).join(" ")})` : ""}`
      : `Pièce d'identité de ${qui}`, "Mandants");
    if (x.personne === "morale" && !x.kbis) push(`m${i}-kbis`, `Kbis de ${x.societe?.nom ?? qui}`, "Mandants");
  });

  if (!im) push("immeuble", "Aucun immeuble rattaché", "Objet");
  /* Retour #204 : « si on n'a pas le kbis, ni la carte d'identité du gérant ou
     de l'indivisaire, le numéro de parcelle etc., on ne peut pas le générer ».
     Les deux premiers étaient déjà exigés ci-dessus ; la parcelle manquait, et
     c'est elle qui désigne le bien vendu dans l'acte. */
  const cadastree = !!S(m.ref_cadastre) || parcelles.some((p) => !!S(p.ref_cadastre));
  if (!cadastree) push("cadastre", "Référence cadastrale", "Objet");
  if (!S(m.justif_propriete)) push("titre", "Titre de propriété", "Objet");
  if (!S(m.description)) push("descriptif", "Descriptif du bien", "Objet");
  if (!N(m.prix_nv)) push("prix", "Prix net vendeur", "Prix");
  if (!N(m.honos_ttc)) push("honos", "Montant des honoraires", "Prix");
  /* Mandat par lots : chaque lot doit avoir son prix (lot C). */
  const gl = lireGrilleMandat(m);
  if (gl && gl.sansPrix.length) push("prix_lots", `Prix ${gl.sansPrix.length > 1 ? "des lots" : "du lot"} ${gl.sansPrix.join(", ")}`, "Prix");
  if (!S(m.date_effet)) push("date", "Date de prise d'effet", "Conditions");
  if (!N(m["durée_tot_month"])) push("duree", "Durée du mandat", "Conditions");

  return out;
}

/**
 * Le mandat est-il figé, et pourquoi ?
 *
 * Attention au champ `locked` hérité de Bubble : il est posé sur presque tous
 * les mandats anciens, y compris un qui est encore « A rédiger ». S'y fier
 * seul verrouillait des mandats en cours de saisie. La vérité, c'est la
 * signature d'abord, le statut ensuite ; `locked` ne sert que de renfort sur
 * les statuts déjà terminaux.
 */
export function verrou(m: Record<string, unknown>): string | null {
  const statut = String(m.Statut ?? "");
  const enRedaction = statut === "Attente infos" || statut === "A rédiger";
  if (S(m.date_signature) || S(m.pdf_signed)) {
    const d = S(m.date_signature);
    return `Mandat signé${d ? ` le ${new Date(d).toLocaleDateString("fr-FR")}` : ""} — il n'est plus modifiable.`;
  }
  if (statut === "Annulé") return "Mandat annulé — il reste consultable, mais n'est plus modifiable.";
  if (statut === "Expiré") return "Mandat expiré — il n'est plus modifiable.";
  if (statut === "Vendu") return "Le bien est vendu sous ce mandat — il n'est plus modifiable.";
  if (m.locked === true && !enRedaction) return "Mandat verrouillé — il n'est plus modifiable.";
  return null;
}

/** Publication en ligne : oui par défaut, le vendeur peut la retirer. */
export const publicationWeb = (m: Record<string, unknown>) => m.publication_web_yn !== false;

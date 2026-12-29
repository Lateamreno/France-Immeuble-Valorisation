/**
 * Annonces pour les portails grand public — Leboncoin et SeLoger.
 *
 * MAV, 30/11/26 : « un texte spécifique pour SeLoger et Leboncoin (comme il
 * n'y a pas d'état locatif sur ces sites il faut qu'on indique l'état locatif,
 * le rendement, la TF, etc.) », « que le texte optimise notre SEO à chaque
 * fois et qu'il soit fait pour faire appeler le client », et « que la première
 * photo affiche le rendement directement sur la photo, en clair, sans être
 * trop grosse ».
 *
 * Ce module ne fait que CALCULER (pur, testé). Il part de la charge utile de
 * la diffusion (`lib/diffusion.ts`), qui est déjà nettoyée : ni nom de
 * locataire (§8.3), ni adresse au numéro. Rien de ce qui est écrit ici ne
 * peut donc en remettre.
 */
import { lignesLogement } from "./caracteristiques";
import { lireDpeAnnonce, mentionDepensesEnergie } from "./dpe-annonce";
import type { InfosLogement } from "./dossier-logement";
import type { ChargeUtile, LotAnnonce } from "../diffusion";

export type Portail = "lbc" | "seloger";

export const PORTAILS: Record<Portail, { nom: string; sous: string; titreMax: number; texteMax: number }> = {
  /* Leboncoin : 200 et 10 000 caractères, ce sont les limites de son schéma.
     SeLoger n'en publie aucune : celles-ci sont une prudence, pas une règle. */
  lbc: { nom: "Leboncoin", sous: "Le premier portail d'annonces en France", titreMax: 200, texteMax: 10000 },
  seloger: { nom: "SeLoger", sous: "Le portail immobilier", titreMax: 100, texteMax: 4000 },
};

/**
 * Ce bien a-t-il le droit d'être sur un portail grand public ? Mêmes règles
 * que le site et Plein Bail : un mandat de vente en cours qui autorise la
 * publication en ligne, et un bien commercialisé EN LIGNE (statut 6) ou sous
 * offre non acceptée (7). Le statut 5 — fichier clients — n'est jamais en
 * ligne ; dès l'offre acceptée (8 à 10), la vente (11) ou le retrait (0),
 * l'annonce sort.
 */
export function droitPortail(statutBien: unknown, mandatPermet: boolean, archivee = false): { ok: boolean; motif?: string } {
  if (archivee) return { ok: false, motif: "Fiche archivée." };
  if (!mandatPermet) return { ok: false, motif: "Pas de mandat de vente en cours qui autorise la publication en ligne." };
  const rang = parseInt(String(statutBien ?? ""), 10);
  if (rang === 6 || rang === 7) return { ok: true };
  if (rang === 5) return { ok: false, motif: "Commercialisé auprès du fichier clients (statut 5) : pas de publication en ligne avant le statut 6." };
  if (rang >= 8 && rang <= 10) return { ok: false, motif: "Offre acceptée : l'annonce sort des portails." };
  if (rang === 11) return { ok: false, motif: "Bien vendu." };
  if (rang === 0) return { ok: false, motif: "Bien retiré de la vente." };
  return { ok: false, motif: "Le bien n'est pas encore commercialisé." };
}

const N = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const S = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** « 1 250 000 € » — espaces ordinaires : un portail peut mal rendre une espace insécable. */
export function euros(n: number): string {
  return `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} €`;
}
export const pourcent = (n: number) => `${n.toFixed(1).replace(".", ",").replace(/,0$/, "")} %`;
/** « 2,0 % » : une décimale toujours, pour les trois rendements alignés (MAV, 16/12). */
export const pourcent1 = (n: number) => `${n.toFixed(1).replace(".", ",")} %`;

const DEPARTEMENTS: Record<string, string> = {
  "75": "Paris", "77": "Seine-et-Marne", "78": "Yvelines", "91": "Essonne",
  "92": "Hauts-de-Seine", "93": "Seine-Saint-Denis", "94": "Val-de-Marne", "95": "Val-d'Oise",
};

const ANNEXES = new Set(["cave", "parking", "parking_ext", "parking_ss", "box", "box_ss"]);

/** Le nom commun d'une annexe, pour « en relouant … et le box ». */
const annexeNom = (t: string) => (t === "cave" ? "cave" : t.startsWith("box") ? "box" : "parking");
const ARTICLE: Record<string, string> = { cave: "la cave", box: "le box", parking: "le parking" };
const PLURIEL: Record<string, string> = { cave: "caves", box: "box", parking: "parkings" };

/**
 * Ce que le rendement potentiel suppose, entre parenthèses (MAV, 16/12) :
 * « en relouant les 5 lots vides et le box, et en comptant 160 000 € de
 * travaux dans le prix ». Rien quand tout est loué et sans travaux. Le loyer
 * de marché des lots déjà loués n'est pas nommé : l'écart a souvent une autre
 * raison (MAV).
 */
export function commentPotentiel(ch: Pick<ChiffresAnnonce, "videsReloues" | "travaux">): string {
  const v = ch.videsReloues;
  const morceaux: string[] = [];
  if (v.lots === 1) morceaux.push("le lot vide");
  else if (v.lots > 1) morceaux.push(`les ${v.lots} lots vides`);
  for (const [k, n] of Object.entries(v.annexes)) morceaux.push(n === 1 ? ARTICLE[k] : `les ${n} ${PLURIEL[k]}`);
  const relouer = morceaux.length
    ? `en relouant ${morceaux.length > 1 ? `${morceaux.slice(0, -1).join(", ")} et ${morceaux[morceaux.length - 1]}` : morceaux[0]}`
    : "";
  const travaux = ch.travaux ? `en comptant ${euros(ch.travaux)} de travaux dans le prix` : "";
  if (relouer && travaux) return `${relouer}, et ${travaux}`;
  return relouer || travaux;
}

/** « 18 162 € par an (récupérable) », « (dont 8 000 € récupérables) », « (non récupérable) ». */
export function ligneTaxeFonciere(tf: number, recup = 0): string {
  const qui = recup >= tf ? "récupérable" : recup > 0 ? `dont ${euros(recup)} récupérables` : "non récupérable";
  return `${euros(tf)} par an (${qui})`;
}

const troisEnLigne = (r: TroisRendements) =>
  `${pourcent1(r.brut)} brut · ${pourcent1(r.net)} net · ${pourcent1(r.acteEnMain)} net acte en main`;

const TYPE_LOT: Record<string, string> = {
  habitation_t1: "Studio", habitation_t2: "T2", habitation_t3: "T3", habitation_t4: "T4",
  habitation_t5plus: "T5 et plus", habitation_maison: "Maison", commerce: "Local commercial",
  bureau: "Bureaux", hotel: "Hôtel", cave: "Cave", parking: "Parking", parking_ext: "Parking extérieur",
  parking_ss: "Parking en sous-sol", box: "Box", box_ss: "Box en sous-sol", autre: "Local",
};

export type ChiffresAnnonce = {
  prix?: number;
  /** Lots d'usage (logements, commerces, bureaux) : les caves et parkings à part. */
  lots: number;
  loues: number;
  annexes: number;
  surface?: number;
  /** Loyers en place, hors charges, par an. */
  loyersAn: number;
  /** Tout reloué au loyer de marché : loyer estimé du lot, à défaut le loyer en place. */
  loyersPotentielsAn: number;
  /** Loyers en place ÷ prix honoraires inclus, en %. */
  rendement?: number;
  /** Loyers potentiels ÷ (prix + travaux), en %. */
  rendementPotentiel?: number;
  taxeFonciere?: number;
  /** Part de la taxe foncière refacturée aux locataires (0 si rien n'est saisi). */
  taxeFonciereRecup?: number;
  /** Charges hors taxe foncière, part non récupérable. */
  charges?: number;
  /** Ce que le propriétaire garde à sa charge : taxe foncière non récupérable + autres charges non récupérables. */
  chargesNonRecup: number;
  /** Brut, net de charges non récupérables, net acte en main (7,5 % de frais) — les formules du dossier (lib/bo/rendements.ts). */
  rendementsActuels?: TroisRendements;
  rendementsPotentiels?: TroisRendements;
  /** Lots d'usage vides, et annexes vides qui ont un loyer potentiel : ce que le potentiel reloue. */
  videsReloues: { lots: number; annexes: Record<string, number> };
  travaux?: number;
  /** La meilleure et la pire lettre des lots renseignés. */
  dpe?: { meilleur: string; pire: string };
};

const arrondi1 = (v: number) => Math.round(v * 10) / 10;

export type TroisRendements = { brut: number; net: number; acteEnMain: number };

/** Frais d'acquisition du « acte en main » : 7,5 %, comme le dossier et l'estimation. */
const FRAIS_ACTE = 1.075;

export function chiffresAnnonce(c: ChargeUtile): ChiffresAnnonce {
  const usage = c.lots.filter((l) => !ANNEXES.has(l.type_lot));
  const loyersAn = c.lots.reduce((s, l) => s + (l.statut === "occupe" ? l.loyer_mensuel_hc ?? 0 : 0), 0) * 12;
  const loyersPot = c.lots.reduce((s, l) => s + (l.loyer_marche_estime ?? l.loyer_mensuel_hc ?? 0), 0) * 12;
  const prix = N(c.prix.prix_eur);
  const travaux = N(c.travaux.travaux_estimation_eur);
  const surface = usage.reduce((s, l) => s + (l.surface_carrez ?? l.surface_m2 ?? 0), 0);
  const lettres = [...new Set(c.lots.map((l) => l.dpe_lot).filter((d): d is string => !!d))].sort();
  /* Hors de 1 à 40 %, c'est une saisie fausse (loyer annuel dans la case du
     mois, prix oublié) : mieux vaut ne rien afficher qu'un chiffre absurde. */
  const plausible = (r: number | undefined) => (r !== undefined && r >= 1 && r <= 40 ? r : undefined);
  const tf = N(c.charges.taxe_fonciere_eur);
  const tfRecup = Math.min(N(c.charges.taxe_fonciere_recuperable_eur) ?? 0, tf ?? 0);
  const chargesNonRecup = Math.max(0, (tf ?? 0) - tfRecup) + (N(c.charges.charges_expl_eur) ?? 0);
  /* Trois rendements, ou aucun : un brut hors des clous (saisie fausse) emporte les deux autres. */
  const trois = (loyers: number, base: number): TroisRendements | undefined => {
    if (!(base > 0) || !(loyers > 0) || plausible(arrondi1((loyers / base) * 100)) === undefined) return undefined;
    return {
      brut: arrondi1((loyers / base) * 100),
      net: arrondi1(((loyers - chargesNonRecup) / base) * 100),
      acteEnMain: arrondi1(((loyers - chargesNonRecup) / (base * FRAIS_ACTE)) * 100),
    };
  };
  const annexesVides: Record<string, number> = {};
  for (const l of c.lots) {
    if (ANNEXES.has(l.type_lot) && l.statut !== "occupe" && (l.loyer_marche_estime ?? 0) > 0) {
      const k = annexeNom(l.type_lot);
      annexesVides[k] = (annexesVides[k] ?? 0) + 1;
    }
  }
  return {
    prix,
    lots: usage.length,
    loues: usage.filter((l) => l.statut === "occupe").length,
    annexes: c.lots.length - usage.length,
    surface: surface > 0 ? Math.round(surface) : undefined,
    loyersAn: Math.round(loyersAn),
    loyersPotentielsAn: Math.round(loyersPot),
    rendement: plausible(prix && loyersAn > 0 ? arrondi1((loyersAn / prix) * 100) : undefined),
    rendementPotentiel: plausible(prix && loyersPot > 0 ? arrondi1((loyersPot / (prix + (travaux ?? 0))) * 100) : undefined),
    taxeFonciere: tf,
    taxeFonciereRecup: tf ? tfRecup : undefined,
    charges: N(c.charges.charges_expl_eur),
    chargesNonRecup,
    rendementsActuels: prix ? trois(loyersAn, prix) : undefined,
    rendementsPotentiels: prix ? trois(loyersPot, prix + (travaux ?? 0)) : undefined,
    videsReloues: {
      lots: usage.filter((l) => l.statut !== "occupe" && (l.loyer_marche_estime ?? l.loyer_mensuel_hc ?? 0) > 0).length,
      annexes: annexesVides,
    },
    travaux,
    dpe: lettres.length ? { meilleur: lettres[0], pire: lettres[lettres.length - 1] } : undefined,
  };
}

/**
 * Ce qui s'écrit sur la première photo : le rendement potentiel (MAV, 04/12). Avant, le rendement en place d'abord ; un
 * immeuble vide n'en a pas, on affiche alors le potentiel, NOMMÉ comme tel —
 * un chiffre sur une photo est une publicité, il doit dire ce qu'il mesure.
 */
export function etiquettePhoto(ch: ChiffresAnnonce): { libelle: string; valeur: string } | undefined {
  /* MAV, 04/12 : « toujours mettre le rendement potentiel sur les annonces,
     pas le rendement actuel ». Il est nommé comme tel. */
  /* MAV, 15/12 (choix R2) : la photo dit « Rendement » seul — le chiffre reste
     le rendement potentiel, que le texte de l'annonce nomme comme tel. */
  if (ch.rendementPotentiel !== undefined) return { libelle: "Rendement", valeur: pourcent(ch.rendementPotentiel) };
  return undefined;
}

export type OptionsAnnonce = {
  /** Bien en copropriété vendu seul (local, logement) : ni « immeuble », ni « hors copropriété ». */
  enCopropriete?: boolean;
  /**
   * Vendu seul, en copropriété ou non : une maison de la vente au détail
   * (`vente_detail`, MAV, 28/12) n'est pas un immeuble. À défaut, vaut
   * `enCopropriete`.
   */
  venduSeul?: boolean;
  /** Le DPE saisi pour l'annonce (`dpe_annonce`) : ses dépenses d'énergie vont dans les mentions. */
  dpe?: unknown;
  /** Les caractéristiques du logement vendu seul (onglet « Le logement ») et le type de sa ligne. */
  logement?: { infos: InfosLogement; typeLot?: string };
  /** Le numéro de l'agent dans le corps du texte. Certains portails le refusent : à couper alors ici. */
  telephoneDansTexte?: boolean;
  /** Pas une seule adresse dans le texte (SeLoger les supprime, MAV, 16/12). */
  sansLien?: boolean;
};

/** Une maison, un appartement, un local vendu seul — pas un immeuble entier. */
export const venduSeul = (o: Pick<OptionsAnnonce, "enCopropriete" | "venduSeul">) => o.venduSeul ?? o.enCopropriete === true;

export type AnnoncePortail = {
  titre: string;
  texte: string;
  chiffres: ChiffresAnnonce;
  etiquette?: { libelle: string; valeur: string };
  /** Ce qu'il manque pour une annonce complète et conforme : à régler avant de publier. */
  manques: string[];
};

/** « le local », « l'appartement »… pour « réponse directe sur … » (17/12). */
function objetDuBien(t: string | undefined): string {
  if (t === "commerce") return "le local";
  if (t === "bureau") return "les bureaux";
  if (t === "habitation_maison") return "la maison";
  if (t?.startsWith("habitation_")) return "l'appartement";
  return "le bien";
}

export function natureDuBien(c: ChargeUtile, ch: ChiffresAnnonce, o: OptionsAnnonce): string {
  if (!venduSeul(o)) return "Immeuble de rapport";
  const premier = c.lots.find((l) => !ANNEXES.has(l.type_lot));
  const t = premier?.type_lot ?? "";
  const loue = ch.loues > 0 ? " loué" : "";
  if (t === "commerce") return `Murs de local commercial${ch.loues > 0 ? " loués" : ""}`;
  if (t === "bureau") return `Bureaux${ch.loues > 0 ? " loués" : ""}`;
  if (t === "habitation_maison") return `Maison${ch.loues > 0 ? " louée" : ""}`;
  if (t.startsWith("habitation_")) return `Appartement ${TYPE_LOT[t]}${loue}`;
  return `Local${loue}`;
}

/* L'article d'un département : « dans les Yvelines », « dans la Seine-Saint-Denis »,
   « dans l'Essonne », « dans le Val-d'Oise ». Avant le 15/12 : « dans l'Yvelines ». */
const DEP_PLURIEL = /^(Hauts-|Hautes-|Yvelines|Alpes-|Bouches-|Côtes-|Deux-|Landes|Ardennes|Vosges|Pyrénées-)/;
const DEP_FEMININ = new Set([
  "Seine-Saint-Denis", "Seine-et-Marne", "Seine-Maritime", "Somme", "Marne", "Haute-Marne", "Charente", "Charente-Maritime",
  "Corrèze", "Creuse", "Dordogne", "Drôme", "Gironde", "Loire", "Haute-Loire", "Loire-Atlantique", "Lozère", "Manche",
  "Mayenne", "Meuse", "Moselle", "Meurthe-et-Moselle", "Nièvre", "Sarthe", "Savoie", "Haute-Savoie", "Vendée", "Vienne",
  "Haute-Vienne", "Haute-Garonne", "Haute-Saône", "Saône-et-Loire", "Haute-Corse", "Corse-du-Sud", "Haute-Normandie",
  "Réunion", "Guadeloupe", "Martinique", "Guyane",
]);
export function dansLeDepartement(nom: string): string {
  if (DEP_PLURIEL.test(nom)) return `dans les ${nom}`;
  if (/^[AEIOUYHÉÈÊÎ]/i.test(nom) && !/^Haute/.test(nom)) return `dans l'${nom}`;
  if (DEP_FEMININ.has(nom)) return `dans la ${nom}`;
  return `dans le ${nom}`;
}

export function lieu(c: ChargeUtile): { ville: string; dep?: string; nomDep?: string } {
  const ville = S(c.bien.ville) ?? "Île-de-France";
  const cp = S(c.bien.code_postal);
  const dep = cp ? cp.slice(0, 2) : undefined;
  return { ville, dep, nomDep: dep ? DEPARTEMENTS[dep] : undefined };
}

const couper = (t: string, max: number) => (t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

export function titreAnnonce(c: ChargeUtile, ch: ChiffresAnnonce, portail: Portail, o: OptionsAnnonce = {}): string {
  const { ville, dep } = lieu(c);
  const bouts = [
    natureDuBien(c, ch, o),
    !venduSeul(o) && ch.lots > 1 ? `${ch.lots} lots` : undefined,
    ch.surface ? `${ch.surface} m²` : undefined,
    `${ville}${dep ? ` (${dep})` : ""}`,
    ch.rendementPotentiel !== undefined ? `rendement potentiel ${pourcent(ch.rendementPotentiel)}` : undefined,
  ].filter(Boolean);
  return couper(bouts.join(" - "), PORTAILS[portail].titreMax);
}

/* Une ligne courte par lot (MAV, 15/12 : « plus aéré ») :
   « • R+2 - T2 - 35m² - 890 € HC/mois (meublé) - DPE G »
   « • RDC - Studio - 25m² - Vide (750 € HC potentiel) - DPE C ». */
const BAIL_COURT: Record<string, string> = {
  nu_89: "nu", nu_48: "loi de 1948", meuble: "meublé", mobilite: "bail mobilité",
  commercial_369: "3/6/9", professionnel: "bail pro", derogatoire: "dérogatoire",
  civil: "bail civil", precaire: "précaire",
};

export function etageCourt(n: number | undefined): string | undefined {
  if (n === undefined || n === null || Number.isNaN(n)) return undefined;
  if (n === 0) return "RDC";
  if (n === -1) return "Sous-sol";
  return n < 0 ? `R${n}` : `R+${n}`;
}

export function ligneLot(l: LotAnnonce): string {
  const surface = l.surface_carrez ?? l.surface_m2;
  const bail = l.type_bail ? BAIL_COURT[l.type_bail] : undefined;
  const situation = l.statut === "occupe"
    ? `${l.loyer_mensuel_hc ? `${euros(l.loyer_mensuel_hc)} HC/mois` : "Loué"}${bail ? ` (${bail})` : ""}`
    : l.loyer_marche_estime ? `Vide (${euros(l.loyer_marche_estime)} HC potentiel)` : "Vide";
  return "• " + [
    etageCourt(l.etage),
    TYPE_LOT[l.type_lot] ?? "Local",
    surface ? `${String(Math.round(surface * 10) / 10).replace(".", ",")}m²` : undefined,
    situation,
    l.dpe_lot ? `DPE ${l.dpe_lot}` : undefined,
  ].filter(Boolean).join(" - ");
}

function annexes(c: ChargeUtile): string | undefined {
  const compte = new Map<string, number>();
  for (const l of c.lots) {
    if (!ANNEXES.has(l.type_lot)) continue;
    const nom = l.type_lot.startsWith("box") ? "box" : l.type_lot.startsWith("parking") ? "parking" : "cave";
    compte.set(nom, (compte.get(nom) ?? 0) + 1);
  }
  if (!compte.size) return undefined;
  const pluriel = (nom: string, n: number) => (n > 1 && nom !== "box" ? `${nom}s` : nom);
  return [...compte.entries()].map(([nom, n]) => `${n} ${pluriel(nom, n)}`).join(", ");
}

export function telephone(t: string | undefined): string | undefined {
  const d = (t ?? "").replace(/\D/g, "").replace(/^33/, "0");
  return d.length === 10 ? d.replace(/(\d{2})(?=\d)/g, "$1 ") : undefined;
}

/**
 * Le texte de l'annonce.
 *
 * Construit pour trois lecteurs à la fois : le moteur de recherche du portail
 * (la nature du bien, la ville et le département reviennent dans le titre, la
 * première phrase et le dernier paragraphe), l'investisseur pressé (les
 * chiffres en tête, l'état locatif ligne à ligne), et l'agent — tout le texte
 * mène à un seul geste : appeler.
 */
export function annoncePortail(c: ChargeUtile, portail: Portail, o: OptionsAnnonce = {}): AnnoncePortail {
  const ch = chiffresAnnonce(c);
  const { ville, dep, nomDep } = lieu(c);
  const cp = S(c.bien.code_postal);
  const nature = natureDuBien(c, ch, o);
  const usage = c.lots.filter((l) => !ANNEXES.has(l.type_lot));
  const manques: string[] = [];
  const P: string[] = [];

  /* 1. L'accroche : quoi, où, combien ça rapporte. */
  const occupation = ch.lots > 0
    ? ch.loues === ch.lots ? "entièrement loué" : ch.loues === 0 ? "libre de toute occupation" : `${ch.loues} lot${ch.loues > 1 ? "s" : ""} loué${ch.loues > 1 ? "s" : ""} sur ${ch.lots}`
    : undefined;
  P.push([
    `À vendre à ${ville}${cp ? ` (${cp})` : ""} : ${nature.toLowerCase()}`,
    !venduSeul(o) && ch.lots > 1 ? ` de ${ch.lots} lots` : "",
    ch.surface ? `, ${ch.surface} m²` : "",
    occupation ? `, ${occupation}` : "",
    ".",
    ch.rendementPotentiel !== undefined ? ` Rendement potentiel de ${pourcent(ch.rendementPotentiel)}, soit ${euros(ch.loyersPotentielsAn)} de loyers par an au loyer de marché.` : "",
  ].join(""));

  /* 2. Les chiffres, d'un coup d'œil. */
  /* MAV, 16/12 (texte validé) : prix HAI, loyers actuels et si loué à 100 %,
     travaux, puis les rendements actuel et potentiel au même format — brut,
     net, net acte en main —, le potentiel expliqué entre parenthèses ; la
     taxe foncière dit ce qui est récupérable. */
  const comment = commentPotentiel(ch);
  const cles = [
    ch.prix ? `Prix : ${euros(ch.prix)} HAI` : undefined,
    ch.loyersAn > 0 ? `Loyers actuels : ${euros(ch.loyersAn)} HC/an` : undefined,
    ch.loyersPotentielsAn > 0 && ch.loyersPotentielsAn !== ch.loyersAn ? `Loyers si loué à 100 % : ${euros(ch.loyersPotentielsAn)} HC/an` : undefined,
    ch.travaux ? `Travaux à prévoir : ${euros(ch.travaux)}` : undefined,
    ch.rendementsActuels ? `Rendement actuel : ${troisEnLigne(ch.rendementsActuels)}` : undefined,
    ch.rendementsPotentiels
      ? `Rendement potentiel : ${troisEnLigne(ch.rendementsPotentiels)}${comment ? ` (${comment})` : ""}`
      : undefined,
    ch.taxeFonciere ? `Taxe foncière : ${ligneTaxeFonciere(ch.taxeFonciere, ch.taxeFonciereRecup)}` : undefined,
    ch.charges ? `Charges non récupérables : ${euros(ch.charges)} par an` : undefined,
    N(c.bien.annee_construction) ? `Construction : ${N(c.bien.annee_construction)}` : undefined,
    /* MAV, 28/12 : « s'il n'y a pas de copropriété, on ne parle pas de
       copropriété ». Un bien vendu seul n'en dit rien ; l'immeuble entier garde
       sa ligne (pour un investisseur, la monopropriété est un argument). */
    !venduSeul(o) ? "Immeuble entier, hors copropriété : ni syndic, ni charges de copropriété" : undefined,
  ].filter(Boolean) as string[];
  if (cles.length) P.push(["L'ESSENTIEL", ...cles.map((x) => `• ${x}`)].join("\n"));

  /* 2 bis. Le logement vendu seul (28/12) : pièces, extérieurs, équipements.
     Ce que Leboncoin ne sait pas coder (exposition, état, chauffage) s'y lit. */
  if (venduSeul(o) && o.logement && usage.length === 1 && usage[0].type_lot.startsWith("habitation_")) {
    const lignes = lignesLogement(o.logement.infos, {
      typeLot: o.logement.typeLot,
      maison: usage[0].type_lot === "habitation_maison",
      etage: usage[0].etage,
      surfaceHabitable: usage[0].surface_carrez ?? usage[0].surface_m2,
      caves: c.lots.filter((l) => l.type_lot === "cave").length,
      parkings: c.lots.filter((l) => l.type_lot.startsWith("parking") || l.type_lot.startsWith("box")).length,
    });
    if (lignes.length) P.push([usage[0].type_lot === "habitation_maison" ? "LA MAISON" : "L'APPARTEMENT", ...lignes.map((x) => `• ${x}`)].join("\n"));
  }

  /* 3. L'état locatif, que ces portails n'ont pas : ligne à ligne, sans aucun nom.
     MAV, 28/12 : « il n'y a pas de locataire, on ne parle pas d'état locatif » —
     un logement vendu seul et libre n'a pas ce paragraphe. */
  const logementLibre = venduSeul(o) && usage.length === 1 && usage[0].type_lot.startsWith("habitation_") && ch.loues === 0;
  if (usage.length && !logementLibre) {
    /* Du rez-de-chaussée vers le haut (MAV, 15/12) ; un lot sans étage en dernier, l'ordre de l'état locatif départage. */
    const parEtage = usage.map((l, i) => ({ l, i })).sort((a, b) => (a.l.etage ?? 999) - (b.l.etage ?? 999) || a.i - b.i).map((x) => x.l);
    const lignes = parEtage.map((l) => ligneLot(l));
    const ann = annexes(c);
    P.push([venduSeul(o) && usage.length === 1 ? "SITUATION LOCATIVE" : "ÉTAT LOCATIF", ...lignes, ann ? `• Annexes : ${ann}` : undefined].filter(Boolean).join("\n"));
  }

  /* 4. Les travaux, s'il y en a : les taire ferait perdre l'appel suivant. */
  /* Le budget seul : le détail poste par poste est une raison d'appeler, et
     sept lignes de devis noient l'état locatif. */
  const tr = S(c.travaux.travaux_a_prevoir);
  /* Le montant est désormais dans L'essentiel (MAV, 16/12) : le paragraphe
     ne reste que pour des travaux décrits sans montant. */
  if (!ch.travaux && tr) P.push(`TRAVAUX À PRÉVOIR\n${tr}`);

  /* 5. Pour qui, et les mots que tapent les acheteurs. */
  /* MAV, 17/12 : un local commercial se dit comme tel, jusqu'à l'appel. */
  const local = venduSeul(o) && usage[0]?.type_lot === "commerce";
  /* Lot D (MAV, 18/12) : un logement vide de la vente au détail s'adresse à
     qui veut l'habiter autant qu'à un investisseur — pas de « murs à vendre ». */
  const logementVide = venduSeul(o) && (usage[0]?.type_lot ?? "").startsWith("habitation_") && ch.loues === 0;
  const objet = !venduSeul(o) ? "l'immeuble" : objetDuBien(usage[0]?.type_lot);
  P.push(
    logementVide
      ? `${usage[0]?.type_lot === "habitation_maison" ? "Maison" : "Appartement"} libre à vendre à ${ville}${nomDep && nomDep !== ville ? `, ${dansLeDepartement(nomDep)}` : ""}${dep ? ` (${dep})` : ""} : à habiter ou à louer.`
      : local
      ? `Murs commerciaux à vendre à ${ville}${nomDep && nomDep !== ville ? `, ${dansLeDepartement(nomDep)}` : ""}${dep ? ` (${dep})` : ""} : investissement locatif pour investisseur, SCI ou foncière, rendement lisible dès l'achat.`
      : venduSeul(o)
      ? `Un investissement locatif à ${ville}${nomDep && nomDep !== ville ? `, ${nomDep}` : ""} : murs à vendre, rendement lisible dès l'achat.`
      : `Un immeuble de rapport à vendre à ${ville}${nomDep && nomDep !== ville ? `, ${dansLeDepartement(nomDep)}` : ""}${dep ? ` (${dep})` : ""} : investissement locatif en bloc pour investisseur, SCI ou marchand de biens.`,
  );

  /* 6. L'appel : un nom, un numéro, et ce qu'il obtient en appelant. */
  const nom = S(c.contact.nom);
  const tel = o.telephoneDansTexte === false ? undefined : telephone(S(c.contact.telephone));
  P.push([
    logementVide
      ? o.enCopropriete
        ? "Le dossier complet (plans, diagnostics, copropriété, charges, taxe foncière) vous est envoyé sur simple appel."
        : "Le dossier complet (plans, diagnostics, taxe foncière) vous est envoyé sur simple appel."
      : local
      ? "Le dossier complet (bail, locataire, copropriété, diagnostics, taxe foncière) vous est envoyé sur simple appel."
      : "Le dossier complet (état locatif détaillé, baux, diagnostics, taxe foncière) vous est envoyé sur simple appel.",
    nom
      ? ` Contactez ${nom}, France Immeuble${tel ? `, au ${tel}` : ""} : réponse directe sur ${objet} et visite sur rendez-vous.`
      : " Contactez France Immeuble pour le recevoir et organiser une visite.",
    /* MAV, 15/12 : « dire à Paris, Île-de-France et France en général […] que ce
       soit martelé et que ça nous donne du bon SEO pour les immeubles à Paris ». */
    " France Immeuble est l'agence spécialiste de la vente d'immeubles à Paris, en Île-de-France et partout en France.",
  ].join(""));
  if (!nom) manques.push("Aucun agent sur la fiche : l'annonce n'a pas de nom à appeler.");
  if (o.telephoneDansTexte !== false && !tel) manques.push("L'agent n'a pas de portable : l'annonce n'a pas de numéro à appeler.");

  /* 7. Les mentions obligatoires d'une annonce d'agence. */
  /* MAV, 16/12 : « SeLoger supprime tous les liens qu'on peut mettre dans les
     annonces » — ni l'adresse de Géorisques, ni celle du barème chez lui. */
  const m = mentionsAnnonce(c, ch, { ...o, sansLien: o.sansLien ?? portail === "seloger" });
  manques.push(...m.manques);
  P.push(m.mentions.join("\n"));

  if (ch.rendementPotentiel === undefined && ch.loues > 0) manques.push("Des lots sont loués mais le rendement ne se calcule pas : vérifier les loyers et le prix.");

  return {
    titre: titreAnnonce(c, ch, portail, o),
    texte: couper(P.join("\n\n"), PORTAILS[portail].texteMax),
    chiffres: ch,
    etiquette: etiquettePhoto(ch),
    manques,
  };
}

/**
 * Les mentions obligatoires d'une publicité d'agence : prix et honoraires,
 * barème, DPE (et la mention F/G), Géorisques, numéro de mandat. Les mêmes
 * pour un portail et pour un réseau social — une publication est une
 * publicité comme une autre.
 */
export function mentionsAnnonce(c: ChargeUtile, ch: ChiffresAnnonce, o: OptionsAnnonce = {}): { mentions: string[]; manques: string[] } {
  const manques: string[] = [];
  const mentions: string[] = [];
  const honos = N(c.prix.honoraires_eur);
  if (ch.prix) {
    if (S(c.prix.honoraires_charge) === "vendeur") {
      mentions.push(`Prix : ${euros(ch.prix)}. Honoraires à la charge du vendeur.`);
    } else if (honos && honos > 0 && honos < ch.prix) {
      const hors = ch.prix - honos;
      mentions.push(
        `Prix : ${euros(ch.prix)} honoraires inclus, à la charge de l'acquéreur : ${pourcent(arrondi1((honos / hors) * 100))} TTC, soit ${euros(honos)}. Prix hors honoraires : ${euros(hors)}.`,
      );
    } else {
      mentions.push(`Prix : ${euros(ch.prix)} honoraires inclus.`);
      manques.push("Honoraires à la charge de l'acquéreur sans montant saisi : l'annonce doit donner le prix hors honoraires et le pourcentage.");
    }
  } else {
    manques.push("Aucun prix sur la fiche.");
  }
  if (S(c.prix.honoraires_bareme_url) && !o.sansLien) mentions.push(`Barème d'honoraires : ${S(c.prix.honoraires_bareme_url)}`);
  if (ch.dpe) mentions.push(ch.dpe.meilleur === ch.dpe.pire ? `DPE : ${ch.dpe.pire}.` : `DPE : de ${ch.dpe.meilleur} à ${ch.dpe.pire} selon les lots.`);
  /* Sans DPE sur les lots, rien n'est exigé (MAV, 15/12, d'après SeLoger le
     08/12 : « lettre + valeur, soit rien ») : la case reste vide. */
  /* Mention imposée aux annonces de logements classés F ou G. */
  const excessifs = [...new Set(c.lots.filter((l) => l.type_lot.startsWith("habitation_") && (l.dpe_lot === "F" || l.dpe_lot === "G")).map((l) => l.dpe_lot as string))].sort();
  if (excessifs.length) mentions.push(`Logement à consommation énergétique excessive : classe ${excessifs.join(" et ")}.`);
  /* Les dépenses annuelles d'énergie du DPE (MAV, 29/12) : mention imposée à
     toute annonce de logement. Un logement vendu seul sans elles est signalé. */
  const depenses = mentionDepensesEnergie(lireDpeAnnonce(o.dpe));
  if (depenses) mentions.push(depenses);
  else if (venduSeul(o) && c.lots.some((l) => l.type_lot.startsWith("habitation_"))) manques.push("Les dépenses annuelles d'énergie du DPE (minimum, maximum, année des prix) : mention obligatoire d'une annonce de logement. À saisir sous le DPE de l'annonce.");
  if (o.enCopropriete) manques.push("Bien en copropriété : l'annonce doit donner le nombre de lots de la copropriété, les charges annuelles du lot et les procédures en cours.");
  /* SeLoger : ni lien, ni phrase Géorisques (MAV, 16/12 : « enlève aussi la
     phrase Géorisques chez SeLoger »). Les autres la gardent, avec l'adresse. */
  if (!o.sansLien) mentions.push("Les informations sur les risques auxquels ce bien est exposé sont disponibles sur le site Géorisques : www.georisques.gouv.fr");
  if (S(c.prix.mandat_numero)) mentions.push(`Mandat n° ${S(c.prix.mandat_numero)}.`);
  return { mentions, manques };
}

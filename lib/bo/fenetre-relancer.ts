// La fenêtre « Relancer » du tableau de bord — les règles, sans réseau
// (CLAUDE.md §7.7, cadrage validé par MAV le 04/12, artifact « Relances et
// décisions »).
//
// Une colonne par message type ; chaque bien de l'agent est rangé d'office
// dans celle que le BO suggère, coché ou non ; l'agent coche, décoche, change
// de colonne, puis relit chaque message (étape 2) avant d'envoyer. Rien ne
// part sans son clic.
//
// Côté propriétaire, aucune colonne « Peut-on classer ? » : MAV, 04/12, « on
// ne classe jamais sans un non ferme ». La demande de classement ne vaut que
// pour les acquéreurs, à la 4e relance d'un dossier (colonne « Dossier envoyé »).
import { salutation } from "./victoire";
import { signatureMail } from "../signature";

export type TypeRelance = "dossier" | "point" | "avis" | "docs-appel" | "docs-vente";

/* MAV, 09/12 : « pour les messages à envoyer sur mandat et dossier, en général
   c'est un seul e-mail qui fait les deux ». Les deux lignes « Documents pour le
   mandat » et « Documents pour le dossier » n'en font plus qu'une, et l'e-mail
   a deux parties. Les messages déjà partis sous les anciens noms comptent
   comme celle-ci. */
const ANCIENS_DOCS = new Set(["docs-mandat", "docs-dossier"]);

export const TYPES_RELANCE: { k: TypeRelance; titre: string; desc: string; pour: "acquereurs" | "proprietaire" }[] = [
  { k: "dossier", titre: "Dossier envoyé, sans réponse", desc: "Acquéreurs relancés à J+2, +2, +3, +4 ouvrés ; la 4e demande si l'on peut classer.", pour: "acquereurs" },
  { k: "avis", titre: "Avis sur l'estimation", desc: "Estimation envoyée, pas de retour : J+2, J+7, J+15.", pour: "proprietaire" },
  { k: "point", titre: "Faire le point", desc: "Propriétaire sans nouvelles depuis un moment.", pour: "proprietaire" },
  { k: "docs-appel", titre: "Documents à réunir (après un appel)", desc: "Ce qu'il faut pour étudier l'immeuble.", pour: "proprietaire" },
  { k: "docs-vente", titre: "Documents pour le mandat et le dossier", desc: "OK pour vendre : un e-mail, une partie pour le mandat, une pour le dossier.", pour: "proprietaire" },
];

export const titreType = (k: TypeRelance) => TYPES_RELANCE.find((t) => t.k === k)?.titre ?? k;

/** Estimations envoyées : J+2, J+7, J+15 (jours calendaires), comme Victoire. */
export const DELAIS_AVIS = [2, 7, 15] as const;
/** Un propriétaire à qui l'on a écrit depuis moins de cinq jours n'est pas coché d'office. */
export const REPOS_PROPRIO = 5;
/** L'avis se demande dans le mois qui suit l'envoi ; au-delà, on fait le point. */
export const AVIS_JUSQU = 30;
/* « Faire le point » coché d'office entre trois semaines et deux mois sans
   nouvelles. Au-delà, le bien est rangé mais décoché : sur les vraies fiches
   (06/12), une quarantaine d'estimations anciennes partaient sinon d'un clic
   — et MAV prévoit pour elles l'estimation offerte chaque année. */
export const POINT_DES = 21;
export const POINT_JUSQU = 60;

export type Phase = "estimation" | "mandat" | "vente";
export const phaseDe = (statut: number): Phase => (statut >= 5 ? "vente" : statut === 4 ? "mandat" : "estimation");

/** Un message déjà parti au propriétaire depuis la fenêtre (fiche : `relances_proprio`). */
export type MessageProprio = { le: string; type: TypeRelance | "docs-mandat" | "docs-dossier"; objet?: string; par?: string };

export type FaitsBien = {
  statut: number;
  /** Mis en attente (date de relance pas atteinte) : l'agent a choisi d'attendre. */
  enAttente?: boolean;
  /** Confié à Victoire : c'est elle qui relance le propriétaire. */
  victoireEnCours?: boolean;
  proprioEmail?: boolean;
  /** Date d'envoi de la dernière estimation. */
  estimationLe?: string;
  /** Dernier e-mail reçu du propriétaire. */
  reponseProprioLe?: string;
  /** Dernier échange noté (suivi), formulaires exclus. */
  dernierEchangeLe?: string;
  messages: MessageProprio[];
  mandatSigne?: boolean;
  avecDossier?: boolean;
  /** Acquéreurs à relancer sur ce bien : dus aujourd'hui, et gardés (réponse, lien…). */
  acquereurs?: { dus: number; finales: number; gardes: number; auto: boolean };
};

export type Rangement = { type: TypeRelance; coche: boolean; situation: string; n?: number };

const t = (s?: string) => { const x = s ? Date.parse(s) : NaN; return Number.isFinite(x) ? x : undefined; };
const jours = (depuis: number, maintenant: number) => Math.floor((maintenant - depuis) / 86_400_000);
const jjmm = (ms: number) => new Date(ms).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" });
const pl = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** Les messages d'un type partis depuis une date. */
export const messagesDepuis = (m: MessageProprio[], type: TypeRelance, depuis?: number) =>
  m.filter((x) => (x.type === type || (type === "docs-vente" && ANCIENS_DOCS.has(x.type)))
    && (depuis === undefined || (t(x.le) ?? 0) >= depuis));

/**
 * La colonne que le BO suggère pour un bien, cochée ou non, et la ligne qui
 * dit pourquoi. `null` : rien à relancer (bien en attente, confié à Victoire,
 * sous offre, ou au tout début du parcours — un formulaire s'appelle, il ne se
 * relance pas).
 */
export function ranger(f: FaitsBien, maintenant: number): Rangement | null {
  const st = f.statut;
  if (st >= 7 || st <= 2) return null;
  if (st >= 5) {
    const a = f.acquereurs;
    if (!a || a.dus + a.gardes === 0) return null;
    const bouts = [
      a.dus ? `${pl(a.dus, "acquéreur")} à relancer${a.finales ? ` (dont ${a.finales} à la 4e, « puis-je classer ? »)` : ""}` : "",
      a.gardes ? `${a.gardes} gardé${a.gardes > 1 ? "s" : ""} par la machine (réponse, lien…)` : "",
    ].filter(Boolean);
    return { type: "dossier", coche: a.dus > 0, situation: bouts.join(" · ") };
  }
  if (f.enAttente || f.victoireEnCours) return null;

  const dernierMessage = Math.max(0, ...f.messages.map((m) => t(m.le) ?? 0));
  const auRepos = dernierMessage > 0 && jours(dernierMessage, maintenant) < REPOS_PROPRIO;
  const repos = auRepos ? ` — écrit le ${jjmm(dernierMessage)}` : "";
  const sansMail = f.proprioEmail ? "" : " — pas d'adresse e-mail du propriétaire";
  const peut = !auRepos && !!f.proprioEmail;

  if (st === 4) {
    if (f.mandatSigne && f.avecDossier) return null;
    const deja = messagesDepuis(f.messages, "docs-vente").length;
    return {
      type: "docs-vente", coche: peut && !deja,
      situation: `${f.mandatSigne ? "Mandat signé, dossier à monter" : "OK pour vendre, mandat et dossier à préparer"}${deja ? ", documents déjà demandés" : ""}${repos}${sansMail}`,
    };
  }

  /* Statut 3 : estimé. */
  const envoi = t(f.estimationLe);
  if (envoi !== undefined) {
    const rep = t(f.reponseProprioLe);
    if (rep !== undefined && rep >= envoi) {
      return { type: "point", coche: false, situation: `A répondu le ${jjmm(rep)} à l'estimation : à vous de voir${repos}${sansMail}` };
    }
    const faites = messagesDepuis(f.messages, "avis", envoi).length;
    const j = jours(envoi, maintenant);
    if (j > AVIS_JUSQU && faites < DELAIS_AVIS.length) return point(Math.max(envoi, t(f.dernierEchangeLe) ?? 0, dernierMessage), "Estimation envoyée");
    if (faites >= DELAIS_AVIS.length) {
      return { type: "point", coche: false, situation: `Estimation envoyée il y a ${j} j, ${faites} relances sans réponse${repos}${sansMail}` };
    }
    const due = j >= DELAIS_AVIS[faites];
    const rang = faites === 0 ? "1re" : `${faites + 1}e`;
    return {
      type: "avis", coche: peut && due, n: faites + 1,
      situation: `Estimation envoyée il y a ${pl(j, "jour")}${faites ? `, ${pl(faites, "relance")}` : ""}`
        + `${due ? "" : ` — trop tôt, la ${rang} à J+${DELAIS_AVIS[faites]}`}${repos}${sansMail}`,
    };
  }
  return point(Math.max(t(f.dernierEchangeLe) ?? 0, dernierMessage), "Estimé");

  function point(echange: number, debut: string): Rangement {
    if (!echange) return { type: "point", coche: false, situation: `${debut}, aucun échange noté${sansMail}` };
    const j = jours(echange, maintenant);
    return {
      type: "point", coche: peut && j >= POINT_DES && j <= POINT_JUSQU,
      situation: `${debut}, dernier échange il y a ${duree(j)}${j > POINT_JUSQU ? " — à vous de voir" : ""}${repos}${sansMail}`,
    };
  }
}

/** « 12 jours », « 3 mois », « 2 ans » : lisible d'un coup d'œil. */
const duree = (j: number) => (j < 60 ? pl(j, "jour") : j < 730 ? `${Math.round(j / 30)} mois` : pl(Math.round(j / 365), "an"));

/* ------------------------------------------------------ Les pièces */

export type Piece = { cle: string; libelle: string; auCoffre: boolean; groupe?: "mandat" | "dossier" };

type Modele = { cle: string; libelle: string; motif?: RegExp; seulement?: "copro" | "societe" | "personne" | "bureaux" };

/* MAV, 04/12, reformulé le 09/12 sur ses propres e-mails : « Kbis de la
   société ; justificatif d'identité du gérant ; justificatif de propriété
   (attestation ou acte de vente) ». */
const MANDAT: Modele[] = [
  { cle: "kbis", libelle: "Le K-bis de la société", motif: /k-?\s?bis/i, seulement: "societe" },
  { cle: "gerant", libelle: "Un justificatif d'identité du gérant", motif: /identit|\bcni\b|passeport/i, seulement: "societe" },
  { cle: "identite", libelle: "Un justificatif d'identité de chaque propriétaire", motif: /identit|\bcni\b|passeport/i, seulement: "personne" },
  { cle: "titre", libelle: "Un justificatif de propriété (attestation ou acte de vente)", motif: /acte\s+(de\s+)?(propri|vente|notari|authentique)|attestation\s+de\s+propri|titre\s+de\s+propri/i },
  /* MAV, 09/12 : « Le prix net vendeur dans l'état (j'avais noté 1.9 M€) » —
     le prix est celui de la fiche, quand il y en a un. */
  { cle: "prix-nv", libelle: "Le prix net vendeur dans l'état" },
];

/** « 1,9 M€ », « 850 k€ » : comme on l'écrit dans un e-mail. */
export function prixCourt(n?: number): string | undefined {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return undefined;
  const fr = (x: number, d: number) => x.toLocaleString("fr-FR", { maximumFractionDigits: d });
  return n >= 1_000_000 ? `${fr(n / 1_000_000, 2)} M€` : n >= 1000 ? `${fr(Math.round(n / 1000), 0)} k€` : `${fr(n, 0)} €`;
}

/* MAV, 04/12, complété le 09/12 par ses propres e-mails (taxe sur les bureaux,
   charges annuelles, photos prises lors d'une visite). */
const DOSSIER: Modele[] = [
  { cle: "etat-locatif", libelle: "Les surfaces Carrez et le loyer hors charges de chaque lot", motif: /[ée]tat\s+locatif/i },
  { cle: "baux", libelle: "Les baux", motif: /\bbaux\b|\bbail\b/i },
  { cle: "diagnostics", libelle: "Les diagnostics", motif: /diagnostic|\bdpe\b|\bddt\b|amiante|plomb/i },
  { cle: "taxe-fonciere", libelle: "La dernière taxe foncière (recto verso)", motif: /taxe\s+fonci|\btf\s?20\d\d/i },
  { cle: "taxe-bureaux", libelle: "La dernière taxe sur les bureaux", motif: /taxe\s+(sur\s+les\s+)?bureau|\btb\s?20\d\d/i, seulement: "bureaux" },
  { cle: "charges", libelle: "Idéalement, le montant des charges annuelles (eau, électricité, entretien, nettoyage…)" },
  { cle: "plans", libelle: "Les plans", motif: /\bplans?\b/i },
  { cle: "photos", libelle: "Des photos (que nous pouvons aussi prendre lors d'une visite, si les lots occupés se visitent)" },
  { cle: "quittances", libelle: "Les dernières quittances, si vous en avez", motif: /quittance/i },
  { cle: "reglement", libelle: "Le règlement de copropriété", motif: /r[èe]glement\s+de\s+copro|état\s+descriptif|\bEDD\b/i, seulement: "copro" },
  { cle: "pv-ag", libelle: "Le dernier procès-verbal d'assemblée générale", motif: /\bpv\b|proc[èe]s[\s-]verbal|assembl[ée]e\s+g[ée]n[ée]rale|\bAGO?\b/i, seulement: "copro" },
  { cle: "appel-fonds", libelle: "Le dernier appel de fonds", motif: /appel\s+de\s+fonds/i, seulement: "copro" },
  { cle: "regularisation", libelle: "Idéalement, la dernière régularisation des charges", motif: /r[ée]gularisation/i, seulement: "copro" },
];

/**
 * Les pièces à demander, dans l'ordre de MAV. Ce qui est déjà au coffre (reconnu
 * au nom du fichier) arrive décoché — MAV, 04/12. « Après un appel » demande
 * ce qu'il faut pour étudier l'immeuble : la liste du dossier. « Mandat et
 * dossier » réunit les deux listes, chacune dans sa partie ; le mandat déjà
 * signé, il ne reste que le dossier.
 */
export function piecesDemandees(
  type: TypeRelance,
  bien: { copro?: boolean; societe?: boolean; bureaux?: boolean; mandatSigne?: boolean; prixNv?: number },
  documents: string[],
): Piece[] {
  const garder = (m: Modele) => !m.seulement
    || (m.seulement === "copro" && bien.copro)
    || (m.seulement === "societe" && bien.societe)
    || (m.seulement === "personne" && !bien.societe)
    || (m.seulement === "bureaux" && bien.bureaux);
  const prix = prixCourt(bien.prixNv);
  const vers = (groupe?: "mandat" | "dossier") => (m: Modele): Piece => ({
    cle: m.cle, libelle: m.cle === "prix-nv" && prix ? `${m.libelle} (j'avais noté ${prix})` : m.libelle, auCoffre: !!m.motif && documents.some((d) => m.motif!.test(d)), ...(groupe ? { groupe } : {}),
  });
  if (type === "docs-appel") return DOSSIER.filter(garder).map(vers());
  if (type !== "docs-vente") return [];
  return [
    ...(bien.mandatSigne ? [] : MANDAT.filter(garder).map(vers("mandat"))),
    ...DOSSIER.filter(garder).map(vers("dossier")),
  ];
}

/* ------------------------------------------------------ Les messages */

export type ContexteProprio = {
  civilite?: string;
  nom?: string;
  ville?: string;
  /** L'adresse du bien, pour l'objet de la demande de documents (#683). */
  adresse?: string;
  statut: number;
  agentPrenom?: string;
  agentNom?: string;
  agentTel?: string;
  estimationLe?: string;
  /** Rang de la relance « avis » (1 à 3). */
  n?: number;
};

const leJour = (s?: string) => {
  const x = t(s);
  return x === undefined ? undefined
    : new Date(x).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Europe/Paris" }).replace(/^1 /, "1er ");
};

/**
 * Le message type, tel qu'il arrive à l'étape 2 — l'agent le retouche avant
 * l'envoi, sans changer le modèle (seul MAV modifie les modèles, 04/12).
 * `pieces` : les libellés cochés, pour les trois demandes de documents.
 */
export const ENTETE_MANDAT = "Pour le mandat, qui nous permettra de présenter le bien à nos clients :";
export const ENTETE_DOSSIER = "Pour la constitution du dossier :";

export function messageProprio(
  type: TypeRelance, c: ContexteProprio,
  pieces: (string | { libelle: string; groupe?: "mandat" | "dossier" })[] = [],
): { objet: string; corps: string } {
  const ville = c.ville?.trim();
  const imm = `votre immeuble${ville ? ` de ${ville}` : ""}`;
  const lignes: string[] = [salutation(c), ""];
  let objet = `${imm.charAt(0).toUpperCase()}${imm.slice(1)}`;
  const libelles = pieces.map((p) => (typeof p === "string" ? p : p.libelle));
  /* #684 (MAV, 16/12) : plus de phrase « en pièces jointes ou par un lien » — « ça paraît logique ». */
  const liste = () => {
    lignes.push(...(libelles.length ? libelles.map((p) => `- ${p}`) : ["- (aucune pièce cochée)"]), "");
  };
  switch (type) {
    case "avis": {
      const n = c.n ?? 1;
      const quand = leJour(c.estimationLe);
      objet = `${n > 1 ? "Re : " : ""}L'estimation de ${imm}`;
      if (n <= 1) {
        lignes.push(
          `Je reviens vers vous au sujet de l'estimation de ${imm}, que je vous ai adressée${quand ? ` le ${quand}` : ""}. L'avez-vous bien reçue ?`,
          "",
          "Votre avis m'intéresse : je me tiens à votre disposition pour en échanger et faire le point avec vous, au moment qui vous convient.",
        );
      } else if (n === 2) {
        lignes.push(
          `Avez-vous pu prendre connaissance de l'estimation de ${imm} ?`,
          "",
          "Je serais heureux d'avoir votre avis et d'en discuter avec vous. Un simple retour à ce message suffit pour convenir d'un moment.",
        );
      } else {
        lignes.push(
          `Je me permets de revenir vers vous au sujet de l'estimation de ${imm}.`,
          "",
          "Si votre projet a évolué, n'hésitez pas à me le dire. Je reste à votre disposition pour en parler, aujourd'hui comme plus tard.",
        );
      }
      break;
    }
    case "point":
      if (c.statut >= 5) {
        objet = `La commercialisation de ${imm}`;
        lignes.push(
          `Je souhaitais faire le point avec vous sur la commercialisation de ${imm} : les retours des acquéreurs, les visites et la suite à donner.`,
          "",
          "Seriez-vous disponible cette semaine pour un échange, par téléphone ou de vive voix ?",
        );
      } else {
        lignes.push(
          `Je me permets de revenir vers vous au sujet de ${imm}. Où en est votre réflexion ?`,
          "",
          "Je serais heureux de faire le point avec vous, par téléphone ou de vive voix, au moment qui vous convient. Un simple retour à ce message suffit pour convenir d'un créneau.",
        );
      }
      break;
    case "docs-appel":
      /* #683 (MAV, 16/12) : « RE : Demande de documents pour estimation de votre immeuble sis <adresse> ». */
      objet = `RE : Demande de documents pour estimation de votre immeuble${c.adresse?.trim() ? ` sis ${c.adresse.trim()}` : ville ? ` de ${ville}` : ""}`;
      lignes.push(`Suite à notre échange téléphonique, voici les documents qui me permettront d'étudier ${imm} :`, "");
      liste();
      break;
    case "docs-vente": {
      /* MAV, 09/12 : un seul e-mail, une partie pour le mandat, une pour le
         dossier — mot pour mot le modèle qu'il a écrit. */
      const groupe = (g: "mandat" | "dossier") => pieces
        .filter((p) => typeof p !== "string" && p.groupe === g)
        .map((p) => `- ${(p as { libelle: string }).libelle}`);
      const mandat = groupe("mandat");
      const dossier = groupe("dossier");
      objet = `Documents pour la mise en vente — ${imm}`;
      lignes.push(`Suite à notre rendez-vous, vous trouverez ci-après les éléments dont nous aurons besoin pour la mise en vente de ${imm}.`, "");
      if (mandat.length) lignes.push(ENTETE_MANDAT, "", ...mandat, "");
      if (dossier.length) lignes.push(ENTETE_DOSSIER, "", ...dossier, "");
      if (!mandat.length && !dossier.length) lignes.push("- (aucune pièce cochée)", "");
      break;
    }
    case "dossier":
      break;
  }
  /* Une seule signature partout (MAV, 10/12) : « Cordialement », Prénom NOM,
     France Immeuble, téléphone à espaces. */
  if (lignes[lignes.length - 1] !== "") lignes.push("");
  lignes.push(...signatureMail({ nom: [c.agentPrenom, c.agentNom].filter(Boolean).join(" "), tel: c.agentTel }));
  return { objet, corps: lignes.join("\n") };
}

/* ------------------------------------------------------ Cocher une pièce */

/**
 * Une case cochée ou décochée ajoute ou retire sa ligne dans un message déjà
 * retouché, sans toucher au reste du texte (MAV, 09/12 : « que les lignes
 * s'ajoutent ou s'enlèvent quand je coche ou décoche »). La ligne prend sa
 * place parmi ses voisines ; une partie qui se vide perd son titre, une partie
 * qui renaît le retrouve.
 */
export function basculerPiece(
  corps: string,
  ordre: { libelle: string; groupe?: "mandat" | "dossier" }[],
  piece: { libelle: string; groupe?: "mandat" | "dossier" },
  coche: boolean,
): string {
  const L = corps.split("\n");
  const ligne = (p: { libelle: string }) => `- ${p.libelle}`;
  const entete = (g?: "mandat" | "dossier") => (g === "mandat" ? ENTETE_MANDAT : g === "dossier" ? ENTETE_DOSSIER : undefined);
  const ici = (x: string) => L.findIndex((l) => l.trim() === x);
  if (!coche) {
    const i = ici(ligne(piece));
    if (i < 0) return corps;
    L.splice(i, 1);
    const h = entete(piece.groupe);
    const j = h ? ici(h) : -1;
    if (j >= 0) {
      let k = j + 1;
      while (k < L.length && !L[k].trim()) k++;
      if (!L[k]?.trim().startsWith("- ")) L.splice(j, k - j); // le titre et ses blancs
    }
    return L.join("\n");
  }
  if (ici(ligne(piece)) >= 0) return corps;
  const memes = ordre.filter((p) => p.groupe === piece.groupe);
  const rang = memes.findIndex((p) => p.libelle === piece.libelle);
  for (let r = rang - 1; r >= 0; r--) {
    const i = ici(ligne(memes[r]));
    if (i >= 0) { L.splice(i + 1, 0, ligne(piece)); return L.join("\n"); }
  }
  for (let r = rang + 1; r < memes.length; r++) {
    const i = ici(ligne(memes[r]));
    if (i >= 0) { L.splice(i, 0, ligne(piece)); return L.join("\n"); }
  }
  const h = entete(piece.groupe);
  const j = h ? ici(h) : -1;
  if (j >= 0) {
    let k = j + 1;
    while (k < L.length && !L[k].trim()) k++;
    L.splice(k, 0, ligne(piece));
    return L.join("\n");
  }
  /* Rien où l'accrocher : la partie renaît avant la suivante, sinon avant la
     formule de politesse. */
  const vide = ici("- (aucune pièce cochée)");
  if (vide >= 0) L.splice(vide, 1);
  let avant = piece.groupe === "mandat" ? ici(ENTETE_DOSSIER) : -1;
  if (avant < 0) avant = L.findIndex((l) => /^(bien )?cordialement,?$/i.test(l.trim()) || l.startsWith("Vous pouvez me les adresser"));
  if (avant < 0) avant = L.length;
  const bloc = h ? [h, "", ligne(piece), ""] : [ligne(piece), ""];
  L.splice(avant, 0, ...bloc);
  return L.join("\n");
}

/**
 * Les demandes de devis aux intervenants d'une découpe, et la demande de
 * renseignements d'urbanisme à la mairie (lot C — modèles n° 1 à 5 et 7 du
 * dossier « Mise en copropriété — 55 rue Volant », remis par MAV le 18/12).
 *
 * Le texte de MAV, mot pour mot autant que possible ; ce qui était propre à
 * Nanterre (années de travaux, chauffage, indivision à trois) vient de la
 * fiche quand le BO le sait, et disparaît sinon. Les messages partent de la
 * boîte de l'agent, France Immeuble coordonnant pour le compte du
 * propriétaire (« Les envois partent […] avec pouvoir, de France
 * Immeuble »). Le modèle n° 6 (locataires) est le courrier d'information de
 * l'écran Locataires. Pur et testé.
 */
import type { Poste } from "./devis-operation";

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const N = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(S(v).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

export type DescriptionImmeuble = {
  rue: string;
  cp: string;
  ville: string;
  cadastre?: string;
  zonePlu?: string;
  annee?: number;
  logements: number;
  /** « 3 T3 et 6 T2 ». */
  typologies?: string;
  carrezLogements?: number;
  commerces: number;
  carrezCommerces?: number;
  solCommerces?: number;
  bureaux: number;
  caves: number;
  parkings: number;
  carrez?: number;
  sol?: number;
  /** Lots principaux occupés, et logements loués. */
  occupes: number;
  logementsLoues: number;
  /** « l'indivision BOURICHON », « Monsieur Jean DUPONT », « la société X ». */
  proprietaire: string;
  /** Plusieurs propriétaires indivis : la question des pouvoirs au notaire. */
  indivisaires?: number;
};

const ANNEXES = /^(cave|parking|box)$/i;
const estAnnexe = (l: Record<string, unknown>) => ["Cave", "Parking", "Annexe"].includes(S(l.Destination)) || ANNEXES.test(S(l.Type_lot));
const nombre = (n: number, un: string, des = `${un}s`) => `${n} ${n > 1 ? des : un}`;
const m2 = (n: number) => `${Math.round(n).toLocaleString("fr-FR").replace(/\u202f/g, " ")} m²`;
const joindre = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} et ${xs[xs.length - 1]}`);

/** La composition de l'immeuble d'après son état locatif. */
export function decrireImmeuble(
  im: Record<string, unknown>,
  lots: Record<string, unknown>[],
  extra: { cadastre?: string; proprietaire: string; indivisaires?: number; zonePlu?: string },
): DescriptionImmeuble {
  const actifs = lots.filter((l) => l.archived !== true);
  const principaux = actifs.filter((l) => !estAnnexe(l));
  const annexes = actifs.filter(estAnnexe);
  const dest = (l: Record<string, unknown>) => S(l.Destination);
  const logements = principaux.filter((l) => dest(l) === "Logement");
  const commerces = principaux.filter((l) => dest(l) === "Commerce");
  const bureaux = principaux.filter((l) => dest(l) === "Bureau");
  const typo = new Map<string, number>();
  for (const l of logements) {
    const t = S(l.Type_lot) || "logement";
    typo.set(t, (typo.get(t) ?? 0) + 1);
  }
  const typologies = [...typo.entries()]
    .sort((a, b) => b[0].localeCompare(a[0], "fr", { numeric: true }))
    .map(([t, n]) => `${n} ${t}`);
  const occupe = (l: Record<string, unknown>) => N(l.loyer) > 0 || (!!S(l.Type_bail) && !["Vide", "n.c.", "Rattaché à un lot"].includes(S(l.Type_bail)));
  const somme = (ls: Record<string, unknown>[], k: string) => ls.reduce((t, l) => t + N(l[k]), 0);
  const annee = N(im.year_constru);
  return {
    rue: [S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" "),
    cp: S(im.adresse_zipcode), ville: S(im.adresse_ville),
    cadastre: S(extra.cadastre) || undefined, zonePlu: S(extra.zonePlu) || undefined,
    annee: annee > 1500 && annee < 2100 ? annee : undefined,
    logements: logements.length,
    typologies: typologies.length > 1 || (typologies.length === 1 && !/logement/.test(typologies[0])) ? joindre(typologies) : undefined,
    carrezLogements: somme(logements, "surface_carrez") || undefined,
    commerces: commerces.length,
    carrezCommerces: somme(commerces, "surface_carrez") || undefined,
    solCommerces: somme(commerces, "surface_sol") || undefined,
    bureaux: bureaux.length,
    caves: annexes.filter((l) => /cave/i.test(`${dest(l)} ${S(l.Type_lot)}`)).length,
    parkings: annexes.filter((l) => /parking|box/i.test(`${dest(l)} ${S(l.Type_lot)}`)).length,
    carrez: N(im.surface_carrez) || somme(principaux, "surface_carrez") || undefined,
    sol: N(im.surface_sol) || somme(principaux, "surface_sol") || undefined,
    occupes: principaux.filter(occupe).length,
    logementsLoues: logements.filter(occupe).length,
    proprietaire: extra.proprietaire,
    indivisaires: extra.indivisaires,
  };
}

/** Le nombre de lots à créer : les lots principaux et leurs annexes. */
export const lotsACreer = (d: DescriptionImmeuble) => d.logements + d.commerces + d.bureaux + d.caves + d.parkings;
const principaux = (d: DescriptionImmeuble) => d.logements + d.commerces + d.bureaux;

/** « 9 appartements, 2 locaux commerciaux, 9 caves et 9 parkings ». */
function composition(d: DescriptionImmeuble): string {
  return joindre([
    d.logements ? nombre(d.logements, "appartement") : "",
    d.commerces ? nombre(d.commerces, "local commercial", "locaux commerciaux") : "",
    d.bureaux ? nombre(d.bureaux, "local de bureaux", "locaux de bureaux") : "",
    d.caves ? nombre(d.caves, "cave") : "",
    d.parkings ? nombre(d.parkings, "parking") : "",
  ].filter(Boolean));
}

const surfaces = (d: DescriptionImmeuble) => [d.carrez ? `${m2(d.carrez)} carrez` : "", d.sol ? `${m2(d.sol)} au sol` : ""].filter(Boolean).join(", ");
const adresse = (d: DescriptionImmeuble) => `${d.rue}${d.rue ? ", " : ""}${d.cp} ${d.ville}`.trim();
const lieu = (d: DescriptionImmeuble) => `${d.rue}${d.rue ? ", " : ""}${d.ville}${d.cp ? ` (${d.cp})` : ""}`;
const cadastre = (d: DescriptionImmeuble) => (d.cadastre ? `, cadastré ${d.cadastre}` : "");
const pourLeCompte = (d: DescriptionImmeuble) =>
  `France Immeuble coordonne, pour le compte de ${d.proprietaire}, propriétaire de l'immeuble sis ${lieu(d)}${cadastre(d)}`;
const avant1997 = (d: DescriptionImmeuble) => (d.annee !== undefined ? d.annee < 1997 : true);

export type Demande = { objet: string; corps: string };

/**
 * Le message d'un poste, sans la signature (la signature commune de l'agent
 * s'ajoute à l'ouverture de la fenêtre d'e-mail).
 */
export function demandeDevis(poste: Poste, d: DescriptionImmeuble): Demande {
  const ou = `${d.rue ? `${d.rue}, ` : ""}${d.cp} ${d.ville}`.trim();
  const nLots = lotsACreer(d);
  const lots = `${nLots > 1 ? "environ " : ""}${nombre(nLots, "lot")}`;
  const surf = surfaces(d);
  const occupe = d.occupes > 0;

  if (poste === "geometre") {
    const liste = [
      d.logements ? `- ${nombre(d.logements, "appartement")}${d.typologies ? ` (${d.typologies})` : ""}${d.carrezLogements ? `, pour environ ${m2(d.carrezLogements)} carrez` : ""} ;` : "",
      d.commerces ? `- ${nombre(d.commerces, "local commercial", "locaux commerciaux")}${d.carrezCommerces || d.solCommerces ? ` (environ ${[d.carrezCommerces ? `${m2(d.carrezCommerces)} carrez` : "", d.solCommerces ? `${m2(d.solCommerces)} au sol` : ""].filter(Boolean).join(", ")})` : ""} ;` : "",
      d.bureaux ? `- ${nombre(d.bureaux, "local de bureaux", "locaux de bureaux")} ;` : "",
      d.caves || d.parkings ? `- ${joindre([d.caves ? nombre(d.caves, "cave") : "", d.parkings ? nombre(d.parkings, "emplacement de stationnement", "emplacements de stationnement") : ""].filter(Boolean))} ;` : "",
    ].filter(Boolean);
    const mixte = d.logements > 0 && d.commerces + d.bureaux > 0;
    return {
      objet: `Demande de devis — État descriptif de division et plans — Immeuble ${adresse(d)}`,
      corps: [
        "Madame, Monsieur,",
        "",
        `${pourLeCompte(d)}, sa mise en copropriété en vue d'une vente par lots.`,
        "",
        `L'immeuble${d.annee ? `, construit en ${d.annee},` : ""} se compose de :`,
        ...liste,
        `soit ${lots} à créer${surf ? `, pour une surface totale de ${surf}` : ""}.`,
        "",
        "Nous souhaitons recevoir votre devis pour la mission suivante :",
        "1. Relevé des existants et établissement des plans de division par niveau ;",
        `2. Établissement du projet d'état descriptif de division — désignation des lots, plans et calcul des tantièmes${mixte ? ", incluant des grilles de charges générales et de charges spéciales (habitation / commerces)" : ""} — destiné à être repris en la forme authentique par notre notaire ;`,
        "3. Attestations de superficie loi Carrez pour chacun des lots destinés à la vente.",
        "",
        "Un diagnostic technique global sera réalisé en parallèle par un diagnostiqueur, et le règlement de copropriété sera rédigé par notre notaire sur la base de vos livrables.",
        "",
        `Merci de nous préciser vos honoraires, vos délais d'intervention et vos besoins d'accès${occupe ? " (l'immeuble est occupé)" : ""}.`,
        "",
        "Nous restons à votre disposition pour organiser une visite.",
      ].join("\n"),
    };
  }

  if (poste === "diagnostiqueur") {
    const parLot = [d.logements ? nombre(d.logements, "appartement") : "", d.commerces ? nombre(d.commerces, "local commercial", "locaux commerciaux") : "", d.bureaux ? nombre(d.bureaux, "local de bureaux", "locaux de bureaux") : ""].filter(Boolean).join(" + ");
    return {
      objet: `Demande de devis — DTG (avec projet de PPT intégré) et diagnostics de vente par lot — ${ou}`,
      corps: [
        "Madame, Monsieur,",
        "",
        `${pourLeCompte(d)}, la préparation de sa mise en copropriété en vue d'une vente par lots. L'immeuble${d.annee ? `, construit en ${d.annee},` : ""} comprend ${composition(d)}${surf ? ` (${surf})` : ""}.`,
        "",
        "Nous souhaitons un devis distinguant deux volets :",
        "",
        "VOLET A — Préalable à la mise en copropriété :",
        "1. Diagnostic technique global (article L.731-4 du CCH), dans sa version intégrant le projet de plan pluriannuel de travaux ainsi que le DPE collectif de l'immeuble (obligatoire pour toute copropriété depuis le 1er janvier 2026) ;",
        ...(avant1997(d) ? [`2. Dossier technique amiante des parties communes${d.annee ? " (permis antérieur à juillet 1997)" : " (si le permis de construire est antérieur à juillet 1997)"}.`] : []),
        "",
        `VOLET B — Diagnostics de vente, par lot${parLot ? ` (${parLot})` : ""} :`,
        "1. DPE individuel ;",
        ...(avant1997(d) ? ["2. État amiante des parties privatives ;", "3. État des installations intérieures d'électricité et de gaz (plus de 15 ans) ;", "4. État des risques et pollutions ;", "5. Le cas échéant, attestation de superficie Carrez (à chiffrer en option — elle pourra être confiée au géomètre-expert)."]
          : ["2. État des installations intérieures d'électricité et de gaz (plus de 15 ans) ;", "3. État des risques et pollutions ;", "4. Le cas échéant, attestation de superficie Carrez (à chiffrer en option — elle pourra être confiée au géomètre-expert)."]),
        "",
        "Merci de chiffrer le volet A au forfait et le volet B en prix unitaire par lot, en précisant vos délais et vos certifications.",
      ].join("\n"),
    };
  }

  if (poste === "notaire") {
    const purge = [
      d.logements ? "loi du 31 décembre 1975 pour les logements" : "",
      d.commerces ? "article L.145-46-1 du code de commerce pour les locaux commerciaux" : "",
    ].filter(Boolean);
    return {
      objet: `Mise en copropriété et vente par lots — Immeuble ${adresse(d)} — Demande de devis`,
      corps: [
        "Maître,",
        "",
        `${pourLeCompte(d)}, sa mise en copropriété en vue d'une vente par lots (${lots} : ${composition(d)}).`,
        "",
        "Un géomètre-expert est missionné pour les plans, l'état descriptif de division et les tantièmes ; un diagnostic technique global sera réalisé préalablement, conformément à l'article L.731-4 du CCH.",
        "",
        "Nous vous remercions de nous adresser un devis pour :",
        "1. L'établissement, en la forme authentique, de l'état descriptif de division et du règlement de copropriété — sur la base du projet d'EDD, des plans et des tantièmes établis par le géomètre-expert — avec désignation d'un syndic provisoire ;",
        "2. Leur publication au service de la publicité foncière ;",
        "3. L'immatriculation du syndicat au registre national des copropriétés (article L.711-4 du CCH) ;",
        `4. L'accompagnement des ventes de lots subséquentes${purge.length ? `, incluant la purge des droits de préemption des locataires (${purge.join(" ; ")}) et, le cas échéant, du droit de préemption urbain` : ", incluant, le cas échéant, la purge du droit de préemption urbain"}.`,
        ...((d.indivisaires ?? 0) > 1 ? ["", `L'immeuble étant détenu en indivision par ${d.indivisaires} indivisaires, nous vous remercions également de nous indiquer les pouvoirs ou mandats à prévoir pour fluidifier la signature des actes.`] : []),
        "",
        "Merci de préciser vos émoluments et honoraires, les frais de publication, ainsi que vos délais.",
      ].join("\n"),
    };
  }

  if (poste === "syndic") {
    return {
      objet: `Consultation — Syndic provisoire d'une copropriété en création — ${ou}`,
      corps: [
        "Madame, Monsieur,",
        "",
        `${pourLeCompte(d)}, sa mise en copropriété en vue d'une vente par lots. La copropriété comptera ${lots}, dont ${nombre(principaux(d), "lot principal", "lots principaux")}${d.carrez ? `, pour ${m2(d.carrez)} carrez` : ""}.`,
        "",
        "Nous recherchons un syndic provisoire, qui sera désigné dans le règlement de copropriété, pour :",
        "1. Le contrat de syndic provisoire jusqu'à la première assemblée générale ;",
        "2. L'ouverture du compte bancaire séparé et la souscription de l'assurance multirisque du syndicat ;",
        "3. L'établissement du carnet d'entretien (nous vous remettrons l'historique des travaux) ;",
        "4. Le budget prévisionnel et les appels de fonds ;",
        "5. La convocation et la tenue de la première assemblée générale ;",
        "6. L'établissement des états datés et pré-états datés lors des ventes de lots.",
        "",
        `Les ventes s'échelonnant sur 12 à 24 mois, nous vous remercions de nous indiquer votre forfait annuel ainsi que le tarif unitaire de l'état daté (environ ${principaux(d)} à prévoir) et des prestations particulières.`,
      ].join("\n"),
    };
  }

  if (poste === "commissaire") {
    const actes = [
      d.logementsLoues ? "Congés pour vente au titre de la loi du 6 juillet 1989 (baux d'habitation nus), aux échéances de baux concernées ;" : "",
      d.logementsLoues ? "Le cas échéant, notification d'offres de vente aux locataires dans le cadre du droit de préemption applicable à la vente par lots (loi du 31 décembre 1975) ;" : "",
      d.commerces ? "Le cas échéant, notification aux locataires commerciaux (article L.145-46-1 du code de commerce)." : "",
    ].filter(Boolean).map((t, i) => `${i + 1}. ${t}`);
    const loues = joindre([
      d.logementsLoues ? `${nombre(d.logementsLoues, "logement loué", "logements loués")} en baux nus` : "",
      d.commerces ? nombre(d.commerces, "local commercial", "locaux commerciaux") : "",
    ].filter(Boolean));
    return {
      objet: `Demande de devis — Significations dans le cadre d'une vente par lots — ${ou}`,
      corps: [
        "Maître,",
        "",
        `${pourLeCompte(d)}, une vente par lots${loues ? ` (${loues})` : ""}.`,
        "",
        "Dans ce cadre, nous aurons besoin, de manière échelonnée sur 12 à 24 mois, de significations et notifications :",
        ...(actes.length ? actes : ["1. Notifications aux occupants, le cas échéant."]),
        "",
        "Merci de nous communiquer vos tarifs unitaires par type d'acte, vos délais habituels de signification, et les pièces que vous attendez de notre part pour chaque acte (bail, décompte, projet de congé, etc.).",
      ].join("\n"),
    };
  }

  /* La mairie : une demande de renseignements, pas un devis. */
  return {
    objet: `Demande de renseignements d'urbanisme — Division en lots d'un immeuble — ${ou}${d.cadastre ? ` (parcelle ${d.cadastre})` : ""}`,
    corps: [
      "Madame, Monsieur,",
      "",
      `France Immeuble coordonne, pour le compte de ${d.proprietaire}, propriétaire de l'immeuble sis ${lieu(d)}${d.cadastre || d.zonePlu ? ` (${[d.cadastre ? `parcelle cadastrée ${d.cadastre}` : "", d.zonePlu ? `zone ${d.zonePlu} du PLU` : ""].filter(Boolean).join(", ")})` : ""}, sa mise en copropriété en vue d'une vente par lots, sans travaux de division ni changement de destination.`,
      "",
      "Afin de sécuriser cette opération, nous vous remercions de bien vouloir nous indiquer :",
      "1. Si la commune (ou l'établissement public territorial) a institué le régime d'autorisation préalable aux travaux conduisant à la création de plusieurs locaux à usage d'habitation (articles L.111-6-1-1 et suivants du code de la construction et de l'habitation), et s'il s'applique à notre situation ;",
      "2. Si le secteur est couvert par un droit de préemption urbain simple ou renforcé, et ses conséquences éventuelles sur les ventes de lots ;",
      "3. Si un contrôle de conformité du raccordement à l'assainissement collectif est exigé sur la commune à l'occasion des ventes ;",
      "4. Si la commune est située dans une zone délimitée par arrêté préfectoral relative aux termites ;",
      "5. Toute autre formalité ou obligation locale applicable à la mise en copropriété d'un immeuble existant.",
      "",
      "Nous vous remercions par avance de votre réponse écrite, et restons à votre disposition pour tout complément.",
    ].join("\n"),
  };
}


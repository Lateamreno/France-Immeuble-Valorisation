/**
 * Le contrat de mission de structuration (vente au détail, lot C — MAV,
 * 18-19/12/26). Repris du contrat v3 de Nanterre (indivision BOURICHON),
 * rendu générique : les parties, l'immeuble, les honoraires et les frais
 * viennent de la fiche et de l'estimation de découpe.
 *
 * Décisions de MAV tenues ici :
 *   · la mission de structuration est un instrument distinct du mandat de
 *     vente (§8.1) : le contrat le dit, et renvoie au mandat par lots ;
 *   · honoraires de vente : 5 % TTC du NET VENDEUR, charge vendeur ;
 *   · vente au locataire en place (19/12) : pas une minoration de la
 *     commission dans le mandat, mais la rémunération d'un SERVICE décrit
 *     (préparation et notification de l'offre, suivi jusqu'à l'acte), 4 % TTC
 *     du net vendeur, payée par le propriétaire, jamais répercutée sur le prix
 *     notifié au locataire — à faire valider par un avocat avant usage.
 *
 * Pur : rien que des entrées et du texte.
 */
import { entierEnLettres, euroEnLettres } from "../nombre-lettres";
import type { Mandant } from "../mandat";
import type { Formules, LigneFrais } from "./estimation-decoupe";

const NB = " ";
const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const eur = (n: number) => `${Math.round(n).toLocaleString("fr-FR").replace(/\s/g, NB)}${NB}€`;
const eur2 = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\s/g, NB)}${NB}€`;
export const POINTILLES = "……………………………";

/** « un (1) », « onze (11) » — le nombre en lettres, accordé au féminin si besoin. */
const enLettres = (n: number, feminin = false) => {
  const l = entierEnLettres(n);
  return `${feminin && n === 1 ? "une" : l} (${n})`;
};

const dateFr = (iso?: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(S(iso));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};

export type Bloc =
  | { p: string }
  | { liste: string[] }
  | { table: { entetes: string[]; lignes: string[][]; total?: string[] } };

export type Article = { n: string; titre: string; blocs: Bloc[] };

export type EntreeContrat = {
  mandants: Mandant[];
  immeuble: {
    rue: string;
    cp: string;
    ville: string;
    cadastre?: string;
    surface?: number;
    logements: number;
    commerces: number;
    autres: number;
    occupes: number;
    libres: number;
  };
  formules: Formules;
  frais: LigneFrais[];
  totalFrais: number;
  /** Commission de vente, % TTC du net vendeur (5). */
  tauxVente: number;
  /** Assistance à la vente au locataire en place, % TTC du net vendeur (4). */
  tauxLocataire: number;
  prestataire: {
    raisonSociale: string; siren: string; siege: string; carte: string; garantie: string; representant: string;
  };
  mediateur: string;
};

export type Contrat = {
  titre: string;
  sousTitre: string;
  objetImmeuble: string;
  /** Le paragraphe « ENTRE LES SOUSSIGNÉS », côté client. */
  client: string;
  /** « l'indivision BOURICHON », « Monsieur Jean DUPONT », « la société X ». */
  nomClient: string;
  indivision: boolean;
  prestataire: string;
  expose: string[];
  articles: Article[];
  annexes: Article[];
  signatairesClient: { nom: string; detail?: string }[];
  /** Ce que le BO ne sait pas et qui s'imprime en pointillés. */
  trous: string[];
};

/** Le nom d'un mandant tel qu'il s'écrit dans le contrat. */
export function nomMandant(m: Mandant): string {
  if (m.personne === "morale") return S(m.societe?.nom) || POINTILLES;
  return [S(m.qualite), S(m.prenom), S(m.nom).toUpperCase()].filter(Boolean).join(" ") || POINTILLES;
}

/** Une indivision : plusieurs personnes physiques. Son nom : le nom de famille commun, sinon le premier. */
export function nomIndivision(ms: Mandant[]): string | null {
  const phys = ms.filter((m) => m.personne !== "morale");
  if (phys.length < 2 || phys.length !== ms.length) return null;
  const noms = phys.map((m) => S(m.nom).toUpperCase().split(/\s+/)[0]).filter(Boolean);
  return noms[0] ? `l'indivision ${noms[0]}` : "l'indivision";
}

function phrasePartie(m: Mandant, trous: string[]): string {
  if (m.personne === "morale") {
    const so = m.societe ?? {};
    const rep = [S(m.qualite), S(m.prenom), S(m.nom).toUpperCase()].filter(Boolean).join(" ");
    if (!S(so.nom)) trous.push("la raison sociale du client");
    return [
      `la société ${S(so.nom) || POINTILLES}`,
      so.capital ? `au capital de ${eur(so.capital)}` : "",
      S(so.siege) ? `dont le siège social est sis ${S(so.siege)}` : "",
      S(so.siren) ? `immatriculée sous le numéro ${S(so.siren)}${S(so.rcs) ? ` au RCS de ${S(so.rcs)}` : ""}` : "",
      rep ? `représentée par ${rep}${S(m.fonction) ? `, en sa qualité de ${S(m.fonction).toLowerCase()}` : ""}` : "",
    ].filter(Boolean).join(", ");
  }
  const nom = nomMandant(m);
  const civ = S(m.qualite).toLowerCase();
  const ne = civ.startsWith("mad") || civ.startsWith("mme") ? "née" : "né";
  if (!S(m.adresse)) trous.push(`l'adresse de ${nom}`);
  return [
    nom,
    S(m.dateNaissance) ? `${ne} le ${dateFr(m.dateNaissance)}${S(m.lieuNaissance) ? ` à ${S(m.lieuNaissance)}` : ""}` : "",
    `demeurant ${S(m.adresse) || POINTILLES}`,
  ].filter(Boolean).join(", ");
}

const joindre = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} et ${xs[xs.length - 1]}`);

export function redigerContratMission(e: EntreeContrat): Contrat {
  const trous: string[] = [];
  const im = e.immeuble;
  const adresseCourte = `${im.rue}, ${im.cp} ${im.ville}`.trim();
  if (!im.rue) trous.push("l'adresse de l'immeuble");
  const indiv = nomIndivision(e.mandants);
  const phrases = e.mandants.map((m) => phrasePartie(m, trous));
  if (e.mandants.length === 0) trous.push("le client (aucun mandant ni propriétaire sur la fiche)");
  const nomClient = indiv
    ?? (e.mandants.length === 1 ? (e.mandants[0].personne === "morale" ? `la société ${nomMandant(e.mandants[0])}` : nomMandant(e.mandants[0])) : POINTILLES);
  const client = indiv
    ? `${indiv.charAt(0).toUpperCase()}${indiv.slice(1)}, composée de ${joindre(phrases)}, propriétaires indivis de l'immeuble désigné ci-après ; ci-après dénommée « le Client » ou « l'Indivision »,`
    : e.mandants.length
      ? `${joindre(phrases).replace(/^./, (c) => c.toUpperCase())}, propriétaire${e.mandants.length > 1 ? "s" : ""} de l'immeuble désigné ci-après ; ci-après dénommé${e.mandants.length > 1 ? "s" : ""} « le Client »,`
      : `${POINTILLES}, propriétaire de l'immeuble désigné ci-après ; ci-après dénommé « le Client »,`;

  const p = e.prestataire;
  const prestataire = `La société France Immeuble, ${p.raisonSociale.replace(/^France Immeuble S\.A\.S\.\s*—\s*/, "")}, dont le siège social est sis ${p.siege}, immatriculée sous le numéro ${p.siren}, titulaire de la carte professionnelle « Transactions sur immeubles et fonds de commerce » n° ${p.carte}, bénéficiant d'une ${p.garantie.replace(/^Garantie/, "garantie").replace(" · RCP ", ", assurée en responsabilité civile professionnelle auprès de ")}, représentée par ${p.representant.replace(/, (.*)$/, ", en sa qualité de $1")} ; ci-après dénommée « le Prestataire » ou « France Immeuble »,`;

  const principaux = im.logements + im.commerces + im.autres;
  const composition = [
    im.logements ? `${enLettres(im.logements)} logement${im.logements > 1 ? "s" : ""}` : "",
    im.commerces ? `${enLettres(im.commerces)} local${im.commerces > 1 ? "aux" : ""} commercia${im.commerces > 1 ? "ux" : "l"}` : "",
    im.autres ? `${enLettres(im.autres)} autre${im.autres > 1 ? "s" : ""} lot${im.autres > 1 ? "s" : ""}` : "",
  ].filter(Boolean);
  const fo = e.formules;
  const montage = fo.montageOccupe * im.occupes + fo.montageLibre * im.libres;
  const signature = Math.min(fo.signature, montage);
  const solde = montage - signature;
  const ht = montage / 1.2;
  const lesClients = indiv ? "l'Indivision" : "le Client";
  const LeClient = indiv ? "L'Indivision" : "Le Client";

  const articles: Article[] = [
    { n: "1", titre: "Objet du contrat", blocs: [{
      p: "Le présent contrat a pour objet de confier au Prestataire une mission de structuration et d'assistance en vue de la mise en copropriété de l'immeuble désigné à l'article 2 et de la préparation de sa vente à la découpe, lot par lot. Le Prestataire agit en qualité de prestataire de services indépendant. La présente mission ne constitue pas un mandat de vente et n'emporte aucune mission d'entremise au sens de la loi n° 70-9 du 2 janvier 1970, laquelle fera l'objet d'un mandat distinct visé à l'article 8.",
    }] },
    { n: "2", titre: "Désignation de l'immeuble", blocs: [{
      p: `L'immeuble objet de la mission est situé ${adresseCourte}${im.cadastre ? `, cadastré ${im.cadastre}` : ""}${im.surface ? `, d'une surface d'environ ${Math.round(im.surface).toLocaleString("fr-FR")}${NB}m²` : ""}. Il est destiné à être divisé en ${enLettres(principaux)} lot${principaux > 1 ? "s" : ""}, dont ${enLettres(im.occupes)} actuellement occupé${im.occupes > 1 ? "s" : ""} et ${enLettres(im.libres)} vacant${im.libres > 1 ? "s" : ""}${composition.length ? `, comprenant ${joindre(composition)}` : ""}, caves et parkings non compris.`,
    }] },
    { n: "3", titre: "Mission du Prestataire", blocs: [
      { p: "La mission du Prestataire comprend les prestations suivantes :" },
      { liste: [
        "Phase 1 — Étude de faisabilité : analyse comparée des scénarios de cession en bloc et de vente à la découpe, définition d'une grille de prix lot par lot, calendrier prévisionnel et points de vigilance.",
        "Phase 2 — Coordination de la mise en copropriété : sélection et mise en concurrence des intervenants (géomètre-expert, notaire, diagnostiqueur) ; supervision de l'établissement de l'état descriptif de division et du règlement de copropriété ; pilotage du diagnostic technique global (DTG) et du diagnostic de performance énergétique collectif ; constitution du dossier de mise en copropriété.",
        "Phase 3 — Assistance au volet locatif : préparation des informations et notifications destinées aux locataires en place (information préalable, offres de vente valant droit de préemption, congés pour vente), en lien avec le notaire et, le cas échéant, le commissaire de justice, les actes demeurant émis par le Client ou ses officiers ministériels.",
        "Phase 4 — Préparation de la commercialisation : stratégie de prix lot par lot (occupé / libre), séquencement des ventes, constitution des supports de présentation et de la dataroom, et mise en place d'un syndic provisoire.",
        "Phase 5 — Coordination générale : interface unique entre les intervenants et le Client, suivi d'avancement et reporting jusqu'à la mise en copropriété effective et le lancement de la commercialisation.",
      ] },
    ] },
    { n: "4", titre: "Exclusions de la mission", blocs: [{
      p: "La mission ne comprend pas : (i) la commercialisation et la négociation des ventes, objet d'un mandat distinct (article 8) ; (ii) la maîtrise d'œuvre et la réalisation des travaux, qui relèvent d'entreprises distinctes, sans préjudice de la coordination optionnelle des travaux prévue à l'article 8 ter ; (iii) la rédaction et la signature des actes juridiques (règlement de copropriété, état descriptif de division, offres de vente, congés, actes de vente), qui demeurent du ressort du notaire, du commissaire de justice et du Client ; (iv) tout conseil juridique ou fiscal personnalisé, le Client conservant la faculté de recourir à ses propres conseils.",
    }] },
    { n: "5", titre: "Obligations du Client", blocs: [
      { p: "Le Client s'engage à :" },
      { liste: [
        "remettre au Prestataire l'ensemble des documents nécessaires à la mission (titre de propriété, baux et avenants, états de quittancement, diagnostics existants, etc.) ;",
        "garantir l'exactitude et la sincérité des informations transmises ;",
        "permettre l'accès à l'immeuble aux intervenants mandatés (géomètre, diagnostiqueur) ;",
        `prendre, dans des délais raisonnables, les décisions relevant ${indiv ? "de l'Indivision" : "de sa compétence"} ;`,
        "signer ou faire signer les actes lui incombant ;",
        "régler directement les frais et débours externes visés à l'article 7.",
      ] },
    ] },
    { n: "6", titre: "Honoraires de montage (forfait)", blocs: [
      { p: "En rémunération de la mission de structuration, le Client versera au Prestataire des honoraires forfaitaires déterminés par lot comme suit :" },
      { table: {
        entetes: ["Lots", "Nombre", "Honoraire unitaire TTC", "Total TTC"],
        lignes: [
          ...(im.occupes ? [[`Lot${im.occupes > 1 ? "s" : ""} occupé${im.occupes > 1 ? "s" : ""}`, String(im.occupes), eur(fo.montageOccupe), eur(fo.montageOccupe * im.occupes)]] : []),
          ...(im.libres ? [[`Lot${im.libres > 1 ? "s" : ""} vacant${im.libres > 1 ? "s" : ""}`, String(im.libres), eur(fo.montageLibre), eur(fo.montageLibre * im.libres)]] : []),
        ],
        total: ["Total des honoraires de montage", String(principaux), "—", eur(montage)],
      } },
      { p: `Soit un total de ${euroEnLettres(montage)} (${eur(montage)}) toutes taxes comprises — TVA au taux de 20${NB}% incluse, correspondant à ${eur2(ht)} hors taxes et ${eur2(montage - ht)} de TVA.` },
      { p: "Ces honoraires sont payables selon l'échéancier suivant :" },
      { table: {
        entetes: ["Échéance", "Montant TTC"],
        lignes: [
          ["À la signature du présent contrat (acompte)", eur(signature)],
          ...(solde > 0 ? [["À la régularisation du premier acte authentique de vente (solde)", eur(solde)]] : []),
        ],
        total: ["Total", eur(montage)],
      } },
      { p: `L'acompte de ${eur(signature)} TTC est exigible à la signature des présentes.${solde > 0 ? ` Le solde de ${eur(solde)} TTC est exigible à la régularisation du premier acte authentique de vente d'un lot, et au plus tard à l'achèvement de la mission de structuration constaté par la mise en copropriété effective de l'immeuble.` : ""}` },
      { p: "Les honoraires de montage rémunèrent la mission de structuration et sont acquis au Prestataire dès lors que celle-ci a été menée à son terme, indépendamment de la réalisation effective des ventes. Le rattachement de l'exigibilité du solde à la première vente constitue une simple facilité de trésorerie consentie au Client." },
    ] },
    { n: "7", titre: "Frais et débours externes", blocs: [
      { p: "Les honoraires des intervenants externes (géomètre-expert, notaire, diagnostiqueur, commissaire de justice, syndic provisoire), de même que les éventuelles indemnités d'éviction et les coûts de travaux, demeurent à la charge exclusive du Client et lui sont facturés directement par ces intervenants. Le Prestataire les coordonne mais ne les refacture pas et ne perçoit aucune commission à ce titre." },
      { p: "Une estimation indicative, établie au prix médian observé, figure en Annexe 1. Elle est donnée à titre purement indicatif et ne constitue pas un engagement de coût." },
    ] },
    { n: "8", titre: "Articulation avec le mandat de vente", blocs: [
      { p: "La commercialisation des lots fera l'objet d'un mandat exclusif de vente par lots, distinct des présentes, soumis à la loi n° 70-9 du 2 janvier 1970 et inscrit au registre des mandats du Prestataire." },
      { p: `Aux termes de ce mandat, les honoraires de commercialisation s'élèveront à ${entierEnLettres(e.tauxVente)} pour cent (${e.tauxVente}${NB}%) TTC du prix net vendeur de chaque lot, à la charge du vendeur, exigibles à la régularisation de chaque acte authentique.` },
      { p: "Le prix notifié au locataire en place, lorsqu'il bénéficie d'un droit de préemption, sera le prix net vendeur, non majoré des honoraires, conformément à la réglementation applicable. La vente d'un lot à son locataire en place relève de l'article 8 bis." },
      { p: "La signature du mandat de vente conditionne le lancement de la phase de commercialisation." },
    ] },
    { n: "8 bis", titre: "Assistance à la vente au locataire en place", blocs: [
      { p: `Lorsqu'un lot est acquis par son locataire en place, notamment par l'exercice de son droit de préemption, le Prestataire assure pour le compte du Client : la préparation de l'offre de vente et de son dossier (prix, conditions, pièces), sa notification par l'intermédiaire du notaire ou du commissaire de justice, l'information du locataire et la réponse à ses questions, la transmission des pièces à son notaire et à son établissement de crédit, et le suivi du dossier jusqu'à la signature de l'acte authentique.` },
      { p: `Cette assistance est rémunérée par des honoraires de ${entierEnLettres(e.tauxLocataire)} pour cent (${e.tauxLocataire}${NB}%) TTC du prix net vendeur du lot, à la charge exclusive du Client, exigibles à la régularisation de l'acte authentique de vente au locataire. Ils rémunèrent la seule prestation décrite au présent article, ne sont jamais répercutés sur le prix proposé au locataire, et ne se cumulent pas avec les honoraires de commercialisation du mandat pour le même lot.` },
    ] },
    { n: "8 ter", titre: "Coordination des travaux (optionnelle)", blocs: [
      { p: "À la demande du Client, le Prestataire peut assurer la coordination administrative et le suivi des travaux de rénovation des lots : établissement et comparaison des devis, vérification des attestations et assurances des entreprises, suivi de l'avancement, contrôle de conformité aux règles de l'art (DTU) et assistance à la réception des ouvrages." },
      { p: "Cette coordination ne constitue pas une mission de maîtrise d'œuvre : chaque entreprise intervenante demeure seule responsable de l'exécution de ses travaux et de ses propres assurances, notamment de la garantie décennale." },
      { p: "Lorsque les travaux sont confiés à une société du groupe (La Team Reno / Greystone Bâtiment), cette coordination est assurée sans honoraires supplémentaires et aux conditions tarifaires négociées du groupe. Lorsque les travaux sont confiés à des entreprises extérieures, la coordination donne lieu à des honoraires de trois pour cent (3 %) TTC du montant des travaux coordonnés, facturés au fur et à mesure de leur avancement." },
    ] },
    { n: "9", titre: "Durée", blocs: [
      { p: "Le présent contrat n'est pas conclu pour une durée fixe : il prend effet à sa signature et demeure en vigueur pour le temps nécessaire à l'accomplissement de la mission." },
      { p: "Il prend fin à la première des dates suivantes : (i) la régularisation de l'acte authentique de vente du dernier lot ; (ii) l'expiration d'un délai de trente-six (36) mois à compter de la signature, sauf prorogation d'un commun accord par avenant écrit." },
      { p: "Un échéancier prévisionnel des étapes de la mission et des décaissements correspondants figure en Annexe 2. Il est donné à titre indicatif et n'a pas de valeur contraignante quant aux délais." },
    ] },
    { n: "10", titre: "Exclusivité et non-contournement", blocs: [
      { p: "Pendant la durée du contrat, le Client confie au seul Prestataire la mission de structuration objet des présentes et s'interdit de confier une mission identique ou concurrente à un tiers." },
      { p: "Le Client s'interdit en outre, pendant la durée du contrat et pendant une période de dix-huit (18) mois suivant son terme, de traiter directement ou par personne interposée avec les intervenants, partenaires ou acquéreurs présentés par le Prestataire, aux fins de contourner sa rémunération. En cas de manquement, le Client sera redevable d'une indemnité égale au montant des honoraires (de montage et, le cas échéant, de commercialisation) dont le Prestataire aura été privé." },
    ] },
    { n: "11", titre: "Confidentialité", blocs: [{ p: "Chaque Partie s'engage à conserver confidentielles les informations échangées dans le cadre de la mission et à ne les utiliser qu'aux fins des présentes, pendant toute la durée du contrat et pendant deux (2) ans après son terme." }] },
    { n: "12", titre: "Responsabilité et assurances", blocs: [{ p: `Le Prestataire est tenu d'une obligation de moyens. Il ne garantit ni la réalisation des ventes, ni l'atteinte d'un prix ou d'un délai déterminés, la décision de vendre et la fixation des prix demeurant celles du Client. Le Prestataire n'est ni propriétaire des lots, ni constructeur, ni maître d'œuvre. Il a souscrit une assurance de responsabilité civile professionnelle (${p.garantie.split(" · ").pop()}). Sa responsabilité éventuelle est limitée au montant des honoraires perçus au titre des présentes.` }] },
    { n: "13", titre: "Fiscalité du Client", blocs: [{ p: "Le Client fait son affaire personnelle de la fiscalité de l'opération, notamment au titre des plus-values immobilières. Il est informé que la division suivie de la revente de plusieurs lots est susceptible, selon les circonstances, d'être regardée comme une activité de marchand de biens emportant des conséquences fiscales spécifiques. Le Client est invité à valider ces aspects avec son expert-comptable et son conseil fiscal. Le Prestataire ne fournit aucun conseil fiscal." }] },
    { n: "14", titre: "Données personnelles", blocs: [{ p: "Les Parties traitent les données personnelles échangées dans le seul cadre de l'exécution du contrat, conformément à la réglementation applicable (RGPD et loi Informatique et Libertés). Les personnes concernées disposent d'un droit d'accès, de rectification et d'effacement." }] },
    { n: "15", titre: "Résiliation", blocs: [{ p: "En cas de manquement grave de l'une des Parties à ses obligations, non réparé dans un délai de quinze (15) jours suivant mise en demeure restée infructueuse, l'autre Partie pourra résilier le contrat de plein droit. En cas de résiliation à l'initiative du Client en l'absence de manquement du Prestataire, les honoraires correspondant aux diligences déjà accomplies resteront acquis au Prestataire au prorata de l'avancement, l'acompte versé demeurant en tout état de cause acquis." }] },
    ...(indiv || e.mandants.length > 1 ? [{ n: "16", titre: indiv ? "Indivision et représentation" : "Pluralité de clients", blocs: [{ p: `Les signataires déclarent constituer l'ensemble des ${indiv ? `membres de ${indiv}` : "propriétaires de l'immeuble"} et disposer de la capacité et des pouvoirs nécessaires pour l'engager au titre des présentes. Ils s'obligent solidairement à l'exécution des obligations du Client.` }] }] : []),
    { n: indiv || e.mandants.length > 1 ? "17" : "16", titre: "Droit applicable et règlement des litiges", blocs: [{ p: `Le présent contrat est soumis au droit français. En cas de différend, les Parties s'efforceront de rechercher une solution amiable. Le cas échéant, le Client consommateur peut recourir gratuitement au médiateur de la consommation. ${e.mediateur} À défaut de résolution amiable, compétence est attribuée aux tribunaux du ressort de Paris.` }] },
    { n: indiv || e.mandants.length > 1 ? "18" : "17", titre: "Faculté de rétractation", blocs: [{ p: "Le Client consommateur bénéficie d'un droit de rétractation de quatorze (14) jours à compter de la signature, dans les conditions des articles L. 221-18 et suivants du Code de la consommation." }] },
  ];

  const annexes: Article[] = [
    { n: "Annexe 1", titre: "Estimation indicative des frais externes", blocs: [
      { p: "Estimation établie au prix médian observé, hors travaux et hors indemnités d'éviction. Ces frais sont réglés directement par le Client aux intervenants concernés (article 7) et ne constituent pas un engagement de coût du Prestataire." },
      { table: {
        entetes: ["Prestation externe", "Estimation (prix médian)"],
        lignes: e.frais.filter((f) => f.cle !== "evictions").map((f) => [f.libelle, eur(f.montant)]),
        total: ["Sous-total (hors indemnités d'éviction et hors travaux)", eur(e.frais.filter((f) => f.cle !== "evictions").reduce((t, f) => t + f.montant, 0))],
      } },
      { p: "Les indemnités d'éviction éventuellement consenties pour libérer un ou plusieurs lots, ainsi que le coût des travaux, ne sont pas comprises dans cette estimation et s'y ajoutent le cas échéant." },
    ] },
    { n: "Annexe 2", titre: "Échéancier prévisionnel de la mission et des décaissements", blocs: [
      { p: "Calendrier indicatif, exprimé en délais relatifs à compter de la signature. Les délais réels dépendent des intervenants externes et du calendrier légal applicable aux locataires (information préalable, droit de préemption). Les montants externes sont rappelés pour mémoire (Annexe 1) et réglés directement par le Client aux intervenants." },
      { table: {
        entetes: ["Échéance", "Étape de la mission", "Décaissement"],
        lignes: [
          ["Signature (M0)", "Remise des pièces, lancement de la mission, consultation des intervenants.", `Acompte honoraires de montage : ${eur(signature)} TTC (au Prestataire).`],
          ["≈ M0 + 2 sem.", "Étude de faisabilité, grille de prix lot par lot, lancement du géomètre et du diagnostiqueur.", "—"],
          ["≈ M0 + 1,5 mois", "Diagnostic technique global, diagnostics par lot et DPE collectif de l'immeuble.", "DTG, diagnostics et DPE (aux intervenants)."],
          ["≈ M0 + 2 mois", "EDD et règlement de copropriété ; information préalable des locataires ; mise en vente des lots vacants.", "Géomètre, notaire, commissaire de justice (aux intervenants)."],
          ["1re vente", "Régularisation du premier acte : naissance de la copropriété et mise en place du syndic provisoire.", solde > 0 ? `Solde honoraires de montage : ${eur(solde)} TTC (au Prestataire) ; syndic.` : "Syndic."],
          ["Au-delà", "Offres de vente aux locataires (préemption), puis ventes des lots occupés.", `Commission de vente ${e.tauxVente}${NB}% TTC du net vendeur par lot, à chaque acte (au titre du mandat).`],
        ],
      } },
      { p: "Cet échéancier est purement prévisionnel et n'a pas de valeur contraignante quant aux délais. Seules les échéances de paiement des honoraires de montage (acompte à la signature, solde à la première vente) ont un caractère contractuel, conformément à l'article 6." },
    ] },
  ];

  return {
    titre: "Contrat de mission de structuration",
    sousTitre: "et d'assistance à la mise en copropriété et à la vente à la découpe",
    objetImmeuble: `Immeuble sis ${adresseCourte}`,
    client, nomClient, indivision: !!indiv, prestataire,
    expose: [
      `${LeClient} est propriétaire d'un immeuble de rapport situé ${im.rue} à ${im.ville} (${im.cp}), aujourd'hui exploité en bloc.`,
      `Plutôt qu'une cession de l'immeuble en bloc, ${lesClients} souhaite étudier et conduire sa valorisation par voie de mise en copropriété et de vente à la découpe, lot par lot, dont ${indiv ? "elle" : "il"} attend un produit supérieur.`,
      "Le Prestataire, spécialiste de l'immeuble de rapport, propose une mission de structuration et de coordination destinée à préparer et sécuriser cette opération.",
      "Les Parties entendent distinguer clairement (i) la présente mission de structuration, qui constitue une prestation de services indépendante, et (ii) la commercialisation des lots, qui fera l'objet d'un mandat de vente distinct. Le présent contrat ne constitue pas un mandat de vente et n'emporte aucune mission d'entremise.",
    ],
    articles, annexes,
    signatairesClient: e.mandants.map((m) => ({
      nom: nomMandant(m),
      detail: m.personne === "morale" ? [S(m.qualite), S(m.prenom), S(m.nom).toUpperCase()].filter(Boolean).join(" ") || undefined : undefined,
    })),
    trous,
  };
}

// L'avenant de prix au mandat — moteur de rédaction.
//
// Même partage des rôles que le mandat : ce module produit l'OBJET du
// document, `components/avenant-doc.tsx` le met en page avec les briques du
// mandat (en-tête, pied, registre), pour que les deux actes se ressemblent
// jusque dans la marge.
//
// Un avenant ne touche qu'au prix. Il rappelle les parties et le bien tels
// qu'ils sont au mandat, écrit l'ancien prix et le nouveau, et dit que tout
// le reste — durée, exclusivité, irrévocabilité, clause pénale — demeure. La
// loi Hoguet veut que la modification d'un mandat soit écrite et inscrite au
// registre en marge du numéro d'origine : le document le mentionne.

import { euroEnLettres } from "@/lib/nombre-lettres";
import { adresseImmeuble, lireAvenants, type Mandant, type Prix } from "@/lib/mandat";
import {
  dateCourte, dateLongue, eur, eurCourt, MANDATAIRE, pct, redigerMandatBloc, regimeDe,
  type DocMandant, type EntreeMandat, type LigneRegistre, type Trous,
} from "@/lib/bo/mandat-doc";

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const A_COMPLETER = "……………………";

export type DocAvenant = {
  numeroMandat: string;
  n: number;
  refEntete: string;
  eyebrow: string;
  titre: string;
  sousTitre: string;
  heroMeta: string;
  mandants: DocMandant[];
  contactNegociateur: string;
  objet: string[];
  prixParagraphe: string;
  prixVignettes: { nv: string; honos: string; hai: string; noteHonos: string; noteHai: string; noteNv?: string };
  comparaison: { k: string; avant: string; apres: string }[];
  prixRegistre: LigneRegistre[];
  suite: string[];
  registreMention: string;
  signatureIntro: string;
  signataires: { role: string; nom: string; qualite: string }[];
  lieu: string;
  /** « Mandataire » au mandat, « Délégataire » à une délégation. */
  fiRole?: string;
  /** L'en-tête de la colonne « avant » du tableau de comparaison. */
  colonneAvant?: string;
};

const ligne = (p: Prix) => ({
  hai: p.hai !== undefined ? eur(p.hai) : A_COMPLETER,
  nv: p.nv !== undefined ? eur(p.nv) : A_COMPLETER,
  honos: p.honos !== undefined ? eur(p.honos) : A_COMPLETER,
  taux: p.taux !== undefined ? pct(p.taux) : A_COMPLETER,
});

export function redigerAvenantPrix(
  e: EntreeMandat & { mandants: Mandant[] },
  n: number,
): { doc: DocAvenant; trous: Trous } {
  const { m } = e;
  /* Les parties, le bien et le contact du négociateur sont ceux du mandat :
     on les prend au moteur du mandat, pas à une seconde rédaction. */
  const base = redigerMandatBloc(e);
  const trous: Trous = [];
  const avenant = lireAvenants(m).find((a) => a.n === n);
  if (!avenant) trous.push(`l'avenant n° ${n}`);

  const numero = S(m.numero) || A_COMPLETER;
  if (!S(m.numero)) trous.push("le numéro d'inscription au registre des mandats");
  const signature = m.date_signature ? new Date(S(m.date_signature)) : undefined;
  if (!signature) trous.push("la date de signature du mandat");
  const regime = regimeDe(m.Type_exclu);
  const regimeTxt = regime === "exclusif" ? "exclusif" : regime === "semi_exclusif" ? "semi-exclusif" : "simple";

  const avant = avenant?.avant ?? {};
  const apres = avenant?.apres ?? {};
  if (apres.nv === undefined || apres.hai === undefined) trous.push("le nouveau prix");
  const effet = avenant?.dateEffet ? new Date(avenant.dateEffet) : new Date();
  const chargeVendeur = (avenant?.charge || S(m.Charge_hono)) === "Vendeur";
  const aCharge = chargeVendeur ? "à la charge du vendeur" : "à la charge de l'acquéreur";
  const hai = apres.hai ?? 0, nv = apres.nv ?? 0, honos = apres.honos ?? Math.max(0, hai - nv);
  const taux = apres.taux ?? (nv > 0 ? Math.round((honos / nv) * 10000) / 100 : 0);
  const tva = Math.round(honos / 6 * 100) / 100;

  const sens = avant.hai !== undefined && apres.hai !== undefined
    ? apres.hai < avant.hai ? "baisse" : apres.hai > avant.hai ? "hausse" : "modification"
    : "modification";

  const adresse = adresseImmeuble(e.im);
  const objet: string[] = [
    `Le présent avenant a pour objet de modifier le prix de vente stipulé à l'article ${base.doc.art.bien} du mandat de vente ${regimeTxt} `
      + `<b>n° ${numero}</b>, signé le <b>${signature ? dateLongue(signature) : A_COMPLETER}</b>, portant sur l'immeuble sis <b>${adresse}</b>.`,
    avenant?.motif
      ? `Motif de la ${sens} : ${avenant.motif}.`
      : `Les parties conviennent d'une ${sens} du prix, sans autre modification des conditions du mandat.`,
  ];

  const prixParagraphe =
    `À compter du <b>${dateLongue(effet)}</b>, le prix de vente HAI, honoraires d'agence inclus, est fixé à la somme de <b>${eur(hai)}</b> (${euroEnLettres(hai)}), `
    + `se décomposant en un prix net vendeur de <b>${eur(nv)}</b> (${euroEnLettres(nv)}) `
    + `et des honoraires de <b>${eur(honos)}</b> (${euroEnLettres(honos)}) toutes taxes comprises, `
    + `soit <b>${pct(taux)} TTC du prix net vendeur</b>, dont ${eur(tva)} de taxe sur la valeur ajoutée, <b>${aCharge}</b>. `
    + "Ce prix se substitue, pour l'avenir, à celui stipulé au mandat.";

  const av = ligne(avant), ap = ligne(apres);
  const comparaison = [
    { k: "Prix net vendeur", avant: av.nv, apres: ap.nv },
    { k: "Honoraires du Mandataire TTC", avant: `${av.honos} (${av.taux})`, apres: `${ap.honos} (${ap.taux})` },
    { k: "Prix de vente HAI", avant: av.hai, apres: ap.hai },
  ];
  const prixRegistre: LigneRegistre[] = [
    { k: "Prix net vendeur", note: "Somme revenant au Mandant, hors honoraires", v: eur(nv) },
    { k: "Honoraires du Mandataire", note: `Soit ${pct(taux)} TTC du prix net vendeur, dont ${eur(tva)} de TVA · ${aCharge}`, v: eur(honos) },
    { k: "Prix de vente HAI", note: "Honoraires d'agence inclus · somme payée par l'acquéreur", v: eur(hai) },
  ];

  const suite = [
    "Toutes les autres clauses et conditions du mandat demeurent inchangées et continuent de produire leur plein effet : "
      + "sa durée, sa date d'échéance, son régime d'exclusivité, sa période d'irrévocabilité, la clause pénale, les obligations "
      + "des parties et les pouvoirs conférés au Mandataire. Le présent avenant ne proroge ni ne renouvelle le mandat.",
    "Les honoraires modifiés ci-dessus s'appliquent à toute vente conclue avec un acquéreur présenté par le Mandataire à compter "
      + "de la date d'effet, y compris lorsque cet acquéreur a été présenté avant celle-ci. Ils restent payables au comptant à la "
      + "signature de l'acte authentique, par prélèvement sur le prix entre les mains du notaire.",
    "Le présent avenant fait partie intégrante du mandat. En cas de contradiction, ses stipulations prévalent sur celles du mandat "
      + "pour les seuls points qu'il modifie.",
  ];

  const mandants = base.doc.mandants;
  return {
    trous: [...new Set([...trous, ...base.trous.filter((t) => !/prix net vendeur|numéro d'inscription/.test(t))])],
    doc: {
      numeroMandat: numero,
      n,
      refEntete: `Avenant n° ${n} au mandat n° ${numero} · France Immeuble`,
      eyebrow: `Mandat n° ${numero} · Registre des mandats · Avenant n° ${n}`,
      titre: `Avenant n° ${n} — ${sens === "baisse" ? "baisse" : sens === "hausse" ? "hausse" : "modification"} du prix`,
      sousTitre: `Au mandat de vente ${regimeTxt} n° ${numero}${signature ? ` signé le ${dateLongue(signature)}` : ""}`,
      heroMeta: ["Immeuble de rapport", adresse, `Prise d'effet le ${dateCourte(effet)}`].join(" · "),
      mandants,
      contactNegociateur: base.doc.contactNegociateur,
      objet,
      prixParagraphe,
      prixVignettes: {
        nv: eurCourt(nv), honos: eurCourt(honos), hai: eurCourt(hai),
        noteHonos: `${pct(taux)} TTC du net vendeur`,
        noteHai: "Honoraires d'agence inclus · payé par l'acquéreur",
      },
      comparaison,
      prixRegistre,
      suite,
      registreMention:
        `Le présent avenant est inscrit au registre des mandats de France Immeuble S.A.S. en marge du mandat n° ${numero}, `
        + `sous la référence ${numero}-A${n}. Un exemplaire est remis au Mandant le jour de sa signature.`,
      signatureIntro:
        `Le présent avenant est signé électroniquement le ${dateLongue(new Date())}, chaque partie en recevant un exemplaire.`,
      signataires: base.doc.signataires,
      lieu: "Paris",
    },
  };
}

/* ------------------------------------------- Avenant à une délégation reçue
 *
 * MAV, 17/12 : « il faut que je puisse modifier le prix des délégations de
 * mandat par avenant, même quand ce n'est pas nous qui avons édité de base la
 * délégation ». Une délégation est un contrat entre deux agences : l'agence
 * titulaire du mandat de vente (le Délégant) et France Immeuble (le
 * Délégataire), inscrit à notre registre. Son avenant se signe entre elles ;
 * le propriétaire n'y est pas partie — c'est au Délégant de modifier son
 * propre mandat dans les mêmes termes, et l'avenant le lui rappelle.
 *
 * Ce que le BO ne sait pas de l'agence délégante (raison sociale, carte,
 * représentant, numéro de son mandat) se saisit sur la délégation (`agence`) ;
 * ce qui manque s'imprime en pointillés, à compléter à la main.
 */

export type AgenceDelegante = {
  nom?: string;
  siren?: string;
  adresse?: string;
  carte?: string;
  representant?: string;
  /** Le mandat de vente que l'agence tient du propriétaire. */
  mandatNumero?: string;
  mandatDate?: string;
};

export function lireAgenceDelegante(m: Record<string, unknown>): AgenceDelegante {
  const a = m.agence && typeof m.agence === "object" ? (m.agence as Record<string, unknown>) : {};
  const t = (k: string) => (typeof a[k] === "string" && (a[k] as string).trim() ? (a[k] as string).trim() : undefined);
  return {
    nom: t("nom"), siren: t("siren"), adresse: t("adresse"), carte: t("carte"),
    representant: t("representant"), mandatNumero: t("mandatNumero"), mandatDate: t("mandatDate"),
  };
}

export function redigerAvenantDelegation(
  e: { m: Record<string, unknown>; im: Record<string, unknown>; negociateur?: { nom?: string; tel?: string; email?: string } },
  n: number,
): { doc: DocAvenant; trous: Trous } {
  const { m } = e;
  const trous: Trous = [];
  const avenant = lireAvenants(m).find((a) => a.n === n);
  if (!avenant) trous.push(`l'avenant n° ${n}`);
  const ag = lireAgenceDelegante(m);
  if (!ag.nom) trous.push("le nom de l'agence délégante");
  if (!ag.representant) trous.push("le représentant de l'agence délégante");

  const numero = S(m.numero) || A_COMPLETER;
  if (!S(m.numero)) trous.push("le numéro d'inscription de la délégation au registre");
  const signature = m.date_signature ? new Date(S(m.date_signature)) : undefined;

  const avant = avenant?.avant ?? {};
  const apres = avenant?.apres ?? {};
  if (apres.nv === undefined || apres.hai === undefined) trous.push("le nouveau prix");
  const effet = avenant?.dateEffet ? new Date(avenant.dateEffet) : new Date();
  const charge = avenant?.charge || S(m.Charge_hono);
  const aCharge = charge === "Vendeur" ? "à la charge du vendeur" : charge ? "à la charge de l'acquéreur" : "";
  const hai = apres.hai ?? 0, nv = apres.nv ?? 0, honos = apres.honos ?? Math.max(0, hai - nv);
  const taux = apres.taux ?? (nv > 0 ? Math.round((honos / nv) * 10000) / 100 : 0);
  const tva = Math.round(honos / 6 * 100) / 100;
  const partage = typeof m.partage_honos_pct === "number" ? m.partage_honos_pct : Number(m.partage_honos_pct);
  const partFi = Number.isFinite(partage) && partage > 0 ? Math.round((honos * partage) / 100) : undefined;

  const sens = avant.hai !== undefined && apres.hai !== undefined
    ? apres.hai < avant.hai ? "baisse" : apres.hai > avant.hai ? "hausse" : "modification"
    : "modification";

  const adresse = adresseImmeuble(e.im);
  const nomAgence = ag.nom || A_COMPLETER;
  const mandatAgence = `mandat de vente${ag.mandatNumero ? ` n° ${ag.mandatNumero}` : ""}`
    + (ag.mandatDate ? ` du ${dateLongue(new Date(ag.mandatDate))}` : "");
  const objet: string[] = [
    `Le présent avenant a pour objet de modifier le prix de vente stipulé à la délégation de mandat inscrite au registre des mandats `
      + `de France Immeuble sous le <b>n° ${numero}</b>, signée le <b>${signature ? dateLongue(signature) : A_COMPLETER}</b>, `
      + `portant sur l'immeuble sis <b>${adresse}</b>. Cette délégation a été consentie par le Délégant au titre du ${mandatAgence} `
      + "qu'il détient du propriétaire.",
    "Le Délégant déclare que le propriétaire a accepté ce nouveau prix. "
      + (avenant?.motif ? `Motif de la ${sens} : ${avenant.motif}.` : `Les parties conviennent d'une ${sens} du prix, sans autre modification de la délégation.`),
  ];

  const prixParagraphe =
    `À compter du <b>${dateLongue(effet)}</b>, le prix de vente HAI, honoraires d'agence inclus, est fixé à la somme de <b>${eur(hai)}</b> (${euroEnLettres(hai)}), `
    + `se décomposant en un prix net vendeur de <b>${eur(nv)}</b> (${euroEnLettres(nv)}) `
    + `et des honoraires de <b>${eur(honos)}</b> (${euroEnLettres(honos)}) toutes taxes comprises, `
    + `soit <b>${pct(taux)} TTC du prix net vendeur</b>, dont ${eur(tva)} de taxe sur la valeur ajoutée${aCharge ? `, <b>${aCharge}</b>` : ""}. `
    + (partFi !== undefined
      ? `Le partage des honoraires convenu à la délégation est inchangé : <b>${pct(partage)}</b> pour le Délégataire, soit <b>${eur(partFi)}</b> à ce prix. `
      : "")
    + "Ce prix se substitue, pour l'avenir, à celui stipulé à la délégation.";

  const av = ligne(avant), ap = ligne(apres);
  const comparaison = [
    { k: "Prix net vendeur", avant: av.nv, apres: ap.nv },
    { k: "Honoraires TTC", avant: `${av.honos} (${av.taux})`, apres: `${ap.honos} (${ap.taux})` },
    { k: "Prix de vente HAI", avant: av.hai, apres: ap.hai },
  ];
  const prixRegistre: LigneRegistre[] = [
    { k: "Prix net vendeur", note: "Somme revenant au propriétaire, hors honoraires", v: eur(nv) },
    { k: "Honoraires TTC", note: `Soit ${pct(taux)} TTC du prix net vendeur, dont ${eur(tva)} de TVA${aCharge ? ` · ${aCharge}` : ""}`, v: eur(honos) },
    ...(partFi !== undefined
      ? [{ k: "Part du Délégataire", note: `${pct(partage)} des honoraires, selon la délégation`, v: eur(partFi) }]
      : []),
    { k: "Prix de vente HAI", note: "Honoraires d'agence inclus · somme payée par l'acquéreur", v: eur(hai) },
  ];

  const suite = [
    "Toutes les autres clauses et conditions de la délégation demeurent inchangées et continuent de produire leur plein effet : "
      + "sa durée, le partage des honoraires, les obligations des parties et les pouvoirs conférés au Délégataire. "
      + "Le présent avenant ne proroge ni ne renouvelle la délégation.",
    "Le Délégant reste seul titulaire du mandat de vente consenti par le propriétaire. Il lui appartient de le modifier "
      + "dans les mêmes termes ; il garantit le Délégataire que le prix ci-dessus est bien celui auquel le propriétaire accepte de vendre.",
    "Le présent avenant fait partie intégrante de la délégation. En cas de contradiction, ses stipulations prévalent sur celles "
      + "de la délégation pour les seuls points qu'il modifie.",
  ];

  const lignes = [
    ag.siren ? { k: "Raison sociale", v: `${nomAgence} · ${ag.siren}` } : { k: "Raison sociale", v: nomAgence },
    { k: "Siège", v: ag.adresse || A_COMPLETER },
    { k: "Carte pro.", v: ag.carte || A_COMPLETER },
    { k: "Représentée par", v: ag.representant || A_COMPLETER },
  ];
  const contact = [e.negociateur?.tel, e.negociateur?.email].filter(Boolean).join(" — ") || MANDATAIRE.contactDefaut;

  return {
    trous,
    doc: {
      numeroMandat: numero,
      n,
      refEntete: `Avenant n° ${n} à la délégation n° ${numero} · France Immeuble`,
      eyebrow: `Délégation n° ${numero} · Registre des mandats · Avenant n° ${n}`,
      titre: `Avenant n° ${n} — ${sens === "baisse" ? "baisse" : sens === "hausse" ? "hausse" : "modification"} du prix`,
      sousTitre: `À la délégation de mandat n° ${numero}${signature ? ` signée le ${dateLongue(signature)}` : ""}`,
      heroMeta: ["Délégation de mandat", adresse, `Prise d'effet le ${dateCourte(effet)}`].join(" · "),
      mandants: [{
        rang: "Délégant", role: "Agence titulaire du mandat de vente", nom: nomAgence, lignes,
        qualiteSignature: ag.representant || A_COMPLETER,
      }],
      contactNegociateur: contact,
      objet,
      prixParagraphe,
      prixVignettes: {
        nv: eurCourt(nv), honos: eurCourt(honos), hai: eurCourt(hai),
        noteHonos: `${pct(taux)} TTC du net vendeur`,
        noteHai: "Honoraires d'agence inclus · payé par l'acquéreur",
        noteNv: "Revient au propriétaire",
      },
      comparaison,
      prixRegistre,
      suite,
      registreMention:
        `Le présent avenant est inscrit au registre des mandats de France Immeuble S.A.S. en marge de la délégation n° ${numero}, `
        + `sous la référence ${numero}-A${n}. Un exemplaire est remis au Délégant le jour de sa signature.`,
      /* MAV, 17/12 : pas de signature du propriétaire — celle du Délégant,
         qui atteste avoir son accord pour ce prix. */
      signatureIntro:
        `Le présent avenant est signé électroniquement le ${dateLongue(new Date())}, chaque partie en recevant un exemplaire. `
        + "Par sa signature, le Délégant atteste avoir recueilli l'accord du propriétaire sur le nouveau prix ; "
        + "le propriétaire n'est pas partie au présent avenant.",
      signataires: [
        { role: "Le Délégataire", nom: MANDATAIRE.nom, qualite: MANDATAIRE.representant },
        { role: "Le Délégant", nom: nomAgence, qualite: ag.representant || A_COMPLETER },
      ],
      lieu: "Paris",
      fiRole: "Délégataire",
      colonneAvant: "À la délégation (avant)",
    },
  };
}

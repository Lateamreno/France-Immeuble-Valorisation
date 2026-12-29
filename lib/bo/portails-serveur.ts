// Leboncoin et SeLoger — ce que le serveur fait d'une annonce : la préparer,
// l'envoyer sur un clic, la retirer, ranger ce que le portail en dit.
//
// Trois règles tiennent ici, et nulle part ailleurs :
//  - rien ne part sans le clic d'une personne connectée, sur un bien qui en a
//    le droit (`droitPortail`), dont le portail est coché, et dont l'annonce
//    est complète ET conforme au schéma du portail ;
//  - un bien qui perd ce droit (offre acceptée, vente, retrait, mandat échu)
//    est RETIRÉ d'office des portails — c'est une protection, pas un envoi ;
//  - une fiche qui change ne modifie pas l'annonce en ligne toute seule :
//    l'écran le dit, l'agent met à jour.
import { infosLogementDe } from "@/lib/bo/dossier-logement";
import { aCompleter, lignesLogement } from "@/lib/bo/caracteristiques";
import { estDetail } from "@/lib/bo/vente-detail";
import "server-only";
import { getAgentFiche, getBien } from "@/lib/bubble/server";
import { dpeExige } from "./vente-detail";
import { blocages, chargeUtile, empreinte, ficheArchivee, mandatEnVigueur, mandatPermetLigne, nomsACacher, photosEnLigne, type Blocage, type ChargeUtile } from "@/lib/diffusion";
import { masquerNoms } from "@/lib/masquer-noms";
import { BAREME_HONORAIRES } from "@/lib/vitrine";
import { invaliderTable } from "@/lib/bo/cache-tables";
import { regimeDe } from "@/lib/bo/mandat-doc";
import { annoncePortail, droitPortail, PORTAILS, type AnnoncePortail, type Portail } from "./portails";
import { appliquerNote, appliquerRetourLeboncoin, appliquerStatut, appliquerUrls, annonceAbsente, enLigne, enTraitement, publieIci, textePerime, type PublicationPortail } from "./portails-etat";
import { annonceSeLoger } from "./seloger";
import { lireDpeAnnonce, resumeDpe, type DpeAnnonce } from "./dpe-annonce";
import { annonceLeboncoin } from "./leboncoin";
import {
  annonceParIdentifiant, configSeLoger, contactsSeLoger, dernierStatut, envoyerAnnonce, statistiques, supprimerAnnonce, verifierAnnonce,
} from "./seloger-serveur";
import { ficheDeIdentifiant, lireContactSeLoger } from "./seloger-contacts";
import { referenceContact } from "./leboncoin-serveur";
import { recevoirContactPortail } from "./leads-site";
import {
  configLeboncoin, envLeboncoin, envoyerAnnonceLeboncoin, statistiquesLeboncoin, statutAnnonceLeboncoin, suiviLeboncoin, supprimerAnnonceLeboncoin, verifierAnnonceLeboncoin,
} from "./leboncoin-serveur";
import { deposerPhotos, effacerPhotos, planPhotos, type PhotoPrevue } from "./photos-portails";

const BAREME = process.env.FI_BAREME_HONORAIRES_URL ?? BAREME_HONORAIRES;
const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

export type Memoire = {
  coche?: boolean; titre?: string; texte?: string;
  /** Le texte automatique au moment de la retouche (16/12) : s'il a changé
   *  depuis (prix, état locatif), la retouche est périmée. */
  titreAuto?: string; texteAuto?: string;
  publie?: PublicationPortail;
};
type Memoires = Partial<Record<Portail, Memoire>>;

const memoires = (im: Record<string, unknown>): Memoires => (im.portails && typeof im.portails === "object" ? im.portails : {}) as Memoires;
/** L'environnement que vise ce déploiement, portail par portail. */
const envDe = (portail: Portail): "sandbox" | "production" => (portail === "seloger" ? configSeLoger().env : envLeboncoin());
/** L'annonce de cet environnement : une annonce d'essai n'est pas une annonce de production. */
const ici = (m: Memoire | undefined, portail: Portail) => publieIci(m?.publie, envDe(portail));

async function patch(immeubleId: string, p: Record<string, unknown>) {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : écriture impossible");
  const res = await fetch(`${SB_URL}/rest/v1/rpc/bo_patch_doc`, {
    method: "POST",
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_table: "bo_immeuble", p_id: immeubleId, p_patch: p }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Écriture Supabase ${res.status}: ${(await res.text()).slice(0, 200)}`);
  invaliderTable("bo_immeuble");
}

async function lireFiche(filtre: string): Promise<{ id: string; portails: Memoires; journal: unknown[] } | null> {
  if (!SB_KEY) return null;
  const res = await fetch(`${SB_URL}/rest/v1/bo_immeuble?select=id,portails:data->portails,journal:data->diffusion_journal&${filtre}&limit=1`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return null;
  const [l] = (await res.json().catch(() => [])) as { id: string; portails: Memoires | null; journal: unknown[] | null }[];
  return l ? { id: l.id, portails: l.portails ?? {}, journal: Array.isArray(l.journal) ? l.journal : [] } : null;
}

/**
 * Modifie la mémoire d'un portail sur la fiche. Relit juste avant d'écrire :
 * `bo_patch_doc` remplace la clé `portails` entière, et un retour du portail
 * peut arriver pendant qu'un agent enregistre son texte.
 */
export async function ecrireMemoire(immeubleId: string, portail: Portail, fn: (m: Memoire) => Memoire, geste?: { par?: string; texte: string }) {
  const f = await lireFiche(`id=eq.${encodeURIComponent(immeubleId)}`);
  if (!f) throw new Error("Fiche introuvable.");
  const suivant = fn(f.portails[portail] ?? {});
  for (const k of Object.keys(suivant) as (keyof Memoire)[]) if (suivant[k] === undefined || suivant[k] === "") delete suivant[k];
  const p: Record<string, unknown> = { portails: { ...f.portails, [portail]: suivant } };
  /* Le même journal que le site et Plein Bail : qui a publié, retiré, et quand. */
  if (geste) p.diffusion_journal = [...f.journal, { le: new Date().toISOString(), agent: geste.par, destination: portail, geste: geste.texte }].slice(-100);
  await patch(immeubleId, p);
}

/** Le DPE de la case des annonces, saisi par l'agent (MAV, 09/12). Vide, la
 *  case reste vide sur les deux portails. Vaut pour SeLoger et Leboncoin. */
export async function ecrireDpeAnnonce(immeubleId: string, d: DpeAnnonce | null, par?: string) {
  const f = await lireFiche(`id=eq.${encodeURIComponent(immeubleId)}`);
  if (!f) throw new Error("Fiche introuvable.");
  const lu = d ? lireDpeAnnonce(d) : { incomplet: [] as string[] };
  await patch(immeubleId, {
    dpe_annonce: d,
    diffusion_journal: [...f.journal, { le: new Date().toISOString(), agent: par, destination: "portails", geste: `DPE de l'annonce : ${d ? resumeDpe(lu) : "case vide"}` }].slice(-100),
  });
}

/* ---------------------------------------------------------------- Préparer */

export type Envoi = {
  /** Ce que le portail appellera ce bien. */
  type: string;
  /** L'annonce au format du portail est-elle conforme à son schéma ? */
  conforme: boolean;
  erreurs: string[];
  manques: string[];
  remarques: string[];
  photos: number;
  /** Photos écartées : captures Street View, interdites dans une annonce. */
  photosEcartees: number;
  /** Ce qui part, ligne à ligne, pour relecture. */
  resume: { label: string; valeur: string }[];
  empreinte: string;
};

export type PortailPret = {
  portail: Portail;
  auto: AnnoncePortail;
  memoire: Memoire;
  envoi: Envoi;
  /** Une annonce envoyée dans l'autre environnement (essai, ou production vue depuis un essai). */
  ailleurs?: PublicationPortail;
  /** Peut-on envoyer pour de bon, et sinon pourquoi. */
  branche: boolean;
  blocage?: string;
  env?: "sandbox" | "production";
  corps: Record<string, unknown>;
  /** Notre identifiant chez le portail. */
  identifiant: string;
  /** Les photos de CE portail : la première est étiquetée pour son recadrage (MAV, 15/12, R2). */
  plan: PhotoPrevue[];
};

export type Preparation = {
  immeubleId: string;
  statutBien: string;
  droit: { ok: boolean; motif?: string };
  blocages: Blocage[];
  photo: boolean;
  plan: PhotoPrevue[];
  charge: ChargeUtile;
  portails: PortailPret[];
  /** Le DPE saisi pour la case des annonces (MAV, 09/12), tel qu'enregistré. */
  dpe: DpeAnnonce | null;
};

/** Le corps d'une annonce, lu en profondeur pour le résumé affiché à l'agent. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- objet libre, déjà vérifié contre le schéma du portail
type Champs = Record<string, any>;

const euros = (n: unknown) => (typeof n === "number" ? `${Math.round(n).toLocaleString("fr-FR").replace(/[  ]/g, " ")} €` : "—");

export async function preparerPortails(immeubleId: string): Promise<Preparation | null> {
  const b = await getBien(immeubleId);
  if (!b) return null;
  const mandat = mandatEnVigueur(b.mandats);
  const agent = await getAgentFiche(String((mandat?.AGENT as string | undefined) ?? b.im.AGENT ?? "")).catch(() => null);
  const charge = chargeUtile(b, mandat, agent, "online", BAREME);
  const enCopropriete = b.im.en_copropriete === true;
  /* Une maison de la vente au détail se vend seule sans copropriété (28/12). */
  const venduSeul = enCopropriete || estDetail(b.im);
  /* Les caractéristiques du logement (onglet « Le logement », 28/12) et le
     type de sa ligne d'état locatif (« T3 », « Maison »). */
  const lignePrincipale = b.lots.find((l) => /^(logement|habitation)/i.test(String(l.Destination ?? "")) && String(l.Type_bail ?? "") !== "Rattaché à un lot");
  const logement = venduSeul ? { infos: infosLogementDe(b.im), typeLot: typeof lignePrincipale?.Type_lot === "string" ? lignePrincipale.Type_lot : undefined } : undefined;
  /* Pour l'écran : ce que l'annonce dira du logement, et ce qu'il reste à saisir. */
  const usageLog = charge.lots.filter((l) => !["cave", "parking", "parking_ext", "parking_ss", "box", "box_ss", "autre"].includes(l.type_lot));
  const duLot = logement && usageLog.length === 1 && usageLog[0].type_lot.startsWith("habitation_") ? {
    typeLot: logement.typeLot, maison: usageLog[0].type_lot === "habitation_maison", etage: usageLog[0].etage,
    surfaceHabitable: usageLog[0].surface_carrez ?? usageLog[0].surface_m2,
    caves: charge.lots.filter((l) => l.type_lot === "cave").length,
    parkings: charge.lots.filter((l) => l.type_lot.startsWith("parking") || l.type_lot.startsWith("box")).length,
  } : undefined;
  const resumeLogement = logement && duLot ? [
    { label: "Le logement", valeur: lignesLogement(logement.infos, duLot).join(" · ") || "Rien de saisi dans l'onglet « Le logement »" },
    ...(aCompleter(logement.infos, duLot).length ? [{ label: "À compléter", valeur: `${aCompleter(logement.infos, duLot).join(", ")} (onglet « Le logement »)` }] : []),
  ] : [];
  const m = memoires(b.im);
  const [cfgSl, cfgLbc] = [configSeLoger(), await configLeboncoin()];
  const rue = typeof b.im.adresse_rue === "string" ? b.im.adresse_rue.trim() || undefined : undefined;
  /* Pour SeLoger seulement (04/12) : numéro, code INSEE et point GPS, jamais affichés chez eux. */
  const numeroRue = [b.im.adresse_numero_rue, b.adr?.numero_rue].map((v) => (v === undefined || v === null ? "" : String(v).trim())).find(Boolean);
  const insee = [b.adr?.VILLE_INSEE].map((v) => String(v ?? "").trim()).find((v) => /^\d[0-9AB]\d{3}$/i.test(v));
  const coordonnees = typeof charge.bien.lat === "number" && typeof charge.bien.lng === "number" ? { lat: charge.bien.lat, lng: charge.bien.lng } : undefined;
  const numero = mandat?.numero === undefined || mandat?.numero === null || mandat?.numero === "" ? undefined : String(mandat.numero);
  const regime = regimeDe(mandat?.Type_exclu);
  const droit = droitPortail(b.im.Statut, mandatPermetLigne(mandat), ficheArchivee(b.im));
  /* Les blocages du bien valent pour toute publication en ligne, sauf la case
     « Plein Bail », qui ne regarde pas les portails. */
  const blocs = blocages(b, mandat);
  /* Vente au détail : SeLoger et Leboncoin veulent la lettre ET la
     consommation du DPE d'un logement (décision du 18/12). */
  const dpePortails = dpeExige(b.im, b.lots, !!lireDpeAnnonce(b.im.dpe_annonce).energie).dpeAnnonce;

  let plan: PhotoPrevue[] = [];
  const portails = (Object.keys(PORTAILS) as Portail[]).map((portail): PortailPret => {
    const auto = annoncePortail(charge, portail, { enCopropriete, venduSeul, logement, dpe: b.im.dpe_annonce });
    const brute = m[portail] ?? {};
    /* L'annonce d'un autre environnement ne compte pas ici : ni « en ligne », ni à mettre à jour. */
    const memoire: Memoire = { ...brute, publie: ici(brute, portail) };
    const ailleurs = brute.publie && !memoire.publie ? brute.publie : undefined;
    /* MAV, 16/12 : « y compris le texte si quelque chose a bougé dans l'état
       locatif ». Une retouche faite sur un texte automatique qui a changé
       depuis (prix, lots, loyers) est périmée : le texte automatique reprend. */
    const retouchePerimee = textePerime(memoire, auto);
    const brut = retouchePerimee
      ? { titre: auto.titre, texte: auto.texte }
      : { titre: memoire.titre ?? auto.titre, texte: memoire.texte ?? auto.texte };
    /* MAV, 17/12 : jamais le nom de l'enseigne ni du locataire, même dans un
       texte retouché à la main. */
    const noms = nomsACacher(b);
    const texte = { titre: masquerNoms(brut.titre, noms), texte: masquerNoms(brut.texte, noms) };
    /* SeLoger garde la photo au centre en 4:3 (mesuré le 15/12 sur une vignette) ;
       Leboncoin, faute de mesure, est calé sur un carré, le cas le plus serré. */
    /* 30 photos pour SeLoger et Leboncoin (MAV, 29/12), pas les 15 de Plein Bail. */
    const photos = planPhotos(immeubleId, { ...charge, photos: photosEnLigne(b) }, auto.etiquette ? { ...auto.etiquette, cadre: portail === "seloger" ? 4 / 3 : 1 } : undefined);
    plan = photos.photos;
    const urls = photos.photos.map((p) => p.url);
    const contact = [charge.contact.nom, charge.contact.telephone].filter(Boolean).join(" · ") || "—";
    const lieu = [charge.bien.code_postal, charge.bien.ville].filter(Boolean).join(" ") || "—";
    if (portail === "seloger") {
      const a = annonceSeLoger(charge, texte, { enCopropriete, venduSeul, logement, photos: urls, rue, numero: numeroRue, codeInsee: insee, coordonnees, mandat: { numero, exclusif: regime === "exclusif" }, reglages: cfgSl.reglages, dpe: b.im.dpe_annonce });
      const v = verifierAnnonce(a.corps);
      const data = a.corps.data as Champs;
      return {
        portail, auto, memoire, ailleurs, corps: a.corps, identifiant: a.identifiant, plan: photos.photos,
        branche: cfgSl.branche, env: cfgSl.env,
        blocage: cfgSl.branche ? undefined : `Identifiants SeLoger absents (${cfgSl.manque.join(", ")}).`,
        envoi: {
          type: a.type.libelle, conforme: v.conforme, erreurs: v.erreurs, manques: [...a.manques, ...(dpePortails ? [dpePortails] : [])], remarques: a.remarques,
          photos: urls.length, photosEcartees: photos.ecartees, empreinte: empreinte(a.corps),
          resume: [
            { label: "Rangé comme", valeur: `${a.type.libelle} (${[data.estateType, ...Object.values(data.estateSubType ?? {})].join(" / ")})` },
            { label: "Sites", valeur: (a.corps.portals as string[]).join(", ") },
            { label: "Prix affiché", valeur: `${euros(data.prices.buy.price.amount)} honoraires inclus` },
            { label: "Honoraires", valeur: data.prices.brokerageFee.feeNote?.fr ?? "—" },
            ...(data.prices.buy.rentalIncome ? [{ label: "Loyers", valeur: `${euros(data.prices.buy.rentalIncome.amount)} par an` }] : []),
            ...resumeLogement,
            { label: "DPE", valeur: resumeDpe(lireDpeAnnonce(b.im.dpe_annonce)) },
            { label: "Lieu", valeur: `${lieu}${cfgSl.reglages.lieu === "quartier" && rue ? `, ${rue}${numeroRue || coordonnees ? " — numéro et point GPS transmis à SeLoger, jamais affichés (précision partielle)" : ""}` : " — ni rue ni numéro"}` },
            { label: "Contact", valeur: contact },
            { label: "Référence", valeur: String(data.metaData.source.offererMarketingKey) },
          ],
        },
      };
    }
    const a = annonceLeboncoin(charge, texte, { enCopropriete, venduSeul, logement, photos: urls, rue, mandat: { numero, regime }, reglages: cfgLbc.reglages, dpe: b.im.dpe_annonce });
    const v = verifierAnnonceLeboncoin(a.corps);
    const re = (a.corps.ad as Champs).real_estate;
    const hono = re.outgoings.fees_at_the_expanse_of === "2"
      ? "À la charge du vendeur"
      : re.price_details.price_except_fees
        ? `${euros(re.outgoings.negotiating_fees)} à la charge de l'acquéreur, soit ${String(re.outgoings.fees_ratio).replace(".", ",")} % — prix hors honoraires ${euros(re.price_details.price_except_fees)}`
        : re.outgoings.negotiating_fees ? `${euros(re.outgoings.negotiating_fees)} à la charge de l'acquéreur` : "—";
    return {
      portail, auto, memoire, ailleurs, corps: a.corps, identifiant: a.reference, plan: photos.photos,
      branche: cfgLbc.branche, blocage: cfgLbc.blocage, env: cfgLbc.env === "production" ? "production" : "sandbox",
      envoi: {
        type: a.type.libelle, conforme: v.conforme, erreurs: v.erreurs, manques: [...a.manques, ...(dpePortails ? [dpePortails] : [])], remarques: a.remarques,
        photos: urls.length, photosEcartees: photos.ecartees, empreinte: empreinte(a.corps),
        resume: [
          { label: "Rangé comme", valeur: `${a.type.libelle} (${a.type.categorie === 4 ? "Bureaux et commerces" : "Ventes immobilières"})` },
          { label: "Prix affiché", valeur: `${euros((a.corps.ad as Champs).price[0])} honoraires inclus` },
          { label: "Honoraires", valeur: hono },
          ...(re.outgoings.property_tax ? [{ label: "Taxe foncière", valeur: `${euros(re.outgoings.property_tax)} par an` }] : []),
          ...resumeLogement,
          { label: "DPE", valeur: resumeDpe(lireDpeAnnonce(b.im.dpe_annonce)) },
          { label: "Lieu", valeur: `${lieu}${cfgLbc.reglages.lieu === "quartier" && rue ? `, ${rue} (sans numéro, sans point sur la carte)` : " — ni rue ni numéro"}` },
          { label: "Contact", valeur: contact },
          { label: "Référence", valeur: a.reference },
        ],
      },
    };
  });

  const dpe = b.im.dpe_annonce && typeof b.im.dpe_annonce === "object" ? (b.im.dpe_annonce as DpeAnnonce) : null;
  return { immeubleId, statutBien: String(b.im.Statut ?? ""), droit, blocages: blocs, photo: plan.length > 0, plan, charge, portails, dpe };
}

/* ------------------------------------------------------- Publier et retirer */

export type ResultatPortail = { ok: true; message: string } | { ok: false; message: string; simulation?: boolean; details?: string[] };

export async function publier(immeubleId: string, portail: Portail, par: string | undefined): Promise<ResultatPortail> {
  const prep = await preparerPortails(immeubleId);
  const p = prep?.portails.find((x) => x.portail === portail);
  if (!prep || !p) return { ok: false, message: "Fiche introuvable." };
  const nom = PORTAILS[portail].nom;
  if (p.memoire.coche !== true) return { ok: false, message: `Cochez d'abord ${nom} pour ce bien.` };
  if (!prep.droit.ok) return { ok: false, message: prep.droit.motif ?? "Ce bien ne peut pas être publié en ligne." };
  if (prep.blocages.length) return { ok: false, message: "Le bien n'est pas publiable.", details: prep.blocages.map((b) => b.label) };
  if (p.envoi.manques.length) return { ok: false, message: "L'annonce est incomplète.", details: p.envoi.manques };
  if (!p.envoi.conforme) return { ok: false, message: `L'annonce n'est pas conforme au format de ${nom}.`, details: p.envoi.erreurs };
  if (!p.branche) {
    return {
      ok: false, simulation: true,
      message: `Simulation : l'annonce est complète et conforme au format de ${nom}, mais rien n'a été envoyé. ${p.blocage ?? ""}`.trim(),
    };
  }

  /* Une annonce en production ne se remplace pas par un essai : la preview
     écrit dans la même base, et l'essai effacerait la trace de la vraie annonce. */
  if (p.env === "sandbox" && p.ailleurs?.env === "production" && enLigne(p.ailleurs)) {
    return { ok: false, message: `Ce bien a une annonce en production chez ${nom} : l'essai dans l'environnement de test est refusé d'ici.` };
  }

  /* Les photos d'abord : un portail qui ne peut pas les télécharger met l'annonce en erreur. */
  const depot = await deposerPhotos(p.plan);
  if (!depot.urls.length) return { ok: false, message: "Aucune photo n'a pu être préparée pour le portail : rien n'a été envoyé." };
  if (depot.echecs) {
    return { ok: false, message: `${depot.echecs} photo${depot.echecs > 1 ? "s n'ont" : " n'a"} pas pu être préparée${depot.echecs > 1 ? "s" : ""} : rien n'a été envoyé. Réessayez, ou retirez-la des photos de la fiche.` };
  }

  const avant = p.memoire.publie;
  const maintenant = new Date().toISOString();
  if (portail === "seloger") {
    /* Jamais de doublon : l'identifiant gardé, sinon celui que SeLoger connaît déjà pour ce bien. */
    const id = (avant?.id && !avant.retireLe ? avant.id : undefined) ?? (await annonceParIdentifiant(p.identifiant));
    const r = await envoyerAnnonce(p.corps, id);
    if (!r.ok) return { ok: false, message: `SeLoger a refusé l'annonce : ${r.message}`, details: r.erreurs };
    await ecrireMemoire(immeubleId, portail, (m) => ({
      ...m,
      publie: { ...(id && avant ? m.publie : {}), id: r.classifiedId, env: p.env, le: maintenant, par, empreinte: p.envoi.empreinte, retireLe: undefined, retireMotif: undefined },
    }), { par, texte: id ? "annonce mise à jour" : `annonce envoyée${p.env === "sandbox" ? " (bac à sable)" : ""}` });
    return {
      ok: true,
      message: `${id ? "Mise à jour envoyée" : "Annonce envoyée"} à SeLoger${p.env === "sandbox" ? " (bac à sable : rien n'est visible du public)" : ""}. La mise en ligne prend de quelques secondes à quelques minutes ; le statut s'affiche ici.`,
    };
  }
  /* Une annonce refusée ou retirée par Leboncoin n'existe plus chez eux : on la recrée. */
  const existe = enLigne(avant);
  const test = p.env === "sandbox";
  const r = await envoyerAnnonceLeboncoin(p.corps, existe);
  if (!r.ok) {
    return {
      ok: false,
      message: enTraitement(r.message)
        ? "Leboncoin traite encore le dernier envoi de cette annonce et refuse d'y toucher pour l'instant. Réessayez dans quelques minutes."
        : `Leboncoin a refusé l'annonce : ${r.message}`,
    };
  }
  await ecrireMemoire(immeubleId, portail, (m) => ({
    ...m,
    publie: {
      ...(existe ? m.publie : {}), id: p.identifiant, env: p.env, le: maintenant, par, empreinte: p.envoi.empreinte,
      statut: undefined, statutLe: undefined, message: undefined, retireLe: undefined, retireMotif: undefined, retraitEnAttente: undefined,
    },
  }), { par, texte: existe ? "annonce mise à jour" : `annonce envoyée${test ? " (environnement de test)" : ""}` });
  return {
    ok: true,
    message: `${existe ? "Mise à jour envoyée" : "Annonce envoyée"} à Leboncoin${test ? " (environnement de test : rien n'est visible du public)" : ""}. Leur réponse « acceptée » ne veut pas dire « en ligne » : le statut arrive ensuite, ou se relit ici.`,
  };
}

export async function retirer(immeubleId: string, portail: Portail, motif: string, par: string | undefined): Promise<ResultatPortail> {
  const f = await lireFiche(`id=eq.${encodeURIComponent(immeubleId)}`);
  const publie = ici(f?.portails[portail], portail);
  if (!f || !publie?.id || publie.retireLe) return { ok: false, message: "Aucune annonce en ligne sur ce portail." };
  if (portail === "seloger") {
    const r = await supprimerAnnonce(publie.id);
    /* 404 : SeLoger ne la connaît plus, elle est donc déjà retirée. */
    if (!r.ok && r.status !== 404) return { ok: false, message: `SeLoger n'a pas retiré l'annonce : ${r.message}` };
  } else {
    const cfg = await configLeboncoin();
    if (!cfg.reglages.userId) return { ok: false, message: "Compte Leboncoin inconnu : retrait impossible d'ici." };
    const r = await supprimerAnnonceLeboncoin(cfg.reglages.userId, publie.id);
    /* « Nonexistent » : Leboncoin ne la connaît plus, elle est donc déjà retirée. */
    if (!r.ok && r.status !== 404 && !annonceAbsente(r.message)) {
      /* Leboncoin traite encore le dernier envoi : il refuse le retrait. On le
         note, et il se refait tout seul — un bien qui n'a plus le droit d'être
         en ligne ne doit pas y rester parce qu'un retrait est tombé trop tôt. */
      if (enTraitement(r.message)) {
        const deja = !!publie.retraitEnAttente;
        await ecrireMemoire(immeubleId, portail, (m) => ({
          ...m, publie: { ...m.publie, retraitEnAttente: m.publie?.retraitEnAttente ?? { le: new Date().toISOString(), motif } },
        }), deja ? undefined : { par, texte: `retrait demandé (${motif}) — en attente, Leboncoin traite encore le dernier envoi` });
        return { ok: false, message: "Leboncoin traite encore le dernier envoi de cette annonce et refuse le retrait pour l'instant. Le retrait est noté : le back-office le refait à chaque enregistrement de la fiche, à la relève du matin, ou d'un clic sur « Relire le statut et les chiffres »." };
      }
      return { ok: false, message: `Leboncoin n'a pas retiré l'annonce : ${r.message}` };
    }
  }
  await ecrireMemoire(immeubleId, portail, (m) => ({ ...m, publie: { ...m.publie, retireLe: new Date().toISOString(), retireMotif: motif, retraitEnAttente: undefined } }), { par, texte: `annonce retirée : ${motif}` });
  /* Plus aucune annonce en ligne : les copies publiques des photos s'en vont. */
  const autre = (Object.keys(PORTAILS) as Portail[]).some((x) => x !== portail && enLigne(ici(f.portails[x], x)));
  if (!autre) await effacerPhotos(immeubleId).catch(() => 0);
  return { ok: true, message: `Annonce retirée de ${PORTAILS[portail].nom}.` };
}

/**
 * Appelé après chaque enregistrement d'une fiche. Ne fait rien pour un bien
 * qui n'a pas d'annonce sur un portail ; retire l'annonce d'un bien qui n'a
 * plus le droit d'y être.
 */
export async function synchroniserPortails(immeubleId: string): Promise<void> {
  const f = await lireFiche(`id=eq.${encodeURIComponent(immeubleId)}`);
  const enCours = (Object.keys(PORTAILS) as Portail[]).filter((p) => enLigne(ici(f?.portails[p], p)));
  if (!f || !enCours.length) return;
  /* Un retrait refusé parce que le portail traitait encore l'annonce : on le refait. */
  for (const p of [...enCours]) {
    const attente = ici(f.portails[p], p)?.retraitEnAttente;
    if (!attente) continue;
    const r = await retirer(immeubleId, p, attente.motif, "retrait repris");
    if (r.ok) enCours.splice(enCours.indexOf(p), 1);
  }
  if (!enCours.length) return;
  const b = await getBien(immeubleId);
  if (!b) return;
  const droit = droitPortail(b.im.Statut, mandatPermetLigne(mandatEnVigueur(b.mandats)), ficheArchivee(b.im));
  if (droit.ok) {
    await mettreAJourSiChange(immeubleId, enCours);
    return;
  }
  for (const p of enCours) {
    const r = await retirer(immeubleId, p, droit.motif ?? "le bien n'est plus publiable", "retrait d'office");
    if (!r.ok) console.error("[portails] retrait d'office impossible", { immeubleId, portail: p, message: r.message });
  }
}

/**
 * MAV, 16/12 : « quand je modifie un prix, les annonces […] SeLoger et
 * Leboncoin sont modifiées en fonction, y compris le texte si quelque chose a
 * bougé dans l'état locatif ». Revirement de la règle du 30/11 (« une fiche qui
 * change ne modifie pas l'annonce toute seule ») : après l'enregistrement d'une
 * fiche — le geste d'une personne connectée —, une annonce en ligne dont ce qui
 * partirait diffère de ce qui est parti (empreinte) est renvoyée sur le même
 * identifiant. Une annonce devenue incomplète ou non conforme n'est pas
 * renvoyée : l'écran le dit, comme avant.
 */
async function mettreAJourSiChange(immeubleId: string, enCours: Portail[]) {
  const prep = await preparerPortails(immeubleId);
  if (!prep || !prep.droit.ok || prep.blocages.length) return;
  for (const portail of enCours) {
    const p = prep.portails.find((x) => x.portail === portail);
    const publie = p?.memoire.publie;
    if (!p || !publie?.id || publie.retireLe || publie.retraitEnAttente) continue;
    if (!publie.empreinte || publie.empreinte === p.envoi.empreinte) continue;
    if (!p.branche || p.envoi.manques.length || !p.envoi.conforme || p.memoire.coche !== true) {
      console.warn("[portails] mise à jour automatique retenue", { immeubleId, portail, manques: p.envoi.manques, erreurs: p.envoi.erreurs });
      continue;
    }
    /* La retouche périmée part avec : le texte automatique la remplace. */
    if (textePerime(p.memoire, p.auto)) {
      await ecrireMemoire(immeubleId, portail, (m) => ({ ...m, titre: undefined, texte: undefined, titreAuto: undefined, texteAuto: undefined }),
        { par: "mise à jour automatique", texte: "texte retouché remplacé par le texte automatique : le prix ou l'état locatif a changé" });
    }
    const r = await publier(immeubleId, portail, "mise à jour automatique (fiche modifiée)");
    if (!r.ok) console.warn("[portails] mise à jour automatique refusée", { immeubleId, portail, message: r.message });
  }
}

/* ------------------------------------------------------------------ Retours */

/** Relit chez Leboncoin le statut d'une annonce, son adresse, l'erreur d'intégration s'il y en a une, et ses chiffres. */
async function actualiserLeboncoin(immeubleId: string): Promise<ResultatPortail> {
  const f = await lireFiche(`id=eq.${encodeURIComponent(immeubleId)}`);
  const publie = ici(f?.portails.lbc, "lbc");
  if (!publie?.id) return { ok: false, message: "Aucune annonce envoyée à Leboncoin pour ce bien." };
  /* Un retrait resté en attente passe avant la lecture : c'est lui qu'on attend. */
  if (publie.retraitEnAttente && !publie.retireLe) {
    const r = await retirer(immeubleId, "lbc", publie.retraitEnAttente.motif, "retrait repris");
    if (r.ok) return r;
  }
  const cfg = await configLeboncoin();
  const userId = cfg.reglages.userId;
  if (!cfg.branche || !userId) return { ok: false, message: cfg.blocage ?? "Leboncoin n'est pas branché." };
  const [statut, stats, suivi] = await Promise.all([statutAnnonceLeboncoin(publie.id), statistiquesLeboncoin(userId, [publie.id]), suiviLeboncoin(userId)]);
  const m = stats.par.get(publie.id);
  const erreur = suivi.find((l) => l.reference === publie.id)?.erreur;
  await ecrireMemoire(immeubleId, "lbc", (mem) => {
    let p = mem.publie ?? {};
    /* « online » et son adresse ; un autre statut s'affiche tel que Leboncoin le dit. */
    if (statut?.status && !p.retireLe) p = appliquerRetourLeboncoin(p, { status: statut.status, url: statut.url, note: erreur });
    else if (erreur && !p.message) p = { ...p, message: erreur };
    if (m) {
      const jour = new Date().toISOString().slice(0, 10);
      p = {
        ...p,
        stats: {
          le: new Date().toISOString(), depuis: (p.le ?? jour).slice(0, 10), jusquA: jour,
          vues: m.vues, emails: m.messages, appels: m.appels, appelsManques: m.appelsManques, telephones: m.telephones, favoris: m.favoris,
        },
      };
    }
    return { ...mem, publie: p };
  });
  const sansStats = !m && stats.status === 403 ? " Les statistiques ne sont pas ouvertes sur ce compte Leboncoin : à leur demander." : "";
  return { ok: true, message: `${statut?.status || m ? "Statut et chiffres relus chez Leboncoin." : "Leboncoin n'a encore rien à dire de cette annonce."}${sansStats}` };
}

/** Un retour poussé par Leboncoin (webhook) : en ligne, modifiée, supprimée, refusée. */
export async function retourLeboncoin(b: { partner_unique_reference?: unknown; status?: unknown; url?: unknown; note?: unknown }): Promise<{ ok: boolean; message: string }> {
  const reference = typeof b.partner_unique_reference === "string" ? b.partner_unique_reference : "";
  const status = typeof b.status === "string" ? b.status : "";
  if (!reference || !status) return { ok: false, message: "Bad value [partner_unique_reference, status]" };
  const id = await immeubleDeReference(reference);
  /* Annonce inconnue du BO (annonce d'essai, fiche supprimée) : on accuse réception, sans rien écrire. */
  if (!id) return { ok: true, message: "Success, ad status recorded (unknown reference, ignored)" };
  const note = typeof b.note === "string" ? b.note.slice(0, 1000) : undefined;
  const refus = /^ad_rejected_/.test(status);
  await ecrireMemoire(id, "lbc", (m) => (m.publie && ici(m, "lbc")?.id ? { ...m, publie: appliquerRetourLeboncoin(m.publie, { status, url: typeof b.url === "string" ? b.url : undefined, note }) } : m),
    refus ? { par: "Leboncoin", texte: `${status === "ad_rejected_moderation" ? "annonce retirée par la modération" : "annonce refusée"}${note ? ` : ${note.slice(0, 200)}` : ""}` } : undefined);
  if (refus) console.warn("[leboncoin] annonce refusée", { immeubleId: id, status, note: note?.slice(0, 200) });
  return { ok: true, message: "Success, ad status recorded" };
}

/** Relit le statut et les statistiques d'une annonce, à la demande. */
export async function actualiser(immeubleId: string, portail: Portail): Promise<ResultatPortail> {
  if (portail === "lbc") return actualiserLeboncoin(immeubleId);
  const f = await lireFiche(`id=eq.${encodeURIComponent(immeubleId)}`);
  const publie = ici(f?.portails.seloger, "seloger");
  if (!publie?.id) return { ok: false, message: "Aucune annonce envoyée à SeLoger pour ce bien." };
  if (!configSeLoger().branche) return { ok: false, message: "SeLoger n'est pas branché." };
  const jusquA = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const depuis = (publie.le ?? jusquA).slice(0, 10);
  const [statut, stats] = await Promise.all([dernierStatut(publie.id), statistiques([`FI:${immeubleId}`], { depuis, jusquA })]);
  const s = stats[0];
  await ecrireMemoire(immeubleId, "seloger", (m) => {
    let p = m.publie ?? {};
    if (statut) p = appliquerStatut(p, statut);
    if (s) {
      p = {
        ...p,
        stats: {
          le: new Date().toISOString(),
          depuis: depuis > jusquA ? jusquA : depuis,
          jusquA,
          affichages: s.total.cardView, vues: s.total.detailView, emails: s.total.emailContacts, appels: s.total.callContacts,
        },
      };
    }
    return { ...m, publie: p };
  });
  return { ok: true, message: statut || s ? "Statut et chiffres relus chez SeLoger." : "SeLoger n'a encore rien à dire de cette annonce." };
}

/** Un retour poussé par SeLoger (webhook) : statut, adresse publique ou note de qualité. */
export async function retourSeLoger(classifiedId: string, evenement: string, corps: unknown): Promise<{ ok: boolean; message: string }> {
  if (!/^[0-9a-f-]{8,64}$/i.test(classifiedId)) return { ok: false, message: "Identifiant d'annonce invalide." };
  const f = await lireFiche(`data->portails->seloger->publie->>id=eq.${encodeURIComponent(classifiedId)}`);
  /* Annonce inconnue du BO (bac à sable d'un autre poste, annonce supprimée) : on accuse réception, sans rien écrire. */
  if (!f) return { ok: true, message: "Annonce inconnue du BO : ignorée." };
  const e = evenement.toLowerCase();
  await ecrireMemoire(f.id, "seloger", (m) => {
    /* Un retour sur une annonce de l'autre environnement ne touche pas la nôtre. */
    if (m.publie && !ici(m, "seloger")) return m;
    const p = m.publie ?? {};
    if (e === "statuses" && corps && typeof corps === "object" && !Array.isArray(corps)) return { ...m, publie: appliquerStatut(p, corps as Record<string, never>) };
    if (e === "urlcallback" && Array.isArray(corps)) return { ...m, publie: appliquerUrls(p, corps as Record<string, never>[]) };
    if (e === "qualityscore" && corps && typeof corps === "object") return { ...m, publie: appliquerNote(p, corps as Record<string, never>) };
    return m;
  });
  return { ok: true, message: "ok" };
}

/** Le bien d'une référence Leboncoin (`FI-<identifiant>`), ou rien. */
export async function immeubleDeReference(reference: string): Promise<string | null> {
  const id = reference.startsWith("FI-") ? reference.slice(3) : null;
  if (!id || !/^[A-Za-z0-9_-]{6,120}$/.test(id)) return null;
  const f = await lireFiche(`id=eq.${encodeURIComponent(id)}`);
  return f?.id ?? null;
}

/* ----------------------------------------------------------------- Contacts */

export type ContactRange = { ok: boolean; deja?: boolean; message: string };

/**
 * Range un contact lu chez SeLoger : une demande ouverte sur le bien, à
 * traiter par l'agent, comme une demande de dossier du site. Le même contact
 * reçu deux fois (notification rejouée, puis relève) ne crée rien de plus.
 * Un contact sur une annonce que le BO ne connaît pas est refusé, et dit pourquoi.
 */
export async function rangerContactSeLoger(brut: unknown): Promise<ContactRange> {
  const l = lireContactSeLoger(brut);
  if (!l.ok) return { ok: true, message: `Non rangé : ${l.raison}` };
  const c = l.contact;
  let bien: string | undefined;
  if (c.identifiantBien) {
    const fiche = ficheDeIdentifiant(c.identifiantBien);
    bien = fiche ? (await lireFiche(`id=eq.${encodeURIComponent(fiche)}`))?.id : undefined;
    if (!bien) return { ok: true, message: "Non rangé : annonce inconnue du BO." };
  }
  const r = await recevoirContactPortail("SeLoger", referenceContact("seloger", [c.leadId]), {
    bien, prenom: c.prenom, nom: c.nom, email: c.email, telephone: c.telephone, message: c.message, projet: c.projet, recherche: c.recherche,
  });
  return { ok: true, deja: r.deja, message: r.deja ? "Déjà rangé." : "Rangé." };
}

/** Les fiches qui ont une annonce en ligne sur un portail. */
async function fichesEnLigne(portail: Portail): Promise<{ id: string; portails: Memoires | null }[]> {
  if (!SB_KEY) return [];
  const res = await fetch(`${SB_URL}/rest/v1/bo_immeuble?select=id,portails:data->portails&data->portails->${portail}->publie->>id=not.is.null&limit=300`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store",
  }).catch(() => null);
  const fiches = res?.ok ? ((await res.json().catch(() => [])) as { id: string; portails: Memoires | null }[]) : [];
  return fiches.filter((f) => enLigne(ici(f.portails?.[portail] ?? undefined, portail)));
}

export async function annoncesEnLigne(portail: Portail): Promise<number> {
  return (await fichesEnLigne(portail)).length;
}

const CLE_RELEVE = "portails_releve";

async function derniereReleve(): Promise<string | undefined> {
  if (!SB_KEY) return undefined;
  const r = await fetch(`${SB_URL}/rest/v1/fi_portail_etat?cle=eq.${CLE_RELEVE}&select=valeurs&limit=1`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" }).catch(() => null);
  const [l] = r?.ok ? ((await r.json().catch(() => [])) as { valeurs?: { le?: string } }[]) : [];
  return l?.valeurs?.le;
}

/**
 * La relève du matin (cron de 8 h, `/api/site/tourner`) : pour chaque annonce
 * en ligne chez SeLoger, son statut et ses chiffres de la veille ; puis les
 * contacts que leur notification n'aurait pas réussi à livrer. Lecture seule
 * chez le portail : rien n'est envoyé, rien n'est modifié en ligne.
 */
export async function releverPortails(): Promise<Record<string, unknown>> {
  const [seloger, leboncoin] = [await releverSeLoger(), await releverLeboncoin()];
  return { seloger, leboncoin };
}

async function releverLeboncoin(): Promise<string | Record<string, number>> {
  const cfg = await configLeboncoin();
  if (!cfg.branche) return "non branché";
  const enCours = await fichesEnLigne("lbc");
  let relues = 0;
  for (const f of enCours) {
    const r = await actualiserLeboncoin(f.id).catch((e) => ({ ok: false as const, message: String(e) }));
    if (r.ok) relues++;
    else console.error("[portails] relève Leboncoin impossible", { immeubleId: f.id, message: r.message });
  }
  return { annonces: enCours.length, relues };
}

async function releverSeLoger(): Promise<string | Record<string, number>> {
  if (!configSeLoger().branche) return "non branché";
  if (!SB_KEY) return "clé de service absente";
  const enCours = await fichesEnLigne("seloger");
  let relues = 0;
  for (const f of enCours) {
    const r = await actualiser(f.id, "seloger").catch((e) => ({ ok: false as const, message: String(e) }));
    if (r.ok) relues++;
    else console.error("[portails] relève impossible", { immeubleId: f.id, message: r.message });
  }
  const maintenant = new Date();
  const avant = await derniereReleve();
  /* Deux heures de recouvrement : un contact arrivé pendant la relève précédente n'est pas perdu. */
  const depuis = avant ? new Date(new Date(avant).getTime() - 2 * 3600_000) : new Date(maintenant.getTime() - 7 * 86_400_000);
  const contacts = await contactsSeLoger(depuis, maintenant);
  let ranges = 0;
  for (const c of contacts) {
    const r = await rangerContactSeLoger(c).catch((e) => ({ ok: false, deja: false, message: String(e) }));
    if (r.ok && r.message === "Rangé.") ranges++;
  }
  await fetch(`${SB_URL}/rest/v1/fi_portail_etat?on_conflict=cle`, {
    method: "POST",
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ cle: CLE_RELEVE, valeurs: { le: maintenant.toISOString() }, maj_le: maintenant.toISOString() }),
    cache: "no-store",
  }).then((r) => { if (!r.ok) console.error("[portails] date de relève non gardée", { status: r.status }); }, () => undefined);
  return { annonces: enCours.length, relues, contactsLus: contacts.length, contactsRanges: ranges };
}

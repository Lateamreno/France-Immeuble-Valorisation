"use client";

import { type PieceDeposee } from "@/components/pieces-jointes";
import React from "react";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { Modale } from "@/components/modale";
import { Pastille, PastilleStatut } from "@/components/pastille";
import { EcranPropositionsBien, JOURS_ENTRE_RELANCES, RedactionRelance } from "@/components/propositions";
import { PastilleReponsesBien } from "@/components/cloche";
import { ProgresSalveRelances, useBudgetSalveLong, useSalveRelances } from "@/components/salve-relances";
import Image from "next/image";
import Link from "next/link";
import { lireAvenants } from "@/lib/mandat";
import { LigneAvenant } from "@/components/mandat-fiche";
import { useRouter } from "next/navigation";
import type { AcheteursData, BienData } from "@/lib/bubble/server";
import type { HistoriqueAcheteurs } from "@/components/acheteurs";
import { dmy, euros, keur } from "@/lib/format";
import {
  addSuivi, changerProprietaire, chargerAcheteurs, desarchiverImmeuble, chargerHistoriqueAcheteurs, ouvrirEstimation, reactiver,
  setApporteur, setPropositionStatut, setStatut, supprimerCommercialisation, supprimerEstimation, updateBien,
  updateContact,
} from "@/lib/bo/actions";
import { ModaleMoyenContact } from "@/components/dashboard-modales";
import dynamic from "next/dynamic";
import type { RepriseEstimation } from "@/components/estimation-wizard";
/* Perf n° 6 (24/09) : l'estimation, le coffre, la diffusion et le matching
   ne se chargent que lorsqu'on ouvre leur rubrique — ils pesaient la moitié
   du JavaScript de la fiche, pour des écrans qu'une visite sur cinq ouvre. */
const chargement = () => <div className="fempty">Chargement…</div>;
const EstimationWizard = dynamic(() => import("@/components/estimation-wizard").then((m) => m.EstimationWizard), { loading: chargement });
const EstimationEnLecture = dynamic(() => import("@/components/estimation-lecture").then((m) => m.EstimationEnLecture), { loading: chargement });
const SectionDiffusion = dynamic(() => import("@/components/diffusion").then((m) => m.SectionDiffusion), { loading: chargement });
const Acheteurs = dynamic(() => import("@/components/acheteurs").then((m) => m.Acheteurs), { loading: chargement });
const DocumentsCoffre = dynamic(() => import("@/components/fichiers").then((m) => m.DocumentsCoffre), { loading: chargement });
import type { EstimationLecture } from "@/lib/bo/estimation-lecture";
import { LocatifTabs, ONGLETS_LOCATIF } from "@/components/locatif";
import { SuiviModal } from "@/components/suivi-modal";
import { AddMandatButton } from "@/components/mandat-create";
import { AjouterDelegation, AvenantDelegation, ModifierDelegation, estDelegation, partFi } from "@/components/delegation";
import { lireEtat } from "@/lib/diffusion";
import { EmplacementTabs, ONGLETS_EMPLACEMENT, libelleOngletEmplacement } from "@/components/emplacement";
import { BailLocataireSection, CoproSection, LeLocalSection, LeLogementSection, PuceCopro } from "@/components/lot-copro";
import { estLogementSeul, estLogementVide } from "@/lib/bo/dossier-logement";
import { LienLots, ReunirLots, VenteParLot } from "@/components/scission";
import { ProposerLots } from "@/components/proposer-lots";
import { aUnCommerce, enCopropriete, immeubleEnCopro } from "@/lib/bo/lot-copro";
import { TechniqueTabs, ONGLETS_TECHNIQUE } from "@/components/technique";
import { AddDossierButton } from "@/components/dossier-create";
import { LienDossier } from "@/components/lien-dossier";
import { dateLien, etatLien, lienDuDossier, lienPdfBo, nomPdfDossier, urlPdfDossier } from "@/lib/bo/lien-dossier";
import { lienMaps } from "@/lib/bo/maps";
import { objetDepuisDoc, resumeDepuisDoc } from "@/lib/bo/resume-immeuble";
import { ManquesDossier } from "@/components/dossier-manques";
import { descriptifAVerifier, descriptifAuto } from "@/lib/bo/descriptif";
import { manquesDossier } from "@/lib/bo/completude";
import { initialesAgentCourant } from "@/lib/bo/agent-courant";
import { blocsNote, daterNouveauBloc, enTeteNote, triPossible, trierBlocsNote } from "@/lib/bo/notes-datees";
import { Facade } from "@/components/facade";
import { BarreEnregistrer, useCleStable } from "@/components/barre-enregistrer";
import { SuiviVente } from "@/components/suivi-vente";
import { VignetteContact, type VignetteData } from "@/components/vignette-contact";
import { AddOffreButton, AddVisiteButton, OffreActions, VisiteActions } from "@/components/commercialisation";
import { Avion, Corbeille, Picto } from "@/components/pictos";
import { CIBLES_EST } from "@/lib/cibles-bien";
import { MOTIFS_CHANGEMENT_PROPRIETAIRE, MOTIFS_VENTE } from "@/lib/referentiels";
import { PhotosEcran, HORS_GALERIE } from "@/components/photos";
import { PlansEcran } from "@/components/plans";
import { ContactPicker } from "@/components/contact-picker";
import { SocietePicker } from "@/components/societe-picker";
import { useQuestion } from "@/components/modale";
import { ecouterMemoire, oublier } from "@/lib/memoire";
import { ecartsDossierMandat, mandatDeReference } from "@/lib/bo/chiffres-dossier";
import { ajouterProprietaire, definirSocieteDetentrice, retirerProprietaire } from "@/lib/bo/societes-actions";
import { sousTitreSociete } from "@/lib/societes";
import { ModaleOffre, ModaleProposition, ModaleVisite } from "@/components/actions-rapides";
import { EstimationDecoupeBloc } from "@/components/estimation-decoupe";
import { ModaleRechercheEdition, type DepartRecherche } from "@/components/recherche-modale";
import {
  couperRelances, departRechercheDeProposition, marquerRelances,
  noterRetour, propositionsARelancer, relanceEnvoiPossible, voieRelancesGroupees,
} from "@/lib/bo/relances-actions";
import { apercuRelanceSms } from "@/lib/bo/propositions-actions";
import { messageRelance, objetRelance, PLAFOND_RELANCES } from "@/lib/bo/relances";
import { Copier, copierTexte } from "@/components/copier";
import { PrixEcran } from "@/components/prix";
import { CompteSite } from "@/components/compte-site";
import { PasserEnDecoupe, SectionDecoupe } from "@/components/decoupe-fiche";
import { DocumentsOperation, LocatairesOperation } from "@/components/decoupe-onglets";
import { PrestatairesOperation } from "@/components/decoupe-prestataires";
import type { OperationDecoupe } from "@/lib/bubble/server";
import { PHASES, phase as phaseDe } from "@/lib/decoupe";
import { useDepartUrl, useMemoireUrl } from "@/lib/etat-url";



type SectionKey =
  | "suivi" | "proprietaire" | "emplacement" | "locatif" | "technique"
  | "prix" | "photos" | "plans" | "estimations" | "mandats" | "dossiers" | "tous-docs" | "diffusion"
  | "acheteurs" | "notes" | "decoupe"
  /* Retour #327 — les cinq sous-menus du BO sous « Acheteurs ». Ils étaient
     repliés en deux onglets maison ; MAV en a envoyé les dix captures et
     demandé qu'on les reproduise trait pour trait. */
  | "commercialisations" | "propositions" | "visites" | "offres"
  /* Retour #549 : le suivi de la vente — jalons, notaires, échanges. */
  | "vente"
  /* Le bien vendu par lot (20/11/26, CLAUDE.md §7.11) : ces pages n'existent
     que pour un bien en copropriété. */
  | "bail" | "copro" | "commerce"
  /* Un logement vide vendu seul (23/12) : exposition, écoles et commerces. */
  | "logement"
  /* Écran greffé sur la fiche (l'estimation, le mandat) : il reste monté
     pendant qu'on visite les autres sections, pour ne rien perdre de la
     saisie (#96, #125). */
  | "encours";

/* Les rubriques que l'adresse a le droit de rouvrir. Un `?ecran=` bricolé à
   la main ne doit pas pouvoir afficher une section qui n'existe pas. */
const SECTIONS: readonly SectionKey[] = [
  "suivi", "proprietaire", "emplacement", "locatif", "technique", "prix",
  "photos", "plans", "estimations", "mandats", "dossiers", "tous-docs", "diffusion",
  "acheteurs", "notes", "decoupe", "encours",
  "commercialisations", "propositions", "visites", "offres", "vente",
  "bail", "copro", "commerce", "logement",
];

/**
 * L'estimation ouverte dans la fiche (retour #125).
 *
 * MAV, deux fois : « l'estimation en cours doit faire partie de la page […]
 * ça ne doit pas être une page à part, ça ne doit pas être une modale ni
 * rien. » Elle vit donc dans l'état de la fiche : passer d'un onglet du rail à
 * l'autre ne la démonte pas, et ouvrir une autre estimation ne fait pas
 * changer d'URL.
 */
export type EcranEstimation =
  /** Une estimation qu'on est en train de faire. */
  | { mode: "neuve" }
  /** Une estimation existante, rouverte pour l'envoyer (#98)… */
  | { mode: "reprise"; reprise: RepriseEstimation; lecture: EstimationLecture }
  /** …ou simplement relue, figée à sa date (#55). */
  | {
    mode: "lecture"; reprise: RepriseEstimation; lecture: EstimationLecture;
    /** Ce que la fiche dit aujourd'hui, là où ça diverge (retour #143). */
    ecarts?: Record<string, { alors: string; aujourdhui: string }>;
  };

const LIBELLE_EST: Record<EcranEstimation["mode"], string> = {
  neuve: "Estimation en cours",
  reprise: "Estimation à envoyer",
  lecture: "Estimation consultée",
};

const I = {
  suivi: <><path d="M4 9a8 8 0 1 1-1 5" /><path d="M4 4v5h5" /><path d="M12 8v4l3 2" /></>,
  user: <><circle cx="12" cy="8" r="3.4" /><path d="M5.5 20c.7-4 3.6-5.6 6.5-5.6s5.8 1.6 6.5 5.6" /></>,
  pin: <><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.6" /></>,
  signpost: <><path d="M12 3v3M12 13v8M8 21h8" /><path d="M5 6h12l2 2.5L17 11H5z" /></>,
  maison: <><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /></>,
  key: <><circle cx="8" cy="14" r="4" /><path d="M11 11 20 2M16 6l2.5 2.5M13 9l2 2" /></>,
  tech: <><path d="M12 3v4M12 17v4M3 12h4M17 12h4" /><circle cx="12" cy="12" r="4.5" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 10.5V17M12 7.2v.2" /></>,
  plan: <><rect x="3.5" y="3.5" width="17" height="17" rx="1.5" /><path d="M3.5 11h7v9.5M10.5 3.5V7M14 11h6.5M14 11v4" /></>,
  cam: <><rect x="3" y="7" width="18" height="13" rx="2.5" /><path d="M8 7l1.5-3h5L16 7" /><circle cx="12" cy="13" r="3.4" /></>,
  folder: <><path d="M3 6h6l2 2.5h10V20H3z" /></>,
  calc: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 7h6M9 12h.1M12 12h.1M15 12h.1M9 16h.1M12 16h.1M15 16h.1" /></>,
  brief: <><path d="M5 8h14v12H5z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></>,
  pdf: <><path d="M6 2h9l5 5v15H6z" /><path d="M14 2v6h6" /></>,
  users: <><circle cx="9" cy="8" r="3" /><path d="M3.5 19c.5-3.5 3-5 5.5-5s5 1.5 5.5 5" /><circle cx="17" cy="9" r="2.4" /><path d="M15.6 14.2c2.4.2 4.2 1.6 4.6 4.3" /></>,
  note: <><path d="M4 4h16v12l-4 4H4z" /><path d="M16 20v-4h4" /></>,
  phone: <><path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 8 9 5 9-5" /></>,
  maps: <><path d="M9 3 3 5.5v15L9 18l6 3 6-2.5v-15L15 6z" /><path d="M9 3v15M15 6v15" /></>,
  decoupe: <><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" /></>,
  sablier: <><path d="M7 3h10M7 21h10" /><path d="M8 3v3.5c0 2 4 3.3 4 5.5s-4 3.5-4 5.5V21M16 3v3.5c0 2-4 3.3-4 5.5s4 3.5 4 5.5V21" /></>,
  /* Retour #327 — les trois pictos des sous-menus Acheteurs, repris du BO :
     l'avion en papier des propositions, la voiture des visites, le marteau de
     commissaire-priseur des offres. */
  avion: <><path d="M20.5 3.5 3.5 10.2l6 2.3 2.3 6z" /><path d="M20.5 3.5 9.5 12.5" /></>,
  voiture: <><path d="M4.5 13.5 6.4 8.6A2 2 0 0 1 8.3 7.3h7.4a2 2 0 0 1 1.9 1.3l1.9 4.9" /><rect x="3" y="13.2" width="18" height="4.6" rx="1.4" /><circle cx="7" cy="19.4" r="1.3" /><circle cx="17" cy="19.4" r="1.3" /></>,
  marteau: <><path d="m11 4 6.5 6.5-2.2 2.2L8.8 6.2z" /><path d="m9.4 11.4 3.2 3.2-6.1 6.1-3.2-3.2z" /><path d="M15 15.5h6" /></>,
  antenne: <><circle cx="12" cy="12" r="2.4" /><path d="M7.8 7.8a5.9 5.9 0 0 0 0 8.4M16.2 7.8a5.9 5.9 0 0 1 0 8.4M4.6 4.6a10.4 10.4 0 0 0 0 14.8M19.4 4.6a10.4 10.4 0 0 1 0 14.8" /></>,
  /* Retour #340 — « Commercialisation, mets-moi un picto mégaphone pour que je
     fasse la différence avec Diffusion. » Les deux portaient l'antenne : deux
     entrées voisines, deux dessins identiques, aucune chance de les
     distinguer d'un coup d'œil. Le mégaphone dit l'off-market — on va
     chercher des gens — quand l'antenne dit la vitrine publique. */
  megaphone: <><path d="M4 10v4a1 1 0 0 0 1 1h2l6 4V5L7 9H5a1 1 0 0 0-1 1Z" /><path d="M17 9.2a4 4 0 0 1 0 5.6M19.6 6.6a7.7 7.7 0 0 1 0 10.8" /></>,
  /* Retour #398 — le « € » du cadre or de la page Prix, comme au BO. */
  euro: <><path d="M17 6.5A6.5 6.5 0 0 0 7.5 12 6.5 6.5 0 0 0 17 17.5" /><path d="M4 10.5h8M4 13.5h8" /></>,
};

/** Sous-onglets repris dans le rail (retour MAV #12) : cliquer sur une
 *  section ouvre directement ses sous-menus, sans perdre les onglets
 *  horizontaux du contenu. */
/* Retour #303 — l'ordre du BO : le prix d'abord, le descriptif ensuite. */
const ONGLETS_PRIX = [
  { key: "prix", label: "Prix" },
  { key: "descriptif", label: "Descriptif" },
] as const;

/* Vente au détail, lot C (MAV, 19/12) : « une entrée Découpe et ses
   sous-entrées, et un récapitulatif des documents ». */
const ONGLETS_DECOUPE = [
  { key: "avancement", label: "Avancement" },
  { key: "documents", label: "Pièces du dossier" },
  { key: "prestataires", label: "Prestataires" },
  { key: "locataires", label: "Locataires" },
  { key: "lots", label: "Lots en vente" },
] as const;

const SOUS_ONGLETS: Partial<Record<SectionKey, readonly { key: string; label: string }[]>> = {
  decoupe: ONGLETS_DECOUPE,
  emplacement: ONGLETS_EMPLACEMENT,
  locatif: ONGLETS_LOCATIF,
  technique: ONGLETS_TECHNIQUE,
  prix: ONGLETS_PRIX,
};

/* Tous les sous-onglets confondus : de quoi vérifier qu'un `?sous=` venu de
   l'adresse désigne bien quelque chose. La chaîne vide est la valeur de
   repli — « aucun sous-onglet demandé ». */
const SOUS_TOUS: readonly string[] = [
  "",
  ...Object.values(SOUS_ONGLETS).flatMap((os) => os.map((o) => o.key)),
];

function Row({ children }: { children: React.ReactNode }) {
  return <div className="frow">{children}</div>;
}

/* La mémoire d'ouverture de l'estimation (#392) : ce qui est noté dans
   l'onglet, et qui ne change que par nos propres écritures — rien à écouter. */
type MemoEst = { mode: EcranEstimation["mode"]; eid?: string };
const sansAbonnement = () => () => {};

export function BienFiche({
  b, contenu, contenuLabel, contenuIcone, contenuFige, operation, secteur, envoiActif, ouvrir, cleEcran, railDecoupe,
}: {
  /** ESSAI (maquette vente au détail) : sous-entrées « Découpe » du rail. */
  railDecoupe?: { label: string; on?: boolean }[];
  b: BienData;
  /** Opération de découpe ouverte sur cet immeuble, s'il y en a une. */
  operation?: OperationDecoupe | null;
  /** Contenu qui remplace les sections de la fiche (mandat en cours de
   *  rédaction) : le rail de droite reste affiché pour garder l'accès aux
   *  informations de l'immeuble pendant la saisie. */
  contenu?: React.ReactNode;
  /** Ce que le rail annonce pour cet écran. Défaut : l'estimation. */
  contenuLabel?: string;
  contenuIcone?: "estimation" | "mandat";
  /** L'écran ouvert ne se modifie plus (mandat signé) : rien à « reprendre ». */
  contenuFige?: boolean;
  /** Prix du secteur : le wizard d'estimation s'en sert, la fiche les porte
   *  donc en permanence pour pouvoir le monter sans changer de page (#125). */
  secteur?: Record<string, unknown> | null;
  /** Vrai quand la boîte d'envoi est configurée. */
  envoiActif?: boolean;
  /** Estimation à ouvrir d'emblée (accès direct par l'URL). */
  ouvrir?: EcranEstimation;
  /**
   * Ce que l'URL demande d'ouvrir — l'identifiant du mandat, de l'estimation.
   *
   * Il faut ça parce que Next réutilise le composant d'une adresse à l'autre
   * quand elles ont la même forme. Sans lui : on ouvre un mandat, on va voir
   * la liste des mandats, on clique sur un mandat — l'adresse change, mais
   * l'écran restait sur la liste. C'est exactement le « je n'arrive plus à
   * revenir dessus » de MAV (retour #137).
   */
  cleEcran?: string;
}) {
  const router = useRouter();
  /* L'estimation ouverte, s'il y en a une : elle vit ici, pas dans une route. */
  const [est, setEst] = useState<EcranEstimation | null>(ouvrir ?? null);
  const [chargement, setChargement] = useState<string | null>(null);
  const [erreurEst, setErreurEst] = useState<string | null>(null);
  /* La rubrique ouverte est mémorisée dans l'adresse : c'est elle qu'on
     retrouve en cliquant sur « Précédent ». Par défaut on ouvre l'écran
     greffé (mandat, estimation demandée par l'URL) quand il y en a un, sinon
     le suivi — mais l'adresse a le dernier mot, sans quoi revenir sur un bien
     dont le mandat est ouvert nous ramènerait toujours au mandat. */
  const defautSect: SectionKey = contenu || ouvrir ? "encours" : "suivi";
  const departSect = useDepartUrl<SectionKey>("ecran", defautSect, SECTIONS);
  const [sect, setSect] = useState<SectionKey>(departSect);
  /* Chaque rubrique est une entrée d'historique : le retour arrière du
     navigateur ramène à la rubrique d'avant (MAV, 29/09). */
  useMemoireUrl("ecran", sect, defautSect, { empiler: true, valides: SECTIONS, sur: setSect });

  /* Nouvelle demande d'ouverture : on montre l'écran demandé. Ajuster l'état
     pendant le rendu est la façon prévue de réagir à un changement de props ;
     un effet ferait clignoter la liste avant de basculer. */
  const [cleVue, setCleVue] = useState(cleEcran);
  if (cleEcran !== cleVue) {
    setCleVue(cleEcran);
    if (cleEcran) {
      setSect("encours");
      if (ouvrir) setEst(ouvrir);
    } else if (cleVue) {
      /* On vient de quitter l'écran greffé (mandat envoyé, estimation marquée
         envoyée…) : sans ça, la fiche restait sur un panneau vide. L'écran
         est fini : sa mémoire d'ouverture (#392) s'efface avec lui. */
      setEst(null);
      try { window.sessionStorage.removeItem(`est-ouverte:${String(b.im._id)}`); } catch { /* rien */ }
      setSect(cleVue.startsWith("mandat") ? "mandats" : "estimations");
    }
  }

  /**
   * Ouvre une estimation dans la page. Rien n'est démonté : ce qui est en
   * cours de saisie ailleurs reste en place, et l'URL ne bouge pas.
   */
  const ouvrirEst = (mode: "reprise" | "lecture", eid: string, basculer = true) => {
    setChargement(eid);
    setErreurEst(null);
    /* On ne bascule qu'une fois les données là : basculer d'abord laisserait
       l'écran vide en cas d'échec, sans rien pour revenir en arrière. */
    ouvrirEstimation(eid)
      .then((r) => {
        if (!r) { setErreurEst("Estimation introuvable."); return; }
        setEst({ mode, reprise: r.reprise, lecture: r.lecture, ecarts: r.ecarts });
        if (basculer) setSect("encours");
      })
      .catch((e) => setErreurEst(e instanceof Error ? e.message : String(e)))
      .finally(() => setChargement(null));
  };

  /**
   * L'estimation ouverte survit à une sortie de la fiche (retour #392).
   *
   * MAV : « là elle se ferme encore à chaque fois que j'essaye d'aller sur un
   * autre endroit du BO. J'aimerais que cela reste ouvert en permanence tant
   * que j'ai pas cliqué sur fermer, de telle façon que je puisse me balader
   * dans le BO à ma guise et revenir sur le même écran que j'avais laissé. »
   *
   * Dans la fiche, l'écran restait monté (#96, #125). Mais aller voir le
   * dashboard ou un contact démonte la fiche entière : la SAISIE survivait
   * déjà (lib/memoire.ts), pas le fait que l'estimation était ouverte — on
   * revenait sur le suivi, et il fallait la rouvrir à la main. On note donc
   * dans la mémoire de l'onglet QUELLE estimation est ouverte sur ce bien
   * (neuve, ou laquelle en reprise / lecture), et on la remonte au retour.
   * Seul « Fermer » l'efface. La saisie, elle, est déjà là.
   */
  const cleMemoireEst = `est-ouverte:${String(b.im._id)}`;
  /* La mémoire se lit côté client seulement : le serveur rend « rien
     d'ouvert », et le navigateur corrige juste après l'hydratation — c'est
     exactement ce que `useSyncExternalStore` sait faire sans casser
     l'hydratation ni poser d'état dans un effet. */
  const memoEst = useSyncExternalStore(
    sansAbonnement,
    () => { try { return window.sessionStorage.getItem(cleMemoireEst); } catch { return null; } },
    () => null,
  );
  /* « Précédent » écrit la rubrique dans l'adresse : elle garde le dernier
     mot. Sans rubrique demandée, c'est l'estimation qu'on retrouve. */
  const ecranDansUrl = useDepartUrl<SectionKey | "">("ecran", "", ["", ...SECTIONS]);
  /* Une reprise ou une lecture se rouvre par le serveur (`ouvrirEst`) : on
     note laquelle pendant le rendu, l'effet ci-dessous va la chercher. */
  const [aRouvrir, setARouvrir] = useState<{ mode: "reprise" | "lecture"; eid: string } | null>(null);
  const [memoVue, setMemoVue] = useState<string | null>(null);
  if (memoEst !== memoVue) {
    setMemoVue(memoEst);
    /* Retour #628 : sur la page d'un mandat (`contenu`), l'estimation restée
       ouverte ne se rouvre pas — elle s'affichait sous le mandat, « ça n'a
       rien à faire ici ». Sa mémoire reste : de retour sur la fiche, on la
       retrouve. */
    if (memoEst && !est && !contenu) {
      let m: MemoEst | null = null;
      try { m = JSON.parse(memoEst) as MemoEst; } catch { /* mémoire illisible : on l'ignore */ }
      if (m) {
        if (!ecranDansUrl) setSect("encours");
        if (m.mode === "neuve") setEst({ mode: "neuve" });
        else if (m.eid) { setChargement(m.eid); setARouvrir({ mode: m.mode, eid: m.eid }); }
      }
    }
  }
  useEffect(() => {
    if (!aRouvrir) return;
    const { mode, eid } = aRouvrir;
    /* Même chemin que `ouvrirEst`, sans basculer de rubrique : celle-ci a été
       choisie au rendu, d'après l'adresse. */
    ouvrirEstimation(eid)
      .then((r) => {
        if (!r) { setErreurEst("Estimation introuvable."); return; }
        setEst({ mode, reprise: r.reprise, lecture: r.lecture, ecarts: r.ecarts });
      })
      .catch((e) => setErreurEst(e instanceof Error ? e.message : String(e)))
      .finally(() => setChargement(null));
  }, [aRouvrir]);
  /* On n'écrit que ce qui est ouvert : l'effacement est un geste — « Fermer »
     — et il se fait là où l'on ferme (`fermerEst`), jamais par défaut. */
  useEffect(() => {
    if (!est) return;
    try {
      window.sessionStorage.setItem(cleMemoireEst, JSON.stringify(
        est.mode === "neuve" ? { mode: "neuve" } : { mode: est.mode, eid: est.reprise.id },
      ));
    } catch { /* mémoire pleine : l'écran fonctionne, il ne se souviendra pas */ }
  }, [est, cleMemoireEst]);
  const fermerEst = () => {
    setEst(null);
    setEstEnregistree(false);
    try { window.sessionStorage.removeItem(cleMemoireEst); } catch { /* rien à effacer */ }
  };
  /* #613 (MAV, 10/11) : une estimation déjà enregistrée n'est plus « en
     cours » — elle attend son envoi ; et une fois envoyée ou classée interne,
     elle est finie et le bandeau disparaît. */
  const [estEnregistree, setEstEnregistree] = useState(false);
  const libelleEst = est ? (est.mode === "neuve" && estEnregistree ? "Estimation à envoyer" : LIBELLE_EST[est.mode]) : undefined;

  /**
   * La commercialisation lancée reste ouverte (MAV, 03/11 : « je veux que quand
   * je lance une commercialisation ça reste ouvert sauf si je l'annule. En gros
   * de la même façon que les estimations qui restent en cours quand je fais
   * quelque chose d'autre sur les autres menus »).
   *
   * Sa saisie survivait déjà (#329, mémoire `ach:<bien>:…` et `com:<matching>:…`),
   * mais rien ne la signalait : on revenait sur la fiche par le suivi, sans
   * trace, et il fallait savoir la retrouver sous Commercialisation › Acheteurs.
   * Elle a maintenant son entrée dans le rail, comme l'estimation : on y revient
   * d'un clic, et seule sa croix l'annule.
   */
  const memoAch = `ach:${String(b.im._id)}`;
  const commEnCours = useSyncExternalStore(
    ecouterMemoire,
    () => {
      try {
        const s = window.sessionStorage;
        if (s.getItem(`${memoAch}:assistant`) === "true") return "commercialisation";
        if ((s.getItem(`${memoAch}:reprise`) ?? "null") !== "null") return "commercialisation";
        if ((s.getItem(`${memoAch}:resultat`) ?? "null") !== "null") return "recherche";
      } catch { /* mémoire indisponible */ }
      return "";
    },
    () => "",
  );
  /* De retour sur la fiche sans rubrique demandée, on retombe sur la
     commercialisation — sauf si une estimation est ouverte : elle passe
     d'abord, comme avant. */
  const [commVue, setCommVue] = useState("");
  if (commEnCours !== commVue) {
    setCommVue(commEnCours);
    if (commEnCours && !commVue && !ecranDansUrl && !memoEst && !contenu && !ouvrir) setSect("acheteurs");
  }
  /* Annuler remonte l'écran Acheteurs : son état vit dans des `useState`
     relus de la mémoire, qu'un simple oubli ne viderait pas. */
  const [cleAch, setCleAch] = useState(0);
  const { confirmer: confirmerComm, question: questionComm } = useQuestion();
  const annulerComm = async () => {
    /* Ce que la mémoire sait de la commercialisation ouverte : ses matchings,
       et — si les propositions sont déjà créées — son identifiant et ce qui
       en est parti. */
    const mids = new Set<string>();
    let commId: string | undefined;
    let partie = false;
    try {
      const s = window.sessionStorage;
      const lire = (k: string) => { const v = s.getItem(k); return v ? JSON.parse(v) : undefined; };
      const m = lire(`${memoAch}:matchId`);
      if (m) mids.add(String(m));
      const r = lire(`${memoAch}:resultat`);
      if (r?.matchId) mids.add(String(r.matchId));
      const rp = lire(`${memoAch}:reprise`);
      if (rp?.matchId) mids.add(String(rp.matchId));
      if (rp?.commId) commId = String(rp.commId);
      for (const mid of mids) {
        commId = commId ?? (lire(`com:${mid}:commId`) ? String(lire(`com:${mid}:commId`)) : undefined);
        if (lire(`com:${mid}:mails`) === true || lire(`com:${mid}:sms-envoyes`) === true) partie = true;
      }
    } catch { /* mémoire illisible : on efface quand même ce qui est au nom du bien */ }
    /* MAV (03/11) : « tant que les e-mails ne sont pas envoyés je veux pouvoir
       annuler et supprimer une commercialisation ». Créée et pas partie :
       annuler la supprime. Partie : on ferme l'écran, l'historique reste. */
    const supprimer = !!commId && !partie;
    const ok = await confirmerComm(
      <>
        {commEnCours === "commercialisation"
          ? "Annuler la commercialisation en cours ?"
          : "Abandonner la recherche d'acquéreurs en cours ?"}
        <br /><br />
        {supprimer
          ? <>Rien n&apos;est parti : la commercialisation et ses propositions seront <b>supprimées</b>, et les recherches visées pourront de nouveau recevoir ce bien.</>
          : commId
            ? <>Des envois sont déjà partis : l&apos;écran se ferme, la commercialisation reste dans l&apos;historique.</>
            : <>La sélection et les textes non envoyés sont perdus.</>}
      </>,
      { titre: commEnCours === "commercialisation" ? "Commercialisation en cours" : "Recherche en cours", oui: supprimer ? "Supprimer" : "Annuler", non: "Garder ouverte", danger: true },
    );
    if (!ok) return;
    if (supprimer) {
      const r = await supprimerCommercialisation(commId!);
      if (!r.ok) {
        await confirmerComm(<>{r.message}</>, { titre: "Suppression impossible", oui: "Compris", non: "Fermer" });
        return;
      }
    }
    mids.forEach((m) => oublier(`com:${m}:`));
    oublier(`${memoAch}:`);
    setCleAch((k) => k + 1);
    router.refresh();
  };
  /* Le sous-onglet aussi : revenir sur « État locatif » sans revenir sur
     « Baux », c'est encore avoir perdu sa place. Seul celui de la rubrique
     ouverte est écrit — l'adresse dit où l'on est, pas tout ce qu'on a
     visité. */
  const departSous = useDepartUrl("sous", "", SOUS_TOUS);
  const [sous, setSous] = useState<Partial<Record<SectionKey, string>>>(
    () => (departSous ? { [departSect]: departSous } : {}),
  );
  useMemoireUrl("sous", sous[sect], SOUS_ONGLETS[sect]?.[0]?.key, {
    empiler: true, valides: SOUS_TOUS,
    /* Au retour arrière, la rubrique restaurée se lit dans l'adresse, pas
       dans `sect` : les deux clés reviennent dans le même geste, et `sect`
       n'a pas encore bougé. */
    sur: (v) => {
      const s = (new URL(window.location.href).searchParams.get("ecran") ?? defautSect) as SectionKey;
      setSous((p) => ({ ...p, [s]: v || undefined }));
    },
  });
  /** Sections dont les sous-menus sont repliés (retour #62 : recliquer plie). */
  const [plies, setPlies] = useState<Set<SectionKey>>(new Set());
  const basculer = (k: SectionKey) => {
    if (sect === k && SOUS_ONGLETS[k]) {
      setPlies((p) => {
        const n = new Set(p);
        if (n.has(k)) n.delete(k);
        else n.add(k);
        return n;
      });
    } else {
      setSect(k);
      /* MAV, 03/12 : « si je clique sur état locatif j'arrive sur état
         locatif », pas sur le dernier sous-onglet vu (Baux, Étude découpe…).
         Le retour arrière, lui, garde sa place : il passe par l'adresse. */
      if (k === "locatif") setSous((p) => ({ ...p, locatif: "lots" }));
      setPlies((p) => { const n = new Set(p); n.delete(k); return n; });
    }
  };
  const majSous = (k: SectionKey) => (t: string) => setSous((p) => ({ ...p, [k]: t }));
  /* Les deux groupes du rail qui n'ont pas d'écran à eux. Ils s'ouvrent quand
     l'écran en cours leur appartient — donc jamais deux à la fois, et jamais
     en même temps que les sous-onglets d'une section (#339). */
  const CLES_DOCS: SectionKey[] = ["estimations", "mandats", "dossiers", "tous-docs"];
  const CLES_ACH: SectionKey[] = ["acheteurs", "commercialisations", "propositions", "visites", "offres"];
  const groupeDocs = CLES_DOCS.includes(sect);
  const groupeAch = CLES_ACH.includes(sect);
  const im = b.im;
  /* Le suivi de la vente (#549) : son entrée paraît au mandat signé, et
     annonce l'étape de l'offre la plus avancée. */
  const ETAPES_VENTE = ["Acceptée", "Compromis programmé", "Compromis signé", "Vente prévue", "Vendu"];
  const offreVente = b.offres
    .filter((o) => ETAPES_VENTE.includes(String(o.Statut ?? "")))
    .sort((x, y) => ETAPES_VENTE.indexOf(String(y.Statut)) - ETAPES_VENTE.indexOf(String(x.Statut)))[0];
  const mandatSigne = b.mandats.some((m) => !!m.date_signature || !!m.pdf_signed);
  const etatVente = offreVente ? String(offreVente.Statut) : mandatSigne ? "mandat signé" : null;

  /**
   * Les pastilles du rail viennent du MÊME moteur que « ce qui reste à
   * saisir » (retour #267).
   *
   * MAV : « j'ai rentré les infos sur le propriétaire mais j'ai toujours
   * l'alerte à côté de Propriétaire dans la sidebar ». Elles lisaient des
   * booléens `ok_*` calculés par Bubble, que cette application n'écrit jamais :
   * ils restaient donc faux quoi qu'on saisisse. Une pastille qui ne bouge pas
   * n'est pas une alerte, c'est un décor — et pire, elle contredisait la liste
   * des manques, qui elle disait juste.
   */
  const manques = useMemo(
    () => manquesDossier({
      im: b.im, lots: b.lots, parcelles: b.parcelles, photos: b.photos,
      secteur: b.secteur, estimations: b.estimations,
      charges: b.charges, composants: b.composants, proprietaire: b.proprietaire, geo: b.adr?.geo,
    }),
    [b.im, b.lots, b.parcelles, b.photos, b.secteur, b.estimations, b.charges, b.composants, b.proprietaire],
  );
  /* Les parcelles sont une rubrique d'Emplacement : leur manque doit allumer
     la pastille d'Emplacement, pas une section qui n'existe pas au rail. */
  const manque = (k: string) =>
    manques.some((m) => m.section === k || m.section.startsWith(`${k}:`));
  const pastille = (k: string) =>
    manque(k) ? <span className="warn3" /> : <span className="okv">✓</span>;

  const sections: {
    key: SectionKey; label: string; icon: React.ReactNode;
    indicator?: React.ReactNode; sub?: boolean;
  }[] = [
    { key: "suivi", label: "Suivi", icon: I.suivi, indicator: <span className="ncount">{b.suivis.length}</span> },
    { key: "proprietaire", label: "Propriétaire", icon: I.user, indicator: pastille("proprietaire") },
    { key: "emplacement", label: "Emplacement", icon: I.signpost, indicator: pastille("emplacement") },
    { key: "locatif", label: "Etat locatif", icon: I.key, indicator: pastille("locatif") },
    /* La copropriété, et elle seule, ouvre ces pages (MAV, 20/11) ;
       l'emplacement commercial s'y ajoute quand l'état locatif porte un
       commerce — le type du bien ne se demande plus, il se lit là. */
    /* Un logement vide (23/12) : pas de bail ni de locataire, mais
       l'exposition, les écoles et les commerces. */
    /* Loué ou non (28/12) : les annonces d'un logement vendu seul ont besoin
       de ses caractéristiques (pièces, extérieurs, équipements). */
    ...(estLogementSeul(im, b.lots) ? [{ key: "logement" as const, label: "Le logement", icon: I.maison }] : []),
    ...(enCopropriete(im) ? [
      ...(estLogementVide(im, b.lots) ? [] : [{ key: "bail" as const, label: "Bail et locataire", icon: I.brief }]),
      { key: "copro" as const, label: "Copropriété", icon: I.folder },
      ...(aUnCommerce(b.lots) ? [{ key: "commerce" as const, label: "Le local", icon: I.signpost }] : []),
    ] : immeubleEnCopro(im) ? [
      /* Cadrage du 11/12 : un immeuble entier en copropriété a sa page
         Copropriété, sans bail ni emplacement commercial de lot. */
      { key: "copro" as const, label: "Copropriété", icon: I.folder },
    ] : []),
    { key: "technique", label: "Etat technique", icon: I.tech, indicator: pastille("technique") },
    { key: "prix", label: "Description et prix", icon: I.euro, indicator: pastille("prix") },
    { key: "photos", label: "Photos", icon: I.cam, indicator: manque("photos") ? <span className="ncount">{b.photos.length}</span> : <span className="okv">✓</span> },
    /* MAV, 11/12 : les plans, à part des photos ; une page « Plans » au dossier. */
    { key: "plans", label: "Plans", icon: I.plan, indicator: <span className="ncount">{b.plans.length}</span> },
  ];

  const docSub: typeof sections = [
    { key: "estimations", label: "Estimations", icon: I.calc, sub: true, indicator: <span className="right"><span className="nmoney">{euros(im.prix_hai_estim as number | undefined) ?? ""}</span><span className="ncount">{b.estimations.length}</span></span> },
    { key: "mandats", label: "Mandats", icon: I.brief, sub: true, indicator: <span className="ncount">{b.mandats.length}</span> },
    { key: "dossiers", label: "Dossiers", icon: I.pdf, sub: true, indicator: <span className="ncount">{b.dossiers.length}</span> },
    { key: "tous-docs", label: "Tous les documents", icon: I.folder, sub: true, indicator: <span className="ncount">{b.estimations.length + b.dossiers.length + b.mandats.length}</span> },
  ];

  return (
    <div className="fiche">
      <div className="fiche-main">
        <div className={`fiche-inner${sect === "locatif" || sect === "encours" || est ? " wide" : ""}`}>
          {/* L'écran en cours n'est jamais démonté, seulement masqué : c'est ce
              qui permet d'aller voir l'état locatif ou les photos et de
              revenir à l'estimation sans avoir rien perdu (#96).
              #159 — et il ne se masque plus tout seul : « tant que je ne l'ai
              pas fermée ou annulée, la page reste en place même quand je
              change d'onglet dans la sidebar de droite ». Le clic sur le rail
              choisit donc la section qu'on trouvera en refermant. */}
          {contenu && <div hidden={sect !== "encours"}>{contenu}</div>}
          {/* #185 — l'estimation se comporte comme n'importe quelle page : elle
              reste MONTÉE quand on va voir l'état locatif ou les photos, mais
              elle se masque au lieu de tout recouvrir. J'avais sur-appliqué le
              retour #159 : MAV demandait que la saisie ne soit pas perdue en
              changeant d'onglet, pas que l'estimation bloque la navigation —
              d'où l'impression de modale qui ne se referme jamais. */}
          {est && !contenu && (
            <div hidden={sect !== "encours"}>
              {est.mode === "lecture" ? (
                <EstimationEnLecture
                  key={est.reprise.id}
                  e={est.lecture}
                  immeubleId={String(b.im._id)}
                  pdfUrl={est.reprise.pdfUrl}
                  ecarts={est.ecarts}
                  onEnvoyer={() => setEst({ ...est, mode: "reprise" })}
                />
              ) : (
                /* La clé change avec l'estimation : rouvrir une autre fiche ne
                   doit pas réutiliser la saisie de la précédente. */
                <EstimationWizard
                  key={est.mode === "neuve" ? "neuve" : est.reprise.id}
                  b={b}
                  secteur={secteur ?? null}
                  envoiActif={envoiActif}
                  reprise={est.mode === "neuve" ? undefined : est.reprise}
                  onFermer={() => { fermerEst(); if (sect === "encours") setSect("estimations"); }}
                  /* #395 — un manque du dossier renvoie à la section qui le
                     comble ; l'estimation reste montée, on y revient par le rail. */
                  onAller={(s, onglet) => { if (onglet) majSous(s)(onglet); setSect(s); }}
                  onEtat={(etat, id) => {
                    if (etat === "close") { fermerEst(); return; }
                    setEstEnregistree(true);
                    /* Au retour sur la fiche, c'est elle qu'on rouvre, en reprise. */
                    try { if (id) window.sessionStorage.setItem(cleMemoireEst, JSON.stringify({ mode: "reprise", eid: id })); } catch { /* rien */ }
                  }}
                />
              )}
            </div>
          )}
          {sect === "encours" && !contenu && !est && (
            <div className="fempty">
              {chargement ? "Ouverture de l'estimation…" : "Aucune estimation ouverte."}
            </div>
          )}
          {/* Les sections de la fiche restent accessibles pendant qu'une
              estimation est ouverte (#185) : elle attend, masquée, et on la
              retrouve intacte en revenant. */}
          {sect !== "encours" && (
            <>
              {sect === "suivi" && <SuiviSection b={b} />}
              {sect === "proprietaire" && (
                <ProprioSection b={b} />
              )}
              {sect === "emplacement" && <EmplacementSection b={b} tab={sous.emplacement} onTab={majSous("emplacement")} />}
              {sect === "locatif" && <LocatifSection b={b} tab={sous.locatif} onTab={majSous("locatif")} />}
              {sect === "bail" && (
                <>
                  <SectTitle icon={I.brief} title="Bail et locataire" />
                  <BailLocataireSection b={b} versLocatif={() => setSect("locatif")} />
                </>
              )}
              {sect === "copro" && (
                <>
                  <SectTitle icon={I.folder} title="Copropriété" />
                  <CoproSection b={b} versLocatif={() => setSect("locatif")} />
                </>
              )}
              {sect === "logement" && (
                <>
                  <SectTitle icon={I.maison} title="Le logement" />
                  <LeLogementSection b={b} versEmplacement={() => setSect("emplacement")} />
                </>
              )}
              {sect === "commerce" && (
                <>
                  <SectTitle icon={I.signpost} title="Le local" />
                  <LeLocalSection b={b} />
                </>
              )}
              {sect === "technique" && <TechniqueSection b={b} tab={sous.technique} onTab={majSous("technique")} />}
              {sect === "prix" && (
                <PrixSection b={b}
                  tab={sous.prix} onTab={majSous("prix")}
                  ouverte={est ? libelleEst : contenu && !contenuFige ? contenuLabel ?? "Estimation en cours" : undefined}
                  onReprendre={() => setSect("encours")} />
              )}
              {sect === "photos" && <PhotosSection b={b} />}
              {sect === "plans" && (
                <>
                  <SectTitle icon={I.plan} title="Plans"
                    chips={<span className="fchip">{b.plans.length} plan{b.plans.length > 1 ? "s" : ""}</span>} />
                  <PlansEcran b={b} />
                </>
              )}
              {sect === "estimations" && (
                <EstimationsSection
                  b={b}
                  onNeuve={() => { setEst({ mode: "neuve" }); setSect("encours"); }}
                  onOuvrir={ouvrirEst}
                  enCours={chargement}
                  erreur={erreurEst}
                  ouverte={est ? libelleEst : contenu && !contenuFige ? contenuLabel ?? "Estimation en cours" : undefined}
                  onReprendre={() => setSect("encours")}
                />
              )}
              {sect === "mandats" && (
                <MandatsSection
                  b={b}
                  ouvert={cleEcran?.startsWith("mandat:") ? cleEcran.slice("mandat:".length) : undefined}
                  onRevenir={() => setSect("encours")}
                />
              )}
              {sect === "diffusion" && (
                <SectionDiffusion immeubleId={String(b.im._id)} etat={lireEtat(b.im)} />
              )}
              {/* Retour #236 : une rubrique peut désigner son sous-onglet
                  (« emplacement:parcelles »), sinon on tombait sur le premier
                  de la section — les prix du secteur au lieu du PLU. */}
              {sect === "dossiers" && (
                <DossiersSection b={b} onAller={(x) => {
                  const [s, sous2] = x.split(":");
                  setSect(s as SectionKey);
                  if (sous2) setSous((p) => ({ ...p, [s as SectionKey]: sous2 }));
                }} />
              )}
              {sect === "tous-docs" && (
                <>
                  <SectTitle icon={I.folder} title="Tous les documents" chips={<span className="fchip">{b.documents.length} documents</span>} />
                  <DocumentsCoffre b={b} />
                </>
              )}
              {sect === "decoupe" && operation && (sous.decoupe ?? "avancement") === "avancement" && (
                <SectionDecoupe o={operation} immeubleId={String(b.im._id)} />
              )}
              {sect === "decoupe" && operation && sous.decoupe === "documents" && (
                <>
                  <SectTitle icon={I.decoupe} title="Découpe · Pièces du dossier" />
                  <DocumentsOperation b={b} onAller={(e, so) => { if (so) majSous(e as SectionKey)(so); setSect(e as SectionKey); }} />
                </>
              )}
              {sect === "decoupe" && operation && sous.decoupe === "prestataires" && (
                <>
                  <SectTitle icon={I.decoupe} title="Découpe · Prestataires" />
                  <PrestatairesOperation b={b} />
                </>
              )}
              {sect === "decoupe" && operation && sous.decoupe === "locataires" && (
                <>
                  <SectTitle icon={I.decoupe} title="Découpe · Locataires" />
                  <LocatairesOperation b={b} />
                </>
              )}
              {/* Lot D (MAV, 22/12) : mettre les lots en vente à part, depuis
                  l'opération. Le même panneau vit à l'état locatif, vue
                  Copropriété. */}
              {sect === "decoupe" && operation && sous.decoupe === "lots" && (
                <>
                  <SectTitle icon={I.decoupe} title="Découpe · Lots en vente" />
                  <VenteParLot b={b} vide />
                  {/* MAV, 18/12 : plusieurs lots pour une même personne, un e-mail. */}
                  <ProposerLots immeubleId={String(b.im._id)} />
                  {/* MAV, 20/11 : une offre sur plusieurs lots, une seule fiche. */}
                  <ReunirLots b={b} />
                </>
              )}
              {/* Retour #596 : « fusionner les deux et conserver un seul menu ».
                  Commercialisations ouvre l'écran complet (matchings et
                  commercialisations cliquables, envois, suppression) ; l'ancienne
                  adresse « acheteurs » y mène aussi. */}
              {(sect === "acheteurs" || sect === "commercialisations") && <AcheteursSection key={cleAch} b={b} />}
              {sect === "propositions" && <EcranPropositions b={b} />}
              {sect === "visites" && <EcranVisites b={b} />}
              {sect === "offres" && <EcranOffres b={b} />}
              {sect === "vente" && (
                <>
                  <SectTitle icon={I.marteau} title="Suivi de la vente" />
                  <SuiviVente immeubleId={String(b.im._id)} />
                </>
              )}
              {sect === "notes" && <NotesSection b={b} />}
            </>
          )}
        </div>
      </div>

      <aside className="brail">
        <div className="brail-head">
          <div className="bthumb">
            <Facade photoUrl={b.photoUrl} facadeRue={b.facadeRue} />
            <span className="rv">{b.agentInitials}</span>
          </div>
          <div className="bh">
            <div className="bt" title={b.adresseComplete || undefined}>{b.ville}</div>
            <div><span className="bst">{b.statut}</span></div>
            {b.prix && <div className="bp">{b.prix}</div>}
            <PuceCopro b={b} />
            <LienLots b={b} />
          </div>
        </div>
        {b.standby && b.standby !== "Traité" && <BandeauAttente b={b} />}
        <nav>
          {/* Retour #201 — « il faut avoir une croix pour fermer cette fenêtre,
              de telle façon qu'on puisse aller chercher des infos dans le reste
              de la sidebar et revenir là où on en était ». Le mandat restait
              bien monté quand on changeait de menu, mais rien ne permettait de
              le refermer : son entrée du rail porte maintenant la même croix
              que l'estimation, et elle ramène à la fiche. */}
          {contenu && (
            <div className={`srow2 encours ouvert${sect === "encours" ? " on" : ""}`}>
              <button type="button" className="srow2-in" onClick={() => setSect("encours")}>
                <span className="sic2">
                  <svg viewBox="0 0 24 24">{contenuIcone === "mandat" ? I.brief : I.calc}</svg>
                </span>
                {contenuLabel ?? "Estimation en cours"}
                <span className="right"><span className="pastille" /></span>
              </button>
              <Link
                className="srow2-x" href={`/bien/${String(b.im._id)}`}
                title={contenuIcone === "mandat" ? "Fermer le mandat" : "Fermer l'estimation"}
              >✕</Link>
            </div>
          )}
          {contenu && railDecoupe?.map((r) => (
            <button key={r.label} type="button" className={`srow2 sub${r.on ? " on" : ""}`}>
              <span className="sic2"><svg viewBox="0 0 24 24">{I.folder}</svg></span>
              {r.label}
            </button>
          ))}
          {/* L'estimation ouverte : une entrée du rail comme les autres. On
              passe à l'état locatif et on revient, rien n'a bougé (#125). */}
          {est && !contenu && (
            <div className={`srow2 encours ouvert${sect === "encours" ? " on" : ""}`}>
              <button type="button" className="srow2-in" onClick={() => setSect("encours")}>
                <span className="sic2"><svg viewBox="0 0 24 24">{I.calc}</svg></span>
                {libelleEst}
                <span className="right"><span className="pastille" /></span>
              </button>
              <button
                type="button" className="srow2-x" title="Fermer l'estimation"
                onClick={() => { fermerEst(); setSect("estimations"); }}
              >✕</button>
            </div>
          )}
          {commEnCours && (
            <div className={`srow2 encours ouvert${sect === "acheteurs" ? " on" : ""}`}>
              <button type="button" className="srow2-in" onClick={() => setSect("acheteurs")}>
                <span className="sic2"><svg viewBox="0 0 24 24">{I.megaphone}</svg></span>
                {commEnCours === "commercialisation" ? "Commercialisation en cours" : "Recherche d'acquéreurs en cours"}
                <span className="right"><span className="pastille" /></span>
              </button>
              <button
                type="button" className="srow2-x"
                title={commEnCours === "commercialisation" ? "Annuler la commercialisation" : "Abandonner la recherche"}
                onClick={() => { void annulerComm(); }}
              >✕</button>
            </div>
          )}
          {questionComm}
          {sections.map((s) => (
            <div key={s.key}>
              <button type="button" className={`srow2${sect === s.key ? " on" : ""}`} onClick={() => basculer(s.key)}>
                <span className="sic2"><svg viewBox="0 0 24 24">{s.icon}</svg></span>
                {s.label}
                {s.key === "emplacement" && <MapsBtn b={b} />}
                {/* Retour #274 : « une petite icône pour copier l'adresse du
                    bien, à côté de l'icône de carte sur Emplacement, pour
                    pouvoir tout le temps copier l'adresse sans avoir à ouvrir
                    l'onglet ». Le rail est visible depuis toutes les sections :
                    c'est le seul endroit qui remplit cette condition. */}
                {s.key === "emplacement" && <CopieAdresse b={b} />}
                <span className="right">{s.indicator}</span>
              </button>
              {/* MAV, 03/12 : « un sous-menu dans l'onglet état locatif de la
                  sidebar avec découpe, pour qu'on arrive sur le bon truc
                  direct ». Rubrique fermée, l'étude de découpe reste à un clic. */}
              {s.key === "locatif" && sect !== "locatif" && (
                <button type="button" className="srow2 sub"
                  onClick={() => { setSous((p) => ({ ...p, locatif: "etude" })); setSect("locatif"); }}>
                  <Picto nom="etude" />
                  Étude découpe
                </button>
              )}
              {sect === s.key && !plies.has(s.key) && SOUS_ONGLETS[s.key]?.map((o) => (
                <button key={o.key} type="button"
                  className={`srow2 sub${(sous[s.key] ?? SOUS_ONGLETS[s.key]![0].key) === o.key ? " on" : ""}`}
                  onClick={() => setSous((p) => ({ ...p, [s.key]: o.key }))}>
                  <Picto nom={o.key} />
                  {s.key === "emplacement" ? libelleOngletEmplacement(o.key, o.label, b.im) : o.label}
                </button>
              ))}
            </div>
          ))}
          {operation && (
            <button
              type="button"
              className={`srow2 sdecoupe${sect === "decoupe" ? " on" : ""}`}
              onClick={() => setSect("decoupe")}
            >
              <span className="sic2"><svg viewBox="0 0 24 24">{I.decoupe}</svg></span>
              Découpe
              <span className="right">
                <span className="pill-dec">{phaseDe(operation.phase).n}/{PHASES.length}</span>
              </span>
            </button>
          )}
          {operation && sect === "decoupe" && ONGLETS_DECOUPE.map((o) => (
            <button key={o.key} type="button"
              className={`srow2 sub${(sous.decoupe ?? "avancement") === o.key ? " on" : ""}`}
              onClick={() => setSous((p) => ({ ...p, decoupe: o.key }))}>
              <Picto nom={o.key} />
              {o.label}
            </button>
          ))}
          {/* Retour #339 — « quand on clique sur un menu qui a des sous-menus,
              ça ne referme pas les sous-menus ». Documents et Acheteurs
              restaient dépliés en permanence : on lisait onze entrées pour en
              atteindre une. Ils suivent maintenant la règle des autres —
              le groupe qui contient l'écran en cours est ouvert, les autres
              sont fermés — et leur en-tête est cliquable pour y revenir. */}
          <button type="button" className={`srow2 sgroupe${groupeDocs ? " ouvert" : ""}`}
            aria-expanded={groupeDocs}
            onClick={() => setSect(groupeDocs ? "suivi" : "estimations")}>
            <span className="sic2"><svg viewBox="0 0 24 24">{I.folder}</svg></span>
            Documents
            <span className="right"><span className="chev">{groupeDocs ? "˄" : "˅"}</span></span>
          </button>
          {groupeDocs && docSub.map((s) => (
            <button key={s.key} type="button" className={`srow2 sub${sect === s.key ? " on" : ""}`} onClick={() => setSect(s.key)}>
              <span className="sic2"><svg viewBox="0 0 24 24">{s.icon}</svg></span>
              {s.label}
              <span className="right">{s.indicator}</span>
            </button>
          ))}
          {/* Retour #327 — « dans le menu Acheteurs on a de nombreux sous-menus.
              Je te mets les captures correspondantes et tu reproduis trait pour
              trait. » Le BO en a cinq, rangés sous un intitulé qui ne s'ouvre
              pas lui-même — exactement comme Documents juste au-dessus. Le
              premier, « Acheteurs », porte le matching ; les quatre autres sont
              les étapes qui en découlent. Les « + » ouvrent les mêmes modales
              que la barre du bas (#333 à #335) : on programme une visite d'ici
              sans quitter le bien.
              MAV, 08/10 : le groupe s'appelle « Commercialisation » et passe
              avant la diffusion en ligne. */}
          <button type="button" className={`srow2 sgroupe${groupeAch ? " ouvert" : ""}`}
            aria-expanded={groupeAch}
            onClick={() => setSect(groupeAch ? "suivi" : "acheteurs")}>
            <span className="sic2"><svg viewBox="0 0 24 24">{I.users}</svg></span>
            Commercialisation
            <span className="right"><span className="chev">{groupeAch ? "˄" : "˅"}</span></span>
          </button>
          {groupeAch && <SousMenuAcheteurs b={b} sect={sect} setSect={setSect} />}
          {/* Diffusion : le bien vu de l'extérieur, sur la marketplace. */}
          <button type="button" className={`srow2${sect === "diffusion" ? " on" : ""}`} onClick={() => setSect("diffusion")}>
            <span className="sic2"><svg viewBox="0 0 24 24">{I.antenne}</svg></span>
            {/* Retour #340 — « écris Diffusion en ligne, ce sera plus parlant » :
                la diffusion marketplace ne se confond plus avec la
                commercialisation off-market du menu au-dessus. */}
            Diffusion en ligne
            <span className="right">
              {typeof im.pb_listing_id === "string" && im.pb_listing_id ? (
                im.pb_a_resynchroniser === true
                  ? <span className="pill-dec">à republier</span>
                  : <span className="okv">✓</span>
              ) : (
                <span className="ncount">—</span>
              )}
            </span>
          </button>
          {/* Retour #549 — « ici on va ajouter un menu suivi de la vente (il
              peut s'activer lorsqu'on accepte une offre) ». Il paraît dès la
              signature du mandat : notaires et échanges se préparent tôt. */}
          {etatVente && (
            <button type="button" className={`srow2${sect === "vente" ? " on" : ""}`} onClick={() => setSect("vente")}>
              <span className="sic2"><svg viewBox="0 0 24 24">{I.marteau}</svg></span>
              {/* Retour #593 — « pas besoin d'indiquer où on en est ici, il
                  suffit de cliquer ; ça rend la case plus haute que les
                  autres ». L'étape se lit dans l'écran du suivi. */}
              Suivi de la vente
            </button>
          )}
          {/* Retour #455 — « quand on déplie les notes, c'est directement le
              bandeau qui se déplie et qui permet d'écrire des notes à la
              volée ; elles sont directement enregistrées ». Les notes ne sont
              plus un écran : elles vivent dans le rail, et s'écrivent seules. */}
          <NotesRail b={b} />
          {/* Tant qu'aucune opération n'est ouverte, l'entrée « Découpe »
              n'existe pas : c'est ce bouton qui la fait naître. */}
          {!operation && (
            <div className="brail-act">
              <PasserEnDecoupe
                immeubleId={String(im._id)}
                valeurBloc={typeof im.prix_hai === "number" ? (im.prix_hai as number) : undefined}
              />
            </div>
          )}
        </nav>
        {/* MAV (12/11) : « un bouton en bas de la sidebar de droite pour
            désarchiver un immeuble quand il est archivé ». */}
        {im.archived === true && <Desarchiver im={im} />}
        <div className="brail-foot">
          <button className="kbtn" type="button" aria-label="Autres actions">
            <svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="18" cy="12" r="1.3" /></svg>
          </button>
          <span className="sp" />
          <ActionRail b={b} />
        </div>
      </aside>
    </div>
  );
}

/** Le bas du rail d'un immeuble archivé : pourquoi, depuis quand, et le bouton pour le rendre actif. */
function Desarchiver({ im }: { im: Record<string, unknown> }) {
  const { confirmer, question } = useQuestion();
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const motif = typeof im.Motif_archivage === "string" ? im.Motif_archivage : undefined;
  const precision = typeof im.motif_archivage_txt === "string" ? im.motif_archivage_txt : undefined;
  const le = typeof im.date_archivage === "string" ? dmy(im.date_archivage) : undefined;
  return (
    <div className="brail-act brail-archive">
      <div className="brail-archive-t">
        <b>Immeuble archivé</b>
        {(le || motif) && <span>{[le && `le ${le}`, motif && `car ${motif}`].filter(Boolean).join(" ")}{precision ? ` (${precision})` : ""}</span>}
      </div>
      <button type="button" className="fadd" disabled={pending} onClick={async () => {
        if (!(await confirmer("Désarchiver cet immeuble ? Il revient dans les listes et le tableau de bord, à son statut actuel.", { titre: "Désarchiver", oui: "Désarchiver" }))) return;
        start(async () => {
          setErreur(null);
          await desarchiverImmeuble(String(im._id)).catch((e) => setErreur(e instanceof Error ? e.message : "Échec."));
        });
      }}>{pending ? "…" : "Désarchiver l'immeuble"}</button>
      {erreur && <span className="rouge">{erreur}</span>}
      {question}
    </div>
  );
}

/** Bandeau « en attente » du rail (retour #73).
 *
 *  Le bandeau disait seulement pourquoi le bien dormait ; il ne disait pas
 *  jusqu'à quand. On tient les trois informations sur la même ligne, à
 *  hauteur inchangée : le motif, l'échéance, et le temps qui reste. La barre
 *  d'avancement est posée sur le bord bas du bandeau, elle ne coûte donc
 *  aucun pixel de hauteur, et vire au rouge dès que la date est passée. */
function BandeauAttente({ b }: { b: BienData }) {
  const attente = b.suivis.find((s) => s.relance) ?? b.suivis[0];
  const motif = attente?.motif ?? b.standby ?? "En attente";
  // Les dates de la fiche sont formatées en jj/mm/aa (parfois jj/mm/aaaa).
  const jour = (s?: string) => {
    const m = /^(\d{2})\/(\d{2})\/(\d{2}(?:\d{2})?)$/.exec(s ?? "");
    if (!m) return undefined;
    const an = +m[3];
    return new Date(an < 100 ? 2000 + an : an, +m[2] - 1, +m[1]);
  };
  const fin = jour(attente?.relance);
  const debut = jour(attente?.date);

  if (!fin) {
    return (
      <div className="brail-prog" title={motif}>
        <span className="ic"><svg viewBox="0 0 24 24">{I.sablier}</svg></span>
        <span className="pill">{motif}</span>
        <span className="sansfin">sans échéance</span>
      </div>
    );
  }

  const jourMs = 86400000;
  const aujourdhui = new Date();
  aujourdhui.setHours(0, 0, 0, 0);
  const restants = Math.round((fin.getTime() - aujourdhui.getTime()) / jourMs);
  const retard = restants < 0;
  const total = debut ? Math.max(1, Math.round((fin.getTime() - debut.getTime()) / jourMs)) : 0;
  const avance = total ? Math.min(100, Math.max(0, ((total - restants) / total) * 100)) : retard ? 100 : 0;
  const fr = fin.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });

  return (
    <div
      className={`brail-prog${retard ? " retard" : ""}`}
      title={
        `${motif} — ${debut ? `du ${attente?.date} au ` : "jusqu'au "}${attente?.relance}` +
        ` (${retard ? `en retard de ${-restants} j` : restants === 0 ? "échéance aujourd'hui" : `${restants} j restants`})`
      }
    >
      <span className="ic"><svg viewBox="0 0 24 24">{I.sablier}</svg></span>
      <span className="pill">{motif}</span>
      <span className="fin">{fr}</span>
      <span className="jr">{retard ? `+${-restants} j` : `J-${restants}`}</span>
      <span className="jauge"><i style={{ width: `${avance}%` }} /></span>
    </div>
  );
}

/** Icône Google Maps du rail (retour MAV #12) : ouvre l'immeuble dans une
 *  fenêtre, sans quitter la page en cours. */
/**
 * Copier l'adresse du bien, depuis le rail (retour #274).
 *
 * En `span`, pas en `button` : la ligne du rail est elle-même un bouton, et un
 * bouton dans un bouton est du HTML invalide — le navigateur le sort du
 * parent, ce qui casse l'hydratation (React #418, constaté au navigateur).
 * `MapsBtn`, juste à côté, est un `span` pour exactement cette raison.
 */
function CopieAdresse({ b }: { b: BienData }) {
  const [fait, setFait] = useState(false);
  const adresse = `${b.adresse} ${String(b.im.adresse_zipcode ?? "")} ${String(b.im.adresse_ville ?? "")}`
    .replace(/\s+/g, " ").trim();
  const copier = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    void copierTexte(adresse).then((ok) => {
      setFait(ok);
      if (ok) setTimeout(() => setFait(false), 1600);
    });
  };
  return (
    <span className={`smaps${fait ? " ok" : ""}`} role="button" tabIndex={0}
      title={fait ? "Adresse copiée" : "Copier l'adresse du bien"}
      onClick={copier}
      onKeyDown={(e) => { if (e.key === "Enter") copier(e); }}>
      <svg viewBox="0 0 24 24">
        {fait
          ? <path d="m5 12.5 4.5 4.5L19 7.5" />
          : <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" /></>}
      </svg>
    </span>
  );
}

/* Retour #472 — « ici je veux juste le lien qui redirige vers la page Google
   Maps ». Le picto ouvrait une fenêtre avec le plan incrusté, un bouton Plan /
   Street View et deux liens ; il ne fait plus qu'une chose : ouvrir l'immeuble
   dans Google Maps, dans un nouvel onglet. Le lien enregistré sur l'adresse
   d'abord, sinon une recherche sur l'adresse complète. */
function MapsBtn({ b }: { b: BienData }) {
  /* Retour #477 : l'adresse en clair, jamais l'identifiant de lieu Bubble
     (voir lib/bo/maps.ts). */
  const adresse = `${b.adresse} ${String(b.im.adresse_zipcode ?? "")} ${String(b.im.adresse_ville ?? "")}`.trim();
  const lien = lienMaps(adresse, (b.adr?.geo ?? null) as { lat?: number; lng?: number } | null);
  return (
    <a className="smaps gmaps" href={lien} target="_blank" rel="noreferrer" title="Ouvrir dans Google Maps"
      onClick={(e) => e.stopPropagation()}>
      <LogoMaps />
    </a>
  );
}

/* Retour #508 — « un logo Google Maps en couleur reconnaissable » : l'épingle
   aux quatre couleurs, pour savoir où mène le clic avant de cliquer. */
function LogoMaps() {
  const id = `gm${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <defs><clipPath id={id}><path d="M12 1.5C7.9 1.5 4.6 4.8 4.6 8.9c0 5.6 7.4 13.6 7.4 13.6s7.4-8 7.4-13.6c0-4.1-3.3-7.4-7.4-7.4z" /></clipPath></defs>
      <g clipPath={`url(#${id})`}>
        <path fill="#1A73E8" d="M0 0h13L0 13z" />
        <path fill="#EA4335" d="M13 0h11v1L11 14 5 8z" />
        <path fill="#FBBC04" d="M0 13l5-5 6 6-10 10H0z" />
        <path fill="#34A853" d="M24 1v23H1z" />
      </g>
      <circle cx="12" cy="8.9" r="2.8" fill="#fff" />
    </svg>
  );
}

function SectTitle({ icon, title, chips }: { icon: React.ReactNode; title: string; chips?: React.ReactNode }) {
  return (
    <div className="sect-title">
      <div className="t"><svg viewBox="0 0 24 24">{icon}</svg>{title}</div>
      {chips && <div className="chips">{chips}</div>}
    </div>
  );
}

function SuiviSection({ b }: { b: BienData }) {
  const [tousSuivis, setTousSuivis] = useState(false);
  const im = b.im;
  return (
    <>
      <SectTitle icon={I.suivi} title="Suivi" />
      <div className="fcards">
        <div className="fcard">
          <span className="fic"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2.5" /><path d="M3 10h18M8 3v4M16 3v4" /></svg></span>
          <div><div className="k">Création</div><div className="v">{dmy(im["Created Date"])}</div></div>
        </div>
        <div className="fcard">
          <span className="fic"><svg viewBox="0 0 24 24">{I.user}</svg></span>
          <div><div className="k">Suivi</div><div className="v">{b.agentInitials}</div></div>
        </div>
        <div className="fcard">
          <span className="fic"><svg viewBox="0 0 24 24"><path d="M4 20l4-1L20 7l-3-3L5 16z" /></svg></span>
          <div><div className="k">Dernière modification</div><div className="v">{dmy(im["Modified Date"])}</div></div>
        </div>
      </div>

      <div className="fh2">Source de l&apos;immeuble</div>
      <div className="fcards" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <div className="fcard">
          <span className="fic"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.5 3 14 0 18M12 3c-3 3.5-3 14 0 18" /></svg></span>
          <div><div className="k">Source</div><div className="v">{String(im.source ?? "—")}</div></div>
        </div>
        <ApporteurCard b={b} />
      </div>

      <div className="fh2">Historique des échanges ({b.suivis.length})</div>
      <AddSuiviButton b={b} />
      {(tousSuivis ? b.suivis : b.suivis.slice(0, 3)).map((s, i) => (
        <div className="hitem" key={i}>
          <div className="hav">
            <span className="ava">{b.agentInitials}</span>
            {s.canal && (
              <span className={`canal${s.canal === "E-mail" ? " mail" : ""}`}>
                <svg viewBox="0 0 24 24">{s.canal === "E-mail" ? I.mail : I.phone}</svg>
              </span>
            )}
          </div>
          <div className="hb">
            {s.motif && s.relance ? (
              <div className="hfrise">
                <span className="d">{s.date}</span>
                <span className="mid"><span className="lbl">{s.motif}</span></span>
                <span className="d">{s.relance}</span>
                <span className="warn-ic">ⓘ</span>
              </div>
            ) : (
              <div className="hd">{s.date}</div>
            )}
            {s.notes && <div className="htext">{s.notes}</div>}
          </div>
        </div>
      ))}
      {b.suivis.length > 3 && (
        <button className="fadd" type="button" style={{ margin: "6px auto 0", display: "block" }}
          onClick={() => setTousSuivis((v) => !v)}>
          {tousSuivis ? "Réduire l'historique" : `Voir les ${b.suivis.length - 3} échanges précédents`}
        </button>
      )}
      {b.suivis.length === 0 && <div className="fempty">Aucun échange enregistré.</div>}
    </>
  );
}

/** Apporteur d'affaire — cliquable pour le renseigner (retour MAV #7). */
/** Apporteur d'affaire : sélection ou création d'un contact (retour #31). */
function ApporteurCard({ b }: { b: BienData }) {
  const [pending, start] = useTransition();
  const [ouvert, setOuvert] = useState(false);
  const nom = typeof b.im.apporteur_nom === "string" ? (b.im.apporteur_nom as string) : "";
  return (
    <>
      <button
        type="button"
        className={`fcard${nom ? "" : " off"}`}
        style={{ textAlign: "left", font: "inherit", cursor: "pointer" }}
        disabled={pending}
        onClick={() => setOuvert(true)}
      >
        <span className="fic"><svg viewBox="0 0 24 24">{I.user}</svg></span>
        <div><div className="k">Apporteur</div><div className="v">{nom || "Non"}</div></div>
      </button>
      {ouvert && (
        <ContactPicker
          titre="Sélectionner un apporteur"
          libelleValider="Modifier l'apporteur"
          valeurActuelle={nom || undefined}
          onAnnuler={() => setOuvert(false)}
          onValider={(c) => {
            setOuvert(false);
            start(() => setApporteur(String(b.im._id), c.nom, c.id));
          }}
        />
      )}
    </>
  );
}

/** Propriétaire — mise en page reprise du BO (retour MAV #34) : cadre doré
 *  avec le nom en pastille, vignettes Profil / Motif de la vente, puis
 *  l'identité (entreprise, téléphone, e-mail) en cases copiables. */
/**
 * Le bouton qui fait changer un immeuble de mains (retour #288).
 *
 * En deux temps, et c'est voulu : on choisit d'abord la personne, puis on dit
 * pourquoi. Le motif n'est pas de la paperasse — c'est lui qui, relu dans six
 * mois, distingue « vendu à » d'une correction de saisie, et c'est la seule
 * chose que l'historique gardera de ce clic.
 */
/**
 * Les propriétaires du bien, et la société qui le détient (retour #489).
 *
 * MAV : « un bien peut appartenir à une société, plusieurs propriétaires
 * personne physique aussi, plusieurs propriétaires indivisaires. Les immeubles
 * seront toujours rattachés à une ou plusieurs personnes physiques. La société
 * n'est là que comme entité de facturation et comme signataire du mandat. »
 *
 * D'où deux étages : les PERSONNES — le propriétaire principal, que Bubble
 * connaît, et les indivisaires qu'on ajoute ici —, puis, en dessous, la
 * société détentrice, choisie parmi les sociétés de ces personnes (ou créée
 * et rattachée au principal, fonction à préciser sur sa fiche).
 */
function Proprietaires({ b }: { b: BienData }) {
  const [, start] = useTransition();
  const [picker, setPicker] = useState(false);
  const [socPicker, setSocPicker] = useState(false);
  const { confirmer, question } = useQuestion();
  const imId = String(b.im._id);
  const principalId = String(b.im.PROPRIETAIRE ?? "");
  const nomDe = (c: Record<string, unknown>) =>
    `${String(c["prénom"] ?? "")} ${String(c.nom ?? "")}`.trim() || String(c.email ?? "—");
  const det = b.societeDetentrice;
  const plusieurs = b.proprietaires.length > 1;

  return (
    <div className="pr-cadre">
      <div className="pr-titre">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.2" /><circle cx="12" cy="9.6" r="2.9" /><path d="M6.6 18.6c.9-2.6 2.9-3.8 5.4-3.8s4.5 1.2 5.4 3.8" /></svg>
        {plusieurs ? "Propriétaires" : "Propriétaire"}
      </div>
      <div className="pr-proprios">
        {b.proprietaires.length === 0 && <span className="pr-chip off">Aucun propriétaire lié</span>}
        {b.proprietaires.map((c) => {
          const id = String(c._id);
          const principal = id === principalId;
          return (
            <span key={id} className="pr-chip">
              <Link href={`/contact/${id}`}>
                <svg viewBox="0 0 24 24">{I.user}</svg>
                {nomDe(c).toUpperCase()}
              </Link>
              {plusieurs && principal && <span className="r">principal</span>}
              {!principal && (
                <button type="button" className="x" title="Retirer cet indivisaire"
                  onClick={() => confirmer(
                    `${nomDe(c)} ne sera plus propriétaire de cet immeuble. Sa fiche contact n'est pas modifiée.`,
                    { titre: "Retirer ce propriétaire ?", oui: "Retirer", danger: true },
                  ).then((oui) => { if (oui) start(() => retirerProprietaire(imId, id)); })}>
                  ✕
                </button>
              )}
            </span>
          );
        })}
      </div>
      <div className="pr-soc liens" style={{ borderTop: 0, paddingTop: 0, marginTop: 4 }}>
        <ChangerProprietaire b={b} />
        <button type="button" className="pr-chg" onClick={() => setPicker(true)}
          title="Un autre propriétaire du même immeuble : indivision, usufruit, nue-propriété">
          <svg viewBox="0 0 24 24"><circle cx="10" cy="8" r="3.4" /><path d="M3.5 20c.7-4 3.2-5.6 6.5-5.6M17 12v6M14 15h6" /></svg>
          Ajouter un indivisaire
        </button>
      </div>

      <div className="pr-soc">
        <div className="k">Détenu par une société</div>
        {det ? (
          <>
            <Link href={`/societe/${det.id}`} className="pr-soc-chip" title="Ouvrir la fiche de la société">
              <svg viewBox="0 0 24 24"><path d="M4 20V9.5l5-2.5V20M9 20V4.5l5 2v13.5M14 20v-8h6v8M4 20h17" /></svg>
              <span>
                <b>{det.nom}</b>
                <br />
                <i>
                  {[
                    sousTitreSociete(det),
                    det.associesNommes.length
                      ? det.associesNommes.map((a) => `${a.nom}${a.fonction ? ` (${a.fonction.toLowerCase()})` : " (fonction à préciser)"}`).join(", ")
                      : "aucun associé rattaché",
                  ].filter(Boolean).join(" — ")}
                </i>
              </span>
            </Link>
            <div className="liens">
              <button type="button" className="mdt-lien" onClick={() => setSocPicker(true)}>Changer de société</button>
              <button type="button" className="mdt-lien"
                onClick={() => start(() => definirSocieteDetentrice(imId, null))}>
                Détenu en direct par {plusieurs ? "les propriétaires" : "le propriétaire"}
              </button>
            </div>
          </>
        ) : (
          <select value="" onChange={(e) => {
            const v = e.target.value;
            if (v === "+") setSocPicker(true);
            else if (v) start(() => definirSocieteDetentrice(imId, v));
          }}>
            <option value="">Non — détenu en direct par {plusieurs ? "les propriétaires" : "le propriétaire"}</option>
            {b.societesProprietaires.map((s) => (
              <option key={s.id} value={s.id}>{s.nom}{s.siren ? ` — SIREN ${s.siren}` : ""}</option>
            ))}
            <option value="+">Une autre société…</option>
          </select>
        )}
      </div>

      {picker && (
        <ContactPicker
          titre="Ajouter un propriétaire de l'immeuble"
          libelleValider="Ajouter comme propriétaire"
          onAnnuler={() => setPicker(false)}
          onValider={(ct) => { setPicker(false); start(() => ajouterProprietaire(imId, ct.id)); }}
        />
      )}
      {socPicker && (
        <SocietePicker
          titre="La société qui détient l'immeuble"
          associe={principalId ? { contactId: principalId } : undefined}
          demanderFonction
          onAnnuler={() => setSocPicker(false)}
          onValider={(id) => { setSocPicker(false); start(() => definirSocieteDetentrice(imId, id)); }}
        />
      )}
      {question}
    </div>
  );
}

function ChangerProprietaire({ b }: { b: BienData }) {
  const [picker, setPicker] = useState(false);
  const [cible, setCible] = useState<{ id: string; nom: string } | null>(null);
  const [motif, setMotif] = useState<string>(MOTIFS_CHANGEMENT_PROPRIETAIRE[0]);
  /** « Autre » : le motif se tape à la main (#309). */
  const [autre, setAutre] = useState(false);
  const [pending, start] = useTransition();
  const c = b.proprietaire;
  const ancienNom = c ? `${String(c["prénom"] ?? "")} ${String(c.nom ?? "")}`.trim() : "";

  return (
    <>
      <button type="button" className="pr-chg" onClick={() => setPicker(true)}
        title="Rattacher cet immeuble à un autre propriétaire">
        <svg viewBox="0 0 24 24"><path d="M4 8h13l-3-3M20 16H7l3 3" /></svg>
        Changer de propriétaire
      </button>

      {picker && (
        <ContactPicker
          titre="Nouveau propriétaire de l'immeuble"
          libelleValider="Choisir ce propriétaire"
          valeurActuelle={ancienNom || undefined}
          onAnnuler={() => setPicker(false)}
          onValider={(ct) => { setPicker(false); setCible({ id: ct.id, nom: ct.nom }); }}
        />
      )}

      {cible && (
        <Modale onFermer={() => setCible(null)} fermeDehors={false} className="att" entete={false} brut>
          <button type="button" className="mod-x" title="Fermer" aria-label="Fermer"
            onClick={() => setCible(null)}>✕</button>
          <div className="tr-head">
            <svg viewBox="0 0 24 24"><path d="M4 8h13l-3-3M20 16H7l3 3" /></svg>
            Changer de propriétaire
          </div>
          <div className="tr-body">
            <div className="att-bien">
              {ancienNom ? <><span>{ancienNom} →</span> <b>{cible.nom}</b></> : <b>{cible.nom}</b>}
            </div>
            {/* Retour #309 — « là j'ai qu'une option pour le changement de
                propriétaire ; en l'occurrence je veux qu'il y ait aussi une
                option Autre dans laquelle je peux indiquer ce que je veux à
                la main. »
                Le champ était DÉJÀ libre — un `input` avec sa liste de
                suggestions — mais rien ne le disait : une case préremplie
                « Immeuble vendu » se lit comme un choix imposé, et la liste
                ne s'ouvrait qu'en devinant qu'elle existait. Un menu montre
                les motifs, et « Autre » ouvre franchement la saisie. */}
            <label className="att-ch">
              <span>Motif</span>
              <select value={autre ? "Autre" : motif}
                onChange={(e) => {
                  if (e.target.value === "Autre") { setAutre(true); setMotif(""); }
                  else { setAutre(false); setMotif(e.target.value); }
                }}>
                {MOTIFS_CHANGEMENT_PROPRIETAIRE.map((m) => <option key={m}>{m}</option>)}
                <option value="Autre">Autre — à préciser</option>
              </select>
            </label>
            {autre && (
              <label className="att-ch">
                <span>Précisez</span>
                <input autoFocus value={motif} placeholder="Ce que vous voulez inscrire au dossier"
                  onChange={(e) => setMotif(e.target.value)} />
              </label>
            )}
            <p className="att-note">
              Le motif reste au dossier : c&apos;est lui qui, relu dans six mois, dit
              si l&apos;immeuble a été vendu ou si l&apos;on a simplement corrigé une saisie.
              L&apos;ancien propriétaire garde ce bien dans son historique.
            </p>
          </div>
          <div className="tr-foot">
            <button type="button" className="vf-annuler" onClick={() => setCible(null)}>Annuler</button>
            <span style={{ flex: 1 }} />
            <button type="button" className="vf-go" disabled={pending || !motif.trim()}
              onClick={() => start(async () => {
                await changerProprietaire({
                  immeubleId: String(b.im._id),
                  nouveauId: cible.id, nouveauNom: cible.nom,
                  ancienId: c ? String(c._id) : null, ancienNom,
                  motif: motif.trim(),
                });
                setCible(null);
              })}>
              <span className="ch">›</span> {pending ? "Enregistrement…" : "Changer le propriétaire"}
            </button>
          </div>
        </Modale>
      )}
    </>
  );
}

function ProprioSection({ b }: { b: BienData }) {
  const c = b.proprietaire;
  const S2 = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const nomComplet = c ? `${S2(c["prénom"]) ?? ""} ${S2(c.nom) ?? ""}`.trim() : "";
  const profil = c && Array.isArray(c.Types) ? (c.Types as string[]).join(" · ") : undefined;
  const motif = S2(b.im.Motif_vente);
  /* Profil et motif se saisissent depuis la fiche, et se signalent en rouge
     tant qu'ils manquent (#71). Le profil est un texte libre porté par le
     contact, le motif un choix du référentiel porté par l'immeuble. */
  const profil0 = (c ? S2(c.profil) : undefined) ?? S2(b.im.profil_vendeur) ?? "";
  const [profilTxt, setProfilTxt] = useState(profil0);
  const [motifSel, setMotifSel] = useState(motif ?? "");
  /* Retour #213 : ces deux cases se remplissent AUSSI depuis « ce qui reste à
     saisir », sur la page Dossiers. La base était bien à jour, mais l'état
     local restait sur ce qu'il avait lu au montage : l'onglet montrait
     l'ancienne valeur et donnait à croire que rien n'avait été enregistré. On
     se recale donc sur la fiche dès qu'elle change — sans écraser une frappe
     en cours, dont la valeur ne correspond plus à ce qui a été lu. */
  const [vu, setVu] = useState({ profil: profil0, motif: motif ?? "" });
  if (vu.profil !== profil0 || vu.motif !== (motif ?? "")) {
    setVu({ profil: profil0, motif: motif ?? "" });
    if (profilTxt === vu.profil) setProfilTxt(profil0);
    if (motifSel === vu.motif) setMotifSel(motif ?? "");
  }
  const [, start] = useTransition();
  const entreprise = c ? S2(c.entreprise_nom) : undefined;
  const tel = c ? S2(c.portable_formatted) ?? S2(c.portable) ?? S2(c.fixe_formatted) : undefined;
  const mail = c ? S2(c.email) : undefined;

  return (
    <>
      <Proprietaires b={b} />

      <div className="pr-duo">
        <div className={`pr-case${profilTxt.trim() ? "" : " vide-req"}`}>
          <span className="pr-ic">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg>
          </span>
          <div>
            <div className="k">Profil</div>
            <input className="pr-in" value={profilTxt} placeholder={profil ?? "À renseigner"}
              onChange={(e) => setProfilTxt(e.target.value)}
              onBlur={() => profilTxt !== profil0 && start(() =>
                updateContact(String(c?._id ?? ""), { profil: profilTxt || undefined }))} />
          </div>
        </div>
        <div className={`pr-case${motifSel ? "" : " vide-req"}`}>
          <span className="pr-ic">
            <svg viewBox="0 0 24 24"><path d="M12 3a5 5 0 0 1 3 9v2H9v-2a5 5 0 0 1 3-9zM10 18h4" /></svg>
          </span>
          <div>
            <div className="k">Motif de la vente</div>
            <select className="pr-in" value={motifSel}
              onChange={(e) => {
                setMotifSel(e.target.value);
                start(() => updateBien(String(b.im._id), { Motif_vente: e.target.value || undefined }));
              }}>
              <option value="">À renseigner</option>
              {MOTIFS_VENTE.map((m) => <option key={m}>{m}</option>)}
            </select>
          </div>
        </div>
      </div>

      {c && (
        <>
          <div className="pr-nom">{(nomComplet || "—").toUpperCase()}</div>
          {entreprise && (
            <div className="pr-case large">
              <span className="pr-ic">
                <svg viewBox="0 0 24 24"><path d="M3 20V9l6 3V9l6 3V4h6v16z" /></svg>
              </span>
              <div><div className="k">Entreprise</div><div className="v">{entreprise}</div></div>
            </div>
          )}
          {/* Tel et e-mail séparés, copiables en un clic (retour MAV #11). */}
          <div className="pr-duo">
            {tel ? (
              <span className="cpv">
                <a href={`tel:${tel}`} className="v"><svg viewBox="0 0 24 24">{I.phone}</svg>{tel}</a>
                <Copier valeur={tel} titre="Copier le téléphone" petit />
              </span>
            ) : <span className="pr-case vide">Pas de téléphone</span>}
            {mail ? (
              <span className="cpv">
                <a href={`mailto:${mail}`} className="v"><svg viewBox="0 0 24 24">{I.mail}</svg>{mail}</a>
                <Copier valeur={mail} titre="Copier l'e-mail" petit />
              </span>
            ) : <span className="pr-case vide">Pas d&apos;e-mail</span>}
          </div>
        </>
      )}

      {/* Lot 4 (MAV 22/10) : plus d'espace vendeur dans le BO. Le propriétaire
          suit son immeuble dans son compte sur le site ; on voit ici ce qu'il
          y voit. */}
      <div className="fh2">Son compte sur le site</div>
      {c ? <CompteSite contactId={String(c._id)} titre="Ce que voit le propriétaire" />
        : <div className="fempty">Pas de propriétaire rattaché.</div>}

      <div className="fh2" style={{ marginTop: 20 }}>Immeubles appartenant au même propriétaire</div>
      {b.autresBiens.length === 0 && <div className="fempty">Aucun autre immeuble.</div>}
      {b.autresBiens.map((a) => (
        <a href={`/bien/${a.id}`} key={a.id}>
          <Row>
            <div className="grow"><div className="t">{a.label}</div></div>
            <PastilleStatut statut={a.statut} plein />
          </Row>
        </a>
      ))}
    </>
  );
}

type PropsOnglet = { b: BienData; tab?: string; onTab?: (t: string) => void };

function EmplacementSection({ b, tab, onTab }: PropsOnglet) {
  /* La clé fait repartir l'onglet des données fraîches après un
     enregistrement — mais jamais pendant une saisie (retour #584). */
  const cleEmplacement = useCleStable(String(b.im.app_modified ?? ""));
  return (
    <>
      {/* Le titre de section fait partie du cadre doré de l'onglet Adresse
          (comme dans le BO) : pas de bandeau séparé ici. */}
      <EmplacementTabs key={cleEmplacement} b={b} tab={tab} onTab={onTab} />
    </>
  );
}

function LocatifSection({ b, tab, onTab }: PropsOnglet) {
  const im = b.im;
  const lots = b.lots;
  const cleLocatif = useCleStable(`${String(im.app_modified ?? "")}-${lots.length}-${b.baux.length}-${b.locataires.length}-${b.charges.length}`);
  const pct = (a?: unknown, m?: unknown) =>
    typeof a === "number" && typeof m === "number" && a > 0 && m > a
      ? `+${Math.round(((m - a) / a) * 100)} %`
      : undefined;
  return (
    <>
      <LocatifTabs key={cleLocatif} b={b} tab={tab} onTab={onTab} />
    </>
  );
}

function TechniqueSection({ b, tab, onTab }: PropsOnglet) {
  const cleTechnique = useCleStable(`${String(b.im.app_modified ?? "")}-${b.composants.length}-${b.travaux.length}`);
  return (
    <>
      <SectTitle
        icon={I.tech}
        title="Etat technique"
        chips={
          <>
            <span className="fchip">Construit en {String(b.im.year_constru ?? "n.c.")}</span>
            {euros(b.im.fin_travaux) && <span className="fchip">{euros(b.im.fin_travaux)} de travaux</span>}
          </>
        }
      />
      <TechniqueTabs key={cleTechnique} b={b} tab={tab} onTab={onTab} />
    </>
  );
}

/**
 * Description et prix, en deux onglets (retour #303).
 *
 * MAV : « pour Descriptif et Prix, c'est en deux onglets sur le BO actuel, je
 * veux que tu fasses de même. » Ce sont deux travaux distincts — on fixe un
 * prix, ou on rédige une annonce — et les tenir sur un seul écran obligeait à
 * faire défiler l'un pour atteindre l'autre. Le rail porte donc les deux
 * sous-entrées, comme pour l'emplacement ou l'état locatif.
 */
function PrixSection({ b, tab, onTab, ouverte, onReprendre }: {
  b: BienData;
  tab?: string; onTab?: (t: string) => void;
  /** L'estimation déjà ouverte dans la fiche, rappelée ici aussi (#473). */
  ouverte?: string; onReprendre?: () => void;
}) {
  const courant = tab ?? ONGLETS_PRIX[0].key;
  return (
    <>
      {/* Retour #398 — le cadre or ne dit que sur quelle page on est :
          « € Prix » comme au BO, « Descriptif » sur l'autre onglet. Les
          chiffres de l'immeuble, eux, descendent dans le résumé de la page. */}
      <SectTitle icon={courant === "descriptif" ? I.info : I.euro}
        title={courant === "descriptif" ? "Descriptif" : "Prix"} />
      {/* Retour #473 — « mets-la directement dans le menu prix » : tant
          qu'une estimation est ouverte, elle se retrouve d'ici aussi. */}
      {courant !== "descriptif" && ouverte && onReprendre && (
        <BandeauEstimationOuverte libelle={ouverte} onReprendre={onReprendre} />
      )}
      <div className="fsub-nav">
        {ONGLETS_PRIX.map((o) => (
          <button key={o.key} type="button" className={courant === o.key ? "on" : undefined}
            onClick={() => onTab?.(o.key)}>
            {o.label}
          </button>
        ))}
      </div>
      {courant === "descriptif" ? (
        <DescriptifForm b={b} />
      ) : (
        <PrixEcran b={b} />
      )}
    </>
  );
}

/**
 * L'action qui fait avancer le dossier, au pied du rail (retour #285).
 *
 * MAV : « en bas à droite de la sidebar il y a écrit Réactiver, mais ce bouton
 * n'est fait que pour les biens qui sont actuellement en attente. Par ailleurs,
 * une fois réactivé le cas échéant, il faut pouvoir cliquer sur le bouton OK
 * pour vendre afin de pouvoir passer à la suite. »
 *
 * Le bouton était en dur : il proposait de réactiver un dossier qui tournait
 * déjà, et une fois le dossier réveillé il proposait de le réactiver encore.
 * Il porte maintenant la MÊME action que la carte du dashboard — un dossier ne
 * doit pas avancer différemment selon l'écran d'où on le regarde.
 */
function ActionRail({ b }: { b: BienData }) {
  const immeubleId = String(b.im._id);
  const [pending, start] = useTransition();
  const [moyen, setMoyen] = useState(false);
  const router = useRouter();

  const enAttente = !!b.standby && b.standby !== "Traité";
  const st = (() => {
    const n = parseInt(String(b.im.Statut ?? "").split(" ")[0], 10) || 0;
    /* Même règle qu'au dashboard : un bien estimé est au moins « à
       transformer », quel que soit le statut resté en base. */
    const estime = typeof b.im.prix_hai_estim === "number" || !!b.im.date_last_est
      || b.estimations.length > 0;
    return estime && n > 0 && n < 3 ? 3 : n;
  })();

  const suite: { label: string; next: number } | null =
    st === 1 ? { label: "Contacté", next: 2 }
    : st === 2 ? { label: "Estimer", next: 3 }
    : st === 3 ? { label: "OK pour vendre", next: 4 }
    : st === 7 || st === 8 ? { label: "Programmer le compromis", next: 9 }
    : null;

  /* Rien à proposer : mieux vaut un pied de rail vide qu'un bouton qui ment.
     C'est le cas des dossiers commercialisés, sous compromis ou vendus, dont
     l'étape suivante se joue ailleurs (offre, acte). */
  if (!enAttente && !suite) return null;

  const cliquer = () => {
    if (pending) return;
    if (enAttente) { start(async () => { await reactiver(immeubleId); }); return; }
    /* « Contacté » demande d'abord PAR QUEL MOYEN, comme au dashboard : c'est
       cette réponse qui alimente les statistiques par canal. */
    if (suite!.next === 2) { setMoyen(true); return; }
    start(async () => { await setStatut(immeubleId, suite!.next); });
  };

  return (
    <>
      <button
        className="kgo green" type="button" disabled={pending}
        style={pending ? { opacity: 0.5 } : undefined}
        onClick={cliquer}
      >
        {enAttente ? (
          <svg viewBox="0 0 24 24"><path d="M4 9a8 8 0 1 1-1 5" /><path d="M4 4v5h5" /></svg>
        ) : (
          <svg viewBox="0 0 24 24"><path d="M5 12.5 10 17l9-10" /></svg>
        )}
        {enAttente ? "Réactiver" : suite!.label}
      </button>
      {moyen && (
        <ModaleMoyenContact
          onAnnuler={() => setMoyen(false)}
          onConfirmer={(m) => {
            setMoyen(false);
            start(async () => {
              await addSuivi({
                immeubleId, agentId: "",
                contactId: b.proprietaire ? String(b.proprietaire._id) : undefined,
                canaux: [m], notes: "",
              });
              await setStatut(immeubleId, 2);
              router.push(`/bien/${immeubleId}?ecran=locatif`);
            });
          }}
        />
      )}
    </>
  );
}

function AddSuiviButton({ b }: { b: BienData }) {
  const [open, setOpen] = useState(false);
  const c = b.proprietaire;
  return (
    <>
      <button className="fadd" type="button" onClick={() => setOpen(true)}>+ Ajouter un suivi</button>
      {open && (
        <SuiviModal
          immeubleId={String(b.im._id)}
          agentId={String(b.im.AGENT ?? "")}
          objet={`${b.ville} - ${b.adresse}`}
          contactNom={c ? `${c["prénom"] ?? ""} ${c.nom ?? ""}`.trim() : undefined}
          contactId={c ? String(c._id) : undefined}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function PrixForm({ b }: { b: BienData }) {
  const [pending, start] = useTransition();
  const [nv, setNv] = useState(typeof b.im.prix_nv === "number" ? String(b.im.prix_nv) : "");
  const [honos, setHonos] = useState(typeof b.im.prix_honos_ttc === "number" ? String(b.im.prix_honos_ttc) : "");
  const hai = (parseFloat(nv) || 0) + (parseFloat(honos) || 0);
  return (
    <div className="frow" style={{ gap: 10, flexWrap: "wrap" }}>
      <label style={{ fontSize: 12.5 }}>Net vendeur<br />
        <input className="min" type="number" style={{ width: 140 }} value={nv} onChange={(e) => setNv(e.target.value)} />
      </label>
      <label style={{ fontSize: 12.5 }}>Honoraires TTC<br />
        <input className="min" type="number" style={{ width: 130 }} value={honos} onChange={(e) => setHonos(e.target.value)} />
      </label>
      <div style={{ fontSize: 12.5 }}>Prix HAI<br /><b style={{ fontSize: 15 }}>{hai > 0 ? `${Math.round(hai).toLocaleString("fr-FR")} €` : "—"}</b></div>
      <span className="sp" style={{ flex: 1 }} />
      <button
        className="kgo"
        type="button"
        disabled={pending || hai <= 0}
        style={pending ? { opacity: 0.5 } : undefined}
        onClick={() =>
          start(async () => {
            await updateBien(String(b.im._id), {
              prix_nv: parseFloat(nv) || undefined,
              prix_honos_ttc: parseFloat(honos) || undefined,
            });
          })
        }
      >
        <span className="ch">›</span> Enregistrer
      </button>
    </div>
  );
}

/**
 * Le descriptif du bien (retour #232).
 *
 * MAV : « le descriptif, je veux que tu le fasses automatiquement avec l'état
 * locatif et l'emplacement […] je veux qu'on puisse le modifier à la main au
 * besoin. Quand on a modifié à la main et qu'on modifie l'état locatif ou
 * l'emplacement, qui aurait donc dû modifier le descriptif entre deux
 * dossiers, tu le précises et tu dis qu'il faut modifier le descriptif ou du
 * moins le vérifier […] donc il faut toujours un bouton pour repasser au
 * descriptif automatique. »
 *
 * Le texte est donc rédigé par la fiche tant que personne n'y touche. Dès
 * qu'on le corrige, on garde en mémoire l'automatique du jour : c'est le seul
 * moyen de savoir plus tard si l'écart vient d'une reformulation ou d'un
 * immeuble qui a changé. Voir lib/bo/descriptif.ts.
 */
function DescriptifForm({ b }: { b: BienData }) {
  const [pending, start] = useTransition();
  const source = useMemo(
    () => ({ im: b.im, lots: b.lots, parcelles: b.parcelles }),
    [b.im, b.lots, b.parcelles],
  );
  const auto = useMemo(() => descriptifAuto(source), [source]);
  const enregistre = typeof b.im.descriptif === "string" ? (b.im.descriptif as string) : "";
  const [txt, setTxt] = useState(enregistre || auto);
  const [aLaMain, setALaMain] = useState(!!enregistre.trim());
  const aVerifier = descriptifAVerifier(source);

  /* Retour #591 — « ici j'aimerais pouvoir noter si l'immeuble est pour
     investisseur, marchand, patrimonial ou promoteur ; ce sont les 4 types de
     recherche ». Jusqu'ici la cible ne se cochait que dans l'estimation
     (page 3) et restait sur l'estimation. Elle vit désormais sur le bien
     (`Cibles`), c'est elle que le site reçoit comme type d'opération. Sans
     cible sur le bien, la dernière estimation qui en porte est proposée. */
  const ciblesEnregistrees = useMemo(
    () => (Array.isArray(b.im.Cibles) ? (b.im.Cibles as unknown[]).map(String) : []),
    [b.im.Cibles],
  );
  const [cibles, setCibles] = useState<string[]>(ciblesEnregistrees);
  const estimationCible = useMemo(() => [...b.estimations]
    .sort((x, y) => String(y["Created Date"] ?? "").localeCompare(String(x["Created Date"] ?? "")))
    .find((e) => Array.isArray(e.Cibles) && (e.Cibles as unknown[]).length > 0), [b.estimations]);
  const ciblesEstimation = estimationCible ? (estimationCible.Cibles as unknown[]).map(String) : [];
  const memes = (x: string[], y: string[]) => x.length === y.length && x.every((v) => y.includes(v));
  const ciblesModifiees = !memes(cibles, ciblesEnregistrees);

  const sauver = (valeur: string) =>
    start(async () => {
      /* On enregistre le texte ET l'automatique du jour : c'est ce témoin qui
         permettra de dire, au prochain dossier, que la fiche a bougé depuis. */
      await updateBien(String(b.im._id), {
        descriptif: valeur, descriptif_auto: auto,
        ...(ciblesModifiees ? { Cibles: cibles } : {}),
      });
    });

  /* Retour #303 — « l'enregistrement, tu le fais pas en dessous du cadre de
     texte mais bien sur la barre sticky en bas. Par contre laisse bien le
     "reprendre le texte automatique" sous la barre du texte. »
     Le gros bouton vert sous le champ était le seul de la fiche à ne pas être
     dans la barre collée : on le cherchait après avoir fait défiler la page,
     et on quittait l'onglet sans enregistrer. Le retour au texte automatique,
     lui, appartient au champ — c'est une action SUR le texte, pas sur la
     fiche. */
  const modifie = txt !== (enregistre || auto) || ciblesModifiees;

  return (
    <div className="frow" style={{ display: "block" }}>
      <div className="dsc-cibles">
        <span className="dsc-cibles-t">Pour qui</span>
        <div className="est-cibles"><div className="g">
          {CIBLES_EST.map((c) => (
            <button key={c.valeur} type="button" aria-pressed={cibles.includes(c.valeur)}
              className={`est-cible${cibles.includes(c.valeur) ? " on" : ""}`}
              onClick={() => setCibles(cibles.includes(c.valeur) ? cibles.filter((x) => x !== c.valeur) : [...cibles, c.valeur])}>
              <svg viewBox="0 0 24 24">{c.picto}</svg>
              {c.valeur}
              <i />
            </button>
          ))}
        </div></div>
        {cibles.length === 0 && ciblesEstimation.length > 0 && (
          <span className="fine">
            L&apos;estimation du {dmy(estimationCible!["Created Date"])} visait : {ciblesEstimation.join(", ")}.{" "}
            <button type="button" className="fadd" onClick={() => setCibles(ciblesEstimation)}>Reprendre</button>
          </span>
        )}
      </div>
      {aVerifier && (
        <div className="dsc-alerte">
          <b>L&apos;état locatif ou l&apos;emplacement ont changé depuis que ce texte a été écrit.</b>
          <span>Relisez-le pour vérifier qu&apos;il décrit toujours le bien, ou reprenez le texte automatique.</span>
        </div>
      )}
      <textarea
        className="min"
        rows={12}
        style={{ width: "100%", fontSize: 13 }}
        value={txt}
        onChange={(e) => { setTxt(e.target.value); setALaMain(true); }}
        placeholder="Descriptif de l'immeuble…"
      />
      <div className="dsc-pied">
        {/* Retour #315 — « mets plutôt : texte généré automatiquement, si vous
            le modifiez à la main il ne suivra plus les changements de la
            fiche. » L'ancienne formule ne se lisait qu'APRÈS avoir modifié le
            texte : elle constatait au lieu de prévenir. Dite d'avance, elle
            fait choisir en connaissance de cause. */}
        <span className="fine">
          {aLaMain
            ? "Texte modifié à la main : il ne suit plus les changements de la fiche."
            : "Texte généré automatiquement depuis l'état locatif et l'emplacement — si vous le modifiez à la main, il ne suivra plus les changements de la fiche."}
        </span>
        {txt.trim() !== auto.trim() && (
          <button type="button" className="fadd"
            onClick={() => { setTxt(auto); setALaMain(true); }}>
            Reprendre le texte automatique
          </button>
        )}
      </div>
      <BarreEnregistrer
        modifie={modifie} pending={pending}
        onEnregistrer={() => sauver(txt)}
        onAnnuler={() => { setTxt(enregistre || auto); setALaMain(!!enregistre.trim()); setCibles(ciblesEnregistrees); }}
        brouillon={{
          fiche: String(b.im._id), ecran: "descriptif",
          etat: { txt, aLaMain, cibles },
          base: { txt: enregistre || auto, aLaMain: !!enregistre.trim(), cibles: ciblesEnregistrees },
          restaurer: (v) => { setTxt(v.txt); setALaMain(v.aLaMain); setCibles(v.cibles); },
        }}
      >
        {modifie
          ? "Ce texte part au vendeur, dans le dossier et dans l'annonce — modifications non enregistrées"
          : "Ce texte part au vendeur, dans le dossier et dans l'annonce"}
      </BarreEnregistrer>
    </div>
  );
}

function PhotosSection({ b }: { b: BienData }) {
  /* Retour #199 — l'en-tête annonçait « 1 photos » sur un immeuble dont la
     galerie était vide : il comptait la capture de carte prise dans
     Emplacement, que la grille écarte depuis le retour #179. Les compteurs
     comptent maintenant exactement ce que l'écran montre — même ensemble,
     même source. */
  const photos = b.photos.filter((p) => !HORS_GALERIE.has(String(p.type)));
  const compte = (t: string) => photos.filter((p) => p.type === t).length;
  return (
    <>
      <SectTitle
        icon={I.cam}
        title="Photos"
        chips={
          <>
            <span className="fchip">{photos.length} photo{photos.length > 1 ? "s" : ""}</span>
            <span className="fchip">{photos.filter((p) => p.dossier).length} au dossier</span>
            <span className="fchip">{compte("Extérieur")} extérieure{compte("Extérieur") > 1 ? "s" : ""}</span>
            <span className="fchip">{compte("Parties communes")} des PC</span>
            <span className="fchip">{compte("Lot")} des lots</span>
          </>
        }
      />
      <PhotosEcran b={b} />
    </>
  );
}

function EstimationsSection({ b, onNeuve, onOuvrir, enCours, erreur, ouverte, onReprendre }: {
  b: BienData;
  onNeuve: () => void;
  onOuvrir: (mode: "reprise" | "lecture", eid: string) => void;
  /** Identifiant de l'estimation en train de s'ouvrir, le cas échéant. */
  enCours: string | null;
  /** Ce qui a empêché la dernière ouverture, s'il y a lieu. */
  erreur: string | null;
  /** Le libellé de l'estimation déjà ouverte dans la fiche, s'il y en a une (#473). */
  ouverte?: string;
  onReprendre?: () => void;
}) {
  const immeubleId = String(b.im._id);
  const [aSupprimer, setASupprimer] = useState<Record<string, unknown> | null>(null);
  return (
    <>
      <SectTitle icon={I.calc} title="Estimations" chips={<span className="fchip gold">{euros(b.im.prix_hai_estim) ?? euros(b.im.prix_hai)} HAI</span>} />
      <MenuEstimer b={b} onNeuve={onNeuve} onOuvrir={onOuvrir} ouverte={ouverte} onReprendre={onReprendre} />
      {/* Retour #473 — « quand l'estimation est en cours, mets-la là où on la
          cherche d'habitude ». Elle reste en tête du rail, et elle est aussi
          ici, au-dessus de la liste, tant qu'elle est ouverte. */}
      {ouverte && onReprendre && <BandeauEstimationOuverte libelle={ouverte} onReprendre={onReprendre} />}
      {erreur && <div className="dif-avis"><b>Ouverture impossible.</b>{erreur}</div>}
      {b.estimations.map((e) => {
        const st = String(e.Statut ?? "").replace(/^\d+ - /, "");
        const isApp = String(e._id).startsWith("app_");
        const eid = String(e._id);
        return (
          <Row key={eid}>
            <div className="grow">
              {/* Cliquer sur le titre ouvre l'estimation telle qu'elle était,
                  en lecture seule : c'est ce que fait le BO. Le bouton de
                  droite, lui, sert à la renvoyer (retour #98). */}
              <div className="t">
                <button type="button" className="lienclair" onClick={() => onOuvrir("lecture", eid)}>
                  {String(e.titre ?? "Estimation")} · {euros(e.prix_hai) ?? ""}
                </button>
              </div>
              <div className="s">
                {dmy(e["Created Date"])}
                {" · "}
                <button type="button" className="lienclair sous" onClick={() => onOuvrir("lecture", eid)}>
                  consulter
                </button>
                {isApp && (
                  <> · <Link href={`/bien/${immeubleId}/estimation/${eid}/imprimer`} target="_blank">version imprimable</Link></>
                )}
                {enCours === eid && " · ouverture…"}
              </div>
            </div>
            {/* Le statut est une information — il n'a ni bordure ni picto.
                L'action, elle, porte l'avion : les deux ne se confondent plus
                même quand elles disent le même mot (retour #126). */}
            <Pastille ton={st === "Envoyée" ? "vert" : st === "PDF manquant" ? "rouge" : "gris"} plein>{st}</Pastille>
            <button type="button" className="fbtn avec-picto" onClick={() => onOuvrir("reprise", eid)}>
              <Avion /> {st === "Envoyée" ? "Renvoyer" : "Envoyer"}
            </button>
            <button
              type="button" className="fbtn danger icone" title="Supprimer l'estimation"
              onClick={() => setASupprimer(e)}
            ><Corbeille /></button>
          </Row>
        );
      })}
      {b.estimations.length === 0 && <div className="fempty">Aucune estimation.</div>}
      {/* Vente au détail, lot B (MAV, 19/12) : l'estimation de découpe se fait
          sur la même fiche que l'estimation bloc. */}
      <EstimationDecoupeBloc b={b} />
      {aSupprimer && (
        <SupprimerEstimation
          immeubleId={immeubleId}
          e={aSupprimer}
          onFermer={() => setASupprimer(null)}
        />
      )}
    </>
  );
}

/**
 * Confirmation de suppression d'une estimation (retour #126).
 *
 * Une estimation jamais envoyée ne coûte rien à jeter — c'est le cas que MAV
 * visait. Une estimation déjà partie chez le propriétaire est autre chose :
 * c'est une pièce du dossier, et l'écran le dit avant de laisser faire.
 */
function SupprimerEstimation({ immeubleId, e, onFermer }: {
  immeubleId: string;
  e: Record<string, unknown>;
  onFermer: () => void;
}) {
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const envoyee = String(e.Statut ?? "").includes("Envoyée");
  return (
    <Modale
      titre="Supprimer cette estimation ?" onFermer={onFermer} largeur={460}
      pied={
        <>
          <button type="button" className="fadd" onClick={onFermer}>Annuler</button>
          <span style={{ flex: 1 }} />
          <button
            type="button" className="fbtn danger avec-picto" disabled={pending}
            onClick={() => start(async () => {
              try {
                await supprimerEstimation(immeubleId, String(e._id));
                onFermer();
              } catch (err) {
                setErreur(err instanceof Error ? err.message : String(err));
              }
            })}
          >
            <Corbeille /> {pending ? "Suppression…" : "Supprimer"}
          </button>
        </>
      }
    >
      <p style={{ margin: "0 0 10px" }}>
        <b>{String(e.titre ?? "Estimation")}</b>
        {euros(e.prix_hai) ? ` · ${euros(e.prix_hai)}` : ""} — créée le {dmy(e["Created Date"])}.
      </p>
      {envoyee ? (
        <div className="dif-avis">
          <b>Cette estimation a été envoyée au propriétaire.</b>
          La supprimer efface du dossier le chiffre qu&apos;il a reçu, et le PDF
          qui l&apos;accompagnait.
        </div>
      ) : (
        <p style={{ margin: 0, color: "var(--gray-txt)", fontSize: 13 }}>
          Elle n&apos;a jamais été envoyée : rien ne part du dossier. Le dossier PDF
          généré, s&apos;il y en a un, est retiré du coffre avec elle.
        </p>
      )}
      {erreur && <div className="dif-avis" style={{ marginTop: 10 }}>{erreur}</div>}
    </Modale>
  );
}

/**
 * « Estimer » ouvre un menu au lieu de partir droit sur une page blanche
 * (retour #99) : neuf fois sur dix ce qu'on veut, c'est renvoyer celle qui
 * existe déjà, pas en refaire une.
 */
/** L'estimation ouverte, rappelée là où on la cherche (#473). */
function BandeauEstimationOuverte({ libelle, onReprendre }: { libelle: string; onReprendre: () => void }) {
  return (
    <button type="button" className="est-ouverte" onClick={onReprendre}>
      <span className="pastille" />
      <b>{libelle}</b>
      <span>Vous l&apos;avez laissée ouverte : rien n&apos;est perdu, elle est en tête du menu de droite.</span>
      <span className="est-ouverte-go">Reprendre ›</span>
    </button>
  );
}

function MenuEstimer({ b, onNeuve, onOuvrir, ouverte, onReprendre }: {
  b: BienData;
  onNeuve: () => void;
  onOuvrir: (mode: "reprise" | "lecture", eid: string) => void;
  ouverte?: string;
  onReprendre?: () => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const recentes = b.estimations.slice(0, 5);

  return (
    <div className="estm">
      <button type="button" className="fbtn" onClick={() => setOuvert((v) => !v)} aria-expanded={ouvert}>
        + Estimer <span className="chev">{ouvert ? "˄" : "˅"}</span>
      </button>
      {ouvert && (
        <>
          <button type="button" className="estm-fond" aria-label="Fermer" onClick={() => setOuvert(false)} />
          <div className="estm-menu">
            {/* L'estimation déjà ouverte passe en premier (#473) : c'est elle
                qu'on cherche quand on revient par le bouton habituel. */}
            {ouverte && onReprendre && (
              <button type="button" className="estm-it neuf"
                onClick={() => { setOuvert(false); onReprendre(); }}>
                <b><span className="pastille" /> Reprendre : {ouverte}</b>
                <span>Elle est ouverte dans la fiche, la saisie est intacte.</span>
              </button>
            )}
            {/* Boutons et non liens : l'estimation s'ouvre DANS la page, on ne
                quitte pas la fiche (retour #125). */}
            <button type="button" className={`estm-it${ouverte ? "" : " neuf"}`}
              onClick={() => { setOuvert(false); onNeuve(); }}>
              <b>Nouvelle estimation</b>
              <span>Repartir des données de la fiche et refaire le calcul.</span>
            </button>
            {recentes.length > 0 && <div className="estm-sep">Renvoyer une estimation existante</div>}
            {recentes.map((e) => (
              <button key={String(e._id)} type="button" className="estm-it"
                onClick={() => { setOuvert(false); onOuvrir("reprise", String(e._id)); }}>
                <b>{String(e.titre ?? "Estimation")} · {euros(e.prix_hai) ?? "—"}</b>
                <span>
                  {dmy(e["Created Date"])} · {String(e.Statut ?? "").replace(/^\d+ - /, "")}{" "}
                  — rien n&apos;est recalculé.
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function MandatsSection({ b, ouvert, onRevenir }: {
  b: BienData;
  /** Le mandat déjà ouvert dans cet écran, s'il y en a un. */
  ouvert?: string;
  /** Le ramener à l'écran, sans passer par la navigation. */
  onRevenir?: () => void;
}) {
  return (
    <>
      <SectTitle icon={I.brief} title="Mandats" />
      {/* MAV (10/11) : les délégations de mandat reçues comptent comme des mandats. */}
      <div className="mdts-ajouts">
        <AddMandatButton b={b} />
        <AjouterDelegation immeubleId={String(b.im._id)} />
      </div>
      {b.mandats.map((m) => {
        const st = String(m.Statut ?? "");
        if (estDelegation(m)) {
          const part = partFi(m);
          const avenantsD = lireAvenants(m);
          return (
            <React.Fragment key={m._id as string}>
            <Row>
              <div className="grow">
                <div className="t">Délégation de mandat {m.numero ? `· #${m.numero}` : "· Pas de numéro"}</div>
                <div className="s">
                  Signée le {dmy(m.date_signature) ?? "—"}{m.prix_hai ? ` · ${euros(m.prix_hai)} HAI` : ""} · honos {euros(m.honos_ttc) ?? "n.c."}
                  {m.honos_taux ? ` (${String(m.honos_taux).replace(".", ",")} % du net vendeur)` : ""}
                  {m.partage_honos_pct !== undefined && m.partage_honos_pct !== null ? ` · partage ${String(m.partage_honos_pct).replace(".", ",")} %` : ""}
                  {part !== undefined ? ` (${euros(part)} pour FI)` : ""}
                </div>
              </div>
              {/* MAV, 17/12 : le prix d'une délégation se change aussi par
                  avenant, même quand la délégation vient d'une autre agence. */}
              {!!m.date_signature && st === "En cours" && <AvenantDelegation immeubleId={String(b.im._id)} m={m} />}
              <PastilleStatut statut={st} plein />
              {typeof m.pdf_signed === "string" && m.pdf_signed && (
                <a className="fbtn" href={(m.pdf_signed as string).replace(/^\/\//, "https://")} target="_blank" rel="noreferrer">PDF</a>
              )}
              <ModifierDelegation immeubleId={String(b.im._id)} m={m} />
            </Row>
            {avenantsD.length > 0 && (
              <div className="mdts-avenants">
                {avenantsD.map((a) => (
                  <LigneAvenant key={a.n} a={a} m={m} mandatId={String(m._id)} immeubleId={String(b.im._id)} />
                ))}
              </div>
            )}
            </React.Fragment>
          );
        }
        /* #174 — « je suis ressorti du mandat pour faire des modifications
           dans le bien et je ne peux donc plus y accéder depuis la page
           mandat ». On y était déjà : le lien pointait sur l'adresse
           courante, et un lien vers la page où l'on se trouve ne fait rien.
           Quand c'est le mandat ouvert, on rouvre l'écran au lieu de
           naviguer. */
        const estOuvert = ouvert === String(m._id);
        const titre = `${String(m.Type ?? "Vente")} ${String(m.Type_exclu ?? "")} ${m.numero ? `· #${m.numero}` : "· Pas de numéro"}`;
        const avenants = lireAvenants(m);
        return (
          <React.Fragment key={m._id as string}>
          <Row>
            <div className="grow">
              <div className="t">
                {estOuvert ? (
                  <button type="button" className="lnk-plat" onClick={onRevenir}
                    title="Revenir au mandat en cours">{titre}</button>
                ) : (
                  <Link href={`/bien/${String(b.im._id)}/mandat/${String(m._id)}`} style={{ color: "inherit" }}>
                    {titre}
                  </Link>
                )}
              </div>
              <div className="s">{dmy(m.date_effet)} → {dmy(m.date_fin)} · honos {euros(m.honos_ttc) ?? "n.c."}</div>
            </div>
            {/* MAV, 16/12 : « une possibilité de générer un avenant de baisse
                de prix » depuis l'onglet Mandats. Un mandat signé et en cours ;
                la fenêtre s'ouvre sur la page du mandat, onglet Prix. */}
            {!!m.date_signature && st === "En cours" && (
              <Link className="fbtn" href={`/bien/${String(b.im._id)}/mandat/${String(m._id)}?avenant=1`}
                title="Rédiger un avenant au mandat pour baisser le prix">
                Avenant de baisse de prix
              </Link>
            )}
            <PastilleStatut statut={st} plein />
            {typeof m.pdf_signed === "string" && m.pdf_signed && (
              <a className="fbtn" href={(m.pdf_signed as string).replace(/^\/\//, "https://")} target="_blank" rel="noreferrer">PDF</a>
            )}
          </Row>
          {/* MAV, 16/12 : les avenants « juste en dessous, en cascade », avec
              leurs gestes — PDF, envoi par Docusign, dépôt de l'exemplaire signé. */}
          {avenants.length > 0 && (
            <div className="mdts-avenants">
              {avenants.map((a) => (
                <LigneAvenant key={a.n} a={a} m={m} mandatId={String(m._id)} immeubleId={String(b.im._id)} />
              ))}
            </div>
          )}
          </React.Fragment>
        );
      })}
      {b.mandats.length === 0 && <div className="fempty">Aucun mandat.</div>}
    </>
  );
}

function DossiersSection({ b, onAller }: { b: BienData; onAller: (s: string) => void }) {
  /* L'heure est lue une fois, à l'affichage de l'écran : appeler `Date.now()`
     en pleine composition rendrait le rendu non idempotent. */
  const [maintenant] = useState(() => Date.now());
  return (
    <>
      <SectTitle icon={I.pdf} title="Dossiers" />
      {/* #182 — ce qui manque, en tête, avec de quoi le remplir sur place. */}
      <ManquesDossier b={b} onAller={onAller} />
      <AddDossierButton b={b} />
      {b.dossiers.map((d, i) => {
        /* Retour #321 — le PDF se fabrique après l'enregistrement, et l'agent
           qui a fermé la modale entre-temps voyait une ligne sans bouton PDF :
           rien ne distinguait « ça travaille » de « ça a raté ». Un dossier
           enregistré depuis moins de cinq minutes et encore sans PDF est
           annoncé comme en cours — passé ce délai, ce n'est plus de l'attente,
           c'est un échec, et la ligne reste muette comme avant. */
        const enCours =
          !(typeof d.pdf === "string" && d.pdf) &&
          maintenant - new Date(String(d["Created Date"] ?? "")).getTime() < 5 * 60_000;
        return (
        <React.Fragment key={d._id as string}>
        <Row>
          <div className="grow">
            <div className="t">
              Dossier V{String(d.version ?? "?")} {i === 0 && <Pastille ton="vert" plein>Dernière version</Pastille>}
              {enCours && <span className="badge-encours">PDF en préparation…</span>}
            </div>
            <div className="s">
              {dmy(d["Created Date"])} · {euros(d.prix_hai)} HAI
              {/* MAV (08/12, Paris 4) : la ligne du dossier dit le rendement
                  POTENTIEL, celui que le dossier imprime (règle du 04/12), et
                  plus le rendement actuel. */}
              {typeof d.surface === "number" && <> · {Math.round(d.surface as number)} m² · {String(d.occupation ?? "?")} % occupé · {
                d.renta_max != null && d.renta_max !== ""
                  ? <>{String(d.renta_max)} % potentiel</>
                  : <>{String(d.renta_actuelle ?? "?")} %</>}</>}
              {String(d._id).startsWith("app_") && (
                <> · <Link href={`/bien/${String(b.im._id)}/dossier/${String(d._id)}/imprimer`} target="_blank">version imprimable</Link></>
              )}
            </div>
          </div>
          {/* Retour #595 — « j'arrive pas à télécharger le PDF ici ». Le lien
              portait l'adresse brute du coffre (« storage:… »), que le
              navigateur ne sait pas ouvrir. Il passe par le relais, sous le
              nom du dossier, et réservé au BO. */}
          {(() => {
            const u = urlPdfDossier(d);
            if (!u) return null;
            /* Le même nom que la pièce jointe des e-mails (« Dossier-Paris-18eme-V1.pdf »). */
            const nom = nomPdfDossier(b.ville || String(b.im.adresse_ville ?? ""), d.version);
            return (
              <span className="fbtns">
                <a className="fbtn" href={lienPdfBo(u, nom)} target="_blank" rel="noreferrer" title={`Ouvrir ${nom}`}>PDF</a>
                <a className="fbtn" href={lienPdfBo(u, nom, true)} download={nom} title={`Télécharger ${nom}`}>Télécharger</a>
              </span>
            );
          })()}
        </Row>
        {/* MAV (03/11) : « tu dois me dire s'il y a une différence entre le
            dossier que j'envoie et le mandat ». Sur la dernière version, celle
            qui part. */}
        {i === 0 && (() => {
          const m = mandatDeReference(b.mandats);
          const e = ecartsDossierMandat(d, m);
          if (!m || e.length === 0) return null;
          return (
            <div className="dif-simu">
              <b>Ce dossier diffère du mandat {m.numero ? `n°${String(m.numero)}` : ""}</b> —{" "}
              {e.map((x) => `${x.quoi.toLowerCase()} ${x.dossier} au dossier, ${x.mandat} au mandat`).join(" ; ")}.
            </div>
          );
        })()}
        {/* Le lien transfer.it du dossier et sa date (MAV, 28/09) : sur la
            dernière version toujours ; sur une ancienne, seulement s'il en a un. */}
        {(i === 0 || typeof d.lien_partage === "string") && (
          <LienDossier immeubleId={String(b.im._id)} dossier={d} compact />
        )}
        </React.Fragment>
        );
      })}
      {b.dossiers.length === 0 && <div className="fempty">Aucun dossier.</div>}
    </>
  );
}

/**
 * Les notes dans le rail (retour #455). Un clic sur « Notes » déplie la zone
 * de texte sous l'entrée ; ce qu'on y tape part tout seul, un peu après la
 * dernière frappe et quand on quitte la case — c'est le seul endroit du BO
 * qui s'enregistre sans bouton, comme dans le BO Bubble. Un témoin dit où
 * on en est : à enregistrer, en cours, enregistré, ou en erreur.
 */
function NotesRail({ b }: { b: BienData }) {
  const immeubleId = String(b.im._id);
  /* Retour #577 : toujours ouvertes — on voit les dernières notes en
     arrivant, et on note au fil de l'eau sans rien déplier. */
  const zone = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = zone.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [immeubleId]);
  const [notes, setNotes] = useState(String(b.im.notes ?? ""));
  const [erreur, setErreur] = useState(false);
  /* Retour #645 (MAV, 01/12) : « pouvoir ouvrir les notes en grand […] dans
     une fenêtre qui se referme après, pour ne pas quitter la page, et que je
     les voie toujours en bas comme aujourd'hui ». La fenêtre écrit dans les
     mêmes notes que le rail : ce qu'on y tape s'enregistre de la même façon,
     et le rail montre le résultat dès qu'elle se ferme. */
  const [grand, setGrand] = useState(false);
  const zoneGrande = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = zoneGrande.current;
    if (grand && el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); el.scrollTop = el.scrollHeight; }
  }, [grand]);
  /* Ce qui est en base, ce qui est à l'écran, et l'envoi en cours. */
  const enBase = useRef(String(b.im.notes ?? ""));
  const courant = useRef(notes);
  const enCours = useRef(false);

  /* Comme l'ancien BO (MAV, 08/10) : chaque frappe part en base AUSSITÔT,
     sans délai ni témoin. Un seul envoi à la fois ; s'il y a eu d'autres
     frappes pendant l'envoi, la boucle repart avec la dernière valeur et
     s'arrête quand la base a rattrapé l'écran. Seul un échec s'affiche. */
  const enregistrer = useCallback(async () => {
    if (enCours.current) return;
    enCours.current = true;
    try {
      while (courant.current !== enBase.current) {
        const v = courant.current;
        await updateBien(immeubleId, { notes: v });
        enBase.current = v;
      }
      setErreur(false);
    } catch {
      setErreur(true);
    } finally {
      enCours.current = false;
    }
  }, [immeubleId]);

  const changer = (v: string) => {
    setNotes(v);
    courant.current = v;
    void enregistrer();
  };
  /* Trier remet les blocs dans l'ordre des dates. */
  const trier = () => changer(trierBlocsNote(notes));
  /* En quittant la fiche pendant un envoi, la dernière valeur part quand même. */
  useEffect(() => () => {
    if (courant.current !== enBase.current) void updateBien(immeubleId, { notes: courant.current });
  }, [immeubleId]);

  return (
    <>
      <div className="srow2 sgroupe ouvert brail-notes-h">
        <span className="sic2"><svg viewBox="0 0 24 24">{I.note}</svg></span>
        Notes
        <span className="right">
          {notes.trim() && <span className="ncount">{blocsNote(notes).length}</span>}
          <button type="button" className="notes-grand" onClick={() => setGrand(true)} title="Ouvrir les notes en grand" aria-label="Ouvrir les notes en grand">
            <svg viewBox="0 0 24 24"><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" /></svg>
          </button>
        </span>
      </div>
      {grand && (
        <Modale titre="Notes" onFermer={() => { void enregistrer(); setGrand(false); }} className="lg notes-fen" fermeDehors={false}
          pied={
            <>
              {triPossible(notes) && (
                <button type="button" className="notes-trier" onClick={trier} title="Remettre les blocs dans l'ordre des dates">Trier par date</button>
              )}
              {erreur && <span className="brail-notes-t erreur">Non enregistré — réessayez</span>}
              <span style={{ flex: 1 }} />
              <button type="button" className="savebar-go" onClick={() => { void enregistrer(); setGrand(false); }}>Fermer</button>
            </>
          }>
          <textarea
            ref={zoneGrande}
            className="notes-fen-zone"
            value={notes}
            onChange={(e) => changer(saisieDatee(e))}
            onBlur={() => void enregistrer()}
            placeholder={"Mémos internes : contacts, historique, références comparables…"}
          />
          <p className="mhint">Chaque frappe s&apos;enregistre, comme dans la colonne de droite.</p>
        </Modale>
      )}
      {(
        <div className="brail-notes">
          <textarea
            ref={zone}
            value={notes}
            rows={14}
            onChange={(e) => changer(saisieDatee(e))}
            onBlur={() => void enregistrer()}
            placeholder={"Mémos internes : contacts, historique, références comparables…"}
          />
          {(triPossible(notes) || erreur) && (
            <div className="brail-notes-b">
              {triPossible(notes) && (
                <button type="button" className="notes-trier" onClick={trier} title="Remettre les blocs dans l'ordre des dates">Trier par date</button>
              )}
              {erreur && <span className="brail-notes-t erreur">Non enregistré — réessayez</span>}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/* La frappe qui ouvre un nouveau bloc reçoit sa date (notes-datees.ts). On
   écrit directement dans le champ, curseur compris, AVANT de passer la valeur
   à React : le champ contrôlé la retrouve égale à son état et laisse le
   curseur où on l'a mis, juste après l'en-tête. */
function saisieDatee(e: React.ChangeEvent<HTMLTextAreaElement>): string {
  const el = e.target;
  const tape = (e.nativeEvent as InputEvent).inputType === "insertText" ? (e.nativeEvent as InputEvent).data : null;
  const r = daterNouveauBloc(el.value, el.selectionStart, tape, enTeteNote(initialesAgentCourant()));
  if (!r) return el.value;
  el.value = r.valeur;
  el.setSelectionRange(r.curseur, r.curseur);
  return r.valeur;
}

function NotesSection({ b }: { b: BienData }) {
  const [notes, setNotes] = useState(String(b.im.notes ?? ""));
  const [pending, start] = useTransition();
  const dirty = notes !== String(b.im.notes ?? "");
  return (
    <>
      <SectTitle icon={I.note} title="Notes" />
      <div style={{ fontSize: 12, color: "var(--gray-lt)", marginBottom: 8 }}>
        Mémos internes : contacts, historique, références comparables (vente, date, surface, €/m², adresse)…
      </div>
      <textarea
        className="min"
        rows={16}
        value={notes}
        onChange={(e) => setNotes(saisieDatee(e))}
        placeholder={"ex.\nVente\n880 000 €\n24/06/2019\n253 m²\nsoit 3 478 €/m²\n7 Avenue DE PARIS 94800 VILLEJUIF"}
        style={{ fontFamily: "var(--font-body)", lineHeight: 1.55 }}
      />
      <div style={{ display: "flex", marginTop: 10, alignItems: "center" }}>
        {triPossible(notes) && (
          <button type="button" className="notes-trier" onClick={() => setNotes(trierBlocsNote(notes))}
            title="Remettre les blocs dans l'ordre des dates">Trier par date</button>
        )}
        <span style={{ flex: 1 }} />
        {/* Retour #655 : le bouton n'apparaît qu'avec une modification. */}
        {(dirty || pending) && (
          <button
            className="kgo"
            type="button"
            disabled={pending}
            style={pending ? { opacity: 0.5 } : undefined}
            onClick={() => start(() => updateBien(String(b.im._id), { notes }))}
          >
            <span className="ch">›</span> Enregistrer
          </button>
        )}
      </div>
    </>
  );
}

/* ============ Retour #327 · le menu Acheteurs et ses cinq écrans ============
   MAV : « si tu regardes bien, là, dans le menu Acheteurs on a de nombreux
   sous-menus. Je te mets les captures correspondantes et tu reproduis trait
   pour trait. »

   Le BO range sous « Acheteurs » cinq entrées qui sont les cinq étapes d'une
   commercialisation : on cherche les acquéreurs, on lance la campagne, on suit
   les propositions, on programme les visites, on reçoit les offres. Chaque
   entrée ouvre un écran bâti pareil — un titre encadré au centre, ses
   compteurs, un bouton d'action dessous, puis les cartes.

   Notre version repliait tout cela en deux onglets maison. Le pli n'était pas
   qu'esthétique : « Propositions, visites et offres » mettait sur une même
   page trois listes qui ne se lisent pas au même moment de la vie du bien. */

const TITRE_ACHETEURS: Record<string, { titre: string; icon: React.ReactNode }> = {
  acheteurs: { titre: "Acheteurs", icon: I.users },
  commercialisations: { titre: "Commercialisations", icon: I.antenne },
  propositions: { titre: "Propositions", icon: I.avion },
  visites: { titre: "Visites", icon: I.voiture },
  offres: { titre: "Offres", icon: I.marteau },
};

/** L'en-tête encadré du BO : picto, titre, et ses compteurs juste dessous. */
function TitreAcheteurs({ cle, badges }: { cle: string; badges?: React.ReactNode }) {
  const t = TITRE_ACHETEURS[cle];
  return (
    <div className="acx-titre">
      <span className="acx-titre-h">
        <svg viewBox="0 0 24 24">{t.icon}</svg>
        {t.titre}
      </span>
      {badges && <span className="acx-titre-b">{badges}</span>}
    </div>
  );
}

/** Les cinq entrées du rail, avec leurs mentions et leurs « + ». */
function SousMenuAcheteurs({
  b, sect, setSect,
}: {
  b: BienData;
  sect: SectionKey;
  setSect: (s: SectionKey) => void;
}) {
  const [ajout, setAjout] = useState<"proposition" | "visite" | "offre" | null>(null);
  const bien = { id: String(b.im._id), libelle: b.adresse || b.ville || "Immeuble" };
  const confirmees = b.visites.filter((v) => String(v.Statut ?? "") === "Confirmée").length;
  const aTraiter = b.offres.filter((o) => ["En cours", "Contre offre"].includes(String(o.Statut ?? ""))).length;

  const ligne = (
    cle: SectionKey, label: string, icon: React.ReactNode,
    mention: React.ReactNode, plus: (() => void) | undefined, n: number | null,
  ) => (
    <button type="button" className={`srow2 sub acx-sub${sect === cle || (cle === "commercialisations" && sect === "acheteurs") ? " on" : ""}`}
      onClick={() => setSect(cle)}>
      <span className="sic2"><svg viewBox="0 0 24 24">{icon}</svg></span>
      {label}
      <span className="right">
        {mention}
        {plus && (
          <span className="acx-plus" role="button" tabIndex={0}
            title={`Ajouter : ${label.toLowerCase()}`}
            onClick={(e) => { e.stopPropagation(); plus(); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); plus(); } }}>+</span>
        )}
        {n !== null && <span className="ncount">{n}</span>}
      </span>
    </button>
  );

  return (
    <>
      {/* Retour #596 : une seule entrée, « Commercialisations », qui reprend
         tout ce que montrait « Acheteurs ». Les campagnes vivent dans le vivier
         acquéreurs, chargé à la demande : pas de compteur plutôt qu'un zéro
         qui mentirait. */}
      {ligne("commercialisations", "Commercialisations", I.megaphone, null, undefined, null)}
      {ligne("propositions", "Propositions", I.avion, <PastilleReponsesBien immeubleId={String(b.im._id)} />,
        () => setAjout("proposition"), b.propositions.total)}
      {ligne("visites", "Visites", I.voiture,
        confirmees > 0 ? <span className="acx-mention">{confirmees} confirmée{confirmees > 1 ? "s" : ""}</span> : null,
        () => setAjout("visite"), b.visites.length)}
      {ligne("offres", "Offres", I.marteau,
        aTraiter > 0 ? <span className="acx-mention rouge">{aTraiter} à traiter</span> : null,
        () => setAjout("offre"), b.offres.length)}

      {ajout === "proposition" && <ModaleProposition bien={bien} onFermer={() => setAjout(null)} />}
      {ajout === "visite" && <ModaleVisite bien={bien} onFermer={() => setAjout(null)} />}
      {ajout === "offre" && <ModaleOffre bien={bien} onFermer={() => setAjout(null)} />}
    </>
  );
}

/**
 * Le vivier acquéreurs, chargé à l'ouverture de l'écran.
 *
 * 1 900 recherches et leurs contacts : hors de question de les charger avec
 * chaque fiche. Deux des cinq écrans en ont besoin, ils partagent donc ce
 * crochet — et l'état ne se pose que dans les rappels de la promesse, jamais
 * pendant l'effet lui-même.
 */
function useVivier(immeubleId: string) {
  const [ach, setAch] = useState<AcheteursData | null>(null);
  const [erreur, setErreur] = useState(false);
  useEffect(() => {
    let vivant = true;
    chargerAcheteurs(immeubleId)
      .then((d) => { if (vivant) setAch(d); })
      .catch(() => { if (vivant) setErreur(true); });
    return () => { vivant = false; };
  }, [immeubleId]);
  return { ach, erreur, chargement: !ach && !erreur };
}

/** Écran 1 — le matching et son historique. */
function AcheteursSection({ b }: { b: BienData }) {
  /* Retour #420 : l'historique arrive tout de suite (deux requêtes courtes) ;
     le vivier — 1 900 recherches et leurs contacts — se charge derrière, sans
     message, et ne sert qu'à lancer ou rouvrir un matching. */
  const immeubleId = String(b.im._id);
  const { ach, erreur } = useVivier(immeubleId);
  const [hist, setHist] = useState<HistoriqueAcheteurs | null>(null);
  useEffect(() => {
    let vivant = true;
    chargerHistoriqueAcheteurs(immeubleId)
      .then((h) => { if (vivant) setHist(h); })
      .catch(() => { if (vivant) setHist({ matchs: [], commercialisations: [] }); });
    return () => { vivant = false; };
  }, [immeubleId]);
  return (
    <>
      <TitreAcheteurs cle="commercialisations" />
      {erreur && <div className="fempty">Le vivier acquéreurs n&apos;a pas pu être chargé.</div>}
      {hist && <Acheteurs b={b} d={ach} hist={hist} />}
    </>
  );
}

/** Écran 3 — les propositions du bien. */
function EcranPropositions({ b }: { b: BienData }) {
  const [ajout, setAjout] = useState(false);
  const [salve, setSalve] = useState(false);
  /* « Relancer les acquéreurs de ce bien », depuis la carte du tableau de bord
     ou la fenêtre « Relancer » (04/12) : la fiche s'ouvre sur cette fenêtre-ci. */
  useEffect(() => {
    const u = new URL(window.location.href);
    if (u.searchParams.get("relancer") !== "1") return;
    setSalve(true);
    u.searchParams.delete("relancer");
    window.history.replaceState(null, "", u.toString());
  }, []);
  const bien = { id: String(b.im._id), libelle: b.adresse || b.ville || "Immeuble" };
  /* Retour #373 : l'écran est l'objet partagé de components/propositions.tsx —
     toutes les propositions, en cours / terminées, recherche, tri par classe,
     pages ; la même carte que la fiche contact. */
  return (
    <>
      <EcranPropositionsBien
        immeubleId={bien.id}
        libelle={[b.ville, b.adresse].filter(Boolean).join(" — ") || "Immeuble"}
        prix={b.prix}
        resume={resumeDepuisDoc(b.im, { dossier: b.dossiers[0] })}
        court={objetDepuisDoc(b.im, b.dossiers[0])}
        lien={typeof b.dossiers[0]?.lien_partage === "string" ? (b.dossiers[0].lien_partage as string) : undefined}
        lienExpireLe={typeof b.dossiers[0]?.lien_expire_le === "string" ? (b.dossiers[0].lien_expire_le as string) : undefined}
        dossierId={b.dossiers[0] ? String(b.dossiers[0]._id) : undefined}
        dossierVersion={Number(b.dossiers[0]?.version) || undefined}
        pdf={urlPdfDossier(b.dossiers[0])}
        pdfNom={b.dossiers[0] ? nomPdfDossier(String(b.im.adresse_ville ?? ""), b.dossiers[0].version) : undefined}
        agent={{ id: String(b.im.AGENT ?? "") || undefined, nom: b.agentNom, tel: b.agentTel }}
        titre={(badges) => <TitreAcheteurs cle="propositions" badges={badges} />}
        actions={(
          <div className="acx-add-zone" style={{ gap: 8 }}>
            {/* Retour #650 : gris-bleu comme les boutons Relancer, et jaune pour la relance de tous. */}
            <button className="acx-add ardoise" type="button" onClick={() => setAjout(true)}>
              + Créer une nouvelle proposition
            </button>
            {/* « Tu feras attention qu'on puisse faire régulièrement les relances
                avec le bouton adapté » : ici, c'est le geste par IMMEUBLE — on
                rouvre une affaire et on relance tous ceux qui n'ont pas répondu,
                d'un coup. La relance hebdomadaire par client, elle, a son écran. */}
            <button className="acx-add jaune" type="button" onClick={() => setSalve(true)}>
              ↻ Relancer tous ceux en attente
            </button>
          </div>
        )}
      />
      {ajout && <ModaleProposition bien={bien} onFermer={() => setAjout(false)} />}
      {salve && <ModaleRelanceImmeuble b={b} onFermer={() => setSalve(false)} />}
    </>
  );
}

/**
 * Relancer d'un coup tous ceux qui n'ont pas répondu sur CET immeuble.
 *
 * La fenêtre commence par afficher la liste : le nombre est presque toujours
 * une surprise, et un envoi groupé qu'on n'a pas relu est un envoi qu'on
 * regrette. On peut retirer quelqu'un du lot avant de partir, et le message
 * reste modifiable — même règle que l'écran Relances.
 */
function ModaleRelanceImmeuble({ b, onFermer }: { b: BienData; onFermer: () => void }) {
  const [pending, start] = useTransition();
  const [liste, setListe] = useState<Awaited<ReturnType<typeof propositionsARelancer>> | null>(null);
  const [retires, setRetires] = useState<Set<string>>(new Set());
  const [rapport, setRapport] = useState<string | null>(null);
  /* MAV, 29/09 : « un bouton pour exclure ceux qui ont été relancés il y a
     moins de 24 h, comme ça je peux enlever les e-mails qui sont partis ».
     Ils sont exclus d'office et comptés à l'écran ; un bouton les réintègre —
     pour envoyer le SMS à ceux qui n'ont eu que l'e-mail, par exemple. */
  const [inclureRecents, setInclureRecents] = useState(false);
  const [maintenant] = useState(() => Date.now());
  const immeubleId = String(b.im._id);
  const libelle = [b.ville, b.adresse].filter(Boolean).join(" — ") || "Immeuble";
  const agentId = String(b.im.AGENT ?? "") || undefined;
  const agent = { nom: b.agentNom, tel: b.agentTel };
  /* La salve se conduit toute seule — paquets, plafond horaire, progression —
     et le dit à l'écran (MAV, 29/09). */
  const { salve, lancer, arreter } = useSalveRelances();
  /* La fiche du bien laisse soixante secondes à ses actions : les tours de
     l'automate y sont longs, la salve avance vite tant qu'on y reste. */
  useBudgetSalveLong();
  const envoiEnCours = !!salve?.enCours;
  /* Cette fenêtre montre la salve qu'elle a lancée (ou celle qui tourne). */
  const progres = salve;
  const [voie, setVoie] = useState<{ voie: "masse" | "boite"; expediteur: string; alerte?: string } | null>(null);

  useEffect(() => {
    let vivant = true;
    propositionsARelancer(immeubleId, 0)
      .then((l) => { if (vivant) setListe(l); })
      .catch(() => { if (vivant) setListe([]); });
    return () => { vivant = false; };
  }, [immeubleId]);

  const recent = (p: { jours?: number }) => p.jours !== undefined && p.jours < JOURS_ENTRE_RELANCES;
  const recents = (liste ?? []).filter(recent);
  const visibles = (liste ?? []).filter((p) => inclureRecents || !recent(p));
  const retenus = visibles.filter((p) => !retires.has(p.id));
  const heuresDepuis = (iso?: string) => iso ? Math.max(0, Math.round((maintenant - new Date(iso).getTime()) / 3_600_000)) : undefined;
  /* Le lien transfer.it du dernier dossier, ou celui qu'on vient de poser ici
     même : sans lien valable, on le demande et rien ne part (MAV, 28/09). */
  const [lienLocal, setLienLocal] = useState<{ url: string; expireLe?: string } | null>(null);
  const etatLienDossier = lienLocal ? etatLien(lienLocal.url, lienLocal.expireLe) : lienDuDossier(b.dossiers[0]);
  const lienManque = !etatLienDossier || etatLienDossier.aRemplacer;

  /* MAV, 29/09 : « lorsque je clique sur Relancer tous ceux en attente, que ça
     me propose de modifier le texte des relances par e-mail et SMS, et même
     l'objet, et d'exclure certaines personnes au besoin ». Le message est le
     même pour tout le monde — un seul dossier, pas de prénom dans le modèle —
     donc une seule rédaction, relue une fois, qui part à chacun. */
  const dossier = b.dossiers[0];
  const immeubleRelance = {
    propositionId: "", immeubleId, libelle, prix: b.prix, resume: resumeDepuisDoc(b.im, { dossier }), court: objetDepuisDoc(b.im, dossier), autresIds: [],
    lien: etatLienDossier?.url, lienPerime: etatLienDossier?.aRemplacer, lienExpireLe: etatLienDossier?.expireLe,
    dossierId: dossier ? String(dossier._id) : undefined,
    dossierVersion: Number(dossier?.version) || undefined,
    pdf: urlPdfDossier(dossier),
    pdfNom: dossier ? nomPdfDossier(String(b.im.adresse_ville ?? ""), dossier.version) : undefined,
  };
  const modele = { contactId: "", nom: "", email: "", joursMax: 0, immeubles: [immeubleRelance] };
  const [objetTexte, setObjetTexte] = useState<string | null>(null);
  const [corpsTexte, setCorpsTexte] = useState<string | null>(null);
  const [smsTexte, setSmsTexte] = useState<string | null>(null);
  const objet = objetTexte ?? objetRelance(modele);
  const corps = corpsTexte ?? messageRelance(modele, agent);
  const [mail, setMail] = useState(true);
  const [sms, setSms] = useState(false);
  /* MAV, 08/12 : des pièces jointes dans tous les e-mails. */
  const [ajouts, setAjouts] = useState<PieceDeposee[]>([]);
  const [possible, setPossible] = useState<boolean | null>(null);
  const [apercuSms, setApercuSms] = useState<{ texte: string; configure: boolean } | null>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let vivant = true;
    relanceEnvoiPossible(agentId)
      .then((p) => { if (vivant) setPossible(p); })
      .catch(() => { if (vivant) setPossible(false); });
    voieRelancesGroupees(agentId)
      .then((v) => { if (vivant) setVoie(v); })
      .catch(() => undefined);
    apercuRelanceSms(immeubleId)
      .then((a) => { if (vivant) setApercuSms(a); })
      .catch(() => undefined);
    return () => { vivant = false; };
  }, [agentId, immeubleId, refresh]);
  const smsCorps = smsTexte ?? apercuSms?.texte ?? "";

  /* Canal par canal : l'e-mail ne repart pas à qui l'a eu depuis moins de
     24 h, le SMS non plus. On peut donc inclure les relancés du matin et
     n'envoyer que ce qui leur manque (MAV, 29/09 : « comment je fais pour
     les SMS ? »). */
  const recentDepuis = (iso?: string) => !!iso && maintenant - new Date(iso).getTime() < JOURS_ENTRE_RELANCES * 86_400_000;
  const avecMail = retenus.filter((p) => p.email && !recentDepuis(p.mailLe));
  const avecTel = retenus.filter((p) => p.tel && !recentDepuis(p.smsLe));
  const dejaMail = retenus.filter((p) => p.email && recentDepuis(p.mailLe)).length;
  const dejaSms = retenus.filter((p) => p.tel && recentDepuis(p.smsLe)).length;
  const nbMails = mail ? avecMail.length : 0;
  const nbSms = sms ? avecTel.length : 0;
  const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
  const libelleEnvoi = [mail && nbMails ? pluriel(nbMails, "e-mail") : "", sms && nbSms ? pluriel(nbSms, "SMS").replace(/SMSs$/, "SMS") : ""].filter(Boolean).join(" + ");
  const rienAEnvoyer = (!mail && !sms) || (mail && !sms && nbMails === 0) || (sms && !mail && nbSms === 0) || (mail && sms && nbMails === 0 && nbSms === 0);

  const recharger = async () => setListe(await propositionsARelancer(immeubleId, 0));

  return (
    <Modale
      titre="Relancer les propositions en attente" onFermer={onFermer} largeur={640}
      pied={
        <>
          <button className="fadd" type="button" onClick={onFermer}>Fermer</button>
          <span className="sp" style={{ flex: 1 }} />
          {retenus.length > 0 && (
            <>
              <button className="fadd" type="button" disabled={pending || envoiEnCours}
                title="Marquer relancées sans rien envoyer — quand l'envoi s'est fait ailleurs"
                onClick={() => start(async () => {
                  await marquerRelances(retenus.map((p) => p.id));
                  setRapport(`${retenus.length} proposition${retenus.length > 1 ? "s" : ""} marquée${retenus.length > 1 ? "s" : ""} relancée${retenus.length > 1 ? "s" : ""}.`);
                  await recharger();
                })}>
                {pending ? <><i className="asst-spin" aria-hidden /> Un instant…</> : "Marquer relancées"}
              </button>
              <button className="kgo" type="button"
                disabled={pending || envoiEnCours || lienManque || rienAEnvoyer || (mail && voie?.voie !== "masse" && possible === false) || (sms && apercuSms?.configure === false)}
                title={lienManque ? "Indiquez d'abord le lien transfer.it du dossier" : envoiEnCours ? "Une relance est déjà en cours" : undefined}
                onClick={() => {
                  setRapport(null);
                  start(async () => {
                    const r = await lancer({
                      titre: `Relance ${b.ville || libelle}`,
                      agent: { id: agentId, nom: b.agentNom }, immeubleId,
                      mails: mail ? avecMail.map((p) => ({
                        contactId: p.contactId ?? p.id, email: p.email ?? "", objet, corps,
                        propositionIds: [p.id], immeubleIds: [immeubleId], ajouts: ajouts.length ? ajouts : undefined,
                      })) : [],
                      sms: sms ? avecTel.map((p) => ({ contactId: p.contactId, tel: p.tel, immeubleId, libelle: p.nom, propositionIds: [p.id], texte: smsCorps })) : [],
                      apres: recharger,
                    });
                    if (!r.ok) setRapport(r.message ?? "La relance n'a pas pu être lancée.");
                  });
                }}>
                {envoiEnCours || pending
                  ? <><i className="asst-spin" aria-hidden /> Envoi en cours…</>
                  : <><span className="ch">›</span> Envoyer {libelleEnvoi || "la relance"}</>}
              </button>
            </>
          )}
        </>
      }
    >
      {progres && <ProgresSalveRelances p={progres} onArreter={arreter} />}
      {!liste && <div className="fempty">Lecture des propositions…</div>}
      {liste && liste.length === 0 && (
        <div className="fempty">
          {progres?.termine
            ? "Tout le monde a été relancé : il n'y a plus personne en attente sur ce bien."
            : "Personne à relancer sur ce bien : tout le monde a répondu."}
        </div>
      )}
      {liste && recents.length > 0 && (
        <div className="rlz-24h">
          <span>
            <b>{recents.length}</b> relancé{recents.length > 1 ? "s" : ""} il y a moins de 24 h
            {" — "}{inclureRecents ? "inclus dans la liste" : "exclus de la liste"}
          </span>
          <span className="sp" style={{ flex: 1 }} />
          <button type="button" className="fadd" disabled={envoiEnCours} onClick={() => setInclureRecents((v) => !v)}>
            {inclureRecents ? "Les exclure" : "Les inclure quand même"}
          </button>
        </div>
      )}
      {liste && liste.length > 0 && visibles.length === 0 && (
        <div className="fempty">Tout le monde a été relancé il y a moins de 24 h. Rien à envoyer, sauf à les inclure quand même.</div>
      )}
      {visibles.length > 0 && lienManque && (
        <div className="rlz-lien-bloc">
          <b>Le lien transfer.it est obligatoire</b> — {etatLienDossier?.perime
            ? `celui du dossier a expiré${etatLienDossier.expireLe ? ` le ${dateLien(etatLienDossier.expireLe)}` : ""}`
            : etatLienDossier ? "celui du dossier est sous la réserve de cinq jours" : "le dossier n'en a pas"}. Indiquez-le : il sera
          enregistré sur le dossier, et chaque relance le citera.
          {dossier ? (
            <LienDossier immeubleId={immeubleId} dossier={dossier} ouvert compact
              onEnregistre={(l) => { setLienLocal(l); setCorpsTexte(null); setSmsTexte(null); setRefresh((n) => n + 1); }} />
          ) : (
            <div className="dif-simu">Aucun dossier sur ce bien : créez-le d&apos;abord (section Dossiers).</div>
          )}
        </div>
      )}
      {visibles.length > 0 && (
        <>
          <div className="asst-note">
            <b>{retenus.length}</b> personne{retenus.length > 1 ? "s" : ""} sans réponse
            sur <b>{libelle}</b>{avecTel.length ? <>, dont <b>{avecTel.length}</b> avec un portable</> : null}.
            Retirez celles que vous ne voulez pas relancer ; les messages partent un à un et ne sont
            marqués relancés que s&apos;ils partent vraiment.
          </div>
          <span className="mlab">Destinataires</span>
          <div className="rlz-lignes" style={{ padding: 0, maxHeight: 220, overflowY: "auto", marginBottom: 12 }}>
            {visibles.map((p) => {
              const off = retires.has(p.id);
              const h = recent(p) ? heuresDepuis(p.depuis) : undefined;
              return (
                <div key={p.id} className={`rlz-l${off ? " off" : ""}`}>
                  <span>{p.nom}</span>
                  <span className="rlz-prix">{p.email}</span>
                  <span className="rlz-j">
                    {recentDepuis(p.mailLe) ? "e-mail ✓" : "e-mail"}{p.tel ? ` + ${recentDepuis(p.smsLe) ? "SMS ✓" : "SMS"}` : ""}
                  </span>
                  <span className={`rlz-j${h !== undefined ? " rlz-recent" : ""}`}>
                    {h !== undefined ? `relancé il y a ${h} h` : p.jours === undefined ? "date inconnue" : `${p.jours} j`}
                  </span>
                  <span className="sp" style={{ flex: 1 }} />
                  <button type="button" className="rlz-x" onClick={() => setRetires((s) => {
                    const n = new Set(s);
                    if (n.has(p.id)) n.delete(p.id); else n.add(p.id);
                    return n;
                  })}>{off ? "remettre" : "retirer"}</button>
                </div>
              );
            })}
          </div>
          <RedactionRelance
            pieces={[immeubleRelance]} ajouts={ajouts} onAjouts={setAjouts}
            mail={mail} onMail={() => setMail((v) => !v)} mailDispo={avecMail.length > 0}
            mailLibelle={(avecMail.length ? ` à ${pluriel(avecMail.length, "personne")}` : " — personne à qui l'envoyer") + (dejaMail ? ` (${dejaMail} l'${dejaMail > 1 ? "ont" : "a"} déjà eu depuis moins de 24 h, pas de doublon)` : "")}
            objet={objet} onObjet={setObjetTexte}
            corps={corps} onCorps={setCorpsTexte}
            note={<>
              {voie?.voie === "masse" ? (
                <>Le même message part à chaque destinataire par le relais SendGrid, sous votre adresse
                  agence{voie.expediteur ? <> (<b>{voie.expediteur}</b>)</> : null}, réponse vers vous, avec le PDF du
                  dernier dossier en pièce jointe. Quelques minutes pour tout le monde ; vous pouvez fermer cette
                  fenêtre pendant l&apos;envoi, la pastille en bas de l&apos;écran le suit.
                  {voie.alerte && <span className="sv-alerte">{voie.alerte}</span>}</>
              ) : (
                <>Le même message part de la boîte de {b.agentNom ?? "l'agent"} à chaque destinataire,
                  avec le PDF du dernier dossier en pièce jointe. Au-delà de {PLAFOND_RELANCES}&nbsp;e-mails dans
                  l&apos;heure, l&apos;envoi fait une pause et repart tout seul : gardez l&apos;application ouverte.
                  {possible === false && " Aucune boîte d'envoi n'est branchée : les e-mails ne peuvent pas partir d'ici."}</>
              )}
            </>}
            sms={sms} onSms={() => setSms((v) => !v)} smsDispo={avecTel.length > 0} smsConfigure={apercuSms?.configure}
            smsLibelle={(avecTel.length ? ` à ${pluriel(avecTel.length, "personne")} avec un portable` : " — personne à qui l'envoyer") + (dejaSms ? ` (${dejaSms} l'${dejaSms > 1 ? "ont" : "a"} déjà eu depuis moins de 24 h)` : "")}
            smsCorps={apercuSms ? smsCorps : null} onSmsCorps={setSmsTexte}
          />
        </>
      )}
      {rapport && <div className="rlz-rapport" style={{ marginTop: 12 }}>{rapport}</div>}
    </Modale>
  );
}

/** Écran 4 — les visites. */
function EcranVisites({ b }: { b: BienData }) {
  const confirmees = b.visites.filter((v) => String(v.Statut ?? "") === "Confirmée").length;
  return (
    <>
      <TitreAcheteurs cle="visites" badges={
        confirmees > 0 ? <Pastille ton="vert">{confirmees} confirmée{confirmees > 1 ? "s" : ""}</Pastille> : undefined
      } />
      <div className="acx-add-zone"><AddVisiteButton b={b} /></div>
      {b.visites.map((v) => (
        <Row key={v._id as string}>
          <div className="grow">
            <div className="t">Visite du {dmy(v.date)}{v.visiteur_nom ? ` — ${String(v.visiteur_nom)}` : ""}</div>
            <div className="s">{String(v.rex_fi ?? v.commentaire_interne ?? "")}</div>
          </div>
          <VisiteActions b={b} v={v} />
          <PastilleStatut statut={String(v.Statut ?? "")} plein />
        </Row>
      ))}
      {b.visites.length === 0 && <div className="fempty">Aucune visite.</div>}
    </>
  );
}

/** Écran 5 — les offres. */
function EcranOffres({ b }: { b: BienData }) {
  const aTraiter = b.offres.filter((o) => ["En cours", "Contre offre"].includes(String(o.Statut ?? ""))).length;
  return (
    <>
      <TitreAcheteurs cle="offres" badges={
        aTraiter > 0 ? <Pastille ton="rouge">{aTraiter} à traiter</Pastille> : undefined
      } />
      <div className="acx-add-zone"><AddOffreButton b={b} /></div>
      {b.offres.map((o) => (
        <Row key={o._id as string}>
          <div className="grow">
            <div className="t">Offre du {dmy(o.date)}{o._acheteur
              ? <> — <VignetteContact v={o._acheteur as VignetteData} /></>
              : o.acheteur_nom ? ` — ${String(o.acheteur_nom)}` : ""}</div>
            <div className="s">{euros(o.prix_nv)} + {keur(o.honos_ttc)} honos = {euros(o.prix_hai)} HAI{o.motif_refus ? ` · refusée : ${String(o.motif_refus)}` : ""}</div>
          </div>
          <OffreActions b={b} o={o} />
          <PastilleStatut statut={String(o.Statut ?? "")} plein />
        </Row>
      ))}
      {b.offres.length === 0 && <div className="fempty">Aucune offre.</div>}
    </>
  );
}

/** Relance, refus motivé et réactivation d'une proposition. */
/* Les motifs de refus réellement utilisés dans le back-office, relevés sur les
   propositions existantes. Ils couvrent l'écrasante majorité des cas ; « Autre »
   ouvre la saisie libre pour le reste. Un menu vaut mieux qu'un champ vide :
   il rend les motifs comparables d'une affaire à l'autre. */
const MOTIFS_REFUS = [
  "Pas intéressé",
  "N'est plus en recherche",
  "Budget insuffisant",
  "Secteur qui ne correspond pas",
  "Rendement insuffisant",
  "Doublon — dossier déjà envoyé",
  "Mise à jour du dossier — nouvel envoi",
  "Ancienne commercialisation",
  "Autre — à préciser",
];

/* Les retours qu'on note le plus souvent, dans les mots de MAV : « étudie le
   dossier », « souhaite plus d'éléments », « va visiter le 12 ». Ce sont des
   AMORCES, pas un menu fermé — on clique et on complète. Un champ vide devant
   quelqu'un qui vient de raccrocher, c'est un retour qui ne s'écrit jamais. */
const RETOURS_RAPIDES = [
  "Étudie le dossier",
  "Souhaite plus d'éléments",
  "Va visiter le ",
  "Rappelle la semaine prochaine",
  "En attente de son financement",
  "Prix trop élevé pour lui",
];

/**
 * La fenêtre de retour : ce que l'acquéreur a répondu.
 *
 * Noter un retour REMET LA PENDULE À ZÉRO côté relance — on ne rappelle pas
 * quelqu'un qui vient de répondre. C'est la raison d'être de cette fenêtre :
 * sans elle, « il étudie le dossier » se fait relancer le lundi suivant.
 */
function ModaleRetour({ initial, onFermer, onNoter, pending }: {
  initial?: string;
  onFermer: () => void;
  onNoter: (texte: string) => void;
  pending: boolean;
}) {
  const [texte, setTexte] = useState(initial ?? "");
  const zone = useRef<HTMLTextAreaElement>(null);
  /* Après un clic sur une amorce, le curseur va à la FIN : « Va visiter le »
     appelle une date, et un curseur resté au début la ferait taper devant. */
  const poser = (r: string) => {
    setTexte(r);
    const t = zone.current;
    if (t) requestAnimationFrame(() => { t.focus(); t.setSelectionRange(r.length, r.length); });
  };
  return (
    <Modale
      titre="Retour de l'acquéreur" onFermer={onFermer} largeur={480}
      pied={
        <>
          <button className="fadd" type="button" onClick={onFermer}>Annuler</button>
          <span className="sp" style={{ flex: 1 }} />
          <button className="kgo" type="button" disabled={pending} onClick={() => onNoter(texte)}>
            <span className="ch">›</span> Enregistrer le retour
          </button>
        </>
      }
    >
      <span className="mlab">Formulations fréquentes</span>
      <div className="prop-chips">
        {RETOURS_RAPIDES.map((r) => (
          <button key={r} type="button" onClick={() => poser(r)}>{r.trim()}</button>
        ))}
      </div>
      <span className="mlab">Ce qu&apos;il a dit</span>
      <textarea className="min" rows={4} value={texte} autoFocus ref={zone}
        onChange={(e) => setTexte(e.target.value)}
        placeholder="Étudie le dossier, va visiter le 12…" />
      <div className="asst-note">
        Le retour se lit sur la ligne de la proposition et <b>repousse la relance</b> :
        on ne rappelle pas quelqu&apos;un qui vient de répondre.
      </div>
    </Modale>
  );
}

/** La fenêtre de refus d'une proposition : un motif choisi, et ses mots. */
function ModaleRefus({ onFermer, onRefuser, pending }: {
  onFermer: () => void;
  /** `corriger` : retour #402 — enregistrer ET ouvrir la recherche à corriger. */
  onRefuser: (motif: string, precisions: string, corriger: boolean) => void;
  pending: boolean;
}) {
  const [motif, setMotif] = useState(MOTIFS_REFUS[0]);
  const [libre, setLibre] = useState("");
  const autre = motif === "Autre — à préciser";
  const valeur = autre ? libre.trim() : motif;
  return (
    <Modale
      titre="Refuser la proposition" onFermer={onFermer} largeur={480}
      pied={
        <>
          <button className="fadd" type="button" onClick={onFermer}>Annuler</button>
          <span className="sp" style={{ flex: 1 }} />
          <button className="fadd" type="button" disabled={pending || (autre && !valeur)}
            title="Enregistre le refus, puis ouvre la recherche de la personne pour la corriger"
            onClick={() => onRefuser(valeur, autre ? "" : libre.trim(), true)}>
            Refuser et corriger la recherche
          </button>
          <button className="kgo" type="button" disabled={pending || (autre && !valeur)}
            onClick={() => onRefuser(valeur, autre ? "" : libre.trim(), false)}>
            <span className="ch">›</span> Marquer refusée
          </button>
        </>
      }
    >
      <span className="mlab">Motif du refus</span>
      <select className="min" value={motif} onChange={(e) => setMotif(e.target.value)}>
        {MOTIFS_REFUS.map((m) => <option key={m}>{m}</option>)}
      </select>
      {/* Le texte libre est toujours disponible, plus seulement sur
          « Autre » : un refus motivé « budget insuffisant » ne dit pas
          « il monte à 900 k€ », qui est pourtant la seule chose utile
          la fois suivante. */}
      <span className="mlab">{autre ? "Préciser" : "Ses mots (facultatif)"}</span>
      <textarea className="min" rows={3} value={libre} onChange={(e) => setLibre(e.target.value)}
        placeholder="Ce que l'acquéreur a répondu" />
      <div className="asst-note">
        Le motif s&apos;affiche sur la ligne de la proposition et reste consultable :
        c&apos;est lui qui évite de renvoyer le même dossier à quelqu&apos;un qui
        l&apos;a déjà refusé.
      </div>
    </Modale>
  );
}

function PropositionActions({ b, p }: { b: BienData; p: Record<string, unknown> }) {
  const [pending, start] = useTransition();
  const [refus, setRefus] = useState(false);
  const [retour, setRetour] = useState(false);
  /* L'enchaînement du refus : la question, puis la recherche si l'on dit oui. */
  const [recherche, setRecherche] = useState<DepartRecherche | null>(null);
  const [creerPour, setCreerPour] = useState<{ id: string; nom: string } | null>(null);
  const immeubleId = String(b.im._id);
  const id = String(p._id);
  const refusee = String(p.Statut ?? "").startsWith("Refus");
  const coupe = p.stop_relances_yn === true;
  /* Depuis quand la proposition attend : c'est ce qui dit s'il faut relancer.
     Le bouton se teinte au-delà de dix jours plutôt que de rester neutre —
     « faire régulièrement les relances » suppose de voir lesquelles le
     méritent sans ouvrir chaque ligne. */
  /* L'instant se fige au montage : lire l'horloge pendant le rendu rend le
     composant impur — un même rendu pourrait donner deux résultats. Même
     traitement que les badges « en cours » de la section Dossiers. */
  const [maintenant] = useState(() => Date.now());
  const depuis = (() => {
    const d = new Date(String(p.date_last_relance ?? p.date_envoi ?? p["Created Date"] ?? ""));
    if (Number.isNaN(+d)) return undefined;
    return Math.floor((maintenant - +d) / 86400000);
  })();
  const aRelancer = depuis !== undefined && depuis >= 10;
  return (
    <span className="mrow" style={{ gap: 4 }}>
      {refusee ? (
        <button className="fadd" type="button" disabled={pending}
          onClick={() => start(() => setPropositionStatut(immeubleId, id, "reactiver"))}>Réactiver</button>
      ) : (
        <>
          <button className={`fadd${aRelancer ? " arelancer" : ""}`} type="button" disabled={pending}
            title={depuis === undefined ? undefined
              : depuis === 0 ? "Envoyée aujourd'hui"
              : `Sans nouvelle depuis ${depuis} jour${depuis > 1 ? "s" : ""}`}
            onClick={() => start(() => setPropositionStatut(immeubleId, id, "relancer"))}>
            Relancer{aRelancer ? ` · ${depuis} j` : ""}
          </button>
          {/* Le retour de l'acquéreur : « étudie le dossier », « va visiter le
              12 ». Il se note en deux clics ou il ne se note jamais — et il
              repousse la relance, ce qui est tout l'intérêt. */}
          <button className="fadd" type="button" disabled={pending}
            title={p.commentaire ? String(p.commentaire) : "Noter ce que l'acquéreur a répondu"}
            onClick={() => setRetour(true)}>Retour{p.commentaire ? " ✓" : ""}</button>
          {/* La coupure des relances est la demande de LA PERSONNE — « ne me
              relancez plus là-dessus » — pas un réglage d'agence. Elle se pose
              et se retire d'un clic, sans passer par un refus. */}
          <button className={`fadd${coupe ? " arelancer" : ""}`} type="button" disabled={pending}
            title={coupe
              ? "Les relances sont coupées sur cette proposition — cliquer pour les rétablir"
              : "Ne plus faire remonter cette proposition dans les relances"}
            onClick={() => start(() => couperRelances(id, !coupe, immeubleId))}>
            {coupe ? "Relances coupées" : "Couper"}
          </button>
          {/* Le motif de refus se choisit dans une fenêtre, plus dans un
              `prompt()` du navigateur : c'est la même famille que les alertes
              retirées au #333, et un champ libre ne rend aucun motif
              comparable d'une affaire à l'autre. */}
          <button className="fadd" type="button" disabled={pending} style={{ color: "var(--red)", borderColor: "#e6b3b3" }}
            onClick={() => setRefus(true)}>Refuser</button>
        </>
      )}
      {retour && (
        <ModaleRetour
          pending={pending}
          initial={p.commentaire ? String(p.commentaire) : undefined}
          onFermer={() => setRetour(false)}
          onNoter={(texte) => {
            setRetour(false);
            start(() => noterRetour(id, texte, immeubleId));
          }}
        />
      )}
      {refus && (
        <ModaleRefus
          pending={pending}
          onFermer={() => setRefus(false)}
          onRefuser={(motif, precisions, corriger) => {
            setRefus(false);
            start(async () => {
              await setPropositionStatut(immeubleId, id, "refuser", motif || undefined, precisions);
              if (!corriger) return;
              const d = await departRechercheDeProposition(id);
              if (d?.recherche) setRecherche(d.recherche);
              else if (d?.contact) setCreerPour({ id: d.contact.id, nom: d.contact.nom });
            });
          }}
        />
      )}
      {(recherche || creerPour) && (
        <ModaleRechercheEdition
          depart={recherche ?? undefined}
          contactImpose={creerPour ?? undefined}
          onFermer={() => { setRecherche(null); setCreerPour(null); }}
          onEnregistre={() => { setRecherche(null); setCreerPour(null); }}
        />
      )}
    </span>
  );
}

function Pipeline({ b }: { b: BienData }) {
  return (
    <>
      <div className="fh2">Dernières propositions</div>
      {b.propositions.rows.map((p) => (
        <Row key={p._id as string}>
          <div className="grow">
            <div className="t">{String(p.mail_adresse ?? "Proposition")}</div>
            <div className="s">Envoyée le {dmy(p.date_envoi)} · {String(p.Source_proposition ?? "")}{p.motif_refus ? ` · refus : ${String(p.motif_refus)}` : ""}</div>
          </div>
          <PropositionActions b={b} p={p} />
          <PastilleStatut statut={String(p.Statut ?? "")} plein />
        </Row>
      ))}
      {b.propositions.rows.length === 0 && <div className="fempty">Aucune proposition.</div>}
      <div className="fh2" style={{ display: "flex", alignItems: "center", gap: 10 }}>
        Visites <span style={{ flex: 1 }} /> <AddVisiteButton b={b} />
      </div>
      {b.visites.map((v) => (
        <Row key={v._id as string}>
          <div className="grow">
            <div className="t">Visite du {dmy(v.date)}{v.visiteur_nom ? ` — ${String(v.visiteur_nom)}` : ""}</div>
            <div className="s">{String(v.rex_fi ?? v.commentaire_interne ?? "")}</div>
          </div>
          <VisiteActions b={b} v={v} />
          <PastilleStatut statut={String(v.Statut ?? "")} plein />
        </Row>
      ))}
      {b.visites.length === 0 && <div className="fempty">Aucune visite.</div>}
      <div className="fh2" style={{ display: "flex", alignItems: "center", gap: 10 }}>
        Offres <span style={{ flex: 1 }} /> <AddOffreButton b={b} />
      </div>
      {b.offres.map((o) => (
        <Row key={o._id as string}>
          <div className="grow">
            <div className="t">Offre du {dmy(o.date)}{o._acheteur
              ? <> — <VignetteContact v={o._acheteur as VignetteData} /></>
              : o.acheteur_nom ? ` — ${String(o.acheteur_nom)}` : ""}</div>
            <div className="s">{euros(o.prix_nv)} + {keur(o.honos_ttc)} honos = {euros(o.prix_hai)} HAI{o.motif_refus ? ` · refusée : ${String(o.motif_refus)}` : ""}</div>
          </div>
          <OffreActions b={b} o={o} />
          <PastilleStatut statut={String(o.Statut ?? "")} plein />
        </Row>
      ))}
      {b.offres.length === 0 && <div className="fempty">Aucune offre.</div>}
    </>
  );
}

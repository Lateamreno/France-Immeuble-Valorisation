"use client";

/* Fiche contact — reprise du BO (retour #119).
 *
 * Trois zones, dans cet ordre : un en-tête collé qui répond à « qui est-ce et
 * comment je le joins », une barre d'onglets chiffrée collée sous lui, puis le
 * contenu. Les onglets autres qu'Informations reprennent la carte de l'écran
 * correspondant : une recherche vue depuis la fiche est la même carte que sur
 * l'écran Recherches. */

import { phraseReprise, useBrouillonEcran } from "@/components/brouillon";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copier } from "@/components/copier";
import { useSession } from "@/components/session";
import { Modale, useQuestion } from "@/components/modale";
import { SocietePicker } from "@/components/societe-picker";
import { creerOuCompleterSociete, detacherAssocie, rattacherAssocie } from "@/lib/bo/societes-actions";
import { FONCTIONS_ASSOCIE, cleSociete as cleEntite, sousTitreSociete, type SocieteNommee } from "@/lib/societes";
import { Pastille, PastilleStatut } from "@/components/pastille";
import { PuceImmeuble } from "@/components/puce-immeuble";
import { Champ } from "@/components/champ";
import { Avatar } from "@/components/avatar";
import type { ContactData, FilMail, RechercheCard } from "@/lib/bubble/server";
import { dmy, jourIso, S } from "@/lib/format";
import { EchangesContact } from "@/components/mails";
import { CarteRecherche, ModaleRecherche } from "@/components/carte-recherche";
import { ModaleRechercheEdition } from "@/components/recherche-modale";
import { PanneauAProposer } from "@/components/a-proposer";
import { ModaleOffre, ModaleProposition, ModaleVisite } from "@/components/actions-rapides";
import type { VignetteData } from "@/components/vignette-contact";
import {
  BoutonScinde, CarteProposition, ModaleRelance, STATUTS_CLOS_PROP, VUES_PROPOSITIONS, VuesPropositions,
  categorieProposition, messageVidePropositions, type ModeRelance, type VuePropositions,
} from "@/components/propositions";
import { archiverContact, basculerParticulier, retablirContact, retirerPieceContact, updateContact } from "@/lib/bo/actions";
import { MOTIFS_SUPPRESSION_CONTACT, annonceSuppression } from "@/lib/bo/contact-suppression";
import { envoyerRelances } from "@/lib/bo/relances-actions";
import { relancerParSms } from "@/lib/bo/propositions-actions";
import { etatLien } from "@/lib/bo/lien-dossier";
import {
  JOURS_RELANCE, joursDepuis, lienManquant, messageRelance, objetRelance, type ClientRelance, type ImmeubleRelance,
} from "@/lib/bo/relances";
import {
  CIVILITES, NOTES_CONTACT, PROFILS_CONTACT, rangNote,
  SOURCES_CONTACT as SOURCES,
} from "@/lib/referentiels";

import { CompteSite } from "@/components/compte-site";
import { useDepartUrl, useMemoireUrl } from "@/lib/etat-url";

/* Les onglets que l'adresse a le droit de rouvrir — dans l'ordre de la barre. */
const ONGLETS: readonly string[] = [
  "infos", "immeubles", "recherches", "mandats", "propositions",
  "questions", "visites", "offres", "suivis", "echanges",
];

/** Une adresse Bubble est un objet `{address, lat, lng}` : la passer à String
 *  affichait « [object Object] » dans la case Adresse. */
const geo = (v: unknown) => {
  if (v && typeof v === "object" && "address" in v) return S((v as { address?: unknown }).address);
  return S(v);
};
/** On réécrit l'objet, pas une chaîne, pour ne pas casser la forme du champ. */
const versGeo = (t: string) => (t.trim() ? { address: t.trim() } : undefined);

/* --- Les sociétés du contact (retours #200 et #228) --- */

/* Une société de la fiche porte aussi, depuis le 21/09, la holding qui la
   représente et son Kbis : ce sont les mandats qui les y déposent, la fiche
   les montre et surtout ne les perd pas quand on la réenregistre. */
type Soc = {
  nom?: string; siren?: string; rcs?: string; capital?: number; siege?: string;
  representante?: { nom?: string; siren?: string; rcs?: string; capital?: number; siege?: string };
  kbis?: string; kbisLe?: string;
};

/** Le SIREN identifie une société ; à défaut son nom réduit à ses lettres et
 *  ses chiffres, « SCI DU PARC » et « S.C.I. du Parc » étant la même. */
const cleSociete = (s: Soc) =>
  (s.siren ?? "").replace(/\D/g, "") || (s.nom ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Range une société dans la liste : elle complète celle qu'on connaît déjà,
 *  ou s'ajoute. Les valeurs fournies l'emportent — c'est la saisie du jour. */
const fusionnerSociete = (liste: Soc[], s: Soc): Soc[] => {
  const k = cleSociete(s);
  if (!s.nom || !k) return liste;
  const i = liste.findIndex((v) => cleSociete(v) === k);
  if (i < 0) return [...liste, s];
  const out = [...liste];
  out[i] = {
    ...out[i],
    nom: s.nom || out[i].nom,
    siren: s.siren || out[i].siren,
    rcs: s.rcs || out[i].rcs,
    capital: s.capital ?? out[i].capital,
    siege: s.siege || out[i].siege,
  };
  return out;
};

/**
 * L'adresse à laquelle on ouvre une pièce jointe.
 *
 * Retour #289 — « quand je clique pour voir la CNI et le Kbis je n'y arrive
 * pas, je tombe sur une page noire. » Le relais était appelé sur une valeur
 * qui était DÉJÀ une adresse de relais : les pièces déposées depuis le mandat
 * sont rangées au coffre et enregistrées sous la forme `/api/photo?s=…`, et on
 * les réempaquetait en `?u=/api/photo?s=…`. Le relais lisait alors un chemin
 * relatif là où il attend une adresse absolue, et répondait « bad url ».
 * Trois cas, donc : ce qui est déjà servi par nous s'ouvre tel quel, ce qui
 * désigne le coffre passe par `?s=`, le reste (les fichiers Bubble, privés)
 * par `?u=`.
 */
const fichier = (u: unknown) => {
  const s = S(u);
  if (!s) return undefined;
  if (s.startsWith("/")) return s;
  if (s.startsWith("storage:")) return `/api/photo?s=${encodeURIComponent(s.slice("storage:".length))}`;
  return `/api/photo?u=${encodeURIComponent(s)}`;
};
const nomFichier = (u: unknown) => {
  const s = S(u);
  if (!s) return "";
  try { return decodeURIComponent(s.split("/").pop() ?? ""); } catch { return s.split("/").pop() ?? ""; }
};

/* --- Pictos des onglets, dans l'ordre du BO --- */
const IC: Record<string, React.ReactNode> = {
  infos: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.6h.01" /></>,
  immeubles: <><path d="M5 20V5.6a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1V20M15 20v-8h3.4a1 1 0 0 1 1 1v7M8 8h1.5M11 8h1.5M8 11.4h1.5M11 11.4h1.5M8 14.8h1.5M11 14.8h1.5" /></>,
  recherches: <><circle cx="7" cy="14" r="3.6" /><circle cx="17" cy="14" r="3.6" /><path d="M7 10.4V6h3.4M17 10.4V6h-3.4M10.6 14h2.8" /></>,
  mandats: <><path d="M6 3.5h7.5L18 8v12.5H6z" /><path d="M13.4 3.6V8H18M8.6 12h6.8M8.6 15h6.8M8.6 18h4" /></>,
  propositions: <><path d="M21.6 3.2 2.9 10.4l4.7 1.7 11-7.3-8.6 8.4v4.8l2.3-3 4.4 3.2z" /></>,
  questions: <><path d="M9.4 9a2.7 2.7 0 1 1 3.5 2.6c-.6.2-.9.8-.9 1.4v.7M12 17.2h.01" /><circle cx="12" cy="12" r="9" /></>,
  visites: <><path d="M4 16.5V12l1.7-4.2A2 2 0 0 1 7.6 6.5h8.8a2 2 0 0 1 1.9 1.3L20 12v4.5M4 16.5h16M6.5 16.5v2H4.8v-2M19.2 16.5v2h-1.7v-2M7.4 13.4h1M15.6 13.4h1" /></>,
  offres: <><path d="M7 4.5 4.5 7l7.5 7.5M4.5 7l3.6-1M7 4.5l-1 3.6" /><path d="m12 14.5 4.6 4.6a2 2 0 0 0 2.8-2.8L14.8 11.7" /></>,
  suivis: <><path d="M12 3C6.8 3 2.6 6.3 2.6 10.4c0 2.3 1.3 4.4 3.4 5.7-.2 1.3-.9 2.5-1.9 3.4 1.9 0 3.7-.7 5-1.9.9.2 1.8.3 2.9.3 5.2 0 9.4-3.3 9.4-7.5S17.2 3 12 3z" /></>,
  echanges: <><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="m3.6 7 8.4 6 8.4-6" /></>,
};

const Ic = ({ k }: { k: string }) => <span className="cfx-ic"><svg viewBox="0 0 24 24">{IC[k]}</svg></span>;

export function ContactFiche({ d, echanges = [] }: {
  d: ContactData;
  /** E-mails échangés avec ce contact (module Mails). */
  echanges?: FilMail[];
}) {
  const c = d.c;
  const id = String(c._id);
  /* L'onglet ouvert vit dans l'adresse : c'est ce qui fait qu'on revient sur
     « Propositions » et pas sur « Informations » (voir lib/etat-url.ts). */
  const departTab = useDepartUrl("onglet", "infos", ONGLETS);
  const [tab, setTab] = useState(departTab);
  useMemoireUrl("onglet", tab, "infos", { empiler: true, valides: ONGLETS, sur: setTab });
  const [pending, start] = useTransition();
  const [detail, setDetail] = useState<RechercheCard | null>(null);
  /* Retour #453 : « quand je clique sur la recherche je veux directement
     qu'on m'affiche la modale de modification de recherche ». */
  const [edition, setEdition] = useState<RechercheCard | null>(null);
  /** La recherche dont on ouvre les immeubles à proposer (MAV, 20/11 : le
   *  bouton menait à une page qui n'existe pas). */
  const [aProposer, setAProposer] = useState<string | null>(null);
  /** Retour #589 : les recherches supprimées ne s'affichent qu'à la demande. */
  const [voirAnciennes, setVoirAnciennes] = useState(false);
  const router = useRouter();
  /* Retour #336 : les mêmes modales que la barre d'actions rapides, ouvertes
     ici avec l'acquéreur déjà rempli. */
  const [ajout, setAjout] = useState<"recherche" | "proposition" | "visite" | "offre" | null>(null);
  const [suppression, setSuppression] = useState(false);
  /** Fiche retirée des listes (MAV, 23/11) : elle le dit, et se rétablit. */
  const supprime = c.archived === true;

  /* --- Champs modifiables --- */
  const [prenom, setPrenom] = useState(S(c["prénom"]));
  const [nom, setNom] = useState(S(c.nom));
  /* Retour #307 — « je comprends pas pourquoi, ici j'ai mis Monsieur dans la
     fiche contact, et ça n'apparaît pas dans le mandat. »
     La case ne portait pas de valeur vide : elle AFFICHAIT « Monsieur » alors
     que la base n'avait rien. Il n'y avait donc rien à enregistrer — la barre
     restait grise — et le mandat, qui lit la base, ne trouvait rien. L'écran
     mentait par défaut. Il montre maintenant le vide quand la fiche est vide,
     en rouge comme les autres champs à renseigner : on voit qu'il faut le
     remplir, et le remplir déclenche l'enregistrement. */
  const [civ, setCiv] = useState(S(c["Civilité"]));
  const [email, setEmail] = useState(S(c.email));
  const [portable, setPortable] = useState(S(c.portable));
  const [fixe, setFixe] = useState(S(c.fixe));
  const [acheteur, setAcheteur] = useState(c.acheteur === true);
  const [vendeur, setVendeur] = useState(c.vendeur === true);
  const [interagence, setInteragence] = useState(c.interagence === true);
  const [types, setTypes] = useState<string[]>(Array.isArray(c.Types) ? (c.Types as string[]) : []);
  const [note, setNote] = useState(S(c.Note));
  const [naissance, setNaissance] = useState(jourIso(c.date_naissance) ?? "");
  const [lieuNaissance, setLieuNaissance] = useState(geo(c.lieu_naissance_geo));
  const [adresse, setAdresse] = useState(geo(c.adresse_geo));
  const [entreprise, setEntreprise] = useState(S(c.entreprise_nom));
  const [poste, setPoste] = useState(S(c.poste));
  const [capital, setCapital] = useState(S(c.entreprise_capital));
  const [siren, setSiren] = useState(S(c.entreprise_siren));
  const [rcs, setRcs] = useState(S(c.entreprise_rcs));
  const [siege, setSiege] = useState(geo(c.entreprise_siege_geo));
  /* Retour #228 — les mandats déposent ici les sociétés du contact (retour
     #200), mais la fiche n'en montrait qu'une : les autres n'existaient que
     dans l'écran de mandat, invisibles et non corrigeables là où on vient les
     chercher. Elles sont désormais listées, et un clic en met une au premier
     plan — celle qui était affichée reprend sa place dans la liste. */
  const [societes, setSocietes] = useState<Soc[]>(
    Array.isArray(c.societes) ? (c.societes as Soc[]) : [],
  );
  const societeCourante = (): Soc => ({
    nom: entreprise || undefined,
    siren: siren || undefined,
    rcs: rcs || undefined,
    capital: capital ? Number(capital.replace(/[^\d.]/g, "")) : undefined,
    siege: siege || undefined,
  });
  const [remarques, setRemarques] = useState(S(c.remarques));
  const [source, setSource] = useState(S(c.Source));
  const [notifSms, setNotifSms] = useState(c.notif_sms === true);
  const [notifMail, setNotifMail] = useState(c.notif_email === true);

  /* Retour #454 — « si on a fait un accident on peut revenir à l'état
     d'origine avant modification » : tout revient à ce que la fiche porte. */
  const annuler = () => {
    setPrenom(S(c["prénom"])); setNom(S(c.nom)); setCiv(S(c["Civilité"]));
    setEmail(S(c.email)); setPortable(S(c.portable)); setFixe(S(c.fixe));
    setAcheteur(c.acheteur === true); setVendeur(c.vendeur === true); setInteragence(c.interagence === true);
    setTypes(Array.isArray(c.Types) ? (c.Types as string[]) : []); setNote(S(c.Note));
    setNaissance(jourIso(c.date_naissance) ?? ""); setLieuNaissance(geo(c.lieu_naissance_geo)); setAdresse(geo(c.adresse_geo));
    setEntreprise(S(c.entreprise_nom)); setPoste(S(c.poste)); setCapital(S(c.entreprise_capital));
    setSiren(S(c.entreprise_siren)); setRcs(S(c.entreprise_rcs)); setSiege(geo(c.entreprise_siege_geo));
    setSocietes(Array.isArray(c.societes) ? (c.societes as Soc[]) : []);
    setRemarques(S(c.remarques)); setSource(S(c.Source));
    setNotifSms(c.notif_sms === true); setNotifMail(c.notif_email === true);
  };

  /* MAV, 08/10 : « dès qu'on fait une nouvelle saisie, les boutons Enregistrer
     et Annuler apparaissent ». Tant que rien ne diffère de la fiche, ils
     restent gris, comme sur la barre partagée. */
  const courant = JSON.stringify({
    prenom, nom, civ, email, portable, fixe, acheteur, vendeur, interagence, types, note, naissance,
    lieuNaissance, adresse, entreprise, poste, capital, siren, rcs, siege, societes, remarques, source, notifSms, notifMail,
  });
  const [enBase, setEnBase] = useState(courant);
  const modifie = courant !== enBase;
  /* MAV, 02/12 : une saisie non enregistrée reste là, même après être allé
     voir ailleurs, jusqu'à Enregistrer ou Annuler. */
  type EtatContact = {
    prenom: string; nom: string; civ: string; email: string; portable: string; fixe: string;
    acheteur: boolean; vendeur: boolean; interagence: boolean; types: string[]; note: string; naissance: string;
    lieuNaissance: string; adresse: string; entreprise: string; poste: string; capital: string; siren: string;
    rcs: string; siege: string; societes: Soc[]; remarques: string; source: string; notifSms: boolean; notifMail: boolean;
  };
  const { reprise, oublier } = useBrouillonEcran<EtatContact>({
    fiche: id, ecran: "contact",
    etat: JSON.parse(courant) as EtatContact, base: JSON.parse(enBase) as EtatContact,
    restaurer: (v) => {
      setPrenom(v.prenom); setNom(v.nom); setCiv(v.civ); setEmail(v.email); setPortable(v.portable); setFixe(v.fixe);
      setAcheteur(v.acheteur); setVendeur(v.vendeur); setInteragence(v.interagence); setTypes(v.types); setNote(v.note);
      setNaissance(v.naissance); setLieuNaissance(v.lieuNaissance); setAdresse(v.adresse); setEntreprise(v.entreprise);
      setPoste(v.poste); setCapital(v.capital); setSiren(v.siren); setRcs(v.rcs); setSiege(v.siege);
      setSocietes(v.societes); setRemarques(v.remarques); setSource(v.source); setNotifSms(v.notifSms); setNotifMail(v.notifMail);
    },
  }, modifie);

  const civCourt = civ === "Monsieur" ? "M." : civ === "Madame" ? "Mme" : civ;
  const nomComplet = [civCourt, prenom, nom.toUpperCase()].filter(Boolean).join(" ")
    || entreprise || "Contact";
  const telBrut = (portable || fixe).replace(/[^\d+]/g, "");
  const telAffiche = S(c.portable_formatted) || portable || S(c.fixe_formatted) || fixe;

  const save = () =>
    start(async () => {
      setEnBase(courant);
      oublier();
      await updateContact(id, {
        "Civilité": civ || undefined, "prénom": prenom || undefined, nom: nom || undefined,
        email: email || undefined, portable: portable || undefined, fixe: fixe || undefined,
        acheteur, vendeur, interagence, Types: types,
        /* La note ne part que si l'agent l'a changée ici : elle monte aussi
           toute seule (visite, offre, réponse…), et une fiche restée ouverte
           la remettrait sinon à son ancienne valeur — ce que la base lirait
           comme une baisse voulue. */
        ...(note !== S(c.Note) ? { Note: note || undefined } : {}),
        date_naissance: naissance || undefined,
        lieu_naissance_geo: versGeo(lieuNaissance),
        adresse_geo: versGeo(adresse),
        entreprise_nom: entreprise || undefined,
        poste: poste || undefined,
        entreprise_capital: capital ? Number(capital.replace(/[^\d.]/g, "")) : undefined,
        entreprise_siren: siren || undefined,
        entreprise_rcs: rcs || undefined,
        entreprise_siege_geo: versGeo(siege),
        /* La société affichée retourne dans la liste : sans ça, la corriger
           ici la laissait fausse pour le mandat suivant, qui lit `societes`. */
        societes: fusionnerSociete(societes, societeCourante()),
        remarques: remarques || undefined,
        Source: source || undefined,
        notif_sms: notifSms, notif_email: notifMail,
      });
    });

  const onglets = [
    { key: "infos", label: "Informations" },
    { key: "immeubles", label: "Immeubles", n: d.immeubles.length },
    { key: "recherches", label: "Recherches", n: d.recherches.filter((r) => r.group !== "archivees").length },
    { key: "mandats", label: "Mandats", n: d.mandats.length },
    { key: "propositions", label: "Propositions", n: d.propositions.length },
    { key: "questions", label: "Questions", n: d.questions.length },
    { key: "visites", label: "Visites", n: d.visites.length },
    { key: "offres", label: "Offres", n: d.offres.length },
    { key: "suivis", label: "Suivis", n: d.suivis.length },
    { key: "echanges", label: "Échanges", n: echanges.length },
  ];

  return (
    <div className="cfx">
      {/* ---------- En-tête collé ---------- */}
      <div className="cfx-colle">
      <header className="cfx-top">
        <div className="cfx-ava">
          <svg viewBox="0 0 24 24" aria-hidden>
            <circle cx="12" cy="12" r="11" />
            <circle cx="12" cy="9.4" r="3.6" />
            <path d="M5.2 19.8c1-3.7 3.7-5.4 6.8-5.4s5.8 1.7 6.8 5.4" />
          </svg>
          {d.agent && (
            <span className="cfx-vig" style={d.agent.couleur ? { background: d.agent.couleur } : undefined}
              title={`Suivi par ${d.agent.nom}`}>
              {d.agent.initiales}
            </span>
          )}
        </div>

        <div className="cfx-id">
          <div className="cfx-nom">
            {(note || d.promotion) && (
              <b className={`note n${d.promotion && !note ? d.promotion.note : note}`}
                title={`Classement acquéreur ${note || d.promotion?.note}`}>
                {note || d.promotion?.note}
              </b>
            )}
            <span>{nomComplet}</span>
            {entreprise && <i>(société {entreprise})</i>}
            {supprime && (
              <Pastille ton="rouge" titre="Retiré de la liste et de la recherche des contacts">
                Supprimé{S(c.motif_archivage) ? ` — ${S(c.motif_archivage)}` : ""}{dmy(c.date_archivage) ? `, le ${dmy(c.date_archivage)}` : ""}
              </Pastille>
            )}
          </div>

          <div className="cfx-chips">
            <button type="button" className={`cfx-q vend${vendeur ? " on" : ""}`} onClick={() => setVendeur(!vendeur)}>
              <svg viewBox="0 0 24 24"><path d="M5 20V5.6a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1V20M15 20v-8h3.4a1 1 0 0 1 1 1v7" /></svg>
              VENDEUR
            </button>
            <button type="button" className={`cfx-q ach${acheteur ? " on" : ""}`} onClick={() => setAcheteur(!acheteur)}>
              <svg viewBox="0 0 24 24"><circle cx="7" cy="14" r="3.6" /><circle cx="17" cy="14" r="3.6" /><path d="M7 10.4V6h3.4M17 10.4V6h-3.4M10.6 14h2.8" /></svg>
              ACHETEUR
            </button>
            {/* La base des particuliers (MAV, 18/12) : à part des acheteurs
                d'immeubles, aucune campagne ni salve d'immeuble. */}
            <BoutonParticulier id={String(c._id)} oui={c.particulier === true} />
            {types.map((t) => <span key={t} className="cfx-prof">{t}</span>)}
            {types.length === 0 && <span className="cfx-prof vide">Profil non renseigné</span>}
          </div>

          <div className="cfx-coord">
            {email && (
              <span className="cfx-cd">
                <svg viewBox="0 0 24 24"><rect x="3" y="5.5" width="18" height="13" rx="2" /><path d="m3.6 7 8.4 6 8.4-6" /></svg>
                {email}
                <Copier valeur={email} titre="Copier l'e-mail" petit />
              </span>
            )}
            {telAffiche && (
              <span className="cfx-cd">
                <svg viewBox="0 0 24 24"><rect x="7" y="2.6" width="10" height="18.8" rx="2" /><path d="M10.8 18.6h2.4" /></svg>
                {telAffiche}
                <Copier valeur={telAffiche} titre="Copier le téléphone" petit />
              </span>
            )}
          </div>
        </div>

        <div className="cfx-act">
          <a className={`cfx-b vert${telBrut ? "" : " off"}`} href={telBrut ? `tel:${telBrut}` : undefined}>
            <svg viewBox="0 0 24 24"><path d="M6.4 3.6 9 4.2l1 3.4-2 1.5a11 11 0 0 0 4.9 4.9l1.5-2 3.4 1 .6 2.6a1.6 1.6 0 0 1-1.6 2C10.2 17.2 6.8 13.8 4.4 5.2a1.6 1.6 0 0 1 2-1.6z" /></svg>
            Appeler
          </a>
          <a className={`cfx-b jaune${email ? "" : " off"}`} href={email ? `mailto:${email}` : undefined}>
            <svg viewBox="0 0 24 24"><path d="M21.6 3.2 2.9 10.4l4.7 1.7 11-7.3-8.6 8.4v4.8l2.3-3 4.4 3.2z" /></svg>
            Envoyer un e-mail
          </a>
          {supprime ? (
            <button type="button" className="cfx-b gris" disabled={pending}
              onClick={() => start(async () => { await retablirContact(id); router.refresh(); })}>
              Rétablir ce contact
            </button>
          ) : (
            <button type="button" className="cfx-b rouge" onClick={() => setSuppression(true)}>
              <svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V4.8h4V7M6.6 7l.8 12.2a1 1 0 0 0 1 .9h7.2a1 1 0 0 0 1-.9L17.4 7M10.4 10.6v6M13.6 10.6v6" /></svg>
              Supprimer ce contact
            </button>
          )}
        </div>
      </header>

      {/* ---------- Barre d'onglets collée, toute largeur ---------- */}
      <nav className="cfx-tabs">
        {onglets.map((t) => (
          <button key={t.key} type="button"
            className={`cfx-tab${tab === t.key ? " on" : ""}${t.n === 0 ? " vide" : ""}`}
            onClick={() => setTab(t.key)}>
            <Ic k={t.key} />
            {t.label}
            {t.n !== undefined && <span className="n">{t.n}</span>}
          </button>
        ))}
      </nav>
      </div>

      <div className="cfx-body">
        {tab === "infos" && (
          <div className="cfx-infos">
            <div className="cfx-form">
              <Bloc titre="Agent France Immeuble" picto="drapeau">
                <Ligne label="Suivi par">
                  <SuiviPar contactId={id} agent={d.agent} agents={d.agents} />
                </Ligne>
              </Bloc>

              <Bloc titre="Typologie" picto="profil">
                <Ligne label="Profil">
                  <details className="cfx-multi">
                    <summary>{types.join(", ") || "—"}</summary>
                    <div className="cfx-multi-l">
                      {PROFILS_CONTACT.map((p) => (
                        <label key={p}>
                          <input type="checkbox" checked={types.includes(p)}
                            onChange={() => setTypes(types.includes(p) ? types.filter((x) => x !== p) : [...types, p])} />
                          {p}
                        </label>
                      ))}
                    </div>
                  </details>
                </Ligne>
                <Ligne label="Projet">
                  <span className="cfx-cases">
                    <label><input type="checkbox" checked={acheteur} onChange={() => setAcheteur(!acheteur)} /> Acheter</label>
                    <label><input type="checkbox" checked={vendeur} onChange={() => setVendeur(!vendeur)} /> Vendre</label>
                    <label><input type="checkbox" checked={interagence} onChange={() => setInteragence(!interagence)} /> Interagence</label>
                  </span>
                </Ligne>
                <Champ libelle="Note" gauche className={LIGNE}>
                  {/* La barre pleine largeur du BO : la couleur porte le classement. */}
                  <select className={`cfx-note${note ? ` n${note}` : ""}`} value={note}
                    onChange={(e) => setNote(e.target.value)}>
                    <option value="">Non classé</option>
                    {NOTES_CONTACT.map((n) => <option key={n.cle} value={n.cle}>{n.label}</option>)}
                  </select>
                  {/* La note monte toute seule avec les actes (MAV, 19/11) :
                      la fiche dit pourquoi, pour qu'un changement ne surprenne pas. */}
                  {origineNote(c, note) && <span className="cfx-note-pourquoi">{origineNote(c, note)}</span>}
                  {/* Reste la proposition, pour une note baissée à la main. */}
                  {d.promotion && rangNote(d.promotion.note) < rangNote(note) && (
                    <button type="button" className="cfx-promo" onClick={() => setNote(d.promotion!.note)}>
                      ↑ Passer en <b className={`note n${d.promotion.note}`}>{d.promotion.note}</b>
                      <i>{d.promotion.motif}</i>
                    </button>
                  )}
                </Champ>
              </Bloc>

              <Bloc titre="Coordonnées" picto="carte">
                <div className="cfx-duo">
                  <Champ libelle="Portable" gauche className={LIGNE}>
                  <input value={portable} onChange={(e) => setPortable(e.target.value)} />
                </Champ>
                  <Champ libelle="Fixe" gauche className={LIGNE}>
                  <input value={fixe} onChange={(e) => setFixe(e.target.value)} />
                </Champ>
                </div>
                <Champ libelle="E-mail" gauche className={LIGNE}>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </Champ>
              </Bloc>

              {/* Son compte sur le site (lot 4, MAV 22/10) : il n'y a plus
                  d'espace client dans le BO. On voit ici ce que la personne
                  voit sur le site, ce qu'elle vend ET ce qu'elle cherche. */}
              <CompteSite contactId={id} />

              <Bloc titre="Informations" picto="info">
                <Champ libelle="Civilité" gauche className={LIGNE}>
                  <select className={`court${civ ? "" : " requis"}`} value={civ}
                    onChange={(e) => setCiv(e.target.value)}>
                    <option value="">À renseigner</option>
                    {CIVILITES.map((v) => <option key={v}>{v}</option>)}
                  </select>
                </Champ>
                <div className="cfx-duo">
                  <Champ libelle="Prénom" gauche className={LIGNE}>
                  <input value={prenom} onChange={(e) => setPrenom(e.target.value)} />
                </Champ>
                  <Champ libelle="Nom" gauche className={LIGNE}>
                  <input value={nom} onChange={(e) => setNom(e.target.value)} />
                </Champ>
                </div>
                <div className="cfx-duo">
                  <Champ libelle="Date de naissance" gauche className={LIGNE}>
                  <input type="date" value={naissance} onChange={(e) => setNaissance(e.target.value)} />
                </Champ>
                  <Champ libelle="Lieu de naissance" gauche className={LIGNE}>
                  <input value={lieuNaissance} onChange={(e) => setLieuNaissance(e.target.value)} />
                </Champ>
                </div>
                <Champ libelle="Adresse" gauche className={LIGNE}>
                  <input value={adresse} onChange={(e) => setAdresse(e.target.value)} />
                </Champ>
                <Ligne label="Carte d'identité">
                  <PieceJointe url={c.cni} contactId={id} cle="cni" depose={c.cni_depose_le} />
                </Ligne>
              </Bloc>

              {/* Retour #489 — la société est une ENTITÉ, plus un bloc de cases
                  sur la personne : une fiche à part, avec ses associés et leur
                  fonction. Ici, la liste des sociétés dont ce contact est
                  associé ; la fiche de chacune s'ouvre d'un clic. Ce que
                  l'ancienne fiche portait dans « entreprise » reste lisible en
                  dessous tant qu'il n'a pas de fiche société. */}
              <Bloc titre="Sociétés" picto="societe">
                <SocietesContact
                  contactId={id}
                  societes={d.societes}
                  legacy={entreprise.trim() ? {
                    nom: entreprise.trim(),
                    siren: siren.trim() || undefined,
                    rcs: rcs.trim() || undefined,
                    capital: capital ? Number(capital.replace(/[^\d.]/g, "")) || undefined : undefined,
                    siege: siege.trim() || undefined,
                    poste: poste.trim() || undefined,
                    kbis: S(c.entreprise_kbis) || undefined,
                    kbisLe: S(c.entreprise_kbis_depose_le).slice(0, 10) || undefined,
                  } : undefined}
                />
              </Bloc>
            </div>

            <aside className="cfx-side">
              <div className="cfx-notes">
                <div className="cfx-notes-h">Notes et remarques</div>
                <textarea value={remarques} onChange={(e) => setRemarques(e.target.value)}
                  placeholder="Écrivez ici…" />
              </div>

              <div className="cfx-notif">
                <Radio label="Notifications SMS" valeur={notifSms} set={setNotifSms} />
                <Radio label="Notifications e-mail" valeur={notifMail} set={setNotifMail} />
              </div>

              <div className="cfx-src">
                <select value={source} onChange={(e) => setSource(e.target.value)}>
                  <option value="">Source : —</option>
                  {[...new Set([source, ...SOURCES])].filter(Boolean).map((s) => (
                    <option key={s} value={s}>Source : {s}</option>
                  ))}
                </select>
                <p>
                  Création : {dmy(c["Created Date"]) ?? "?"}{d.anciennete ?? ""} par {d.createur ?? "France Immeuble"}
                </p>
              </div>
            </aside>
          </div>
        )}

        {tab === "immeubles" && (
          <Onglet ajout="+ Ajouter un immeuble" href="/immeubles" vide={d.immeubles.length === 0} quoi="immeuble"
            cartes={d.immeubles.map((im) => (
              <div className={`cfc${im.archive ? " arch" : ""}`} key={im.id}>
                <div className="cfc-g">
                  <span className="cfc-pic">
                    <svg viewBox="0 0 24 24">{IC.immeubles}</svg>
                  </span>
                  <Avatar initiales={im.agent} couleur={im.agentCouleur} />
                </div>
                <div className="cfc-c">
                  <div className="cfc-l1">
                    <Link className="cfc-t" href={`/bien/${im.id}`}>{im.libelle}</Link>
                  </div>
                  <div className="cfc-l2">
                    {im.statut && <PastilleStatut statut={im.statut} />}
                    <Pastille ton={im.dossier ? "bleu" : "gris"}>{im.dossier ?? "Pas de dossier"}</Pastille>
                    <Pastille ton={im.mandat ? "bleu" : "gris"}>{im.mandat ?? "Pas de mandat"}</Pastille>
                    {im.archive && <span className="cfc-arch">{im.archive}</span>}
                  </div>
                  <div className="cfc-l3">
                    <Mesure titre="Surface Carrez" valeur={im.surface} d="M4.5 8V4.5H8M16 4.5h3.5V8M19.5 16v3.5H16M8 19.5H4.5V16" />
                    <Mesure titre="Taux d'occupation" valeur={im.occupation} d="M14.6 6.4a3.6 3.6 0 1 1-3.3 5L4 18.7v2.1h2.4v-1.9h1.9v-1.9h1.9l2-2a3.6 3.6 0 0 1 2.4-8.6zM15.6 9.9h.01" />
                    <Mesure titre="Loyers annuels HC" valeur={im.loyers} d="M14.5 7.4H10a2.6 2.6 0 0 0 0 5.2h3.4a2.6 2.6 0 0 1 0 5.2H9M12 5.4v13.2" />
                    <Mesure titre="Rendement" valeur={im.renta} d="M4 18 10 11l4 4 6-8M20 7v5h-5" />
                    <span style={{ flex: 1 }} />
                    <span className="cfc-prix">{im.prix ?? "– €"}</span>
                  </div>
                </div>
              </div>
            ))} />
        )}

        {tab === "recherches" && (
          /* Retour #589 : une recherche supprimée (archivée) disparaît de la
             liste ; le bouton « Anciennes recherches » la fait réapparaître,
             en dessous et grisée. */
          (() => {
            const actives = d.recherches.filter((r) => r.group !== "archivees");
            const anciennes = d.recherches.filter((r) => r.group === "archivees");
            const carte = (r: (typeof d.recherches)[number]) => (
              <CarteRecherche key={r.id} r={r} onDetail={setDetail} onModifier={setEdition} clicCarte sansContact supprimable
                onAProposer={(x) => setAProposer(x.id)}
                mention={d.mandatRechercheActif && r.group !== "archivees" ? "Mandat de recherche actif" : undefined} />
            );
            return (
              <Onglet ajout="+ Ajouter une recherche" href="/recherches" vide={actives.length === 0 && !voirAnciennes} quoi="recherche"
                onAjouter={() => setAjout("recherche")}
                cartes={[
                  ...actives.map(carte),
                  ...(voirAnciennes ? anciennes.map((r) => <div key={`a-${r.id}`} className="cfx-ancienne">{carte(r)}</div>) : []),
                ]}
                pied={anciennes.length > 0 && (
                  <button type="button" className="cfx-anciennes" onClick={() => setVoirAnciennes((v) => !v)}>
                    {voirAnciennes ? "Masquer les anciennes recherches" : `Anciennes recherches (${anciennes.length})`}
                  </button>
                )} />
            );
          })()
        )}

        {tab === "mandats" && (
          <Onglet ajout="+ Ajouter un mandat" href="/mandats" vide={d.mandats.length === 0} quoi="mandat"
            cartes={d.mandats.map((m) => (
              <div className="cfc" key={m.id}>
                <div className="cfc-g">
                  <span className="cfc-pic">
                    <svg viewBox="0 0 24 24">{m.recherche ? IC.recherches : IC.mandats}</svg>
                  </span>
                  <Avatar initiales={m.agent} couleur={m.agentCouleur} />
                </div>
                <div className="cfc-c">
                  <div className="cfc-l1">
                    <Link className="cfc-t" href={`/mandat/${m.id}`}>{m.titre}</Link>
                    {m.periode && <span className="cfc-date">{m.periode}</span>}
                  </div>
                  <div className="cfc-l2">
                    {m.statut && <PastilleStatut statut={m.statut} />}
                    {m.numero ? <span className="cfc-num">{m.numero}</span> : <span className="cfc-alerte">⚠ Pas de numéro</span>}
                    {m.pdf && <span className="cfc-doc">📎 {m.pdf}</span>}
                  </div>
                  <div className="cfc-l3">
                    {m.immeuble && <PuceImmeuble id={m.immeuble.id} libelle={m.immeuble.libelle} petit />}
                    <span style={{ flex: 1 }} />
                    {m.prix && <span className="cfc-prix">{m.prix}</span>}
                  </div>
                </div>
              </div>
            ))} />
        )}

        {tab === "propositions" && (
          <OngletPropositions
            d={d} contactId={id} nom={nomComplet} email={email.trim()} tel={telAffiche || undefined}
            vignette={{
              id, nom: nomComplet, qualite: entreprise || types[0] || undefined,
              tel: telAffiche || undefined, email: email.trim() || undefined,
              immeubles: d.immeubles.length, recherches: d.recherches.filter((r) => r.group !== "archivees").length,
              note: note || undefined, estAgent: types.includes("Agent immobilier"),
              agent: d.agent ? { initiales: d.agent.initiales, couleur: d.agent.couleur } : undefined,
            }}
            note={note}
            onAjouter={() => setAjout("proposition")}
          />
        )}

        {tab === "questions" && (
          <Onglet ajout="+ Voir toutes les questions" href="/questions" vide={d.questions.length === 0} quoi="question"
            cartes={d.questions.map((q) => (
              <div className={`cfc${q.clos ? " pale" : ""}`} key={q.id}>
                <div className="cfc-g">
                  <span className="cfc-pic"><svg viewBox="0 0 24 24">{IC.suivis}</svg></span>
                  <Avatar initiales={q.agent} couleur={q.agentCouleur} />
                </div>
                <div className="cfc-c">
                  <div className="cfc-l1">
                    <span className="cfc-t">Question du {q.quand}</span>
                    <span className="cfc-date">{q.source}</span>
                    <span style={{ flex: 1 }} />
                    <Pastille ton={q.clos ? "gris" : "vert"}>{q.clos ? "Clôturée" : "En cours"}</Pastille>
                  </div>
                  <div className="cfc-note">{q.message || <i>Sans message.</i>}</div>
                  {q.immeuble && (
                    <div className="cfc-l3">
                      <PuceImmeuble id={q.immeuble.id} libelle={q.immeuble.libelle} petit />
                    </div>
                  )}
                </div>
              </div>
            ))} />
        )}

        {(tab === "visites" || tab === "offres") && (
          <Onglet
            key={tab}
            ajout={tab === "visites" ? "+ Ajouter une visite" : "+ Ajouter une offre"}
            href={tab === "visites" ? "/visites" : "/offres"}
            onAjouter={() => setAjout(tab === "visites" ? "visite" : "offre")}
            vide={(tab === "visites" ? d.visites : d.offres).length === 0}
            quoi={tab === "visites" ? "visite" : "offre"}
            cartes={(tab === "visites" ? d.visites : d.offres).map((a) => (
              <div className="cfc" key={a.id}>
                <div className="cfc-g">
                  <span className="cfc-pic"><svg viewBox="0 0 24 24">{IC[tab]}</svg></span>
                  <Avatar initiales={a.agent} couleur={a.agentCouleur} />
                </div>
                <div className="cfc-c">
                  <div className="cfc-l1">
                    <span className="cfc-t">{a.titre}</span>
                    {a.statut && (
                      <Pastille ton={a.ton === "green" ? "vert" : a.ton === "red" ? "rouge" : "orange"}>{a.statut}</Pastille>
                    )}
                  </div>
                  {a.details.length > 0 && <div className="cfc-l2">{a.details.map((x, i) => <span key={i} className="cfc-num">{x}</span>)}</div>}
                  {a.commentaire && <div className="cfc-note">{a.commentaire}</div>}
                  {a.immeuble && (
                    <div className="cfc-l3">
                      <PuceImmeuble id={a.immeuble.id} libelle={a.immeuble.libelle} petit />
                    </div>
                  )}
                </div>
              </div>
            ))} />
        )}

        {tab === "suivis" && (
          <Onglet ajout="+ Ajouter un suivi" href="/suivi" vide={d.suivis.length === 0} quoi="suivi"
            cartes={d.suivis.map((s) => (
              <div className="cfc" key={s.id}>
                <div className="cfc-g">
                  <span className="cfc-pic"><svg viewBox="0 0 24 24">{IC.suivis}</svg></span>
                  <Avatar initiales={s.agent} couleur={s.agentCouleur} />
                </div>
                <div className="cfc-c">
                  <div className="cfc-l1">
                    <span className="cfc-t">{s.quand}</span>
                    {s.type && <span className="cfc-date">{s.type}</span>}
                    {s.canal && <span className="cfc-num">{s.canal}</span>}
                    <span style={{ flex: 1 }} />
                    {s.statut && <PastilleStatut statut={s.statut} />}
                  </div>
                  <div className="cfc-note">{s.notes || <i>Sans note.</i>}</div>
                  <div className="cfc-l3">
                    {s.immeuble && <PuceImmeuble id={s.immeuble.id} libelle={s.immeuble.libelle} petit />}
                    <span style={{ flex: 1 }} />
                    {s.relance && <span className="cfc-date">Relance le {s.relance}</span>}
                  </div>
                </div>
              </div>
            ))} />
        )}

        {tab === "echanges" && (
          <div className="cfx-liste">
            <EchangesContact mails={echanges} />
          </div>
        )}
      </div>

      {/* La barre d'enregistrement ne concerne que l'onglet Informations : les
          autres onglets n'ont rien à sauvegarder. */}
      {tab === "infos" && (
        <div className="savebar plein">
          <span className="savebar-t">{modifie && reprise ? phraseReprise(reprise) : "Fiche contact"}</span>
          <span className="sp" />
          <Link className="fadd" href="/contacts">✕ Retour aux contacts</Link>
          {/* Retour #655 : Annuler et Enregistrer n'apparaissent qu'avec une modification. */}
          {(modifie || pending) && <>
            <button className="savebar-x" type="button" disabled={pending} onClick={() => { annuler(); oublier(); }}>Annuler</button>
            <button className="savebar-go" type="button" disabled={pending} onClick={save}>
              <span className="ch">›</span> {pending ? "Enregistrement…" : "Enregistrer"}
            </button>
          </>}
        </div>
      )}

      {detail && (
        <ModaleRecherche
          detail={detail} onClose={() => setDetail(null)}
          onAProposer={(x) => { setDetail(null); setAProposer(x.id); }}
          onModifier={(x) => { setDetail(null); setEdition(x); }}
        />
      )}
      {aProposer && (
        <PanneauAProposer rechercheId={aProposer}
          onFermer={() => { setAProposer(null); router.refresh(); }} />
      )}
      {edition && (
        <ModaleRechercheEdition
          depart={edition} contactImpose={{ id, nom: nomComplet, tel: portable || fixe || undefined, email: email || undefined, coordonneesConnues: true }}
          onFermer={() => setEdition(null)}
          onEnregistre={() => { setEdition(null); router.refresh(); }}
        />
      )}

      {/* Retour #336 : la barre du bas et la fiche client montent les mêmes
          modales — ici, l'acquéreur est déjà connu, on ne le redemande pas. */}
      {ajout === "recherche" && (
        <ModaleRechercheEdition
          /* Le fichier du contact décide (MAV, 31/12) : un particulier reçoit une
             recherche de particulier, un acheteur d'immeubles une recherche d'immeubles. */
          particulier={c.particulier === true}
          contactImpose={{ id, nom: nomComplet, tel: portable || fixe || undefined, email: email || undefined, coordonneesConnues: true }}
          onFermer={() => setAjout(null)} onEnregistre={() => setAjout(null)}
        />
      )}
      {ajout === "proposition" && (
        <ModaleProposition contact={{ id, nom: nomComplet, email: email.trim() || undefined }}
          onFermer={() => setAjout(null)} />
      )}
      {ajout === "visite" && (
        <ModaleVisite contact={{ id, nom: nomComplet }} onFermer={() => setAjout(null)} />
      )}
      {ajout === "offre" && (
        <ModaleOffre contact={{ id, nom: nomComplet }} onFermer={() => setAjout(null)} />
      )}
      {suppression && (
        <Suppression id={id} nom={nomComplet} onClose={() => setSuppression(false)} />
      )}
    </div>
  );
}

/* ---------- Petites briques ---------- */

const PICTOS: Record<string, React.ReactNode> = {
  drapeau: <path d="M6 21V4M6 4h10l-2 3 2 3H6" />,
  profil: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="9.6" r="2.6" /><path d="M7 18c.6-2.6 2.6-3.8 5-3.8s4.4 1.2 5 3.8" /></>,
  carte: <><rect x="3" y="5.5" width="18" height="13" rx="2" /><circle cx="8.5" cy="11" r="2" /><path d="M5.4 16c.5-1.7 1.7-2.5 3.1-2.5s2.6.8 3.1 2.5M14.5 10h4M14.5 13.4h4" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.6h.01" /></>,
  societe: <><path d="M4 20V9.5l5-2.5V20M9 20V4.5l5 2v13.5M14 20v-8h6v8M4 20h17" /></>,
};

function Bloc({ titre, picto, children }: { titre: string; picto: string; children: React.ReactNode }) {
  return (
    <section className="cfx-bloc">
      <h2><span className="cfx-ic or"><svg viewBox="0 0 24 24">{PICTOS[picto]}</svg></span>{titre}</h2>
      {children}
    </section>
  );
}

/* --- Les sociétés du contact, en entités (#489) --- */

type SocieteLegacy = {
  nom: string; siren?: string; rcs?: string; capital?: number; siege?: string;
  poste?: string; kbis?: string; kbisLe?: string;
};

function SocietesContact({ contactId, societes, legacy }: {
  contactId: string;
  societes: SocieteNommee[];
  /** Ce que l'ancienne fiche portait dans ses cases « entreprise ». */
  legacy?: SocieteLegacy;
}) {
  const [picker, setPicker] = useState(false);
  const [, start] = useTransition();
  const { confirmer, question } = useQuestion();
  const dejaEntite = legacy ? societes.some((s) => cleEntite(s) === cleEntite(legacy)) : true;
  return (
    <>
      {societes.length === 0 && (!legacy || dejaEntite) && (
        <div className="fempty">Aucune société rattachée à cette personne.</div>
      )}
      <div className="cfx-socl">
        {societes.map((s) => (
          <LigneSociete key={s.id} contactId={contactId} s={s}
            onDetacher={() => confirmer(
              `${s.nom} ne sera plus rattachée à cette personne. La société et ses autres associés restent en place.`,
              { titre: "Détacher cette société ?", oui: "Détacher", danger: true },
            ).then((oui) => { if (oui) start(() => detacherAssocie(s.id, contactId)); })}
          />
        ))}
      </div>
      {legacy && !dejaEntite && (
        <div className="cfx-socl-anc">
          <span>
            Sur l&apos;ancienne fiche : <b>{legacy.nom}</b>
            {legacy.siren ? ` · SIREN ${legacy.siren}` : ""}{legacy.poste ? ` · ${legacy.poste}` : ""}
          </span>
          <button type="button" className="mdt-lien"
            onClick={() => start(async () => {
              await creerOuCompleterSociete(
                { nom: legacy.nom, siren: legacy.siren, rcs: legacy.rcs, capital: legacy.capital, siege: legacy.siege, kbis: legacy.kbis, kbisLe: legacy.kbisLe },
                { contactId, fonction: legacy.poste },
              );
            })}>
            Créer sa fiche société
          </button>
        </div>
      )}
      <button type="button" className="fadd" style={{ marginTop: 8 }} onClick={() => setPicker(true)}>
        + Rattacher une société
      </button>
      {picker && (
        <SocietePicker
          titre="Rattacher une société à cette personne"
          associe={{ contactId }}
          demanderFonction
          onAnnuler={() => setPicker(false)}
          onValider={() => setPicker(false)}
        />
      )}
      {question}
    </>
  );
}

function LigneSociete({ contactId, s, onDetacher }: {
  contactId: string; s: SocieteNommee; onDetacher: () => void;
}) {
  const a = s.associes.find((x) => x.contactId === contactId);
  const [fonction, setFonction] = useState(a?.fonction ?? "");
  const [, start] = useTransition();
  const autres = s.associesNommes.filter((x) => x.contactId !== contactId);
  return (
    <div className={`cfx-socl-l${fonction.trim() ? "" : " sans"}`}>
      <Link className="nom" href={`/societe/${s.id}`} title="Ouvrir la fiche de la société">
        {s.nom}
        <i className="det">
          {[sousTitreSociete(s), autres.length ? `avec ${autres.map((x) => x.nom).join(", ")}` : ""]
            .filter(Boolean).join(" · ") || "immatriculation à renseigner"}
        </i>
      </Link>
      <input list={`cfx-fonctions-${s.id}`} value={fonction} placeholder="Fonction — à préciser"
        title="Sa fonction dans cette société : gérant, président, associé, actionnaire…"
        onChange={(e) => setFonction(e.target.value)}
        onBlur={() => {
          if ((fonction.trim() || "") !== (a?.fonction ?? "")) start(() => rattacherAssocie(s.id, contactId, fonction.trim() || undefined));
        }} />
      <datalist id={`cfx-fonctions-${s.id}`}>
        {FONCTIONS_ASSOCIE.map((f) => <option key={f} value={f} />)}
      </datalist>
      <button type="button" className="xdel" title="Détacher cette société" onClick={onDetacher}>✕</button>
    </div>
  );
}

/** Les classes d'enveloppe d'un `Champ` de la fiche : `cfx-r` pour la ligne
 *  (marge, largeur du titre), `cfx-v` parce que l'habillage des cases —
 *  bordure, police — est écrit sur `.cfx-v input` et doit continuer à
 *  s'appliquer. */
/** D'où vient la note affichée : le dernier passage automatique, ou la baisse faite à la main. */
const MOTIFS_NOTE: Record<string, string> = {
  achat: "il a acheté", offre: "il a fait une offre", visite: "une visite",
  "échange": "un échange noté", appel: "le premier appel", "réponse": "il a répondu à un envoi",
};
function origineNote(c: Record<string, unknown>, note: string): string | undefined {
  const jour = (v: unknown) => (typeof v === "string" && v.length >= 10 ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(2, 4)}` : "");
  const b = c.note_baissee as { de?: string; a?: string; le?: string } | undefined;
  if (b?.de && note && note === (b.a ?? note) && note === (typeof c.Note === "string" ? c.Note : "")) {
    return `Baissée à la main de ${b.de} à ${note}${jour(b.le) ? ` le ${jour(b.le)}` : ""} : elle ne remontera pas d'office en ${b.de}.`;
  }
  const a = c.note_auto as { de?: string | null; a?: string; motif?: string; le?: string } | undefined;
  if (!a?.motif || note !== (typeof c.Note === "string" ? c.Note : "")) return undefined;
  const arrivee = a.a ?? ({ achat: "A", offre: "B", visite: "B", appel: "C", "échange": "C", "réponse": "C" } as Record<string, string>)[a.motif];
  if (arrivee !== note) return undefined;
  return `Passée ${a.de ? `de ${a.de} ` : ""}en ${note}${jour(a.le) ? ` le ${jour(a.le)}` : ""} d'office : ${MOTIFS_NOTE[a.motif] ?? a.motif}.`;
}

const LIGNE = "cfx-r cfx-v";

/** Une ligne label + contenu, pour ce qui n'est pas « un titre + une case »
 *  (cases à cocher, pièces jointes, liste de sociétés). */
function Ligne({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="cfx-r">
      <label>{label}</label>
      <div className="cfx-v">{children}</div>
    </div>
  );
}

/** Oui / Non façon BO, avec de vrais boutons radio. */
function Radio({ label, valeur, set }: { label: string; valeur: boolean; set: (v: boolean) => void }) {
  return (
    <div className="cfx-radio">
      <span>{label}</span>
      <span style={{ flex: 1 }} />
      <label><input type="radio" checked={valeur} onChange={() => set(true)} /> Oui</label>
      <label><input type="radio" checked={!valeur} onChange={() => set(false)} /> Non</label>
    </div>
  );
}

/** Pièce jointe Bubble : un clic l'ouvre, elle passe par notre proxy. */
/**
 * Une pièce du dossier client (retour #289).
 *
 * MAV : « quand je clique pour voir la CNI et le Kbis je n'y arrive pas […] il
 * me faudrait également un bouton pour supprimer ou remplacer les documents en
 * question. Pour le Kbis ce serait bien d'écrire la date à laquelle on a
 * déposé le document aussi. »
 *
 * La date n'est pas un détail sur un Kbis : il vaut trois mois. Passé ce
 * délai, la ligne le dit — c'est ce qui évite de partir chez le notaire avec
 * une pièce refusée.
 */
function PieceJointe({ url, contactId, cle, depose }: {
  url: unknown;
  contactId?: string;
  cle?: "cni" | "kbis";
  /** Date de dépôt, telle qu'enregistrée. */
  depose?: unknown;
}) {
  const [pending, start] = useTransition();
  /* L'instant de référence est figé au montage, comme dans l'onglet
     Propositions : un rendu ne doit pas lire l'horloge. */
  const [maintenant] = useState(() => Date.now());
  const href = fichier(url);
  const le = S(depose).slice(0, 10);
  const perime = cle === "kbis" && le
    ? maintenant - new Date(le).getTime() > 92 * 86400000
    : false;

  if (!href) return <span className="cfx-pj vide">Aucun fichier</span>;
  return (
    <span className="cfx-pj-l">
      <a className="cfx-pj" href={href} target="_blank" rel="noreferrer">
        <svg viewBox="0 0 24 24"><path d="M20 11.5 12.6 19a4.5 4.5 0 0 1-6.4-6.4l7.6-7.6a3 3 0 0 1 4.3 4.3l-7.5 7.5a1.5 1.5 0 0 1-2.2-2.1l6.9-6.9" /></svg>
        {nomFichier(url)}
      </a>
      {le && (
        <i className={`cfx-pj-d${perime ? " ko" : ""}`}>
          déposé le {le.split("-").reverse().join("/")}
          {perime && " — plus de 3 mois, à renouveler"}
        </i>
      )}
      {contactId && cle && (
        <button type="button" className="cfx-pj-x" disabled={pending}
          title="Retirer cette pièce de la fiche"
          onClick={() => start(() => retirerPieceContact(contactId, cle))}>
          {pending ? "…" : "Retirer"}
        </button>
      )}
    </span>
  );
}

/** L'ossature commune des onglets : le bouton jaune, puis les cartes.
 *  Les listes longues (146 propositions pour un seul acquéreur) se déroulent
 *  par paquets, comme le défilement infini du BO : afficher tout d'un coup
 *  ferait une page de vingt écrans de haut. */
const PAQUET = 25;

function Onglet({ ajout, href, vide, quoi, entete, pied, cartes, onAjouter }: {
  ajout: string; href: string; vide: boolean; quoi: string;
  entete?: React.ReactNode;
  /** Sous la liste (retour #589 : « Anciennes recherches »). */
  pied?: React.ReactNode;
  cartes: React.ReactNode[];
  /* Retour #336 — « dans la fiche client il y a plein de menus et on peut à
     chaque fois ajouter un immeuble, une recherche, une proposition, une
     visite, une offre, un suivi, et bien il faudrait qu'à chaque fois ce soit
     les mêmes modales que celles de la sticky bar d'actions rapides. »
     Le lien renvoyait vers l'écran de liste, à charge pour l'agent de
     recommencer là-bas — en ayant perdu le contact d'où il partait. Quand une
     modale existe, elle s'ouvre ici, l'acquéreur déjà rempli. */
  onAjouter?: () => void;
}) {
  const [vues, setVues] = useState(PAQUET);
  const feminin = ["visite", "offre", "recherche", "proposition", "question"].includes(quoi);
  const reste = cartes.length - vues;
  return (
    <div className="cfx-liste">
      {onAjouter
        ? <button type="button" className="cfx-add" onClick={onAjouter}>{ajout}</button>
        : <Link className="cfx-add" href={href}>{ajout}</Link>}
      {entete}
      {vide
        ? <div className="fempty">Aucun{feminin ? "e" : ""} {quoi}.</div>
        : cartes.slice(0, vues)}
      {reste > 0 && (
        <button type="button" className="cfx-suite" onClick={() => setVues(vues + PAQUET)}>
          Afficher {Math.min(PAQUET, reste)} {quoi}{Math.min(PAQUET, reste) > 1 ? "s" : ""} de plus
          <i>{reste} restante{feminin ? "s" : ""}</i>
        </button>
      )}
      {pied}
    </div>
  );
}

/* ------------------------------------------------ Onglet Propositions
 *
 * Retours #365 et #366. La carte, la fenêtre de relance et le bouton scindé
 * sont les objets partagés de `components/propositions.tsx` — les mêmes que
 * sur la fiche immeuble (#373).
 */

function OngletPropositions({ d, contactId, nom, email, tel, vignette, note, onAjouter }: {
  d: ContactData; contactId: string; nom: string; email: string; tel?: string;
  vignette: VignetteData; note: string; onAjouter: () => void;
}) {
  const router = useRouter();
  const [maintenant] = useState(() => Date.now());
  const [relance, setRelance] = useState<{ ids: string[] } | null>(null);
  const [rapport, setRapport] = useState<string | null>(null);
  const departVue = useDepartUrl<VuePropositions>("props", "en_cours", VUES_PROPOSITIONS);
  const [vue, setVue] = useState<VuePropositions>(departVue);
  useMemoireUrl("props", vue, "en_cours", { empiler: true, valides: VUES_PROPOSITIONS, sur: setVue });
  const [pending, start] = useTransition();
  const agent = d.agent ? { id: d.agent.id, nom: d.agent.nom, tel: d.agent.tel } : undefined;
  const chemins = [`/contact/${contactId}`];

  /** Les propositions ouvertes, avec leur ancienneté. Un immeuble archivé,
   *  vendu ou retiré n'y est plus : la relance groupée le saute (25/09). */
  const ouvertes = useMemo(
    () => d.propositions
      .filter((p) => !p.refusee && !p.archivee && !p.sousOffre && !p.offre && !p.stop && !STATUTS_CLOS_PROP.has(p.statut ?? "") && p.immeuble)
      .map((p) => ({ p, libelle: p.immeuble!.libelle, jours: joursDepuis(p.depuis, maintenant) })),
    [d.propositions, maintenant],
  );
  const aRelancer = ouvertes.filter((x) => x.jours === undefined || x.jours >= JOURS_RELANCE);

  /** Le message d'une relance : un e-mail pour toutes les propositions retenues. */
  const client = (ids: string[]): ClientRelance => {
    const immeubles: ImmeubleRelance[] = ouvertes
      .filter((x) => ids.includes(x.p.id))
      .map((x) => {
        /* MAV (28/09) : le seul lien admis est celui de transfer.it, s'il est
           valable — plus jamais l'adresse du PDF. Le PDF, lui, est joint. */
        const l = etatLien(x.p.immeuble!.lien, x.p.immeuble!.lienExpireLe);
        return {
          propositionId: x.p.id, immeubleId: x.p.immeuble!.id, libelle: x.p.immeuble!.libelle,
          prix: x.p.immeuble!.prix, resume: x.p.immeuble!.resume, court: x.p.immeuble!.court, jours: x.jours, autresIds: [],
          lien: l?.url, lienPerime: l?.aRemplacer, lienExpireLe: l?.expireLe,
          dossierId: x.p.immeuble!.dossierId, dossierVersion: x.p.immeuble!.dossierVersion,
          pdf: x.p.immeuble!.pdf, pdfNom: x.p.immeuble!.pdfNom,
        };
      });
    return { contactId, nom, email, immeubles, joursMax: Math.max(0, ...immeubles.map((i) => i.jours ?? 999)) };
  };

  /** Envoi direct, sans fenêtre : le message habituel, et le SMS si demandé. */
  const envoyerDirect = (ids: string[], mode: ModeRelance = "email") =>
    start(async () => {
      setRapport(null);
      const c = client(ids);
      if (c.immeubles.length === 0) return;
      /* Sans lien transfer.it valable, la fenêtre le demandait et rien ne
         partait (MAV, 28/09). Revirement (#642, 01/12) : « comme il y a les PJ,
         pas besoin des liens ». L'e-mail seul part avec le PDF du dossier ; un
         SMS, qui ne peut rien joindre, ou un dossier sans PDF ouvrent la fenêtre. */
      if (c.immeubles.some((i) => lienManquant(i) && (mode !== "email" || !i.pdf))) {
        setRelance({ ids });
        setRapport(mode !== "email"
          ? "Le SMS ne peut pas joindre le dossier : indiquez le lien transfer.it dans la fenêtre, ou envoyez l'e-mail seul."
          : "Un dossier n'a ni lien transfer.it valable ni PDF à joindre : indiquez le lien dans la fenêtre, puis envoyez.");
        return;
      }
      const messages: string[] = [];
      try {
        if (mode !== "sms") {
          if (!email) messages.push("Aucune adresse e-mail sur la fiche : la relance ne peut pas partir.");
          else {
            const r = await envoyerRelances(
              [{ contactId, email, objet: objetRelance(c), corps: messageRelance(c, agent), propositionIds: ids, immeubleIds: c.immeubles.map((i) => i.immeubleId) }],
              agent?.id, undefined, chemins,
            );
            messages.push(r.envoyes ? `Relance envoyée à ${email}.` : `Échec : ${r.journal[0] ?? "l'envoi n'est pas parti."}`);
          }
        }
        if (mode !== "email") {
          const s = await relancerParSms([{ contactId, tel, immeubleId: c.immeubles[0].immeubleId, libelle: c.immeubles[0].libelle, propositionIds: ids }], agent?.nom, chemins);
          messages.push(s.envoyes ? `SMS envoyé au ${tel}.` : `SMS non envoyé : ${s.journal[0] ?? ""}`);
        }
      } catch (e) {
        messages.push(`Échec : ${e instanceof Error ? e.message : "l'envoi a échoué."}`);
      }
      setRapport(messages.join(" "));
      router.refresh();
    });

  return (
    <Onglet ajout="+ Ajouter une proposition" href="/propositions" vide={d.propositions.length === 0} quoi="proposition"
      onAjouter={onAjouter}
      entete={(
        <>
          {aRelancer.length > 0 && (
            <div className="cfx-relance">
              <b>⚠ {aRelancer.length} proposition{aRelancer.length > 1 ? "s" : ""} à relancer</b>
              <span style={{ flex: 1 }} />
              <BoutonScinde
                rouge pending={pending}
                onPrincipal={() => envoyerDirect(aRelancer.map((x) => x.p.id))}
                titre="Envoyer la relance habituelle, un seul e-mail pour tous les dossiers"
                menu={[
                  { label: "Modifier le message…", aide: "relire avant d'envoyer", onClick: () => setRelance({ ids: aRelancer.map((x) => x.p.id) }) },
                  { label: "Relancer par e-mail + SMS", onClick: () => envoyerDirect(aRelancer.map((x) => x.p.id), "email_sms") },
                  { label: "Relancer par SMS seul", onClick: () => envoyerDirect(aRelancer.map((x) => x.p.id), "sms") },
                ]}
              >
                Relancer
              </BoutonScinde>
            </div>
          )}
          {rapport && <div className={`cfx-rapport${/Échec|Aucune|non envoyé/.test(rapport) ? " ko" : ""}`}>{rapport}</div>}
          {d.propositions.length > 0 && (
            <div className="prop-barre">
              <VuesPropositions lignes={d.propositions} vue={vue} onVue={setVue} />
            </div>
          )}
          {vue !== "toutes" && !d.propositions.some((p) => categorieProposition(p) === vue) && (
            <div className="fempty">{messageVidePropositions(vue)}</div>
          )}
          {relance && (
            <ModaleRelance
              lignes={ouvertes} ids={relance.ids} client={client} agent={agent} email={email} tel={tel}
              chemins={chemins}
              onFermer={() => setRelance(null)}
              onFait={(msg) => { setRelance(null); setRapport(msg); router.refresh(); }}
            />
          )}
        </>
      )}
      cartes={d.propositions.filter((p) => vue === "toutes" || categorieProposition(p) === vue).map((p) => (
        <CarteProposition
          key={p.id} p={p} contexte={{ contactId }} vignette={vignette} note={note} montrerImmeuble
          jours={joursDepuis(p.depuis, maintenant)}
          onRelancer={(mode) => envoyerDirect([p.id], mode)}
          onRelancerModale={() => setRelance({ ids: [p.id] })}
          onRafraichir={() => router.refresh()}
        />
      ))}
    />
  );
}

/** Une mesure de la carte immeuble : picto + valeur, grisée si absente. */
/**
 * Le commercial qui suit le contact. MAV, 16/11 : « le suivi par, j'aimerais
 * qu'il soit modifiable par moi directement en tant qu'administrateur ». La
 * direction le change d'un menu ; un agent le lit (il ne transfère que SES
 * dossiers, et le serveur le vérifie au point de passage des écritures).
 */
function SuiviPar({ contactId, agent, agents }: {
  contactId: string;
  agent?: ContactData["agent"];
  agents: ContactData["agents"];
}) {
  const { direction } = useSession();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  if (!direction || agents.length === 0) return <span className="cfx-agent">{agent?.nom ?? "Non attribué"}</span>;
  return (
    <>
      <select className="cfx-agent-sel" value={agent?.id ?? ""} disabled={pending} aria-label="Suivi par"
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          setErreur(null);
          start(async () => {
            try { await updateContact(contactId, { SUIVI: v }); router.refresh(); }
            catch (err) { setErreur(err instanceof Error ? err.message : "Le changement a échoué."); }
          });
        }}>
        {!agent?.id && <option value="">Non attribué</option>}
        {agent?.id && !agents.some((a) => a.id === agent.id) && <option value={agent.id}>{agent.nom}</option>}
        {agents.map((a) => <option key={a.id} value={a.id}>{a.nom}</option>)}
      </select>
      {erreur && <span className="cfx-agent-err">{erreur}</span>}
    </>
  );
}

function Mesure({ titre, valeur, d }: { titre: string; valeur?: string; d: string }) {
  return (
    <span className={`cfc-m${valeur ? " on" : ""}`} title={titre}>
      <svg viewBox="0 0 24 24"><path d={d} /></svg>
      {valeur ?? "—"}
    </span>
  );
}

/**
 * « Supprimer ce contact » (MAV, 23/11 : « le formulaire n'est pas complet, la
 * liste déroulante est bizarre ; ça ne supprime pas le client »).
 *
 * Les motifs sont ceux d'un contact — la fenêtre proposait ceux d'un immeuble.
 * Un faux contact ou un essai sans rien d'attaché part à la corbeille ; les
 * autres sortent de la liste et de la recherche, gardés avec leur motif
 * (lib/bo/contact-suppression.ts). Dans les deux cas on revient à la liste :
 * rester sur la fiche laissait croire que rien ne s'était passé.
 */
function Suppression({ id, nom, onClose }: { id: string; nom: string; onClose: () => void }) {
  const [motif, setMotif] = useState(MOTIFS_SUPPRESSION_CONTACT[0]);
  const [pending, start] = useTransition();
  const [retenu, setRetenu] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const router = useRouter();
  if (retenu !== null) {
    return (
      <Modale titre={`${nom} est retiré des listes`} onFermer={() => router.push("/contacts")}
        pied={<><span style={{ flex: 1 }} /><button type="button" className="cfx-b gris" onClick={() => router.push("/contacts")}>Retour aux contacts</button></>}>
        <p className="vit-note" style={{ marginTop: 0 }}>
          La fiche n&apos;est pas partie à la corbeille, parce qu&apos;il lui reste {retenu}.
          Elle est sortie de la liste et de la recherche, ne reçoit plus aucun dossier, et se retrouve sous « Contacts supprimés ».
        </p>
      </Modale>
    );
  }
  return (
    <Modale
      titre={`Supprimer ${nom}`}
      onFermer={onClose}
      pied={
        <>
          {erreur && <span className="cfx-agent-err">{erreur}</span>}
          <span style={{ flex: 1 }} />
          <button type="button" className="cfx-b rouge" disabled={pending}
            onClick={() => start(async () => {
              setErreur(null);
              try {
                const r = await archiverContact(id, motif);
                if (r.retenuPar) setRetenu(r.retenuPar);
                else router.push("/contacts");
              } catch (e) { setErreur(e instanceof Error ? e.message : "La suppression a échoué."); }
            })}>
            {pending ? "Suppression…" : "Supprimer ce contact"}
          </button>
        </>
      }
    >
      <label className="vit-l">
        <span>Motif</span>
        <select value={motif} onChange={(e) => setMotif(e.target.value)}>
          {MOTIFS_SUPPRESSION_CONTACT.map((m) => <option key={m}>{m}</option>)}
        </select>
      </label>
      <p className="vit-note" style={{ marginTop: 10 }}>{annonceSuppression(motif)}</p>
    </Modale>
  );
}


/** Mettre la personne dans la base des particuliers, ou l'en sortir. */
function BoutonParticulier({ id, oui }: { id: string; oui: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" className={`cfx-q part${oui ? " on" : ""}`} disabled={pending}
      title={oui
        ? "Base des particuliers (vente au détail) : il ne reçoit que les lots, jamais une campagne, une salve d'immeuble ni une relance automatique. Gardé trois ans après le dernier échange. Cliquer pour l'en sortir."
        : "Mettre dans la base des particuliers (vente au détail) : il ne recevra plus que les lots."}
      onClick={() => start(async () => { await basculerParticulier(id, !oui); router.refresh(); })}>
      <svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /></svg>
      PARTICULIER
    </button>
  );
}

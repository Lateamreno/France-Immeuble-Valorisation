"use client";

// Écran mandat — cinq onglets, pleine largeur, dans la fiche immeuble.
//
// Ce n'est plus une modale (retour #100) : le rail de droite reste là, on peut
// aller vérifier l'état locatif ou les photos et revenir sans rien perdre.
// L'écran est monté par la page /bien/[id]/mandat/[mid], exactement comme
// l'estimation en cours.
//
// Les cinq onglets suivent la chaîne réelle : QUI signe (Mandants) → QUOI se
// vend (Objet, servi par l'état locatif) → À COMBIEN (Prix) → À QUELLES
// CONDITIONS (Conditions) → et enfin ON ENVOIE (Envoi), verrouillé tant que
// les pièces obligatoires manquent.
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { oublier, useMemoire } from "@/lib/memoire";
import Link from "next/link";
import type { getMandat } from "@/lib/bubble/server";
import { dmy, euros, group, jourIso, S } from "@/lib/format";
import { baremeTexte, plafondTaux, sousMinimum, trancheDe, type Tranche } from "@/lib/bareme";
import { IRREVOC_DEFAUT, IRREVOC_MAX, regimeDe } from "@/lib/bo/mandat-doc";
import { CHARGES_HONOS, TYPES_EXCLU } from "@/lib/referentiels";
import { BarreEnregistrer } from "@/components/barre-enregistrer";
import { Champ } from "@/components/champ";
import { useSession } from "@/components/session";
import { Modale, useQuestion } from "@/components/modale";
import { ContactPicker } from "@/components/contact-picker";
import { VignetteContact, type VignetteData } from "@/components/vignette-contact";
import {
  FONCTIONS_MANDANT, ancrePrix, champsDuDocument, descriptifLegal, lireAvenants, lireMandants, manques, mandantVide, modeVente,
  nomMandant, piecesMandant, prixEnVigueur, publicationWeb, regimeHonoraires, resoudrePrix, synthese, verrou,
  venteDirecteLocataire, REMISE_LOCATAIRE,
  type Avenant, type ChampPrix, type Mandant, type Mode, type Prix, type Societe,
} from "@/lib/mandat";
import { AdresseInput } from "@/components/adresse-input";
import { OngletPrixLots } from "@/components/mandat-lots";
import {
  proprietairesPm, type ProprietairePM, type ResultatProprietaires,
} from "@/lib/bo/proprio-actions";
import {
  cancelMandat, capitalDuSiren, chercherEntreprise, creerAvenantPrix, deposerPieceMandat, envoyerMandatSignature,
  genererAvenant, genererMandat,
  addParcelle, majMandants, mandantDepuisContact, mandatInfosRecues, marquerAvenantEnvoye, marquerAvenantSigne,
  marquerMandatSigne,
  reporterCadastre, retirerAvenant,
  reserveMandatNumero, societesDuBO,
  updateContact, updateMandat,
  type ContactPatch, type EntrepriseTrouvee, type MandantDepuisContact, type MandatPatch, type SocieteConnue,
} from "@/lib/bo/actions";
import { chargerSocietesNommeesDuContact, chercherSocietes, type SocieteTrouvee } from "@/lib/bo/societes-actions";
import { representantDe, type SocieteNommee } from "@/lib/societes";

/**
 * Ce que la fiche contact apporte à une ligne de mandant (retours #133, #287,
 * #289, et le 21/09).
 *
 * Une seule règle pour les deux chemins — le rattachement automatique du
 * propriétaire de la fiche et la sélection à la main d'un contact — parce que
 * les deux en avaient chacun la moitié : le premier remplissait la civilité
 * et les pièces mais ni la naissance, ni l'adresse, ni la société ; le second
 * l'inverse. Résultat, un mandat créé depuis la fiche du bien demandait de
 * retaper ce que la fiche savait.
 *
 * L'identité (civilité, prénom, nom, e-mail) est SERVIE par la fiche : elle
 * s'y affiche en lecture seule, donc elle suit la fiche. Le reste — naissance,
 * adresse, qualité, société, pièces — ne comble que les cases vides : ce qui a
 * été saisi sur cette ligne reste.
 *
 * `basculer` : le contact a une société et la ligne n'en a pas encore — on
 * passe la ligne en personne morale. Seulement quand l'agent vient de choisir
 * ce contact ; le rattachement automatique ne change jamais le type, qui a
 * été décidé à la création du mandat.
 */
function completerDepuisContact(x: Mandant, f: MandantDepuisContact, basculer: boolean): Partial<Mandant> {
  const p: Partial<Mandant> = {};
  /* Retour #367 — « là on ne peut pas changer la civilité ». L'identité se
     corrige donc au mandat aussi : la fiche ne remplit plus que les cases
     vides, comme pour le reste, et l'enregistrement propose de reporter la
     correction sur la fiche (voir `ecartsIdentite`). Sauf quand on vient de
     choisir le contact à la main : là, c'est bien lui qu'on veut. */
  if (f.civilite && (basculer || !x.qualite)) p.qualite = f.civilite;
  if (f.prenom && (basculer || !x.prenom)) p.prenom = f.prenom;
  if (f.nom && (basculer || !x.nom)) p.nom = f.nom;
  if (!x.email && f.email) p.email = f.email;
  if (!x.dateNaissance && f.dateNaissance) p.dateNaissance = f.dateNaissance;
  if (!x.lieuNaissance && f.lieuNaissance) p.lieuNaissance = f.lieuNaissance;
  if (!x.adresse && f.adresse) p.adresse = f.adresse;
  if (!x.fonction && f.fonction) p.fonction = f.fonction;
  if (!x.cni && f.cni) p.cni = f.cni;

  const connues = f.societes ?? [];
  const morale = x.personne === "morale" || (basculer && !x.societe?.nom && connues.length > 0);
  if (morale) {
    /* La société de la ligne : celle qu'elle a, complétée par ce que la fiche
       en sait ; sinon la première de la fiche. */
    const k = (s?: Societe) => (s?.siren ?? "").replace(/\D/g, "") || (s?.nom ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const deLaFiche = x.societe?.nom
      ? connues.find((s) => k(s) === k(x.societe))
      : connues[0];
    if (deLaFiche) {
      const soc: Societe = { ...x.societe };
      let change = false;
      for (const c of ["nom", "siren", "rcs", "siege"] as const) {
        if (!soc[c] && deLaFiche[c]) { soc[c] = deLaFiche[c]; change = true; }
      }
      if (soc.capital === undefined && deLaFiche.capital !== undefined) { soc.capital = deLaFiche.capital; change = true; }
      if (change) p.societe = soc;
      if (!x.representante?.nom && deLaFiche.representante?.nom) p.representante = deLaFiche.representante;
      if (!x.kbis && deLaFiche.kbis) p.kbis = deLaFiche.kbis;
    }
    if (!x.kbis && !p.kbis && f.kbis) p.kbis = f.kbis;
    if (basculer && x.personne !== "morale") p.personne = "morale";
  }
  return p;
}

type Data = NonNullable<Awaited<ReturnType<typeof getMandat>>>;

const num = (v: unknown) => (typeof v === "number" ? v : undefined);
const parse = (s: string) => {
  const n = parseFloat(s.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
};
/** Un montant avec ses milliers espacés, « 66 425 » (MAV, 10/12, #669) ; la
 *  saisie se relit par `parse`, qui ôte les espaces. */
const milliers = (v: unknown): string =>
  typeof v === "number" && Number.isFinite(v)
    ? (Number.isInteger(v) ? group(v) : v.toLocaleString("fr-FR", { maximumFractionDigits: 2 }).replace(/[\u202f\u00a0]/g, " "))
    : typeof v === "string" ? v : "";
const dateInput = (v: unknown) => (typeof v === "string" ? v.slice(0, 10) : "");

/**
 * L'écart entre deux dates, relu comme la durée qu'on avait saisie (#297).
 *
 * La base ne garde que la date d'échéance. Trois mois pleins doivent se
 * réafficher « 3 mois » et non « 92 jours » : c'est la même période, mais pas
 * le même mot, et c'est celui du contrat qui compte. On ne bascule en mois que
 * lorsque la date tombe pile sur un quantième — sinon la conversion mentirait
 * d'un jour ou deux.
 */
function dureeDepuis(
  debut: unknown, echeance: unknown,
): { n: string; unite: "jours" | "mois" } {
  const d0 = dateInput(debut);
  const d1 = dateInput(echeance);
  if (!d0 || !d1) return { n: "3", unite: "mois" };
  const a = new Date(d0);
  const b = new Date(d1);
  for (const mois of [1, 2, 3]) {
    const t = new Date(a);
    t.setMonth(t.getMonth() + mois);
    if (t.toISOString().slice(0, 10) === d1) return { n: String(mois), unite: "mois" };
  }
  const jours = Math.round((b.getTime() - a.getTime()) / 86400000);
  return jours > 0 ? { n: String(jours), unite: "jours" } : { n: "3", unite: "mois" };
}

/* #559 : une durée stockée en jours se relit en mois quand elle tombe juste
   (90 → 3 mois) ; un mois compte trente jours, comme le plafond légal. */
type Unite = "jours" | "mois";
const depuisJours = (j: number): { n: string; u: Unite } =>
  j >= 30 && j % 30 === 0 ? { n: String(j / 30), u: "mois" } : { n: String(j), u: "jours" };
const versJours = (n: string, u: Unite): number | undefined => {
  const v = parse(n);
  return v === undefined ? undefined : u === "mois" ? v * 30 : v;
};

const TABS = ["Mandants", "Objet", "Prix", "Conditions", "Envoi"] as const;
type Tab = (typeof TABS)[number];

/* Un picto par onglet (retour #206 : « des pictos à chaque titre »). Mêmes
   dessins que le rail de la fiche, pour que l'œil retrouve ses repères. */
const IC_TAB: Record<Tab, React.ReactNode> = {
  Mandants: <><circle cx="12" cy="8" r="3.4" /><path d="M5.5 20c.7-4 3.6-5.6 6.5-5.6s5.8 1.6 6.5 5.6" /></>,
  Objet: <><path d="M5 2h11v19h3v2H4v-2h1z" /><path d="M8 6h2M8 10h2M8 14h2M12 6h1M12 10h1M12 14h1" /></>,
  Prix: <><path d="M15 6H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H8" /><path d="M12 3v18" /></>,
  Conditions: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 7l2.6 1.5M17.2 15.5 19.8 17M4.2 17l2.6-1.5M17.2 8.5 19.8 7" /></>,
  Envoi: <><path d="m3 11 18-7-7 18-2.5-7.5z" /><path d="m11.5 14.5 3-6" /></>,
};

/** Initiales d'un agent, comme les pastilles du BO : « Marc-Antoine VOCI » → MAV. */
const initiales = (nom?: string | null) =>
  (nom ?? "")
    .split(/[\s-]+/).filter(Boolean)
    .map((mot) => mot[0]?.toUpperCase() ?? "")
    .join("").slice(0, 3);

/**
 * La durée à afficher à côté du type, en jours.
 *
 * L'exclusif tient son exclusivité sur toute la durée du mandat ; le
 * semi-exclusif porte la sienne dans `durée_exclu_jours`. Le simple n'en a
 * aucune — et n'affiche donc rien plutôt qu'un « (0 j) » trompeur.
 */
const dureeExclu = (m: Record<string, unknown>) => {
  const regime = regimeDe(m);
  if (regime === "simple") return 0;
  if (regime === "exclusif") return Math.round((num(m["durée_tot_month"]) ?? 12) * 30);
  return num(m["durée_exclu_jours"]) ?? 90;
};

/**
 * L'espace de noms de la mémoire d'écran d'un mandat (retour #329).
 *
 * Une clé par mandat : deux mandats ouverts tour à tour ne se marchent pas
 * dessus. Chaque onglet efface sa branche en enregistrant comme en annulant —
 * après quoi c'est la base qui refait foi.
 */
const MEMO = (mandatId: string) => `mdt:${mandatId}`;

export function MandatFiche({ d, bareme, ouvrirAvenant }: {
  d: Data; bareme?: Tranche[];
  /** MAV, 16/12 : le bouton « Avenant de baisse de prix » de l'onglet Mandats
   *  de la fiche arrive ici avec la fenêtre de l'avenant déjà ouverte. */
  ouvrirAvenant?: boolean;
}) {
  const { m, im, lots, agent, vignettes } = d;
  const mandatId = String(m._id);
  const immeubleId = im ? String(im._id) : "";
  /* Retour #329 — « tant qu'on n'a pas cliqué sur annuler ça reste là et on
     peut quand même se balader dans le BO sans perdre les informations. » Le
     mandat vit sur sa propre route : sortir vers le dashboard le démontait et
     jetait la saisie non enregistrée. Chaque onglet range désormais la sienne
     dans la mémoire d'écran, sous la clé du mandat — voir `MEMO` ci-dessous.
     L'onglet ouvert en fait partie : on revient là où on était. */
  const [tab, setTab] = useMemoire<Tab>(`${MEMO(mandatId)}:tab`, "Mandants");
  const avenantDemande = !!ouvrirAvenant && !!S(m.date_signature);
  useEffect(() => { if (avenantDemande) setTab("Prix"); }, [avenantDemande, setTab]);
  /* Retour #229 : « quand j'enregistre, passe pas direct au menu suivant. »
     L'enchaînement automatique venait du #197 — la chaîne des onglets étant le
     déroulé du dossier, on gagnait un clic. À l'usage il dépossède : on
     enregistre souvent pour vérifier ce qu'on vient de saisir, pas pour
     partir. Changer d'onglet redevient un geste de l'agent. */
  const [pending, start] = useTransition();

  const statut = S(m.Statut);
  const numero = S(m.numero);
  /** Le propriétaire de la fiche — mandant par défaut de tout le mandat. */
  const proprietaireId = S(im?.PROPRIETAIRE) || undefined;
  const motifVerrou = verrou(m);
  const locked = motifVerrou !== null;
  /* Retour #211 : l'envoi à la signature annonçait « aucune adresse e-mail sur
     les mandants » alors que la fiche du contact rattaché en portait une. Un
     mandat créé depuis le propriétaire du bien n'a jamais recopié l'adresse —
     seul le rattachement manuel d'un contact le faisait. On la reprend donc de
     la fiche à la lecture : c'est elle qui fait foi, et l'écran cesse de
     réclamer ce qu'il a déjà sous la main. */
  const mandants = useMemo(
    () => lireMandants(m).map((x) => (
      x.email || !x.contactId ? x : { ...x, email: vignettes[x.contactId]?.email || undefined }
    )),
    [m, vignettes],
  );
  const trous = useMemo(
    () => manques(m, mandants, im, d.parcelles),
    [m, mandants, im, d.parcelles],
  );
  const trousPar = (t: Tab) => trous.filter((x) => x.onglet === t).length;

  const act = (fn: () => Promise<unknown>) => start(async () => { await fn(); });

  return (
    <div className="mdt">
      {/* --- Cartouche, repris du BO (retour #205) ---------------------------
          MAV, capture à l'appui : « le cartouche qui va de part en part avec le
          séparateur qui touche les deux sidebars, une première partie avec un
          picto mandat et les initiales de l'agent, une deuxième section avec le
          type de mandat et la durée de l'exclusivité, le badge attente d'infos
          si tout n'est pas rempli, la petite vignette sur le nom du client. »

          Le badge dit l'état réel du dossier et non le statut déclaré : tant
          qu'il manque une pièce ou une donnée de rédaction, « Attente infos » ;
          quand tout est là, « Infos obtenues ». C'est la même liste de manques
          qui alimente les onglets, donc les deux ne peuvent pas se contredire. */}
      <div className="mdt-head">
        {/* Les initiales et la couleur viennent de la table des agents : ce sont
            celles du BO, pas une reconstitution à partir du nom. */}
        <div className="mdt-agent" title={agent?.name ?? "Agent"}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M6 3h8l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" fill="currentColor" stroke="none" />
            <path d="M14 3v4h4" fill="#fff" stroke="none" />
          </svg>
          <b style={agent?.color ? { background: agent.color } : undefined}>
            {agent?.initials || initiales(agent?.name) || "FI"}
          </b>
        </div>

        <div className="mdt-id">
          <span className="t">
            {S(m.Type) || "Vente"} {S(m.Type_exclu)}
            {m.par_lots === true ? " par lots" : dureeExclu(m) ? ` (${dureeExclu(m)} j)` : ""}
          </span>
          <span className={numero ? "n on" : "n"}>{numero ? `# ${numero}` : "Pas de numéro"}</span>
          {euros(m.honos_ttc) && <span className="h">◈ {euros(m.honos_ttc)}</span>}
        </div>

        <div className="mdt-meta">
          <span className={`badge-${trous.length === 0 ? "g" : ["Annulé", "Expiré"].includes(statut) ? "r" : "o"}`}>
            {["Annulé", "Expiré", "Vendu"].includes(statut)
              ? statut
              : trous.length === 0 ? "Infos obtenues" : "Attente infos"}
          </span>
          <span className="dts">{dmy(m.date_effet) ?? "…"} → {dmy(m.date_fin) ?? "…"}</span>
        </div>

        {/* Les deux lignes du BO : qui signe, et sur quoi. */}
        <div className="mdt-liens">
          {mandants.length > 0 && (
            <span className="mdt-l">
              <i>Mandant{mandants.length > 1 ? "s" : ""}</i>
              {/* À défaut de contact propre à la ligne, celui de la fiche :
                  c'est lui le mandant, par construction (retour #205). */}
              {mandants.map((x) => (
                <VignetteContact key={x.uid}
                  v={vignettes[x.contactId ?? proprietaireId ?? ""]}
                  nom={nomMandant(x)} />
              ))}
            </span>
          )}
          {im && (
            <span className="mdt-l">
              <i>Objet du mandat</i>
              <Link className="mdt-obj" href={`/bien/${immeubleId}`}>
                <svg viewBox="0 0 24 24" aria-hidden><path d="M5 2h11v19h3v2H4v-2h1z" /></svg>
                <b>{S(im.adresse_ville)}</b>
                <span>{[S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" ")}</span>
              </Link>
            </span>
          )}
        </div>

        <div className="mdt-act">
          {!numero && <ReserveBtn mandatId={mandatId} immeubleId={immeubleId} />}
          {statut === "Attente infos" && (
            <button className="mdt-go" type="button" disabled={pending || trous.length > 0}
              title={trous.length > 0
                ? `Il manque encore ${trous.length} information${trous.length > 1 ? "s" : ""} — voyez les onglets marqués ⚠`
                : undefined}
              onClick={() => act(() => mandatInfosRecues(mandatId, immeubleId))}>
              <span className="ch">›</span> Infos mandat reçues
            </button>
          )}
          {!["Annulé", "Vendu"].includes(statut) && <CancelBtn mandatId={mandatId} immeubleId={immeubleId} />}
        </div>
      </div>

      {motifVerrou && (
        <div className="mdt-lock">
          {motifVerrou}
          {S(m.pdf_signed) && <a href={S(m.pdf_signed)} target="_blank" rel="noreferrer">Ouvrir l&apos;exemplaire signé</a>}
        </div>
      )}
      {numero && !locked && (
        <div className="mdt-note">
          Numéro <b>{numero}</b> inscrit au registre — il ne peut plus être modifié, ni le mandat supprimé.
        </div>
      )}

      {/* Retour #206 — « pour la progression dans le mandat, tu le mets sur
          toute la largeur entre les deux sidebars, en responsive, avec des
          pictos à chaque titre et une notification quand il manque quelque
          chose à droite du titre ». Le compte de manques est celui des onglets
          eux-mêmes : la pastille dit combien, pas seulement qu'il en reste. */}
      <div className="mdt-tabs bord-a-bord">
        {TABS.map((t) => {
          const n = trousPar(t);
          const bloque = t === "Envoi" && trous.length > 0;
          return (
            <button
              key={t} type="button"
              className={`mdt-tab${tab === t ? " on" : ""}${n > 0 ? " ko" : ""}`}
              onClick={() => setTab(t)}
            >
              <span className="pic"><svg viewBox="0 0 24 24">{IC_TAB[t]}</svg></span>
              <span className="lb">{t}</span>
              {bloque
                ? <span className="lk" title={`${trous.length} information${trous.length > 1 ? "s" : ""} manquante${trous.length > 1 ? "s" : ""}`}>🔒</span>
                : n > 0
                  ? <span className="nb" title={`À compléter : ${trous.filter((x) => x.onglet === t).map((x) => x.label).join(" · ")}`}>{n}</span>
                  : <span className="okv">✓</span>}
            </button>
          );
        })}
      </div>

      <div className="mdt-body">
        {/* Retour #627 : « je ne comprends pas pourquoi j'ai une alerte ici
            alors que tout est rempli ». La pastille comptait sans rien nommer :
            l'onglet dit maintenant ce qu'il attend, en tête. */}
        {tab !== "Envoi" && trousPar(tab) > 0 && (
          <div className="mdt-manque" role="status">
            <b>Il manque dans cet onglet :</b>
            <ul>{trous.filter((x) => x.onglet === tab).map((x) => <li key={x.cle}>{x.label}</li>)}</ul>
          </div>
        )}
        {tab === "Mandants" && (
          <OngletMandants
            mandatId={mandatId} immeubleId={immeubleId} mandants={mandants} locked={locked}
            repris={S(m.repris_de) ? (m.repris_meme_immeuble === true ? "immeuble" : "contact") : undefined}
            adresseImmeuble={im
              ? [S(im.adresse_numero_rue), S(im.adresse_rue), S(im.adresse_zipcode), S(im.adresse_ville)]
                .filter(Boolean).join(" ")
              : undefined}
            vignettes={vignettes} proprietaireId={proprietaireId}
            societeDetentrice={d.societeDetentrice}
          />
        )}
        {tab === "Objet" && (
          <OngletObjet m={m} im={im} lots={lots} parcelles={d.parcelles} geo={d.geo ?? null}
            mandatId={mandatId} immeubleId={immeubleId} locked={locked} />
        )}
        {tab === "Prix" && (m.par_lots === true
          ? <OngletPrixLots m={m} mandatId={mandatId} immeubleId={immeubleId} locked={locked} />
          : <OngletPrix m={m} lots={lots} mandatId={mandatId} immeubleId={immeubleId} locked={locked}
              bareme={bareme} ouvrirAvenant={avenantDemande} />
        )}
        {tab === "Conditions" && (
          <OngletConditions m={m} mandatId={mandatId} immeubleId={immeubleId} locked={locked} />
        )}
        {tab === "Envoi" && (
          <OngletEnvoi m={m} mandants={mandants} trous={trous} agent={agent}
            mandatId={mandatId} immeubleId={immeubleId} onAller={setTab} />
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- Barre bas */

/**
 * Suit ce qui a changé depuis le dernier enregistrement (retours #192/#196).
 *
 * Chaque onglet lui donne l'empreinte de sa saisie. Tant qu'elle correspond à
 * celle qui est en base, le bouton reste gris ; dès qu'elle en diffère il
 * passe au vert, et il y retourne une fois l'enregistrement passé.
 */
function useModifie(empreinte: string) {
  const enregistre = useRef(empreinte);
  // Un rechargement de la fiche (revalidation) rebat la référence.
  const [, forcer] = useState(0);
  const valider = () => { enregistre.current = empreinte; forcer((n) => n + 1); };
  return { modifie: empreinte !== enregistre.current, valider };
}

/* ------------------------------------------------- Onglet 1 · Mandants */

function OngletMandants({
  mandatId, immeubleId, mandants: init, locked, adresseImmeuble,
  vignettes, proprietaireId, repris, societeDetentrice,
}: {
  mandatId: string; immeubleId: string; mandants: Mandant[]; locked: boolean;
  /** D'où viennent les mandants d'un mandat neuf (21/09) : du mandat précédent
   *  de cet immeuble, ou du dernier mandat du propriétaire ailleurs. */
  repris?: "immeuble" | "contact";
  /** L'adresse de l'immeuble : c'est par elle qu'on retrouve le propriétaire. */
  adresseImmeuble?: string;
  /** Cartes de visite chargées avec le mandat (retour #205). */
  vignettes: Record<string, VignetteData>;
  /** Le propriétaire de la fiche : mandant par défaut, plutôt que « aucun ». */
  proprietaireId?: string;
  /** La société qui détient le bien (#489) : sur un mandat neuf, c'est elle
   *  qui signe, représentée par son gérant ou président. */
  societeDetentrice?: SocieteNommee | null;
}) {
  /* Retour #205 : « le contact c'est celui de la fiche du bien, c'est logique ».
     La première ligne adopte donc le propriétaire de la fiche quand elle n'a
     pas déjà le sien — pas seulement à l'affichage : le rattachement est réel,
     sans quoi les pièces déposées resteraient sur le mandat au lieu d'enrichir
     la fiche du client. Les lignes suivantes d'une indivision, elles, se
     désignent à la main : rien ne dit qui elles sont.

     Retour #489 : quand la fiche désigne une société détentrice, le mandat
     neuf part en personne morale, société remplie, représentée par l'associé
     dont la fonction engage la société. */
  const premiereLigne = (): Mandant => {
    const s = societeDetentrice;
    if (!s) return mandantVide(0);
    const rep = representantDe(s);
    const nomRep = rep ? s.associesNommes.find((a) => a.contactId === rep.contactId)?.nom ?? "" : "";
    const [p, ...r] = nomRep.split(" ");
    return {
      ...mandantVide(0),
      personne: "morale",
      societeId: s.id,
      societe: { nom: s.nom, siren: s.siren, rcs: s.rcs, capital: s.capital, siege: s.siege },
      representante: s.representante?.nom ? s.representante : undefined,
      kbis: s.kbis,
      contactId: rep?.contactId,
      prenom: p || undefined,
      nom: r.join(" ") || undefined,
      fonction: rep?.fonction,
    };
  };
  const depart = (init.length ? init : [premiereLigne()]).map((x, i) =>
    i === 0 && !x.contactId && proprietaireId ? { ...x, contactId: proprietaireId } : x);
  const memo = `${MEMO(mandatId)}:mandants`;
  const [rows, setRows] = useMemoire<Mandant[]>(memo, depart);
  const [pending, start] = useTransition();
  const { modifie, valider } = useModifie(JSON.stringify(rows));

  const maj = (uid: string, patch: Partial<Mandant>) =>
    setRows((r) => r.map((x) => (x.uid === uid ? { ...x, ...patch } : x)));
  const supprimer = (uid: string) => setRows((r) => r.filter((x) => x.uid !== uid));

  /* Retour #367 — « quand on enregistre, ça nous dit : attention, vous avez
     modifié des infos sur le propriétaire (lesquelles, avant / après), et ça
     demande si on veut les enregistrer dans la fiche ». On compare donc ce
     qui est saisi sur chaque ligne à ce que la fiche du contact dit
     aujourd'hui, et on pose la question avant d'écrire. */
  const [ecarts, setEcarts] = useState<EcartContact[] | null>(null);
  const enregistrer = async (reporter: boolean, liste: EcartContact[]) => {
    if (reporter) {
      for (const e of liste) {
        await updateContact(e.contactId, Object.fromEntries(e.lignes.map((l) => [l.cle, l.apres])) as ContactPatch);
      }
    }
    await majMandants(mandatId, immeubleId, rows);
    oublier(memo);
    valider();
    setEcarts(null);
  };
  const save = () =>
    start(async () => {
      const liste: EcartContact[] = [];
      /* « M. » et « Monsieur » sont la même civilité : pas d'écart pour ça. */
      const norm = (s?: string) => (s ?? "").trim().toLowerCase()
        .replace(/^m\.$/, "monsieur").replace(/^mme$/, "madame").replace(/^mlle$/, "mademoiselle");
      for (const x of rows) {
        if (!x.contactId) continue;
        const f = await mandantDepuisContact(x.contactId).catch(() => null);
        if (!f) continue;
        const lignes: EcartContact["lignes"] = [];
        const cmp = (champ: string, cle: EcartContact["lignes"][number]["cle"], avant?: string, apres?: string) => {
          if (apres && norm(apres) !== norm(avant)) lignes.push({ champ, cle, avant: avant || "—", apres });
        };
        cmp("Civilité", "Civilité", f.civilite, x.qualite);
        cmp("Prénom", "prénom", f.prenom, x.prenom);
        cmp("Nom", "nom", f.nom, x.nom);
        if (lignes.length) {
          liste.push({
            contactId: x.contactId,
            nom: [f.prenom, f.nom].filter(Boolean).join(" ") || vignettes[x.contactId]?.nom || "le contact",
            lignes,
          });
        }
      }
      if (liste.length) { setEcarts(liste); return; }
      await enregistrer(false, []);
    });

  return (
    <>
      <Titre
        titre={rows.length > 1 ? "Les mandants" : "Le mandant"}
        aide="Le mandant est un contact de la base : le sélectionner évite de ressaisir son état civil. Ce qui est saisi ou corrigé ici — naissance, adresse, qualité, société, pièces — remonte sur sa fiche à l'enregistrement, et repartira de là au mandat suivant."
      />
      {repris && !locked && (
        <div className="mdt-note">
          {repris === "immeuble"
            ? "Mandants repris du mandat précédent de cet immeuble — société, état civil, qualité et pièces. Vérifiez, corrigez ce qui a changé, puis enregistrez."
            : "Mandant repris de son dernier mandat sur un autre immeuble — société, état civil, qualité et pièces. Vérifiez, corrigez ce qui a changé, puis enregistrez."}
        </div>
      )}

      {/* La recherche DGFiP ne sert qu'à trouver un propriétaire qu'on n'a pas.
          Rattaché, la question ne se pose plus : l'encart s'efface (retour
          #205 — « pas besoin de ce bouton alors que c'est déjà le cas »). */}
      {!locked && adresseImmeuble && !rows.some((x) => x.contactId || x.societe?.nom) && (
        <QuiPossede
          adresse={adresseImmeuble}
          onRetenir={(p) => {
            /* On remplit la PREMIÈRE ligne encore vide de société, sinon on en
               ajoute une : deux propriétaires = deux mandants. */
            setRows((r) => {
              const i = r.findIndex((x) => !x.societe?.nom && !x.contactId);
              const garni = (m: Mandant): Mandant => ({
                ...m,
                personne: "morale",
                societe: { ...m.societe, nom: p.denomination, siren: p.siren ?? m.societe?.siren },
                fonction: m.fonction ?? (p.droit.toLowerCase().startsWith("propriétaire") ? undefined : p.droit),
              });
              if (i >= 0) return r.map((m, j) => (j === i ? garni(m) : m));
              return [...r, garni(mandantVide(r.length))];
            });
          }}
        />
      )}

      <div className="mdt-mandants">
        {rows.map((x, i) => (
          <CarteMandant
            key={x.uid} x={x} rang={i + 1} seul={rows.length === 1} locked={locked}
            mandatId={mandatId} immeubleId={immeubleId} adresseImmeuble={adresseImmeuble}
            vignettes={vignettes} proprietaireId={proprietaireId}
            onMaj={(p) => maj(x.uid, p)} onSupprimer={() => supprimer(x.uid)}
          />
        ))}
      </div>

      {!locked && (
        <button type="button" className="mdt-add" onClick={() => setRows((r) => [...r, mandantVide(r.length)])}>
          <svg viewBox="0 0 24 24"><circle cx="10" cy="8" r="3.4" /><path d="M3.5 20c.7-4 3.2-5.6 6.5-5.6M17 12v6M14 15h6" /></svg>
          Ajouter un mandant
        </button>
      )}

      {!locked && (
        <BarreEnregistrer modifie={modifie} pending={pending} onEnregistrer={save}
          onAnnuler={() => setRows(depart)}
          brouillon={{ fiche: mandatId, ecran: "mandat-mandants", etat: rows, base: depart, restaurer: setRows }}>
          {modifie
            ? `${rows.length} mandant${rows.length > 1 ? "s" : ""} — modifications non enregistrées`
            : "Indivision, usufruit et sociétés : autant de lignes que nécessaire"}
        </BarreEnregistrer>
      )}

      {ecarts && (
        <Modale
          titre="Vous avez modifié des informations du contact"
          onFermer={() => setEcarts(null)}
          largeur={560}
          pied={
            <>
              <button className="fadd" type="button" onClick={() => setEcarts(null)}>Annuler</button>
              <span style={{ flex: 1 }} />
              <button className="fadd" type="button" disabled={pending}
                onClick={() => start(() => enregistrer(false, ecarts))}>
                Seulement sur le mandat
              </button>
              <button className="kgo" type="button" disabled={pending}
                onClick={() => start(() => enregistrer(true, ecarts))}>
                <span className="ch">›</span> Enregistrer aussi sur la fiche
              </button>
            </>
          }
        >
          {ecarts.map((e) => (
            <div key={e.contactId} className="mdt-ecart">
              <b>{e.nom}</b>
              <table>
                <thead><tr><th></th><th>Sur la fiche</th><th>Au mandat</th></tr></thead>
                <tbody>
                  {e.lignes.map((l) => (
                    <tr key={l.cle}><td>{l.champ}</td><td className="av">{l.avant}</td><td className="ap">{l.apres}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <div className="asst-note">
            Le mandat garde ce que vous avez saisi. Faut-il aussi corriger la fiche contact, pour que
            le prochain mandat, les propositions et les e-mails repartent de la bonne identité ?
          </div>
        </Modale>
      )}
    </>
  );
}

/** Une identité qui diffère entre une ligne de mandant et la fiche du contact (#367). */
type EcartContact = {
  contactId: string;
  nom: string;
  lignes: { champ: string; cle: "Civilité" | "prénom" | "nom"; avant: string; apres: string }[];
};

/** Une société proposée à la ligne de mandant : celle d'une fiche société
 *  (#489, avec son identifiant et la fonction du contact), ou celle que
 *  l'ancienne fiche contact portait. */
type SocieteChoix = Societe & { entiteId?: string; fonctionAssocie?: string };
const cleChoix = (s: { siren?: string; nom?: string }) =>
  (s.siren ?? "").replace(/\D/g, "") || (s.nom ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

function CarteMandant({
  x, rang, seul, locked, mandatId, immeubleId, adresseImmeuble, vignettes, proprietaireId, onMaj, onSupprimer,
}: {
  x: Mandant; rang: number; seul: boolean; locked: boolean;
  mandatId: string; immeubleId: string; adresseImmeuble?: string;
  /** Cartes de visite chargées avec le mandat (retour #205). */
  vignettes: Record<string, VignetteData>;
  /** Le propriétaire de la fiche : mandant par défaut de la ligne. */
  proprietaireId?: string;
  onMaj: (p: Partial<Mandant>) => void; onSupprimer: () => void;
}) {
  const [picker, setPicker] = useState(false);
  const [, start] = useTransition();
  const morale = x.personne === "morale";

  /* Les sociétés déjà enregistrées sur la fiche du contact (retour #200). On
     ne les demande qu'en personne morale, et seulement quand un contact est
     rattaché : ailleurs, il n'y a rien à proposer.

     Le cache retient POUR QUI il a été rempli, et la liste affichée s'en
     déduit : sans ça, il aurait fallu le vider depuis l'effet, ce qui déclenche
     un rendu en cascade — et, le temps d'un affichage, les sociétés du contact
     précédent se seraient montrées sous le nom du nouveau. */
  const [cache, setCache] = useState<{ id: string; liste: SocieteChoix[] } | null>(null);
  const societesConnues =
    morale && x.contactId && cache?.id === x.contactId ? cache.liste : [];

  /**
   * Ce que la fiche du contact dit AUJOURD'HUI (retours #287 et #289).
   *
   * MAV : « ici j'ai inscrit la civilité du client mais ça ne l'a pas mis dans
   * le mandat, et en plus c'est grisé donc je ne peux pas modifier dans le
   * mandat » ; et « pour les pièces justificatives […] j'aimerais que cela
   * soit également enregistré dans la fiche contact de telle façon qu'on ne
   * nous la redemande pas lorsqu'on remplit à nouveau ».
   *
   * L'identité n'était recopiée qu'au moment du rattachement manuel. Deux trous
   * en découlaient : la première ligne, qui adopte le propriétaire de la fiche
   * toute seule, n'a jamais eu ce moment-là ; et une civilité ajoutée APRÈS
   * n'atteignait jamais le mandat. Comme ces cases sont en lecture seule — leur
   * vérité est sur la fiche contact — elles doivent être SERVIES, pas copiées.
   *
   * Les pièces suivent la même règle quand le mandat n'en a pas : une carte
   * d'identité déjà au coffre ne se redemande pas.
   */
  const contactId = x.contactId;
  useEffect(() => {
    if (!contactId) return;
    let vivant = true;
    /* Les sociétés du contact : ses FICHES société d'abord (#489, avec leur
       identifiant et sa fonction d'associé), puis celles que l'ancienne fiche
       portait et qui n'ont pas encore de fiche. */
    Promise.all([
      mandantDepuisContact(contactId),
      chargerSocietesNommeesDuContact(contactId).catch(() => [] as SocieteTrouvee[]),
    ])
      .then(([f, entites]) => {
        if (!vivant || !f) return;
        const choix: SocieteChoix[] = entites.map((s) => ({
          nom: s.nom, siren: s.siren, rcs: s.rcs, capital: s.capital, siege: s.siege,
          representante: s.representante?.nom ? s.representante : undefined,
          kbis: s.kbis, kbisLe: s.kbisLe,
          entiteId: s.id,
          fonctionAssocie: s.associes.find((a) => a.contactId === contactId)?.fonction,
        }));
        const cles = new Set(choix.map(cleChoix));
        for (const s of f.societes ?? []) if (!cles.has(cleChoix(s))) choix.push(s);
        setCache({ id: contactId, liste: choix });
        const p = completerDepuisContact(x, f, false);
        /* Ne rien appeler quand rien ne change : `onMaj` remonte dans l'état du
           parent, et une mise à jour inconditionnelle relancerait ce même effet
           en boucle. */
        if (Object.keys(p).length) onMaj(p);
      })
      .catch(() => undefined);
    return () => { vivant = false; };
    /* Volontairement calé sur le contact et le type de personne : ce sont eux
       qui changent la réponse (passer en personne morale doit aller chercher
       la société de la fiche). Relire à chaque frappe rejouerait la requête
       pour rien. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactId, x.personne]);

  /* La société choisie dans la liste de la fiche : avec sa holding et son
     Kbis, qui lui appartiennent (retour du 21/09). */
  const choisirSociete = (s: SocieteChoix) => {
    const { representante, kbis, kbisLe: _le, entiteId, fonctionAssocie, ...soc } = s;
    void _le;
    onMaj({
      societe: soc,
      societeId: entiteId,
      representante: representante?.nom ? representante : x.representante,
      kbis: kbis || x.kbis,
      /* La fonction que la fiche société connaît à ce contact devient sa
         qualité au mandat, s'il n'en a pas déjà une. */
      fonction: x.fonction ?? fonctionAssocie,
    });
  };
  /* Une fiche société trouvée par la recherche (#489) : elle vient avec son
     représentant quand la ligne n'a pas encore de contact. */
  const choisirEntite = (s: SocieteTrouvee) => {
    const rep = representantDe(s);
    const nomRep = rep ? s.associesNommes.find((a) => a.contactId === rep.contactId)?.nom ?? "" : "";
    const [p, ...r] = nomRep.split(" ");
    onMaj({
      societe: { nom: s.nom, siren: s.siren, rcs: s.rcs, capital: s.capital, siege: s.siege },
      societeId: s.id,
      representante: s.representante?.nom ? s.representante : x.representante,
      kbis: s.kbis || x.kbis,
      ...(x.contactId
        ? { fonction: x.fonction ?? s.associes.find((a) => a.contactId === x.contactId)?.fonction }
        : rep
          ? { contactId: rep.contactId, prenom: p || undefined, nom: r.join(" ") || undefined, fonction: x.fonction ?? rep.fonction }
          : {}),
    });
  };
  const demande = champsDuDocument(x);

  return (
    <div className="mdt-md">
      <div className="mdt-md-h">
        {/* Retour #205 : « fais peut-être une gélule autour de Mandant 1 pour
            que ça se voie mieux. » */}
        <span className="r gel">{seul ? "Mandant" : `Mandant ${rang}`}</span>
        <div className="seg">
          {(["physique", "morale"] as const).map((p) => (
            <button key={p} type="button" className={x.personne === p ? "on" : undefined}
              disabled={locked} onClick={() => onMaj({ personne: p })}>
              Personne {p}
            </button>
          ))}
        </div>
        <span style={{ flex: 1 }} />
        {!locked && !seul && (
          <button type="button" className="xdel" title="Retirer ce mandant" onClick={onSupprimer}>✕</button>
        )}
      </div>

      {/* Le contact de la ligne (retour #205).
          MAV : « ce que je comprends pas c'est qu'il y a écrit "aucun contact
          rattaché" ; le contact c'est celui de la fiche du bien, c'est logique.
          Pas besoin de ce bouton alors que c'est déjà le cas. » À défaut de
          contact propre à la ligne, on affiche donc celui de la fiche — il est
          le mandant par défaut — et le bouton ne sert plus qu'à en désigner un
          autre, ce qui arrive en indivision. */}
      <div className="mdt-md-ct">
        <VignetteContact
          v={x.contactId ? vignettes[x.contactId] : undefined}
          nom={[x.prenom, x.nom].filter(Boolean).join(" ") || "À désigner"}
          immeuble={adresseImmeuble}
        />
        {x.contactId && x.contactId === proprietaireId && (
          <span className="mdt-md-dft">propriétaire de la fiche</span>
        )}
        {!locked && (
          <button type="button" className="mdt-lien" onClick={() => setPicker(true)}>
            {x.contactId ? "Changer" : "Sélectionner ou créer"}
          </button>
        )}
      </div>

      {picker && (
        <ContactPicker
          titre={morale ? "Sélectionner le représentant" : "Sélectionner le mandant"}
          libelleValider="Rattacher au mandat"
          valeurActuelle={[x.prenom, x.nom].filter(Boolean).join(" ") || undefined}
          onAnnuler={() => setPicker(false)}
          onValider={(c) => {
            const [p, ...r] = (c.nom ?? "").split(" ");
            onMaj({ contactId: c.id, prenom: p, nom: r.join(" ") || undefined, email: c.email });
            setPicker(false);
            /* Le contact sait déjà tout : civilité, naissance, adresse, société.
               On recopie, sans écraser ce qui a été saisi à la main sur cette
               ligne (retour #133). Même règle que le rattachement automatique,
               à un détail près : choisi à la main, un contact qui a une
               société fait passer la ligne en personne morale. */
            start(async () => {
              const f = await mandantDepuisContact(c.id).catch(() => null);
              if (!f) return;
              /* La liste des sociétés se remplit par l'effet ci-dessus, qui
                 relit aussi les fiches société du nouveau contact. */
              const p2 = completerDepuisContact({ ...x, contactId: c.id, email: c.email }, f, true);
              if (Object.keys(p2).length) onMaj(p2);
            });
          }}
        />
      )}

      {/* Retour #205 : « c'est mieux quand c'est sur 3 lignes, tu peux reprendre
          la façon dont c'était affiché sur le BO. » Le BO tenait en identité /
          naissance / adresse ; on garde ce rythme en y logeant les deux cases
          qu'il n'avait pas — la civilité, qui va avec le nom, et la qualité au
          mandat, qui va avec l'état civil. L'adresse prend la ligne entière :
          c'est la plus longue, et la casser en deux la rendait illisible. */}
      <div className="mdt-grid trois">
        {/* Retours #226 et #227 — « quand je mets personne morale ça me propose
            de mettre le mandant, autant pas le mettre ici, on le met après » ;
            « pareil pour la personne physique, on met pas le nom ici, c'est
            après avec les contacts, c'est pas du champ libre ».
            L'identité appartient au contact, pas au mandat : la saisir ici,
            c'est créer un second état civil qui dérive du premier au premier
            mandat suivant. Rattaché, elle s'affiche et se corrige sur la fiche
            du contact ; sans contact, ces cases n'ont rien à montrer. */}
        {/* Retour #367 : la civilité, le prénom et le nom se corrigent ici.
            À l'enregistrement, ce qui diffère de la fiche est rappelé avant /
            après, et on choisit de le reporter sur la fiche ou non. */}
        <Champ libelle="Civilité" className="mdt-ch" htmlFor={`mdt-${x.uid}-civ`}>
          <select id={`mdt-${x.uid}-civ`} className="mi" value={x.qualite ?? ""} disabled={locked}
            onChange={(e) => onMaj({ qualite: e.target.value || undefined })}>
            <option value="">—</option>
            {[...new Set(["Monsieur", "Madame", x.qualite].filter(Boolean))].map((c) => (
              <option key={c} value={c as string}>{c}</option>
            ))}
          </select>
        </Champ>
        <Champ libelle="Prénom" className="mdt-ch" htmlFor={`mdt-${x.uid}-prenom`}>
          <input id={`mdt-${x.uid}-prenom`} className="mi" value={x.prenom ?? ""} disabled={locked}
            placeholder={x.contactId ? "—" : "à reprendre du contact"}
            onChange={(e) => onMaj({ prenom: e.target.value || undefined })} />
        </Champ>
        <Champ libelle="Nom" className="mdt-ch" htmlFor={`mdt-${x.uid}-nom`}>
          <input id={`mdt-${x.uid}-nom`} className="mi maj" value={x.nom ?? ""} disabled={locked}
            placeholder={x.contactId ? "—" : "à reprendre du contact"}
            onChange={(e) => onMaj({ nom: e.target.value || undefined })} />
          {x.contactId && (
            <Link className="mdt-lien" href={`/contact/${x.contactId}`} target="_blank">
              Ouvrir la fiche contact
            </Link>
          )}
        </Champ>

        {/* Retour du 21/09 — « si dans le mandat rédigé il n'y a pas la date de
            naissance ou d'autres informations, on ne les demande pas ». Le
            mandat n'écrit du représentant d'une société que son nom et sa
            qualité : naissance et adresse ne se demandent qu'à la personne
            physique, qui, elle, est désignée par son état civil complet. */}
        {demande.naissance && (
          <Champ libelle="Né(e) le" className="mdt-ch" htmlFor={`mdt-${x.uid}-naissance`}>
            <input id={`mdt-${x.uid}-naissance`} className="mi" type="date" value={jourIso(x.dateNaissance) ?? ""} disabled={locked}
              onChange={(e) => onMaj({ dateNaissance: e.target.value || undefined })} />
          </Champ>
        )}
        {demande.naissance && (
          <Champ libelle="Lieu de naissance" className="mdt-ch">
            {/* Retour #207 : la commune se complète dès les premières lettres,
                sur la même base que l'adresse — gratuite et sans clé. La frappe
                reste libre : on naît aussi hors de France. */}
            <AdresseInput classe="mi" cible="commune" valeur={x.lieuNaissance ?? ""} disabled={locked}
              placeholder="Ville de naissance"
              onSaisie={(v) => onMaj({ lieuNaissance: v || undefined })}
              onChoisir={(a) => onMaj({ lieuNaissance: a.label })} />
          </Champ>
        )}
        <Champ libelle="Qualité au mandat" className="mdt-ch" htmlFor={`mdt-${x.uid}-fonction`}>
          {/* Champ libre avec suggestions : le BO contient « Gérant dûment
              habilité », « Gérant - Associé »… qu'une liste fermée perdrait.
              L'identifiant de la liste porte l'uid du mandant (retour #230) :
              il était fixe, si bien qu'une indivision à deux posait deux
              éléments de même identifiant dans la page — les suggestions du
              second mandant venaient alors de la liste du premier. */}
          <input id={`mdt-${x.uid}-fonction`} className="mi" list={`mdt-fonctions-${x.uid}`} value={x.fonction ?? ""} disabled={locked}
            placeholder={morale ? "Gérant, Président…" : "Propriétaire, Indivisaire…"}
            onChange={(e) => onMaj({ fonction: e.target.value || undefined })} />
          <datalist id={`mdt-fonctions-${x.uid}`}>
            {FONCTIONS_MANDANT.map((f) => <option key={f} value={f} />)}
          </datalist>
        </Champ>

        {demande.adresse ? (
          <Champ libelle="Adresse" className="mdt-ch pleine">
            {/* Adresse géolocalisée : on tape les premières lettres, la Base
                Adresse Nationale complète (retour #134). */}
            <AdresseInput classe="mi" valeur={x.adresse ?? ""} disabled={locked}
              placeholder="N°, rue, code postal, ville"
              onSaisie={(v) => onMaj({ adresse: v || undefined })}
              onChoisir={(a) => onMaj({ adresse: a.label })} />
          </Champ>
        ) : (
          <span className="mdt-hint pleine">
            Le mandat désigne le représentant par son nom et sa qualité, rien d&apos;autre :
            sa date de naissance et son adresse personnelle ne sont pas demandées. La société,
            elle, est désignée par son capital, son immatriculation et son siège.
          </span>
        )}
      </div>

      {morale && (
        <>
          <div className="mdt-sub">La société</div>
          {/* Retour #200, élargi le 21/09 — « qu'on puisse sélectionner une
              société de la fiche contact si jamais on l'a déjà créée pour un
              autre immeuble ». Les sociétés de la fiche se proposent dès la
              première (et plus seulement à partir de deux) : c'est justement
              celle-là qu'on veut retrouver au mandat suivant. */}
          {societesConnues.length > 0 && !locked && (
            <div className="mdt-socs">
              <span className="l">Sociétés de {[x.prenom, x.nom].filter(Boolean).join(" ") || "ce contact"}</span>
              {societesConnues.map((s) => {
                const active = (!!s.entiteId && s.entiteId === x.societeId)
                  || (s.siren && s.siren === x.societe?.siren)
                  || (!!s.nom && s.nom === x.societe?.nom);
                return (
                  <button
                    key={`${s.entiteId ?? ""}-${s.siren ?? ""}-${s.nom ?? ""}`} type="button"
                    className={`mdt-soc-choix${active ? " on" : ""}`}
                    title={active ? "Société retenue pour ce mandat" : "Retenir cette société pour ce mandat"}
                    onClick={() => choisirSociete(s)}
                  >
                    <b>{s.nom}</b>
                    <i>
                      {[s.siren && `SIREN ${s.siren}`, s.fonctionAssocie, s.representante?.nom && `via ${s.representante.nom}`,
                        s.kbis && "Kbis au coffre", s.entiteId ? "fiche société" : "ancienne fiche"]
                        .filter(Boolean).join(" · ") || "à compléter"}
                    </i>
                  </button>
                );
              })}
            </div>
          )}
          {!locked && (
            <ChercheSociete
              onChoisirEntite={choisirEntite}
              onChoisirConnue={(k) => {
                choisirSociete(k.societe);
                /* Une société d'une autre fiche, sur une ligne sans contact :
                   son représentant vient avec elle. */
                if (!x.contactId) onMaj({ contactId: k.contactId });
              }}
              onChoisir={(e) => {
                const soc: Societe = {
                  ...x.societe,
                  nom: e.nom,
                  siren: e.siren,
                  siege: e.siege ?? x.societe?.siege,
                  /* Retour #208 : le greffe se déduit du siège, l'annuaire des
                     entreprises ne le sert pas. Pré-remplissage seulement — on
                     n'écrase pas un greffe déjà saisi. */
                  rcs: x.societe?.rcs ?? e.rcs,
                };
                onMaj({ societe: soc });
                /* Le capital vient du registre national, qui demande un compte :
                   il arrive après coup, et seulement si la case est vide. Sans
                   identifiants configurés, rien ne remonte et le champ reste à
                   saisir — c'était le cas jusqu'ici. */
                if (soc.capital === undefined && e.siren) {
                  start(async () => {
                    const c = await capitalDuSiren(e.siren).catch(() => undefined);
                    if (c !== undefined) onMaj({ societe: { ...soc, capital: c } });
                  });
                }
              }}
            />
          )}
          <div className="mdt-grid">
            <Champ libelle="Raison sociale" className="mdt-ch lg" htmlFor={`mdt-${x.uid}-soc-nom`}>
              <input id={`mdt-${x.uid}-soc-nom`} className="mi maj" value={x.societe?.nom ?? ""} disabled={locked}
                onChange={(e) => onMaj({ societe: { ...x.societe, nom: e.target.value || undefined } })} />
              {/* Retour #290 — « quand on trouve la société en question, ce
                  serait bien que tu nous mettes un lien à côté de telle façon
                  qu'on puisse ouvrir Pappers sur la page de la société
                  concernée. Ça nous permettra d'avoir les infos sur le
                  capital. » Le SIREN ouvre la fiche exacte ; à défaut on lance
                  la recherche sur la raison sociale, ce qui reste un clic de
                  moins que de retaper le nom. */}
              {(x.societe?.siren || x.societe?.nom) && (
                <a className="mdt-lien" target="_blank" rel="noreferrer"
                  href={x.societe?.siren
                    ? `https://www.pappers.fr/entreprise/${x.societe.siren.replace(/\D/g, "")}`
                    : `https://www.pappers.fr/recherche?q=${encodeURIComponent(x.societe!.nom!)}`}>
                  Ouvrir sur Pappers ↗
                </a>
              )}
            </Champ>
            <Champ libelle="SIREN" className="mdt-ch" htmlFor={`mdt-${x.uid}-soc-siren`}>
              <input id={`mdt-${x.uid}-soc-siren`} className="mi" value={x.societe?.siren ?? ""} disabled={locked} inputMode="numeric"
                onChange={(e) => onMaj({ societe: { ...x.societe, siren: e.target.value || undefined } })} />
            </Champ>
            <Champ libelle="RCS" className="mdt-ch" htmlFor={`mdt-${x.uid}-soc-rcs`}>
              <input id={`mdt-${x.uid}-soc-rcs`} className="mi" value={x.societe?.rcs ?? ""} disabled={locked}
                onChange={(e) => onMaj({ societe: { ...x.societe, rcs: e.target.value || undefined } })} />
            </Champ>
            <Champ libelle="Capital (€)" className="mdt-ch" htmlFor={`mdt-${x.uid}-soc-capital`}>
              <input id={`mdt-${x.uid}-soc-capital`} className="mi" value={milliers(x.societe?.capital)} disabled={locked} inputMode="numeric"
                onChange={(e) => onMaj({ societe: { ...x.societe, capital: parse(e.target.value) } })} />
            </Champ>
            <Champ libelle="Siège social" className="mdt-ch lg">
              {/* Même champ que l'adresse du mandant (retour #136). */}
              <AdresseInput classe="mi" valeur={x.societe?.siege ?? ""} disabled={locked}
                placeholder="N°, rue, code postal, ville"
                onSaisie={(v) => onMaj({ societe: { ...x.societe, siege: v || undefined } })}
                onChoisir={(a) => onMaj({ societe: { ...x.societe, siege: a.label } })} />
            </Champ>
          </div>

          {/* Retour #292 — « il se peut qu'une société soit représentée par une
              société elle-même représentée par une personne physique, c'est le
              cas des holdings ; il faudrait donc pouvoir intégrer ce cas de
              figure. » On ne l'ouvre qu'à la demande : la grande majorité des
              mandats n'a pas d'étage intermédiaire, et quatre cases de plus
              par défaut se rempliraient de travers. */}
          <label className="mdt-holding">
            <input type="checkbox" disabled={locked} checked={!!x.representante}
              onChange={(e) => onMaj({ representante: e.target.checked ? {} : undefined })} />
            <span>
              <b>Cette société est représentée par une autre société</b>
              <i>
                Le cas des holdings : la personne physique désignée plus haut représente alors
                la société ci-dessous, qui représente elle-même la mandante. Le mandat écrit la
                chaîne complète.
              </i>
            </span>
          </label>
          {x.representante && (
            <div className="mdt-grid">
              <Champ libelle="Société représentante" className="mdt-ch lg" htmlFor={`mdt-${x.uid}-rep-nom`}>
                <input id={`mdt-${x.uid}-rep-nom`} className="mi maj" value={x.representante.nom ?? ""} disabled={locked}
                  onChange={(e) => onMaj({ representante: { ...x.representante, nom: e.target.value || undefined } })} />
                {(x.representante.siren || x.representante.nom) && (
                  <a className="mdt-lien" target="_blank" rel="noreferrer"
                    href={x.representante.siren
                      ? `https://www.pappers.fr/entreprise/${x.representante.siren.replace(/\D/g, "")}`
                      : `https://www.pappers.fr/recherche?q=${encodeURIComponent(x.representante.nom!)}`}>
                    Ouvrir sur Pappers ↗
                  </a>
                )}
              </Champ>
              <Champ libelle="SIREN" className="mdt-ch" htmlFor={`mdt-${x.uid}-rep-siren`}>
                <input id={`mdt-${x.uid}-rep-siren`} className="mi" value={x.representante.siren ?? ""} disabled={locked} inputMode="numeric"
                  onChange={(e) => onMaj({ representante: { ...x.representante, siren: e.target.value || undefined } })} />
              </Champ>
              <Champ libelle="RCS" className="mdt-ch" htmlFor={`mdt-${x.uid}-rep-rcs`}>
                <input id={`mdt-${x.uid}-rep-rcs`} className="mi" value={x.representante.rcs ?? ""} disabled={locked}
                  onChange={(e) => onMaj({ representante: { ...x.representante, rcs: e.target.value || undefined } })} />
              </Champ>
              <Champ libelle="Capital (€)" className="mdt-ch" htmlFor={`mdt-${x.uid}-rep-capital`}>
                <input id={`mdt-${x.uid}-rep-capital`} className="mi" value={milliers(x.representante.capital)} disabled={locked} inputMode="numeric"
                  onChange={(e) => onMaj({ representante: { ...x.representante, capital: parse(e.target.value) } })} />
              </Champ>
              <Champ libelle="Siège social" className="mdt-ch lg">
                <AdresseInput classe="mi" valeur={x.representante.siege ?? ""} disabled={locked}
                  placeholder="N°, rue, code postal, ville"
                  onSaisie={(v) => onMaj({ representante: { ...x.representante, siege: v || undefined } })}
                  onChoisir={(a) => onMaj({ representante: { ...x.representante, siege: a.label } })} />
              </Champ>
            </div>
          )}
        </>
      )}

      <div className="mdt-sub">Pièces justificatives</div>
      <div className="mdt-pieces">
        {piecesMandant(x).map((p) => (
          <Piece
            key={p.cle} label={p.label} url={p.url} locked={locked}
            mandatId={mandatId} immeubleId={immeubleId} cle={p.cle} contactId={x.contactId}
            mandantUid={x.uid}
            onDepose={(url) => onMaj({ [p.cle]: url } as Partial<Mandant>)}
          />
        ))}
      </div>
      {!x.contactId && (
        <div className="mdt-hint">
          Rattachez un contact avant de déposer les pièces : sans lui, elles restent sur ce mandat
          au lieu d&apos;enrichir la fiche du client.
        </div>
      )}
    </div>
  );
}

/**
 * « Qui possède cet immeuble ? » (retour #135)
 *
 * Quand le propriétaire est une personne morale, la DGFiP le publie : le
 * fichier des locaux des personnes morales donne, adresse par adresse, la
 * société détentrice, son SIREN et la nature de son droit. On part de
 * l'adresse de l'immeuble — elle est déjà dans la fiche — et on propose ce
 * qu'on trouve.
 *
 * Les personnes physiques n'y sont pas : un immeuble détenu par un particulier
 * ou une indivision familiale ne rend rien, et c'est normal. On le dit plutôt
 * que de laisser croire à une panne.
 */
function QuiPossede({ adresse, onRetenir }: {
  adresse: string;
  onRetenir: (p: ProprietairePM) => void;
}) {
  const [res, setRes] = useState<ResultatProprietaires | null>(null);
  const [pending, start] = useTransition();
  const [pris, setPris] = useState<string[]>([]);

  const chercher = () =>
    start(async () => {
      setPris([]);
      setRes(await proprietairesPm(adresse).catch(() => ({ ok: false as const, erreur: "Recherche impossible." })));
    });

  return (
    <div className="mdt-qp">
      <div className="mdt-qp-h">
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M3 10.5 12 4l9 6.5" /><path d="M5 10v10h14V10" /><path d="M10 20v-6h4v6" />
        </svg>
        <span>
          <b>Qui possède cet immeuble ?</b>
          <i>{adresse}</i>
        </span>
        <button type="button" className="fadd" disabled={pending} onClick={chercher}>
          {pending ? "Recherche…" : res ? "Relancer" : "Chercher le propriétaire"}
        </button>
      </div>

      {res && !res.ok && <div className="mdt-qp-v">{res.erreur}</div>}
      {res?.ok && res.liste.length === 0 && (
        <div className="mdt-qp-v">
          Aucune société propriétaire d&apos;immeuble à cette adresse — donc un particulier ou une
          indivision familiale, les seuls que le fichier public n&apos;a pas le droit de nommer.
          Les adresses où les sociétés ne détiennent qu&apos;un local (un studio, une boutique, une
          maison) sont écartées de la base : ce ne sont pas des immeubles.
        </div>
      )}
      {res?.ok && res.liste.length > 0 && res.lecture && (
        <div className="mdt-qp-lect">{res.lecture}</div>
      )}
      {res?.ok && res.liste.length > 0 && (
        <div className="mdt-qp-l">
          {res.liste.map((p) => {
            const cle = `${p.siren ?? p.denomination}|${p.droit}`;
            return (
              <div key={cle} className="mdt-qp-it">
                <b>{p.denomination}</b>
                <span>
                  {[
                    `${p.locaux} local${p.locaux > 1 ? "ux" : ""}`,
                    p.droit,
                    p.forme,
                    p.siren ? `SIREN ${p.siren}` : "sans SIREN au cadastre",
                    p.numero ? `n° ${p.numero}` : "",
                  ].filter(Boolean).join(" · ")}
                </span>
                <button type="button" className="fadd" disabled={pris.includes(cle)}
                  onClick={() => { onRetenir(p); setPris((v) => [...v, cle]); }}>
                  {pris.includes(cle) ? "✓ Repris" : "Le mettre en mandant"}
                </button>
              </div>
            );
          })}
          <span className="src">
            Fichier des locaux des personnes morales (DGFiP, millésime {res.millesime}) — les
            particuliers en sont exclus par construction, et un propriétaire a pu vendre depuis.
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Recherche de la société dans l'annuaire des entreprises (retour #135).
 *
 * MAV demandait à retrouver le propriétaire d'un immeuble par son adresse :
 * ça, l'open data ne le donne pas — le fichier des propriétaires est fiscal et
 * fermé. Ce qui est ouvert, c'est l'entreprise : on tape le nom ou le SIREN et
 * la raison sociale, le SIREN et le siège se remplissent seuls. Restent le
 * capital et le RCS, qui viennent du registre du commerce.
 */
function ChercheSociete({ onChoisir, onChoisirConnue, onChoisirEntite }: {
  onChoisir: (e: EntrepriseTrouvee) => void;
  /** Une société déjà enregistrée dans le BO, sur une fiche contact (21/09). */
  onChoisirConnue?: (k: SocieteConnue) => void;
  /** Une FICHE société du BO (#489), avec ses associés. */
  onChoisirEntite?: (s: SocieteTrouvee) => void;
}) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<EntrepriseTrouvee[]>([]);
  const [connues, setConnues] = useState<SocieteConnue[]>([]);
  const [entites, setEntites] = useState<SocieteTrouvee[]>([]);
  const [cherche, setCherche] = useState(false);
  const [vide, setVide] = useState(false);

  useEffect(() => {
    const t = q.trim();
    const timer = setTimeout(() => {
      if (t.length < 3) { setRes([]); setConnues([]); setEntites([]); setVide(false); setCherche(false); return; }
      setCherche(true);
      /* Trois sources, les nôtres d'abord : les fiches société (#489), puis
         les sociétés des anciennes fiches contact (21/09) — elles arrivent
         avec leur capital, leur RCS, leur holding et leur Kbis —, et enfin
         l'annuaire public, qui ne connaît ni les uns ni les autres. */
      Promise.all([
        onChoisirEntite ? chercherSocietes(t).catch(() => [] as SocieteTrouvee[]) : Promise.resolve([] as SocieteTrouvee[]),
        onChoisirConnue ? societesDuBO(t).catch(() => [] as SocieteConnue[]) : Promise.resolve([] as SocieteConnue[]),
        chercherEntreprise(t).catch(() => [] as EntrepriseTrouvee[]),
      ])
        .then(([e, k, r]) => {
          const dejaE = new Set(e.map((x) => (x.siren ?? "").replace(/\D/g, "")).filter(Boolean));
          const nomsE = new Set(e.map((x) => x.nom.toUpperCase().replace(/[^A-Z0-9]/g, "")));
          const k2 = k.filter((x) => !dejaE.has((x.societe.siren ?? "").replace(/\D/g, "")) && !nomsE.has((x.societe.nom ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "")));
          const deja = new Set([...dejaE, ...k2.map((x) => (x.societe.siren ?? "").replace(/\D/g, ""))].filter(Boolean));
          const reste = r.filter((x) => !deja.has(x.siren.replace(/\D/g, "")));
          setEntites(e); setConnues(k2); setRes(reste); setVide(e.length === 0 && k2.length === 0 && reste.length === 0);
        })
        .finally(() => setCherche(false));
    }, t.length < 3 ? 0 : 350);
    return () => clearTimeout(timer);
  }, [q, onChoisirConnue, onChoisirEntite]);

  const fermer = () => { setQ(""); setRes([]); setConnues([]); setEntites([]); };

  return (
    <div className="mdt-soc">
      <label className="mdt-soc-q">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m21 21-4-4" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Rechercher la société — raison sociale ou SIREN" />
        {cherche && <i>…</i>}
      </label>
      {(entites.length > 0 || connues.length > 0 || res.length > 0) && (
        <div className="mdt-soc-l">
          {entites.length > 0 && <span className="src haut">Fiches société du BO</span>}
          {entites.map((s) => (
            <button key={`ent-${s.id}`} type="button"
              onClick={() => { onChoisirEntite?.(s); fermer(); }}>
              <b>{s.nom}</b>
              <span>
                {[s.siren && `SIREN ${s.siren}`, s.siege,
                  s.associesNommes.length
                    ? s.associesNommes.map((a) => `${a.nom}${a.fonction ? ` (${a.fonction.toLowerCase()})` : ""}`).join(", ")
                    : "aucun associé rattaché",
                  s.kbis && "Kbis au coffre"].filter(Boolean).join(" · ")}
              </span>
            </button>
          ))}
          {connues.length > 0 && <span className="src haut">Déjà dans le BO — sur une fiche contact</span>}
          {connues.map((k) => (
            <button key={`bo-${k.contactId}-${k.societe.siren ?? k.societe.nom}`} type="button"
              onClick={() => { onChoisirConnue?.(k); fermer(); }}>
              <b>{k.societe.nom}</b>
              <span>
                {[k.societe.siren && `SIREN ${k.societe.siren}`, k.societe.siege, `fiche de ${k.contactNom}`,
                  k.societe.kbis && "Kbis au coffre"].filter(Boolean).join(" · ")}
              </span>
            </button>
          ))}
          {res.length > 0 && (entites.length > 0 || connues.length > 0) && <span className="src haut">Annuaire des entreprises</span>}
          {res.map((e) => (
            <button key={e.siren} type="button"
              onClick={() => { onChoisir(e); fermer(); }}>
              <b>{e.nom}</b>
              <span>{[e.forme, `SIREN ${e.siren}`, e.siege].filter(Boolean).join(" · ")}</span>
            </button>
          ))}
          <span className="src">Annuaire des entreprises — données publiques INSEE / INPI</span>
        </div>
      )}
      {vide && q.trim().length >= 3 && !cherche && (
        <div className="mdt-soc-v">Aucune société trouvée — la saisie reste possible ci-dessous.</div>
      )}
    </div>
  );
}

function Piece({
  label, url, locked, mandatId, immeubleId, cle, contactId, onDepose, mandantUid,
}: {
  label: string; url?: string; locked: boolean; mandatId: string; immeubleId: string;
  cle: "cni" | "kbis" | "titre"; contactId?: string; onDepose: (url: string) => void;
  /** Le mandant concerné : le serveur en a besoin pour ranger la pièce. */
  mandantUid?: string;
}) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  const choisir = (f: File | undefined) => {
    if (!f) return;
    start(async () => {
      setErr(null);
      const fd = new FormData();
      fd.set("file", f);
      const r = await deposerPieceMandat(mandatId, immeubleId, cle, contactId, fd, mandantUid);
      if (r.ok) onDepose(r.url);
      else setErr(r.message);
    });
  };

  /* Retour #205 : « il faut qu'on puisse cliquer partout sur ce bouton et ça
     ouvre la fenêtre pour ajouter le document ». La ligne entière est donc un
     <label> : viser le petit « Déposer » n'était pas raisonnable. Le lien
     « Ouvrir » reste seul à faire autre chose — il sort du label pour que le
     clic dessus n'ouvre pas le sélecteur de fichiers. */
  const contenu = (
    <>
      <span className="ic">
        {url ? (
          <svg viewBox="0 0 24 24"><path d="m5 13 4 4L19 7" /></svg>
        ) : (
          <svg viewBox="0 0 24 24"><path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z" /><path d="M14 3v4h4" /></svg>
        )}
      </span>
      <span className="l">{label}</span>
      {!url && <span className="mq">manquante</span>}
    </>
  );

  return (
    <div className={`mdt-pc${url ? " ok" : ""}`}>
      {locked ? (
        <span className="mdt-pc-in">{contenu}</span>
      ) : (
        <label className={`mdt-pc-in cliquable${pending ? " off" : ""}`}>
          {contenu}
          <span className="mdt-up">{pending ? "Envoi…" : url ? "Remplacer" : "Déposer"}</span>
          <input type="file" accept="image/*,application/pdf" disabled={pending}
            onChange={(e) => choisir(e.target.files?.[0])} />
        </label>
      )}
      {url && <a className="mdt-lien" href={url} target="_blank" rel="noreferrer">Ouvrir</a>}
      {err && <span className="er">{err}</span>}
    </div>
  );
}

/**
 * « Remplir automatiquement les parcelles », depuis le mandat (retour #296).
 *
 * Le cadastre de l'IGN dit quelle parcelle contient le point d'adresse. On
 * écrit le résultat sur la FICHE du bien, jamais sur le mandat : c'est
 * Emplacement qui fait foi (#202), et le mandat le relit aussitôt.
 */
function RemplirParcelles({ immeubleId, lat, lon }: {
  immeubleId: string; lat: number; lon: number;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  const chercher = () =>
    start(async () => {
      setMsg(null);
      try {
        const r = await fetch(`/api/cadastre?lat=${lat}&lon=${lon}`);
        const d = (await r.json()) as {
          parcelles?: { ref: string; superficie?: number; idu?: string }[];
        };
        const liste = d.parcelles ?? [];
        if (liste.length === 0) {
          setMsg("Le cadastre ne rend aucune parcelle sous cette adresse.");
          return;
        }
        for (const p of liste) {
          await addParcelle(immeubleId, {
            ref_cadastre: p.ref, superficie: p.superficie, idu: p.idu,
          });
        }
        setMsg(`${liste.length} parcelle${liste.length > 1 ? "s" : ""} ajoutée${liste.length > 1 ? "s" : ""} à la fiche.`);
      } catch {
        setMsg("Le cadastre n'a pas répondu — à saisir à la main.");
      }
    });

  return (
    <>
      <button type="button" className="terr-auto petit" disabled={pending} onClick={chercher}>
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M12 3v4M12 17v4M3 12h4M17 12h4" /><circle cx="12" cy="12" r="3.4" />
        </svg>
        {pending ? "Recherche au cadastre…" : "Remplir automatiquement les parcelles"}
      </button>
      {msg && <span className="mdt-hint">{msg}</span>}
    </>
  );
}

/* ---------------------------------------------------- Onglet 2 · Objet */

function OngletObjet({
  m, im, lots, parcelles, geo, mandatId, immeubleId, locked,
}: {
  m: Record<string, unknown>; im: Record<string, unknown> | null; lots: Record<string, unknown>[];
  /** Parcelles déjà connues de l'onglet Emplacement (retour #202). */
  parcelles: Record<string, unknown>[];
  /** Le point géocodé de l'immeuble : il ouvre le remplissage automatique. */
  geo: { lat: number; lon: number } | null;
  mandatId: string; immeubleId: string; locked: boolean;
}) {
  const [pending, start] = useTransition();
  const s = useMemo(() => synthese(lots), [lots]);

  /* Retour #202 — « si elles sont remplies dans Emplacement alors c'est bloqué
     ici ; si c'est vide dans Emplacement on peut remplir et ça remplit l'info
     dans Emplacement ». Une parcelle n'a qu'un seul propriétaire de la vérité,
     et c'est la fiche du bien. Le mandat la lit quand elle existe, la saisit
     quand elle manque, ne la contredit jamais. */
  const refsEmplacement = useMemo(
    () => parcelles.map((p) => S(p.ref_cadastre).trim()).filter(Boolean).join(", "),
    [parcelles],
  );
  const cadVerrouille = refsEmplacement !== "";

  /* Retour #209 — « il y a la surface du terrain qui est déjà rentrée dans le
     terrain dans Emplacement, donc elle devrait apparaître ». Même doctrine
     que la référence cadastrale (#202) : la fiche du bien fait foi. Emplacement
     la tient de la somme des superficies de parcelles, à défaut du champ de
     l'immeuble — on la lit dans cet ordre, sans quoi le mandat afficherait une
     surface que la fiche a déjà remplacée. */
  const surfaceEmplacement = useMemo(() => {
    const somme = parcelles.reduce((t, p) => t + (num(p.superficie) ?? 0), 0);
    return somme || num(im?.ter_surface) || undefined;
  }, [parcelles, im]);
  const terrainVerrouille = surfaceEmplacement !== undefined;

  const memo = `${MEMO(mandatId)}:objet`;
  const [cad, setCad] = useMemoire(`${memo}:cad`, refsEmplacement || S(m.ref_cadastre));
  const [terrain, setTerrain] = useMemoire(`${memo}:terrain`, S(surfaceEmplacement ?? num(m.surface_terrain)));

  /* Retour #296 — « quand j'ai rentré les parcelles en automatique dans
     Emplacement, ça ne l'a pas rentré quand j'y suis allé depuis la sidebar,
     mais ça a bien fonctionné en faisant précédent-suivant, c'est bizarre. »
     Rien de bizarre en fait : les deux cases étaient initialisées AU MONTAGE.
     Passer par précédent-suivant remontait l'onglet, donc relisait la fiche ;
     y arriver par le rail réutilisait le composant, qui gardait ce qu'il avait
     lu la première fois — c'est-à-dire vide. On se recale donc pendant le
     rendu, sans écraser une frappe en cours : la valeur ne bouge que si celle
     de la fiche a changé ET qu'on affichait encore l'ancienne. */
  const servi = `${refsEmplacement}|${S(surfaceEmplacement)}`;
  const [vuServi, setVuServi] = useState(servi);
  if (vuServi !== servi) {
    const [refAvant, surfAvant] = vuServi.split("|");
    setVuServi(servi);
    if (refsEmplacement && cad === refAvant) setCad(refsEmplacement);
    if (surfaceEmplacement !== undefined && terrain === surfAvant) {
      setTerrain(S(surfaceEmplacement));
    }
  }
  const auto = useMemo(
    () => descriptifLegal(im ?? {}, lots, cad || undefined, parse(terrain)),
    [im, lots, cad, terrain],
  );
  const dejaEcrit = S(m.description);
  /* Retour #490 — « je veux que le descriptif porté au mandat soit un
     descriptif vraiment fait pour le mandat ; celui du dossier de l'immeuble ne
     correspond pas ». Bubble recopie le descriptif commercial de l'immeuble
     dans le mandat à sa création : ce texte-là n'est pas une rédaction à la
     main, il ne doit pas verrouiller l'écran en mode libre. On le reconnaît à
     ce qu'il est celui de la fiche (ou commence comme lui), et le mandat
     repart alors sur le descriptif légal, rédigé depuis l'état locatif. */
  const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
  const descFiche = norm(S(im?.descriptif));
  const vientDeLaFiche = !!dejaEcrit && descFiche.length > 40
    && (norm(dejaEcrit) === descFiche || descFiche.startsWith(norm(dejaEcrit).slice(0, 60)));
  const [libre, setLibre] = useMemoire(`${memo}:libre`, !!dejaEcrit && dejaEcrit !== auto && !vientDeLaFiche);
  const [desc, setDesc] = useMemoire(`${memo}:desc`, dejaEcrit || auto);
  const texte = libre ? desc : auto;

  /* Retour #231 : « dans l'objet il y a une notif disant qu'il manque quelque
     chose, mais tout est rempli. » Le descriptif était le coupable : l'écran
     affichait le texte rédigé automatiquement, mais la base restait vide tant
     qu'on n'avait pas cliqué Enregistrer — l'agent voyait un onglet complet et
     un compteur qui disait le contraire. Le texte étant déterministe et de
     toute façon celui que le mandat portera, on l'inscrit dès qu'il manque :
     l'écran et la base disent enfin la même chose. */
  const [pose, setPose] = useState(false);
  useEffect(() => {
    if (pose || locked || dejaEcrit || !auto || !im) return;
    setPose(true);
    start(async () => { await updateMandat(mandatId, immeubleId, { description: auto }); });
  }, [pose, locked, dejaEcrit, auto, im, mandatId, immeubleId, start]);
  const { modifie, valider } = useModifie(JSON.stringify([cad, terrain, libre, desc]));
  const annuler = () => {
    oublier(`${memo}:`);
    setCad(refsEmplacement || S(m.ref_cadastre));
    setTerrain(S(surfaceEmplacement ?? num(m.surface_terrain)));
    setLibre(!!dejaEcrit && dejaEcrit !== auto);
    setDesc(dejaEcrit || auto);
  };

  const save = () =>
    start(async () => {
      /* #175 — la parcelle saisie ici appartient à l'immeuble : on la reporte
         sur sa fiche si elle n'y est pas encore. */
      await reporterCadastre(immeubleId, cad, parse(terrain));
      oublier(`${memo}:`);
      valider();
      await updateMandat(mandatId, immeubleId, {
        ref_cadastre: cad || undefined,
        surface_terrain: parse(terrain),
        // La surface bâtie et l'occupation ne se saisissent plus : elles sont
        // la somme des lots. Les recopier à la main, c'est signer un mandat
        // qui contredit l'état locatif (retours #102 et #103).
        surface_bati: s.surface || undefined,
        occuped_yn: s.occupation !== "libre",
        description: texte,
      });
    });

  return (
    <>
      <Titre
        titre="L'objet du mandat"
        aide="Occupation, surfaces et répartition des lots viennent de l'état locatif : ils ne se saisissent pas ici. Modifiez le tableau des lots et cet écran suit."
      />

      {/* Retour #209 — « je voulais garder le descriptif écrit qui reprend
          toutes les infos et enlever le cadre en début de page. » Le cadre du
          bien répétait ce que le descriptif légal, plus bas, dit déjà en toutes
          lettres : douze lots, tant de m², tant de loyer, vendu occupé.
          L'adresse, elle, figure déjà au cartouche du mandat, en tête d'écran —
          la redire ici n'apprenait rien. */}

      {/* Retour #206 — « l'occupation est déterminée par l'état locatif, donc tu
          peux enlever ce bouton, tu remplaces par le loyer actuel. Et tu mets la
          référence cadastrale et la surface de terrain sur la même ligne. »
          L'occupation reste dite, mais là où elle a du sens : dans le descriptif
          légal, qui l'écrit en toutes lettres. La répéter en case grisée
          occupait la place d'une information qui, elle, manque souvent. */}
      <div className="mdt-sub">Ce qui reste à saisir</div>
      <div className="mdt-grid deux">
        <Champ libelle="Références cadastrales" className="mdt-ch" htmlFor="mdt-obj-cad">
          <input
            id="mdt-obj-cad" className={`mi${cadVerrouille ? " gris" : ""}`} value={cad}
            disabled={locked} readOnly={cadVerrouille} placeholder="ex. AB 0123"
            title={cadVerrouille
              ? "Renseignée sur l'onglet Emplacement du bien — c'est là qu'elle se modifie."
              : "Ce que vous saisissez ici est reporté sur l'onglet Emplacement du bien."}
            onChange={(e) => setCad(e.target.value)}
          />
          {cadVerrouille && immeubleId && (
            <Link className="mdt-lien" href={`/bien/${immeubleId}?ecran=emplacement&sous=parcelles`}>
              Modifier dans Emplacement
            </Link>
          )}
          {/* Retour #296 — « l'histoire de pouvoir trouver les références
              cadastrales automatiquement, c'est ici que ce serait top aussi. »
              Même bouton qu'au bien : il écrit sur la FICHE, pas sur le mandat,
              et le mandat s'en trouve rempli par ricochet — c'est la doctrine
              du #202, la parcelle n'a qu'un propriétaire de la vérité. */}
          {!cadVerrouille && !locked && geo && (
            <RemplirParcelles immeubleId={immeubleId} lat={geo.lat} lon={geo.lon} />
          )}
        </Champ>
        <Champ libelle="Surface du terrain (m²)" className="mdt-ch" htmlFor="mdt-obj-terrain">
          <input
            id="mdt-obj-terrain" className={`mi${terrainVerrouille ? " gris" : ""}`} value={terrain}
            disabled={locked} readOnly={terrainVerrouille} inputMode="numeric"
            title={terrainVerrouille
              ? "Renseignée sur l'onglet Emplacement du bien — c'est là qu'elle se modifie."
              : "Ce que vous saisissez ici est reporté sur l'onglet Emplacement du bien."}
            onChange={(e) => setTerrain(e.target.value)}
          />
          {terrainVerrouille && immeubleId && (
            <Link className="mdt-lien" href={`/bien/${immeubleId}`}>Modifier dans Emplacement</Link>
          )}
        </Champ>
      </div>
      <div className="mdt-grid deux">
        <Champ libelle="Surface bâtie (m²)" className="mdt-ch" htmlFor="mdt-obj-bati">
          <input id="mdt-obj-bati" className="mi gris" value={s.surface ? group(s.surface) : ""} readOnly title="Somme des lots" />
        </Champ>
        <Champ libelle="Loyer actuel" className="mdt-ch" htmlFor="mdt-obj-loyer">
          <input
            id="mdt-obj-loyer" className="mi gris"
            value={s.loyerMensuel ? `${group(s.loyerMensuel)} € / mois HC — ${group(s.loyerMensuel * 12)} € / an` : "—"}
            readOnly title="Somme des loyers en cours de l'état locatif"
          />
        </Champ>
      </div>

      <div className="mdt-sub">Titre de propriété</div>
      <div className="mdt-pieces">
        <Piece
          label="Titre de propriété" url={S(m.justif_propriete) || undefined} locked={locked}
          mandatId={mandatId} immeubleId={immeubleId} cle="titre" onDepose={() => undefined}
        />
      </div>

      <div className="mdt-sub">
        Descriptif porté au mandat
        <label className="mdt-tgl">
          <input type="checkbox" checked={libre} disabled={locked}
            onChange={(e) => { setLibre(e.target.checked); if (e.target.checked) setDesc(texte); }} />
          Rédiger à la main
        </label>
      </div>
      {libre ? (
        <>
          <textarea className="mi ta" rows={10} value={desc} disabled={locked}
            onChange={(e) => setDesc(e.target.value)} />
          {desc !== auto && !locked && (
            <button type="button" className="mdt-lien" style={{ marginTop: 8 }} onClick={() => setDesc(auto)}>
              Reprendre le texte rédigé depuis l&apos;état locatif
            </button>
          )}
        </>
      ) : (
        <div className="mdt-auto">
          {auto.split("\n\n").map((par, i) => <p key={i}>{par}</p>)}
          <span className="tag">Rédigé automatiquement depuis l&apos;état locatif</span>
        </div>
      )}

      {!locked && (
        <BarreEnregistrer modifie={modifie} pending={pending} onEnregistrer={save} onAnnuler={annuler}
          brouillon={{
            fiche: mandatId, ecran: "mandat-objet",
            etat: { cad, terrain, libre, desc },
            base: {
              cad: refsEmplacement || S(m.ref_cadastre), terrain: S(surfaceEmplacement ?? num(m.surface_terrain)),
              libre: !!dejaEcrit && dejaEcrit !== auto, desc: dejaEcrit || auto,
            },
            restaurer: (v) => { setCad(v.cad); setTerrain(v.terrain); setLibre(v.libre); setDesc(v.desc); },
          }} />
      )}
    </>
  );
}

/* ----------------------------------------------------- Onglet 3 · Prix */

function OngletPrix({
  m, lots, mandatId, immeubleId, locked, bareme, ouvrirAvenant,
}: {
  m: Record<string, unknown>; lots: Record<string, unknown>[];
  mandatId: string; immeubleId: string; locked: boolean; ouvrirAvenant?: boolean;
  /** Le barème des Réglages de l'agence ; celui du code à défaut. */
  bareme?: Tranche[];
}) {
  const [pending, start] = useTransition();
  const memo = `${MEMO(mandatId)}:prix`;
  const [p, setP] = useMemoire<Prix>(`${memo}:p`, {
    nv: num(m.prix_nv), hai: num(m.prix_hai), taux: num(m.honos_taux), honos: num(m.honos_ttc),
  });
  /* Le prix HAI est l'ancre : c'est lui qu'on annonce, il ne bouge pas tout
     seul quand on ajuste les honoraires ou le net vendeur (retour #190). */
  const [pilotes, setPilotes] = useState<ChampPrix[]>(["hai"]);
  const [charge, setCharge] = useMemoire(`${memo}:charge`, S(m.Charge_hono) || "Acheteur");
  const [mode, setMode] = useMemoire<Mode>(`${memo}:mode`, modeVente(m));
  /* #558 : MAV peut passer outre la charge imposée ; le mandat le garde. */
  const [force, setForce] = useMemoire(`${memo}:force`, m.Charge_forcee === true);
  const { outrepasser } = useSession();
  const { modifie, valider } = useModifie(JSON.stringify([p, charge, mode, force]));
  const annuler = () => {
    oublier(`${memo}:`);
    setP({ nv: num(m.prix_nv), hai: num(m.prix_hai), taux: num(m.honos_taux), honos: num(m.honos_ttc) });
    setCharge(S(m.Charge_hono) || "Acheteur");
    setMode(modeVente(m));
    setForce(m.Charge_forcee === true);
    setPilotes(["hai"]);
  };
  const s = useMemo(() => synthese(lots), [lots]);
  const regime = useMemo(() => regimeHonoraires(lots, mode, charge, force), [lots, mode, charge, force]);
  const remise = useMemo(() => venteDirecteLocataire(p), [p]);

  const saisir = (cle: ChampPrix) => (v: string) => {
    const suite = [...pilotes.filter((c) => c !== cle), cle];
    setPilotes(suite);
    setP(resoudrePrix({ ...p, [cle]: parse(v) }, suite, bareme));
  };

  const save = () =>
    start(async () => {
      await updateMandat(mandatId, immeubleId, {
        prix_nv: p.nv, prix_hai: p.hai, honos_taux: p.taux, honos_ttc: p.honos,
        Charge_hono: regime.charge,
        Charge_forcee: !!regime.force,
        vente_mode: mode,
      } as MandatPatch);
      oublier(`${memo}:`);
      valider();
    });

  /* La case mise en avant est celle qu'on vient d'écrire, et l'ANCRE — le
     dernier montant saisi à la main, net vendeur ou HAI (22/09). Tant que
     rien n'a été tapé, c'est le HAI, qui vient de l'estimation. */
  const dernier = pilotes[pilotes.length - 1];
  const ancre = ancrePrix(pilotes);
  const pilote = (c: ChampPrix) => c === dernier || c === ancre;
  /* Mandat verrouillé : les cases montrent le prix enregistré, tel quel —
     c'est lui qu'un avenant signé vient de réécrire, et une saisie gardée en
     mémoire n'a plus rien à y faire. */
  const vue: Prix = locked
    ? { nv: num(m.prix_nv), hai: num(m.prix_hai), taux: num(m.honos_taux), honos: num(m.honos_ttc) }
    : p;
  /* Le barème est un plafond : au-delà, l'écran le dit. */
  const tropCher = p.nv && p.taux ? p.taux > plafondTaux(p.nv, bareme) + 0.005 : false;
  const rendement = p.hai && s.loyerMensuel ? ((s.loyerMensuel * 12) / p.hai) * 100 : undefined;

  return (
    <>
      <Titre
        titre="Le prix et les honoraires"
        aide="Le chiffre que vous tapez est la base : saisissez un net vendeur, il tient, et le HAI se déduit des honoraires ; saisissez un HAI, c'est lui qui tient et le net vendeur descend. Changer le taux ou les honoraires ne touche jamais au montant que vous avez saisi en dernier. Sans saisie, le HAI de l'estimation tient."
      />
      <p className="mdt-bareme">
        Barème en vigueur — <b>{baremeTexte(bareme)}</b>. Depuis l'arrêté du 26 janvier 2022 c'est un
        maximum : le taux peut être inférieur, jamais supérieur.
      </p>

      <div className="mdt-prix">
        <CasePrix label="Prix HAI" unite="€" v={vue.hai} pilote={pilote("hai")} locked={locked} onChange={saisir("hai")} fort />
        <span className="op sep">dont</span>
        <CasePrix label="Net vendeur" unite="€" v={vue.nv} pilote={pilote("nv")} locked={locked} onChange={saisir("nv")} />
        <span className="op">+</span>
        <CasePrix label="Honoraires" unite="€" v={vue.honos} pilote={pilote("honos")} locked={locked} onChange={saisir("honos")} />
        <span className="op sep">soit</span>
        <CasePrix label="Taux" unite="%" v={vue.taux} pilote={pilote("taux")} locked={locked} onChange={saisir("taux")} decimal />
      </div>

      {tropCher && (
        <p className="mdt-alerte">
          Le taux saisi dépasse le barème affiché ({plafondTaux(p.nv!, bareme).toFixed(2).replace(".", ",")} % pour
          ce net vendeur). Depuis l'arrêté du 26 janvier 2022 le barème est un maximum opposable :
          au-delà, les honoraires sont contestables.
        </p>
      )}
      {/* MAV (03/11) : le minimum du barème, toujours. */}
      {p.nv && p.honos !== undefined && sousMinimum(p.nv, p.honos, bareme) && (
        <p className="mdt-alerte">
          Honoraires sous le minimum du barème : {trancheDe(p.nv, bareme).minimum.toLocaleString("fr-FR")} € TTC
          au moins pour ce net vendeur.
        </p>
      )}


      {/* La nature de la vente commande la charge des honoraires : c'est le
          droit de préemption du locataire qui décide, pas l'occupation. */}
      <div className="mdt-sub">Nature de la vente</div>
      <div className="seg lg">
        {([["bloc", "Vente en bloc"], ["decoupe", "Vente à la découpe"]] as const).map(([v, l]) => (
          <button key={v} type="button" className={mode === v ? "on" : undefined}
            disabled={locked} onClick={() => setMode(v)}>{l}</button>
        ))}
      </div>

      <div className="mdt-sub">Charge des honoraires</div>
      <div className="seg lg">
        {CHARGES_HONOS.map((c) => (
          <button key={c} type="button" className={regime.charge === c ? "on" : undefined}
            disabled={locked || regime.impose !== null} onClick={() => setCharge(c)}>
            Charge {c.toLowerCase()}
          </button>
        ))}
      </div>
      <div className={regime.impose ? "mdt-doctrine" : "mdt-doctrine libre"}>
        {regime.impose ? (
          <>
            <b>Charge vendeur imposée.</b> {regime.motif}{" "}
            L&apos;article 4.3 du mandat porte la réserve correspondante : la subrogation du préempteur
            reste acquise face à une commune, mais elle est expressément écartée face au locataire.
          </>
        ) : (
          <>
            <b>{regime.force ? "Charge forcée." : "Charge libre."}</b> {regime.motif}
          </>
        )}
        {/* #558 — « sur ma session admin tu devrais me laisser un overright ».
            Le bouton n'existe que pour MAV ; le serveur le revérifie. */}
        {outrepasser && !locked && regime.impose && (
          <button type="button" className="mdt-outre" onClick={() => { setForce(true); setCharge("Acheteur"); }}>
            Passer outre : charge acquéreur (décision de la direction)
          </button>
        )}
        {outrepasser && !locked && regime.force && (
          <button type="button" className="mdt-outre" onClick={() => { setForce(false); setCharge("Vendeur"); }}>
            Revenir à la charge vendeur
          </button>
        )}
      </div>

      {/* Ce que la vente au locataire change — et ce qu'elle ne change pas.
          Le prix est le même pour lui que pour n'importe qui ; c'est le
          mandant qui encaisse la remise. */}
      {regime.clauseLocataire && remise && (
        <div className="mdt-rend">
          Si le locataire achète en direct, la remise de{" "}
          {Math.round(REMISE_LOCATAIRE * 100)} % ramène les honoraires à{" "}
          <b>{String(remise.taux).replace(".", ",")} %</b>, soit {euros(remise.honos)}.
          Le locataire paie le même prix, {euros(p.hai)} ; le net vendeur passe à{" "}
          <b>{euros(remise.nv)}</b> — {euros(remise.gain)} de plus pour le mandant.
        </div>
      )}

      {rendement !== undefined && (
        <div className="mdt-rend">
          Au prix HAI de <b>{euros(p.hai)}</b>, avec {euros(s.loyerMensuel * 12)}{" "}
          de loyers annuels, le rendement affiché à l&apos;acquéreur sera de{" "}
          <b>{rendement.toFixed(2).replace(".", ",")} %</b>.
        </div>
      )}

      {/* Mandat signé : le prix ne bouge plus que par avenant (22/09). */}
      {!!S(m.date_signature) && (
        <Avenants m={m} mandatId={mandatId} immeubleId={immeubleId} bareme={bareme} ouvrir={ouvrirAvenant} />
      )}

      {!locked && (
        <BarreEnregistrer modifie={modifie} pending={pending} onEnregistrer={save} onAnnuler={annuler}
          brouillon={{
            fiche: mandatId, ecran: "mandat-prix",
            etat: { p, charge, mode, force },
            base: {
              p: { nv: num(m.prix_nv), hai: num(m.prix_hai), taux: num(m.honos_taux), honos: num(m.honos_ttc) },
              charge: S(m.Charge_hono) || "Acheteur", mode: modeVente(m), force: m.Charge_forcee === true,
            },
            restaurer: (v) => { setP(v.p); setCharge(v.charge); setMode(v.mode); setForce(v.force); },
          }} />
      )}
    </>
  );
}

/* ---------------------------------------------- Avenants au mandat signé
 *
 * Retour MAV du 22/09 : « j'ai fait un avenant de modification de prix, ce
 * serait bien qu'on puisse faire des avenants aussi côté mandat pour la
 * baisse de prix par exemple. »
 *
 * Un mandat signé est verrouillé, et c'est voulu : le prix qu'il porte est
 * celui inscrit au registre. Le changer, c'est un avenant — un document à
 * part, signé, inscrit en marge du numéro. La liste ci-dessous en tient
 * l'histoire ; la fenêtre de rédaction reprend les quatre cases du prix avec
 * la même règle : le chiffre tapé à la main est la base.
 */

const sensAvenant = (a: Avenant) =>
  a.avant.hai !== undefined && a.apres.hai !== undefined
    ? a.apres.hai < a.avant.hai ? "baisse" : a.apres.hai > a.avant.hai ? "hausse" : "modification"
    : "modification";

function Avenants({
  m, mandatId, immeubleId, bareme, ouvrir,
}: {
  m: Record<string, unknown>; mandatId: string; immeubleId: string; bareme?: Tranche[]; ouvrir?: boolean;
}) {
  const liste = useMemo(() => lireAvenants(m), [m]);
  const enCours = liste.find((a) => !a.signeLe);
  /* Arrivé par « Avenant de baisse de prix » : la fenêtre s'ouvre d'elle-même,
     sauf si un avenant attend déjà sa signature (on le montre alors). */
  const [ouvert, setOuvert] = useState(!!ouvrir && !enCours);
  return (
    <>
      <div className="mdt-sub">Avenants au mandat</div>
      <span className="mdt-hint" style={{ marginTop: 0, marginBottom: 12 }}>
        Le mandat est signé : son prix ne se modifie plus ici, mais par avenant — un document à part,
        signé par les mêmes parties et inscrit en marge du numéro {S(m.numero) || "du registre"}.
        Le prix du mandat n&apos;est réécrit qu&apos;au retour de l&apos;avenant signé.
      </span>

      {liste.map((a) => (
        <LigneAvenant key={a.n} a={a} m={m} mandatId={mandatId} immeubleId={immeubleId} />
      ))}

      <div className="mdt-btns" style={{ marginTop: liste.length ? 4 : 0 }}>
        <button className="mdt-go" type="button" disabled={!!enCours} onClick={() => setOuvert(true)}
          title={enCours ? `L'avenant n° ${enCours.n} attend sa signature` : undefined}>
          <span className="ch">›</span> Rédiger un avenant de prix
        </button>
        {enCours && (
          <span className="mdt-hint" style={{ marginTop: 0 }}>
            L&apos;avenant n° {enCours.n} n&apos;est pas encore signé : signez-le ou retirez-le avant d&apos;en rédiger un autre.
          </span>
        )}
      </div>

      {ouvert && (
        <ModaleAvenant m={m} mandatId={mandatId} immeubleId={immeubleId} bareme={bareme}
          onFermer={() => setOuvert(false)} />
      )}
    </>
  );
}

/** Une ligne d'avenant et ses gestes (générer, envoyer, déposer signé,
 *  retirer). Partagée : page du mandat, onglet Mandats de la fiche et fenêtre
 *  « Nouveau prix » (MAV, 16/12). `onSigne` prévient qui l'a ouverte. */
export function LigneAvenant({
  a, m, mandatId, immeubleId, onSigne,
}: {
  a: Avenant; m: Record<string, unknown>; mandatId: string; immeubleId: string; onSigne?: () => void;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const { confirmer, question } = useQuestion();
  const [dateSig, setDateSig] = useState(dateInput(a.signeLe) || new Date().toISOString().slice(0, 10));
  const sens = sensAvenant(a);
  const ecart = a.avant.hai !== undefined && a.apres.hai !== undefined ? a.apres.hai - a.avant.hai : undefined;
  const signe = !!a.signeLe;
  const apercu = `/bien/${immeubleId}/mandat/${mandatId}/avenant/${a.n}/imprimer`;
  return (
    <div className={`mdt-etape${signe ? " ok" : ""}`}>
      <span className="n">A{a.n}</span>
      <div className="c">
        <b>
          Avenant n° {a.n} — {sens} du prix
          {ecart !== undefined && ecart !== 0 && ` (${ecart > 0 ? "+" : "−"} ${euros(Math.abs(ecart))})`}
        </b>
        <span>
          {euros(a.avant.hai)} HAI → <b>{euros(a.apres.hai)} HAI</b> · net vendeur {euros(a.avant.nv)} → {euros(a.apres.nv)} ·
          honoraires {euros(a.apres.honos)}{a.apres.taux !== undefined ? ` (${String(a.apres.taux).replace(".", ",")} %)` : ""}.
          {" "}Prise d&apos;effet le {dmy(a.dateEffet)}.{a.motif ? ` Motif : ${a.motif}.` : ""}
        </span>
        <span>
          {signe
            ? <>Signé le {dmy(a.signeLe)} — inscrit au registre sous la référence {S(m.numero)}-A{a.n}. Le prix {m.delegation === true || S(m.Type) === "Délégation" ? "de la délégation" : "du mandat"} est celui-ci.</>
            : a.envoyeLe
            ? <>Envoyé à la signature le {dmy(a.envoyeLe)} — en attente du retour.</>
            : a.genereLe
            ? <>PDF généré le {dmy(a.genereLe)} — à envoyer à la signature.</>
            : <>Rédigé le {dmy(a.creeLe)} — à générer.</>}
        </span>
        <div className="mdt-btns">
          <Link className="mdt-btn" href={apercu} target="_blank">Prévisualiser</Link>
          {!signe && (
            <button className="mdt-go" type="button" disabled={pending}
              onClick={() => start(async () => {
                setMsg(null);
                const r = await genererAvenant(immeubleId, mandatId, a.n);
                setMsg(r.ok ? `Avenant généré (${r.ko} Ko).` : `Échec : ${r.message}`);
              })}>
              <span className="ch">›</span> {pending ? "Génération…" : a.pdf ? "Regénérer le PDF" : "Générer le PDF"}
            </button>
          )}
          {a.pdf && <a className="mdt-btn" href={a.pdf} target="_blank" rel="noreferrer">Télécharger</a>}
          {a.pdfSigne && <a className="mdt-btn" href={a.pdfSigne} target="_blank" rel="noreferrer">Exemplaire signé</a>}
          {!signe && a.pdf && (
            <button className="mdt-btn" type="button" disabled={pending}
              onClick={() => start(async () => {
                const r = await marquerAvenantEnvoye(mandatId, immeubleId, a.n);
                setMsg(r.ok ? "Envoi journalisé." : `Échec : ${r.message}`);
              })}>
              Marquer comme envoyé par Docusign
            </button>
          )}
          {!signe && (
            <button className="mdt-x" type="button" disabled={pending}
              onClick={async () => {
                if (!(await confirmer(
                  `Retirer l'avenant n° ${a.n} ? Il n'a pas été signé, rien n'est inscrit au registre.`,
                  { danger: true, oui: "Retirer" },
                ))) return;
                start(async () => {
                  const r = await retirerAvenant(mandatId, immeubleId, a.n);
                  if (!r.ok) setMsg(`Échec : ${r.message}`);
                });
              }}>
              ✕ Retirer
            </button>
          )}
        </div>
        {!signe && a.pdf && (
          <div className="mdt-btns">
            <label className="mdt-ch">
              <span>Date de signature</span>
              <input className="mi" type="date" value={dateSig} onChange={(e) => setDateSig(e.target.value)} />
            </label>
            <label className="mdt-up gros">
              Déposer l&apos;avenant signé
              <input type="file" accept="application/pdf,image/*" disabled={pending}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const fd = new FormData();
                  fd.set("file", f);
                  start(async () => {
                    const r = await marquerAvenantSigne(mandatId, immeubleId, a.n, new Date(dateSig).toISOString(), fd);
                    if (!r.ok) setMsg(`Échec : ${r.message}`);
                    else onSigne?.();
                  });
                }} />
            </label>
            <button className="mdt-btn" type="button" disabled={pending}
              onClick={() => start(async () => {
                const r = await marquerAvenantSigne(mandatId, immeubleId, a.n, new Date(dateSig).toISOString());
                if (!r.ok) setMsg(`Échec : ${r.message}`);
                else onSigne?.();
              })}>
              Marquer signé sans dépôt
            </button>
          </div>
        )}
        {msg && <span className={msg.startsWith("Échec") ? "er" : "okmsg"}>{msg}</span>}
      </div>
      {question}
    </div>
  );
}

function ModaleAvenant({
  m, mandatId, immeubleId, bareme, onFermer,
}: {
  m: Record<string, unknown>; mandatId: string; immeubleId: string; bareme?: Tranche[];
  onFermer: () => void;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const avant = useMemo(() => prixEnVigueur(m), [m]);
  const [p, setP] = useState<Prix>(avant);
  /* Même règle que l'onglet : le montant tapé à la main est l'ancre. On part
     de rien de saisi — le HAI en vigueur tient tant qu'on n'a rien tapé. */
  const [pilotes, setPilotes] = useState<ChampPrix[]>([]);
  const [dateEffet, setDateEffet] = useState(new Date().toISOString().slice(0, 10));
  const [motif, setMotif] = useState("");
  const dernier = pilotes[pilotes.length - 1];
  const ancre = ancrePrix(pilotes);
  const pilote = (c: ChampPrix) => c === dernier || c === ancre;
  const saisir = (cle: ChampPrix) => (v: string) => {
    const suite = [...pilotes.filter((c) => c !== cle), cle];
    setPilotes(suite);
    setP(resoudrePrix({ ...p, [cle]: parse(v) }, suite, bareme));
  };
  const ecart = avant.hai !== undefined && p.hai !== undefined ? p.hai - avant.hai : undefined;
  const identique = p.nv === avant.nv && p.hai === avant.hai && p.honos === avant.honos;
  const tropCher = p.nv && p.taux ? p.taux > plafondTaux(p.nv, bareme) + 0.005 : false;
  const pret = !!p.nv && !!p.hai && !identique && !!dateEffet;

  return (
    <Modale
      titre={<>Avenant de prix au mandat n° {S(m.numero)}</>}
      onFermer={onFermer}
      className="lg avenant"
      pied={
        <>
          <span style={{ fontSize: 12, color: "var(--gray-lt)" }}>
            L&apos;avenant est rédigé, pas signé : le prix du mandat ne change qu&apos;au retour signé.
          </span>
          {/* MAV, 16/12 : lire l'avenant avant de le rédiger. Rien n'est écrit. */}
          <a className={`fadd${pret ? "" : " off"}`} target="_blank" rel="noreferrer"
            aria-disabled={!pret}
            href={pret ? `/bien/${immeubleId}/mandat/${mandatId}/avenant/apercu/imprimer?${new URLSearchParams({
              hai: String(p.hai ?? ""), nv: String(p.nv ?? ""), honos: String(p.honos ?? ""), taux: String(p.taux ?? ""),
              effet: dateEffet, motif,
            }).toString()}` : undefined}>
            Aperçu de l&apos;avenant
          </a>
          <button className="kgo" type="button" disabled={!pret || pending}
            onClick={() => start(async () => {
              setMsg(null);
              const r = await creerAvenantPrix(mandatId, immeubleId, { apres: p, dateEffet, motif });
              if (r.ok) onFermer();
              else setMsg(r.message);
            })}>
            <span className="ch">›</span> {pending ? "Rédaction…" : "Rédiger l'avenant"}
          </button>
        </>
      }
    >
      <p style={{ fontSize: 12.5, color: "var(--gray-txt)", lineHeight: 1.6, margin: "0 0 14px" }}>
        Prix en vigueur : <b>{euros(avant.hai)} HAI</b>, dont {euros(avant.nv)} net vendeur et{" "}
        {euros(avant.honos)} d&apos;honoraires{avant.taux !== undefined ? ` (${String(avant.taux).replace(".", ",")} %)` : ""}.
        Tapez le nouveau chiffre : il tient, les autres se déduisent.
      </p>
      <div className="mdt-prix">
        <CasePrix label="Nouveau prix HAI" unite="€" v={p.hai} pilote={pilote("hai")} locked={false} onChange={saisir("hai")} fort />
        <span className="op sep">dont</span>
        <CasePrix label="Net vendeur" unite="€" v={p.nv} pilote={pilote("nv")} locked={false} onChange={saisir("nv")} />
        <span className="op">+</span>
        <CasePrix label="Honoraires" unite="€" v={p.honos} pilote={pilote("honos")} locked={false} onChange={saisir("honos")} />
        <span className="op sep">soit</span>
        <CasePrix label="Taux" unite="%" v={p.taux} pilote={pilote("taux")} locked={false} onChange={saisir("taux")} decimal />
      </div>
      {ecart !== undefined && ecart !== 0 && (
        <div className="mdt-rend">
          {ecart < 0 ? "Baisse" : "Hausse"} de <b>{euros(Math.abs(ecart))}</b> sur le prix HAI
          ({avant.hai ? `${(Math.abs(ecart) / avant.hai * 100).toFixed(1).replace(".", ",")} %` : ""}).
          Le net vendeur passe de {euros(avant.nv)} à <b>{euros(p.nv)}</b>.
        </div>
      )}
      {tropCher && (
        <p className="mdt-alerte">
          Le taux dépasse le barème ({plafondTaux(p.nv!, bareme).toFixed(2).replace(".", ",")} % pour ce net vendeur).
        </p>
      )}
      {/* MAV (03/11) : le minimum du barème, toujours. */}
      {p.nv && p.honos !== undefined && sousMinimum(p.nv, p.honos, bareme) && (
        <p className="mdt-alerte">
          Honoraires sous le minimum du barème : {trancheDe(p.nv, bareme).minimum.toLocaleString("fr-FR")} € TTC
          au moins pour ce net vendeur.
        </p>
      )}

      <div className="mdt-grid" style={{ marginTop: 14 }}>
        <Champ libelle="Prise d'effet du nouveau prix" className="mdt-ch" htmlFor="mdt-av-effet">
          <input id="mdt-av-effet" className="mi" type="date" value={dateEffet} onChange={(e) => setDateEffet(e.target.value)} />
        </Champ>
        <Champ libelle="Motif (facultatif, imprimé sur l'avenant)" className="mdt-ch" htmlFor="mdt-av-motif">
          <input id="mdt-av-motif" className="mi" value={motif} placeholder="ex. : retours du marché après trois mois de commercialisation"
            onChange={(e) => setMotif(e.target.value)} />
        </Champ>
      </div>
      {msg && <p className="mdt-alerte" style={{ marginTop: 10 }}>{msg}</p>}
    </Modale>
  );
}

function CasePrix({
  label, unite, v, pilote, locked, onChange, fort, decimal,
}: {
  label: string; unite: string; v?: number; pilote: boolean; locked: boolean;
  onChange: (s: string) => void; fort?: boolean; decimal?: boolean;
}) {
  const [brut, setBrut] = useState<string | null>(null);
  const affiche = brut ?? (v === undefined ? "" : decimal ? String(v).replace(".", ",") : group(v));
  return (
    <label className={`mdt-cp${pilote ? " pilote" : ""}${fort ? " fort" : ""}`}>
      <span className="l">{label}{pilote && <i title="Case saisie : elle pilote les autres">saisi</i>}</span>
      <span className="in">
        <input
          value={affiche} disabled={locked} inputMode="decimal"
          onChange={(e) => { setBrut(e.target.value); onChange(e.target.value); }}
          onBlur={() => setBrut(null)}
        />
        <i>{unite}</i>
      </span>
    </label>
  );
}

/* ----------------------------------------------- Onglet 4 · Conditions */

function OngletConditions({
  m, mandatId, immeubleId, locked,
}: {
  m: Record<string, unknown>; mandatId: string; immeubleId: string; locked: boolean;
}) {
  const [pending, start] = useTransition();
  /* Retour #193 : la prise d'effet part de la date du jour, et reste
     modifiable. Un mandat sans date d'effet n'a pas d'échéance. */
  const memo = `${MEMO(mandatId)}:durees`;
  const [debut, setDebut] = useMemoire(`${memo}:debut`, dateInput(m.date_effet) || new Date().toISOString().slice(0, 10));
  const [duree, setDuree] = useMemoire(`${memo}:duree`, S(num(m["durée_tot_month"]) ?? 12));
  const [exclu, setExclu] = useMemoire(`${memo}:exclu`, S(m.Type_exclu) || "Simple");
  /* #559 : « l'irrévocabilité habituellement est de trois mois » — jours ou
     mois au choix, comme l'exclusivité, et trois mois par défaut pour les deux. */
  const dEx0 = depuisJours(num(m["durée_exclu_jours"]) ?? 90);
  const [dExclu, setDExclu] = useMemoire(`${memo}:dexclu`, dEx0.n);
  const [dExcluU, setDExcluU] = useMemoire<Unite>(`${memo}:dexcluU`, dEx0.u);
  const irr0 = depuisJours(num(m["durée_irrevoc_days"]) ?? IRREVOC_DEFAUT[regimeDe(m.Type_exclu)]);
  const [irrevoc, setIrrevoc] = useMemoire(`${memo}:irrevoc`, irr0.n);
  const [irrevocU, setIrrevocU] = useMemoire<Unite>(`${memo}:irrevocU`, irr0.u);
  /* Retour #297 — « L'exclusivité révocable à compter du : mieux vaut écrire
     durée de l'exclusivité, et donner l'option d'écrire un nombre de jours
     (max 90) et un nombre de mois (max 3). »
     On saisissait une DATE là où on raisonne en durée : personne ne négocie
     « jusqu'au 3 décembre », on négocie « trois mois ». La base garde la date
     — c'est elle que le mandat imprime et qui fait foi — mais elle se calcule
     désormais depuis la prise d'effet. Au chargement, on refait le chemin
     inverse : des mois pleins s'affichent en mois, le reste en jours. */
  const revoc0 = dureeDepuis(m.date_effet, m.date_revoc_exclu);
  const [revocN, setRevocN] = useMemoire(`${memo}:revocN`, revoc0.n);
  const [revocU, setRevocU] = useMemoire<"jours" | "mois">(`${memo}:revocU`, revoc0.unite);
  const [web, setWeb] = useMemoire(`${memo}:web`, publicationWeb(m));
  const { modifie, valider } = useModifie(
    JSON.stringify([debut, duree, exclu, dExclu, dExcluU, irrevoc, irrevocU, revocN, revocU, web]),
  );
  const annuler = () => {
    oublier(`${memo}:`);
    setDebut(dateInput(m.date_effet) || new Date().toISOString().slice(0, 10));
    setDuree(S(num(m["durée_tot_month"]) ?? 12));
    setExclu(S(m.Type_exclu) || "Simple");
    setDExclu(dEx0.n); setDExcluU(dEx0.u);
    setIrrevoc(irr0.n); setIrrevocU(irr0.u);
    setRevocN(revoc0.n);
    setRevocU(revoc0.unite);
    setWeb(publicationWeb(m));
  };

  /* La date que la base stocke, refaite depuis la durée saisie. Le plafond
     n'est pas cosmétique : au-delà de trois mois, l'exclusivité irrévocable
     n'est plus opposable au mandant. */
  const revocDate = (() => {
    const n = parse(revocN);
    if (!debut || !n) return undefined;
    const plafond = revocU === "mois" ? 3 : 90;
    const d = new Date(debut);
    if (revocU === "mois") d.setMonth(d.getMonth() + Math.min(n, plafond));
    else d.setDate(d.getDate() + Math.min(n, plafond));
    return d;
  })();

  const fin = (() => {
    const d0 = parse(duree);
    if (!debut || !d0) return undefined;
    const d = new Date(debut);
    d.setMonth(d.getMonth() + d0);
    return d;
  })();

  const save = () =>
    start(async () => {
      await updateMandat(mandatId, immeubleId, {
        date_effet: debut ? new Date(debut).toISOString() : undefined,
        "durée_tot_month": parse(duree),
        Type_exclu: exclu,
        "durée_exclu_jours": exclu === "Semi-exclusif" ? versJours(dExclu, dExcluU) : undefined,
        // La date de révocation de la seule exclusivité ne vaut qu'en exclusif.
        date_revoc_exclu: exclu === "Exclusif" && revocDate ? revocDate.toISOString() : undefined,
        /* Le plafond légal : quatre-vingt-dix jours. */
        "durée_irrevoc_days": (() => { const j = versJours(irrevoc, irrevocU); return j === undefined ? undefined : Math.min(IRREVOC_MAX, j); })(),
        publication_web_yn: web,
      });
      oublier(`${memo}:`);
      valider();
    });

  return (
    <>
      <Titre
        titre="Les conditions"
        aide="Type de mandat, durées, et ce que le client accepte qu'on fasse du bien. Ces choix changent le texte du mandat généré."
      />

      <div className="mdt-sub">Type de mandat</div>
      <div className="mdt-types">
        {TYPES_EXCLU.map((t) => (
          <button key={t} type="button" className={`mdt-ty${exclu === t ? " on" : ""}`}
            disabled={locked} onClick={() => setExclu(t)}>
            <b>{t}</b>
            <span>
              {t === "Simple"
                ? "Le client peut confier le bien à d'autres et vendre lui-même. Le plus facile à faire signer."
                : t === "Semi-exclusif"
                ? "Nous seuls parmi les professionnels ; le client garde le droit de vendre lui-même sans honoraires."
                : "Nous seuls, y compris face à une vente directe du client."}
            </span>
          </button>
        ))}
      </div>

      <div className="mdt-sub">Durées</div>
      {/* #559 : toutes les cases sur la même ligne de base — l'aide qui
          pendait sous l'exclusivité passe sous la grille. */}
      <div className="mdt-grid mdt-durees">
        <Champ libelle="Prise d'effet" className="mdt-ch" htmlFor="mdt-cond-debut">
          <input id="mdt-cond-debut" className="mi" type="date" value={debut} disabled={locked} onChange={(e) => setDebut(e.target.value)} />
        </Champ>
        <Champ libelle="Durée totale (mois)" className="mdt-ch" htmlFor="mdt-cond-duree">
          <input id="mdt-cond-duree" className="mi" value={duree} disabled={locked} inputMode="numeric" onChange={(e) => setDuree(e.target.value)} />
        </Champ>
        <Champ libelle="Irrévocabilité" className="mdt-ch" htmlFor="mdt-cond-irrevoc">
          <span className="mdt-duo">
            <input id="mdt-cond-irrevoc" className="mi" value={irrevoc} disabled={locked} inputMode="numeric"
              onChange={(e) => setIrrevoc(e.target.value.replace(/[^\d]/g, ""))} />
            <select className="mi" value={irrevocU} disabled={locked} onChange={(e) => setIrrevocU(e.target.value as Unite)}>
              <option value="jours">jours</option>
              <option value="mois">mois</option>
            </select>
          </span>
        </Champ>
        {exclu === "Semi-exclusif" && (
          /* Retour #194 : ce champ porte la DURÉE D'EXCLUSIVITÉ, au terme de
             laquelle elle s'éteint d'elle-même et le mandat se poursuit en
             mandat simple. « Délai de présentation » désignait autre chose. */
          <Champ libelle="Durée de l'exclusivité" className="mdt-ch" htmlFor="mdt-cond-dexclu">
            <span className="mdt-duo">
              <input id="mdt-cond-dexclu" className="mi" value={dExclu} disabled={locked} inputMode="numeric"
                onChange={(e) => setDExclu(e.target.value.replace(/[^\d]/g, ""))} />
              <select className="mi" value={dExcluU} disabled={locked} onChange={(e) => setDExcluU(e.target.value as Unite)}>
                <option value="jours">jours</option>
                <option value="mois">mois</option>
              </select>
            </span>
          </Champ>
        )}
        {exclu === "Exclusif" && (
          /* Retour #195 : en exclusif l'exclusivité court sur toute la durée du
             mandat, mais le mandant peut la lever seule — par courriel ou
             recommandé — au terme de cette période, sans mettre fin au mandat,
             qui se poursuit alors en mandat simple.
             Retour #297 : cette période se saisit en durée, jours ou mois, et
             non plus en date. Le plafond est celui de la loi. */
          <Champ libelle="Durée de l'exclusivité" className="mdt-ch" htmlFor="mdt-cond-revoc">
            <span className="mdt-duo">
              <input id="mdt-cond-revoc" className="mi" value={revocN} disabled={locked} inputMode="numeric"
                onChange={(e) => setRevocN(e.target.value.replace(/[^\d]/g, ""))} />
              <select className="mi" value={revocU} disabled={locked}
                onChange={(e) => setRevocU(e.target.value as "jours" | "mois")}>
                <option value="jours">jours</option>
                <option value="mois">mois</option>
              </select>
            </span>
          </Champ>
        )}
        <Champ libelle="Fin du mandat" className="mdt-ch" htmlFor="mdt-cond-fin">
          <input id="mdt-cond-fin" className="mi gris" readOnly value={fin ? fin.toLocaleDateString("fr-FR") : "—"} />
        </Champ>
      </div>
      <p className="mdt-aide mdt-durees-aide">
        Irrévocabilité : 90 jours (3 mois) au plus.
        {exclu === "Exclusif" && <>
          {" "}Exclusivité : période pendant laquelle elle ne peut pas être révoquée —
          {revocU === "mois" ? " 3 mois maximum." : " 90 jours maximum."}
          {revocDate && ` Révocable à compter du ${revocDate.toLocaleDateString("fr-FR")}.`}
        </>}
      </p>

      <div className="mdt-sub">Publication en ligne</div>
      <button type="button" className={`mdt-web${web ? " on" : ""}`} disabled={locked} onClick={() => setWeb((v) => !v)}>
        <span className="sw"><i /></span>
        <span className="tx">
          <b>{web ? "Le bien sera diffusé en ligne" : "Diffusion en ligne retirée"}</b>
          <span>
            {web
              ? "Site France Immeuble, portails et fichier acquéreurs. L'annonce ne porte ni l'identité du mandant, ni celle des occupants."
              : "Commercialisation confidentielle : fichier acquéreurs uniquement, aucune annonce publiée. Le mandat l'écrit : le pouvoir de publicité y est remplacé par l'interdiction de toute annonce."}
          </span>
        </span>
      </button>

      {!locked && (
        <BarreEnregistrer modifie={modifie} pending={pending} onEnregistrer={save} onAnnuler={annuler}
          brouillon={{
            fiche: mandatId, ecran: "mandat-conditions",
            etat: { debut, duree, exclu, dExclu, dExcluU, irrevoc, irrevocU, revocN, revocU, web },
            base: {
              debut: dateInput(m.date_effet) || new Date().toISOString().slice(0, 10),
              duree: S(num(m["durée_tot_month"]) ?? 12), exclu: S(m.Type_exclu) || "Simple",
              dExclu: dEx0.n, dExcluU: dEx0.u, irrevoc: irr0.n, irrevocU: irr0.u,
              revocN: revoc0.n, revocU: revoc0.unite, web: publicationWeb(m),
            },
            restaurer: (v) => {
              setDebut(v.debut); setDuree(v.duree); setExclu(v.exclu); setDExclu(v.dExclu); setDExcluU(v.dExcluU);
              setIrrevoc(v.irrevoc); setIrrevocU(v.irrevocU); setRevocN(v.revocN); setRevocU(v.revocU); setWeb(v.web);
            },
          }}>
          {modifie
            ? "Ces réglages réécrivent les articles du mandat — modifications non enregistrées"
            : "Ces réglages réécrivent les articles du mandat"}
        </BarreEnregistrer>
      )}
    </>
  );
}

/* ---------------------------------------------------- Onglet 5 · Envoi */

function OngletEnvoi({
  m, mandants, trous, agent, mandatId, immeubleId, onAller,
}: {
  m: Record<string, unknown>;
  mandants: Mandant[];
  trous: { cle: string; label: string; onglet: string }[];
  agent: { name: string } | null;
  mandatId: string; immeubleId: string;
  onAller: (t: Tab) => void;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [pdf, setPdf] = useState(S(m.pdf_mandat) || "");
  const [dateSig, setDateSig] = useState(dateInput(m.date_signature) || new Date().toISOString().slice(0, 10));
  /* Retour #198 : le numéro de registre s'attribue AVANT la génération. Un
     mandat imprimé sans numéro ne peut pas être inscrit au registre après
     coup sans y faire un trou — et le registre sans trou est le premier point
     qu'un contrôle Hoguet regarde. */
  const sansNumero = !S(m.numero);
  const pret = trous.length === 0 && !sansNumero;
  /** Le numéro compte comme un manque : c'en est un (retour #298). */
  const manques = trous.length + (sansNumero ? 1 : 0);
  const envoye = S(m.date_last_envoi);
  const signe = !!S(m.date_signature);
  const destinataires = mandants.map((x) => x.email).filter(Boolean) as string[];

  const generer = () =>
    start(async () => {
      setMsg(null);
      const r = await genererMandat(immeubleId, mandatId);
      if (r.ok) { setPdf(r.url); setMsg(`Mandat généré (${r.ko} Ko).`); }
      else setMsg(`Échec : ${r.message}`);
    });

  return (
    <>
      <Titre
        titre="Envoi et signature"
        aide="La dernière étape : on génère le mandat depuis les données saisies, on le relit, on l'envoie à signer, puis on classe l'exemplaire signé."
      />

      {/* --- Étape 0 : le contrôle des pièces --- */}
      {/* Retour #298 — « là il y a écrit que 0 éléments sont manquants, mais il
          manque le numéro à attribuer ; je veux que tu me mettes le bouton
          Attribuer un numéro et que tu dises qu'il faut attribuer un numéro
          pour avancer. » Le numéro bloquait bel et bien la génération, mais il
          était compté à part : l'encadré rouge annonçait « 0 élément
          manquant », ce qui est la seule chose qu'on ne peut pas corriger en
          la lisant. Il rejoint donc la liste, avec son bouton dessus — c'est
          le seul manque dont le remède est ici et pas dans un autre onglet. */}
      <div className={`mdt-etape${pret ? " ok" : " ko"}`}>
        <span className="n">1</span>
        <div className="c">
          <b>{pret ? "Dossier complet" : `${manques} élément${manques > 1 ? "s" : ""} manquant${manques > 1 ? "s" : ""}`}</b>
          {pret ? (
            <span>Toutes les pièces obligatoires sont au dossier et les données de rédaction sont saisies.</span>
          ) : (
            <>
              <span>Le mandat ne peut pas être généré tant que ces éléments manquent :</span>
              <ul className="mdt-trous">
                {sansNumero && (
                  <li>
                    Numéro au registre des mandats
                    <ReserveBtn mandatId={mandatId} immeubleId={immeubleId} discret />
                  </li>
                )}
                {trous.map((t) => (
                  <li key={t.cle}>
                    {t.label}
                    <button type="button" onClick={() => onAller(t.onglet as Tab)}>→ {t.onglet}</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      {/* --- Étape 1 : génération --- */}
      <div className={`mdt-etape${pdf ? " ok" : pret ? "" : " off"}`}>
        <span className="n">2</span>
        <div className="c">
          <b>Générer le mandat</b>
          <span>
            Le document est rédigé à partir de tout ce qui précède : parties, désignation depuis l&apos;état
            locatif, prix, durées, publication en ligne. {S(m.numero) ? `Il portera le numéro ${S(m.numero)}.` : ""}
          </span>
          {sansNumero && (
            <span className="er">
              Attribuez d&apos;abord un numéro au registre des mandats — bouton « Attribuer un numéro »
              en haut de l&apos;écran. Le numéro est séquentiel et sans trou : il se réserve avant la
              génération, jamais après.
            </span>
          )}
          <div className="mdt-btns">
            <Link className="mdt-btn" href={`/bien/${immeubleId}/mandat/${mandatId}/imprimer`} target="_blank">
              Prévisualiser
            </Link>
            <button className="mdt-go" type="button" disabled={!pret || pending} onClick={generer}>
              <span className="ch">›</span> {pending ? "Génération…" : pdf ? "Regénérer le PDF" : "Générer le PDF"}
            </button>
            {pdf && <a className="mdt-btn" href={pdf} target="_blank" rel="noreferrer">Télécharger</a>}
          </div>
          {msg && <span className={msg.startsWith("Échec") ? "er" : "okmsg"}>{msg}</span>}
        </div>
      </div>

      {/* --- Étape 2 : signature --- */}
      <div className={`mdt-etape${envoye ? " ok" : pdf ? "" : " off"}`}>
        <span className="n">3</span>
        <div className="c">
          <b>Envoyer à la signature</b>
          <span>
            Signataires : {mandants.length > 1 ? "les mandants" : "le mandant"} ({mandants.map(nomMandant).join(", ") || "à renseigner"}),
            Marc-Antoine VOCI en qualité de président{agent?.name && agent.name !== "Marc-Antoine VOCI" ? `, et ${agent.name} pour la rédaction` : ""}.
          </span>
          {destinataires.length === 0 && (
            <span className="er">Aucune adresse e-mail sur les mandants — renseignez-les depuis leur fiche contact.</span>
          )}
          {/* Retour #300 — « change le bouton et écris Marquer comme envoyé par
              Docusign, et mets-moi un lien Docusign à côté (si tu peux me mettre
              directement sur la page créer une enveloppe c'est top). »
              Le bouton disait « Envoyer par Docusign » alors qu'il ne fait que
              journaliser : le connecteur n'est pas ouvert, rien ne part. Un
              bouton qui promet un envoi qu'il ne fait pas est pire que pas de
              bouton — on croit le mandat parti. Il dit maintenant ce qu'il
              fait, et le lien à côté ouvre la page où l'envoi se fait vraiment. */}
          <div className="mdt-btns">
            {/* Retour #369 : l'ancien lien ouvrait une page qui n'existe plus.
                Celui-ci est l'accueil « Envoyer » de Docusign, d'où l'on
                démarre une enveloppe ; un lien vers une enveloppe précise ne
                servirait qu'une fois. */}
            <a className="mdt-btn" href="https://apps.docusign.com/send/home"
              target="_blank" rel="noreferrer">
              Ouvrir Docusign — créer une enveloppe ↗
            </a>
            {/* Retour #428 : « je ne peux pas marquer comme envoyé par Docusign ».
                Le bouton exigeait un PDF généré ICI ; un mandat repris de
                Bubble ou envoyé depuis un PDF fait ailleurs n'en a pas, et
                restait bloqué. Le marquage date un envoi qui a eu lieu : il
                ne dépend pas de qui a fabriqué le fichier. */}
            <button className="mdt-go" type="button" disabled={pending || signe}
              title={signe ? "Le mandat est déjà signé" : undefined}
              onClick={() => start(async () => { await envoyerMandatSignature(mandatId, immeubleId, destinataires); setMsg("Envoi journalisé."); })}>
              <span className="ch">›</span> Marquer comme envoyé par Docusign
            </button>
          </div>
          {envoye && <span className="okmsg">Dernier envoi le {dmy(m.date_last_envoi)}{destinataires.length ? ` à ${destinataires.join(", ")}` : ""}.</span>}
          <span className="mdt-hint">
            Le connecteur Docusign n&apos;est pas encore ouvert sur cet environnement : téléchargez le PDF,
            créez l&apos;enveloppe depuis Docusign, puis revenez marquer l&apos;envoi ici — c&apos;est ce
            marquage qui date le dossier. Le retour de signature se constate ci-dessous.
          </span>
        </div>
      </div>

      {/* --- Étape 3 : retour de signature --- */}
      <div className={`mdt-etape${signe ? " ok" : envoye ? "" : " off"}`}>
        <span className="n">4</span>
        <div className="c">
          <b>Retour de signature</b>
          {signe ? (
            <span>
              Mandat signé le {dmy(m.date_signature)}. Il est verrouillé : le numéro {S(m.numero)} est
              définitivement inscrit au registre.
            </span>
          ) : (
            <>
              <span>Dès l&apos;exemplaire signé reçu, déposez-le ici : le mandat passe « En cours » et se verrouille.</span>
              <div className="mdt-btns">
                <label className="mdt-ch">
                  <span>Date de signature</span>
                  <input className="mi" type="date" value={dateSig} onChange={(e) => setDateSig(e.target.value)} />
                </label>
                <label className="mdt-up gros">
                  Déposer l&apos;exemplaire signé
                  <input type="file" accept="application/pdf,image/*" disabled={pending}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const fd = new FormData();
                      fd.set("file", f);
                      start(async () => {
                        const r = await marquerMandatSigne(mandatId, immeubleId, new Date(dateSig).toISOString(), fd);
                        if (!r.ok) setMsg(`Échec : ${r.message}`);
                      });
                    }} />
                </label>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------- Communs */

function Titre({ titre, aide }: { titre: string; aide: string }) {
  return (
    <div className="mdt-titre">
      <h2>{titre}</h2>
      <p>{aide}</p>
    </div>
  );
}

function ReserveBtn({ mandatId, immeubleId, discret }: {
  mandatId: string; immeubleId: string;
  /** Version en ligne, pour la liste des manques (#298) : même action, mais
   *  au format des autres renvois plutôt qu'un gros bouton vert au milieu. */
  discret?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <button className={discret ? "" : "mdt-go"} type="button" onClick={() => setOpen(true)}>
        {discret ? "→ Attribuer un numéro" : <><span className="ch">›</span> Attribuer un numéro</>}
      </button>
      {open && (
        <Modale
          titre="Réserver un numéro"
          onFermer={() => setOpen(false)}
          fermeDehors={false}
          brut
          pied={
            <button className="kgo" type="button" disabled={pending}
              onClick={() => start(async () => { await reserveMandatNumero(mandatId, immeubleId); setOpen(false); })}>
              <span className="ch">›</span> Réserver le numéro
            </button>
          }
        >
          {/* `brut` : le corps porte sa propre taille de texte. */}
          <div className="modal-b" style={{ fontSize: 13, lineHeight: 1.6 }}>
            Une fois le numéro réservé, il ne sera <b>plus possible de supprimer le mandat</b> ni de
            modifier le numéro. Le prochain numéro du registre est attribué automatiquement — séquence
            sans trou, registre loi Hoguet.
          </div>
        </Modale>
      )}
    </>
  );
}

function CancelBtn({ mandatId, immeubleId }: { mandatId: string; immeubleId: string }) {
  const [open, setOpen] = useState(false);
  const [motif, setMotif] = useState("");
  const [refus, setRefus] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button className="mdt-x" type="button" onClick={() => setOpen(true)}>✕ Annuler le mandat</button>
      {open && (
        <Modale
          titre="Annuler le mandat"
          onFermer={() => setOpen(false)}
          fermeDehors={false}
          pied={
            <button className="kgo" type="button" disabled={pending || !motif.trim()}
              style={pending || !motif.trim() ? { opacity: 0.5 } : undefined}
              onClick={() => start(async () => {
                /* Un agent n'annule que ses propres mandats (MAV, 27/10). */
                const r = await cancelMandat(mandatId, immeubleId, motif);
                if (r.ok) setOpen(false); else setRefus(r.message);
              })}>
              <span className="ch">›</span> Confirmer l&apos;annulation
            </button>
          }
        >
          <span className="mlab">Motif de l&apos;annulation</span>
          <input className="min" value={motif} onChange={(e) => setMotif(e.target.value)}
            placeholder="ex. Vendeur ne souhaite plus vendre" />
          {refus && <p className="claude-err">{refus}</p>}
        </Modale>
      )}
    </>
  );
}

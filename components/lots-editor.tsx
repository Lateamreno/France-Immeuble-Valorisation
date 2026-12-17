"use client";

// Tableau des lots — réplique de l'onglet État locatif du BO.
// Retours MAV du 11/08 pris en compte : sélecteur de destinations avec
// compteurs qui recalcule les totaux (droite), unités dans les cellules,
// écarts %/m², en-tête sur 2 lignes sticky avec séparateurs gras entre
// groupes, barre d'outils sticky avec libellés + import/export, typologies
// filtrées par destination.
//
// Retour #379 (25/09) : les anciens onglets Baux et Locataires sont devenus
// des VUES du même tableau. Une ligne = un lot, avec son bail et son
// locataire ; la vue choisie dit seulement quelles colonnes on regarde, et
// une seule barre enregistre tout.
import {
  Fragment, cloneElement, isValidElement, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition,
  type ReactElement, type ReactNode,
} from "react";
import type { BienData } from "@/lib/bubble/server";
import { euros, S } from "@/lib/format";
import {
  addLocataire, addLot, ajouterTypologie, bailDuLot, deleteLot, setLotTravaux, updateLocataire,
  updateLots, type LotPatch,
} from "@/lib/bo/actions";
import { dateMatrice, lireMatrice, matriceCsv, rempli } from "@/lib/bo/matrice";
import { ChampDate } from "@/components/champ-date";
import { PhotosDuLot } from "@/components/photos";
import { BadgeDpe } from "@/components/pictos";
import { PICTOS_DEST, PICTOS_DEST_PLEIN } from "@/components/pictos-destination";
import { LotPleinEcran, LotsCartes } from "@/components/lots-mobile";
import {
  compteAuLot, DESTINATIONS, ETATS_LOT as ETATS, INDICES_BAIL, RATTACHE, TYPES_BAIL, TYPES_DPE as DPES, libelleBail,
} from "@/lib/referentiels";
import { typesFor } from "@/lib/typologies";
import { ModaleDpe } from "@/components/dpe-modale";
import { Modale } from "@/components/modale";
import { useSaisieOuverte } from "@/components/barre-enregistrer";
import { phraseReprise, useBrouillonEcran } from "@/components/brouillon";
import { ClaudeDrive } from "@/components/claude-drive";
import { loyerSecteurDuLot } from "@/lib/bo/loyer-secteur-actions";
import type { LoyerSecteur } from "@/lib/bo/loyer-secteur";
import { usePredictionsLots } from "@/components/predictions-lots";
import { mandatEnVigueur } from "@/lib/diffusion";
import type { LotEvalue } from "@/lib/bo/etude-decoupe";
import { lireComposition, surfacesComposees } from "@/components/niveaux-lot";
import { cleLotsCopro, lotsCoproDuBien, tantiemesDuBien } from "@/lib/bo/lots-copro";
import { coefPropose, premierePartie, surfacePonderee, usageDe, LIBELLE_NIVEAU, NIVEAUX, type NiveauLot } from "@/lib/bo/ponderation";
import { niveauxDuLot } from "@/lib/bo/ponderation";

/* Pictogrammes des pastilles de synthèse, comme dans le BO (retour #42). */
const IC = {
  maison: <><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /></>,
  cle: <><circle cx="8" cy="14" r="4" /><path d="M11 11 20 2M16 6l2.5 2.5M13 9l2 2" /></>,
  lots: <><rect x="8" y="3" width="12" height="14" rx="1.6" /><path d="M16 20H5a1 1 0 0 1-1-1V7" /></>,
  surface: <><path d="M4 9V4h5M20 15v5h-5M4 4l7 7M20 20l-7-7" /></>,
  entree: <><path d="M3 12h11M10 8l4 4-4 4" /><path d="M15 4h6v16h-6" /></>,
  travaux: <><path d="M13 3 4 12l3.5 3.5L14 9M11 12l6 6M14 15l4 4" /></>,
};

/* Pictogramme de destination affiché dans la colonne « Dest. » : le jeu
   partagé de tout le BO (retour #444). */
const IC_DEST = PICTOS_DEST;

/** Les statuts d'un bail, dans l'ordre de la liste (ex-onglet Baux). */
const STATUTS_BAIL = [
  { key: "en_cours", label: "Bail en cours" },
  { key: "impayes", label: "Impayés" },
  { key: "preavis", label: "Préavis déposé" },
  { key: "expulsion", label: "Expulsion en cours" },
] as const;
type StatutBail = (typeof STATUTS_BAIL)[number]["key"];
const statutBail = (s: string): StatutBail =>
  STATUTS_BAIL.find((x) => x.key === s)?.key ?? "en_cours";

/** Cellule Typologie : liste filtrée par destination, et saisie libre dès que
 *  l'agent choisit « Autre » — avec proposition d'enregistrer la nouvelle
 *  typologie, doublons contrôlés (retour MAV #22). */
function CelluleTypologie({
  valeur, destination, ajouts, onChange,
}: {
  valeur: string;
  destination: string;
  ajouts: { destination: string; label: string }[];
  onChange: (v: string) => void;
}) {
  /* Dédoublonnée : pour une annexe, « Autre » est à la fois dans la liste
     de la destination et ajouté en fin par `typesFor`, et React se
     plaignait de deux options sous la même clé. */
  const liste = [...new Set(typesFor(destination, valeur, ajouts))];
  // Contrôle de doublon fait sur le référentiel seul : la valeur en cours de
  // saisie ne doit pas se déclarer elle-même en doublon.
  const reference = typesFor(destination, undefined, ajouts).filter((t) => t !== "Autre");
  const [libre, setLibre] = useState(false);
  const [texte, setTexte] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!libre) {
    return (
      <select className="lcell" value={valeur}
        onChange={(e) => {
          if (e.target.value === "Autre") { setLibre(true); setTexte(""); setMsg(null); }
          else onChange(e.target.value);
        }}>
        <option value="" />
        {liste.map((o) => <option key={o}>{o}</option>)}
      </select>
    );
  }

  const enregistrer = () =>
    start(async () => {
      const r = await ajouterTypologie(destination, texte, reference);
      setMsg(r.message);
      if (r.ok) { onChange(texte.trim()); setLibre(false); }
    });

  return (
    <div className="tlibre">
      <input className="lcell" autoFocus value={texte} placeholder="Typologie…"
        onChange={(e) => { setTexte(e.target.value); setMsg(null); }}
        onBlur={() => { if (texte.trim()) onChange(texte.trim()); }}
        onKeyDown={(e) => { if (e.key === "Escape") setLibre(false); }} />
      <span className="tacts">
        <button type="button" title="Enregistrer cette typologie pour les prochains lots"
          disabled={pending || texte.trim().length < 2} onClick={enregistrer}>+</button>
        <button type="button" title="Revenir à la liste" onClick={() => setLibre(false)}>↺</button>
      </span>
      {msg && <span className="tmsg">{msg}</span>}
    </div>
  );
}

/** Le libellé court d'un lot, tel qu'on le désigne à l'oral : « lot 3 — 2P ». */
const libelleLot = (r: { numero: string; Type_lot: string; Destination: string }) =>
  [r.numero ? `Lot ${r.numero}` : "Lot", r.Type_lot || r.Destination].filter(Boolean).join(" — ");

/**
 * La cellule « type de bail », avec le rattachement à un autre lot (#171).
 *
 * MAV : « parfois on a un appart ou un parking rattaché à un lot avec un loyer
 * global pour les deux. Dans ce cas il y aurait une mention au dossier et dans
 * le bail on indique rattaché à un lot — et quand on choisit ça, une modale
 * pour dire à quel lot c'est rattaché. Dès qu'on change de type de bail ça
 * détache le bien du lot. »
 */
/** La valeur de `lot_rattache` quand on ne sait pas à quel lot (retour #465). */
const LOT_INCONNU = "inconnu";

function CelluleBail({ r, lots, onBail, onLot, onDuree }: {
  r: Row; lots: Row[];
  onBail: (v: string) => void;
  onLot: (v: string) => void;
  /** Bail ferme : sa durée en années (MAV, 04/12). */
  onDuree?: (v: string) => void;
}) {
  const [choix, setChoix] = useState(false);
  const [ferme, setFerme] = useState(false);
  const rattache = r.Type_bail === RATTACHE;
  const cible = lots.find((x) => x.id === r.lot_rattache);
  /* Retour #465 : « ajouter une option rattaché à un lot inconnu » — la cave
     suit un appartement qu'on ne sait pas nommer ; elle compte quand même
     comme occupée. */
  const inconnu = r.lot_rattache === LOT_INCONNU;

  return (
    <>
      {/* Retour #631 : « les lignes des lots rattachés sont plus hautes que le
          reste […] On peut noter par exemple : Avec lot 1. » Le lot tenait sur
          une seconde ligne, sous le type de bail. Une seule case désormais,
          qui dit le lot ; la fenêtre change le lot ou détache. */}
      {/* MAV, 04/12 : « pour les baux fermes, la durée de fermeté […] qu'elle
          s'affiche dans l'état locatif, genre Ferme 12 ans ». La case dit la
          durée ; un clic la règle, ou change de type de bail. */}
      {r.Type_bail === "Ferme" && onDuree ? (
        <button type="button" className={`lcell lot-avec ferme${r.duree_ferme ? "" : " a-dire"}`} onClick={() => setFerme(true)}
          title="Durée ferme du bail — cliquer pour la régler ou changer de type de bail">
          {libelleBail("Ferme", r.duree_ferme) === "Ferme" ? "Ferme — durée ?" : libelleBail("Ferme", r.duree_ferme)}
        </button>
      ) : rattache ? (
        <button type="button" className="lcell lot-avec" onClick={() => setChoix(true)}
          title={inconnu ? "Rattaché à un lot inconnu — changer" : cible ? `Rattaché à ${libelleLot(cible)} — changer` : "Dire à quel lot ce lot est rattaché"}>
          {inconnu ? "Avec lot inconnu" : cible ? `Avec lot ${cible.numero || "?"}` : "Avec quel lot ?"}
        </button>
      ) : (
      <select
        className={`lcell${r.Type_bail === "Vide" ? " red" : ""}`}
        value={r.Type_bail}
        onChange={(e) => {
          onBail(e.target.value);
          /* Changer de bail détache ; choisir « rattaché » demande à quel lot. */
          if (e.target.value === RATTACHE) setChoix(true);
          else onLot("");
          if (e.target.value === "Ferme" && onDuree) setFerme(true);
        }}
      >
        <option value="" />
        {[...new Set([r.Type_bail, ...TYPES_BAIL])].filter(Boolean).map((o) => <option key={o}>{o}</option>)}
      </select>
      )}
      {ferme && onDuree && (
        <Modale titre="Bail ferme" onFermer={() => setFerme(false)} className="etroit"
          pied={<button type="button" className="kgo" onClick={() => setFerme(false)}><span className="ch">›</span> OK</button>}>
          <span className="mlab">Durée ferme, en années</span>
          <input className="min" inputMode="numeric" autoFocus value={r.duree_ferme} placeholder="12"
            onChange={(e) => onDuree(e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
            onKeyDown={(e) => { if (e.key === "Enter") setFerme(false); }} />
          <p className="mhint">L&apos;état locatif et le dossier afficheront « {libelleBail("Ferme", r.duree_ferme || "12")} ». Pensez à enregistrer.</p>
          <span className="mlab">Ou changer de type de bail</span>
          <select className="min" value={r.Type_bail} onChange={(e) => { onBail(e.target.value); onDuree(""); setFerme(false); if (e.target.value === RATTACHE) setChoix(true); }}>
            {TYPES_BAIL.map((o) => <option key={o}>{o}</option>)}
          </select>
        </Modale>
      )}
      {choix && (
        <Modale titre="Rattaché à quel lot ?" onFermer={() => setChoix(false)} className="etroit">
          <p className="mhint">
            Le loyer est encaissé sur l&apos;autre lot : celui-ci reste occupé mais ne
            compte pas une deuxième fois dans les revenus.
          </p>
          <div className="ratt-liste">
            <button
              type="button"
              className={`ratt-l${inconnu ? " on" : ""}`}
              onClick={() => { onLot(LOT_INCONNU); setChoix(false); }}
            >
              <b>Lot inconnu</b>
              <span>Rattaché, sans savoir à quel lot — compte comme occupé</span>
            </button>
            {lots.filter((x) => x.id !== r.id).map((x) => (
              <button
                key={x.id} type="button"
                className={`ratt-l${x.id === r.lot_rattache ? " on" : ""}`}
                onClick={() => { onLot(x.id); setChoix(false); }}
              >
                <b>{libelleLot(x)}</b>
                <span>{x.surface_carrez ? `${x.surface_carrez} m²` : ""}{x.loyer ? ` · ${x.loyer} €/mois` : ""}</span>
              </button>
            ))}
            {/* La case ne montre plus la liste des baux tant que le lot est
                rattaché : c'est d'ici qu'on le détache. */}
            <button type="button" className="ratt-l"
              onClick={() => { onBail("Vide"); onLot(""); setChoix(false); }}>
              <b>Ne plus rattacher</b>
              <span>Le lot redevient « Vide » : choisissez ensuite son type de bail</span>
            </button>
          </div>
        </Modale>
      )}
    </>
  );
}

/**
 * La fenêtre « combien ? » des boutons Dupliquer et Ajouter (retour #375).
 *
 * MAV : « pour dupliquer et ajouter je veux qu'on me demande combien j'en
 * veux avec une petite modale. Pour ajouter je veux que tu me demandes la
 * destination et le type et le nombre de lots à ajouter. » Un immeuble de
 * découpe a vingt caves et douze parkings identiques : les créer un par un,
 * c'est vingt clics puis vingt corrections de destination.
 *
 * Rien ne part en base ici : les lignes naissent à l'écran, et c'est la barre
 * Enregistrer qui les écrit, comme pour une ligne ajoutée à la main.
 */
function ModaleLots({ mode, nbSel, presentes, typologies, onFermer, onValider }: {
  mode: "dupliquer" | "ajouter";
  /** Lots cochés (mode dupliquer) : chacun reçoit le nombre de copies demandé. */
  nbSel: number;
  /** Les destinations déjà présentes dans le bien, proposées en premier. */
  presentes: string[];
  typologies: { destination: string; label: string }[];
  onFermer: () => void;
  /** Surface et loyer : facultatifs, posés sur chacun des lots ajoutés. */
  onValider: (nombre: number, destination: string, type: string, surface?: string, loyer?: string) => void;
}) {
  const [nombre, setNombre] = useState("1");
  const [dest, setDest] = useState(presentes[0] ?? "Logement");
  const [type, setType] = useState("");
  /* MAV, 30/09 : « quand j'ajoute plusieurs lots, il faut pouvoir écrire la
     surface et le loyer hors charges » — douze studios identiques se saisissent
     en une fois, le tableau sert ensuite aux exceptions. */
  const [surface, setSurface] = useState("");
  const [loyer, setLoyer] = useState("");
  /* Deux cents lots d'un coup, c'est déjà une erreur de frappe. */
  const n = Math.max(0, Math.min(200, parseInt(nombre, 10) || 0));
  const total = mode === "dupliquer" ? n * nbSel : n;
  const types = typesFor(dest, undefined, typologies).filter((t) => t !== "Autre");
  const destinations = [...presentes, ...DESTINATIONS.filter((d) => !presentes.includes(d))];
  const valider = () => { if (total > 0) onValider(n, dest, type, surface.trim(), loyer.trim()); };
  const pluriel = total > 1 ? "s" : "";
  /* Un nombre décimal, virgule ou point, rien d'autre. */
  const decimal = (v: string) => v.replace(/[^\d.,]/g, "").replace(/[.,](?=.*[.,])/g, "").slice(0, 9);

  return (
    <Modale
      titre={mode === "dupliquer" ? `Dupliquer ${nbSel > 1 ? `${nbSel} lots` : "le lot"}` : "Ajouter des lots"}
      onFermer={onFermer}
      className="etroit"
      pied={
        <button className="kgo" type="button" disabled={total === 0} onClick={valider}
          style={total === 0 ? { opacity: 0.5 } : undefined}>
          <span className="ch">›</span> {mode === "dupliquer" ? `Dupliquer ${total} lot${pluriel}` : `Ajouter ${total} lot${pluriel}`}
        </button>
      }
    >
      {mode === "ajouter" && (
        <>
          <span className="mlab">Destination</span>
          <select className="min" value={dest} onChange={(e) => { setDest(e.target.value); setType(""); }}>
            {destinations.map((d) => <option key={d}>{d}</option>)}
          </select>
          <span className="mlab">Type</span>
          <select className="min" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">— à préciser dans le tableau —</option>
            {types.map((t) => <option key={t}>{t}</option>)}
          </select>
        </>
      )}
      <span className="mlab">
        {mode === "dupliquer" ? `Combien de copies${nbSel > 1 ? " de chaque lot" : ""} ?` : "Nombre de lots"}
      </span>
      {/* MAV, 25/09 : « je veux pouvoir rentrer le nombre à la main mais aussi
          avec un + − ». Les deux : la case reste tapable, les boutons l'encadrent. */}
      <div className="stepper">
        <button type="button" aria-label="Un de moins" disabled={(parseInt(nombre, 10) || 1) <= 1}
          onClick={() => setNombre(String(Math.max(1, (parseInt(nombre, 10) || 1) - 1)))}>−</button>
        <input
          className="min" autoFocus inputMode="numeric" value={nombre}
          onChange={(e) => setNombre(e.target.value.replace(/\D/g, "").slice(0, 3))}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); valider(); }
            if (e.key === "ArrowUp") { e.preventDefault(); setNombre(String(Math.min(200, (parseInt(nombre, 10) || 0) + 1))); }
            if (e.key === "ArrowDown") { e.preventDefault(); setNombre(String(Math.max(1, (parseInt(nombre, 10) || 1) - 1))); }
          }}
        />
        <button type="button" aria-label="Un de plus" disabled={(parseInt(nombre, 10) || 0) >= 200}
          onClick={() => setNombre(String(Math.min(200, (parseInt(nombre, 10) || 0) + 1)))}>+</button>
      </div>
      {mode === "ajouter" && (
        <div className="mlots-duo">
          <label>
            <span className="mlab">Surface Carrez</span>
            <span className="mlots-unite">
              <input className="min" inputMode="decimal" placeholder="—" value={surface}
                onChange={(e) => setSurface(decimal(e.target.value))}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); valider(); } }} />
              <b>m²</b>
            </span>
          </label>
          <label>
            <span className="mlab">Loyer hors charges</span>
            <span className="mlots-unite">
              <input className="min" inputMode="decimal" placeholder="—" value={loyer}
                onChange={(e) => setLoyer(decimal(e.target.value))}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); valider(); } }} />
              <b>€/mois</b>
            </span>
          </label>
        </div>
      )}
      <p className="mhint">
        {mode === "dupliquer"
          ? "Les copies reprennent le lot coché — sans son bail ni son locataire — et prennent les numéros suivants."
          : `Les lots prennent les numéros suivants${surface.trim() || loyer.trim() ? ", avec la même surface et le même loyer" : ""} ; tout se règle ensuite dans le tableau.`}
        {" "}Rien n&apos;est écrit avant « Enregistrer ».
      </p>
    </Modale>
  );
}

type Row = {
  id: string; isNew: boolean;
  /** Rang d'affichage choisi à la souris (#82) — il ne touche pas au numéro. */
  ordre: number;
  /** Travaux d'un lot pas encore enregistré (#84) : posés au moment du save. */
  travaux: string;
  /* Ce à quoi les travaux du lot correspondent (retour #254). Vide tant que
     l'agent n'a pas répondu ; on ne le lui demande qu'à la saisie d'un
     montant, pas à l'ouverture de l'écran. */
  travaux_objet: string;
  travaux_urgence: string;
  batiment: string; etage: string; numero: string;
  Destination: string; Type_lot: string;
  surface_carrez: string; surface_sol: string;
  Type_bail: string; loyer: string; loyer_max: string;
  /** Charges mensuelles du lot, payées par le locataire (MAV, 04/12). */
  charges: string;
  /** Bail ferme : sa durée ferme en années (MAV, 04/12 : « Ferme 12 ans »). */
  duree_ferme: string;
  /** Surfaces par niveau d'une ligne Commerce, en JSON (MAV, 14/12) : la
   *  source de la surface pondérée du dossier. Vide sinon. */
  niveaux: string;
  /** #171 — l'autre lot avec lequel celui-ci est loué, sous un loyer unique. */
  lot_rattache: string;
  Etat: string; Type_dpe: string; renov_year: string;
  commentaire: string;
  /** Le prix de vente retenu pour le lot, honoraires inclus, saisi à la main
   *  (vues Valeurs et Copropriété, MAV 15/11). */
  prix_retenu: string;
  /** Les tantièmes de copropriété du lot (vue Copropriété, MAV 15/11). */
  tantiemes: string;
  tantiemes_sur: string;
  lots_copro: string;
  /** Le lot avec lequel celui-ci se vend (une cave ou un parking rattaché à un
   *  appartement pour la vente) — au cas par cas, vide s'il se vend seul. */
  vente_avec: string;
  /* Le bail du lot (ex-onglet Baux, #379). Une case vide reste vide : le bail
     n'est créé en base que si l'agent écrit quelque chose. */
  b_loyer: string; b_dg: string; b_entree: string;
  b_indice: string; b_i0: string; b_i1: string;
  b_statut: string; b_com: string;
  /* Le locataire du lot (ex-onglet Locataires, #379). `l_pm` vaut « oui »
     pour une société. */
  l_pm: string; l_civ: string; l_prenom: string; l_nom: string;
  l_phone: string; l_email: string; l_com: string;
};

/** Les champs du bail et du locataire, à comparer avant d'écrire. */
const CHAMPS_BAIL = ["b_loyer", "b_dg", "b_entree", "b_indice", "b_i0", "b_i1", "b_statut", "b_com"] as const;
const CHAMPS_LOC = ["l_pm", "l_civ", "l_prenom", "l_nom", "l_phone", "l_email", "l_com"] as const;
/** Ce que porte une ligne sans bail ni locataire. */
const VIDE_BAIL_LOC: Pick<Row, (typeof CHAMPS_BAIL)[number] | (typeof CHAMPS_LOC)[number]> = {
  b_loyer: "", b_dg: "", b_entree: "", b_indice: "", b_i0: "", b_i1: "", b_statut: "en_cours", b_com: "",
  l_pm: "", l_civ: "", l_prenom: "", l_nom: "", l_phone: "", l_email: "", l_com: "",
};
const differe = (avant: Row | undefined, r: Row, champs: readonly (keyof typeof VIDE_BAIL_LOC)[]) =>
  champs.some((c) => (avant?.[c] ?? VIDE_BAIL_LOC[c]) !== r[c]);

const N = (s: string) => {
  /* « 17 794 » collé depuis un avis : l'espace (fine ou insécable comprise)
     coupait le nombre à 17 (retour #482). */
  const v = parseFloat(s.replace(/[\s  ]/g, "").replace(",", "."));
  return Number.isFinite(v) ? v : undefined;
};

/** Deux valeurs de case égales, « 977,86 » valant « 977.86 ». */
const egalValeur = (x: string, y: string) => x === y || (N(x) !== undefined && N(x) === N(y));

/** Les cases d'une ligne de matrice, aux noms du tableau ; une case vide reste vide. */
function champsMatrice(o: Record<string, string>, bail: Record<string, string>, loc: Record<string, string>): Partial<Row> {
  return {
    batiment: o.batiment ?? "", etage: o.etage ?? "", numero: o.numero ?? "",
    Destination: o.Destination ?? "", Type_lot: o.Type_lot ?? "",
    surface_carrez: o.surface_carrez ?? "", surface_sol: o.surface_sol ?? "",
    Type_bail: o.Type_bail ?? "", loyer: o.loyer ?? "", loyer_max: o.loyer_max ?? "", charges: o.charges ?? "",
    Etat: o.Etat ?? "", Type_dpe: o.Type_dpe ?? "", renov_year: o.renov_year ?? "", commentaire: o.commentaire ?? "",
    b_loyer: bail.loyer_initial ?? "", b_dg: bail.depot_garantie ?? "",
    b_entree: dateMatrice(bail.date_entree ?? ""), b_indice: bail.indice ?? "",
    b_i0: bail.indice_signature ?? "", b_i1: bail.indice_actuel ?? "",
    b_statut: bail.statut ? statutBail(bail.statut) : "", b_com: bail.commentaire ?? "",
    l_pm: /^(oui|o|x|vrai|true|1)$/i.test((loc.societe ?? "").trim()) ? "oui" : "",
    l_civ: loc.civilite ?? "", l_prenom: loc.prenom ?? "", l_nom: loc.nom ?? "",
    l_phone: loc.telephone ?? "", l_email: loc.email ?? "", l_com: loc.commentaire ?? "",
  };
}

/** « 1 180 », « 57,91 » : le nombre à la française, hors saisie. */
const enFrancais = (s: string) => {
  const v = N(s);
  return v === undefined ? s : v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
};
/** « 15 000 € », toujours en entier (MAV, 27/10 : « oublie les k€ »). */
const montant = (v: number) => `${Math.round(v).toLocaleString("fr-FR")} €`;

/** D'où vient la prédiction d'un lot, dite au survol (vue Valeurs). */
function originePrediction(p: LotEvalue): string {
  const m2 = (n?: number) => (n ? `${Math.round(n).toLocaleString("fr-FR")} €/m²` : "");
  if (p.methode === "rendement") return `Au rendement : ${montant(p.loyerAnnuel)} de loyer par an à ${p.rendement} % (étude découpe)`;
  if (p.methode === "forfait") return `Au forfait ${p.forfait === "Parking" ? "parking" : "cave"} saisi dans l'étude découpe`;
  if (p.methode === "aucune") return "Pas de prédiction : typologie sans vente DVF, ou lot non chiffrable";
  const aj = p.ajustementPct ? `, ajustée de ${p.ajustementPct > 0 ? "+" : ""}${p.ajustementPct} %` : "";
  return `${Math.round(p.surface)} m² × ${m2(p.prixM2Secteur)} (médiane du secteur, ${p.libelle})${aj}`;
}

/**
 * Une case de nombre (retour MAV du 27/10 : « passe au format français »).
 * Hors saisie, le nombre s'affiche à la française ; à la saisie, la virgule
 * remplace le point et rien d'autre ne bouge. La base reçoit ce qui est tapé,
 * que `nb` sait lire (virgule, espaces).
 */
function CaseNombre({ value, onChange, onFocus, onBlur, placeholder }: {
  value: string; onChange: (v: string) => void; onFocus?: () => void; onBlur?: () => void;
  placeholder?: string;
}) {
  const [saisie, setSaisie] = useState(false);
  return (
    <input className="lcell num" placeholder={placeholder} value={saisie ? value.replace(".", ",") : enFrancais(value)}
      onFocus={() => { setSaisie(true); onFocus?.(); }}
      onBlur={() => { setSaisie(false); onBlur?.(); }}
      onChange={(e) => onChange(e.target.value)} />
  );
}

/** Le nombre d'une partie du lot : la saisie garde ce qui est tapé (« 64, »). */
function PartieNombre({ valeur, onChange, placeholder, titre }: {
  valeur?: number; onChange: (v: number | undefined) => void; placeholder?: string; titre?: string;
}) {
  return (
    <input className="lcell num" inputMode="decimal" placeholder={placeholder} title={titre}
      defaultValue={valeur !== undefined ? String(valeur).replace(".", ",") : ""}
      onChange={(e) => {
        const s = e.target.value;
        const v = Number(s.replace(/\s/g, "").replace(",", "."));
        onChange(s.trim() && Number.isFinite(v) ? v : undefined);
      }} />
  );
}
const SUGGESTIONS_PARTIE = ["Salle", "Boutique", "Réserve", "Sous-sol", "Cave", "Parking", "Bureau", "Mezzanine", "Cour", "Terrasse"];

/* Les types de bail qui veulent dire « personne dedans ». */
const BAIL_VIDE = new Set(["", "Vide", "n.c."]);

/**
 * Le type de bail se déduit du loyer (retour #171).
 *
 * MAV : « dès que je mets un loyer actuel il passe automatiquement au moins
 * en n.c. — ce qui veut dire qu'on n'a pas encore mis l'info mais que c'est
 * loué. À l'inverse si je mets qu'un loyer potentiel alors le bien est
 * considéré comme vide, puisqu'il n'y a pas de loyer actuel. »
 *
 * On ne touche jamais à un type de bail CHOISI : passer de « Habitation » à
 * « n.c. » parce qu'un loyer a bougé serait une perte d'information. On ne
 * remplit que ce qui était vide, et on ne vide que ce qu'on avait rempli.
 */
function bailDeduit(r: Row, champ: keyof Row, valeur: string): Partial<Row> | null {
  if (champ !== "loyer") return null;
  const loue = (N(valeur) ?? 0) > 0;
  if (loue && BAIL_VIDE.has(r.Type_bail)) return { Type_bail: "n.c." };
  if (!loue && r.Type_bail === "n.c.") return { Type_bail: "Vide" };
  return null;
}

const num = (v: unknown) => (typeof v === "number" ? v : undefined);

function toRow(
  l: Record<string, unknown>, i: number, travaux = "",
  bail?: Record<string, unknown>, loc?: Record<string, unknown>,
): Row {
  /* Un lot composé (MAV, 14/12) : ses surfaces se relisent sur sa composition,
     au sol la totale, en Carrez la pondérée — et partent ainsi au prochain
     enregistrement de la ligne. */
  const compo = !compteAuLot(S(l.Destination)) && Array.isArray(l.niveaux) && l.niveaux.length
    ? surfacesComposees(JSON.stringify(l.niveaux)) : null;
  return {
    id: String(l._id), isNew: false,
    ordre: typeof l.ordre === "number" ? (l.ordre as number) : i,
    travaux,
    travaux_objet: "", travaux_urgence: "",
    batiment: S(l.batiment), etage: S(l.etage), numero: S(l.numero),
    Destination: S(l.Destination), Type_lot: S(l.Type_lot),
    surface_carrez: compo ? String(compo.ponderee) : S(l.surface_carrez),
    surface_sol: compo ? String(compo.totale) : S(l.surface_sol),
    /* Même déduction que sur la saisie (#171) : un lot qui encaisse un loyer
       n'est pas « Vide », même si personne n'a encore choisi le type de bail.
       Les lignes déjà en base s'affichent donc juste, et la valeur déduite
       part en base au prochain enregistrement de la ligne. */
    Type_bail: (N(S(l.loyer)) ?? 0) > 0 && BAIL_VIDE.has(S(l.Type_bail)) ? "n.c." : S(l.Type_bail),
    loyer: S(l.loyer), loyer_max: S(l.loyer_max), charges: S(l.charges), duree_ferme: S(l.duree_ferme),
    niveaux: Array.isArray(l.niveaux) && l.niveaux.length ? JSON.stringify(l.niveaux) : "",
    lot_rattache: S(l.lot_rattache),
    Etat: S(l.Etat), Type_dpe: S(l.Type_dpe), renov_year: S(l.renov_year),
    commentaire: S(l.commentaire),
    prix_retenu: S(l.prix_retenu), tantiemes: S(l.tantiemes), tantiemes_sur: S(l.tantiemes_sur), lots_copro: S(l.lots_copro), vente_avec: S(l.vente_avec),
    b_loyer: S(num(bail?.loyer_init)),
    b_dg: S(num(bail?.depot_garantie)),
    b_entree: typeof bail?.date_start === "string" ? (bail.date_start as string).slice(0, 10) : "",
    b_indice: S(bail?.indice_type),
    b_i0: S(num(bail?.indice_init)),
    b_i1: S(num(bail?.indice_actuel)),
    b_statut: bail?.expulsion === true ? "expulsion"
      : bail?.impayes === true ? "impayes"
      : bail?.preavis === true ? "preavis" : "en_cours",
    b_com: S(bail?.commentaire),
    l_pm: loc?.pm === true ? "oui" : "",
    l_civ: S(loc?.["pp_civilité"]),
    l_prenom: S(loc?.["pp_prénom"]),
    l_nom: loc?.pm === true ? S(loc?.pm_nom) : S(loc?.pp_nom),
    l_phone: S(loc?.phone),
    l_email: S(loc?.email),
    l_com: S(loc?.commentaire),
  };
}

/**
 * Effacer une case doit effacer la donnée (retour #255).
 *
 * MAV : « quand je supprime une surface et que j'enregistre, ça me remet
 * l'ancienne surface que j'avais renseignée ». Le patch écartait les chaînes
 * vides — ce qui est juste à la création, où une case vide n'a rien à dire,
 * mais faux à la modification : le champ ne partait plus du tout et la base
 * gardait sa valeur d'avant. On envoie donc `null`, qui traverse le nettoyage
 * et écrase pour de bon.
 *
 * Une saisie illisible (« abc » dans une case de nombre) reste écartée : elle
 * ne dit ni une valeur ni un effacement, mieux vaut ne rien toucher.
 */
const txt = (s: string) => (s.trim() === "" ? null : s);
/** Les niveaux saisis, relus comme la base les rendra ; `null` s'il n'en reste aucun. */
const lireNiveaux = (json: string) => {
  try {
    const n = niveauxDuLot(JSON.parse(json));
    return n.length ? n : null;
  } catch {
    return null;
  }
};
const nb = (s: string) => (s.trim() === "" ? null : N(s));

/** Ce que la fenêtre du retour #254 a recueilli, prêt pour `setLotTravaux`. */
const objetTravaux = (r: Row) => ({
  description: r.travaux_objet.trim() || undefined,
  urgence: (["Haute", "Moyenne", "Basse"] as const).find((u) => u === r.travaux_urgence),
});

/** `avecOrdre` n'est vrai qu'après un glisser-déposer : sans cela, éditer un
 *  seul lot lui donnerait un rang que les autres n'ont pas. */
function toPatch(r: Row, avecOrdre = false): LotPatch {
  return {
    ...(avecOrdre ? { ordre: r.ordre } : null),
    batiment: txt(r.batiment),
    etage: txt(r.etage),
    numero: nb(r.numero),
    Destination: txt(r.Destination),
    Type_lot: txt(r.Type_lot),
    surface_carrez: nb(r.surface_carrez),
    surface_sol: nb(r.surface_sol),
    Type_bail: txt(r.Type_bail),
    /* Le rattachement ne survit pas au type de bail : « dès qu'on change de
       type de bail ça détache le bien du lot » (#171). */
    lot_rattache: r.Type_bail === RATTACHE ? txt(r.lot_rattache) : null,
    loyer: nb(r.loyer),
    loyer_max: nb(r.loyer_max),
    charges: nb(r.charges),
    /* La durée ferme ne survit pas au type de bail : elle n'a de sens que pour un bail ferme. */
    duree_ferme: r.Type_bail === "Ferme" ? nb(r.duree_ferme) : null,
    /* La composition du lot (MAV, 14/12) : toute destination, sauf une cave
       ou un parking, qui se comptent au lot et n'ont rien à composer. */
    niveaux: !compteAuLot(r.Destination) && r.niveaux ? lireNiveaux(r.niveaux) : null,
    Etat: txt(r.Etat),
    Type_dpe: txt(r.Type_dpe),
    renov_year: nb(r.renov_year),
    commentaire: txt(r.commentaire),
    prix_retenu: nb(r.prix_retenu),
    tantiemes: nb(r.tantiemes),
    tantiemes_sur: nb(r.tantiemes_sur),
    lots_copro: txt(r.lots_copro),
    vente_avec: txt(r.vente_avec),
  };
}

/* ---------- Les colonnes et les vues du tableau (retour #379) ---------- */

/**
 * MAV : « pour les 4 menus en haut on va les fusionner (sauf les charges) et
 * on va faire en sorte que ce soit juste des boutons à actionner et que ça
 * change les entrées de l'état locatif. En gros je clique sur Baux, ça enlève
 * les colonnes état, travaux, DPE, date de réno, HC max, €/m² max et ça me
 * met les colonnes indispensables du bail. Pareil pour les locataires. […]
 * Limite je devrais pouvoir sélectionner dans un menu déroulant avec des
 * cases à cocher les colonnes que je veux afficher. Néanmoins je veux
 * toujours avoir l'option de base. »
 *
 * D'où : UNE liste de colonnes, trois vues toutes faites, une vue à soi.
 */
export type ColKey =
  | "bat" | "etg" | "num" | "dest" | "type" | "carrez" | "sol"
  | "bail" | "hc" | "hcm2" | "hcmax" | "hcmaxm2" | "ch"
  | "etat" | "travaux" | "dpe" | "renov"
  | "b_loyer" | "b_dg" | "b_entree" | "b_indice" | "b_i0" | "b_i1" | "b_revise" | "b_statut" | "b_com"
  | "l_pm" | "l_civ" | "l_prenom" | "l_nom" | "l_phone" | "l_email" | "l_com"
  | "ncopro" | "tant" | "venteavec"
  | "pred" | "prix" | "honos" | "nv" | "prixm2"
  | "commentaire" | "photos";

type Colonne = {
  /** L'en-tête, court : la colonne est étroite. */
  label: string;
  /** Le libellé du menu « Colonnes », quand l'en-tête seul ne suffit pas. */
  menu?: string;
  /* Largeurs relevées sur la capture du BO, en poids relatifs. Elles sont
     normalisées à 100 % sur les seules colonnes affichées : masquer une
     colonne ne doit pas faire grossir la case à cocher (retour #52). */
  poids: number;
  /* Retour MAV du 27/10 : largeur fixe en pixels, relevée sur l'état locatif
     du BO Bubble. Le commentaire n'en a pas : il prend ce qui reste. Une
     colonne sans `px` en reçoit une tirée de son poids. */
  px?: number;
  /* En vue compacte il reste moins de colonnes : les repères (étage, numéro,
     destination) peuvent respirer, sinon ils tronquent leur contenu. */
  poidsCompact?: number;
  /* Colonnes que le BO laisse tomber quand la fenêtre se resserre (retour
     #54) : il ne garde que ce qui se lit à 1 000 px. */
  large?: boolean;
};

/** Les colonnes de texte libre, qui prennent la largeur restante. */
/** Le champ de la ligne que montre chaque colonne (pour signaler une case changée). */
const CHAMP_DE: Partial<Record<ColKey, keyof Row>> = {
  bat: "batiment", etg: "etage", num: "numero", dest: "Destination", type: "Type_lot",
  carrez: "surface_carrez", sol: "surface_sol", bail: "Type_bail", hc: "loyer", hcmax: "loyer_max", ch: "charges",
  etat: "Etat", dpe: "Type_dpe", renov: "renov_year", commentaire: "commentaire",
  b_loyer: "b_loyer", b_dg: "b_dg", b_entree: "b_entree", b_indice: "b_indice", b_i0: "b_i0", b_i1: "b_i1",
  prix: "prix_retenu", ncopro: "lots_copro", tant: "tantiemes", venteavec: "vente_avec",
  b_statut: "b_statut", b_com: "b_com", l_pm: "l_pm", l_civ: "l_civ", l_prenom: "l_prenom", l_nom: "l_nom",
  l_phone: "l_phone", l_email: "l_email", l_com: "l_com",
};

const LIBRES = new Set<ColKey>(["commentaire", "b_com", "l_com"]);

export const COLONNES: Record<ColKey, Colonne> = {
  bat: { label: "Bat.", menu: "Bâtiment", poids: 1.8, px: 30, large: true },
  etg: { label: "Etg", menu: "Étage", poids: 2.1, px: 32, poidsCompact: 3.4 },
  num: { label: "N°", menu: "Numéro", poids: 2.5, px: 34, poidsCompact: 3.4 },
  dest: { label: "Dest.", menu: "Destination", poids: 2.1, px: 34, poidsCompact: 3.2 },
  type: { label: "Type", poids: 6.8, px: 100 },
  carrez: { label: "Carrez", menu: "Surface Carrez", poids: 5.6, px: 80 },
  sol: { label: "Au sol", menu: "Surface au sol", poids: 5.6, px: 80, large: true },
  bail: { label: "Type bail", menu: "Type de bail", poids: 7.9, px: 100 },
  hc: { label: "HC actuel", menu: "Loyer HC actuel", poids: 6.0, px: 82 },
  hcm2: { label: "€/m²", menu: "€/m² actuel", poids: 4.2, px: 58, large: true },
  hcmax: { label: "HC max", menu: "Loyer HC max", poids: 6.0, px: 82 },
  hcmaxm2: { label: "€/m²", menu: "€/m² max", poids: 4.2, px: 58, large: true },
  /* MAV, 04/12 : « une colonne pour rentrer les charges dans l'état locatif ». */
  ch: { label: "Charges", menu: "Charges mensuelles (payées par le locataire)", poids: 5.6, px: 78 },
  etat: { label: "Etat", menu: "État du lot", poids: 5.2, px: 80 },
  travaux: { label: "Travaux", poids: 4.6, px: 70, large: true },
  dpe: { label: "DPE", poids: 3.6, px: 44 },
  /* « Date réno. » ne tenait pas dans 3.6 : l'en-tête se coupait et l'année
     saisie débordait de sa case (retour #251). */
  renov: { label: "Date réno.", menu: "Date de rénovation", poids: 5.4, px: 68, poidsCompact: 6.0 },
  /* En-têtes courts : à seize colonnes, « Loyer initial » se coupait en
     « Loyer ini… » ; le libellé entier reste dans le menu Colonnes. */
  b_loyer: { label: "Loyer init.", menu: "Loyer initial", poids: 5.0 },
  b_dg: { label: "Dépôt", menu: "Dépôt de garantie", poids: 5.0 },
  b_entree: { label: "Entrée", menu: "Date d'entrée", poids: 8.5, px: 96 },
  b_indice: { label: "Indice", poids: 4.0 },
  b_i0: { label: "Ind. sign.", menu: "Indice à la signature", poids: 4.8 },
  b_i1: { label: "Ind. actuel", menu: "Indice actuel", poids: 4.8 },
  b_revise: { label: "Révisé", menu: "Loyer révisé", poids: 4.8 },
  b_statut: { label: "Statut bail", menu: "Statut du bail", poids: 6.5 },
  b_com: { label: "Comm. bail", menu: "Commentaire du bail", poids: 10, large: true },
  l_pm: { label: "Personne", menu: "Physique / morale", poids: 7.0 },
  l_civ: { label: "Civ.", menu: "Civilité", poids: 3.2 },
  l_prenom: { label: "Prénom", poids: 6.5 },
  l_nom: { label: "Nom", menu: "Nom / raison sociale", poids: 8.0 },
  l_phone: { label: "Téléphone", poids: 6.5 },
  l_email: { label: "E-mail", poids: 9.0 },
  l_com: { label: "Comm. locataire", menu: "Commentaire du locataire", poids: 10, large: true },
  /* La valeur des lots (MAV, 15/11) : la prédiction de l'étude de découpe,
     le prix retenu à la main, et ce qu'il fait au m². */
  pred: { label: "Prédiction", menu: "Prédiction (étude découpe)", poids: 7.6, px: 134 },
  /* MAV, 15/11 : le prix retenu est honoraires inclus. */
  prix: { label: "Prix HAI", menu: "Prix retenu HAI", poids: 7.0, px: 108 },
  honos: { label: "Honoraires", menu: "Honoraires (mandat de l'immeuble)", poids: 6.0, px: 92 },
  nv: { label: "Net vendeur", poids: 6.6, px: 100 },
  prixm2: { label: "€/m²", menu: "€/m² HAI", poids: 6.0, px: 96 },
  /* La copropriété (MAV, 15/11) : tantièmes, et le rattachement de vente au cas par cas. */
  /* MAV, 15/12 (#675) : le n° de copro et les tantièmes « sur combien », au
     lot (le bail) ou à ses parties. */
  ncopro: { label: "N° copro", menu: "N° de lot de copropriété", poids: 4.4, px: 66 },
  tant: { label: "Tantièmes", menu: "Tantièmes / sur combien", poids: 7.2, px: 120 },
  venteavec: { label: "Vendu avec", menu: "Vendu avec (rattachement de vente)", poids: 7.0, px: 120 },
  commentaire: { label: "Commentaire", menu: "Commentaire du lot", poids: 9.0 },
  photos: { label: "Photos", poids: 2.9, px: 30, large: true },
};

/** Les groupes de l'en-tête, dans l'ordre du tableau. */
export const GROUPES: { label: string; cols: ColKey[] }[] = [
  { label: "Référence", cols: ["bat", "etg", "num"] },
  { label: "Général", cols: ["dest", "type", "carrez", "sol"] },
  { label: "Loyer", cols: ["bail", "hc", "hcm2", "hcmax", "hcmaxm2", "ch"] },
  { label: "Etat", cols: ["etat", "travaux", "dpe", "renov"] },
  { label: "Bail", cols: ["b_loyer", "b_dg", "b_entree", "b_indice", "b_i0", "b_i1", "b_revise", "b_statut", "b_com"] },
  { label: "Locataire", cols: ["l_pm", "l_civ", "l_prenom", "l_nom", "l_phone", "l_email", "l_com"] },
  { label: "Copropriété", cols: ["ncopro", "tant", "venteavec"] },
  { label: "Valeur", cols: ["pred", "prix", "honos", "nv", "prixm2"] },
  { label: "Autres", cols: ["commentaire", "photos"] },
];
const ORDRE: ColKey[] = GROUPES.flatMap((g) => g.cols);
/** Sans numéro, destination et type, une ligne ne dit plus de quel lot elle parle. */
export const FIXES = new Set<ColKey>(["num", "dest", "type"]);

export type Vue = "base" | "baux" | "locataires" | "valeurs" | "copro" | "perso";
export const VUES: Record<Exclude<Vue, "perso">, ColKey[]> = {
  /* L'état locatif « de base » : ce que l'écran montrait jusqu'ici. */
  base: ["bat", "etg", "num", "dest", "type", "carrez", "sol", "bail", "hc", "hcm2", "hcmax", "hcmaxm2", "ch",
    "etat", "travaux", "dpe", "renov", "commentaire", "photos"],
  /* Le bail : on garde de quoi reconnaître le lot et son loyer, on ôte
     l'état, les travaux, le DPE, la date de réno et le potentiel. */
  baux: ["etg", "num", "dest", "type", "carrez", "bail", "hc", "ch",
    "b_loyer", "b_dg", "b_entree", "b_indice", "b_i0", "b_i1", "b_revise", "b_statut", "b_com"],
  /* Le locataire : qui, comment le joindre, depuis quand, et où en est
     son bail (préavis, impayés). */
  locataires: ["etg", "num", "dest", "type", "carrez", "bail", "hc", "b_entree", "b_statut",
    "l_pm", "l_civ", "l_prenom", "l_nom", "l_phone", "l_email", "l_com"],
  /* La valeur (MAV, 15/11) : de quoi reconnaître le lot et le juger — étage,
     surface, occupation, état, DPE — puis la prédiction et le prix retenu. */
  valeurs: ["etg", "num", "dest", "type", "carrez", "bail", "hc", "etat", "dpe", "pred", "prix", "prixm2", "commentaire"],
  /* La copropriété (MAV, 15/11) : « les tantièmes, le prix estimé, puis à
     terme le prix HAI du mandat de vente », lot par lot, pour vendre les lots. */
  copro: ["etg", "num", "dest", "type", "carrez", "bail", "ncopro", "tant", "venteavec", "pred", "prix", "honos", "nv", "prixm2"],
};
export const VUES_LISTE = [
  { key: "base", label: "État locatif", picto: "lots" },
  { key: "baux", label: "Baux", picto: "baux" },
  { key: "locataires", label: "Locataires", picto: "locataires" },
  { key: "valeurs", label: "Valeurs", picto: "valeurs" },
  { key: "copro", label: "Copropriété", picto: "copro" },
] as const;

const CLE_VUE = "bo.locatif.vue";

/* Le stockage local est une source EXTERNE à React : on s'y abonne plutôt
   que de le recopier dans un état après coup. Si le navigateur le refuse
   (navigation privée), la mémoire du module prend le relais le temps de la
   page. */
const ECOUTEURS = new Set<() => void>();
let memoireVue: string | null = null;
const lireVue = () => {
  try { return localStorage.getItem(CLE_VUE) ?? memoireVue; } catch { return memoireVue; }
};
const ecrireVue = (v: Vue, p: ColKey[]) => {
  memoireVue = JSON.stringify({ vue: v, perso: p });
  try { localStorage.setItem(CLE_VUE, memoireVue); } catch { /* on garde la mémoire du module */ }
  ECOUTEURS.forEach((f) => f());
};
const abonnerVue = (f: () => void) => {
  ECOUTEURS.add(f);
  window.addEventListener("storage", f);
  return () => { ECOUTEURS.delete(f); window.removeEventListener("storage", f); };
};
/** Relit ce qui est mémorisé, en ne gardant que ce qui existe encore. */
const decoderVue = (brut: string | null): { vue: Vue; perso: ColKey[] } => {
  try {
    const m = JSON.parse(brut ?? "null") as { vue?: unknown; perso?: unknown } | null;
    if (!m || typeof m !== "object") return { vue: "base", perso: VUES.base };
    const vue: Vue = m.vue === "perso" || (typeof m.vue === "string" && m.vue in VUES) ? (m.vue as Vue) : "base";
    const perso = Array.isArray(m.perso)
      ? ORDRE.filter((c) => (m.perso as unknown[]).includes(c) || FIXES.has(c))
      : VUES.base;
    return { vue, perso };
  } catch { return { vue: "base", perso: VUES.base }; }
};

/**
 * La vue choisie, mémorisée par navigateur (localStorage, pas en base) :
 * c'est une préférence d'écran, pas une donnée de l'immeuble. Le rendu
 * serveur ne connaît pas le stockage : il rend la vue de base, et le
 * navigateur applique la sienne aussitôt monté.
 */
export function useVueLocatif() {
  const brut = useSyncExternalStore(abonnerVue, lireVue, () => null);
  const { vue, perso } = useMemo(() => decoderVue(brut), [brut]);
  const colonnes = vue === "perso" ? perso : VUES[vue];
  const setVue = (v: Vue) => ecrireVue(v, perso);
  /* Cocher ou décocher une colonne, c'est composer SA vue : on part de ce
     qui est affiché, quelle que soit la vue d'origine. */
  const basculer = (c: ColKey) => {
    if (FIXES.has(c)) return;
    const n = colonnes.includes(c) ? colonnes.filter((x) => x !== c) : ORDRE.filter((x) => x === c || colonnes.includes(x));
    ecrireVue("perso", n);
  };
  return { vue, colonnes, setVue, basculer };
}

/** Le bouton « Colonnes ▾ » et sa liste de cases à cocher (retour #379). */
export function MenuColonnes({ colonnes, actif, onBasculer }: {
  colonnes: ColKey[];
  /** Vrai quand la vue affichée est celle composée ici. */
  actif: boolean;
  onBasculer: (c: ColKey) => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOuvert(false); };
    const echap = (e: KeyboardEvent) => { if (e.key === "Escape") setOuvert(false); };
    document.addEventListener("mousedown", dehors);
    document.addEventListener("keydown", echap);
    return () => { document.removeEventListener("mousedown", dehors); document.removeEventListener("keydown", echap); };
  }, [ouvert]);
  return (
    <div className="lcol" ref={ref}>
      <button type="button" className={`ftab${actif ? " on" : ""}`} aria-expanded={ouvert}
        title="Choisir les colonnes affichées" onClick={() => setOuvert((o) => !o)}>
        Colonnes <span className="chev">▾</span>
      </button>
      {ouvert && (
        <div className="lcol-menu" role="menu">
          {GROUPES.map((g) => (
            <div key={g.label} className="lcol-g">
              <b>{g.label}</b>
              {g.cols.map((c) => (
                <label key={c} className={FIXES.has(c) ? "fixe" : undefined}>
                  <input type="checkbox" checked={colonnes.includes(c)} disabled={FIXES.has(c)}
                    onChange={() => onBasculer(c)} />
                  {COLONNES[c].menu ?? COLONNES[c].label}
                </label>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** En dessous, les colonnes secondaires ne tiennent plus lisiblement. */
const SEUIL_COMPACT = 1000;
/** En dessous, aucun tableau ne tient : on passe aux cartes (téléphone). */
const SEUIL_MOBILE = 640;

const PLURIEL: Record<string, string> = {
  Logement: "Logements", Commerce: "Commerces", Bureau: "Bureaux",
  Logistique: "Entrepôts", Cave: "Caves", Parking: "Parkings", Annexe: "Annexes",
};

export function LotsEditor({ b, colonnes: choisies = VUES.base }: {
  b: BienData;
  /** Les colonnes de la vue en cours (#379) ; la vue de base à défaut. */
  colonnes?: ColKey[];
}) {
  const immeubleId = String(b.im._id);
  /* Le recensement ADEME (#DPE) : une fenêtre de consultation, hors de la
     mémoire d'écran — une fenêtre ouverte n'est pas un travail à retrouver. */
  const [dpe, setDpe] = useState(false);
  /* Le montant des travaux du lot est une valeur de la ligne comme une autre :
     il attend le bouton Enregistrer, il ne part plus tout seul (#90). */
  /* Une ligne de travaux commune à plusieurs lots (Gennevilliers : 150 000 €
     de rénovation énergétique sur 23 lots) se répartit au prorata de la
     surface au sol, comme le faisait Bubble — à parts égales si une surface
     manque. Chaque lot affichait la ligne entière : 23 × 150 000 € au total,
     et une saisie de 15 000 € sur un lot ne s'enregistrait pas (MAV, 27/10). */
  const travauxDuLot = useMemo(() => {
    const m = new Map<string, number>();
    const sol = new Map(b.lots.map((l) => { const v = Number(l.surface_sol); return [String(l._id), Number.isFinite(v) ? v : 0]; }));
    for (const t of b.travaux) {
      if (!Array.isArray(t.LOTs) || typeof t.montant !== "number") continue;
      const ids = t.LOTs as string[];
      const total = ids.reduce((s, id) => s + (sol.get(id) ?? 0), 0);
      const parSurface = ids.every((id) => (sol.get(id) ?? 0) > 0);
      /* Les parts arrondies à l'euro ; le reste d'arrondi va au dernier lot,
         pour que la somme retombe sur le montant de la ligne. */
      let reparti = 0;
      ids.forEach((id, i) => {
        const part = i === ids.length - 1 ? t.montant as number - reparti
          : Math.round(parSurface ? (t.montant as number) * (sol.get(id) as number) / total : (t.montant as number) / ids.length);
        reparti += part;
        m.set(id, (m.get(id) ?? 0) + part);
      });
    }
    return m;
  }, [b.travaux, b.lots]);
  /* Le bail et le locataire de chaque lot, tels qu'ils sont en base (#379). */
  const bailDe = (lotId: string) =>
    b.baux.find((x) => Array.isArray(x.LOTs) && (x.LOTs as string[]).includes(lotId));
  const locDe = (lotId: string) =>
    b.locataires.find((x) => Array.isArray(x.LOTs) && (x.LOTs as string[]).includes(lotId));
  const initial = useMemo(
    () => b.lots.map((l, i) => {
      const id = String(l._id);
      const bail = b.baux.find((x) => Array.isArray(x.LOTs) && (x.LOTs as string[]).includes(id));
      const loc = b.locataires.find((x) => Array.isArray(x.LOTs) && (x.LOTs as string[]).includes(id));
      return toRow(l, i, String(travauxDuLot.get(id) ?? ""), bail, loc);
    }),
    [b.lots, b.baux, b.locataires, travauxDuLot],
  );
  /* Point de retour de « Annuler » (#85) : la dernière version enregistrée. */
  const enregistre = useRef<Row[]>(initial);
  const [rows, setRows] = useState<Row[]>(initial);
  const [sel, setSel] = useState<Set<string>>(new Set());
  /* Les lignes touchées. Retour MAV du 27/10 : une ligne revenue à sa valeur
     enregistrée n'a plus rien à enregistrer ni à annuler — `dirty` ne garde
     que celles qui diffèrent encore de la dernière version enregistrée. */
  const [touches, setDirty] = useState<Set<string>>(new Set());
  const dirty = useMemo(() => {
    const avant = new Map(enregistre.current.map((r) => [r.id, r]));
    /* « 977,86 » retapé vaut « 977.86 » enregistré : les nombres se
       comparent par leur valeur. */
    const meme = (x: unknown, y: unknown) => x === y
      || (typeof x === "string" && typeof y === "string" && N(x) !== undefined && N(x) === N(y));
    const egal = (a: Row, b: Row) => (Object.keys(a) as (keyof Row)[]).every((k) => k === "isNew" || meme(a[k], b[k]));
    return new Set([...touches].filter((id) => {
      const r = rows.find((x) => x.id === id), o = avant.get(id);
      return !r || !o || !egal(r, o);
    }));
  }, [touches, rows]);

  const [pending, start] = useTransition();
  /* Les cases des surfaces par niveau gardent ce qu'on tape : Annuler ou une
     saisie reprise les remonte pour qu'elles relisent la ligne. */
  const [versionNp, setVersionNp] = useState(0);
  /* La composition d'un lot (MAV, 14/12) : dépliée d'office quand le lot en a
     une ; l'agent la replie ou la déplie, rien n'est effacé. */
  const [compoVue, setCompoVue] = useState<Record<string, boolean>>({});
  /* Retour #584 : tant que des lignes attendent « Enregistrer », la fiche ne
     remonte pas l'éditeur (une note enregistrée ailleurs les aurait effacées). */
  useSaisieOuverte(dirty.size > 0 || pending);
  /* MAV, 02/12 : un loyer modifié et pas enregistré reste à l'écran, même
     après être allé voir ailleurs ; Annuler rend l'ancien, Enregistrer garde
     le nouveau. */
  const { reprise, oublier } = useBrouillonEcran<Row[]>({
    fiche: immeubleId, ecran: "locatif",
    etat: rows, base: enregistre.current,
    restaurer: (v) => { setRows(v); setDirty(new Set(v.map((r) => r.id))); setVersionNp((x) => x + 1); },
  }, dirty.size > 0);
  const [destOff, setDestOff] = useState<Set<string>>(new Set());

  // Largeur réellement disponible : en dessous du seuil on bascule en vue
  // compacte plutôt que de comprimer vingt colonnes à 17 px.
  const wrap = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [mobile, setMobile] = useState(false);
  /** La largeur disponible, pour choisir entre pixels fixes et proportions. */
  const [dispo, setDispo] = useState(0);
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => {
      setCompact(e.contentRect.width < SEUIL_COMPACT);
      setMobile(e.contentRect.width < SEUIL_MOBILE);
      setDispo(e.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  /** Lot ouvert en plein écran sur téléphone (null = la liste de cartes). */
  const [lotOuvert, setLotOuvert] = useState<string | null>(null);
  /* #608 (MAV, 10/11) : au clic sur le loyer potentiel d'un lot, le loyer HC
     du secteur pour sa typologie et ses m², le calcul au survol. Mis de côté
     par lot (destination, type, surface) : recliquer ne relance rien. */
  const [sugg, setSugg] = useState<{ id: string; cle: string } | null>(null);
  const [suggCache, setSuggCache] = useState<Record<string, LoyerSecteur | "…">>({});
  const cleSugg = (r: Row) => `${r.Destination}|${r.Type_lot}|${N(r.surface_carrez) || N(r.surface_sol) || 0}`;
  const proposerLoyer = (r: Row) => {
    const cle = cleSugg(r);
    setSugg({ id: r.id, cle });
    if (suggCache[cle]) return;
    setSuggCache((c) => ({ ...c, [cle]: "…" }));
    loyerSecteurDuLot({
      immeubleId: String(b.im._id), destination: r.Destination, typeLot: r.Type_lot,
      surface: N(r.surface_carrez) || N(r.surface_sol) || undefined,
    })
      .then((res) => setSuggCache((c) => ({ ...c, [cle]: res })))
      .catch(() => setSuggCache((c) => ({ ...c, [cle]: { ok: false, raison: "Le calcul n'a pas abouti." } })));
  };

  const compacte = compact;
  const toggleDest = (d: string) =>
    setDestOff((s) => {
      const n = new Set(s);
      if (n.has(d)) n.delete(d);
      else n.add(d);
      return n;
    });

  /* Destinations présentes + compteurs (les totaux suivent la sélection). */
  const parDest = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of DESTINATIONS) m.set(d, 0);
    for (const r of rows) m.set(r.Destination || "Annexe", (m.get(r.Destination || "Annexe") ?? 0) + 1);
    return m;
  }, [rows]);

  /* Le BO n'affiche que les types de lots réellement présents : les zéros ne
     prennent pas la place (retour #48). Un type décoché reste listé tant que
     l'écran est ouvert, sinon on ne pourrait plus le rétablir — et un type
     ajouté en cours de saisie apparaît dès le premier lot. */
  const destVisibles = useMemo(
    () => DESTINATIONS.filter((d) => (parDest.get(d) ?? 0) > 0 || destOff.has(d)),
    [parDest, destOff],
  );

  /* Colonnes réellement affichées, dans l'ordre du tableau : la vue choisie,
     moins ce que la fenêtre étroite ne peut pas montrer (#54). */
  const colonnes = ORDRE.filter((c) => choisies.includes(c) && !(compacte && COLONNES[c].large));
  /* La vue Valeurs (MAV, 15/11) : la prédiction vient de l'étude de découpe,
     chargée seulement quand une colonne la montre. */
  const predictions = usePredictionsLots(b, colonnes.includes("pred") || colonnes.includes("prixm2"));
  const predDe = (id: string) => (predictions.etat === "ok" ? predictions.parLot.get(id) : undefined);
  /* La copropriété (MAV, 15/11) : un seul mandat pour l'immeuble ; son taux
     d'honoraires sépare le prix HAI de chaque lot en net vendeur + honoraires.
     Sans mandat (ou sans taux), le taux du barème, 5 %. */
  const mandatImmeuble = mandatEnVigueur(b.mandats);
  const tauxHonos = N(S(mandatImmeuble?.honos_taux)) ?? 5;
  const ventiler = (hai?: number) => {
    if (!hai || hai <= 0) return undefined;
    const nv = Math.round(hai / (1 + tauxHonos / 100));
    return { nv, honos: hai - nv };
  };
  /* Les groupes de l'en-tête qui ont encore au moins une colonne, et la
     première colonne de chacun, qui porte le séparateur gras. */
  const groupes = GROUPES
    .map((g) => ({ label: g.label, cols: g.cols.filter((c) => colonnes.includes(c)) }))
    .filter((g) => g.cols.length > 0);
  const brd = new Set(groupes.map((g) => g.cols[0]));
  /* `c-<colonne>` : la feuille de style vise une colonne par son nom (les
     €/m² centrés et grisés de la version A, retour #481). */
  const cls = (c: ColKey, ...extra: (string | false | undefined)[]) =>
    [`c-${c}`, brd.has(c) ? "brd" : "", ...extra].filter(Boolean).join(" ") || undefined;

  const poids = (c: ColKey) => (compacte ? COLONNES[c].poidsCompact : undefined) ?? COLONNES[c].poids;
  const totalPoids = colonnes.reduce((s2, c) => s2 + poids(c), 0);
  const largeur = (c: ColKey) => (poids(c) / totalPoids) * 100;
  /* Retour MAV du 27/10 : des colonnes à la largeur du BO Bubble, en pixels ;
     les commentaires prennent le reste, sans descendre sous 120 px. */
  const pixels = (c: ColKey) => COLONNES[c].px ?? Math.round(poids(c) * 14);
  const libres = colonnes.filter((c) => LIBRES.has(c));
  const largeurMini = 22 + colonnes.filter((c) => !LIBRES.has(c)).reduce((t, c) => t + pixels(c), 0) + libres.length * 120;
  /* Quand la place manque (écran de portable), les colonnes rétrécissent
     toutes dans les mêmes proportions plutôt que de déborder. */
  const fixe = dispo >= largeurMini;
  /* Retour MAV du 27/10 : le commentaire cède 10 % de sa place aux autres
     colonnes — sauf la case à cocher et les repères (Bat., Etg, N°), qui
     gardent leur largeur. */
  const REPERES: ColKey[] = ["bat", "etg", "num"];
  const elastiques = colonnes.filter((c) => !LIBRES.has(c) && !REPERES.includes(c));
  const sommeElastiques = elastiques.reduce((t, c) => t + pixels(c), 0);
  const cede = fixe && libres.length > 0 ? (dispo - (largeurMini - libres.length * 120)) * 0.1 : 0;
  const elargi = (c: ColKey) => (elastiques.includes(c) && sommeElastiques > 0
    ? Math.round(pixels(c) * (1 + cede / sommeElastiques)) : pixels(c));
  const largeurCol = (c: ColKey) => fixe
    ? (LIBRES.has(c) ? undefined : elargi(c))
    : `${((LIBRES.has(c) ? 120 : pixels(c)) / largeurMini) * 100}%`;

  const visibles = rows.filter((r) => !destOff.has(r.Destination || "Annexe"));

  const totaux = useMemo(() => {
    /* Caves et parkings comptent en lots, pas en m² (retour #250) : les
       additionner gonflerait la surface de l'immeuble et écraserait le loyer
       au m², qu'on lit juste en dessous. */
    const surfaces = visibles.filter((r) => !compteAuLot(r.Destination));
    const carrez = surfaces.reduce((s, r) => s + (N(r.surface_carrez) ?? 0), 0);
    const occ = surfaces.filter((r) => (N(r.loyer) ?? 0) > 0);
    const carrezOcc = occ.reduce((s, r) => s + (N(r.surface_carrez) ?? 0), 0);
    /* Les revenus, eux, comptent tout : un loyer de cave est un loyer. Seul le
       ratio au m² se limite aux lots qui ont une surface — sinon il rapporte
       des loyers de parkings à une surface qui ne les contient pas. */
    const loyersAn = visibles.reduce((s, r) => s + (N(r.loyer) ?? 0), 0) * 12;
    const maxAn = visibles.reduce((s, r) => s + (N(r.loyer_max) ?? N(r.loyer) ?? 0), 0) * 12;
    const chargesMois = visibles.reduce((s, r) => s + (N(r.charges) ?? 0), 0);
    const loyersSurfaces = occ.reduce((s, r) => s + (N(r.loyer) ?? 0), 0);
    const sol = surfaces.reduce((s, r) => s + (N(r.surface_sol) ?? 0), 0);
    return {
      lots: visibles.length, carrez, sol, loyersAn, maxAn, chargesMois,
      // Le « % » du bandeau du BO est l'occupation FINANCIÈRE :
      // loyers actuels / loyers potentiels (vérifié : 1 206 583 / 1 253 323 ≈ 97 %).
      occupation: maxAn > 0 ? Math.round((loyersAn / maxAn) * 100) : 0,
      m2mois: carrezOcc > 0 ? loyersSurfaces / carrezOcc : 0,
    };
  }, [visibles]);

  /* La surface au sol vaut la surface Carrez et le loyer potentiel vaut le
     loyer actuel, sauf différence réelle : on les reporte à la saisie tant que
     l'agent n'y a pas touché, il ne corrige que l'exception (retour #55). */
  const REPORTS: Partial<Record<keyof Row, keyof Row>> = {
    surface_carrez: "surface_sol",
    loyer: "loyer_max",
  };

  /* Ce que valaient la case et sa suivante quand l'agent est entré dans la
     case (retour #502) : « quand je supprime un loyer actuel je ne veux pas
     que cela supprime le loyer potentiel ». Le report se juge sur l'état à
     l'entrée, pas frappe par frappe — sinon effacer 1 200 € chiffre à chiffre
     ferait descendre le potentiel à 1 €. Une case vidée rend à la suivante
     la valeur qu'elle avait à l'entrée. */
  const prise = useRef<{ id: string; field: keyof Row; cible: string; suivait: boolean } | null>(null);
  const entrer = (r: Row, field: keyof Row) => {
    const suite = REPORTS[field];
    prise.current = suite
      ? { id: r.id, field, cible: r[suite] as string, suivait: r[suite] === "" || r[suite] === r[field] }
      : null;
  };

  const edit = (id: string, field: keyof Row, value: string) => {
    setRows((rs) =>
      rs.map((r) => {
        if (r.id !== id) return r;
        const suite = REPORTS[field];
        const p = prise.current?.id === id && prise.current.field === field ? prise.current : null;
        // Le report ne s'applique que si la case cible suivait la case source :
        // une valeur saisie à la main n'est jamais écrasée.
        const suit = suite && (p ? p.suivait : r[suite] === "" || r[suite] === r[field]);
        const report = suit ? { [suite!]: value === "" ? (p?.cible ?? r[suite!]) : value } : null;
        return { ...r, [field]: value, ...report, ...bailDeduit(r, field, value) };
      }),
    );
    setDirty((d) => new Set(d).add(id));
  };
  const toggleSel = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const nextNumero = (rs: Row[]) =>
    rs.reduce((m, r) => Math.max(m, parseInt(r.numero, 10) || 0), 0) + 1;

  /** Une ligne neuve, prête à être remplie. */
  const ligneNeuve = (id: string, ordre: number, numero: number, dest = "Logement", type = "", surface = "", loyer = ""): Row => ({
    id, isNew: true, ordre, travaux: "", travaux_objet: "", travaux_urgence: "",
    batiment: "", etage: "", numero: String(numero),
    /* Retours #500, #501, #504 : des lots créés d'un coup avec une surface et
       un loyer prennent les mêmes reports qu'une saisie à la main — au sol =
       Carrez, potentiel = actuel, et « n.c. » plutôt que « Vide » dès qu'il y
       a un loyer. */
    Destination: dest, Type_lot: type, surface_carrez: surface, surface_sol: surface,
    Type_bail: (N(loyer) ?? 0) > 0 ? "n.c." : "Vide", loyer, loyer_max: loyer, charges: "", duree_ferme: "", niveaux: "", lot_rattache: "", Etat: "n.c.", Type_dpe: "n.c.",
    renov_year: "", commentaire: "", prix_retenu: "", tantiemes: "", tantiemes_sur: "", lots_copro: "", vente_avec: "",
    ...VIDE_BAIL_LOC,
  });

  /**
   * Ajoute N lots d'une destination et d'un type (retour #375). Les
   * numéros suivent le plus grand numéro du tableau, saisie en cours comprise.
   */
  const ajouterLots = (nombre: number, dest = "Logement", type = "", surface = "", loyer = "") => {
    const base = Date.now();
    const ids: string[] = [];
    setRows((rs) => {
      let numero = nextNumero(rs);
      const neuves: Row[] = [];
      for (let k = 0; k < nombre; k++) {
        const id = `new_${base}_${k}`;
        ids.push(id);
        neuves.push(ligneNeuve(id, rs.length + k, numero++, dest, type, surface, loyer));
      }
      return [...rs, ...neuves];
    });
    setDirty((d) => { const n = new Set(d); ids.forEach((id) => n.add(id)); return n; });
  };

  /**
   * Duplique chaque lot coché en N copies (retour #375). Les copies sont des
   * lignes neuves du tableau — pas des lots en base : rien ne part avant
   * « Enregistrer », et « Annuler » les fait disparaître. Le bail et le
   * locataire ne se copient pas : une cave dupliquée n'a pas déjà son
   * locataire.
   */
  const dupliquerLots = (copies: number) => {
    const base = Date.now();
    const ids: string[] = [];
    setRows((rs) => {
      let numero = nextNumero(rs);
      const neuves: Row[] = [];
      for (const src of rs.filter((r) => sel.has(r.id))) {
        for (let k = 0; k < copies; k++) {
          const id = `new_${base}_${neuves.length}`;
          ids.push(id);
          neuves.push({
            ...src, id, isNew: true, ordre: rs.length + neuves.length, numero: String(numero++),
            travaux: "", travaux_objet: "", travaux_urgence: "", lot_rattache: "",
            /* Une copie n'hérite ni du prix, ni des tantièmes, ni du rattachement de vente. */
            prix_retenu: "", tantiemes: "", tantiemes_sur: "", lots_copro: "", vente_avec: "",
            ...VIDE_BAIL_LOC,
          });
        }
      }
      return [...rs, ...neuves];
    });
    setDirty((d) => { const n = new Set(d); ids.forEach((id) => n.add(id)); return n; });
    setSel(new Set());
  };

  /** La fenêtre « combien ? » ouverte, s'il y en a une (#375). */
  const [fenetreLots, setFenetreLots] = useState<"dupliquer" | "ajouter" | null>(null);

  /** Écrit le bail et le locataire d'un lot s'ils ont bougé (#379). */
  const enregistrerBailLoc = async (r: Row, id: string, avant: Row | undefined) => {
    const bailExiste = !!bailDe(r.id);
    /* Le type de bail est une colonne du lot ; s'il change et qu'un bail
       existe, le bail suit — l'ancien onglet Baux le tenait à jour aussi. */
    if (differe(avant, r, CHAMPS_BAIL) || (bailExiste && avant?.Type_bail !== r.Type_bail)) {
      await bailDuLot(immeubleId, id, {
        Type_bail: r.Type_bail && !BAIL_VIDE.has(r.Type_bail) ? r.Type_bail : null,
        loyer_init: nb(r.b_loyer),
        depot_garantie: nb(r.b_dg),
        date_start: r.b_entree || null,
        indice_type: r.b_indice || null,
        indice_init: nb(r.b_i0),
        indice_actuel: nb(r.b_i1),
        statut: statutBail(r.b_statut),
        commentaire: r.b_com || null,
      });
    }
    if (differe(avant, r, CHAMPS_LOC)) {
      const lc = locDe(r.id);
      const pm = r.l_pm === "oui";
      if (lc) {
        await updateLocataire(immeubleId, String(lc._id), {
          pm,
          pm_nom: pm ? (r.l_nom || null) : null,
          pp_civilite: pm ? null : (r.l_civ || null),
          pp_prenom: pm ? null : (r.l_prenom || null),
          pp_nom: pm ? null : (r.l_nom || null),
          phone: r.l_phone || null,
          email: r.l_email || null,
          commentaire: r.l_com || null,
        });
      } else if (r.l_nom.trim()) {
        /* Tant qu'il n'a pas de nom, le locataire n'existe pas : une fiche
           sans nom ne servirait à personne. */
        await addLocataire(immeubleId, {
          pm,
          pm_nom: pm ? r.l_nom : undefined,
          pp_civilite: pm ? undefined : r.l_civ || undefined,
          pp_prenom: pm ? undefined : r.l_prenom || undefined,
          pp_nom: pm ? undefined : r.l_nom,
          phone: r.l_phone || undefined,
          email: r.l_email || undefined,
          lotIds: [id],
          commentaire: r.l_com || undefined,
        });
      }
    }
  };

  const save = () =>
    start(async () => {
      const rang = reordonne.current;
      const news = rows.filter((r) => r.isNew && dirty.has(r.id));
      const edits = rows.filter((r) => !r.isNew && dirty.has(r.id));
      for (const r of news) {
        const id = await addLot(immeubleId, toPatch(r, rang));
        // Le lot vient de naître : ses travaux ne pouvaient pas encore lui
        // être rattachés, on le fait maintenant (#84).
        const montant = parseFloat(r.travaux.replace(/[^\d.,]/g, "").replace(",", "."));
        if (Number.isFinite(montant) && montant > 0) {
          await setLotTravaux(immeubleId, id, `lot ${r.numero || r.Type_lot || ""}`.trim(), montant, null, 0, objetTravaux(r));
        }
        /* Le bail et le locataire saisis sur la ligne — ou venus de la
           matrice (#261) : maintenant que le lot a une identité, ils peuvent
           s'y rattacher. */
        await enregistrerBailLoc(r, id, undefined);
      }
      if (edits.length) await updateLots(immeubleId, edits.map((r) => ({ id: r.id, patch: toPatch(r, rang) })));
      // Travaux des lots existants : seulement ceux dont le montant a bougé.
      for (const r of edits) {
        const avant = travauxDuLot.get(r.id) ?? 0;
        const v = parseFloat(r.travaux.replace(/[^\d.,]/g, "").replace(",", "."));
        const cible = Number.isFinite(v) ? v : 0;
        if (cible === avant) continue;
        const lignes = b.travaux.filter((t) => Array.isArray(t.LOTs) && (t.LOTs as string[]).includes(r.id));
        const dediee = lignes.find((t) => Array.isArray(t.LOTs) && (t.LOTs as string[]).length === 1);
        const autres = avant - (typeof dediee?.montant === "number" ? (dediee.montant as number) : 0);
        await setLotTravaux(immeubleId, r.id, `lot ${r.numero || r.Type_lot || ""}`.trim(), cible, dediee ? String(dediee._id) : null, autres, objetTravaux(r));
      }
      /* Bail et locataire des lots existants (#379) : seulement ce qui a
         bougé depuis la dernière version enregistrée. */
      for (const r of edits) {
        await enregistrerBailLoc(r, r.id, enregistre.current.find((x) => x.id === r.id));
      }
      reordonne.current = false;
      enregistre.current = rows.map((r) => ({
        ...r, isNew: false, travaux: "", travaux_objet: "", travaux_urgence: "",
      }));
      setImporte(null);
      setProposes(new Map());
      setDirty(new Set());
      oublier();
    });

  /* Annuler (#85) : on revient à la dernière version enregistrée, les lots
     créés et pas encore validés disparaissent. */
  const annuler = () => {
    setVersionNp((v) => v + 1);
    oublier();
    setProposes(new Map());
    setRows(enregistre.current);
    setDirty(new Set());
    setSel(new Set());
    reordonne.current = false;
  };

  /* Le glisser-déposer des lignes (#82) est retiré : MAV, 27/10 — « les …
     au survol des numéros de lot, ça sert à rien ». Le rang enregistré reste
     lu et écrit tel quel. */
  const reordonne = useRef(false);

  /* Suppression (#86) : une vraie fenêtre qui récapitule les lots concernés,
     pas la boîte du navigateur. */
  const [aSupprimer, setASupprimer] = useState(false);
  const remove = () => {
    if (sel.size === 0) return;
    setASupprimer(false);
    start(async () => {
      for (const id of sel) {
        if (id.startsWith("new_")) setRows((rs) => rs.filter((r) => r.id !== id));
        else await deleteLot(immeubleId, id);
      }
      setSel(new Set());
    });
  };

  /* Export CSV (mêmes colonnes que l'import du BO). */
  const COLS_CSV = [
    "batiment", "etage", "numero", "Destination", "Type_lot", "surface_carrez",
    "surface_sol", "Type_bail", "loyer", "loyer_max", "Etat", "Type_dpe",
    "renov_year", "commentaire",
  ] as const;
  const exporter = () => {
    const lignes = [COLS_CSV.join(";")];
    for (const r of visibles) lignes.push(COLS_CSV.map((c) => String(r[c] ?? "").replace(/;/g, ",")).join(";"));
    const url = URL.createObjectURL(new Blob(["﻿" + lignes.join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `lots-${S(b.im.adresse_ville) || "immeuble"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /* La matrice vierge à remplir dans Excel (retour #261). Elle porte les mêmes
     colonnes que l'import, plus celles du bail et du locataire : un immeuble de
     cinquante lots se remplit au tableur, pas case par case à l'écran. */
  const matrice = () => {
    const url = URL.createObjectURL(new Blob([matriceCsv()], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `matrice-etat-locatif-${S(b.im.adresse_ville) || "immeuble"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /** Ce que l'import vient de créer, à annoncer avant que l'agent enregistre. */
  const [importe, setImporte] = useState<{ lots: number; baux: number; locataires: number } | null>(null);

  /* Le menu « Plus » de la barre compacte (téléphone, tablette). */
  const [plus, setPlus] = useState(false);

  /* Les options qui ne sont pas du geste de visite : en ligne sur bureau,
     dans le menu « Plus » en dessous de 1 100 px. Une seule définition, deux
     rendus — le menu se referme sur le choix. */
  const optionsBarre: { cle: string; rendre: (classe: string) => React.ReactNode }[] = [
    {
      cle: "dupliquer",
      rendre: (classe) => (
        <button key="dupliquer" className={classe} type="button" disabled={sel.size === 0 || pending}
          onClick={() => { setPlus(false); setFenetreLots("dupliquer"); }}>
          <svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg> Dupliquer
        </button>
      ),
    },
    {
      cle: "matrice",
      rendre: (classe) => (
        <button key="matrice" className={classe} type="button" onClick={() => { setPlus(false); matrice(); }}
          title="Télécharger le tableau vierge à remplir (lots, baux et locataires)">
          <svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 9h16M9 9v11" /></svg> Matrice
        </button>
      ),
    },
    {
      cle: "importer",
      rendre: (classe) => (
        <label key="importer" className={classe}>
          <svg viewBox="0 0 24 24"><path d="M12 16V4M8 8l4-4 4 4M4 20h16" /></svg> Importer
          <input type="file" accept=".csv,text/csv" style={{ display: "none" }}
            onChange={(e) => { const f = e.target.files?.[0]; setPlus(false); if (f) importer(f); e.target.value = ""; }} />
        </label>
      ),
    },
    {
      /* Claude lit le dossier Drive du bien et propose l'état locatif (MAV, 27/10). */
      cle: "drive",
      rendre: (classe) => (
        <button key="drive" className={classe} type="button" onClick={() => { setPlus(false); setClaudeOuvert(true); }}
          title="Claude lit le dossier Drive du bien et propose les lots, baux et locataires">
          <svg viewBox="0 0 24 24"><path d="M8 3h8l5 9-4 7H7l-4-7z" /><path d="M8 3l9 16M16 3 7 19M3 12h18" /></svg> Depuis le Drive
        </button>
      ),
    },
    {
      cle: "telecharger",
      rendre: (classe) => (
        <button key="telecharger" className={classe} type="button" onClick={() => { setPlus(false); exporter(); }}>
          <svg viewBox="0 0 24 24"><path d="M12 4v12M8 12l4 4 4-4M4 20h16" /></svg> Télécharger
        </button>
      ),
    },
    {
      cle: "dpe",
      rendre: (classe) => (
        <button key="dpe" className={classe} type="button" onClick={() => { setPlus(false); setDpe(true); }}
          title="Recenser les DPE publiés par l'ADEME à cette adresse">
          <svg viewBox="0 0 24 24"><path d="M4 20h16M7 20V9l5-5 5 5v11M10 20v-5h4v5" /></svg> DPE ADEME
        </button>
      ),
    },
  ];

  const importer = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const lues = lireMatrice(String(reader.result ?? ""));
      if (lues.length === 0) {
        setImporte({ lots: 0, baux: 0, locataires: 0 });
        return;
      }
      const nouveaux: Row[] = [];
      let baux = 0, locataires = 0;
      for (const { lot, bail, locataire } of lues) {
        if (rempli(bail)) baux++;
        if (locataire.nom.trim()) locataires++;
        nouveaux.push(nouvelleLigne(`new_${Date.now()}_${nouveaux.length}`, champsMatrice(lot, bail, locataire)));
      }
      setRows((rs) => [...rs, ...nouveaux]);
      setDirty((d) => { const n = new Set(d); nouveaux.forEach((r) => n.add(r.id)); return n; });
      setImporte({ lots: nouveaux.length, baux, locataires });
    };
    reader.readAsText(file, "utf-8");
  };

  /* Une ligne neuve depuis la matrice. Le bail et le locataire prennent leurs
     colonnes dans la ligne (#379) : ils se relisent dans les vues Baux et
     Locataires avant d'être enregistrés, comme le reste. */
  const nouvelleLigne = (id: string, m: Partial<Row>): Row => ({
    id, isNew: true, ordre: 0, travaux: "", travaux_objet: "", travaux_urgence: "",
    batiment: "", etage: "", numero: "", Type_lot: "", surface_carrez: "", surface_sol: "",
    loyer: "", loyer_max: "", charges: "", duree_ferme: "", niveaux: "", lot_rattache: "", renov_year: "", commentaire: "", prix_retenu: "", tantiemes: "", tantiemes_sur: "", lots_copro: "", vente_avec: "",
    ...VIDE_BAIL_LOC,
    ...m,
    Destination: m.Destination || "Logement", Type_bail: m.Type_bail || "Vide",
    Etat: m.Etat || "n.c.", Type_dpe: m.Type_dpe || "n.c.",
    b_statut: m.b_statut || "en_cours",
  });

  /* Les cases qu'une proposition de Claude change, avec ce qu'elles valaient :
     encadrées dans le tableau, l'ancienne valeur au survol. */
  const [proposes, setProposes] = useState<Map<string, Record<string, string>>>(new Map());
  const [claudeOuvert, setClaudeOuvert] = useState(false);

  /**
   * Charge la proposition de Claude (MAV, 27/10). Un lot déjà saisi est
   * retrouvé par son bâtiment et son numéro, et seules les cases que Claude
   * remplit ET qui changent sont reprises — une case laissée vide par Claude
   * n'efface rien. Un lot inconnu arrive en ligne neuve. Rien n'est écrit :
   * tout attend Enregistrer, et Annuler défait tout.
   */
  const chargerProposition = (matrice: string) => {
    const lues = lireMatrice(matrice);
    const cle = (b: string, n: string) => `${b.trim().toUpperCase()}|${(N(n) ?? n.trim()).toString()}`;
    const parCle = new Map(rows.map((r) => [cle(r.batiment, r.numero), r]));
    const parNumero = new Map<string, Row[]>();
    for (const r of rows) {
      const k = (N(r.numero) ?? r.numero.trim()).toString();
      parNumero.set(k, [...(parNumero.get(k) ?? []), r]);
    }
    const majs = new Map<string, Partial<Row>>();
    const marques = new Map(proposes);
    const nouveaux: Row[] = [];
    for (const { lot, bail, locataire } of lues) {
      const m = champsMatrice(lot, bail, locataire);
      const num = (N(m.numero ?? "") ?? (m.numero ?? "").trim()).toString();
      const homonymes = parNumero.get(num) ?? [];
      const r = parCle.get(cle(m.batiment ?? "", m.numero ?? "")) ?? (homonymes.length === 1 ? homonymes[0] : undefined);
      if (!r || !num) {
        nouveaux.push(nouvelleLigne(`new_${Date.now()}_${nouveaux.length}`, m));
        continue;
      }
      const patch: Partial<Row> = {};
      const avant: Record<string, string> = { ...(marques.get(r.id) ?? {}) };
      for (const [k, v] of Object.entries(m) as [keyof Row, string][]) {
        if (!v || egalValeur(r[k] as string, v)) continue;
        (patch as Record<string, string>)[k] = v;
        avant[k] ??= r[k] as string;
      }
      if (Object.keys(patch).length === 0) continue;
      majs.set(r.id, patch);
      marques.set(r.id, avant);
    }
    setRows((rs) => [...rs.map((r) => (majs.has(r.id) ? { ...r, ...majs.get(r.id) } : r)), ...nouveaux]);
    setDirty((d) => { const n = new Set(d); majs.forEach((_, id) => n.add(id)); nouveaux.forEach((r) => n.add(r.id)); return n; });
    setProposes(marques);
    /* Ce qui change, par rubrique : la plupart des ajouts (locataires, baux)
       vivent dans des vues que l'écran ne montre pas d'emblée. */
    const rubrique = (k: string) => (k.startsWith("l_") ? "Locataire" : k.startsWith("b_") ? "Bail"
      : COLONNES[(Object.entries(CHAMP_DE).find(([, f]) => f === k)?.[0] ?? "") as ColKey]?.label ?? k);
    const champs: Record<string, number> = {};
    for (const p of majs.values()) {
      for (const r of new Set(Object.keys(p).map(rubrique))) champs[r] = (champs[r] ?? 0) + 1;
    }
    return { maj: majs.size, nouveaux: nouveaux.length, champs };
  };

  /* €/m² et écart vs loyer de marché du secteur (comme le BO). */
  const refM2 = typeof b.secteur?.["0 - loyer_mois"] === "number" ? (b.secteur["0 - loyer_mois"] as number) : undefined;
  const m2 = (loyer: string, carrez: string) => {
    const l = N(loyer), c = N(carrez);
    return l && c && l > 0 && c > 0 ? l / c : undefined;
  };
  /* Retour MAV du 26/10 : au survol d'une case €/m², le vrai loyer au m² —
     par mois pour l'habitation, par an pour le commerce, le bureau et
     l'entrepôt, comme on les cote. Sur la surface Carrez, à défaut au sol. */
  const loyerReel = (r: Row, loyer: string, quoi: string) => {
    const l = N(loyer), s = N(r.surface_carrez) || N(r.surface_sol);
    if (!l || !s || l <= 0 || s <= 0 || compteAuLot(r.Destination)) return undefined;
    const annuel = ["Commerce", "Bureau", "Logistique"].includes(r.Destination);
    const v = annuel ? (l * 12) / s : l / s;
    return `${quoi} : ${v.toLocaleString("fr-FR", { maximumFractionDigits: annuel ? 0 : 2, minimumFractionDigits: annuel ? 0 : 2 })} €/m²/${annuel ? "an" : "mois"}`;
  };
  const ecart = (v?: number) => {
    if (v === undefined || !refM2) return null;
    const p = Math.round(((v - refM2) / refM2) * 100);
    return <span className={p >= 0 ? "pos" : "neg"}>{p >= 0 ? "+" : ""}{p} %</span>;
  };

  /** Cases à cocher + colonnes affichées. */
  const nbCols = 1 + colonnes.length;
  /** Les colonnes de repère en tête de ligne, que couvre « Total » (#505). */
  const tete = colonnes.findIndex((c) => c !== "bat" && c !== "etg" && c !== "num");

  /** Une case de saisie texte, sur toute la largeur de sa colonne. */
  const texte = (c: ColKey, r: Row, champ: keyof Row, placeholder?: string) => (
    <td key={c} className={cls(c)}>
      <input className="lcell" value={r[champ] as string} placeholder={placeholder}
        onChange={(e) => edit(r.id, champ, e.target.value)} />
    </td>
  );
  /** Une case de nombre, avec son unité à droite. */
  const nombre = (c: ColKey, r: Row, champ: keyof Row, unite?: string) => (
    <td key={c} className={cls(c, "na")}>
      <CaseNombre value={r[champ] as string}
        onFocus={() => entrer(r, champ)}
        onChange={(v) => edit(r.id, champ, v)} />
      {unite && <i>{unite}</i>}
    </td>
  );

  /**
   * La ligne de total (retour #505, complétée par MAV le 27/10) :
   *  · sous Dest. et Type, les pictos des lots principaux et leur nombre ;
   *  · les surfaces ; les loyers, suivis de « HC/mois » dans la case €/m² ;
   *  · sous État et Travaux, le total des travaux ;
   *  · sous DPE et Date réno., la fourchette des DPE (« DPE D à F »).
   * Deux colonnes voisines se partagent une case quand le total le demande ;
   * une colonne masquée par le menu Colonnes garde le reste en place.
   */
  const piedDeTableau = () => {
    const vis = colonnes.slice(tete);
    const cases: ReactNode[] = [];
    const principaux = new Map<string, number>();
    for (const r of visibles) {
      if (r.Destination && !compteAuLot(r.Destination)) principaux.set(r.Destination, (principaux.get(r.Destination) ?? 0) + 1);
    }
    const travaux = visibles.reduce((t, r) => t + (N(r.travaux) ?? 0), 0);
    const dpes = visibles.map((r) => r.Type_dpe).filter((d) => /^[A-G]\+?$/.test(d)).sort();
    const fourchette = dpes.length === 0 ? ""
      : dpes[0] === dpes[dpes.length - 1] ? `DPE ${dpes[0]}` : `DPE ${dpes[0]} à ${dpes[dpes.length - 1]}`;
    for (let i = 0; i < vis.length; i++) {
      const c = vis[i], suivante = vis[i + 1];
      const avec = (b: ColKey) => (suivante === b ? 2 : 1);
      if (c === "dest" || c === "type") {
        const n = c === "dest" ? avec("type") : 1;
        cases.push(
          <td key={c} className={cls(c, "ltot-dest")} colSpan={n}>
            {[...principaux].map(([d, k]) => (
              <span key={d} className="ltot-pic" title={`${k} ${d.toLowerCase()}${k > 1 ? "s" : ""}`}>
                <svg viewBox="0 0 24 24">{PICTOS_DEST_PLEIN[d] ?? PICTOS_DEST_PLEIN.Annexe}</svg>{k}
              </span>
            ))}
          </td>,
        );
        i += n - 1;
      } else if (c === "hc" || c === "hcmax") {
        const v = euros(Math.round((c === "hc" ? totaux.loyersAn : totaux.maxAn) / 12)) ?? "0 €";
        const m2 = c === "hc" ? "hcm2" : "hcmaxm2";
        if (suivante === m2) {
          cases.push(<td key={c} className={cls(c, "na")}>{v}</td>, <td key={m2} className={cls(m2, "ltot-u")}>HC/mois</td>);
          i++;
        } else cases.push(<td key={c} className={cls(c, "na")}>{v} HC/mois</td>);
      } else if (c === "ch") {
        cases.push(<td key={c} className={cls(c, "na")}>{totaux.chargesMois > 0 ? `${euros(Math.round(totaux.chargesMois))}/mois` : ""}</td>);
      } else if (c === "etat" || c === "travaux") {
        const n = c === "etat" ? avec("travaux") : 1;
        cases.push(<td key={c} className={cls(c, "na")} colSpan={n}>{travaux > 0 ? `Travaux : ${montant(travaux)}` : "Pas de travaux"}</td>);
        i += n - 1;
      } else if (c === "dpe" || c === "renov") {
        const n = c === "dpe" ? avec("renov") : 1;
        cases.push(<td key={c} className={cls(c, "ltot-dpe")} colSpan={n}>{fourchette}</td>);
        i += n - 1;
      } else if (c === "honos" || c === "nv" || c === "tant") {
        /* Les tantièmes comptent une fois par lot de copro, qu'ils soient sur le lot ou ses parties. */
        const td = c === "tant" ? tantiemesDuBien(lotsCoproDuBien({}, visibles.map(commeLot)), N(baseCopro)) : null;
        const v = c === "tant"
          ? td?.total ?? 0
          : visibles.reduce((t, r) => { const x = ventiler(N(r.prix_retenu)); return t + (x ? (c === "nv" ? x.nv : x.honos) : 0); }, 0);
        cases.push(<td key={c} className={cls(c, "na")}>{v ? (c === "tant" ? `${v.toLocaleString("fr-FR")}${td?.sur ? ` / ${td.sur.toLocaleString("fr-FR")}` : ""}` : montant(v)) : ""}</td>);
      } else if (c === "pred" || c === "prix" || c === "prixm2") {
        /* La valeur : la somme des prédictions, celle des prix retenus, et
           combien de lots ont déjà le leur. */
        const prix = visibles.map((r) => N(r.prix_retenu) ?? 0);
        const nPrix = prix.filter((v) => v > 0).length;
        const v = c === "pred"
          ? (predictions.etat === "ok" ? montant(visibles.reduce((t, r) => t + (predDe(r.id)?.valeurLibre ?? 0), 0)) : "")
          : c === "prix" ? (nPrix ? montant(prix.reduce((t, x) => t + x, 0)) : "")
            : `${nPrix} / ${visibles.length} lots`;
        cases.push(<td key={c} className={cls(c, "na", c === "prixm2" ? "ltot-u" : undefined)}>{v}</td>);
      } else {
        const v = c === "carrez" ? `${Math.round(totaux.carrez).toLocaleString("fr-FR")} m²`
          : c === "sol" ? `${Math.round(totaux.sol).toLocaleString("fr-FR")} m²` : "";
        cases.push(<td key={c} className={cls(c, v ? "na" : undefined)}>{v}</td>);
      }
    }
    return cases;
  };

  /* Une case que la proposition de Claude change : encadrée, avec l'ancienne
     valeur au survol, jusqu'à l'enregistrement ou l'annulation. */
  const marquer = (c: ColKey, r: Row, el: ReactNode) => {
    const champ = CHAMP_DE[c];
    const avant = champ ? proposes.get(r.id)?.[champ] : undefined;
    if (avant === undefined || !isValidElement(el)) return el;
    const e = el as ReactElement<{ className?: string; title?: string }>;
    return cloneElement(e, {
      className: [e.props.className, "claude"].filter(Boolean).join(" "),
      title: `Proposé par Claude — avant : ${avant === "" ? "vide" : avant}`,
    });
  };

  /** La composition change : la ligne prend la surface totale (au sol) et la pondérée (Carrez). */
  const poserComposition = (r: Row, json: string) => {
    edit(r.id, "niveaux", json);
    const s = surfacesComposees(json);
    if (s) {
      edit(r.id, "surface_sol", String(s.totale));
      edit(r.id, "surface_carrez", String(s.ponderee));
    }
  };
  const compoOuverte = (r: Row) => compoVue[r.id] ?? lireComposition(r.niveaux).length > 0;
  const basculerCompo = (r: Row) => {
    const ouverte = compoOuverte(r);
    /* La première partie reprend la surface déjà saisie, à 100 % (MAV, 14/12). */
    if (!ouverte && !lireComposition(r.niveaux).length) {
      const p = premierePartie({ Destination: r.Destination, Type_lot: r.Type_lot, surface_sol: N(r.surface_sol), surface_carrez: N(r.surface_carrez) });
      poserComposition(r, JSON.stringify([p, {}]));
    }
    setCompoVue((v) => ({ ...v, [r.id]: !ouverte }));
  };
  /* MAV, 14/12 : un lot coché propose d'ajouter une partie à sa composition. */
  const ajouterPartie = (r: Row) => {
    const parties = lireComposition(r.niveaux);
    const suite = parties.length
      ? [...parties, {}]
      : [premierePartie({ Destination: r.Destination, Type_lot: r.Type_lot, surface_sol: N(r.surface_sol), surface_carrez: N(r.surface_carrez) }), {}];
    poserComposition(r, JSON.stringify(suite));
    setCompoVue((v) => ({ ...v, [r.id]: true }));
  };
  /* Tantièmes (MAV, 15/12, #675) : au lot (le bail) ou à ses parties, avec
     « sur combien ». La base de la copropriété sert de rappel. */
  const baseCopro = (() => { const v = (b.im.copro as { tantiemes_base?: number } | undefined)?.tantiemes_base; return typeof v === "number" ? String(v) : ""; })();
  const commeLot = (r: Row) => ({
    numero: r.numero, Type_lot: r.Type_lot, Destination: r.Destination, lots_copro: r.lots_copro,
    tantiemes: r.tantiemes, tantiemes_sur: r.tantiemes_sur, niveaux: lireComposition(r.niveaux),
  });
  /** Qui porte déjà les tantièmes de ce n° de copro, s'il n'est pas cette partie-ci. */
  const tantiemesAilleurs = (cle: string, ici: { id: string; i: number }) => {
    if (!cle) return null;
    for (const x of rows) {
      if (cleLotsCopro(x.lots_copro) === cle && N(x.tantiemes)) return { t: x.tantiemes, sur: x.tantiemes_sur, ou: `lot ${x.numero || ""}`.trim() };
      const ps = lireComposition(x.niveaux);
      for (let j = 0; j < ps.length; j++) {
        if (cleLotsCopro(ps[j].lots_copro) !== cle || ps[j].tantiemes === undefined) continue;
        if (x.id === ici.id && j === ici.i) return null;
        return { t: String(ps[j].tantiemes), sur: ps[j].tantiemes_sur !== undefined ? String(ps[j].tantiemes_sur) : "", ou: ps[j].utilisation || "une autre partie" };
      }
    }
    return null;
  };
  const enFr = (s: string) => (N(s) !== undefined ? N(s)!.toLocaleString("fr-FR") : s);

  /** Les parties d'un lot, en lignes du tableau, décalées sous lui (MAV, 14/12 :
   *  « que ça reste quasiment pareil, qu'on voie juste que c'est un sous-lot »). */
  const lignesParties = (r: Row) => {
    const parties = lireComposition(r.niveaux);
    const poser = (n: NiveauLot[]) => poserComposition(r, n.length ? JSON.stringify(n) : "");
    const mettre = (i: number, p: Partial<NiveauLot>) => poser(parties.map((x, j) => {
      if (j !== i) return x;
      const y = { ...x, ...p };
      /* L'usage se lit dans la désignation : pas de colonne de plus. */
      if ("utilisation" in p) y.usage = usageDe(p.utilisation) ?? x.usage;
      return y;
    }));
    const derniere = colonnes[colonnes.length - 1];
    return parties.map((pt, i) => {
      const k = `${r.id}-${i}-${parties.length}-${versionNp}`;
      const prop = coefPropose(pt);
      const pond = surfacePonderee(pt);
      const cases = (c: ColKey): ReactNode => {
        if (c === derniere) {
          return (
            <td key={c} className={cls(c, "lpart-act")}>
              {i === parties.length - 1 && (
                <button type="button" className="lpart-b" title="Ajouter une partie à ce lot" aria-label="Ajouter une partie"
                  onClick={() => poser([...parties, {}])}>+</button>
              )}
              <button type="button" className="lpart-b" title="Retirer cette partie" aria-label="Retirer cette partie"
                onClick={() => poser(parties.filter((_, j) => j !== i))}>✕</button>
            </td>
          );
        }
        switch (c) {
          case "etg":
            return (
              <td key={c} className={cls(c)}>
                <select className="lcell" aria-label="Niveau" title={pt.niveau ? LIBELLE_NIVEAU[pt.niveau as keyof typeof LIBELLE_NIVEAU] : "Niveau"}
                  value={pt.niveau ?? ""} onChange={(e) => mettre(i, { niveau: e.target.value || undefined })}>
                  <option value="" />{[...NIVEAUX].reverse().map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </td>
            );
          case "num":
          case "ncopro":
            if (c === "num" && colonnes.includes("ncopro")) return <td key={c} className={cls(c)} />;
            return (
              <td key={c} className={cls(c)}>
                <input key={k} className="lcell" aria-label="Lots de copropriété" placeholder="copro"
                  title="N° du ou des lots de copropriété de cette partie (« 12, 13 »), vide si ce n'en est pas un"
                  defaultValue={pt.lots_copro ?? ""} onChange={(e) => mettre(i, { lots_copro: e.target.value || undefined })} />
              </td>
            );
          case "dest":
            return <td key={c} className={cls(c, "lpart-fl")} aria-hidden="true">↳</td>;
          case "tant": {
            /* Deux parties du même lot de copro n'ont qu'un montant (MAV, 15/12). */
            const deja = tantiemesAilleurs(cleLotsCopro(pt.lots_copro), { id: r.id, i });
            if (deja) {
              return (
                <td key={c} className={cls(c, "na", "lt-herite")} title={`Même lot de copropriété (${cleLotsCopro(pt.lots_copro)}) : un seul montant, saisi sur ${deja.ou}`}>
                  {enFr(deja.t)}{deja.sur || baseCopro ? <i> / {enFr(deja.sur || baseCopro)}</i> : null}
                </td>
              );
            }
            return (
              <td key={c} className={cls(c, "na", "lt-tant")}>
                <PartieNombre key={k} valeur={pt.tantiemes} onChange={(v) => mettre(i, { tantiemes: v })} titre="Tantièmes de ce lot de copropriété" />
                <i>/</i>
                <PartieNombre key={`${k}-sur`} valeur={pt.tantiemes_sur} placeholder={baseCopro || "sur"} onChange={(v) => mettre(i, { tantiemes_sur: v })} titre="Sur combien (1 000, 10 000…)" />
              </td>
            );
          }
          case "type":
            return (
              <td key={c} className={cls(c)}>
                <input key={k} className="lcell" list="parties-lot" aria-label="Désignation" placeholder="Salle, réserve, cave…" title={pt.utilisation}
                  defaultValue={pt.utilisation ?? ""} onChange={(e) => mettre(i, { utilisation: e.target.value || undefined })} />
              </td>
            );
          case "carrez":
            return <td key={c} className={cls(c, "na", "compose")} title="Surface pondérée de cette partie">{pond !== undefined ? fmtM2(pond) : "—"}<i>pond.</i></td>;
          case "sol":
            return (
              <td key={c} className={cls(c, "na")}>
                <PartieNombre key={k} valeur={pt.surface} onChange={(v) => mettre(i, { surface: v })} titre="Surface de cette partie" />
                <i>m²</i>
              </td>
            );
          case "bail":
            return (
              <td key={c} className={cls(c, "na", "lpart-coef")} title={prop?.raison ?? "Sans niveau : 100 %"}>
                <i>coef.</i>
                <PartieNombre key={k} valeur={pt.ponderation} placeholder={String(prop?.coef ?? 100)} onChange={(v) => mettre(i, { ponderation: v })} />
                <i>%</i>
              </td>
            );
          default:
            return <td key={c} className={cls(c)} />;
        }
      };
      return (
        <tr key={k} className={`lpart${i === parties.length - 1 ? " fin" : ""}`}>
          <td className="brd" />
          {colonnes.map((c) => cases(c))}
        </tr>
      );
    });
  };
  const fmtM2 = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });

  /** La cellule d'une colonne pour une ligne. */
  const cellule = (c: ColKey, r: Row) => {
    switch (c) {
      case "bat": return texte(c, r, "batiment");
      case "etg": return texte(c, r, "etage");
      case "num":
        return texte(c, r, "numero");
      case "dest":
        return (
          <td key={c} className={cls(c, "dest")} title={r.Destination}>
            <span className="destic plein">
              {r.Destination
                ? <svg viewBox="0 0 24 24">{PICTOS_DEST_PLEIN[r.Destination] ?? PICTOS_DEST_PLEIN.Annexe}</svg>
                : <i>—</i>}
            </span>
            <select className="lcell inv" value={r.Destination}
              onChange={(e) => {
                edit(r.id, "Destination", e.target.value);
                edit(r.id, "Type_lot", "");
                /* Devenu cave ou parking, le lot n'a plus de Carrez : la case
                   disparaît, sa valeur doit disparaître avec elle, sinon elle
                   continue de peser dans le total sans que personne puisse la
                   voir (retour #250). */
                if (compteAuLot(e.target.value)) edit(r.id, "surface_carrez", "");
              }}>
              <option value="" />{DESTINATIONS.map((o) => <option key={o}>{o}</option>)}
            </select>
          </td>
        );
      case "type":
        return (
          <td key={c} className={cls(c)}>
            <CelluleTypologie valeur={r.Type_lot} destination={r.Destination}
              ajouts={b.typologies} onChange={(v) => edit(r.id, "Type_lot", v)} />
            {!compteAuLot(r.Destination) && (() => {
              const n = lireComposition(r.niveaux).length;
              return (
                <button type="button" className={`lcompo-btn${n ? " on" : ""}`}
                  title={n ? `Composition de ce lot : ${n} partie${n > 1 ? "s" : ""}` : "Composition de ce lot : salle, sous-sol, cave ou parking compris dans le même bail"}
                  aria-label="Composition de ce lot" onClick={() => basculerCompo(r)}>
                  <svg viewBox="0 0 24 24"><path d="M12 3 3 8l9 5 9-5z" /><path d="M3 13l9 5 9-5" /></svg>
                  {n > 0 && <b>{n}</b>}
                </button>
              );
            })()}
          </td>
        );
      case "carrez":
        /* Caves et parkings : pas de Carrez (retour #250). La case est barrée
           plutôt que masquée — une colonne qui disparaît d'une ligne sur
           l'autre désaligne la lecture. La surface au sol, elle, reste
           saisissable : elle renseigne sans entrer dans le total de
           l'immeuble. Retour #305 — « à la place de zéro sur ces types de
           lots on devrait pouvoir choisir NC » : « n.c. » est une réponse,
           un tiret se lit comme un oubli. */
        if (compteAuLot(r.Destination))
          return <td key={c} className={cls(c, "na", "sansm2")} title="Une cave ou un parking se compte au lot, pas au m² — surface Carrez sans objet">n.c.</td>;
        /* Un lot composé : la case Carrez porte la surface pondérée, calculée (MAV, 14/12). */
        if (surfacesComposees(r.niveaux))
          return <td key={c} className={cls(c, "na", "compose")} title="Surface pondérée, calculée depuis la composition du lot">{fmtM2(surfacesComposees(r.niveaux)!.ponderee)}<i>pond.</i></td>;
        return nombre(c, r, "surface_carrez", "m²");
      case "sol":
        if (surfacesComposees(r.niveaux) && !compteAuLot(r.Destination))
          return <td key={c} className={cls(c, "na", "compose")} title="Surface totale, somme de la composition du lot">{fmtM2(surfacesComposees(r.niveaux)!.totale)}<i>total</i></td>;
        return nombre(c, r, "surface_sol", "m²");
      case "bail":
        return (
          <td key={c} className={cls(c)}>
            <CelluleBail
              r={r} lots={rows}
              onBail={(v) => edit(r.id, "Type_bail", v)}
              onLot={(v) => edit(r.id, "lot_rattache", v)}
              onDuree={(v) => edit(r.id, "duree_ferme", v)}
            />
          </td>
        );
      case "hc": return nombre(c, r, "loyer", "€");
      case "ch": return nombre(c, r, "charges", "€");
      case "hcm2": {
        const act = m2(r.loyer, r.surface_carrez);
        return <td key={c} className={cls(c, "na", "pc")} data-info={loyerReel(r, r.loyer, "Loyer réel")}>{act ? ecart(act) ?? `${act.toFixed(1).replace(".", ",")} €` : <span className="nc">n.a.</span>}</td>;
      }
      case "hcmax": {
        /* Retour #466 : « quand un loyer potentiel est supérieur au loyer
           actuel, mets-le-moi en vert comme sur le BO actuel ». */
        const n = (s: string) => parseFloat(String(s ?? "").replace(/\s/g, "").replace(",", "."));
        const up = Number.isFinite(n(r.loyer_max)) && n(r.loyer_max) > (Number.isFinite(n(r.loyer)) ? n(r.loyer) : 0);
        return (
          <td key={c} className={cls(c, "na", up && "up", sugg?.id === r.id && "sugg-on")}>
            <CaseNombre value={r.loyer_max} onChange={(v) => edit(r.id, "loyer_max", v)}
              onFocus={() => proposerLoyer(r)}
              onBlur={() => setTimeout(() => setSugg((s) => (s?.id === r.id ? null : s)), 150)} />
            <i>€</i>
            {sugg?.id === r.id && (() => {
              const res = suggCache[sugg.cle];
              if (!res || res === "…") return <div className="lsugg">Loyer du secteur…</div>;
              if (!res.ok) return <div className="lsugg ko">{res.raison}</div>;
              return (
                <div className="lsugg" data-detail={res.detail.join("\n")}>
                  <span>Secteur : <b>{res.loyer.toLocaleString("fr-FR")} € {res.source === "carte" ? "CC" : "HC"}</b>/mois</span>
                  <button type="button" onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { edit(r.id, "loyer_max", String(res.loyer)); setSugg(null); }}>Reprendre</button>
                </div>
              );
            })()}
          </td>
        );
      }
      case "hcmaxm2": {
        const max = m2(r.loyer_max || r.loyer, r.surface_carrez);
        return <td key={c} className={cls(c, "na", "pc")} data-info={loyerReel(r, r.loyer_max || r.loyer, "Loyer max")}>{max ? ecart(max) ?? `${max.toFixed(1).replace(".", ",")} €` : <span className="nc">n.a.</span>}</td>;
      }
      case "etat":
        return (
          <td key={c} className={cls(c)}>
            <select className={`lcell${!r.Etat || r.Etat === "n.c." ? " vide" : ""}${r.Etat === "Travaux" ? " red" : ""}`} value={r.Etat} onChange={(e) => edit(r.id, "Etat", e.target.value)}>
              <option value="" />{[...new Set([r.Etat, ...ETATS])].filter(Boolean).map((o) => <option key={o}>{o}</option>)}
            </select>
          </td>
        );
      case "travaux":
        return (
          <td key={c} className={cls(c, "na")}>
            <span className={parseFloat(r.travaux) > 0 ? "tvx" : undefined}>
              {/* Revirement #550 (27/10) : « quand je remplis les travaux ne
                  me mets pas de modale, c'est pas pratique ». La fenêtre du
                  retour #254 ne s'ouvre plus : l'objet des travaux se précise
                  dans l'onglet Travaux. */}
              <CaseNombre
                value={r.travaux} placeholder="0"
                onChange={(v) => edit(r.id, "travaux", v)}
              />
              <i>€</i>
            </span>
          </td>
        );
      case "dpe":
        return (
          <td key={c} className={cls(c)}>
            {/* La lettre du DPE occupe toute la case : pas de réserve de
                chevron, sinon elle disparaît dans une colonne étroite (#56).
                #173 — l'étiquette de Plein Bail sert de visage à la liste : le
                select passe dessus, transparent, et garde le clic. Rien de
                saisi : la case reste vide, avec la seule flèche de la liste
                (retour #252). */}
            <span className={`dpe-cell${r.Type_dpe ? "" : " nu"}`}>
              <BadgeDpe lettre={r.Type_dpe} />
              <select value={r.Type_dpe} aria-label="DPE"
                onChange={(e) => edit(r.id, "Type_dpe", e.target.value)}>
                {/* La liste garde l'ordre du référentiel (retour #253). Une
                    valeur héritée qu'on ne connaît pas s'ajoute à la fin. */}
                <option value="" />
                {DPES.map((o) => <option key={o}>{o}</option>)}
                {r.Type_dpe && !DPES.includes(r.Type_dpe) && <option>{r.Type_dpe}</option>}
              </select>
            </span>
          </td>
        );
      case "renov":
        return (
          <td key={c} className={cls(c, "na")}>
            <input className="lcell num" value={r.renov_year} inputMode="numeric" maxLength={4} placeholder="AAAA"
              onChange={(e) => edit(r.id, "renov_year", e.target.value.replace(/\D/g, "").slice(0, 4))} />
          </td>
        );
      case "b_loyer": return nombre(c, r, "b_loyer", "€");
      case "b_dg": return nombre(c, r, "b_dg", "€");
      case "b_entree":
        return (
          <td key={c} className={cls(c)}>
            <ChampDate classe="lcell" calendrier={false} valeur={r.b_entree} onChange={(d) => edit(r.id, "b_entree", d)} />
          </td>
        );
      case "b_indice":
        return (
          <td key={c} className={cls(c)}>
            <select className="lcell" value={r.b_indice} onChange={(e) => edit(r.id, "b_indice", e.target.value)}>
              <option value="" />
              {INDICES_BAIL.map((i) => <option key={i}>{i}</option>)}
            </select>
          </td>
        );
      case "b_i0": return nombre(c, r, "b_i0");
      case "b_i1": return nombre(c, r, "b_i1");
      case "b_revise": {
        /* Déduit du loyer initial et des deux indices : le laisser saisir,
           c'est laisser entrer une incohérence. */
        const li = N(r.b_loyer), i0 = N(r.b_i0), i1 = N(r.b_i1);
        const revise = li && i0 && i1 && i0 > 0 ? Math.round((li * i1) / i0) : undefined;
        return <td key={c} className={cls(c, "na")}>{revise !== undefined ? euros(revise) : <span className="nc">—</span>}</td>;
      }
      case "b_statut":
        return (
          <td key={c} className={cls(c)}>
            <select className="lcell" value={r.b_statut} onChange={(e) => edit(r.id, "b_statut", e.target.value)}>
              {STATUTS_BAIL.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </td>
        );
      case "b_com": return texte(c, r, "b_com");
      case "l_pm":
        return (
          <td key={c} className={cls(c)}>
            <select className="lcell" value={r.l_pm ? "morale" : "physique"}
              onChange={(e) => edit(r.id, "l_pm", e.target.value === "morale" ? "oui" : "")}>
              {/* « Physique » / « Morale » : « Personne physique » ne tenait
                  pas dans la colonne, on ne lisait que « Personne ». */}
              <option value="physique">Physique</option>
              <option value="morale">Morale</option>
            </select>
          </td>
        );
      case "l_civ":
        /* Une société n'a pas de civilité : la case se tait plutôt que
           d'attendre une réponse qui n'existe pas. */
        return r.l_pm ? <td key={c} className={cls(c)}><span className="nc">—</span></td> : (
          <td key={c} className={cls(c)}>
            <select className="lcell" value={r.l_civ} onChange={(e) => edit(r.id, "l_civ", e.target.value)}>
              <option value="" /><option>M.</option><option>Mme</option>
            </select>
          </td>
        );
      case "l_prenom":
        return r.l_pm ? <td key={c} className={cls(c)}><span className="nc">—</span></td> : texte(c, r, "l_prenom");
      case "l_nom": return texte(c, r, "l_nom", r.l_pm ? "Raison sociale" : "NOM");
      case "l_phone": return texte(c, r, "l_phone");
      case "l_email": return texte(c, r, "l_email");
      case "l_com": return texte(c, r, "l_com");
      case "pred": {
        const p = predDe(r.id);
        if (predictions.etat !== "ok" || !p || !p.valeurLibre) {
          return (
            <td key={c} className={cls(c, "na", "lval-pred")}
              title={predictions.etat === "erreur" ? predictions.message : p ? originePrediction(p) : r.isNew ? "Enregistrez le lot pour avoir sa prédiction" : undefined}>
              <span className="nc">{predictions.etat === "attente" ? "…" : "—"}</span>
            </td>
          );
        }
        const arrondi = Math.round(p.valeurLibre / 1000) * 1000;
        return (
          <td key={c} className={cls(c, "na", "lval-pred")} title={originePrediction(p)}>
            {montant(p.valeurLibre)}
            {N(r.prix_retenu) === undefined && (
              <button type="button" className="lval-rep" onClick={() => edit(r.id, "prix_retenu", String(arrondi))}
                title={`Retenir ${montant(arrondi)} (la prédiction, arrondie au millier)`} aria-label="Retenir la prédiction">↓</button>
            )}
          </td>
        );
      }
      case "prix": return nombre(c, r, "prix_retenu", "€");
      case "honos":
      case "nv": {
        const v = ventiler(N(r.prix_retenu));
        return (
          <td key={c} className={cls(c, "na")}
            title={v ? `Prix HAI ÷ (1 + ${String(tauxHonos).replace(".", ",")} %), taux ${mandatImmeuble ? "du mandat de l'immeuble" : "du barème (pas de mandat)"}` : undefined}>
            {v ? montant(c === "nv" ? v.nv : v.honos) : <span className="nc">—</span>}
          </td>
        );
      }
      case "ncopro": return texte(c, r, "lots_copro", "—");
      case "tant":
        return (
          <td key={c} className={cls(c, "na", "lt-tant")}>
            <CaseNombre value={r.tantiemes} onFocus={() => entrer(r, "tantiemes")} onChange={(v) => edit(r.id, "tantiemes", v)} />
            <i>/</i>
            <CaseNombre value={r.tantiemes_sur} placeholder={baseCopro || "sur"} onFocus={() => entrer(r, "tantiemes_sur")} onChange={(v) => edit(r.id, "tantiemes_sur", v)} />
          </td>
        );
      case "venteavec": {
        /* Au cas par cas (MAV, 15/11) : une cave ou un parking se rattache à
           un appartement pour la vente ; un appartement montre ce qui part avec lui. */
        if (compteAuLot(r.Destination)) {
          const principaux = rows.filter((x) => x.id !== r.id && !compteAuLot(x.Destination) && !x.isNew);
          const loue = principaux.find((x) => x.id === r.lot_rattache);
          return (
            <td key={c} className={cls(c)}>
              <select className="lcell" value={r.vente_avec}
                onChange={(e) => edit(r.id, "vente_avec", e.target.value)}
                title={loue && !r.vente_avec ? `Loué avec ${libelleLot(loue)}` : undefined}>
                <option value="">Seul</option>
                {principaux.map((x) => (
                  <option key={x.id} value={x.id}>{libelleLot(x)}{x.id === r.lot_rattache ? " (loué avec)" : ""}</option>
                ))}
              </select>
            </td>
          );
        }
        const annexes = rows.filter((x) => x.vente_avec === r.id);
        const total = [r, ...annexes].reduce((t, x) => t + (N(x.prix_retenu) ?? 0), 0);
        return (
          <td key={c} className={cls(c, "lcop-avec")}
            title={annexes.length ? `Vendu ensemble : ${montant(total)} HAI` : undefined}>
            {annexes.length
              ? annexes.map((x) => `${x.Destination === "Parking" ? "park." : "cave"} ${x.numero}`).join(", ")
              : <span className="nc">—</span>}
          </td>
        );
      }
      case "prixm2": {
        const prix = N(r.prix_retenu);
        const surface = N(r.surface_carrez) || N(r.surface_sol);
        const p = predDe(r.id);
        const ecartPred = prix && p?.valeurLibre ? Math.round(((prix - p.valeurLibre) / p.valeurLibre) * 100) : undefined;
        return (
          <td key={c} className={cls(c, "na", "pc")}
            title={ecartPred !== undefined ? `${ecartPred > 0 ? "+" : ""}${ecartPred} % sur la prédiction` : undefined}>
            {prix && surface ? montant(prix / surface) : <span className="nc">—</span>}
            {ecartPred ? <span className={`lval-ec ${ecartPred > 0 ? "plus" : "moins"}`}>{ecartPred > 0 ? "+" : "−"}{Math.abs(ecartPred)} %</span> : null}
          </td>
        );
      }
      case "commentaire": return texte(c, r, "commentaire");
      case "photos":
        /* Les photos associées au lot dans l'écran Photos (#95). */
        return <td key={c} className={cls(c)}><PhotosDuLot b={b} lotId={r.id} nouveau={r.isNew} /></td>;
    }
  };

  /* Les destinations déjà dans le bien, la plus fréquente d'abord : c'est
     ce que la fenêtre « Ajouter » propose en premier (#375). */
  const destPresentes = destVisibles
    .filter((d) => (parDest.get(d) ?? 0) > 0)
    .sort((x, y) => (parDest.get(y) ?? 0) - (parDest.get(x) ?? 0));

  return (
    <div>
      {/* En-tête : synthèse · bascules de destinations. Les bascules de
          colonnes ont rejoint le menu « Colonnes » de la barre du haut (#379). */}
      <div className="lhead v3">
        {/* Synthèse : cadre doré, titre doré et pastilles à picto (retour #42). */}
        <div className="lsum">
          {totaux.m2mois > 0 && (
            <div className="lsum-top">
              <span className="fchip">
                <svg viewBox="0 0 24 24">{IC.maison}</svg>
                <b>{totaux.m2mois.toFixed(1).replace(".", ",")}</b> €/m²/mois
              </span>
            </div>
          )}
          <div className="lsum-titre">
            <svg viewBox="0 0 24 24">{IC.cle}</svg>
            Etat locatif
          </div>
          <div className="lsum-chips">
            <span className="fchip"><svg viewBox="0 0 24 24">{IC.lots}</svg><b>{totaux.lots}</b> lots</span>
            <span className="fchip"><svg viewBox="0 0 24 24">{IC.surface}</svg><b>{Math.round(totaux.carrez).toLocaleString("fr-FR")}</b> m²</span>
            <span className="fchip"><svg viewBox="0 0 24 24">{IC.entree}</svg><b>{euros(totaux.loyersAn) ?? "0 €"}</b>/an</span>
            {/* Retour #506 : les rentrées de loyers HC du mois, à côté de l'année. */}
            <span className="fchip" title="Loyers hors charges encaissés chaque mois">
              <svg viewBox="0 0 24 24">{IC.entree}</svg><b>{euros(Math.round(totaux.loyersAn / 12)) ?? "0 €"}</b> HC/mois
            </span>
            <span className="fchip"><svg viewBox="0 0 24 24">{IC.cle}</svg><b>{totaux.occupation}</b> %</span>
            <span className="fchip gold"><svg viewBox="0 0 24 24">{IC.entree}</svg><b>{euros(totaux.maxAn) ?? "0 €"}</b>/an</span>
            <span className={`fchip${euros(b.im.fin_travaux) ? "" : " off"}`}>
              <svg viewBox="0 0 24 24">{IC.travaux}</svg>
              {euros(b.im.fin_travaux) ? <><b>{euros(b.im.fin_travaux)}</b> de travaux</> : "Pas de travaux"}
            </span>
          </div>
        </div>

        {/* Les interrupteurs de destination, au dessin du BO (retour #376). */}
        <div className="ldest">
          {destVisibles.map((d) => (
            <button key={d} type="button" className={`ltog${destOff.has(d) ? "" : " on"}`} onClick={() => toggleDest(d)}>
              <span className="sw2" />
              <b>{parDest.get(d) ?? 0}</b> {PLURIEL[d] ?? d}
            </button>
          ))}
        </div>
      </div>

      {/* Bord à bord : le tableau sort du gouttières de la fiche pour toucher
          les deux sidebars, comme dans le BO (retour #49). */}
      <div ref={wrap} className="ltable-wrap bord-a-bord" style={pending ? { opacity: 0.6 } : undefined}>
        {/* Sur téléphone, le tableau laisse la place aux cartes : une grille
            sert à comparer des lignes, or en visite on ne compare rien — on
            remplit un lot puis le suivant. */}
        {mobile ? (
          <>
            <LotsCartes
              lignes={visibles} b={b} dirty={dirty}
              onChange={edit}
              onOuvrir={setLotOuvert}
              onAjouter={() => ajouterLots(1)}
            />
            {lotOuvert && visibles.some((r) => r.id === lotOuvert) && (
              <LotPleinEcran
                lignes={visibles}
                index={visibles.findIndex((r) => r.id === lotOuvert)}
                b={b} dirty={dirty} enregistrement={pending}
                onChange={edit}
                onFermer={() => setLotOuvert(null)}
                onNaviguer={(d) => {
                  const i = visibles.findIndex((r) => r.id === lotOuvert) + d;
                  if (i >= 0 && i < visibles.length) setLotOuvert(visibles[i].id);
                }}
                onEnregistrer={save}
              />
            )}
          </>
        ) : (
        <table className="ltable v2">
          {/* Largeurs relevées au pixel sur la capture du BO (retour #49),
              renormalisées sur les seules colonnes affichées (retour #52). */}
          <colgroup>
            <col style={{ width: 22 }} />
            {colonnes.map((c) => <col key={c} style={{ width: largeurCol(c) }} />)}
          </colgroup>
          <thead>
            <tr>
              {/* Retour #478 : une case pour tout sélectionner d'un coup — les
                  lignes affichées, donc celles du filtre en cours. */}
              <th className="grp brd" rowSpan={2} style={{ width: 26 }}>
                <input type="checkbox" title={visibles.length > 0 && visibles.every((r) => sel.has(r.id)) ? "Tout désélectionner" : "Tout sélectionner"}
                  checked={visibles.length > 0 && visibles.every((r) => sel.has(r.id))}
                  onChange={() => setSel((s) => {
                    const tous = visibles.every((r) => s.has(r.id));
                    const n = new Set(s);
                    for (const r of visibles) { if (tous) n.delete(r.id); else n.add(r.id); }
                    return n;
                  })} />
              </th>
              {groupes.map((g) => (
                <th key={g.label} className="grp brd" colSpan={g.cols.length}>{g.label}</th>
              ))}
            </tr>
            <tr>
              {/* « Photos » ne tient pas dans sa colonne étroite : l'appareil la nomme. */}
              {colonnes.map((c) => <th key={c} className={cls(c)} title={c === "photos" ? "Photos" : undefined}>
                {c === "photos"
                  ? <svg className="th-photo" viewBox="0 0 24 24"><path d="M3 7h4l1.5-2h7L17 7h4v13H3z" /><circle cx="12" cy="13" r="3.4" /></svg>
                  : COLONNES[c].label}
              </th>)}
            </tr>
          </thead>
          <tbody>
            {visibles.map((r) => (
              <Fragment key={r.id}>
              <tr className={`${dirty.has(r.id) ? "modif" : ""}${compoOuverte(r) && !compteAuLot(r.Destination) ? " acompo" : ""}` || undefined}>
                <td className="brd"><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggleSel(r.id)} /></td>
                {colonnes.map((c) => marquer(c, r, cellule(c, r)))}
              </tr>
              {/* La composition, en lignes décalées sous le lot (MAV, 14/12). */}
              {compoOuverte(r) && !compteAuLot(r.Destination) && lignesParties(r)}
              </Fragment>
            ))}
            {visibles.length === 0 && (
              <tr><td colSpan={nbCols} className="fempty" style={{ padding: 22 }}>
                {rows.length === 0 ? "Aucun lot saisi — cliquez sur « + Ajouter »." : "Aucun lot pour les destinations sélectionnées."}
              </td></tr>
            )}
          </tbody>
          {/* Retour #505 : une ligne de total, en lecture seule. Mêmes règles
              que les pastilles du haut : caves et parkings ne comptent pas
              dans les m², leurs loyers comptent dans les loyers. */}
          {visibles.length > 1 && (
            <tfoot>
              <tr className="ltotal">
                {/* Le libellé prend la case à cocher et les colonnes de repère
                    (bâtiment, étage, n°), calé à droite (MAV, 27/10). */}
                <td className="brd ltot-lib" colSpan={1 + tete}>Total</td>
                {piedDeTableau()}
              </tr>
            </tfoot>
          )}
        </table>
        )}
        <datalist id="parties-lot">{SUGGESTIONS_PARTIE.map((x) => <option key={x} value={x} />)}</datalist>
      </div>

      {/* Ce que l'import a lu (#261). Un import muet est le pire des deux
          mondes : ou bien il n'a rien lu et l'agent le découvre en cherchant
          ses lots, ou bien il en a lu quinze de trop et il faut les défaire.
          Le compte s'affiche AVANT l'enregistrement — rien n'est encore
          écrit, « Annuler » suffit à tout reprendre. */}
      {importe && (
        <div className={`imp-avis${importe.lots === 0 ? " ko" : ""}`}>
          {importe.lots === 0 ? (
            <>Aucune ligne lue. Vérifiez que le fichier vient bien du bouton « Matrice » — une ligne
            sans numéro de lot, sans surface et sans loyer est ignorée.</>
          ) : (
            <><b>{importe.lots}</b> lot{importe.lots > 1 ? "s" : ""} lu{importe.lots > 1 ? "s" : ""}
            {importe.baux > 0 && <>, dont <b>{importe.baux}</b> avec un bail</>}
            {importe.locataires > 0 && <> et <b>{importe.locataires}</b> avec un locataire</>}.
            Relisez le tableau, puis enregistrez.</>
          )}
          <button type="button" onClick={() => setImporte(null)} aria-label="Fermer">✕</button>
        </div>
      )}

      <ClaudeDrive immeubleId={immeubleId} dossier={S(b.im.drive_dossier) || undefined}
        ouvert={claudeOuvert} onFermer={() => setClaudeOuvert(false)} onCharger={chargerProposition} />

      {/* Barre d'outils sticky, libellés visibles, import/export.

          Sous 1 100 px (téléphone, tablette — la mise en page à burgers), la
          barre ne garde que ce qu'on fait en visite : Ajouter, Supprimer,
          Annuler, Enregistrer, à portée de pouce. Le reste — Dupliquer, Matrice,
          Importer, Télécharger, DPE ADEME — se replie derrière un
          bouton « Plus » (MAV, 30/09 : « sur mobile je n'ai pas la possibilité
          d'enregistrer les lots que j'ai créés »). Les mêmes options sont
          rendues une fois en ligne (bureau) et une fois dans le menu ; c'est le
          CSS qui montre l'un ou l'autre. */}
      <div className="ltools v2">
        {/* Ajouter et Dupliquer demandent d'abord « combien ? » (#375). */}
        <button className="ltb lbl" type="button" onClick={() => setFenetreLots("ajouter")}>
          <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg> Ajouter
        </button>
        {optionsBarre[0].rendre("ltb lbl opt")}
        <button className="ltb lbl red" type="button" onClick={() => setASupprimer(true)} disabled={sel.size === 0 || pending}>
          <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg> Supprimer
        </button>
        {(() => {
          /* Un seul lot coché (hors cave et parking) : ajouter une partie à sa composition. */
          const coche = sel.size === 1 ? rows.find((r) => sel.has(r.id)) : undefined;
          if (!coche || compteAuLot(coche.Destination)) return null;
          const n = lireComposition(coche.niveaux).length;
          return (
            <button className="ltb lbl gold" type="button" onClick={() => ajouterPartie(coche)}
              title="Ajouter une partie (salle, sous-sol, cave ou parking compris dans le même bail) à la composition de ce lot">
              <svg viewBox="0 0 24 24"><path d="M12 3 3 8l9 5 9-5z" /><path d="M3 13l9 5 9-5" /></svg>
              {n ? "Ajouter une partie" : "Composition du lot"}
            </button>
          );
        })()}
        <span className="sp" style={{ flex: 1 }} />
        {/* Import et export au centre, comme au BO : la place de droite est
            celle d'Annuler et d'Enregistrer (#85). Retour #261 — la matrice
            se télécharge à côté d'Importer, parce que c'est là qu'on la
            cherche. Le recensement DPE ADEME vit ici, à côté du tableau,
            parce que c'est là qu'on se pose la question ; il n'écrit rien
            dans la colonne DPE. */}
        {optionsBarre.slice(1).map((o) => o.rendre("ltb lbl gold opt"))}
        <span className="sp" style={{ flex: 1 }} />
        <button className="ltb lbl plus" type="button" aria-label="Autres actions" aria-expanded={plus}
          onClick={() => setPlus((v) => !v)}>
          <svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg><span>Plus</span>
        </button>
        {/* Annuler toujours juste à gauche d'Enregistrer, barre repliée ou non
            (MAV, 27/10) : « Plus » passe avant lui. */}
        {/* Retour #655 : les deux boutons n'apparaissent qu'avec une modification. */}
        {(dirty.size > 0 || pending) && <>
          <button className="ltb annul" type="button" onClick={annuler} disabled={pending}>
            Annuler
          </button>
          <button className="kgo" type="button" onClick={save} disabled={pending}
            style={pending ? { opacity: 0.5 } : undefined}>
            <span className="ch">›</span> Enregistrer{dirty.size > 0 ? ` (${dirty.size})` : ""}
          </button>
        </>}
      </div>
      {reprise && dirty.size > 0 && <div className={`brouillon-reprise${reprise.conflit ? " conflit" : ""}`}>{phraseReprise(reprise)}</div>}
      {plus && (
        <>
          <div className="ltools-voile" onClick={() => setPlus(false)} />
          <div className="ltools-menu" role="menu">
            {optionsBarre.map((o) => o.rendre("ltb lbl ltm"))}
          </div>
        </>
      )}

      {fenetreLots && (
        <ModaleLots
          mode={fenetreLots}
          nbSel={sel.size}
          presentes={destPresentes}
          typologies={b.typologies}
          onFermer={() => setFenetreLots(null)}
          onValider={(n, dest, type, surface, loyer) => {
            if (fenetreLots === "dupliquer") dupliquerLots(n);
            else ajouterLots(n, dest, type, surface, loyer);
            setFenetreLots(null);
          }}
        />
      )}

      {dpe && (
        <ModaleDpe
          immeubleId={immeubleId}
          adresse={[
            [S(b.im.adresse_numero_rue), S(b.im.adresse_rue)].filter(Boolean).join(" "),
            [S(b.im.adresse_zipcode), S(b.im.adresse_ville)].filter(Boolean).join(" "),
          ].filter(Boolean).join(", ")}
          agent={b.agentNom}
          /* Les lots tels qu'ils sont À L'ÉCRAN, saisie en cours comprise : si
             l'agent vient de corriger une surface, c'est celle-là qui doit
             servir au rapprochement, pas celle d'avant. */
          lots={rows.map((r) => ({
            id: r.id,
            libelle: libelleLot(r),
            etage: r.etage === "" ? undefined : Number(r.etage),
            surface: r.surface_carrez === "" ? undefined
              : Number(String(r.surface_carrez).replace(",", ".")) || undefined,
          }))}
          onFermer={() => setDpe(false)}
        />
      )}

      {aSupprimer && (
        <Modale
          titre={<>Supprimer {sel.size > 1 ? `${sel.size} lots` : "un lot"}</>}
          onFermer={() => setASupprimer(false)}
          className="sup-mod"
          pied={
            <>
              <button type="button" className="ltb annul" onClick={() => setASupprimer(false)}>Annuler</button>
              <button type="button" className="sup-go" disabled={pending} onClick={remove}>
                Supprimer {sel.size > 1 ? `les ${sel.size} lots` : "le lot"}
              </button>
            </>
          }
        >
          <table className="sup-t">
            <thead><tr><th>N°</th><th>Type</th><th>Surface</th><th>Loyer HC</th></tr></thead>
            <tbody>
              {rows.filter((r) => sel.has(r.id)).map((r) => (
                <tr key={r.id}>
                  <td>{r.numero || "—"}</td>
                  <td>{r.Type_lot || r.Destination || "—"}</td>
                  <td>{r.surface_carrez ? `${r.surface_carrez} m²` : "—"}</td>
                  <td>{r.loyer ? `${r.loyer} €` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="sup-n">
            Les lots enregistrés partent à la corbeille : ils restent récupérables.
          </p>
        </Modale>
      )}
    </div>
  );
}

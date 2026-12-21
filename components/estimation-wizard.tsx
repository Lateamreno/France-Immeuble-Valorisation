"use client";

// Estimation — réplique des écrans du BO (captures du 10/08) : Immeuble →
// Secteur → Prix et analyse → PDF → Envoi. Prix et Analyse sont réunis pour
// arbitrer le prix et rédiger la justification devant les mêmes chiffres.
// Tout est servi par l'état locatif et la fiche secteur ; ce qui manque porte
// un point d'exclamation rouge. Le prix est figé à la génération.
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { oublier, useMemoire, useMemoireServie } from "@/lib/memoire";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { BienData } from "@/lib/bubble/server";
import { euros, group, S } from "@/lib/format";
import { ventilerHai } from "@/lib/bareme";
import { PICTOS_DEST } from "@/components/pictos-destination";
import { RATTACHE } from "@/lib/referentiels";
import { Copier } from "@/components/copier";
import { useQuestion } from "@/components/modale";
import { Pastille } from "@/components/pastille";
import { AdressesInput } from "@/components/adresses-input";
import { EditSecteurBtn } from "@/components/emplacement";
import { comparerEstimation, type Ecart } from "@/lib/bo/estimation-ecarts";
import {
  createEstimation, envoyerEstimation, genererPdfEstimation, setEstimationStatut,
  supprimerEstimation, updateEmplacement, uploadPhoto, type EstimationPayload,
} from "@/lib/bo/actions";
import { COMPTE_SITE_URL } from "@/lib/site-public";
import { MOYENS } from "@/lib/bo/itineraire";
import { loyerAffiche, loyerStocke, uniteSecteur } from "@/lib/bo/secteur-unites";
import { gabaritAnalyse, valeursAnalyse, type SourceAnalyse } from "@/lib/bo/analyse";
import { aLeChamp, remplir, retoucher, texteSeul, type Morceau } from "@/lib/bo/texte-fusion";
import { reduireImage } from "@/lib/reduire-image";
import {
  DEST_PREFIX, aggLocatif, ecartRef, loyerM2Actuel, loyerM2Potentiel, pistesPrix,
} from "@/lib/bo/marche";
import { CurseurPrix, TableauActuelPotentiel } from "@/components/prix-marche";
import { CIBLES_EST } from "@/lib/cibles-bien";
import { signatureMail } from "@/lib/signature";

const STEPS = ["Immeuble", "Secteur", "Prix et analyse", "PDF", "Envoi"] as const;

const num = (v: unknown) => (typeof v === "number" ? v : undefined);
const parse = (s: string) => (s === "" ? undefined : parseFloat(s.replace(",", ".")));
const fr1 = (x: number) => x.toFixed(1).replace(".", ",");
const dmyfr = (v: unknown) => (typeof v === "string" ? v.slice(0, 10).split("-").reverse().join("/") : "");
const heure = (v: string) =>
  new Date(v).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", "h");

/* Pictos de destination du BO, les mêmes partout (#444). */
const IC_DEST = PICTOS_DEST;


/* Fondamentaux : la note se choisit en étoiles, le libellé suit (comme le BO). */
const FONDAMENTAUX = [
  { cle: "bati", label: "Bati", libelles: ["à rénover entièrement", "gros travaux à prévoir", "en état d'usage", "en bon état", "rénové ou très bon état"] },
  { cle: "emp", label: "Emplacement", libelles: ["emplacement difficile", "emplacement moyen", "correctement situé", "bien situé", "idéalement situé"] },
  { cle: "lot", label: "Lots", libelles: ["à rénover entièrement", "travaux à prévoir", "en état d'usage", "en bon état", "rénovés ou très bon état"] },
] as const;

/* Le BO affiche des libellés courts ; la valeur enregistrée reste celle du
   référentiel acquéreurs, pour ne pas casser l'historique. */
/* Les quatre cibles : une seule source, partagée avec la fiche du bien (#591). */


/** Champ de l'estimation : servi par la fiche, grisé tant qu'on ne
 *  personnalise pas — le libellé flotte au-dessus comme dans le BO. */
function Champ({
  label, valeur, suffixe, editable, onChange, largeur, ecart,
}: {
  label: string;
  valeur: string;
  suffixe?: string;
  editable?: boolean;
  onChange?: (v: string) => void;
  largeur?: number | string;
  /** #163 — la valeur a bougé depuis la dernière estimation : en rouge, et
   *  celle d'alors au survol. */
  ecart?: Ecart;
}) {
  return (
    <label className={`est-ch${editable ? " edit" : ""}${ecart ? " bouge" : ""}`}
      style={largeur ? { width: largeur } : undefined}
      title={ecart ? `Dernière estimation : ${ecart.alors}` : undefined}>
      <span>{label}</span>
      <input
        value={valeur} readOnly={!editable}
        onChange={(e) => onChange?.(e.target.value)}
      />
      {suffixe && <i>{suffixe}</i>}
      {ecart && <em className="est-i" aria-hidden>i</em>}
    </label>
  );
}

/**
 * Le moyen de locomotion d'un point d'intérêt (retour #266).
 *
 * Il a la même allure qu'un `Champ` — même cadre, même libellé au-dessus —
 * mais c'est une liste : les quatre moyens du référentiel, pas un de plus, pour
 * que « à pied » s'écrive partout pareil et que l'itinéraire Google sache quoi
 * en faire.
 */
function ChampMoyen({ valeur, onChange }: { valeur: string; onChange: (v: string) => void }) {
  return (
    <label className="est-ch edit" style={{ width: 145 }}>
      <span>Moyen</span>
      <select value={valeur || "à pied"} onChange={(e) => onChange(e.target.value)}>
        {MOYENS.map((m) => <option key={m}>{m}</option>)}
      </select>
    </label>
  );
}

/* Flèches de navigation du wizard (retour #124).
   Les chevrons circulaires « ↺ / ↻ » se lisaient comme un rechargement : on
   dessine une vraie flèche, qui ne dit qu'une chose — on avance, on recule. */
const Fleche = ({ arriere }: { arriere?: boolean }) => (
  <svg className="est-fl" viewBox="0 0 24 24" aria-hidden>
    {arriere
      ? <><path d="M20 12H5" /><path d="m11 6-6 6 6 6" /></>
      : <><path d="M4 12h15" /><path d="m13 6 6 6-6 6" /></>}
  </svg>
);

/* #160 — l'itinéraire à pied depuis l'immeuble : c'est lui qui donne à la fois
   le nom du point d'intérêt et le temps de marche, les deux cases à remplir.
   La ville est accolée au nom parce que « Gare » seul se perd à l'autre bout
   de la France. */
/**
 * Le lien d'itinéraire.
 *
 * Retour #186 : « pour le supermarché il m'a mis un hypermarché alors qu'il y
 * avait un supermarché juste à côté ». La destination partait avec le NOM du
 * commerce et la ville — « Carrefour Bordeaux » — que Google résolvait à sa
 * guise, en général vers le plus gros établissement de l'agglomération. Quand on
 * connaît les coordonnées du point retenu, on les envoie : elles ne se
 * discutent pas. Le nom ne sert plus que de repli.
 */
const Itineraire = ({ depuis, vers, ville, titre, geo, moyen }: {
  depuis: string; vers: string; ville: string; titre: string;
  /** « lat,lon » du point retenu, quand la fiche le connaît. */
  geo?: string;
  /** Le moyen de locomotion choisi sur la ligne (retour #266). */
  moyen?: string;
}) => (
  <a
    className="est-itin" title={titre} target="_blank" rel="noreferrer"
    href={`https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(depuis)}&destination=${encodeURIComponent(geo || `${vers} ${ville}`.trim())}&travelmode=${MODE_GOOGLE[moyen ?? ""] ?? "walking"}`}
  >
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M12 22s7-7.1 7-12a7 7 0 1 0-14 0c0 4.9 7 12 7 12z" fill="#ea4335" stroke="none" />
      <circle cx="12" cy="10" r="2.6" fill="#fff" stroke="none" />
    </svg>
  </a>
);

/* Le moyen de locomotion, tel que Google le nomme (retour #266). */
const MODE_GOOGLE: Record<string, string> = {
  "à pied": "walking", "en voiture": "driving",
  "en transport": "transit", "en transports": "transit", "à vélo": "bicycling",
};

const Ok = () => <span className="est-ok" title="Complet">✓</span>;
const Ko = () => <span className="est-ko" title="Information manquante — allez la compléter sur la fiche">!</span>;
const Etat = ({ ok }: { ok: boolean }) => (ok ? <Ok /> : <Ko />);

/**
 * Les photos qui ne peuvent PAS faire la couverture du dossier (retour #395).
 *
 * La capture Street View (« Vue de rue ») est prise pour repérer l'immeuble,
 * pas pour le vendre — Google interdit de la réutiliser dans un document
 * commercial, et la liste des manques du dossier de vente la signale déjà.
 * Le cadastre et la carte sont des pièces de travail. Le dossier prenait
 * pourtant `photos[0]` sans regarder : sur une fiche sans vraie photo, c'est
 * la façade Google (rangée en dernier, mais seule) qui partait en couverture.
 */
const HORS_COUVERTURE = new Set(["Vue de rue", "Cadastre", "Carte"]);

/** Ce qui manque au dossier, et comment le combler (retour #395). */
type ManqueDossier = {
  cle: string;
  /** Ce qui manque, en clair. */
  libelle: string;
  /** Où le blanc se verrait dans le dossier. */
  ou: string;
  /** Vrai : le dossier ne se génère pas tant que ça manque. */
  bloquant: boolean;
  /** Comment le combler : une étape de l'assistant, une section de la fiche,
   *  ou le dépôt d'une photo sur place. Rien quand la case est sous les yeux. */
  action?:
    | { etape: number; label: string }
    | { section: SectionFiche; label: string; onglet?: string }
    | { photo: true };
};

/** Les sections de la fiche vers lesquelles un manque peut renvoyer. */
export type SectionFiche = "photos" | "locatif" | "emplacement";

/**
 * Une estimation déjà faite, qu'on rouvre pour l'envoyer (retour #98).
 *
 * MAV : « Si j'ai des estimations à envoyer il faut que je puisse les envoyer
 * en cliquant dessus sinon ça m'oblige à en refaire une. » On ne recalcule
 * donc rien : on remonte l'écran directement sur l'étape Envoi, avec le
 * dossier PDF déjà fabriqué et les chiffres figés de l'estimation d'origine —
 * pas ceux de la fiche, qui ont pu bouger depuis.
 */
export type RepriseEstimation = {
  id: string;
  titre?: string;
  /** Le dossier PDF déjà au coffre, s'il existe. */
  pdfUrl?: string;
  /** Son poids, pour l'afficher en pièce jointe sans le retélécharger. */
  pdfKo?: number;
  /** Chiffres figés au jour de l'estimation, pour le corps du mail. */
  hai?: number;
  nv?: number;
  creeLe?: string;
  statut?: string;
  /** Dernier envoi réel : date, destinataire, et le message tel qu'il est parti. */
  envoyeeLe?: string;
  envoyeeA?: string;
  objet?: string;
  corps?: string;
};

export function EstimationWizard({
  b, secteur, envoiActif, reprise, onFermer, onAller, onEtat,
}: {
  b: BienData;
  secteur: Record<string, unknown> | null;
  /** Vrai quand la boîte d'envoi est configurée : l'app envoie elle-même. */
  envoiActif?: boolean;
  /** Renseigné quand on rouvre une estimation existante pour l'envoyer. */
  reprise?: RepriseEstimation;
  /** #159 — l'écran ne se referme plus tout seul : il faut le dire. La
   *  saisie reste en mémoire, rouvrir la retrouve intacte. */
  onFermer?: () => void;
  /** #395 — ouvre une section de la fiche pour combler un manque (l'écran
   *  reste monté : on y revient par le rail). */
  /** `onglet` ouvre un sous-onglet de la section (les Charges de l'état locatif). */
  onAller?: (section: SectionFiche, onglet?: string) => void;
  /** #613 : la fiche suit l'état réel — « enregistrée » (elle attend son
   *  envoi), puis « close » (envoyée ou interne : elle est finie). */
  onEtat?: (etat: "enregistree" | "close", estId?: string) => void;
}) {
  const router = useRouter();
  const im = b.im;
  const immeubleId = String(im._id);
  /* Espace de noms de la mémoire d'écran : la saisie survit à une balade
     dans les autres menus, y compris hors de la fiche (#96). */
  /* Une reprise a sa propre mémoire d'écran : sinon renvoyer une vieille
     estimation écraserait la saisie d'une nouvelle en cours. */
  const NS = reprise ? `est:${immeubleId}:${reprise.id}:` : `est:${immeubleId}:`;
  const useMem = <T,>(cle: string, initial: T | (() => T)) => useMemoire<T>(NS + cle, initial);
  /* Pour tout ce que la FICHE sert : la mémoire ne doit pas figer une valeur
     calculée avant que la fiche soit remplie (retours #271, #276). */
  const useMemServi = <T,>(cle: string, servi: T) => useMemoireServie<T>(NS + cle, servi);

  const [step, setStep] = useMem("step", reprise ? 4 : 0);
  const [pending, start] = useTransition();
  const { confirmer, question } = useQuestion();
  const [estId, setEstId] = useMem<string | null>("estId", reprise?.id ?? null);
  /** Le PDF du dossier, fabriqué juste après l'estimation. */
  const [pdf, setPdf] = useMem<{ url: string; ko: number } | null>(
    "pdf",
    reprise?.pdfUrl ? { url: reprise.pdfUrl, ko: reprise.pdfKo ?? 0 } : null,
  );
  const [pdfKo, setPdfKo] = useState<string | null>(null);
  /** Envoi réel : null tant qu'on n'a pas envoyé, sinon l'horodatage. */
  const [envoye, setEnvoye] = useMem<string | null>("envoye", reprise?.envoyeeLe ?? null);
  /** Le message tel qu'il est parti, pour pouvoir le relire (retour #145). */
  const [voirMessage, setVoirMessage] = useState(false);
  /** Objet et corps du mail : `null` tant qu'on n'a rien retouché. */
  const [objetSaisi, setObjetSaisi] = useMem<string | null>("objetMail", null);
  const [corpsSaisi, setCorpsSaisi] = useMem<string | null>("corpsMail", null);
  const [envoiKo, setEnvoiKo] = useState<string | null>(null);
  /** Copie, copie cachée et pièces jointes (demandes MAV du 14/08). */
  const [cc, setCc] = useMem<string[]>("cc", []);
  const [cci, setCci] = useMem<string[]>("cci", []);
  /* Le destinataire n'est pas toujours le propriétaire de la fiche : gestionnaire,
     conseil, indivisaire qui centralise… On part de lui, et on peut le changer
     comme dans n'importe quelle messagerie (retour #132). */
  const [destinataires, setDest] = useMem<string[]>(
    "dest",
    S(b.proprietaire?.email) ? [S(b.proprietaire?.email)] : [],
  );
  /** Trace du « Marquer envoyée » : sinon le clic ne dit rien (retour #132). */
  const [marque, setMarque] = useState<string | null>(null);
  const [marqueKo, setMarqueKo] = useState<string | null>(null);
  /** Le dossier est joint d'office ; on peut le retirer puis le remettre. */
  const [dossierJoint, setDossierJoint] = useMem("dossierJoint", true);
  const [pjDocs, setPjDocs] = useMem<string[]>("pjDocs", []);
  const [pjFichiers, setPjFichiers] = useState<File[]>([]);
  /** Ouverture en cours de l'espace vendeur (tâche #56). */
  const [error, setError] = useState<string | null>(null);
  /** « Personnaliser les informations » : les champs servis deviennent éditables. */
  const [perso, setPerso] = useMem("perso", false);

  /* --- Immeuble --- */
  const [gareName, setGareName] = useMemServi("gareName", S(im.emp_gare_name));
  const [gareTime, setGareTime] = useMemServi("gareTime", S(num(im.emp_gare_time)));
  const [comName, setComName] = useMemServi("comName", S(im.emp_com_name));
  const [comTime, setComTime] = useMemServi("comTime", S(num(im.emp_com_time)));
  /* Coordonnées du point retenu par l'onglet Emplacement (retour #186). Elles
     rendent l'itinéraire exact ; mais dès qu'on retape le nom à la main, elles
     désignent un autre lieu que celui écrit — on les oublie alors, et le lien
     repart sur le nom saisi. */
  /* Retour #266 : « je peux rentrer les infos des points d'intérêt donc nom et
     temps, mais je peux pas mettre le moyen de locomotion ». Une durée sans son
     moyen ne veut rien dire — 7 minutes à pied et 7 minutes en voiture ne
     décrivent pas le même quartier — et c'est aussi lui qui règle l'itinéraire
     Google d'à côté. */
  const [gareMoyen, setGareMoyen] = useMemServi("gareMoyen", S(im.emp_gare_moyen) || "à pied");
  const [comMoyen, setComMoyen] = useMemServi("comMoyen", S(im.emp_com_moyen) || "à pied");
  const [gareGeo, setGareGeo] = useMemServi("gareGeo", S(im.emp_gare_geo));
  const [comGeo, setComGeo] = useMemServi("comGeo", S(im.emp_com_geo));
  /* Point de départ des itinéraires, et ville à accoler au nom du point
     d'intérêt : « Gare de Bordeaux » tout court trouve la mauvaise ville. */
  const adressePoi = `${[S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" ")} ${S(im.adresse_zipcode)} ${S(im.adresse_ville)}`.trim();
  const villePoi = `${S(im.adresse_zipcode)} ${S(im.adresse_ville)}`.trim();
  /* #160 — ce qui est saisi ici est saisi POUR l'immeuble, pas seulement pour
     l'estimation : on le redescend sur la fiche en quittant l'étape. */
  const poiModifie =
    gareName !== S(im.emp_gare_name) || comName !== S(im.emp_com_name) ||
    gareTime !== S(num(im.emp_gare_time)) || comTime !== S(num(im.emp_com_time)) ||
    gareMoyen !== (S(im.emp_gare_moyen) || "à pied") || comMoyen !== (S(im.emp_com_moyen) || "à pied") ||
    gareGeo !== S(im.emp_gare_geo) || comGeo !== S(im.emp_com_geo);

  /* Retaper le nom d'un point d'intérêt invalide ses coordonnées : elles
     pointaient sur le lieu d'avant. */
  const majGareName = (v: string) => { setGareName(v); if (gareGeo) setGareGeo(""); };
  const majComName = (v: string) => { setComName(v); if (comGeo) setComGeo(""); };

  /* #161 — la modale du secteur, ouverte depuis l'étape « secteur », a besoin
     des mêmes deux choses que sur la fiche : le poids de chaque destination
     (pour recalculer la moyenne d'ensemble) et la commune officielle (pour
     ses liens et ses repères). */
  const poidsSecteur = useMemo(
    () => b.lots.reduce((acc: { dest: string; carrez: number }[], l) => {
      const dest = S(l.Destination) || "Logement";
      const e = acc.find((x) => x.dest === dest);
      const c = num(l.surface_carrez) ?? 0;
      if (e) e.carrez += c; else acc.push({ dest, carrez: c });
      return acc;
    }, []),
    [b.lots],
  );
  /* #163 — « là j'ai fait des modifications dans l'immeuble mais sur le résumé
     de l'état locatif ça n'affiche pas la différence avec l'ancienne
     estimation ». On compare donc l'état locatif d'aujourd'hui aux agrégats
     figés dans la dernière estimation parue, et on ne signale QUE ce qui a
     bougé — un immeuble qui n'a pas changé n'affiche rien.
     C'est le miroir du #143 : là-bas on lisait une vieille estimation en
     regardant ce qui a bougé depuis ; ici on en prépare une neuve en voyant ce
     qui a bougé depuis la précédente. */
  const precedente = useMemo(() => {
    const autres = b.estimations.filter((e) => S(e._id) !== (estId ?? ""));
    return [...autres].sort((a, z) =>
      String(z["Created Date"] ?? "").localeCompare(String(a["Created Date"] ?? "")))[0];
  }, [b.estimations, estId]);

  const [commune, setCommune] = useState<{ code?: string; nom?: string }>({});
  useEffect(() => {
    if (!S(im.adresse_ville) && !S(im.adresse_zipcode)) return;
    const q = new URLSearchParams({ ville: S(im.adresse_ville), cp: S(im.adresse_zipcode) });
    fetch(`/api/insee?${q}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.code) setCommune({ code: String(d.code), nom: String(d.nom ?? "") }); })
      .catch(() => {});
  }, [im.adresse_ville, im.adresse_zipcode]);
  const chTf0 = b.charges.filter((c) => String(c.Type_charge ?? "").startsWith("Taxe"))
    .reduce((s, c) => s + (num(c.non_recup_an) ?? num(c.total_an) ?? 0), 0);
  const chAut0 = b.charges.filter((c) => !String(c.Type_charge ?? "").startsWith("Taxe"))
    .reduce((s, c) => s + (num(c.non_recup_an) ?? num(c.total_an) ?? 0), 0);
  /* Retour #541 : une taxe foncière entièrement refacturée aux locataires
     laisse 0 € à la charge du propriétaire. C'est une valeur, pas un manque :
     dès qu'une ligne de taxe existe, la case vaut ce reste, zéro compris. */
  const tfConnue = b.charges.some((c) => String(c.Type_charge ?? "").startsWith("Taxe")
    && ((num(c.total_an) ?? 0) > 0 || num(c.non_recup_an) !== undefined));
  const [chTf, setChTf] = useMemServi("chTf", tfConnue ? String(chTf0) : "");
  /* #542 : les autres charges suivent la même règle que la taxe foncière —
     une ligne chiffrée dont tout est refacturé vaut 0, pas « vide ». */
  const autresConnues = b.charges.some((c) => !String(c.Type_charge ?? "").startsWith("Taxe")
    && ((num(c.total_an) ?? 0) > 0 || num(c.non_recup_an) !== undefined));
  const [chAutres, setChAutres] = useMemServi("chAutres", autresConnues ? String(chAut0) : "");
  const tvxBati0 = b.travaux.filter((t) => Array.isArray(t.COMPOSANTs) && (t.COMPOSANTs as unknown[]).length > 0)
    .reduce((s, t) => s + (num(t.montant) ?? 0), 0);
  const tvxLots0 = b.travaux.filter((t) => Array.isArray(t.LOTs) && (t.LOTs as unknown[]).length > 0)
    .reduce((s, t) => s + (num(t.montant) ?? 0), 0);
  const [tvxBati, setTvxBati] = useMemServi("tvxBati", tvxBati0 ? String(tvxBati0) : "");
  const [tvxLots, setTvxLots] = useMemServi("tvxLots", tvxLots0 ? String(tvxLots0) : "");

  /* --- Agrégats lots, par destination comme le BO --- */
  /* L'agrégat locatif vient de lib/bo/marche.ts depuis les retours #324/#326 :
     la recherche d'acquéreurs s'en sert aussi. L'écran y ajoute ce que lui
     seul affiche — le décompte par grande destination. */
  const agg = useMemo(() => {
    const base = aggLocatif(b.lots);
    const by = (d: string) => b.lots.filter((l) => String(l.Destination ?? "") === d).length;
    return {
      lots: base.lots,
      carrez: base.carrez,
      carrezOcc: base.carrezOcc,
      loyersAn: base.loyersAn,
      loyersMaxAn: base.loyersMaxAn,
      loyersSurfAn: base.loyersSurfAn,
      loyersMaxSurfAn: base.loyersMaxSurfAn,
      occupation: base.occupation,
      destinations: base.destinations,
      dests: base.destinations,
      tot: base.lots,
      hab: by("Logement"), com: by("Commerce"), bur: by("Bureau"),
      parDest: base.parDest.map((d) => ({
        dest: d.dest, lots: d.lots, surface: d.surface, surfaceOcc: d.surfaceOcc,
        loyer: d.loyer, max: d.max,
        occ: b.lots.filter((l) => String(l.Destination ?? "") === d.dest && (num(l.loyer) ?? 0) > 0).length,
      })),
    };
  }, [b.lots]);

  const ecartsLocatif = useMemo(() => {
    if (!precedente) return {};
    const lignes = agg.parDest.map((d) => ({
      dest: d.dest, lots: d.lots, surface: d.surface, surfaceOcc: d.surfaceOcc,
      loyer: d.loyer, loyerMax: d.max,
    }));
    return comparerEstimation(lignes, precedente);
  }, [precedente, agg.parDest]);


  /* --- Secteur : une ligne de références par destination présente, comme le
     BO. Le bandeau « global » n'est pas saisi : c'est la moyenne pondérée par
     les surfaces, et le rendement global s'en déduit (loyer × 12 / prix). --- */
  const sect = secteur ?? {};
  const refsServies = useMemo(() =>
    Object.fromEntries(agg.parDest.map((d) => {
      const px = DEST_PREFIX[d.dest] ?? "autre";
      // Faute de référence propre à la destination, on part du global saisi
      // dans Emplacement — c'est ce que l'agent recopierait à la main.
      return [d.dest, {
        /* Retours #269, #270 : la case parle l'unité du marché — annuelle pour
           les commerces, par lot pour les caves et les parkings. La base garde
           un loyer mensuel, la conversion se fait ici et à la lecture. */
        l: S(loyerAffiche(num(sect[`${px}_loyer_retenu`]) ?? num(sect["0 - loyer_mois"]), d.dest)),
        p: S(num(sect[`${px}_prix_retenu`]) ?? num(sect["0 - prix"])),
        r: S(num(sect[`${px}_renta_retenu`]) ?? num(sect["0 - renta _%"])),
      }];
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agg.parDest, secteur]);
  const [refs, setRefs] = useMemServi("refs", refsServies);
  /* Même précaution que pour les fondamentaux : deux cases corrigées dans le
     même souffle doivent tenir toutes les deux. */
  const majRef = (dest: string, cle: "l" | "p" | "r", v: string) =>
    setRefs((r) => ({ ...r, [dest]: { ...r[dest], [cle]: v.replace(/[^\d.,]/g, "") } }));

  const glob = useMemo(() => {
    let sl = 0, sp = 0, st = 0;
    for (const d of agg.parDest) {
      const r = refs[d.dest];
      if (!r || d.surface <= 0) continue;
      /* Le loyer saisi peut être annuel (commerces) : on ramène tout au mois
         avant de pondérer, sinon un commerce pèse douze fois trop (#269). */
      const l = loyerStocke(parse(r.l), d.dest), p = parse(r.p);
      if (l === undefined && p === undefined) continue;
      st += d.surface; sl += (l ?? 0) * d.surface; sp += (p ?? 0) * d.surface;
    }
    const loyer = st > 0 && sl > 0 ? sl / st : num(sect["0 - loyer_mois"]) ?? 0;
    const prix = st > 0 && sp > 0 ? sp / st : num(sect["0 - prix"]) ?? 0;
    const renta = loyer > 0 && prix > 0 ? (loyer * 12 * 100) / prix : num(sect["0 - renta _%"]) ?? 0;
    return { loyer, prix, renta };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refs, agg.parDest]);

  /* --- Prix --- */
  const travauxTot = (parse(tvxBati) ?? 0) + (parse(tvxLots) ?? 0);
  const chargesTot = (parse(chTf) ?? 0) + (parse(chAutres) ?? 0);
  const rRenta = glob.renta;
  const rPrix = glob.prix;
  const rLoyer = glob.loyer;
  /* Les quatre méthodes, leur moyenne et les bornes du curseur : voir
     lib/bo/marche.ts (retours #324/#326). */
  const {
    nbCandidates, mini, maxi, bornes, pRendement, pRendementMax, pM2, pM2Max, auto: pAuto,
  } = pistesPrix(agg, { loyer: rLoyer, prix: rPrix, renta: rRenta }, travauxTot);

  const [haiStr, setHaiStr] = useMem("haiStr", "");
  const hai = parse(haiStr) ?? pAuto;
  const [honosPct, setHonosPct] = useMem("honosPct", "5");
  const pct = parse(honosPct) ?? 5;
  /* Le barème toujours, minimum compris (MAV, 03/11 : Montval-sur-Loir,
     208 000 € HAI, sortait à ~9 900 € d'honoraires au lieu de 12 000 € TTC). */
  const ventil = ventilerHai(hai, pct);
  const nv = ventil.nv;
  const honos = ventil.honos;
  const haiTravaux = hai + travauxTot;

  const ecart = ecartRef;
  const lm2Act = loyerM2Actuel(agg);
  const lm2Max = loyerM2Potentiel(agg);

  /* --- Analyse --- */
  /* Retour #273 : « pour les fondamentaux, si j'ai rien indiqué tu laisses
     vierge et t'encadres en rouge pour que je remplisse moi-même ». Trois notes
     posées d'office, c'est un avis que personne n'a donné — et le dossier
     l'imprimait en toutes lettres (« bien situé ») comme s'il venait de
     l'agent. Zéro veut dire « pas encore jugé ». */
  const [scores, setScores] = useMem<Record<string, number>>("scores", { bati: 0, emp: 0, lot: 0 });
  const fondamentauxOk = FONDAMENTAUX.every((f) => (scores[f.cle] ?? 0) > 0);
  const [cibles, setCibles] = useMem<string[]>("cibles", ["Investisseur"]);
  /**
   * L'analyse, rédigée depuis les chiffres (retour #272).
   *
   * MAV a dicté le canevas ; `analyseAuto` l'applique. Le texte se recalcule
   * tant que personne n'y a touché — c'est une valeur SERVIE, au même titre
   * que le secteur ou les travaux : noter les fondamentaux ou corriger le prix
   * doit le refaire, pas le laisser périmé. Dès qu'on écrit dedans, la
   * mémoire garde la version de l'agent (voir `useMemoireServie`).
   */
  const { carrez, loyersMaxAn } = agg;
  const sourceAnalyse = useMemo<SourceAnalyse>(
    () => ({
      phraseEmplacement: scores.emp > 0 ? FONDAMENTAUX[1].libelles[scores.emp - 1] : undefined,
      phraseBati: scores.bati > 0 ? FONDAMENTAUX[0].libelles[scores.bati - 1] : undefined,
      ecartLoyers: ecart(lm2Act, rLoyer),
      dpeLogements: b.lots
        .filter((l) => String(l.Destination ?? "") === "Logement")
        .map((l) => S(l.Type_dpe)),
      travaux: travauxTot,
      travauxAPrevoir: b.lots.some((l) => String(l.Etat ?? "") === "Travaux")
        || b.travaux.length > 0,
      hai,
      netVendeur: nv,
      rendementPotentiel: haiTravaux > 0 ? (loyersMaxAn / haiTravaux) * 100 : 0,
      m2ApresTravaux: carrez > 0 ? haiTravaux / carrez : 0,
      m2Decoupe: rPrix,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scores, lm2Act, rLoyer, rPrix, b.lots, b.travaux, travauxTot, hai, nv, haiTravaux, carrez, loyersMaxAn],
  );
  const valeursTexte = useMemo(() => valeursAnalyse(sourceAnalyse), [sourceAnalyse]);
  const gabaritServi = useMemo(() => gabaritAnalyse(sourceAnalyse), [sourceAnalyse]);
  const analyseServie = useMemo(() => remplir(gabaritServi, valeursTexte), [gabaritServi, valeursTexte]);
  const [analyseGardee, setAnalyse] = useMemServi("analyse", analyseServie);
  /**
   * Le texte retouché, en morceaux (MAV, 10/12, retour #666) : « que tous les
   * prix soient des champs de fusion, de telle façon que dans le texte qu'on
   * rentre à la main, si on ne modifie pas les chiffres, les chiffres bougent
   * en même temps qu'on bouge le prix ». Un montant que l'agent retape
   * devient du texte et ne bouge plus. Null tant que personne n'y a touché.
   */
  const [gabaritAgent, setGabaritAgent] = useMem<Morceau[] | null>("analyseGabarit", null);
  const analyse = gabaritAgent ? remplir(gabaritAgent, valeursTexte) : analyseGardee;
  /**
   * Le prix qu'avait l'immeuble la dernière fois qu'on a touché au texte
   * (retour #283).
   *
   * MAV : « le texte, si on le modifie et qu'on modifie ensuite le prix, je
   * veux qu'il s'entoure en rouge pour qu'on fasse bien attention qu'il y a eu
   * un changement. » Depuis le retour #666, un texte retouché suit le prix
   * tant que l'agent n'a pas retapé le montant HAI : le rouge ne vient plus
   * que dans ce cas-là — une phrase qui annonce encore l'ancien montant.
   */
  const [haiDuTexte, setHaiDuTexte] = useMem<number | null>("haiDuTexte", null);
  const ecrireAnalyse = (t: string) => {
    /* La base de la retouche : le texte à champs de l'agent, sinon le texte
       servi s'il est encore intact, sinon (estimation reprise) le texte seul. */
    const base = gabaritAgent
      ?? (analyseGardee.trim() === analyseServie.trim() ? gabaritServi : texteSeul(analyseGardee));
    setGabaritAgent(retoucher(base, valeursTexte, t));
    setAnalyse(t);
    setHaiDuTexte(hai);
  };
  const reprendreTexte = () => { setGabaritAgent(null); setAnalyse(analyseServie); setHaiDuTexte(null); };
  const texteRetouche = analyse.trim() !== analyseServie.trim();
  const haiSuit = !!gabaritAgent && aLeChamp(gabaritAgent, "hai");
  const textePerime = haiDuTexte !== null && haiDuTexte !== hai && texteRetouche && !haiSuit;
  const [titre, setTitre] = useMem("titre", `Estimation ${S(im.adresse_ville)}`.trim());

  /* Ce qui a servi à fabriquer le PDF, en une empreinte.
   *
   * On laisse corriger une donnée après la génération (retour #147) : c'est
   * plus sain que de refaire une estimation pour une faute de frappe. Mais le
   * PDF, lui, ne se corrige pas tout seul — et c'est LUI qui part chez le
   * propriétaire. Comparer l'empreinte du moment à celle du dossier fabriqué
   * dit en une ligne si les deux sont encore d'accord. */
  const empreinte = JSON.stringify([
    titre, gareName, gareTime, comName, comTime, chTf, chAutres, tvxBati, tvxLots,
    rLoyer, rPrix, rRenta, refs, haiStr, honosPct, scores, cibles, analyse,
  ]);
  const [empreintePdf, setEmpreintePdf] = useMem<string | null>(
    "empreintePdf",
    /* Une reprise n'a pas été saisie ici : son dossier est d'origine, il ne
       peut pas être périmé par rapport à un écran qu'on n'a pas rempli. */
    reprise ? "reprise" : null,
  );
  const perime = !!estId && empreintePdf !== null && empreintePdf !== "reprise"
    && empreintePdf !== empreinte;

  /* --- Complétude --- */
  const okAdresse = !!(S(im.adresse_rue) && S(im.adresse_ville));
  const okPoi = !!(gareName && gareTime && comName && comTime);
  const okCharges = chTf !== "";
  const okLocatif = agg.tot > 0 && agg.carrez > 0;
  const okSecteur = rLoyer > 0 && rPrix > 0 && rRenta > 0;
  const okPrixAnalyse = hai > 0 && analyse.trim().length > 0 && fondamentauxOk;
  /* Sur une reprise, les trois premières étapes sont derrière nous : elles
     s'affichent faites, pas en alerte sur des données de fiche qui ont pu
     bouger depuis (retour #98). */
  const etatEtape: ("ok" | "warn" | "lock")[] = reprise
    ? ["ok", "ok", "ok", "ok", "ok"]
    : [
        okAdresse && okPoi && okCharges && okLocatif ? "ok" : "warn",
        okSecteur ? "ok" : "warn",
        okPrixAnalyse ? "ok" : "warn",
        estId ? "ok" : step >= 3 ? "warn" : "lock",
        estId ? "ok" : "lock",
      ];

  /**
   * Ce qui manque au dossier, ligne par ligne (retour #395).
   *
   * MAV : « on devrait pas me laisser faire d'estimation s'il manque des
   * éléments pour le faire. S'il me manque la photo on devrait me le dire à
   * l'étape juste avant générer l'estimation et me proposer de déposer une
   * photo. Pareil s'il manque la moindre information nécessaire qui ferait un
   * blanc dans le dossier d'estimation. »
   *
   * La liste suit les six pages du dossier (components/dossier-estimation.tsx) :
   * chaque ligne dit ce qui manque, où le blanc se verrait, et porte l'action
   * qui le comble. Bloquant = le dossier aurait un trou ; non bloquant = il
   * sort, mais avec un « n.c. » ou un zéro qu'il vaut mieux avoir vu venir.
   */
  const photoCouverture = b.photos.find((p) => p.type === "Principale" && p.url)
    ?? b.photos.find((p) => !!p.url && !HORS_COUVERTURE.has(p.type ?? ""));
  /* Une douzaine de tests : ça se recalcule à chaque rendu sans mémo. */
  const manquesDossier = ((): ManqueDossier[] => {
    const out: ManqueDossier[] = [];
    if (!photoCouverture) {
      out.push({
        cle: "photo", libelle: "La photo principale de l'immeuble", ou: "couverture",
        bloquant: true, action: { photo: true },
      });
    }
    if (!okAdresse) {
      out.push({
        cle: "adresse", libelle: "L'adresse de l'immeuble (rue et ville)", ou: "couverture",
        bloquant: true, action: { section: "emplacement", label: "Ouvrir Emplacement" },
      });
    }
    if (agg.tot === 0) {
      out.push({
        cle: "lots", libelle: "L'état locatif est vide", ou: "page 2, loyers actuels",
        bloquant: true, action: { section: "locatif", label: "Ouvrir l'état locatif" },
      });
    } else {
      /* MAV, 25/09 : « Carrez et loyers c'est important, sauf pour les lots
         qui n'ont pas de Carrez. Pour ceux qui n'ont pas de loyer il faut
         indiquer zéro, ou loué avec, mais pas laisser vide. » Donc, lot par
         lot : une surface manquante bloque sur un lot principal (les annexes
         — caves, parkings, boxes — n'ont pas de Carrez) ; un loyer VIDE
         bloque, sauf lot rattaché à un autre ; un zéro est un lot libre. */
      const SANS_CARREZ = new Set(["Annexe", "Annexes", "Parking", "Cave", "Garage", "Box", "Boxes"]);
      const num0 = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
      const nomLot = (l: Record<string, unknown>) => `lot ${String(l.numero ?? "?")}`;
      const sansSurface = b.lots.filter((l) => !SANS_CARREZ.has(String(l.Destination ?? "")) && !(num0(l.surface_carrez) ?? 0));
      if (sansSurface.length) {
        out.push({
          cle: "surface",
          libelle: `Surface Carrez manquante sur ${sansSurface.length} lot${sansSurface.length > 1 ? "s" : ""} (${sansSurface.slice(0, 4).map(nomLot).join(", ")}${sansSurface.length > 4 ? "…" : ""})`,
          ou: "couverture et page 4 — pas de méthode au m²",
          bloquant: true, action: { section: "locatif", label: "Ouvrir l'état locatif" },
        });
      }
      /* Retour #485 : un lot LIBRE (bail « Vide ») ou dont le bail n'est pas
         communiqué n'a pas de loyer, et il n'y a rien à saisir : il compte
         pour zéro, comme dans l'état locatif. Seul un lot qui se dit loué
         sans dire combien bloque encore. */
      const LIBRE = new Set(["Vide", "n.c."]);
      const sansLoyer = b.lots.filter((l) => num0(l.loyer) === undefined
        && String(l.Type_bail ?? "") !== RATTACHE && !LIBRE.has(String(l.Type_bail ?? "")));
      if (sansLoyer.length) {
        out.push({
          cle: "loyers",
          libelle: `Loyer non renseigné sur ${sansLoyer.length} lot${sansLoyer.length > 1 ? "s" : ""} (${sansLoyer.slice(0, 4).map(nomLot).join(", ")}${sansLoyer.length > 4 ? "…" : ""}) — le lot se dit loué : indiquer son loyer, ou passer son bail en « Vide » s'il est libre`,
          ou: "couverture et page 2 — les revenus seraient faux",
          bloquant: true, action: { section: "locatif", label: "Ouvrir l'état locatif" },
        });
      }
    }
    if (!(gareName && gareTime)) {
      out.push({
        cle: "gare", libelle: "Les transports les plus proches (nom et temps)", ou: "page 2, qualité de l'emplacement",
        bloquant: true, action: { etape: 0, label: "Aller à Immeuble" },
      });
    }
    if (!(comName && comTime)) {
      out.push({
        cle: "com", libelle: "Les commerces les plus proches (nom et temps)", ou: "page 2, qualité de l'emplacement",
        bloquant: true, action: { etape: 0, label: "Aller à Immeuble" },
      });
    }
    if (!okCharges) {
      out.push({
        cle: "charges", libelle: "La taxe foncière", ou: "page 5, rendement net",
        /* Retour #540 : elle se saisit dans les Charges de l'état locatif,
           pas à l'étape Immeuble. */
        bloquant: true, action: { section: "locatif", onglet: "charges", label: "Ouvrir les charges" },
      });
    }
    if (!okSecteur) {
      out.push({
        cle: "secteur", libelle: "Les loyers et prix du secteur", ou: "page 4, analyse du secteur",
        bloquant: true, action: { etape: 1, label: "Aller à Secteur" },
      });
    }
    if (!fondamentauxOk) {
      out.push({
        cle: "fondamentaux", libelle: "Les trois notes des fondamentaux", ou: "pages 2 et 5, les étoiles",
        bloquant: true, action: { etape: 2, label: "Aller à Prix et analyse" },
      });
    }
    if (cibles.length === 0) {
      out.push({
        cle: "cibles", libelle: "La cible d'acheteurs", ou: "page 3",
        bloquant: true, action: { etape: 2, label: "Aller à Prix et analyse" },
      });
    }
    if (hai <= 0) {
      out.push({
        cle: "prix", libelle: "Le prix estimé", ou: "page 5",
        bloquant: true, action: { etape: 2, label: "Aller à Prix et analyse" },
      });
    }
    if (!analyse.trim()) {
      out.push({
        cle: "analyse", libelle: "Le texte de l'analyse", ou: "page 5, notre analyse",
        bloquant: true, action: { etape: 2, label: "Aller à Prix et analyse" },
      });
    }
    if (!titre.trim()) {
      out.push({ cle: "titre", libelle: "Le titre de l'estimation", ou: "juste au-dessus", bloquant: true });
    }
    if (!b.agentNom) {
      out.push({
        cle: "agent", libelle: "Aucun agent rattaché au bien", ou: "couverture — « votre contact dédié » dira France Immeuble",
        bloquant: false,
      });
    }
    return out;
  })();
  const manquesBloquants = manquesDossier.filter((m) => m.bloquant);

  /* Le dépôt de la photo principale, sans quitter l'assistant (#395) : même
     action que l'écran Photos, qui promeut la photo et rafraîchit la fiche —
     la ligne disparaît d'elle-même une fois la photo arrivée. */
  const inputPhoto = useRef<HTMLInputElement>(null);
  const [photoKo, setPhotoKo] = useState<string | null>(null);
  const [photoEnvoi, setPhotoEnvoi] = useState(false);
  /* #517 : la photo choisie s'affiche tout de suite, pendant qu'elle part. */
  const [apercu, setApercu] = useState<string | null>(null);
  const deposerPhoto = (f: File | undefined) => {
    if (!f) return;
    setPhotoKo(null);
    setPhotoEnvoi(true);
    const local = URL.createObjectURL(f);
    setApercu(local);
    start(async () => {
      try {
        const fd = new FormData();
        // #517 : réduite dans le navigateur, elle monte en une fraction du temps.
        fd.set("file", await reduireImage(f));
        const r = await uploadPhoto(immeubleId, "Principale", null, fd);
        if (!r.ok) setPhotoKo(r.message);
      } catch (e) {
        setPhotoKo(e instanceof Error ? e.message : String(e));
      } finally {
        setPhotoEnvoi(false);
        setApercu(null);
        URL.revokeObjectURL(local);
        if (inputPhoto.current) inputPhoto.current.value = "";
      }
    });
  };

  /* Le dossier d'estimation est déjà en pièce jointe : le proposer une
     seconde fois dans la liste des documents n'aurait pas de sens. */
  const autresDocs = b.documents.filter(
    (d) => String(d.name ?? "") !== "Dossier d'estimation" || String(d.ESTIMATION ?? "") !== estId,
  );
  /* Vente au détail, lot B (MAV, 19/12) : « deux PDF dans le même e-mail ». La
     dernière estimation de découpe (et sa grille) se joignent d'un clic. */
  const derniereDecoupe = (quoi: "estimation" | "grille") => b.documents
    .filter((d) => d.decoupe === quoi)
    .sort((x, y) => String(y["Created Date"] ?? "").localeCompare(String(x["Created Date"] ?? "")))[0];
  const docDecoupe = derniereDecoupe("estimation");
  const docGrille = derniereDecoupe("grille");

  const envoyer = () =>
    start(async () => {
      setEnvoiKo(null);
      try {
        const fd = new FormData();
        for (const f of pjFichiers) fd.append("f", f);
        await envoyerEstimation({
          immeubleId, estimationId: estId!,
          to: destinataires.join(", "),
          objet,
          message: corps,
          cc: cc.join(", ") || undefined,
          cci: cci.join(", ") || undefined,
          sansDossier: !dossierJoint,
          documents: pjDocs,
          fichiers: pjFichiers.length ? fd : undefined,
        });
        setEnvoye(new Date().toISOString());
      } catch (err) {
        setEnvoiKo(err instanceof Error ? err.message : "erreur inconnue");
      }
    });

  const generer = () =>
    start(async () => {
      setError(null);
      try {
        const payload: EstimationPayload = {
          titre,
          adresse: {
            rue: S(im.adresse_rue) || undefined,
            numero_rue: S(im.adresse_numero_rue) || undefined,
            ville: S(im.adresse_ville) || undefined,
            zipcode: S(im.adresse_zipcode) || undefined,
            departement: S(im.adresse_departement ?? im.adresse_dpt) || undefined,
          },
          imm: {
            nb_lots_tot: agg.tot, nb_lots_hab: agg.hab, nb_lots_com: agg.com, nb_lots_bur: agg.bur,
            carrez_tot: agg.carrez, carrez_occ: agg.carrezOcc, occupation: agg.occupation,
            loyer_hc_tot: agg.loyersAn, loyer_hc_max_tot: agg.loyersMaxAn,
            destinations: agg.destinations,
            parDest: agg.parDest.map((d) => ({
              dest: d.dest, lots: d.lots, surface: d.surface, surfaceOcc: d.surfaceOcc,
              loyer: d.loyer, loyerMax: d.max,
            })),
          },
          emp: {
            gare_name: gareName || undefined, gare_time: parse(gareTime),
            com_name: comName || undefined, com_time: parse(comTime),
          },
          charges: { tf_non_recup: parse(chTf), autres_non_recup: parse(chAutres) },
          travaux: { bati: parse(tvxBati), lots: parse(tvxLots) },
          ref: {
            loyer: rLoyer || undefined, prix: rPrix || undefined, renta: rRenta || undefined,
            parDest: agg.parDest.map((d) => {
              const r = refs[d.dest] ?? { l: "", p: "", r: "" };
              return { dest: d.dest, loyer: loyerStocke(parse(r.l), d.dest), prix: parse(r.p), renta: parse(r.r) };
            }),
          },
          prix: { hai, honos_pct: pct },
          scores: { emp: String(scores.emp), lot: String(scores.lot), bati: String(scores.bati) },
          cibles,
          analyse: analyse || undefined,
          /* La couverture : la principale, jamais la façade Google (#395). */
          photo: photoCouverture?.url,
        };
        /* Regénérer, c'est refaire CETTE estimation, pas en ajouter une
           deuxième à l'historique. L'ancienne n'a jamais été envoyée — elle
           part avec son PDF orphelin (retour #147). */
        if (estId && !envoye) await supprimerEstimation(immeubleId, estId).catch(() => {});
        const id = await createEstimation(immeubleId, String(im.AGENT ?? ""), payload);
        setEstId(id);
        onEtat?.("enregistree", id);
        setEmpreintePdf(empreinte);
        setStep(4);
        // Le dossier 6 pages part ensuite dans le coffre : c'est la pièce
        // jointe du mail. S'il échoue, l'estimation reste valable et la page
        // imprimable prend le relais.
        const f = await genererPdfEstimation(immeubleId, id);
        if (f.ok) setPdf({ url: f.url, ko: f.ko });
        else setPdfKo(f.message);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Erreur inconnue");
      }
    });

  /**
   * Marque l'estimation envoyée (ou interne) — et le DIT.
   *
   * MAV : « quand je clique sur marquée comme envoyée rien ne se passe, ça
   * n'écrit pas que c'est envoyé ». On revenait bien à la fiche, mais sans un
   * mot, et si l'écriture échouait le clic restait muet. Maintenant l'écran
   * confirme, puis rend la main.
   */
  const marquer = (statut: "3 - Envoyée" | "4 - Interne") =>
    start(async () => {
      if (!estId) return;
      setMarqueKo(null);
      try {
        await setEstimationStatut(immeubleId, estId, statut);
        setMarque(statut === "3 - Envoyée"
          ? "Estimation marquée comme envoyée."
          : "Estimation classée en interne.");
        /* #613 : finie, elle n'est plus « en cours » nulle part. */
        setTimeout(() => { onEtat?.("close"); router.push(`/bien/${immeubleId}`); }, 1100);
      } catch (e) {
        setMarqueKo(e instanceof Error ? e.message : "erreur inconnue");
      }
    });

  /* #160 — les points d'intérêt saisis dans l'estimation appartiennent à
     l'immeuble : on les enregistre sur la fiche en quittant l'étape, pour ne
     pas avoir à les ressaisir dans Emplacement. */
  const redescendrePoi = () => {
    if (!poiModifie) return;
    void updateEmplacement(immeubleId, {
      emp_gare_name: gareName || undefined,
      emp_gare_time: parse(gareTime),
      emp_gare_moyen: gareMoyen || undefined,
      emp_com_name: comName || undefined,
      emp_com_time: parse(comTime),
      emp_com_moyen: comMoyen || undefined,
      // `null` efface vraiment : la chaîne vide, elle, serait écartée du patch
      // et la fiche garderait l'ancien point sous le nouveau nom.
      emp_gare_geo: gareGeo || null,
      emp_com_geo: comGeo || null,
    });
  };

  const allerA = (i: number) => {
    if (step === 0) redescendrePoi();
    setStep(i);
  };

  const Nav = ({ suivantLabel }: { suivantLabel?: string }) => (
    <div className="est-nav">
      {step > 0 && step < 4 && (
        <button className="est-prec" type="button" onClick={() => allerA(step - 1)}>
          <Fleche arriere /> Précédent
        </button>
      )}
      <span className="sp" style={{ flex: 1 }} />
      {step < 3 && (
        <button className="est-suiv" type="button" onClick={() => allerA(step + 1)}>
          {suivantLabel ?? "Suivant"} <Fleche />
        </button>
      )}
    </div>
  );

  const mailObjetAuto = `Estimation de votre immeuble à ${S(im.adresse_ville)}`;
  /* Sur une reprise, le mail annonce les chiffres de l'estimation d'origine.
     Ceux de la fiche ont pu bouger depuis — un lot reloué, des travaux
     ressaisis — et le dossier joint, lui, n'a pas changé. */
  const haiMail = reprise?.hai ?? hai;
  const nvMail = reprise?.nv ?? nv;
  const baseMail = reprise?.hai ?? haiTravaux;
  const mailCorps = [
    /* Retour #488 : sans civilité sur la fiche, « Bonjour, » — jamais un
       « Monsieur » deviné. */
    `Bonjour${b.proprietaire && ["Madame", "Monsieur"].includes(S(b.proprietaire["Civilité"]))
      ? ` ${S(b.proprietaire["Civilité"])} ${S(b.proprietaire.nom).toUpperCase()}` : ""},`,
    "",
    `Comme convenu, vous trouverez ci-joint l'estimation de votre immeuble sis ${[S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" ")} à ${S(im.adresse_ville)}.`,
    "",
    /* Retour #280 : « pour le prix entre parenthèses, mets bien net vendeur
       pour que le vendeur comprenne » — sans le mot, deux montants côte à côte
       n'expliquent rien. Et « nous sommes partis sur » devient « nous avons
       prévisionné », qui dit un chiffrage plutôt qu'un choix arbitraire. */
    `Nous avons estimé l'immeuble à ${euros(haiMail)} HAI (${euros(nvMail)} net vendeur) soit ${agg.carrez > 0 ? group(baseMail / agg.carrez) : "—"} €/m² et ${baseMail > 0 ? fr1((agg.loyersMaxAn / baseMail) * 100) : "—"} % de rendement brut après travaux et relocation.${travauxTot > 0 ? ` Pour les travaux, nous avons prévisionné un montant de ${euros(travauxTot)}.` : ""}`,
    "",
    "Ce prix correspond-il à vos attentes ? Seriez-vous disponible demain pour en discuter ?",
    "",
    "Vous en souhaitant bonne réception, je reste à votre disposition pour tout complément.",
    "",
  ].join("\n");

  /* L'objet et le message sont modifiables directement — pas de crayon à
     chercher, le texte proposé est simplement là et se corrige (retour #145).
     Sur une estimation déjà partie, c'est le message RÉELLEMENT envoyé qu'on
     reprend, pas une régénération qui dirait autre chose. */
  const objet = objetSaisi ?? reprise?.objet ?? mailObjetAuto;
  /* Retour #280 — la signature porte le prénom et le nom de l'agent, puis son
     téléphone, pas ses initiales : « MAV — France Immeuble » ne dit rien à un
     propriétaire, et ne lui donne aucun moyen de rappeler. */
  const signature = signatureMail({ nom: b.agentNom, tel: b.agentTel }).join("\n");
  const corps = corpsSaisi ?? reprise?.corps ?? `${mailCorps}\n${signature}`;

  return (
    <div className="est">
      {/* Plus de croix de fermeture ici (retour #99) : cet écran n'est pas une
          fenêtre posée sur la fiche, c'est une section de la fiche. On en sort
          en cliquant une autre entrée du rail, comme partout ailleurs. */}
      <div className="est-head">
        <span className="est-titre">
          {reprise
            ? `Envoyer — ${reprise.titre || "estimation"}${reprise.creeLe ? ` du ${dmyfr(reprise.creeLe)}` : ""}`
            : estId ? "Estimation" : "Nouvelle estimation"}
        </span>
        {reprise ? (
          <span className="est-sous">
            Estimation déjà faite : rien n&apos;est recalculé, le dossier joint est celui d&apos;origine.
          </span>
        ) : (
          /* La saisie est mémorisée pour l'onglet : ce bouton est le seul moyen
             de repartir d'une page blanche (#96). */
          <button
            type="button" className="est-reset"
            title="Vider la saisie et repartir de zéro"
            onClick={async () => {
              if (!(await confirmer("Effacer la saisie en cours et recommencer l'estimation ?", { danger: true, oui: "Recommencer" }))) return;
              oublier(NS);
              window.location.reload();
            }}
          >Recommencer</button>
        )}
        {onFermer && (
          <button
            type="button" className="est-fermer"
            title="Refermer l'estimation — la saisie est gardée, rouvrir la retrouve"
            onClick={() => { redescendrePoi(); onFermer(); }}
          >Fermer</button>
        )}
      </div>

      {/* #160 — la barre était une fraction du total : à l'étape 1 sur 5 elle
          faisait 20 % de la largeur, ce qui la faisait déborder sous « Secteur »
          alors qu'on est sur « Immeuble ». Elle est maintenant découpée en un
          segment par étape, chacun à la largeur de son propre onglet : elle ne
          peut plus dire autre chose que ce que dit le menu. */}
      <div className="est-steps">
        {STEPS.map((s, i) => (
          <button
            key={s} type="button"
            className={`est-step ${etatEtape[i]}${i === step ? " on" : ""}`}
            /* On peut revenir sur les trois premières étapes même après avoir
               généré : corriger une donnée vaut mieux que refaire une
               estimation (retour #147). L'envoi, lui, se bloque tant que le
               PDF n'a pas suivi. */
            onClick={() => { if (i < 3 || (i === 3 && !envoye) || estId) allerA(i); }}
          >
            <span className="ic">
              {etatEtape[i] === "ok" ? "✓" : etatEtape[i] === "warn" ? "⚠" : "🔒"}
            </span>
            {s}
          </button>
        ))}
        {STEPS.map((s, i) => (
          <i key={`p-${s}`} className={`est-prog-seg${i <= step ? " on" : ""}`}
            style={{ gridColumn: i + 1, gridRow: 2 }} />
        ))}
      </div>

      <div className="est-body">
        {step === 0 && (
          <>
            <div className="est-h">Données de l&apos;immeuble</div>
            <button type="button" className={`est-perso${perso ? " on" : ""}`} onClick={() => setPerso(!perso)}>
              <span className="sw" /> Personnaliser les informations
            </button>

            <div className="est-sect">Adresse</div>
            <div className="est-l">
              <Champ label="Adresse de l'immeuble"
                valeur={`${[S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" ")}, ${S(im.adresse_zipcode)} ${S(im.adresse_ville)}, France`} />
              <Etat ok={okAdresse} />
            </div>

            {/* #160 — quand la ligne est vide, il faut aller chercher le nom
                et la durée quelque part : l'itinéraire à pied depuis l'adresse
                du bien les donne tous les deux d'un coup. Le lien reste après
                coup, pour vérifier. Ce qu'on saisit ici redescend sur la fiche
                (voir `poiModifie`). */}
            {/* Retour #186 : « on peut toujours pas modifier directement depuis
                l'estimation les points d'intérêt ». Ils l'étaient, mais derrière
                l'interrupteur « Personnaliser » — donc en pratique, non. Ces
                quatre cases sortent du verrou : elles ne sont pas des valeurs
                calculées qu'on risquerait d'écraser, ce sont des observations
                qu'on écrit là où on les fait. Ce qu'on y tape redescend sur la
                fiche en quittant l'étape. */}
            <div className="est-sect">Points d&apos;intérêt</div>
            <div className="est-l">
              <Itineraire depuis={adressePoi} vers={gareName || "gare"} ville={villePoi}
                geo={gareGeo} moyen={gareMoyen} titre={`Itinéraire ${gareMoyen} vers les transports`} />
              <Champ label="Nom des transports" valeur={gareName} editable onChange={majGareName} />
              <Champ label="Temps" valeur={gareTime ? `${gareTime} min` : ""} editable
                onChange={(v) => setGareTime(v.replace(/[^\d]/g, ""))} largeur={110} />
              <ChampMoyen valeur={gareMoyen} onChange={setGareMoyen} />
              <Etat ok={!!(gareName && gareTime)} />
            </div>
            <div className="est-l">
              <Itineraire depuis={adressePoi} vers={comName || "supermarché"} ville={villePoi}
                geo={comGeo} moyen={comMoyen} titre={`Itinéraire ${comMoyen} vers les commerces`} />
              <Champ label="Nom des commerces" valeur={comName} editable onChange={majComName} />
              <Champ label="Temps" valeur={comTime ? `${comTime} min` : ""} editable
                onChange={(v) => setComTime(v.replace(/[^\d]/g, ""))} largeur={110} />
              <ChampMoyen valeur={comMoyen} onChange={setComMoyen} />
              <Etat ok={!!(comName && comTime)} />
            </div>
            <p className="est-aide">
              Les points d&apos;intérêt se saisissent ici sans passer par
              « Personnaliser » : ce que vous écrivez est enregistré sur l&apos;onglet
              Emplacement de la fiche en quittant l&apos;étape.
            </p>

            <div className="est-sect">Charges</div>
            <div className="est-l">
              <Champ label="Taxe foncière" valeur={chTf ? `${group(Number(chTf))} €/an` : "0 €/an"}
                editable={perso} onChange={(v) => setChTf(v.replace(/[^\d]/g, ""))} />
              <Champ label="Autres charges" valeur={chAutres ? `${group(Number(chAutres))} €/an` : "0 €/an"}
                editable={perso} onChange={(v) => setChAutres(v.replace(/[^\d]/g, ""))} />
              <Champ label="Charges totales" valeur={`${group(chargesTot)} €/an`} />
              <Etat ok={okCharges} />
            </div>

            <div className="est-sect">Travaux</div>
            <div className="est-l">
              <Champ label="Travaux sur le bâti" valeur={tvxBati ? `${group(Number(tvxBati))} €` : "0 €"}
                editable={perso} onChange={(v) => setTvxBati(v.replace(/[^\d]/g, ""))} />
              <Champ label="Travaux sur les lots" valeur={tvxLots ? `${group(Number(tvxLots))} €` : "0 €"}
                editable={perso} onChange={(v) => setTvxLots(v.replace(/[^\d]/g, ""))} />
              <Champ label="Travaux totaux" valeur={`${group(travauxTot)} €`} />
              <Ok />
            </div>

            <div className="est-sect">Etat locatif</div>
            {/* #163 — ce qui a bougé depuis la dernière estimation ressort en
                rouge, avec la valeur d'alors au survol. Rien de rouge = rien
                n'a changé. */}
            {precedente && Object.keys(ecartsLocatif).length > 0 && (
              <div className="est-bouge">
                {Object.keys(ecartsLocatif).length} valeur
                {Object.keys(ecartsLocatif).length > 1 ? "s ont changé" : " a changé"} depuis
                l&apos;estimation du {dmyfr(precedente["Created Date"])} — en rouge ci-dessous,
                la valeur d&apos;alors au survol.
              </div>
            )}
            {agg.parDest.length === 0 && <div className="fempty">Aucun lot saisi : complétez l&apos;état locatif.</div>}
            {agg.parDest.map((d) => {
              const bouge = (champ: string) => ecartsLocatif[`${d.dest}.${champ}`];
              return (
                <div className="est-l" key={d.dest}>
                  <span className="est-pic"><svg viewBox="0 0 24 24">{IC_DEST[d.dest] ?? IC_DEST.Annexe}</svg></span>
                  <Champ label="Lots" valeur={String(d.lots)} largeur={72} ecart={bouge("lots")} />
                  <Champ label="Occupés" valeur={`${d.occ} lot${d.occ > 1 ? "s" : ""}`} largeur={130} />
                  <Champ label="Surface" valeur={`${Math.round(d.surface)} m²`} largeur={130} ecart={bouge("surface")} />
                  <Champ label="Loyer" valeur={`${group(d.loyer)} €/an`} ecart={bouge("loyer")} />
                  <Champ label="Potentiel" valeur={`${group(d.max)} €/an`} ecart={bouge("loyerMax")} />
                  <Etat ok={d.surface > 0} />
                </div>
              );
            })}
            <Nav />
          </>
        )}

        {step === 1 && (
          <>
            <div className="est-h">
              Données du secteur
              <span className="est-liens">
                {([
                  ["Seloger", `https://www.seloger.com/prix-de-l-immo/vente/${S(im.adresse_zipcode)}.htm`],
                  ["Notaires", `https://www.google.com/search?q=${encodeURIComponent(`site:immobilier.notaires.fr prix ${S(im.adresse_ville)} ${S(im.adresse_zipcode)}`)}`],
                  ["Notaires Paris", "https://www.paris.notaires.fr/fr/immobilier-a-paris/prix-de-limmobilier"],
                  ["LocalCommercial", `https://www.google.com/search?q=${encodeURIComponent(`site:localcommercial.net ${S(im.adresse_ville)} ${S(im.adresse_zipcode)}`)}`],
                ] as const).map(([l, href]) => (
                  <a key={l} href={href} target="_blank" rel="noreferrer">↗ {l}</a>
                ))}
              </span>
            </div>
            <button type="button" className={`est-perso${perso ? " on" : ""}`} onClick={() => setPerso(!perso)}>
              <span className="sw" /> Personnaliser les informations
            </button>

            <div className="est-glob">
              <div><span>Loyer global</span><b>{rLoyer ? `${fr1(rLoyer)} €/m²/mois` : "—"}</b></div>
              <div><span>Prix global</span><b>{rPrix ? `${group(rPrix)} €/m²` : "—"}</b></div>
              <div><span>Rendement global</span><b>{rRenta ? `${fr1(rRenta)} %` : "—"}</b></div>
            </div>

            <div className="est-sect">Loyers et prix du secteur</div>
            {agg.parDest.length === 0 && <div className="fempty">Aucun lot saisi : le secteur ne peut pas être ventilé.</div>}
            {agg.parDest.map((d) => {
              const r = refs[d.dest] ?? { l: "", p: "", r: "" };
              return (
                <div className="est-l" key={d.dest}>
                  {/* #161 — le picto ouvre la modale du secteur, celle de la
                      fiche : mêmes repères, mêmes liens, même enregistrement.
                      Une valeur saisie ici est saisie pour l'immeuble. */}
                  <EditSecteurBtn
                    b={b} dest={d.dest} poids={poidsSecteur} commune={commune}
                    declencheur={(ouvrir) => (
                      <button type="button" className="est-pic est-pic-btn" onClick={ouvrir}
                        title={`Renseigner les valeurs du secteur — ${d.dest.toLowerCase()}`}>
                        <svg viewBox="0 0 24 24">{IC_DEST[d.dest] ?? IC_DEST.Annexe}</svg>
                      </button>
                    )}
                  />
                  <Champ label="Loyer de référence" valeur={r.l ? `${r.l.replace(".", ",")} ${uniteSecteur(d.dest).loyerUnite}` : ""} editable={perso}
                    onChange={(v) => majRef(d.dest, "l", v)} />
                  <Champ label="Prix de référence" valeur={r.p ? `${group(Number(r.p))} ${uniteSecteur(d.dest).prixUnite}` : ""} editable={perso}
                    onChange={(v) => majRef(d.dest, "p", v)} />
                  <Champ label="Rendement de référence" valeur={r.r ? `${r.r.replace(".", ",")} %` : ""} editable={perso}
                    onChange={(v) => majRef(d.dest, "r", v)} />
                  <Etat ok={!!(r.l && r.p)} />
                </div>
              );
            })}
            <Nav />
          </>
        )}

        {step === 2 && (
          <>
            {/* Retour #283 — « je veux que les fondamentaux et les cibles
                soient avant la détermination du prix, de telle façon que le
                prix soit juste au-dessus du texte ». C'est l'ordre du
                raisonnement : on juge l'immeuble, on dit à qui on le vend,
                ALORS on pose un prix — et le texte qui le justifie tombe
                immédiatement sous le chiffre qu'il justifie. Avant, le prix
                était en haut et l'avis en bas, séparés par deux écrans de
                comparatifs : on relisait la phrase sans avoir le montant sous
                les yeux. */}
            <div className="est-h">Fondamentaux</div>
            <div className="est-sect">Fondamentaux</div>
            <div className="est-fonds">
              {FONDAMENTAUX.map((f) => (
                <div className={`est-fond${(scores[f.cle] ?? 0) > 0 ? "" : " requis"}`} key={f.cle}>
                  <div className="h">
                    {f.label}
                    <span className="et">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button key={n} type="button" className={n <= (scores[f.cle] ?? 0) ? "on" : ""}
                          title={f.libelles[n - 1]}
                          /* Forme fonctionnelle : `{ ...scores }` fige l'objet
                             du rendu courant, si bien que noter les trois
                             fondamentaux coup sur coup ne gardait que le
                             dernier — les deux premiers repartaient de la même
                             photo. Constaté au navigateur. */
                          onClick={() => setScores((s2) => ({ ...s2, [f.cle]: n }))}>★</button>
                      ))}
                    </span>
                  </div>
                  <div className="s">{(scores[f.cle] ?? 0) > 0 ? f.libelles[scores[f.cle] - 1] : "à noter"}</div>
                </div>
              ))}
              <Etat ok={fondamentauxOk} />
            </div>

            <div className="est-sect">Cibles</div>
            <div className="est-cibles">
              <div className="g">
                {CIBLES_EST.map((c) => (
                  <button key={c.valeur} type="button"
                    className={`est-cible${cibles.includes(c.valeur) ? " on" : ""}`}
                    onClick={() => setCibles(cibles.includes(c.valeur) ? cibles.filter((x) => x !== c.valeur) : [...cibles, c.valeur])}>
                    <svg viewBox="0 0 24 24">{c.picto}</svg>
                    {c.label}
                    <i />
                  </button>
                ))}
              </div>
              <Etat ok={cibles.length > 0} />
            </div>

            <div className="est-sect">Loyers pratiqués par rapport au secteur</div>
            <div className="est-loyers">
              <div><span>Loyers actuels</span><b className={ecart(lm2Act, rLoyer) >= 0 ? "v" : "r"}>{ecart(lm2Act, rLoyer) >= 0 ? "+" : ""}{ecart(lm2Act, rLoyer)} %</b></div>
              <div><span>Loyers potentiels</span><b className={ecart(lm2Max, rLoyer) >= 0 ? "v" : "r"}>{ecart(lm2Max, rLoyer) >= 0 ? "+" : ""}{ecart(lm2Max, rLoyer)} %</b></div>
              <span className="est-tiret">—</span>
            </div>

            <div className="est-h" style={{ marginTop: 20 }}>Prix</div>
            <div className="est-sect">Selon le secteur</div>
            <div className="est-meths">
              {/* Retour #394 — « de gauche à droite : prix au m² actuel et
                  rendement actuel, prix au m² potentiel et rendement
                  potentiel ». L'ordre suit la lecture : d'abord ce que
                  l'immeuble vaut tel qu'il est, puis ce qu'il vaudra travaux
                  faits et lots reloués. « Max » ne disait pas de quoi il
                  s'agissait ; « potentiel » est le mot des tableaux d'à côté. */}
              {([
                ["Prix au m² actuel", rPrix ? `${group(rPrix)} €/m²` : "—", pM2],
                ["Rendement actuel", rRenta ? `${fr1(rRenta)} %` : "—", pRendement],
                ["Prix au m² potentiel", rPrix ? `${group(rPrix)} €/m²` : "—", pM2Max],
                ["Rendement potentiel", rRenta ? `${fr1(rRenta)} %` : "—", pRendementMax],
              ] as const).map(([label, src, val]) => {
                const estMini = nbCandidates > 0 && val === mini;
                const estMaxi = nbCandidates > 0 && val === maxi;
                return (
                  <button key={label} type="button" className="est-meth"
                    title={`Caler le prix sur ${label}`}
                    onClick={() => val > 0 && setHaiStr(String(Math.round(val / 1000) * 1000))}>
                    <span className="t">{label}</span>
                    <span className="s">{src}</span>
                    <span className={`v${estMini ? " bas" : estMaxi ? " haut" : ""}`}>{euros(val) ?? "—"}</span>
                  </button>
                );
              })}
            </div>

            <div className="est-auto">
              <span>Prix automatique</span>
              <b>{euros(pAuto) ?? "—"}</b>
              <em>Moyenne</em>
            </div>

            <div className="est-sect">Prix estimé</div>
            <div className="est-l">
              <Champ label="Net Vendeur" valeur={`${group(nv)} €`} />
              <span className="est-op">+</span>
              {/* Les honoraires ne se saisissent pas : ils découlent du taux et
                  du prix HAI — d'où le cadenas vert du BO. */}
              <label className="est-ch honos">
                <span>Honoraires</span>
                <svg className="cad" viewBox="0 0 24 24" aria-hidden>
                  <path d="M6 10h12v10H6z" />
                  <path d="M9 10V7a3 3 0 0 1 6 0v3" fill="none" stroke="currentColor" strokeWidth="2" />
                </svg>
                <input readOnly value={`${group(honos)} €`} />
                <input className="pct" value={`${honosPct} %`} aria-label="Taux d'honoraires"
                  onChange={(e) => setHonosPct(e.target.value.replace(/[^\d.,]/g, ""))} />
              </label>
              <span className="est-op">=</span>
              <label className="est-ch edit hai">
                <span>Prix HAI</span>
                <input value={`${group(hai)} €`}
                  onChange={(e) => setHaiStr(e.target.value.replace(/[^\d]/g, ""))} />
                <button type="button" className="est-reset" title="Revenir au prix automatique"
                  onClick={() => setHaiStr(String(pAuto))}>↺</button>
              </label>
            </div>

            {/* Le curseur et le tableau vivent dans components/prix-marche.tsx
                depuis les retours #324/#326 : la recherche d'acquéreurs les
                affiche aussi, et deux copies auraient fini par annoncer deux
                rendements différents pour le même immeuble. */}
            {ventil.auMinimum && (
              <p className="est-min">
                Honoraires au minimum du barème : <b>{group(ventil.honos)} € TTC</b>, soit{" "}
                {String(ventil.taux).replace(".", ",")} % du net vendeur.
              </p>
            )}
            <CurseurPrix bornes={bornes} pRendementMax={pRendementMax} pM2={pM2}
              hai={hai} honosPct={pct} onHai={(v) => setHaiStr(String(v))} />

            <TableauActuelPotentiel agg={agg} refs={{ loyer: rLoyer, prix: rPrix, renta: rRenta }}
              hai={hai} travaux={travauxTot} chargesTot={chargesTot} />

            <div className="est-sect">Analyse</div>
            <div className="est-l" style={{ alignItems: "flex-start" }}>
              <label className={`est-ch txt edit${textePerime ? " perime" : ""}`} style={{ flex: 1 }}>
                <span>Analyse</span>
                {/* Pas de `maxLength` : couper la phrase de quelqu'un au
                    900ᵉ caractère est la pire façon de le prévenir. On compte,
                    on avertit, et c'est le PDF relu qui tranche (retour #146). */}
                <textarea rows={8} value={analyse} onChange={(e) => ecrireAnalyse(e.target.value)}
                  placeholder="Analyse du bien, références comparables, justification du prix…" />
              </label>
              <Etat ok={analyse.trim().length > 0} />
            </div>
            {textePerime && (
              <div className="est-perime">
                Le prix a changé depuis que vous avez écrit ce texte — il annonce
                encore {euros(haiDuTexte ?? 0)}. Relisez-le, ou reprenez la rédaction automatique.
              </div>
            )}
            {/* MAV, 10/12 (#666) : l'information reste en bas tant que le texte
                est retouché, avec ce qui suit encore le prix. */}
            {texteRetouche && (
              <div className="est-retouche">
                <span>
                  Texte retouché à la main.{" "}
                  {gabaritAgent && gabaritAgent.some((m) => typeof m !== "string")
                    ? "Les montants que vous n'avez pas retapés suivent le prix."
                    : "Ses montants ne suivent plus le prix."}
                </span>
                <button type="button" className="est-reprendre" onClick={reprendreTexte}>
                  Reprendre le texte rédigé automatiquement
                </button>
              </div>
            )}
            <div className={`est-cpt${analyse.length > 900 ? " trop" : ""}`}>
              {analyse.length} / 900 caractères
              {analyse.length > 900 && " — au-delà, le texte risque de déborder de la page. Vérifiez le PDF avant d'envoyer."}
            </div>

            <div className="est-nav">
              <button className="est-prec" type="button" onClick={() => setStep(1)}>
                <Fleche arriere /> Précédent
              </button>
              <span className="sp" style={{ flex: 1 }} />
              <button className="est-suiv" type="button" onClick={() => setStep(3)}>
                Suivant <Fleche />
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div className="est-h">Génération</div>
            <div className="est-l">
              <Champ label="Titre de l'estimation" valeur={titre} editable onChange={setTitre} largeur={380} />
            </div>
            <div className="est-l">
              <Champ label="Agent à afficher" valeur={b.agentInitials} largeur={200} />
            </div>

            {/* Retour #395 — la vérification AVANT de générer : chaque manque
                est nommé, situé dans le dossier, et porte de quoi le combler.
                Le bouton reste fermé tant qu'un manque bloquant subsiste. */}
            <div className="est-sect">Ce qui manque au dossier</div>
            {manquesDossier.length === 0 ? (
              <div className="est-manq-ok">✓ Rien ne manque : le dossier sortira sans blanc.</div>
            ) : (
              <ul className="est-manqs">
                {manquesDossier.map((m) => {
                  const a = m.action;
                  return (
                    <li key={m.cle} className={`est-manq${m.bloquant ? " bloq" : ""}`}>
                      <span className="est-manq-ic">{m.bloquant ? "!" : "i"}</span>
                      <span className="est-manq-t">
                        <b>{m.libelle}</b>
                        <i>{m.bloquant ? "Manque bloquant" : "À vérifier"} · {m.ou}</i>
                      </span>
                      {a && "photo" in a && (
                        <span className="est-manq-act">
                          {apercu && <img className="est-manq-apercu" src={apercu} alt="" />}
                          <button type="button" className="fadd" disabled={photoEnvoi}
                            onClick={() => inputPhoto.current?.click()}>
                            {photoEnvoi ? "Envoi…" : "Déposer une photo"}
                          </button>
                          {onAller && (
                            <button type="button" className="est-manq-lien" onClick={() => onAller("photos")}>
                              ou ouvrir Photos
                            </button>
                          )}
                        </span>
                      )}
                      {a && "etape" in a && (
                        <button type="button" className="fadd" onClick={() => allerA(a.etape)}>{a.label}</button>
                      )}
                      {a && "section" in a && onAller && (
                        <button type="button" className="fadd" onClick={() => onAller(a.section, a.onglet)}>{a.label}</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <input ref={inputPhoto} type="file" accept="image/*,.heic,.heif" hidden
              onChange={(e) => deposerPhoto(e.target.files?.[0])} />
            {photoKo && <div className="warnbox" style={{ color: "var(--red)", borderColor: "var(--red)" }}>{photoKo}</div>}

            <div className="warnbox">
              {estId
                ? "Le dossier PDF a déjà été fabriqué. Si vous avez corrigé quelque chose depuis, regénérez-le : c'est le PDF qui part au propriétaire, pas l'écran."
                : "Une fois le dossier généré, vous pourrez encore corriger les informations — mais il faudra le regénérer avant d'envoyer."}
            </div>
            {error && <div className="warnbox" style={{ color: "var(--red)", borderColor: "var(--red)" }}>{error}</div>}
            <div className="est-nav">
              <button className="est-prec" type="button" onClick={() => setStep(2)}>↺ Précédent</button>
              <span className="sp" style={{ flex: 1 }} />
              <button className="est-suiv" type="button" disabled={pending || manquesBloquants.length > 0}
                title={manquesBloquants.length > 0
                  ? `${manquesBloquants.length} manque${manquesBloquants.length > 1 ? "s bloquants" : " bloquant"} : le dossier aurait des blancs`
                  : undefined}
                onClick={generer}>
                {estId ? "↻ Regénérer le dossier PDF" : "+ Générer l'estimation PDF"}
              </button>
            </div>
          </>
        )}

        {step === 4 && estId && (
          <>
            {/* Une estimation déjà partie le dit d'entrée : la date, l'heure,
                le destinataire, et le message tel qu'il est parti (retours
                #144 et #145). */}
            {envoye ? (
              <div className="est-parti">
                <div className="est-parti-h">
                  <b>✈ E-mail envoyé le {dmyfr(envoye)} à {heure(envoye)}</b>
                  {reprise?.envoyeeA && <span>à {reprise.envoyeeA}</span>}
                  <span style={{ flex: 1 }} />
                  <button type="button" className="fadd" onClick={() => setVoirMessage(!voirMessage)}>
                    {voirMessage ? "Masquer le message" : "Voir le message envoyé"}
                  </button>
                </div>
                {voirMessage && (
                  <div className="est-parti-msg">
                    <b>{reprise?.objet ?? objet}</b>
                    <pre>{reprise?.corps ?? corps}</pre>
                  </div>
                )}
                <span className="est-parti-n">
                  Vous pouvez la renvoyer autant de fois qu&apos;il le faut — au propriétaire, à son
                  conseil, à un indivisaire. Le texte ci-dessous se modifie avant chaque envoi.
                </span>
              </div>
            ) : (
              <div className="est-envoi-h">
                <span className="tag att">✈ <b>Prêt à envoyer</b></span>
              </div>
            )}
            <div className="est-ml">
              <span className="lbl">De</span>
              <div className="est-ch plat">
                <b className="est-badge">{b.agentInitials}</b> {S(im.AGENT_nom) || "France Immeuble"}
              </div>
            </div>
            <div className="est-ml">
              <span className="lbl">À</span>
              <div className="est-ch plat">
                {/* Modifiable : le propriétaire est le point de départ, pas une
                    fatalité — gestionnaire, conseil, indivisaire qui centralise
                    (retour #132). */}
                <AdressesInput valeurs={destinataires} onChange={setDest}
                  placeholder={b.proprietaire ? "Ajouter ou remplacer le destinataire" : "Adresse du destinataire"} />
              </div>
            </div>
            {b.proprietaire && (
              <div className="est-ml">
                <span className="lbl" />
                <div className="est-ch plat est-dest-nb">
                  Propriétaire de la fiche : {S(b.proprietaire["prénom"])}{" "}
                  <b>{S(b.proprietaire.nom).toUpperCase()}</b>
                  {S(b.proprietaire.email) && <i>{S(b.proprietaire.email)}</i>}
                  {S(b.proprietaire.email) && !destinataires.includes(S(b.proprietaire.email)) && (
                    <button type="button" className="fadd"
                      onClick={() => setDest([...destinataires, S(b.proprietaire!.email)])}>
                      Le remettre en destinataire
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="est-ml">
              <span className="lbl">Cc</span>
              <div className="est-ch plat">
                <AdressesInput valeurs={cc} onChange={setCc}
                  placeholder="Ajouter une adresse en copie" />
              </div>
            </div>
            <div className="est-ml">
              <span className="lbl">Cci</span>
              <div className="est-ch plat">
                <AdressesInput valeurs={cci} onChange={setCci}
                  placeholder="Copie cachée — le destinataire ne la voit pas" />
              </div>
            </div>
            <div className="est-ml">
              <span className="lbl">PJ</span>
              <div className="est-ch plat est-pjplus">
                {pdf && dossierJoint && (
                  <span className="est-pjf pdf">
                    <a href={pdf.url} target="_blank" rel="noreferrer" title="Ouvrir le PDF">
                      <svg viewBox="0 0 24 24" aria-hidden>
                        <path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7z" />
                        <path d="M14 3v4h4" />
                      </svg>
                      Estimation.pdf
                    </a>
                    <i>{pdf.ko} ko</i>
                    <button type="button" title="Retirer du message" aria-label="Retirer du message"
                      onClick={() => setDossierJoint(false)}>✕</button>
                  </span>
                )}
                {pdf && !dossierJoint && (
                  <button type="button" className="fadd" onClick={() => setDossierJoint(true)}>
                    ↩ Remettre le dossier d&apos;estimation
                  </button>
                )}
                {!pdf && (
                  <span>{pdfKo ? "PDF non fabriqué — dossier à imprimer" : "génération en cours…"}</span>
                )}
                <Link className="fadd" href={`/bien/${immeubleId}/estimation/${estId}/imprimer`} target="_blank">
                  Voir le dossier
                </Link>
              </div>
            </div>
            {docDecoupe && (
              <div className="est-ml">
                <span className="lbl" />
                <div className="est-ch plat est-pjplus">
                  {[{ d: docDecoupe, lib: "l'estimation de découpe" }, ...(docGrille ? [{ d: docGrille, lib: "la grille de prix" }] : [])].map(({ d, lib }) => {
                    const id = String(d._id);
                    const pris = pjDocs.includes(id);
                    return (
                      <label key={id} className={`fadd${pris ? " on" : ""}`} title={`${String(d.file_name ?? "")} — fabriquée le ${dmyfr(String(d["Created Date"] ?? ""))}`}>
                        <input type="checkbox" checked={pris}
                          onChange={(e) => setPjDocs((v) => e.target.checked ? [...v, id] : v.filter((x) => x !== id))} />
                        {" "}Joindre {lib} du {dmyfr(String(d["Created Date"] ?? ""))}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            {/* Joindre en plus : les documents déjà rangés dans le coffre du
                bien, et des fichiers pris sur le poste. */}
            <div className="est-ml">
              <span className="lbl" />
              <div className="est-ch plat est-pjplus">
                {autresDocs.length > 0 && (
                  <details>
                    <summary>+ Joindre un document du bien ({autresDocs.length})</summary>
                    {/* Retour #188 : « ferré à gauche avec les cases de
                        sélection alignées, et si le titre tient sur une ligne
                        c'est mieux que sur deux ». Un nom qui passait à la
                        ligne décalait sa case vers le milieu de la rangée et
                        cassait la colonne. Le nom tient donc sur une ligne,
                        coupé au besoin — il reste entier au survol. */}
                    <div className="est-pjlist">
                      {autresDocs.map((d) => {
                        const id = String(d._id);
                        const nom = S(d.name) || S(d.file_name) || "Document";
                        return (
                          <label key={id} title={nom}>
                            <input type="checkbox" checked={pjDocs.includes(id)}
                              onChange={(e) => setPjDocs((v) =>
                                e.target.checked ? [...v, id] : v.filter((x) => x !== id))} />
                            <span>{nom}</span>
                          </label>
                        );
                      })}
                    </div>
                  </details>
                )}
                <label className="fadd">
                  + Ajouter un fichier
                  <input type="file" multiple hidden
                    onChange={(e) => setPjFichiers((v) => [...v, ...Array.from(e.target.files ?? [])])} />
                </label>
                {pjFichiers.map((f, i) => (
                  <span className="est-pjf" key={`${f.name}-${i}`}>
                    {f.name}
                    <button type="button" title="Retirer" aria-label="Retirer"
                      onClick={() => setPjFichiers((v) => v.filter((_, j) => j !== i))}>✕</button>
                  </span>
                ))}
              </div>
            </div>
            {pdfKo && (
              <div className="warnbox">
                Le PDF n&apos;a pas pu être fabriqué ({pdfKo}). Le dossier reste consultable et
                imprimable : ouvrez-le puis « Enregistrer en PDF ».
              </div>
            )}
            <div className="est-l">
              <Champ label="Objet" valeur={objet} editable onChange={setObjetSaisi} />
              <Copier valeur={objet} titre="Copier l'objet" petit>Copier</Copier>
            </div>
            {/* Retour #488 : fond blanc et texte foncé — un fond grisé disait
                « non modifiable » à un texte qui l'est. */}
            <label className="est-ch txt edit">
              <span>Message</span>
              {/* Modifiable directement : le texte proposé n'est qu'un point
                  de départ, et sur un renvoi c'est le message d'origine qui
                  revient (retour #145). */}
              <textarea rows={14} value={corps} onChange={(e) => setCorpsSaisi(e.target.value)} />
            </label>
            <div className="est-l">
              <Copier valeur={corps} titre="Copier le message" petit>Copier le message</Copier>
              {/* Lot 4 (MAV 22/10) : plus d'espace vendeur dans le BO. On invite
                  le propriétaire à créer son compte sur le site, avec la même
                  adresse : il y retrouve cette estimation dès qu'elle est
                  envoyée, puis le suivi de sa vente. Un bouton, pas un ajout
                  automatique : l'agent voit le paragraphe et le réécrit s'il veut. */}
              <button type="button" className="fadd" disabled={corps.includes(COMPTE_SITE_URL)}
                onClick={() => setCorpsSaisi(
                  `${corps}\n\nVous retrouverez cette estimation dans votre compte France Immeuble, où vous pourrez aussi suivre la vente de votre immeuble. Pour le créer, utilisez l'adresse e-mail à laquelle vous recevez ce message :\n${COMPTE_SITE_URL}`,
                )}>
                {corps.includes(COMPTE_SITE_URL) ? "Invitation au compte jointe ✓" : "+ Inviter à créer son compte"}
              </button>
            </div>
            <div className="est-note">
              {envoiActif
                ? "L'app envoie depuis la boîte France Immeuble, avec l'agent en « Répondre à » : la réponse du propriétaire arrive directement dans sa boîte."
                : "L'envoi reste manuel : l'app prépare, l'agent envoie depuis sa boîte."}
            </div>
            {perime && (
              <div className="warnbox" style={{ borderColor: "var(--red)", color: "var(--red)" }}>
                Attention : vous avez modifié des informations depuis la fabrication du dossier.
                Le PDF qui partirait est l&apos;ancien. Retournez à l&apos;étape <b>PDF</b> et
                regénérez-le avant d&apos;envoyer.
              </div>
            )}
            {envoiKo && <div className="warnbox">Envoi impossible : {envoiKo}</div>}
            {marqueKo && <div className="warnbox">Impossible d&apos;enregistrer le statut : {marqueKo}</div>}
            {marque && <div className="est-fait">✓ {marque}</div>}
            {envoye && (
              <div className="est-fait">
                ✓ Envoyée le {dmyfr(envoye)} à {destinataires.join(", ") || "—"}.
                Le bouton reste actif : on peut la renvoyer, en changeant le destinataire ou en
                ajoutant quelqu&apos;un en copie.
              </div>
            )}
            <div className="est-nav">
              {/* Retour #187 : l'ordre suit la main. À gauche ce qu'on fait
                  quand on N'envoie PAS — classer en interne, ou noter qu'on a
                  envoyé autrement. À droite, seul, l'envoi lui-même. Et
                  « Marquer envoyée » n'a plus la couleur de l'envoi : consigner
                  un envoi déjà fait n'est pas envoyer. */}
              <button className="est-prec" type="button" disabled={pending || !!marque}
                onClick={() => marquer("4 - Interne")}>
                Estimation interne
              </button>
              <button className="est-marque" type="button"
                disabled={pending || !!marque || (!!envoye && !marque)}
                title={envoye ? `Déjà envoyée le ${dmyfr(envoye)} à ${heure(envoye)}` : undefined}
                onClick={() => marquer("3 - Envoyée")}>
                {marque ? "✓ Enregistré" : envoye ? `✓ Envoyée le ${dmyfr(envoye)}` : "Marquer envoyée"}
              </button>
              <span className="sp" style={{ flex: 1 }} />
              {destinataires.length > 0 && (
                envoiActif ? (
                  /* Renvoyer reste possible : une estimation se renvoie souvent
                     — au conseil, au deuxième indivisaire (retour #132). */
                  <button className="est-suiv" type="button"
                    disabled={pending || !pdf || perime}
                    title={perime
                      ? "Des informations ont changé : regénérez le dossier PDF avant d'envoyer"
                      : pdf ? undefined : "Le dossier PDF doit être fabriqué avant l'envoi"}
                    onClick={envoyer}>
                    {envoye ? "✈ Renvoyer" : "✈ Envoyer au propriétaire"}
                  </button>
                ) : (
                  <a className="est-suiv" style={{ textDecoration: "none" }}
                    href={`mailto:${destinataires.join(",")}?subject=${encodeURIComponent(objet)}&body=${encodeURIComponent(corps)}`}>
                    ✈ Préparer l&apos;e-mail
                  </a>
                )
              )}
              <span className="sp" style={{ flex: 1 }} />
            </div>
          </>
        )}
      </div>

      <HistoriqueEstimations b={b} immeubleId={immeubleId} />
      {question}
    </div>
  );
}

/** Historique des estimations, bandeau sticky maigre au bas de la page : la
 *  dernière est toujours visible, « Voir plus » déplie les précédentes.
 *  Chaque estimation est figée à sa date — son PDF montre les chiffres sur
 *  lesquels elle s'est basée à l'époque. */
function HistoriqueEstimations({ b, immeubleId }: { b: BienData; immeubleId: string }) {
  const [plus, setPlus] = useState(false);
  const [detail, setDetail] = useState(false);
  const ests = [...b.estimations].sort((a, z) =>
    String(z["Created Date"] ?? "").localeCompare(String(a["Created Date"] ?? "")),
  );
  if (ests.length === 0) return null;

  const Ligne = ({ e, derniere }: { e: Record<string, unknown>; derniere?: boolean }) => (
    <div className={`hest-l${derniere ? " last" : ""}`}>
      {derniere && <b className="tag">Dernière estimation</b>}
      <span className="t">{S(e.titre) || "Estimation"}</span>
      <span className="d">figée au {dmyfr(e["Created Date"])}</span>
      <span className="p">{euros(num(e.prix_hai)) ?? "—"}</span>
      <Pastille ton={String(e.Statut ?? "").startsWith("3") ? "vert" : "gris"} plein>
        {S(e.Statut).replace(/^\d+ - /, "") || "?"}
      </Pastille>
      {derniere && (
        /* #159 — « qu'elle soit déroulable pour voir ce qu'il y avait dedans à
           l'époque » : les chiffres tels qu'ils ont été figés, sans rouvrir
           le PDF. Le panneau est plafonné à un tiers de l'écran. */
        <button type="button" className="hest-plus" onClick={() => setDetail(!detail)}>
          {detail ? "Masquer le détail" : "Détail"}
        </button>
      )}
      <Link className="fadd" href={`/bien/${immeubleId}/estimation/${S(e._id)}/imprimer`} target="_blank">PDF</Link>
    </div>
  );

  return (
    <div className="hest">
      <Ligne e={ests[0]} derniere />
      {detail && <DetailEstimation e={ests[0]} />}
      {ests.length > 1 && (
        <button type="button" className="hest-plus" onClick={() => setPlus(!plus)}>
          {plus ? "Réduire" : `Voir plus (${ests.length - 1})`}
        </button>
      )}
      {plus && ests.slice(1).map((e) => <Ligne key={S(e._id)} e={e} />)}
    </div>
  );
}

/** Ce que contenait une estimation, tel qu'il a été figé le jour de l'envoi. */
function DetailEstimation({ e }: { e: Record<string, unknown> }) {
  const carrez = num(e.imm_carrez_tot_tot) ?? 0;
  const loyers = num(e.imm_loyer_hc_tot) ?? 0;
  const hai = num(e.prix_hai) ?? 0;
  /* Toutes les estimations n'ont pas enregistré le net vendeur ; le taux
     d'honoraires, lui, y est toujours — il suffit à le retrouver. */
  const nv = num(e.prix_nv) ?? (hai > 0 ? ventilerHai(hai, num(e["honos_taux_%"])).nv : 0);
  const travaux = num(e.travaux_tot) ?? 0;
  const cases: [string, string][] = [
    ["Prix HAI", euros(hai) ?? "—"],
    ["Net vendeur", euros(nv) ?? "—"],
    ["Surface Carrez", carrez ? `${group(carrez)} m²` : "—"],
    ["Prix au m²", carrez > 0 && hai > 0 ? `${group(hai / carrez)} €/m²` : "—"],
    ["Loyers HC", loyers ? `${group(loyers)} €/an` : "—"],
    ["Rendement", hai > 0 && loyers > 0 ? `${fr1((loyers / hai) * 100)} %` : "—"],
    ["Travaux", travaux ? euros(travaux) ?? "—" : "—"],
    ["Loyer secteur", num(e.ref_loyer_all) ? `${fr1(num(e.ref_loyer_all)!)} €/m²/mois` : "—"],
    ["Prix secteur", num(e.ref_prix_all) ? `${group(num(e.ref_prix_all)!)} €/m²` : "—"],
    ["Rendement secteur", num(e.ref_renta_all) ? `${fr1(num(e.ref_renta_all)!)} %` : "—"],
  ];
  return (
    <div className="hest-det">
      <div className="hest-cases">
        {cases.map(([l, v]) => (
          <span key={l} className="hest-case"><span>{l}</span><b>{v}</b></span>
        ))}
      </div>
      {S(e.analyse) && <p className="hest-analyse">{S(e.analyse)}</p>}
    </div>
  );
}

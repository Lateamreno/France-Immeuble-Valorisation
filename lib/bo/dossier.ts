import { ventilerHai } from "@/lib/bareme";
import { rendementMethode } from "./dossier-limitant";
// Dossier d'estimation — les 6 pages envoyées au propriétaire.
//
// Tout se reconstruit depuis l'enregistrement d'estimation, jamais depuis la
// fiche : une estimation est figée à sa date, son PDF doit montrer les
// chiffres du jour où elle a été faite, même si l'immeuble a bougé depuis.
// Les calculs reprennent ceux du BO, vérifiés sur le dossier Drancy du
// 04/10/2024 (moyennes pondérées par les surfaces, parkings hors moyenne au
// m², facteur limitant = la méthode qui donne le prix le plus bas).

const num = (v: unknown) => (typeof v === "number" ? v : undefined);
const S = (v: unknown) => (v === undefined || v === null ? "" : String(v));

/** Suffixe des colonnes par destination, comme dans le BO. */
export const SFX: Record<string, string> = {
  Logement: "hab", Commerce: "com", Bureau: "bur",
  Parking: "park", Cave: "cave", Logistique: "autre", Annexe: "autre",
};

/** Les destinations vendues au lot (et non au m²) sortent des moyennes. */
const AU_LOT = new Set(["Parking", "Cave"]);

const PLURIEL: Record<string, string> = {
  Logement: "Logements", Commerce: "Commerces", Bureau: "Bureaux",
  Parking: "Parkings", Cave: "Caves", Logistique: "Entrepôts", Annexe: "Annexes",
};

/** Étoiles → état, dans les deux formes utilisées par le dossier.
 *  Retour #518 : cinq étoiles, c'est « rénové ou très bon état », pas « comme neuf ». */
export const ETATS = {
  bati: ["À rénover", "Gros travaux", "État d'usage", "Bon état", "Rénové ou très bon état"],
  batiPhrase: ["à rénover entièrement", "avec de gros travaux à prévoir", "en état d'usage", "en bon état", "rénové ou en très bon état"],
  lot: ["À rénover", "Gros travaux", "État d'usage", "Bon état", "Rénovés ou très bon état"],
  lotPhrase: ["à rénover entièrement", "avec des travaux à prévoir", "en état d'usage", "en bon état", "rénovés ou en très bon état"],
  emp: ["Emplacement difficile", "Emplacement moyen", "Correctement situé", "Bien situé", "Idéalement situé"],
  empPhrase: ["dans un emplacement difficile", "dans un emplacement moyen", "correctement situé", "bien situé", "idéalement situé"],
};

export type LigneDest = {
  dest: string;
  label: string;
  lots: number;
  surface: number;
  surfaceOcc: number;
  revenus: number;      // € HC/an
  loyerM2: number;      // €/m²/mois — €/lot/mois pour parkings et caves
  auLot: boolean;
  /** Loyer pratiqué au-dessus du secteur : imprimé en rouge dans le BO. */
  cher: boolean;
  refLoyer?: number;
  refPrix?: number;
  refRenta?: number;
};

export type Dossier = ReturnType<typeof construireDossier>;

export function construireDossier(
  e: Record<string, unknown>,
  agent: Record<string, unknown> | null,
) {
  const dests: string[] = Array.isArray(e.imm_Destinations)
    ? (e.imm_Destinations as unknown[]).map(String)
    : [];

  const carrez = num(e.imm_carrez_tot_tot) ?? 0;
  const loyers = num(e.imm_loyer_hc_tot) ?? 0;
  const loyersMax = num(e.imm_loyer_hc_max_tot) ?? 0;
  const charges = num(e.charges_tot_non_recup) ?? 0;
  const travauxBati = num(e.travaux_bati) ?? 0;
  const travauxLots = num(e.travaux_lots) ?? 0;
  const travaux = num(e.travaux_tot) ?? travauxBati + travauxLots;
  const hai = num(e.prix_hai) ?? 0;
  /* Le net vendeur enregistré par l'estimation ; sinon le barème, minimum
     compris (MAV, 03/11). */
  const nv = num(e.prix_nv) ?? num(e.out_prix_nv) ?? ventilerHai(hai, num(e["honos_taux_%"])).nv;
  const honosPct = nv > 0 ? Math.round(((hai - nv) / nv) * 10000) / 100 : 0;

  /* --- Une ligne par destination : état locatif ET références secteur --- */
  const lignes: LigneDest[] = dests.map((d) => {
    const s = SFX[d] ?? "autre";
    const lots = num(e[`imm_nb_lots_${s}`]) ?? 0;
    const surface = num(e[`imm_carrez_tot_${s}`]) ?? 0;
    const surfaceOcc = num(e[`imm_carrez_occ_${s}`]) ?? 0;
    const revenus = num(e[`imm_loyer_hc_${s}`]) ?? 0;
    const auLot = AU_LOT.has(d);
    const base = auLot ? lots : surface;
    return {
      dest: d,
      label: PLURIEL[d] ?? d,
      lots, surface, surfaceOcc, revenus, auLot,
      loyerM2: base > 0 ? revenus / 12 / base : 0,
      cher: false,
      refLoyer: num(e[`ref_loyer_${s}`]),
      refPrix: num(e[`ref_prix_${s}`]),
      refRenta: num(e[`ref_renta_${s}`]),
    };
  });
  for (const l of lignes) l.cher = !!(l.refLoyer && l.loyerM2 > l.refLoyer);

  /* #543 : l'occupation se lit en SURFACE, sur les lots principaux — ni
     parkings, ni caves, ni annexes. Le décompte par lots d'avant comptait
     une place de parking vide comme un appartement vide. Une estimation sans
     surface garde l'ancien chiffre. */
  const principales = lignes.filter((l, i) => !AU_LOT.has(l.dest) && l.dest !== "Annexe"
    && lignes.findIndex((x) => SFX[x.dest] === SFX[l.dest]) === i);
  const surfPrinc = principales.reduce((t, l) => t + l.surface, 0);
  const occPrinc = principales.reduce((t, l) => t + l.surfaceOcc, 0);
  const occupation = surfPrinc > 0 ? (occPrinc / surfPrinc) * 100 : num(e.imm_occupation) ?? 0;

  /* --- Moyennes du secteur, pondérées par les surfaces (hors lots secs) --- */
  const pond = (cle: "refLoyer" | "refPrix") => {
    let n = 0, d = 0;
    for (const l of lignes) {
      const v = l[cle];
      if (l.auLot || !v || l.surface <= 0) continue;
      n += v * l.surface; d += l.surface;
    }
    return d > 0 ? n / d : undefined;
  };
  const refLoyer = pond("refLoyer") ?? num(e.ref_loyer_all) ?? 0;
  const refPrix = pond("refPrix") ?? num(e.ref_prix_all) ?? 0;
  // Le rendement du secteur se déduit des deux autres, comme dans le BO.
  const refRenta = refLoyer > 0 && refPrix > 0
    ? (refLoyer * 12 * 100) / refPrix
    : num(e.ref_renta_all) ?? 0;

  /* --- Loyers pratiqués vs secteur : le verdict de la page 2 --- */
  /* Le loyer au m² se calcule sur la surface LOUÉE et sur les seuls lots qui
     portent une surface — même règle que `loyerM2Actuel` dans lib/bo/marche.ts.
     Deux divisions différentes pour la même grandeur, c'est ce qui affichait
     « +28 % » au résumé et « 36 % » dans l'analyse du même avis de valeur. */
  const surfaceM2 = lignes.filter((l) => !l.auLot).reduce((s, l) => s + l.surfaceOcc, 0);
  const revenusM2 = lignes.filter((l) => !l.auLot).reduce((s, l) => s + l.revenus, 0);
  const loyerM2Actuel = surfaceM2 > 0 ? revenusM2 / 12 / surfaceM2 : 0;
  /* Sans surface louée il n'y a pas de loyer au m², donc pas d'écart : les murs
     de l'hôtel Belfast, qui n'ont aucune surface communiquée, sortaient
     « Sous-évalués −100 % » — un zéro divisé, présenté au propriétaire comme
     un verdict. `null` dit « non mesurable », et la page le montre ainsi. */
  const ecartLoyers: number | null = refLoyer > 0 && surfaceM2 > 0
    ? Math.round((loyerM2Actuel / refLoyer - 1) * 100)
    : null;

  /* --- Facteur limitant : la méthode qui donne le prix le plus bas ---------
     Retour #278 : « c'est pas normal que le prix au m² HAI et le prix au m²
     après travaux soient les mêmes ». Ils l'étaient parce que la méthode « prix
     au m² » recopiait le prix du secteur dans les deux colonnes.

     MAV : « le prix au m² qu'il faut considérer en HAI sur la première ligne,
     c'est celui qui affiche le prix au m² APRÈS TRAVAUX qui correspond au prix
     au m² secteur ». Autrement dit, un acquéreur qui paie le prix du secteur
     l'atteint travaux compris : c'est l'APRÈS-travaux qui vaut la référence, et
     le prix de vente est donc ce que le marché supporte MOINS ce qu'il faudra
     dépenser. Sans cette soustraction, on demandait au vendeur le prix du
     secteur ET on laissait les travaux à l'acquéreur. */
  const parM2 = {
    m2: 0,
    m2Travaux: refPrix,
    prix: Math.max(0, Math.round((carrez * refPrix - travaux) / 1000) * 1000),
    renta: 0,
  };
  parM2.m2 = carrez > 0 ? parM2.prix / carrez : 0;
  /* Retour #486 : « dans la définition du facteur limitant tu t'es basé sur
     le loyer actuel et non le potentiel après travaux ». Même logique que la
     méthode au m² : l'acquéreur qui paie le rendement du secteur l'obtient
     une fois l'immeuble relouée et les travaux faits. Les loyers potentiels
     valorisent donc, et les travaux se retranchent. Sans loyer potentiel
     saisi, les loyers en place font foi. */
  const loyersValo = loyersMax > 0 ? loyersMax : loyers;
  /* MAV, 04/12 : « c'est chelou, le rendement est plus faible pour un prix
     plus faible ». La ligne « Prix au m² » divisait les loyers EN PLACE par le
     prix seul, quand la ligne « Rendement » vaut loyers POTENTIELS ÷ (prix +
     travaux) : deux règles dans un même tableau, un prix plus bas sortait un
     rendement plus bas. Une seule règle désormais, celle que la légende
     annonce. */
  parM2.renta = rendementMethode(loyersValo, parM2.prix, travaux);
  const parRenta = {
    prix: refRenta > 0 ? Math.max(0, Math.round((loyersValo / (refRenta / 100) - travaux) / 1000) * 1000) : 0,
    renta: refRenta,
    m2: 0,
    m2Travaux: 0,
  };
  parRenta.m2 = carrez > 0 ? parRenta.prix / carrez : 0;
  parRenta.m2Travaux = carrez > 0 ? (parRenta.prix + travaux) / carrez : 0;
  /* Sans surface, la méthode au m² n'existe pas : son prix vaut zéro et
     serait « le plus bas ». Seul le rendement peut alors limiter. */
  const limitant: "renta" | "m2" =
    carrez <= 0 || (parRenta.prix > 0 && parRenta.prix <= parM2.prix) ? "renta" : "m2";

  const sc = (v: unknown) => Math.min(5, Math.max(1, parseInt(S(v) || "3", 10) || 3));
  const scores = { emp: sc(e.Score_emp), bati: sc(e.Score_bati), lot: sc(e.Score_lot) };

  const cibles: string[] = Array.isArray(e.Cibles) ? (e.Cibles as unknown[]).map(String) : [];

  return {
    id: S(e._id),
    titre: S(e.titre) || "Estimation",
    date: S(e["Created Date"]).slice(0, 10).split("-").reverse().join("/"),
    /* La couverture est rognée de son liseré clair : voir `/api/photo`, où
       la mesure du fichier est expliquée (retour #168). */
    photo: photoUrl(S(e.photo), true),
    adresse: [
      [S(e["adresse_numéro_rue"]), S(e.adresse_rue)].filter(Boolean).join(" "),
      `${S(e.adresse_zipcode)} ${S(e.adresse_ville)}`.trim(),
    ].filter(Boolean).join(", "),
    ville: S(e.adresse_ville),

    agent: {
      nom: `${S(agent?.["prénom"])} ${S(agent?.nom)}`.trim() || "France Immeuble",
      email: S(agent?.email),
      tel: S(agent?.["portable (TXT)"]) || S(agent?.portable),
      photo: photoUrl(S(agent?.photo)),
      poste: S(agent?.Poste),
    },

    // Page 1
    carrez, loyers, loyersMax,
    occupation,

    // Page 2
    scores,
    etat: {
      emp: ETATS.emp[scores.emp - 1],
      bati: ETATS.bati[scores.bati - 1],
      lot: ETATS.lot[scores.lot - 1],
    },
    // Forme utilisable dans une phrase : « L'immeuble est bien situé, en bon
    // état… » — le libellé des vignettes ne s'y prête pas.
    phrase: {
      emp: ETATS.empPhrase[scores.emp - 1],
      bati: ETATS.batiPhrase[scores.bati - 1],
      lot: ETATS.lotPhrase[scores.lot - 1],
    },
    gare: { nom: S(e.emp_gare_name), min: num(e["emp_gare_durée"]) },
    com: { nom: S(e.emp_com_name), min: num(e["emp_com_durée"]) },
    travaux, travauxBati, travauxLots,
    lignes,
    total: {
      lots: lignes.reduce((s, l) => s + l.lots, 0),
      surface: lignes.reduce((s, l) => s + l.surface, 0),
      surfaceOcc: lignes.reduce((s, l) => s + l.surfaceOcc, 0),
      revenus: loyers,
      loyerM2: loyerM2Actuel,
    },
    ecartLoyers,

    // Page 3
    cibles,

    // Page 4
    ref: { loyer: refLoyer, prix: refPrix, renta: refRenta },
    methodes: { m2: parM2, renta: parRenta, limitant },

    // Page 5
    analyse: S(e.analyse),
    prix: {
      hai, nv, honosPct,
      m2: carrez > 0 ? hai / carrez : 0,
      renta: hai > 0 ? (loyers / hai) * 100 : 0,
    },
    /* Le bilan du prix retenu, dans la présentation du BO : ce que le bien
       rapporte aujourd'hui, et ce qu'il rapporterait travaux faits et lots
       reloués (retour #152). Les deux colonnes se valent quand il n'y a ni
       travaux ni potentiel de relocation — l'écran n'en montre alors qu'une. */
    bilan: colonnes(),
    charges,
  };

  function colonnes() {
    const AEM = 1.075; // acte en main : ~7,5 % de frais
    /* Retour MAV : « enlève la ligne loyer au m² sur l'actuel comme le
       potentiel, ça n'a pas d'intérêt pour l'acquéreur ». Ce qu'il achète, ce
       sont un prix au m² et un rendement ; le loyer au m² se lit déjà dans
       l'état locatif, page 2. */
    const col = (base: number, loyer: number) => ({
      prixM2: carrez > 0 ? base / carrez : 0,
      brut: base > 0 ? (loyer / base) * 100 : 0,
      net: base > 0 ? ((loyer - charges) / base) * 100 : 0,
      aem: base > 0 ? ((loyer - charges) / (base * AEM)) * 100 : 0,
    });
    const actuel = col(hai, loyers);
    const potentiel = col(hai + travaux, loyersMax);
    const identiques = travaux === 0 && Math.abs(loyersMax - loyers) < 1;
    return { actuel, potentiel, identiques };
  }
}

/** Les photos (immeuble comme agent) vivent chez Bubble ou sur S3, derrière
 *  un jeton que le navigateur n'a pas : elles passent par notre relais. */
export function photoUrl(u: string, rogner?: boolean) {
  if (!u) return undefined;
  const t = rogner ? "&trim=1" : "";
  if (u.startsWith("/api/")) return rogner && !u.includes("trim=") ? `${u}${t}` : u;
  if (u.startsWith("data:")) return u;
  /* Une photo déposée depuis le nouveau BO vit dans notre coffre et s'écrit
     « storage:… » : elle ne se lit pas avec `?u=` (même piège qu'au #154). */
  if (u.startsWith("storage:")) return `/api/photo?s=${encodeURIComponent(u.slice("storage:".length))}${t}`;
  return `/api/photo?u=${encodeURIComponent(u.startsWith("//") ? `https:${u}` : u)}${t}`;
}


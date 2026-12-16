/* Le dossier complet de vente — ce que le document a besoin de savoir.
 *
 * Retour #184 : « pour le dossier complet c'est une catastrophe, il n'y a rien
 * du tout. Je te mets le PDF de ce qu'on fait d'habitude, essaie de te caler à
 * 100 % dessus. Toutes les infos sont alimentées par le BO. »
 *
 * Le PDF de référence (Drancy, 5 rue Marcelin Berthelot, v3) fait huit pages :
 * couverture chiffrée, photos, emplacement, état technique, état locatif, état
 * financier, conditions de la vente, dos. Ce module rassemble tout ce qu'elles
 * affichent ; le composant ne fait que mettre en forme.
 *
 * DEUX SOURCES, ET C'EST VOULU. Le PRIX vient du dossier enregistré : il est
 * figé le jour de la génération, c'est lui qu'on a envoyé. Tout le reste vient
 * de la fiche, donc de l'état du bien aujourd'hui — un lot reloué depuis doit
 * apparaître. C'est la règle inverse de l'estimation, qui fige tout, et elle
 * est justifiée : une estimation est une photo, un dossier de vente est une
 * offre qu'on tient à jour.
 */

import { chargesDuDossier, estUneTaxe, nomCharge } from "@/lib/bo/dossier-charges";
import { pagesLot } from "@/lib/bo/dossier-lot";
import type { BienData } from "@/lib/bubble/server";
import { rendements } from "./rendements";
import { photoUrl } from "./dossier";
import { estFacadeRue } from "./facade";
import { descriptifRetenu } from "./descriptif";
import { selectionDossier } from "./photos-dossier";
import { etagesDepuisLots } from "./etages";
import { libelleBail, nomComposant, situationLot } from "@/lib/referentiels";
import { etatCourt } from "./etat-lot";
import { ventilerHai } from "@/lib/bareme";
import { prixSecteurPrincipal } from "./prix-secteur-principal";
import { pagesDePlans, titrePlan } from "./plans";
import { dossierCommerce, estLocalCommercial } from "./dossier-commerce";
import { blocCopro } from "./dossier-copro";

/** Lignes de tableau que le bloc « La copropriété » prend sur la page État financier. */
const PLACE_BLOC_COPRO = 3;
import { emplacementCommerceDe } from "./lot-copro";
import { releveDe } from "./quartier";
import { carteEmplacement, carteSansReleve, encartFrance, fondEmplacement, type CarteEmplacement } from "./carte-emplacement";
import { placer } from "./quartier";
import { mandatEnVigueur } from "@/lib/diffusion";

/* Retours #461 et #465 : les destinations PRINCIPALES font la nature du bien ;
   parkings, caves et annexes sont des accessoires — ils complètent la
   couverture quand il reste de la place, et se regroupent sur une seule ligne
   de revenus. */
const PRINCIPALES = ["Logement", "Commerce", "Bureau", "Logistique"];
const SECONDAIRES = ["Parking", "Cave", "Annexe"];

/** « caves / parkings », « parkings », « annexes » : le libellé de la ligne
 *  qui regroupe les accessoires. */
function libelleAnnexes(dests: string[]): string {
  const p = dests.includes("Parking"), c = dests.includes("Cave");
  if (p && c) return "caves / parkings";
  if (dests.length === 1) return PLURIEL[dests[0]]?.[1] ?? dests[0].toLowerCase();
  return "annexes";
}

/** Retour #464 : les lots d'un état locatif, par pages de 23 lignes — ce qui
 *  tient entre le bandeau et la note de bas de page, total compris. MAV
 *  (12/10) : « il faut que ça passe à 23 lignes par page, je pense qu'il y a
 *  la place » — les pages se remplissent, le reste va sur la dernière. */
export const LOTS_PAR_PAGE = 23;


const S = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const N = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Demande une photo du relais à la largeur où elle sera imprimée (#217). */
const taille = (u: string | undefined, largeur: number) =>
  !u || !u.startsWith("/api/photo") || u.includes("w=") ? u : `${u}&w=${largeur}`;

/** Ordre d'affichage des destinations dans les tableaux du dossier. */
const ORDRE_DEST = ["Logement", "Commerce", "Bureau", "Logistique", "Parking", "Cave", "Annexe"];

const PLURIEL: Record<string, [string, string]> = {
  Logement: ["logement", "logements"],
  Commerce: ["commerce", "commerces"],
  Bureau: ["bureau", "bureaux"],
  Logistique: ["entrepôt", "entrepôts"],
  Parking: ["parking", "parkings"],
  Cave: ["cave", "caves"],
  Annexe: ["annexe", "annexes"],
};

/** Les six points d'intérêt du BO, dans l'ordre de la page Emplacement. */
const POI = [
  { cle: "gare", label: "Trains" },
  { cle: "bus", label: "Bus" },
  { cle: "route", label: "Axes routiers" },
  { cle: "school", label: "Ecoles" },
  { cle: "com", label: "Commerces" },
  { cle: "autre", label: "Autres" },
] as const;

export type DossierVente = ReturnType<typeof construireDossierVente>;

const simple = (x: string) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
/** La nature du repère « gare » de l'onglet Emplacement : son nom, sinon le relevé du quartier, sinon Paris = métro. */
export function sorteDeGare(nom: string, points: { t: string; nom?: string }[], cp: string): "metro" | "train" | "tram" | undefined {
  if (!nom) return undefined;
  if (/\bM\s?\d|m[ée]tro/i.test(nom)) return "metro";
  if (/\bRER\b|\bgare\b|transilien|\bTER\b|sncf/i.test(nom)) return "train";
  if (/\btram|\bT\s?\d/i.test(nom)) return "tram";
  const n = simple(nom);
  const st = points.find((p) => (p.t === "metro" || p.t === "train" || p.t === "tram") && p.nom && (n.includes(simple(p.nom)) || simple(p.nom).includes(n)));
  if (st) return st.t as "metro" | "train" | "tram";
  return cp.startsWith("75") ? "metro" : "train";
}

export function construireDossierVente(
  b: BienData,
  d: Record<string, unknown>,
  agent: { nom: string; email?: string; tel?: string; photo?: string } | null,
) {
  const im = b.im;
  const lots = b.lots;
  const copro_bloc = estLocalCommercial(b) ? [] : blocCopro(im, lots);

  /* --- Le prix, figé dans le dossier --- */
  const hai = N(d.prix_hai) ?? N(im.prix_hai) ?? 0;
  /* Le net vendeur figé dans le dossier quand il y est ; sinon le barème,
     minimum compris (MAV, 03/11 : « respecte le barème tout le temps »). */
  const tauxSaisi = N(d["honos_taux_%"]) ?? (N(d["honos_taux_x,xx"]) !== undefined ? N(d["honos_taux_x,xx"])! * 100 : undefined) ?? N(im.prix_Charge_honos);
  const nvFige = N(d.prix_nv);
  /* Au prix de la fiche, le net vendeur DE LA FICHE : il a déjà été vérifié
     (barème, ou taux signé d'un mandat — 43 bd de Sébastopol, 6 %, MAV 10/11). */
  const nvFiche = N(im.prix_hai) === hai && (N(im.prix_nv) ?? 0) > 0 && N(im.prix_nv)! < hai ? N(im.prix_nv)! : undefined;
  const nv = hai > 0 ? (nvFige && nvFige < hai ? Math.round(nvFige) : nvFiche ?? ventilerHai(hai, tauxSaisi).nv) : 0;
  const honos = hai - nv;
  const taux = nv > 0 ? Math.round((honos / nv) * 10000) / 100 : 0;

  /* --- L'état locatif d'aujourd'hui --- */
  const surface = lots.reduce((s, l) => s + (N(l.surface_carrez) ?? 0), 0);
  const surfaceSol = lots.reduce((s, l) => s + (N(l.surface_sol) ?? 0), 0);
  /* Retour #465 : un lot « rattaché à un lot » (cave ou parking qui suit un
     appartement) est occupé, même sans loyer propre. */
  const estLoue = (l: Record<string, unknown>) =>
    (N(l.loyer) ?? 0) > 0 || situationLot(l.Type_bail) === "rattache";
  const loues = lots.filter(estLoue);
  const surfaceOcc = loues.reduce((s, l) => s + (N(l.surface_carrez) ?? 0), 0);
  const loyers = lots.reduce((s, l) => s + (N(l.loyer) ?? 0), 0) * 12;
  const loyersMax = lots.reduce((s, l) => s + (N(l.loyer_max) ?? N(l.loyer) ?? 0), 0) * 12;
  const travaux = N(im.fin_travaux) ?? 0;
  const travauxRepartis = repartirTravaux(b);

  /* Occupation « carrez » : c'est la surface qui compte, pas le nombre de
     lots — sept parkings vides ne valent pas sept logements vides. */
  const occupation = surface > 0
    ? Math.round((surfaceOcc / surface) * 100)
    : lots.length > 0 ? Math.round((loues.length / lots.length) * 100) : 0;

  /* --- Charges : récupérables et non récupérables, ligne par ligne --- */
  const charges = b.charges.map((c) => ({
    type: nomCharge(S(c.Type_charge), S(c.type_autre)),
    taxe: estUneTaxe(S(c.Type_charge)) || estUneTaxe(S(c.type_autre)),
    total: N(c.total_an),
    recup: N(c.recup_an),
    nonRecup: N(c.non_recup_an),
  }));
  const chargesTot = {
    total: charges.reduce((s, c) => s + (c.total ?? 0), 0),
    recup: charges.reduce((s, c) => s + (c.recup ?? 0), 0),
    nonRecup: charges.reduce((s, c) => s + (c.nonRecup ?? 0), 0),
  };

  /* --- Revenus par destination, avec leur taux d'occupation --- */
  const dests = ORDRE_DEST.filter((x) => lots.some((l) => S(l.Destination) === x));
  const principales = dests.filter((x) => PRINCIPALES.includes(x));
  const secondaires = dests.filter((x) => SECONDAIRES.includes(x));
  const ligneRevenus = (dest: string, label: string, ls: Record<string, unknown>[]) => {
    const oc = ls.filter(estLoue);
    const surf = ls.reduce((s, l) => s + (N(l.surface_carrez) ?? 0), 0);
    const surfOc = oc.reduce((s, l) => s + (N(l.surface_carrez) ?? 0), 0);
    return {
      dest,
      label,
      actuel: ls.reduce((s, l) => s + (N(l.loyer) ?? 0), 0) * 12,
      potentiel: ls.reduce((s, l) => s + (N(l.loyer_max) ?? N(l.loyer) ?? 0), 0) * 12,
      /* Sur les lots vendus au lot (parkings, caves), l'occupation se compte
         en lots : ils n'ont pas de surface Carrez. */
      occupation: surf > 0
        ? Math.round((surfOc / surf) * 100)
        : ls.length > 0 ? Math.round((oc.length / ls.length) * 100) : 0,
    };
  };
  /* Retour #465 : « on garde toujours les lots principaux séparés et on met
     une cinquième ligne annexes s'il y a parking et cave ». Cinq lignes au
     plus, la page ne déborde pas. */
  const revenus = [
    ...principales.map((dest) => ligneRevenus(dest, PLURIEL[dest]?.[1] ?? dest, lots.filter((l) => S(l.Destination) === dest))),
    ...(secondaires.length > 0
      ? [ligneRevenus(
          secondaires.length === 1 ? secondaires[0] : "Annexe",
          libelleAnnexes(secondaires),
          lots.filter((l) => secondaires.includes(S(l.Destination))),
        )]
      : []),
  ];

  const r = rendements(hai, {
    loyers, loyersMax, charges: chargesTot.nonRecup, travaux,
    surface, surfaceOccupee: surfaceOcc,
  });

  /* --- Frais de notaire : 7,5 % dans l'ancien, comme le BO --- */
  const notaire = Math.round(hai * 0.075);

  return {
    version: S(d.version),
    date: S(d.date ?? d["Created Date"]).slice(0, 10).split("-").reverse().join("/"),
    heure: S(d.date ?? d["Created Date"]).slice(11, 16).replace(":", "h"),

    agence: {
      nom: "Agence de Paris",
      tel: "01.72.87.52.22",
      email: "agence.paris@france-immeuble.fr",
      site: "www.france-immeuble.fr",
    },
    agent: {
      nom: agent?.nom || "France Immeuble",
      email: agent?.email,
      tel: agent?.tel,
      photo: photoUrl(S(agent?.photo)),
    },

    adresse: [
      [S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" "),
      `${S(im.adresse_zipcode)} ${S(im.adresse_ville)}`.trim(),
    ].filter(Boolean).join(", "),
    ville: S(im.adresse_ville),
    cp: S(im.adresse_zipcode),

    /* La photo principale ouvre le dossier ; les autres suivent dans l'ordre
       du BO, « de gauche à droite » (#184). Les captures de carte et de
       cadastre n'en sont pas (voir #179).

       La façade Street View non plus : elle sert de repère dans l'outil, mais
       Google interdit de la réutiliser comme photo d'un bien dans un document
       commercial. Un dossier sans couverture vaut mieux qu'un dossier envoyé
       au vendeur avec le filigrane Google dessus. */
    /* Retour #217 : chaque photo est demandée à la taille qu'elle occupe
       réellement sur la page, pas en 2200 px de côté. La couverture couvre
       194 mm, les planches 92 mm ; à 200 points par pouce, cela fait 1520 et
       730 pixels. Le PDF n'y recompresse rien, c'est donc ici que se joue son
       poids. */
    photoPrincipale: taille(
      b.photos.find((p) => p.type === "Principale")?.urlPleine
        ?? b.photos.find((p) => p.type === "Principale")?.url
        ?? (estFacadeRue(im.photo_main_compressed) ? "" : photoUrl(S(im.photo_main_compressed))),
      1520,
    ),
    /* Retour #322 — deux pages de huit, seize photos, et ce sont celles que
       l'agent a cochées sur l'écran Photos (à défaut, les seize premières).
       Le tri, le plafond et le choix des photos vivent dans un seul endroit :
       l'écran de sélection et l'impression ne peuvent plus dire deux choses
       différentes. */
    /* MAV, 11/12 : les plans de l'onglet Plans, leur titre au-dessus, un ou
       deux par page selon leur format. Pas de plan, pas de page. */
    plans: pagesDePlans((b.plans ?? [])
      .map((p) => ({
        src: taille(p.urlPleine ?? p.url, 1800),
        titre: titrePlan(p, b.lots.map((l) => ({ ...l, id: String(l._id) }))),
        largeur: p.largeur, hauteur: p.hauteur,
      }))
      .filter((x): x is { src: string; titre: string; largeur: number | undefined; hauteur: number | undefined } => !!x.src)),
    photos: selectionDossier(b.photos)
      .retenues
      .map((p) => ({ src: taille(p.urlPleine ?? p.url, 760), zoom: p.cadrage === "zoom" }))
      .filter((x): x is { src: string; zoom: boolean } => !!x.src),

    /* Page 1 — les chiffres de couverture */
    cibles: Array.isArray(im.Cibles) ? (im.Cibles as unknown[]).map(String) : [],
    /* Retour #244 : « normalement on ne peut pas en avoir plus que 4
       (commerces, habitation, bureaux, entrepôt), le reste c'est des annexes
       qui n'ont pas leur place ici. » Les caves, parkings et annexes se
       comptent dans l'état locatif, pas en couverture : c'est la nature du bien
       qu'on y annonce, pas son inventaire. */
    /* Retour #461 : « s'il n'y a que deux destinations principales, on pourra
       mettre aussi les deux secondaires, parking et caves ; s'il y en a trois
       et qu'il y a aussi des caves et des parkings, on met juste parking, de
       telle sorte qu'il n'y ait toujours que 4 types au maximum ». Les
       principales d'abord, les accessoires comblent les places restantes dans
       l'ordre parking, cave, annexe. */
    compo: [...principales.slice(0, 4), ...secondaires]
      .slice(0, 4)
      .map((dest) => {
        const n = lots.filter((l) => S(l.Destination) === dest).length;
        const [un, plusieurs] = PLURIEL[dest] ?? [dest.toLowerCase(), `${dest.toLowerCase()}s`];
        return { dest, texte: `${n} ${n > 1 ? plusieurs : un}` };
      }),
    surface, surfaceSol, surfaceOcc, occupation,
    prix: { hai, nv, honos, taux, notaire, travaux, m2: surface > 0 ? Math.round(hai / surface) : 0 },
    rendement: r,

    /* Page 3 — emplacement -------------------------------------------------
       Retour #221 : « je vois pas les 2 maps de Google Map qui devraient être
       affichées. Maintenant on va pas prendre des photos des maps si elles
       s'affichent correctement avec Google Map […] du coup pas besoin
       d'ajouter de photo, on reprend la capture que ça fait directement dans
       le dossier. »

       On dessinait la carte depuis une PHOTO capturée à l'avance et rangée
       dans le coffre — une étape de plus, qui échouait en silence dès qu'elle
       n'avait pas été faite, et laissait un cadre gris. Le dossier demande
       maintenant ses deux cartes au relais, comme l'écran Emplacement : la vue
       région et la vue de quartier, calculées depuis les coordonnées du bien.
       La clé Google reste côté serveur, le relais s'en charge.

       Retour #233 : « je veux juste les aperçus de Google Map. » La capture de
       repli disparaît complètement — une fiche sans coordonnées n'aura pas de
       carte, ce qui se voit et se corrige, plutôt qu'une image périmée qui ne
       se voit pas. */
    cartes: (() => {
      /* Sans clé Google, le relais répond 404 et les deux cadres resteraient
         vides : on garde alors la capture d'avant, qui existe peut-être. Cette
         fonction ne tourne que côté serveur — la clé n'atteint jamais la page,
         on ne fait que constater sa présence. */
      if (!process.env.GOOGLE_MAPS_SERVER_KEY && !process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY) return null;
      const g = b.adr?.geo as { lat?: number; lng?: number } | undefined;
      const lat = N(g?.lat), lon = N(g?.lng);
      if (lat === undefined || lon === undefined) return null;
      /* MAV, 16/12 (maquettes A1 et I2) : une seule carte, cadrée sur 300 m,
         fond Google épuré où le dossier pose ses points ; pour un immeuble,
         l'encart de la France. `region` porte l'encart, `quartier` la carte. */
      const q = releveDe(emplacementCommerceDe(im).quartier);
      const carte = q ? carteEmplacement(q, { local: estLocalCommercial(b) }) : carteSansReleve(lat, lon);
      return { region: encartFrance(lat, lon).fond, quartier: fondEmplacement(carte.cadre) };
    })() as { region: string; quartier: string } | null,
    /* La carte de la page Emplacement : points placés, légende, position du bien. */
    emplacement: (() => {
      const g = b.adr?.geo as { lat?: number; lng?: number } | undefined;
      const lat = N(g?.lat), lon = N(g?.lng);
      if (lat === undefined || lon === undefined) return undefined;
      const q = releveDe(emplacementCommerceDe(im).quartier);
      const carte: CarteEmplacement = q ? carteEmplacement(q, { local: estLocalCommercial(b) }) : carteSansReleve(lat, lon);
      const france = encartFrance(lat, lon);
      return { carte, france: placer(france.cadre, lat, lon) ?? { x: 50, y: 50 }, releve: !!q };
    })(),
    /* Posée par la page quand Google a refusé la carte (lib/bo/cartes.ts). */
    cartesErreur: undefined as string | undefined,
    poi: POI.map((p) => ({
      label: p.label,
      cle: p.cle,
      /* Métro, gare ou tramway : le picto de la carte (MAV, 16/12). */
      sorte: p.cle === "gare" ? sorteDeGare(S(im[`emp_${p.cle}_name`]), releveDe(emplacementCommerceDe(im).quartier)?.points ?? [], S(im.adresse_zipcode)) : undefined,
      nom: S(im[`emp_${p.cle}_name`]),
      minutes: N(im[`emp_${p.cle}_time`]),
      /* Les six lignes sont toujours là, même vides : le document de
         référence les affiche toutes, et une ligne absente se lit comme une
         information oubliée. */
      moyen: S(im[`emp_${p.cle}_moyen`]) || "à pied",
    })),
    ville_stats: {
      habitants: N(im.emp_population),
      revenus: N(im.emp_revenus),
      tension: S(im.emp_tension_locative),
      zoneTendue: typeof im.emp_zone_tendue === "boolean" ? im.emp_zone_tendue : undefined,
      /* #615 : le prix au m² de l'affectation principale, pas toujours des logements. */
      ...(() => {
        const p = prixSecteurPrincipal(lots, b.secteur);
        return { prix: p.valeur, prixLibelle: p.libelle, prixSource: p.source };
      })(),
    },

    /* Page 4 — état technique */
    annee: N(im.year_constru),
    /* Retour #403 : le nombre d'étages, saisi ou déduit des lots (lib/bo/etages). */
    etages: N(im.nb_etage) ?? etagesDepuisLots(lots),
    /* MAV (25/09) : « si j'ai indiqué Autre en matériau dans le BO mais que
       j'ai décrit à la main », c'est la description qui s'imprime, jamais le
       mot « Autre » — elle vit dans `type_matériau_autre`. */
    composants: b.composants.map((c) => ({
      /* Retour #587 : un composant « Autre » s'imprime sous son nom. */
      type: nomComposant(c),
      /* Retour #588 : le montant des travaux du composant, dans le tableau. */
      travaux: travauxRepartis.composants.get(String(c._id)) ?? 0,
      materiau: S(c["Type_matériau"]) === "Autre"
        ? (S(c["type_matériau_autre"]) || S(c["Type_matériau"]))
        : S(c["Type_matériau"]),
      annee: N(c.renov_year) ?? N(c.year),
      etat: S(c.Etat),
    })),
    etatGeneral: S(im.Etat),
    /* Retour #588 : une dernière ligne pour les lots — l'état « de X à Y » et
       les travaux à faire sur tous les lots ; puis ce qui ne se rattache à
       rien, pour que le total du tableau soit celui des travaux. */
    lotsEtat: lignesLots(lots, travauxRepartis.lots),
    travauxAutres: travauxRepartis.autres,
    /* Retour #222 : « il manque les titres des colonnes du tableau des travaux
       à prévoir — objet des travaux, description et montant au minimum, si y a
       pas urgence et devis. » L'objet et la description étaient jusqu'ici
       repliés l'un sur l'autre en une seule colonne sans en-tête : le lecteur
       voyait deux colonnes muettes. */
    travauxListe: b.travaux.map((t) => ({
      objet: objetTravaux(t, b) || S(t.Type_travaux) || "Travaux",
      description: S(t.description) || S(t.commentaire),
      urgence: S(t.Urgence),
      montant: N(t.montant),
    })),
    terrain: {
      parcelle: b.parcelles.map((p) => S(p.ref_cadastre)).filter(Boolean).join(", "),
      superficie: N(im.ter_surface),
      facade: N(im.ter_facade),
      image: photoUrl(S(im.ter_parcelle_img)),
    },
    plu: {
      zone: [S(im.plu_zone), S(im.plu_Type_zone) ? `(${S(im.plu_Type_zone)})` : ""].filter(Boolean).join(" "),
      emprise: N(im.plu_emprise),
      hauteur: N(im.plu_hauteur),
    },

    /* Page 5 — état locatif, lot par lot */
    lots: lots.map((l, i) => ({
      n: N(l.numero) ?? i + 1,
      dest: S(l.Destination),
      type: S(l.Type_lot) || S(l.Destination),
      carrez: N(l.surface_carrez),
      sol: N(l.surface_sol),
      dpe: S(l.Type_dpe),
      /* Retour #672 (MAV, 11/12) : « Bon », pas « Bon état » — une ligne de
         l'état locatif ne passe jamais sur deux lignes. */
      etat: etatCourt(S(l.Etat)),
      /* Même déduction que dans le tableau des lots (#171) : un lot qui
         encaisse un loyer n'est pas « Vide », même si le type de bail n'a pas
         encore été choisi. Le dossier ne doit pas annoncer un lot libre à un
         acheteur alors qu'il est loué. */
      bail: (N(l.loyer) ?? 0) > 0 && ["", "Vide"].includes(S(l.Type_bail)) ? "n.c."
        /* « Rattaché à un lot » tenait sur deux lignes : « Avec lot 3 », comme à l'état locatif (#631). */
        : situationLot(l.Type_bail) === "rattache"
          ? (() => { const cible = lots.find((x) => String(x._id) === S(l.lot_rattache)); return cible && N(cible.numero) !== undefined ? `Avec lot ${N(cible.numero)}` : "Rattaché"; })()
          : libelleBail(S(l.Type_bail), l.duree_ferme),
      entree: bailDebut(b, String(l._id)),
      loyer: N(l.loyer),
      /* Retour #464 — MAV : « potentiel = loyer actuel si loué, ou loyer du
         marché si le lot est vide ». La colonne s'appelle « HC/an* » et la
         note de bas de page dit cette règle. Un lot rattaché n'a pas de loyer
         propre : zéro, il est compté sur l'appartement. */
      potentiel: (N(l.loyer) ?? 0) > 0
        ? N(l.loyer)! * 12
        : situationLot(l.Type_bail) === "rattache" ? 0 : (N(l.loyer_max) ?? 0) * 12,
    })),
    total: {
      carrez: surface, sol: surfaceSol,
      loyerMois: Math.round(loyers / 12),
      loyerAn: Math.round(loyers),
      potentiel: lots.reduce((s, l) =>
        s + ((N(l.loyer) ?? 0) > 0 ? N(l.loyer)! * 12 : situationLot(l.Type_bail) === "rattache" ? 0 : (N(l.loyer_max) ?? 0) * 12), 0),
    },

    /* Les pages d'un bien en copropriété : le bail, le locataire, la
       copropriété (20/11/26). `null` pour un immeuble entier. Le locataire
       n'est nommé que si le dossier le dit (`locataire_nomme`). */
    lot: pagesLot(b, {
      prixHai: hai > 0 ? hai : undefined,
      nommerLocataire: d.locataire_nomme === true,
      aujourdHui: typeof d.date === "string" && !Number.isNaN(new Date(d.date).getTime()) ? new Date(d.date) : new Date(),
    }),

    /* Local commercial en copropriété (maquette validée par MAV, 11-14/12/26) :
       couverture, « Le local », « État locatif et bail », « Le locataire ».
       `null` pour tout autre bien : le dossier reste celui d'aujourd'hui. */
    commerce: dossierCommerce(b, {
      prixHai: hai,
      /* Le mandat en vigueur dit qui paie les honoraires ; à défaut, la fiche. */
      chargeVendeur: (S(mandatEnVigueur(b.mandats ?? [])?.Charge_hono) || S(im.prix_Charge_honos)) === "Vendeur",
      nommerLocataire: d.locataire_nomme === true,
      aujourdHui: typeof d.date === "string" && !Number.isNaN(new Date(d.date).getTime()) ? new Date(d.date) : new Date(),
      adresse: [
        [S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" "),
        `${S(im.adresse_zipcode)} ${S(im.adresse_ville)}`.trim(),
      ].filter(Boolean).join(", "),
    }),

    /* Page 6 — état financier */
    revenus, revenusTot: { actuel: loyers, potentiel: loyersMax, occupation },
    charges, chargesTot,
    /* Tableau long : lignes resserrées, puis taxes + « autres charges » et
       une page de détail (MAV, 20/11 — dossier d'Argenteuil). */
    /* Le bloc « La copropriété » de la page État financier (cadrage du
       11/12/26) : un lot ou un immeuble en copropriété. Un local commercial
       porte déjà ces cases sur sa page « Le local ». */
    coproBloc: copro_bloc,
    chargesPage: chargesDuDossier(charges, revenus.length, copro_bloc.length ? PLACE_BLOC_COPRO : 0),

    /* Page 7 — conditions de la vente */
    /* Le profil se saisit sur la fiche du PROPRIÉTAIRE, à côté du motif de
       vente qui, lui, appartient à l'immeuble : on va le chercher là où il est
       réellement écrit. `profil_vendeur` reste lu en secours pour les fiches
       de l'ancien BO. */
    vendeur: {
      profil: S(b.proprietaire?.profil) || S(im.profil_vendeur),
      motif: S(im.Motif_vente),
    },
    /* Retour #320 — « là on n'a pas mis ce qu'il y a pourtant écrit dans la
       fiche du bien, c'est-à-dire condition de financement acceptée et de
       permis refusé. »
       Le dossier lisait `condition_financement` et `condition_pc`, deux champs
       hérités de Bubble que l'écran du prix n'écrit pas : il enregistre des
       bascules, `prix_financement` et `prix_permis`. Le dossier annonçait donc
       « n.c. » sur deux conditions que la fiche affichait en clair. On lit
       maintenant les bascules, avec les anciens champs texte en secours pour
       les fiches d'avant. */
    conditions: {
      /* Les valeurs par défaut sont celles de l'écran du prix — financements
         acceptés, permis refusés tant que personne n'a basculé l'interrupteur.
         Les reprendre ici est la seule façon que le dossier dise ce que l'agent
         a sous les yeux : sinon il imprimerait « n.c. » là où l'écran affiche
         « Acceptés », ce qui est le reproche exact du #320. */
      financement: S(im.condition_financement)
        || (im.prix_financement === false ? "Refusés" : "Acceptés"),
      permis: S(im.condition_pc)
        || (im.prix_permis === true ? "Acceptés" : "Refusés"),
    },
    /* Retour #232 : le descriptif est rédigé par la fiche tant que personne
       n'y a touché. Le dossier n'a donc plus de page blanche à cet endroit,
       même sur un immeuble dont on vient de saisir l'état locatif. */
    avis: descriptifRetenu({ im, lots, parcelles: b.parcelles }),
  };
}

/** Retour #316 : « sur tous les travaux il y a écrit travaux. Dans cette
 *  colonne le mieux c'est de dire à quel lot les travaux correspondent. Genre
 *  lot 6, Toiture etc… »
 *
 *  `Type_travaux` est vide sur presque toutes les lignes du BO — d'où la
 *  colonne muette. Ce à quoi les travaux se rattachent, en revanche, est
 *  toujours saisi : des lots (`LOTs`) ou des composants du bâti
 *  (`COMPOSANTs`). C'est la même règle que l'onglet Travaux de la fiche, pour
 *  que le dossier ne raconte pas autre chose que l'écran. */
function objetTravaux(t: Record<string, unknown>, b: BienData): string {
  const lots = Array.isArray(t.LOTs) ? (t.LOTs as string[]) : [];
  const noms = lots
    .map((id) => b.lots.find((l) => String(l._id) === id))
    .filter(Boolean)
    .map((l) => `Lot ${S(l!.numero) || "?"}`);
  const comps = Array.isArray(t.COMPOSANTs) ? (t.COMPOSANTs as string[]) : [];
  const parties = comps
    .map((id) => b.composants.find((c) => String(c._id) === id))
    .filter(Boolean)
    .map((c) => nomComposant(c))
    .filter(Boolean);
  /* Lots ET composants quand les deux sont là : « Lot 6, Toiture » est
     exactement l'exemple donné par MAV. */
  return [...noms, ...parties].join(", ");
}

/** Date d'entrée du bail en cours sur ce lot, au format « 01/24 ». */
function bailDebut(b: BienData, lotId: string): string {
  const bail = b.baux.find((x) => Array.isArray(x.LOTs) && (x.LOTs as string[]).includes(lotId));
  const d = S(bail?.date_start);
  if (!d) return "";
  return `${d.slice(5, 7)}/${d.slice(2, 4)}`;
}

/**
 * Retour #588 : où vont les montants des travaux dans le tableau « État des
 * matériaux et travaux à prévoir ». Un travail rattaché à des composants est
 * réparti à parts égales entre eux ; rattaché seulement à des lots, il va à la
 * ligne des lots ; rattaché à rien, il va aux « Autres travaux ».
 */
function repartirTravaux(b: BienData) {
  const composants = new Map<string, number>();
  let lots = 0, autres = 0;
  for (const t of b.travaux) {
    const m = N(t.montant) ?? 0;
    if (!m) continue;
    const comps = (Array.isArray(t.COMPOSANTs) ? (t.COMPOSANTs as unknown[]) : [])
      .map(String).filter((id) => b.composants.some((c) => String(c._id) === id));
    const deLots = Array.isArray(t.LOTs) && (t.LOTs as unknown[]).length > 0;
    if (comps.length) for (const id of comps) composants.set(id, (composants.get(id) ?? 0) + m / comps.length);
    else if (deLots) lots += m;
    else autres += m;
  }
  return { composants, lots, autres };
}

/** L'ordre des états, du pire au meilleur, et leur libellé imprimé. */
const ETATS_LOT: [string, string][] = [
  ["Travaux", "À rénover"], ["Etat d'usage", "État d'usage"], ["Bon etat", "Bon état"],
  ["Renove", "Rénové"], ["Neuf", "Neuf"],
];

/** La ligne des lots : « Appartements » (ou « Lots » si l'immeuble en a d'autres), état de X à Y, travaux. */
function lignesLots(lots: Record<string, unknown>[], travaux: number) {
  const usage = lots.filter((l) => !["Cave", "Parking", "Annexe"].includes(S(l.Destination)));
  if (!usage.length) return null;
  const rangs = usage
    .map((l) => ETATS_LOT.findIndex(([v]) => v === S(l.Etat)))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
  const etat = !rangs.length ? ""
    : rangs[0] === rangs[rangs.length - 1] ? ETATS_LOT[rangs[0]][1]
      : `${ETATS_LOT[rangs[0]][1]} à ${ETATS_LOT[rangs[rangs.length - 1]][1].toLowerCase()}`;
  const libelle = usage.every((l) => S(l.Destination) === "Logement") ? "Appartements" : "Lots";
  return { libelle, etat, travaux };
}

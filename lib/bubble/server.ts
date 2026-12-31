// Couche de lecture Bubble Data API pour le dashboard (server-only).
//
// Logique VALIDÉE contre les captures (voir docs/HANDOFF.md) :
// - Colonnes du dashboard = immeubles NON archivés, groupés par préfixe de
//   `Statut` (1 FORMULAIRE, 2 Estimation, 3 A transformer, 4 OK pour vendre,
//   5 Commercialisé (A/B), 6 Commercialisé (all), 7 Sous offre,
//   8 Compromis programmé, 9 Sous compromis, 10 Acte programmé, 11 VENDU),
//   filtrés par AGENT — vérifié : agent « Romain » ⇒ 5/15/16, 7/0/13, 3/0/0
//   comme sur les captures.
// - Carte « en attente » (bordure rouge) = standby_Statut ≠ 'Traité' ; la frise
//   date → motif → date vient du dernier `suivi` (date_start → date_relance,
//   motif = Motif_standby).
// - k€ HT des cartes VENTES = honos_ht de l'offre liée (18+17+10 = 45 ✓).

import "server-only";
import { unstable_cache } from "next/cache";
import { estFacadeRue } from "@/lib/bo/facade";
import { motifHorsVente, motifSousOffre } from "@/lib/bo/relances";
import { cleSuite, suitesDesPropositions, type VisiteOuverte } from "@/lib/bo/proposition-suites";
import { ordonnerPlans, TYPE_PLAN, type Plan } from "@/lib/bo/plans";
import { objetDepuisDoc, resumeDepuisDoc } from "@/lib/bo/resume-immeuble";
import { nomPdfDossier, pdfAOuvrir, urlPdfDossier } from "@/lib/bo/lien-dossier";
import { ficheProposition, type FicheProposition } from "@/lib/bo/fiche-proposition";
import { derniersDossiers } from "@/lib/bo/piece-dossier";
import { correspond, destinationsDesLots, type CriteresBien } from "@/lib/bo/matching";
import { lireExclusionsDe, toutesLesExclusions } from "@/lib/bo/exclusions";
import { activitesDuLocataire, activitesDuLot } from "@/lib/bo/activites-locataires";
import { estDetail } from "@/lib/bo/vente-detail";
import { detailDesLots, estContactParticulier, estRechercheParticulier, libelleChambres, PROJETS, pucesParticulier, TYPES_BIEN } from "@/lib/bo/particuliers";
import { codeDepartement, regionDe } from "@/lib/geo-fr";
import { adresseComplete, villeArrondissement } from "@/lib/ville";
import { ficheLotDe, type FicheLot } from "@/lib/bo/scission";
import type { OffreTiers } from "@/lib/bo/offre-locataire";
import { lireSociete, nommerSocietes, societesDeContact, societesDeContacts } from "@/lib/bo/societes-lecture";
import type { SocieteNommee } from "@/lib/societes";
import { cache } from "react";

const TOKEN = process.env.BUBBLE_API_TOKEN;
const ROOT = (process.env.BUBBLE_APP_URL || "https://vente.france-immeuble.fr")
  .trim()
  .split(/\s+/)[0]
  .replace(/\/+$/, "")
  .replace(/\/api\/1\.1\/obj$/, "")
  .replace(/\/version-test$/, "");

const REVALIDATE = 300; // secondes de cache par requête

export type Agent = {
  id: string; slug: string; name: string; initials: string; color?: string;
  /** Le portable, mis en forme comme dans le BO (« 06.30.76.83.81 ») : c'est
   *  lui que signe l'agent au bas d'un mail (retour #280). */
  tel?: string;
  /** Un agent parti garde ses initiales et sa couleur : les fiches qu'il a
   *  suivies lui appartiennent toujours. Il ne doit simplement plus être
   *  proposé quand on choisit à qui attribuer quelque chose. */
  actif: boolean;
  /** Sa photo (`photo` de la fiche agent : « storage:… » ou adresse Bubble),
   *  celle des dossiers d'estimation et de vente (retour #656). */
  photo?: string;
};

/** Agents chargés depuis la table réelle `agentfi` du BO (initiales, couleur). */
export async function getAgents(): Promise<Agent[]> {
  const rows = await fetchAll("agentfi", undefined, 50).catch(() => []);
  const slugify = (s: string) =>
    s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  /* TOUS les agents, y compris ceux qui ont quitté la maison. Les filtrer ici
     faisait retomber sur « FI » toutes les fiches suivies par un ancien —
     les questions du BO, par exemple, appartiennent presque toutes à François
     DUGAST, parti depuis. Le tri actif/inactif se fait à l'affichage des
     listes de choix, pas à la lecture du référentiel. */
  /* Deux agents du même prénom (Romain VOCI et Romain FESIN, 23/12) avaient le
     même identifiant d'URL : le tableau de bord de l'un cachait celui de
     l'autre. Un prénom partagé prend le nom en plus. */
  const prenomDe = (a: Record<string, unknown>) => slugify(String(a["prénom"] ?? a.nom ?? a._id));
  const compte = new Map<string, number>();
  for (const a of rows) compte.set(prenomDe(a), (compte.get(prenomDe(a)) ?? 0) + 1);
  return rows
    .map((a) => ({
      id: String(a._id),
      slug: (compte.get(prenomDe(a)) ?? 0) > 1 ? slugify(`${a["prénom"] ?? ""} ${a.nom ?? a._id}`) : prenomDe(a),
      name: `${a["prénom"] ?? ""} ${a.nom ?? ""}`.trim(),
      initials: String(a.initiales ?? "FI"),
      tel: typeof a["portable (TXT)"] === "string" ? (a["portable (TXT)"] as string)
        : typeof a.portable === "string" ? (a.portable as string) : undefined,
      color: typeof a.color_main === "string" ? (a.color_main as string) : undefined,
      actif: a.activ !== false,
      photo: typeof a.photo === "string" && a.photo.trim() ? (a.photo as string) : undefined,
    }))
    .sort((x, y) => Number(y.actif) - Number(x.actif) || x.name.localeCompare(y.name));
}

/* Le mémo par horodatage laissait passer les appels CONCURRENTS : deux parties
   de la même page demandaient les agents en même temps, aucune n'avait encore
   rempli le mémo, et la table partait deux fois. `cache()` de React réunit les
   appels d'une même requête sur une seule promesse. */
const agents = cache(async (): Promise<Agent[]> => getAgents());

type Constraint = { key: string; constraint_type: string; value: unknown };

/* ---------- Source de données : Supabase (miroir bo_*) ou Bubble ----------
   Les 25 data types Bubble sont mirrorés dans le projet Supabase DÉDIÉ
   france-immeuble-bo (tables bo_<type>, RLS sans policy → service_role only).
   Si SUPABASE_SERVICE_ROLE_KEY est présente, lectures via Supabase ; sinon
   repli Data API Bubble. Synchro : Edge Function `bubble-sync`. */

const SB_URL =
  process.env.SUPABASE_URL ??
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const USE_SB = !!SB_KEY;

const SORT_COL: Record<string, string> = {
  "Created Date": "bubble_created",
  "Modified Date": "bubble_modified",
};

function sbParams(constraints?: Constraint[]) {
  const p = new URLSearchParams();
  p.set("select", "data");
  for (const c of constraints ?? []) {
    if (c.key === "_id" && c.constraint_type === "equals") p.append("id", `eq.${c.value}`);
    else if (c.key === "_id" && c.constraint_type === "in")
      p.append("id", `in.(${(c.value as string[]).map((v) => `"${v}"`).join(",")})`);
    else if (c.constraint_type === "greater than" && SORT_COL[c.key])
      p.append(SORT_COL[c.key], `gt.${c.value}`);
    else if (c.constraint_type === "in" && Array.isArray(c.value))
      p.append(
        `data->>${/^\w+$/.test(c.key) ? c.key : `"${c.key}"`}`,
        `in.(${(c.value as string[]).map((v) => `"${v}"`).join(",")})`,
      );
    else if (c.constraint_type === "equals")
      // Les clés Bubble exotiques (espaces, « 0 - IMMEUBLE ») doivent être citées côté PostgREST.
      p.append(`data->>${/^\w+$/.test(c.key) ? c.key : `"${c.key}"`}`, `eq.${c.value}`);
    /* « n'est pas oui » — pour les cases oui/non de Bubble (22/09).
       Une case jamais cochée vaut « non » dans Bubble, mais l'export ne
       l'écrit pas : la clé est absente. `archived = false` ne rendait donc
       que les lignes explicitement décochées — sur les recherches, une sur
       deux — et le matching ne voyait que la moitié du vivier. */
    else if (c.constraint_type === "is not true") {
      const k = /^\w+$/.test(c.key) ? c.key : `"${c.key}"`;
      p.append("or", `(data->>${k}.is.null,data->>${k}.eq.false)`);
    }
    else if (c.constraint_type === "contains")
      p.append("data", `cs.${JSON.stringify({ [c.key]: [c.value] })}`);
    // « la clé est renseignée » : évite de ramener une table entière pour n'en
    // garder que les quelques lignes qui portent un champ.
    else if (c.constraint_type === "is not empty")
      p.append(`data->>${/^\w+$/.test(c.key) ? c.key : `"${c.key}"`}`, "not.is.null");
  }
  return p;
}

/**
 * Une page du miroir, mise en cache.
 *
 * Le back-office lit beaucoup et écrit peu : quatre mégaoctets pour afficher
 * un dashboard, redemandés intégralement à chaque navigation. On garde donc
 * chaque page en cache, étiquetée du nom de sa table — et toute écriture
 * invalide l'étiquette de la table qu'elle touche (voir `rpc` dans
 * lib/bo/actions.ts). Le délai de secours couvre le seul cas que nos
 * étiquettes ignorent : une modification faite côté Bubble.
 */
const lirePage = (type: string, qs: string, avecTotal?: boolean, champs?: string[]) =>
  unstable_cache(
    async () => {
      const t0 = performance.now();
      /* Le total n'est demandé que sur la PREMIÈRE page : `fetchAll` en déduit
         le nombre de pages, les suivantes n'en ont plus besoin. Un
         `count=exact` fait recompter la table entière à chaque appel. Les
         écrans paginés, eux, l'exigent sur toutes les pages — ils affichent le
         nombre de résultats — d'où le drapeau. */
      const compter = avecTotal ?? /(^|&)offset=0(&|$)/.test(qs);
      const res = await fetch(`${SB_URL}/rest/v1/bo_${type}?${qs}`, {
        headers: {
          apikey: SB_KEY!,
          Authorization: `Bearer ${SB_KEY!}`,
          ...(compter ? { Prefer: "count=exact" } : {}),
        },
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Supabase ${res.status} sur bo_${type}`);
      const brut = await res.text();
      if (process.env.MESURE_REQUETES) {
        console.log(`[req] ${String(Math.round(performance.now() - t0)).padStart(5)} ms  ${String(Math.round(brut.length / 1024)).padStart(6)} Ko  bo_${type}  ${qs}`.slice(0, 190));
      }
      const range = res.headers.get("content-range"); // ex. "0-99/1824"
      /* Lecture partielle (perf n° 1) : la base a rendu une colonne par clé
         demandée (`c0`, `c1`…) ; on remonte un document qui n'a que ces clés,
         sans les nulles — `typeof x === "string"` doit rester faux sur une
         clé absente, comme avec le document entier. */
      const lignes = champs
        ? (JSON.parse(brut) as Record<string, unknown>[]).map((r) => {
            const d: Record<string, unknown> = {};
            champs.forEach((k, i) => { const v = r[`c${i}`]; if (v !== null && v !== undefined) d[k] = v; });
            return d;
          })
        : (JSON.parse(brut) as { data: Record<string, unknown> }[]).map((r) => r.data);
      const rows = lignes;
      return {
        lignes,
        total: range ? parseInt(range.split("/")[1], 10) || rows.length : rows.length,
      };
    },
    ["bo", type, qs, String(avecTotal ?? ""), champs?.join(",") ?? ""],
    /* Cinq minutes (24/09, perf n° 5) : toute écriture faite dans le BO
       invalide l'étiquette de sa table, seule une modification faite côté
       Bubble attend le délai — et la synchro tourne à l'heure de toute façon. */
    { tags: [`bo_${type}`], revalidate: 300 },
  )();

async function sbq(
  type: string,
  opts: { constraints?: Constraint[]; limit?: number; cursor?: number; sort?: string; desc?: boolean; champs?: string[] } = {},
): Promise<{ results: Record<string, unknown>[]; remaining: number }> {
  const p = sbParams(opts.constraints);
  /* Ne lire que les clés utiles (24/09, perf n° 1) : `select=c0:data->"clé"`.
     Le document entier d'un immeuble pèse 5 Ko pour trois champs affichés ;
     sur deux mille immeubles, c'est la différence entre 1 Mo et 100 Ko. */
  const champs = opts.champs?.length ? [...new Set(["_id", ...opts.champs])] : undefined;
  if (champs) p.set("select", champs.map((k, i) => `c${i}:data->"${k.replace(/"/g, "")}"`).join(","));
  // Supabase n'a pas la limite de 100 de la Data API Bubble : on pagine large
  // pour éviter des dizaines d'allers-retours sur les grosses tables.
  p.set("limit", String(opts.limit ?? 1000));
  p.set("offset", String(opts.cursor ?? 0));
  if (opts.sort) p.set("order", `${SORT_COL[opts.sort] ?? "bubble_modified"}.${opts.desc ? "desc" : "asc"}`);
  const { lignes, total } = await lirePage(type, p.toString(), undefined, champs);
  const cursor = opts.cursor ?? 0;
  return { results: lignes, remaining: Math.max(0, total - cursor - lignes.length) };
}

async function bq(
  type: string,
  opts: { constraints?: Constraint[]; limit?: number; cursor?: number; sort?: string; desc?: boolean; champs?: string[] } = {},
): Promise<{ results: Record<string, unknown>[]; remaining: number }> {
  if (USE_SB) return sbq(type, opts);
  const p = new URLSearchParams({
    limit: String(opts.limit ?? 100),
    cursor: String(opts.cursor ?? 0),
  });
  if (opts.constraints) {
    /* « is not true » est à nous ; Bubble connaît « not equal ». */
    const bubble = opts.constraints.map((c) =>
      c.constraint_type === "is not true" ? { key: c.key, constraint_type: "not equal", value: true } : c);
    p.set("constraints", JSON.stringify(bubble));
  }
  if (opts.sort) {
    p.set("sort_field", opts.sort);
    p.set("descending", String(opts.desc ?? false));
  }
  const res = await fetch(`${ROOT}/api/1.1/obj/${type}?${p}`, {
    headers: TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {},
    next: { revalidate: REVALIDATE },
  });
  if (!res.ok) throw new Error(`Bubble ${res.status} sur ${type}`);
  const j = await res.json();
  return { results: j.response?.results ?? [], remaining: j.response?.remaining ?? 0 };
}

/**
 * Toutes les lignes d'une table, paginées.
 *
 * La première page dit combien il en reste : les suivantes partent donc
 * ENSEMBLE, au lieu de s'attendre l'une l'autre. Sur les suivis — quatre pages
 * de mille — la boucle séquentielle coûtait à elle seule près de trois
 * secondes sur le dashboard, alors que les quatre requêtes ne se dépendent
 * pas.
 */
export async function fetchAll(
  type: string,
  constraints?: Constraint[],
  max = 2000,
  sort?: { field: string; desc?: boolean },
  /** Les seules clés à lire (perf n° 1) ; absent, le document entier. */
  champs?: string[],
) {
  /* La taille de page suit le plafond demandé : réclamer mille lignes pour en
     garder trois cents, c'est payer sept fois le transfert de la table des
     estimations pour rien.

     Elle est aussi bornée à 250 lignes, et ce n'est pas une prudence gratuite :
     une entrée de cache trop grosse n'est PAS mise en cache — silencieusement.
     Les objectifs sortaient 2,9 Mo d'un coup et repayaient donc le plein tarif
     à chaque affichage. Découpées, les pages repassent sous la limite, et
     comme elles partent ensemble le surcoût est nul. */
  const taille = Math.min(250, Math.max(1, max));
  const un = (cursor: number) =>
    bq(type, { constraints, cursor, limit: taille, sort: sort?.field, desc: sort?.desc, champs });
  const p1 = await un(0);
  const rows = [...p1.results];
  if (p1.remaining <= 0 || rows.length >= max || rows.length === 0) return rows.slice(0, max);

  const pas = p1.results.length;
  const reste = Math.min(p1.remaining, max - rows.length);
  const pages = Math.ceil(reste / pas);
  const suite = await Promise.all(
    Array.from({ length: pages }, (_, i) => un(rows.length + i * pas)),
  );
  for (const p of suite) rows.push(...p.results);
  return rows.slice(0, max);
}

/**
 * Traite une liste d'identifiants par lots — tous les lots ENSEMBLE.
 *
 * PostgREST plafonne la longueur d'un `in.(…)`, d'où le découpage. Mais les
 * lots ne se dépendent pas : les enchaîner ajoutait un aller-retour complet
 * par centaine d'identifiants, sur des écrans qui en manipulent des milliers.
 */
async function parLots<T>(
  ids: unknown[],
  taille: number,
  fn: (lot: string[]) => Promise<T[]>,
): Promise<T[]> {
  const uniq = [...new Set(ids.map((v) => String(v ?? "")))].filter(Boolean);
  if (!uniq.length) return [];
  const lots: string[][] = [];
  for (let i = 0; i < uniq.length; i += taille) lots.push(uniq.slice(i, i + taille));
  return (await Promise.all(lots.map(fn))).flat();
}

/** Les lignes d'une table dont l'identifiant est dans la liste. */
const parIds = (type: string, ids: unknown[], taille = 100, champs?: string[]) =>
  parLots(ids, taille, (lot) =>
    fetchAll(type, [{ key: "_id", constraint_type: "in", value: lot }], taille, undefined, champs).catch(() => []),
  );

/** Les lignes d'une table dont un champ pointe vers l'un des identifiants. */
const parChamp = (type: string, champ: string, ids: unknown[], taille = 100) =>
  parLots(ids, taille, (lot) =>
    fetchAll(type, [{ key: champ, constraint_type: "in", value: lot }], taille).catch(() => []),
  );

/**
 * Le point d'un bien (son adresse géocodée) et son adresse en clair — pour
 * ouvrir Street View d'un clic depuis une carte (retour #670).
 */
export async function pointDuBien(id: string): Promise<{ lat?: number; lng?: number; adresse: string }> {
  const [adr, ims] = await Promise.all([
    parChamp("adresse", "IMMEUBLE", [id]).catch(() => []),
    parIds("immeuble", [id], 1, ["adresse_numero_rue", "adresse_rue", "adresse_zipcode", "adresse_ville"]).catch(() => []),
  ]);
  const g = adr[0]?.geo as { lat?: unknown; lng?: unknown } | undefined;
  const im = ims[0] ?? {};
  const adresse = [im.adresse_numero_rue, im.adresse_rue, im.adresse_zipcode, im.adresse_ville].filter(Boolean).join(" ").trim();
  return typeof g?.lat === "number" && typeof g?.lng === "number" ? { lat: g.lat, lng: g.lng, adresse } : { adresse };
}

async function count(type: string, constraints?: Constraint[]) {
  const p = await bq(type, { constraints, limit: 1 });
  return p.remaining + p.results.length;
}

/**
 * La carte de visite d'un contact (retour #205).
 *
 * MAV : « la petite vignette sur le nom du client, cliquable, qui affiche ses
 * coordonnées, son nombre d'immeubles et de recherches, et quand on clique sur
 * la fiche — sauf sur Appeler ou E-mail — ça renvoie à la fiche contact. Ça
 * c'est quelque chose que tu dois implémenter à plusieurs endroits. »
 *
 * D'où un chargeur volontairement maigre : une seule lecture par lot
 * d'identifiants, et rien de plus que ce que la vignette affiche. Les nombres
 * d'immeubles et de recherches sont portés par la fiche contact elle-même
 * (`IMMEUBLES`, `RECHERCHEs`) — aucun comptage à faire.
 */
export type Vignette = {
  id: string;
  nom: string;
  /** « Particulier », « Marchand de biens »… tel que la fiche le porte. */
  qualite?: string;
  tel?: string;
  email?: string;
  immeubles: number;
  recherches: number;
  /** Classe A–D, silhouette d'agent immobilier, agent qui suit (24/09). */
  note?: string;
  estAgent?: boolean;
  agent?: { initiales: string; couleur?: string };
};

const longueur = (v: unknown) => (Array.isArray(v) ? v.length : 0);

export async function getVignettes(ids: string[]): Promise<Record<string, Vignette>> {
  const uniques = [...new Set(ids.filter(Boolean))];
  if (uniques.length === 0) return {};
  const rows = await parIds("contact", uniques, 50).catch(() => [] as Record<string, unknown>[]);
  await loadInitials();
  const out: Record<string, Vignette> = {};
  for (const c of rows) {
    const nom = [c["Civilité"], c["prénom"], c.nom].filter(Boolean).join(" ").trim();
    const types = Array.isArray(c.Types) ? (c.Types as unknown[]).map(String) : [];
    out[String(c._id)] = {
      id: String(c._id),
      nom: nom || String(c.entreprise_nom ?? "") || String(c.email ?? "Contact"),
      qualite: types[0] ?? (c.vendeur === true ? "Vendeur" : undefined),
      tel: (c.portable_formatted ?? c.portable) ? String(c.portable_formatted ?? c.portable) : undefined,
      email: c.email ? String(c.email) : undefined,
      immeubles: longueur(c.IMMEUBLES),
      recherches: longueur(c.RECHERCHEs),
      note: gradeOf(c),
      estAgent: estAgentContact(c),
      agent: agentDe(c.SUIVI),
    };
  }
  return out;
}

/* ---------- helpers de présentation ---------- */

import { dmy, euros, keur } from "@/lib/format";
import { rangNote, situationLot } from "@/lib/referentiels";
import { assemblerVivier, type Vivier } from "@/lib/mails/serveur";

/* MAV (26/10) : « mets pas le prénom en premier dans le contact mais le nom
   plutôt » — « MARTY Sébastien ». Une société sans nom de personne garde son
   nom de société. */
function contactLabel(c?: Record<string, unknown>) {
  if (!c) return "";
  const p = typeof c["prénom"] === "string" ? (c["prénom"] as string).trim() : "";
  const n = typeof c.nom === "string" ? (c.nom as string).trim() : "";
  if (!n && !p) return typeof c.entreprise_nom === "string" ? c.entreprise_nom : "";
  return `${n.toUpperCase()} ${p}`.trim();
}

/** « il y a 2 h », « il y a 3 jours » — depuis une date ISO. */
function ilYa(iso: unknown): { texte: string; heures: number } | undefined {
  const t = typeof iso === "string" ? new Date(iso).getTime() : NaN;
  if (!Number.isFinite(t)) return undefined;
  const h = Math.max(0, (Date.now() - t) / 3_600_000);
  if (h < 1) return { texte: "il y a moins d'une heure", heures: h };
  if (h < 48) return { texte: `il y a ${Math.floor(h)} h`, heures: h };
  const j = Math.floor(h / 24);
  if (j < 60) return { texte: `il y a ${j} jours`, heures: h };
  const m = Math.floor(j / 30);
  return { texte: m < 24 ? `il y a ${m} mois` : `il y a ${Math.floor(m / 12)} ans`, heures: h };
}

/* ---------- assemblage du dashboard ---------- */

import type { KBloc, KCard, KCol } from "@/lib/data/dashboard";
import { repartir, type Repartition } from "@/lib/repartition";
import { phraseRelances } from "@/lib/bo/relances-auto";
import { dansLaVueVictoire, pastilleVictoire, type Victoire } from "@/lib/bo/victoire";

/**
 * L'étape du bien dans le pipeline, de 1 (formulaire reçu) à 11 (vendu).
 *
 * Le statut enregistré fait foi, à une exception près : un bien qui porte une
 * estimation est au moins « À transformer » (3), même si personne n'a pensé à
 * faire avancer sa fiche. MAV : « quand un bien a été estimé il doit passer
 * dans la troisième colonne prospect. » Les estimations faites avant que
 * l'avancement soit automatique se rangent donc bien, sans réécrire la base.
 */
/**
 * Le statut en haut à droite de chaque carte du tableau de bord : ce qu'il
 * reste à faire sur le bien, pour qu'aucune carte n'ait ce coin vide (MAV,
 * 27/10). Les biens en attente gardent le motif de leur mise en attente,
 * posé ailleurs.
 */
function statutCarte(st: number, x: {
  echange?: Record<string, unknown>; recuRetard?: boolean; manque?: string[];
  derniereActivite?: string; mandat?: string; dossier: boolean;
  counts?: { prop: number; vis: number; off: number };
}): { texte: string; ton?: "vert" | "or" | "rouge" } | undefined {
  /* Après une estimation, sept jours sans nouvelle : on relance. */
  const jours = x.derniereActivite ? (Date.now() - new Date(x.derniereActivite).getTime()) / 86_400_000 : Infinity;
  /* Le mandat, tant qu'il n'est pas signé (« En cours » au BO Bubble). */
  const mandat = () => {
    if (x.mandat === "Expiré") return { texte: "Mandat expiré", ton: "rouge" as const };
    if (x.mandat === "Attente signature" || x.mandat === "A signer") return { texte: "Signer mandat", ton: "or" as const };
    if (x.mandat !== "En cours" && x.mandat !== "Vendu") return { texte: "Préparer mandat", ton: "or" as const };
    return undefined;
  };
  switch (st) {
    case 1: return x.echange ? { texte: "À relancer", ton: "or" } : { texte: "À appeler", ton: x.recuRetard ? "rouge" : "vert" };
    case 2: return x.manque && x.manque.length === 0 ? { texte: "Prêt à estimer", ton: "vert" } : { texte: "Demander docs", ton: "or" };
    case 3: return jours > 7 ? { texte: "À relancer", ton: "rouge" } : { texte: "Estimé", ton: "vert" };
    case 4: return mandat() ?? (x.dossier ? { texte: "Prêt à diffuser", ton: "vert" } : { texte: "Préparer dossier", ton: "or" });
    case 5: case 6: {
      const m = mandat();
      if (m) return m;
      const c = x.counts;
      if (c?.off) return { texte: c.off > 1 ? `${c.off} offres` : "1 offre", ton: "vert" };
      if (c?.vis) return { texte: "En visites", ton: "vert" };
      if (c?.prop) return { texte: "En diffusion" };
      return { texte: "À diffuser", ton: "or" };
    }
    case 7: return { texte: "Programmer le compromis", ton: "or" };
    case 8: return { texte: "Compromis programmé", ton: "vert" };
    case 9: return { texte: "Programmer l'acte", ton: "or" };
    case 10: return { texte: "Acte programmé", ton: "vert" };
    case 11: return { texte: "Vendu", ton: "vert" };
    default: return undefined;
  }
}

const statutOf = (im: Record<string, unknown>) => {
  const n = parseInt(String(im.Statut ?? "").split(" ")[0], 10) || 0;
  const estime = typeof im.prix_hai_estim === "number"
    || !!im.date_last_est
    || (Array.isArray(im.ESTIMATIONs) && (im.ESTIMATIONs as unknown[]).length > 0);
  return estime && n > 0 && n < 3 ? 3 : n;
};

export type DashboardLive = {
  blocs: KBloc[];
  agentSlug: string;
  agentName: string;
  enCours: number;
  enAttente: number;
  /** Vue « parc » seulement : la carte de chaque bien, colonnes ou non. */
  cartes?: KCard[];
  /** Vue « parc » seulement : la répartition des honoraires de chaque bien
   *  sous offre, en compromis ou vendu (les règles du bloc VENTES), pour le
   *  tableau de bord « Vente au détail ». */
  honosVente?: Record<string, { total: number; agence: number; parts: Record<string, number> }>;
  /** Vue « parc » seulement : les agents commerciaux (rémunérés à la part). */
  agentsCo?: string[];
};

/** Un bien est « en attente » tant que la date de relance n'est pas atteinte :
 *  passé cette date le BO le réactive d'office et il revient dans le flux. */
function attenteEnCours(im: Record<string, unknown>, suivi?: Record<string, unknown>) {
  if (!im.standby_Statut || im.standby_Statut === "Traité") return false;
  const relance = typeof suivi?.date_relance === "string" ? new Date(suivi.date_relance as string) : null;
  return relance ? relance.getTime() > Date.now() : false;
}

/** Le slug de la vue qui mélange tous les portefeuilles (retour #509). */
export const TOUS_AGENTS = "tous";
/** Le slug de la vue « Victoire » (MAV, 10/12) : les fiches qu'elle relance
 *  en ce moment, et celles qu'elle vient de rendre sans que l'agent l'ait vu. */
export const VUE_VICTOIRE = "victoire";

/**
 * Les cartes du tableau de bord, pour tout le parc (retour #561 : « dans le
 * menu Immeubles j'aimerais que les vignettes soient une copie conforme de
 * celles du dashboard ; si on modifie celles du dashboard, celles-ci se
 * modifient également »). Même fabrique, vue « tous », en cours et en
 * attente : la carte d'un bien est la même aux deux endroits.
 */
export async function cartesDuParc(): Promise<Record<string, KCard>> {
  return (await parcComplet()).cartes;
}

/** La lecture « parc » : les cartes, et la répartition des honoraires des
 *  ventes (tableau de bord « Vente au détail »). */
export async function parcComplet(): Promise<{
  cartes: Record<string, KCard>;
  honosVente: NonNullable<DashboardLive["honosVente"]>;
  agentsCo: string[];
}> {
  /* MAV, 27/10 : les biens archivés ou retirés ont aussi la carte. Une seule
     lecture « parc » sert tout l'écran — actifs et archivés récents, en cours
     comme en attente — au lieu d'un tableau de bord par vue. */
  const live = await getDashboardLive(TOUS_AGENTS, "parc").catch(() => null);
  return {
    cartes: Object.fromEntries((live?.cartes ?? []).map((c) => [c.id, c])),
    honosVente: live?.honosVente ?? {},
    agentsCo: live?.agentsCo ?? [],
  };
}

export async function getDashboardLive(
  agentSlug: string,
  vue: "cours" | "attente" | "parc" = "cours",
): Promise<DashboardLive | null> {
  if (!TOKEN && !USE_SB) return null;
  const all = await agents();
  /* Retour #509 : la vue « Tous » mélange les portefeuilles. C'est la seule
     où les initiales de l'agent ont un sens sur la vignette. */
  const tous = agentSlug === TOUS_AGENTS;
  const vueVictoire = agentSlug === VUE_VICTOIRE;
  const agent = all.find((a) => a.slug === agentSlug) ?? all[0];
  if (!agent) return null;
  const parId = new Map(all.map((a) => [a.id, a]));
  await loadInitials();

  // Immeubles actifs (188 ≈ 2 requêtes) + suivis récents + offres + mandats.
  /* Perf n° 1 (24/09) : chaque lecture ne demande que les clés que ce
     tableau de bord lit vraiment. Ajouter une clé ici avant de la lire. */
  const clesIm = [
    "AGENT", "PROPRIETAIRE", "Modified Date", "Created Date", "Statut", "prix_hai_estim", "date_last_est",
    "ESTIMATIONs", "standby_Statut", "adresse_dpt", "adresse_numero_rue", "adresse_rue", "adresse_ville",
    "adresse_zipcode", "fin_renta_ba", "fin_renta_bm", "fin_loyers_an", "fin_loyers_an_max", "fin_travaux", "occupation_lots",
    "photo_main_compressed", "prix_hai", "prix_hai_m", "surface_carrez",
    "date_contact_form", "fin_charges_total", "CHARGEs", "lot_de", "lot_libelle", "vente_detail",
    /* La pastille de Victoire et sa vue (10/12) : sans cette clé, la fiche
       arrivait sans son champ `victoire` et la pastille ne s'affichait jamais. */
    "victoire",
  ];
  const [imsActifs, imsArchives, suivis, offres, mandats, dossiers] = await Promise.all([
    fetchAll("immeuble", [{ key: "archived", constraint_type: "equals", value: "false" }], 2000, undefined, clesIm),
    /* La vue « parc » (écran Immeubles) ajoute les cent archivés les plus
       récents — ceux que la liste affiche. */
    vue === "parc"
      ? fetchAll("immeuble", [{ key: "archived", constraint_type: "equals", value: "true" }], 100,
        { field: "Modified Date", desc: true }, clesIm).catch(() => [])
      : Promise.resolve([] as Record<string, unknown>[]),
    // Tous les suivis : en n'en chargeant que 600, les immeubles au suivi
    // ancien perdaient leur historique sur le dashboard (retour MAV #23).
    fetchAll("suivi", undefined, 20000, { field: "Created Date", desc: true }, [
      "IMMEUBLEs", "CONTACT", "notes", "Created Date", "date_start", "date_relance", "Type", "Motif_standby",
    ]).catch(() => []),
    fetchAll("offre", undefined, 2000, undefined, ["IMMEUBLEs", "Created Date", "honos_ht", "ACHETEURs", "Statut", "date_acte", "date_cloture"]),
    /* « Statut » manquait : le statut du mandat (à rédiger, à signer, expiré)
       ne pouvait donc jamais s'afficher sur les cartes. */
    fetchAll("mandat", undefined, 2000, undefined, ["IMMEUBLEs", "Created Date", "Statut", "AGENT"]),
    fetchAll("dossier", undefined, 2000, undefined, ["IMMEUBLE"]).catch(() => []),
  ]);

  // Offre la plus récente par immeuble (pour les k€ HT des VENTES).
  const offreByIm = new Map<string, Record<string, unknown>>();
  for (const o of [...offres].sort((a, b) => String(b["Created Date"]).localeCompare(String(a["Created Date"])))) {
    for (const id of (o.IMMEUBLEs as string[] | undefined) ?? []) {
      if (!offreByIm.has(id)) offreByIm.set(id, o);
    }
  }

  // Dernier mandat par immeuble (statut « Mandat à signer / expiré »).
  const mandatByIm = new Map<string, Record<string, unknown>>();
  for (const m of [...mandats].sort((a, b) => String(b["Created Date"]).localeCompare(String(a["Created Date"])))) {
    for (const id of (m.IMMEUBLEs as string[] | undefined) ?? []) {
      if (!mandatByIm.has(id)) mandatByIm.set(id, m);
    }
  }

  /* Retour #574 — la part de chaque agent. Une vente a deux apports :
     l'affaire (l'agent du bien, à défaut celui du mandat) et l'acheteur
     (l'agent qui suit la fiche de l'acquéreur de l'offre retenue). Le bien
     paraît dans le tableau de bord des deux, et chacun y lit SES honoraires. */
  const anneeEnCours = String(new Date().getFullYear());
  const venduesAnnee = offres.filter((o) => o.Statut === "Vendu"
    && String(o.date_acte ?? o.date_cloture ?? "").startsWith(anneeEnCours));
  const enVente = [...imsActifs, ...imsArchives].filter((i) => { const st = statutOf(i); return st >= 7 && st <= 11; });
  const offresSuivies = [...enVente.map((i) => offreByIm.get(i._id as string)), ...venduesAnnee]
    .filter((o): o is Record<string, unknown> => !!o);
  const idsAcheteurs = [...new Set(offresSuivies.map((o) => (o.ACHETEURs as string[] | undefined)?.[0]).filter((x): x is string => !!x))];
  const idsImsVendus = [...new Set(venduesAnnee.map((o) => (o.IMMEUBLEs as string[] | undefined)?.[0]).filter((x): x is string => !!x))];
  const connus = new Map([...imsActifs, ...imsArchives].map((i) => [String(i._id), i]));
  const [acheteursR, imsVendusR, comptesBo] = await Promise.all([
    idsAcheteurs.length ? parIds("contact", idsAcheteurs, 100, ["SUIVI"]) : Promise.resolve([]),
    parIds("immeuble", idsImsVendus.filter((id) => !connus.has(id)), 100, ["AGENT"]),
    import("@/lib/auth/comptes").then((m) => m.tousLesComptes()).catch(() => []),
  ]);
  const suiviAcheteur = new Map(acheteursR.map((c) => [String(c._id), typeof c.SUIVI === "string" ? c.SUIVI : undefined]));
  for (const i of imsVendusR) connus.set(String(i._id), i);
  const agentsCo = new Set(comptesBo.filter((c) => c.role === "agent").map((c) => c.agent_id));
  const estAgentCo = (id: string) => agentsCo.has(id);
  /* L'apport de l'affaire revient à l'agent qui détient le bien (son AGENT) :
     le mandat porte parfois le nom de la direction qui l'a rédigé pour lui
     (10 cas sur 358 au 27/10). Le mandat ne sert qu'à défaut. */
  const agentAffaireDe = (imId: string) => {
    const m = mandatByIm.get(imId);
    return (connus.get(imId)?.AGENT as string | undefined) || (typeof m?.AGENT === "string" && m.AGENT) || undefined;
  };
  const agentAcheteurDe = (o?: Record<string, unknown>) => {
    const a = (o?.ACHETEURs as string[] | undefined)?.[0];
    return a ? suiviAcheteur.get(a) : undefined;
  };
  /* Le cumul de l'année civile, vente après vente, dans l'ordre des actes : le
     taux d'une vente dépend de ce que l'agent avait déjà généré avant elle. */
  const cumuls = new Map<string, number>();
  const repartitionVendue = new Map<string, Repartition>();
  for (const o of [...venduesAnnee].sort((a, b) => String(a.date_acte ?? a.date_cloture).localeCompare(String(b.date_acte ?? b.date_cloture)))) {
    const imId = (o.IMMEUBLEs as string[] | undefined)?.[0];
    const honos = typeof o.honos_ht === "number" ? o.honos_ht : 0;
    if (!imId || !honos) continue;
    const r = repartir({ honos, agentAffaire: agentAffaireDe(imId), agentAcheteur: agentAcheteurDe(o), estAgentCo, cumuls });
    repartitionVendue.set(imId, r);
    for (const [a, ca] of r.generes) cumuls.set(a, (cumuls.get(a) ?? 0) + ca);
  }
  /** Ce que celui dont on lit le tableau de bord touche sur cette vente. */
  const montantVu = (im: Record<string, unknown>): number => {
    const id = im._id as string;
    const o = offreByIm.get(id);
    const honos = typeof o?.honos_ht === "number" ? (o.honos_ht as number) : 0;
    if (!honos || tous || vueVictoire) return honos;
    const r = (statutOf(im) === 11 && repartitionVendue.get(id))
      || repartir({ honos, agentAffaire: agentAffaireDe(id), agentAcheteur: agentAcheteurDe(o), estAgentCo, cumuls });
    return estAgentCo(agent.id) ? (r.parts.get(agent.id) ?? 0) : r.agence;
  };

  const imsAgent = [...imsActifs, ...imsArchives]
    .filter((i) => {
      /* Victoire (MAV, 10/12 : « voir ce qu'elle gère en ce moment ») : ses
         relances en cours, et ce qu'elle a rendu ou terminé tant que l'agent
         n'a pas cliqué « C'est noté ». */
      if (vueVictoire) return dansLaVueVictoire(i.victoire as Victoire | undefined);
      /* La vente au détail a son tableau de bord (mode « Détail », MAV 18/12).
         La vue « parc » les garde : elle fournit les cartes des deux tableaux. */
      if (estDetail(i) && vue !== "parc") return false;
      if (tous || i.AGENT === agent.id) return true;
      const st = statutOf(i);
      /* L'agent de l'acquéreur voit aussi la vente dans son tableau de bord. */
      return st >= 7 && st <= 11 && agentAcheteurDe(offreByIm.get(i._id as string)) === agent.id;
    })
    .sort((a, b) => String(b["Modified Date"]).localeCompare(String(a["Modified Date"])));

  // Dernier suivi par immeuble + historique complet (les récents d'abord).
  /* Carte du 26/10 : le formulaire du site (un suivi de type « Formulaire »)
     est le DESCRIPTIF du propriétaire ; la ligne de suivi montre le dernier
     échange de l'agent. On les sépare. */
  const suiviByIm = new Map<string, Record<string, unknown>>();
  const echangeByIm = new Map<string, Record<string, unknown>>();
  const formByIm = new Map<string, Record<string, unknown>>();
  const suivisParIm = new Map<string, Record<string, unknown>[]>();
  for (const s of [...suivis].sort((a, b) => String(b["Created Date"]).localeCompare(String(a["Created Date"])))) {
    for (const id of (s.IMMEUBLEs as string[] | undefined) ?? []) {
      if (!suiviByIm.has(id)) suiviByIm.set(id, s);
      if (s.Type === "Formulaire") { if (!formByIm.has(id)) formByIm.set(id, s); }
      else if (!echangeByIm.has(id)) echangeByIm.set(id, s);
      suivisParIm.set(id, [...(suivisParIm.get(id) ?? []), s]);
    }
  }

  // Retour MAV #30 : les biens dont la date de relance n'est pas atteinte
  // vivent dans la vue « En attente » ; les autres restent dans le flux.
  const enAttenteIds = new Set(
    imsAgent.filter((i) => attenteEnCours(i, suiviByIm.get(i._id as string))).map((i) => i._id as string),
  );
  const ims = vue === "parc"
    ? imsAgent
    : imsAgent.filter((i) => enAttenteIds.has(i._id as string) === (vue === "attente"));

  // Les immeubles qui ont déjà un dossier de vente (statut « Préparer dossier »).
  const avecDossier = new Set(dossiers.map((d) => String(d.IMMEUBLE ?? "")).filter(Boolean));

  // Contacts propriétaires des immeubles affichés.
  const ownerIds = [...new Set(ims.map((i) => i.PROPRIETAIRE).filter(Boolean))] as string[];
  const contacts = new Map<string, Record<string, unknown>>();
  (await parIds("contact", ownerIds, 50)).forEach((c) => contacts.set(String(c._id), c));

  // Compteurs propositions / visites / offres par immeuble commercialisé (statuts 5-7).
  const commIds = ims.filter((i) => [5, 6, 7].includes(statutOf(i))).map((i) => i._id as string);
  const countsByIm = new Map<string, { prop: number; vis: number; off: number }>();
  commIds.forEach((id) => countsByIm.set(id, { prop: 0, vis: 0, off: 0 }));
  if (USE_SB && commIds.length > 0) {
    /* Un COMPTE par immeuble, pas la liste des rattachements (28/09, vu sur
       Sens) : l'ancienne requête ramenait les lignes de toutes les cartes en
       un seul appel, et PostgREST en rend mille au plus. Douze biens
       commercialisés font près de trois mille propositions : les compteurs
       étaient faux — Sens à 0 pour 165, Nanterre à 330 pour 441. Le compte
       exact se demande en tête de réponse, sans rapatrier une ligne. */
    const compter = async (table: string, col: string, id: string) => {
      const res = await fetch(
        `${SB_URL}/rest/v1/${table}?select=id&data->>${col}=eq.${encodeURIComponent(id)}`,
        {
          method: "HEAD",
          headers: { apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY!}`, Prefer: "count=exact", Range: "0-0" },
          cache: "no-store",
        },
      ).catch(() => null);
      const total = res?.headers.get("content-range")?.split("/")[1];
      return total && total !== "*" ? parseInt(total, 10) || 0 : 0;
    };
    await Promise.all(commIds.map(async (id) => {
      const [prop, vis] = await Promise.all([
        compter("bo_proposition", "IMMEUBLE", id),
        compter("bo_visite", "IMMEUBLE", id),
      ]);
      const c = countsByIm.get(id);
      if (c) { c.prop = prop; c.vis = vis; }
    }));
    // offres : IMMEUBLEs est une liste → réutilise offreByIm complet
    for (const o of offres) {
      for (const id of (o.IMMEUBLEs as string[] | undefined) ?? []) {
        const c = countsByIm.get(id);
        if (c) c.off++;
      }
    }
  } else if (commIds.length > 0) {
    const CONC = 6;
    for (let i = 0; i < commIds.length; i += CONC) {
      await Promise.all(
        commIds.slice(i, i + CONC).map(async (id) => {
          const [prop, vis, off] = await Promise.all([
            count("proposition", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }]).catch(() => 0),
            count("visite", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }]).catch(() => 0),
            count("offre", [{ key: "IMMEUBLEs", constraint_type: "contains", value: id }]).catch(() => 0),
          ]);
          countsByIm.set(id, { prop, vis, off });
        }),
      );
    }
  }

  /* Les RÉFÉRENCES DE SECTEUR de chaque bien : prix au m² et rendement.

     MAV : « c'est l'écart du dernier prix (donc en gros si c'est l'estimation,
     ou le prix voulu par le client ou le prix du dossier ou le prix après
     baisse de prix) vs secteur ». Autrement dit le numérateur est le prix du
     JOUR, quelle qu'en soit l'origine, et la référence est le SECTEUR.

     Le prix du jour n'a pas besoin d'être reconstitué : `prix_hai_m2` sur la
     fiche immeuble suit `prix_hai` — vérifié sur les 680 biens actifs qui
     portent les deux, zéro divergence.

     La référence de secteur, elle, est relevée à chaque mouvement de prix dans
     `bo_prix` (`in_ref_prix`, aux côtés du motif : « Prix estimé », « Baisse de
     prix », « Prix de commercialisation »…) et à chaque estimation
     (`ref_prix_all`). On garde la plus récente des deux : un bien dont le prix
     a bougé après la dernière estimation a un relevé de secteur plus frais que
     celle-ci.

     Deux requêtes groupées pour toutes les cartes affichées, jamais une par
     carte, et paginées à l'en-tête `Range` : PostgREST plafonne une réponse à
     1 000 lignes quoi qu'on écrive dans `limit`, et une liste tronquée qui a
     l'air complète est le pire des défauts (leçon du lot « relances »). */
  type RefSecteur = { prixM2?: number; prixM2Le?: string; renta?: number; rentaLe?: string };
  const refByIm = new Map<string, RefSecteur>();
  if (USE_SB && ims.length > 0) {
    const idList = ims.map((i) => `"${i._id}"`).join(",");

    const lire = async (chemin: string) => {
      const out: Record<string, string | undefined>[] = [];
      for (let d = 0; d < 40000; d += 1000) {
        const res = await fetch(`${SB_URL}/rest/v1/${chemin}`, {
          headers: {
            apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY!}`,
            Range: `${d}-${d + 999}`, "Range-Unit": "items",
          },
          cache: "no-store",
        }).catch(() => null);
        if (!res?.ok) break;
        const lot = (await res.json()) as Record<string, string | undefined>[];
        out.push(...lot);
        if (lot.length < 1000) break;
      }
      return out;
    };

    /* Un prix de secteur sous 100 €/m² est une faute de saisie, pas un marché :
       à Poincy la référence vaut 1 €/m², ce qui affichait +99 600 %. */
    const prixSecteur = (v: unknown) => {
      const x = Number(v);
      return Number.isFinite(x) && x >= 100 ? x : undefined;
    };
    const poser = (im: string | undefined, le: string, ref: unknown) => {
      const v = prixSecteur(ref);
      if (!im || v === undefined) return;
      const vu = refByIm.get(im) ?? {};
      if (vu.prixM2 !== undefined && le <= (vu.prixM2Le ?? "")) return;
      refByIm.set(im, { ...vu, prixM2: v, prixM2Le: le });
    };

    const [mouvements, estimations] = await Promise.all([
      lire(`bo_prix?select=im:data->>in_IMMEUBLE,ref:data->>in_ref_prix,cd:data->>Created Date`
        + `&data->>in_IMMEUBLE=in.(${idList})&data->>in_ref_prix=not.is.null&order=id`),
      lire(`bo_estimation?select=im:data->>IMMEUBLE,rp:data->>ref_prix_all,rr:data->>ref_renta_all,cd:data->>Created Date`
        + `&data->>IMMEUBLE=in.(${idList})&order=id`),
    ]);

    for (const r of mouvements) poser(r.im, String(r.cd ?? ""), r.ref);
    for (const r of estimations) {
      poser(r.im, String(r.cd ?? ""), r.rp);
      /* `ref_renta_all` = rendement du secteur au moment de l'estimation.
         854 estimations sur 858 le portent, mais 22 valent 0 et 3 dépassent
         20 % : une saisie manquante ou une virgule mal placée. Hors de la
         fourchette 2–20 %, on ne colore pas — mieux vaut pas de couleur
         qu'une couleur fausse. */
      const rr = Number(r.rr);
      if (!r.im || !Number.isFinite(rr) || rr < 2 || rr > 20) continue;
      const le = String(r.cd ?? "");
      const vu = refByIm.get(r.im) ?? {};
      if (vu.renta !== undefined && le <= (vu.rentaLe ?? "")) continue;
      refByIm.set(r.im, { ...vu, renta: rr, rentaLe: le });
    }
  }

  const mkCard = (im: Record<string, unknown>): KCard => {
    const id = im._id as string;
    const st = statutOf(im);
    const suivi = suiviByIm.get(id);
    const enAttente = im.standby_Statut !== "Traité" && !!im.standby_Statut;
    const ville = `${im.adresse_ville ?? ""} (${im.adresse_dpt ?? ""})`;
    const adresse = [im.adresse_numero_rue, im.adresse_rue].filter(Boolean).join(" ");
    const photo = typeof im.photo_main_compressed === "string" && im.photo_main_compressed.length > 0;
    const mandat = mandatByIm.get(id);
    const offre = offreByIm.get(id);

    const card: KCard = {
      id,
      ville,
      /* #551 : « Paris 11ème » plutôt que « Paris (75) » ; l'adresse au survol. */
      villeNom: villeArrondissement(im.adresse_ville, im.adresse_zipcode) ?? (String(im.adresse_ville ?? "") || "Ville inconnue"),
      dpt: villeArrondissement(im.adresse_ville, im.adresse_zipcode) ? undefined : String(im.adresse_dpt ?? "") || undefined,
      lot: typeof im.lot_de === "string" && im.lot_de ? String(im.lot_libelle ?? "Lot") : undefined,
      lotDe: typeof im.lot_de === "string" && im.lot_de ? im.lot_de : undefined,
      contact: contactLabel(contacts.get(im.PROPRIETAIRE as string)),
      adresse,
      photo,
      /* #154 — « la photo de Bordeaux ne s'affiche pas dans les miniatures du
         dashboard alors qu'elle s'affiche dans les photos du bien ». L'URL
         était fabriquée à la main ici, et ne connaissait que les photos
         Bubble : une photo déposée depuis le nouveau BO est rangée dans notre
         coffre et s'écrit « storage:… », que `?u=` ne sait pas lire. On passe
         par le même aiguillage que partout ailleurs. */
      photoUrl: photo ? photoProxy(im.photo_main_compressed) : undefined,
      // La façade en vue de rue n'est plus chargée depuis Google à
      // l'affichage : elle a été capturée une fois et rangée dans le coffre,
      // donc elle arrive par `photoUrl` comme n'importe quelle photo. Le
      // drapeau sert seulement à la signaler « à remplacer ».
      facadeRue: estFacadeRue(im.photo_main_compressed),
      rv: (tous || vueVictoire) && parId.has(String(im.AGENT ?? "")),
      rvText: parId.get(String(im.AGENT ?? ""))?.initials,
      rvCouleur: parId.get(String(im.AGENT ?? ""))?.color,
      history: !!suivi,
      victoire: (() => {
        const v = im.victoire as Victoire | undefined;
        const pv = pastilleVictoire(v);
        return pv ? { ...pv, enCours: v?.etat === "en_cours" } : undefined;
      })(),
      statutNum: statutOf(im),
      contactId: typeof im.PROPRIETAIRE === "string" ? (im.PROPRIETAIRE as string) : undefined,
      contactInfo: (() => {
        const p = contacts.get(im.PROPRIETAIRE as string);
        if (!p) return undefined;
        const liste = (k: string) => (Array.isArray(p[k]) ? (p[k] as unknown[]).length : 0);
        return {
          nom: `${p["prénom"] ?? ""} ${p.nom ?? ""}`.trim(),
          type: Array.isArray(p.Types) ? String(p.Types[0] ?? "") : undefined,
          tel: typeof p.portable_formatted === "string" ? p.portable_formatted
            : typeof p.portable === "string" ? p.portable
            : typeof p.fixe_formatted === "string" ? p.fixe_formatted : undefined,
          email: typeof p.email === "string" ? p.email : undefined,
          nbImmeubles: liste("IMMEUBLES"),
          nbRecherches: liste("RECHERCHEs"),
          note: gradeOf(p),
          estAgent: estAgentContact(p),
          initiales: initialsOf(p.SUIVI),
          initialesCouleur: couleurOf(p.SUIVI),
        };
      })(),
      objet: `${im.adresse_ville ?? ""} - ${[im.adresse_numero_rue, im.adresse_rue].filter(Boolean).join(" ")}`,
      historique: (suivisParIm.get(id) ?? []).slice(0, 6).map((s2) => ({
        date: dmy(s2.date_start ?? s2["Created Date"]) ?? "",
        motif: String(s2.Motif_standby ?? s2.Type ?? ""),
        note: typeof s2.notes === "string" ? (s2.notes as string).slice(0, 160) : "",
      })),
    };

    /* L'adresse complète part vers Google Maps ; le picto remplace le texte
       sur la carte (demande MAV). Sans voie ni ville, pas de lien : un plan
       ouvert sur « France » ne sert personne.

       Posé AVANT l'aiguillage « en attente » : ce bloc s'exécutait après, et
       les cartes à réactiver sortaient donc sans plan ni pastilles — c'est le
       retour #349, « sur les immeubles à réactiver il faut également afficher
       le rendement et l'écart ». Un bien en pause reste un bien qu'on juge. */
    const adrPleine = [im.adresse_numero_rue, im.adresse_rue, im.adresse_zipcode, im.adresse_ville]
      .filter(Boolean).join(" ").trim();
    if (im.adresse_rue && im.adresse_ville) card.adresseComplete = adrPleine;

    /* Les pastilles de performance. On n'en pose aucune si le chiffre manque :
       une case vide se lirait comme un zéro. */
    const nb = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
    const renta = nb(im.fin_renta_ba);
    /* MAV (12/10) : « je veux que ce soit la potentielle qui soit affichée ».
       Le BO la calcule déjà (`fin_renta_bm`, rendement brut aux loyers de
       marché) ; à défaut on la refait depuis les loyers annuels, actuels et
       potentiels. Un bien entièrement loué au prix du marché a les deux égales. */
    const loyersAn = nb(im.fin_loyers_an);
    const loyersAnMax = nb(im.fin_loyers_an_max);
    const rentaPot = rentaPotentielle(im)
      ?? (renta !== undefined && loyersAn && loyersAnMax ? Math.round((renta * loyersAnMax / loyersAn) * 10) / 10 : undefined);
    /* L'occupation en % des lots : zéro est une vraie valeur (immeuble vide). */
    const occupation = typeof im.occupation_lots === "number" && Number.isFinite(im.occupation_lots) && im.occupation_lots >= 0
      ? Math.round(im.occupation_lots as number) : undefined;
    const ref = refByIm.get(id);

    /* Le prix au m² DU JOUR : celui de la fiche, qui suit le dernier prix
       posé, quelle qu'en soit l'origine. Le calcul de secours sert les huit
       biens qui ont un prix et une surface mais pas le champ dérivé. */
    const surface = nb(im.surface_carrez);
    const hai = nb(im.prix_hai);
    const prixM2 = nb(im.prix_hai_m2) ?? (hai && surface ? hai / surface : undefined);
    const ecartM2 = prixM2 !== undefined && ref?.prixM2 !== undefined
      ? Math.round((prixM2 / ref.prixM2 - 1) * 100)
      : undefined;

    /* Le rendement face à celui du secteur (demande MAV). L'écart est arrondi
       au dixième de point — la précision réellement affichée sur la pastille —
       pour qu'un bien annoncé « 6,5 % » contre un secteur à « 6,5 % » ne se
       colore pas sur une différence qu'on ne voit pas. */
    /* La couleur suit le chiffre AFFICHÉ, donc la potentielle quand on l'a. */
    const rentaAffichee = rentaPot ?? renta;
    const rentaEcart = rentaAffichee !== undefined && ref?.renta !== undefined
      ? Math.round((rentaAffichee - ref.renta) * 10) / 10
      : undefined;

    if (renta !== undefined || rentaPot !== undefined || occupation !== undefined || ecartM2 !== undefined) {
      card.perf = {
        renta,
        rentaPot,
        occupation,
        rentaRef: rentaAffichee !== undefined ? ref?.renta : undefined,
        rentaEcart,
        prixM2,
        prixM2Ref: ref?.prixM2,
        prixM2RefLe: ref?.prixM2Le ? dmy(ref.prixM2Le) : undefined,
        ecartM2,
      };
    }

    /* ---- La carte du 26/10 : ce que chaque étape montre ------------------ */
    const telProprio = card.contactInfo?.tel;
    if (st <= 2 && telProprio) card.tel = telProprio;
    if (st === 1) {
      const form = formByIm.get(id);
      const r = ilYa(im.date_contact_form ?? form?.date_start ?? form?.["Created Date"] ?? im["Created Date"]);
      if (r) card.recu = { texte: r.texte, retard: r.heures > 48 };
      if (typeof form?.notes === "string" && form.notes.trim()) card.descriptif = form.notes.trim();
    }
    if (st === 2) {
      const loyers = nb(im.fin_loyers_an) ?? nb(im.fin_loyers_an_max);
      const surf = nb(im.surface_carrez);
      card.loyerAn = loyers ? euros(loyers) : undefined;
      card.surface = surf ? `${Math.round(surf).toLocaleString("fr-FR")} m²` : undefined;
      /* MAV : « État locatif est manquant si j'ai pas les surfaces ou les
         loyers » ; les charges, dès qu'aucune n'est chiffrée. */
      card.manque = [
        ...(!loyers || !surf ? ["État locatif"] : []),
        /* #542 : des charges toutes refacturées aux locataires laissent 0 €
           non récupérable — c'est une valeur, pas un manque. Il ne manque
           que quand aucune ligne de charge n'existe. */
        ...(!nb(im.fin_charges_total) && !(Array.isArray(im.CHARGEs) && im.CHARGEs.length > 0) ? ["Charges"] : []),
      ];
    }

    if (enAttente && suivi) {
      const debut = new Date(String(suivi.date_start ?? suivi["Created Date"] ?? ""));
      const relance = typeof suivi.date_relance === "string" ? new Date(suivi.date_relance as string) : null;
      const total = relance ? relance.getTime() - debut.getTime() : 0;
      card.wait = {
        from: dmy(suivi.date_start ?? suivi["Created Date"]) ?? "",
        to: dmy(suivi.date_relance) ?? "",
        motif: String(suivi.Motif_standby ?? im.standby_Statut ?? ""),
        // Dans le BO la frise passe au rouge quand la date de relance est dépassée.
        late: relance ? relance.getTime() <= Date.now() : true,
        pct: total > 0
          ? Math.min(100, Math.max(0, Math.round(((Date.now() - debut.getTime()) / total) * 100)))
          : undefined,
      };
      card.prix = euros(im.prix_hai);
      card.action = { label: "Réactiver", kind: "green" };
      card.pastille = { texte: card.wait.motif || "En attente", ton: card.wait.late === false ? "or" : "rouge" };
      /* La flèche au milieu de la frise déroule le dernier suivi (retour #349 :
         « quand on clique sur la flèche vers le bas ça devrait afficher le
         dernier suivi […]. Là actuellement ça ouvre la fiche »). Le texte doit
         donc voyager jusqu'à la carte, ce qu'il ne faisait pas. */
      if (typeof suivi.notes === "string" && suivi.notes.trim()) {
        card.noteComplete = suivi.notes as string;
      }
      return card;
    }

    // Chip date + note = dernier ÉCHANGE (le formulaire est le descriptif).
    const echange = echangeByIm.get(id);
    if (echange && typeof echange.notes === "string" && echange.notes) {
      card.date = dmy(echange.date_start ?? echange["Created Date"]);
      card.note = (echange.notes as string).split("\n")[0];
      card.noteComplete = echange.notes as string;
      card.chevron = true;
    } else if (st !== 1 && suivi && typeof suivi.notes === "string" && suivi.notes) {
      /* Un bien plus avancé dont le seul suivi est son formulaire : on le
         montre tel quel, comme avant. */
      card.date = dmy(suivi.date_start ?? suivi["Created Date"]);
      card.note = (suivi.notes as string).split("\n")[0];
      card.noteComplete = suivi.notes as string;
      card.chevron = true;
    } else if (im.date_last_est) {
      card.date = dmy(im.date_last_est);
      card.estimation = true;
    }

    // Statut mandat (cartes commercialisation).
    if ([4, 5, 6].includes(st) && mandat) {
      const ms = String(mandat.Statut ?? "");
      if (ms === "Expiré") card.statusMandat = "Mandat expiré";
      else if (ms === "Attente signature" || ms === "A signer") card.statusMandat = "Mandat à signer";
      else if (ms === "A rédiger") card.statusMandat = "Mandat à rédiger";
    }

    if (st >= 3 && st <= 11) card.prix = euros(im.prix_hai);

    /* Les compteurs propositions / visites / offres servent la
       commercialisation (5-6). Sous offre, la carte n'a plus que ses boutons,
       le suivi et « Programmer le compromis » (#573) ; ils comptent encore
       pour la pastille. */
    const compteurs = [5, 6, 7].includes(st) ? countsByIm.get(id) ?? { prop: 0, vis: 0, off: 0 } : undefined;
    if (st === 5 || st === 6) card.counts = compteurs;

    if (st >= 7 && st <= 10) {
      card.fee = keur(offre?.honos_ht);
      card.prix = euros(offre?.prix_hai ?? im.prix_hai);
    }

    card.pastille = statutCarte(st, {
      echange: echangeByIm.get(id),
      recuRetard: card.recu?.retard,
      manque: card.manque,
      derniereActivite: [echangeByIm.get(id)?.date_start ?? echangeByIm.get(id)?.["Created Date"], im.date_last_est]
        .map((v) => (typeof v === "string" ? v : "")).sort().pop() || undefined,
      mandat: mandat ? String(mandat.Statut ?? "") : undefined,
      dossier: avecDossier.has(id),
      counts: compteurs,
    });

    if (st === 1) card.action = { label: "Contacté", next: 2 };
    else if (st === 2) card.action = { label: "Estimer", next: 3 };
    else if (st === 3) card.action = { label: "OK pour vendre", next: 4 };
    else if (st === 7 || st === 8) card.action = { label: "Programmer le compromis", next: 9 };

    return card;
  };

  const byStatut = (sts: number[]) => ims.filter((i) => sts.includes(statutOf(i)));
  const cardsOf = (sts: number[]) => byStatut(sts).map(mkCard);

  const mkCol = (key: string, titre: string, icon: KCol["icon"], sts: number[], fee?: number): KCol => {
    const cards = cardsOf(sts);
    return {
      key,
      titre,
      icon,
      count: cards.length,
      fee: fee !== undefined && fee > 0 ? `${Math.round(fee / 1000)} k€ HT` : undefined,
      cards,
    };
  };

  /* La pastille des colonnes et le récapitulatif de VENTES : la part de celui
     dont on lit le tableau de bord (#574). La pastille à côté du prix, sur la
     carte, garde les honoraires de l'affaire entière. */
  const honosOf = (sts: number[]) => byStatut(sts).reduce((s, im) => s + montantVu(im), 0);

  const honosPipeline = honosOf([7, 8, 9, 10]);
  const honosVendus = honosOf([11]);
  const nVentes = byStatut([7, 8, 9, 10, 11]).length;

  const blocs: KBloc[] = [
    {
      key: "prospects",
      titre: "PROSPECTS",
      icon: "in",
      nred: byStatut([1, 2, 3]).filter((i) => i.standby_Statut === "En attente").length,
      nsq: byStatut([1, 2, 3]).length,
      openDefault: true,
      cols: [
        mkCol("formulaires", "Formulaires a traiter", "form", [1]),
        mkCol("a-estimer", "Immeubles a estimer", "building", [2]),
        mkCol("a-transformer", "A transformer", "flame", [3]),
      ],
    },
    {
      key: "commercialisations",
      titre: "COMMERCIALISATIONS",
      icon: "megaphone",
      nred: byStatut([4, 5, 6]).filter((i) => i.standby_Statut === "En attente").length,
      nsq: byStatut([4, 5, 6]).length,
      openDefault: false,
      cols: [
        mkCol("preparation", "Preparation mandat et dossier", "pdf", [4]),
        mkCol("clients-ab", "Commercialises aux clients A et B", "spread", [5]),
        mkCol("tous-clients", "Commercialises a tous les clients", "globe", [6]),
      ],
    },
    {
      key: "ventes",
      titre: "VENTES",
      icon: "flag",
      nred: 0,
      nsq: nVentes,
      ventes: {
        left: `${Math.round(honosVendus / 1000)} k€ HT`,
        right: `${Math.round(honosPipeline / 1000)} k€ HT`,
        pctGreen: honosPipeline + honosVendus > 0 ? Math.max(1.5, (100 * honosVendus) / (honosVendus + honosPipeline)) : 1.5,
      },
      openDefault: false,
      cols: [
        mkCol("offres-acceptees", "Offres acceptees", "tool", [7, 8], honosOf([7, 8])),
        mkCol("compromis", "Compromis signes", "bank", [9, 10], honosOf([9, 10])),
        mkCol("vendus", `Vendus en ${new Date().getFullYear()}`, "flag", [11]),
      ],
    },
  ];

  return {
    blocs,
    agentSlug,
    agentName: tous ? "tous les agents" : vueVictoire ? "Victoire Vauclair" : agent.name,
    // Retour #58 : le badge « En cours » ne compte que les vignettes rouges —
    // les biens mis en attente dont l'échéance est passée sans nouveau suivi.
    // Le reste du flux n'est pas une alerte, il n'a rien à faire au compteur.
    enCours: imsAgent.filter(
      (i) => String(i.standby_Statut ?? "Traité") !== "Traité" && !enAttenteIds.has(i._id as string),
    ).length,
    enAttente: enAttenteIds.size,
    cartes: vue === "parc" ? ims.map(mkCard) : undefined,
    honosVente: vue === "parc" ? Object.fromEntries(enVente.flatMap((im) => {
      const id = String(im._id);
      const o = offreByIm.get(id);
      const honos = typeof o?.honos_ht === "number" ? (o.honos_ht as number) : 0;
      if (!honos) return [];
      const r = (statutOf(im) === 11 && repartitionVendue.get(id))
        || repartir({ honos, agentAffaire: agentAffaireDe(id), agentAcheteur: agentAcheteurDe(o), estAgentCo, cumuls });
      return [[id, { total: honos, agence: r.agence, parts: Object.fromEntries(r.parts) }]];
    })) : undefined,
    agentsCo: vue === "parc" ? [...agentsCo].filter((x): x is string => !!x) : undefined,
  };
}

/* ===================== Fiche Bien ===================== */

/** Une chaîne non vide, ou rien. Utilitaire des facettes de liste. */
const S2 = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
/** « 28/09/26 » depuis une date ISO, ou rien. */
/** La date du dernier retour du client sur une proposition, tous canaux confondus (ISO). */
function dernierRetour(p: Record<string, unknown>): string | undefined {
  let max = 0;
  for (const k of ["commentaire_le", "retour_sms_le", "rcs_dossier_le", "rcs_interesse_le", "rcs_visite_le", "site_repondu_le"]) {
    const t = typeof p[k] === "string" ? Date.parse(p[k] as string) : NaN;
    if (Number.isFinite(t) && t > max) max = t;
  }
  return max ? new Date(max).toISOString() : undefined;
}

const jjmmaaOuDmy = (v: unknown) => {
  const d = typeof v === "string" ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : undefined;
};

const rangLot = (l: Record<string, unknown>) =>
  typeof l.ordre === "number" ? (l.ordre as number) : Number(l.numero ?? 0);

export const photoProxy = (u?: unknown) =>
  typeof u === "string" && u
    ? u.startsWith("storage:")
      ? `/api/photo?s=${encodeURIComponent(u.slice("storage:".length))}`
      : `/api/photo?u=${encodeURIComponent(u.replace(/^\/\//, "https://"))}`
    : undefined;

export type BienData = {
  im: Record<string, unknown>;
  ville: string;
  adresse: string;
  /** Numéro, rue, code postal et ville : le survol de la ville (#551). */
  adresseComplete: string;
  photoUrl?: string;
  /** La photo principale est une capture Street View, à remplacer. */
  facadeRue?: boolean;
  prix?: string;
  statut: string;
  standby?: string;
  agentInitials: string;
  /** Nom complet et portable de l'agent qui suit la fiche : la signature du
   *  mail d'estimation les porte plutôt que des initiales (retour #280). */
  agentNom?: string;
  agentTel?: string;
  /** Les agents (nom, portable), pour signer au nom de l'agent du MANDAT
   *  quand ce n'est pas celui de la fiche (MAV, 16/11). */
  equipe: { id: string; nom: string; tel?: string }[];
  proprietaire?: Record<string, unknown>;
  /** Tous les propriétaires (#489) : le principal en tête, puis les indivisaires. */
  proprietaires: Record<string, unknown>[];
  /** Les sociétés des propriétaires, et celle qui détient le bien. */
  societesProprietaires: SocieteNommee[];
  societeDetentrice?: SocieteNommee;
  autresBiens: { id: string; label: string; statut: string }[];
  suivis: {
    date?: string;
    canal?: string;
    type?: string;
    notes?: string;
    motif?: string;
    relance?: string;
  }[];
  lots: Record<string, unknown>[];
  parcelles: Record<string, unknown>[];
  /** Historique des prix (bo_prix), le plus récent en tête. */
  prixHisto: Record<string, unknown>[];
  /** Typologies de lot ajoutées à la main par les agents (retour #22). */
  typologies: { destination: string; label: string }[];
  /** Adresse géocodée (type Bubble « adresse ») : geo.lat / geo.lng / maps_url. */
  adr: Record<string, unknown> | null;
  /** Les fiches de lots mis en vente à part depuis cet immeuble (§7.11, étape 2). */
  lotsEnVente: FicheLot[];
  /** Les offres des tiers sur ces fiches de lots : la re-notification du locataire en dépend (lot C3). */
  offresTiers: OffreTiers[];
  /** Pour une fiche de lot : l'immeuble dont elle vient. */
  immeubleParent?: { id: string; adresse: string; statut: string };
  secteur: Record<string, unknown> | null;
  baux: Record<string, unknown>[];
  locataires: Record<string, unknown>[];
  charges: Record<string, unknown>[];
  composants: Record<string, unknown>[];
  travaux: Record<string, unknown>[];
  photos: {
    id: string;
    /** Vignette (600 px) pour les grilles. */
    url?: string;
    /** Plein format (2200 px) pour l'agrandissement et le dossier. */
    urlPleine?: string;
    type?: string;
    /** Lot associé, quand `type` vaut « Lot ». */
    lotId?: string;
    ordre: number;
    /** Part dans le dossier de vente. */
    dossier: boolean;
    /** Retour #407 — pour une photo en portrait : bandes noires (défaut) ou
     *  zoom par le milieu, au choix de l'agent, photo par photo. */
    cadrage?: "bandes" | "zoom";
    annonce: boolean;
    estimation: boolean;
  }[];
  /** Les plans (onglet Plans, MAV 11/12), dans l'ordre de l'onglet. */
  plans: Plan[];
  documents: Record<string, unknown>[];
  estimations: Record<string, unknown>[];
  mandats: Record<string, unknown>[];
  dossiers: Record<string, unknown>[];
  propositions: { total: number; rows: Record<string, unknown>[] };
  visites: Record<string, unknown>[];
  offres: Record<string, unknown>[];
};

/** Les propriétaires d'un immeuble (#489) : le principal `PROPRIETAIRE`, que
 *  Bubble connaît, en tête, puis les indivisaires de `PROPRIETAIREs`. */
export function proprietairesDe(im: Record<string, unknown>): string[] {
  const autres = Array.isArray(im.PROPRIETAIREs) ? (im.PROPRIETAIREs as unknown[]).map(S2) : [];
  return [...new Set([S2(im.PROPRIETAIRE), ...autres].filter((x): x is string => !!x))];
}

/** Les immeubles que possèdent ces contacts, comme principal ou indivisaire. */
async function immeublesDesProprietaires(ids: string[]): Promise<Record<string, unknown>[]> {
  const champs = ["adresse_ville", "adresse_numero_rue", "adresse_rue", "Statut", "Modified Date", "archived"];
  const listes = await Promise.all([
    fetchAll("immeuble", [{ key: "PROPRIETAIRE", constraint_type: "in", value: ids }], 60, undefined, champs).catch(() => []),
    ...ids.map((pid) =>
      fetchAll("immeuble", [{ key: "PROPRIETAIREs", constraint_type: "contains", value: pid }], 60, undefined, champs).catch(() => [])),
  ]);
  const vus = new Map<string, Record<string, unknown>>();
  for (const l of listes) for (const im of l) vus.set(String(im._id), im);
  return [...vus.values()];
}

/**
 * Les offres faites sur des fiches de lots (vente au détail), avec les lots de
 * l'immeuble que chaque fiche vend : comparées au prix notifié au locataire,
 * elles disent s'il faut le notifier à nouveau (lot C3, 24/12).
 */
export async function offresTiersDesFiches(fiches: { id: string; lotsOrigine: string[] }[]): Promise<OffreTiers[]> {
  const lignes = await Promise.all(fiches.map((f) =>
    fetchAll("offre", [{ key: "IMMEUBLEs", constraint_type: "contains", value: f.id }], 50, undefined, ["Statut", "prix_nv", "Created Date"])
      .then((rows) => rows.map((o): OffreTiers => ({
        ficheId: f.id, lotsOrigine: f.lotsOrigine,
        prixNv: typeof o.prix_nv === "number" ? o.prix_nv : Number(o.prix_nv) || 0,
        statut: String(o.Statut ?? ""),
        le: typeof o["Created Date"] === "string" ? o["Created Date"].slice(0, 10) : undefined,
      })))
      .catch(() => [] as OffreTiers[])));
  return lignes.flat();
}

export async function getBien(id: string): Promise<BienData | null> {
  if (!TOKEN && !USE_SB) return null;

  const one = await bq("immeuble", { constraints: [{ key: "_id", constraint_type: "equals", value: id }], limit: 1 });
  const im = one.results[0];
  if (!im) return null;
  /* Vente par lot (§7.11) : les fiches de lots nées de cet immeuble, et, pour
     une fiche de lot, l'immeuble d'où elle vient. Lancées ici, attendues à la fin. */
  const lotsEnVenteP = fetchAll("immeuble", [{ key: "lot_de", constraint_type: "equals", value: id }], 300, undefined,
    ["Statut", "prix_hai", "lot_libelle", "lots_origine", "archived"]).catch(() => []);
  const parentId = typeof im.lot_de === "string" ? im.lot_de : "";
  const parentP = parentId
    ? fetchAll("immeuble", [{ key: "_id", constraint_type: "equals", value: parentId }], 1, undefined,
      ["Statut", "adresse_numero_rue", "adresse_rue", "adresse_ville"]).catch(() => [])
    : Promise.resolve([] as Record<string, unknown>[]);

  const chargeIds = Array.isArray(im.CHARGEs) ? (im.CHARGEs as string[]) : [];
  const parcelleIds = Array.isArray(im.PARCELLEs) ? (im.PARCELLEs as string[]) : [];
  const [suivisR, lots, baux, locataires, chargesById, chargesByIm, parcelles, secteur, adresses, typologies, composants, travaux, photos, documents, estimations, mandats, dossiers, propositions, visites, offres, prixHisto] =
    await Promise.all([
      fetchAll("suivi", [{ key: "IMMEUBLEs", constraint_type: "contains", value: id }], 100).catch(() => []),
      fetchAll("lot", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 250),
      fetchAll("bail", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 100).catch(() => []),
      fetchAll("locataire", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 100).catch(() => []),
      chargeIds.length
        ? fetchAll("charge", [{ key: "_id", constraint_type: "in", value: chargeIds }], 100).catch(() => [])
        : Promise.resolve([] as Record<string, unknown>[]),
      fetchAll("charge", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 100).catch(() => []),
      parcelleIds.length
        ? fetchAll("parcelle", [{ key: "_id", constraint_type: "in", value: parcelleIds }], 50).catch(() => [])
        : Promise.resolve([] as Record<string, unknown>[]),
      getPrixSecteur(id),
      fetchAll("adresse", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 2).catch(() => []),
      getTypologies(),
      fetchAll("composant", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 50).catch(() => []),
      fetchAll("travaux", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 50).catch(() => []),
      fetchAll("photo", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 300).catch(() => []),
      fetchAll("app_document", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 60).catch(() => []),
      fetchAll("estimation", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 50),
      fetchAll("mandat", [{ key: "IMMEUBLEs", constraint_type: "contains", value: id }], 50),
      fetchAll("dossier", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 50).catch(() => []),
      /* #604 : les plus récentes d'abord. Sans tri, les dix montrées étaient
         dix quelconques : une proposition qu'on venait de créer n'y figurait
         pas, et l'on croyait qu'il fallait recharger la page. */
      bq("proposition", { constraints: [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], limit: 10, sort: "Created Date", desc: true }),
      fetchAll("visite", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 50),
      fetchAll("offre", [{ key: "IMMEUBLEs", constraint_type: "contains", value: id }], 50),
      // Historique des prix : chaque changement laisse une ligne (#93).
      fetchAll("prix", [{ key: "in_IMMEUBLE", constraint_type: "equals", value: id }], 60).catch(() => []),
    ]);

  /* Perf n° 4 (24/09) : le propriétaire, ses autres biens et la liste des
     agents ne dépendent que de la fiche, déjà lue — ils partent ensemble. */
  /* Retour #489 : un bien a un propriétaire principal (celui que Bubble
     connaît) et, en indivision, d'autres — tous des personnes physiques. Il
     peut en plus être détenu par une société, choisie parmi les leurs. */
  const idsProprios = proprietairesDe(im);
  const idSociete = S2(im.SOCIETE_PROPRIETAIRE);
  const [fichesProprios, autresBruts, tousAgents, societesProprietaires, societeDetentrice] = await Promise.all([
    idsProprios.length
      ? fetchAll("contact", [{ key: "_id", constraint_type: "in", value: idsProprios }], 20).catch(() => [])
      : Promise.resolve([] as Record<string, unknown>[]),
    idsProprios.length ? immeublesDesProprietaires(idsProprios) : Promise.resolve([] as Record<string, unknown>[]),
    loadInitials().then(() => agents()),
    idsProprios.length
      ? societesDeContacts(idsProprios).then(nommerSocietes).catch(() => [] as SocieteNommee[])
      : Promise.resolve([] as SocieteNommee[]),
    idSociete
      ? lireSociete(idSociete).then((s) => (s ? nommerSocietes([s]) : [])).then((l) => l[0]).catch(() => undefined)
      : Promise.resolve(undefined),
  ]);
  const proprietaires = idsProprios
    .map((pid) => fichesProprios.find((c) => String(c._id) === pid))
    .filter((c): c is Record<string, unknown> => !!c);
  const proprietaire = proprietaires.find((c) => String(c._id) === S2(im.PROPRIETAIRE)) ?? proprietaires[0];
  const autres = proprietaires.length ? autresBruts : [];
  const agentEntry = tousAgents.find((a) => a.id === im.AGENT);

  return {
    im,
    ville: villeArrondissement(im.adresse_ville, im.adresse_zipcode)
      ?? `${im.adresse_ville ?? ""} (${im.adresse_zipcode ?? im.adresse_dpt ?? ""})`,
    adresse: [im.adresse_numero_rue, im.adresse_rue].filter(Boolean).join(" "),
    adresseComplete: adresseComplete(im.adresse_numero_rue, im.adresse_rue, im.adresse_zipcode, im.adresse_ville),
    photoUrl: photoProxy(im.photo_main_compressed),
    facadeRue: estFacadeRue(im.photo_main_compressed),
    prix: euros(im.prix_hai),
    statut: String(im.Statut ?? "").replace(/^\d+ - /, ""),
    standby: typeof im.standby_Statut === "string" ? im.standby_Statut : undefined,
    agentInitials: agentEntry?.initials ?? "FI",
    agentNom: agentEntry?.name || undefined,
    agentTel: agentEntry?.tel || undefined,
    equipe: tousAgents.map((a) => ({ id: a.id, nom: a.name, tel: a.tel || undefined })),
    proprietaire,
    proprietaires,
    societesProprietaires,
    societeDetentrice,
    autresBiens: autres
      .filter((a) => a._id !== id)
      .map((a) => ({
        id: a._id as string,
        label: `${a.adresse_ville ?? ""} — ${[a.adresse_numero_rue, a.adresse_rue].filter(Boolean).join(" ")}`,
        statut: String(a.Statut ?? "").replace(/^\d+ - /, ""),
      })),
    suivis: [...suivisR]
      .sort((a, b) => String(b["Created Date"]).localeCompare(String(a["Created Date"])))
      .map((s) => ({
        date: dmy(s.date_start ?? s["Created Date"]),
        canal: Array.isArray(s.Canals) ? String(s.Canals[0] ?? "") : undefined,
        type: typeof s.Type === "string" ? s.Type : undefined,
        notes: typeof s.notes === "string" ? s.notes : undefined,
        motif: typeof s.Motif_standby === "string" ? s.Motif_standby : undefined,
        relance: dmy(s.date_relance),
      })),
    // L'agent peut réordonner les lignes à la souris (#82) : `ordre` prime,
    // le numéro de lot reste le repère par défaut.
    lots: [...lots].sort((a, b) => rangLot(a) - rangLot(b)),
    parcelles,
    prixHisto: [...prixHisto].sort((a, b) =>
      String(b["Created Date"] ?? "").localeCompare(String(a["Created Date"] ?? "")),
    ),
    adr: adresses[0] ?? null,
    lotsEnVente: (await lotsEnVenteP).map(ficheLotDe),
    offresTiers: await offresTiersDesFiches((await lotsEnVenteP).map(ficheLotDe).filter((f) => !f.archivee)),
    immeubleParent: await parentP.then(([p]) => (p ? {
      id: String(p._id),
      adresse: [[p.adresse_numero_rue, p.adresse_rue].filter(Boolean).join(" "), p.adresse_ville].filter(Boolean).join(", "),
      statut: String(p.Statut ?? ""),
    } : undefined)),
    typologies,
    secteur,
    baux: [...baux].sort((a, b) => String(b["Created Date"]).localeCompare(String(a["Created Date"]))),
    locataires: [...locataires].sort((a, b) => String(a.formatted_name ?? "").localeCompare(String(b.formatted_name ?? ""))),
    charges: [...chargesById, ...chargesByIm.filter((c) => !chargesById.some((d) => d._id === c._id))]
      .sort((a, b) => String(a["Created Date"]).localeCompare(String(b["Created Date"]))),
    composants,
    travaux,
    // La principale d'abord, puis le rang saisi au glisser-déposer (#95).
    /* Les plans (MAV, 11/12) sont rangés comme des photos mais vivent à part :
       ni galerie, ni pages Photos du dossier, ni annonces. */
    photos: [...photos]
      .filter((p) => p.Type !== TYPE_PLAN)
      .sort((a, c) =>
        (a.Type === "Principale" ? 0 : 1) - (c.Type === "Principale" ? 0 : 1) ||
        (Number(a.order ?? 0) || 0) - (Number(c.order ?? 0) || 0) ||
        String(a["Created Date"] ?? "").localeCompare(String(c["Created Date"] ?? "")),
      )
      .map((p) => ({
        id: p._id as string,
        /* Dans les photos venues de Bubble, `compressed` est souvent un
           booléen (true / false), pas une adresse : le prendre tel quel
           laissait la vignette sans image. */
        url: photoProxy(typeof p.compressed === "string" && p.compressed ? p.compressed : p.image),
        urlPleine: photoProxy(p.image ?? p.compressed),
        type: typeof p.Type === "string" ? (p.Type as string) : undefined,
        lotId: typeof p.LOT === "string" ? (p.LOT as string) : undefined,
        ordre: Number(p.order ?? 0) || 0,
        dossier: p.show_in_doss === true,
        cadrage: p.doss_cadrage === "zoom" ? "zoom" : undefined,
        annonce: p.show_in_ann === true,
        estimation: p.show_in_est === true,
      })),
    plans: ordonnerPlans(photos.filter((p) => p.Type === TYPE_PLAN).map((p): Plan => ({
      id: p._id as string,
      url: photoProxy(typeof p.compressed === "string" && p.compressed ? p.compressed : p.image),
      urlPleine: photoProxy(p.image ?? p.compressed),
      legende: typeof p.legende === "string" ? p.legende : undefined,
      genre: p.plan_genre === "etage" || p.plan_genre === "lot" || p.plan_genre === "autre" ? p.plan_genre : undefined,
      niveau: typeof p.plan_niveau === "string" ? p.plan_niveau : undefined,
      lotId: typeof p.LOT === "string" ? (p.LOT as string) : undefined,
      largeur: typeof p.largeur === "number" ? p.largeur : undefined,
      hauteur: typeof p.hauteur === "number" ? p.hauteur : undefined,
      ordre: Number(p.order ?? 0) || 0,
    }))),
    documents: [...documents].sort((a, b) => String(b["Created Date"]).localeCompare(String(a["Created Date"]))),
    estimations: [...estimations].sort((a, b) => String(b["Created Date"]).localeCompare(String(a["Created Date"]))),
    mandats: [...mandats].sort((a, b) => String(b["Created Date"]).localeCompare(String(a["Created Date"]))),
    dossiers: [...dossiers].sort((a, b) => Number(b.version ?? 0) - Number(a.version ?? 0)),
    propositions: { total: propositions.remaining + propositions.results.length, rows: propositions.results },
    visites: [...visites].sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? ""))),
    offres: await (async () => {
      /* Retour #648 (MAV, 02/12) : « il faut que j'aie l'acquéreur, que je
         puisse voir son nom et cliquer sur sa fiche ». L'offre ne porte que
         l'identifiant (`ACHETEURs`) : on y joint sa vignette. */
      const premierAcq = (o: Record<string, unknown>) => (Array.isArray(o.ACHETEURs) ? String(o.ACHETEURs[0] ?? "") : "");
      const acq = await contactMap(offres.map(premierAcq)).catch(() => new Map<string, Record<string, unknown>>());
      return [...offres]
        .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")))
        .map((o) => {
          const c = acq.get(premierAcq(o));
          if (!c) return o;
          const civ = S2(c["Civilité"]);
          const prenom = S2(c["prénom"]);
          const nomFamille = S2(c.nom)?.toUpperCase();
          return {
            ...o,
            _acheteur: {
              id: String(c._id),
              nom: [civ === "Monsieur" ? "M." : civ === "Madame" ? "Mme" : civ, prenom, nomFamille].filter(Boolean).join(" ") || S2(c.email) || "Acquéreur",
              prenom, nomFamille,
              tel: S2(c.portable_formatted) ?? S2(c.portable) ?? S2(c.fixe_formatted) ?? S2(c.fixe),
              email: S2(c.email),
              immeubles: Array.isArray(c.IMMEUBLES) ? c.IMMEUBLES.length : 0,
              recherches: Array.isArray(c.RECHERCHEs) ? c.RECHERCHEs.length : 0,
              note: S2(c.Note),
            },
          };
        });
    })(),
  };
}

/** Typologies de lot ajoutées par les agents, hors référentiel de base. */
export async function getTypologies(): Promise<{ destination: string; label: string }[]> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
  if (!key) return [];
  const r = await fetch(`${url}/rest/v1/bo_typologie?select=destination,label&order=label`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    cache: "no-store",
  }).catch(() => null);
  if (!r?.ok) return [];
  return (await r.json()) as { destination: string; label: string }[];
}

/** Dernier relevé « Prix du secteur » (type Bubble prix_secteur) pour un immeuble. */
export async function getPrixSecteur(immeubleId: string): Promise<Record<string, unknown> | null> {
  const r = await bq("prix_secteur", {
    constraints: [{ key: "0 - IMMEUBLE", constraint_type: "equals", value: immeubleId }],
    limit: 1,
    sort: "Modified Date",
    desc: true,
  }).catch(() => ({ results: [] as Record<string, unknown>[], remaining: 0 }));
  return r.results[0] ?? null;
}

/** La fiche complète d'un agent (photo, téléphone, poste) : le dossier
 *  d'estimation imprime son contact dédié en couverture. */
export async function getAgentFiche(id: string): Promise<Record<string, unknown> | null> {
  if (!id) return null;
  const r = await bq("agentfi", {
    constraints: [{ key: "_id", constraint_type: "equals", value: id }],
    limit: 1,
  }).catch(() => ({ results: [] as Record<string, unknown>[], remaining: 0 }));
  return r.results[0] ?? null;
}

/** Une estimation par id (pour la page imprimable). */
export async function getEstimation(id: string): Promise<Record<string, unknown> | null> {
  const r = await bq("estimation", {
    constraints: [{ key: "_id", constraint_type: "equals", value: id }],
    limit: 1,
  }).catch(() => ({ results: [] as Record<string, unknown>[], remaining: 0 }));
  return r.results[0] ?? null;
}

/**
 * Un mandat, son immeuble, et l'état locatif de cet immeuble.
 *
 * Les lots ne sont pas un supplément d'âme : depuis les retours #102 et #103,
 * l'onglet Objet est SERVI par eux (occupation, surfaces, descriptif légal).
 * Les charger ici évite que l'écran mandat aille les rechercher lui-même.
 */
export async function getMandat(id: string): Promise<{
  m: Record<string, unknown>;
  im: Record<string, unknown> | null;
  lots: Record<string, unknown>[];
  agent: Agent | null;
  /* Parcelles de l'immeuble (retour #202). Le mandat s'en sert pour savoir
     s'il doit verrouiller sa case cadastre : quand Emplacement les connaît,
     c'est lui qui fait foi ; quand il ne les connaît pas, le mandat les
     saisit et les lui renvoie. */
  parcelles: Record<string, unknown>[];
  /* Retour #296 — « l'histoire de pouvoir trouver les références cadastrales
     automatiquement, c'est ici que ce serait top aussi. » Le remplissage
     automatique interroge le cadastre sous un POINT : il lui faut donc les
     coordonnées de l'immeuble, que seule la fiche adresse porte. */
  geo: { lat: number; lon: number } | null;
  /** Cartes de visite des contacts cités, par identifiant (retour #205). */
  vignettes: Record<string, Vignette>;
  /** La société qui détient l'immeuble, s'il en désigne une (#489) : c'est
   *  elle qui signe, représentée par l'un de ses associés. */
  societeDetentrice: SocieteNommee | null;
  /** Les propriétaires de l'immeuble, principal en tête. */
  proprietaires: string[];
} | null> {
  const r = await bq("mandat", {
    constraints: [{ key: "_id", constraint_type: "equals", value: id }],
    limit: 1,
  }).catch(() => ({ results: [] as Record<string, unknown>[], remaining: 0 }));
  const m = r.results[0];
  if (!m) return null;
  const imId = Array.isArray(m.IMMEUBLEs) ? (m.IMMEUBLEs as string[])[0] : undefined;
  const [im, lots, tousAgents, adresses] = await Promise.all([
    imId
      ? bq("immeuble", { constraints: [{ key: "_id", constraint_type: "equals", value: imId }], limit: 1 })
          .then((x) => x.results[0] ?? null)
          .catch(() => null)
      : Promise.resolve(null),
    imId
      ? fetchAll("lot", [{ key: "IMMEUBLE", constraint_type: "equals", value: imId }], 200).catch(() => [])
      : Promise.resolve([] as Record<string, unknown>[]),
    agents().catch(() => [] as Agent[]),
    imId
      ? fetchAll("adresse", [{ key: "IMMEUBLE", constraint_type: "equals", value: imId }], 2).catch(() => [])
      : Promise.resolve([] as Record<string, unknown>[]),
  ]);
  const pointGeo = adresses[0]?.geo as { lat?: unknown; lng?: unknown } | undefined;
  const geo = typeof pointGeo?.lat === "number" && typeof pointGeo?.lng === "number"
    ? { lat: pointGeo.lat, lon: pointGeo.lng }
    : null;
  const lotsTries = [...lots].sort(
    (a, b) => (Number(a.numero) || 0) - (Number(b.numero) || 0),
  );
  const agent = tousAgents.find((a) => a.id === String(m.AGENT ?? "")) ?? null;
  const refsParcelles = Array.isArray(im?.PARCELLEs) ? (im.PARCELLEs as string[]) : [];
  const parcelles = refsParcelles.length
    ? await fetchAll("parcelle", [{ key: "_id", constraint_type: "in", value: refsParcelles }], 100)
      .catch(() => [] as Record<string, unknown>[])
    : [];
  /* Les fiches des mandants, pour la vignette du cartouche (retour #205). Les
     mandants sont stockés à plat sur le mandat ; ceux qui portent un contact
     rattaché ont droit à leur carte de visite. */
  const idsMandants = [
    // Modèle actuel : les mandants sont un tableau porté par le mandat.
    ...(Array.isArray(m.mandants)
      ? (m.mandants as Record<string, unknown>[]).map((x) => S2(x.contactId))
      : []),
    // Repli hérité de Bubble : les contacts sont dans `MANDANTs`, par position.
    ...(Array.isArray(m.MANDANTs) ? (m.MANDANTs as unknown[]).map(S2) : []),
    // Le propriétaire de l'immeuble : c'est lui, le contact de la fiche.
    S2(im?.PROPRIETAIRE),
  ].filter((x): x is string => !!x);
  const idSociete = S2(im?.SOCIETE_PROPRIETAIRE);
  const [vignettes, societeDetentrice] = await Promise.all([
    getVignettes(idsMandants).catch(() => ({})),
    idSociete
      ? lireSociete(idSociete).then((s) => (s ? nommerSocietes([s]) : [])).then((l) => l[0] ?? null).catch(() => null)
      : Promise.resolve(null),
  ]);
  return {
    m, im, lots: lotsTries, agent, parcelles, geo, vignettes, societeDetentrice,
    proprietaires: im ? proprietairesDe(im) : [],
  };
}

/* ---------- Vues listes (réplique des modules de la sidebar) ---------- */

export type ListCard = {
  id: string;
  href?: string;
  avatar: string;
  /** Couleur de l'agent — reprise du BO, où chacun a la sienne. */
  avatarCouleur?: string;
  title: string;
  sub?: string;
  note?: string;
  badge?: { label: string; tone: "green" | "red" | "orange" };
  right?: string[];
  /** Nom de l'acquéreur rattaché (offres, visites). */
  acquereur?: string;
  /** Valeurs numériques exploitées par le panneau de filtres du BO. */
  mesures?: { surface?: number; renta?: number; occupation?: number; prix?: number };
  /** Facettes filtrables (listes déroulantes du panneau). */
  facettes?: {
    ideal?: string;
    destination?: string;
    statut?: string;
    /* La localisation se filtre comme dans les recherches : plusieurs villes,
       départements ou régions à la fois, en OU. */
    ville?: string;
    departement?: string;
    region?: string;
  };
  /** Note A/B/C/D du contact — le classement acquéreur du BO, affiché
   *  partout à côté du nom (il pilote « Commercialisés aux clients A et B »). */
  grade?: string;
  /* --- Carte contact du BO (retour #115) --- */
  /** Ce qu'on écrit sous le nom : « Particulier », la société, ou l'agence. */
  qualite?: string;
  /** Pilote l'avatar : un agent immobilier ne se présente pas comme un client. */
  estAgent?: boolean;
  /** Nombres de recherches et d'immeubles rattachés, affichés en pictos. */
  compteurs?: { recherches?: number; immeubles?: number };
  /** Retour #698 (MAV, 21/12) : propositions reçues, celles qui ont eu un
   *  retour, visites et offres — sur la carte de la liste des contacts. */
  activite?: { propositions: number; retours: number; visites: number; offres: number };
  /** Coordonnées et nom séparés (#401 bis) : la liste des contacts se rend en
   *  cartes de visite, qui les affichent ligne par ligne — `sub` reste la
   *  version « tel · e-mail » d'une seule ligne pour les autres listes. */
  tel?: string;
  email?: string;
  prenom?: string;
  nomFamille?: string;
  /* --- Vignette d'immeuble (retour #122) --- */
  /** Photo principale : « sinon on comprend rien » dans la liste. */
  photoUrl?: string;
  /** La photo principale est une capture Street View, pas une vraie photo :
   *  la vignette le signale, « à remplacer ». */
  facadeRue?: boolean;
  /** Street View du bien, ouvert dans une autre fenêtre — sans sortir de la liste. */
  streetUrl?: string;
  /** Clé d'onglet (en_cours / termines / archives…). */
  group: string;
  date?: string;
  /** La carte du tableau de bord du bien, quand il y figure (#561). */
  carte?: KCard;
};

const premier = (v: unknown) => (Array.isArray(v) ? String((v as unknown[])[0] ?? "") : typeof v === "string" ? v : "");

/** Charge des contacts par identifiant, par paquets de 100. */
async function contactMap(ids: string[], champs?: string[]): Promise<Map<string, Record<string, unknown>>> {
  const uniques = [...new Set(ids.filter(Boolean))];
  const m = new Map<string, Record<string, unknown>>();
  (await parIds("contact", uniques, 100, champs)).forEach((c) => m.set(String(c._id), c));
  return m;
}

/** Classement acquéreur (champ `Note` du contact). */
export const gradeOf = (c?: Record<string, unknown>) =>
  typeof c?.Note === "string" && /^[A-D]$/.test(c.Note as string) ? (c.Note as string) : undefined;

let initialsMap: Record<string, string> = {};
let couleursMap: Record<string, string> = {};
const initialsOf = (agentId: unknown) => initialsMap[String(agentId ?? "")] ?? "FI";
/* Chaque commercial a sa couleur dans la base (`color_main`) : c'est elle qui
   permet de repérer d'un coup d'œil à qui appartient une fiche, exactement
   comme dans le BO. Elle était lue mais n'allait nulle part. */
const couleurOf = (agentId: unknown) => couleursMap[String(agentId ?? "")];
/** L'agent qui suit une fiche, pour la vignette : initiales et couleur. */
const agentDe = (agentId: unknown) =>
  agentId ? { initiales: initialsOf(agentId), couleur: couleurOf(agentId) } : undefined;
async function loadInitials() {
  const rows = await agents();
  initialsMap = Object.fromEntries(rows.map((a) => [a.id, a.initials]));
  couleursMap = Object.fromEntries(rows.filter((a) => a.color).map((a) => [a.id, a.color!]));
}

async function imLabelMap(ids: string[], champs?: string[]): Promise<Map<string, Record<string, unknown>>> {
  const map = new Map<string, Record<string, unknown>>();
  const uniq = [...new Set(ids)].filter(Boolean);
  for (const r of await parIds("immeuble", uniq, 100, champs)) map.set(String(r._id), r);
  return map;
}
/** Ce qu'il faut pour écrire « Ville (CP) - adresse ». */
const CHAMPS_LIBELLE_IM = ["adresse_ville", "adresse_zipcode", "adresse_numero_rue", "adresse_rue"];
/** Ce qu'il faut pour nommer et classer un contact dans une liste. */
const CHAMPS_LIBELLE_CONTACT = ["Civilité", "prénom", "nom", "entreprise_nom", "email", "Note", "agent", "Types"];

const imLabel = (im?: Record<string, unknown>) =>
  im
    ? `${im.adresse_ville ?? ""} (${im.adresse_zipcode ?? ""}) - ${[im.adresse_numero_rue, im.adresse_rue].filter(Boolean).join(" ")}`
    : "";

/** Ce que la ligne d'un immeuble affiche et ce sur quoi la liste filtre. */
const CHAMPS_LISTE_IM = [
  "AGENT", "PROPRIETAIRE", "Statut", "standby_Statut", "Modified Date", "photo_main_compressed",
  "adresse_ville", "adresse_zipcode", "adresse_numero_rue", "adresse_rue", "adresse_region", "region",
  "surface_carrez", "occupation_lots", "fin_renta_ba", "prix_hai", "Cibles", "Destination_principale",
];

export async function listImmeubles(): Promise<ListCard[]> {
  await loadInitials();
  const ims = await fetchAll("immeuble", [{ key: "archived", constraint_type: "equals", value: "false" }]);
  /* MAV, 22/11 : « je veux tous pouvoir les voir, c'est la valeur ajoutée de
     la société ». L'onglet Archivés ne chargeait que les cent fiches modifiées
     le plus récemment, sur 1 690 : les autres n'étaient ni listées ni trouvées
     par la recherche, qui ne cherche que dans ce qui est chargé. On les charge
     toutes, avec les seules clés que la ligne affiche. */
  const archives = await fetchAll("immeuble", [{ key: "archived", constraint_type: "equals", value: "true" }], 10000,
    { field: "Modified Date", desc: true }, CHAMPS_LISTE_IM).catch(() => [] as Record<string, unknown>[]);
  const tous = [...ims, ...archives];
  const contactIds = tous.map((i) => String(i.PROPRIETAIRE ?? "")).filter(Boolean);
  /* Les coordonnées vivent sur l'adresse géocodée, pas sur l'immeuble : c'est
     elles qui permettent d'ouvrir la façade en Street View (retour #122). Pour
     les archives anciennes, le lien retombe sur la recherche de l'adresse :
     mille six cents géocodages de plus à chaque ouverture ne le valent pas. */
  const avecPoint = [...ims, ...archives.slice(0, 100)];
  const [contactsR, adressesR] = await Promise.all([
    parIds("contact", contactIds, 100, CHAMPS_LIBELLE_CONTACT),
    parChamp("adresse", "IMMEUBLE", avecPoint.map((i) => String(i._id))).catch(() => []),
  ]);
  const contacts = new Map<string, Record<string, unknown>>();
  for (const r of contactsR) contacts.set(String(r._id), r);
  const geos = new Map<string, { lat?: number; lng?: number }>();
  for (const a of adressesR) {
    const g = a.geo as { lat?: number; lng?: number } | undefined;
    if (g && typeof g.lat === "number" && typeof g.lng === "number") {
      geos.set(String(a.IMMEUBLE ?? ""), g);
    }
  }
  /** Street View quand on a le point ; à défaut, la recherche sur l'adresse. */
  const street = (im: Record<string, unknown>) => {
    const g = geos.get(String(im._id));
    if (g) return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${g.lat},${g.lng}`;
    const adresse = [im.adresse_numero_rue, im.adresse_rue, im.adresse_zipcode, im.adresse_ville]
      .filter(Boolean).join(" ");
    return adresse
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(adresse)}`
      : undefined;
  };
  const card = (im: Record<string, unknown>, group: string): ListCard => ({
    id: String(im._id),
    href: `/bien/${im._id}`,
    avatar: initialsOf(im.AGENT), avatarCouleur: couleurOf(im.AGENT),
    title: imLabel(im),
    sub: contactLabel(contacts.get(String(im.PROPRIETAIRE ?? ""))) || undefined,
    photoUrl: photoProxy(im.photo_main_compressed),
    facadeRue: estFacadeRue(im.photo_main_compressed),
    streetUrl: street(im),
    badge: (() => {
      const st = String(im.Statut ?? "").replace(/^\d+ - /, "");
      if (!st) return undefined;
      const n = statutOf(im);
      return { label: st, tone: n >= 11 ? "green" : n <= 1 ? "orange" : "orange" } as ListCard["badge"];
    })(),
    right: [
      typeof im.surface_carrez === "number" && im.surface_carrez > 0 ? `${Math.round(im.surface_carrez as number)} m²` : "",
      typeof im.occupation_lots === "number" ? `${Math.round(im.occupation_lots as number)} %` : "",
      typeof im.fin_renta_ba === "number" ? `${(im.fin_renta_ba as number).toLocaleString("fr-FR")} %` : "",
      euros(im.prix_hai) ?? "",
    ].filter(Boolean),
    note: typeof im.standby_Statut === "string" && im.standby_Statut !== "Traité" ? String(im.standby_Statut) : undefined,
    grade: gradeOf(contacts.get(String(im.PROPRIETAIRE ?? ""))),
    mesures: {
      surface: typeof im.surface_carrez === "number" ? (im.surface_carrez as number) : undefined,
      occupation: typeof im.occupation_lots === "number" ? (im.occupation_lots as number) : undefined,
      renta: typeof im.fin_renta_ba === "number" ? (im.fin_renta_ba as number) : undefined,
      prix: typeof im.prix_hai === "number" ? (im.prix_hai as number) : undefined,
    },
    facettes: {
      // « Idéal pour » du BO = liste des cibles acquéreur de l'immeuble.
      ideal: Array.isArray(im.Cibles) ? String((im.Cibles as string[])[0] ?? "") || undefined : undefined,
      destination: typeof im.Destination_principale === "string" ? (im.Destination_principale as string) : undefined,
      statut: String(im.Statut ?? "") || undefined,
      ville: S2(im.adresse_ville),
      departement: S2(im.adresse_zipcode)?.slice(0, 2),
      region: S2(im.adresse_region) ?? S2(im.region),
    },
    group,
    date: typeof im["Modified Date"] === "string" ? (im["Modified Date"] as string) : undefined,
  });
  return [
    ...ims.filter((i) => String(i.standby_Statut ?? "Traité") === "Traité").map((i) => card(i, "en_cours")),
    ...ims.filter((i) => String(i.standby_Statut ?? "Traité") !== "Traité").map((i) => card(i, "en_attente")),
    ...archives.map((i) => card(i, "archives")),
  ].sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
}

export async function listEstimations(): Promise<ListCard[]> {
  await loadInitials();
  const rows = await fetchAll("estimation", undefined, 300, { field: "Modified Date", desc: true }).catch(() => []);
  return rows.map((e) => {
    const st = String(e.Statut ?? "").replace(/^\d+ - /, "");
    const hai = typeof e.prix_hai === "number" ? (e.prix_hai as number) : 0;
    const loyers = typeof e.imm_loyer_hc_tot === "number" ? (e.imm_loyer_hc_tot as number) : 0;
    const carrez = typeof e.imm_carrez_tot_tot === "number" ? (e.imm_carrez_tot_tot as number) : 0;
    return {
      id: String(e._id),
      href: e.IMMEUBLE ? `/bien/${e.IMMEUBLE}` : undefined,
      avatar: initialsOf(e.ESTIMATOR), avatarCouleur: couleurOf(e.ESTIMATOR),
      title: `${dmy(e["Created Date"]) ?? ""} ${e.adresse_ville ?? ""} - ${[e["adresse_numéro_rue"], e.adresse_rue].filter(Boolean).join(" ")}`,
      badge: st
        ? { label: st, tone: st === "Envoyée" ? "green" : st === "PDF manquant" ? "red" : "orange" }
        : undefined,
      right: [
        euros(hai) ?? "",
        hai > 0 && loyers > 0 ? `${((loyers / hai) * 100).toFixed(1).replace(".", ",")} %` : "",
        hai > 0 && carrez > 0 ? `${Math.round(hai / carrez).toLocaleString("fr-FR")} €/m²` : "",
      ].filter(Boolean),
      group: ["Envoyée", "Interne"].includes(st) ? "terminees" : "en_cours",
      date: typeof e["Created Date"] === "string" ? (e["Created Date"] as string) : undefined,
    } satisfies ListCard;
  });
}

export async function listMandats(): Promise<ListCard[]> {
  await loadInitials();
  const rows = await fetchAll("mandat", undefined, 300, { field: "Modified Date", desc: true }, [
    "IMMEUBLEs", "MANDANTs", "Statut", "AGENT", "Type", "Type_exclu", "date_effet", "date_fin", "numero",
    "prix_hai", "prénom_m1", "nom_m1", "Modified Date", "delegation", "honos_ttc", "honos_taux", "partage_honos_pct", "date_signature",
  ]).catch(() => []);
  /* Perf n° 1 et 4 (24/09) : libellés d'immeubles et mandants en deux
     lectures maigres, lancées ensemble. */
  const [ims, props] = await Promise.all([
    imLabelMap(rows.map((m) => (Array.isArray(m.IMMEUBLEs) ? String((m.IMMEUBLEs as string[])[0] ?? "") : "")), CHAMPS_LIBELLE_IM),
    contactMap(rows.map((m) => premier(m.MANDANTs)), CHAMPS_LIBELLE_CONTACT),
  ]);
  return rows.map((m) => {
    const st = String(m.Statut ?? "");
    const im = ims.get(Array.isArray(m.IMMEUBLEs) ? String((m.IMMEUBLEs as string[])[0] ?? "") : "");
    const proprio = props.get(premier(m.MANDANTs));
    // Repli sur les noms saisis dans le mandat quand le mandant n'est pas lié.
    const mandant = contactLabel(proprio)
      || `${m["prénom_m1"] ? `${String(m["prénom_m1"])[0]}. ` : ""}${String(m.nom_m1 ?? "").toUpperCase()}`.trim();
    return {
      id: String(m._id),
      href: `/mandat/${m._id}`,
      avatar: initialsOf(m.AGENT), avatarCouleur: couleurOf(m.AGENT),
      title: m.delegation === true
        ? `Délégation de mandat · signée le ${dmy(m.date_signature) ?? "—"}`
        : `${m.Type ?? "Vente"} ${m.Type_exclu ?? ""} ${dmy(m.date_effet) ?? ""}${m.date_fin ? `-${dmy(m.date_fin)}` : ""}`.trim(),
      sub: imLabel(im) || undefined,
      note: m.numero ? `#${m.numero}` : "Pas de numéro",
      acquereur: mandant || undefined,
      grade: gradeOf(proprio),
      badge: st
        ? { label: st, tone: ["En cours", "Vendu"].includes(st) ? "green" : ["Annulé", "Expiré"].includes(st) ? "red" : "orange" }
        : undefined,
      right: m.delegation === true
        ? [euros(m.prix_hai) ?? "", `honos ${euros(m.honos_ttc) ?? "n.c."}${m.partage_honos_pct ? ` · partage ${String(m.partage_honos_pct).replace(".", ",")} %` : ""}`].filter(Boolean)
        : [euros(m.prix_hai) ?? ""].filter(Boolean),
      // Le BO isole les mandats « A signer » dans leur propre onglet.
      group: ["A rédiger", "Attente infos", "Attente signature", "A signer"].includes(st)
        ? "a_signer"
        : st === "En cours"
          ? "en_cours"
          : "termines",
      date: typeof m["Modified Date"] === "string" ? (m["Modified Date"] as string) : undefined,
    } satisfies ListCard;
  });
}

export async function listVisites(): Promise<ListCard[]> {
  await loadInitials();
  const rows = await fetchAll("visite", undefined, 300, { field: "Modified Date", desc: true }).catch(() => []);
  const ims = await imLabelMap(rows.map((v) => String(v.IMMEUBLE ?? "")));
  const visiteurs = await contactMap(rows.map((v) => premier(v.VISITEURs)));
  return rows.map((v) => {
    const st = String(v.Statut ?? "");
    const d = typeof v.date === "string" ? new Date(v.date as string) : undefined;
    const heure = d
      ? new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(d).replace(":", "h")
      : "";
    return {
      id: String(v._id),
      href: v.IMMEUBLE ? `/bien/${v.IMMEUBLE}` : undefined,
      avatar: initialsOf(v.AGENT), avatarCouleur: couleurOf(v.AGENT),
      title: `Visite du ${dmy(v.date) ?? "?"}${heure ? ` - ${heure}` : ""}`,
      sub: imLabel(ims.get(String(v.IMMEUBLE ?? ""))) || undefined,
      note: typeof v.visiteur_nom === "string" ? (v.visiteur_nom as string) : undefined,
      acquereur: contactLabel(visiteurs.get(premier(v.VISITEURs))) || undefined,
      grade: gradeOf(visiteurs.get(premier(v.VISITEURs))),
      badge: st
        ? { label: st, tone: st === "Effectuée" ? "green" : st === "Annulée" ? "red" : "orange" }
        : undefined,
      group: ["Effectuée", "Annulée"].includes(st) ? "terminees" : "prevues",
      date: typeof v.date === "string" ? (v.date as string) : undefined,
    } satisfies ListCard;
  }).sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
}

export async function listOffres(): Promise<ListCard[]> {
  await loadInitials();
  const rows = await fetchAll("offre", undefined, 300, { field: "Modified Date", desc: true }).catch(() => []);
  const ims = await imLabelMap(rows.map((o) => (Array.isArray(o.IMMEUBLEs) ? String((o.IMMEUBLEs as string[])[0] ?? "") : "")));
  const acq = await contactMap(rows.map((o) => premier(o.ACHETEURs)));
  const today = Date.now();
  return rows.map((o) => {
    const st = String(o.Statut ?? "");
    const exp = typeof o.date_expiration === "string" ? new Date(o.date_expiration as string).getTime() : undefined;
    const joursRestants = exp !== undefined ? Math.round((exp - today) / 86400000) : undefined;
    return {
      id: String(o._id),
      href: Array.isArray(o.IMMEUBLEs) && (o.IMMEUBLEs as string[])[0] ? `/bien/${(o.IMMEUBLEs as string[])[0]}` : undefined,
      avatar: "FI",
      title: `Offre du ${dmy(o.date) ?? "?"}`,
      sub: imLabel(ims.get(Array.isArray(o.IMMEUBLEs) ? String((o.IMMEUBLEs as string[])[0] ?? "") : "")) || undefined,
      note:
        joursRestants !== undefined && !["Vendu", "Refusée", "Acceptée"].includes(st)
          ? `Expire dans ${joursRestants} jours`
          : undefined,
      acquereur: contactLabel(acq.get(premier(o.ACHETEURs))) || undefined,
      grade: gradeOf(acq.get(premier(o.ACHETEURs))),
      badge: st
        ? { label: st, tone: ["Acceptée", "Vendu", "Compromis signé"].includes(st) ? "green" : st === "Refusée" ? "red" : "orange" }
        : undefined,
      right: [
        `${euros(o.prix_nv) ?? "?"} + ${euros(o.honos_ttc) ?? "?"} = ${euros(o.prix_hai) ?? "?"} HAI`,
      ],
      group: st === "En cours" || st === "Contre offre" ? "en_cours" : st === "Acceptée" ? "acceptees" : "termines",
      date: typeof o.date === "string" ? (o.date as string) : undefined,
    } satisfies ListCard;
  });
}

export async function listSuivis(): Promise<ListCard[]> {
  await loadInitials();
  const rows = await fetchAll("suivi", undefined, 300, { field: "Created Date", desc: true }).catch(() => []);
  const ims = await imLabelMap(rows.map((s) => (Array.isArray(s.IMMEUBLEs) ? String((s.IMMEUBLEs as string[])[0] ?? "") : "")));
  return rows.map((s) => {
    const st = String(s.Statut ?? "");
    const imId = Array.isArray(s.IMMEUBLEs) ? String((s.IMMEUBLEs as string[])[0] ?? "") : "";
    return {
      id: String(s._id),
      href: imId ? `/bien/${imId}` : undefined,
      avatar: initialsOf(s.AGENT), avatarCouleur: couleurOf(s.AGENT),
      title: `${dmy(s.date_start ?? s["Created Date"]) ?? ""}${s.date_relance ? ` → ${dmy(s.date_relance)}` : ""} · ${s.Motif_standby ?? s.Type ?? ""}`,
      sub: imLabel(ims.get(imId)) || undefined,
      note: typeof s.notes === "string" ? (s.notes as string).slice(0, 220) : undefined,
      badge: st ? { label: st, tone: st === "Traité" ? "green" : "orange" } : undefined,
      group: st === "Traité" ? "termines" : "en_cours",
      date: typeof s["Created Date"] === "string" ? (s["Created Date"] as string) : undefined,
    } satisfies ListCard;
  });
}

export async function listContacts(): Promise<ListCard[]> {
  await loadInitials();
  const rows = await fetchAll("contact", undefined, 300, { field: "Modified Date", desc: true }).catch(() => []);
  return rows.map((c) => {
    const nom = [c["Civilité"], c["prénom"], c.nom].filter(Boolean).join(" ");
    const types = Array.isArray(c.Types) ? (c.Types as string[]).join(" · ") : "";
    return {
      id: String(c._id),
      href: `/contact/${c._id}`,
      avatar: initialsOf(c.SUIVI), avatarCouleur: couleurOf(c.SUIVI),
      title: nom || String(c.entreprise_nom ?? "Contact"),
      sub: [c.portable_formatted ?? c.portable, c.email].filter(Boolean).join(" · ") || undefined,
      note: [types, c.acheteur === true ? "Acheteur" : "", c.vendeur === true ? "Vendeur" : ""].filter(Boolean).join(" · ") || undefined,
      grade: gradeOf(c),
      group: "tous",
      date: typeof c["Modified Date"] === "string" ? (c["Modified Date"] as string) : undefined,
    } satisfies ListCard;
  });
}

export async function listRecherches(): Promise<ListCard[]> {
  await loadInitials();
  const rows = await fetchAll("recherche", undefined, 300, { field: "Modified Date", desc: true }).catch(() => []);
  const acheteurIds = rows.map((r) => String(r.ACHETEUR ?? "")).filter(Boolean);
  const contacts = new Map<string, Record<string, unknown>>();
  for (const c of await parIds("contact", acheteurIds)) contacts.set(String(c._id), c);
  return rows.map((r) => {
    const c = contacts.get(String(r.ACHETEUR ?? ""));
    /* Retour #343 — « sur une recherche il y a écrit FI, ça correspond à quoi ?
       Normalement c'est les initiales du commercial. »
       C'était le repli de `initialsOf` quand la recherche n'a pas de `SUIVI` :
       68 des 1 950 recherches du miroir sont dans ce cas. « FI » se lisait
       comme un agent nommé FI. On retombe donc d'abord sur le commercial du
       CONTACT — celui qui suit l'acquéreur suit forcément sa recherche — et,
       à défaut seulement, sur un tiret qui dit franchement qu'on ne sait pas. */
    const suivi = r.SUIVI ?? c?.SUIVI;
    const prix =
      typeof r.prix_min === "number" || typeof r.prix_max === "number"
        ? `${euros(r.prix_min) ?? "0 €"} à ${euros(r.prix_max) ?? "∞"}`
        : "";
    return {
      id: String(r._id),
      avatar: suivi ? initialsOf(suivi) : "—", avatarCouleur: couleurOf(suivi),
      title: [Array.isArray(r.dpts) ? (r.dpts as string[]).join(", ") : String(r.dpts ?? ""), String(r.Cible ?? "")].filter(Boolean).join(" · ") || "Recherche",
      sub: c ? contactLabel(c) : undefined,
      grade: gradeOf(c),
      note: [prix, typeof r.renta === "number" ? `≥ ${(r.renta as number).toLocaleString("fr-FR")} %` : ""].filter(Boolean).join(" · ") || undefined,
      mesures: {
        renta: typeof r.renta === "number" ? (r.renta as number) : undefined,
        prix: typeof r.prix_max === "number" ? (r.prix_max as number) : undefined,
        surface: typeof r.surface_min === "number" ? (r.surface_min as number) : undefined,
      },
      facettes: {
        ideal: typeof r.Cible === "string" ? (r.Cible as string) : undefined,
        destination: Array.isArray(r.Destinations) ? String((r.Destinations as string[])[0] ?? "") : undefined,
      },
      badge: r.standby === true ? { label: "En attente", tone: "orange" } : undefined,
      group: r.archived === true ? "archivees" : "en_cours",
      date: typeof r["Modified Date"] === "string" ? (r["Modified Date"] as string) : undefined,
    } satisfies ListCard;
  });
}

export async function listQuestions(): Promise<ListCard[]> {
  await loadInitials();
  const rows = await fetchAll("question", undefined, 300, { field: "Created Date", desc: true }).catch(() => []);
  const imIds = rows.map((q) => String(q.IMMEUBLE ?? "")).filter(Boolean);
  const ims = await imLabelMap(imIds);
  return rows.map((q) => ({
    id: String(q._id),
    href: q.IMMEUBLE ? `/bien/${q.IMMEUBLE}` : undefined,
    avatar: initialsOf(q["suivi par"]), avatarCouleur: couleurOf(q["suivi par"]),
    title: `${dmy(q["Created Date"]) ?? ""} · ${q.email ?? q["téléphone"] ?? "Question"}`,
    sub: imLabel(ims.get(String(q.IMMEUBLE ?? ""))) || undefined,
    note: typeof q.message === "string" ? (q.message as string).slice(0, 200) : undefined,
    badge: q.ended === true ? { label: "Clôturée", tone: "green" } : { label: "En cours", tone: "orange" },
    group: q.ended === true ? "cloturees" : "en_cours",
    date: typeof q["Created Date"] === "string" ? (q["Created Date"] as string) : undefined,
  } satisfies ListCard));
}

export async function listPropositions(): Promise<ListCard[]> {
  await loadInitials();
  const rows = await fetchAll("proposition", undefined, 300, { field: "Modified Date", desc: true }).catch(() => []);
  const ims = await imLabelMap(rows.map((p) => String(p.IMMEUBLE ?? "")));
  return rows.map((p) => {
    const st = String(p.Statut ?? "");
    return {
      id: String(p._id),
      href: p.IMMEUBLE ? `/bien/${p.IMMEUBLE}` : undefined,
      avatar: "FI",
      title: String(p.mail_adresse ?? "Proposition"),
      sub: imLabel(ims.get(String(p.IMMEUBLE ?? ""))) || undefined,
      note: [dmy(p.date_envoi) ? `envoyée le ${dmy(p.date_envoi)}` : "", String(p.Source_proposition ?? "")].filter(Boolean).join(" · ") || undefined,
      badge: st
        ? {
            label: st,
            tone: ["Offre acceptée", "Vendu", "Offre obtenue"].includes(st) ? "green" : st.startsWith("Refus") || st === "Offre refusée" ? "red" : "orange",
          }
        : undefined,
      group: ["Refusée (sans offre)", "Offre refusée", "Vendu"].includes(st) ? "terminees" : "en_cours",
      date: typeof p["Modified Date"] === "string" ? (p["Modified Date"] as string) : undefined,
    } satisfies ListCard;
  });
}

/** Volumes 12 mois pour l'écran Datas (comptés sur Created Date). */
/** Étapes de l'entonnoir du BO, dans l'ordre, avec le statut pipeline atteint. */
const ETAPES: { cle: string; label: string; seuil: number }[] = [
  { cle: "immeubles", label: "Immeubles", seuil: 0 },
  { cle: "estime", label: "Estimé", seuil: 2 },
  { cle: "propose", label: "Proposé", seuil: 5 },
  { cle: "offre_recue", label: "Offre reçue", seuil: 7 },
  { cle: "offre_acceptee", label: "Offre acceptée", seuil: 8 },
  { cle: "compromis", label: "Compromis signé", seuil: 9 },
  { cle: "vente", label: "Vente signée", seuil: 11 },
];

export type DatasData = Awaited<ReturnType<typeof getDatas>>;

/** Reporting « Datas » : volumes sur 12 mois, entonnoir et taux, par agent. */
export async function getDatas() {
  const since = new Date(Date.now() - 365 * 86400000).toISOString();
  const created: Constraint[] = [{ key: "Created Date", constraint_type: "greater than", value: since }];
  const [contacts, recherches, immeublesRows, estimations, mandats, visites, offresRows, propositions] =
    await Promise.all([
      count("contact", created).catch(() => 0),
      count("recherche", created).catch(() => 0),
      fetchAll("immeuble", undefined, 4000).catch(() => []),
      fetchAll("estimation", created, 4000).catch(() => []),
      fetchAll("mandat", created, 2000).catch(() => []),
      fetchAll("visite", created, 4000).catch(() => []),
      fetchAll("offre", created, 2000).catch(() => []),
      fetchAll("proposition", created, 20000).catch(() => []),
    ]);
  const num = (v: unknown) => (typeof v === "number" ? v : 0);
  const okOffre = ["Acceptée", "Compromis programmé", "Compromis signé", "Vente prévue", "Vendu"];

  await loadInitials();
  const initiales = (id: unknown) => initialsOf(id);
  const recents = immeublesRows.filter((i) => String(i["Created Date"] ?? "") > since);

  // Entonnoir : un immeuble compte dans une étape dès qu'il l'a atteinte.
  const actifs = immeublesRows.filter((i) => i.archived !== true);
  const total = actifs.length || 1;
  const entonnoir = ETAPES.map((e) => {
    const lot = actifs.filter((i) => statutOf(i) >= e.seuil);
    const parAgent: Record<string, number> = {};
    for (const i of lot) {
      const k = initiales(i.AGENT);
      parAgent[k] = (parAgent[k] ?? 0) + 1;
    }
    return { cle: e.cle, label: e.label, n: lot.length, pct: Math.round((lot.length / total) * 1000) / 10, parAgent };
  });

  const portefeuille = {
    enCours: actifs.filter((i) => String(i.standby_Statut ?? "Traité") === "Traité").length,
    enAttente: actifs.filter((i) => String(i.standby_Statut ?? "Traité") !== "Traité").length,
    archives: immeublesRows.filter((i) => i.archived === true).length,
  };

  const pourcent = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
  const etape = (cle: string) => entonnoir.find((e) => e.cle === cle)?.n ?? 0;
  const immeublesVisites = new Set(
    visites.filter((v) => String(v.Statut ?? "") === "Effectuée").map((v) => String(v.IMMEUBLE ?? "")),
  ).size;

  const propsEnvoyees = propositions.length;
  const propsRefusees = propositions.filter((p) => String(p.Statut ?? "").startsWith("Refus")).length;
  const propsRetour = propositions.filter((p) => String(p.Statut ?? "") !== "Envoyée").length;
  const visitesEffectuees = visites.filter((v) => String(v.Statut ?? "") === "Effectuée").length;
  const offresAcceptees = offresRows.filter((o) => okOffre.includes(String(o.Statut ?? ""))).length;
  const ventes = offresRows.filter((o) => String(o.Statut ?? "") === "Vendu");
  const compromis = offresRows.filter((o) => ["Compromis signé", "Vente prévue", "Vendu"].includes(String(o.Statut ?? "")));

  // Répartition par agent des jalons commerciaux. Les offres ne portent pas
  // d'agent : on les rattache à celui qui suit l'immeuble concerné.
  const agentDeLim = new Map(immeublesRows.map((i) => [String(i._id), i.AGENT] as const));
  const parAgent = (rows: Record<string, unknown>[], cle = "AGENT") => {
    const m: Record<string, number> = {};
    for (const r of rows) {
      const via = cle === "IMMEUBLE"
        ? agentDeLim.get(Array.isArray(r.IMMEUBLEs) ? String((r.IMMEUBLEs as string[])[0] ?? "") : String(r.IMMEUBLE ?? ""))
        : r[cle];
      const k = initiales(via);
      m[k] = (m[k] ?? 0) + 1;
    }
    return m;
  };

  const mandatsSignes = mandats.filter(
    (m) => !!m.date_signature || ["En cours", "Vendu", "Expiré"].includes(String(m.Statut ?? "")),
  );

  return {
    // Volumes bruts (12 derniers mois)
    contacts, recherches,
    immeubles: recents.length,
    formulaires: recents.filter((i) => statutOf(i) === 1).length,
    formulairesValides: recents.filter((i) => statutOf(i) >= 2).length,
    immeublesArchives: recents.filter((i) => i.archived === true).length,
    estimations: estimations.length,
    estimationsEnvoyees: estimations.filter((e) => String(e.Statut ?? "").startsWith("3")).length,
    mandats: mandats.length,
    mandatsSignes: mandatsSignes.length,
    mandatsParAgent: parAgent(mandatsSignes),
    propositions: propsEnvoyees,
    propositionsRefusees: propsRefusees,
    visites: visites.length,
    visitesEffectuees,
    offres: offresRows.length,
    offresAcceptees,
    offresParAgent: parAgent(offresRows, "IMMEUBLE"),
    offresHonosHt: offresRows.reduce((s, o) => s + num(o.honos_ht), 0),
    compromis: compromis.length,
    compromisHonosHt: compromis.reduce((s, o) => s + num(o.honos_ht), 0),
    ventes: ventes.length,
    ventesHonosHt: ventes.reduce((s, o) => s + num(o.honos_ht), 0),
    // Taux de conversion : calculés sur les mêmes cohortes d'immeubles que
    // l'entonnoir, pour qu'ils restent comparables et bornés à 100 %.
    taux: {
      retour: pourcent(propsRetour, propsEnvoyees),
      visite: pourcent(immeublesVisites, etape("propose")),
      offre: pourcent(etape("offre_recue"), immeublesVisites),
      offreAcceptee: pourcent(etape("offre_acceptee"), etape("offre_recue")),
      compromis: pourcent(etape("compromis"), etape("offre_acceptee")),
      vente: pourcent(etape("vente"), etape("compromis")),
    },
    immeublesVisites,
    entonnoir,
    portefeuille,
  };
}

/* ========================= Fiche Contact (retour #119) =========================
   Le BO présente la fiche en trois temps : un en-tête collé qui dit qui est la
   personne et comment la joindre, une barre d'onglets chiffrée, puis le contenu
   de l'onglet. Tout est préparé ici, prêt à afficher : la vue ne recalcule
   rien et ne relit pas la base. */

/** Une ligne d'immeuble telle que la fiche l'affiche (carte du BO). */
export type ImmeubleLigne = {
  id: string;
  agent: string;
  agentCouleur?: string;
  libelle: string;
  statut?: string;
  /** Rang numérique du statut (0 à 11) — pilote la couleur de la pastille. */
  rang: number;
  /** « Archivé le 03/03/26 car N'est pas propriétaire ». */
  archive?: string;
  /** « Dossier V4 » ou rien. */
  dossier?: string;
  mandat?: string;
  surface?: string;
  occupation?: string;
  /** Loyers annuels HC, la 3ᵉ mesure de la carte du BO. */
  loyers?: string;
  renta?: string;
  prix?: string;
};

/** Mandat vu depuis la fiche contact. */
export type MandatLigne = {
  id: string;
  agent: string;
  agentCouleur?: string;
  titre: string;
  periode?: string;
  statut?: string;
  numero?: string;
  pdf?: string;
  immeuble?: { id: string; libelle: string };
  prix?: string;
  recherche: boolean;
};

/** Proposition vue depuis la fiche contact. */
export type PropositionLigne = {
  id: string;
  quand: string;
  statut?: string;
  motif?: string;
  commentaire?: string;
  immeuble?: {
    id: string; libelle: string; prix?: string;
    /** « Sens (89), 479 m², 9 %, 840 k€ HAI » (MAV, 28/09) : ce que citent les relances. */
    resume?: string;
    /** « Immeuble de Sens (89) - 9 % - 840 k€ » : l'objet de l'e-mail de relance. */
    court?: string;
    /** Le lien transfer.it du DERNIER dossier de l'immeuble, et sa date de fin. */
    lien?: string; lienExpireLe?: string;
    /** Ce dernier dossier, pour y poser le lien sur place quand il manque. */
    dossierId?: string; dossierVersion?: number;
    /** Son PDF, à ouvrir avant d'envoyer (retour #439). */
    pdf?: string; pdfNom?: string;
  };
  /** Vraie quand la proposition entre dans le compteur « à relancer ». */
  aRelancer: boolean;
  /** L'immeuble n'est plus à la vente — « Archivé le 03/03/26 car Mandat
   *  périmé », « Vendu » : la proposition se lit, ne se relance plus (25/09). */
  archivee?: string;
  /** Le bien est engagé — « Bien sous offre acceptée », « Bien sous compromis » :
   *  la proposition reste ouverte mais ne se relance plus (retour #624). */
  sousOffre?: string;
  /** « Offre à 450 k€ le 18/11/26 » : l'offre de ce contact sur ce bien (#629). */
  offre?: string;
  /** « Visite effectuée le 20/11/26 » : sa visite de ce bien (#630). */
  visite?: string;
  /** La visite à dire effectuée, ouverte d'un clic depuis la carte (#664). */
  visiteOuverte?: VisiteOuverte;
  /** La date de la dernière visite ou offre, ISO : remonte la proposition (#673). */
  suiteLe?: string;
  /* Retours #365 et #366 : la carte de la fiche contact porte ce que porte
     celle du BO — les recherches matchées, le dossier envoyé, la relance. */
  refusee: boolean;
  /** La date du refus (`date_fin`), pour l'écrire dans le cadre rouge (25/09). */
  refusLe?: string;
  /** Relances coupées à la demande de la personne. */
  stop: boolean;
  /** La date du dernier retour écrit (note de suivi), ISO : il fait
   *  remonter la proposition en tête (retour #437). */
  noteLe?: string;
  /** Le dernier retour du client, ISO, quel qu'en soit le canal : note écrite
   *  dans le BO, réponse SMS, bouton de la carte RCS, réponse depuis son compte
   *  du site. La proposition la plus récemment « répondue » passe en tête
   *  (MAV, 12/11, prolonge le retour #437). */
  retourLe?: string;
  /** La dernière réponse SMS de la personne, remontée par MailingVox et
   *  inscrite sur la proposition (MAV, 28/09). */
  retourSms?: { texte: string; le?: string; lu: boolean };
  /** Les boutons de la carte RCS touchés (MAV, 10/11), ISO. */
  rcsDossierLe?: string;
  rcsInteresseLe?: string;
  /** « Demander une visite » touché sur la carte RCS (MAV, 12/11), ISO. */
  rcsVisiteLe?: string;
  /** L'adresse à laquelle le dossier est parti. */
  email?: string;
  /** Dernier geste connu (relance, envoi), ISO : la carte en tire les jours. */
  depuis?: string;
  relanceLe?: string;
  /** « 3 relances sans réponse » (MAV, 04/12) et ce qui est parti, quand. */
  relancesSansReponse?: string;
  relances?: { le: string; n: number; objet?: string; auto?: boolean; genre?: string }[];
  /** Les recherches avec lesquelles le bien a été matché. */
  recherches: { id: string; libelle: string }[];
  /** Le dossier envoyé, avec sa version et son PDF quand il en a un ; `perime`
   *  quand l'immeuble a depuis un dossier plus récent (#373). */
  dossier?: { version: string; n?: number; pdf?: string; pdfTitre?: string; perime?: boolean };
  /** Le bien en une ligne : prix, lots par destination, rendements, occupation
   *  (MAV, 22/12) — sur la fiche contact, où chaque carte est un autre bien. */
  fiche?: FicheProposition;
  /* Retour #373 — la même carte sur la fiche immeuble : là, c'est le contact
     qui change d'une ligne à l'autre, et l'agent qui a envoyé compte. */
  contact?: {
    id: string; nom: string; prenom?: string; nomFamille?: string; qualite?: string;
    tel?: string; email?: string; immeubles: number; recherches: number; note?: string;
    estAgent?: boolean; agent?: { initiales: string; couleur?: string };
  };
  agent?: { initiales: string; couleur?: string };
};

/**
 * Toutes les propositions d'un immeuble, prêtes pour la carte partagée (#373).
 *
 * La fiche n'en chargeait que dix : « ici il n'y a que 8 propositions alors
 * qu'il y en a plus de 200 ». On lit tout, avec les contacts, les recherches
 * matchées et les dossiers cités, en quatre lectures groupées — pas une par
 * ligne. La pagination se fait à l'écran.
 */
export async function propositionsDuBien(immeubleId: string): Promise<PropositionLigne[]> {
  await loadInitials();
  const [rows, dossiersBien, [imBien], offresBien, visitesBien] = await Promise.all([
    fetchAll("proposition", [{ key: "IMMEUBLE", constraint_type: "equals", value: immeubleId }], 3000,
      { field: "date_envoi", desc: true }).catch(() => []),
    fetchAll("dossier", [{ key: "IMMEUBLE", constraint_type: "equals", value: immeubleId }], 50).catch(() => []),
    parIds("immeuble", [immeubleId], 1, [...CHAMPS_HORS_VENTE, "adresse_ville"]),
    /* Retours #629 et #630 : l'offre et la visite de chacun, à côté de sa proposition. */
    fetchAll("offre", [{ key: "IMMEUBLEs", constraint_type: "contains", value: immeubleId }], 500).catch(() => []),
    fetchAll("visite", [{ key: "IMMEUBLE", constraint_type: "equals", value: immeubleId }], 500).catch(() => []),
  ]);
  const archivee = phraseHorsVente(imBien);
  const sousOffre = motifSousOffre(imBien);
  const suites = suitesDesPropositions(offresBien, visitesBien);
  const ids = (k: string) => [...new Set(rows.flatMap((p) => (Array.isArray(p[k]) ? (p[k] as unknown[]).map(String) : [String(p[k] ?? "")])).filter(Boolean))];
  const [contacts, recherches, dossiers] = await Promise.all([
    parIds("contact", ids("ACHETEUR")),
    parIds("recherche", ids("RECHERCHEs")),
    parIds("dossier", ids("DOSSIER")),
  ]);
  const cMap = new Map(contacts.map((c) => [String(c._id), c]));
  const rMap = new Map(recherches.map((r) => [String(r._id), r]));
  const dMap = new Map(dossiers.map((d) => [String(d._id), d]));
  const derniereVersion = Math.max(0, ...dossiersBien.map((d) => Number(d.version ?? 0)));
  const dernierBien = dossiersBien.find((d) => Number(d.version ?? 0) === derniereVersion);

  const contactDe = (id: string): PropositionLigne["contact"] => {
    const c = cMap.get(id);
    if (!c) return undefined;
    const civ = S2(c["Civilité"]);
    const prenom = S2(c["prénom"]);
    const nomFamille = S2(c.nom)?.toUpperCase();
    return {
      id,
      nom: [civ === "Monsieur" ? "M." : civ === "Madame" ? "Mme" : civ, prenom, nomFamille].filter(Boolean).join(" ") || S2(c.email) || "Contact",
      prenom, nomFamille,
      qualite: qualiteContact(c),
      tel: S2(c.portable_formatted) ?? S2(c.portable) ?? S2(c.fixe_formatted) ?? S2(c.fixe),
      email: S2(c.email),
      immeubles: combien(c.IMMEUBLES),
      recherches: combien(c.RECHERCHEs),
      note: S2(c.Note),
      estAgent: estAgentContact(c),
      agent: agentDe(c.SUIVI),
    };
  };

  return rows
    .sort((a, b) => String(b.date_envoi ?? b["Created Date"] ?? "").localeCompare(String(a.date_envoi ?? a["Created Date"] ?? "")))
    .map((p) => {
      const st = S2(p.Statut);
      const dos = dMap.get(String(p.DOSSIER ?? ""));
      /* Le PDF qui s'ouvre vraiment (MAV, 22/12) : `pdfAOuvrir`. */
      const pdf = pdfAOuvrir(dos, dernierBien, S2(imBien?.adresse_ville));
      const n = typeof dos?.version === "number" ? (dos.version as number) : Number(dos?.version) || undefined;
      const agentId = premier(p.AGENTs) || String(p["Created By"] ?? "");
      return {
        id: String(p._id),
        quand: `Proposition du ${dmy(p.date_envoi) ?? dmy(p["Created Date"]) ?? "?"}`,
        statut: st,
        motif: S2(p.motif_refus),
        commentaire: S2(p.commentaire),
        immeuble: undefined,
        aRelancer: st === "Envoyée" && p.stop_relances_yn !== true && !archivee && !sousOffre
          && !suites.get(cleSuite(String(p.ACHETEUR ?? ""), immeubleId))?.offre,
        archivee,
        sousOffre,
        offre: suites.get(cleSuite(String(p.ACHETEUR ?? ""), immeubleId))?.offre,
        visite: suites.get(cleSuite(String(p.ACHETEUR ?? ""), immeubleId))?.visite,
        visiteOuverte: suites.get(cleSuite(String(p.ACHETEUR ?? ""), immeubleId))?.visiteOuverte,
        suiteLe: suites.get(cleSuite(String(p.ACHETEUR ?? ""), immeubleId))?.suiteLe,
        refusee: (st ?? "").startsWith("Refus"),
        refusLe: dmy(p.date_fin),
        stop: p.stop_relances_yn === true,
        noteLe: S2(p.commentaire_le),
        retourLe: dernierRetour(p),
        retourSms: S2(p.retour_sms) ? { texte: S2(p.retour_sms)!, le: jjmmaaOuDmy(p.retour_sms_le), lu: p.retour_sms_lu === true } : undefined,
        rcsDossierLe: S2(p.rcs_dossier_le), rcsInteresseLe: S2(p.rcs_interesse_le), rcsVisiteLe: S2(p.rcs_visite_le),
        email: S2(p.mail_adresse),
        depuis: S2(p.date_last_relance) ?? S2(p.date_envoi) ?? S2(p["Created Date"]),
        relanceLe: dmy(p.date_last_relance),
        relancesSansReponse: phraseRelances(p),
        relances: Array.isArray(p.relances) ? (p.relances as { le: string; n: number; objet?: string; auto?: boolean; genre?: string }[]) : undefined,
        recherches: (Array.isArray(p.RECHERCHEs) ? (p.RECHERCHEs as unknown[]).map(String) : [])
          .map((rid) => {
            const r = rMap.get(rid);
            return { id: rid, libelle: r ? (TITRES_CIBLE[String(r.Cible ?? "")] ?? S2(r.Cible) ?? "Recherche") : "Recherche" };
          }),
        dossier: dos
          ? {
              version: `V${n ?? "?"}`, n,
              pdf: pdf?.url, pdfTitre: pdf?.titre,
              perime: n !== undefined && derniereVersion > n,
            }
          : undefined,
        contact: contactDe(String(p.ACHETEUR ?? "")),
        agent: agentId ? { initiales: initialsOf(agentId), couleur: couleurOf(agentId) } : undefined,
      } satisfies PropositionLigne;
    });
}

/** Visite ou offre — même carte, deux jeux de valeurs. */
export type ActeLigne = {
  id: string;
  agent: string;
  agentCouleur?: string;
  titre: string;
  statut?: string;
  ton: "green" | "red" | "orange";
  details: string[];
  commentaire?: string;
  immeuble?: { id: string; libelle: string };
};

/** Ligne de suivi (le journal du contact). */
export type SuiviLigne = {
  id: string;
  agent: string;
  agentCouleur?: string;
  quand: string;
  type?: string;
  statut?: string;
  canal?: string;
  relance?: string;
  notes: string;
  immeuble?: { id: string; libelle: string };
};

export type ContactData = {
  c: Record<string, unknown>;
  /** Commercial qui suit le contact (champ `SUIVI`, pas `agent`). */
  agent?: { id?: string; nom: string; initiales: string; couleur?: string; tel?: string };
  /** Les agents en activité, pour changer le « suivi par » (direction, 16/11). */
  agents: { id: string; nom: string }[];
  /** Qui a créé la fiche, en clair, pour la ligne « Création … par … ». */
  createur?: string;
  /** « (il y a 2 276 jours) » — calculé au rendu serveur : appeler l'horloge
   *  pendant le rendu d'un composant client n'est pas idempotent. */
  anciennete?: string;
  immeubles: ImmeubleLigne[];
  recherches: RechercheCard[];
  /** Les sociétés dont ce contact est associé (#489). */
  societes: SocieteNommee[];
  mandats: MandatLigne[];
  propositions: PropositionLigne[];
  questions: QuestionCard[];
  visites: ActeLigne[];
  offres: ActeLigne[];
  suivis: SuiviLigne[];
  /** Nombre de propositions encore ouvertes et relançables. */
  aRelancer: number;
  /** Un mandat de recherche en cours : le BO le signale sur chaque recherche. */
  mandatRechercheActif: boolean;
  /** La note que les actes justifient, quand elle est meilleure que celle
   *  enregistrée : le classement monte tout seul dès qu'un acquéreur visite,
   *  fait une offre ou achète. Absente quand la fiche est déjà à jour. */
  promotion?: { note: string; motif: string };
};

const jjmmaa = (v: unknown) => dmy(v);

/** « Archivé le 03/03/26 car N'est pas propriétaire ». */
function phraseArchivage(im: Record<string, unknown>) {
  if (im.archived !== true) return undefined;
  const quand = jjmmaa(im.date_archivage);
  /* Le motif libre dit ce qui s'est vraiment passé (« Locataire parti donc ça
     vaut plus ce prix là ») ; la liste déroulante retombe souvent sur
     « Autre ». On montre le texte quand il existe. */
  const motif = S2(im.motif_archivage_txt) ?? S2(im.Motif_archivage);
  return `Archivé${quand ? ` le ${quand}` : ""}${motif ? ` car ${motif}` : ""}`;
}

/** Les champs qui disent si un immeuble est encore à la vente. */
const CHAMPS_HORS_VENTE = ["archived", "Statut", "date_archivage", "motif_archivage_txt", "Motif_archivage"];

/** « Archivé le … car … », « Vendu », « Retiré de la vente » — ou rien. */
function phraseHorsVente(im?: Record<string, unknown>) {
  if (!im) return undefined;
  return phraseArchivage(im) ?? motifHorsVente(im);
}

const nomFichier = (u: unknown) => {
  const s = S2(u);
  if (!s) return undefined;
  try {
    return decodeURIComponent(s.split("/").pop() ?? "") || undefined;
  } catch {
    return s.split("/").pop() || undefined;
  }
};

export async function getContact(id: string): Promise<ContactData | null> {
  const one = await bq("contact", { constraints: [{ key: "_id", constraint_type: "equals", value: id }], limit: 1 });
  const c = one.results[0];
  if (!c) return null;
  await loadInitials();

  const [immeubles, recherchesBO, propositions, questionsBO, visites, offres, suivis, mandats, societes] = await Promise.all([
    /* Ses immeubles : ceux dont il est le propriétaire principal, et ceux où
       il est indivisaire (#489 — « quand on cherche la liste des personnes
       physiques on tombe sur les immeubles concernés dans leur bien »). */
    Promise.all([
      fetchAll("immeuble", [{ key: "PROPRIETAIRE", constraint_type: "equals", value: id }], 200).catch(() => []),
      fetchAll("immeuble", [{ key: "PROPRIETAIREs", constraint_type: "contains", value: id }], 200).catch(() => []),
    ]).then(([a, b]) => {
      const vus = new Map<string, Record<string, unknown>>();
      for (const im of [...a, ...b]) vus.set(String(im._id), im);
      return [...vus.values()];
    }),
    /* Les recherches passent par le moteur de l'écran Recherches : la carte de
       la fiche est exactement celle de l'écran, compteur « à proposer »
       compris. Les deux lectures sont mises en cache, l'appel est donc gratuit
       en pratique. */
    listRecherchesBO(id).catch(() => [] as RechercheCard[]),
    fetchAll("proposition", [{ key: "ACHETEUR", constraint_type: "equals", value: id }], 500,
      { field: "date_envoi", desc: true }).catch(() => []),
    listQuestionsBO(id).catch(() => [] as QuestionCard[]),
    fetchAll("visite", [{ key: "VISITEURs", constraint_type: "contains", value: id }], 200).catch(() => []),
    fetchAll("offre", [{ key: "ACHETEURs", constraint_type: "contains", value: id }], 200).catch(() => []),
    fetchAll("suivi", [{ key: "CONTACT", constraint_type: "equals", value: id }], 300).catch(() => []),
    fetchAll("mandat", [{ key: "MANDANTs", constraint_type: "contains", value: id }], 200).catch(() => []),
    societesDeContact(id).then(nommerSocietes).catch(() => [] as SocieteNommee[]),
  ]);
  /* Retours #629 et #630 : l'offre et la visite de ce contact, bien par bien. */
  const suitesContact = suitesDesPropositions(offres, visites);

  /* Un seul aller-retour pour tous les immeubles cités par les autres onglets. */
  const ims = await imLabelMap([
    ...propositions.map((p) => String(p.IMMEUBLE ?? "")),
    ...visites.map((v) => String(v.IMMEUBLE ?? "")),
    ...offres.map((o) => premier(o.IMMEUBLEs)),
    ...suivis.map((s) => premier(s.IMMEUBLEs)),
    ...mandats.map((m) => premier(m.IMMEUBLEs)),
  ]);
  const lien = (imId: string) => {
    const im = ims.get(imId);
    return im ? { id: imId, libelle: imLabel(im) } : undefined;
  };
  /* Les dossiers envoyés, pour la vignette « Dossier V2 · PDF » (#366). */
  const dossiers = new Map<string, Record<string, unknown>>();
  for (const r of await parIds("dossier", [...new Set(propositions.map((p) => String(p.DOSSIER ?? "")).filter(Boolean))]).catch(() => []))
    dossiers.set(String(r._id), r);
  /* Le DERNIER dossier de chaque immeuble proposé : c'est son lien transfer.it
     que les relances citent (MAV, 28/09), pas celui de la version envoyée. */
  const derniers = await derniersDossiers([...new Set(propositions.map((p) => String(p.IMMEUBLE ?? "")).filter(Boolean))]).catch(() => new Map<string, Record<string, unknown>>());
  const recherchesDuContact = recherchesBO.filter((r) => r.contact?.id === id);
  /* Les lots des biens proposés, pour la ligne du bien sur chaque carte (MAV, 22/12). */
  const lotsDesBiens = new Map<string, Record<string, unknown>[]>();
  {
    const imIds = [...new Set(propositions.map((p) => String(p.IMMEUBLE ?? "")).filter(Boolean))];
    for (let i = 0; i < imIds.length; i += 80) {
      const lots = await fetchAll("lot", [{ key: "IMMEUBLE", constraint_type: "in", value: imIds.slice(i, i + 80) }], 20000, undefined,
        ["IMMEUBLE", "Destination", "Type_bail", "loyer"]).catch(() => []);
      for (const l of lots) {
        const k = String(l.IMMEUBLE ?? "");
        lotsDesBiens.set(k, [...(lotsDesBiens.get(k) ?? []), l]);
      }
    }
  }

  const tous = await agents();
  const suivi = tous.find((a) => a.id === String(c.SUIVI ?? ""));
  const createur = tous.find((a) => a.id === String(c["AGENT - Créateur"] ?? ""))
    ?? tous.find((a) => a.id === String(c["Created By"] ?? ""));

  return {
    c,
    agent: suivi ? { id: suivi.id, nom: suivi.name, initiales: suivi.initials, couleur: suivi.color, tel: suivi.tel } : undefined,
    agents: tous.filter((a) => a.actif).map((a) => ({ id: a.id, nom: a.name })),
    createur: createur?.name ?? "France Immeuble",
    anciennete: (() => {
      const iso = S2(c["Created Date"]);
      if (!iso) return undefined;
      const j = Math.round((Date.now() - new Date(iso).getTime()) / 86400000);
      return j > 0 ? ` (il y a ${j.toLocaleString("fr-FR")} jours)` : undefined;
    })(),

    immeubles: [...immeubles]
      .sort((a, b) => String(a.archived === true) .localeCompare(String(b.archived === true))
        || String(b["Modified Date"] ?? "").localeCompare(String(a["Modified Date"] ?? "")))
      .map((im) => ({
        id: String(im._id),
        agent: initialsOf(im.AGENT),
        agentCouleur: couleurOf(im.AGENT),
        libelle: imLabel(im),
        statut: String(im.Statut ?? "").replace(/^\d+ - /, "") || undefined,
        rang: statutOf(im),
        archive: phraseArchivage(im),
        dossier: typeof im.dossier === "number" && im.dossier > 0 ? `Dossier V${im.dossier}` : undefined,
        mandat: combien(im.MANDATs) > 0 ? `${combien(im.MANDATs)} mandat${combien(im.MANDATs) > 1 ? "s" : ""}` : undefined,
        surface: typeof im.surface_carrez === "number" && im.surface_carrez > 0
          ? `${Math.round(im.surface_carrez as number).toLocaleString("fr-FR")} m²` : undefined,
        occupation: typeof im.occupation_lots === "number" ? `${Math.round(im.occupation_lots as number)} %` : undefined,
        loyers: euros(im.fin_loyers_an) ?? undefined,
        renta: typeof im.fin_renta_ba === "number" && im.fin_renta_ba > 0
          ? `${(im.fin_renta_ba as number).toLocaleString("fr-FR")} %` : undefined,
        prix: euros(im.prix_hai) ?? undefined,
      } satisfies ImmeubleLigne)),

    recherches: recherchesBO.filter((r) => r.contact?.id === id),
    societes,

    mandats: [...mandats]
      .sort((a, b) => String(b.date_effet ?? "").localeCompare(String(a.date_effet ?? "")))
      .map((m) => {
        const st = S2(m.Statut);
        const recherche = String(m.Type ?? "").toLowerCase().includes("recherche");
        return {
          id: String(m._id),
          agent: initialsOf(m.AGENT),
          agentCouleur: couleurOf(m.AGENT),
          titre: `${S2(m.Type) ?? "Vente"}${S2(m.Type_exclu) ? ` ${m.Type_exclu}` : ""}`,
          periode: [jjmmaa(m.date_effet), jjmmaa(m.date_fin)].filter(Boolean).join(" - ") || undefined,
          statut: st,
          numero: m.numero ? `# ${m.numero}` : undefined,
          pdf: nomFichier(m.pdf_signed) ?? nomFichier(m.pdf),
          immeuble: lien(premier(m.IMMEUBLEs)),
          prix: euros(m.prix_hai) ? `${euros(m.prix_hai)} HAI` : undefined,
          recherche,
        } satisfies MandatLigne;
      }),

    /* « 85 propositions à relancer » : celles qui sont parties, sans réponse, et
       dont on n'a pas coupé les relances. Règle recoupée sur le BO.
       Le tri se fait ici : Supabase ordonne sur du texte JSON, ce qui range
       le 06/07 avant le 13/07. */
    propositions: [...propositions]
      .sort((a, b) => String(b.date_envoi ?? b["Created Date"] ?? "").localeCompare(String(a.date_envoi ?? a["Created Date"] ?? "")))
      .map((p) => {
      const st = S2(p.Statut);
      const im = ims.get(String(p.IMMEUBLE ?? ""));
      const dos = dossiers.get(String(p.DOSSIER ?? ""));
      const pdf = pdfAOuvrir(dos, derniers.get(String(p.IMMEUBLE ?? "")), S2(im?.adresse_ville));
      return {
        id: String(p._id),
        quand: `Proposition du ${jjmmaa(p.date_envoi) ?? jjmmaa(p["Created Date"]) ?? "?"}`,
        statut: st,
        motif: S2(p.motif_refus),
        commentaire: S2(p.commentaire),
        immeuble: im ? {
          id: String(p.IMMEUBLE), libelle: imLabel(im), prix: euros(im.prix_hai) ?? undefined,
          resume: resumeDepuisDoc(im, { dossier: derniers.get(String(p.IMMEUBLE)) }),
          court: objetDepuisDoc(im, derniers.get(String(p.IMMEUBLE))),
          lien: S2(derniers.get(String(p.IMMEUBLE))?.lien_partage),
          lienExpireLe: S2(derniers.get(String(p.IMMEUBLE))?.lien_expire_le),
          dossierId: S2(derniers.get(String(p.IMMEUBLE))?._id),
          dossierVersion: Number(derniers.get(String(p.IMMEUBLE))?.version) || undefined,
          pdf: urlPdfDossier(derniers.get(String(p.IMMEUBLE))),
          pdfNom: derniers.get(String(p.IMMEUBLE)) ? nomPdfDossier(S2(im.adresse_ville), derniers.get(String(p.IMMEUBLE))?.version) : undefined,
        } : undefined,
        aRelancer: st === "Envoyée" && p.stop_relances_yn !== true && !phraseHorsVente(im) && !motifSousOffre(im)
          && !suitesContact.get(cleSuite(id, String(p.IMMEUBLE ?? "")))?.offre,
        archivee: phraseHorsVente(im),
        sousOffre: motifSousOffre(im),
        offre: suitesContact.get(cleSuite(id, String(p.IMMEUBLE ?? "")))?.offre,
        visite: suitesContact.get(cleSuite(id, String(p.IMMEUBLE ?? "")))?.visite,
        visiteOuverte: suitesContact.get(cleSuite(id, String(p.IMMEUBLE ?? "")))?.visiteOuverte,
        refusee: (st ?? "").startsWith("Refus"),
        refusLe: jjmmaa(p.date_fin),
        stop: p.stop_relances_yn === true,
        noteLe: S2(p.commentaire_le),
        retourLe: dernierRetour(p),
        retourSms: S2(p.retour_sms) ? { texte: S2(p.retour_sms)!, le: jjmmaaOuDmy(p.retour_sms_le), lu: p.retour_sms_lu === true } : undefined,
        rcsDossierLe: S2(p.rcs_dossier_le), rcsInteresseLe: S2(p.rcs_interesse_le), rcsVisiteLe: S2(p.rcs_visite_le),
        email: S2(p.mail_adresse),
        depuis: S2(p.date_last_relance) ?? S2(p.date_envoi) ?? S2(p["Created Date"]),
        relanceLe: jjmmaa(p.date_last_relance),
        relancesSansReponse: phraseRelances(p),
        relances: Array.isArray(p.relances) ? (p.relances as { le: string; n: number; objet?: string; auto?: boolean; genre?: string }[]) : undefined,
        recherches: (Array.isArray(p.RECHERCHEs) ? (p.RECHERCHEs as unknown[]).map(String) : [])
          .map((rid) => ({ id: rid, libelle: recherchesDuContact.find((r) => r.id === rid)?.cible ?? "Recherche" })),
        dossier: dos
          ? {
              version: `V${typeof dos.version === "number" ? dos.version : S2(dos.version) ?? "?"}`,
              pdf: pdf?.url, pdfTitre: pdf?.titre,
            }
          : undefined,
        fiche: ficheProposition(im, lotsDesBiens.get(String(p.IMMEUBLE ?? "")) ?? []),
      } satisfies PropositionLigne;
    }),

    questions: questionsBO.filter((q) => q.contact?.id === id),

    visites: [...visites]
      .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")))
      .map((v) => {
        const st = S2(v.Statut);
        return {
          id: String(v._id),
          agent: initialsOf(v.AGENT),
          agentCouleur: couleurOf(v.AGENT),
          titre: `Visite du ${jjmmaa(v.date) ?? "?"}`,
          statut: st,
          ton: st === "Effectuée" ? "green" : st === "Annulée" ? "red" : "orange",
          details: [S2(v.source) ?? "", S2(v.motif_annulation) ?? ""].filter(Boolean),
          commentaire: S2(v.commentaire_interne) ?? S2(v.rex_fi),
          immeuble: lien(String(v.IMMEUBLE ?? "")),
        } satisfies ActeLigne;
      }),

    offres: [...offres]
      .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")))
      .map((o) => {
        const st = S2(o.Statut);
        return {
          id: String(o._id),
          agent: initialsOf(premier(o.SUIVIs)),
          agentCouleur: couleurOf(premier(o.SUIVIs)),
          titre: `Offre du ${jjmmaa(o.date) ?? "?"}`,
          statut: st,
          ton: st && ["Acceptée", "Vendu", "Compromis signé", "Vente prévue"].includes(st)
            ? "green" : st === "Refusée" ? "red" : "orange",
          details: [
            euros(o.prix_hai) ? `${euros(o.prix_hai)} HAI` : "",
            euros(o.prix_nv) ? `${euros(o.prix_nv)} net vendeur` : "",
            jjmmaa(o.date_compromis) ? `compromis le ${jjmmaa(o.date_compromis)}` : "",
            jjmmaa(o.date_acte) ? `acte le ${jjmmaa(o.date_acte)}` : "",
            S2(o.motif_refus) ?? "",
          ].filter(Boolean),
          commentaire: S2(o.commentaire),
          immeuble: lien(premier(o.IMMEUBLEs)),
        } satisfies ActeLigne;
      }),

    suivis: [...suivis]
      .sort((a, b) => String(b.date_start ?? b["Created Date"] ?? "").localeCompare(String(a.date_start ?? a["Created Date"] ?? "")))
      .map((s) => ({
        id: String(s._id),
        agent: initialsOf(s.AGENT),
        agentCouleur: couleurOf(s.AGENT),
        quand: jjmmaa(s.date_start ?? s["Created Date"]) ?? "?",
        type: S2(s.Type),
        statut: S2(s.Statut),
        canal: Array.isArray(s.Canals) ? (s.Canals as string[]).join(", ") || undefined : S2(s.Canals),
        relance: jjmmaa(s.date_relance),
        notes: S2(s.notes) ?? "",
        immeuble: lien(premier(s.IMMEUBLEs)),
      } satisfies SuiviLigne)),

    aRelancer: propositions.filter((p) => S2(p.Statut) === "Envoyée" && p.stop_relances_yn !== true
      && !phraseHorsVente(ims.get(String(p.IMMEUBLE ?? ""))) && !motifSousOffre(ims.get(String(p.IMMEUBLE ?? "")))
      && !suitesContact.get(cleSuite(id, String(p.IMMEUBLE ?? "")))?.offre).length,

    mandatRechercheActif: mandats.some((m) =>
      String(m.Type ?? "").toLowerCase().includes("recherche") && S2(m.Statut) === "En cours"),

    promotion: (() => {
      /* La légende de MAV (19/11) fait foi, et la base l'applique déjà toute
         seule (fi_note_monter). Cette proposition ne sert donc plus qu'aux
         fiches que l'automatisme n'a pas montées : une note baissée à la main.
         A : il a acheté. B : il a visité ou fait une offre. C : nous avons
         échangé — un suivi écrit par l'agence, pas un dossier envoyé. */
      const abouti = offres.find((o) => String(o.Statut ?? "") === "Vendu");
      /* #605 (MAV, 05/11) : « un client qui n'a pas encore été appelé ne peut
         être automatiquement en C. De toute façon les propriétaires ne sont pas
         forcément acheteurs, donc le mieux c'est de ne pas mettre de note pour
         les vendeurs. » Un vendeur qui n'est pas aussi acheteur n'est jamais
         classé d'office ; et les suivis que le site écrit tout seul (formulaire,
         compte client) ne valent pas un contact de l'agence. */
      if (c.vendeur === true && c.acheteur !== true) return undefined;
      const suivisAgence = suivis.filter((s) => {
        const canaux = Array.isArray(s.Canals) ? (s.Canals as unknown[]).map(String) : [String(s.Canals ?? "")];
        return String(s.Type ?? "") !== "Formulaire" && !canaux.some((k) => k === "Formulaire" || k === "Site");
      });
      const merite = abouti ? "A" : offres.length > 0 || visites.length > 0 ? "B"
        : c.acheteur === true && suivisAgence.length > 0 ? "C" : undefined;
      if (!merite || rangNote(merite) >= rangNote(S2(c.Note))) return undefined;
      const quand = jjmmaa(abouti?.date_acte ?? abouti?.date_compromis ?? abouti?.date);
      const motif = merite === "A"
        ? `a acheté${quand ? ` le ${quand}` : ""}`
        : merite === "B"
          ? [offres.length ? `${offres.length} offre${offres.length > 1 ? "s" : ""}` : "",
             visites.length ? `${visites.length} visite${visites.length > 1 ? "s" : ""}` : ""].filter(Boolean).join(" et ")
          : `${suivisAgence.length} échange${suivisAgence.length > 1 ? "s" : ""} noté${suivisAgence.length > 1 ? "s" : ""}`;
      return { note: merite, motif };
    })(),
  };
}

/* ============================ Recherche texte ============================
   Le champ de recherche du BO est écrit dans un ordre imposé — « voci romain
   0647… » — et le nom et le prénom sont deux colonnes distinctes. Chercher la
   phrase entière ne pouvait donc pas marcher : « romain » sortait la fiche,
   « romain voc » ne sortait plus rien (retour #123).

   On cherche donc MOT À MOT : chaque mot doit se trouver quelque part, peu
   importe où et dans quel ordre. « romain voci », « voci romain » et
   « cohen j » ramènent la même fiche. */

/** Les mots de la recherche, nettoyés des caractères qui cassent PostgREST. */
export function motsRecherche(q: string): string[] {
  return (q ?? "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    // Réservés du langage de filtre : virgule, parenthèses, guillemets, jokers.
    .map((m) => m.replace(/[%*(),"\\]/g, ""))
    .filter(Boolean)
    // Au-delà de cinq mots, la requête n'apporte plus rien et s'allonge pour rien.
    .slice(0, 5);
}

/**
 * Le filtre PostgREST correspondant : un ET de OU — un OU par mot, sur toutes
 * les colonnes interrogées. Rend `null` quand il n'y a rien à chercher.
 */
/** Comme `fi_sans_accents` en base : minuscules, accents ôtés, œ → o, æ → a. */
export const sansAccents = (t: string) =>
  t.toLowerCase().replace(/œ/g, "o").replace(/æ/g, "a").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function filtreMots(champs: string[], mots: string[]): [string, string] | null {
  if (!mots.length || !champs.length) return null;
  /* Retour #651 : « je veux ne pas avoir à écrire les accents ». Chaque mot
     est aussi cherché, sans accents, dans la colonne `cherche` que la base
     calcule sans accents (immeubles, contacts, mandats, propositions). */
  const liste = (m: string) => [...champs.map((c) => `data->>${c}.ilike.*${m}*`), `cherche.ilike.*${sansAccents(m)}*`].join(",");
  if (mots.length === 1) return ["or", `(${liste(mots[0])})`];
  return ["and", `(${mots.map((m) => `or(${liste(m)})`).join(",")})`];
}

/** Recherche globale (mot à mot) : immeubles, contacts, mandats. */
export async function globalSearch(q: string): Promise<{
  immeubles: ListCard[]; contacts: ListCard[]; mandats: ListCard[];
}> {
  await loadInitials();
  const mots = motsRecherche(q);
  if (!mots.length || !USE_SB) return { immeubles: [], contacts: [], mandats: [] };
  /* Nom et prénom sont deux colonnes, et searchfield les écrit dans un seul
     ordre : on interroge les trois, mot à mot (retour #123). */
  const CHAMPS: Record<string, string[]> = {
    immeuble: ["searchfield"],
    contact: ["searchfield", "nom", '"prénom"', "entreprise_nom", "email"],
    mandat: ["searchfield"],
  };
  const search = async (type: string) => {
    const p = new URLSearchParams({ select: "data", limit: "20" });
    const f = filtreMots(CHAMPS[type] ?? ["searchfield"], mots);
    if (f) p.append(f[0], f[1]);
    if (type === "contact") p.append("or", "(data->>archived.is.null,data->>archived.eq.false)");
    const res = await fetch(`${SB_URL}/rest/v1/bo_${type}?${p}`, {
      headers: { apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY!}` },
      cache: "no-store",
    });
    if (!res.ok) return [] as Record<string, unknown>[];
    return ((await res.json()) as { data: Record<string, unknown> }[]).map((r) => r.data);
  };
  const [ims, cts, mds] = await Promise.all([search("immeuble"), search("contact"), search("mandat")]);
  return {
    immeubles: ims.map((im) => ({
      id: String(im._id), href: `/bien/${im._id}`, avatar: initialsOf(im.AGENT), avatarCouleur: couleurOf(im.AGENT),
      title: imLabel(im), sub: String(im.Statut ?? "").replace(/^\d+ - /, "") || undefined,
      right: [euros(im.prix_hai) ?? ""].filter(Boolean), group: "r",
    })),
    contacts: cts.map((c) => ({
      id: String(c._id), href: `/contact/${c._id}`, avatar: initialsOf(c.SUIVI), avatarCouleur: couleurOf(c.SUIVI),
      title: [c["Civilité"], c["prénom"], c.nom].filter(Boolean).join(" ") || String(c.entreprise_nom ?? "Contact"),
      sub: [c.portable_formatted ?? c.portable, c.email].filter(Boolean).join(" · ") || undefined,
      group: "r",
    })),
    mandats: mds.map((m) => ({
      id: String(m._id), href: `/mandat/${m._id}`, avatar: initialsOf(m.AGENT), avatarCouleur: couleurOf(m.AGENT),
      title: `${m.Type ?? "Vente"} ${m.Type_exclu ?? ""} ${m.numero ? `#${m.numero}` : "· Pas de numéro"}`,
      sub: String(m.Statut ?? "") || undefined, group: "r",
    })),
  };
}

/* ===================== Listes paginées côté serveur =====================
   Les tables volumineuses (42 800 contacts, 27 500 propositions) ne peuvent
   pas être chargées entièrement dans le navigateur : on demande à Supabase la
   tranche voulue et le total exact, et la recherche se fait en base. */

export type PageListe = { rows: ListCard[]; total: number };

/** Une tranche de table avec total exact, recherche et tri. */
async function sbPage(
  type: string,
  opts: {
    q?: string;
    /** Colonnes jsonb interrogées par la recherche. */
    champs: string[];
    page: number;
    taille: number;
    tri?: string;
    /** Filtres supplémentaires `clé=valeur` sur le jsonb. */
    egal?: Record<string, string>;
    /** Les fiches supprimées (`archived`) : écartées, ou elles seules. */
    supprimes?: "sans" | "seuls";
    /** Contacts : la base des immeubles (sans les particuliers) ou celle des
     *  particuliers seuls (MAV, 18/12 : « faut vraiment que ce soit séparé »). */
    base?: "immeubles" | "particuliers";
  },
): Promise<{ rows: Record<string, unknown>[]; total: number }> {
  if (!SB_KEY) return { rows: [], total: 0 };
  const p = new URLSearchParams({ select: "data" });
  /* Mot à mot, dans n'importe quel ordre : « romain voc » et « voci romain »
     doivent tomber sur la même fiche (retour #123). */
  const f = filtreMots(opts.champs, motsRecherche(opts.q ?? ""));
  if (f) p.append(f[0], f[1]);
  for (const [k, v] of Object.entries(opts.egal ?? {})) {
    p.append(`data->>${/^\w+$/.test(k) ? k : `"${k}"`}`, `eq.${v}`);
  }
  /* Une case jamais cochée n'est pas écrite : « non supprimée » se dit
     « absente ou fausse », pas « égale à faux ». */
  /* Une case jamais cochée n'est pas écrite : « non » se dit « absente ou
     fausse ». Deux de ces conditions se joignent par un `and`. */
  const ou: string[] = [];
  if (opts.supprimes === "sans") ou.push("or(data->>archived.is.null,data->>archived.eq.false)");
  if (opts.supprimes === "seuls") p.append("data->>archived", "eq.true");
  if (opts.base === "immeubles") ou.push("or(data->>particulier.is.null,data->>particulier.eq.false)");
  if (opts.base === "particuliers") p.append("data->>particulier", "eq.true");
  if (ou.length === 1) p.append("or", ou[0].slice(2));
  if (ou.length > 1) p.append("and", `(${ou.join(",")})`);
  p.set("order", `${opts.tri ?? "bubble_modified"}.desc`);
  p.set("limit", String(opts.taille));
  p.set("offset", String((opts.page - 1) * opts.taille));
  // Même cache et même étiquette que le reste des lectures : une page de
  // contacts revue trois secondes plus tard ne repart pas au serveur.
  const { lignes, total } = await lirePage(type, p.toString(), true).catch(() => ({ lignes: [], total: 0 }));
  return { rows: lignes, total };
}

/** Contacts : la table fait 42 800 lignes, tout passe par la base. */
/**
 * La qualité d'un contact, telle que le BO l'écrit sous son nom.
 *
 * Un particulier reste « Particulier ». Une personne morale prend le nom de sa
 * société. Un agent immobilier est nommé comme tel, son agence entre
 * parenthèses quand on la connaît — c'est ce qui évite d'écrire à un confrère
 * comme on écrirait à un vendeur.
 */
function qualiteContact(c: Record<string, unknown>): string {
  const societe = S2(c.entreprise_nom);
  if (estAgentContact(c)) return societe ? `Agent immobilier (${societe})` : "Agent immobilier";
  return societe ?? "Particulier";
}

/**
 * Ce contact est-il un agent immobilier ?
 *
 * Deux écritures dans la base pour le même fait : le booléen `agent` et le
 * profil « Agent immobilier » dans `Types`. Bubble les tient ensemble ; le BO
 * lit l'un OU l'autre pour ne jamais prendre un confrère pour un client
 * (retour du 24/09 : « il faut bien qu'il soit considéré comme agent
 * immobilier et son picto change »).
 */
export function estAgentContact(c: Record<string, unknown> | undefined): boolean {
  if (!c) return false;
  return c.agent === true
    || (Array.isArray(c.Types) && (c.Types as string[]).includes("Agent immobilier"));
}

const combien = (v: unknown) => (Array.isArray(v) ? v.length : 0);

/**
 * Retour #698 : l'activité d'acquéreur d'une page de contacts, en une lecture
 * (`fi_activite_contacts`, règle du retour reprise du rapport de
 * commercialisation). Une panne ne vide pas la liste : la carte se passe
 * simplement de ces compteurs.
 */
async function activiteContacts(ids: string[]) {
  const out = new Map<string, NonNullable<ListCard["activite"]>>();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
  if (!key || ids.length === 0) return out;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/fi_activite_contacts`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ids }), cache: "no-store",
    });
    if (!r.ok) return out;
    for (const l of (await r.json()) as { contact_id: string; propositions: number; retours: number; visites: number; offres: number }[]) {
      out.set(l.contact_id, { propositions: l.propositions, retours: l.retours, visites: l.visites, offres: l.offres });
    }
  } catch { /* sans compteurs */ }
  return out;
}

export async function listContactsPage(
  q: string, page: number, taille: number,
  /** Identifiant d'agent, ou vide pour tous les contacts. */
  agentId = "",
  /** Classe A–D, ou vide (#401 : le filtre de la colonne de gauche). */
  note = "",
  /** MAV, 23/11 : un contact supprimé sort de la liste ; `true` ne montre
   *  qu'eux (« Contacts supprimés »), pour pouvoir en rétablir un. */
  supprimes = false,
  /** Le mode Bloc montre la base des immeubles, le mode Détail celle des particuliers. */
  base?: "immeubles" | "particuliers",
): Promise<PageListe> {
  await loadInitials();
  const egal: Record<string, string> = {};
  if (agentId) egal.SUIVI = agentId;
  if (/^[A-D]$/.test(note)) egal.Note = note;
  const { rows, total } = await sbPage("contact", {
    q, page, taille,
    champs: ["searchfield", "nom", '"prénom"', "email", "portable", "entreprise_nom"],
    egal: Object.keys(egal).length ? egal : undefined,
    supprimes: supprimes ? "seuls" : "sans",
    base,
  });
  const activite = await activiteContacts(rows.map((c) => String(c._id)));
  return {
    total,
    rows: rows.map((c) => {
      const nom = [c["Civilité"], c["prénom"], c.nom].filter(Boolean).join(" ");
      const estAgent = estAgentContact(c);
      const tel = c.portable_formatted ?? c.portable;
      return {
        id: String(c._id),
        href: `/contact/${c._id}`,
        avatar: initialsOf(c.SUIVI), avatarCouleur: couleurOf(c.SUIVI),
        title: nom || String(c.entreprise_nom ?? "Contact"),
        sub: [tel, c.email].filter(Boolean).join(" · ") || undefined,
        tel: tel ? String(tel) : undefined,
        email: c.email ? String(c.email) : undefined,
        prenom: c["prénom"] ? String(c["prénom"]) : undefined,
        nomFamille: c.nom ? String(c.nom) : undefined,
        /* Sous « Contacts supprimés », la carte dit pourquoi la fiche est là. */
        qualite: c.archived === true ? `Supprimé${c.motif_archivage ? ` — ${c.motif_archivage}` : ""}`
          : c.particulier === true ? `Particulier (Détail) · ${qualiteContact(c)}` : qualiteContact(c),
        estAgent,
        compteurs: { recherches: combien(c.RECHERCHEs), immeubles: combien(c.IMMEUBLES) },
        activite: activite.get(String(c._id)),
        grade: gradeOf(c),
        group: "tous",
      } satisfies ListCard;
    }),
  };
}

/** Propositions : ~27 500 lignes, même traitement. */
export async function listPropositionsPage(q: string, page: number, taille: number): Promise<PageListe> {
  await loadInitials();
  const { rows, total } = await sbPage("proposition", {
    q, page, taille,
    champs: ["searchfield", "mail_adresse", "Statut"],
  });
  const ims = await imLabelMap(rows.map((p) => String(p.IMMEUBLE ?? "")));
  const contacts = await contactMap(rows.map((p) => String(p.ACHETEUR ?? p.CONTACT ?? "")));
  return {
    total,
    rows: rows.map((p) => {
      const st = String(p.Statut ?? "");
      const c = contacts.get(String(p.ACHETEUR ?? p.CONTACT ?? ""));
      return {
        id: String(p._id),
        href: p.IMMEUBLE ? `/bien/${p.IMMEUBLE}` : undefined,
        avatar: initialsOf(p.AGENT), avatarCouleur: couleurOf(p.AGENT),
        title: `Proposition du ${dmy(p.date_envoi ?? p["Created Date"]) ?? "?"}`,
        sub: imLabel(ims.get(String(p.IMMEUBLE ?? ""))) || undefined,
        acquereur: contactLabel(c) || undefined,
        grade: gradeOf(c),
        badge: st ? { label: st, tone: st === "Acceptée" ? "green" : st === "Refusée" ? "red" : "orange" } : undefined,
        group: "toutes",
      } satisfies ListCard;
    }),
  };
}

/* ===================== Objectifs ===================== */

/** Libellés du BO et répartition prioritaires / secondaires (relevés sur les
 *  captures : les prioritaires sont les 5 objectifs de la chaîne de vente). */
const OBJECTIFS_META: Record<string, { label: string; unite: "nb" | "pct"; priorite: "prioritaire" | "secondaire" }> = {
  "Formulaires": { label: "Formulaires transformés", unite: "pct", priorite: "prioritaire" },
  "Immeubles": { label: "Immeubles créés", unite: "nb", priorite: "prioritaire" },
  "Estimations": { label: "Immeubles estimés", unite: "nb", priorite: "prioritaire" },
  "Mandats (%)": { label: "Mandats signés (%)", unite: "pct", priorite: "prioritaire" },
  "Offres": { label: "Offres", unite: "nb", priorite: "prioritaire" },
  "Recherches": { label: "Recherches créées", unite: "nb", priorite: "secondaire" },
  "Mandats (nb)": { label: "Mandats signés", unite: "nb", priorite: "secondaire" },
  "Retours A/B": { label: "Retour des propositions A et B", unite: "pct", priorite: "secondaire" },
  "Retours C/D": { label: "Retour des propositions C et D", unite: "pct", priorite: "secondaire" },
};

export type Objectif = {
  id: string;
  type: string;
  label: string;
  unite: "nb" | "pct";
  priorite: "prioritaire" | "secondaire";
  ordre: number;
  /** Agent concerné, absent pour l'objectif France Immeuble. */
  agent?: string;
  periode: string;
  debut: string;
  fin: string;
  cible: number;
  valeur: number;
  avancement: number;
  /** Éléments comptabilisés : réussis, manqués, total. */
  reussis: string[];
  manques: string[];
  tous: string[];
};

export type ObjectifsData = {
  objectifs: Objectif[];
  /** Libellé des éléments listés au dépliage (immeuble, contact…). */
  libelles: Record<string, string>;
  periodes: string[];
};

/** Objectifs d'une période (mois), tous agents confondus. */
export async function getObjectifs(periode?: string): Promise<ObjectifsData> {
  const rows = await fetchAll("objectif", undefined, 4000).catch(() => []);
  const noms = new Map((await agents()).map((a) => [a.id, a.name] as const));

  const mois = (d: unknown) => (typeof d === "string" ? d.slice(0, 7) : "");
  const periodes = [...new Set(rows.map((o) => mois(o.start)).filter(Boolean))].sort().reverse();
  const cible = periode && periodes.includes(periode) ? periode : periodes[0];

  const objectifs = rows
    .filter((o) => mois(o.start) === cible)
    .map((o) => {
      const type = String(o.Type ?? "");
      const meta = OBJECTIFS_META[type] ?? { label: type, unite: "nb" as const, priorite: "secondaire" as const };
      const liste = (k: string) => (Array.isArray(o[k]) ? (o[k] as string[]) : []);
      return {
        id: String(o._id),
        type,
        label: meta.label,
        unite: meta.unite,
        priorite: meta.priorite,
        ordre: typeof o.ordre === "number" ? (o.ordre as number) : 99,
        agent: typeof o.AGENT === "string" ? (noms.get(o.AGENT as string) ?? "Agent") : undefined,
        periode: cible,
        debut: String(o.start ?? ""),
        fin: String(o.end ?? ""),
        cible: typeof o.objectif === "number" ? (o.objectif as number) : 0,
        valeur: typeof o.out_front_value === "number" ? (o.out_front_value as number) : 0,
        avancement: typeof o["completion_%"] === "number" ? (o["completion_%"] as number) : 0,
        reussis: liste("out_done_ids"),
        manques: liste("out_failed_ids"),
        tous: liste("out_all_ids"),
      } satisfies Objectif;
    })
    .sort((a, b) => a.ordre - b.ordre || (a.agent ?? "").localeCompare(b.agent ?? ""));

  // Libellés des éléments comptés : immeubles d'abord, contacts ensuite.
  const ids = [...new Set(objectifs.flatMap((o) => o.tous))].slice(0, 400);
  const libelles: Record<string, string> = {};
  const [imsO, ctsO] = await Promise.all([parIds("immeuble", ids), parIds("contact", ids)]);
  imsO.forEach((im) => { libelles[String(im._id)] = imLabel(im); });
  ctsO.forEach((c) => { libelles[String(c._id)] = contactLabel(c) || String(c.email ?? ""); });

  return { objectifs, libelles, periodes };
}

/* ===================== Acheteurs : matching & commercialisation ===================== */

export type AcheteursData = {
  /** Toutes les recherches actives, servant de vivier au matching. */
  recherches: Record<string, unknown>[];
  contacts: Map<string, Record<string, unknown>>;
  matchs: Record<string, unknown>[];
  commercialisations: Record<string, unknown>[];
  criteres: import("@/lib/bo/matching").CriteresBien;
  /** Les contacts qui ont déjà une proposition pour cet immeuble, quelle que
   *  soit la commercialisation (MAV, 13/11 : Sin-le-Noble renvoyé à 162
   *  acquéreurs qui l'avaient déjà reçu). */
  dejaRecus: string[];
  /** Ce que chaque recherche refuse (#332). Le matching de la commercialisation
   *  ne les appliquait pas : seul l'écran Recherches les lisait (MAV, 13/11,
   *  Sin-le-Noble envoyé à une recherche qui excluait le logement). */
  exclusions: Map<string, import("@/lib/bo/matching").ExclusionsRecherche>;
};

/**
 * L'historique seul — matchings et commercialisations — sans le vivier
 * (retour #420 : « chargement du vivier d'acquéreurs, ça ne sert à rien, ça
 * devrait se faire que lorsqu'on fait une recherche de nouveaux acquéreurs »).
 * Deux requêtes courtes : l'onglet s'affiche tout de suite.
 */
export async function getHistoriqueAcheteurs(immeubleId: string) {
  const [matchs, commercialisations] = await Promise.all([
    fetchAll("match", [{ key: "in_IMMEUBLE", constraint_type: "equals", value: immeubleId }], 100).catch(() => []),
    fetchAll("commercialisation", [{ key: "IMMEUBLE", constraint_type: "equals", value: immeubleId }], 100).catch(() => []),
  ]);
  const tri = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    String(b["Created Date"] ?? "").localeCompare(String(a["Created Date"] ?? ""));
  return { matchs: [...matchs].sort(tri), commercialisations: [...commercialisations].sort(tri) };
}

/** Vivier acquéreurs + historique des campagnes d'un immeuble. */
export async function getAcheteurs(immeubleId: string): Promise<AcheteursData | null> {
  const one = await bq("immeuble", { constraints: [{ key: "_id", constraint_type: "equals", value: immeubleId }], limit: 1 });
  const im = one.results[0];
  if (!im) return null;

  const [recherches, matchs, commercialisations, adresses, propositions, exclusions] = await Promise.all([
    /* « non archivée » et non « archivée = non » (22/09) : 983 recherches
       sur 1 951 n'ont jamais eu la case touchée, Bubble les compte comme
       actives, et le matching de Livry-Gargan en rendait 165 au lieu de 309. */
    fetchAll("recherche", [{ key: "archived", constraint_type: "is not true", value: "true" }], 4000).catch(() => []),
    fetchAll("match", [{ key: "in_IMMEUBLE", constraint_type: "equals", value: immeubleId }], 100).catch(() => []),
    fetchAll("commercialisation", [{ key: "IMMEUBLE", constraint_type: "equals", value: immeubleId }], 100).catch(() => []),
    fetchAll("adresse", [{ key: "IMMEUBLE", constraint_type: "equals", value: immeubleId }], 2).catch(() => []),
    fetchAll("proposition", [{ key: "IMMEUBLE", constraint_type: "equals", value: immeubleId }], 5000, undefined, ["ACHETEUR"]).catch(() => []),
    toutesLesExclusions().catch(() => new Map()),
  ]);
  const dejaRecus = [...new Set(propositions.map((p) => String(p.ACHETEUR ?? "")).filter(Boolean))];

  // Les recherches pointent 1 900 contacts : les charger d'un bloc coûte
  // moins qu'une vingtaine de requêtes « id in (…) » à la chaîne.
  const contacts = new Map<string, Record<string, unknown>>();
  for (const c of await fetchAll("contact", undefined, 6000).catch(() => [])) {
    contacts.set(String(c._id), c);
  }

  // La ville et le code postal vivent sur l'enregistrement « adresse ».
  const adr = adresses[0];
  const cp = String(adr?.zipcode ?? "");
  const num = (v: unknown) => (typeof v === "number" ? v : undefined);
  /* Les destinations de l'immeuble, TOUTES (22/09). On ne passait que la
     principale, et « Mixte » devenait « aucune contrainte » : le matching
     retenait des acquéreurs qui ne veulent que de la logistique ou des
     bureaux pour un immeuble logements + commerces. Bubble matche avec la
     liste `Destinations` de la fiche ; c'est elle qu'on passe, la principale
     ne servant qu'à défaut. */
  const repartition = (await repartitionDes([immeubleId])).get(immeubleId);
  const dest = String(im.Destination_principale ?? "");
  /* MAV (12/11) : le type de l'immeuble se déduit TOUJOURS de son état
     locatif ; la liste de la fiche ne sert que sans lot saisi. Ce sont ces
     destinations que l'écran montre et que le matching enregistre. */
  const desLots = destinationsDesLots(repartition);
  const destinations = desLots.length > 0 ? desLots
    : Array.isArray(im.Destinations) && (im.Destinations as unknown[]).length > 0
      ? (im.Destinations as unknown[]).map(String).filter(Boolean)
      : dest && dest !== "Mixte" ? [dest] : [];

  return {
    /* Un contact supprimé ne reçoit plus rien (MAV, 23/11) : ses recherches
       n'arrivent même pas à l'écran — ni dans le matching, ni dans une
       sélection rouverte, ni dans les ajouts à la main. */
    recherches: recherches.filter((r) => contacts.get(String(r.ACHETEUR ?? ""))?.archived !== true),
    contacts,
    dejaRecus,
    exclusions,
    matchs: [...matchs].sort((a, b) => String(b["Created Date"] ?? "").localeCompare(String(a["Created Date"] ?? ""))),
    commercialisations: [...commercialisations].sort((a, b) =>
      String(b["Created Date"] ?? "").localeCompare(String(a["Created Date"] ?? "")),
    ),
    criteres: {
      immeubleId,
      prix: num(im.prix_hai),
      surface: num(im.surface_carrez),
      /* #634 : l'occupation des lots principaux, relue sur l'état locatif ;
         le chiffre gardé sur la fiche ne sert qu'à un immeuble sans lot. */
      occupation: repartition?.occupation ?? num(im.occupation_lots),
      renta: rentaPotentielle(im),
      travaux: num(im.travaux_total),
      ville: String(adr?.ville_name ?? ""),
      /* 974 et non 97, 2A et non 20 : les villes se comparent désormais avec
         leur département (« Saint-Denis (974) », MAV 13/11). La région sert
         aux exclusions par région, absentes jusqu'ici de ce matching. */
      departement: codeDepartement(String(im.adresse_dpt ?? ""), cp) ?? cp.slice(0, 2),
      codePostal: cp || undefined,
      region: regionDe(String(im.adresse_dpt ?? ""), cp),
      destinations,
      cibles: Array.isArray(im.Cibles) ? (im.Cibles as string[]) : [],
      repartition,
      /* Une fiche de lot ne part qu'aux recherches qui acceptent les lots (§7.11). */
      lot: estDetail(im),
      /* Le locataire d'un bien en copropriété, pour l'exclusion par type de
         locataire (MAV, 18/12) ; ceux des lots sont dans `repartition`. */
      activites: activitesDuLocataire(im.locataire_local),
      enCopro: im.en_copropriete === true,
    },
  };
}

/* ============================================================ Module Mails
 *
 * Livraison 1 : l'écran est servi par `bo_mail`, la table que le BO Bubble
 * remplit depuis toujours à chaque envoi (657 lignes, déjà rattachées à
 * l'immeuble, l'estimation et le suivi). La relève IMAP viendra alimenter la
 * même table avec les messages entrants — l'écran n'aura pas à changer.
 */

export type FilMail = {
  id: string;
  /** Entrant ou sortant. Tant qu'IMAP n'est pas branché : tout est sortant. */
  entrant: boolean;
  objet: string;
  extrait: string;
  corps: string;
  /** Nom lisible de l'interlocuteur (pas de l'agent). */
  qui: string;
  adresse: string;
  date?: string;
  contactId?: string;
  immeubleId?: string;
  immeubleLabel?: string;
  estimationId?: string;
  suiviId?: string;
  /** Nombre de pièces jointes. */
  pj: number;
  /** Pile d'affichage : rattaché à une affaire, ou à classer. */
  pile: "affaires" | "a_classer";
};

/** Le corps des mails du BO porte un balisage façon BBCode : on le retire. */
const texteBrut = (v: unknown) =>
  typeof v === "string"
    ? v.replace(/\[url=[^\]]*\]|\[\/?[a-z]+\]/gi, "").replace(/\s+/g, " ").trim()
    : "";

export async function listMails(limite = 200): Promise<FilMail[]> {
  const rows = await fetchAll("mail", undefined, limite, { field: "Created Date", desc: true }).catch(() => []);
  if (rows.length === 0) return [];

  const ims = await imLabelMap(rows.map((m) => String(m.IMMEUBLE ?? "")));
  const contactIds = [...new Set(rows.flatMap((m) => [String(m.TO ?? ""), String(m.FROM ?? "")]).filter(Boolean))];
  const contacts = new Map<string, Record<string, unknown>>();
  for (const c of await parIds("contact", contactIds)) contacts.set(String(c._id), c);

  return rows.map((m) => {
    // Sans direction enregistrée, un mail de `bo_mail` est un envoi du BO :
    // c'est la seule chose que Bubble écrivait. IMAP posera `direction`.
    const entrant = m.direction === "in";
    const imId = typeof m.IMMEUBLE === "string" ? (m.IMMEUBLE as string) : undefined;
    // L'interlocuteur, c'est toujours l'autre : le destinataire d'un envoi,
    // l'expéditeur d'une réception.
    const autreId = String((entrant ? m.FROM : m.TO) ?? "");
    const autre = contacts.get(autreId);
    const corps = texteBrut(m.body);
    const im = imId ? ims.get(imId) : undefined;
    return {
      id: String(m._id),
      entrant,
      objet: typeof m.subject === "string" && m.subject ? (m.subject as string) : "(sans objet)",
      extrait: corps.slice(0, 150),
      corps,
      qui: contactLabel(autre) || String(m.to ?? m.sender_name ?? "—"),
      adresse: String((entrant ? m.from : m.to) ?? ""),
      date: typeof m.date_envoi === "string" ? (m.date_envoi as string)
        : typeof m["Created Date"] === "string" ? (m["Created Date"] as string) : undefined,
      contactId: autreId || undefined,
      immeubleId: imId,
      immeubleLabel: im ? String(im.adresse_ville ?? "") : undefined,
      estimationId: typeof m.ESTIMATION === "string" ? (m.ESTIMATION as string) : undefined,
      suiviId: typeof m.SUIVI === "string" ? (m.SUIVI as string) : undefined,
      pj: Array.isArray(m.FILEs) ? (m.FILEs as unknown[]).length : 0,
      pile: imId || m.ESTIMATION ? "affaires" : "a_classer",
    } satisfies FilMail;
  });
}

/** Le vivier des salves (retour #108) : contacts, immeubles et recherches
 *  assemblés en candidats triables. Les trois lectures sont déjà en cache et
 *  partagées avec les écrans Contacts et Recherches — cet appel ne coûte donc
 *  rien de plus une fois l'app chaude. */
export async function vivierMails(): Promise<Vivier> {
  const [contacts, immeubles, recherches, refus] = await Promise.all([
    fetchAll("contact", undefined, 5000).catch(() => []),
    fetchAll("immeuble", [{ key: "archived", constraint_type: "equals", value: "false" }], 3000).catch(() => []),
    fetchAll("recherche", undefined, 3000).catch(() => []),
    import("@/lib/bo/campagnes").then((m) => m.adressesDesabonnees()).catch(() => new Set<string>()),
  ]);
  return assemblerVivier(contacts, immeubles, recherches, refus);
}

/** Les échanges d'un contact, pour l'onglet « Échanges » de sa fiche. */
export async function mailsDuContact(contactId: string): Promise<FilMail[]> {
  const [recus, envoyes] = await Promise.all([
    fetchAll("mail", [{ key: "FROM", constraint_type: "equals", value: contactId }], 100).catch(() => []),
    fetchAll("mail", [{ key: "TO", constraint_type: "equals", value: contactId }], 100).catch(() => []),
  ]);
  const rows = [...recus, ...envoyes].filter((m, i, t) => t.findIndex((x) => x._id === m._id) === i);
  if (rows.length === 0) return [];
  const ims = await imLabelMap(rows.map((m) => String(m.IMMEUBLE ?? "")));
  return rows
    .map((m) => {
      const corps = texteBrut(m.body);
      const imId = typeof m.IMMEUBLE === "string" ? (m.IMMEUBLE as string) : undefined;
      const im = imId ? ims.get(imId) : undefined;
      return {
        id: String(m._id),
        entrant: m.direction === "in" || m.FROM === contactId,
        objet: typeof m.subject === "string" && m.subject ? (m.subject as string) : "(sans objet)",
        extrait: corps.slice(0, 150),
        corps,
        qui: "",
        adresse: String(m.to ?? ""),
        date: typeof m.date_envoi === "string" ? (m.date_envoi as string)
          : typeof m["Created Date"] === "string" ? (m["Created Date"] as string) : undefined,
        contactId,
        immeubleId: imId,
        immeubleLabel: im ? String(im.adresse_ville ?? "") : undefined,
        estimationId: typeof m.ESTIMATION === "string" ? (m.ESTIMATION as string) : undefined,
        suiviId: typeof m.SUIVI === "string" ? (m.SUIVI as string) : undefined,
        pj: Array.isArray(m.FILEs) ? (m.FILEs as unknown[]).length : 0,
        pile: imId ? "affaires" : "a_classer",
      } satisfies FilMail;
    })
    .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
}

/* ========================================================= Découpe (option A)
 *
 * La couche opération vit dans CE projet, au-dessus de bo_immeuble : c'est là
 * que sont les 1 827 immeubles, les contacts, les mandats et les agents.
 */

export type OperationDecoupe = {
  id: string;
  immeubleId: string;
  statut: string;
  phase: number;
  valeurBloc?: number;
  valeurDecoupe?: number;
  notes?: string;
  ouverteLe?: string;
  fermeeLe?: string;
  /** L'étape du tableau de bord Détail (19/12/26) et l'agent qui a rentré l'affaire. */
  etape?: string;
  agent?: string;
  /** Repères de l'immeuble, pour lister sans recharger la fiche. */
  ville?: string;
  adresse?: string;
  photoUrl?: string;
  /** La photo principale est une capture Street View, à remplacer. */
  facadeRue?: boolean;
  /** Lots de l'immeuble : total, et ceux qui ne sont plus occupés. */
  lots?: number;
  lotsLibres?: number;
};

const versOperation = (o: Record<string, unknown>): OperationDecoupe => ({
  id: String(o._id),
  immeubleId: String(o.IMMEUBLE ?? ""),
  statut: typeof o.statut === "string" ? (o.statut as string) : "Prospection",
  phase: Number(o.phase ?? 1) || 1,
  valeurBloc: typeof o.valeur_bloc === "number" ? (o.valeur_bloc as number) : undefined,
  valeurDecoupe: typeof o.valeur_decoupe === "number" ? (o.valeur_decoupe as number) : undefined,
  notes: typeof o.notes === "string" ? (o.notes as string) : undefined,
  ouverteLe: typeof o.ouverte_le === "string" ? (o.ouverte_le as string) : undefined,
  fermeeLe: typeof o.fermee_le === "string" ? (o.fermee_le as string) : undefined,
  etape: typeof o.etape === "string" ? (o.etape as string) : undefined,
  agent: typeof o.agent === "string" ? (o.agent as string) : undefined,
});

/** L'opération d'un immeuble, s'il en a une. */
export async function getOperation(immeubleId: string): Promise<OperationDecoupe | null> {
  const rows = await fetchAll("operation", [{ key: "IMMEUBLE", constraint_type: "equals", value: immeubleId }], 1)
    .catch(() => []);
  return rows[0] ? versOperation(rows[0]) : null;
}

/** Toutes les opérations, enrichies des repères de leur immeuble. */
export async function listOperations(): Promise<OperationDecoupe[]> {
  const rows = await fetchAll("operation", undefined, 200, { field: "Created Date", desc: true }).catch(() => []);
  if (rows.length === 0) return [];
  const ops = rows.map(versOperation);
  const ims = await imLabelMap(ops.map((o) => o.immeubleId));

  // Les lots servent au « x/y vendus » du tableau de bord : on les compte en
  // une seule requête pour tous les immeubles, pas une par opération.
  const lots = await fetchAll(
    "lot",
    [{ key: "IMMEUBLE", constraint_type: "in", value: ops.map((o) => o.immeubleId).filter(Boolean) }],
    500,
  ).catch(() => []);
  const parIm = new Map<string, { total: number; libres: number }>();
  for (const l of lots) {
    const k = String(l.IMMEUBLE ?? "");
    const e = parIm.get(k) ?? { total: 0, libres: 0 };
    e.total++;
    if (!(typeof l.loyer === "number" && (l.loyer as number) > 0)) e.libres++;
    parIm.set(k, e);
  }

  return ops.map((o) => {
    const im = ims.get(o.immeubleId);
    const c = parIm.get(o.immeubleId);
    const photo = typeof im?.photo_main_compressed === "string" && im.photo_main_compressed.length > 0;
    return {
      ...o,
      ville: im ? `${im.adresse_ville ?? ""} (${im.adresse_dpt ?? ""})` : undefined,
      adresse: im ? [im.adresse_numero_rue, im.adresse_rue].filter(Boolean).join(" ") : undefined,
      photoUrl: photo ? photoProxy(im!.photo_main_compressed) : undefined,
      facadeRue: estFacadeRue(im?.photo_main_compressed),
      lots: c?.total ?? 0,
      lotsLibres: c?.libres ?? 0,
    };
  });
}

/* ---------- Diffusion Plein Bail ---------- */

/** Les immeubles dont une annonce existe côté marketplace. */
export async function listDiffusion(): Promise<{
  immeubleId: string;
  ville: string;
  adresse: string;
  prix?: number;
  statut?: string;
  url?: string;
  publieLe?: string;
  empreintePubliee?: string;
  aResynchroniser: boolean;
  erreur?: string;
  /** Retour #456 : la photo, la renta et le prix au m² sur la liste. */
  photo?: string;
  renta?: number;
  prixM2?: number;
  /** Le bien sur le site France Immeuble (contrat §3). */
  siteStatut?: "en_vente" | "sous_offre";
  siteSlug?: string;
  siteErreur?: string;
  /** Retour #530 : retiré à la main (cases décochées) — il reste dans la liste. */
  retire: boolean;
  /** Un bien vendu se voit dans la vue « Vendus », pas dans le parc en vente. */
  vendu: boolean;
}[]> {
  /* Le parc diffusé se compte en dizaines. On ne ramène donc QUE les fiches
     qui portent une annonce : le tri se fait dans la base. Le filtre était
     auparavant appliqué en mémoire, après avoir rapatrié les mille huit cents
     immeubles — sept mégaoctets pour en afficher une poignée.
     Deux destinations depuis le 21/10 : un bien peut n'être que sur le site. */
  const [pb, site, retires] = await Promise.all([
    fetchAll("immeuble", [{ key: "pb_listing_id", constraint_type: "is not empty", value: true }], 3000).catch(() => []),
    fetchAll("immeuble", [{ key: "site_statut", constraint_type: "is not empty", value: true }], 3000).catch(() => []),
    /* Retour #530 : un bien retiré à la main du site seul ne porte plus de
       statut ; on le garde grâce à sa date de retrait et à sa case décochée. */
    fetchAll("immeuble", [{ key: "site_retire_le", constraint_type: "is not empty", value: true }], 3000).catch(() => []),
  ]);
  const parId = new Map<string, Record<string, unknown>>();
  for (const im of [...pb, ...site, ...retires.filter((x) => x.site_coche === false)]) parId.set(String(im._id), im);
  const rows = [...parId.values()];
  return rows
    .filter((im) => (typeof im.pb_listing_id === "string" && im.pb_listing_id)
      || (typeof im.site_statut === "string" && im.site_statut)
      || im.site_coche === false)
    .map((im) => ({
      immeubleId: String(im._id),
      ville: `${im.adresse_ville ?? ""} (${im.adresse_zipcode ?? ""})`,
      adresse: [im.adresse_numero_rue, im.adresse_rue].filter(Boolean).join(" "),
      prix: typeof im.prix_hai === "number" ? (im.prix_hai as number) : undefined,
      statut: typeof im.pb_statut === "string" ? (im.pb_statut as string) : undefined,
      url: typeof im.pb_url === "string" ? (im.pb_url as string) : undefined,
      publieLe: typeof im.pb_publie_le === "string" ? (im.pb_publie_le as string) : undefined,
      empreintePubliee: typeof im.pb_empreinte === "string" ? (im.pb_empreinte as string) : undefined,
      aResynchroniser: im.pb_a_resynchroniser === true,
      erreur: typeof im.pb_erreur === "string" ? (im.pb_erreur as string) : undefined,
      photo: photoProxy(im.photo_main_compressed),
      renta: typeof im.fin_renta_ba === "number" ? (im.fin_renta_ba as number) : undefined,
      prixM2: typeof im.prix_hai_m2 === "number"
        ? (im.prix_hai_m2 as number)
        : typeof im.prix_hai === "number" && typeof im.surface_carrez === "number" && im.surface_carrez > 0
          ? (im.prix_hai as number) / (im.surface_carrez as number)
          : undefined,
      siteStatut: im.site_statut === "en_vente" || im.site_statut === "sous_offre"
        ? (im.site_statut as "en_vente" | "sous_offre")
        : undefined,
      siteSlug: typeof im.site_slug === "string" ? im.site_slug : undefined,
      siteErreur: typeof im.site_erreur === "string" ? im.site_erreur : undefined,
      retire: im.pb_coche === false && im.site_coche === false,
      vendu: String(im.Statut ?? "").startsWith("11") || im.pb_statut === "vendu",
    }))
    .sort((a, b) => (b.publieLe ?? "").localeCompare(a.publieLe ?? ""));
}

/**
 * Retour #530 : les biens qu'on POURRAIT diffuser — un mandat de vente en
 * vigueur, signé, qui autorise la publication en ligne — et qui ne le sont
 * pas encore. Ils se diffusent depuis l'écran Diffusion, d'un clic.
 */
export async function listDiffusables(): Promise<{
  immeubleId: string; ville: string; adresse: string; prix?: number; photo?: string; mandat?: string;
}[]> {
  const { mandatEnVigueur, mandatPermetLigne } = await import("@/lib/diffusion");
  const [ims, mandats] = await Promise.all([
    fetchAll("immeuble", [{ key: "archived", constraint_type: "equals", value: "false" }], 3000, undefined, [
      "Statut", "pb_listing_id", "site_statut", "pb_coche", "site_coche", "adresse_ville", "adresse_zipcode",
      "adresse_numero_rue", "adresse_rue", "prix_hai", "photo_main_compressed", "prix_hai_estim", "date_last_est", "ESTIMATIONs",
    ]).catch(() => [] as Record<string, unknown>[]),
    fetchAll("mandat", undefined, 4000).catch(() => [] as Record<string, unknown>[]),
  ]);
  const parIm = new Map<string, Record<string, unknown>[]>();
  for (const m of mandats) {
    for (const id of (Array.isArray(m.IMMEUBLEs) ? (m.IMMEUBLEs as string[]) : [m.IMMEUBLE].filter(Boolean) as string[])) {
      parIm.set(id, [...(parIm.get(id) ?? []), m]);
    }
  }
  return ims
    .filter((im) => { const st = statutOf(im); return st >= 4 && st <= 7; })
    .filter((im) => !im.pb_listing_id && !im.site_statut)
    .map((im) => ({ im, mandat: mandatEnVigueur(parIm.get(String(im._id)) ?? []) }))
    .filter(({ mandat }) => mandatPermetLigne(mandat))
    .map(({ im, mandat }) => ({
      immeubleId: String(im._id),
      ville: `${im.adresse_ville ?? ""} (${im.adresse_zipcode ?? ""})`,
      adresse: [im.adresse_numero_rue, im.adresse_rue].filter(Boolean).join(" "),
      prix: typeof im.prix_hai === "number" ? (im.prix_hai as number) : undefined,
      photo: photoProxy(im.photo_main_compressed),
      mandat: mandat?.numero !== undefined && mandat?.numero !== null ? `n° ${mandat.numero}` : undefined,
    }));
}

/* ============================ Écran Recherches ============================
   Reprise du BO (retours #116 et #117). La carte d'une recherche dit tout
   d'un coup d'œil : à qui elle appartient, où elle porte, ce qu'elle cherche,
   et surtout combien d'immeubles on pourrait lui envoyer sans se répéter. */

export type RechercheCard = {
  id: string;
  agent: string;
  agentCouleur?: string;
  /** « France entière », ou les régions, départements et villes visés. */
  lieux: string[];
  /** Destinations recherchées — pictos allumés ou éteints. */
  destinations: string[];
  cible?: string;
  /** Libellés des quatre puces ; absent = critère non renseigné. */
  surface?: string;
  occupation?: string;
  prix?: string;
  renta?: string;
  commentaire?: string;
  contact?: {
    id: string;
    nom: string;
    note?: string;
    qualite: string;
    tel?: string;
    email?: string;
    immeubles: number;
    recherches: number;
    estAgent?: boolean;
    agent?: { initiales: string; couleur?: string };
  };
  /** Coordonnées brutes quand la fiche contact n'existe pas encore. */
  orphelin?: { email?: string; tel?: string };
  /** Les valeurs telles qu'elles sont en base, pour la modale de modification
   *  (retour #330). Les champs ci-dessus sont mis en forme pour la carte :
   *  « Investissement locatif » ne se réenregistre pas, la base attend
   *  « Investisseur », et « 400 000 € à 600 000 € » n'est pas un nombre. */
  brut: {
    cible?: string;
    prixMin?: number; prixMax?: number;
    surfaceMin?: number; surfaceMax?: number;
    occupMin?: number; occupMax?: number;
    renta?: number;
    /** D'accord pour des lots de copropriété (§7.11) : reçoit les lots vendus à part. */
    okLots?: boolean;
  };
  /** La recherche d'un particulier (base à part, vente au détail). */
  particulier?: {
    projet?: string;
    types: string[];
    chambres?: string;
    puces: string[];
    source?: string;
    /** Les valeurs en base, pour la fenêtre de modification. */
    brut: Record<string, unknown>;
  };
  /** Immeubles en mandat qui correspondent et qu'on ne lui a jamais envoyés. */
  aProposer: number;
  group: "en_cours" | "en_attente" | "archivees";
  /** Mise en attente : jusqu'à quand, et pourquoi (25/09). */
  attente?: { fin?: string; motif?: string };
  date?: string;
};

const TITRES_CIBLE: Record<string, string> = {
  Investisseur: "Investissement locatif",
  Marchand: "Opération marchande",
  Promoteur: "Opération de promotion",
  Patrimonial: "Immeuble patrimonial",
};

const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Une fourchette en toutes lettres, ou rien si les deux bornes manquent. */
function fourchette(min: unknown, max: unknown, fmt: (v: number) => string) {
  const a = typeof min === "number" && min > 0 ? min : undefined;
  const b = typeof max === "number" && max > 0 ? max : undefined;
  if (a === undefined && b === undefined) return undefined;
  if (a !== undefined && b !== undefined) return `${fmt(a)} à ${fmt(b)}`;
  return a !== undefined ? `≥ ${fmt(a)}` : `≤ ${fmt(b!)}`;
}

/**
 * Les caractéristiques d'un immeuble telles que le matching les lit.
 *
 * Retour #332 : `Destinations` porte TOUTES les destinations présentes, quand
 * `Destination_principale` n'en donne qu'une. C'est la première qu'il faut —
 * « dès qu'un immeuble contient de l'habitation il le reçoit », et c'est aussi
 * elle que les exclusions interrogent. La principale ne sert plus que de
 * secours pour les fiches anciennes qui n'ont pas la liste.
 */
/**
 * Le rendement qu'on compare à celui d'une recherche : TOUJOURS le potentiel
 * (MAV, 02/11 : « le rendement cible des clients, c'est toujours sur le loyer
 * potentiel qu'on calcule »). `fin_renta_bm` (brut aux loyers de marché), à
 * défaut les loyers potentiels sur le prix, à défaut le rendement actuel.
 */
export function rentaPotentielle(im: Record<string, unknown>): number | undefined {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
  /* Retour #659 (MAV, 07/12) : « là y écrit 7 alors que la renta c'est 6,5 ».
     `fin_renta_bm` n'est écrit qu'aux changements de prix ; quand l'état
     locatif bouge, il reste en arrière. On recalcule donc d'abord, avec la
     formule même qui l'écrit (loyers potentiels ÷ prix HAI + travaux). */
  const max = n(im.fin_loyers_an_max), prix = n(im.prix_hai);
  if (max !== undefined && prix !== undefined) return Math.round((max / (prix + (n(im.fin_travaux) ?? 0))) * 10000) / 100;
  return n(im.fin_renta_bm) ?? n(im.fin_renta_ba);
}

export function critereBien(im: Record<string, unknown>): CriteresBien {
  const toutes = Array.isArray(im.Destinations) ? (im.Destinations as unknown[]).map(String) : [];
  return {
    immeubleId: String(im._id),
    prix: typeof im.prix_hai === "number" ? (im.prix_hai as number) : undefined,
    surface: typeof im.surface_carrez === "number" ? (im.surface_carrez as number) : undefined,
    occupation: typeof im.occupation_lots === "number" ? (im.occupation_lots as number) : undefined,
    renta: rentaPotentielle(im),
    ville: S2(im.adresse_ville),
    /* `adresse_dpt` quand la fiche l'a, sinon le code postal — mais pas une
       coupe à deux caractères : 20… c'est la Corse, 974… La Réunion. */
    departement: codeDepartement(S2(im.adresse_dpt), S2(im.adresse_zipcode)),
    codePostal: S2(im.adresse_zipcode),
    region: regionDe(S2(im.adresse_dpt), S2(im.adresse_zipcode)),
    destinations: toutes.length
      ? toutes
      : typeof im.Destination_principale === "string" ? [im.Destination_principale as string] : [],
    cibles: Array.isArray(im.Cibles) ? (im.Cibles as string[]) : [],
    lot: estDetail(im),
    activites: activitesDuLocataire(im.locataire_local),
    enCopro: im.en_copropriete === true,
  };
}

/**
 * Loyers annuels potentiels et surfaces par destination, immeuble par
 * immeuble (règle « pro » du 02/11) : un lot vide compte pour son loyer HC
 * max, une cave ou un parking pour ce qu'il rapporte. Un seul aller-retour.
 */
export async function repartitionDes(ids: string[]): Promise<Map<string, NonNullable<CriteresBien["repartition"]>>> {
  const out = new Map<string, NonNullable<CriteresBien["repartition"]>>();
  const uniques = [...new Set(ids.filter(Boolean))];
  if (!uniques.length) return out;
  const nb = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);
  for (let i = 0; i < uniques.length; i += 80) {
    const lots = await fetchAll("lot", [{ key: "IMMEUBLE", constraint_type: "in", value: uniques.slice(i, i + 80) }], 20000, undefined,
      ["IMMEUBLE", "Destination", "loyer", "loyer_max", "surface_carrez", "surface_sol", "Type_bail", "Type_lot", "commentaire", "etage"]).catch(() => []);
    const parFiche = new Map<string, Record<string, unknown>[]>();
    for (const l of lots) { const k = String(l.IMMEUBLE ?? ""); if (k) parFiche.set(k, [...(parFiche.get(k) ?? []), l]); }
    /* Retour #634 (MAV, 25/11) : « l'occupation, tu l'as faite au nombre de
       lots alors que les annexes (caves, parkings) ne devraient pas compter ».
       Même règle que l'annonce Plein Bail : lots principaux seulement, sans
       les lots rattachés ; occupé = un bail, ou un loyer saisi. */
    const compte = new Map<string, { principaux: number; occupes: number }>();
    for (const l of lots) {
      const im = String(l.IMMEUBLE ?? ""), d = S2(l.Destination);
      if (!im || !d) continue;
      /* Un lot sans bail ni loyer n'est pas vide, il n'est pas renseigné : il
         ne compte pas (même règle que la base, bo_recompute_immeuble, 01/12). */
      const inconnu = ["", "n.c."].includes(String(l.Type_bail ?? "").trim()) && !((nb(l.loyer) ?? 0) > 0);
      if (!["cave", "parking", "annexe"].includes(d.toLowerCase()) && situationLot(l.Type_bail) !== "rattache" && !inconnu) {
        const c = compte.get(im) ?? { principaux: 0, occupes: 0 };
        c.principaux++;
        if (situationLot(l.Type_bail) === "loue" || (nb(l.loyer) ?? 0) > 0) c.occupes++;
        compte.set(im, c);
      }
      const r = out.get(im) ?? { revenus: {}, surfaces: {} };
      const loyer = (nb(l.loyer_max) ?? nb(l.loyer) ?? 0) * 12;
      const surface = nb(l.surface_carrez) || nb(l.surface_sol) || 0;
      if (loyer > 0) r.revenus[d] = (r.revenus[d] ?? 0) + loyer;
      if (surface > 0) r.surfaces[d] = (r.surfaces[d] ?? 0) + surface;
      /* Un lot de vrai type sans loyer : la part se lira en surface (MAV, 12/11). */
      if (loyer <= 0 && !["cave", "parking", "annexe"].includes(d.toLowerCase())) r.loyersIncomplets = true;
      /* Le type de locataire (crèche, restaurant…), pour les exclusions d'une
         recherche (MAV, 18/12). */
      if (!["cave", "parking", "annexe"].includes(d.toLowerCase()) && situationLot(l.Type_bail) !== "rattache") r.principaux = (r.principaux ?? 0) + 1;
      const acts = activitesDuLot(l);
      if (acts.length) r.activites = [...new Set([...(r.activites ?? []), ...acts])];
      out.set(im, r);
    }
    for (const [im, c] of compte) {
      const r = out.get(im);
      if (r && c.principaux > 0) r.occupation = Math.round((c.occupes / c.principaux) * 100);
    }
    /* La base des particuliers lit le type, les chambres, l'étage d'un lot. */
    for (const [im, r] of out) r.detail = detailDesLots(parFiche.get(im) ?? []);
  }
  return out;
}

/** Les clés d'une recherche que l'écran et le moteur de matching lisent. */
const CHAMPS_RECHERCHE = [
  "ACHETEUR", "SUIVI", "Cible", "Destinations", "IMMEUBLES_hidden", "IMMEUBLEs_proposed", "MANDATs", "Note",
  "agent", "archived", "standby", "standby_fin", "standby_motif", "standby_start", "commentaire", "dpts", "villes", "email", "phone", "occup_max", "occup_min",
  "prix_max", "prix_min", "renta", "surface_max", "surface_min", "Modified Date", "Created Date", "ok_lots",
  /* La base des particuliers (vente au détail, MAV 18/12). */
  "particulier", "projet", "types_bien", "chambres_min", "pas_rdc", "ascenseur", "dernier_etage", "exterieurs",
  "annexes", "sans_travaux", "accepte_loue", "financement", "source",
];
/** Les clés d'un immeuble qu'il faut pour le proposer : critères, statut, libellé. */
const CHAMPS_IMMEUBLE_CRITERES = [
  "Statut", "prix_hai_estim", "date_last_est", "ESTIMATIONs", "Cibles", "Destination_principale", "Destinations",
  "adresse_dpt", "adresse_ville", "adresse_zipcode", "adresse_numero_rue", "adresse_rue", "fin_renta_ba",
  "occupation_lots", "prix_hai", "surface_carrez", "fin_renta_bm", "fin_loyers_an_max", "fin_travaux", "lot_de",
  "standby_Statut", "locataire_local", "en_copropriete", "vente_detail",
];

/** Les biens qu'on peut proposer (retour #660) : commercialisés (5 ou 6), pas
 *  en attente, sous mandat de vente en cours et non échu. Une seule règle pour
 *  la pastille d'une recherche et pour la fenêtre « Biens à proposer ». */
async function filtreProposables() {
  const { CHAMPS_MANDAT_PROPOSABLE, mandatsParImmeuble, proposable } = await import("@/lib/bo/a-proposer");
  const mandats = await fetchAll("mandat", undefined, 4000, undefined, CHAMPS_MANDAT_PROPOSABLE)
    .catch(() => [] as Record<string, unknown>[]);
  const parIm = mandatsParImmeuble(mandats);
  const maintenant = new Date();
  return (im: Record<string, unknown>) => proposable(im, parIm.get(String(im._id)) ?? [], maintenant);
}

export async function listRecherchesBO(
  /** Perf n° 2 (24/09) : la fiche contact ne lit que SES recherches. */
  contactId?: string,
  /** Deux bases à part (MAV, 18/12) : les acheteurs d'immeubles (liste du BO
   *  Bloc) ou les particuliers (mode Détail). La fiche contact lit tout. */
  base: "immeubles" | "particuliers" = "immeubles",
): Promise<RechercheCard[]> {
  await loadInitials();
  const [toutes, ims] = await Promise.all([
    fetchAll("recherche",
      contactId ? [{ key: "ACHETEUR", constraint_type: "equals", value: contactId }] : undefined,
      3000, { field: "Modified Date", desc: true }, CHAMPS_RECHERCHE).catch(() => []),
    /* Les biens qu'on peut réellement proposer : commercialisés, pas encore
       vendus ni retirés. Proposer un immeuble sous compromis ferait perdre du
       temps à tout le monde. */
    fetchAll("immeuble", [{ key: "archived", constraint_type: "equals", value: "false" }], 3000, undefined,
      CHAMPS_IMMEUBLE_CRITERES).catch(() => []),
  ]);

  const rechs = contactId ? toutes
    : toutes.filter((r) => estRechercheParticulier(r) === (base === "particuliers"));
  const estProposable = await filtreProposables();
  const dispo = ims.filter(estProposable);

  const contacts = new Map<string, Record<string, unknown>>();
  /* Perf n° 1 : mille neuf cents fiches contact, mais quinze clés chacune. */
  for (const c of await parIds("contact", rechs.map((r) => r.ACHETEUR), 100, [
    "Civilité", "prénom", "nom", "entreprise_nom", "email", "portable", "portable_formatted", "fixe",
    "Note", "agent", "Types", "IMMEUBLES", "RECHERCHEs", "SUIVI",
  ])) {
    contacts.set(String(c._id), c);
  }
  /* Ce que chaque recherche refuse explicitement (retour #332), en un seul
     aller-retour pour les 1 900 recherches. */
  const exclusions = await lireExclusionsDe(rechs.map((r) => String(r._id)));

  /* Le dédoublonnage demandé : un immeuble déjà envoyé à un acquéreur sur SA
     recherche marchand ne doit plus apparaître comme « à proposer » sur sa
     recherche investisseur. On raisonne donc par personne, pas par recherche. */
  const dejaVuParContact = new Map<string, Set<string>>();
  for (const r of rechs) {
    const cid = String(r.ACHETEUR ?? "") || `orphelin:${r._id}`;
    const set = dejaVuParContact.get(cid) ?? new Set<string>();
    for (const id of (Array.isArray(r.IMMEUBLEs_proposed) ? r.IMMEUBLEs_proposed : []) as string[]) set.add(String(id));
    for (const id of (Array.isArray(r.IMMEUBLES_hidden) ? r.IMMEUBLES_hidden : []) as string[]) set.add(String(id));
    dejaVuParContact.set(cid, set);
  }

  const reps = await repartitionDes(dispo.map((im) => String(im._id)));
  const criteres = dispo.map((im) => {
    const repartition = reps.get(String(im._id));
    const c = critereBien(im);
    return { ...c, occupation: repartition?.occupation ?? c.occupation, repartition };
  });

  return rechs.map((r) => {
    const c = contacts.get(String(r.ACHETEUR ?? ""));
    const cid = String(r.ACHETEUR ?? "") || `orphelin:${r._id}`;
    const vus = dejaVuParContact.get(cid) ?? new Set<string>();

    const aProposer = r.archived === true || r.standby === true
      ? 0
      : criteres.filter((b) =>
          !vus.has(b.immeubleId) && correspond(r, b, exclusions.get(String(r._id)))).length;

    const lieux = [
      ...(Array.isArray(r.villes) ? (r.villes as string[]) : []).filter((v) => !/^\d{13}x\d+$/.test(v)),
      ...(Array.isArray(r.dpts) ? (r.dpts as string[]) : []).filter((d) => /^(?:\d{2,3}|2[AB])$/.test(d)),
    ];

    return {
      id: String(r._id),
      /* Retour #343 — « FI » était le repli de `initialsOf` sur les 68
         recherches du miroir qui n'ont pas de `SUIVI` : ça se lisait comme un
         agent nommé FI. On retombe sur le commercial du CONTACT — celui qui
         suit l'acquéreur suit sa recherche — puis sur un tiret, qui dit
         franchement qu'on ne sait pas. */
      agent: r.SUIVI ?? c?.SUIVI ? initialsOf(r.SUIVI ?? c?.SUIVI) : "—",
      agentCouleur: couleurOf(r.SUIVI ?? c?.SUIVI),
      lieux: lieux.length ? lieux : ["France entière"],
      destinations: Array.isArray(r.Destinations) ? (r.Destinations as string[]) : [],
      cible: TITRES_CIBLE[String(r.Cible ?? "")] ?? S2(r.Cible),
      surface: fourchette(r.surface_min, r.surface_max, (v) => `${Math.round(v)} m²`),
      occupation: fourchette(r.occup_min, r.occup_max, (v) => `${Math.round(v)} %`),
      prix: fourchette(r.prix_min, r.prix_max, (v) => euros(v) ?? `${v}`),
      renta: typeof r.renta === "number" && r.renta > 0
        ? `≥ ${(r.renta as number).toLocaleString("fr-FR")} %` : undefined,
      commentaire: S2(r.commentaire),
      contact: c
        ? {
            id: String(c._id),
            nom: contactLabel(c) || String(c.entreprise_nom ?? "Contact"),
            note: gradeOf(c),
            qualite: qualiteContact(c),
            tel: S2(c.portable_formatted) ?? S2(c.portable),
            email: S2(c.email),
            immeubles: combien(c.IMMEUBLES),
            recherches: combien(c.RECHERCHEs),
            estAgent: estAgentContact(c),
            agent: agentDe(c.SUIVI),
          }
        : undefined,
      orphelin: c ? undefined : { email: S2(r.email), tel: S2(r.phone) },
      brut: {
        cible: S2(r.Cible),
        prixMin: nombre(r.prix_min), prixMax: nombre(r.prix_max),
        surfaceMin: nombre(r.surface_min), surfaceMax: nombre(r.surface_max),
        occupMin: nombre(r.occup_min), occupMax: nombre(r.occup_max),
        renta: nombre(r.renta),
        okLots: r.ok_lots === true,
      },
      particulier: estRechercheParticulier(r) ? {
        projet: PROJETS.find((p) => p.cle === r.projet)?.label,
        types: (Array.isArray(r.types_bien) ? (r.types_bien as string[]) : [])
          .map((t) => TYPES_BIEN.find((x) => x.cle === t)?.label ?? t),
        chambres: libelleChambres(r.chambres_min),
        puces: pucesParticulier(r),
        source: S2(r.source),
        brut: Object.fromEntries(["projet", "types_bien", "chambres_min", "pas_rdc", "ascenseur", "dernier_etage",
          "exterieurs", "annexes", "sans_travaux", "accepte_loue", "financement", "villes", "dpts", "prix_min", "prix_max",
          "surface_min", "surface_max", "commentaire"].map((k) => [k, r[k] ?? null])),
      } : undefined,
      aProposer,
      group: r.archived === true ? "archivees" : r.standby === true ? "en_attente" : "en_cours",
      attente: r.standby === true ? { fin: jjmmaa(r.standby_fin), motif: S2(r.standby_motif) } : undefined,
      date: typeof r["Modified Date"] === "string" ? (r["Modified Date"] as string) : undefined,
    } satisfies RechercheCard;
  });
}

/**
 * Cherche un immeuble par son adresse, pour les modales d'actions rapides
 * (retours #333 à #336).
 *
 * Sans mot-clé, on rend les immeubles en commercialisation : ce sont ceux
 * qu'on propose, fait visiter et sur lesquels on reçoit des offres. Une modale
 * qui s'ouvre sur une liste vide oblige à taper avant de comprendre ce qu'on
 * attend d'elle.
 */
/**
 * Les immeubles qui ont au moins une proposition encore vivante (ni refusée,
 * ni archivée) : ceux qu'on a vraiment distribués à des acquéreurs.
 */
/**
 * Les lots d'un immeuble découpé à proposer, réunis par personne (MAV, 18/12 :
 * « un e-mail, tous les lots », une proposition par lot). Les fiches de lot
 * proposables (statut 5 ou 6, mandat vivant), les recherches des particuliers
 * et des acheteurs d'immeubles d'accord pour des lots, moins ce qui a déjà
 * été proposé à chacun.
 */
export async function lotsAProposer(immeubleId: string): Promise<{
  lots: { id: string; libelle: string; prix?: number }[];
  personnes: import("@/lib/bo/propositions-lots").PersonneLots[];
}> {
  const { lotsParPersonne } = await import("@/lib/bo/propositions-lots");
  const fiches = (await fetchAll("immeuble", [{ key: "lot_de", constraint_type: "equals", value: immeubleId }], 300, undefined,
    [...CHAMPS_IMMEUBLE_CRITERES, "lot_libelle", "archived"]).catch(() => [] as Record<string, unknown>[]))
    .filter((im) => im.archived !== true);
  const estProposable = await filtreProposables();
  const dispo = fiches.filter(estProposable);
  if (!dispo.length) return { lots: [], personnes: [] };
  const ids = dispo.map((im) => String(im._id));
  const reps = await repartitionDes(ids);
  const lots = dispo.map((im) => {
    const repartition = reps.get(String(im._id));
    const c = critereBien(im);
    return { id: String(im._id), criteres: { ...c, occupation: repartition?.occupation ?? c.occupation, repartition } };
  });
  const recherches = (await fetchAll("recherche", [{ key: "archived", constraint_type: "is not true", value: true }], 5000, undefined,
    ["_id", ...CHAMPS_RECHERCHE]).catch(() => [] as Record<string, unknown>[]))
    .filter((r) => r.particulier === true || r.ok_lots === true);
  const contacts = new Map<string, Record<string, unknown>>();
  for (const c of await parIds("contact", recherches.map((r) => r.ACHETEUR), 100,
    ["prénom", "nom", "entreprise_nom", "email", "archived", "agent", "particulier"])) contacts.set(String(c._id), c);
  const exclusions = await lireExclusionsDe(recherches.map((r) => String(r._id)));
  /* Déjà proposé : une proposition sur ce lot, ou le lot vu ou masqué sur une de ses recherches. */
  const dejaVus = new Set<string>();
  for (const p of await fetchAll("proposition", [{ key: "IMMEUBLE", constraint_type: "in", value: ids }], 5000, undefined,
    ["IMMEUBLE", "ACHETEUR"]).catch(() => [] as Record<string, unknown>[])) {
    if (p.ACHETEUR) dejaVus.add(`${p.ACHETEUR}:${p.IMMEUBLE}`);
  }
  for (const r of recherches) {
    for (const k of ["IMMEUBLEs_proposed", "IMMEUBLES_hidden"]) {
      for (const id of (Array.isArray(r[k]) ? r[k] : []) as unknown[]) dejaVus.add(`${r.ACHETEUR}:${id}`);
    }
  }
  return {
    lots: dispo.map((im) => ({
      id: String(im._id),
      libelle: S2(im.lot_libelle) ?? S2(im.adresse_ville) ?? "Lot",
      prix: typeof im.prix_hai === "number" ? (im.prix_hai as number) : undefined,
    })),
    personnes: lotsParPersonne(lots, recherches, contacts, dejaVus, exclusions),
  };
}

/** Les immeubles qui ont au moins un dossier de présentation (retour #652). */
async function immeublesAvecDossier(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!USE_SB || ids.length === 0) return out;
  for (let i = 0; i < ids.length; i += 100) {
    const lot = ids.slice(i, i + 100).map((x) => `"${x.replace(/"/g, "")}"`).join(",");
    const res = await fetch(`${SB_URL}/rest/v1/bo_dossier?select=im:data->>IMMEUBLE&data->>IMMEUBLE=in.(${encodeURIComponent(lot)})&limit=1000`, {
      headers: { apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY!}` },
      cache: "no-store",
    }).catch(() => null);
    if (!res?.ok) continue;
    for (const r of (await res.json()) as { im: string | null }[]) if (r.im) out.add(r.im);
  }
  return out;
}

async function immeublesAvecPropositionsVivantes(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!USE_SB || ids.length === 0) return out;
  /* Un compte par immeuble, dix à la fois : l'API plafonne à mille lignes par
     réponse, et les propositions se comptent en dizaines de milliers — lister
     ne marche pas, compter si. */
  const compter = async (id: string) => {
    const p = new URLSearchParams({ select: "id", limit: "1" });
    p.append("data->>IMMEUBLE", `eq.${id}`);
    p.append("data->>Statut", "not.ilike.Refus*");
    p.append("data->>Statut", "not.ilike.Archiv*");
    const res = await fetch(`${SB_URL}/rest/v1/bo_proposition?${p}`, {
      headers: { apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY!}`, Prefer: "count=exact" },
      cache: "no-store",
    }).catch(() => null);
    if (!res?.ok) return;
    const total = Number((res.headers.get("content-range") ?? "").split("/")[1] ?? 0);
    if (total > 0) out.add(id);
  };
  for (let i = 0; i < ids.length; i += 10) await Promise.all(ids.slice(i, i + 10).map(compter));
  return out;
}

export async function chercherImmeublesBO(q: string, opts: { sousMandat?: boolean; aProposer?: boolean } = {}) {
  await loadInitials();
  const mots = motsRecherche(q);
  const carte = (im: Record<string, unknown>) => ({
    id: String(im._id),
    libelle: imLabel(im),
    statut: S2(im.Statut)?.replace(/^\d+ - /, ""),
    prix: euros(im.prix_hai) ?? undefined,
    photoUrl: photoProxy(im.photo_main_compressed),
  });
  /* En commercialisation ou sous offre : les seuls qu'on propose vraiment. */
  const enVente = (im: Record<string, unknown>) => { const r = statutOf(im); return r >= 5 && r <= 7; };
  /* Retour #445 (MAV, 02/10) : « quand on reçoit une offre pour un immeuble
     c'est forcément pour un immeuble qu'on a actuellement sous mandat et
     qu'on a distribué à nos clients ». Sous mandat ET au moins une proposition
     vivante — tous les immeubles, « ça sert à rien ». */
  const retenir = async (liste: Record<string, unknown>[]) => {
    /* Retour #652 (MAV, 03/12) : pour une proposition, « ça sert à rien de me
       proposer les immeubles qui n'ont pas de dossier ou qui ne sont pas sous
       mandat » — ni une estimation, ni un formulaire. Sous mandat (statut 4
       à 7) ET au moins un dossier. */
    if (opts.aProposer) {
      const candidats = liste.filter((im) => { const r = statutOf(im); return r >= 4 && r <= 7; });
      const avec = await immeublesAvecDossier(candidats.map((im) => String(im._id)));
      return candidats.filter((im) => avec.has(String(im._id)));
    }
    if (!opts.sousMandat) return liste;
    const candidats = liste.filter(enVente);
    const vivants = await immeublesAvecPropositionsVivantes(candidats.map((im) => String(im._id)));
    return candidats.filter((im) => vivants.has(String(im._id)));
  };

  /* Retour #519 : « dans l'ordre, les dossiers en cours de commercialisation,
     du plus récent au plus ancien ; les biens encore en estimation polluent ».
     D'abord ce qui est en vente (commercialisé, puis sous offre), ensuite ce
     qui va plus loin (compromis, acte), et les biens pas encore en vente en
     dernier. Dans chaque groupe, la mise en commercialisation la plus récente
     d'abord. */
  const groupe = (im: Record<string, unknown>) => {
    const r = statutOf(im);
    return r >= 5 && r <= 6 ? 0 : r === 7 ? 1 : r > 7 ? 2 : 3;
  };
  const recence = (im: Record<string, unknown>) =>
    String(im.date_com_start ?? im.date_last_dossier ?? im["Modified Date"] ?? "");
  const ranger = (l: Record<string, unknown>[]) =>
    [...l].sort((a, b) => groupe(a) - groupe(b) || recence(b).localeCompare(recence(a)));

  if (mots.length === 0) {
    const ims = await fetchAll(
      "immeuble",
      [{ key: "archived", constraint_type: "equals", value: "false" }],
      600,
      { field: "Modified Date", desc: true },
    ).catch(() => [] as Record<string, unknown>[]);
    return (await retenir(ranger(ims.filter(enVente)).slice(0, 40))).slice(0, 25).map(carte);
  }

  if (!USE_SB) return [];
  // Large, puis rangé (#519) : les 25 premiers bruts pouvaient laisser de côté les biens en vente.
  const p = new URLSearchParams({ select: "data", limit: "80" });
  const f = filtreMots(["searchfield"], mots);
  if (f) p.append(f[0], f[1]);
  const res = await fetch(`${SB_URL}/rest/v1/bo_immeuble?${p}`, {
    headers: { apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY!}` },
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return [];
  const trouves = ((await res.json()) as { data: Record<string, unknown> }[]).map((r) => r.data).filter(Boolean);
  return ranger(await retenir(trouves)).slice(0, 25).map(carte);
}

/* ------------------- Les biens à proposer à une recherche ------------------
   Retour #331 : « les pastilles de notification qui s'affichent rouge dans une
   recherche, c'est parce qu'un immeuble correspondant à la recherche n'a pas
   encore été proposé à l'acquéreur. Si on clique sur la pastille on voit les
   modales des biens concernés et on peut les sélectionner. »

   La liste était calculée pour être comptée, jamais rendue : on ne voyait que
   le chiffre. On la rend maintenant vraiment, avec de quoi décider — le prix,
   la surface, le rendement, et le dernier dossier, qui est la pièce jointe de
   l'e-mail qu'on s'apprête à écrire. */

export type BienAProposer = {
  id: string;
  libelle: string;
  ville?: string;
  photoUrl?: string;
  prix?: string;
  surface?: string;
  occupation?: string;
  renta?: string;
  destinations: string[];
  statut?: string;
  /** Le dernier dossier de vente : ce qu'on joindra à l'e-mail. */
  dossier?: { id: string; version: string; pdf?: string };
};

export type APropositions = {
  recherche: RechercheCard;
  /** Le contact destinataire, quand la recherche en a un. */
  contact?: { id: string; nom: string; email?: string; tel?: string };
  biens: BienAProposer[];
};

export async function getAProposer(rechercheId: string): Promise<APropositions | null> {
  await loadInitials();
  const [r] = await parIds("recherche", [rechercheId]);
  if (!r) return null;
  /* La carte se lit parmi les recherches de SON contact : la liste générale
     ne montre plus les particuliers (base à part, 23/12). */
  const cartes = await listRecherchesBO(S2(r.ACHETEUR) || undefined, estRechercheParticulier(r) ? "particuliers" : "immeubles");
  const carte = cartes.find((c) => c.id === rechercheId);
  if (!carte) return null;

  const [ims, exclusions] = await Promise.all([
    fetchAll("immeuble", [{ key: "archived", constraint_type: "equals", value: "false" }], 3000)
      .catch(() => [] as Record<string, unknown>[]),
    lireExclusionsDe([rechercheId]),
  ]);

  /* Le même dédoublonnage que la pastille : par PERSONNE, pas par recherche.
     Un immeuble déjà envoyé sur sa recherche marchand ne réapparaît pas sur sa
     recherche investisseur. */
  const contactId = S2(r.ACHETEUR);
  const soeurs = contactId
    ? await fetchAll("recherche", [{ key: "ACHETEUR", constraint_type: "equals", value: contactId }], 200)
        .catch(() => [r])
    : [r];
  const vus = new Set<string>();
  for (const x of soeurs) {
    for (const id of (Array.isArray(x.IMMEUBLEs_proposed) ? x.IMMEUBLEs_proposed : []) as unknown[]) vus.add(String(id));
    for (const id of (Array.isArray(x.IMMEUBLES_hidden) ? x.IMMEUBLES_hidden : []) as unknown[]) vus.add(String(id));
  }

  const estProposable = await filtreProposables();
  const candidats = ims.filter((im) => estProposable(im) && !vus.has(String(im._id)));
  const reps = await repartitionDes(candidats.map((im) => String(im._id)));
  const retenus = candidats.filter((im) =>
    correspond(r, { ...critereBien(im), ...(reps.get(String(im._id))?.occupation !== undefined ? { occupation: reps.get(String(im._id))!.occupation } : {}), repartition: reps.get(String(im._id)) }, exclusions.get(rechercheId)));

  /* Le dernier dossier de chaque immeuble retenu, en un aller-retour. */
  const dossiers = retenus.length
    ? await fetchAll("dossier", [
        { key: "IMMEUBLE", constraint_type: "in", value: retenus.map((im) => String(im._id)) },
      ], 500).catch(() => [] as Record<string, unknown>[])
    : [];
  const dernier = new Map<string, Record<string, unknown>>();
  for (const d of dossiers) {
    const im = String(d.IMMEUBLE ?? "");
    const p = dernier.get(im);
    if (!p || Number(d.version ?? 0) > Number(p.version ?? 0)) dernier.set(im, d);
  }

  const contact = carte.contact
    ? {
        id: carte.contact.id,
        nom: carte.contact.nom,
        email: carte.contact.email,
        tel: carte.contact.tel,
      }
    : undefined;

  return {
    recherche: carte,
    contact,
    biens: retenus.map((im) => {
      const d = dernier.get(String(im._id));
      return {
        id: String(im._id),
        libelle: imLabel(im),
        ville: S2(im.adresse_ville),
        photoUrl: photoProxy(im.photo_main_compressed),
        prix: euros(im.prix_hai) ?? undefined,
        surface: typeof im.surface_carrez === "number" && im.surface_carrez > 0
          ? `${Math.round(im.surface_carrez as number).toLocaleString("fr-FR")} m²` : undefined,
        occupation: typeof im.occupation_lots === "number"
          ? `${Math.round(im.occupation_lots as number)} %` : undefined,
        renta: typeof im.fin_renta_ba === "number" && im.fin_renta_ba > 0
          ? `${(im.fin_renta_ba as number).toLocaleString("fr-FR")} %` : undefined,
        destinations: Array.isArray(im.Destinations) ? (im.Destinations as unknown[]).map(String) : [],
        statut: S2(im.Statut)?.replace(/^\d+ - /, ""),
        dossier: d
          ? { id: String(d._id), version: String(d.version ?? "?"), pdf: S2(d.pdf) }
          : undefined,
      } satisfies BienAProposer;
    }).sort((a, b) => a.libelle.localeCompare(b.libelle, "fr")),
  };
}

/* ============================ Écran Questions ============================
   Les demandes reçues depuis le site (retour #118). Chacune finit de trois
   façons : on crée le contact, on la clôture, ou les deux. */

export type QuestionCard = {
  id: string;
  agent: string;
  agentCouleur?: string;
  /** « Question du 16/07/26 - 15h11 ». */
  quand: string;
  source: string;
  message: string;
  telephone?: string;
  email?: string;
  projet?: string;
  /** De quoi ouvrir la vignette du contact (#578), comme sur les Recherches. */
  contact?: {
    id: string; nom: string; note?: string; qualite?: string; tel?: string; email?: string;
    immeubles: number; recherches: number; estAgent?: boolean; agent?: { initiales: string; couleur?: string };
  };
  immeuble?: { id: string; libelle: string };
  clos: boolean;
  remarques?: string;
  date?: string;
  /** Lot 4 : ce qui vient d'un compte client du site, à traiter par l'agent du bien. */
  nature?: "visite" | "interet" | "prix" | "message" | "appel" | "rendez_vous" | "offre";
  /** Une demande de rendez-vous depuis le compte du site (§13). */
  rdv?: { date: string; creneau: string; objet: string; etat: string };
  /** Lot 3 du contrat site : la demande de dossier depuis une fiche à vendre. */
  demande?: {
    bienTitre?: string;
    /** L'agent a noté son appel (l'idéal avant tout envoi, MAV 21/10). */
    appeleLe?: string;
    /** Une proposition de ce bien à ce contact, envoyée après la demande. */
    dossierEnvoyeLe?: string;
    refusee: boolean;
    /** La recherche créée (ou retrouvée) pour la personne. */
    rechercheId?: string;
  };
  /** #120 (04/11) : la recherche déposée sur le site à la suite du message de contact. */
  rechercheSuite?: string;
};

export async function listQuestionsBO(
  /** Perf n° 2 (24/09) : la fiche contact ne lit que SES questions. */
  contactId?: string,
): Promise<QuestionCard[]> {
  await loadInitials();
  const rows = await fetchAll("question",
    contactId ? [{ key: "CONTACT", constraint_type: "equals", value: contactId }] : undefined,
    1000, { field: "Created Date", desc: true })
    .catch(() => []);
  const [ims, contacts] = await Promise.all([
    imLabelMap(rows.map((q) => String(q.IMMEUBLE ?? ""))),
    parIds("contact", rows.map((q) => q.CONTACT)),
  ]);
  const parId = new Map(contacts.map((c) => [String(c._id), c]));

  /* Les demandes de dossier : le dossier est-il parti ? On le lit dans les
     propositions, qui sont la trace de chaque envoi — pas de drapeau à tenir
     à la main, l'envoi par la modale habituelle suffit. */
  const envois = new Map<string, string>();
  await Promise.all(rows
    .filter((q) => q.demande_dossier === true && q.CONTACT && q.IMMEUBLE)
    .map(async (q) => {
      const props = await fetchAll("proposition", [
        { key: "ACHETEUR", constraint_type: "equals", value: String(q.CONTACT) },
        { key: "IMMEUBLE", constraint_type: "equals", value: String(q.IMMEUBLE) },
      ], 20).catch(() => []);
      const apres = props
        .map((p) => String(p.date_envoi ?? p["Created Date"] ?? ""))
        .filter((d) => d && d >= String(q["Created Date"] ?? ""))
        .sort()[0];
      if (apres) envois.set(String(q._id), apres);
    }));

  return rows.map((q) => {
    /* `suivi par` est une LISTE d'identifiants côté Bubble : la passer telle
       quelle aux initiales renvoyait « FI » sur toutes les questions. */
    const suivi = Array.isArray(q["suivi par"])
      ? (q["suivi par"] as string[])[0]
      : q["suivi par"];
    const d = typeof q["Created Date"] === "string" ? new Date(q["Created Date"] as string) : null;
    const c = parId.get(String(q.CONTACT ?? ""));
    const im = ims.get(String(q.IMMEUBLE ?? ""));
    return {
      id: String(q._id),
      agent: initialsOf(suivi),
      agentCouleur: couleurOf(suivi),
      quand: d
        ? `${d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" })} - ${d
            .toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
            .replace(":", "h")}`
        : "",
      source: S2(q.source) ?? "Site",
      message: (S2(q.message) ?? "").trim(),
      telephone: S2(q["téléphone"]),
      email: S2(q.email),
      projet: S2(q.Projet),
      contact: c ? {
        id: String(c._id), nom: contactLabel(c) || String(c.email ?? "Contact"), note: gradeOf(c),
        qualite: qualiteContact(c), tel: S2(c.portable_formatted) ?? S2(c.portable), email: S2(c.email),
        immeubles: combien(c.IMMEUBLES), recherches: combien(c.RECHERCHEs),
        estAgent: estAgentContact(c), agent: agentDe(c.SUIVI),
      } : undefined,
      immeuble: im ? { id: String(im._id), libelle: imLabel(im) } : undefined,
      clos: q.ended === true,
      remarques: S2(q.remarques_cloture),
      date: typeof q["Created Date"] === "string" ? (q["Created Date"] as string) : undefined,
      nature: ["visite", "interet", "prix", "message", "appel", "rendez_vous", "offre"].includes(String(q.nature))
        ? (q.nature as QuestionCard["nature"]) : undefined,
      rdv: q.nature === "rendez_vous" && typeof q.rdv_date === "string"
        ? { date: q.rdv_date, creneau: String(q.rdv_creneau ?? ""), objet: String(q.rdv_objet ?? ""), etat: String(q.rdv_etat ?? "demande") }
        : undefined,
      demande: q.demande_dossier === true
        ? {
            bienTitre: S2(q.bien_titre),
            appeleLe: S2(q.appele_le),
            dossierEnvoyeLe: envois.get(String(q._id)),
            refusee: q.dossier_refuse === true,
            rechercheId: S2(q.RECHERCHE),
          }
        : undefined,
      rechercheSuite: q.demande_dossier !== true ? S2(q.RECHERCHE) : undefined,
    } satisfies QuestionCard;
  });
}

/* ---------- Vente au détail : mises en prospection (MAV, 19/12/26) ---------- */

/** Les fiches mises « à prospecter en découpe » : id → leur document (clés utiles). */
export async function fichesEnProspection(): Promise<Record<string, Record<string, unknown>>> {
  const rows = await fetchAll(
    "immeuble",
    [{ key: "prospection_decoupe", constraint_type: "is not empty", value: true }],
    2000, undefined, ["_id", "prospection_decoupe", "AGENT", "archived"],
  ).catch(() => []);
  const out: Record<string, Record<string, unknown>> = {};
  for (const r of rows) {
    const id = String(r._id ?? "");
    const p = r.prospection_decoupe;
    if (id && p && typeof p === "object" && typeof (p as Record<string, unknown>).agent === "string") out[id] = r;
  }
  return out;
}

/** Une fiche de lot (ou un bien vendu au détail) telle que le tableau Détail la range. */
type LotTableau = {
  id: string; lotDe?: string; libelle: string; agent?: string;
  colonne: import("@/lib/bo/vente-detail").ColonneLot; manques: string[];
  ville: string; villeNom: string; adresse: string;
};

/**
 * Les fiches de la vente au détail (lot D) : nées d'une scission (`lot_de`) ou
 * créées pour être vendues seules (`vente_detail`), avec leur colonne et ce
 * qui leur manque. Un lot dont l'immeuble est archivé sort avec lui.
 */
async function lotsDuTableauDetail(): Promise<LotTableau[]> {
  const { colonneDuLot, dpeManquant, manquesDuLot } = await import("@/lib/bo/vente-detail");
  const champs = ["Statut", "archived", "Motif_archivage", "motif_archivage_txt", "lot_de", "lot_libelle", "vente_detail",
    "prix_hai", "AGENT", "adresse_ville", "adresse_dpt", "adresse_numero_rue", "adresse_rue"];
  const [deLots, seuls] = await Promise.all([
    fetchAll("immeuble", [{ key: "lot_de", constraint_type: "is not empty", value: true }], 2000, undefined, champs).catch(() => []),
    fetchAll("immeuble", [{ key: "vente_detail", constraint_type: "equals", value: true }], 500, undefined, champs).catch(() => []),
  ]);
  const fiches = [...new Map([...deLots, ...seuls].map((i) => [String(i._id), i])).values()];
  if (!fiches.length) return [];
  const ids = fiches.map((i) => String(i._id));
  const parentsIds = [...new Set(fiches.map((i) => S2(i.lot_de)).filter((x): x is string => !!x))];
  const [parents, photos, dossiers, visites, lots] = await Promise.all([
    parentsIds.length ? parIds("immeuble", parentsIds, 100, ["archived"]) : Promise.resolve([] as Record<string, unknown>[]),
    parLots(ids, 100, (lot) => fetchAll("photo", [{ key: "IMMEUBLE", constraint_type: "in", value: lot }], 3000, undefined, ["IMMEUBLE", "Type"]).catch(() => [])),
    parLots(ids, 100, (lot) => fetchAll("dossier", [{ key: "IMMEUBLE", constraint_type: "in", value: lot }], 1000, undefined, ["IMMEUBLE"]).catch(() => [])),
    parLots(ids, 100, (lot) => fetchAll("visite", [{ key: "IMMEUBLE", constraint_type: "in", value: lot }], 1000, undefined, ["IMMEUBLE", "date", "Statut"]).catch(() => [])),
    parLots(ids, 100, (lot) => fetchAll("lot", [{ key: "IMMEUBLE", constraint_type: "in", value: lot }], 3000, undefined, ["IMMEUBLE", "Destination", "Type_dpe"]).catch(() => [])),
  ]);
  const archives = new Set(parents.filter((p) => p.archived === true).map((p) => String(p._id)));
  const par = <T,>(rows: Record<string, unknown>[], f: (r: Record<string, unknown>) => T | undefined) => {
    const m = new Map<string, T[]>();
    for (const r of rows) {
      const v = f(r);
      if (v === undefined) continue;
      const k = String(r.IMMEUBLE ?? "");
      m.set(k, [...(m.get(k) ?? []), v]);
    }
    return m;
  };
  /* Une photo, pas un plan (les plans ont leur onglet, §7.16). */
  const nbPhotos = par(photos, (p) => (String(p.Type ?? "") === "Plan" ? undefined : 1));
  const nbDossiers = par(dossiers, () => 1);
  const datesVisites = par(visites, (v) => (String(v.Statut ?? "") === "Annulée" ? undefined : S2(v.date)));
  const lotsPar = par(lots, (l) => l);
  const out: LotTableau[] = [];
  for (const i of fiches) {
    const id = String(i._id);
    const parent = S2(i.lot_de);
    if (parent && archives.has(parent)) continue;
    const colonne = colonneDuLot(i, datesVisites.get(id) ?? []);
    if (!colonne) continue;
    const prix = typeof i.prix_hai === "number" && i.prix_hai > 0 ? i.prix_hai : undefined;
    const ville = S2(i.adresse_ville) ?? "";
    out.push({
      id, lotDe: parent || undefined,
      libelle: S2(i.lot_libelle) || [S2(i.adresse_numero_rue), S2(i.adresse_rue)].filter(Boolean).join(" ") || "Bien",
      agent: S2(i.AGENT) || undefined,
      colonne,
      manques: manquesDuLot({
        prix, photos: (nbPhotos.get(id) ?? []).length, dossier: (nbDossiers.get(id) ?? []).length > 0,
        dpeManquant: dpeManquant(lotsPar.get(id) ?? []),
      }),
      ville: `${ville} (${S2(i.adresse_dpt) ?? ""})`, villeNom: ville,
      adresse: [S2(i.adresse_numero_rue), S2(i.adresse_rue)].filter(Boolean).join(" "),
    });
  }
  return out;
}

/**
 * Le tableau de bord « Vente au détail » (MAV, 19/12/26) : les fiches mises à
 * prospecter en découpe et les opérations ouvertes, rangées par étape, avec la
 * carte du tableau de bord Bloc (le même objet). La vue d'un agent montre ses
 * fiches ; « tous les agents », tout, avec les initiales sur la vignette.
 */
/** Un délai d'offre au locataire, pour le bandeau du tableau de bord Détail. */
export type DelaiLocataire = { immeubleId: string; ville: string; adresse: string; lot: string; texte: string; jours?: number; ton: "rouge" | "or" };

export async function getTableauDetail(agentSlug: string): Promise<{ blocs: KBloc[]; total: number; agentName: string; delais: DelaiLocataire[] }> {
  const {
    ETAPES_DETAIL, etapeDeLaFiche, agentDeLaCarte, etapeSuivante, libelleBouton,
  } = await import("@/lib/bo/detail-etapes");
  const H = await import("@/lib/bo/honoraires-detail");
  const D = await import("@/lib/bo/delais-locataires");
  const [all, parc, prosp, opsBrutes, lotsDetail] = await Promise.all([
    agents(),
    parcComplet().catch(() => ({ cartes: {} as Record<string, KCard>, honosVente: {} as NonNullable<DashboardLive["honosVente"]>, agentsCo: [] as string[] })),
    fichesEnProspection().catch(() => ({} as Record<string, Record<string, unknown>>)),
    fetchAll("operation", undefined, 500, { field: "Created Date", desc: true }).catch(() => []),
    lotsDuTableauDetail().catch(() => []),
  ]);
  const cartes = parc.cartes;
  const tous = agentSlug === TOUS_AGENTS;
  const agent = all.find((a) => a.slug === agentSlug);
  /* Les honoraires (MAV, 18/12 : « les honoraires de montage comptent dans le
     réalisé » ; 20 % du montage à l'agent qui a rentré le mandat) : la part de
     celui dont on lit le tableau de bord, comme le bloc VENTES du BO Bloc. */
  const agentsCo = new Set(parc.agentsCo);
  const lecteur = { tous, id: agent?.id, agentCo: !!agent && agentsCo.has(agent.id) };
  const feeCol = new Map<string, number>();
  const ajouterFee = (col: string, n: number) => { if (n > 0) feeCol.set(col, (feeCol.get(col) ?? 0) + n); };
  const totaux = { venteRealise: 0, venteAVenir: 0, montageAcquis: 0, montageAVenir: 0 };
  const lotVenduDe = new Set(lotsDetail.filter((l) => l.colonne === "d-vendus" && l.lotDe).map((l) => l.lotDe!));
  const parId = new Map(all.map((a) => [a.id, a]));
  const ops = new Map<string, Record<string, unknown>>();
  for (const o of opsBrutes) {
    const im = String(o.IMMEUBLE ?? "");
    if (im && !ops.has(im)) ops.set(im, o);
  }
  const ids = new Set([...Object.keys(prosp), ...ops.keys()]);
  /* Une fiche archivée depuis longtemps n'a pas de carte du parc : on lui en
     fait une simple (ville, adresse, photo), plutôt que de la perdre. */
  /* L'agent de la fiche sert aux opérations ouvertes avant le 19/12, qui n'en
     portent pas. */
  const reperes = ids.size
    ? await imLabelMap([...ids], ["adresse_ville", "adresse_dpt", "adresse_numero_rue", "adresse_rue", "photo_main_compressed", "AGENT", "estimation_decoupe", "offres_locataires"]).catch(() => new Map())
    : new Map<string, Record<string, unknown>>();
  const parEtape = new Map<string, KCard[]>(ETAPES_DETAIL.map((e) => [e.cle, []]));
  /* Les délais des offres aux locataires (lot C3) : les lots suivis, leur
     destination (le délai en dépend) et leur numéro. */
  const lotsSuivis = [...reperes.values()].flatMap((r) =>
    r.offres_locataires && typeof r.offres_locataires === "object" ? Object.keys(r.offres_locataires as object) : []);
  const lotsInfos = lotsSuivis.length
    ? (await parIds("lot", lotsSuivis, 100, ["Destination", "numero"]).catch(() => [])).map((l) => ({
      id: String(l._id), numero: l.numero !== undefined && l.numero !== null ? String(l.numero) : undefined,
      destination: typeof l.Destination === "string" ? l.Destination : undefined,
    }))
    : [];
  const aujourdHui = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const delais: DelaiLocataire[] = [];
  /* Les offres des tiers sur les fiches de lots des immeubles dont une offre au
     locataire est suivie : sous le prix notifié, il faut le notifier à nouveau. */
  const avecSuivi = [...reperes.entries()].filter(([, r]) => r.offres_locataires && typeof r.offres_locataires === "object").map(([k]) => k);
  const tiersPar = new Map<string, OffreTiers[]>(await Promise.all(avecSuivi.map(async (imId) => {
    const fiches = await fetchAll("immeuble", [{ key: "lot_de", constraint_type: "equals", value: imId }], 300, undefined,
      ["lots_origine", "archived", "lot_libelle", "Statut", "prix_hai"]).catch(() => []);
    return [imId, await offresTiersDesFiches(fiches.map(ficheLotDe).filter((f) => !f.archivee))] as [string, OffreTiers[]];
  })));
  for (const id of ids) {
    const op = ops.get(id) ?? null;
    const im = prosp[id] ?? null;
    const etape = etapeDeLaFiche(im, op);
    if (!etape) continue;
    const rep = reperes.get(id);
    const agentId = agentDeLaCarte({ ...(rep ?? {}), ...(im ?? {}) }, op);
    if (!tous && agentId !== agent?.id) continue;
    const photo = typeof rep?.photo_main_compressed === "string" && rep.photo_main_compressed ? rep.photo_main_compressed as string : "";
    const base: KCard | undefined = cartes[id] ?? (rep ? {
      id, contact: "", photo: true,
      ville: `${rep.adresse_ville ?? ""} (${rep.adresse_dpt ?? ""})`,
      villeNom: String(rep.adresse_ville ?? ""), dpt: String(rep.adresse_dpt ?? ""),
      adresse: [rep.adresse_numero_rue, rep.adresse_rue].filter(Boolean).join(" "),
      photoUrl: photo ? photoProxy(photo) : undefined,
    } : undefined);
    if (!base) continue;
    const ag = agentId ? parId.get(agentId) : undefined;
    /* Le montage de l'opération : acompte acquis à la signature, solde au
       premier lot vendu ; espéré tant que rien n'est signé. */
    const em = H.etatMontage(H.montageDeLaFiche(rep?.estimation_decoupe), etape, lotVenduDe.has(id));
    const part = (n: number) => H.partMontage(n, lecteur, agentId ?? undefined, !!agentId && agentsCo.has(agentId));
    totaux.montageAcquis += part(em.acquis);
    totaux.montageAVenir += part(em.aVenir);
    ajouterFee(etape, part(em.acquis + em.aVenir + em.espere));
    const vers = etapeSuivante(etape);
    const label = libelleBouton(etape);
    const alertes = D.alertesOffres(rep?.offres_locataires, lotsInfos, aujourdHui, tiersPar.get(id) ?? []);
    for (const a of alertes) {
      delais.push({ immeubleId: id, ville: base.villeNom ?? base.ville, adresse: base.adresse, lot: a.numero, texte: a.texte, jours: a.jours, ton: a.ton });
    }
    parEtape.get(etape)!.push({
      ...base,
      /* Un délai de locataire qui court passe avant la pastille du statut. */
      ...(alertes.length ? { pastille: D.pastilleOffres(alertes) } : {}),
      /* Les initiales ne servent que sur la vue de tous (retour #509). */
      rv: tous, rvText: ag?.initials, rvCouleur: ag?.color,
      action: label && vers ? { label } : undefined,
      detail: vers ? { vers } : undefined,
      /* Les compteurs de la vente en bloc (propositions, visites, offres) ne
         disent rien de l'avancement de la découpe. */
      counts: undefined,
    });
  }
  /* Lot D (MAV, 18/12 : « une carte par lot dès la commercialisation, sous son
     immeuble ») : les fiches de lots, et les biens vendus au détail, rangés
     selon leur statut ; chacun avec sa photo, ce qui lui manque pour partir
     en ligne, et les compteurs de sa vente (propositions, visites, offres). */
  for (const l of lotsDetail) {
    const op = l.lotDe ? ops.get(l.lotDe) : undefined;
    const agentLot = l.agent;
    const agentOp = op ? agentDeLaCarte(reperes.get(l.lotDe!) ?? null, op) : null;
    if (!tous && agentLot !== agent?.id && agentOp !== agent?.id) continue;
    const base = cartes[l.id];
    const parent = l.lotDe ? cartes[l.lotDe] : undefined;
    const ag = agentLot ? parId.get(agentLot) : undefined;
    const carte: KCard = {
      ...(base ?? {
        id: l.id, contact: "", photo: true, ville: l.ville, villeNom: l.villeNom, adresse: l.adresse,
      }),
      lot: l.libelle,
      lotDe: l.lotDe,
      /* Sa propre photo ; tant qu'il n'en a pas, celle de l'immeuble. */
      photoUrl: base?.photoUrl || parent?.photoUrl,
      manque: l.colonne === "commercialisation" ? l.manques : undefined,
      rv: tous, rvText: ag?.initials, rvCouleur: ag?.color,
      action: undefined, detail: undefined,
    };
    if (!parEtape.has(l.colonne)) parEtape.set(l.colonne, []);
    parEtape.get(l.colonne)!.push(carte);
    /* Les honoraires de vente d'un lot : sous offre ou en compromis, à venir ;
       vendu, réalisé. */
    if (l.colonne === "d-offres" || l.colonne === "d-compromis" || l.colonne === "d-vendus") {
      const v = H.partVente(parc.honosVente[l.id], lecteur);
      if (l.colonne === "d-vendus") totaux.venteRealise += v; else totaux.venteAVenir += v;
      ajouterFee(l.colonne, v);
    }
  }
  const col = (cle: string, icon: KCol["icon"], titre?: string): KCol => {
    const e = ETAPES_DETAIL.find((x) => x.cle === cle);
    const cards = parEtape.get(cle) ?? [];
    return { key: cle, titre: titre ?? e?.titre ?? cle, icon, count: cards.length, cards, fee: H.feeColonne(feeCol.get(cle) ?? 0) };
  };
  const bloc = (key: string, titre: string, icon: KBloc["icon"], cols: [KCol, KCol, KCol]): KBloc => {
    const n = cols.reduce((s, c) => s + c.count, 0);
    return { key, titre, icon, nred: 0, nsq: n, openDefault: n > 0, cols };
  };
  const blocs: KBloc[] = [
    bloc("d-prospection", "PROSPECTION", "in", [col("a_prospecter", "building"), col("estimation", "spread"), col("mandat", "pdf")]),
    bloc("d-montage", "MONTAGE", "tool", [col("prestataires", "form"), col("prestations", "tool"), col("locataires", "flame")]),
    bloc("d-commercialisation", "COMMERCIALISATION", "megaphone", [
      col("commercialisation", "pdf"), col("d-en-ligne", "globe", "Lots en ligne"), col("d-visites", "building", "Visites"),
    ]),
    { ...bloc("d-ventes", "VENTES", "flag", [
      col("d-offres", "tool", "Offres acceptées"), col("d-compromis", "bank", "Compromis signés"), col("d-vendus", "flag", "Vendus"),
    ]), ventes: H.barreDetail(totaux) },
  ];
  delais.sort((a, b) => (a.ton === b.ton ? 0 : a.ton === "rouge" ? -1 : 1) || (a.jours ?? 500) - (b.jours ?? 500));
  return { blocs, total: blocs.reduce((s, b) => s + b.nsq, 0), agentName: tous ? "tous les agents" : agent?.name ?? "", delais };
}

// SeLoger — le transport. Jeton, envoi, retrait, statuts, statistiques.
//
// Tant que les identifiants ne sont pas posés dans Vercel, tout tourne en
// SIMULATION : l'annonce est fabriquée et vérifiée contre le schéma de
// SeLoger, mais rien ne part. Et tant que `SELOGER_ENV` ne vaut pas
// `production`, les appels vont au BAC À SABLE de SeLoger, jamais à leur
// production : c'est MAV qui bascule, pas le code.
//
// Lecture de leur documentation : docs/PORTAILS-SELOGER.md.
import "server-only";
import { timingSafeEqual } from "node:crypto";
import { chiffrer, chiffrementDisponible, dechiffrer } from "@/lib/mails/coffre";
import type { PortailSeLoger, ReglagesSeLoger } from "./seloger";
import { REGLAGES_DEFAUT } from "./seloger";
import { verificateur, type Verification } from "./seloger-schema";
import schemas from "./seloger-caas-v4.schemas.json";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

/* Les adresses se changent par l'environnement : c'est ce qui permet d'essayer
   toute la chaîne contre un faux serveur (scripts/faux-seloger.mjs). */
const AUTH = (process.env.SELOGER_AUTH_URL ?? "https://auth.api.seloger.com/oauth/token").trim();
const RACINE = (process.env.SELOGER_API_URL ?? "https://api.seloger.com").trim().replace(/\/$/, "");

export type ConfigSeLoger = {
  branche: boolean;
  /** `sandbox` par défaut ; `production` seulement si SELOGER_ENV le dit. */
  env: "sandbox" | "production";
  /** Ce qui manque pour être branché, par nom de variable. */
  manque: string[];
  reglages: ReglagesSeLoger;
};

const liste = (v: string | undefined, defaut: PortailSeLoger[]): PortailSeLoger[] => {
  const admis = new Set(["SL", "BUCOM", "BD", "SLC", "SLN"]);
  const l = (v ?? "").split(",").map((x) => x.trim().toUpperCase()).filter((x) => admis.has(x)) as PortailSeLoger[];
  return l.length ? l : defaut;
};

export function configSeLoger(): ConfigSeLoger {
  const requis = ["SELOGER_CLIENT_ID", "SELOGER_CLIENT_SECRET", "SELOGER_INTERMEDIARY_ID"];
  const manque = requis.filter((n) => !process.env[n]?.trim());
  return {
    branche: manque.length === 0,
    env: process.env.SELOGER_ENV?.trim().toLowerCase() === "production" ? "production" : "sandbox",
    manque,
    reglages: {
      ...REGLAGES_DEFAUT,
      portails: liste(process.env.SELOGER_PORTAILS, REGLAGES_DEFAUT.portails),
      portailsPro: liste(process.env.SELOGER_PORTAILS_PRO, REGLAGES_DEFAUT.portailsPro),
      /* MAV, 01/12 : la rue part, sans numéro. `SELOGER_LIEU=ville` revient au code postal et à la commune seuls. */
      lieu: process.env.SELOGER_LIEU?.trim().toLowerCase() === "ville" ? "ville" : "quartier",
    },
  };
}

type Api = "caas/v4" | "supply-statistics/v1" | "seeker-leads/v1";
const base = (api: Api, env: ConfigSeLoger["env"]) => `${RACINE}${env === "sandbox" ? "/sandbox" : ""}/${api}`;

/* « requests without it will be blocked by the firewall » : logiciel/version outil/version système/version. */
const USER_AGENT = `BackOfficeFranceImmeuble/${REGLAGES_DEFAUT.version} node-fetch/${process.versions.node} vercel/1`;

/* -------------------------------------------------------------------- Jeton */

/* SeLoger l'exige et le contrôle avant d'ouvrir la production : le jeton dure
   24 h et doit être RÉUTILISÉ, pas redemandé à chaque appel. Sur Vercel la
   mémoire d'un serveur ne suffit pas (chaque requête peut tomber sur un
   autre) : il est gardé chiffré dans `fi_portail_etat`, un par audience. */
type JetonGarde = { chiffre: string; expire: number };
const memoire = new Map<string, { jeton: string; expire: number }>();
const cleReglage = (audience: string) => `seloger_jeton:${audience.replace(/^https?:\/\//, "")}`;
const entetesBase = () => ({ apikey: SB_KEY ?? "", Authorization: `Bearer ${SB_KEY ?? ""}` });

async function jetonGarde(audience: string): Promise<{ jeton: string; expire: number } | null> {
  if (!SB_KEY) return null;
  const r = await fetch(`${SB_URL}/rest/v1/fi_portail_etat?cle=eq.${encodeURIComponent(cleReglage(audience))}&select=valeurs&limit=1`, {
    headers: entetesBase(),
    cache: "no-store",
  }).catch(() => null);
  if (!r?.ok) return null;
  const [l] = (await r.json().catch(() => [])) as { valeurs?: JetonGarde }[];
  const jeton = l?.valeurs?.chiffre ? dechiffrer(l.valeurs.chiffre) : undefined;
  return jeton && l?.valeurs ? { jeton, expire: l.valeurs.expire } : null;
}

async function garderJeton(audience: string, jeton: string, expire: number) {
  /* Sans clé de chiffrement, le jeton ne reste qu'en mémoire : jamais en clair dans la base. */
  if (!SB_KEY || !chiffrementDisponible()) return;
  await fetch(`${SB_URL}/rest/v1/fi_portail_etat?on_conflict=cle`, {
    method: "POST",
    headers: { ...entetesBase(), "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ cle: cleReglage(audience), valeurs: { chiffre: chiffrer(jeton), expire } satisfies JetonGarde, maj_le: new Date().toISOString() }),
    cache: "no-store",
  }).then((r) => { if (!r.ok) console.error("[seloger] jeton non gardé", { status: r.status }); }, () => undefined);
}

async function jeton(audience: string, forcer = false): Promise<string> {
  const marge = 5 * 60_000;
  if (!forcer) {
    const m = memoire.get(audience);
    if (m && m.expire - marge > Date.now()) return m.jeton;
    const g = await jetonGarde(audience);
    if (g && g.expire - marge > Date.now()) {
      memoire.set(audience, g);
      return g.jeton;
    }
  }
  const res = await fetch(AUTH, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT },
    body: JSON.stringify({
      client_id: process.env.SELOGER_CLIENT_ID?.trim(),
      client_secret: process.env.SELOGER_CLIENT_SECRET?.trim(),
      grant_type: "client_credentials",
      audience,
      intermediary_id: process.env.SELOGER_INTERMEDIARY_ID?.trim(),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`SeLoger a refusé l'authentification (${res.status}) : ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!j.access_token) throw new Error("SeLoger n'a pas rendu de jeton.");
  const expire = Date.now() + (j.expires_in ?? 86_400) * 1000;
  memoire.set(audience, { jeton: j.access_token, expire });
  await garderJeton(audience, j.access_token, expire);
  return j.access_token;
}

/* ------------------------------------------------------------------- Appels */

export type ReponseSeLoger<T> =
  | { ok: true; status: number; corps: T; trace?: string }
  | { ok: false; status: number; message: string; erreurs: string[]; trace?: string };

/** Erreurs au format RFC 7807 : `title`, `detail`, `errors[] { name, reason }`. */
function lireErreur(status: number, texte: string): { message: string; erreurs: string[] } {
  try {
    const p = JSON.parse(texte) as { title?: string; detail?: string; errors?: { name?: string; reason?: string }[] };
    const erreurs = (p.errors ?? []).map((e) => [e.name, e.reason].filter(Boolean).join(" : ")).filter(Boolean);
    return { message: [p.title, p.detail].filter(Boolean).join(" — ") || `Refus ${status}`, erreurs };
  } catch {
    return { message: texte.slice(0, 300) || `Refus ${status}`, erreurs: [] };
  }
}

async function appeler<T>(api: Api, methode: string, chemin: string, corps?: unknown, entetes: Record<string, string> = {}): Promise<ReponseSeLoger<T>> {
  const cfg = configSeLoger();
  if (!cfg.branche) return { ok: false, status: 0, message: `SeLoger n'est pas branché (${cfg.manque.join(", ")}).`, erreurs: [] };
  const audience = base(api, cfg.env);
  const envoyer = async (j: string) =>
    fetch(`${audience}${chemin}`, {
      method: methode,
      headers: {
        Authorization: `Bearer ${j}`,
        "User-Agent": USER_AGENT,
        Accept: "application/json",
        ...(corps !== undefined ? { "Content-Type": "application/json" } : {}),
        ...entetes,
      },
      body: corps !== undefined ? JSON.stringify(corps) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  try {
    let res = await envoyer(await jeton(audience));
    /* Un jeton révoqué avant son terme : on en redemande UN, une seule fois. */
    if (res.status === 401) res = await envoyer(await jeton(audience, true));
    const trace = res.headers.get("traceparent") ?? undefined;
    const texte = await res.text();
    if (!res.ok) {
      const e = lireErreur(res.status, texte);
      console.error("[seloger] refus", { methode, chemin, status: res.status, message: e.message, erreurs: e.erreurs.slice(0, 5), trace });
      return { ok: false, status: res.status, ...e, trace };
    }
    /* Certaines réponses sont du texte nu (« success » à l'abonnement aux
       webhooks, vu le 02/12 en bac à sable) : un 2xx reste un succès. */
    let lu: unknown = {};
    if (texte) { try { lu = JSON.parse(texte); } catch { lu = { texte: texte.slice(0, 200) }; } }
    return { ok: true, status: res.status, corps: lu as T, trace };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[seloger] appel impossible", { methode, chemin, message });
    return { ok: false, status: 0, message: `SeLoger ne répond pas : ${message}`, erreurs: [] };
  }
}

/* ----------------------------------------------------------------- Annonces */

let verifier: ((corps: unknown) => Verification) | undefined;
/** L'annonce est-elle conforme au schéma publié par SeLoger ? Sans réseau, sans identifiants. */
export function verifierAnnonce(corps: unknown): Verification {
  verifier ??= verificateur((schemas as { components: { schemas: Record<string, Record<string, unknown>> } }).components.schemas);
  return verifier(corps);
}

type Accepte = { classifiedId?: string };

/** Crée l'annonce, ou la remplace en entier si elle existe déjà (SeLoger n'a pas de modification partielle). */
export async function envoyerAnnonce(corps: Record<string, unknown>, classifiedId?: string) {
  const r = classifiedId
    ? await appeler<Accepte>("caas/v4", "PUT", `/classifieds/${encodeURIComponent(classifiedId)}`, corps)
    : await appeler<Accepte>("caas/v4", "POST", "/classifieds", corps);
  if (!r.ok) return r;
  const id = r.corps.classifiedId ?? classifiedId;
  if (!id) return { ok: false as const, status: r.status, message: "SeLoger a accepté l'envoi sans rendre d'identifiant d'annonce.", erreurs: [], trace: r.trace };
  return { ok: true as const, status: r.status, classifiedId: id, trace: r.trace };
}

/** Retire l'annonce des portails : chez SeLoger, dépublier c'est supprimer. */
export async function supprimerAnnonce(classifiedId: string) {
  return appeler<Accepte>("caas/v4", "DELETE", `/classifieds/${encodeURIComponent(classifiedId)}`);
}

/** Retrouve une annonce par NOTRE identifiant : sert à ne jamais créer un doublon. */
export async function annonceParIdentifiant(identifiant: string): Promise<string | undefined> {
  const r = await appeler<{ items?: { classifiedId?: string; id?: string }[] }>(
    "caas/v4", "GET", `/classifieds?offererEstateId=${encodeURIComponent(identifiant)}&limit=1`,
  );
  if (!r.ok) return undefined;
  const a = r.corps.items?.[0];
  return a?.classifiedId ?? a?.id;
}

export type StatutSeLoger = {
  status: string;
  subStatus?: string;
  message?: string;
  statusDate?: string;
  portals?: string[];
  mediaStatuses?: { url: string; status: string }[];
};

export async function dernierStatut(classifiedId: string): Promise<StatutSeLoger | undefined> {
  const r = await appeler<{ items?: StatutSeLoger[] }>("caas/v4", "GET", `/classifieds/${encodeURIComponent(classifiedId)}/statuses?filter=latest`);
  return r.ok ? r.corps.items?.[0] : undefined;
}

/* -------------------------------------------------------------- Statistiques */

export type MesuresSeLoger = {
  /** Affichages dans les résultats de recherche (liste ou carte). SeLoger seulement. */
  cardView: number;
  /** Ouvertures de la page de l'annonce, par visiteur unique. */
  detailView: number;
  emailContacts: number;
  /** Appels décrochés et manqués. */
  callContacts: number;
  totalContacts: number;
};

export type StatistiquesSeLoger = { identifiant: string; total: MesuresSeLoger; pageMySeLogerPro?: string };

const jour = (d: Date) => d.toISOString().slice(0, 10);
const ZERO: MesuresSeLoger = { cardView: 0, detailView: 0, emailContacts: 0, callContacts: 0, totalContacts: 0 };

/**
 * Vues et contacts par bien, sur une période (90 jours au plus chez SeLoger,
 * la veille n'étant complète que vers 8 h). 50 biens par appel.
 */
export async function statistiques(identifiants: string[], periode?: { depuis?: string; jusquA?: string }): Promise<StatistiquesSeLoger[]> {
  if (!identifiants.length) return [];
  const fin = periode?.jusquA ? new Date(periode.jusquA) : new Date(Date.now() - 86_400_000);
  const plancher = new Date(fin.getTime() - 89 * 86_400_000);
  const debut = periode?.depuis && new Date(periode.depuis) > plancher ? new Date(periode.depuis) : plancher;
  const sortie: StatistiquesSeLoger[] = [];
  for (let i = 0; i < identifiants.length; i += 50) {
    const r = await appeler<{ items?: { offererEstateId?: string; listingDetailPageUrl?: string | null; buckets?: Partial<MesuresSeLoger>[] }[] }>(
      "supply-statistics/v1", "POST", "/statistics/offererEstateIds",
      { offererEstateIds: identifiants.slice(i, i + 50), startDate: jour(debut), endDate: jour(fin), timeBucket: "total" },
    );
    if (!r.ok) continue;
    for (const it of r.corps.items ?? []) {
      if (!it.offererEstateId) continue;
      const total = (it.buckets ?? []).reduce<MesuresSeLoger>(
        (s, b) => ({
          cardView: s.cardView + (b.cardView ?? 0),
          detailView: s.detailView + (b.detailView ?? 0),
          emailContacts: s.emailContacts + (b.emailContacts ?? 0),
          callContacts: s.callContacts + (b.callContacts ?? 0),
          totalContacts: s.totalContacts + (b.totalContacts ?? 0),
        }),
        ZERO,
      );
      sortie.push({ identifiant: it.offererEstateId, total, pageMySeLogerPro: it.listingDetailPageUrl ?? undefined });
    }
  }
  return sortie;
}

/* ----------------------------------------------------------------- Contacts */

/** Un contact, coordonnées comprises. SeLoger rend 404 pour un contact d'une autre agence, exprès. */
export async function contactSeLogerBrut(leadId: string) {
  return appeler<Record<string, unknown>>("seeker-leads/v1", "GET", `/leads/${encodeURIComponent(leadId)}`);
}

/**
 * Les contacts d'une fenêtre (7 jours au plus chez SeLoger), page par page.
 * C'est le filet : leur notification n'est tentée que trois fois.
 */
export async function contactsSeLoger(depuis: Date, jusquA: Date): Promise<Record<string, unknown>[]> {
  const fin = Math.floor(jusquA.getTime() / 1000);
  const debut = Math.max(Math.floor(depuis.getTime() / 1000), fin - 7 * 86_400 + 60);
  const sortie: Record<string, unknown>[] = [];
  let apres: string | undefined;
  for (let page = 0; page < 20; page++) {
    const r = await appeler<{ items?: Record<string, unknown>[] }>(
      "seeker-leads/v1", "GET", `/leads?minDate=${debut}&maxDate=${fin}&limit=100${apres ? `&start=${encodeURIComponent(apres)}` : ""}`,
    );
    if (!r.ok) break;
    const items = r.corps.items ?? [];
    sortie.push(...items);
    const dernier = (items.at(-1)?.metadata as { leadId?: string } | undefined)?.leadId;
    /* 206 = il en reste ; on reprend après le dernier lu. */
    if (r.status !== 206 || !dernier || dernier === apres) break;
    apres = dernier;
  }
  return sortie;
}

/** L'adresse que SeLoger appelle pour annoncer un contact, et la clé qu'il présente (`x-api-key`). */
export function adresseContacts(): string {
  const hote = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || "france-immeuble-valorisation.vercel.app";
  return `https://${hote}/api/seloger/leads`;
}

export function cleContactsValide(recue: string | null): boolean {
  const attendue = process.env.SELOGER_LEADS_KEY?.trim();
  if (!attendue || attendue.length < 16 || !recue) return false;
  const a = Buffer.from(attendue);
  const b = Buffer.from(recue.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Abonne le BO aux contacts. Un abonnement déjà en place à cette adresse n'est pas doublé : sa clé est remise à jour. */
export async function abonnerContacts() {
  const apiKey = process.env.SELOGER_LEADS_KEY?.trim();
  if (!apiKey || apiKey.length < 16) return { ok: false as const, status: 0, message: "SELOGER_LEADS_KEY n'est pas posée (16 caractères au moins).", erreurs: [] as string[] };
  const url = adresseContacts();
  const liste = await appeler<{ items?: { subscriptionId?: string; url?: string }[] }>("seeker-leads/v1", "GET", "/webhook/subscriptions");
  const deja = liste.ok ? liste.corps.items?.find((s) => s.url === url)?.subscriptionId : undefined;
  return deja
    ? appeler<unknown>("seeker-leads/v1", "PUT", `/webhook/subscriptions/${encodeURIComponent(deja)}`, { apiKey, status: "ACTIVE" })
    : appeler<unknown>("seeker-leads/v1", "POST", "/webhook/subscriptions", { url, apiKey, status: "ACTIVE" });
}

/* ------------------------------------------------------------------ Webhook */

/** L'adresse que SeLoger appelle : le secret est dans le chemin, leur documentation ne décrit ni signature ni clé. */
export function adresseWebhook(): string | undefined {
  const secret = process.env.SELOGER_WEBHOOK_SECRET?.trim();
  if (!secret) return undefined;
  const hote = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || "france-immeuble-valorisation.vercel.app";
  return `https://${hote}/api/seloger/${secret}`;
}

/** Abonne le BO aux changements de statut, à l'adresse publique de l'annonce et à la note de qualité. */
export async function abonnerWebhook() {
  const url = adresseWebhook();
  if (!url) return { ok: false as const, status: 0, message: "SELOGER_WEBHOOK_SECRET n'est pas posé.", erreurs: [] as string[] };
  const types = ["STATUSES", "CALLBACK_URL", "QUALITY_SCORE"];
  const abonnement = await appeler<unknown>("caas/v4", "PUT", "/webhooks", { url, subscriptionTypes: types });
  if (!abonnement.ok) return abonnement;
  /* L'init (schéma WebhookInit) : SeLoger l'a rappelée en ouvrant la
     production le 15/12 — « attention à bien faire l'init pour les
     webhooks ». Sans elle, l'abonnement existe mais rien n'est poussé. */
  const init = await appeler<unknown>("caas/v4", "POST", "/webhooks/init", { subscriptionTypes: types });
  return init.ok ? init : { ...init, message: `Abonnement fait, mais l'init a été refusée : ${init.message ?? init.status}` };
}

/** L'accès, éprouvé par une lecture qui ne change rien : jeton, puis la liste des annonces. */
export async function verifierAccesSeLoger(): Promise<{ ok: boolean; status: number; message?: string; annonces?: number }> {
  const r = await appeler<{ items?: unknown[]; totalCount?: number; total?: number }>("caas/v4", "GET", "/classifieds?limit=50");
  if (!r.ok) return { ok: false, status: r.status, message: r.message };
  return { ok: true, status: r.status, annonces: r.corps.totalCount ?? r.corps.total ?? r.corps.items?.length };
}

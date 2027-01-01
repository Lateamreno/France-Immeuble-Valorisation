// Leboncoin — côté serveur : jeton, envoi, retrait, statut, statistiques,
// contrat et contacts reçus.
//
// Tant que `LBC_ENV` ne vaut pas `production`, tout part vers l'environnement
// de TEST de Leboncoin (rien n'y est visible du public) : c'est MAV qui
// bascule, pas le code.
//
// Le jeton d'accès dure une heure ; il s'obtient avec un jeton de
// renouvellement (un an) et un couple client_id / client_secret. Ces trois
// valeurs se posent dans Vercel, OU le BO les demande lui-même à Leboncoin
// avec le nom de partenaire et la clé d'API (leur route `/api/refresh-token`),
// et les garde chiffrées. Voir docs/PORTAILS-LEBONCOIN.md.
import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { chiffrer, chiffrementDisponible, dechiffrer } from "@/lib/mails/coffre";
import { lireReglages } from "@/lib/bo/reglages";
import { decouperSiege, signatureRetourValide, type ReglagesLeboncoin } from "./leboncoin";
import { verificateur, type Verification } from "./seloger-schema";
import schemas from "./leboncoin-annonces.schemas.json";
import schemasVendus from "./leboncoin-vendus.schemas.json";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
export type EnvLeboncoin = "test" | "production";
const ENV: EnvLeboncoin = process.env.LBC_ENV?.trim().toLowerCase() === "production" ? "production" : "test";
/* Les adresses se changent par l'environnement : c'est ce qui permet d'essayer la chaîne contre un faux serveur. */
const API = (process.env.LBC_API_URL ?? (ENV === "production" ? "https://api-import.bon-coin.net" : "https://api-import.qa3.bon-coin.net")).trim().replace(/\/$/, "");
const AUTH = (process.env.LBC_AUTH_URL
  ?? `https://import-pool-${ENV === "production" ? "prod" : "qa"}.auth.eu-west-3.amazoncognito.com/oauth2/token`).trim();
const entetesBase = () => ({ apikey: SB_KEY ?? "", Authorization: `Bearer ${SB_KEY ?? ""}` });

/* ------------------------------------------------------------------ Contrat */

/** Ce que Leboncoin nous a notifié de notre contrat de diffusion (webhook d'activation). */
export type ContratLeboncoin = {
  actif: boolean;
  userId?: string;
  annonces?: number;
  debut?: string;
  fin?: string;
  recuLe: string;
};

const CLE_CONTRAT = "leboncoin_contrat";

export async function lireContrat(): Promise<ContratLeboncoin | null> {
  if (!SB_KEY) return null;
  const r = await fetch(`${SB_URL}/rest/v1/fi_portail_etat?cle=eq.${CLE_CONTRAT}&select=valeurs&limit=1`, { headers: entetesBase(), cache: "no-store" }).catch(() => null);
  if (!r?.ok) return null;
  const [l] = (await r.json().catch(() => [])) as { valeurs?: ContratLeboncoin }[];
  return l?.valeurs ?? null;
}

/** La clé qui signe les notifications de contrat : `LBC_WEBHOOK_SECRET` si
 *  Leboncoin en a donné une, sinon la clé d'API de l'environnement (leur
 *  réponse du 23/12 : « la clé API de l'environnement comme secret »). */
export const secretContrat = () => process.env.LBC_WEBHOOK_SECRET?.trim() || env("LBC_API_KEY");

/** `X-Auth-Hmac` = HMAC-SHA256(clé, `X-Auth-Date`), hexadécimal ou base64. Comparaison en temps constant. */
export function signatureContratValide(date: string | null, hmac: string | null): boolean {
  const secret = secretContrat();
  if (!secret || !date || !hmac) return false;
  const brut = createHmac("sha256", secret).update(date).digest();
  const egal = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
  return egal(brut.toString("hex"), hmac.trim().toLowerCase()) || egal(brut.toString("base64"), hmac.trim());
}

/**
 * Activation ou résiliation du contrat. Rejouable sans effet : la même
 * notification reçue deux fois écrit deux fois la même chose. On ne garde que
 * ce qui sert à diffuser — pas l'e-mail ni le téléphone du client, qui sont
 * les nôtres et que le BO connaît déjà.
 */
export async function rangerContrat(b: Record<string, unknown>): Promise<{ ok: boolean; message: string }> {
  const action = b.broadcast_action;
  if (action !== "create" && action !== "delete") return { ok: false, message: "broadcast_action attendu : create ou delete." };
  if (b.vertical !== undefined && b.vertical !== "real_estate") return { ok: true, message: "Vertical ignoré." };
  const userId = typeof b.user_id === "string" && /^[0-9a-f-]{36}$/i.test(b.user_id) ? b.user_id : undefined;
  if (!userId) return { ok: false, message: "user_id absent ou qui n'est pas un UUID." };
  if (!SB_KEY) return { ok: false, message: "Le BO ne peut pas écrire (clé de service absente)." };
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const contrat: ContratLeboncoin = {
    actif: action === "create",
    userId,
    annonces: typeof b.number_of_ads === "number" ? b.number_of_ads : undefined,
    debut: str(b.start_date),
    fin: str(b.end_date),
    recuLe: new Date().toISOString(),
  };
  const res = await fetch(`${SB_URL}/rest/v1/fi_portail_etat?on_conflict=cle`, {
    method: "POST",
    headers: { ...entetesBase(), "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ cle: CLE_CONTRAT, valeurs: contrat, maj_le: contrat.recuLe }),
    cache: "no-store",
  });
  console.warn("[leboncoin] contrat", { action, annonces: contrat.annonces, fin: contrat.fin });
  return res.ok ? { ok: true, message: "ok" } : { ok: false, message: `Enregistrement impossible (${res.status}).` };
}

/* ----------------------------------------------------------------- Réglages */

export type ConfigLeboncoin = {
  /** Peut-on envoyer : de quoi obtenir un jeton, et un compte où publier. */
  branche: boolean;
  env: EnvLeboncoin;
  /** Ce qui manque, par nom de variable. */
  manque: string[];
  /** Ce qui empêche d'envoyer aujourd'hui, en clair. */
  blocage?: string;
  /** D'où viennent les identifiants du jeton : posés dans Vercel, ou demandés par le BO avec la clé d'API. */
  identifiants: "vercel" | "cle_api" | "aucun";
  contrat: ContratLeboncoin | null;
  reglages: ReglagesLeboncoin;
};

const env = (nom: string) => process.env[nom]?.trim() || undefined;
/** L'environnement visé, dans les mots de la mémoire des annonces. */
export const envLeboncoin = (): "sandbox" | "production" => (ENV === "production" ? "production" : "sandbox");
/* Avec la seule clé d'API, le BO demande lui-même ses identifiants à Leboncoin
   et doit les garder chiffrés. Sur un environnement qui n'a pas la clé de
   chiffrement (la preview), les trois identifiants se posent à la main. */
const SANS_CHIFFREMENT =
  "Cet environnement n'a pas la clé de chiffrement du BO (MAIL_CRYPTO_KEY) : il ne peut pas garder les identifiants qu'il demanderait à Leboncoin. "
  + "Posez ici LBC_CLIENT_ID, LBC_CLIENT_SECRET et LBC_REFRESH_TOKEN, puis redéployez.";
/** Ce que cet environnement voit, par nom de variable — jamais une valeur. */
export function variablesLeboncoin(): { nom: string; posee: boolean }[] {
  return ["LBC_PARTNER_NAME", "LBC_API_KEY", "LBC_USER_ID", "LBC_CLIENT_ID", "LBC_CLIENT_SECRET", "LBC_REFRESH_TOKEN"]
    .map((nom) => ({ nom, posee: !!env(nom) }));
}

const identifiantsPoses = () => !!(env("LBC_CLIENT_ID") && env("LBC_CLIENT_SECRET") && env("LBC_REFRESH_TOKEN"));
const cleApiPosee = () => !!(env("LBC_PARTNER_NAME") && env("LBC_API_KEY"));

export async function configLeboncoin(): Promise<ConfigLeboncoin> {
  const [contrat, reglages] = await Promise.all([lireContrat(), lireReglages()]);
  const siege = decouperSiege(reglages.agence.siege);
  /* Le compte : celui que Leboncoin nous a notifié, sinon celui posé à la main. */
  const userId = (contrat?.actif ? contrat.userId : undefined) ?? env("LBC_USER_ID");
  const identifiants = identifiantsPoses() ? "vercel" : cleApiPosee() ? "cle_api" : "aucun";
  const manque = [
    ...(identifiants === "aucun" ? ["LBC_PARTNER_NAME", "LBC_API_KEY"].filter((n) => !env(n)) : []),
    ...(userId ? [] : ["LBC_USER_ID"]),
  ];
  const blocage = identifiants === "aucun"
    ? `Identifiants absents (${["LBC_PARTNER_NAME", "LBC_API_KEY"].filter((n) => !env(n)).join(", ")}).`
    : identifiants === "cle_api" && !chiffrementDisponible()
      ? SANS_CHIFFREMENT
      : !userId ? "Le compte Leboncoin de l'agence est inconnu (LBC_USER_ID)." : undefined;
  return {
    branche: !blocage,
    env: ENV,
    manque,
    blocage,
    identifiants,
    contrat,
    reglages: {
      userId,
      agence: {
        nom: reglages.agence.nom.replace(/\s+S\.?A\.?S\.?$/i, ""),
        adresse: siege.adresse,
        codePostal: siege.codePostal,
        ville: siege.ville,
        telephone: reglages.agence.telephone,
      },
      /* MAV, 01/12 : la rue part, sans numéro. `LBC_LIEU=ville` revient au code postal et à la commune seuls. */
      lieu: env("LBC_LIEU")?.toLowerCase() === "ville" ? "ville" : "quartier",
      typeImmeuble: env("LBC_TYPE_IMMEUBLE") === "22" ? "22" : "21",
    },
  };
}

let verifier: ((corps: unknown) => Verification) | undefined;
/** L'annonce est-elle conforme au schéma remis par Leboncoin ? Sans réseau, sans identifiants. */
export function verifierAnnonceLeboncoin(corps: unknown): Verification {
  verifier ??= verificateur((schemas as { components: { schemas: Record<string, Record<string, unknown>> } }).components.schemas, "root");
  return verifier(corps);
}

/* -------------------------------------------------------------------- Jeton */

type Identifiants = { clientId: string; clientSecret: string; refreshToken: string };
type Garde = { chiffre: string; expire: number };

const CLE_IDENTIFIANTS = `leboncoin_identifiants:${ENV}`;
const CLE_JETON = `leboncoin_jeton:${ENV}`;
let jetonEnMemoire: { jeton: string; expire: number } | undefined;

async function lireGarde(cle: string): Promise<{ clair: string; expire: number } | null> {
  if (!SB_KEY) return null;
  const r = await fetch(`${SB_URL}/rest/v1/fi_portail_etat?cle=eq.${encodeURIComponent(cle)}&select=valeurs&limit=1`, { headers: entetesBase(), cache: "no-store" }).catch(() => null);
  if (!r?.ok) return null;
  const [l] = (await r.json().catch(() => [])) as { valeurs?: Garde }[];
  const clair = l?.valeurs?.chiffre ? dechiffrer(l.valeurs.chiffre) : undefined;
  return clair && l?.valeurs ? { clair, expire: l.valeurs.expire } : null;
}

/** Jamais en clair dans la base : sans clé de chiffrement, rien n'est gardé. */
async function garder(cle: string, clair: string, expire: number): Promise<boolean> {
  if (!SB_KEY || !chiffrementDisponible()) return false;
  const r = await fetch(`${SB_URL}/rest/v1/fi_portail_etat?on_conflict=cle`, {
    method: "POST",
    headers: { ...entetesBase(), "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ cle, valeurs: { chiffre: chiffrer(clair), expire } satisfies Garde, maj_le: new Date().toISOString() }),
    cache: "no-store",
  }).catch(() => null);
  if (!r?.ok) console.error("[leboncoin] état non gardé", { cle, status: r?.status });
  return !!r?.ok;
}

/** `grant_type=refresh_token` chez Cognito. `refuse` : les identifiants ne valent plus (à ne pas confondre avec une panne). */
async function echanger(i: Identifiants): Promise<{ jeton: string; expire: number } | { refuse: boolean; message: string }> {
  try {
    const res = await fetch(AUTH, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: i.refreshToken, client_id: i.clientId, client_secret: i.clientSecret }).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const texte = await res.text();
    if (!res.ok) return { refuse: res.status >= 400 && res.status < 500, message: `Leboncoin a refusé l'authentification (${res.status}) : ${texte.slice(0, 160)}` };
    const j = JSON.parse(texte) as { access_token?: string; expires_in?: number };
    if (!j.access_token) return { refuse: false, message: "Leboncoin n'a pas rendu de jeton." };
    return { jeton: j.access_token, expire: Date.now() + (j.expires_in ?? 3600) * 1000 };
  } catch (e) {
    return { refuse: false, message: `Leboncoin ne répond pas : ${e instanceof Error ? e.message : String(e)}` };
  }
}

/**
 * Demande à Leboncoin de nouveaux identifiants (leur route `/api/refresh-token`),
 * signée avec la clé d'API : HMAC-SHA256(clé, date). Le jeton de renouvellement
 * rendu vaut un an ; il est gardé chiffré.
 */
async function renouvelerIdentifiants(): Promise<Identifiants | { message: string }> {
  const partenaire = env("LBC_PARTNER_NAME");
  const cle = env("LBC_API_KEY");
  if (!partenaire || !cle) return { message: "LBC_PARTNER_NAME et LBC_API_KEY sont nécessaires pour redemander des identifiants." };
  const date = new Date().toISOString().slice(0, 19).replace("T", " ");
  try {
    const res = await fetch(`${API}/api/refresh-token`, {
      method: "POST",
      headers: {
        HTTP_AUTH_IDENTITY: partenaire,
        HTTP_AUTH_HMAC: createHmac("sha256", cle).update(date).digest("hex"),
        HTTP_AUTH_DATE: date,
        "Content-Type": "application/json",
      },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const texte = await res.text();
    if (!res.ok) return { message: `Leboncoin a refusé de renouveler les identifiants (${res.status}) : ${texte.slice(0, 160)}` };
    const j = JSON.parse(texte) as { ClientCredentials?: { ClientID?: string; ClientSecret?: string }; RefreshToken?: string; ExpireIn?: number };
    const i = { clientId: j.ClientCredentials?.ClientID ?? "", clientSecret: j.ClientCredentials?.ClientSecret ?? "", refreshToken: j.RefreshToken ?? "" };
    if (!i.clientId || !i.clientSecret || !i.refreshToken) return { message: "Réponse de Leboncoin incomplète au renouvellement des identifiants." };
    await garder(CLE_IDENTIFIANTS, JSON.stringify(i), Date.now() + (j.ExpireIn ?? 31_536_000) * 1000);
    console.warn("[leboncoin] identifiants renouvelés", { env: ENV });
    return i;
  } catch (e) {
    return { message: `Leboncoin ne répond pas : ${e instanceof Error ? e.message : String(e)}` };
  }
}

/**
 * Le jeton d'accès (une heure), réutilisé tant qu'il vaut. Identifiants essayés
 * dans l'ordre : ceux que le BO a renouvelés lui-même (les plus récents), ceux
 * posés dans Vercel, puis un renouvellement — seulement si Leboncoin a REFUSÉ
 * les précédents, jamais sur une simple panne.
 */
export async function jetonLeboncoin(forcer = false): Promise<{ jeton: string } | { message: string }> {
  const marge = 2 * 60_000;
  if (!forcer) {
    if (jetonEnMemoire && jetonEnMemoire.expire - marge > Date.now()) return { jeton: jetonEnMemoire.jeton };
    const g = await lireGarde(CLE_JETON);
    if (g && g.expire - marge > Date.now()) {
      jetonEnMemoire = { jeton: g.clair, expire: g.expire };
      return { jeton: g.clair };
    }
  }
  const candidats: Identifiants[] = [];
  const gardes = await lireGarde(CLE_IDENTIFIANTS);
  if (gardes) {
    try { candidats.push(JSON.parse(gardes.clair) as Identifiants); } catch { /* illisible : ignoré */ }
  }
  if (identifiantsPoses()) candidats.push({ clientId: env("LBC_CLIENT_ID")!, clientSecret: env("LBC_CLIENT_SECRET")!, refreshToken: env("LBC_REFRESH_TOKEN")! });
  let dernier = "Aucun identifiant Leboncoin.";
  let tousRefuses = true;
  for (const c of candidats) {
    const r = await echanger(c);
    if ("jeton" in r) return retenir(r);
    dernier = r.message;
    if (!r.refuse) tousRefuses = false;
  }
  if (tousRefuses && cleApiPosee()) {
    /* Sans clé de chiffrement, pas de renouvellement. Si des identifiants
       étaient posés, c'est leur refus qu'il faut dire, pas « posez-les ». */
    if (!chiffrementDisponible()) return { message: candidats.length ? `Les identifiants posés ont été refusés pour ${ENV === "production" ? "la production" : "l'environnement de test"} de Leboncoin. ${dernier}` : SANS_CHIFFREMENT };
    const n = await renouvelerIdentifiants();
    if ("message" in n) return n;
    const r = await echanger(n);
    if ("jeton" in r) return retenir(r);
    dernier = r.message;
  }
  console.error("[leboncoin] pas de jeton", { message: dernier });
  return { message: dernier };
}

async function retenir(r: { jeton: string; expire: number }): Promise<{ jeton: string }> {
  jetonEnMemoire = r;
  await garder(CLE_JETON, r.jeton, r.expire);
  return { jeton: r.jeton };
}

/* ------------------------------------------------------------------- Appels */

export type Reponse<T> = { ok: true; status: number; corps: T } | { ok: false; status: number; message: string };

async function appeler<T = unknown>(methode: "GET" | "POST" | "PUT" | "DELETE", chemin: string, corps?: unknown): Promise<Reponse<T>> {
  const envoyer = async (jeton: string) =>
    fetch(`${API}${chemin}`, {
      method: methode,
      headers: { Authorization: `Bearer ${jeton}`, Accept: "application/json", ...(corps !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: corps !== undefined ? JSON.stringify(corps) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  try {
    let j = await jetonLeboncoin();
    if ("message" in j) return { ok: false, status: 0, message: j.message };
    let res = await envoyer(j.jeton);
    /* Un jeton révoqué avant son heure : on en redemande UN, une seule fois. */
    if (res.status === 401) {
      j = await jetonLeboncoin(true);
      if ("message" in j) return { ok: false, status: 401, message: j.message };
      res = await envoyer(j.jeton);
    }
    const texte = await res.text();
    if (res.ok) {
      let lu: unknown = {};
      try { lu = texte ? JSON.parse(texte) : {}; } catch { /* réponse vide ou qui n'est pas du JSON */ }
      return { ok: true, status: res.status, corps: lu as T };
    }
    /* Trois formats de refus : { result: { code, message } }, { error }, { message }. */
    let message = texte.slice(0, 300);
    try {
      const p = JSON.parse(texte) as { result?: { message?: string }; error?: string; message?: string };
      message = p.result?.message ?? p.error ?? p.message ?? message;
    } catch { /* réponse qui n'est pas du JSON : on garde le texte */ }
    if (res.status !== 404) console.error("[leboncoin] refus", { methode, chemin: chemin.split("?")[0], status: res.status, message });
    return { ok: false, status: res.status, message: message || `Refus ${res.status}` };
  } catch (e) {
    return { ok: false, status: 0, message: `Leboncoin ne répond pas : ${e instanceof Error ? e.message : String(e)}` };
  }
}

type Resultat = { ok: true } | { ok: false; status: number; message: string };
const sansCorps = (r: Reponse<unknown>): Resultat => (r.ok ? { ok: true } : r);

/* ----------------------------------------------------------------- Annonces */

/** Crée l'annonce, ou la remplace si elle existe déjà. Un « 200 » veut dire « acceptée », pas « en ligne ». */
export async function envoyerAnnonceLeboncoin(corps: Record<string, unknown>, existe: boolean): Promise<Resultat> {
  const ref = encodeURIComponent(String(corps.partner_unique_reference ?? ""));
  return sansCorps(existe ? await appeler("PUT", `/api/ad/real_estate/${ref}`, corps) : await appeler("POST", "/api/ad/real_estate", corps));
}

export async function supprimerAnnonceLeboncoin(userId: string, reference: string): Promise<Resultat> {
  return sansCorps(await appeler("DELETE", `/api/ad/real_estate/user_id/${encodeURIComponent(userId)}/${encodeURIComponent(reference)}`));
}

/** Le statut d'une annonce, et son adresse si elle est en ligne. */
export async function statutAnnonceLeboncoin(reference: string): Promise<{ status?: string; url?: string } | undefined> {
  const r = await appeler<{ status?: string; url?: string }>("GET", `/api/v2/ads/status/${encodeURIComponent(reference)}`);
  return r.ok ? r.corps : undefined;
}

/** Les références de nos annonces en ligne sur ce compte. */
export async function annoncesEnLigneLeboncoin(userId: string): Promise<string[] | undefined> {
  const r = await appeler<{ ads_online?: string[] }>("GET", `/api/v2/ads/online/user/${encodeURIComponent(userId)}`);
  return r.ok ? r.corps.ads_online ?? [] : r.status === 404 ? [] : undefined;
}

/** Le suivi d'intégration : pour chaque annonce envoyée, la date et le message d'erreur s'il y en a un. */
export async function suiviLeboncoin(userId: string): Promise<{ reference: string; le?: string; erreur?: string }[]> {
  const r = await appeler<{ partner_unique_reference?: string; diffusion_date?: string; error_message?: string }[]>("GET", `/api/monitoring/v1/ads/user_id/${encodeURIComponent(userId)}`);
  if (!r.ok || !Array.isArray(r.corps)) return [];
  return r.corps.filter((l) => l.partner_unique_reference).map((l) => ({ reference: l.partner_unique_reference!, le: l.diffusion_date, erreur: l.error_message?.trim() || undefined }));
}

/** Les comptes actifs que Leboncoin nous rattache : dit si le contrat est bien ouvert pour le nôtre. */
export async function comptesActifsLeboncoin(): Promise<Reponse<string[]>> {
  const r = await appeler<string[]>("GET", "/api/contract/partner-active-user-ids");
  return r.ok ? { ...r, corps: Array.isArray(r.corps) ? r.corps : [] } : r;
}

/* -------------------------------------------------------------- Statistiques */

export type MesuresLeboncoin = {
  /** Ouvertures de l'annonce. */
  vues: number;
  /** Affichages du numéro de téléphone. */
  telephones: number;
  appels: number;
  appelsManques: number;
  messages: number;
  favoris: number;
};

/** Leboncoin n'ouvre les statistiques qu'aux comptes « éligibles ». */
export async function statistiquesOuvertesLeboncoin(userId: string): Promise<boolean | undefined> {
  const r = await appeler<{ eligible?: boolean }>("GET", `/api/stats/v1/eligible/user_id/${encodeURIComponent(userId)}`);
  if (r.ok) return r.corps.eligible !== false;
  return r.status === 403 ? false : undefined;
}

/** Les chiffres de nos annonces, 500 références par appel. Les noms de champs sont ceux de Leboncoin, casse comprise. */
export async function statistiquesLeboncoin(userId: string, references: string[]): Promise<{ ok: boolean; status: number; par: Map<string, MesuresLeboncoin> }> {
  const par = new Map<string, MesuresLeboncoin>();
  let status = 200;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  for (let i = 0; i < references.length; i += 500) {
    const r = await appeler<Record<string, Record<string, unknown>>>(
      "GET", `/api/stats/v1/ads/user_id/${encodeURIComponent(userId)}?partner_unique_references=${references.slice(i, i + 500).map(encodeURIComponent).join(",")}`,
    );
    if (!r.ok) { status = r.status; continue; }
    for (const [ref, m] of Object.entries(r.corps ?? {})) {
      if (!m || typeof m !== "object") continue;
      par.set(ref, { vues: n(m.views), telephones: n(m.Phones), appels: n(m.Calls), appelsManques: n(m.missedCalls), messages: n(m.Totalmessages), favoris: n(m.Totalfavorites) });
    }
  }
  return { ok: status === 200, status, par };
}

/* ---------------------------------------------------- Retours sur une annonce */

/**
 * Le retour de Leboncoin sur une annonce est-il authentique ? Leur format,
 * confirmé le 23/12 : `X-Auth-Hmac` = HMAC-SHA256(clé d'API, `X-Auth-Date`)
 * (`signatureRetourValide`). Restent lus, s'ils changeaient d'avis :
 *  - signature : `X-Hmac-Signature` = HMAC-SHA256(clé d'API + nom de partenaire, horodatage + corps),
 *    horodatage de moins de cinq minutes — aucun secret de plus à poser ;
 *  - jeton : `Authorization: Bearer <LBC_FEEDBACK_TOKEN>`.
 */
export function retourAuthentique(req: Request, corpsBrut: string): boolean {
  const egal = (a: string, b: string) => {
    const x = Buffer.from(a), y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  };
  /* Le format confirmé par Leboncoin le 23/12 : X-Auth-Hmac, X-Auth-Date,
     X-Auth-Identity, signé avec la clé d'API de l'environnement. */
  const authHmac = req.headers.get("x-auth-hmac");
  if (authHmac) {
    const ok = signatureRetourValide(req.headers.get("x-auth-date"), authHmac, env("LBC_API_KEY"), new Date(),
      (k, d) => createHmac("sha256", k).update(d).digest());
    if (!ok) console.warn("[leboncoin] retour refusé : signature X-Auth-Hmac invalide", { identite: req.headers.get("x-auth-identity") ?? undefined, date: req.headers.get("x-auth-date") ?? undefined });
    return ok;
  }
  const signature = req.headers.get("x-hmac-signature")?.trim().toLowerCase();
  const horodatage = req.headers.get("x-hmac-timestamp")?.trim();
  const cle = env("LBC_API_KEY"), partenaire = env("LBC_PARTNER_NAME");
  if (signature && horodatage && cle && partenaire) {
    if (Math.abs(Date.now() / 1000 - Number(horodatage)) > 300) return false;
    return egal(createHmac("sha256", cle + partenaire).update(horodatage + corpsBrut).digest("hex"), signature);
  }
  const jeton = env("LBC_FEEDBACK_TOKEN");
  const recu = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  return !!jeton && !!recu && egal(jeton, recu);
}

/* -------------------------------------------------------------- Biens vendus */

const VENDUS = "/api/import-ads-real-estate-api/v1/sold-properties";

let verifierVendu: ((corps: unknown) => Verification) | undefined;
/** Le bien vendu est-il conforme au schéma remis par Leboncoin ? */
export function verifierBienVendu(corps: unknown): Verification {
  verifierVendu ??= verificateur((schemasVendus as { components: { schemas: Record<string, Record<string, unknown>> } }).components.schemas, "SoldPropertyRequest");
  return verifierVendu(corps);
}

/** Déclare un bien vendu (201), ou remplace sa déclaration. Aucun écran ne l'appelle encore : voir docs/PORTAILS-LEBONCOIN.md. */
export async function declarerBienVendu(v: { corps: Record<string, unknown>; corpsMaj: Record<string, unknown>; reference: string }, existe: boolean): Promise<Resultat> {
  const userId = String(v.corps.user_id ?? "");
  return sansCorps(existe
    ? await appeler("PUT", `${VENDUS}/${encodeURIComponent(userId)}/${encodeURIComponent(v.reference)}`, v.corpsMaj)
    : await appeler("POST", VENDUS, v.corps));
}

export async function retirerBienVendu(userId: string, reference: string): Promise<Resultat> {
  return sansCorps(await appeler("DELETE", `${VENDUS}/${encodeURIComponent(userId)}/${encodeURIComponent(reference)}`));
}

/* ----------------------------------------------------------------- Contacts */

/** Le jeton convenu avec Leboncoin, en paramètre `accessToken` ou dans l'en-tête `x-api-key`. */
export function jetonContactsValide(req: Request): boolean {
  const attendu = process.env.LBC_LEADS_TOKEN?.trim();
  const recu = (new URL(req.url).searchParams.get("accessToken") ?? req.headers.get("x-api-key") ?? "").trim();
  if (!attendu || !recu) return false;
  const a = Buffer.from(attendu);
  const b = Buffer.from(recu);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Une référence stable pour un contact reçu : le même événement renvoyé ne crée rien de plus. */
export function referenceContact(portail: string, cles: unknown[]): string {
  return createHash("sha256").update([portail, ...cles.map((c) => String(c ?? ""))].join("|")).digest("hex").slice(0, 32);
}

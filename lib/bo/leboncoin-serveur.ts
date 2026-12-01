// Leboncoin — côté serveur : réglages, contrat, contacts reçus, vérification.
//
// CE QUI N'EST PAS ÉCRIT, ET POURQUOI. L'envoi d'une annonce demande un jeton
// (« Bearer JWT Cognito ») dont la page de documentation (« Authentication
// Flow ») n'a pas encore pu être lue : ni l'adresse où le demander, ni ce
// qu'on y envoie. Rien n'est donc deviné ici : `jetonLeboncoin` dit ce qui
// manque, et les appels documentés (créer, remplacer, supprimer une annonce ;
// déclarer, remplacer, retirer un bien vendu) sont prêts à s'en servir. Même
// chose pour le webhook des statuts et les routes de suivi des diffusions.
// Voir docs/PORTAILS-LEBONCOIN.md.
import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { lireReglages } from "@/lib/bo/reglages";
import { decouperSiege, type ReglagesLeboncoin } from "./leboncoin";
import { verificateur, type Verification } from "./seloger-schema";
import schemas from "./leboncoin-annonces.schemas.json";
import schemasVendus from "./leboncoin-vendus.schemas.json";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const API = (process.env.LBC_API_URL ?? "https://api-import.bon-coin.net").trim().replace(/\/$/, "");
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

/** `X-Auth-Hmac` = HMAC-SHA256(clé secrète, `X-Auth-Date`), en hexadécimal. Comparaison en temps constant. */
export function signatureContratValide(date: string | null, hmac: string | null): boolean {
  const secret = process.env.LBC_WEBHOOK_SECRET?.trim();
  if (!secret || !date || !hmac) return false;
  const attendu = Buffer.from(createHmac("sha256", secret).update(date).digest("hex"));
  const recu = Buffer.from(hmac.trim().toLowerCase());
  return attendu.length === recu.length && timingSafeEqual(attendu, recu);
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
  /** Les identifiants sont-ils posés ? (Ils ne suffisent pas encore à envoyer : voir `jetonLeboncoin`.) */
  identifiants: boolean;
  manque: string[];
  /** Ce qui empêche d'envoyer aujourd'hui, en clair. */
  blocage?: string;
  contrat: ContratLeboncoin | null;
  reglages: ReglagesLeboncoin;
};

export async function configLeboncoin(): Promise<ConfigLeboncoin> {
  /* Ce que Leboncoin remet : le nom de partenaire et sa clé d'API, puis les
     trois valeurs qui servent à obtenir le jeton d'accès (page « Authentification »). */
  const requis = ["LBC_PARTNER_NAME", "LBC_API_KEY", "LBC_CLIENT_ID", "LBC_CLIENT_SECRET", "LBC_REFRESH_TOKEN"];
  const manque = requis.filter((n) => !process.env[n]?.trim());
  const [contrat, reglages] = await Promise.all([lireContrat(), lireReglages()]);
  const siege = decouperSiege(reglages.agence.siege);
  /* Le compte : celui que Leboncoin nous a notifié, sinon celui posé à la main. */
  const userId = (contrat?.actif ? contrat.userId : undefined) ?? (process.env.LBC_USER_ID?.trim() || undefined);
  return {
    identifiants: manque.length === 0,
    manque,
    blocage: manque.length
      ? `Identifiants absents (${manque.join(", ")}).`
      : "Identifiants en place. Il manque la procédure de leur page « Authentification » (l'adresse où demander le jeton) : l'envoi n'est pas encore écrit.",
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
      lieu: process.env.LBC_LIEU?.trim().toLowerCase() === "quartier" ? "quartier" : "ville",
    },
  };
}

let verifier: ((corps: unknown) => Verification) | undefined;
/** L'annonce est-elle conforme au schéma remis par Leboncoin ? Sans réseau, sans identifiants. */
export function verifierAnnonceLeboncoin(corps: unknown): Verification {
  verifier ??= verificateur((schemas as { components: { schemas: Record<string, Record<string, unknown>> } }).components.schemas, "root");
  return verifier(corps);
}

/* -------------------------------------------------------------------- Envoi */

/** Le jeton d'accès. Pas encore écrit : la page qui le décrit n'a pas été lue. */
async function jetonLeboncoin(): Promise<string | null> {
  return null;
}

type Resultat = { ok: true } | { ok: false; status: number; message: string };

async function appeler(methode: "POST" | "PUT" | "DELETE", chemin: string, corps?: unknown): Promise<Resultat> {
  const jeton = await jetonLeboncoin();
  if (!jeton) return { ok: false, status: 0, message: (await configLeboncoin()).blocage ?? "Leboncoin n'est pas branché." };
  try {
    const res = await fetch(`${API}${chemin}`, {
      method: methode,
      headers: { Authorization: `Bearer ${jeton}`, Accept: "application/json", ...(corps !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: corps !== undefined ? JSON.stringify(corps) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (res.ok) return { ok: true };
    /* Deux formats de refus : { result: { code, message } } pour les annonces, { error } pour les biens vendus. */
    const texte = await res.text();
    let message = texte.slice(0, 300);
    try {
      const p = JSON.parse(texte) as { result?: { message?: string }; error?: string };
      message = p.result?.message ?? p.error ?? message;
    } catch { /* réponse qui n'est pas du JSON : on garde le texte */ }
    console.error("[leboncoin] refus", { methode, chemin, status: res.status, message });
    return { ok: false, status: res.status, message: message || `Refus ${res.status}` };
  } catch (e) {
    return { ok: false, status: 0, message: `Leboncoin ne répond pas : ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Crée l'annonce, ou la remplace si elle existe déjà. Un « 200 » veut dire « acceptée », pas « en ligne ». */
export async function envoyerAnnonceLeboncoin(corps: Record<string, unknown>, existe: boolean): Promise<Resultat> {
  const ref = encodeURIComponent(String(corps.partner_unique_reference ?? ""));
  return existe ? appeler("PUT", `/api/ad/real_estate/${ref}`, corps) : appeler("POST", "/api/ad/real_estate", corps);
}

export async function supprimerAnnonceLeboncoin(userId: string, reference: string): Promise<Resultat> {
  return appeler("DELETE", `/api/ad/real_estate/user_id/${encodeURIComponent(userId)}/${encodeURIComponent(reference)}`);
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
  return existe
    ? appeler("PUT", `${VENDUS}/${encodeURIComponent(userId)}/${encodeURIComponent(v.reference)}`, v.corpsMaj)
    : appeler("POST", VENDUS, v.corps);
}

export async function retirerBienVendu(userId: string, reference: string): Promise<Resultat> {
  return appeler("DELETE", `${VENDUS}/${encodeURIComponent(userId)}/${encodeURIComponent(reference)}`);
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

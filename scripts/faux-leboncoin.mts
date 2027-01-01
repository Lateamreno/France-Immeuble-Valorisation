/* eslint-disable @typescript-eslint/no-explicit-any -- script d'essai : il manipule du JSON libre */
/**
 * Un faux Leboncoin, pour éprouver le transport sans identifiants.
 *
 *   node --import ./scripts/brancher-resolveur.mjs scripts/faux-leboncoin.mts [port]
 *
 * puis lancer le BO avec :
 *   LBC_AUTH_URL=http://localhost:4020/oauth2/token LBC_API_URL=http://localhost:4020
 *   LBC_PARTNER_NAME=essai LBC_API_KEY=cle-essai LBC_USER_ID=<uuid>
 *
 * Il fait ce que leur documentation décrit : le jeton d'une heure contre un
 * jeton de renouvellement, le renouvellement des identifiants signé par la clé
 * d'API, la validation de l'annonce contre LEUR schéma, les réponses
 * { result: { code, message } }, le statut, les statistiques, le suivi.
 * FAUX_REFRESH_EXPIRE=1 fait refuser le premier jeton de renouvellement.
 * FAUX_TRAITEMENT=n fait refuser les n premiers retraits (« Action on progressing ad refused »).
 * GET /_compteurs dit combien de fois chaque chose a été demandée.
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { verificateur } from "../lib/bo/seloger-schema.ts";

const port = Number(process.argv[2] ?? 4020);
const schemas = JSON.parse(readFileSync(new URL("../lib/bo/leboncoin-annonces.schemas.json", import.meta.url), "utf8")).components.schemas;
const verifier = verificateur(schemas, "root");
const CLE = process.env.FAUX_CLE ?? "cle-essai", PARTENAIRE = process.env.FAUX_PARTENAIRE ?? "essai";
const JETON = "jeton-lbc-essai";
let refresh = process.env.FAUX_REFRESH_EXPIRE ? "refresh-2" : "refresh-1";
const annonces = new Map<string, any>();
/* FAUX_ANNONCE : une référence déjà en ligne, pour essayer la relève sans rien envoyer. */
if (process.env.FAUX_ANNONCE) annonces.set(process.env.FAUX_ANNONCE, { ad: { title: "Annonce d'essai" } });
const compteurs = { jetons: 0, renouvellements: 0, appels: 0, refus: 0 };
let traitement = Number(process.env.FAUX_TRAITEMENT ?? 0);

const lire = (req: any) => new Promise<string>((ok) => { let s = ""; req.on("data", (c: Buffer) => (s += c)); req.on("end", () => ok(s)); });
const rendre = (res: any, status: number, corps?: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(corps === undefined ? "" : JSON.stringify(corps)); };
const public_ = (res: any, code: number, message: string) => { if (code >= 400) compteurs.refus++; rendre(res, code, { result: { code, message } }); };

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  const chemin = url.pathname;
  const corps = await lire(req);
  if (chemin === "/_compteurs") return rendre(res, 200, { ...compteurs, annonces: annonces.size });

  if (chemin === "/oauth2/token" && req.method === "POST") {
    const f = new URLSearchParams(corps);
    if (req.headers["content-type"] !== "application/x-www-form-urlencoded") return rendre(res, 400, { error: "invalid_request" });
    if (f.get("grant_type") !== "refresh_token" || f.get("client_id") !== "client-essai" || f.get("client_secret") !== "secret-essai") return rendre(res, 400, { error: "invalid_client" });
    if (f.get("refresh_token") !== refresh) return rendre(res, 400, { error: "invalid_grant" });
    compteurs.jetons++;
    return rendre(res, 200, { id_token: "x", access_token: JETON, expires_in: 3600, token_type: "Bearer" });
  }
  if (chemin === "/api/refresh-token" && req.method === "POST") {
    const date = String(req.headers["http_auth_date"] ?? "");
    const attendu = createHmac("sha256", CLE).update(date).digest("hex");
    if (req.headers["http_auth_identity"] !== PARTENAIRE || req.headers["http_auth_hmac"] !== attendu || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(date)) return public_(res, 401, "HMAC authentication failed");
    compteurs.renouvellements++;
    refresh = `refresh-${Date.now()}`;
    return rendre(res, 200, { ClientCredentials: { ClientID: "client-essai", ClientSecret: "secret-essai" }, RefreshToken: refresh, ExpireIn: 31536000 });
  }

  compteurs.appels++;
  if (req.headers.authorization !== `Bearer ${JETON}`) return public_(res, 401, "Unauthorized");

  if (chemin === "/api/ad/real_estate" && req.method === "POST") {
    const b = JSON.parse(corps);
    const v = verifier(b);
    if (!v.conforme) return public_(res, 400, `Bad value [${v.erreurs.slice(0, 3).join(" ; ")}]`);
    if (annonces.has(b.partner_unique_reference)) return public_(res, 400, "partner_unique_reference already exists");
    annonces.set(b.partner_unique_reference, b);
    return public_(res, 200, "The ad creation request has been accepted");
  }
  const maj = chemin.match(/^\/api\/ad\/real_estate\/([^/]+)$/);
  if (maj && req.method === "PUT") {
    const b = JSON.parse(corps);
    const v = verifier(b);
    if (!v.conforme) return public_(res, 400, `Bad value [${v.erreurs.slice(0, 3).join(" ; ")}]`);
    if (!annonces.has(decodeURIComponent(maj[1]))) return public_(res, 400, "unknown partner_unique_reference");
    annonces.set(decodeURIComponent(maj[1]), b);
    return public_(res, 200, "The ad update request has been accepted");
  }
  const sup = chemin.match(/^\/api\/ad\/real_estate\/user_id\/([^/]+)\/([^/]+)$/);
  /* FAUX_TRAITEMENT=n : les n premiers retraits sont refusés comme chez eux tant que l'annonce est en traitement (vu le 01/12). */
  if (sup && req.method === "DELETE" && traitement > 0) { traitement--; return public_(res, 400, "Action on progressing ad refused"); }
  if (sup && req.method === "DELETE") { annonces.delete(decodeURIComponent(sup[2])); return public_(res, 200, "The ad delete request has been accepted"); }

  const statut = chemin.match(/^\/api\/v2\/ads\/status\/([^/]+)$/);
  if (statut) {
    const ref = decodeURIComponent(statut[1]);
    return annonces.has(ref) ? rendre(res, 200, { status: "online", url: `https://www.leboncoin.fr/ad/ventes_immobilieres/${Math.abs(ref.length * 7919)}` }) : rendre(res, 400, { message: "ad not found" });
  }
  if (/^\/api\/v2\/ads\/online\/user\//.test(chemin)) return rendre(res, 200, { ads_online: [...annonces.keys()] });
  if (chemin === "/api/contract/partner-active-user-ids") return rendre(res, 200, [process.env.FAUX_COMPTE ?? "00000000-0000-4000-8000-000000000000"]);
  if (/^\/api\/stats\/v1\/eligible\/user_id\//.test(chemin)) return rendre(res, 200, { eligible: true });
  if (/^\/api\/stats\/v1\/ads\/user_id\//.test(chemin)) {
    const refs = (url.searchParams.get("partner_unique_references") ?? "").split(",").filter(Boolean);
    if (!refs.length || refs.length > 500) return rendre(res, 400, { message: "partner_unique_references is required (max 500)" });
    return rendre(res, 200, Object.fromEntries(refs.filter((r) => annonces.has(r)).map((r) => [r, { views: 412, Phones: 18, Calls: 6, missedCalls: 2, Attendedcallspercentage: 67, Totalmessages: 9, Totalfavorites: 23 }])));
  }
  if (/^\/api\/monitoring\/v1\/ads\/user_id\//.test(chemin)) {
    return rendre(res, 200, [...annonces.entries()].map(([ref, a]) => ({ diffusion_date: new Date().toISOString(), partner_unique_reference: ref, client_reference: a.ad.client_reference ?? "", ad_title: a.ad.title, error_message: "" })));
  }
  public_(res, 404, "Not found");
}).listen(port, () => console.log(`faux Leboncoin sur http://localhost:${port}`));

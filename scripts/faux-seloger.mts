/* eslint-disable @typescript-eslint/no-explicit-any -- script d'essai : il manipule du JSON libre */
/**
 * Un faux SeLoger, pour éprouver le transport sans identifiants.
 *
 *   node --import ./scripts/brancher-resolveur.mjs scripts/faux-seloger.mts [port]
 *
 * puis lancer le BO avec :
 *   SELOGER_AUTH_URL=http://localhost:4010/oauth/token SELOGER_API_URL=http://localhost:4010
 *   SELOGER_CLIENT_ID=essai SELOGER_CLIENT_SECRET=essai SELOGER_INTERMEDIARY_ID=essai
 *
 * Il fait ce que la documentation de SeLoger décrit : un jeton de 24 h, le
 * refus d'un appel sans jeton ou sans User-Agent, la validation du corps
 * contre LEUR schéma (400 au format RFC 7807), le 202 asynchrone, le refus
 * d'un doublon, les statuts et les statistiques. Il compte les demandes de
 * jeton : SeLoger exige qu'on le réutilise (GET /_compteurs).
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { verificateur } from "../lib/bo/seloger-schema.ts";

const port = Number(process.argv[2] ?? 4010);
const schemas = JSON.parse(readFileSync(new URL("../lib/bo/seloger-caas-v4.schemas.json", import.meta.url), "utf8")).components.schemas;
const verifier = verificateur(schemas);
const verifierInit = verificateur(schemas, "WebhookInit");

const JETON = "jeton-d-essai";
const annonces = new Map<string, { corps: any; statut: string }>();
const compteurs: Record<string, number> = { jetons: 0, appels: 0, refus: 0, inits: 0 };
const abonnements: { subscriptionId: string; url: string; status: string; createdAt: string; updatedAt: string }[] = [];
/* Trois contacts fictifs. Le bien visé se donne par FAUX_BIEN (l'identifiant d'une fiche d'essai). */
const BIEN = `FI:${process.env.FAUX_BIEN ?? "fiche-inconnue-000"}`;
const META = { ingestionDate: Math.floor(Date.now() / 1000) - 3600, portal: "SLG-FRA", TTL: Math.floor(Date.now() / 1000) + 3 * 365 * 86400 };
const CONTACTS: any[] = [
  { metadata: { ...META, leadId: "essai-message-1", leadCategory: "CLASSIFIED" }, contactRequest: { firstName: "Essai", lastName: "Portail", email: "essai.portail@exemple.invalid", phoneNumbers: [{ type: "MOBILE", number: "0600000001", verified: true }], message: "Bonjour, le bien est-il toujours disponible ?" }, property: { classifiedId: "12ABCDEFGHIJ", offererEstateId: BIEN } },
  { metadata: { ...META, leadId: "essai-appel-1", leadCategory: "CALL_TRACKING" }, callDetails: { seekerPhoneNumber: "0600000002", isVoiceMail: true, duration: 0, status: "MISSED" }, property: { offererEstateId: BIEN } },
  { metadata: { ...META, leadId: "essai-masque-1", leadCategory: "CALL_TRACKING" }, callDetails: { isVoiceMail: false, duration: 20, status: "ANSWERED" }, property: { offererEstateId: BIEN } },
];

const lire = (req: any) => new Promise<string>((ok) => { let s = ""; req.on("data", (c: Buffer) => (s += c)); req.on("end", () => ok(s)); });
const rendre = (res: any, status: number, corps: unknown, type = "application/json") => {
  res.writeHead(status, { "Content-Type": type, traceparent: `00-${randomUUID().replace(/-/g, "")}-0000000000000001-01` });
  res.end(corps === undefined ? "" : JSON.stringify(corps));
};
const probleme = (res: any, status: number, title: string, errors: { name: string; reason: string }[] = []) => {
  compteurs.refus++;
  rendre(res, status, { type: "about:blank", title, status, errors, errorSource: "body" }, "application/json+problem");
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  const chemin = url.pathname;
  const corps = await lire(req);
  if (chemin === "/_compteurs") return rendre(res, 200, { ...compteurs, annonces: annonces.size });

  if (chemin === "/oauth/token" && req.method === "POST") {
    const b = JSON.parse(corps || "{}");
    for (const k of ["client_id", "client_secret", "grant_type", "audience", "intermediary_id"]) if (!b[k]) return probleme(res, 400, `missing ${k}`);
    if (b.grant_type !== "client_credentials") return probleme(res, 400, "unsupported grant_type");
    if (!/\/sandbox\//.test(b.audience)) return probleme(res, 403, "ce faux serveur ne sert que le bac à sable");
    compteurs.jetons++;
    return rendre(res, 200, { access_token: JETON, expires_in: 86400, token_type: "Bearer" });
  }

  compteurs.appels++;
  if (!req.headers["user-agent"] || !/^\S+\/\S+ \S+\/\S+ \S+\/\S+$/.test(String(req.headers["user-agent"]))) return probleme(res, 403, "blocked by the firewall: User-Agent");
  if (req.headers.authorization !== `Bearer ${JETON}`) return probleme(res, 401, "Unauthorized");

  const caas = chemin.match(/^\/sandbox\/caas\/v4(\/.*)$/)?.[1];
  if (caas === "/classifieds" && req.method === "POST") {
    const b = JSON.parse(corps);
    const v = verifier(b);
    if (!v.conforme) return probleme(res, 400, "Bad Request", v.erreurs.map((e) => ({ name: e.split(" : ")[0], reason: e.split(" : ")[1] ?? e })));
    const cle = b.data.metaData.source.offererEstateId;
    if ([...annonces.values()].some((a) => a.corps.data.metaData.source.offererEstateId === cle)) return probleme(res, 400, "Duplicated classified");
    const id = randomUUID();
    annonces.set(id, { corps: b, statut: "CREATED" });
    return rendre(res, 202, { classifiedId: id, links: [{ statuses: `/classifieds/${id}/statuses` }] });
  }
  if (caas === "/classifieds" && req.method === "GET") {
    const cle = url.searchParams.get("offererEstateId");
    const items = [...annonces.entries()].filter(([, a]) => !cle || a.corps.data.metaData.source.offererEstateId === cle).map(([classifiedId, a]) => ({ classifiedId, ...a.corps }));
    return rendre(res, 200, { items });
  }
  const un = caas?.match(/^\/classifieds\/([0-9a-f-]+)(\/statuses)?$/);
  if (un) {
    const a = annonces.get(un[1]);
    if (!a) return probleme(res, 404, "Not Found");
    if (un[2]) return rendre(res, 200, { items: [{ classifiedId: un[1], portals: a.corps.portals, status: a.statut, message: "", statusDate: new Date().toISOString(), mediaStatuses: a.corps.media.map((m: any) => ({ url: m.url, status: "CREATED" })) }] });
    if (req.method === "PUT") {
      const b = JSON.parse(corps);
      const v = verifier(b);
      if (!v.conforme) return probleme(res, 400, "Bad Request", v.erreurs.map((e) => ({ name: e.split(" : ")[0], reason: e.split(" : ")[1] ?? e })));
      annonces.set(un[1], { corps: b, statut: "UPDATED" });
      return rendre(res, 202, { classifiedId: un[1] });
    }
    if (req.method === "DELETE") { annonces.delete(un[1]); return rendre(res, 202, { classifiedId: un[1] }); }
    if (req.method === "GET") return rendre(res, 200, { classifiedId: un[1], ...a.corps });
  }
  if (caas === "/webhooks" && req.method === "PUT") return rendre(res, 200, {});
  /* L'init que SeLoger demande après l'abonnement (schéma WebhookInit). */
  if (caas === "/webhooks/init" && req.method === "POST") {
    const v = verifierInit(JSON.parse(corps || "{}"));
    compteurs.inits += 1;
    return v.conforme ? rendre(res, 200, {}) : probleme(res, 400, "Bad Request", v.erreurs.map((e) => ({ name: e, reason: e })));
  }

  if (chemin === "/sandbox/supply-statistics/v1/statistics/offererEstateIds" && req.method === "POST") {
    const b = JSON.parse(corps);
    if (!Array.isArray(b.offererEstateIds) || b.offererEstateIds.length > 50 || !b.startDate || !b.endDate) return probleme(res, 400, "Bad Request");
    return rendre(res, 200, { items: b.offererEstateIds.map((offererEstateId: string) => ({ offererEstateId, classifiedId: "12ABCDEFGHIJ", listingDetailPageUrl: null, buckets: [{ cardView: 1840, detailView: 212, emailContacts: 5, callContacts: 4, totalContacts: 9 }] })) });
  }
  const leads = chemin.match(/^\/sandbox\/seeker-leads\/v1(\/.*)$/)?.[1];
  if (leads === "/leads" && req.method === "GET") {
    const min = Number(url.searchParams.get("minDate")), max = Number(url.searchParams.get("maxDate"));
    if (!min || !max || max - min > 7 * 86400) return probleme(res, 400, "minDate and maxDate are required, 7 days at most");
    return rendre(res, 200, { metadata: { count: CONTACTS.length }, items: CONTACTS });
  }
  const unLead = leads?.match(/^\/leads\/([\w-]+)$/);
  if (unLead && req.method === "GET") {
    const c = CONTACTS.find((x) => x.metadata.leadId === unLead[1]);
    return c ? rendre(res, 200, c) : probleme(res, 404, "Not Found");
  }
  if (leads === "/webhook/subscriptions" && req.method === "GET") return rendre(res, 200, { metadata: { count: abonnements.length }, items: abonnements });
  if (leads === "/webhook/subscriptions" && req.method === "POST") {
    const b = JSON.parse(corps);
    if (!b.url || !b.apiKey) return probleme(res, 400, "url and apiKey are required");
    const a = { subscriptionId: randomUUID(), url: b.url, status: b.status ?? "ACTIVE", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    abonnements.push(a);
    return rendre(res, 201, a);
  }
  if (leads?.startsWith("/webhook/subscriptions/") && req.method === "PUT") return rendre(res, 200, abonnements[0] ?? {});

  probleme(res, 404, "Not Found");
}).listen(port, () => console.log(`faux SeLoger sur http://localhost:${port}`));

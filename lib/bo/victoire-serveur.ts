// Victoire Vauclair — confier une fiche, la rendre, et le passage du cron
// (règles pures : lib/bo/victoire.ts). Module serveur seulement.
//
// Le passage tourne avec le cron de chaque minute (/api/relances/tourner),
// une fois toutes les cinq minutes :
//   1. pour chaque fiche confiée, un signe de vie depuis le départ (e-mail du
//      propriétaire reçu dans n'importe quelle boîte, réponse rattachée, SMS,
//      réponse d'un acquéreur sur le bien, dossier qui a avancé) → la fiche
//      revient à l'agent, alerte par e-mail ;
//   2. sinon, un jour ouvré entre 9 h 30 et 18 h, la relance due part de la
//      boîte de Victoire.
// Rien ne tourne tant que l'interrupteur « Victoire » est éteint (Réglages ›
// Envois › Relances automatiques), et rien ne part sans sa boîte branchée.
import "server-only";
import { dateParis } from "./creneau-legal";
import { heureDePassage } from "./relances-auto";
import {
  DELAIS_VICTOIRE, VICTOIRE, departVictoire, messageVictoire, relanceVictoireDue, signeDeVie, type Victoire,
} from "./victoire";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = () => ({ apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY}` });
const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

async function lignes<T>(chemin: string): Promise<T[]> {
  if (!SB_KEY) return [];
  const r = await fetch(`${SB_URL}/rest/v1/${chemin}`, { headers: H(), cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json().catch(() => [])) as T[]) : [];
}
async function doc(table: string, id: string): Promise<Record<string, unknown> | null> {
  const [l] = await lignes<{ data: Record<string, unknown> }>(`${table}?select=data&id=eq.${encodeURIComponent(id)}&limit=1`);
  return l?.data ?? null;
}
async function patcher(id: string, p: Record<string, unknown>) {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente");
  const r = await fetch(`${SB_URL}/rest/v1/rpc/bo_patch_doc`, {
    method: "POST", headers: { ...H(), "Content-Type": "application/json" },
    body: JSON.stringify({ p_table: "bo_immeuble", p_id: id, p_patch: { ...p, "Modified Date": new Date().toISOString() } }),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Écriture de la fiche : ${r.status} ${(await r.text()).slice(0, 200)}`);
  const { invaliderTable } = await import("./cache-tables");
  invaliderTable("bo_immeuble");
}

/** La date d'envoi de la dernière estimation envoyée du bien. */
async function estimationEnvoyeeLe(immeubleId: string): Promise<string | undefined> {
  const rows = await lignes<{ data: Record<string, unknown> }>(`bo_estimation?select=data&data->>IMMEUBLE=eq.${encodeURIComponent(immeubleId)}&limit=50`);
  return rows
    .map((r) => r.data)
    .filter((e) => e.sent === true || /^3/.test(String(e.Statut ?? "")) || S(e.sent_at))
    .map((e) => S(e.sent_at) ?? S(e.date_envoi) ?? S(e["Modified Date"]) ?? "")
    .filter(Boolean)
    .sort()
    .pop();
}

/** Confier la fiche à Victoire. Rend la raison d'un refus. */
export async function confier(immeubleId: string, par?: string): Promise<{ ok: boolean; message: string }> {
  const im = await doc("bo_immeuble", immeubleId);
  if (!im) return { ok: false, message: "Fiche introuvable." };
  const proprio = S(im.PROPRIETAIRE) ? await doc("bo_contact", String(im.PROPRIETAIRE)) : null;
  if (!proprio) return { ok: false, message: "La fiche n'a pas de propriétaire : Victoire n'a personne à relancer." };
  if (!S(proprio.email)?.includes("@")) return { ok: false, message: "Le propriétaire n'a pas d'adresse e-mail : Victoire ne peut pas le relancer." };
  if (im.archived === true) return { ok: false, message: "La fiche est archivée." };
  const st = parseInt(String(im.Statut ?? ""), 10);
  if (Number.isFinite(st) && st >= 4) {
    return { ok: false, message: `Victoire relance les propriétaires à l'estimation ; ce dossier est déjà au statut « ${String(im.Statut)} ».` };
  }
  const maintenant = new Date().toISOString();
  const estimationLe = await estimationEnvoyeeLe(immeubleId);
  const v: Victoire = {
    etat: "en_cours", depuis: maintenant, par, agent: S(im.AGENT),
    depart: departVictoire(estimationLe, maintenant), estimationLe, relances: [],
  };
  await patcher(immeubleId, { victoire: v });
  console.log(`[victoire] fiche ${immeubleId} confiée par ${par ?? "?"}`);
  return { ok: true, message: "Fiche confiée à Victoire Vauclair : elle relancera le propriétaire à J+2, J+7 et J+15, et vous la rendra dès qu'il répond." };
}

/** L'agent reprend la main (ou a vu l'alerte). */
export async function reprendre(immeubleId: string, par?: string, motif = "reprise par l'agent"): Promise<void> {
  const im = await doc("bo_immeuble", immeubleId);
  const v = im?.victoire as Victoire | undefined;
  if (!v) return;
  await patcher(immeubleId, {
    victoire: v.etat === "en_cours"
      ? { ...v, etat: "rendue", rendueLe: new Date().toISOString(), motif: `${motif}${par ? ` (${par})` : ""}`, vu: true }
      : { ...v, vu: true },
  });
}

/* --------------------------------------------------- Le passage */

type Fiche = { id: string; data: Record<string, unknown> };

/** Les signes de vie autour d'une fiche, depuis `depuis`. */
async function signes(f: Fiche, proprio: Record<string, unknown> | null, depuis: string): Promise<{ le: string; quoi: string }[]> {
  const out: { le: string; quoi: string }[] = [];
  const nom = proprio ? [S(proprio["prénom"]), S(proprio.nom)].filter(Boolean).join(" ") || "le propriétaire" : "le propriétaire";
  const b = encodeURIComponent(depuis);
  const { reponsesDes } = await import("./relances-auto-serveur");
  if (proprio) {
    const rep = (await reponsesDes([{ contactId: String(proprio._id ?? f.data.PROPRIETAIRE), email: S(proprio.email) }], depuis))
      .get(String(proprio._id ?? f.data.PROPRIETAIRE)) ?? [];
    for (const r of rep) out.push({ le: r.le, quoi: `${nom} a répondu (${r.canal})` });
    const tel = S(proprio.portable)?.replace(/\D/g, "").replace(/^33/, "0");
    const sms = await lignes<{ recu_le: string }>(
      `fi_sms_entrant?select=recu_le&recu_le=gte.${b}&or=(contact_id.eq.${encodeURIComponent(String(proprio._id ?? ""))}${tel ? `,numero.like.*${tel.slice(-9)}` : ""})&limit=5`,
    );
    for (const s of sms) out.push({ le: s.recu_le, quoi: `${nom} a répondu par SMS` });
  }
  /* Un acquéreur qui répond sur le bien, ou tout retour rattaché au bien. */
  const surBien = await lignes<{ recu_le: string; canal: string }>(`fi_reponse?select=recu_le,canal&immeuble_id=eq.${encodeURIComponent(f.id)}&recu_le=gte.${b}&limit=5`);
  for (const r of surBien) out.push({ le: r.recu_le, quoi: `un acquéreur a répondu sur le bien (${r.canal || "réponse"})` });
  const mails = await lignes<{ recu_le: string; de: string }>(`fi_mail_entrant?select=recu_le,de&immeuble_id=eq.${encodeURIComponent(f.id)}&recu_le=gte.${b}&limit=5`);
  for (const m of mails) out.push({ le: m.recu_le, quoi: `un e-mail est arrivé sur le dossier (${m.de})` });
  /* Le dossier a avancé : mandat, mise en vente, archivage. */
  const st = parseInt(String(f.data.Statut ?? ""), 10);
  if (f.data.archived === true) out.push({ le: new Date().toISOString(), quoi: "la fiche a été archivée" });
  else if (Number.isFinite(st) && st >= 4) out.push({ le: new Date().toISOString(), quoi: `le dossier est passé au statut « ${String(f.data.Statut)} »` });
  return out;
}

async function contexte(f: Fiche, proprio: Record<string, unknown> | null, v: Victoire) {
  const { getAgents } = await import("@/lib/bubble/server");
  const agentId = S(f.data.AGENT) ?? v.agent;
  const agentFiche = agentId ? await doc("bo_agentfi", agentId) : null;
  const a = agentId ? (await getAgents().catch(() => [])).find((x) => x.id === agentId) : undefined;
  return {
    agentId,
    agentEmail: S(agentFiche?.email),
    ctx: {
      civilite: S(proprio?.["Civilité"]) ?? S(proprio?.["civilité"]),
      nom: S(proprio?.nom),
      ville: S(f.data.adresse_ville),
      agentPrenom: S(agentFiche?.["prénom"]),
      agentNom: S(agentFiche?.nom),
      agentTel: a?.tel,
      estimationLe: v.estimationLe,
    },
  };
}

/** L'alerte à l'agent : de la boîte de Victoire, sinon de la sienne. */
async function alerter(f: Fiche, agentId: string | undefined, agentEmail: string | undefined, quoi: string, proprio?: Record<string, unknown> | null, depuis?: string) {
  if (!agentEmail) return;
  /* Le message du propriétaire, recopié : il est arrivé dans la boîte de
     Victoire, que l'agent n'ouvre pas. */
  const email = S(proprio?.email)?.toLowerCase();
  const [recu] = email && depuis
    ? await lignes<{ objet: string | null; corps: string | null; recu_le: string }>(
      `fi_mail_entrant?select=objet,corps,recu_le&de=eq.${encodeURIComponent(email)}&recu_le=gte.${encodeURIComponent(depuis)}&order=recu_le.desc&limit=1`)
    : [];
  const citation = recu?.corps
    ? ["", `Son message${recu.objet ? ` (« ${recu.objet} »)` : ""} :`, "", ...recu.corps.trim().slice(0, 2000).split("\n").map((l) => `> ${l}`)]
    : [];
  const { envoyerPourAgent } = await import("./mail");
  const { adresseBo } = await import("./adresse");
  const base = await adresseBo().catch(() => "https://france-immeuble-valorisation.vercel.app");
  const ville = S(f.data.adresse_ville) ?? "le dossier";
  const m = {
    to: agentEmail,
    subject: `Victoire vous rend le dossier de ${ville}`,
    text: [
      "Bonjour,",
      "",
      `Bonne nouvelle sur le dossier de ${ville} : ${quoi}.`,
      "Je vous le rends et j'arrête mes relances. À vous de jouer !",
      ...citation,
      "",
      `${base}/bien/${f.id}`,
      "",
      "Victoire",
    ].join("\n"),
    copieEnvoyes: false,
  };
  await envoyerPourAgent(VICTOIRE.id, m).catch(() => (agentId ? envoyerPourAgent(agentId, m) : null)).catch(() => null);
}

export type BilanVictoire = { fiches: number; rendues: number; envoyees: number; terminees: number; erreurs: string[] } | { rien: string };

export async function passageVictoire(maintenant = new Date()): Promise<BilanVictoire> {
  if (maintenant.getUTCMinutes() % 5 !== 0) return { rien: "hors des cinq minutes" };
  const { lireReglageAuto } = await import("./relances-auto-serveur");
  if (!(await lireReglageAuto()).victoire) return { rien: "Victoire éteinte" };
  const fiches = await lignes<Fiche>(`bo_immeuble?select=id,data&data->victoire->>etat=eq.en_cours&limit=500`);
  const bilan = { fiches: fiches.length, rendues: 0, envoyees: 0, terminees: 0, erreurs: [] as string[] };
  const ouvert = heureDePassage(maintenant) === null;
  for (const f of fiches) {
    const v = f.data.victoire as Victoire;
    try {
      const proprio = S(f.data.PROPRIETAIRE) ? await doc("bo_contact", String(f.data.PROPRIETAIRE)) : null;
      const s = signeDeVie(v.depart, await signes(f, proprio, v.depart));
      const { agentId, agentEmail, ctx } = await contexte(f, proprio, v);
      if (s) {
        await patcher(f.id, { victoire: { ...v, etat: "rendue", rendueLe: maintenant.toISOString(), motif: s.quoi, vu: false } });
        await alerter(f, agentId, agentEmail, s.quoi, proprio, v.depart);
        console.log(`[victoire] fiche ${f.id} rendue : ${s.quoi}`);
        bilan.rendues++;
        continue;
      }
      /* Trois relances sans réponse, sept jours après la dernière : Victoire s'arrête, rien n'est classé. */
      const derniere = v.relances[v.relances.length - 1];
      if (v.relances.length >= DELAIS_VICTOIRE.length && derniere && maintenant.getTime() - Date.parse(derniere.le) > 7 * 86_400_000) {
        await patcher(f.id, { victoire: { ...v, etat: "terminee", rendueLe: maintenant.toISOString(), motif: "trois relances sans réponse", vu: false } });
        bilan.terminees++;
        continue;
      }
      if (!ouvert) continue;
      const n = relanceVictoireDue(v, maintenant, dateParis);
      if (!n || !proprio || !S(proprio.email)) continue;
      const { objet, corps } = messageVictoire(n, ctx);
      const { envoyerPourAgent } = await import("./mail");
      const { nouveauJeton, messageIdDuJeton } = await import("./rattachement");
      const jeton = nouveauJeton();
      await envoyerPourAgent(VICTOIRE.id, {
        to: S(proprio.email)!, subject: objet, text: corps,
        messageIdPour: (d) => messageIdDuJeton(jeton, d),
        boiteObligatoire: true,
      });
      await patcher(f.id, { victoire: { ...v, relances: [...v.relances, { le: maintenant.toISOString(), n, objet, a: S(proprio.email)! }] } });
      console.log(`[victoire] relance ${n} envoyée pour la fiche ${f.id}`);
      bilan.envoyees++;
    } catch (e) {
      bilan.erreurs.push(`${f.id} : ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return bilan;
}

/** Un exemple de chaque message, sur une vraie fiche, pour l'écran de Réglages. */
export async function exemplesVictoire(immeubleId?: string): Promise<{ n: number; objet: string; corps: string }[]> {
  const f = immeubleId
    ? (await lignes<Fiche>(`bo_immeuble?select=id,data&id=eq.${encodeURIComponent(immeubleId)}`))[0]
    : (await lignes<Fiche>(`bo_immeuble?select=id,data&data->>Statut=like.3*&data->>PROPRIETAIRE=not.is.null&order=id.desc&limit=1`))[0];
  if (!f) return [];
  const proprio = S(f.data.PROPRIETAIRE) ? await doc("bo_contact", String(f.data.PROPRIETAIRE)) : null;
  const v: Victoire = { etat: "en_cours", depuis: new Date().toISOString(), depart: new Date().toISOString(), estimationLe: await estimationEnvoyeeLe(f.id), relances: [] };
  const { ctx } = await contexte(f, proprio, v);
  return [1, 2, 3].map((n) => ({ n, ...messageVictoire(n, ctx) }));
}

// Les relances automatiques des dossiers envoyés — lectures, passage du jour
// et mise en file (les règles sont dans lib/bo/relances-auto.ts, testées).
//
// Chaque jour ouvré, à partir de 9 h 30 de Paris, le cron de chaque minute
// (/api/relances/tourner) fait UN passage : il calcule les relances dues,
// écarte quiconque a répondu, et inscrit une salve par agent dans la file
// des relances (lib/bo/relances-file.ts) — la même que la relance groupée,
// par le relais, sous le plafond du jour. Juste avant chaque envoi, la file
// revérifie les réponses (envoyerRelances, option `auto`).
//
// Rien ne tourne tant que MAV n'a pas allumé l'interrupteur (Réglages ›
// Envois), après avoir relu les textes.
//
// Module serveur seulement.
import "server-only";
import { dateParis } from "./creneau-legal";
import { mandatsParImmeuble, proposable } from "./a-proposer";
import {
  FENETRE_AUTO, aRepondu, etapeDue, heureDePassage, messageClasser, objetClasser, partager,
} from "./relances-auto";
import { lienManquant, messageRelance, objetRelance, type ClientRelance, type ImmeubleRelance } from "./relances";
import type { EnvoiMail } from "./relances-file";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = () => ({ apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY}` });
const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/* ------------------------------------------------------ L'interrupteur */

export type ReglageAuto = {
  active: boolean;
  /** Seuls les dossiers envoyés depuis cette date sont relancés d'office. */
  depuis?: string;
  par?: string;
  le?: string;
  /** Victoire Vauclair, les relances aux vendeurs des fiches qu'on lui confie (MAV, 04/12). */
  victoire?: boolean;
  victoirePar?: string;
  victoireLe?: string;
};

export async function lireReglageAuto(): Promise<ReglageAuto> {
  if (!SB_KEY) return { active: false };
  const r = await fetch(`${SB_URL}/rest/v1/fi_reglages?cle=eq.relances_auto&select=valeurs&limit=1`, { headers: H(), cache: "no-store" }).catch(() => null);
  if (!r?.ok) return { active: false };
  const v = ((await r.json().catch(() => [])) as { valeurs?: ReglageAuto }[])[0]?.valeurs;
  return {
    active: v?.active === true, depuis: S(v?.depuis), par: S(v?.par), le: S(v?.le),
    victoire: v?.victoire === true, victoirePar: S(v?.victoirePar), victoireLe: S(v?.victoireLe),
  };
}

export async function ecrireReglageAuto(v: ReglageAuto): Promise<void> {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente");
  const r = await fetch(`${SB_URL}/rest/v1/fi_reglages?on_conflict=cle`, {
    method: "POST",
    headers: { ...H(), "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ cle: "relances_auto", valeurs: v, maj_le: new Date().toISOString() }),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Réglage des relances automatiques : ${r.status} ${(await r.text()).slice(0, 200)}`);
}

/* ------------------------------------------------------- Les lectures */

async function lignes<T>(chemin: string): Promise<T[]> {
  if (!SB_KEY) return [];
  const r = await fetch(`${SB_URL}/rest/v1/${chemin}`, { headers: H(), cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json().catch(() => [])) as T[]) : [];
}

const enListe = (ids: string[]) => encodeURIComponent(`(${ids.map((x) => `"${x.replace(/"/g, "")}"`).join(",")})`);

/** Les documents `data` d'une table, par identifiants. */
export async function docsParIds(table: string, ids: string[]): Promise<Map<string, Record<string, unknown>>> {
  const out = new Map<string, Record<string, unknown>>();
  const uniques = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < uniques.length; i += 150) {
    const rows = await lignes<{ data: Record<string, unknown> }>(`${table}?select=data&id=in.${enListe(uniques.slice(i, i + 150))}`);
    for (const r of rows) if (r.data) out.set(String(r.data._id), r.data);
  }
  return out;
}

/**
 * Les réponses connues de chaque personne depuis `borne`, tous canaux : les
 * réponses rattachées (fi_reponse : e-mail, SMS, carte RCS, compte du site)
 * et tout e-mail reçu de son adresse, même resté « à choisir ».
 */
export async function reponsesDes(
  personnes: { contactId: string; email?: string }[],
  borne: string,
): Promise<Map<string, { le: string; canal: string }[]>> {
  const out = new Map<string, { le: string; canal: string }[]>();
  const ajouter = (id: string, le: string, canal: string) => { const l = out.get(id) ?? []; l.push({ le, canal }); out.set(id, l); };
  const ids = [...new Set(personnes.map((p) => p.contactId).filter(Boolean))];
  const parEmail = new Map(personnes.filter((p) => p.email).map((p) => [p.email!.toLowerCase(), p.contactId]));
  const b = encodeURIComponent(borne);
  for (let i = 0; i < ids.length; i += 150) {
    const lot = enListe(ids.slice(i, i + 150));
    const [rep, mails] = await Promise.all([
      lignes<{ contact_id: string; recu_le: string; canal: string }>(`fi_reponse?select=contact_id,recu_le,canal&contact_id=in.${lot}&recu_le=gte.${b}`),
      lignes<{ contact_id: string; recu_le: string }>(`fi_mail_entrant?select=contact_id,recu_le&contact_id=in.${lot}&recu_le=gte.${b}`),
    ]);
    for (const r of rep) ajouter(r.contact_id, r.recu_le, r.canal || "réponse");
    for (const m of mails) ajouter(m.contact_id, m.recu_le, "e-mail");
  }
  const adresses = [...parEmail.keys()];
  for (let i = 0; i < adresses.length; i += 100) {
    const lot = enListe(adresses.slice(i, i + 100));
    const mails = await lignes<{ de: string; recu_le: string }>(`fi_mail_entrant?select=de,recu_le&de=in.${lot}&recu_le=gte.${b}`);
    for (const m of mails) {
      const id = parEmail.get(String(m.de ?? "").toLowerCase());
      if (id) ajouter(id, m.recu_le, "e-mail");
    }
  }
  return out;
}

/** Les biens en vente (statuts 5 et 6, pas archivés) : ceux dont les dossiers se relancent. */
export async function biensEnVente(maintenant = new Date()): Promise<string[]> {
  const [rows, mandats] = await Promise.all([
    lignes<{ id: string; data: Record<string, unknown> }>(
      `bo_immeuble?select=id,data&or=(data->>Statut.like.5*,data->>Statut.like.6*)&limit=2000`,
    ),
    lignes<{ data: Record<string, unknown> }>(`bo_mandat?select=data&data->>Statut=eq.En%20cours&limit=5000`),
  ]);
  /* MAV, 18/12 : « Brueil le mandat est fini, je ne peux pas le commercialiser,
     et Drancy est en pause : pas de relances pour les dossiers en attente ou
     au mandat expiré. » La règle des biens à proposer (#660) : statut 5 ou 6,
     pas en attente, un mandat de vente ou une délégation en cours et non échu. */
  const parIm = mandatsParImmeuble(mandats.map((m) => m.data));
  return rows.filter((r) => {
    const d = r.data ?? {};
    if (d.archived === true || d.archived === "true") return false;
    return proposable(d, parIm.get(r.id) ?? [], maintenant);
  }).map((r) => r.id);
}

/* ----------------------------------------------------- Le plan du jour */

export type Garde = {
  contactId: string; nom: string; immeubleId: string; libelle: string; motif: string; propositionIds: string[];
  /** Pour la fenêtre « Relancer » : de quoi lui écrire quand même, d'un clic. */
  email?: string; etape?: number; finale?: boolean;
  /** Le motif dit une réponse (la fenêtre la propose décochée) ou un manque (lien). */
  genre?: "reponse" | "lien" | "agent" | "particulier";
};

/** Une relance due : la personne, le bien, l'étape de la cadence. */
export type Due = { c: ClientRelance; i: ImmeubleRelance; etape: number; finale: boolean; agentId?: string; envoi?: string };

/**
 * Qui est dû aujourd'hui et qui est gardé, à la cadence J+2, +2, +3, +4
 * ouvrés. La machine (`planDuJour`) et la fenêtre « Relancer » du tableau de
 * bord lisent la même chose : ce que l'une gardera, l'autre le montre.
 * `agentRequis` : la machine ne relance pas sans agent qui signe ; dans la
 * fenêtre, c'est l'agent de la fiche qui signe.
 */
export async function analyserRelances(
  maintenant: Date,
  depuis: string | undefined,
  opts: { agentRequis: boolean; immeubles?: Set<string> } = { agentRequis: true },
): Promise<{ dues: Due[]; gardes: Garde[]; parEtape: Record<number, number>; immeubles: Map<string, ImmeubleRelance> }> {
  const { relancesDues } = await import("./relances-actions");
  /* Tout ce qui est « Envoyée », déjà débarrassé des biens hors vente ou
     engagés, des offres déposées et des contacts supprimés. MAV, 17/12 : la
     cadence court tant que le bien est en vente, quelle que soit l'ancienneté
     du dossier — la lecture se limite donc aux biens en vente (statuts 5 et
     6), sinon 22 000 propositions « Envoyée » passeraient par le serveur. */
  const cibles = opts.immeubles ? [...opts.immeubles] : await biensEnVente();
  const bilan = await relancesDues(0, FENETRE_AUTO, cibles);
  const lignesDues = bilan.clients.flatMap((c) => c.immeubles.map((i) => ({ c, i })))
    .filter(({ i }) => !opts.immeubles || opts.immeubles.has(i.immeubleId));
  const props = await docsParIds("bo_proposition", lignesDues.flatMap(({ i }) => [i.propositionId, ...i.autresIds]));
  const borne = new Date(maintenant.getTime() - FENETRE_AUTO * 86_400_000).toISOString();
  const clients = [...new Map(lignesDues.map(({ c }) => [c.contactId, c])).values()];
  const reponses = await reponsesDes(clients.map((c) => ({ contactId: c.contactId, email: c.email })), borne);
  const { getAgents } = await import("@/lib/bubble/server");
  const agents = new Set((await getAgents().catch(() => [])).map((a) => a.id));

  /* La base des particuliers (MAV, 18/12 : « peu ou pas de relances ») : pas
     de relance automatique ; ils restent dans la fenêtre « Relancer ». */
  const particuliers = await contactsParticuliers(clients.map((c) => c.contactId));
  const gardes: Garde[] = [];
  const parEtape: Record<number, number> = {};
  const dues: Due[] = [];
  for (const { c, i } of lignesDues) {
    const ids = [i.propositionId, ...i.autresIds];
    const docs = ids.map((id) => props.get(id)).filter((p): p is Record<string, unknown> => !!p);
    if (!docs.length) continue;
    /* Le pivot : la proposition au geste le plus récent (un dossier renvoyé
       après mise à jour repart de son dernier envoi). */
    const geste = (p: Record<string, unknown>) => S(p.date_last_relance) ?? S(p.date_envoi) ?? "";
    const pivot = [...docs].sort((a, b) => geste(b).localeCompare(geste(a)))[0];
    const e = etapeDue(pivot, maintenant, depuis);
    if ("raison" in e) continue;
    const garder = (motif: string, genre: Garde["genre"]) => gardes.push({
      contactId: c.contactId, nom: c.nom, immeubleId: i.immeubleId, libelle: i.court || i.libelle, motif, propositionIds: ids,
      email: c.email, etape: e.etape, finale: e.finale, genre,
    });
    if (particuliers.has(c.contactId)) { garder("base des particuliers : pas de relance automatique", "particulier"); continue; }
    const repondu = docs.map((p) => aRepondu(p, reponses.get(c.contactId) ?? [])).find(Boolean);
    if (repondu) { garder(`a répondu (${repondu})`, "reponse"); continue; }
    /* La relance groupée exige un lien transfer.it valable (MAV, 28/09 et
       01/12) : un dossier sans lien n'est pas relancé d'office. */
    if (lienManquant(i)) { garder("pas de lien transfer.it valable sur le dernier dossier", "lien"); continue; }
    const agentId = S(Array.isArray(pivot.AGENTs) ? pivot.AGENTs[0] : pivot.AGENTs);
    if (opts.agentRequis && (!agentId || !agents.has(agentId))) { garder("aucun agent pour signer", "agent"); continue; }
    parEtape[e.etape] = (parEtape[e.etape] ?? 0) + 1;
    dues.push({ c, i, etape: e.etape, finale: e.finale, agentId, envoi: S(pivot.date_envoi) });
  }
  const immeubles = new Map<string, ImmeubleRelance>();
  for (const { i } of lignesDues) if (!immeubles.has(i.immeubleId)) immeubles.set(i.immeubleId, i);
  return { dues, gardes, parEtape, immeubles };
}

export type PlanAuto = {
  jour: string;
  reglage: ReglageAuto;
  /** Une salve par agent qui signe. */
  salves: { agentId?: string; agentNom?: string; mails: EnvoiMail[] }[];
  /** Ceux que la machine ne relance pas aujourd'hui, et pourquoi. */
  gardes: Garde[];
  /** Les 4es reportées au jour ouvré suivant (une ordinaire part aujourd'hui). */
  reportees: number;
  /** Les relances dues, par étape. */
  parEtape: Record<number, number>;
};

/**
 * Ce que la machine enverrait maintenant. Ne rien écrire ici : l'écran de
 * Réglages s'en sert pour montrer les textes à MAV avant l'allumage.
 */
export async function planDuJour(maintenant = new Date(), reglage?: ReglageAuto): Promise<PlanAuto> {
  const r = reglage ?? (await lireReglageAuto());
  const { dues, gardes, parEtape } = await analyserRelances(maintenant, r.depuis);
  const { getAgents } = await import("@/lib/bubble/server");
  const agents = new Map((await getAgents().catch(() => [])).map((a) => [a.id, a]));

  /* Par agent, puis par personne : un e-mail par personne et par jour. */
  const salves = new Map<string, { agentId?: string; agentNom?: string; mails: EnvoiMail[] }>();
  let reportees = 0;
  const groupes = new Map<string, Due[]>();
  for (const d of dues) {
    const cle = `${d.agentId}|${d.c.contactId}`;
    groupes.set(cle, [...(groupes.get(cle) ?? []), d]);
  }
  for (const g of groupes.values()) {
    const { genre, lignes: retenues, reportees: rep } = partager(g);
    reportees += rep.length;
    const { c, agentId } = retenues[0];
    const a = agentId ? agents.get(agentId) : undefined;
    const client: ClientRelance = { ...c, immeubles: retenues.map((x) => x.i) };
    const signe = { nom: a?.name, tel: a?.tel };
    const s = salves.get(agentId ?? "") ?? { agentId, agentNom: a?.name, mails: [] };
    s.mails.push({
      contactId: c.contactId, email: c.email,
      objet: genre === "classer" ? objetClasser(client) : objetRelance(client),
      corps: genre === "classer" ? messageClasser(client, signe) : messageRelance(client, signe),
      propositionIds: retenues.flatMap((x) => [x.i.propositionId, ...x.i.autresIds]),
      immeubleIds: retenues.map((x) => x.i.immeubleId),
      auto: { etapes: Object.fromEntries(retenues.map((x) => [x.i.propositionId, x.etape])), genre },
    });
    salves.set(agentId ?? "", s);
  }
  return { jour: dateParis(maintenant), reglage: r, salves: [...salves.values()], gardes, reportees, parEtape };
}

/* -------------------------------------------------- Le passage du jour */

export type BilanPassage = {
  jour: string; salves: number; mails: number; gardes: number; reportees: number;
  parEtape: Record<number, number>; detailGardes: Garde[];
};

/**
 * Le passage du cron. Ne fait rien si l'interrupteur est éteint, hors jour
 * ouvré, hors 9 h 30 – 18 h, ou si le passage du jour a déjà eu lieu (la
 * ligne du jour est le verrou).
 */
export async function passageDuJour(maintenant = new Date()): Promise<BilanPassage | { rien: string }> {
  const r = await lireReglageAuto();
  if (!r.active) return { rien: "interrupteur éteint" };
  const hors = heureDePassage(maintenant);
  if (hors) return { rien: hors };
  if (!SB_KEY) return { rien: "clé de service absente" };
  const jour = dateParis(maintenant);
  const prise = await fetch(`${SB_URL}/rest/v1/fi_relance_auto_jour`, {
    method: "POST",
    headers: { ...H(), "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ jour, bilan: { en_cours: true } }),
    cache: "no-store",
  }).catch(() => null);
  if (!prise?.ok) return { rien: "passage du jour déjà fait" };

  let bilan: BilanPassage;
  try {
    const plan = await planDuJour(maintenant, r);
    const file = await import("./relances-file");
    const fr = `${jour.slice(8, 10)}/${jour.slice(5, 7)}`;
    for (const s of plan.salves) {
      if (!s.mails.length) continue;
      await file.inscrire({
        titre: `Relances automatiques du ${fr}${s.agentNom ? ` — ${s.agentNom}` : ""}`,
        agentId: s.agentId, agentNom: s.agentNom, mails: s.mails, sms: [], chemins: ["/relances"],
        lancePar: s.agentId, charge: { auto: jour },
      });
    }
    bilan = {
      jour, salves: plan.salves.length, mails: plan.salves.reduce((n, s) => n + s.mails.length, 0),
      gardes: plan.gardes.length, reportees: plan.reportees, parEtape: plan.parEtape, detailGardes: plan.gardes.slice(0, 300),
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await fetch(`${SB_URL}/rest/v1/fi_relance_auto_jour?jour=eq.${jour}`, {
      method: "PATCH", headers: { ...H(), "Content-Type": "application/json" },
      body: JSON.stringify({ bilan: { erreur: message } }), cache: "no-store",
    }).catch(() => null);
    return { rien: `erreur : ${message}` };
  }
  await fetch(`${SB_URL}/rest/v1/fi_relance_auto_jour?jour=eq.${jour}`, {
    method: "PATCH", headers: { ...H(), "Content-Type": "application/json" },
    body: JSON.stringify({ bilan }), cache: "no-store",
  }).catch(() => null);
  console.log(`[relances auto] ${jour} : ${bilan.mails} e-mails en file, ${bilan.gardes} gardés pour la fenêtre`);
  return bilan;
}

/** Les derniers passages, pour l'écran. */
export async function derniersPassages(n = 10): Promise<{ jour: string; bilan: Partial<BilanPassage> & { erreur?: string } }[]> {
  return lignes(`fi_relance_auto_jour?select=jour,bilan&order=jour.desc&limit=${n}`);
}

/**
 * Juste avant l'envoi : la personne a-t-elle répondu depuis l'envoi du
 * dossier ? Rend la raison de se taire, ou rien.
 */
export async function raisonDeSeTaire(
  e: { contactId: string; email: string },
  propositions: Record<string, unknown>[],
): Promise<string | undefined> {
  if (propositions.some((p) => String(p.Statut ?? "") !== "Envoyée")) return "un retour est noté sur la proposition";
  if (propositions.some((p) => p.stop_relances_yn === true)) return "relances coupées";
  const envois = propositions.map((p) => S(p.date_envoi) ?? "").filter(Boolean).sort();
  const borne = envois[0] ?? new Date(Date.now() - FENETRE_AUTO * 86_400_000).toISOString();
  const rep = (await reponsesDes([e], borne)).get(e.contactId) ?? [];
  const canal = propositions.map((p) => aRepondu(p, rep)).find(Boolean);
  return canal ? `a répondu (${canal})` : undefined;
}


/** Les contacts de la base des particuliers parmi ces identifiants. */
export async function contactsParticuliers(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const uniques = [...new Set(ids.filter(Boolean))];
  if (!uniques.length) return out;
  const fiches = await docsParIds("bo_contact", uniques).catch(() => new Map<string, Record<string, unknown>>());
  for (const [id, c] of fiches) if (c.particulier === true) out.add(id);
  return out;
}

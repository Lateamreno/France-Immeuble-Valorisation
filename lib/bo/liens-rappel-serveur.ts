import "server-only";

/* L'alerte des liens transfer.it à expiration : la lecture et l'envoi (MAV, 18/12/26).
 *
 * Chaque jour ouvré, à partir de 8 h de Paris (rattrapé jusqu'à midi), le
 * cron de chaque minute fait un passage : pour chaque bien en vente (statut 5
 * ou 6, non archivé, pas en attente, mandat en cours), le lien du dernier dossier. Un lien qui expire dans
 * sept jours ou moins, ou qui est périmé, part dans un e-mail à l'agent du
 * bien — celui du mandat en cours, sinon celui de la fiche. Chaque palier ne
 * part qu'une fois par date de lien (`lien_alertes` sur le dossier).
 *
 * L'e-mail va à l'agent, jamais à un client : c'est un rappel interne, comme
 * celui du lundi. Un bien sans agent actif va à la direction.
 *
 * Une ligne de `fi_lien_alerte_jour` par jour : le verrou du passage et son bilan.
 */

import { fetchAll, getAgents } from "@/lib/bubble/server";
import { adresseImmeuble } from "@/lib/mandat";
import { tousLesComptes } from "@/lib/auth/comptes";
import { derniersDossiers } from "@/lib/bo/piece-dossier";
import { biensEnVente } from "@/lib/bo/relances-auto-serveur";
import { dateParis, jourOuvre, minutesParis } from "@/lib/bo/creneau-legal";
import { alertesDues, objetAlerte, sansLien, texteAlerte, type AlerteLien, type BienLien } from "@/lib/bo/liens-rappel";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = () => ({ apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });

const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const L = (v: unknown) => (Array.isArray(v) ? (v as unknown[]).map(String).filter(Boolean) : []);

const EN_VENTE = ["5 - Commercialisé (A/B)", "6 - Commercialisé (all)"];
const MAV = "ma.voci@france-immeuble.fr";

/** De 8 h à midi, heure de Paris. */
const DEBUT = 8 * 60;
const FIN = 12 * 60;

/** Les biens en vente, leur agent et le lien de leur dernier dossier. */
export async function biensEtLiens(): Promise<BienLien[]> {
  const [immeubles, mandats] = await Promise.all([
    fetchAll("immeuble", [{ key: "Statut", constraint_type: "in", value: EN_VENTE }], 2000, undefined,
      ["Statut", "AGENT", "archived", "adresse_numero_rue", "adresse_rue", "adresse_zipcode", "adresse_ville"]),
    fetchAll("mandat", [{ key: "Statut", constraint_type: "equals", value: "En cours" }], 2000, undefined,
      ["IMMEUBLEs", "AGENT", "Type", "date_signature"]),
  ]);
  const agentDuMandat = new Map<string, string | undefined>();
  for (const m of mandats.sort((a, b) => String(S(a.date_signature) ?? "").localeCompare(String(S(b.date_signature) ?? "")))) {
    if (/recherche/i.test(S(m.Type) ?? "")) continue;
    for (const id of L(m.IMMEUBLEs)) if (S(m.AGENT)) agentDuMandat.set(id, S(m.AGENT));
  }
  /* Pas en attente, mandat en cours non échu (MAV, 18/12) : la règle des relances. */
  const enVente = new Set(await biensEnVente());
  const vivants = immeubles.filter((im) => im.archived !== true && enVente.has(String(im._id)));
  const dossiers = await derniersDossiers(vivants.map((im) => String(im._id)));
  return vivants.map((im) => {
    const id = String(im._id);
    const d = dossiers.get(id);
    return {
      immeubleId: id,
      libelle: adresseImmeuble(im),
      agentId: agentDuMandat.get(id) ?? S(im.AGENT),
      dossierId: d ? S(d._id) : undefined,
      lien: d ? S(d.lien_partage) : undefined,
      expireLe: d ? S(d.lien_expire_le) : undefined,
      alertes: d ? L(d.lien_alertes) : [],
    };
  });
}

async function marquer(dossierId: string, alertes: string[]) {
  const res = await fetch(`${SB_URL}/rest/v1/rpc/bo_patch_doc`, {
    method: "POST", headers: H(),
    body: JSON.stringify({ p_table: "bo_dossier", p_id: dossierId, p_patch: { lien_alertes: alertes } }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Marque du dossier ${res.status}`);
}

function baseBo(): string {
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return prod ? `https://${prod}` : "https://france-immeuble-valorisation.vercel.app";
}

export type BilanLiens = { jour: string; agents: number; alertes: number; echecs: number; sansLien: number };

/**
 * Le passage du jour. Rien hors d'un jour ouvré entre 8 h et midi, ni si le
 * passage du jour a déjà eu lieu. `force` : l'heure n'est plus vérifiée (le
 * verrou du jour et les marques des dossiers tiennent toujours).
 */
export async function passageLiens(maintenant = new Date(), force = false): Promise<BilanLiens | { rien: string }> {
  if (!SB_KEY) return { rien: "base absente" };
  if (!force) {
    if (!jourOuvre(maintenant)) return { rien: "jour non ouvré" };
    const m = minutesParis(maintenant);
    if (m < DEBUT || m >= FIN) return { rien: "hors 8 h – 12 h" };
  }
  const { envoyerMail, mailConfigure } = await import("@/lib/bo/mail");
  if (!mailConfigure()) return { rien: "envoi non configuré" };
  const jour = dateParis(maintenant);
  const prise = await fetch(`${SB_URL}/rest/v1/fi_lien_alerte_jour`, {
    method: "POST", headers: { ...H(), Prefer: "resolution=ignore-duplicates,return=representation" },
    body: JSON.stringify({ jour }), cache: "no-store",
  });
  if (!prise.ok) return { rien: `verrou ${prise.status}` };
  if (((await prise.json()) as unknown[]).length === 0) return { rien: "déjà fait aujourd'hui" };

  try {
    const [biens, comptes, agents] = await Promise.all([biensEtLiens(), tousLesComptes(), getAgents().catch(() => [])]);
    const actifs = comptes.filter((c) => c.actif && c.email && c.agent_id);
    const compteDe = (agentId?: string) => (agentId ? actifs.find((c) => c.agent_id === agentId) : undefined);
    const mav = actifs.find((c) => c.email.toLowerCase() === MAV);
    const dues = alertesDues(biens, maintenant);

    /* Qui reçoit : l'agent actif du bien, sinon la direction (MAV). */
    const parDest = new Map<string, { email: string; agentId?: string; alertes: AlerteLien[] }>();
    for (const a of dues) {
      const b = biens.find((x) => x.immeubleId === a.immeubleId)!;
      const c = compteDe(b.agentId) ?? mav;
      const email = c?.email ?? MAV;
      const g = parDest.get(email) ?? { email, agentId: c?.agent_id, alertes: [] };
      g.alertes.push(a);
      parDest.set(email, g);
    }

    const base = baseBo();
    let envoyes = 0, alertes = 0, echecs = 0;
    for (const g of parDest.values()) {
      const prenom = g.agentId ? agents.find((x) => x.id === g.agentId)?.name?.split(/\s+/)[0] : undefined;
      const siensSans = sansLien(biens.filter((b) => (compteDe(b.agentId)?.email ?? mav?.email ?? MAV) === g.email))
        .map((b) => ({ immeubleId: b.immeubleId, libelle: b.libelle }));
      /* La marque d'abord : deux passages ne doublent pas l'e-mail. Rendue si l'envoi échoue. */
      const avant = new Map<string, string[]>();
      for (const a of g.alertes) {
        const b = biens.find((x) => x.immeubleId === a.immeubleId)!;
        const anciennes = avant.get(a.dossierId) ?? b.alertes ?? [];
        avant.set(a.dossierId, anciennes);
      }
      const marques = new Map<string, string[]>();
      for (const a of g.alertes) marques.set(a.dossierId, [...(marques.get(a.dossierId) ?? avant.get(a.dossierId) ?? []), a.marque]);
      try {
        for (const [d, m] of marques) await marquer(d, m.slice(-10));
        await envoyerMail({ to: g.email, subject: objetAlerte(g.alertes), text: texteAlerte(g.alertes, { prenom, base, sansLien: siensSans }) });
        envoyes += 1;
        alertes += g.alertes.length;
      } catch (e) {
        echecs += 1;
        console.error("[liens] alerte non envoyée", g.email, e instanceof Error ? e.message : e);
        for (const [d] of marques) await marquer(d, avant.get(d) ?? []).catch(() => undefined);
      }
    }
    const bilan: BilanLiens = { jour, agents: envoyes, alertes, echecs, sansLien: sansLien(biens).length };
    await fetch(`${SB_URL}/rest/v1/fi_lien_alerte_jour?jour=eq.${jour}`, {
      method: "PATCH", headers: { ...H(), Prefer: "return=minimal" }, body: JSON.stringify({ bilan }), cache: "no-store",
    }).catch(() => undefined);
    return bilan;
  } catch (e) {
    /* Le passage a échoué avant tout envoi : le jour est rendu, le passage suivant réessaie. */
    await fetch(`${SB_URL}/rest/v1/fi_lien_alerte_jour?jour=eq.${jour}`, { method: "DELETE", headers: H(), cache: "no-store" }).catch(() => undefined);
    throw e;
  }
}

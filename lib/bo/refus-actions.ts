"use server";

/* Le refus d'un acquéreur, avec ses raisons (MAV, 30–31/12/26) : la même
 * fenêtre partout — fiche du bien, carte de la proposition, fiche contact,
 * cloche. Une ou plusieurs raisons, une précision facultative sur chacune ;
 * « Prix / rendement » propose de lui demander à combien il se
 * positionnerait. L'e-mail part au clic de l'agent qui refuse, de SA boîte
 * (§7.1 : c'est un geste humain, le texte est sous ses yeux). */

import { revalidatePath } from "next/cache";
import { compteCourant } from "@/lib/auth/comptes";
import { lireRaisons, messagePrix, objetPrix, resumeRaisons, type RaisonSaisie } from "@/lib/bo/raisons-refus";
import { signatureMail } from "@/lib/signature";

const SBU = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SBK = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = () => ({ apikey: SBK ?? "", Authorization: `Bearer ${SBK ?? ""}`, "Content-Type": "application/json" });
const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const moi = async () => (await compteCourant())?.agent_id ?? null;

async function lire(table: string, id: string): Promise<Record<string, unknown> | null> {
  if (!SBK || !id) return null;
  const r = await fetch(`${SBU}/rest/v1/${table}?select=data&id=eq.${encodeURIComponent(id)}&limit=1`, { headers: H(), cache: "no-store" }).catch(() => null);
  const t = r?.ok ? ((await r.json()) as { data: Record<string, unknown> }[]) : [];
  return t[0]?.data ?? null;
}

async function patcher(id: string, patch: Record<string, unknown>) {
  const r = await fetch(`${SBU}/rest/v1/rpc/bo_patch_doc`, {
    method: "POST", headers: H(), cache: "no-store",
    body: JSON.stringify({ p_table: "bo_proposition", p_id: id, p_patch: { ...patch, "Modified Date": new Date().toISOString() } }),
  });
  if (!r.ok) throw new Error(`Écriture refusée (${r.status}).`);
  const { invaliderTable } = await import("@/lib/bo/cache-tables");
  invaliderTable("bo_proposition");
}

async function noterSuivi(agentId: string | null, contactId: string, immeubleId: string | undefined, notes: string) {
  const now = new Date().toISOString();
  await fetch(`${SBU}/rest/v1/rpc/bo_insert_doc`, {
    method: "POST", headers: H(), cache: "no-store",
    body: JSON.stringify({
      p_table: "bo_suivi",
      p_id: `app_${Date.now()}x${Math.floor(Math.random() * 1e12).toString().padStart(12, "0")}`,
      p_doc: {
        Type: "Manuel", AGENT: agentId, CONTACT: contactId, IMMEUBLEs: immeubleId ? [immeubleId] : [],
        Canals: ["Email"], notes, date_start: now, "Created Date": now, "Modified Date": now, Statut: "Traité",
      },
    }),
  }).catch((e) => console.error("[refus] suivi non écrit", e));
}

export type ResultatRefus = { ok: true; mail?: string; erreurMail?: string } | { ok: false; message: string };

/**
 * Refuser une proposition avec ses raisons. `demanderPrix` (case cochée au
 * départ sur « Prix / rendement », MAV, 31/12) envoie l'e-mail « à combien vous
 * positionneriez-vous ? » ; `reponseId` (depuis la cloche) le met dans le fil
 * de son e-mail et traite la réponse.
 */
export async function refuserAvecRaisons(input: {
  propositionId: string;
  immeubleId: string;
  raisons: RaisonSaisie[];
  demanderPrix?: boolean;
  reponseId?: string;
  contactId?: string;
  /** Une fermeture administrative (doublon, nouvelle version, ancienne commercialisation) : pas un refus de l'acquéreur, pas de raison. */
  administratif?: string;
}): Promise<ResultatRefus> {
  if (input.administratif?.trim()) {
    const { setPropositionStatut } = await import("@/lib/bo/actions");
    await setPropositionStatut(input.immeubleId, input.propositionId, "refuser", input.administratif.trim(), undefined, input.contactId);
    if (input.reponseId) {
      const { traiterProposition } = await import("@/lib/bo/reponses");
      await traiterProposition(input.propositionId, await moi());
    }
    return { ok: true };
  }
  const raisons = lireRaisons(input.raisons).map((r) => ({ cle: r.cle, ...(r.texte ? { texte: r.texte } : {}) }));
  if (!raisons.length) return { ok: false, message: "Choisissez au moins une raison (« Sans justification » en est une)." };
  const agentId = await moi();
  const now = new Date().toISOString();
  const { setPropositionStatut } = await import("@/lib/bo/actions");
  await setPropositionStatut(input.immeubleId, input.propositionId, "refuser", resumeRaisons(raisons), undefined, input.contactId);
  await patcher(input.propositionId, { refus_raisons: raisons, refus_raisons_le: now, refus_raisons_par: agentId });
  if (input.reponseId) {
    const { traiterProposition } = await import("@/lib/bo/reponses");
    await traiterProposition(input.propositionId, agentId);
  }
  let res: ResultatRefus = { ok: true };
  if (input.demanderPrix && raisons.some((r) => r.cle === "prix")) {
    const m = await demanderPrix(input.propositionId, input.reponseId).catch((e) => ({ ok: false as const, message: e instanceof Error ? e.message : String(e) }));
    res = m.ok ? { ok: true, mail: m.message } : { ok: true, erreurMail: m.message };
  }
  revalidatePath(`/bien/${input.immeubleId}`);
  if (input.contactId) revalidatePath(`/contact/${input.contactId}`);
  revalidatePath("/");
  return res;
}

/** Le texte de l'e-mail « à combien », pour l'afficher dans la fenêtre avant le refus. */
export async function apercuDemandePrix(propositionId: string): Promise<{ ok: true; a: string; objet: string; corps: string } | { ok: false; message: string }> {
  const ctx = await contexteDemande(propositionId);
  if (!ctx.ok) return ctx;
  return { ok: true, a: ctx.to, objet: ctx.objet, corps: ctx.corps };
}

async function contexteDemande(propositionId: string) {
  const p = await lire("bo_proposition", propositionId);
  if (!p) return { ok: false as const, message: "Proposition introuvable." };
  const contactId = S(p.ACHETEUR);
  const c = contactId ? await lire("bo_contact", contactId) : null;
  if (!c) return { ok: false as const, message: "Pas de fiche acquéreur sur cette proposition." };
  if (c.archived === true) return { ok: false as const, message: "Ce contact est supprimé : il ne reçoit plus rien." };
  const to = S(c.email);
  if (!to) return { ok: false as const, message: "Ce contact n'a pas d'adresse e-mail." };
  const agentId = await moi();
  const [{ politesseDe }, { getAgents, getBien }] = await Promise.all([import("@/lib/bo/actions"), import("@/lib/bubble/server")]);
  const agent = agentId ? (await getAgents().catch(() => [])).find((a) => a.id === agentId) : undefined;
  const immeubleId = S(p.IMMEUBLE);
  const b = immeubleId ? await getBien(immeubleId).catch(() => null) : null;
  const ville = S(b?.im.adresse_ville);
  const politesse = await politesseDe(contactId!);
  return {
    ok: true as const, to, contactId: contactId!, immeubleId, agentId,
    objet: objetPrix(ville),
    corps: messagePrix(politesse, ville, signatureMail({ nom: agent?.name, tel: agent?.tel })),
  };
}

/** L'e-mail « à combien vous positionneriez-vous ? », dans le fil de sa réponse quand il en a envoyé une. */
async function demanderPrix(propositionId: string, reponseId?: string): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const ctx = await contexteDemande(propositionId);
  if (!ctx.ok) return ctx;
  const note = "Question « à combien vous positionneriez-vous ? » envoyée";
  if (reponseId) {
    const { preparerRemerciement, envoyerRemerciement } = await import("@/lib/bo/reponses-actions");
    const prep = await preparerRemerciement(reponseId);
    if (prep.ok && prep.dansLeFil) {
      const r = await envoyerRemerciement(reponseId, { objet: prep.objet, corps: ctx.corps }, { note });
      if (!r.ok) return r;
      await patcher(propositionId, { prix_demande_le: new Date().toISOString(), prix_demande_par: ctx.agentId });
      return { ok: true, message: `Question sur le prix envoyée à ${ctx.to}, dans le fil de son e-mail.` };
    }
  }
  const { envoyerPourAgent } = await import("@/lib/bo/mail");
  await envoyerPourAgent(ctx.agentId ?? undefined, { to: ctx.to, subject: ctx.objet, text: ctx.corps, boiteObligatoire: true });
  await noterSuivi(ctx.agentId, ctx.contactId, ctx.immeubleId, `${note} à ${ctx.to} — objet : ${ctx.objet}`);
  await patcher(propositionId, { prix_demande_le: new Date().toISOString(), prix_demande_par: ctx.agentId });
  return { ok: true, message: `Question sur le prix envoyée à ${ctx.to}.` };
}

/**
 * Le prix indicatif : le montant que l'acquéreur a donné en réponse, confirmé
 * d'un clic (le BO ne fait que le repérer). Il va dans l'onglet Retours et
 * dans le rapport au propriétaire (MAV, 31/12 : « au propriétaire »).
 */
export async function confirmerPrixIndicatif(propositionId: string, montant: number, reponseId?: string) {
  if (!propositionId || !Number.isFinite(montant) || montant < 10_000) return { ok: false as const, message: "Montant illisible." };
  await patcher(propositionId, { prix_indicatif: { montant: Math.round(montant), le: new Date().toISOString(), par: await moi(), ...(reponseId ? { reponse: reponseId } : {}) } });
  revalidatePath("/");
  return { ok: true as const };
}

/** Corriger les raisons d'un refus déjà fait (onglet Retours) : elles cessent d'être « classées d'office ». */
export async function corrigerRaisons(propositionId: string, immeubleId: string, raisons: RaisonSaisie[]) {
  const propres = lireRaisons(raisons).map((r) => ({ cle: r.cle, ...(r.texte ? { texte: r.texte } : {}) }));
  if (!propres.length) return { ok: false as const, message: "Choisissez au moins une raison." };
  await patcher(propositionId, { refus_raisons: propres, refus_raisons_le: new Date().toISOString(), refus_raisons_par: await moi(), motif_refus: resumeRaisons(propres) });
  revalidatePath(`/bien/${immeubleId}`);
  return { ok: true as const };
}

/* -------------------------------------------- L'onglet « Retours » d'un bien */

export type LigneRetour = {
  propositionId: string;
  contactId?: string;
  nom: string;
  le?: string;
  raisons: RaisonSaisie[];
  /** Les raisons ont été devinées d'après le motif écrit (historique) : à confirmer. */
  auto: boolean;
  motif?: string;
  prixIndicatif?: number;
};

/**
 * Les refus d'un bien avec leurs raisons (MAV, 31/12), hors fermetures
 * administratives, et les prix indicatifs. Un refus d'avant les raisons est
 * classé d'office d'après son motif écrit, marqué comme tel.
 */
export async function chargerRetoursDuBien(immeubleId: string): Promise<LigneRetour[]> {
  if (!SBK || !immeubleId) return [];
  const { classerTexte, motifAdministratifRefus } = await import("@/lib/bo/raisons-refus");
  const sel = "id,ACHETEUR:data->>ACHETEUR,Statut:data->>Statut,motif:data->>motif_refus,raisons:data->refus_raisons,prix:data->prix_indicatif->montant,fin:data->>date_fin,modif:data->>date_modif";
  const r = await fetch(`${SBU}/rest/v1/bo_proposition?select=${encodeURIComponent(sel)}&data->>IMMEUBLE=eq.${encodeURIComponent(immeubleId)}&or=(data->>Statut.like.Refus*,data->prix_indicatif.not.is.null)`, { headers: H(), cache: "no-store" }).catch(() => null);
  type P = { id: string; ACHETEUR?: string; Statut?: string; motif?: string; raisons?: unknown; prix?: number; fin?: string; modif?: string };
  const props = r?.ok ? ((await r.json()) as P[]) : [];
  const gardees = props.filter((p) => !(p.motif && motifAdministratifRefus(p.motif)) || typeof p.prix === "number");
  const ids = [...new Set(gardees.map((p) => p.ACHETEUR).filter((x): x is string => !!x))];
  const noms = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 150) {
    const lot = ids.slice(i, i + 150).map((x) => `"${x}"`).join(",");
    const c = await fetch(`${SBU}/rest/v1/bo_contact?select=id,civ:data->>Civilité,prenom:data->>prénom,nom:data->>nom,email:data->>email&id=in.(${lot})`, { headers: H(), cache: "no-store" }).catch(() => null);
    for (const x of c?.ok ? ((await c.json()) as { id: string; civ?: string; prenom?: string; nom?: string; email?: string }[]) : []) {
      noms.set(x.id, [x.civ === "Monsieur" ? "M." : x.civ === "Madame" ? "Mme" : undefined, x.prenom, x.nom?.toUpperCase()].filter(Boolean).join(" ") || x.email || "Contact");
    }
  }
  return gardees.map((p) => {
    const lues = lireRaisons(p.raisons);
    const raisons = lues.length ? lues : classerTexte(p.motif);
    return {
      propositionId: p.id,
      contactId: p.ACHETEUR,
      nom: (p.ACHETEUR && noms.get(p.ACHETEUR)) || "Contact",
      le: p.fin ?? p.modif,
      raisons,
      auto: raisons.some((x) => x.auto),
      motif: S(p.motif),
      prixIndicatif: typeof p.prix === "number" ? p.prix : undefined,
    };
  }).sort((a, b) => String(b.le ?? "").localeCompare(String(a.le ?? "")));
}

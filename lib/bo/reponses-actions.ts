"use server";

/* Les gestes sur les réponses des acquéreurs (MAV, 12/11) : la cloche du menu,
 * la fiche du bien et le tableau de bord passent par ici. Chaque agent ne voit
 * dans la cloche que les réponses aux dossiers qu'il a envoyés. */

import { revalidatePath } from "next/cache";
import { compteCourant } from "@/lib/auth/comptes";
import {
  compterReponses, marquerTraitees, reponseEtMessage, reponsesDe, reponsesDuBien, traiterProposition,
} from "@/lib/bo/reponses";
import { messageRemerciement, objetRemerciement, sujetConversation } from "@/lib/bo/remerciement";
import { avecCitation, citation, estInteresse, messageInteresse } from "@/lib/bo/interesse";
import { sansCitation } from "@/lib/bo/rattachement";
import type { MailRecu } from "@/lib/bo/reponses";

/** Son message cité sous la réponse, « comme si je répondais à son e-mail » (MAV, 18/12). */
const citationDe = (m?: MailRecu) =>
  m && S(m.corps) ? citation({ de: S(m.de), deNom: S(m.de_nom), recuLe: S(m.recu_le), texte: sansCitation(String(m.corps)) }) : "";

const moi = async () => (await compteCourant())?.agent_id ?? null;

export async function chargerMesReponses(quoi: "a_traiter" | "toutes" = "a_traiter") {
  const agent = await moi();
  const [reponses, total] = await Promise.all([reponsesDe(agent, quoi), compterReponses(agent)]);
  return { reponses, total };
}

export async function compterMesReponses() {
  return compterReponses(await moi());
}

export async function chargerReponsesDuBien(immeubleId: string) {
  return reponsesDuBien(immeubleId);
}

export async function traiterReponses(ids: string[], immeubleId?: string) {
  await marquerTraitees(ids, await moi());
  if (immeubleId) revalidatePath(`/bien/${immeubleId}`);
  revalidatePath("/");
}

/** Noter ce que l'acquéreur a répondu, depuis la notification : la note va sur la proposition, la réponse est traitée. */
export async function noterEtTraiter(input: { propositionId: string; immeubleId?: string; texte: string }) {
  if (!input.texte.trim()) return { ok: false as const, message: "Le retour est vide." };
  const { noterRetour } = await import("@/lib/bo/relances-actions");
  await noterRetour(input.propositionId, input.texte, input.immeubleId);
  await traiterProposition(input.propositionId, await moi());
  revalidatePath("/");
  return { ok: true as const };
}

/** Refuser la proposition depuis la notification (motif obligatoire), et la traiter. */
export async function refuserEtTraiter(input: { propositionId: string; immeubleId: string; motif: string }) {
  if (!input.motif.trim()) return { ok: false as const, message: "Indiquez le motif du refus." };
  const { setPropositionStatut } = await import("@/lib/bo/actions");
  await setPropositionStatut(input.immeubleId, input.propositionId, "refuser", input.motif.trim());
  await traiterProposition(input.propositionId, await moi());
  revalidatePath("/");
  return { ok: true as const };
}

/* -------------------------------- Remercier (retour #691, MAV, 17/12) ---- */

const SBU = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SBK = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function contactDe(id: string): Promise<Record<string, unknown> | null> {
  if (!SBK || !id) return null;
  const r = await fetch(`${SBU}/rest/v1/bo_contact?select=data&id=eq.${encodeURIComponent(id)}&limit=1`, {
    headers: { apikey: SBK, Authorization: `Bearer ${SBK}` }, cache: "no-store",
  }).catch(() => null);
  const t = r?.ok ? ((await r.json()) as { data: Record<string, unknown> }[]) : [];
  return t[0]?.data ?? null;
}

const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Le message prêt à relire : à qui, l'objet (dans le fil s'il répond à un e-mail), le texte. */
export async function preparerRemerciement(reponseId: string) {
  const r = await reponseEtMessage(reponseId);
  if (!r) return { ok: false as const, message: "Réponse introuvable." };
  const c = r.ligne.contact_id ? await contactDe(r.ligne.contact_id) : null;
  const to = S(c?.email) ?? S(r.mail?.de);
  if (!to) return { ok: false as const, message: "Ce contact n'a pas d'adresse e-mail." };
  if (c?.archived === true) return { ok: false as const, message: "Ce contact est supprimé : il ne reçoit plus rien." };
  const [{ politesseDe }, { getAgents }] = await Promise.all([import("@/lib/bo/actions"), import("@/lib/bubble/server")]);
  const agentId = await moi();
  const agent = agentId ? (await getAgents().catch(() => [])).find((a) => a.id === agentId) : undefined;
  let bien: string | undefined;
  if (r.ligne.immeuble_id) {
    const { getBien } = await import("@/lib/bubble/server");
    const b = await getBien(r.ligne.immeuble_id).catch(() => null);
    bien = b ? [S(b.im.adresse_ville), S(b.im.adresse_zipcode)?.slice(0, 2)].filter(Boolean).join(" (") + (S(b.im.adresse_zipcode) ? ")" : "") : undefined;
  }
  /* Les autres dossiers qu'il a reçus et laissés sans réponse (MAV, 18/12) :
     cochés au départ, une case par bien pour en ôter la ligne. */
  const { autresDossiersSansReponse } = await import("@/lib/bo/remerciement-serveur");
  const autres = r.ligne.contact_id
    ? await autresDossiersSansReponse(r.ligne.contact_id, r.ligne.immeuble_id).catch(() => [])
    : [];
  const politesse = await politesseDe(r.ligne.contact_id ?? "");
  /* Un « intéressé » par SMS ou RCS : le message qui renvoie le lien et propose
     d'échanger dans la journée (MAV, 18/12), plutôt qu'un simple merci. */
  let corps = messageRemerciement(politesse, { nom: agent?.name, tel: agent?.tel }, autres);
  let objet = objetRemerciement(S(r.mail?.objet), bien);
  if (!r.mail && !r.ligne.auto_mail?.envoye_le && estInteresse(r.ligne.canal, r.ligne.texte) && r.ligne.immeuble_id) {
    const [{ derniersDossiers }, { lienDuDossier }, { resumeDepuisDoc, objetDepuisDoc }, { getBien }] = await Promise.all([
      import("@/lib/bo/piece-dossier"), import("@/lib/bo/lien-dossier"), import("@/lib/bo/resume-immeuble"), import("@/lib/bubble/server"),
    ]);
    const [b, dossiers] = await Promise.all([getBien(r.ligne.immeuble_id).catch(() => null), derniersDossiers([r.ligne.immeuble_id])]);
    if (b) {
      const d = dossiers.get(r.ligne.immeuble_id);
      const l = lienDuDossier(d);
      const resume = resumeDepuisDoc(b.im, { dossier: d });
      corps = messageInteresse(politesse, { resume, lien: l && !l.aRemplacer ? l.url : undefined, pdf: false }, { nom: agent?.name, tel: agent?.tel });
      objet = objetDepuisDoc(b.im, d) || objet;
    }
  }
  const cite = citationDe(r.mail);
  return {
    ok: true as const,
    to,
    objet,
    corps,
    autres,
    /** Son message, cité sous la réponse à l'envoi (montré à part dans la fenêtre). */
    cite,
    dansLeFil: !!r.mail?.message_id,
  };
}

/**
 * L'envoi, au clic de l'agent qui a relu (§7.1) : de SA boîte, dans le fil du
 * message reçu quand c'en est un ; noté au suivi du contact ; la réponse est
 * traitée.
 */
export async function envoyerRemerciement(reponseId: string, m: { objet: string; corps: string }, opts?: { note?: string }) {
  if (!m.objet.trim() || !m.corps.trim()) return { ok: false as const, message: "Le message est vide." };
  const r = await reponseEtMessage(reponseId);
  if (!r) return { ok: false as const, message: "Réponse introuvable." };
  const c = r.ligne.contact_id ? await contactDe(r.ligne.contact_id) : null;
  if (c?.archived === true) return { ok: false as const, message: "Ce contact est supprimé : il ne reçoit plus rien." };
  const to = S(c?.email) ?? S(r.mail?.de);
  if (!to) return { ok: false as const, message: "Ce contact n'a pas d'adresse e-mail." };
  const agentId = await moi();
  const refs = Array.isArray(r.mail?.references_) ? r.mail!.references_ : S(r.mail?.references_)?.split(/\s+/) ?? [];
  const mid = S(r.mail?.message_id);
  try {
    const { envoyerPourAgent } = await import("@/lib/bo/mail");
    await envoyerPourAgent(agentId ?? undefined, {
      to, subject: m.objet.trim(), text: avecCitation(m.corps, citationDe(r.mail)), boiteObligatoire: true,
      inReplyTo: mid, references: mid ? [...refs, mid] : undefined,
      /* La conversation d'Outlook (MAV, 18/12 : « que ce soit la réponse à son e-mail »). */
      entetes: mid ? { "Thread-Topic": sujetConversation(S(r.mail?.objet) ?? m.objet) } : undefined,
    });
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
  /* Le suivi du contact : « tout dans le suivi » (MAV, 04/12). */
  if (SBK && r.ligne.contact_id) {
    const now = new Date().toISOString();
    await fetch(`${SBU}/rest/v1/rpc/bo_insert_doc`, {
      method: "POST", headers: { apikey: SBK, Authorization: `Bearer ${SBK}`, "Content-Type": "application/json" }, cache: "no-store",
      body: JSON.stringify({
        p_table: "bo_suivi",
        p_id: `app_${Date.now()}x${Math.floor(Math.random() * 1e12).toString().padStart(12, "0")}`,
        p_doc: {
          Type: "Manuel", AGENT: agentId, CONTACT: r.ligne.contact_id, IMMEUBLEs: r.ligne.immeuble_id ? [r.ligne.immeuble_id] : [],
          Canals: ["Email"], notes: `${opts?.note ?? "Remerciement envoyé"} à ${to} — objet : ${m.objet.trim()}`,
          date_start: now, "Created Date": now, "Modified Date": now, Statut: "Traité",
        },
      }),
    }).catch((err) => console.error("[remerciement] suivi non écrit", err));
  }
  await marquerTraitees([reponseId], agentId);
  /* L'e-mail reçu passe en « lu » (et « répondu ») dans la boîte qui l'a reçu
     (MAV, 18/12) : il ne reste pas en non lu alors qu'on y a répondu. */
  if (r.mail) {
    const { marquerRecuLu } = await import("@/lib/mails/marquer-recu");
    await marquerRecuLu(r.mail);
  }
  if (r.ligne.immeuble_id) revalidatePath(`/bien/${r.ligne.immeuble_id}`);
  revalidatePath("/");
  return { ok: true as const, message: `Envoyé à ${to}.` };
}

/**
 * « Intéressé » posé à la main sur une réponse par e-mail (ou du compte du
 * site) : un e-mail ne se reconnaît pas d'office (MAV, 22/12). La proposition
 * entre dans la relance des intéressés (lib/bo/relance-interet.ts) ; la
 * première marque est gardée — un second clic ne fait pas repartir la cadence.
 */
export async function marquerInteresse(propositionId: string): Promise<{ ok: true; deja: boolean } | { ok: false; message: string }> {
  if (!propositionId) return { ok: false, message: "Réponse sans proposition." };
  const url = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!cle) return { ok: false, message: "Base indisponible." };
  const h = { apikey: cle, Authorization: `Bearer ${cle}`, "Content-Type": "application/json" };
  const r = await fetch(`${url}/rest/v1/bo_proposition?id=eq.${encodeURIComponent(propositionId)}&select=data&limit=1`, { headers: h, cache: "no-store" });
  const p = r.ok ? ((await r.json()) as { data: Record<string, unknown> }[])[0]?.data : undefined;
  if (!p) return { ok: false, message: "Proposition introuvable." };
  if (typeof p.interet_le === "string" && p.interet_le) return { ok: true, deja: true };
  const w = await fetch(`${url}/rest/v1/rpc/bo_patch_doc`, {
    method: "POST", headers: h, cache: "no-store",
    body: JSON.stringify({ p_table: "bo_proposition", p_id: propositionId, p_patch: { interet_le: new Date().toISOString(), interet_par: await moi(), "Modified Date": new Date().toISOString() } }),
  });
  if (!w.ok) return { ok: false, message: `Écriture refusée (${w.status}).` };
  const { invaliderTable } = await import("@/lib/bo/cache-tables");
  invaliderTable("bo_proposition");
  revalidatePath("/");
  return { ok: true, deja: false };
}

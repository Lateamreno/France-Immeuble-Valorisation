import "server-only";

/* L'e-mail à l'acquéreur qui s'est dit intéressé (MAV, 18/12/26).
 *
 * « Envoyer un e-mail directement aux gens qui tapent 1 ou écrivent intéressé
 * par RCS, depuis la boîte de l'agent, pas SendGrid, pour leur dire qu'on vient
 * de voir qu'ils avaient répondu être intéressés. On leur renvoie le lien et le
 * dossier, et on leur demande s'ils sont disponibles pour échanger dans la
 * journée. Dans les notifs, tu écris que tu as envoyé un e-mail et tu me le
 * mets, pour que je voie ce que tu as écrit. »
 *
 * C'est une exception voulue par MAV à la validation humaine avant envoi
 * (§7.1), comme les relances automatiques : un texte fixe, une fois par
 * réponse. Le cron de chaque minute fait le passage ; un e-mail ne part
 * qu'entre 8 h et 20 h (Paris), du lundi au samedi hors fériés — une réponse
 * de la nuit attend le matin, et « dans la journée » reste vrai.
 *
 * Rien ne part si : le contact est supprimé ou sans e-mail, le bien n'est plus
 * à proposer (statut 5 ou 6, pas en attente, mandat vivant), le dossier n'a ni
 * PDF ni lien valable, l'agent n'a pas de boîte branchée, ou ce même dossier a
 * déjà reçu cet e-mail dans les sept jours. La raison est gardée sur la
 * réponse (`auto_mail`), et la cloche la montre.
 */

import { estInteresse, messageInteresse, objetInteresse } from "@/lib/bo/interesse";
import { horsCreneauLegal, minutesParis } from "@/lib/bo/creneau-legal";
import { estNon } from "@/lib/bo/merci-non";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = () => ({ apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });
const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Les réponses reçues avant la mise en ligne ne reçoivent rien d'office. */
const DEPUIS = "2026-12-18T10:30:00Z";

async function lire<T>(chemin: string): Promise<T[]> {
  if (!SB_KEY) return [];
  const r = await fetch(`${SB_URL}/rest/v1/${chemin}`, { headers: H(), cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json()) as T[]) : [];
}

/** Prend la réponse : faux si un autre passage l'a déjà prise. */
async function prendre(id: string): Promise<boolean> {
  const r = await fetch(`${SB_URL}/rest/v1/fi_reponse?id=eq.${id}&auto_mail_le=is.null`, {
    method: "PATCH", headers: { ...H(), Prefer: "return=representation" },
    body: JSON.stringify({ auto_mail_le: new Date().toISOString() }), cache: "no-store",
  }).catch(() => null);
  return !!r?.ok && ((await r.json()) as unknown[]).length > 0;
}

async function noter(id: string, auto: Record<string, unknown>) {
  await fetch(`${SB_URL}/rest/v1/fi_reponse?id=eq.${id}`, {
    method: "PATCH", headers: { ...H(), Prefer: "return=minimal" }, body: JSON.stringify({ auto_mail: auto }), cache: "no-store",
  }).catch(() => undefined);
}

type Rep = { id: string; proposition_id: string; immeuble_id: string | null; contact_id: string | null; agent_id: string | null; canal: string; texte: string | null; recu_le: string };

export async function passageInteresses(maintenant = new Date()): Promise<{ envoyes: number; sautes: number } | { rien: string }> {
  if (!SB_KEY) return { rien: "base absente" };
  const hors = horsCreneauLegal(maintenant);
  if (hors) return { rien: hors };
  if (minutesParis(maintenant) >= 20 * 60) return { rien: "après 20 h" };

  const reps = await lire<Rep>(
    `fi_reponse?select=id,proposition_id,immeuble_id,contact_id,agent_id,canal,texte,recu_le`
      + `&canal=in.(rcs_interesse,sms)&auto_mail_le=is.null&recu_le=gte.${DEPUIS}`
      + `&recu_le=gte.${new Date(maintenant.getTime() - 3 * 86_400_000).toISOString()}&order=recu_le.asc&limit=20`,
  );
  let envoyes = 0, sautes = 0;
  for (const r of reps) {
    if (!estInteresse(r.canal, r.texte)) {
      /* Un « non » est pour l'e-mail de remerciement (`passageNon`), qui le prend. */
      if (estNon(r.canal, r.texte)) continue;
      /* Un SMS qui ne dit pas « intéressé » : marqué pour ne plus être relu. */
      if (await prendre(r.id)) await noter(r.id, { hors_sujet: true });
      continue;
    }
    if (!(await prendre(r.id))) continue;
    const res = await envoyerUn(r).catch((e) => ({ saute: `erreur : ${e instanceof Error ? e.message : String(e)}` }));
    if ("saute" in res) { sautes++; await noter(r.id, { saute: res.saute }); }
    else { envoyes++; await noter(r.id, res); }
  }
  return { envoyes, sautes };
}

async function envoyerUn(r: Rep): Promise<{ saute: string } | { a: string; objet: string; texte: string; envoye_le: string; pdf: boolean }> {
  if (!r.contact_id || !r.immeuble_id) return { saute: "réponse sans contact ou sans bien" };
  /* Une fois par dossier et par semaine : deux « 1 » de suite n'envoient pas deux e-mails. */
  const deja = await lire<{ id: string }>(
    `fi_reponse?select=id&proposition_id=eq.${encodeURIComponent(r.proposition_id)}&id=neq.${r.id}`
      + `&auto_mail->>envoye_le=gte.${new Date(Date.now() - 7 * 86_400_000).toISOString()}&limit=1`,
  );
  if (deja.length) return { saute: "e-mail déjà envoyé pour ce dossier cette semaine" };

  const [[contact], [im]] = await Promise.all([
    lire<{ data: Record<string, unknown> }>(`bo_contact?select=data&id=eq.${encodeURIComponent(r.contact_id)}&limit=1`),
    lire<{ data: Record<string, unknown> }>(`bo_immeuble?select=data&id=eq.${encodeURIComponent(r.immeuble_id)}&limit=1`),
  ]);
  const c = contact?.data;
  if (!c) return { saute: "contact introuvable" };
  if (c.archived === true) return { saute: "contact supprimé" };
  const to = S(c.email);
  if (!to) return { saute: "le contact n'a pas d'adresse e-mail" };
  if (!im) return { saute: "bien introuvable" };

  const { biensEnVente } = await import("@/lib/bo/relances-auto-serveur");
  if (!(await biensEnVente()).includes(r.immeuble_id)) return { saute: "le bien n'est plus à proposer (statut, attente ou mandat)" };

  const [{ derniersDossiers, sourcePdfDossier, lirePiece, nomPieceDossier }, { lienDuDossier }, { resumeDepuisDoc, objetDepuisDoc }] =
    await Promise.all([import("@/lib/bo/piece-dossier"), import("@/lib/bo/lien-dossier"), import("@/lib/bo/resume-immeuble")]);
  const d = (await derniersDossiers([r.immeuble_id])).get(r.immeuble_id);
  const l = lienDuDossier(d);
  const lien = l && !l.aRemplacer ? l.url : undefined;
  const src = d ? sourcePdfDossier(d) : null;
  let piece: { nom: string; contenu: Buffer; type: string } | undefined;
  if (src && d) {
    const p = await lirePiece({ nom: nomPieceDossier(S(im.data.adresse_ville), d.version), ...src });
    if (p.ok) piece = p.piece;
  }
  if (!lien && !piece) return { saute: "le dossier n'a ni PDF ni lien transfer.it valable" };

  const agentId = r.agent_id ?? undefined;
  const [{ politesseDe }, { getAgents }] = await Promise.all([import("@/lib/bo/actions"), import("@/lib/bubble/server")]);
  const agent = agentId ? (await getAgents().catch(() => [])).find((a) => a.id === agentId) : undefined;
  const resume = resumeDepuisDoc(im.data, { dossier: d });
  const objet = objetInteresse(objetDepuisDoc(im.data, d), resume);
  const texte = messageInteresse(await politesseDe(r.contact_id), { resume, lien, pdf: !!piece }, { nom: agent?.name, tel: agent?.tel });

  const { envoyerPourAgent } = await import("@/lib/bo/mail");
  try {
    await envoyerPourAgent(agentId, {
      to, subject: objet, text: texte, boiteObligatoire: true,
      attachments: piece ? [{ filename: piece.nom, content: piece.contenu, contentType: piece.type }] : undefined,
    });
  } catch (e) {
    return { saute: `non envoyé : ${e instanceof Error ? e.message : String(e)}` };
  }

  /* Au suivi du contact, comme tout e-mail parti du BO (« tout dans le suivi »). */
  const now = new Date().toISOString();
  await fetch(`${SB_URL}/rest/v1/rpc/bo_insert_doc`, {
    method: "POST", headers: H(), cache: "no-store",
    body: JSON.stringify({
      p_table: "bo_suivi",
      p_id: `app_${Date.now()}x${Math.floor(Math.random() * 1e12).toString().padStart(12, "0")}`,
      p_doc: {
        Type: "Manuel", AGENT: agentId ?? null, CONTACT: r.contact_id, IMMEUBLEs: [r.immeuble_id],
        Canals: ["Email"], notes: `E-mail envoyé automatiquement après sa réponse « intéressé » (${r.canal === "sms" ? "SMS" : "RCS"}) — objet : ${objet}`,
        date_start: now, "Created Date": now, "Modified Date": now, Statut: "Traité",
      },
    }),
  }).catch(() => undefined);
  return { a: to, objet, texte, envoye_le: now, pdf: !!piece };
}

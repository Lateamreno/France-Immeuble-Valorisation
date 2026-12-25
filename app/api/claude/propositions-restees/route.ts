import type { NextRequest } from "next/server";
import { jetonClaudeValide } from "@/lib/bo/claude-demandes";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Les dossiers jamais partis (MAV, 08/12) : jusqu'au 08/12, « Envoyer par
 * e-mail » dans « Biens à proposer » d'une recherche créait la proposition
 * sans envoyer l'e-mail. Les propositions concernées sont marquées
 * `mail_a_renvoyer` (à la main, après vérification) ; cette adresse les envoie
 * enfin, à la demande de MAV, depuis la boîte de l'agent qui les avait créées,
 * avec le message d'aujourd'hui (lien transfer.it, PDF joints, formule
 * d'appel) et copie dans ses « Envoyés ».
 *
 *   GET   ce qui partirait (aperçu, rien n'est envoyé)
 *   POST  { motif }  envoie, une fois : la marque est retirée après l'envoi
 *
 * Clé BO_CLAUDE_TOKEN. Claude n'envoie que sur une demande de MAV, citée dans
 * le motif (validation humaine du §7.1, donnée dans la conversation).
 */

type Doc = Record<string, unknown>;
const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "");

async function marquees(): Promise<{ id: string; data: Doc }[]> {
  const r = await fetch(
    `${SB_URL}/rest/v1/bo_proposition?data->>mail_a_renvoyer=eq.true&select=id,data&limit=200`,
    { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
  );
  if (!r.ok) throw new Error(`Lecture des propositions : ${r.status}`);
  return r.json();
}

async function preparer() {
  const [{ biensPourProposition, politesseDe }, { getAgents }, mc] = await Promise.all([
    import("@/lib/bo/actions"), import("@/lib/bubble/server"), import("@/lib/bo/mail-commercialisation"),
  ]);
  const props = await marquees();
  const agents = await getAgents().catch(() => []);
  const groupes = new Map<string, { acheteur: string; agentId: string; email: string; props: { id: string; data: Doc }[] }>();
  for (const p of props) {
    const acheteur = s(p.data.ACHETEUR), agentId = s(p.data["Created By"]), email = s(p.data.mail_adresse);
    const cle = `${acheteur}|${agentId}|${email}`;
    const g = groupes.get(cle) ?? { acheteur, agentId, email, props: [] };
    g.props.push(p);
    groupes.set(cle, g);
  }
  const out = [];
  for (const g of groupes.values()) {
    const agent = agents.find((a) => a.id === g.agentId);
    const biens = await biensPourProposition(g.props.map((p) => s(p.data.IMMEUBLE)));
    const signataire = agent ? { nom: agent.name, tel: agent.tel } : undefined;
    const politesse = await politesseDe(g.acheteur);
    /* Un texte écrit par l'agent lui-même (posé sur la proposition après
       relecture) l'emporte sur le message type. */
    const retenu = g.props.find((p) => s(p.data.mail_renvoi_texte))?.data;
    out.push({
      ...g,
      agentNom: agent?.name,
      objet: s(retenu?.mail_renvoi_objet) || mc.objetCommercialisationPlusieurs(biens.map((b) => b.mail)),
      message: s(retenu?.mail_renvoi_texte) || mc.avecPolitesse(
        mc.messageCommercialisationPlusieurs(biens.map((b) => ({ mail: b.mail, lien: b.lien })), signataire),
        politesse,
      ),
      /* Les dossiers sans lien d'abord : eux n'ont que la pièce jointe. */
      pieces: [...biens.filter((b) => !b.lien), ...biens.filter((b) => !!b.lien)]
        .flatMap((b) => (b.piece ? [{ ...b.piece, aLien: !!b.lien, bien: b.libelle }] : [])),
      sansLien: biens.filter((b) => !b.lien).map((b) => b.libelle),
      sansPiece: biens.filter((b) => !b.piece).map((b) => b.libelle),
    });
  }
  return out;
}

export async function GET(req: NextRequest) {
  if (!process.env.BO_CLAUDE_TOKEN) return Response.json({ ok: false, message: "BO_CLAUDE_TOKEN n'est pas posé côté BO." }, { status: 503 });
  if (!jetonClaudeValide(req.headers.get("authorization"))) return Response.json({ ok: false, message: "Jeton refusé." }, { status: 401 });
  const groupes = await preparer();
  if (req.nextUrl.searchParams.get("poids") === "1") {
    const { lirePiece } = await import("@/lib/bo/piece-dossier");
    const poids = [];
    for (const g of groupes) {
      for (const p of g.pieces) {
        const r = await lirePiece(p);
        poids.push({ a: g.email, piece: p.nom, bien: p.bien, octets: r.ok ? r.piece.contenu.length : null, erreur: r.ok ? undefined : r.message });
      }
    }
    return Response.json({ ok: true, poids });
  }
  return Response.json({
    ok: true,
    envois: groupes.map((g) => ({
      a: g.email, agent: g.agentNom ?? g.agentId, propositions: g.props.length,
      objet: g.objet, message: g.message, pieces: g.pieces.map((p) => p.nom), sansLien: g.sansLien, sansPiece: g.sansPiece,
    })),
  });
}

export async function POST(req: NextRequest) {
  if (!process.env.BO_CLAUDE_TOKEN) return Response.json({ ok: false, message: "BO_CLAUDE_TOKEN n'est pas posé côté BO." }, { status: 503 });
  if (!jetonClaudeValide(req.headers.get("authorization"))) return Response.json({ ok: false, message: "Jeton refusé." }, { status: 401 });
  const corps = (await req.json().catch(() => ({}))) as { motif?: string };
  if (!s(corps.motif)) return Response.json({ ok: false, message: "Un motif qui cite la demande de MAV est exigé." }, { status: 400 });

  const [{ envoyerPourAgent }, { lirePiece }] = await Promise.all([import("@/lib/bo/mail"), import("@/lib/bo/piece-dossier")]);
  const groupes = await preparer();
  const bilan: { a: string; ok: boolean; message?: string }[] = [];
  for (const g of groupes) {
    if (!g.email) { bilan.push({ a: "(sans adresse)", ok: false, message: "Pas d'adresse e-mail." }); continue; }
    try {
      /* 20 Mo de pièces au plus par e-mail : au-delà, les dossiers qui ont
         un lien transfer.it (cité dans le message) restent en lien seul. */
      const PLAFOND = 20 * 1024 * 1024;
      const attachments = [];
      const enLienSeul: string[] = [];
      let total = 0;
      for (const p of g.pieces) {
        const r = await lirePiece(p);
        if (!r.ok) throw new Error(r.message);
        if (total + r.piece.contenu.length > PLAFOND) {
          if (!p.aLien) throw new Error(`${p.bien} : pas de lien et plus de place pour son PDF.`);
          enLienSeul.push(p.bien);
          continue;
        }
        total += r.piece.contenu.length;
        attachments.push({ filename: r.piece.nom, content: r.piece.contenu, contentType: r.piece.type });
      }
      await envoyerPourAgent(g.agentId || undefined, {
        to: g.email, subject: g.objet, text: g.message,
        attachments: attachments.length ? attachments : undefined,
        copieEnvoyes: true, boiteObligatoire: true,
      });
      const maintenant = new Date().toISOString();
      for (const p of g.props) {
        await fetch(`${SB_URL}/rest/v1/rpc/bo_patch_doc`, {
          method: "POST",
          headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            p_table: "bo_proposition", p_id: p.id,
            p_patch: {
              mail_a_renvoyer: null,
              mail_subject: g.objet, mail_text: g.message,
              date_envoi_initiale: p.data.date_envoi ?? null,
              date_envoi: maintenant,
              mail_envoye_le: maintenant,
              mail_renvoi_motif: s(corps.motif),
              mail_renvoi_objet: null, mail_renvoi_texte: null,
              "Modified Date": maintenant,
            },
          }),
        });
      }
      bilan.push({ a: g.email, ok: true, message: `${attachments.length} PDF joints (${(total / 1048576).toFixed(1)} Mo)${enLienSeul.length ? ` ; en lien seul : ${enLienSeul.join(", ")}` : ""}` });
    } catch (e) {
      bilan.push({ a: g.email, ok: false, message: e instanceof Error ? e.message : "échec d'envoi" });
    }
  }
  return Response.json({ ok: bilan.every((b) => b.ok), bilan });
}

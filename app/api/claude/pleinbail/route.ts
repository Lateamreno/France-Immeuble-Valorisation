import type { NextRequest } from "next/server";
import { jetonClaudeValide } from "@/lib/bo/claude-demandes";
import { apercuAnnonce, synchroniserAnnonce } from "@/lib/bo/diffusion";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

/**
 * Les annonces Plein Bail en ligne, pour Claude (clé BO_CLAUDE_TOKEN).
 *
 *   GET ?faire=apercu          lecture seule : pour chaque annonce en ligne,
 *                              ce qui a changé depuis la dernière publication
 *                              et ce qui l'empêcherait.
 *   GET ?faire=resynchroniser  republie celles qui ont changé et que rien
 *                              n'empêche — le même geste qu'un enregistrement
 *                              de la fiche. Une annonce bloquée n'est PAS
 *                              retirée d'ici : elle est signalée.
 *
 * Né le 01/12 pour remettre le nouveau lien du barème d'honoraires sur les
 * annonces déjà en ligne (accord de MAV dans la conversation).
 */
export async function GET(req: NextRequest) {
  if (!process.env.BO_CLAUDE_TOKEN) return Response.json({ ok: false, message: "BO_CLAUDE_TOKEN n'est pas posé côté BO." }, { status: 503 });
  if (!jetonClaudeValide(req.headers.get("authorization"))) return Response.json({ ok: false, message: "Jeton refusé." }, { status: 401 });
  if (!SB_KEY) return Response.json({ ok: false, message: "Clé de service absente." }, { status: 503 });
  const faire = req.nextUrl.searchParams.get("faire") ?? "apercu";

  const r = await fetch(`${SB_URL}/rest/v1/bo_immeuble?select=id&data->>pb_publie_le=not.is.null&limit=500`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store",
  });
  if (!r.ok) return Response.json({ ok: false, message: `Lecture ${r.status}` }, { status: 502 });
  const ids = ((await r.json()) as { id: string }[]).map((x) => x.id);

  const lignes = [];
  for (const id of ids) {
    const a = await apercuAnnonce(id).catch((e) => ({ erreur: String(e) }) as const);
    if ("erreur" in a) { lignes.push({ id, erreur: a.erreur }); continue; }
    const bloque = a.blocages.map((b) => b.cle);
    const ligne: Record<string, unknown> = {
      id, statut: a.statut, ecart: a.ecart, blocages: bloque,
      bareme: a.charge?.prix.honoraires_bareme_url ?? null,
    };
    if (faire === "resynchroniser") {
      if (!a.ecart) ligne.fait = "rien à faire";
      else if (bloque.length || !a.statut) ligne.fait = "bloquée : non republiée, non retirée";
      else {
        const s = await synchroniserAnnonce(id).catch((e) => ({ ok: false as const, message: String(e) }));
        ligne.fait = s.ok ? "republiée" : `échec : ${"message" in s ? s.message : "?"}`;
      }
    }
    lignes.push(ligne);
  }
  return Response.json({ ok: true, faire, annonces: lignes.length, lignes });
}

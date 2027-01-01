import type { NextRequest } from "next/server";
import { jetonClaudeValide } from "@/lib/bo/claude-demandes";
import { carteGoogle, cartesConfigurees, projetDeLaCle, raisonEnClair } from "@/lib/bo/cartes";

export const dynamic = "force-dynamic";

/**
 * Diagnostic des cartes pour Claude (lecture seule, clé BO_CLAUDE_TOKEN) :
 * demande à Google les deux cartes d'un dossier et dit ce qu'il répond — le
 * code, le poids, le motif d'un refus. Ne rend ni la clé ni l'image.
 *
 *   GET ?lat=48.86&lon=2.35
 *   GET ?projet=1            le numéro du projet Google Cloud de la clé
 */
export async function GET(req: NextRequest) {
  if (!process.env.BO_CLAUDE_TOKEN) return Response.json({ ok: false, message: "BO_CLAUDE_TOKEN n'est pas posé côté BO." }, { status: 503 });
  if (!jetonClaudeValide(req.headers.get("authorization"))) return Response.json({ ok: false, message: "Jeton refusé." }, { status: 401 });
  const lat = Number(req.nextUrl.searchParams.get("lat") ?? NaN), lon = Number(req.nextUrl.searchParams.get("lon") ?? NaN);
  const vue = async (z: number, pin: string, w: number, h: number) => {
    const c = await carteGoogle({ lat, lon, z, w, h, pin });
    return c.ok ? { ok: true, type: c.type, octets: c.octets.length } : { ok: false, status: c.status, motif: c.motif, enClair: raisonEnClair(c.status, c.motif) };
  };
  if (req.nextUrl.searchParams.get("projet") === "1") return Response.json({ projet: await projetDeLaCle() });
  return Response.json({ configurees: cartesConfigurees(), region: await vue(5, "petit", 400, 460), quartier: await vue(15, "1", 560, 460) });
}

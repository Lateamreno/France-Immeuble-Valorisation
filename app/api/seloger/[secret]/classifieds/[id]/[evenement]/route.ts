// Les retours de SeLoger sur une annonce : changement de statut, adresse
// publique, note de qualité. SeLoger appelle l'adresse donnée à l'abonnement
// (`abonnerWebhook`), suivie de `/classifieds/<id>/statuses`, `/urlCallback`
// ou `/qualityscore`, et attend un 201.
//
// Leur documentation ne décrit ni signature ni clé pour ces appels : le
// secret est donc dans le chemin (`SELOGER_WEBHOOK_SECRET`), comparé en temps
// constant. Cette adresse ne sait qu'enregistrer ce que SeLoger dit d'une
// annonce que le BO lui a envoyée.
import { timingSafeEqual } from "node:crypto";
import { retourSeLoger } from "@/lib/bo/portails-serveur";

export const dynamic = "force-dynamic";

function secretValide(recu: string): boolean {
  const attendu = process.env.SELOGER_WEBHOOK_SECRET?.trim();
  if (!attendu || attendu.length < 16) return false;
  const a = Buffer.from(attendu);
  const b = Buffer.from(recu);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request, ctx: { params: Promise<{ secret: string; id: string; evenement: string }> }) {
  const { secret, id, evenement } = await ctx.params;
  if (!secretValide(secret)) return Response.json({ ok: false, message: "Adresse refusée." }, { status: 401 });
  if (!["statuses", "urlcallback", "qualityscore"].includes(evenement.toLowerCase()))
    return Response.json({ ok: false, message: "Événement inconnu." }, { status: 404 });
  const brut = await req.text();
  if (brut.length > 200_000) return Response.json({ ok: false, message: "Corps trop long." }, { status: 413 });
  let corps: unknown;
  try {
    corps = JSON.parse(brut);
  } catch {
    return Response.json({ ok: false, message: "JSON attendu." }, { status: 400 });
  }
  try {
    const r = await retourSeLoger(id, evenement, corps);
    return Response.json(r, { status: r.ok ? 201 : 400 });
  } catch (e) {
    console.error("[seloger] retour non rangé", { id, evenement, message: e instanceof Error ? e.message : String(e) });
    return Response.json({ ok: false, message: "Erreur interne." }, { status: 500 });
  }
}

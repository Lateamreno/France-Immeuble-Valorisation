// Leboncoin — ce qu'une annonce est devenue : en ligne (avec son adresse),
// modifiée, supprimée, refusée pour une raison technique, ou retirée par leur
// modération. Leur envoi est asynchrone : c'est ici, et seulement ici, qu'on
// apprend qu'une annonce « acceptée » n'est finalement pas passée.
//
// Adresse à donner à leur chef de projet. Deux façons d'authentifier l'appel
// (`retourAuthentique`) : la signature HMAC — clé d'API + nom de partenaire,
// aucun secret de plus — ou un jeton (`LBC_FEEDBACK_TOKEN`). Sans l'une des
// deux, l'appel est refusé. La même notification reçue deux fois écrit deux
// fois la même chose. Réponse au format qu'ils attendent : { result: { code, message } }.
import { retourAuthentique } from "@/lib/bo/leboncoin-serveur";
import { retourLeboncoin } from "@/lib/bo/portails-serveur";

export const dynamic = "force-dynamic";

const rendre = (code: number, message: string) => Response.json({ result: { code, message } }, { status: code });

export async function POST(req: Request) {
  const brut = await req.text();
  if (brut.length > 50_000) return rendre(400, "Bad value [body too large]");
  if (!retourAuthentique(req, brut)) return rendre(401, "Authentication problem");
  let corps: unknown;
  try {
    corps = JSON.parse(brut);
  } catch {
    return rendre(400, "Bad value [body is not JSON]");
  }
  if (!corps || typeof corps !== "object" || Array.isArray(corps)) return rendre(400, "Bad value [body]");
  try {
    const r = await retourLeboncoin(corps as Record<string, unknown>);
    return rendre(r.ok ? 200 : 400, r.message);
  } catch (e) {
    console.error("[leboncoin] retour non rangé", { message: e instanceof Error ? e.message : String(e) });
    return rendre(500, "Internal error, please retry");
  }
}

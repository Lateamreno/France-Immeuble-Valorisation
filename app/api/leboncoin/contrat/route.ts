// Leboncoin — activation ou résiliation de notre contrat de diffusion.
//
// Leboncoin appelle cette adresse (à donner à notre chargé de projet) quand
// le contrat démarre ou prend fin. C'est par là qu'arrive l'identifiant de
// notre compte (`user_id`) et le nombre d'annonces autorisées.
//
// Chaque appel est signé : `X-Auth-Hmac` = HMAC-SHA256(clé, `X-Auth-Date`),
// la clé étant `LBC_WEBHOOK_SECRET` s'ils en donnent une, sinon la clé d'API. 200 = reçu ; tout autre code fait renvoyer la notification.
import { rangerContrat, secretContrat, signatureContratValide } from "@/lib/bo/leboncoin-serveur";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!secretContrat()) return Response.json({ error: "Ni LBC_WEBHOOK_SECRET ni LBC_API_KEY ne sont posés côté BO." }, { status: 503 });
  if (!signatureContratValide(req.headers.get("x-auth-date"), req.headers.get("x-auth-hmac")))
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  /* La date signée ne doit pas être ancienne : une notification interceptée ne se rejoue pas des jours plus tard. */
  const date = Date.parse(`${(req.headers.get("x-auth-date") ?? "").replace(" ", "T")}Z`);
  if (!Number.isFinite(date) || Math.abs(Date.now() - date) > 24 * 3600_000) return Response.json({ error: "Signature périmée" }, { status: 401 });
  let corps: unknown;
  try {
    corps = JSON.parse((await req.text()).slice(0, 20_000));
  } catch {
    return Response.json({ error: "JSON attendu" }, { status: 400 });
  }
  if (!corps || typeof corps !== "object" || Array.isArray(corps)) return Response.json({ error: "Objet JSON attendu" }, { status: 400 });
  const r = await rangerContrat(corps as Record<string, unknown>);
  return r.ok ? Response.json({ status: "ok" }) : Response.json({ error: r.message }, { status: /Enregistrement|écrire/.test(r.message) ? 500 : 400 });
}

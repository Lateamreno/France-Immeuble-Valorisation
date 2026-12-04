// Leboncoin — un visiteur a répondu à l'une de nos annonces.
//
// Leboncoin envoie le contact ici (service annoncé pour le premier trimestre
// 2027), avec le jeton convenu : paramètre `accessToken` ou en-tête
// `x-api-key` (`LBC_LEADS_TOKEN`). Le contact devient une demande ouverte sur
// le bien, à traiter par l'agent, comme une demande de dossier du site.
//
// Leboncoin journalise le code et le corps de notre réponse tels quels : un
// refus dit toujours pourquoi, et un refus « métier » (4xx) ne se confond pas
// avec une panne (5xx).
import { jetonContactsValide, referenceContact } from "@/lib/bo/leboncoin-serveur";
import { immeubleDeReference } from "@/lib/bo/portails-serveur";
import { LeadInvalide, recevoirContactPortail } from "@/lib/bo/leads-site";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const T = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

export async function POST(req: Request) {
  if (!process.env.LBC_LEADS_TOKEN) return Response.json({ error: "LBC_LEADS_TOKEN n'est pas posé côté BO." }, { status: 503 });
  if (!jetonContactsValide(req)) return Response.json({ error: "Jeton refusé." }, { status: 401 });
  let b: Record<string, unknown>;
  try {
    const corps = JSON.parse((await req.text()).slice(0, 64_000)) as unknown;
    if (!corps || typeof corps !== "object" || Array.isArray(corps)) throw new Error("objet attendu");
    b = corps as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Corps illisible : objet JSON attendu." }, { status: 400 });
  }
  const email = T(b.email, 200);
  const listId = T(b.list_id, 60);
  if (!email) return Response.json({ error: "email is required" }, { status: 422 });
  if (!listId) return Response.json({ error: "list_id is required" }, { status: 422 });
  const partnerRef = T(b.partner_ref, 255);
  const bien = partnerRef ? await immeubleDeReference(partnerRef) : null;
  if (!bien) {
    return Response.json(
      { error: `Annonce inconnue du back-office France Immeuble : partner_ref « ${partnerRef ?? "absent"} » ne correspond à aucun bien.` },
      { status: 422 },
    );
  }
  try {
    const ref = referenceContact("leboncoin", [listId, b.user_id, email, b.event_datetime, T(b.message, 200)]);
    const r = await recevoirContactPortail("Leboncoin", ref, {
      bien,
      prenom: T(b.first_name, 80),
      nom: T(b.last_name, 80),
      email,
      telephone: T(b.phone, 40),
      message: T(b.message, 5000),
    });
    return Response.json({ status: "ok", deja: r.deja });
  } catch (e) {
    if (e instanceof LeadInvalide) return Response.json({ error: e.message }, { status: 422 });
    console.error("[leboncoin] contact non rangé", { message: e instanceof Error ? e.message : String(e) });
    return Response.json({ error: "Erreur interne du back-office : contact non enregistré, à renvoyer." }, { status: 500 });
  }
}

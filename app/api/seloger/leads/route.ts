// SeLoger — quelqu'un a répondu à l'une de nos annonces (ou a appelé son numéro).
//
// SeLoger n'envoie pas le contact ici : il l'ANNONCE (`leadId`), avec la clé
// que nous lui avons donnée à l'abonnement (`x-api-key`, `SELOGER_LEADS_KEY`).
// Le BO va alors lire le contact chez SeLoger avec son propre jeton, et le
// range comme une demande ouverte sur le bien, à traiter par l'agent.
//
// SeLoger ne tente que trois fois, à une minute d'écart : en cas d'échec ici,
// la relève du matin (`releverPortails`) rattrape le contact. Le même contact
// annoncé deux fois ne crée rien de plus.
import { cleContactsValide, contactSeLogerBrut } from "@/lib/bo/seloger-serveur";
import { rangerContactSeLoger } from "@/lib/bo/portails-serveur";
import { LeadInvalide } from "@/lib/bo/leads-site";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  if (!process.env.SELOGER_LEADS_KEY) return Response.json({ ok: false, message: "SELOGER_LEADS_KEY n'est pas posée côté BO." }, { status: 503 });
  if (!cleContactsValide(req.headers.get("x-api-key"))) return Response.json({ ok: false, message: "Clé refusée." }, { status: 401 });
  let leadId: string | undefined;
  try {
    const corps = JSON.parse((await req.text()).slice(0, 20_000)) as { leadId?: unknown };
    leadId = typeof corps?.leadId === "string" && /^[\w.:-]{1,120}$/.test(corps.leadId) ? corps.leadId : undefined;
  } catch { /* corps illisible : traité juste après */ }
  if (!leadId) return Response.json({ ok: false, message: "leadId attendu." }, { status: 400 });
  try {
    const lu = await contactSeLogerBrut(leadId);
    /* 404 : le contact n'est pas (ou plus) le nôtre ; inutile de le renvoyer. */
    if (!lu.ok && lu.status === 404) return Response.json({ ok: true, message: "Contact inconnu chez SeLoger : ignoré." });
    if (!lu.ok) return Response.json({ ok: false, message: `Lecture du contact impossible : ${lu.message}` }, { status: 502 });
    const r = await rangerContactSeLoger(lu.corps);
    return Response.json(r);
  } catch (e) {
    if (e instanceof LeadInvalide) return Response.json({ ok: true, message: `Non rangé : ${e.message}` });
    console.error("[seloger] contact non rangé", { leadId, message: e instanceof Error ? e.message : String(e) });
    return Response.json({ ok: false, message: "Erreur interne : contact non enregistré, la relève le reprendra." }, { status: 500 });
  }
}

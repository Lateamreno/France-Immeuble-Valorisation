// Diagnostic des portails d'annonces, pour Claude (jeton BO_CLAUDE_TOKEN).
//
//   GET ?seloger=1          les réglages lus et un essai d'authentification
//   GET ?seloger=essai      un aller-retour complet dans le BAC À SABLE de SeLoger,
//                           avec un immeuble fictif : créer, relire, statistiques,
//                           supprimer. Refusé si SELOGER_ENV vaut « production ».
//   GET ?seloger=releve     la relève du matin, tout de suite : statut, chiffres et
//                           contacts des annonces en ligne (lecture seule chez SeLoger).
//   GET ?seloger=abonner    abonne le BO aux retours de SeLoger (statuts, adresses,
//                           note de qualité, contacts). À ne lancer que sur demande de MAV.
//   GET ?lbc=verifier       Leboncoin sans rien publier : jeton, comptes rattachés, statistiques.
//   GET ?lbc=essai          une annonce fictive envoyée puis supprimée dans l'environnement
//                           de TEST de Leboncoin. Refusé si LBC_ENV vaut « production ».
//   GET ?im=<id>            l'annonce d'un bien telle qu'elle partirait, et sa
//                           conformité aux deux schémas. Lecture seule.
//   GET ?im=<id>&photos=1   dépose les photos prévues dans le seau public,
//                           vérifie qu'elles se téléchargent, puis les efface.
//
//   POST { im, portail, motif }  met à jour l'annonce d'ESSAI d'un bien (bac à sable
//                           de SeLoger, environnement de test de Leboncoin) : le
//                           même geste que « Mettre à jour » sur la fiche. Refusé
//                           en production, et pour un bien qui n'a pas déjà son
//                           annonce d'essai. Seulement sur demande de MAV, citée
//                           dans le motif (09/12 : « modifie les annonces »).
//
// Rien ici ne publie une annonce réelle.
import { jetonClaudeValide } from "@/lib/bo/claude-demandes";
import { adresseWebhook, annonceParIdentifiant, configSeLoger } from "@/lib/bo/seloger-serveur";
import { abonnerRetoursSeLoger, essaiLeboncoin, essaiSeLoger, retirerEssaiLeboncoin, verifierLeboncoin } from "@/lib/bo/portails-essai";
import { configLeboncoin } from "@/lib/bo/leboncoin-serveur";
import { preparerPortails, publier, releverPortails } from "@/lib/bo/portails-serveur";
import { deposerPhotos, effacerPhotos } from "@/lib/bo/photos-portails";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request) {
  if (!jetonClaudeValide(req.headers.get("authorization"))) return Response.json({ ok: false, message: "Jeton refusé." }, { status: 401 });
  const q = new URL(req.url).searchParams;

  if (q.get("seloger") === "essai") {
    /* ?type=BUILDING ou ?type=HOUSE&sous=house:MULTI_FAMILY_HOUSE : essayer un autre type de bien. */
    const t = q.get("type")?.trim().toUpperCase();
    const sous = q.get("sous")?.split(":");
    const type = t && /^[A-Z_]{2,40}$/.test(t)
      ? { estateType: t, ...(sous && sous.length === 2 && /^[a-zA-Z]{2,30}$/.test(sous[0]) && /^[A-Z_]{2,40}$/.test(sous[1]) ? { estateSubType: { [sous[0]]: sous[1] } } : {}) }
      : undefined;
    return Response.json(await essaiSeLoger(type));
  }
  if (q.get("lbc") === "verifier") return Response.json(await verifierLeboncoin());
  if (q.get("lbc") === "essai") return Response.json(await essaiLeboncoin());
  if (q.get("lbc") === "retirer-essai") return Response.json(await retirerEssaiLeboncoin());
  if (q.get("seloger") === "releve") return Response.json({ ok: true, ...(await releverPortails()) });
  if (q.get("seloger") === "abonner") return Response.json(await abonnerRetoursSeLoger());

  const im = q.get("im");
  if (im) {
    const prep = await preparerPortails(im);
    if (!prep) return Response.json({ ok: false, message: "Fiche introuvable." }, { status: 404 });
    let photos: unknown;
    if (q.get("photos") === "1") {
      const depot = await deposerPhotos(prep.plan);
      const lues = await Promise.all(depot.urls.map(async (u) => {
        const r = await fetch(u, { cache: "no-store" }).catch(() => null);
        return { longueurAdresse: u.length, status: r?.status ?? 0, type: r?.headers.get("content-type"), octets: r?.ok ? (await r.arrayBuffer()).byteLength : 0 };
      }));
      photos = { prevues: prep.plan.length, deposees: depot.urls.length, echecs: depot.echecs, lues, effacees: await effacerPhotos(im) };
    }
    return Response.json({
      ok: true,
      statutBien: prep.statutBien,
      droit: prep.droit,
      blocages: prep.blocages.map((b) => b.label),
      photos,
      portails: prep.portails.map((p) => ({
        portail: p.portail, branche: p.branche, blocage: p.blocage, env: p.env,
        coche: p.memoire.coche === true, publie: p.memoire.publie ?? null,
        type: p.envoi.type, conforme: p.envoi.conforme, erreurs: p.envoi.erreurs, manques: p.envoi.manques, remarques: p.envoi.remarques,
        photos: p.envoi.photos, photosEcartees: p.envoi.photosEcartees, resume: p.envoi.resume,
        ...(q.get("corps") === "1" ? { corps: p.corps } : {}),
      })),
    });
  }

  const cfg = configSeLoger();
  const lbc = await configLeboncoin();
  /* L'authentification s'éprouve par une lecture qui ne change rien. */
  const auth = cfg.branche ? await annonceParIdentifiant("FI:essai-branchement").then(() => "essayée (voir le journal en cas de refus)", (e) => String(e)) : "non essayée";
  return Response.json({
    ok: true,
    seloger: { branche: cfg.branche, env: cfg.env, manque: cfg.manque, reglages: cfg.reglages, webhook: adresseWebhook() ? "secret posé" : "SELOGER_WEBHOOK_SECRET absent", contacts: process.env.SELOGER_LEADS_KEY ? "clé posée" : "SELOGER_LEADS_KEY absente", authentification: auth },
    leboncoin: {
      branche: lbc.branche, env: lbc.env, identifiants: lbc.identifiants, manque: lbc.manque, blocage: lbc.blocage ?? null,
      compte: lbc.reglages.userId ? "connu" : "inconnu (LBC_USER_ID, ou webhook de contrat)",
      contrat: lbc.contrat ? { actif: lbc.contrat.actif, annonces: lbc.contrat.annonces, fin: lbc.contrat.fin } : null,
      agence: lbc.reglages.agence,
      webhookContrat: process.env.LBC_WEBHOOK_SECRET ? "secret posé" : "LBC_WEBHOOK_SECRET absent",
      contacts: process.env.LBC_LEADS_TOKEN ? "jeton posé" : "LBC_LEADS_TOKEN absent",
      lieu: lbc.reglages.lieu, typeImmeuble: lbc.reglages.typeImmeuble,
    },
  });
}

export async function POST(req: Request) {
  if (!jetonClaudeValide(req.headers.get("authorization"))) return Response.json({ ok: false, message: "Jeton refusé." }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { im?: string; portail?: string; motif?: string };
  if (!b.im || (b.portail !== "seloger" && b.portail !== "lbc")) return Response.json({ ok: false, message: "im et portail (seloger ou lbc) attendus." }, { status: 400 });
  if (!b.motif?.trim()) return Response.json({ ok: false, message: "Un motif qui cite la demande de MAV est exigé." }, { status: 400 });
  const prep = await preparerPortails(b.im);
  const p = prep?.portails.find((x) => x.portail === b.portail);
  if (!prep || !p) return Response.json({ ok: false, message: "Fiche introuvable." }, { status: 404 });
  if (p.env !== "sandbox") return Response.json({ ok: false, message: "Environnement de production : la mise à jour se fait sur la fiche, d'un clic." }, { status: 403 });
  if (!p.memoire.publie?.id || p.memoire.publie.retireLe) return Response.json({ ok: false, message: "Ce bien n'a pas d'annonce d'essai à mettre à jour." }, { status: 409 });
  const r = await publier(b.im, b.portail, "Claude (demande de MAV)");
  return Response.json(r);
}

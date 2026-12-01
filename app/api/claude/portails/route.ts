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
//   GET ?im=<id>            l'annonce d'un bien telle qu'elle partirait, et sa
//                           conformité aux deux schémas. Lecture seule.
//   GET ?im=<id>&photos=1   dépose les photos prévues dans le seau public,
//                           vérifie qu'elles se téléchargent, puis les efface.
//
// Rien ici ne publie une annonce réelle et rien n'écrit sur une fiche.
import { jetonClaudeValide } from "@/lib/bo/claude-demandes";
import { annonceSeLoger } from "@/lib/bo/seloger";
import {
  abonnerContacts, abonnerWebhook, adresseContacts, adresseWebhook, annonceParIdentifiant, configSeLoger, dernierStatut, envoyerAnnonce, statistiques, supprimerAnnonce, verifierAnnonce,
} from "@/lib/bo/seloger-serveur";
import { configLeboncoin } from "@/lib/bo/leboncoin-serveur";
import { preparerPortails, releverPortails } from "@/lib/bo/portails-serveur";
import { deposerPhotos, effacerPhotos } from "@/lib/bo/photos-portails";
import type { ChargeUtile } from "@/lib/diffusion";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Un immeuble qui n'existe pas : sert à éprouver le branchement sans toucher à un vrai bien. */
const FICTIF: ChargeUtile = {
  reference: "FI:essai-branchement",
  statut_cible: "online",
  bien: { ville: "Paris", code_postal: "75011", annee_construction: 1900 },
  prix: { prix_eur: 1_000_000, honoraires_charge: "vendeur", honoraires_bareme_url: "https://www.france-immeuble.fr/honoraires" },
  charges: {},
  travaux: {},
  contact: { nom: "Essai Branchement", telephone: "+33100000000", email: "essai@france-immeuble.fr" },
  lots: [
    { designation: "Lot 1", type_lot: "habitation_t2", etage: 1, surface_m2: 40, statut: "occupe", loyer_mensuel_hc: 1500, dpe_lot: "D" },
    { designation: "Lot 2", type_lot: "habitation_t2", etage: 2, surface_m2: 40, statut: "occupe", loyer_mensuel_hc: 1500, dpe_lot: "D" },
  ],
  photos: [],
};

async function essaiSeLoger() {
  const cfg = configSeLoger();
  if (!cfg.branche) return { ok: false, message: `SeLoger n'est pas branché (${cfg.manque.join(", ")}).` };
  if (cfg.env === "production") return { ok: false, message: "Essai refusé : SELOGER_ENV vaut « production ». L'essai ne tourne que dans le bac à sable." };
  const a = annonceSeLoger(
    FICTIF,
    { titre: "ESSAI DE BRANCHEMENT - ne pas publier", texte: "Annonce d'essai envoyée par le back-office France Immeuble pour vérifier le branchement technique. Elle ne correspond à aucun bien et sera supprimée dans la minute. ".repeat(2) },
    { photos: ["https://www.france-immeuble.fr/favicon.ico"], mandat: { numero: "ESSAI" }, reglages: cfg.reglages },
  );
  const etapes: Record<string, unknown> = { conforme: verifierAnnonce(a.corps) };
  const deja = await annonceParIdentifiant(a.identifiant);
  etapes.dejaLa = deja ?? null;
  const envoi = await envoyerAnnonce(a.corps, deja);
  etapes.envoi = envoi.ok ? { ok: true, status: envoi.status } : { ok: false, status: envoi.status, message: envoi.message, erreurs: envoi.erreurs };
  if (!envoi.ok) return { ok: false, etapes };
  await new Promise((r) => setTimeout(r, 3000));
  etapes.statut = (await dernierStatut(envoi.classifiedId)) ?? null;
  etapes.retrouvee = (await annonceParIdentifiant(a.identifiant)) === envoi.classifiedId;
  etapes.statistiques = await statistiques([a.identifiant]);
  const retrait = await supprimerAnnonce(envoi.classifiedId);
  etapes.retrait = retrait.ok ? { ok: true, status: retrait.status } : { ok: false, status: retrait.status, message: retrait.message };
  return { ok: retrait.ok, etapes };
}

export async function GET(req: Request) {
  if (!jetonClaudeValide(req.headers.get("authorization"))) return Response.json({ ok: false, message: "Jeton refusé." }, { status: 401 });
  const q = new URL(req.url).searchParams;

  if (q.get("seloger") === "essai") return Response.json(await essaiSeLoger());
  if (q.get("seloger") === "releve") return Response.json({ ok: true, ...(await releverPortails()) });
  if (q.get("seloger") === "abonner") {
    const [annonces, contacts] = [await abonnerWebhook(), await abonnerContacts()];
    const dire = (r: { ok: boolean; status: number; message?: string }) => (r.ok ? { ok: true, status: r.status } : { ok: false, status: r.status, message: r.message });
    return Response.json({ ok: annonces.ok && contacts.ok, annonces: dire(annonces), contacts: { ...dire(contacts), adresse: adresseContacts() } });
  }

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
      identifiants: lbc.identifiants, manque: lbc.manque, blocage: lbc.blocage,
      compte: lbc.reglages.userId ? "connu" : "inconnu (LBC_USER_ID, ou webhook de contrat)",
      contrat: lbc.contrat ? { actif: lbc.contrat.actif, annonces: lbc.contrat.annonces, fin: lbc.contrat.fin } : null,
      agence: lbc.reglages.agence,
      webhookContrat: process.env.LBC_WEBHOOK_SECRET ? "secret posé" : "LBC_WEBHOOK_SECRET absent",
      contacts: process.env.LBC_LEADS_TOKEN ? "jeton posé" : "LBC_LEADS_TOKEN absent",
    },
  });
}

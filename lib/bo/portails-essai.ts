// Leboncoin et SeLoger — les deux gestes de mise en service : éprouver le
// branchement dans le bac à sable, et abonner le BO aux retours du portail.
// Appelés depuis Réglages › Portails (direction) et depuis le diagnostic de
// Claude. Rien ici ne touche à une fiche ni ne publie une annonce réelle.
import "server-only";
import type { ChargeUtile } from "@/lib/diffusion";
import { annonceSeLoger } from "./seloger";
import { annonceLeboncoin, referenceLeboncoin } from "./leboncoin";
import { annonceAbsente, enTraitement } from "./portails-etat";
import {
  comptesActifsLeboncoin, configLeboncoin, envoyerAnnonceLeboncoin, jetonLeboncoin, statistiquesOuvertesLeboncoin, statutAnnonceLeboncoin,
  supprimerAnnonceLeboncoin, variablesLeboncoin, verifierAnnonceLeboncoin,
} from "./leboncoin-serveur";
import {
  abonnerContacts, abonnerWebhook, adresseContacts, annonceParIdentifiant, configSeLoger, dernierStatut, envoyerAnnonce, statistiques,
  supprimerAnnonce, verifierAnnonce,
} from "./seloger-serveur";

/** Un immeuble qui n'existe pas : sert à éprouver le branchement sans toucher à un vrai bien. */
const FICTIF: ChargeUtile = {
  reference: "FI:essai-branchement",
  statut_cible: "online",
  bien: { ville: "Paris", code_postal: "75011", annee_construction: 1900 },
  prix: { prix_eur: 1_000_000, honoraires_charge: "vendeur", honoraires_bareme_url: "https://www.france-immeuble.fr/nos-honoraires/" },
  charges: {},
  travaux: {},
  contact: { nom: "Essai Branchement", telephone: "+33100000000", email: "essai@france-immeuble.fr" },
  lots: [
    { designation: "Lot 1", type_lot: "habitation_t2", etage: 1, surface_m2: 40, statut: "occupe", loyer_mensuel_hc: 1500, dpe_lot: "D" },
    { designation: "Lot 2", type_lot: "habitation_t2", etage: 2, surface_m2: 40, statut: "occupe", loyer_mensuel_hc: 1500, dpe_lot: "D" },
  ],
  photos: [],
};

/**
 * `type` : essayer un autre type de bien que celui que le BO choisit (MAV,
 * 02/12 : « essaie un building » — la valeur qui range une annonce en
 * « Immeuble » sur seloger.com n'est pas documentée). Bac à sable seulement,
 * annonce fictive, retirée à la fin comme les autres essais.
 */
export async function essaiSeLoger(type?: { estateType: string; estateSubType?: Record<string, string> }): Promise<{ ok: boolean; message?: string; etapes?: Record<string, unknown> }> {
  const cfg = configSeLoger();
  if (!cfg.branche) return { ok: false, message: `SeLoger n'est pas branché (${cfg.manque.join(", ")}).` };
  if (cfg.env === "production") return { ok: false, message: "Essai refusé : SELOGER_ENV vaut « production ». L'essai ne tourne que dans le bac à sable." };
  const a = annonceSeLoger(
    FICTIF,
    { titre: "ESSAI DE BRANCHEMENT - ne pas publier", texte: "Annonce d'essai envoyée par le back-office France Immeuble pour vérifier le branchement technique. Elle ne correspond à aucun bien et sera supprimée dans la minute. ".repeat(2) },
    { photos: ["https://www.france-immeuble.fr/favicon.ico"], mandat: { numero: "ESSAI" }, reglages: cfg.reglages },
  );
  if (type) {
    const data = (a.corps.data ?? a.corps) as Record<string, unknown>;
    data.estateType = type.estateType;
    if (type.estateSubType) data.estateSubType = type.estateSubType;
    else delete data.estateSubType;
  }
  const etapes: Record<string, unknown> = { type: type ?? "celui du BO", conforme: verifierAnnonce(a.corps) };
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


/** Abonne le BO aux retours de SeLoger : statuts, adresses publiques et note de qualité d'un côté, contacts de l'autre. */
export async function abonnerRetoursSeLoger() {
  const [annonces, contacts] = [await abonnerWebhook(), await abonnerContacts()];
  const dire = (r: { ok: boolean; status: number; message?: string }) => (r.ok ? { ok: true, status: r.status } : { ok: false, status: r.status, message: r.message });
  return { ok: annonces.ok && contacts.ok, annonces: dire(annonces), contacts: { ...dire(contacts), adresse: adresseContacts() } };
}

export type EssaiLeboncoin = { ok: boolean; message: string; details: string[] };

/**
 * Vérifie le branchement Leboncoin SANS rien publier : un jeton d'accès, la
 * liste des comptes que Leboncoin nous rattache, et l'ouverture des
 * statistiques. Si les identifiants du jeton ne sont pas posés, le BO les
 * demande à Leboncoin avec la clé d'API — c'est leur procédure — et les garde.
 */
export async function verifierLeboncoin(): Promise<EssaiLeboncoin> {
  const cfg = await configLeboncoin();
  const env = cfg.env === "production" ? "production" : "environnement de test";
  if (cfg.identifiants === "aucun") return { ok: false, message: cfg.blocage ?? "Leboncoin n'est pas branché.", details: [] };
  const j = await jetonLeboncoin();
  if ("message" in j) {
    const v = variablesLeboncoin();
    const vues = v.filter((x) => x.posee).map((x) => x.nom);
    const absentes = v.filter((x) => !x.posee).map((x) => x.nom);
    return {
      ok: false, message: `Pas de jeton d'accès (${env}).`,
      details: [j.message, `Variables vues par ce déploiement : ${vues.join(", ") || "aucune"}.${absentes.length ? ` Absentes : ${absentes.join(", ")}.` : ""} Une variable ajoutée dans Vercel n'est vue qu'après un nouveau déploiement.`],
    };
  }
  const details = [`Jeton d'accès obtenu (${env}).`];
  const comptes = await comptesActifsLeboncoin();
  const userId = cfg.reglages.userId;
  if (!comptes.ok) details.push(`Comptes rattachés : ${comptes.message}`);
  else details.push(`Comptes que Leboncoin nous rattache : ${comptes.corps.length}${userId ? ` — le nôtre ${comptes.corps.includes(userId) ? "en fait partie" : "N'EN FAIT PAS PARTIE : le contrat de diffusion n'est pas actif pour ce compte"}` : ""}.`);
  if (userId) {
    const stats = await statistiquesOuvertesLeboncoin(userId);
    details.push(`Statistiques : ${stats === true ? "ouvertes sur ce compte" : stats === false ? "pas ouvertes sur ce compte (à demander à Leboncoin)" : "pas de réponse"}.`);
  } else {
    details.push("Compte de l'agence inconnu (LBC_USER_ID).");
  }
  const actif = comptes.ok && !!userId && comptes.corps.includes(userId);
  return { ok: actif, message: actif ? "Le branchement Leboncoin répond." : "Le jeton est bon, mais tout n'est pas en place.", details };
}

/**
 * Un aller-retour dans l'environnement de TEST de Leboncoin : une annonce
 * fictive envoyée, relue, puis supprimée. Refusé si LBC_ENV vaut « production ».
 */
export async function essaiLeboncoin(): Promise<EssaiLeboncoin> {
  const cfg = await configLeboncoin();
  if (!cfg.branche) return { ok: false, message: cfg.blocage ?? "Leboncoin n'est pas branché.", details: [] };
  if (cfg.env === "production") return { ok: false, message: "Essai refusé : LBC_ENV vaut « production ». L'essai ne tourne que dans l'environnement de test.", details: [] };
  const a = annonceLeboncoin(
    FICTIF,
    { titre: "ESSAI DE BRANCHEMENT - ne pas publier", texte: "Annonce d'essai envoyée par le back-office France Immeuble pour vérifier le branchement technique. Elle ne correspond à aucun bien et sera supprimée dans la minute." },
    { photos: ["https://www.france-immeuble.fr/favicon.ico"], mandat: { numero: "ESSAI" }, reglages: cfg.reglages },
  );
  const v = verifierAnnonceLeboncoin(a.corps);
  const details = [`Format : ${v.conforme ? "conforme" : `refusé — ${v.erreurs.slice(0, 3).join(" ; ")}`}`];
  if (!v.conforme) return { ok: false, message: "L'annonce d'essai n'est pas au format de Leboncoin.", details };
  const envoi = await envoyerAnnonceLeboncoin(a.corps, false);
  details.push(`Envoi : ${envoi.ok ? "accepté" : `refusé (${envoi.status}) — ${envoi.message}`}`);
  if (!envoi.ok) return { ok: false, message: "Leboncoin a refusé l'annonce d'essai.", details };
  await new Promise((r) => setTimeout(r, 3000));
  const statut = await statutAnnonceLeboncoin(a.reference);
  details.push(`Statut relu : ${statut?.status ?? "pas encore de statut (le traitement est asynchrone)"}`);
  /* La mise à jour : le même corps, par la route de modification. */
  const maj = await envoyerAnnonceLeboncoin(a.corps, true);
  details.push(`Mise à jour : ${maj.ok ? "acceptée" : `refusée (${maj.status}) — ${maj.message}`}`);
  /* Leboncoin refuse toute action sur une annonce qu'il traite encore : on
     laisse passer quelques secondes, trois fois, avant de conclure. */
  let retrait = await supprimerAnnonceLeboncoin(cfg.reglages.userId ?? "", a.reference);
  for (let i = 0; i < 3 && !retrait.ok && enTraitement(retrait.message); i++) {
    await new Promise((r) => setTimeout(r, 6000));
    retrait = await supprimerAnnonceLeboncoin(cfg.reglages.userId ?? "", a.reference);
  }
  if (!retrait.ok && enTraitement(retrait.message)) {
    details.push("Retrait : refusé pour l'instant — Leboncoin traite encore l'annonce d'essai.");
    return {
      ok: maj.ok,
      message: "L'envoi et la mise à jour passent. Le retrait est refusé tant que Leboncoin traite l'annonce : cliquez « Retirer l'annonce d'essai » dans quelques minutes.",
      details,
    };
  }
  details.push(`Retrait : ${retrait.ok ? "accepté" : `refusé (${retrait.status}) — ${retrait.message}`}`);
  return { ok: retrait.ok, message: retrait.ok ? "L'envoi vers Leboncoin fonctionne : annonce d'essai acceptée puis supprimée, dans l'environnement de test." : "L'annonce d'essai est partie mais n'a pas pu être supprimée.", details };
}

/** Retire l'annonce d'essai restée dans l'environnement de test (retrait refusé pendant son traitement). */
export async function retirerEssaiLeboncoin(): Promise<EssaiLeboncoin> {
  const cfg = await configLeboncoin();
  if (!cfg.branche || !cfg.reglages.userId) return { ok: false, message: cfg.blocage ?? "Leboncoin n'est pas branché.", details: [] };
  if (cfg.env === "production") return { ok: false, message: "Refusé : LBC_ENV vaut « production ». L'annonce d'essai n'existe que dans l'environnement de test.", details: [] };
  const reference = referenceLeboncoin(FICTIF.reference);
  const r = await supprimerAnnonceLeboncoin(cfg.reglages.userId, reference);
  if (r.ok) return { ok: true, message: "Annonce d'essai retirée de l'environnement de test.", details: [] };
  if (r.status === 404 || annonceAbsente(r.message)) return { ok: true, message: "Aucune annonce d'essai chez Leboncoin : rien à retirer.", details: [] };
  return {
    ok: false,
    message: enTraitement(r.message) ? "Leboncoin traite encore l'annonce d'essai : réessayez dans quelques minutes." : "Leboncoin n'a pas retiré l'annonce d'essai.",
    details: [`Réponse (${r.status}) : ${r.message}`],
  };
}

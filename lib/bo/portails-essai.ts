// Leboncoin et SeLoger — les deux gestes de mise en service : éprouver le
// branchement dans le bac à sable, et abonner le BO aux retours du portail.
// Appelés depuis Réglages › Portails (direction) et depuis le diagnostic de
// Claude. Rien ici ne touche à une fiche ni ne publie une annonce réelle.
import "server-only";
import type { ChargeUtile } from "@/lib/diffusion";
import { annonceSeLoger } from "./seloger";
import {
  abonnerContacts, abonnerWebhook, adresseContacts, annonceParIdentifiant, configSeLoger, dernierStatut, envoyerAnnonce, statistiques,
  supprimerAnnonce, verifierAnnonce,
} from "./seloger-serveur";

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

export async function essaiSeLoger(): Promise<{ ok: boolean; message?: string; etapes?: Record<string, unknown> }> {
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


/** Abonne le BO aux retours de SeLoger : statuts, adresses publiques et note de qualité d'un côté, contacts de l'autre. */
export async function abonnerRetoursSeLoger() {
  const [annonces, contacts] = [await abonnerWebhook(), await abonnerContacts()];
  const dire = (r: { ok: boolean; status: number; message?: string }) => (r.ok ? { ok: true, status: r.status } : { ok: false, status: r.status, message: r.message });
  return { ok: annonces.ok && contacts.ok, annonces: dire(annonces), contacts: { ...dire(contacts), adresse: adresseContacts() } };
}

"use server";

/* Actions de la messagerie : réglage d'une boîte, et gestes du client mail.
 *
 * Tout passe par le serveur : le mot de passe d'une boîte ne descend jamais
 * dans le navigateur, et aucune de ces fonctions ne rend un secret.
 */

import { revalidatePath } from "next/cache";
import { boiteDe, type Boite } from "@/lib/mails/boites";
import { chiffrementDisponible, chiffrer } from "@/lib/mails/coffre";
import {
  deplacer, envoisAilleurs, envoyerDepuis, lireMessage, listerMessages, marquerLus, marquerRepondu, rapatrierEnvois,
  telechargerPiece, messageClair, verifier, type EnvoisAilleurs, type RoleDossier,
} from "@/lib/mails/client";
import { estMav, peutOuvrirBoite } from "@/lib/auth/comptes";
import { getAgents } from "@/lib/bubble/server";
import { CLE_VERSION, VERSION_DOSSIERS } from "@/lib/mails/dossiers";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function ecrire(chemin: string, init: RequestInit) {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente.");
  const res = await fetch(`${SB_URL}/rest/v1/${chemin}`, {
    ...init,
    headers: {
      apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": "application/json", Prefer: "return=representation",
      ...(init.headers as Record<string, string> | undefined),
    },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Écriture ${res.status} : ${(await res.text()).slice(0, 200)}`);
  const t = await res.text();
  return t ? (JSON.parse(t) as Record<string, unknown>[]) : [];
}

/* Résoudre la boîte, c'est lire la table des agents, lire la table des boîtes
   et déchiffrer un mot de passe. Trois fois rien, mais à CHAQUE geste — ouvrir
   un message, marquer lu, changer de dossier — ça s'ajoutait à l'attente. Les
   réglages ne changent pas toutes les secondes : on garde le résultat une
   minute, et on l'oublie dès qu'une boîte est modifiée. */
const BOITES = new Map<string, { b: Boite; le: number }>();
const BOITE_MS = 60_000;

const PAS_LA_VOTRE = "Ce n'est pas votre boîte e-mail.";

/** Refuse tout geste sur la boîte d'un collègue (MAV, 02/12). */
async function garder(agentId: string) {
  if (!(await peutOuvrirBoite(agentId))) throw new Error(PAS_LA_VOTRE);
}

/**
 * Régler une boîte — adresse, serveurs, mot de passe — ou la débrancher : à
 * Marc-Antoine seul (MAV, 03/12 : « pour les e-mails je préfère pas, car je
 * veux avoir accès à leurs e-mails tout le temps »). Un agent lit, range,
 * écrit et vérifie SA boîte ; il n'en change pas le mot de passe.
 */
const REGLAGE_MAV = "Seul Marc-Antoine règle les boîtes e-mail. Si le mot de passe de votre boîte a changé, prévenez-le.";
async function garderReglage() {
  if (!(await estMav())) throw new Error(REGLAGE_MAV);
}

/** La boîte de l'agent, résolue avec les agents connus — si la personne
 *  connectée a le droit de l'ouvrir. Tous les gestes passent par ici. */
async function boite(agentId: string): Promise<Boite> {
  await garder(agentId);
  const garde = BOITES.get(agentId);
  if (garde && Date.now() - garde.le < BOITE_MS) return garde.b;
  const agents = await getAgents().catch(() => []);
  const b = await boiteDe(agentId, agents);
  if (!b) throw new Error("Aucune boîte e-mail configurée pour cet agent.");
  BOITES.set(agentId, { b, le: Date.now() });
  return b;
}

/* ------------------------------------------------------- réglage --- */

export type Reglage = {
  agentId: string;
  adresse: string;
  nomAffiche?: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  /** Vide = on garde le mot de passe déjà enregistré. */
  motDePasse?: string;
  /** Identifiant de connexion s'il diffère de l'adresse. */
  identifiant?: string;
};

/**
 * Vérifie une boîte SANS rien enregistrer.
 *
 * L'ordre compte : on ne veut pas stocker des identifiants qu'on n'a pas
 * essayés, sinon l'agent croit sa boîte branchée et découvre le contraire au
 * premier message.
 */
export async function verifierBoite(r: Reglage) {
  if (!(await peutOuvrirBoite(r.agentId))) return { ok: false as const, erreur: PAS_LA_VOTRE };
  /* Essayer un autre mot de passe, c'est déjà régler la boîte. */
  if (r.motDePasse && !(await estMav())) return { ok: false as const, erreur: REGLAGE_MAV };
  if (!r.motDePasse) {
    /* Sans mot de passe neuf, on teste celui déjà en base. */
    try {
      return await verifier(await boite(r.agentId));
    } catch (e) {
      return { ok: false as const, erreur: e instanceof Error ? e.message : String(e) };
    }
  }
  const essai: Boite = {
    agentId: r.agentId,
    adresse: r.adresse,
    nomAffiche: r.nomAffiche,
    imap: { host: r.imapHost, port: r.imapPort, user: r.identifiant || r.adresse, pass: r.motDePasse },
    smtp: { host: r.smtpHost, port: r.smtpPort, user: r.identifiant || r.adresse, pass: r.motDePasse },
    origine: "base",
  };
  try {
    return await verifier(essai);
  } catch (e) {
    return { ok: false as const, erreur: messageClair(e) };
  }
}

/**
 * Enregistre une boîte — après l'avoir vérifiée. Le mot de passe est chiffré ;
 * il n'est jamais relu par l'écran, seulement par le serveur au moment de se
 * connecter.
 */
export async function enregistrerBoite(r: Reglage) {
  await garder(r.agentId);
  await garderReglage();
  if (r.motDePasse && !chiffrementDisponible()) {
    throw new Error(
      "MAIL_CRYPTO_KEY absente : impossible de chiffrer le mot de passe, donc impossible de l'enregistrer.",
    );
  }
  const v = await verifierBoite(r);
  if (!v.ok) throw new Error(v.erreur);

  /* On mémorise les chemins réels des dossiers découverts : ça évite un LIST
     à chaque affichage, et « Éléments envoyés » n'est pas devinable. */
  const dossiers: Record<string, string> = { ...v.retenus };

  const ligne: Record<string, unknown> = {
    agent_id: r.agentId,
    adresse: r.adresse,
    nom_affiche: r.nomAffiche ?? null,
    imap_host: r.imapHost, imap_port: r.imapPort, imap_user: r.identifiant || r.adresse,
    smtp_host: r.smtpHost, smtp_port: r.smtpPort, smtp_user: r.identifiant || r.adresse,
    dossiers: { ...dossiers, [CLE_VERSION]: VERSION_DOSSIERS },
    actif: true,
    derniere_ok: new Date().toISOString(),
    derniere_erreur: null,
    maj_le: new Date().toISOString(),
  };
  if (r.motDePasse) ligne.secret_imap = chiffrer(r.motDePasse);
  /* Les réglages changent : ce qu'on gardait en mémoire est périmé. */
  BOITES.delete(r.agentId);

  await ecrire("fi_boite_agent?on_conflict=agent_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify([ligne]),
  });
  revalidatePath("/mails");
  revalidatePath("/mails/reglages");
  return { ok: true as const, dossiers };
}

/* Les envois que le BO a rangés dans le mauvais dossier (MAV, 19/11/26) : on
   les compte à l'ouverture du réglage, on les déplace sur un clic. Chacun le
   fait pour SA boîte ; Marc-Antoine pour toutes. */
const peutToucher = peutOuvrirBoite;

/** Depuis quand la boîte est branchée au BO : avant, rien n'est de son fait. */
async function brancheeDepuis(agentId: string): Promise<Date> {
  const repli = new Date(Date.now() - 183 * 86_400_000);
  if (!SB_KEY) return repli;
  const res = await fetch(`${SB_URL}/rest/v1/fi_boite_agent?select=cree_le&agent_id=eq.${encodeURIComponent(agentId)}&limit=1`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store",
  }).catch(() => null);
  const l = res?.ok ? ((await res.json()) as { cree_le: string | null }[])[0] : undefined;
  return l?.cree_le ? new Date(l.cree_le) : repli;
}

export async function envoisAilleursBoite(agentId: string): Promise<
  { ok: true; lots: EnvoisAilleurs[]; depuis: string } | { ok: false; erreur: string }
> {
  if (!(await peutToucher(agentId))) return { ok: false, erreur: "Ce n'est pas votre boîte." };
  try {
    const depuis = await brancheeDepuis(agentId);
    return { ok: true, lots: await envoisAilleurs(await boite(agentId), depuis), depuis: depuis.toISOString() };
  } catch (e) {
    return { ok: false, erreur: messageClair(e) };
  }
}

export async function rapatrierEnvoisBoite(agentId: string): Promise<{ ok: boolean; message: string }> {
  if (!(await peutToucher(agentId))) return { ok: false, message: "Ce n'est pas votre boîte." };
  try {
    const r = await rapatrierEnvois(await boite(agentId), await brancheeDepuis(agentId));
    revalidatePath("/mails");
    return {
      ok: true,
      message: r.deplaces
        ? `${r.deplaces} message${r.deplaces > 1 ? "s déplacés" : " déplacé"} dans « ${r.vers} », pièces jointes comprises.`
        : "Rien à déplacer.",
    };
  } catch (e) {
    return { ok: false, message: messageClair(e) };
  }
}

export async function supprimerBoite(agentId: string) {
  await garder(agentId);
  await garderReglage();
  BOITES.delete(agentId);
  await ecrire(`fi_boite_agent?agent_id=eq.${encodeURIComponent(agentId)}`, { method: "DELETE" });
  revalidatePath("/mails");
  revalidatePath("/mails/reglages");
}

/* --------------------------------------------------- gestes mail --- */

export async function chargerDossier(agentId: string, role: RoleDossier, depuis = 0) {
  try {
    return { ok: true as const, page: await listerMessages(await boite(agentId), role, depuis) };
  } catch (e) {
    return { ok: false as const, erreur: messageClair(e) };
  }
}

export async function ouvrirMessage(
  agentId: string, role: RoleDossier, uid: number, marquerLu = true,
) {
  try {
    return { ok: true as const, message: await lireMessage(await boite(agentId), role, uid, marquerLu) };
  } catch (e) {
    return { ok: false as const, erreur: messageClair(e) };
  }
}

/* Pas de `revalidatePath` ici ni au déplacement : l'écran met sa liste à jour
   lui-même, et refaire toute la page à chaque clic était une seconde perdue
   pour rien. */
export async function basculerLu(agentId: string, role: RoleDossier, uids: number[], lu: boolean) {
  await marquerLus(await boite(agentId), role, uids, lu);
}

export async function deplacerMessages(
  agentId: string, role: RoleDossier, uids: number[], vers: RoleDossier,
) {
  await deplacer(await boite(agentId), role, uids, vers);
}

/** Une pièce jointe d'un message reçu, en base64 pour traverser l'action
 *  serveur (retour #480). Plafonnée à 25 Mo côté boîte. */
export async function pieceJointe(agentId: string, role: RoleDossier, uid: number, part: string) {
  const p = await telechargerPiece(await boite(agentId), role, uid, part);
  if (!p) return null;
  return { nom: p.nom, type: p.type, base64: p.contenu.toString("base64") };
}

export async function repondre(agentId: string, m: {
  to: string;
  cc?: string;
  objet: string;
  texte: string;
  /** Le message auquel on répond : son identifiant fait le fil. */
  inReplyTo?: string;
  references?: string[];
  /** Pour poser le chevron « répondu » sur l'original. */
  role?: RoleDossier;
  uid?: number;
  /** Les fichiers ajoutés à la main (MAV, 08/12). */
  ajouts?: { nom: string; path: string }[];
}) {
  const b = await boite(agentId);
  let pieces: { filename: string; content: Buffer; contentType?: string }[] | undefined;
  if (m.ajouts?.length) {
    const { lirePiecesJointes } = await import("./pieces-jointes");
    const r = await lirePiecesJointes(m.ajouts);
    if (!r.ok) throw new Error(r.message);
    pieces = r.attachments;
  }
  const envoi = await envoyerDepuis(b, {
    to: m.to, cc: m.cc, objet: m.objet, texte: m.texte,
    inReplyTo: m.inReplyTo, references: m.references, pieces,
  });
  if (m.role && m.uid) await marquerRepondu(b, m.role, m.uid);
  revalidatePath("/mails");
  return envoi;
}

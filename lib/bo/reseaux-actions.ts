"use server";

// Réseaux sociaux — ce que l'écran demande au serveur. Tout le travail est
// dans `reseaux-serveur.ts`. Rien ne part sans le clic d'une personne
// connectée ; connecter ou débrancher un réseau : MAV seul.

import { revalidatePath } from "next/cache";
import { authActive, compteCourant, estMav } from "@/lib/auth/comptes";
import { RESEAUX, type Reseau } from "./reseaux";
import { oublierConnexion, type Plateforme } from "./reseaux-connexion";
import {
  branchements, ecrireReseau, preparerReseaux, publierReseau, retirerReseau,
  type Branchement, type PreparationReseaux, type ResultatReseau,
} from "./reseaux-serveur";

const connu = (r: Reseau) => r in RESEAUX;

async function qui(): Promise<{ ok: true; nom?: string } | { ok: false; message: string }> {
  const c = await compteCourant();
  if (c) return { ok: true, nom: c.email };
  return authActive() ? { ok: false, message: "Connexion requise." } : { ok: true };
}

export async function apercuReseaux(immeubleId: string): Promise<{ ok: true; prep: PreparationReseaux } | { ok: false; message: string }> {
  const prep = await preparerReseaux(immeubleId);
  return prep ? { ok: true, prep } : { ok: false, message: "Fiche introuvable." };
}

export async function cocherReseau(immeubleId: string, reseau: Reseau, coche: boolean) {
  if (!connu(reseau)) return { ok: false as const, message: "Réseau inconnu." };
  const q = await qui();
  if (!q.ok) return q;
  await ecrireReseau(immeubleId, reseau, (m) => ({ ...m, coche }));
  revalidatePath(`/bien/${immeubleId}`);
  return { ok: true as const };
}

/** Garde le texte retouché ; vide, on revient au texte calculé depuis la fiche. */
export async function enregistrerTexteReseau(immeubleId: string, reseau: Reseau, texte: string) {
  if (!connu(reseau)) return { ok: false as const, message: "Réseau inconnu." };
  const q = await qui();
  if (!q.ok) return q;
  const t = texte.trim();
  if (t.length > RESEAUX[reseau].texteMax) return { ok: false as const, message: `Le texte dépasse ${RESEAUX[reseau].texteMax} caractères.` };
  await ecrireReseau(immeubleId, reseau, (m) => ({ ...m, texte: t || undefined }));
  revalidatePath(`/bien/${immeubleId}`);
  return { ok: true as const };
}

/** LE clic qui publie. */
export async function publierSurReseau(immeubleId: string, reseau: Reseau): Promise<ResultatReseau> {
  if (!connu(reseau)) return { ok: false, message: "Réseau inconnu." };
  const q = await qui();
  if (!q.ok) return q;
  const r = await publierReseau(immeubleId, reseau, q.nom);
  revalidatePath(`/bien/${immeubleId}`);
  return r;
}

export async function retirerDeReseau(immeubleId: string, reseau: Reseau, motif: string): Promise<ResultatReseau> {
  if (!connu(reseau)) return { ok: false, message: "Réseau inconnu." };
  const q = await qui();
  if (!q.ok) return q;
  const r = await retirerReseau(immeubleId, reseau, motif.trim().slice(0, 200) || "retiré à la main", q.nom);
  revalidatePath(`/bien/${immeubleId}`);
  return r;
}

/** Réglages › Réseaux sociaux : où en est chaque branchement. */
export async function etatReseaux(): Promise<{ ok: true; etat: Record<Reseau, Branchement>; mav: boolean } | { ok: false; message: string }> {
  return { ok: true, etat: await branchements(), mav: await estMav() };
}

/** Débrancher Meta ou LinkedIn : MAV seul. Les publications faites restent en ligne. */
export async function debrancherReseau(p: Plateforme): Promise<{ ok: boolean; message: string }> {
  if (!(await estMav())) return { ok: false, message: "Seul Marc-Antoine connecte ou débranche les réseaux sociaux." };
  if (p !== "meta" && p !== "linkedin") return { ok: false, message: "Réseau inconnu." };
  await oublierConnexion(p);
  revalidatePath("/reglages");
  return { ok: true, message: p === "meta" ? "Facebook et Instagram débranchés." : "LinkedIn débranché." };
}

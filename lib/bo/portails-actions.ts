"use server";

// Leboncoin et SeLoger — ce que l'écran demande au serveur.
//
// Ce fichier ne porte que les gestes ; tout le travail est dans
// `portails-serveur.ts`. Rien ne part sans le clic d'une personne connectée.

import { revalidatePath } from "next/cache";
import type { Blocage } from "@/lib/diffusion";
import { authActive, compteCourant } from "@/lib/auth/comptes";
import { PORTAILS, type AnnoncePortail, type Portail } from "./portails";
import { enLigne, lectureNote, libelleStatut, tauxContact, type PublicationPortail, type TonEtat } from "./portails-etat";
import { actualiser, ecrireMemoire, preparerPortails, publier, retirer, type Envoi, type ResultatPortail } from "./portails-serveur";

export type ApercuPortail = {
  portail: Portail;
  nom: string;
  sous: string;
  coche: boolean;
  /** Le portail peut-il recevoir un envoi, et sinon pourquoi. */
  branche: boolean;
  blocage?: string;
  env?: "sandbox" | "production";
  /** L'annonce calculée depuis la fiche. */
  auto: AnnoncePortail;
  /** Ce que l'agent a retouché, s'il l'a fait : c'est cela qui partira. */
  titre?: string;
  texte?: string;
  titreMax: number;
  texteMax: number;
  /** L'annonce au format du portail : ce qui part, ce qui manque, sa conformité. */
  envoi: Envoi;
  /** Ce que l'annonce est devenue chez le portail. */
  publication?: PublicationPortail;
  etat: { libelle: string; ton: TonEtat };
  enLigne: boolean;
  /** La fiche a changé depuis le dernier envoi. */
  ecart: boolean;
  note?: { libelle: string; ton: TonEtat };
  tauxContact?: number;
};

export type ApercuPortails =
  | { ok: false; message: string }
  | { ok: true; blocages: Blocage[]; droit: { ok: boolean; motif?: string }; photo: boolean; portails: ApercuPortail[] };

export async function apercuPortails(immeubleId: string): Promise<ApercuPortails> {
  const prep = await preparerPortails(immeubleId);
  if (!prep) return { ok: false, message: "Fiche introuvable." };
  return {
    ok: true,
    blocages: prep.blocages,
    droit: prep.droit,
    photo: prep.photo,
    portails: prep.portails.map((p) => {
      const publie = p.memoire.publie;
      const ligne = enLigne(publie);
      return {
        portail: p.portail,
        nom: PORTAILS[p.portail].nom,
        sous: PORTAILS[p.portail].sous,
        /* Décochés au départ, contrairement à Plein Bail et au site : une
           annonce sur un portail grand public se décide bien par bien. */
        coche: p.memoire.coche === true,
        branche: p.branche,
        blocage: p.blocage,
        env: p.env,
        auto: p.auto,
        titre: p.memoire.titre,
        texte: p.memoire.texte,
        titreMax: PORTAILS[p.portail].titreMax,
        texteMax: PORTAILS[p.portail].texteMax,
        envoi: p.envoi,
        publication: publie,
        etat: libelleStatut(publie),
        enLigne: ligne,
        ecart: ligne && !!publie?.empreinte && publie.empreinte !== p.envoi.empreinte,
        note: lectureNote(publie?.note),
        tauxContact: tauxContact(publie?.stats),
      };
    }),
  };
}

const connu = (portail: Portail) => portail in PORTAILS;

/** La personne connectée. Une fois la connexion exigée, personne d'anonyme ne publie. */
async function qui(): Promise<{ ok: true; nom?: string } | { ok: false; message: string }> {
  const c = await compteCourant();
  if (c) return { ok: true, nom: c.email };
  return authActive() ? { ok: false, message: "Connexion requise." } : { ok: true };
}

/** Coche ou décoche un portail pour ce bien. Rien ne part : c'est le choix de l'agent, gardé. */
export async function cocherPortail(immeubleId: string, portail: Portail, coche: boolean) {
  if (!connu(portail)) return { ok: false as const, message: "Portail inconnu." };
  const q = await qui();
  if (!q.ok) return q;
  await ecrireMemoire(immeubleId, portail, (m) => ({ ...m, coche }), { par: q.nom, texte: coche ? "case cochée" : "case décochée" });
  revalidatePath(`/bien/${immeubleId}`);
  return { ok: true as const };
}

/** Garde le titre et le texte retouchés ; vides, on revient au texte automatique. */
export async function enregistrerTextePortail(immeubleId: string, portail: Portail, v: { titre?: string; texte?: string }) {
  if (!connu(portail)) return { ok: false as const, message: "Portail inconnu." };
  const { titreMax, texteMax } = PORTAILS[portail];
  const titre = (v.titre ?? "").trim();
  const texte = (v.texte ?? "").trim();
  if (titre.length > titreMax) return { ok: false as const, message: `Le titre dépasse ${titreMax} caractères.` };
  if (texte.length > texteMax) return { ok: false as const, message: `Le texte dépasse ${texteMax} caractères.` };
  await ecrireMemoire(immeubleId, portail, (m) => ({ ...m, titre: titre || undefined, texte: texte || undefined }));
  revalidatePath(`/bien/${immeubleId}`);
  return { ok: true as const };
}

/** Envoie l'annonce au portail, ou la met à jour. C'est LE clic qui fait partir quelque chose. */
export async function publierPortail(immeubleId: string, portail: Portail): Promise<ResultatPortail> {
  if (!connu(portail)) return { ok: false, message: "Portail inconnu." };
  const q = await qui();
  if (!q.ok) return q;
  const r = await publier(immeubleId, portail, q.nom);
  revalidatePath(`/bien/${immeubleId}`);
  return r;
}

export async function retirerPortail(immeubleId: string, portail: Portail, motif: string): Promise<ResultatPortail> {
  if (!connu(portail)) return { ok: false, message: "Portail inconnu." };
  const q = await qui();
  if (!q.ok) return q;
  const r = await retirer(immeubleId, portail, motif.trim().slice(0, 200) || "retiré à la main", q.nom);
  revalidatePath(`/bien/${immeubleId}`);
  return r;
}

/** Relit chez le portail le statut de l'annonce et ses chiffres (vues, contacts). */
export async function actualiserPortail(immeubleId: string, portail: Portail): Promise<ResultatPortail> {
  if (!connu(portail)) return { ok: false, message: "Portail inconnu." };
  const q = await qui();
  if (!q.ok) return q;
  const r = await actualiser(immeubleId, portail);
  revalidatePath(`/bien/${immeubleId}`);
  return r;
}

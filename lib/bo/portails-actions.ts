"use server";

// Leboncoin et SeLoger — ce que l'écran demande au serveur.
//
// Ce fichier ne porte que les gestes ; tout le travail est dans
// `portails-serveur.ts`. Rien ne part sans le clic d'une personne connectée.

import { revalidatePath } from "next/cache";
import type { Blocage } from "@/lib/diffusion";
import { authActive, compteCourant, estDirection } from "@/lib/auth/comptes";
import { PORTAILS, type AnnoncePortail, type Portail } from "./portails";
import { enLigne, lectureNote, libelleStatut, tauxContact, type PublicationPortail, type TonEtat } from "./portails-etat";
import type { DpeAnnonce, LotPourDpe } from "./dpe-annonce";
import { actualiser, ecrireDpeAnnonce, ecrireMemoire, preparerPortails, publier, releverPortails, retirer, type Envoi, type ResultatPortail } from "./portails-serveur";
import { configSeLoger, verifierAccesSeLoger } from "./seloger-serveur";
import { abonnerRetoursSeLoger, essaiLeboncoin, essaiSeLoger, retirerEssaiLeboncoin, verifierLeboncoin } from "./portails-essai";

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
  /** Une annonce envoyée dans l'autre environnement (essai, ou production vue depuis la preview). */
  ailleurs?: { env?: "sandbox" | "production"; le?: string; enLigne: boolean };
  etat: { libelle: string; ton: TonEtat };
  enLigne: boolean;
  /** La fiche a changé depuis le dernier envoi. */
  ecart: boolean;
  note?: { libelle: string; ton: TonEtat };
  tauxContact?: number;
};

export type ApercuPortails =
  | { ok: false; message: string }
  | { ok: true; blocages: Blocage[]; droit: { ok: boolean; motif?: string }; photo: boolean; portails: ApercuPortail[]; dpe: DpeAnnonce | null;
      /** Ce qu'il faut des lots pour proposer le DPE moyen (MAV, 15/12) : type, lettre, surfaces — rien d'autre. */
      lotsDpe: LotPourDpe[] };

export async function apercuPortails(immeubleId: string): Promise<ApercuPortails> {
  const prep = await preparerPortails(immeubleId);
  if (!prep) return { ok: false, message: "Fiche introuvable." };
  return {
    ok: true,
    blocages: prep.blocages,
    dpe: prep.dpe,
    lotsDpe: prep.charge.lots.map((l) => ({ type_lot: l.type_lot, dpe_lot: l.dpe_lot, surface_m2: l.surface_m2, surface_carrez: l.surface_carrez })),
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
        /* Une annonce envoyée dans l'autre environnement : dite, jamais confondue. */
        ailleurs: p.ailleurs ? { env: p.ailleurs.env, le: p.ailleurs.le, enLigne: enLigne(p.ailleurs) } : undefined,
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

/** Le DPE de la case des annonces (MAV, 09/12) : lettre + valeur, ou rien.
 *  `null` vide la case. Une annonce déjà en ligne ne change qu'à sa mise à jour. */
export async function enregistrerDpeAnnonce(immeubleId: string, d: DpeAnnonce | null) {
  const q = await qui();
  if (!q.ok) return q;
  const propre = d && (d.classe || d.conso !== undefined || d.ges_classe || d.ges !== undefined || d.cout_min !== undefined || d.cout_max !== undefined || d.cout_annee !== undefined) ? {
    classe: d.classe?.trim().toUpperCase() || undefined,
    conso: typeof d.conso === "number" && Number.isFinite(d.conso) ? d.conso : undefined,
    ges_classe: d.ges_classe?.trim().toUpperCase() || undefined,
    ges: typeof d.ges === "number" && Number.isFinite(d.ges) ? d.ges : undefined,
    cout_min: typeof d.cout_min === "number" && Number.isFinite(d.cout_min) ? Math.round(d.cout_min) : undefined,
    cout_max: typeof d.cout_max === "number" && Number.isFinite(d.cout_max) ? Math.round(d.cout_max) : undefined,
    cout_annee: typeof d.cout_annee === "number" && Number.isInteger(d.cout_annee) ? d.cout_annee : undefined,
  } : null;
  await ecrireDpeAnnonce(immeubleId, propre, q.nom);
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
  /* Le texte automatique du moment est gardé avec la retouche : s'il change
     ensuite (prix, état locatif), la retouche est périmée (MAV, 16/12). */
  const auto = (await preparerPortails(immeubleId))?.portails.find((x) => x.portail === portail)?.auto;
  await ecrireMemoire(immeubleId, portail, (m) => ({
    ...m, titre: titre || undefined, texte: texte || undefined,
    titreAuto: titre ? auto?.titre : undefined, texteAuto: texte ? auto?.texte : undefined,
  }));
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

/* ------------------------------------------------- Réglages › Portails */

type Retour = { ok: boolean; message: string; details?: string[] };

/** Éprouve le branchement SeLoger dans leur bac à sable : une annonce fictive créée, relue, puis supprimée. */
export async function essayerSeLoger(): Promise<Retour> {
  if (!(await estDirection())) return { ok: false, message: "Réservé à la direction." };
  const r = await essaiSeLoger();
  if (!r.etapes) return { ok: false, message: r.message ?? "Essai impossible." };
  type Etape = { ok?: boolean; status?: number; message?: string; erreurs?: string[] };
  const e = r.etapes;
  const etape = (cle: string) => (e[cle] ?? undefined) as Etape | undefined;
  const statut = (e.statut ?? undefined) as { status?: string } | undefined;
  const details = [
    `Envoi : ${etape("envoi")?.ok ? `accepté (${etape("envoi")?.status})` : `refusé — ${etape("envoi")?.message ?? "sans message"}`}`,
    ...(etape("envoi")?.erreurs ?? []).slice(0, 6),
    ...(etape("envoi")?.ok ? [
      `Statut relu : ${statut?.status ?? "pas encore de statut"}`,
      `Annonce retrouvée par notre référence : ${e.retrouvee === true ? "oui" : "non"}`,
      `Statistiques : ${Array.isArray(e.statistiques) ? "l'API répond" : "pas de réponse"}`,
      `Retrait : ${etape("retrait")?.ok ? "fait" : `refusé — ${etape("retrait")?.message ?? "sans message"}`}`,
    ] : []),
  ];
  return { ok: r.ok, message: r.ok ? "Le branchement SeLoger fonctionne : annonce d'essai créée, relue et supprimée dans le bac à sable." : "L'essai n'est pas allé au bout.", details };
}

/**
 * Vérifier le branchement SANS rien publier — ce qui reste possible en
 * production, où l'essai (créer puis supprimer une annonce) est refusé.
 */
export async function verifierSeLoger(): Promise<Retour> {
  if (!(await estDirection())) return { ok: false, message: "Réservé à la direction." };
  const cfg = configSeLoger();
  if (!cfg.branche) return { ok: false, message: `SeLoger n'est pas branché : ${cfg.manque.join(", ")}.` };
  const r = await verifierAccesSeLoger();
  const ou = cfg.env === "production" ? "en production" : "dans le bac à sable";
  return {
    ok: r.ok,
    message: r.ok ? `L'accès à SeLoger fonctionne ${ou}.` : `SeLoger refuse l'accès ${ou}.`,
    details: r.ok
      ? [`Annonces lues chez SeLoger pour notre compte : ${r.annonces ?? "nombre non donné"}.`, "Rien n'a été publié ni modifié."]
      : [`Réponse ${r.status} : ${r.message ?? "sans message"}.`, "Si la production vient d'être ouverte, vérifier que SELOGER_ENV=production est posée et que le BO a été redéployé depuis."],
  };
}

/** À faire une fois après le branchement : SeLoger saura où pousser statuts, adresses, note et contacts. */
export async function abonnerSeLoger(): Promise<Retour> {
  if (!(await estDirection())) return { ok: false, message: "Réservé à la direction." };
  const r = await abonnerRetoursSeLoger();
  return {
    ok: r.ok,
    message: r.ok ? "SeLoger poussera désormais ses retours vers le BO." : "L'abonnement n'est pas complet.",
    details: [
      `Statuts, adresses et note de qualité : ${r.annonces.ok ? "abonné" : r.annonces.message ?? "refusé"}`,
      `Contacts : ${r.contacts.ok ? "abonné" : r.contacts.message ?? "refusé"}`,
    ],
  };
}

/** La relève du matin, tout de suite. Lecture seule chez les portails. */
export async function releverPortailsMaintenant(): Promise<Retour> {
  if (!(await estDirection())) return { ok: false, message: "Réservé à la direction." };
  const r = (await releverPortails()) as Record<"seloger" | "leboncoin", string | Record<string, number>>;
  const s = r.seloger, l = r.leboncoin;
  const details = [
    typeof s === "string" ? `SeLoger : ${s}.` : `SeLoger : ${s.relues} annonce(s) relue(s) sur ${s.annonces} en ligne ; ${s.contactsRanges} nouveau(x) contact(s) rangé(s), ${s.contactsLus} lu(s).`,
    typeof l === "string" ? `Leboncoin : ${l}.` : `Leboncoin : ${l.relues} annonce(s) relue(s) sur ${l.annonces} en ligne.`,
  ];
  return { ok: typeof s !== "string" || typeof l !== "string", message: "Relève faite.", details };
}

/** Vérifie le branchement Leboncoin sans rien publier (jeton, compte, statistiques). */
export async function verifierBranchementLeboncoin(): Promise<Retour> {
  if (!(await estDirection())) return { ok: false, message: "Réservé à la direction." };
  return verifierLeboncoin();
}

/** Une annonce fictive envoyée puis supprimée, dans l'environnement de test de Leboncoin. */
export async function essayerLeboncoin(): Promise<Retour> {
  if (!(await estDirection())) return { ok: false, message: "Réservé à la direction." };
  return essaiLeboncoin();
}

/** Retire l'annonce d'essai restée dans l'environnement de test de Leboncoin. */
export async function retirerEssaiLbc(): Promise<Retour> {
  if (!(await estDirection())) return { ok: false, message: "Réservé à la direction." };
  return retirerEssaiLeboncoin();
}

/* ------------------------------------------------------------------------
 * Publier en lot sur SeLoger (MAV, 15/12 : « mets sur SeLoger tous les
 * immeubles qui sont potentiellement mettables — mandat qui nous autorise et
 * toutes les infos »). La liste se calcule avec les mêmes contrôles que le
 * bouton de la fiche ; c'est MAV qui coche et lance, un bien après l'autre
 * (chaque envoi passe par `publier`, comme d'un clic sur la fiche).
 * ---------------------------------------------------------------------- */

export type BienPretSeLoger = {
  id: string; ville: string; cp: string; prix: string; statut: string;
  pret: boolean; raisons: string[];
  /** Déjà en ligne chez SeLoger dans cet environnement. */
  enLigne: boolean;
};

export async function biensPretsSeLoger(): Promise<{ ok: false; message: string } | { ok: true; env: "sandbox" | "production"; biens: BienPretSeLoger[] }> {
  if (!(await estDirection())) return { ok: false, message: "Réservé à la direction." };
  const cfg = configSeLoger();
  if (!cfg.branche) return { ok: false, message: `SeLoger n'est pas branché : ${cfg.manque.join(", ")}.` };
  const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
  const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const r = await fetch(
    `${SB_URL}/rest/v1/bo_immeuble?select=id,ville:data->>adresse_ville,cp:data->>adresse_zipcode,statut:data->>Statut,archived:data->>archived`
    + `&or=(data->>Statut.like.6*,data->>Statut.like.7*)&limit=200`,
    { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
  );
  if (!r.ok) return { ok: false, message: `Lecture des fiches impossible (${r.status}).` };
  const fiches = ((await r.json()) as { id: string; ville?: string; cp?: string; statut?: string; archived?: string }[])
    .filter((f) => f.archived !== "true");
  const biens: BienPretSeLoger[] = [];
  /* Quatre à la fois : chaque préparation relit la fiche, ses lots et ses photos. */
  for (let i = 0; i < fiches.length; i += 4) {
    const lot = await Promise.all(fiches.slice(i, i + 4).map(async (f) => {
      const prep = await preparerPortails(f.id).catch(() => null);
      const p = prep?.portails.find((x) => x.portail === "seloger");
      if (!prep || !p) return null;
      const raisons = [
        ...(prep.droit.ok ? [] : [prep.droit.motif ?? "Pas de droit de publication en ligne."]),
        ...prep.blocages.map((b) => b.label),
        ...p.envoi.manques,
        ...(p.envoi.conforme ? [] : p.envoi.erreurs.slice(0, 2)),
      ];
      const publie = p.memoire.publie;
      return {
        id: f.id, ville: f.ville ?? "", cp: f.cp ?? "",
        prix: String(p.envoi.resume.find((x) => x.label === "Prix affiché")?.valeur ?? ""),
        statut: f.statut ?? "",
        pret: raisons.length === 0,
        raisons,
        enLigne: !!publie?.id && !publie.retireLe && publie.env === p.env,
      } satisfies BienPretSeLoger;
    }));
    biens.push(...lot.filter((x): x is BienPretSeLoger => !!x));
  }
  biens.sort((a, b) => Number(b.pret) - Number(a.pret) || a.statut.localeCompare(b.statut) || a.ville.localeCompare(b.ville));
  return { ok: true, env: cfg.env, biens };
}

/** Un bien de la liste : la case SeLoger cochée (c'est le choix de MAV), puis le même envoi qu'un clic sur la fiche. */
export async function publierSeLogerEnLot(immeubleId: string): Promise<ResultatPortail> {
  if (!(await estDirection())) return { ok: false, message: "Réservé à la direction." };
  const q = await qui();
  if (!q.ok) return q;
  await ecrireMemoire(immeubleId, "seloger", (m) => ({ ...m, coche: true }), { par: q.nom, texte: "case cochée (publication en lot)" });
  const r = await publier(immeubleId, "seloger", q.nom);
  revalidatePath(`/bien/${immeubleId}`);
  return r;
}

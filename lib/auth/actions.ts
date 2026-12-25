"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath, revalidateTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { adresseBo } from "@/lib/bo/adresse";
import { COOKIE_SESSION, DUREE_SESSION_MS, signerSession, type Role } from "@/lib/auth/jeton";
import {
  compteCourant, compteParEmail, compteParId, estDirection, estMav, sbComptes, tousLesComptes, type Compte,
} from "@/lib/auth/comptes";

/**
 * Connexion, mot de passe et équipe (MAV, 27/10).
 *
 * Le mot de passe est confié à Supabase Auth, sur la base du BO : le BO ne le
 * voit qu'au moment de le transmettre, ne le stocke jamais et ne l'écrit dans
 * aucun journal. Une fois le mot de passe vérifié, le BO pose son propre cookie
 * signé (lib/auth/jeton.ts).
 *
 * Deux façons d'ouvrir un accès. La direction INVITE (l'agent reçoit un lien et
 * choisit son mot de passe), ou — revirement de MAV le 27/10, les liens se
 * perdaient — elle DÉFINIT elle-même un premier mot de passe et le transmet ;
 * chacun le change ensuite quand il veut (« Mon mot de passe »). Le lien sert
 * aussi au mot de passe oublié.
 */

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const admin = () => createClient(SB_URL, process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", {
  auth: { persistSession: false, autoRefreshToken: false },
});

export type Retour = { ok: boolean; message: string };

/* ---------- Freins contre l'essai de mots de passe en rafale ---------- */
const essais = new Map<string, number[]>();
function tropDEssais(cle: string, max: number, fenetreMs: number): boolean {
  const t = Date.now();
  const r = (essais.get(cle) ?? []).filter((x) => t - x < fenetreMs);
  r.push(t);
  essais.set(cle, r);
  if (essais.size > 5000) essais.clear();
  return r.length > max;
}

async function poserCookie(c: Compte) {
  const jeton = await signerSession({ c: c.id, a: c.agent_id, r: c.role, e: Date.now() + DUREE_SESSION_MS });
  (await cookies()).set(COOKIE_SESSION, jeton, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && !process.env.BO_COOKIE_HTTP,
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(DUREE_SESSION_MS / 1000),
  });
}

/** Une adresse de retour interne au BO, jamais un site tiers. */
const suiteSure = (s: unknown) => (typeof s === "string" && s.startsWith("/") && !s.startsWith("//") ? s : "/");

const INCORRECT = "E-mail ou mot de passe incorrect.";

export async function connecter(_: Retour | null, fd: FormData): Promise<Retour> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const mdp = String(fd.get("mdp") ?? "");
  if (!email || !mdp) return { ok: false, message: "Indiquez votre e-mail et votre mot de passe." };
  if (tropDEssais(`c:${email}`, 8, 15 * 60_000)) {
    return { ok: false, message: "Trop d'essais : réessayez dans un quart d'heure, ou demandez un nouveau mot de passe." };
  }
  const compte = await compteParEmail(email).catch(() => null);
  if (!compte || !compte.actif) return { ok: false, message: INCORRECT };

  const { data, error } = await admin().auth.signInWithPassword({ email, password: mdp });
  if (error || !data.user) return { ok: false, message: INCORRECT };
  if (compte.user_id && compte.user_id !== data.user.id) return { ok: false, message: INCORRECT };

  await sbComptes(`bo_compte?id=eq.${compte.id}`, {
    method: "PATCH",
    body: JSON.stringify({ user_id: data.user.id, derniere_connexion: new Date().toISOString() }),
  });
  await poserCookie(compte);
  redirect(suiteSure(fd.get("suite")));
}

export async function deconnecter() {
  (await cookies()).delete(COOKIE_SESSION);
  redirect("/connexion");
}


/**
 * Envoie le lien qui permet de choisir son mot de passe. Crée l'utilisateur
 * Supabase s'il n'existe pas encore (première connexion).
 */
async function assurerUtilisateur(compte: Compte, password?: string): Promise<string> {
  const sb = admin();
  if (compte.user_id) return compte.user_id;
  const { data, error } = await sb.auth.admin.createUser({ email: compte.email, email_confirm: true, ...(password ? { password } : {}) });
  if (error || !data.user) throw new Error("Utilisateur impossible à créer.");
  await sbComptes(`bo_compte?id=eq.${compte.id}`, {
    method: "PATCH", body: JSON.stringify({ user_id: data.user.id, maj_le: new Date().toISOString() }),
  });
  return data.user.id;
}

/**
 * Un lien pour choisir son mot de passe. Il ne sert qu'une fois, vaut une
 * heure, et chaque nouveau lien annule le précédent : seul le dernier marche.
 */
async function fabriquerLien(compte: Compte): Promise<string> {
  await assurerUtilisateur(compte);
  const { data, error } = await admin().auth.admin.generateLink({ type: "recovery", email: compte.email });
  const t = data?.properties?.hashed_token;
  if (error || !t) throw new Error("Lien impossible à générer.");
  return `${await adresseBo()}/connexion/mot-de-passe?t=${encodeURIComponent(t)}`;
}

async function envoyerLien(compte: Compte, accueil: boolean): Promise<void> {
  const lien = await fabriquerLien(compte);
  const { envoyerMail } = await import("@/lib/bo/mail");
  await envoyerMail({
    to: compte.email,
    subject: accueil ? "Votre accès au back-office France Immeuble" : "Choisir un nouveau mot de passe — back-office France Immeuble",
    text: [
      "Bonjour,",
      "",
      accueil
        ? "Un accès au back-office France Immeuble vient d'être ouvert à votre nom. Pour choisir votre mot de passe, ouvrez ce lien :"
        : "Pour choisir votre mot de passe du back-office France Immeuble, ouvrez ce lien :",
      "",
      lien,
      "",
      "Le lien ne sert qu'une fois et expire au bout d'une heure. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : rien ne change.",
      "",
      "France Immeuble",
    ].join("\n"),
  });
}

/**
 * « Première connexion ou mot de passe oublié ». La réponse est la même que
 * l'adresse soit connue ou non : la page ne doit pas servir à deviner qui a un
 * compte.
 */
export async function demanderLien(_: Retour | null, fd: FormData): Promise<Retour> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const neutre = { ok: true, message: "Si cette adresse a un accès au BO, un lien vient de lui être envoyé. Pensez aux indésirables." };
  if (!email.includes("@")) return { ok: false, message: "Indiquez votre adresse e-mail." };
  if (tropDEssais(`l:${email}`, 3, 60 * 60_000)) return neutre;
  const compte = await compteParEmail(email).catch(() => null);
  if (!compte || !compte.actif) return neutre;
  try {
    await envoyerLien(compte, !compte.user_id);
  } catch (e) {
    console.error("[connexion] lien", e instanceof Error ? e.message : e);
    return { ok: false, message: "L'e-mail n'a pas pu partir. Réessayez dans un instant, ou prévenez la direction." };
  }
  return neutre;
}

export async function definirMotDePasse(_: Retour | null, fd: FormData): Promise<Retour> {
  const t = String(fd.get("t") ?? "");
  const mdp = String(fd.get("mdp") ?? "");
  if (mdp.length < 10) return { ok: false, message: "Dix caractères au moins." };
  if (mdp !== String(fd.get("mdp2") ?? "")) return { ok: false, message: "Les deux saisies ne sont pas identiques." };
  const sb = admin();
  const { data, error } = await sb.auth.verifyOtp({ token_hash: t, type: "recovery" });
  if (error || !data.user?.email) {
    return { ok: false, message: "Ce lien a déjà servi, a expiré, ou un lien plus récent l'a remplacé : seul le dernier reçu fonctionne. Demandez-en un nouveau depuis la page de connexion." };
  }
  const compte = await compteParEmail(data.user.email).catch(() => null);
  if (!compte || !compte.actif) return { ok: false, message: "Cet accès a été désactivé. Voyez avec la direction." };
  const maj = await sb.auth.admin.updateUserById(data.user.id, { password: mdp });
  if (maj.error) return { ok: false, message: "Mot de passe refusé : choisissez-en un plus long ou moins courant." };
  await sbComptes(`bo_compte?id=eq.${compte.id}`, {
    method: "PATCH",
    body: JSON.stringify({ user_id: data.user.id, derniere_connexion: new Date().toISOString(), maj_le: new Date().toISOString() }),
  });
  await poserCookie(compte);
  redirect("/");
}

/* ======================= L'équipe (direction) ======================= */

const REFUS = { ok: false, message: "Réservé à la direction." } as const;

/* Le mot de passe d'un AUTRE compte — le poser, fabriquer ou envoyer le lien
   qui le fait choisir — est à Marc-Antoine seul (MAV, 02/12 : « il n'y a que
   moi en admin qui peut le faire »), pas à la direction en général. Chacun
   change toujours le sien dans « Mon mot de passe ». */
const REFUS_MDP = { ok: false, message: "Seul Marc-Antoine peut changer le mot de passe d'un autre compte." } as const;

/** Ouvre l'accès d'un agent (ou le renvoie) : crée son compte au besoin, puis lui envoie le lien. */
/** Le compte d'un agent, créé depuis sa fiche s'il n'existe pas encore. */
async function assurerCompte(agentId: string, role: Role = "agent"): Promise<Compte | Retour> {
  let compte = (await tousLesComptes()).find((c) => c.agent_id === agentId) ?? null;
  if (!compte) {
    const r = await sbComptes(`bo_agentfi?id=eq.${encodeURIComponent(agentId)}&select=data`);
    const a = ((await r.json()) as { data: Record<string, unknown> }[])[0]?.data;
    const email = typeof a?.email === "string" ? a.email.trim().toLowerCase() : "";
    if (!email.includes("@")) return { ok: false, message: "Cet agent n'a pas d'adresse e-mail : renseignez-la d'abord." };
    const ins = await sbComptes("bo_compte", {
      method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ agent_id: agentId, email, role }),
    }).catch((e: Error) => e);
    if (ins instanceof Error) return { ok: false, message: "Compte impossible à créer : l'adresse sert peut-être déjà à un autre agent." };
    compte = ((await ins.json()) as Compte[])[0];
  }
  if (!compte.actif) return { ok: false, message: "Ce compte est désactivé : réactivez-le d'abord." };
  return compte;
}

export async function inviterAgent(agentId: string, role: Role = "agent"): Promise<Retour> {
  if (!(await estMav())) return REFUS_MDP;
  return inviter(agentId, role);
}

/* Le premier lien d'un agent qu'on vient de créer : il n'a pas encore de mot
   de passe, ce n'est donc pas changer celui d'un autre. La direction le peut. */
async function inviter(agentId: string, role: Role): Promise<Retour> {
  const compte = await assurerCompte(agentId, role);
  if ("ok" in compte) return compte;
  try {
    await envoyerLien(compte, !compte.user_id);
  } catch {
    return { ok: false, message: "L'e-mail d'invitation n'a pas pu partir." };
  }
  revalidatePath("/reglages");
  return { ok: true, message: `Lien envoyé à ${compte.email}.` };
}

/**
 * Le lien de choix du mot de passe, à transmettre soi-même (SMS, WhatsApp)
 * quand l'e-mail se perd. Rien n'est envoyé.
 */
export async function lienAgent(agentId: string): Promise<Retour & { lien?: string }> {
  if (!(await estMav())) return REFUS_MDP;
  const compte = await assurerCompte(agentId);
  if ("ok" in compte) return compte;
  try {
    const lien = await fabriquerLien(compte);
    revalidatePath("/reglages");
    return { ok: true, message: "Transmettez-le par SMS ou WhatsApp. Il ne sert qu'une fois, vaut une heure, et annule les liens envoyés avant.", lien };
  } catch {
    return { ok: false, message: "Lien impossible à fabriquer." };
  }
}

/** Un premier mot de passe posé par la direction ; l'agent le change ensuite quand il veut. */
export async function poserMotDePasse(agentId: string, mdp: string): Promise<Retour> {
  if (!(await estMav())) return REFUS_MDP;
  if (mdp.length < 10) return { ok: false, message: "Dix caractères au moins." };
  const compte = await assurerCompte(agentId);
  if ("ok" in compte) return compte;
  try {
    const sb = admin();
    if (compte.user_id) {
      const { error } = await sb.auth.admin.updateUserById(compte.user_id, { password: mdp });
      if (error) return { ok: false, message: "Mot de passe refusé : choisissez-en un plus long ou moins courant." };
    } else {
      await assurerUtilisateur(compte, mdp);
    }
  } catch {
    return { ok: false, message: "Mot de passe impossible à enregistrer." };
  }
  revalidatePath("/reglages");
  return { ok: true, message: `Mot de passe enregistré pour ${compte.email}. Transmettez-le de vive voix ou par SMS ; il pourra le changer dans « Mon mot de passe ».` };
}

/** Chacun change le sien, en redonnant l'actuel. */
export async function changerMonMotDePasse(_: Retour | null, fd: FormData): Promise<Retour> {
  const c = await compteCourant();
  if (!c || !c.user_id) return { ok: false, message: "Connectez-vous d'abord." };
  const actuel = String(fd.get("actuel") ?? "");
  const mdp = String(fd.get("mdp") ?? "");
  if (mdp.length < 10) return { ok: false, message: "Dix caractères au moins." };
  if (mdp !== String(fd.get("mdp2") ?? "")) return { ok: false, message: "Les deux saisies ne sont pas identiques." };
  if (tropDEssais(`m:${c.id}`, 8, 15 * 60_000)) return { ok: false, message: "Trop d'essais : réessayez dans un quart d'heure." };
  const sb = admin();
  const { data, error } = await sb.auth.signInWithPassword({ email: c.email, password: actuel });
  if (error || data.user?.id !== c.user_id) return { ok: false, message: "Le mot de passe actuel n'est pas le bon." };
  const maj = await sb.auth.admin.updateUserById(c.user_id, { password: mdp });
  if (maj.error) return { ok: false, message: "Mot de passe refusé : choisissez-en un plus long ou moins courant." };
  return { ok: true, message: "C'est fait : votre nouveau mot de passe vaut dès la prochaine connexion." };
}

async function directionsActives(): Promise<number> {
  return (await tousLesComptes()).filter((c) => c.actif && c.role === "direction").length;
}

export async function changerRole(compteId: string, role: Role): Promise<Retour> {
  if (!(await estDirection())) return REFUS;
  const c = await compteParId(compteId);
  if (!c) return { ok: false, message: "Compte introuvable." };
  if (c.role === "direction" && role === "agent" && (await directionsActives()) <= 1) {
    return { ok: false, message: "Il faut garder au moins un compte de direction." };
  }
  await sbComptes(`bo_compte?id=eq.${compteId}`, { method: "PATCH", body: JSON.stringify({ role, maj_le: new Date().toISOString() }) });
  revalidatePath("/reglages");
  return { ok: true, message: "Rôle changé." };
}

/** Désactiver coupe l'accès tout de suite, même sur un poste resté connecté. */
export async function changerActif(compteId: string, actif: boolean): Promise<Retour> {
  if (!(await estDirection())) return REFUS;
  const moi = await compteCourant();
  if (!actif && moi?.id === compteId) return { ok: false, message: "Vous ne pouvez pas désactiver votre propre accès." };
  const c = await compteParId(compteId);
  if (!c) return { ok: false, message: "Compte introuvable." };
  if (!actif && c.role === "direction" && (await directionsActives()) <= 1) {
    return { ok: false, message: "Il faut garder au moins un compte de direction." };
  }
  await sbComptes(`bo_compte?id=eq.${compteId}`, { method: "PATCH", body: JSON.stringify({ actif, maj_le: new Date().toISOString() }) });
  revalidatePath("/reglages");
  return { ok: true, message: actif ? "Accès rétabli." : "Accès coupé." };
}

/** Crée la fiche d'un nouvel agent, puis lui ouvre son accès. */
/* Retour #641 (MAV, 26/11) : « permets-moi de sélectionner une couleur pour
   l'agent (c'est pour le tableau de bord en haut), et de la modifier dans les
   réglages ». C'est `color_main`, la couleur que le BO lisait déjà. */
const couleurValide = (c: string | undefined) => (c && /^#[0-9a-f]{6}$/i.test(c.trim()) ? c.trim().toLowerCase() : undefined);

/** Change la couleur d'un agent (direction seulement). */
export async function changerCouleurAgent(agentId: string, couleur: string): Promise<Retour> {
  if (!(await estDirection())) return REFUS;
  const c = couleurValide(couleur);
  if (!c || !/^[\w-]{3,80}$/.test(agentId)) return { ok: false, message: "Couleur invalide." };
  await sbComptes("rpc/bo_patch_doc", {
    method: "POST",
    body: JSON.stringify({ p_table: "bo_agentfi", p_id: agentId, p_patch: { color_main: c, "Modified Date": new Date().toISOString() } }),
  });
  revalidateTag("bo_agentfi", { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, message: "Couleur enregistrée." };
}

/**
 * La photo d'un agent, celle des dossiers d'estimation et de vente (retour
 * #656 : « ajouter, modifier ou supprimer la photo de l'agent qui apparaît
 * dans les mandats ou estimations »). Recadrée en carré, rangée au coffre ;
 * l'ancienne y reste (un dossier déjà fabriqué pointe peut-être dessus).
 */
export async function changerPhotoAgent(agentId: string, fd: FormData): Promise<Retour> {
  if (!(await estDirection())) return REFUS;
  if (!/^[\w-]{3,80}$/.test(agentId)) return { ok: false, message: "Agent inconnu." };
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Aucun fichier." };
  if (file.size > 15 * 1024 * 1024) return { ok: false, message: "Photo trop lourde (15 Mo au plus)." };
  let jpeg: Buffer;
  try {
    const { portraitCarre } = await import("@/lib/bo/images");
    jpeg = await portraitCarre(file);
  } catch (e) {
    return { ok: false, message: `Photo illisible : ${e instanceof Error ? e.message : String(e)}` };
  }
  const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
  const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SB_KEY) return { ok: false, message: "SUPABASE_SERVICE_ROLE_KEY absente." };
  const chemin = `agents/${agentId}/${Date.now()}.jpg`;
  const r = await fetch(`${SB_URL}/storage/v1/object/bo-files/${chemin}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SB_KEY}`, "Content-Type": "image/jpeg", "x-upsert": "true" },
    body: new Uint8Array(jpeg),
  });
  if (!r.ok) return { ok: false, message: `Dépôt refusé (${r.status}).` };
  await sbComptes("rpc/bo_patch_doc", {
    method: "POST",
    body: JSON.stringify({ p_table: "bo_agentfi", p_id: agentId, p_patch: { photo: `storage:${chemin}`, "Modified Date": new Date().toISOString() } }),
  });
  revalidateTag("bo_agentfi", { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, message: "Photo enregistrée : elle sera sur les prochains dossiers." };
}

export async function supprimerPhotoAgent(agentId: string): Promise<Retour> {
  if (!(await estDirection())) return REFUS;
  if (!/^[\w-]{3,80}$/.test(agentId)) return { ok: false, message: "Agent inconnu." };
  await sbComptes("rpc/bo_patch_doc", {
    method: "POST",
    body: JSON.stringify({ p_table: "bo_agentfi", p_id: agentId, p_patch: { photo: null, "Modified Date": new Date().toISOString() } }),
  });
  revalidateTag("bo_agentfi", { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, message: "Photo retirée : les prochains dossiers n'en auront pas." };
}

/* Le portable d'un agent vit dans deux champs hérités de Bubble : « portable
   (TXT) » (lu par les e-mails, les dossiers, les mandats) et « portable » (lu
   par les annonces). Les deux, toujours (retour #702). */
function champsPortable(brut: string): Record<string, string | null> {
  const chiffres = brut.replace(/[^\d+]/g, "").replace(/^\+33/, "0");
  if (!chiffres) return { "portable (TXT)": null, portable: null };
  const lisible = /^0\d{9}$/.test(chiffres) ? chiffres.replace(/(\d{2})(?=\d)/g, "$1.") : brut.trim();
  return { "portable (TXT)": lisible, portable: chiffres };
}

/** La fiche d'un agent : prénom, nom, portable, poste (retour #702, direction seulement).
 *  L'e-mail ne se change pas ici : c'est l'identifiant de connexion. */
export async function modifierAgent(agentId: string, input: { prenom: string; nom: string; portable: string; poste: string }): Promise<Retour> {
  if (!(await estDirection())) return REFUS;
  if (!/^[\w-]{3,80}$/.test(agentId)) return { ok: false, message: "Agent inconnu." };
  const prenom = input.prenom.trim(), nom = input.nom.trim().toUpperCase();
  if (!prenom || !nom) return { ok: false, message: "Prénom et nom sont nécessaires." };
  const chiffres = input.portable.replace(/[^\d+]/g, "").replace(/^\+33/, "0");
  if (chiffres && !/^0[1-9]\d{8}$/.test(chiffres)) return { ok: false, message: "Portable : dix chiffres, comme 06 12 34 56 78." };
  await sbComptes("rpc/bo_patch_doc", {
    method: "POST",
    body: JSON.stringify({
      p_table: "bo_agentfi", p_id: agentId,
      p_patch: {
        /* Les initiales ne bougent pas : « MAV » n'est pas « MV ». */
        "prénom": prenom, nom,
        ...champsPortable(input.portable), Poste: input.poste.trim() || null,
        "Modified Date": new Date().toISOString(),
      },
    }),
  });
  revalidateTag("bo_agentfi", { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true, message: `Fiche de ${prenom} ${nom} enregistrée.` };
}

export async function creerAgent(input: {
  prenom: string; nom: string; email: string; portable?: string; poste?: string; role: Role; couleur?: string;
}): Promise<Retour> {
  if (!(await estDirection())) return REFUS;
  const prenom = input.prenom.trim(), nom = input.nom.trim().toUpperCase(), email = input.email.trim().toLowerCase();
  if (!prenom || !nom) return { ok: false, message: "Prénom et nom sont nécessaires." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: "Adresse e-mail invalide." };
  if (await compteParEmail(email)) return { ok: false, message: "Cette adresse a déjà un accès." };
  const id = `app_${Date.now()}x${Math.floor(Math.random() * 1e12).toString().padStart(12, "0")}`;
  const now = new Date().toISOString();
  await sbComptes("rpc/bo_insert_doc", {
    method: "POST",
    body: JSON.stringify({
      p_table: "bo_agentfi", p_id: id,
      p_doc: {
        _id: id, "prénom": prenom, nom, email, activ: true,
        initiales: `${prenom[0] ?? ""}${nom[0] ?? ""}`.toUpperCase(),
        ...(input.portable?.trim() ? champsPortable(input.portable) : {}),
        ...(input.poste?.trim() ? { Poste: input.poste.trim() } : {}),
        ...(couleurValide(input.couleur) ? { color_main: couleurValide(input.couleur) } : {}),
        start_date: now, "Created Date": now, "Modified Date": now,
      },
    }),
  });
  /* La liste des agents est en cache sous l'étiquette de sa table. */
  revalidateTag("bo_agentfi", { expire: 0 });
  const r = await inviter(id, input.role);
  revalidatePath("/", "layout");
  return r.ok ? { ok: true, message: `${prenom} ${nom} est créé ; ${r.message}` } : r;
}

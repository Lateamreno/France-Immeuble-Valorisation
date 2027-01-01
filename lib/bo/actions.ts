"use server";

// Écritures du BO — uniquement vers Supabase (bo_*), jamais vers Bubble.
// Passent par les RPC bo_insert_doc / bo_patch_doc (service_role).
import { colonneApres } from "./colonnes";
import { revalidatePath, revalidateTag, updateTag } from "next/cache";
import { ecrireExclusions, lireExclusions } from "@/lib/bo/exclusions";
import { ACTIVITES_LOCATAIRE } from "@/lib/bo/activites-locataires";
import type { NiveauLot } from "@/lib/bo/ponderation";
import { lireRegistreCopro, type CoproRegistre } from "@/lib/bo/registre-copro";
import { lireLocataires, type LocataireTrouve } from "@/lib/bo/recherche-locataire";
import { after } from "next/server";
import {
  filtreMots, getAgentFiche, getBien, getEstimation, getPrixSecteur, motsRecherche,
} from "@/lib/bubble/server";
import { lireEstimation, type EstimationLecture } from "@/lib/bo/estimation-lecture";
import { netVendeurDepuisHai, ventilerHai } from "@/lib/bareme";
import { greffeDe } from "@/lib/bo/greffes";
import { jourIso } from "@/lib/format";
import { lireAvenants, lireMandants, prixEnVigueur, type Avenant, type Prix, type Societe } from "@/lib/mandat";
import type { BienMail } from "@/lib/bo/mail-commercialisation";
import { rendementPotentiel } from "@/lib/bo/mail-commercialisation";
import { chiffresDossier } from "@/lib/bo/chiffres-dossier";
import { refusPrixDelegation } from "@/lib/bo/delegation-prix";
import { MOTIF_TEST } from "@/lib/referentiels";
import {
  MOTIF_RECHERCHE_CONTACT_SUPPRIME, ceQuiRetient, destinSuppression, motifCorbeille,
  recherchesARendre, recherchesARetirer, relancesACouper, relancesARendre, type Attaches,
} from "@/lib/bo/contact-suppression";
import {
  lireRegistre, type BailLocal, type Copro, type EmplacementCommerce, type LocataireLocal, type SocieteRegistre,
} from "@/lib/bo/lot-copro";
import { signatureMail } from "@/lib/signature";

const SB_URL =
  process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const STATUTS: Record<number, string> = {
  0: "0 - RETIRé",
  1: "1 - FORMULAIRE",
  2: "2 - Estimation",
  3: "3 - A transformer",
  4: "4 - OK pour vendre",
  5: "5 - Commercialisé (A/B)",
  6: "6 - Commercialisé (all)",
  7: "7 - Sous offre",
  8: "8 - Compromis programmé",
  9: "9 - Sous compromis",
  10: "10 - Acte programmé",
  11: "11 - VENDU",
};

/**
 * Qui suit un dossier ne change que par son agent ou par la direction (MAV,
 * 27/10 : « Romain peut me transférer un de ses contacts ou un de ses
 * immeubles mais il ne peut pas […] se transférer un immeuble ou un contact »).
 * Le contrôle vit ICI, au point de passage de toutes les écritures : il couvre
 * le bouton « Transférer » comme tout autre chemin qui toucherait `AGENT` (un
 * immeuble) ou `SUIVI` (un contact).
 */
async function gardeTransfert(fn: string, args: Record<string, unknown>) {
  if (fn !== "bo_patch_doc") return;
  const champ = args.p_table === "bo_immeuble" ? "AGENT" : args.p_table === "bo_contact" ? "SUIVI" : null;
  const patch = args.p_patch as Record<string, unknown> | undefined;
  if (!champ || !patch || !(champ in patch)) return;
  const avant = await bqOne(String(args.p_table), String(args.p_id)).catch(() => null);
  const actuel = typeof avant?.[champ] === "string" ? (avant[champ] as string) : null;
  if (actuel === patch[champ]) return;
  const { refusChangementAgent } = await import("@/lib/auth/comptes");
  const refus = await refusChangementAgent(actuel);
  if (refus) throw new Error(refus);
}

async function rpc(fn: string, args: Record<string, unknown>) {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : écriture impossible");
  await gardeTransfert(fn, args);
  /* MAV, 16/11 : « c'est indiqué créé par FI mais ça a été créé par moi ».
     Une fiche créée dans le BO sans créateur déclaré prend la personne
     connectée — au point de passage unique, pour que toutes les créations
     le fassent, pas seulement celles qui y pensent. */
  if (fn === "bo_insert_doc" && args.p_doc && typeof args.p_doc === "object") {
    const doc = args.p_doc as Record<string, unknown>;
    if (!doc["Created By"]) {
      const moi = await agentConnecte();
      if (moi) args = { ...args, p_doc: { ...doc, "Created By": moi } };
    }
  }
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Écriture Supabase ${res.status}: ${(await res.text()).slice(0, 200)}`);

  /* La lecture met chaque page du miroir en cache sous l'étiquette de sa table
     (voir `lirePage` dans lib/bubble/server.ts). Toute écriture doit donc
     décrocher l'étiquette correspondante, sinon l'agent enregistre et ne voit
     rien changer. Ce point de passage est unique : toutes les écritures du BO
     y arrivent, c'est ce qui rend l'invalidation fiable. */
  const table = typeof args.p_table === "string" ? args.p_table : "";
  /* Une visite, une offre ou un suivi peuvent faire monter la note d'un
     acquéreur par les déclencheurs de la base (fi_note_monter) : la fiche du
     contact et ses recherches doivent alors se relire elles aussi. */
  if (fn === "fi_note_monter" || ["bo_visite", "bo_offre", "bo_suivi"].includes(table)) {
    for (const t of ["bo_contact", "bo_recherche"]) revalidateTag(t, { expire: 0 });
  }
  if (!table) return;
  // Les deux, et volontairement. `revalidateTag` est celui qui purge à coup sûr
  // les entrées posées par `unstable_cache` ; `updateTag`, taillé pour la
  // nouvelle API de cache, ajoute le « je relis ce que je viens d'écrire »
  // quand on est dans une action serveur. Se fier au seul `updateTag` serait
  // parier sur une équivalence que rien ne garantit — et une invalidation qui
  // rate ne se voit pas : l'agent enregistre, l'écran ne bouge pas, et il
  // recommence.
  revalidateTag(table, { expire: 0 });
  try {
    updateTag(table);
  } catch {
    /* Hors action serveur (réconciliation différée) : la purge ci-dessus suffit. */
  }
}

/** Relit une ligne du miroir par son id (les écritures ont besoin de se
 *  relire : joindre le bon PDF, retrouver un chemin de fichier…). */
async function bqOne(table: string, id: string): Promise<Record<string, unknown> | null> {
  if (!SB_KEY || !id) return null;
  const res = await fetch(`${SB_URL}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}&select=data&limit=1`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const rows = (await res.json()) as { data: Record<string, unknown> }[];
  return rows[0]?.data ?? null;
}

/** Relit plusieurs lignes du miroir par leurs ids (ordre non garanti). */
async function bqIn(table: string, ids: string[]): Promise<Record<string, unknown>[]> {
  const liste = ids.filter(Boolean);
  if (!SB_KEY || liste.length === 0) return [];
  const filtre = `(${liste.map((i) => `"${i.replace(/"/g, "")}"`).join(",")})`;
  const res = await fetch(
    `${SB_URL}/rest/v1/${table}?id=in.${encodeURIComponent(filtre)}&select=data&limit=200`,
    { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
  );
  if (!res.ok) return [];
  const rows = (await res.json()) as { data: Record<string, unknown> }[];
  return rows.map((r) => r.data).filter(Boolean);
}

const newId = () =>
  `app_${Date.now()}x${Math.floor(Math.random() * 1e12).toString().padStart(12, "0")}`;

/**
 * Le point de passage de TOUTES les écritures du BO.
 *
 * C'est ce qui rend la diffusion Plein Bail tenable : un lot modifié, une
 * photo déposée, un prix corrigé, une charge saisie, un mandat signé —
 * tout finit ici. On y marque donc la fiche « à resynchroniser », et la
 * republication part APRÈS la réponse (`after`), jamais pendant : enregistrer
 * une ligne de l'état locatif ne doit pas attendre le réseau.
 */
function refresh(immeubleId?: string) {
  revalidatePath("/", "layout");
  if (immeubleId) revalidatePath(`/bien/${immeubleId}`);
  if (!immeubleId) return;
  try {
    after(async () => {
      const { marquerAResynchroniser, synchroniserAnnonce } = await import("./diffusion");
      await marquerAResynchroniser(immeubleId);
      await synchroniserAnnonce(immeubleId).catch(() => undefined);
      /* Le site suit le même chemin (contrat §3) : mise à jour, passage en
         « Sous offre » ou retrait — jamais une première mise en ligne. */
      const { synchroniserSite } = await import("./site-fi");
      await synchroniserSite(immeubleId).catch(() => undefined);
      /* Leboncoin et SeLoger : un bien qui n'a plus le droit d'être en ligne
         (offre acceptée, vente, retrait, mandat échu) en sort d'office. */
      const { synchroniserPortails } = await import("./portails-serveur");
      await synchroniserPortails(immeubleId).catch(() => undefined);
      /* Les comptes du site qui voient ce bien (son propriétaire, ses
         acquéreurs) se remettent à jour : étape, prix, compteurs (§9.5). */
      const { deposerComptesDeLImmeuble } = await import("./compte-site");
      await deposerComptesDeLImmeuble(immeubleId).catch(() => undefined);
    });
  } catch {
    /* Hors contexte de requête : la diffusion se rattrapera au tour suivant. */
  }
}

/** Ajoute un suivi (réplique de la modale du BO), option mise en attente. */
export async function addSuivi(input: {
  immeubleId: string;
  agentId: string;
  contactId?: string;
  /** Plusieurs canaux possibles (retour MAV : on peut tout sélectionner). */
  canaux: string[];
  notes: string;
  standby?: { motif: string; dateRelance: string }; // dateRelance: yyyy-mm-dd
}) {
  const id = newId();
  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_suivi",
    p_id: id,
    p_doc: {
      Type: "Manuel",
      AGENT: input.agentId,
      CONTACT: input.contactId ?? null,
      IMMEUBLEs: [input.immeubleId],
      Canals: input.canaux,
      notes: input.notes,
      date_start: now,
      "Created Date": now,
      "Modified Date": now,
      Statut: input.standby ? "En attente" : "Traité",
      ...(input.standby
        ? {
            Motif_standby: input.standby.motif,
            date_relance: new Date(input.standby.dateRelance).toISOString(),
          }
        : {}),
    },
  });
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: input.immeubleId,
    p_patch: input.standby
      ? { standby_Statut: "En attente" }
      : { standby_Statut: "Traité" },
  });
  refresh(input.immeubleId);
}

/* ---------- Actions du menu « … » des cartes (retour MAV #3) ---------- */

/** Archive un immeuble avec le motif du référentiel, et la précision libre
 *  que le BO range dans `motif_archivage_txt` (retour #362). */
export async function archiverImmeuble(
  immeubleId: string,
  motif: string,
  precision?: string,
  /** Retour #443 — l'e-mail « hors secteur » au propriétaire, relu et validé
   *  à l'écran ; absent, rien ne part. */
  mail?: { to: string; objet: string; corps: string; ajouts?: { nom: string; path: string }[] },
) {
  let envoi: { ok: boolean; message: string } | undefined;
  if (mail && mail.to.trim()) {
    const { lirePiecesJointes } = await import("./pieces-jointes");
    const pj = await lirePiecesJointes(mail.ajouts, [immeubleId]);
    /* Une pièce illisible retient l'e-mail ET l'archivage : on ne range pas
       la fiche sur un message qui n'est pas parti tel qu'il a été relu. */
    if (!pj.ok) return { ok: false, message: `E-mail non envoyé, fiche non archivée : ${pj.message}` };
    const [im, { envoyerPourAgent, adresseCopieCachee }] = await Promise.all([
      bqOne("bo_immeuble", immeubleId).catch(() => null),
      import("@/lib/bo/mail"),
    ]);
    const agentId = typeof im?.AGENT === "string" ? (im.AGENT as string) : undefined;
    try {
      /* MAV en copie cachée : « pour savoir si c'est bien parti et voir si les
         liens fonctionnent toujours ». */
      const bcc = await adresseCopieCachee(agentId);
      await envoyerPourAgent(agentId, {
        to: mail.to.trim(), subject: mail.objet, text: mail.corps, bcc, boiteObligatoire: true,
        attachments: pj.attachments.length ? pj.attachments : undefined,
      });
      envoi = { ok: true, message: `E-mail envoyé à ${mail.to.trim()}${bcc ? `, copie cachée à ${bcc}` : ""}.` };
    } catch (e) {
      envoi = { ok: false, message: `E-mail non envoyé : ${e instanceof Error ? e.message : "échec"}.` };
    }
  }
  if (motif === MOTIF_TEST) {
    await supprimerTest(immeubleId);
    refresh();
    return envoi;
  }
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: immeubleId,
    p_patch: cleanPatch({
      archived: true, Motif_archivage: motif, motif_archivage_txt: precision?.trim() || undefined,
      date_archivage: new Date().toISOString(),
      mail_hors_secteur_le: envoi?.ok ? new Date().toISOString() : undefined,
    }),
  });
  refresh(immeubleId);
  return envoi;
}

/**
 * Désarchiver un immeuble (MAV, 12/11 : « un bouton en bas de la sidebar de
 * droite pour désarchiver un immeuble quand il est archivé »). Il retrouve sa
 * place dans les listes et le tableau de bord, à son statut d'avant. Le motif
 * d'archivage n'est pas perdu : il passe dans `archivage_precedent`.
 */
export async function desarchiverImmeuble(immeubleId: string) {
  const im = await bqOne("bo_immeuble", immeubleId).catch(() => null);
  if (!im) throw new Error("Immeuble introuvable.");
  if (im.archived !== true) return;
  const { compteCourant } = await import("@/lib/auth/comptes");
  const moi = await compteCourant();
  const now = new Date().toISOString();
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: immeubleId,
    p_patch: {
      archived: false,
      Motif_archivage: null,
      motif_archivage_txt: null,
      date_archivage: null,
      archivage_precedent: {
        motif: im.Motif_archivage ?? null, precision: im.motif_archivage_txt ?? null,
        archive_le: im.date_archivage ?? null, desarchive_le: now, par: moi?.email ?? null,
      },
      "Modified Date": now,
    },
  });
  refresh(immeubleId);
}

/**
 * Retour #599 : un bien de test ne reste pas dans la base, il part à la
 * corbeille (`bo_trash`, récupérable). Partent avec lui ce qui n'existe que
 * pour lui : ses lots, ses suivis « Formulaire », et le contact que le
 * formulaire du site a créé pour l'occasion s'il n'a rien d'autre. Un contact
 * qui existait avant, ou qui a d'autres biens ou des recherches, reste.
 */
async function supprimerTest(immeubleId: string) {
  const im = await bqOne("bo_immeuble", immeubleId).catch(() => null);
  if (!im) return;
  const q = encodeURIComponent(immeubleId);
  const lire = async (chemin: string) => {
    const r = await fetch(`${SB_URL}/rest/v1/${chemin}`, { headers: { apikey: SB_KEY ?? "", Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" });
    return r.ok ? ((await r.json()) as { id: string; data: Record<string, unknown> }[]) : [];
  };
  const [lots, suivis] = await Promise.all([
    lire(`bo_lot?select=id,data&data->>IMMEUBLE=eq.${q}&limit=500`),
    lire(`bo_suivi?select=id,data&data->IMMEUBLEs=cs.${encodeURIComponent(JSON.stringify([immeubleId]))}&limit=500`),
  ]);
  for (const l of lots) await rpc("bo_delete_doc", { p_table: "bo_lot", p_id: l.id }).catch(() => undefined);
  for (const sv of suivis.filter((x) => x.data.Type === "Formulaire")) {
    await rpc("bo_delete_doc", { p_table: "bo_suivi", p_id: sv.id }).catch(() => undefined);
  }
  await rpc("bo_delete_doc", { p_table: "bo_immeuble", p_id: immeubleId });
  const proprio = typeof im.PROPRIETAIRE === "string" ? im.PROPRIETAIRE : "";
  if (proprio.startsWith("app_site_")) {
    const [c] = await lire(`bo_contact?select=id,data&id=eq.${encodeURIComponent(proprio)}`);
    const autres = Array.isArray(c?.data.IMMEUBLES) ? (c!.data.IMMEUBLES as unknown[]).filter((x) => x !== immeubleId) : [];
    const recherches = c ? await lire(`bo_recherche?select=id&data->>ACHETEUR=eq.${encodeURIComponent(proprio)}&limit=1`) : [];
    if (c && !autres.length && !recherches.length) await rpc("bo_delete_doc", { p_table: "bo_contact", p_id: proprio }).catch(() => undefined);
  }
}

/**
 * L'e-mail « hors secteur » proposé au moment d'archiver un formulaire
 * (retour #443) : l'adresse du propriétaire, l'objet et le corps de MAV, avec
 * le lien de la page de la commune sur Plein Bail. Tout se relit et se change
 * à l'écran ; rien ne part d'ici.
 */
export async function apercuMailHorsSecteur(immeubleId: string): Promise<{
  to?: string; objet: string; corps: string; agent?: string;
}> {
  const im = await bqOne("bo_immeuble", immeubleId).catch(() => null);
  const proprio = im && typeof im.PROPRIETAIRE === "string" ? await bqOne("bo_contact", im.PROPRIETAIRE).catch(() => null) : null;
  const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "");
  const adresse = [S(im?.adresse_numero_rue), S(im?.adresse_rue), S(im?.adresse_zipcode), S(im?.adresse_ville)].filter(Boolean).join(" ") || "votre immeuble";
  const ville = S(im?.adresse_ville);
  const cp = S(im?.adresse_zipcode);
  /* La page de la commune se termine par le code INSEE, pas le code postal :
     on la retrouve dans le plan du site plutôt que de la deviner. */
  const { pageCommunePleinBail } = await import("@/lib/bo/commune-pleinbail");
  const pageVille = await pageCommunePleinBail(ville, cp);
  const { getAgents } = await import("@/lib/bubble/server");
  const agents = await getAgents().catch(() => []);
  const agent = agents.find((a) => a.id === S(im?.AGENT));
  const corps = [
    "Madame, Monsieur bonjour,",
    "",
    `Nous vous remercions d'avoir fait appel à France Immeuble pour l'estimation de votre immeuble sis ${adresse}.`,
    "",
    "Malheureusement, n'étant pas encore implantés dans la région, nous ne serons pas en mesure de vous délivrer une estimation.",
    "",
    "Nous vous invitons donc à réaliser l'estimation de votre bien directement en ligne sur https://www.pleinbail.fr/estimation/immeuble-de-rapport",
    "",
    "En rentrant la commune, la surface totale et les loyers hors charges, vous aurez une première estimation de votre bien.",
    "",
    "C'est un service que nous offrons à nos clients et c'est bien entendu totalement gratuit et sans inscription.",
    "",
    `Vous pouvez d'ores et déjà regarder les données de la commune sur ${pageVille}`,
    "",
    "Vous pourrez d'ailleurs mettre gratuitement votre immeuble en vente en cliquant sur le bouton « déposer une annonce » dans la barre de menu du site.",
    "",
    ...signatureMail({ nom: agent?.name, tel: agent?.tel }, { societe: "France Immeuble & Pleinbail" }),
  ].join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
  return {
    to: S(proprio?.email) || undefined,
    objet: `Estimation de votre immeuble sis ${adresse}`,
    corps,
    agent: agent?.name,
  };
}

/** Transfère le suivi du dossier à un autre agent. */
export async function transfererImmeuble(
  immeubleId: string,
  agentId: string,
  /** Le propriétaire suit l'immeuble : c'est ce qui fait foi en cas de
   *  contestation d'appartenance du client (retour MAV #29). */
  proprietaireId?: string | null,
) {
  /* Le refus part en clair : en production, Next masque le texte d'une erreur
     levée par une action serveur. */
  try {
    await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: immeubleId, p_patch: { AGENT: agentId } });
    if (proprietaireId) {
      await rpc("bo_patch_doc", { p_table: "bo_contact", p_id: proprietaireId, p_patch: { SUIVI: agentId } });
    }
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : "Transfert impossible." };
  }
  refresh(immeubleId);
  return { ok: true as const, message: "Dossier transféré." };
}

/**
 * Change le propriétaire d'un immeuble (retour #288).
 *
 * MAV : « il faudrait un bouton pour changer le propriétaire d'un immeuble.
 * Peut-être qu'on pourrait mettre une modale pour dire pourquoi (immeuble vendu
 * à, donc ça nous fait un historique) […] Je te demande ce bouton car quand
 * j'ai changé le client dans le mandat, donc le mandant, le propriétaire n'a
 * pas changé ici, ce qui aurait pourtant dû être fait. »
 *
 * Deux choses en une, et les deux comptent :
 *
 * — **Le lien change des deux côtés.** L'immeuble pointe vers son nouveau
 *   propriétaire, ET la fiche du nouveau propriétaire liste l'immeuble. Ne
 *   faire que la première moitié laisserait l'onglet « Immeubles » du client
 *   vide alors qu'il en possède un : c'est ce genre d'écart qui fait qu'on
 *   rappelle l'ancien vendeur.
 * — **Le changement laisse une trace.** Un immeuble qui change de mains sans
 *   rien dire efface une vente. Le suivi horodaté garde qui possédait quoi,
 *   quand, et pourquoi ça a bougé — c'est l'historique que MAV demande.
 *
 * L'ancien propriétaire n'est PAS délié de sa fiche : il a réellement possédé
 * ce bien, et c'est cette histoire-là qui vaut au fichier. Seul le lien
 * « propriétaire actuel » se déplace.
 */
export async function changerProprietaire(input: {
  immeubleId: string;
  nouveauId: string;
  /** Le nom, pour l'écrire en toutes lettres dans le suivi. */
  nouveauNom: string;
  ancienId?: string | null;
  ancienNom?: string;
  motif: string;
  agentId?: string;
}) {
  const now = new Date().toISOString();
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: input.immeubleId,
    p_patch: { PROPRIETAIRE: input.nouveauId, "Modified Date": now },
  });
  /* Piège de casse hérité de Bubble, et il coûte cher (retour #307) : sur un
     CONTACT la liste s'appelle `IMMEUBLES` en capitales, alors que sur un
     mandat, un suivi ou une offre elle s'écrit `IMMEUBLEs`. Écrire la seconde
     graphie sur un contact crée un champ parallèle que rien ne lit : la fiche
     annonçait « 0 immeuble » pour un propriétaire qui en avait un, et sa
     vignette au mandat aussi. */
  await rpc("bo_append_ref", {
    p_table: "bo_contact",
    p_id: input.nouveauId,
    p_key: "IMMEUBLES",
    p_value: input.immeubleId,
  });
  const depuis = input.ancienNom?.trim() ? ` (auparavant ${input.ancienNom.trim()})` : "";
  await rpc("bo_insert_doc", {
    p_table: "bo_suivi",
    p_id: newId(),
    p_doc: {
      Type: "Manuel",
      AGENT: input.agentId ?? null,
      CONTACT: input.nouveauId,
      IMMEUBLEs: [input.immeubleId],
      Canals: [],
      notes: `Changement de propriétaire — ${input.motif} : ${input.nouveauNom}${depuis}.`,
      date_start: now,
      "Created Date": now,
      "Modified Date": now,
      Statut: "Traité",
    },
  });
  refresh(input.immeubleId);
}

/** Renvoie le dossier à l'étape précédente du pipeline. */
export async function reculerStatut(immeubleId: string, statutActuel: number) {
  const cible = Math.max(1, statutActuel - 1);
  await setStatut(immeubleId, cible);
}

/** Renseigne l'apporteur d'affaire, choisi ou créé en base (retours #7 et #31). */
export async function setApporteur(immeubleId: string, nom: string | null, contactId?: string) {
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: immeubleId,
    p_patch: nom
      ? { apporteur_yn: true, apporteur_nom: nom, APPORTEUR: contactId ?? null }
      : { apporteur_yn: false, apporteur_nom: null, APPORTEUR: null },
  });
  refresh(immeubleId);
}

/**
 * Met un dossier en attente « peu important » (retours #139 et #141).
 *
 * MAV : « une option dans les "…" c'est passer en attente car peu important,
 * et du coup ils sont dans le "en attente" et ils sortent du "en cours" ». Ce
 * n'est pas un archivage — le dossier n'est pas mort, il est repoussé. D'où la
 * date de déblocage, qui est la seule chose qui distingue les deux.
 *
 * L'e-mail au propriétaire est facultatif et n'est jamais envoyé d'ici :
 * l'écran prépare, l'agent envoie (doctrine d'envoi du BO).
 */
export async function mettreEnAttente(input: {
  immeubleId: string;
  agentId: string;
  motif: string;
  /** Date de déblocage, ou rien pour « indéfiniment ». */
  dateRelance?: string;
}) {
  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_suivi",
    p_id: newId(),
    p_doc: cleanPatch({
      Type: "Manuel",
      AGENT: input.agentId,
      IMMEUBLEs: [input.immeubleId],
      notes: input.dateRelance
        ? `Mis en attente : ${input.motif} — à revoir le ${input.dateRelance.split("-").reverse().join("/")}`
        : `Mis en attente : ${input.motif}`,
      date_start: now,
      "Created Date": now,
      "Modified Date": now,
      Statut: "En attente",
      Motif_standby: input.motif,
      date_relance: input.dateRelance ? new Date(input.dateRelance).toISOString() : undefined,
    }),
  });
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: input.immeubleId,
    p_patch: cleanPatch({
      standby_Statut: "En attente",
      Motif_standby: input.motif,
      date_relance: input.dateRelance ? new Date(input.dateRelance).toISOString() : undefined,
      "Modified Date": now,
    }),
  });
  refresh(input.immeubleId);
}

/** Réactive un dossier en attente / à relancer. */
export async function reactiver(immeubleId: string) {
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: immeubleId,
    p_patch: { standby_Statut: "Traité" },
  });
  refresh(immeubleId);
}

/** Fait avancer (ou reculer) le statut pipeline. */
export async function setStatut(immeubleId: string, statutNum: number) {
  const label = STATUTS[statutNum];
  if (!label) throw new Error(`Statut inconnu: ${statutNum}`);
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: immeubleId,
    p_patch: { Statut: label },
  });
  refresh(immeubleId);
}

/* ---------- Lots (État locatif) ---------- */

/* `null` vide le champ, `undefined` le laisse tel quel : c'est la distinction
   qui permet d'effacer une case (retour #255). Voir `cleanPatch`. */
export type LotPatch = Partial<{
  batiment: string | null;
  etage: string | number | null;
  numero: number | null;
  Destination: string | null;
  Type_lot: string | null;
  surface_carrez: number | null;
  surface_sol: number | null;
  Type_bail: string | null;
  /** #171 — le lot auquel celui-ci est loué, sous un loyer global unique.
   *  `null` le détache : c'est ce qu'on envoie dès que le bail change. */
  lot_rattache: string | null;
  loyer: number | null;
  loyer_max: number | null;
  /** Charges mensuelles payées par le locataire (MAV, 04/12/26). */
  charges: number | null;
  /** Bail ferme : sa durée ferme, en années (MAV, 04/12 : « Ferme 12 ans »). */
  duree_ferme: number | null;
  /** Surfaces par niveau d'une ligne Commerce (MAV, 14/12). */
  niveaux: NiveauLot[] | null;
  Etat: string | null;
  Type_dpe: string | null;
  renov_year: number | null;
  commentaire: string | null;
  /** Le prix de vente retenu pour le lot, saisi à la main (vue Valeurs, 15/11/26). */
  prix_retenu: number | null;
  /** Tantièmes de copropriété du lot (vue Copropriété, 15/11/26). */
  tantiemes: number | null;
  /** « Sur combien » sont ces tantièmes, et le n° du lot de copropriété que
   *  porte le bail tout entier (MAV, 15/12, retour #675). */
  tantiemes_sur: number | null;
  lots_copro: string | null;
  /** Le lot avec lequel celui-ci se vend (cave ou parking rattaché pour la vente). */
  vente_avec: string | null;
  /** Rang d'affichage du tableau des lots (#82). */
  ordre: number;
}>;

/* `undefined` et la chaîne vide veulent dire « je n'ai rien à dire sur ce
   champ » : on ne les envoie pas. `null` veut dire « efface-le » et passe :
   `bo_patch_doc` concatène le patch au document, une valeur nulle y écrase
   donc l'ancienne. Sans cette nuance, aucune case ne pouvait être vidée. */
const cleanPatch = (p: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== ""));

/** Crée un lot pour un immeuble (numéro fourni par l'appelant). */
export async function addLot(immeubleId: string, lot: LotPatch) {
  const id = newId();
  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_lot",
    p_id: id,
    p_doc: { IMMEUBLE: immeubleId, "Created Date": now, "Modified Date": now, ...cleanPatch(lot) },
  });
  await rpc("bo_recompute_immeuble", { p_id: immeubleId });
  refresh(immeubleId);
  return id;
}

/** Met à jour un lot de lots modifiés (patch par lot). */
export async function updateLots(immeubleId: string, patches: { id: string; patch: LotPatch }[]) {
  for (const { id, patch } of patches) {
    const clean = cleanPatch(patch);
    if (Object.keys(clean).length === 0) continue;
    await rpc("bo_patch_doc", { p_table: "bo_lot", p_id: id, p_patch: clean });
  }
  await rpc("bo_recompute_immeuble", { p_id: immeubleId });
  refresh(immeubleId);
}

/** Duplique un lot existant (copie des champs, nouveau numéro). */
export async function duplicateLot(immeubleId: string, sourceLot: Record<string, unknown>, numero: number) {
  const id = newId();
  const now = new Date().toISOString();
  const copy = { ...sourceLot };
  delete copy._id;
  delete copy["Created Date"];
  delete copy["Modified Date"];
  delete copy.app_created;
  delete copy.app_modified;
  await rpc("bo_insert_doc", {
    p_table: "bo_lot",
    p_id: id,
    p_doc: { ...copy, IMMEUBLE: immeubleId, numero, "Created Date": now, "Modified Date": now },
  });
  await rpc("bo_recompute_immeuble", { p_id: immeubleId });
  refresh(immeubleId);
}

/** Supprime un lot (copié dans bo_trash, récupérable). */
export async function deleteLot(immeubleId: string, lotId: string) {
  await rpc("bo_delete_doc", { p_table: "bo_lot", p_id: lotId });
  await rpc("bo_recompute_immeuble", { p_id: immeubleId });
  refresh(immeubleId);
}

/* ---------- Baux / Locataires / Charges (État locatif) ---------- */

/** Crée un bail (réplique de la modale « Nouveau bail »). */
export async function addBail(
  immeubleId: string,
  input: {
    lotIds: string[];
    locataireIds: string[];
    Type_bail?: string | null;
    /* Retour #260 : « dans les conditions du bail on n'a pas besoin de savoir
       si le bailleur est personne morale ». Le champ reste accepté pour les
       baux déjà en base, il n'est plus demandé nulle part. */
    bailleur_pm?: boolean;
    loyer_init?: number | null;
    /** Dépôt de garantie (retour #260). */
    depot_garantie?: number | null;
    date_start?: string | null; // yyyy-mm-dd
    date_end?: string | null;
    /** IRL, ILAT, ILC ou ICC — l'indice qui régit la révision (retour #260). */
    indice_type?: string | null;
    indice_init?: number | null;
    indice_actuel?: number | null;
    statut: "en_cours" | "impayes" | "preavis" | "expulsion";
    commentaire?: string | null;
  },
) {
  const id = newId();
  const now = new Date().toISOString();
  const loyer_revised =
    input.loyer_init && input.indice_init && input.indice_actuel && input.indice_init > 0
      ? Math.round((input.loyer_init * input.indice_actuel) / input.indice_init)
      : undefined;
  await rpc("bo_insert_doc", {
    p_table: "bo_bail",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      LOTs: input.lotIds,
      LOCATAIREs: input.locataireIds,
      Type_bail: input.Type_bail,
      bailleur_pm: input.bailleur_pm,
      loyer_init: input.loyer_init,
      depot_garantie: input.depot_garantie,
      indice_type: input.indice_type,
      indice_init: input.indice_init,
      indice_actuel: input.indice_actuel,
      loyer_revised,
      date_start: input.date_start ? new Date(input.date_start).toISOString() : undefined,
      date_end: input.date_end ? new Date(input.date_end).toISOString() : undefined,
      activ: true,
      impayes: input.statut === "impayes",
      preavis: input.statut === "preavis",
      expulsion: input.statut === "expulsion",
      commentaire: input.commentaire,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  refresh(immeubleId);
  return id;
}

/**
 * Le bail d'un lot, créé s'il n'existe pas encore (retours #258, #260).
 *
 * MAV : « chaque bail devrait être créé automatiquement ici, au moins la
 * ligne, et du coup pas besoin de sélectionner le lot ». Un lot loué A un
 * bail : le faire créer à la main, en le rattachant à son lot dans une
 * seconde fenêtre, c'est demander deux fois la même information. L'écran
 * montre donc une ligne par lot, et c'est la première saisie qui la fait
 * exister en base.
 */
export async function bailDuLot(
  immeubleId: string,
  lotId: string,
  patch: BailPatch,
): Promise<string> {
  const p = new URLSearchParams({ select: "data", limit: "1" });
  p.append("data->>IMMEUBLE", `eq.${immeubleId}`);
  p.append("data->LOTs", `cs.["${lotId}"]`);
  const res = SB_KEY
    ? await fetch(`${SB_URL}/rest/v1/bo_bail?${p}`, {
        headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
        cache: "no-store",
      }).catch(() => null)
    : null;
  const rows = res?.ok ? ((await res.json()) as { data: Record<string, unknown> }[]) : [];
  const existant = rows[0]?.data?._id;
  if (existant) {
    await updateBail(immeubleId, String(existant), patch);
    return String(existant);
  }
  return addBail(immeubleId, {
    lotIds: [lotId], locataireIds: [], statut: "en_cours", ...patch,
  });
}

/** Ce qui se modifie sur un bail. `null` vide la case (voir `cleanPatch`). */
export type BailPatch = Partial<{
  Type_bail: string | null;
  loyer_init: number | null;
  depot_garantie: number | null;
  date_start: string | null;
  date_end: string | null;
  indice_type: string | null;
  indice_init: number | null;
  indice_actuel: number | null;
  statut: "en_cours" | "impayes" | "preavis" | "expulsion";
  commentaire: string | null;
}>;

/** Modifie un bail existant. */
export async function updateBail(immeubleId: string, bailId: string, patch: BailPatch) {
  const { statut, date_start, date_end, ...reste } = patch;
  const clean = cleanPatch({
    ...reste,
    date_start: date_start === null ? null : date_start ? new Date(date_start).toISOString() : undefined,
    date_end: date_end === null ? null : date_end ? new Date(date_end).toISOString() : undefined,
    ...(statut
      ? {
          activ: true,
          impayes: statut === "impayes",
          preavis: statut === "preavis",
          expulsion: statut === "expulsion",
        }
      : null),
    "Modified Date": new Date().toISOString(),
  });
  /* Le loyer révisé se déduit du loyer initial et des deux valeurs d'indice :
     le laisser saisir à part, c'est laisser entrer une incohérence. On le
     recalcule dès que l'un des trois bouge. */
  if (patch.loyer_init !== undefined || patch.indice_init !== undefined || patch.indice_actuel !== undefined) {
    const avant = await bqOne("bo_bail", bailId).catch(() => null);
    const n = (v: unknown) => (typeof v === "number" ? v : undefined);
    const l = patch.loyer_init ?? n(avant?.loyer_init);
    const i0 = patch.indice_init ?? n(avant?.indice_init);
    const i1 = patch.indice_actuel ?? n(avant?.indice_actuel);
    clean.loyer_revised = l && i0 && i1 && i0 > 0 ? Math.round((l * i1) / i0) : null;
  }
  await rpc("bo_patch_doc", { p_table: "bo_bail", p_id: bailId, p_patch: clean });
  refresh(immeubleId);
}

/** Supprime un bail (récupérable dans bo_trash). */
export async function deleteBail(immeubleId: string, bailId: string) {
  await rpc("bo_delete_doc", { p_table: "bo_bail", p_id: bailId });
  refresh(immeubleId);
}

/** Le profil que porte un locataire dans la base contacts (`Types`). */
const PROFIL_LOCATAIRE = "Locataire";

/** Ce qu'on sait d'un locataire quand vient le moment d'en faire un contact. */
type IdentiteLocataire = {
  pm?: boolean; pm_nom?: string | null;
  pp_civilite?: string | null; pp_prenom?: string | null; pp_nom?: string | null;
  phone?: string | null; email?: string | null;
};

/**
 * La fiche contact d'un locataire, dès qu'on connaît son e-mail.
 *
 * MAV : « quand on remplit les infos e-mail, téléphone, etc., ça les crée en
 * contact après, mais tant que ces infos sont pas remplies alors c'est pas
 * besoin » ; puis « il faut que quand on rentre au moins l'e-mail, ça crée le
 * contact avec la fonction locataire ».
 *
 * L'e-mail est le seuil, et pas le nom : un nom seul ne permet ni d'écrire, ni
 * de rapprocher deux fiches, ni de rattacher un message reçu. Une adresse, si.
 * C'est aussi elle qui sert de clé de rapprochement — un locataire déjà connu
 * comme apporteur ou comme acquéreur ne doit pas se dédoubler (retour #248),
 * il gagne simplement le profil « Locataire » en plus des siens.
 *
 * Sur un contact qui existe déjà, on ne COMPLÈTE que les cases vides. Un
 * locataire est une source d'information faible : son nom saisi à la volée dans
 * l'état locatif n'a aucune raison d'écraser une fiche renseignée à la main.
 *
 * RGPD (§8.3) : la fiche reste interne au BO. Rien de ce qui est écrit ici ne
 * franchit l'API publique marketplace, où le locataire reste anonyme.
 */
async function contactDuLocataire(x: IdentiteLocataire): Promise<string | null> {
  const email = (x.email ?? "").trim();
  if (!email.includes("@") || !SB_KEY) return null;

  const civilite = x.pm ? undefined : (x.pp_civilite ?? undefined) || undefined;
  const prenom = x.pm ? undefined : (x.pp_prenom ?? undefined) || undefined;
  const nom = x.pm ? (x.pm_nom ?? undefined) || undefined : (x.pp_nom ?? undefined) || undefined;
  const phone = (x.phone ?? undefined) || undefined;
  const now = new Date().toISOString();

  const p = new URLSearchParams({ select: "data", limit: "1" });
  p.append("data->>email", `ilike.${email.toLowerCase()}`);
  const res = await fetch(`${SB_URL}/rest/v1/bo_contact?${p}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    cache: "no-store",
  }).catch(() => null);
  const dejaLa = res?.ok ? ((await res.json()) as { data: Record<string, unknown> }[])[0]?.data : undefined;

  if (dejaLa) {
    const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const types = Array.isArray(dejaLa.Types) ? dejaLa.Types.map(String) : [];
    const patch: Record<string, unknown> = {};
    if (!types.includes(PROFIL_LOCATAIRE)) patch.Types = [...types, PROFIL_LOCATAIRE];
    const combler = (cle: string, v?: string) => { if (v && !texte(dejaLa[cle])) patch[cle] = v; };
    combler("Civilité", civilite);
    combler("prénom", prenom);
    combler("nom", nom);
    combler("portable", phone);
    if (x.pm) combler("entreprise_nom", nom);
    if (Object.keys(patch).length === 0) return String(dejaLa._id);
    patch["Modified Date"] = now;
    await rpc("bo_patch_doc", { p_table: "bo_contact", p_id: String(dejaLa._id), p_patch: patch });
    revalidatePath("/contacts");
    revalidatePath(`/contact/${String(dejaLa._id)}`);
    return String(dejaLa._id);
  }

  const id = newId();
  await rpc("bo_insert_doc", {
    p_table: "bo_contact",
    p_id: id,
    p_doc: cleanPatch({
      "Civilité": civilite,
      "prénom": prenom,
      nom,
      entreprise_nom: x.pm ? nom : undefined,
      email,
      portable: phone,
      Types: [PROFIL_LOCATAIRE],
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  revalidatePath("/contacts");
  return id;
}

/** Crée un locataire (réplique de la modale « Nouveau locataire »). */
export async function addLocataire(
  immeubleId: string,
  input: {
    pm: boolean;
    pm_nom?: string;
    pp_civilite?: string;
    pp_prenom?: string;
    pp_nom?: string;
    phone?: string;
    email?: string;
    lotIds: string[];
    commentaire?: string;
  },
) {
  const id = newId();
  const now = new Date().toISOString();
  const formatted = input.pm
    ? input.pm_nom ?? ""
    : [input.pp_prenom, input.pp_nom].filter(Boolean).join(" ");
  await rpc("bo_insert_doc", {
    p_table: "bo_locataire",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      LOTs: input.lotIds,
      pm: input.pm,
      pm_nom: input.pm_nom,
      "pp_civilité": input.pp_civilite,
      "pp_prénom": input.pp_prenom,
      pp_nom: input.pp_nom,
      phone: input.phone,
      email: input.email,
      formatted_name: formatted,
      commentaire: input.commentaire,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  await contactDuLocataire(input);
  refresh(immeubleId);
  return id;
}

/** Ce qui se modifie sur un locataire. */
export type LocatairePatch = Partial<{
  pm: boolean;
  pm_nom: string | null;
  pp_civilite: string | null;
  pp_prenom: string | null;
  pp_nom: string | null;
  phone: string | null;
  email: string | null;
  lotIds: string[];
  commentaire: string | null;
}>;

/** Modifie un locataire existant (retour #259 : la saisie se fait au tableau). */
export async function updateLocataire(
  immeubleId: string,
  locataireId: string,
  patch: LocatairePatch,
) {
  const avant = await bqOne("bo_locataire", locataireId).catch(() => null);
  const S2 = (v: unknown) => (typeof v === "string" ? v : undefined);
  const pm = patch.pm ?? avant?.pm === true;
  const nom = patch.pm_nom !== undefined ? patch.pm_nom : S2(avant?.pm_nom);
  const prenom = patch.pp_prenom !== undefined ? patch.pp_prenom : S2(avant?.["pp_prénom"]);
  const famille = patch.pp_nom !== undefined ? patch.pp_nom : S2(avant?.pp_nom);
  const clean = cleanPatch({
    pm: patch.pm,
    pm_nom: patch.pm_nom,
    "pp_civilité": patch.pp_civilite,
    "pp_prénom": patch.pp_prenom,
    pp_nom: patch.pp_nom,
    phone: patch.phone,
    email: patch.email,
    LOTs: patch.lotIds,
    commentaire: patch.commentaire,
    /* Le nom affiché se recompose : sans ça, corriger un prénom laissait
       l'ancien nom complet partout où il est repris. */
    formatted_name: pm ? (nom ?? "") : [prenom, famille].filter(Boolean).join(" "),
    "Modified Date": new Date().toISOString(),
  });
  await rpc("bo_patch_doc", { p_table: "bo_locataire", p_id: locataireId, p_patch: clean });
  /* L'e-mail arrive rarement du premier coup : le nom se saisit à la volée
     dans l'état locatif, l'adresse plus tard. La fiche contact se crée donc
     aussi à la modification, pas seulement à la création. */
  await contactDuLocataire({
    pm,
    pm_nom: nom,
    pp_civilite: patch.pp_civilite !== undefined ? patch.pp_civilite : S2(avant?.["pp_civilité"]),
    pp_prenom: prenom,
    pp_nom: famille,
    phone: patch.phone !== undefined ? patch.phone : S2(avant?.phone),
    email: patch.email !== undefined ? patch.email : S2(avant?.email),
  });
  refresh(immeubleId);
}

/**
 * Le locataire d'un lot, créé s'il n'existe pas encore (retours #258, #260).
 *
 * MAV : « quand le locataire est créé depuis l'état locatif directement,
 * sachant que c'est qu'une ligne de texte, alors c'est le nom qui est rempli,
 * et ça sera à l'agent de séparer le nom et le prénom dans la modale ». On ne
 * devine donc pas où couper : le texte saisi va dans le nom de famille, et la
 * fiche du locataire permet de le répartir ensuite.
 */
export async function locataireDuLot(
  immeubleId: string,
  lotId: string,
  nom: string,
): Promise<string | null> {
  const propre = nom.trim();
  const p = new URLSearchParams({ select: "data", limit: "1" });
  p.append("data->>IMMEUBLE", `eq.${immeubleId}`);
  p.append("data->LOTs", `cs.["${lotId}"]`);
  const res = SB_KEY
    ? await fetch(`${SB_URL}/rest/v1/bo_locataire?${p}`, {
        headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
        cache: "no-store",
      }).catch(() => null)
    : null;
  const rows = res?.ok ? ((await res.json()) as { data: Record<string, unknown> }[]) : [];
  const existant = rows[0]?.data?._id;
  if (existant) {
    await updateLocataire(immeubleId, String(existant), { pp_nom: propre || null });
    return String(existant);
  }
  if (!propre) return null;
  return addLocataire(immeubleId, { pm: false, pp_nom: propre, lotIds: [lotId] });
}

/** Supprime un locataire (récupérable dans bo_trash). */
export async function deleteLocataire(immeubleId: string, locataireId: string) {
  await rpc("bo_delete_doc", { p_table: "bo_locataire", p_id: locataireId });
  refresh(immeubleId);
}

/** Crée une charge annuelle et recalcule les totaux de charges du bien. */
export async function addCharge(
  immeubleId: string,
  input: {
    Type_charge: string;
    type_autre?: string;
    total_an?: number;
    recup_an?: number;
    non_recup_an?: number;
    commentaire?: string;
  },
) {
  const id = newId();
  const now = new Date().toISOString();
  const total =
    input.total_an ?? ((input.recup_an ?? 0) + (input.non_recup_an ?? 0) || undefined);
  await rpc("bo_insert_doc", {
    p_table: "bo_charge",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      Type_charge: input.Type_charge,
      type_autre: input.type_autre,
      total_an: total,
      recup_an: input.recup_an,
      non_recup_an: input.non_recup_an ?? (total !== undefined ? total - (input.recup_an ?? 0) : undefined),
      commentaire: input.commentaire,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  await rpc("bo_recompute_immeuble", { p_id: immeubleId });
  refresh(immeubleId);
  return id;
}

/** Modifie une charge existante puis recalcule les totaux. */
/* La nature et le commentaire se modifient depuis la même fenêtre que la
   création (retour #257). `null` vide une case, comme pour les lots (#255) :
   un montant effacé doit disparaître, pas revenir. */
export async function updateCharge(
  immeubleId: string,
  chargeId: string,
  patch: Partial<{
    Type_charge: string;
    type_autre: string | null;
    total_an: number | null;
    recup_an: number | null;
    non_recup_an: number | null;
    commentaire: string | null;
  }>,
) {
  const clean = cleanPatch({ ...patch, "Modified Date": new Date().toISOString() });
  await rpc("bo_patch_doc", { p_table: "bo_charge", p_id: chargeId, p_patch: clean });
  await rpc("bo_recompute_immeuble", { p_id: immeubleId });
  refresh(immeubleId);
}

/** Supprime une charge (récupérable) puis recalcule les totaux. */
export async function deleteCharge(immeubleId: string, chargeId: string) {
  await rpc("bo_delete_doc", { p_table: "bo_charge", p_id: chargeId });
  await rpc("bo_recompute_immeuble", { p_id: immeubleId });
  refresh(immeubleId);
}

/* ---------- Emplacement (adresse / parcelles-PLU / prix du secteur) ---------- */

/* Les `_geo` acceptent `null` — et pas seulement la chaîne vide, que
   `cleanPatch` écarterait. Retaper à la main le nom d'un point d'intérêt rend
   ses coordonnées fausses : il faut pouvoir les effacer, pas seulement les
   laisser tranquilles (retour #186). */
export type EmplacementPatch = Partial<{
  emp_gare_name: string; emp_gare_time: number; emp_gare_moyen: string; emp_gare_geo: string | null;
  emp_bus_name: string; emp_bus_time: number; emp_bus_moyen: string; emp_bus_geo: string | null;
  emp_route_name: string; emp_route_time: number; emp_route_moyen: string; emp_route_geo: string | null;
  emp_school_name: string; emp_school_time: number; emp_school_moyen: string; emp_school_geo: string | null;
  emp_com_name: string; emp_com_time: number; emp_com_moyen: string; emp_com_geo: string | null;
  emp_autre_name: string; emp_autre_time: number; emp_autre_moyen: string; emp_autre_geo: string | null;
  emp_population: number; emp_revenus: number;
  emp_zone_tendue: boolean; emp_tension_locative: string;
  /* Retour #387 — les points d'intérêt AJOUTÉS par l'agent, au-delà des six
     cases du BO. Bubble n'a pas de champ pour eux : ils vivent dans une liste
     JSON de la fiche (le miroir est en jsonb, une clé nouvelle y passe comme
     `emp_*_geo` l'a fait au #186). Le tableau est envoyé entier à chaque
     enregistrement, vide compris : c'est ce qui fait qu'une suppression tient. */
  emp_points: { type: string; name: string; time?: number; moyen: string; geo?: string }[];
  plu_zone: string; plu_Type_zone: string; plu_hauteur: number; plu_emprise: number;
  ter_surface: number; ter_facade: number;
}>;

/* ---------- Tension locative (retour #389) ---------- */

/* MAV : « essaye de faire en sorte de préremplir la tension locative, avant ça
   le faisait tout seul ». Aucune de nos bases ne la porte : `bo_villes_stats`
   sait si la commune est en zone tendue (un oui/non réglementaire), pas la
   tension au sens de LOCservice, dont l'échelle est celle de la fiche. On va
   donc la lire là où l'agent la lisait à la main : sur la page du tensiomètre
   de la commune, dont le premier cadran — « facilité à trouver une location »
   — porte sa valeur en clair dans son libellé accessible. */
const TENSION_LOCSERVICE: Record<string, string> = {
  "très difficile": "Très forte",
  "difficile": "Forte",
  "moyen": "Modérée",
  "facile": "Faible",
  "très facile": "Très faible",
};

/** La tension locative d'une commune selon LOCservice, dans l'échelle de la
 *  fiche (`TENSIONS_LOCATIVES`) ; `null` si la page ne se lit pas. */
export async function tensionLocservice(insee: string): Promise<string | null> {
  if (!/^\d[0-9AB]\d{3}$/i.test(insee)) return null;
  const res = await fetch(`https://www.locservice.fr/tensiometre/tensiometre-${insee}.html`, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; BO France Immeuble)" },
    // Une commune ne change pas de tension d'une semaine à l'autre : un mois.
    next: { revalidate: 2592000 },
  }).catch(() => null);
  if (!res?.ok) return null;
  const html = await res.text();
  const m = html.match(/aria-label="1\/ Facilit[^:"]*:\s*([^"]+)"/);
  const cle = m?.[1]?.trim().toLowerCase();
  return cle ? TENSION_LOCSERVICE[cle] ?? null : null;
}

/** Met à jour les données d'emplacement / PLU de l'immeuble. */
export async function updateEmplacement(immeubleId: string, patch: EmplacementPatch) {
  const clean = cleanPatch(patch as Record<string, unknown>);
  if (Object.keys(clean).length === 0) return;
  await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: immeubleId, p_patch: clean });
  refresh(immeubleId);
}

/* Terrain : dans le BO, la surface de l'encadré or est la somme
   des parcelles. On les recalcule à chaque ajout/retrait pour que l'encadré,
   la description du bien et le dossier de vente racontent la même chose. */
async function syncTerrain(immeubleId: string) {
  const im = await bqOne("bo_immeuble", immeubleId);
  const ids = Array.isArray(im?.PARCELLEs) ? (im.PARCELLEs as string[]) : [];
  if (ids.length === 0) return;
  const parcelles = await bqIn("bo_parcelle", ids);
  const somme = (cle: string) =>
    parcelles.reduce((s, p) => s + (typeof p[cle] === "number" ? (p[cle] as number) : 0), 0);
  // Une somme nulle veut dire « les parcelles ne portent pas l'information »,
  // pas « le terrain fait zéro » : on laisse alors la valeur déjà saisie.
  /* La façade n'est plus une somme : elle est UNE pour tout le terrain et se
     saisit sur l'immeuble (retours #554–#557). */
  const patch = cleanPatch({
    ter_surface: somme("superficie") || undefined,
  });
  if (Object.keys(patch).length === 0) return;
  await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: immeubleId, p_patch: patch });
}

/** Ajoute une parcelle cadastrale (liée via le tableau PARCELLEs de l'immeuble). */
export async function addParcelle(
  immeubleId: string,
  input: { ref_cadastre: string; superficie?: number; facade?: number; idu?: string },
) {
  const id = newId();
  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_parcelle",
    p_id: id,
    p_doc: cleanPatch({ ...input, "Created Date": now, "Modified Date": now }),
  });
  await rpc("bo_append_ref", { p_table: "bo_immeuble", p_id: immeubleId, p_key: "PARCELLEs", p_value: id });
  await syncTerrain(immeubleId);
  refresh(immeubleId);
}

/**
 * Reporte sur l'immeuble la parcelle et la surface saisies au mandat (#175).
 *
 * MAV : « dans le mandat j'ai donné un numéro de parcelle et une surface,
 * mais je n'ai pas l'impression que cela a rempli ici, ce qui est dommage. »
 * En effet : c'était rangé dans le mandat, et nulle part ailleurs. Une
 * référence cadastrale appartient pourtant à l'immeuble, pas au document.
 *
 * On n'écrase jamais : si la parcelle existe déjà sur la fiche, on la laisse
 * telle quelle — la fiche est la référence, le mandat ne fait que la nourrir
 * quand elle est vide.
 */
export async function reporterCadastre(
  immeubleId: string,
  ref: string,
  surface?: number,
) {
  const propre = ref.trim();
  if (!propre) return;
  const im = await bqOne("bo_immeuble", immeubleId);
  const ids = Array.isArray(im?.PARCELLEs) ? (im!.PARCELLEs as string[]) : [];
  /* Même parcelle écrite de deux façons — « 000 0H 17 » et « H 17 » : on
     compare sans espaces ni zéros de remplissage, comme l'écran Parcelles. */
  const cle = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+/, "");
  for (const id of ids) {
    const p = await bqOne("bo_parcelle", id);
    if (p && cle(String(p.ref_cadastre ?? "")) === cle(propre)) return;
  }
  await addParcelle(immeubleId, { ref_cadastre: propre, superficie: surface });
}

/**
 * Corrige une parcelle déjà au dossier (retour #295).
 *
 * MAV : « quand je clique sur ajouter les parcelles trouvées, il faut quand
 * même que je puisse ajouter la longueur de façade, si tu ne peux pas trouver
 * l'info toi-même, et que je puisse ajouter aussi d'autres parcelles. »
 *
 * Le cadastre donne la référence et la superficie ; la façade, il ne la donne
 * pas — elle se mesure sur le plan. Une parcelle ajoutée automatiquement
 * n'était plus modifiable qu'en la supprimant pour la resaisir, ce qui faisait
 * perdre la superficie officielle au passage.
 */
export async function updateParcelle(
  immeubleId: string,
  parcelleId: string,
  patch: { ref_cadastre?: string; superficie?: number | null; facade?: number | null; idu?: string },
) {
  await rpc("bo_patch_doc", {
    p_table: "bo_parcelle",
    p_id: parcelleId,
    p_patch: cleanPatch({ ...patch, "Modified Date": new Date().toISOString() }),
  });
  await syncTerrain(immeubleId);
  refresh(immeubleId);
}

/** Retire une parcelle (corbeille + retrait du tableau PARCELLEs). */
export async function deleteParcelle(immeubleId: string, parcelleId: string) {
  await rpc("bo_delete_doc", { p_table: "bo_parcelle", p_id: parcelleId });
  await rpc("bo_remove_ref", { p_table: "bo_immeuble", p_id: immeubleId, p_key: "PARCELLEs", p_value: parcelleId });
  await syncTerrain(immeubleId);
  refresh(immeubleId);
}

/** Photo du plan de parcelle entourée (champ `ter_parcelle_img` du BO). */
export async function uploadPhotoParcelle(immeubleId: string, fd: FormData) {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("Aucun fichier");
  if (file.size > 15 * 1024 * 1024) throw new Error("Fichier trop lourd (15 Mo max)");
  const path = `photos/${immeubleId}/parcelle-${Date.now()}-${safeName(file.name)}`;
  await uploadToBucket(path, file);
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: immeubleId,
    p_patch: { ter_parcelle_img: `storage:${path}` },
  });
  refresh(immeubleId);
  return `/api/photo?s=${encodeURIComponent(path)}`;
}

/**
 * Retour #598 : « on peut pas avoir une capture du cadastre et de la parcelle
 * concernée automatiquement ? » Si : la vue aérienne de l'IGN, le plan
 * cadastral par-dessus, et la (les) parcelle(s) du bien entourée(s) en rouge,
 * avec leur référence. Les parcelles viennent de la fiche (leur identifiant
 * cadastral), sinon de celle qui se trouve sous le point d'adresse.
 * L'image prend la place du « plan de la parcelle » ; l'agent peut toujours
 * la remplacer par la sienne.
 */
export async function capturerPlanParcelle(immeubleId: string): Promise<string> {
  const { pngDepuisHtml } = await import("./pdf");
  const adr = await bqOne("bo_adresse", await idAdresse(immeubleId));
  const geo = adr?.geo as { lat?: number; lng?: number } | undefined;
  const lat = typeof geo?.lat === "number" ? geo.lat : undefined;
  const lon = typeof geo?.lng === "number" ? geo.lng : undefined;
  if (lat === undefined || lon === undefined) throw new Error("Adresse non géocodée : impossible de situer la parcelle.");

  type Feature = { geometry?: { type: string; coordinates: unknown }; properties?: { section?: string; numero?: string; idu?: string; com_abs?: string } };
  const carto = async (q: string): Promise<Feature[]> => {
    const r = await fetch(`https://apicarto.ign.fr/api/cadastre/parcelle?${q}`, { cache: "no-store", signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!r?.ok) return [];
    return (((await r.json().catch(() => null)) as { features?: Feature[] } | null)?.features ?? []);
  };
  const lire = async (chemin: string) => {
    const r = await fetch(`${SB_URL}/rest/v1/${chemin}`, { headers: { apikey: SB_KEY ?? "", Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" });
    return r.ok ? ((await r.json()) as { id: string; data: Record<string, unknown> }[]) : [];
  };
  // Les parcelles de la fiche, par leur identifiant cadastral (INSEE + préfixe + section + numéro).
  const fiche = await lire(`bo_parcelle?select=id,data&data->>IMMEUBLE=eq.${encodeURIComponent(immeubleId)}&limit=20`);
  let features: Feature[] = [];
  for (const p of fiche) {
    const idu = typeof p.data.idu === "string" ? p.data.idu.trim() : "";
    const m = idu.match(/^(\d[\dAB]\d{3})(\d{3})([A-Z0-9]{2})(\d{4})$/);
    if (!m) continue;
    features.push(...(await carto(`code_insee=${m[1]}&com_abs=${m[2]}&section=${m[3]}&numero=${m[4]}`)));
  }
  if (!features.length) features = await carto(`geom=${encodeURIComponent(JSON.stringify({ type: "Point", coordinates: [lon, lat] }))}`);

  // Les anneaux extérieurs, en [lon, lat].
  const anneaux: { pts: [number, number][]; ref: string }[] = [];
  for (const f of features) {
    const g = f.geometry;
    const polys = g?.type === "MultiPolygon" ? (g.coordinates as [number, number][][][]) : g?.type === "Polygon" ? [g.coordinates as [number, number][][]] : [];
    const pr = f.properties ?? {};
    const ref = [pr.section, pr.numero ? String(parseInt(pr.numero, 10)) : ""].filter(Boolean).join(" ");
    for (const poly of polys) if (poly[0]?.length) anneaux.push({ pts: poly[0], ref });
  }

  // Le cadre : la parcelle et ses abords, au format 3:2, jamais moins de 70 m de large.
  const W = 900, H = 600;
  const kx = Math.cos((lat * Math.PI) / 180) * 111_320; // m par degré de longitude
  const ky = 110_574; // m par degré de latitude
  const tous = anneaux.flatMap((a) => a.pts);
  let [x0, x1, y0, y1] = tous.length
    ? [Math.min(...tous.map((p) => p[0])), Math.max(...tous.map((p) => p[0])), Math.min(...tous.map((p) => p[1])), Math.max(...tous.map((p) => p[1]))]
    : [lon, lon, lat, lat];
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let largeurM = Math.max(70, (x1 - x0) * kx * 2.2, (y1 - y0) * ky * 2.2 * (W / H));
  largeurM = Math.min(largeurM, 1200);
  const hauteurM = largeurM * (H / W);
  [x0, x1] = [cx - largeurM / 2 / kx, cx + largeurM / 2 / kx];
  [y0, y1] = [cy - hauteurM / 2 / ky, cy + hauteurM / 2 / ky];

  const wms = (couche: string, format: string, transparent: boolean) =>
    `https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${couche}&STYLES=&CRS=CRS:84` +
    `&BBOX=${x0},${y0},${x1},${y1}&WIDTH=${W}&HEIGHT=${H}&FORMAT=${encodeURIComponent(format)}${transparent ? "&TRANSPARENT=true" : ""}`;
  const X = (v: number) => (((v - x0) / (x1 - x0)) * W).toFixed(1);
  const Y = (v: number) => (((y1 - v) / (y1 - y0)) * H).toFixed(1);
  const formes = anneaux.map((a) =>
    `<polygon points="${a.pts.map((p) => `${X(p[0])},${Y(p[1])}`).join(" ")}" fill="rgba(220,38,38,.18)" stroke="#dc2626" stroke-width="4" stroke-linejoin="round"/>`).join("");
  const etiquettes = anneaux.filter((a) => a.ref).map((a) => {
    const mx = a.pts.reduce((t, p) => t + p[0], 0) / a.pts.length, my = a.pts.reduce((t, p) => t + p[1], 0) / a.pts.length;
    return `<div style="position:absolute;left:${X(mx)}px;top:${Y(my)}px;transform:translate(-50%,-50%);background:#fff;color:#b91c1c;border:2px solid #dc2626;border-radius:6px;padding:2px 8px;font:700 15px Arial,sans-serif">${a.ref}</div>`;
  }).join("");
  // Sans parcelle trouvée, le point d'adresse.
  const point = anneaux.length ? "" : `<circle cx="${X(lon)}" cy="${Y(lat)}" r="9" fill="#dc2626" stroke="#fff" stroke-width="3"/>`;
  const echelle = Math.round(largeurM / 9 / 5) * 5 || 5; // une barre d'environ 1/9 de la largeur
  const html =
    `<body style="margin:0"><div style="position:relative;width:${W}px;height:${H}px;overflow:hidden;background:#eee">` +
    `<img src="${wms("ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg", false)}" width="${W}" height="${H}" style="position:absolute;inset:0">` +
    `<img src="${wms("CADASTRALPARCELS.PARCELLAIRE_EXPRESS", "image/png", true)}" width="${W}" height="${H}" style="position:absolute;inset:0">` +
    `<svg width="${W}" height="${H}" style="position:absolute;inset:0">${formes}${point}</svg>${etiquettes}` +
    `<div style="position:absolute;left:14px;bottom:12px;background:rgba(255,255,255,.9);border-radius:4px;padding:4px 8px;font:12px Arial,sans-serif;color:#222">` +
    `<div style="width:${((echelle / largeurM) * W).toFixed(0)}px;height:5px;border:2px solid #222;border-top:0"></div>${echelle} m · Source : IGN, cadastre</div>` +
    `</div></body>`;
  const png = await pngDepuisHtml(html, W, H);

  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
  const path = `photos/${immeubleId}/parcelle-cadastre-${Date.now()}.png`;
  const up = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SB_KEY}`, "Content-Type": "image/png", "x-upsert": "true" },
    body: new Uint8Array(png),
  });
  if (!up.ok) throw new Error(`Upload storage ${up.status}: ${(await up.text()).slice(0, 200)}`);
  await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: immeubleId, p_patch: { ter_parcelle_img: `storage:${path}` } });
  refresh(immeubleId);
  return `/api/photo?s=${encodeURIComponent(path)}`;
}

/** Retire la photo de parcelle (le fichier reste dans le bucket). */
export async function supprimerPhotoParcelle(immeubleId: string) {
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: immeubleId,
    p_patch: { ter_parcelle_img: null },
  });
  refresh(immeubleId);
}

const DEST_PREFIX: Record<string, string> = {
  Logement: "hab", Commerce: "com", Bureau: "bur", Parking: "parking", Cave: "cave",
};

/** Enregistre les valeurs de secteur d'une destination (modale « Modifier les
 *  valeurs du secteur ») dans le relevé prix_secteur de l'immeuble, et
 *  recalcule les valeurs globales (moyenne pondérée par la surface des lots). */
export async function saveSecteurDest(
  immeubleId: string,
  secteurId: string | null,
  dest: string,
  values: {
    loyer?: number; prix?: number; renta?: number; commentaire?: string;
    /* Retour #391 — « la vignette est rouge tant que j'ai pas vérifié et
       confirmé ou modifié les prix ». Les repères se posent tout seuls dans la
       vignette ; ce drapeau dit qu'un agent les a regardés. Une destination à
       la fois : `hab_check_ok`, `com_check_ok`… sur le modèle du `0 - check_ok`
       global que Bubble posait déjà sur le relevé. */
    check_ok?: boolean;
  },
  poids: { dest: string; carrez: number }[],
) {
  const prefix = DEST_PREFIX[dest] ?? "autre";
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = cleanPatch({
    [`${prefix}_loyer_retenu`]: values.loyer,
    [`${prefix}_prix_retenu`]: values.prix,
    [`${prefix}_renta_retenu`]: values.renta,
    [`${prefix}_commentaire`]: values.commentaire,
    [`${prefix}_check_ok`]: values.check_ok,
    [`${prefix}_check_le`]: values.check_ok ? now : undefined,
    "0 - date": now,
  });

  let id = secteurId;
  if (!id) {
    id = newId();
    await rpc("bo_insert_doc", {
      p_table: "bo_prix_secteur",
      p_id: id,
      p_doc: { "0 - IMMEUBLE": immeubleId, "Created Date": now, "Modified Date": now, ...patch },
    });
  } else {
    await rpc("bo_patch_doc", { p_table: "bo_prix_secteur", p_id: id, p_patch: patch });
  }

  // Globaux « 0 - … » : moyenne des <dest>_*_retenu pondérée par la surface.
  await rpc("bo_secteur_recompute_globals", { p_id: id, p_poids: poids });
  refresh(immeubleId);
}

/* ---------- Le bien vendu par lot : nature, bail, copropriété (§7.11) ---------- */

/** Ce que portent les pages « Bail et locataire », « Copropriété » et l'emplacement commercial. */
export type LotCoproPatch = Partial<{
  en_copropriete: boolean;
  /** Immeuble entier placé sous le régime de la copropriété (cadrage du 11/12). */
  immeuble_copro: boolean;
  /** Vendu au détail : une maison, un appartement (MAV, 18/12, lib/bo/vente-detail.ts). */
  vente_detail: boolean;
  bail_local: BailLocal;
  locataire_local: LocataireLocal;
  copro: Copro;
  emp_commerce: EmplacementCommerce;
  /** Exposition, vue, mot sur le quotidien d'un logement vide (23/12). */
  logement: Record<string, unknown>;
  /** Une partie du bloc seulement (MAV, 16/12) : « Le local » (atouts) et
   *  l'onglet Emplacement (quartier, qualité, passants) écrivent chacun leurs
   *  clés sans écraser celles de l'autre. `null` efface une clé. */
  emp_commerce_partiel: Partial<Record<keyof EmplacementCommerce, unknown>>;
}>;

/**
 * Enregistre « en copropriété » et les blocs propres à un bien en copropriété. Chaque bloc est
 * envoyé entier : `bo_patch_doc` fusionne au premier niveau, un bloc partiel
 * effacerait donc ses autres lignes.
 */
export async function updateLotCopro(immeubleId: string, patch: LotCoproPatch) {
  const clean: Record<string, unknown> = {};
  if (patch.en_copropriete !== undefined) clean.en_copropriete = patch.en_copropriete === true;
  if (patch.immeuble_copro !== undefined) clean.immeuble_copro = patch.immeuble_copro === true;
  if (patch.vente_detail !== undefined) clean.vente_detail = patch.vente_detail === true;
  for (const k of ["bail_local", "locataire_local", "copro", "emp_commerce", "logement"] as const) {
    const v = patch[k];
    if (v && typeof v === "object" && !Array.isArray(v)) clean[k] = v;
  }
  if (patch.emp_commerce_partiel && typeof patch.emp_commerce_partiel === "object") {
    const im = await bqOne("bo_immeuble", immeubleId);
    const avant = (im?.emp_commerce && typeof im.emp_commerce === "object" ? im.emp_commerce : {}) as Record<string, unknown>;
    const apres: Record<string, unknown> = { ...avant };
    for (const [k, v] of Object.entries(patch.emp_commerce_partiel)) {
      if (v === null || v === undefined) delete apres[k];
      else apres[k] = v;
    }
    clean.emp_commerce = apres;
  }
  if (Object.keys(clean).length === 0) return;
  await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: immeubleId, p_patch: clean });
  refresh(immeubleId);
}

/**
 * Ce que le registre public sait d'une société, pour préremplir le locataire
 * d'un local (MAV, 20/11 : « si tu peux préremplir directement c'est beaucoup
 * mieux »). Rien n'est enregistré : l'agent relit, puis enregistre.
 */
export async function societeDuSiren(
  siren: string,
): Promise<{ ok: true; societe: SocieteRegistre } | { ok: false; erreur: string }> {
  const s = siren.replace(/\D/g, "");
  if (s.length !== 9) return { ok: false, erreur: "Un SIREN compte neuf chiffres." };
  const r = await fetch(`https://recherche-entreprises.api.gouv.fr/search?q=${s}&per_page=1`, { cache: "no-store" }).catch(() => null);
  if (!r?.ok) return { ok: false, erreur: "Le registre des entreprises ne répond pas. Réessayez dans un instant." };
  const d = (await r.json().catch(() => null)) as { results?: Record<string, unknown>[] } | null;
  const e = d?.results?.find((x) => x.siren === s);
  const societe = e ? lireRegistre(e) : null;
  if (!societe) return { ok: false, erreur: "Aucune société à ce numéro dans le registre." };
  return { ok: true, societe };
}

/**
 * Retrouver la société locataire par son nom, son enseigne ou son SIREN
 * (annuaire des entreprises, ouvert). On cherche d'abord dans le code postal
 * du bien — l'établissement loué y est —, puis partout si c'est maigre. Rien
 * n'est enregistré : l'agent choisit, le registre préremplit, il enregistre.
 */
export async function chercherLocataire(
  q: string, bien: { cp?: string; rue?: string },
): Promise<{ ok: true; trouves: LocataireTrouve[] } | { ok: false; erreur: string }> {
  const t = (q ?? "").trim();
  if (t.replace(/\s/g, "").length < 3) return { ok: true, trouves: [] };
  const base = `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(t)}&per_page=10&page=1`;
  const lire = async (url: string) => {
    const r = await fetch(url, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return null;
    const d = (await r.json().catch(() => null)) as { results?: unknown[] } | null;
    return d?.results ?? [];
  };
  const cp = (bien.cp ?? "").replace(/\D/g, "");
  const ici = /^\d{5}$/.test(cp) ? await lire(`${base}&code_postal=${cp}`) : [];
  const partout = !ici || ici.length < 4 ? await lire(base) : [];
  if (ici === null && partout === null) return { ok: false, erreur: "Le registre des entreprises ne répond pas. Réessayez dans un instant." };
  return { ok: true, trouves: lireLocataires([...(ici ?? []), ...(partout ?? [])], { rue: bien.rue }).slice(0, 8) };
}

/**
 * Les établissements de la même activité autour d'un local, dans le
 * répertoire Sirene (API Recherche d'entreprises, ouverte) — pour la page
 * « Le secteur » (lot 2, 14/12) : combien il y en a dans le rayon, et combien
 * ont ouvert depuis un an. Rien n'est enregistré : l'agent relit, puis
 * enregistre l'écran.
 */
export async function etablissementsAutour(
  lat: number, lon: number, naf: string, rayonM = 300,
): Promise<{ ok: true; n: number; ouverts12: number } | { ok: false; erreur: string }> {
  const code = (naf ?? "").trim().toUpperCase();
  if (!/^\d{2}\.\d{2}[A-Z]$/.test(code)) return { ok: false, erreur: "Il faut le code NAF du locataire (ex. 56.10A)." };
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, erreur: "Adresse non géolocalisée." };
  const ilYaUnAn = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  let n = 0, ouverts12 = 0;
  for (let page = 1; page <= 4; page++) {
    const url = `https://recherche-entreprises.api.gouv.fr/near_point?lat=${lat}&long=${lon}&radius=${rayonM / 1000}`
      + `&activite_principale=${code}&per_page=25&page=${page}`;
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!r?.ok) return page === 1 ? { ok: false, erreur: "Le répertoire Sirene ne répond pas. Réessayez dans un instant." } : { ok: true, n, ouverts12 };
    const d = (await r.json().catch(() => null)) as {
      results?: { matching_etablissements?: { etat_administratif?: string; activite_principale?: string; date_creation?: string }[] }[];
      total_pages?: number;
    } | null;
    for (const u of d?.results ?? []) {
      for (const e of u.matching_etablissements ?? []) {
        if (e.etat_administratif && e.etat_administratif !== "A") continue;
        if (e.activite_principale && e.activite_principale !== code) continue;
        n += 1;
        if ((e.date_creation ?? "") >= ilYaUnAn) ouverts12 += 1;
      }
    }
    if (!d?.total_pages || page >= d.total_pages) break;
  }
  return { ok: true, n, ouverts12 };
}

/**
 * Les copropriétés inscrites au registre national autour d'un bien (cadrage
 * du 11/12) : celles de la même adresse d'abord. L'agent choisit ; rien n'est
 * enregistré ici. Le registre est lu par la plateforme ouverte Koumoul, qui le
 * rend cherchable par distance.
 */
export async function coproprietesAutour(lat: number, lon: number, adresse: string): Promise<
  { ok: true; coproprietes: CoproRegistre[] } | { ok: false; erreur: string }
> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, erreur: "Adresse non géolocalisée : renseignez-la dans Emplacement › Adresse." };
  const champs = ["nom_copropriete", "adresse_complete", "adresse", "immatriculation", "nb_total_lots", "nb_total_lots_usage", "nb_lots_habitation",
    "type_syndic", "raison_sociale_representant", "syndicat_cooperatif", "date_reglement", "periode_construction"].join(",");
  const url = `https://opendata.koumoul.com/data-fair/api/v1/datasets/rnic/lines?geo_distance=${lon},${lat},80&size=12&select=${champs}`;
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!r?.ok) return { ok: false, erreur: "Le registre des copropriétés ne répond pas. Réessayez dans un instant." };
  const d = (await r.json().catch(() => null)) as { results?: Record<string, unknown>[] } | null;
  const coproprietes = lireRegistreCopro(d?.results ?? [], adresse).slice(0, 6);
  if (!coproprietes.length) return { ok: false, erreur: "Aucune copropriété inscrite au registre à moins de 80 m de l'adresse." };
  return { ok: true, coproprietes };
}

/* ---------- État technique (composants / travaux) ---------- */

/** Année de construction + état général du bâti. */
export async function updateTechnique(
  immeubleId: string,
  patch: Partial<{ year_constru: number; Etat: string }>,
) {
  const clean = cleanPatch(patch as Record<string, unknown>);
  if (Object.keys(clean).length === 0) return;
  await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: immeubleId, p_patch: clean });
  refresh(immeubleId);
}

/** Crée un composant du bâti (modale « Nouveau composant »). */
export async function addComposant(
  immeubleId: string,
  input: {
    Type_composant: string;
    type_composant_autre?: string;
    Type_materiau?: string;
    type_materiau_autre?: string;
    Etat?: string;
    renov_year?: number;
    renov_txt?: string;
    commentaire?: string;
  },
) {
  const id = newId();
  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_composant",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      Type_composant: input.Type_composant,
      type_composant_autre: input.type_composant_autre,
      "Type_matériau": input.Type_materiau,
      "type_matériau_autre": input.type_materiau_autre,
      Etat: input.Etat,
      renov_year: input.renov_year,
      renov_txt: input.renov_txt,
      commentaire: input.commentaire,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  await rpc("bo_append_ref", { p_table: "bo_immeuble", p_id: immeubleId, p_key: "COMPOSANTs", p_value: id });
  refresh(immeubleId);
  return id;
}

/** Modifie un composant existant. */
export async function updateComposant(
  immeubleId: string,
  composantId: string,
  patch: { Type_materiau?: string; type_materiau_autre?: string; Etat?: string; renov_year?: number; commentaire?: string },
) {
  const clean = cleanPatch({
    "Type_matériau": patch.Type_materiau,
    "type_matériau_autre": patch.type_materiau_autre,
    Etat: patch.Etat,
    renov_year: patch.renov_year,
    commentaire: patch.commentaire,
    "Modified Date": new Date().toISOString(),
  });
  await rpc("bo_patch_doc", { p_table: "bo_composant", p_id: composantId, p_patch: clean });
  refresh(immeubleId);
}

/** Supprime un composant (corbeille + retrait du tableau COMPOSANTs). */
export async function deleteComposant(immeubleId: string, composantId: string) {
  await rpc("bo_delete_doc", { p_table: "bo_composant", p_id: composantId });
  await rpc("bo_remove_ref", { p_table: "bo_immeuble", p_id: immeubleId, p_key: "COMPOSANTs", p_value: composantId });
  refresh(immeubleId);
}

/** Crée des travaux (sur lots OU sur composants du bâti) + total immeuble. */
export async function addTravaux(
  immeubleId: string,
  input: {
    lotIds: string[];
    composantIds: string[];
    description?: string;
    commentaire?: string;
    montant?: number;
    urgence?: "Haute" | "Moyenne" | "Basse";
    devis?: boolean;
  },
) {
  const id = newId();
  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_travaux",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      LOTs: input.lotIds.length ? input.lotIds : undefined,
      COMPOSANTs: input.composantIds.length ? input.composantIds : undefined,
      description: input.description,
      commentaire: input.commentaire,
      montant: input.montant,
      Urgence: input.urgence,
      YN_devis: input.devis ?? false,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  await rpc("bo_recompute_travaux", { p_id: immeubleId });
  refresh(immeubleId);
  return id;
}

/** Supprime des travaux (corbeille) et recalcule le total. */
export async function deleteTravaux(immeubleId: string, travauxId: string) {
  await rpc("bo_delete_doc", { p_table: "bo_travaux", p_id: travauxId });
  await rpc("bo_recompute_travaux", { p_id: immeubleId });
  refresh(immeubleId);
}

/* ---------- Estimations (wizard 6 étapes) ---------- */

export type EstimationPayload = {
  titre: string;
  // Snapshot immeuble (calculé côté wizard depuis la fiche)
  adresse: {
    rue?: string; numero_rue?: string; ville?: string; zipcode?: string; departement?: string;
  };
  imm: {
    nb_lots_tot: number; nb_lots_hab: number; nb_lots_com: number; nb_lots_bur: number;
    carrez_tot: number; carrez_occ: number; occupation: number;
    loyer_hc_tot: number; loyer_hc_max_tot: number; // €/an
    destinations: string[];
    /** Détail par destination : le dossier PDF en a besoin, et il doit être
     *  figé avec l'estimation (l'état locatif, lui, continue de bouger). */
    parDest: {
      dest: string; lots: number; surface: number; surfaceOcc: number;
      loyer: number; loyerMax: number;
    }[];
  };
  emp: { gare_name?: string; gare_time?: number; com_name?: string; com_time?: number };
  charges: { tf_non_recup?: number; autres_non_recup?: number };
  travaux: { bati?: number; lots?: number };
  // Secteur retenu : moyennes pondérées + détail par destination
  ref: {
    loyer?: number; prix?: number; renta?: number;
    parDest: { dest: string; loyer?: number; prix?: number; renta?: number }[];
  };
  // Prix estimé
  prix: { hai: number; honos_pct: number };
  // Analyse
  scores: { emp?: string; lot?: string; bati?: string };
  cibles: string[];
  analyse?: string;
  photo?: string;
};

/** Crée l'estimation figée (bo_estimation + objet de calcul bo_prix + suivi). */
export async function createEstimation(immeubleId: string, agentId: string, p: EstimationPayload) {
  const estId = newId();
  const prixId = newId();
  const now = new Date().toISOString();

  const loyers = p.imm.loyer_hc_tot;
  const loyersMax = p.imm.loyer_hc_max_tot;
  const charges = (p.charges.tf_non_recup ?? 0) + (p.charges.autres_non_recup ?? 0);
  const travaux = (p.travaux.bati ?? 0) + (p.travaux.lots ?? 0);
  const hai = p.prix.hai;
  /* Le barème TOUJOURS (MAV, 03/11 : Montval-sur-Loir, 208 000 € HAI, sortait
     à ~9 900 € d'honoraires au lieu du minimum de 12 000 € TTC). Le taux
     enregistré est le taux réel qui en découle. */
  const ventil = ventilerHai(hai, p.prix.honos_pct);
  const nv = ventil.nv;
  const honos = ventil.honos;
  const haiTravaux = hai + travaux;
  const pc = (x: number) => Math.round(x * 1000) / 10; // % à 1 décimale
  const out = {
    out_rba: hai > 0 ? pc(loyers / hai) : 0,
    out_rbm: haiTravaux > 0 ? pc(loyersMax / haiTravaux) : 0,
    out_rna: hai > 0 ? pc((loyers - charges) / hai) : 0,
    out_rnm: haiTravaux > 0 ? pc((loyersMax - charges) / haiTravaux) : 0,
    out_rnaema: hai > 0 ? pc((loyers - charges) / (hai * 1.075)) : 0,
    out_rnaemm: haiTravaux > 0 ? pc((loyersMax - charges) / (haiTravaux * 1.075)) : 0,
    out_prix_m2: p.imm.carrez_tot > 0 ? Math.round(hai / p.imm.carrez_tot) : 0,
    out_prix_m2_max: p.imm.carrez_tot > 0 ? Math.round(haiTravaux / p.imm.carrez_tot) : 0,
    out_prix_nv: nv,
    out_prix_hai_travaux: haiTravaux,
    "out_honos_taux_%": ventil.taux,
    out_honos_auto: true,
  };

  await rpc("bo_insert_doc", {
    p_table: "bo_prix",
    p_id: prixId,
    p_doc: cleanPatch({
      in_IMMEUBLE: immeubleId,
      in_ESTIMATION: estId,
      in_Data_source: "Estimation",
      in_Motif: "Prix estimé",
      in_prix_hai: hai,
      in_honos_ttc: honos,
      in_honos_auto: true,
      in_loyers: loyers,
      in_loyers_max: loyersMax,
      in_charges: charges,
      in_surface: p.imm.carrez_tot,
      in_travaux: travaux,
      in_ref_loyer: p.ref.loyer,
      in_ref_prix: p.ref.prix,
      in_ref_renta: p.ref.renta,
      ...out,
      "Created Date": now,
      "Modified Date": now,
    }),
  });

  /* Détail par destination, aux noms de colonnes du BO (hab/com/bur/park…) :
     le dossier PDF se reconstruit depuis l'estimation seule. */
  const SFX: Record<string, string> = {
    Logement: "hab", Commerce: "com", Bureau: "bur",
    Parking: "park", Cave: "cave", Logistique: "autre", Annexe: "autre",
  };
  const parDest: Record<string, number> = {};
  for (const l of p.imm.parDest) {
    const s = SFX[l.dest] ?? "autre";
    parDest[`imm_nb_lots_${s}`] = (parDest[`imm_nb_lots_${s}`] ?? 0) + l.lots;
    parDest[`imm_carrez_tot_${s}`] = (parDest[`imm_carrez_tot_${s}`] ?? 0) + l.surface;
    parDest[`imm_carrez_occ_${s}`] = (parDest[`imm_carrez_occ_${s}`] ?? 0) + l.surfaceOcc;
    parDest[`imm_loyer_hc_${s}`] = (parDest[`imm_loyer_hc_${s}`] ?? 0) + l.loyer;
    parDest[`imm_loyer_hc_max_${s}`] = (parDest[`imm_loyer_hc_max_${s}`] ?? 0) + l.loyerMax;
  }
  for (const r of p.ref.parDest) {
    const s = SFX[r.dest] ?? "autre";
    if (r.loyer !== undefined) parDest[`ref_loyer_${s}`] = r.loyer;
    if (r.prix !== undefined) parDest[`ref_prix_${s}`] = r.prix;
    if (r.renta !== undefined) parDest[`ref_renta_${s}`] = r.renta;
  }

  await rpc("bo_insert_doc", {
    p_table: "bo_estimation",
    p_id: estId,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      ...parDest,
      "honos_taux_%": ventil.taux,
      ESTIMATOR: agentId,
      PRIX: prixId,
      Statut: "2 - A envoyer",
      titre: p.titre,
      prix_hai: hai,
      Cibles: p.cibles,
      analyse: p.analyse,
      Score_emp: p.scores.emp,
      Score_lot: p.scores.lot,
      Score_bati: p.scores.bati,
      photo: p.photo,
      adresse_rue: p.adresse.rue,
      "adresse_numéro_rue": p.adresse.numero_rue,
      adresse_ville: p.adresse.ville,
      adresse_zipcode: p.adresse.zipcode,
      adresse_departement: p.adresse.departement,
      imm_nb_lots_tot: p.imm.nb_lots_tot,
      imm_nb_lots_hab: p.imm.nb_lots_hab,
      imm_nb_lots_com: p.imm.nb_lots_com,
      imm_nb_lots_bur: p.imm.nb_lots_bur,
      imm_carrez_tot_tot: p.imm.carrez_tot,
      imm_carrez_occ_tot: p.imm.carrez_occ,
      imm_occupation: p.imm.occupation,
      imm_loyer_hc_tot: loyers,
      imm_loyer_hc_max_tot: loyersMax,
      imm_Destinations: p.imm.destinations,
      emp_gare_name: p.emp.gare_name,
      "emp_gare_durée": p.emp.gare_time,
      emp_com_name: p.emp.com_name,
      "emp_com_durée": p.emp.com_time,
      charges_tf_non_recup: p.charges.tf_non_recup,
      charges_autres_non_recup: p.charges.autres_non_recup,
      charges_tot_non_recup: charges,
      travaux_bati: p.travaux.bati,
      travaux_lots: p.travaux.lots,
      travaux_tot: travaux,
      ref_loyer_all: p.ref.loyer,
      ref_prix_all: p.ref.prix,
      ref_renta_all: p.ref.renta,
      date_maj_secteur: now,
      "Created Date": now,
      "Modified Date": now,
    }),
  });

  /* Le prix estimé devient le prix affiché de la fiche (comme dans le BO)…
     SAUF sous mandat signé (#612, MAV 10/11 : « j'ai fait une estimation
     après prise du mandat et ça a modifié le prix automatiquement, c'est pas
     bon, c'est toujours le mandat qui prévaut ») : l'estimation est gardée,
     le prix de la fiche ne bouge pas. */
  const sousMandat = await mandatSigneDe(immeubleId).catch(() => null);
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: immeubleId,
    p_patch: sousMandat ? { prix_hai_estim: hai } : {
      prix_hai_estim: hai,
      prix_hai: hai,
      prix_nv: nv,
      prix_honos_ttc: honos,
      fin_renta_ba: out.out_rba,
      fin_renta_bm: out.out_rbm,
      fin_renta_na: out.out_rna,
      fin_renta_nm: out.out_rnm,
      fin_renta_naema: out.out_rnaema,
      fin_renta_naemm: out.out_rnaemm,
    },
  });

  /* Le bien rejoint « À transformer » : il est estimé. */
  await avancerApresEnvoi(immeubleId);

  // Trace dans l'historique des échanges (comme « Estimation (640 000 €) »).
  await rpc("bo_insert_doc", {
    p_table: "bo_suivi",
    p_id: newId(),
    p_doc: {
      Type: "Estimation",
      AGENT: agentId,
      IMMEUBLEs: [immeubleId],
      notes: `Estimation (${hai.toLocaleString("fr-FR")} €)`,
      date_start: now,
      "Created Date": now,
      "Modified Date": now,
      Statut: "Traité",
    },
  });

  refresh(immeubleId);
  return estId;
}

/**
 * Une estimation partie fait avancer le bien (retour #142).
 *
 * MAV : « l'estimation du bien est envoyée mais le bien est toujours dans la
 * colonne immeubles à estimer, il devrait passer dans à transformer. » Le
 * dashboard lit le `Statut` de l'immeuble : 2 = à estimer, 3 = à transformer.
 * On ne fait avancer que ceux qui sont encore en amont — un bien déjà sous
 * mandat ou vendu ne redescend pas parce qu'on renvoie une estimation.
 */
/**
 * Un bien estimé passe en « À transformer » (3e colonne des prospects).
 *
 * MAV : « quand un bien a été estimé il doit passer dans la troisième colonne
 * prospect de la dashboard, donc automatiquement dans À transformer. »
 *
 * L'avancement se déclenchait seulement à l'ENVOI de l'estimation. Il se
 * déclenche maintenant dès qu'une estimation existe : une estimation faite est
 * une estimation faite, qu'on l'ait envoyée ou gardée pour soi. On n'avance
 * jamais un bien déjà plus loin — un immeuble en commercialisation ne
 * redescend pas chez les prospects.
 */
async function avancerApresEnvoi(immeubleId: string) {
  const im = await bqOne("bo_immeuble", immeubleId).catch(() => null);
  const n = parseInt(String(im?.Statut ?? "").split(" ")[0], 10) || 0;
  if (n > 0 && n < 3) {
    await rpc("bo_patch_doc", {
      p_table: "bo_immeuble",
      p_id: immeubleId,
      p_patch: { Statut: STATUTS[3], "Modified Date": new Date().toISOString() },
    }).catch(() => {});
  }
}

/** Change le statut d'une estimation (3 - Envoyée / 4 - Interne…). */
export async function setEstimationStatut(
  immeubleId: string,
  estimationId: string,
  statut: "2 - A envoyer" | "3 - Envoyée" | "4 - Interne",
) {
  await rpc("bo_patch_doc", {
    p_table: "bo_estimation",
    p_id: estimationId,
    p_patch: statut === "3 - Envoyée" ? { Statut: statut, date_envoi: new Date().toISOString() } : { Statut: statut },
  });
  if (statut === "3 - Envoyée") await avancerApresEnvoi(immeubleId);
  refresh(immeubleId);
}

/**
 * Ouvre une estimation existante SANS quitter la fiche (retour #125).
 *
 * MAV, pour la deuxième fois : « l'estimation en cours doit faire partie de la
 * page ». Cliquer sur une estimation dans le rail ne doit donc plus être une
 * navigation : l'écran va chercher ce qu'il lui manque ici, et le monte à côté
 * du reste. Ce qui est déjà saisi ailleurs n'est jamais démonté.
 */
export async function ouvrirEstimation(estimationId: string): Promise<{
  reprise: {
    id: string; titre?: string; pdfUrl?: string; pdfKo?: number;
    hai?: number; nv?: number; creeLe?: string; statut?: string;
    /** Trace du dernier envoi, pour que l'écran cesse de proposer « Marquer
     *  envoyée » sur une estimation déjà partie (retours #144 et #145). */
    envoyeeLe?: string; envoyeeA?: string; objet?: string; corps?: string;
  };
  lecture: EstimationLecture;
  /** Ce que la fiche dit aujourd'hui, là où ça diverge (retour #143). */
  ecarts: Record<string, { alors: string; aujourdhui: string }>;
} | null> {
  const e = await getEstimation(estimationId).catch(() => null);
  if (!e) return null;
  const agent = await getAgentFiche(String(e.ESTIMATOR ?? "")).catch(() => null);

  /* Le dossier PDF déjà fabriqué, s'il est au coffre : c'est la pièce jointe
     du mail, et on ne le refabrique pas pour rien. */
  let pdfUrl: string | undefined;
  let pdfKo: number | undefined;
  if (SB_KEY) {
    const r = await fetch(
      `${SB_URL}/rest/v1/bo_app_document?data->>ESTIMATION=eq.${encodeURIComponent(estimationId)}&select=data&limit=1`,
      { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
    ).catch(() => null);
    if (r?.ok) {
      const rows = (await r.json()) as { data: Record<string, unknown> }[];
      const d = rows[0]?.data;
      const chemin = typeof d?.path === "string" ? d.path : undefined;
      if (chemin) pdfUrl = `/api/photo?s=${encodeURIComponent(chemin)}`;
      if (typeof d?.size_kB === "number") pdfKo = d.size_kB;
    }
  }

  const t = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

  /* Ce qui a bougé depuis. On lit la fiche d'aujourd'hui à côté, sans jamais
     toucher aux valeurs figées : l'estimation reste ce qui est parti. */
  const lecture = lireEstimation(e, agent);
  const immeubleId = String(e.IMMEUBLE ?? "");
  let ecarts: Record<string, { alors: string; aujourdhui: string }> = {};
  if (immeubleId) {
    const { comparerLocatif, comparerPrix, comparerSecteur } = await import("./estimation-ecarts");
    const [bien, secteur] = await Promise.all([
      getBien(immeubleId).catch(() => null),
      getPrixSecteur(immeubleId).catch(() => null),
    ]);
    if (bien) {
      ecarts = {
        ...comparerLocatif(lecture.lignes, bien.lots),
        ...comparerSecteur(lecture.lignes, secteur),
        ...comparerPrix(lecture.prix, bien.im),
      };
    }
  }

  return {
    reprise: {
      id: estimationId,
      titre: t(e.titre),
      pdfUrl, pdfKo,
      hai: n(e.prix_hai),
      nv: n(e.prix_nv) ?? n(e["[SUPPR] prix_nv"]),
      creeLe: t(e["Created Date"]),
      statut: t(e.Statut),
      envoyeeLe: t(e.sent_at) ?? t(e.date_envoi),
      envoyeeA: t(e.sent_to),
      objet: t(e.sent_objet),
      corps: t(e.sent_corps),
    },
    lecture: lecture,
    ecarts,
  };
}

/**
 * Supprime une estimation, et le dossier PDF qui l'accompagnait (retour #126).
 *
 * MAV : « il faut qu'on puisse supprimer des estimations, surtout celles qui
 * n'ont jamais été envoyées. » Une estimation déjà partie chez le propriétaire
 * est une pièce de dossier : on la supprime aussi si on le demande, mais
 * l'écran prévient — c'est lui qui porte l'avertissement, pas cette fonction.
 */
export async function supprimerEstimation(immeubleId: string, estimationId: string) {
  /* Le dossier généré n'a plus d'objet sans son estimation : le laisser au
     coffre, c'est laisser un PDF orphelin que personne ne saura relire. */
  if (SB_KEY) {
    const r = await fetch(
      `${SB_URL}/rest/v1/bo_app_document?data->>ESTIMATION=eq.${encodeURIComponent(estimationId)}&select=id`,
      { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
    ).catch(() => null);
    if (r?.ok) {
      const docs = (await r.json()) as { id: string }[];
      for (const d of docs) {
        await rpc("bo_delete_doc", { p_table: "bo_app_document", p_id: d.id }).catch(() => {});
      }
    }
  }
  await rpc("bo_delete_doc", { p_table: "bo_estimation", p_id: estimationId });
  refresh(immeubleId);
}

/* ---------- Création d'immeuble (sourcing) ---------- */

/** Crée un immeuble (barre de création rapide « + Immeuble »). */
export async function createImmeuble(input: {
  agentId: string;
  ville: string;
  zipcode?: string;
  rue?: string;
  numero_rue?: string;
  proprietaireId?: string;
  source?: string;
  /** Un bien en copropriété (CLAUDE.md §7.11) ; absent = un immeuble entier. */
  enCopropriete?: boolean;
  /** Une maison ou un appartement vendu au détail (MAV, 18/12). */
  venteDetail?: boolean;
  /** Adresse géocodée choisie dans les suggestions (retour #59). */
  geo?: { lat: number; lon: number; label: string };
}) {
  const id = newId();
  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_immeuble",
    p_id: id,
    p_doc: cleanPatch({
      Statut: "2 - Estimation",
      archived: false,
      standby_Statut: "Traité",
      AGENT: input.agentId,
      adresse_ville: input.ville,
      adresse_zipcode: input.zipcode,
      adresse_rue: input.rue,
      adresse_numero_rue: input.numero_rue,
      PROPRIETAIRE: input.proprietaireId,
      // Le BO range la provenance dans `source` (minuscule) : c'est elle que
      // lisent les listes et les stats.
      source: input.source,
      en_copropriete: input.enCopropriete === true ? true : undefined,
      vente_detail: input.venteDetail === true ? true : undefined,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  if (input.geo) {
    await saveAdresse(id, {
      numero: input.numero_rue, rue: input.rue, cp: input.zipcode, ville: input.ville,
      lat: input.geo.lat, lon: input.geo.lon, label: input.geo.label,
    });
  }
  /* La façade est capturée une fois, ici, et jamais redemandée : c'est le seul
     appel Google de la vie de la fiche. Après la réponse — créer un immeuble
     ne doit pas attendre le réseau — et sans faire échouer la création si
     Google ne répond pas. */
  after(async () => { await capturerFacadeRue(id).catch(() => undefined); });
  refresh(id);
  return id;
}

/* ---------- Contacts ---------- */

/** Une adresse Bubble : toujours un objet, jamais une chaîne. La stocker à
 *  plat rendait « [object Object] » à la relecture. */
export type GeoPoint = { address: string; lat?: number; lng?: number };

export type ContactPatch = Partial<{
  "Civilité": string;
  "prénom": string;
  nom: string;
  email: string;
  portable: string;
  fixe: string;
  acheteur: boolean;
  vendeur: boolean;
  Types: string[];
  Source: string;
  remarques: string;
  entreprise_nom: string;
  entreprise_siren: string;
  /* --- Société (retour #119) --- */
  poste: string;
  entreprise_capital: number;
  entreprise_rcs: string;
  entreprise_siege_geo: GeoPoint;
  /** Toutes les sociétés du contact (retours #200 et #228) : les champs
   *  `entreprise_*` n'en tiennent qu'une, celle qui est affichée. */
  societes: Societe[];
  /** Classement acquéreur A/B/C/D du BO. */
  Note: string;
  /** La base des particuliers (vente au détail, MAV 18/12) : aucune
   *  communication France Immeuble ne lui part. */
  particulier: boolean;
  /** Profil du propriétaire, saisi librement depuis la fiche bien (#71). */
  profil: string;
  date_naissance: string;
  lieu_naissance_geo: GeoPoint;
  adresse_geo: GeoPoint;
  notif_sms: boolean;
  notif_email: boolean;
  /** Agent France Immeuble qui suit le contact. Bubble le range dans `SUIVI` ;
   *  `agent` est un booléen (« ce contact est un agent immobilier »), pas un
   *  propriétaire — les confondre attribuait toutes les fiches à « FI ». */
  SUIVI: string;
  interagence: boolean;
  archived: boolean;
  motif_archivage: string;
  date_archivage: string;
}>;

/** Ce qui tient à une fiche contact : c'est ce qui décide de la corbeille. */
async function attachesDuContact(contactId: string): Promise<Attaches> {
  const id = encodeURIComponent(contactId);
  const combien = async (chemin: string) => {
    const r = await fetch(`${SB_URL}/rest/v1/${chemin}&select=id&limit=50`, {
      headers: { apikey: SB_KEY ?? "", Authorization: `Bearer ${SB_KEY}` }, cache: "no-store",
    }).catch(() => null);
    /* Une lecture qui échoue compte pour « quelque chose y tient » : dans le
       doute on garde la fiche, on ne l'envoie pas à la corbeille. */
    return r?.ok ? ((await r.json()) as unknown[]).length : 1;
  };
  const tableau = (v: unknown) => encodeURIComponent(JSON.stringify(v));
  const [immeubles, recherches, propositions, mandatsA, mandatsB, suivis] = await Promise.all([
    combien(`bo_immeuble?data->>PROPRIETAIRE=eq.${id}`),
    combien(`bo_recherche?or=(data->>ACHETEUR.eq.${id},data->>CONTACT.eq.${id})`),
    combien(`bo_proposition?or=(data->>ACHETEUR.eq.${id},data->>CONTACT.eq.${id})`),
    combien(`bo_mandat?data->MANDANTs=cs.${tableau([contactId])}`),
    combien(`bo_mandat?data->mandants=cs.${tableau([{ contactId }])}`),
    combien(`bo_suivi?data->>CONTACT=eq.${id}`),
  ]);
  return { immeubles, recherches, propositions, mandats: mandatsA + mandatsB, suivis };
}

/** Les recherches et les propositions d'un contact, entières. */
async function recherchesEtPropositions(contactId: string) {
  const id = encodeURIComponent(contactId);
  const lire = async (chemin: string) => {
    const r = await fetch(`${SB_URL}/rest/v1/${chemin}&select=id,data&limit=2000`, {
      headers: { apikey: SB_KEY ?? "", Authorization: `Bearer ${SB_KEY}` }, cache: "no-store",
    });
    if (!r.ok) throw new Error(`Lecture impossible (${r.status}) : la fiche n'a pas été touchée.`);
    return (await r.json()) as { id: string; data: Record<string, unknown> }[];
  };
  const [recherches, propositions] = await Promise.all([
    lire(`bo_recherche?or=(data->>ACHETEUR.eq.${id},data->>CONTACT.eq.${id})`),
    lire(`bo_proposition?or=(data->>ACHETEUR.eq.${id},data->>CONTACT.eq.${id})`),
  ]);
  return { recherches, propositions };
}

/**
 * « Supprimer ce contact » (MAV, 23/11 : « ça ne supprime pas le client, il ne
 * disparaît pas après suppression »).
 *
 * Un faux contact ou un essai auquel rien ne tient part à la corbeille
 * (`bo_trash`, récupérable). Tout autre contact est retiré de la liste et de
 * la recherche et gardé avec son motif : l'historique de ses propositions et
 * de ses mandats doit rester lisible. La règle est dans
 * lib/bo/contact-suppression.ts.
 */
export async function archiverContact(
  contactId: string, motif: string,
): Promise<{ destin: "corbeille" | "retrait"; retenuPar?: string; recherchesRetirees: number; relancesCoupees: number }> {
  const attaches = await attachesDuContact(contactId);
  const destin = destinSuppression(motif, attaches);
  const now = new Date().toISOString();
  let recherchesRetirees = 0;
  let relancesCoupees = 0;
  if (destin === "corbeille") {
    await rpc("bo_delete_doc", { p_table: "bo_contact", p_id: contactId });
  } else {
    /* « Il ne faut pas qu'elle continue à recevoir, surtout pas » (MAV, 23/11) :
       les recherches sortent et les relances sont coupées AVANT de marquer la
       fiche — si une écriture échoue en route, la fiche reste visible et
       l'agent recommence, plutôt qu'une fiche cachée qui recevrait encore. */
    const { recherches, propositions } = await recherchesEtPropositions(contactId);
    for (const id of recherchesARetirer(recherches)) {
      await rpc("bo_patch_doc", {
        p_table: "bo_recherche", p_id: id,
        p_patch: { archived: true, motif_archivage: MOTIF_RECHERCHE_CONTACT_SUPPRIME, retiree_avec_contact: true, date_modif: now },
      });
      recherchesRetirees++;
    }
    for (const id of relancesACouper(propositions)) {
      await rpc("bo_patch_doc", {
        p_table: "bo_proposition", p_id: id,
        p_patch: { stop_relances_yn: true, relances_coupees_avec_contact: true, date_modif: now, "Modified Date": now },
      });
      relancesCoupees++;
    }
    await rpc("bo_patch_doc", {
      p_table: "bo_contact",
      p_id: contactId,
      p_patch: { archived: true, motif_archivage: motif, date_archivage: now },
    });
  }
  revalidatePath("/contacts");
  revalidatePath(`/contact/${contactId}`);
  revalidatePath("/recherches");
  revalidatePath("/relances");
  return {
    destin, recherchesRetirees, relancesCoupees,
    retenuPar: motifCorbeille(motif) && destin === "retrait" ? ceQuiRetient(attaches) : undefined,
  };
}

/**
 * Rétablir un contact supprimé : il revient dans la liste et la recherche, et
 * retrouve ce que la suppression lui avait retiré — ses recherches et ses
 * relances — mais rien de ce qu'un agent avait archivé ou coupé lui-même.
 */
export async function retablirContact(contactId: string) {
  const now = new Date().toISOString();
  await rpc("bo_patch_doc", {
    p_table: "bo_contact",
    p_id: contactId,
    p_patch: { archived: false, retabli_le: now },
  });
  const { recherches, propositions } = await recherchesEtPropositions(contactId);
  for (const id of recherchesARendre(recherches)) {
    await rpc("bo_patch_doc", {
      p_table: "bo_recherche", p_id: id,
      p_patch: { archived: false, retiree_avec_contact: false, motif_archivage: "", date_modif: now },
    });
  }
  for (const id of relancesARendre(propositions)) {
    await rpc("bo_patch_doc", {
      p_table: "bo_proposition", p_id: id,
      p_patch: { stop_relances_yn: false, relances_coupees_avec_contact: false, date_modif: now, "Modified Date": now },
    });
  }
  revalidatePath("/contacts");
  revalidatePath(`/contact/${contactId}`);
  revalidatePath("/recherches");
  revalidatePath("/relances");
}

/**
 * Le profil « Agent immobilier » et le booléen `agent` disent la même chose,
 * et Bubble les tient ensemble : on fait pareil, sinon un confrère saisi
 * depuis le BO passerait pour un client et recevrait les dossiers (24/09).
 */
function drapeauAgent(clean: Record<string, unknown>) {
  if (Array.isArray(clean.Types)) clean.agent = (clean.Types as unknown[]).includes("Agent immobilier");
  return clean;
}

/** Les recherches d'un contact portent le même drapeau que lui. */
async function alignerRecherchesAgent(contactId: string, agent: boolean) {
  if (!SB_KEY) return;
  const p = new URLSearchParams({ select: "id", limit: "200" });
  p.append("data->>ACHETEUR", `eq.${contactId}`);
  const res = await fetch(`${SB_URL}/rest/v1/bo_recherche?${p}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return;
  const ids = ((await res.json()) as { id: string }[]).map((r) => r.id);
  await Promise.all(ids.map((id) =>
    rpc("bo_patch_doc", { p_table: "bo_recherche", p_id: id, p_patch: { agent } }).catch(() => undefined)));
}

/** Met à jour une fiche contact. */
export async function updateContact(contactId: string, patch: ContactPatch) {
  const clean = drapeauAgent(cleanPatch(patch as Record<string, unknown>));
  if (Object.keys(clean).length === 0) return;
  await rpc("bo_patch_doc", { p_table: "bo_contact", p_id: contactId, p_patch: clean });
  if (typeof clean.agent === "boolean") await alignerRecherchesAgent(contactId, clean.agent);
  /* Site, 05/11 (retour #270) : passer le client en C ouvre son accès sur le
     site ; la note et l'agent attitré partent tout de suite à son compte. */
  if ("Note" in clean || "SUIVI" in clean) {
    try {
      after(async () => {
        const { deposerCompte } = await import("./compte-site");
        await deposerCompte(contactId).catch(() => undefined);
      });
    } catch { /* hors requête : la reprise de nuit s'en charge */ }
  }
  revalidatePath(`/contact/${contactId}`);
  revalidatePath("/contacts");
}

/** L'agent de la personne connectée, ou rien (poste non connecté, tâche planifiée). */
async function agentConnecte(): Promise<string | undefined> {
  try {
    const { compteCourant } = await import("@/lib/auth/comptes");
    return (await compteCourant())?.agent_id || undefined;
  } catch {
    return undefined;
  }
}

/** Crée un contact (barre de création rapide / modale). */
export async function createContact(input: ContactPatch & { agentId?: string }) {
  const id = newId();
  const now = new Date().toISOString();
  const { agentId: choisi, ...rest } = input;
  /* Sans commercial désigné, le contact est suivi par qui le crée (16/11). */
  const agentId = choisi || (await agentConnecte());
  await rpc("bo_insert_doc", {
    p_table: "bo_contact",
    p_id: id,
    p_doc: drapeauAgent(cleanPatch({
      ...rest,
      /* `SUIVI` porte le commercial qui suit la fiche. `agent` est un BOOLÉEN
         « est-ce un agent immobilier » : y écrire un identifiant faisait
         passer chaque nouveau contact pour un confrère. */
      SUIVI: agentId,
      /* C'est ce champ que la fiche affiche (« Création … par ») : sans lui,
         elle disait « France Immeuble » (MAV, 16/11). */
      "AGENT - Créateur": await agentConnecte(),
      "Created Date": now,
      "Modified Date": now,
    } as Record<string, unknown>)),
  });
  /* Retour #646 (MAV, 01/12) : « il faut qu'il passe directement en C si je
     le rentre à la main, le client ou la recherche. » Un acquéreur saisi par
     un agent, c'est un contact que l'agence a eu : C, par la seule porte des
     notes. Pas pour une fiche née d'un formulaire du site ou d'un portail
     (elle reste D), ni quand l'agent a choisi lui-même une note. */
  const r = rest as Record<string, unknown>;
  const source = typeof r.Source === "string" ? r.Source : "";
  if (r.acheteur === true && !r.Note && !/^(Site|Portail)\b/i.test(source)) {
    await rpc("fi_note_monter", { p_contact: id, p_note: "C", p_motif: "saisie par un agent" }).catch(() => undefined);
  }
  revalidatePath("/contacts");
  return id;
}

/* ---------- Fichiers (photos & documents, Supabase Storage privé) ---------- */

async function uploadToBucket(path: string, file: File) {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
  const res = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": file.type || "application/octet-stream",
      "x-upsert": "true",
    },
    body: Buffer.from(await file.arrayBuffer()),
  });
  if (!res.ok) throw new Error(`Upload storage ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

const safeName = (name: string) =>
  name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\w.\-]+/g, "_").slice(0, 120);

/* ---------- Photos (retour #95) ----------
 *
 * Le schéma Bubble portait déjà tout ce qu'il fallait, on s'y cale :
 *   Type          Principale | Extérieur | Parties communes | Lot | Cadastre | Carte
 *   LOT           le lot associé, quand Type vaut « Lot »
 *   order         rang d'affichage (glisser-déposer)
 *   show_in_doss  la photo part dans le dossier de vente
 *   image         le JPEG plein format · compressed  la vignette
 */

/** Dépose le fichier tel quel dans le bucket (chemin complet fourni). */
async function deposer(path: string, data: Buffer, mime: string) {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
  const res = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SB_KEY}`, "Content-Type": mime, "x-upsert": "true" },
    body: new Uint8Array(data),
  });
  if (!res.ok) throw new Error(`Upload storage ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** Toutes les photos d'un immeuble, lues dans le miroir. */
async function photosDe(immeubleId: string): Promise<Record<string, unknown>[]> {
  if (!SB_KEY) return [];
  const res = await fetch(
    `${SB_URL}/rest/v1/bo_photo?data->>IMMEUBLE=eq.${encodeURIComponent(immeubleId)}&select=data&limit=300`,
    { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
  );
  if (!res.ok) return [];
  return ((await res.json()) as { data: Record<string, unknown> }[]).map((r) => r.data).filter(Boolean);
}

const patchPhoto = (id: string, doc: Record<string, unknown>) =>
  rpc("bo_patch_doc", {
    p_table: "bo_photo",
    p_id: id,
    p_patch: { ...doc, "Modified Date": new Date().toISOString() },
  });

/**
 * Ajoute une photo. Le fichier reçu est décodé, redressé (EXIF), redimensionné
 * et **converti en JPEG** — y compris les HEIC d'iPhone : rien d'autre qu'un
 * JPEG n'entre dans le bucket, donc aucun format exotique ne peut casser la
 * fabrication d'un PDF (demande MAV du 15/08).
 */
/**
 * Ce que rend un dépôt de photo.
 *
 * Un `throw` ne sert à rien ici : Next masque les erreurs d'action serveur en
 * production et l'écran n'affichait qu'un digest illisible — « An error
 * occurred in the Server Components render ». L'agent voyait sa photo refusée
 * sans jamais savoir pourquoi. On rend donc le motif, en clair.
 */
export type ResultatUpload =
  | { ok: true; id: string; avertissement?: string }
  | { ok: false; message: string };

export async function uploadPhoto(
  immeubleId: string,
  type: string,
  lotId: string | null,
  fd: FormData,
  /** Rang d'affichage : l'appelant enchaîne les fichiers et compte lui-même. */
  ordre?: number,
  /** Import en rafale : ne pas revalider la fiche à chaque fichier — trente
   *  photos feraient trente rendus complets. L'appelant termine par
   *  `rafraichirFiche`. */
  silencieux?: boolean,
): Promise<ResultatUpload> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Aucun fichier." };
  if (file.size > 25 * 1024 * 1024) {
    return { ok: false, message: `« ${file.name} » : trop lourd (25 Mo max).` };
  }

  /* Redimensionnement et conversion. Si sharp est indisponible (bibliothèque
     native absente de la fonction déployée), on ne perd pas la photo pour
     autant : le navigateur l'a déjà réduite et convertie en JPEG avant de
     l'envoyer. Seul le HEIC exige vraiment le décodeur — là, on refuse et on
     le dit, plutôt que de déposer un fichier qu'aucun PDF ne saura relire. */
  let web: { pleine: Buffer; vignette: Buffer; largeur?: number; hauteur?: number } | null = null;
  let avertissement: string | undefined;
  try {
    const { versWeb } = await import("@/lib/bo/images");
    web = await versWeb(file);
  } catch (e) {
    const raison = e instanceof Error ? e.message : String(e);
    if (/\.(heic|heif)$/i.test(file.name) || /^image\/(heic|heif)/i.test(file.type)) {
      return { ok: false, message: `« ${file.name} » : conversion HEIC impossible — ${raison}` };
    }
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      return { ok: false, message: `« ${file.name} » : format non traité — ${raison}` };
    }
    const brut = Buffer.from(await file.arrayBuffer());
    web = { pleine: brut, vignette: brut };
    avertissement = "Photo déposée sans redimensionnement (traitement d'image indisponible).";
    console.error("uploadPhoto : sharp indisponible, dépôt du fichier tel quel —", raison);
  }

  const id = newId();
  const now = new Date().toISOString();
  const base = `photos/${immeubleId}/${id}-${safeName(file.name).replace(/\.[^.]+$/, "")}`;
  try {
    await Promise.all([
      deposer(`${base}.jpg`, web.pleine, "image/jpeg"),
      deposer(`${base}-min.jpg`, web.vignette, "image/jpeg"),
    ]);
  } catch (e) {
    return {
      ok: false,
      message: `« ${file.name} » : dépôt refusé — ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  try {
    /* #517 : l'enregistrement et la promotion en photo principale ne
       dépendent pas l'un de l'autre (la vignette est connue) : en parallèle. */
    await Promise.all([rpc("bo_insert_doc", {
      p_table: "bo_photo",
      p_id: id,
      p_doc: cleanPatch({
        IMMEUBLE: immeubleId,
        LOT: lotId ?? undefined,
        image: `storage:${base}.jpg`,
        compressed: `storage:${base}-min.jpg`,
        Type: type,
        format: "image/jpeg",
        largeur: web.largeur,
        hauteur: web.hauteur,
        size_kB: Math.round(web.pleine.length / 1024),
        order: typeof ordre === "number" ? ordre : 0,
        // Par défaut la photo sert au dossier de vente ; l'annonce publique et
        // l'estimation restent des choix explicites.
        show_in_doss: true,
        show_in_ann: false,
        show_in_est: false,
        date: now,
        "Created Date": now,
        "Modified Date": now,
      }),
    }), type === "Principale" ? promouvoir(immeubleId, id, `storage:${base}-min.jpg`) : null]);
  } catch (e) {
    return {
      ok: false,
      message: `« ${file.name} » : enregistrement refusé — ${e instanceof Error ? e.message : String(e)}`,
    };
  }
  if (!silencieux) refresh(immeubleId);
  return { ok: true, id, avertissement };
}

/* ------------------------------------------------------------------ */
/* Les plans (MAV, 11/12/26) : rangés comme des photos, Type « Plan ».  */
/* ------------------------------------------------------------------ */

export type MetaPlan = { legende?: string; genre?: "etage" | "lot" | "autre"; niveau?: string; lotId?: string };

const metaPropre = (m: MetaPlan) => ({
  legende: typeof m.legende === "string" ? m.legende.trim().slice(0, 140) : "",
  plan_genre: m.genre === "etage" || m.genre === "lot" || m.genre === "autre" ? m.genre : null,
  plan_niveau: typeof m.niveau === "string" && m.niveau.trim() ? m.niveau.trim().slice(0, 60) : null,
  LOT: m.genre === "lot" && typeof m.lotId === "string" && m.lotId ? m.lotId : null,
});

/**
 * Dépose un plan : une image, ou une page de PDF que le navigateur a déjà
 * rendue en image (l'onglet Plans découpe le PDF page par page). Le plan
 * garde une définition plus haute qu'une photo : il se lit, il ne se regarde
 * pas.
 */
export async function deposerPlan(immeubleId: string, fd: FormData, meta: MetaPlan, ordre: number, silencieux?: boolean): Promise<ResultatUpload> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Aucun fichier." };
  if (file.size > 25 * 1024 * 1024) return { ok: false, message: `« ${file.name} » : trop lourd (25 Mo max).` };
  let web: { pleine: Buffer; vignette: Buffer; largeur?: number; hauteur?: number };
  try {
    const { versWeb } = await import("@/lib/bo/images");
    web = await versWeb(file, { coteMax: 3000, qualite: 85 });
  } catch (e) {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      return { ok: false, message: `« ${file.name} » : format non traité — ${e instanceof Error ? e.message : String(e)}` };
    }
    const brut = Buffer.from(await file.arrayBuffer());
    web = { pleine: brut, vignette: brut };
  }
  const id = newId();
  const now = new Date().toISOString();
  const base = `photos/${immeubleId}/plan-${id}-${safeName(file.name).replace(/\.[^.]+$/, "")}`;
  try {
    await Promise.all([
      deposer(`${base}.jpg`, web.pleine, "image/jpeg"),
      deposer(`${base}-min.jpg`, web.vignette, "image/jpeg"),
    ]);
    await rpc("bo_insert_doc", {
      p_table: "bo_photo",
      p_id: id,
      p_doc: cleanPatch({
        IMMEUBLE: immeubleId,
        image: `storage:${base}.jpg`,
        compressed: `storage:${base}-min.jpg`,
        Type: "Plan",
        ...metaPropre(meta),
        format: "image/jpeg",
        largeur: web.largeur,
        hauteur: web.hauteur,
        size_kB: Math.round(web.pleine.length / 1024),
        order: ordre,
        // Un plan n'est ni une photo du dossier, ni une photo d'annonce.
        show_in_doss: false,
        show_in_ann: false,
        show_in_est: false,
        file_name: file.name,
        date: now,
        "Created Date": now,
        "Modified Date": now,
      }),
    });
  } catch (e) {
    return { ok: false, message: `« ${file.name} » : dépôt refusé — ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!silencieux) refresh(immeubleId);
  return { ok: true, id };
}

/** Enregistre les titres et l'ordre des plans de l'onglet, d'un seul geste. */
export async function enregistrerPlans(immeubleId: string, plans: (MetaPlan & { id: string })[]) {
  await Promise.all(plans.map((p, i) => patchPhoto(p.id, { ...metaPropre(p), order: i })));
  refresh(immeubleId);
}

/**
 * Tourner un plan d'un quart de tour (MAV, 15/12 : « choisir l'orientation
 * des plans, rotation horaire ou anti-horaire »). L'image elle-même est
 * tournée et redéposée — vignette, dossier et format couché / debout suivent
 * sans rien d'autre. Nouveau chemin à chaque fois : `/api/photo` garde une
 * image un jour en cache sous son adresse.
 */
export async function tournerPlan(immeubleId: string, photoId: string, sens: 1 | -1): Promise<{ ok: boolean; message?: string }> {
  if (!SB_KEY) return { ok: false, message: "Stockage indisponible." };
  const cible = (await photosDe(immeubleId)).find((p) => p._id === photoId && p.Type === "Plan");
  const image = typeof cible?.image === "string" ? cible.image.replace(/^storage:/, "") : "";
  if (!cible || !image || image.includes("..")) return { ok: false, message: "Plan introuvable." };
  const r = await fetch(`${SB_URL}/storage/v1/object/bo-files/${image}`, { headers: { Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" });
  if (!r.ok) return { ok: false, message: `Image illisible (${r.status}).` };
  const sharp = (await import("sharp")).default;
  const source = sharp(Buffer.from(await r.arrayBuffer()), { failOn: "none" }).rotate(sens === 1 ? 90 : 270);
  const [pleine, vignette] = await Promise.all([
    source.clone().jpeg({ quality: 88, optimiseCoding: true }).toBuffer({ resolveWithObject: true }),
    source.clone().resize({ width: 600, height: 600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer(),
  ]);
  const base = `${image.replace(/(-r\d+)?\.jpg$/i, "")}-r${Date.now()}`;
  await Promise.all([deposer(`${base}.jpg`, pleine.data, "image/jpeg"), deposer(`${base}-min.jpg`, vignette, "image/jpeg")]);
  await patchPhoto(photoId, {
    image: `storage:${base}.jpg`, compressed: `storage:${base}-min.jpg`,
    largeur: pleine.info.width, hauteur: pleine.info.height,
    size_kB: Math.round(pleine.data.length / 1024), "Modified Date": new Date().toISOString(),
  });
  refresh(immeubleId);
  return { ok: true };
}

/** Revalide la fiche une fois la rafale d'imports terminée. */
export async function rafraichirFiche(immeubleId: string) {
  refresh(immeubleId);
}

/** Écrit la photo principale sur l'immeuble et rétrograde l'ancienne. */
async function promouvoir(immeubleId: string, photoId: string, vignette?: string) {
  const photos = await photosDe(immeubleId);
  const cible = photos.find((p) => p._id === photoId);
  /* `compressed` vaut souvent true / false dans les photos venues de Bubble :
     seule une adresse compte, sinon la couverture recevait « true ». */
  const comp = typeof cible?.compressed === "string" && cible.compressed ? cible.compressed : undefined;
  const url = vignette ?? comp ?? (cible?.image as string | undefined);
  await Promise.all([
    ...photos
      .filter((p) => p.Type === "Principale" && p._id !== photoId)
      .map((p) => patchPhoto(String(p._id), { Type: "Extérieur" })),
    rpc("bo_patch_doc", {
      p_table: "bo_immeuble",
      p_id: immeubleId,
      p_patch: cleanPatch({ photo_main_compressed: url, "Modified Date": new Date().toISOString() }),
    }),
  ]);
}

/** Désigne la photo principale (celle qui s'affiche en grand et sur la liste). */
export async function definirPhotoPrincipale(immeubleId: string, photoId: string) {
  await patchPhoto(photoId, { Type: "Principale", LOT: null });
  await promouvoir(immeubleId, photoId);
  refresh(immeubleId);
}

/** Coche / décoche une diffusion (dossier de vente, annonce, estimation). */
export async function basculerDiffusionPhoto(
  immeubleId: string,
  photoId: string,
  champ: "show_in_doss" | "show_in_ann" | "show_in_est",
  valeur: boolean,
) {
  await patchPhoto(photoId, { [champ]: valeur });
  refresh(immeubleId);
}

/**
 * Le cadrage d'une photo en portrait sur la planche du dossier (retour #407) :
 * « bandes » — la photo entière, bandes noires de chaque côté — ou « zoom » —
 * la photo remplit le cadre, rognée en haut et en bas. Photo par photo, à la
 * main : rien ne le décide à la place de l'agent.
 */
export async function basculerCadragePhoto(immeubleId: string, photoId: string, cadrage: "bandes" | "zoom") {
  await patchPhoto(photoId, { doss_cadrage: cadrage });
  refresh(immeubleId);
}

/**
 * Fixe d'un coup les photos retenues pour le dossier de vente (retour #322).
 *
 * Tant que personne n'a coché, la sélection est implicite — « les seize
 * premières » (voir `lib/bo/photos-dossier.ts`). Au premier clic de l'agent il
 * faut la matérialiser en entier, sinon on écrirait une seule case cochée et
 * les quinze autres photos sortiraient du dossier sans que personne l'ait
 * demandé. On écrit donc les seize d'un coup, et on décoche explicitement le
 * reste : ce qui est en base dit désormais exactement ce que le dossier
 * imprimera.
 */
export async function fixerPhotosDossier(immeubleId: string, retenues: string[]) {
  const garde = new Set(retenues);
  const photos = await photosDe(immeubleId);
  await Promise.all(
    photos
      .filter((p) => (p.show_in_doss === true) !== garde.has(String(p._id)))
      .map((p) => patchPhoto(String(p._id), { show_in_doss: garde.has(String(p._id)) })),
  );
  refresh(immeubleId);
}

/** Modale « Associer » : rattache la photo à un lot, à la façade, aux parties
 *  communes, au cadastre ou à la carte. */
export async function associerPhoto(
  immeubleId: string,
  photoId: string,
  type: string,
  lotId: string | null,
) {
  if (type === "Principale") {
    await definirPhotoPrincipale(immeubleId, photoId);
    return;
  }
  // `null` (et non `undefined`) : détacher un lot doit effacer la clé.
  await patchPhoto(photoId, { Type: type, LOT: type === "Lot" && lotId ? lotId : null });
  refresh(immeubleId);
}

/** Glisser-déposer : réécrit le rang de chaque photo dans l'ordre reçu. */
export async function ordonnerPhotos(immeubleId: string, ids: string[]) {
  await Promise.all(ids.map((id, i) => patchPhoto(id, { order: i })));
  refresh(immeubleId);
}

/** Supprime une photo (ligne récupérable ; le fichier reste dans le bucket). */
export async function deletePhoto(immeubleId: string, photoId: string) {
  const photos = await photosDe(immeubleId);
  const cible = photos.find((p) => p._id === photoId);
  await rpc("bo_delete_doc", { p_table: "bo_photo", p_id: photoId });
  // La vignette de la fiche pointait sur elle : ne pas laisser une image morte.
  if (cible?.Type === "Principale") {
    await rpc("bo_patch_doc", {
      p_table: "bo_immeuble",
      p_id: immeubleId,
      p_patch: { photo_main_compressed: null, "Modified Date": new Date().toISOString() },
    });
  }
  refresh(immeubleId);
}

/** Ajoute un document au coffre de la fiche (bo_app_document). */
export async function uploadDocument(immeubleId: string, label: string, fd: FormData) {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("Aucun fichier");
  if (file.size > 25 * 1024 * 1024) throw new Error("Fichier trop lourd (25 Mo max)");
  const id = newId();
  const now = new Date().toISOString();
  const path = `documents/${immeubleId}/${id}-${safeName(file.name)}`;
  await uploadToBucket(path, file);
  await rpc("bo_insert_doc", {
    p_table: "bo_app_document",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      name: label || file.name,
      file_name: file.name,
      path,
      format: file.type,
      size_kB: Math.round(file.size / 1024),
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  refresh(immeubleId);
  return id;
}

/**
 * Fabrique le PDF du dossier d'estimation, le range dans le coffre et
 * l'attache à l'estimation — c'est la pièce jointe du mail au propriétaire.
 * Le dossier est imprimé depuis sa propre page : une seule mise en forme à
 * maintenir, à l'écran comme dans le PDF.
 */
export async function genererPdfEstimation(immeubleId: string, estimationId: string) {
  /* Next masque le message des exceptions en production : on renvoie donc
     l'échec comme une valeur, avec sa cause lisible. Sans ça l'écran affiche
     « An error occurred… », qui n'aide personne. */
  try {
    return { ok: true as const, ...(await fabriquerPdf(immeubleId, estimationId)) };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[pdf estimation]", message);
    return { ok: false as const, message };
  }
}

async function fabriquerPdf(immeubleId: string, estimationId: string) {
  const { pdfDepuisUrl } = await import("./pdf");
  const { headers } = await import("next/headers");
  const h = await headers();
  const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
  const url = `${proto}://${hote}/bien/${immeubleId}/estimation/${estimationId}/imprimer?nu=1`;

  const pdf = await pdfDepuisUrl(url, h.get("cookie") ?? undefined);
  const now = new Date().toISOString();
  const docId = newId();
  const path = `estimations/${immeubleId}/${estimationId}.pdf`;

  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
  const up = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": "application/pdf",
      "x-upsert": "true",
    },
    body: new Uint8Array(pdf),
  });
  if (!up.ok) throw new Error(`Upload storage ${up.status}: ${(await up.text()).slice(0, 200)}`);

  await rpc("bo_insert_doc", {
    p_table: "bo_app_document",
    p_id: docId,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      ESTIMATION: estimationId,
      name: "Dossier d'estimation",
      file_name: `Estimation.pdf`,
      path,
      format: "application/pdf",
      size_kB: Math.round(pdf.length / 1024),
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  await rpc("bo_patch_doc", {
    p_table: "bo_estimation",
    p_id: estimationId,
    p_patch: { FILE: docId },
  });
  refresh(immeubleId);
  return { documentId: docId, url: `/api/photo?s=${encodeURIComponent(path)}`, ko: Math.round(pdf.length / 1024) };
}

/**
 * Fabrique le PDF du dossier complet de vente (retour #184).
 *
 * MAV : « il faut par ailleurs que ça génère directement le PDF. » Même
 * mécanique que le dossier d'estimation : on imprime la page « nue » côté
 * serveur, on range le fichier dans le coffre et on l'accroche au dossier —
 * le lien devient donc partageable tel quel.
 */
export async function genererPdfDossier(immeubleId: string, dossierId: string) {
  try {
    return { ok: true as const, ...(await fabriquerPdfDossier(immeubleId, dossierId)) };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[pdf dossier]", message);
    return { ok: false as const, message };
  }
}

/**
 * Avant de fabriquer un dossier : ses cartes sortiront-elles ? (30/11/26 —
 * le dossier de Paris 4e est parti avec deux images cassées parce que Google
 * refusait les cartes, et rien ne le disait.) Ne bloque rien : prévient.
 */
export async function etatCartesDossier(immeubleId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const { refusCartes } = await import("./cartes");
    const adr = await bqOne("bo_adresse", await idAdresse(immeubleId));
    const geo = adr?.geo as { lat?: number; lng?: number } | undefined;
    const refus = await refusCartes(typeof geo?.lat === "number" ? geo.lat : undefined, typeof geo?.lng === "number" ? geo.lng : undefined);
    return refus ? { ok: false, message: refus } : { ok: true };
  } catch {
    return { ok: true };
  }
}

/**
 * Le PDF d'un dossier PAS ENCORE ENREGISTRÉ (retour #219).
 *
 * MAV : « j'aimerais que, quand on génère un nouveau dossier, il soit demandé
 * de le télécharger pour le vérifier avant de l'enregistrer. C'est seulement
 * quand on l'enregistre que la dernière version est réellement créée — sinon,
 * dès qu'on modifie quoi que ce soit, on a une infinité de dossiers déjà
 * générés. »
 *
 * Rien n'est écrit en base : ni ligne de dossier, ni document. Le fichier va
 * dans le coffre sous un nom d'aperçu, écrasé à chaque essai — c'est un
 * brouillon, il n'a pas à s'accumuler.
 */
export async function apercuPdfDossier(
  immeubleId: string,
  input: { hai: number; pct: number; version: number; nommerLocataire?: boolean },
) {
  try {
    const { pdfDepuisUrl } = await import("./pdf");
    const { headers } = await import("next/headers");
    const h = await headers();
    const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
    const q = new URLSearchParams({
      nu: "1", hai: String(input.hai), pct: String(input.pct), v: String(input.version),
      ...(input.nommerLocataire ? { loc: "1" } : null),
    });
    const pdf = await pdfDepuisUrl(
      `${proto}://${hote}/bien/${immeubleId}/dossier/apercu?${q}`,
      h.get("cookie") ?? undefined,
    );
    if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
    /* Un nom par essai : le coffre sert les fichiers avec un cache d'un jour,
       un chemin fixe aurait resservi l'aperçu précédent. */
    const path = `dossiers/${immeubleId}/apercu-${Date.now()}.pdf`;
    const up = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SB_KEY}`,
        "Content-Type": "application/pdf",
        "x-upsert": "true",
      },
      body: new Uint8Array(pdf),
    });
    if (!up.ok) throw new Error(`Upload storage ${up.status}: ${(await up.text()).slice(0, 200)}`);
    return {
      ok: true as const,
      url: `/api/photo?s=${encodeURIComponent(path)}`,
      ko: Math.round(pdf.length / 1024),
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[apercu dossier]", message);
    return { ok: false as const, message };
  }
}

/**
 * Fabrique l'ÉTAT LOCATIF en PDF et le range dans le coffre (retour #359).
 *
 * MAV a retenu l'option C : le document est généré depuis l'état locatif de la
 * fiche — donc toujours à jour — et un fichier déposé à la main reste possible
 * à côté. Ici, la branche automatique.
 *
 * Même chemin que le dossier : une page A4 imprimée par un Chromium sans
 * écran. Ce n'est pas un détour — c'est ce qui garantit que le PDF envoyé est
 * exactement ce que l'écran montre, sans second moteur de rendu à maintenir.
 *
 * GARDE-FOU §8.3 : la page source ne porte AUCUN nom de locataire. Le
 * document part chez des acquéreurs.
 */
export async function genererEtatLocatif(immeubleId: string) {
  try {
    const { pdfDepuisUrl } = await import("./pdf");
    const { headers } = await import("next/headers");
    const h = await headers();
    const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
    const url = `${proto}://${hote}/bien/${immeubleId}/etat-locatif/imprimer?nu=1`;

    const pdf = await pdfDepuisUrl(url, h.get("cookie") ?? undefined);
    if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");

    /* Horodaté : deux états locatifs du même immeuble à trois semaines
       d'écart ne disent pas la même chose, et celui qu'on a envoyé doit
       rester retrouvable tel qu'il était. */
    const jour = new Date().toISOString().slice(0, 10);
    const path = `etats-locatifs/${immeubleId}/${jour}.pdf`;
    const up = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SB_KEY}`,
        "Content-Type": "application/pdf",
        "x-upsert": "true",
      },
      body: new Uint8Array(pdf),
    });
    if (!up.ok) throw new Error(`Upload storage ${up.status}: ${(await up.text()).slice(0, 200)}`);

    return {
      ok: true as const,
      path,
      nom: `Etat-locatif-${jour}.pdf`,
      octets: pdf.length,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[etat locatif]", message);
    return { ok: false as const, message };
  }
}

/**
 * L'état locatif en TABLEUR (retour #426 : « un Excel ou éventuellement un
 * CSV, et qu'on puisse le voir »). Un CSV en point-virgule, avec la marque
 * d'ordre des octets : Excel en français l'ouvre en colonnes d'un double-clic.
 *
 * GARDE-FOU §8.3 : ce fichier part chez des acquéreurs. Aucun nom de
 * locataire, aucune coordonnée — la NATURE du preneur, comme le PDF.
 */
export async function genererEtatLocatifCsv(immeubleId: string) {
  try {
    const b = await getBien(immeubleId);
    if (!b) throw new Error("Immeuble introuvable");
    const S = (v: unknown) => (v === undefined || v === null ? "" : String(v));
    const N = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    const num = (v: unknown) => (N(v) === undefined ? "" : String(N(v)).replace(".", ","));
    const jourFr = (v: unknown) => {
      const t = S(v);
      return /^\d{4}-\d{2}-\d{2}/.test(t) ? `${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)}` : t;
    };
    const cell = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lots = [...b.lots].sort((a, c) => (N(a.numero) ?? 0) - (N(c.numero) ?? 0));
    const entete = ["Lot", "Bâtiment", "Étage", "Destination", "Type", "Carrez (m²)", "Au sol (m²)", "État", "Bail", "Preneur", "Entrée", "Loyer HC / mois (€)", "Loyer de marché / mois (€)", "DPE"];
    const lignes = lots.map((l) => {
      const loue = (N(l.loyer) ?? 0) > 0;
      return [
        S(l.numero), S(l.batiment), S(l.etage), S(l.Destination), S(l.Type_lot),
        num(l.surface_carrez), num(l.surface_sol), S(l.Etat), S(l.Type_bail),
        loue ? (S(l.locataire_nature) === "personne_morale" ? "Personne morale" : "Personne physique") : "",
        loue ? jourFr(l.date_entree) : "",
        num(l.loyer), num(l.loyer_max ?? l.loyer), S(l.dpe ?? l.DPE),
      ].map(cell).join(";");
    });
    const totalCarrez = lots.reduce((t, l) => t + (N(l.surface_carrez) ?? 0), 0);
    const totalLoyer = lots.reduce((t, l) => t + (N(l.loyer) ?? 0), 0);
    const pied = ["Total", "", "", "", "", num(totalCarrez), "", "", "", "", "", num(totalLoyer), "", ""].join(";");
    const titre = `État locatif — ${[b.adresse, b.ville].filter(Boolean).join(", ")} — édité le ${new Date().toLocaleDateString("fr-FR")}`;
    const csv = "\uFEFF" + [titre, "", entete.join(";"), ...lignes, pied, "", "Document remis à titre d'information par France Immeuble. Les noms et coordonnées des locataires ne sont pas communiqués à ce stade."].join("\r\n");
    const octets = Buffer.from(csv, "utf8");
    if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
    const jour = new Date().toISOString().slice(0, 10);
    const path = `etats-locatifs/${immeubleId}/${jour}.csv`;
    const up = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${SB_KEY}`, "Content-Type": "text/csv; charset=utf-8", "x-upsert": "true" },
      body: new Uint8Array(octets),
    });
    if (!up.ok) throw new Error(`Upload storage ${up.status}: ${(await up.text()).slice(0, 200)}`);
    return { ok: true as const, path, nom: `Etat-locatif-${jour}.csv`, octets: octets.length, url: `/api/photo?s=${encodeURIComponent(path)}` };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[etat locatif csv]", message);
    return { ok: false as const, message };
  }
}

async function fabriquerPdfDossier(immeubleId: string, dossierId: string) {
  const { pdfDepuisUrl } = await import("./pdf");
  const { headers } = await import("next/headers");
  const h = await headers();
  const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
  const url = `${proto}://${hote}/bien/${immeubleId}/dossier/${dossierId}/imprimer?nu=1`;

  const pdf = await pdfDepuisUrl(url, h.get("cookie") ?? undefined);
  const now = new Date().toISOString();
  const docId = newId();
  const path = `dossiers/${immeubleId}/${dossierId}.pdf`;

  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
  const up = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": "application/pdf",
      "x-upsert": "true",
    },
    body: new Uint8Array(pdf),
  });
  if (!up.ok) throw new Error(`Upload storage ${up.status}: ${(await up.text()).slice(0, 200)}`);

  await rpc("bo_insert_doc", {
    p_table: "bo_app_document",
    p_id: docId,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      DOSSIER: dossierId,
      name: "Dossier complet",
      file_name: "Dossier.pdf",
      path,
      format: "application/pdf",
      size_kB: Math.round(pdf.length / 1024),
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  /* MAV (03/11) : « il faut que les rendements et prix au m² correspondent
     toujours au dossier que j'envoie ». On garde, sur le dossier, les chiffres
     que ce PDF imprime — calculés par la fonction même qui le met en page —
     et c'est eux que l'e-mail, le SMS et la carte RCS reprennent
     (lib/bo/chiffres-dossier.ts). Un échec ici ne coûte pas le PDF : le
     dossier garde ses chiffres de création. */
  let chiffresPdf: Record<string, number> | undefined;
  try {
    const [{ getBien }, { construireDossierVente }] = await Promise.all([
      import("@/lib/bubble/server"),
      import("@/lib/bo/dossier-vente"),
    ]);
    const [b, doc] = await Promise.all([getBien(immeubleId), bqOne("bo_dossier", dossierId)]);
    if (b && doc) {
      const dv = construireDossierVente(b, doc, null);
      const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
      chiffresPdf = Object.fromEntries(Object.entries({
        prix_hai: num(dv.prix.hai), prix_nv: num(dv.prix.nv), honos_pct: num(dv.prix.taux),
        surface: num(dv.surface), prix_m2: num(dv.prix.m2), occupation: num(dv.occupation),
        renta_actuelle: num(dv.rendement.actuel.brut), renta_potentielle: num(dv.rendement.potentiel.brut),
        travaux: num(dv.prix.travaux),
      }).filter(([, v]) => v !== undefined)) as Record<string, number>;
    }
  } catch (e) {
    console.warn("[dossier] chiffres du PDF non relevés", e instanceof Error ? e.message : e);
  }
  await rpc("bo_patch_doc", {
    p_table: "bo_dossier",
    p_id: dossierId,
    p_patch: { pdf: `storage:${path}`, FILE: docId, ...(chiffresPdf ? { chiffres_pdf: { ...chiffresPdf, le: now } } : {}) },
  });
  refresh(immeubleId);
  return { documentId: docId, url: `/api/photo?s=${encodeURIComponent(path)}`, ko: Math.round(pdf.length / 1024) };
}

/**
 * Envoie l'estimation au propriétaire, dossier PDF joint, et journalise
 * l'envoi sur l'estimation comme le fait le BO (`sent`, date, destinataire).
 * L'agent est en « Répondre à » : la réponse lui revient sans qu'on écrive
 * à sa place — c'est ce qui garde le mail hors des spams.
 */
export async function envoyerEstimation(input: {
  immeubleId: string;
  estimationId: string;
  to: string;
  objet: string;
  message: string;
  replyTo?: string;
  /** Adresses en copie et en copie cachée. */
  cc?: string;
  cci?: string;
  /** Le dossier d'estimation a été retiré des pièces jointes. */
  sansDossier?: boolean;
  /** Documents du coffre à joindre en plus du dossier d'estimation. */
  documents?: string[];
  /** Fichiers ajoutés à la volée depuis le poste de l'agent. */
  fichiers?: FormData;
}) {
  const { envoyerPourAgent } = await import("./mail");
  if (!input.to.includes("@")) throw new Error("Adresse du destinataire manquante");

  // Le PDF part depuis le coffre : on envoie exactement le document archivé.
  const e = await bqOne("bo_estimation", input.estimationId);
  const docId = input.sansDossier ? "" : String(e?.FILE ?? "");
  let piece: { filename: string; content: Buffer; contentType: string } | undefined;
  if (docId && SB_KEY) {
    const doc = await bqOne("bo_app_document", docId);
    const path = String(doc?.path ?? "");
    if (path) {
      const r = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
        headers: { Authorization: `Bearer ${SB_KEY}` },
        cache: "no-store",
      });
      if (r.ok) {
        piece = {
          filename: String(doc?.file_name ?? "Estimation.pdf"),
          content: Buffer.from(await r.arrayBuffer()),
          contentType: "application/pdf",
        };
      }
    }
  }
  if (!piece && !input.sansDossier) {
    throw new Error("PDF introuvable : générez le dossier avant d'envoyer");
  }

  /* L'estimation est un courrier personnel : elle part de la boîte de l'agent
     qui l'a faite — c'est celle-là que le propriétaire connaît, et l'agent y
     retrouve sa copie dans « Envoyés ».

     Tant qu'aucune boîte n'est branchée, on retombe sur la route SMTP commune.
     Là, le garde-fou reste nécessaire : on n'écrit depuis l'adresse de l'agent
     que si elle est sur le domaine signé — écrire depuis un domaine qu'on ne
     signe pas, c'est le spam assuré. Sinon, MAIL_FROM et l'agent en
     « Répondre à ». */
  const agentId = String(e?.ESTIMATOR ?? "");
  const ag = await bqOne("bo_agentfi", agentId);
  const mailAgent = String(ag?.email ?? "").trim();
  const nomAgent = `${String(ag?.["prénom"] ?? "")} ${String(ag?.nom ?? "")}`.trim();
  const domaine = (process.env.MAIL_FROM ?? "").split("@")[1]?.replace(/>.*$/, "").trim();
  const agentSurLeDomaine = !!domaine && mailAgent.toLowerCase().endsWith(`@${domaine.toLowerCase()}`);

  /* Nom affiché : la personne d'abord, la marque ensuite — c'est la
     personne que le propriétaire a eue au téléphone, et les boîtes mail
     tronquent la fin. La marque est reprise du nom d'affichage de
     MAIL_FROM, pour rester réglable sans toucher au code. */
  const marque = (process.env.MAIL_FROM ?? "").split("<")[0].replace(/["']/g, "").trim();
  const from = agentSurLeDomaine
    ? (nomAgent
      ? `${nomAgent}${marque ? ` — ${marque}` : ""} <${mailAgent}>`
      : mailAgent)
    : undefined;
  const replyTo = input.replyTo
    ?? (!agentSurLeDomaine && mailAgent
      ? (nomAgent ? `${nomAgent} <${mailAgent}>` : mailAgent)
      : undefined);

  /* Pièces jointes supplémentaires : d'abord les documents déjà rangés dans
     le coffre du bien, puis les fichiers ajoutés à la volée. */
  const pieces = piece ? [piece] : [];
  for (const id of input.documents ?? []) {
    const doc = await bqOne("bo_app_document", id);
    const path = String(doc?.path ?? "");
    if (!path || !SB_KEY) continue;
    const r = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
      headers: { Authorization: `Bearer ${SB_KEY}` },
      cache: "no-store",
    });
    if (!r.ok) continue;
    pieces.push({
      filename: String(doc?.file_name ?? doc?.name ?? "document"),
      content: Buffer.from(await r.arrayBuffer()),
      contentType: String(doc?.format ?? "application/octet-stream"),
    });
  }
  for (const v of input.fichiers?.getAll("f") ?? []) {
    if (!(v instanceof File) || v.size === 0) continue;
    pieces.push({
      filename: v.name,
      content: Buffer.from(await v.arrayBuffer()),
      contentType: v.type || "application/octet-stream",
    });
  }
  const poids = pieces.reduce((s2, p) => s2 + p.content.length, 0);
  if (poids > 20 * 1024 * 1024) {
    throw new Error("Pièces jointes trop lourdes (20 Mo maximum au total)");
  }

  // Le jeton de rattachement voyage dans l'identifiant du message : toute
  // réponse le renverra dans `In-Reply-To`, y compris si le vendeur répond
  // depuis son téléphone. C'est ce qui permet à la boîte métier de recoller
  // la réponse sur CETTE estimation, sans deviner. Voir lib/bo/rattachement.
  const { nouveauJeton, messageIdDuJeton } = await import("./rattachement");
  const jeton = nouveauJeton();

  const envoi = await envoyerPourAgent(agentId, {
    messageIdPour: (domaine) => messageIdDuJeton(jeton, domaine),
    to: input.to,
    cc: input.cc?.trim() || undefined,
    bcc: input.cci?.trim() || undefined,
    /* L'agent en copie cachée seulement si le message ne part pas de sa
       propre boîte — sinon il l'a déjà dans ses « Envoyés ». */
    bccSiCommun: mailAgent || undefined,
    subject: input.objet,
    text: input.message,
    from,
    replyTo,
    attachments: pieces,
    boiteObligatoire: true,
  });
  const messageId = envoi.messageId;

  const now = new Date().toISOString();
  /* Le champ du BO s'écrit « Statut », avec une majuscule. On n'écrivait que
     `statut` : l'estimation partait vraiment, mais restait « à envoyer » aux
     yeux de l'application, et le bien ne quittait jamais la colonne « à
     estimer » (retour #142).

     On garde aussi le texte du message : sans lui, impossible de montrer plus
     tard ce qui a été envoyé (retour #145). */
  await rpc("bo_patch_doc", {
    p_table: "bo_estimation",
    p_id: input.estimationId,
    p_patch: cleanPatch({
      sent: true, sent_at: now, sent_to: input.to,
      sent_cc: input.cc?.trim() || undefined,
      sent_pj: pieces.map((p) => p.filename).join(", "),
      sent_message_id: messageId, sent_jeton: jeton,
      sent_objet: input.objet,
      sent_corps: input.message,
      Statut: "3 - Envoyée", statut: "3 - Envoyée",
      date_envoi: now,
      "Modified Date": now,
    }),
  });
  await avancerApresEnvoi(input.immeubleId);
  refresh(input.immeubleId);
  return { messageId, ko: Math.round(poids / 1024), pieces: pieces.length };
}

/**
 * Retour MAV #75 — la capture des cartes sans copier-coller.
 *
 * L'agent ne fait plus de capture d'écran : le serveur demande à Google les
 * deux vues (la région, puis le quartier), les colle côte à côte comme dans
 * le dossier, et range l'image dans les photos de l'immeuble (type « Carte »).
 * Elle prend alors la place de la carte vivante, exactement comme une capture
 * déposée à la main.
 */
export async function capturerCartes(immeubleId: string, sat = false) {
  const { pngDepuisHtml } = await import("./pdf");
  const { headers } = await import("next/headers");
  const h = await headers();
  const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
  const base = `${proto}://${hote}`;

  const adr = await bqOne("bo_adresse", await idAdresse(immeubleId));
  const geo = adr?.geo as { lat?: number; lng?: number } | undefined;
  const lat = typeof geo?.lat === "number" ? geo.lat : undefined;
  const lon = typeof geo?.lng === "number" ? geo.lng : undefined;
  if (lat === undefined || lon === undefined) {
    throw new Error("Adresse non géocodée : impossible de capturer les cartes");
  }

  // On passe par notre relais : la clé Google ne sort jamais du serveur.
  const vue = (z: number, pin: string) =>
    `${base}/api/staticmap?lat=${lat}&lon=${lon}&z=${z}&w=400&h=300&pin=${pin}${sat ? "&sat=1" : ""}`;
  const test = await fetch(vue(14, "1"), { cache: "no-store" });
  if (!test.ok) {
    throw new Error(`Google Maps a refusé la capture : ${(await test.text()).slice(0, 160)}`);
  }

  const html =
    `<body style="margin:0;display:flex;background:#fff">` +
    `<img src="${vue(5, "0")}" width="400" height="300">` +
    `<img src="${vue(14, "1")}" width="400" height="300">` +
    `</body>`;
  const png = await pngDepuisHtml(html, 800, 300);

  const id = newId();
  const now = new Date().toISOString();
  const path = `photos/${immeubleId}/${id}-cartes.png`;
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
  const up = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SB_KEY}`, "Content-Type": "image/png", "x-upsert": "true" },
    body: new Uint8Array(png),
  });
  if (!up.ok) throw new Error(`Upload storage ${up.status}: ${(await up.text()).slice(0, 200)}`);

  await rpc("bo_insert_doc", {
    p_table: "bo_photo",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      image: `storage:${path}`,
      Type: "Carte",
      format: "image/png",
      size_kB: Math.round(png.length / 1024),
      date: now,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  refresh(immeubleId);
  return { id, ko: Math.round(png.length / 1024) };
}

/** L'adresse d'un immeuble (une seule ligne par immeuble dans le BO). */
async function idAdresse(immeubleId: string) {
  if (!SB_KEY) return "";
  const r = await fetch(
    `${SB_URL}/rest/v1/bo_adresse?data->>IMMEUBLE=eq.${immeubleId}&select=id&limit=1`,
    { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
  );
  if (!r.ok) return "";
  const rows = (await r.json()) as { id: string }[];
  return rows[0]?.id ?? "";
}

/** Retire un document du coffre (ligne récupérable, fichier conservé). */
export async function deleteDocument(immeubleId: string, documentId: string) {
  await rpc("bo_delete_doc", { p_table: "bo_app_document", p_id: documentId });
  refresh(immeubleId);
}

/* ---------- Commercialisation : visites & offres ---------- */

/** Programme une visite. */
/**
 * Retours #523 à #525 : « un client qui visite passe automatiquement en B »,
 * « dès qu'un client fait une offre il passe automatiquement en B ».
 *
 * La note ne se monte que par une porte, `fi_note_monter` (migration
 * `notes_acquereurs_automatiques`, MAV 19/11) : elle ne fait que monter, tient
 * le journal `fi_note_journal`, recopie la note sur les recherches du contact
 * (ce que lisent les salves) et ne remonte pas d'office une note qu'un agent a
 * baissée à la main. Les déclencheurs de la base l'appellent déjà pour une
 * visite « Effectuée », une offre, une vente, une réponse ou un échange noté ;
 * ici, c'est la visite programmée, qui montait déjà en B avant eux.
 */
async function passerEnB(contactIds: string[] | undefined, motif: "visite" | "offre") {
  for (const id of contactIds ?? []) {
    await rpc("fi_note_monter", { p_contact: id, p_note: "B", p_motif: motif }).catch(() => undefined);
  }
}

/**
 * Retour #657 : la visite se reporte sur la proposition du couple acquéreur +
 * bien — créée si elle manque —, statut et commentaire (lib/bo/visite-proposition.ts).
 */
async function visiteSurPropositions(
  immeubleId: string, contactIds: string[] | undefined, agentId: string | undefined,
  e: import("./visite-proposition").EvenementVisite,
) {
  if (!SB_KEY || !contactIds?.length) return;
  const { commentaireApres, propositionASuivre, statutApres } = await import("./visite-proposition");
  const now = new Date().toISOString();
  for (const c of contactIds) {
    const res = await fetch(
      `${SB_URL}/rest/v1/bo_proposition?select=data&data->>IMMEUBLE=eq.${encodeURIComponent(immeubleId)}&data->>ACHETEUR=eq.${encodeURIComponent(c)}&limit=50`,
      { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
    ).catch(() => null);
    const props = res?.ok ? ((await res.json()) as { data: Record<string, unknown> }[]).map((r) => r.data) : [];
    const p = propositionASuivre(props);
    if (!p) {
      if (e.type === "annulee") continue;
      const dossiers = await fetch(
        `${SB_URL}/rest/v1/bo_dossier?select=id&data->>IMMEUBLE=eq.${encodeURIComponent(immeubleId)}&order=id.desc&limit=1`,
        { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
      ).then((r) => (r.ok ? (r.json() as Promise<{ id: string }[]>) : [])).catch(() => []);
      await rpc("bo_insert_doc", {
        p_table: "bo_proposition", p_id: newId(),
        p_doc: cleanPatch({
          IMMEUBLE: immeubleId, ACHETEUR: c, DOSSIER: dossiers[0]?.id ?? null,
          AGENTs: agentId ? [agentId] : [], Source_proposition: "Visite",
          Statut: statutApres(undefined, e), commentaire: commentaireApres("", e),
          date_envoi: now, date_modif: now, stop_relances_yn: false,
          "Created By": agentId || null, "Created Date": now, "Modified Date": now,
        }),
      }).catch((err) => console.error("[visite] proposition non créée", err));
      continue;
    }
    const statut = statutApres(String(p.Statut ?? ""), e);
    await rpc("bo_patch_doc", {
      p_table: "bo_proposition", p_id: String(p._id),
      p_patch: cleanPatch({
        ...(statut ? { Statut: statut } : {}),
        commentaire: commentaireApres(typeof p.commentaire === "string" ? p.commentaire : "", e),
        date_modif: now, "Modified Date": now,
      }),
    }).catch((err) => console.error("[visite] proposition non mise à jour", err));
  }
  revalidatePath("/propositions");
}

export async function addVisite(
  immeubleId: string,
  agentId: string,
  input: {
    date: string; visiteur?: string; commentaire_interne?: string; source?: string;
    /* Retour #334 — « toutes les modales de la sticky barre du bas viennent
       compléter les fiches contact, propriétaire, biens etc. » Un nom de
       visiteur en texte libre ne remonte sur aucune fiche : c'est le
       rattachement qui fait exister la visite côté acquéreur. */
    visiteurIds?: string[];
  },
) {
  const id = newId();
  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_visite",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      AGENT: agentId,
      date: new Date(input.date).toISOString(),
      Statut: "Confirmée",
      visiteur_nom: input.visiteur,
      VISITEURs: input.visiteurIds?.length ? input.visiteurIds : undefined,
      commentaire_interne: input.commentaire_interne,
      source: input.source,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  await passerEnB(input.visiteurIds, "visite");
  await visiteSurPropositions(immeubleId, input.visiteurIds, agentId || undefined,
    { type: "programmee", date: new Date(input.date).toISOString(), texte: input.commentaire_interne });
  for (const c of input.visiteurIds ?? []) revalidatePath(`/contact/${c}`);
  revalidatePath("/visites");
  refresh(immeubleId);
  return id;
}

/** Change le statut d'une visite (Effectuée avec REX, Annulée avec motif…). */
export async function setVisiteStatut(
  immeubleId: string,
  visiteId: string,
  statut: "En attente" | "Confirmée" | "Effectuée" | "Annulée",
  extra?: { rex_fi?: string; motif_annulation?: string },
) {
  await rpc("bo_patch_doc", {
    p_table: "bo_visite",
    p_id: visiteId,
    p_patch: cleanPatch({ Statut: statut, ...extra }),
  });
  if (statut === "Effectuée" || statut === "Annulée") {
    const v = await bqOne("bo_visite", visiteId).catch(() => null);
    const ids = Array.isArray(v?.VISITEURs) ? (v!.VISITEURs as unknown[]).map(String) : [];
    await visiteSurPropositions(immeubleId, ids, typeof v?.AGENT === "string" ? v.AGENT : undefined, {
      type: statut === "Effectuée" ? "effectuee" : "annulee",
      date: typeof v?.date === "string" ? v.date : new Date().toISOString(),
      texte: statut === "Effectuée" ? extra?.rex_fi : extra?.motif_annulation,
    });
  }
  refresh(immeubleId);
}

/** Enregistre une offre d'achat. */
export async function addOffre(
  immeubleId: string,
  input: {
    acheteur?: string;
    /* Retour #335 : l'offre doit apparaître sur la fiche de l'acquéreur. */
    acheteurIds?: string[];
    prix_nv: number;
    honos_ht?: number;
    /** Retour #446 : les honoraires TTC et le HAI tels que l'écran les a
     *  liés (net vendeur + honoraires = HAI). Absents : déduits du HT. */
    honos_ttc?: number;
    prix_hai?: number;
    /** Retour #447 : la date de l'offre (défaut : aujourd'hui) et son délai
     *  de validité en jours, quand l'offre le dit. */
    date?: string;
    validite_jours?: number;
    date_expiration?: string;
    commentaire?: string;
    source?: string;
    /* Le PDF de l'offre, déjà déposé dans le coffre (#335). */
    pdfUrl?: string;
    /** Retour #658 (MAV, 07/12) : orale, par e-mail ou écrite. */
    forme?: "orale" | "email" | "ecrite";
  },
) {
  /* Retour #697 (MAV, 21/12) : pas d'offre sans acquéreur rattaché. */
  if (!input.acheteurIds?.some(Boolean)) throw new Error("Rattachez l'acquéreur qui a fait l'offre.");
  const id = newId();
  const now = new Date().toISOString();
  const honosTtc = input.honos_ttc !== undefined ? Math.round(input.honos_ttc)
    : input.honos_ht !== undefined ? Math.round(input.honos_ht * 1.2) : undefined;
  const honosHt = input.honos_ht !== undefined ? Math.round(input.honos_ht)
    : honosTtc !== undefined ? Math.round(honosTtc / 1.2) : undefined;
  const dateOffre = input.date ? new Date(input.date) : new Date();
  const dateIso = Number.isNaN(dateOffre.getTime()) ? now : dateOffre.toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_offre",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLEs: [immeubleId],
      Statut: "En cours",
      date: dateIso,
      acheteur_nom: input.acheteur,
      ACHETEURs: input.acheteurIds?.length ? input.acheteurIds : undefined,
      pdf: input.pdfUrl,
      prix_nv: input.prix_nv,
      honos_ht: honosHt,
      honos_ttc: honosTtc,
      prix_hai: input.prix_hai ?? input.prix_nv + (honosTtc ?? 0),
      validite_jours: input.validite_jours,
      date_expiration: input.date_expiration ? new Date(input.date_expiration).toISOString() : undefined,
      commentaire: input.commentaire,
      source: input.source,
      forme: input.forme && ["orale", "email", "ecrite"].includes(input.forme) ? input.forme : undefined,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  await passerEnB(input.acheteurIds, "offre");
  for (const c of input.acheteurIds ?? []) revalidatePath(`/contact/${c}`);
  revalidatePath("/offres");
  refresh(immeubleId);
  return id;
}

/** Fait avancer une offre (Acceptée / Refusée / Compromis / Vendu…). */
export async function setOffreStatut(
  immeubleId: string,
  offreId: string,
  statut:
    | "En cours" | "Contre offre" | "Acceptée" | "Refusée"
    | "Compromis programmé" | "Compromis signé" | "Vente prévue" | "Vendu",
  extra?: { motif_refus?: string; date_compromis?: string; date_acte?: string },
) {
  await rpc("bo_patch_doc", {
    p_table: "bo_offre",
    p_id: offreId,
    p_patch: cleanPatch({
      Statut: statut,
      motif_refus: extra?.motif_refus,
      date_compromis: extra?.date_compromis ? new Date(extra.date_compromis).toISOString() : undefined,
      date_acte: extra?.date_acte ? new Date(extra.date_acte).toISOString() : undefined,
      ...(statut === "Vendu" ? { date_cloture: new Date().toISOString() } : {}),
      /* La frise du compte client (31/10) : le jour où l'offre a été acceptée. */
      ...(statut === "Acceptée" ? { date_acceptation: new Date().toISOString() } : {}),
    }),
  });
  /* Retour #563 : « j'ai accepté une offre, il devrait passer à l'étape
     suivante ». L'offre fait avancer le bien — jamais reculer : refuser une
     contre-offre ne ramène pas un bien sous compromis en commercialisation. */
  const cible = ETAPE_DU_BIEN[statut];
  const im = cible ? await bqOne("bo_immeuble", immeubleId) : null;
  if (cible) {
    const actuel = parseInt(String(im?.Statut ?? ""), 10);
    if (!Number.isFinite(actuel) || actuel < cible) {
      await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: immeubleId, p_patch: { Statut: STATUTS[cible] } });
    }
  }
  /* Vente au détail (MAV, 20/11) : la première offre acceptée sur un lot met
     l'immeuble « sous offre » en bloc ; le lot vendu, l'immeuble est retiré,
     « vendu à la découpe ». */
  const parentId = typeof im?.lot_de === "string" ? im.lot_de : "";
  if (parentId) {
    const { effetSurLImmeuble } = await import("@/lib/bo/vente-detail");
    const parent = await bqOne("bo_immeuble", parentId).catch(() => null);
    const patch = effetSurLImmeuble(statut, parent, new Date(), typeof im?.lot_libelle === "string" ? im.lot_libelle : undefined);
    if (patch) {
      await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: parentId, p_patch: patch });
      refresh(parentId);
    }
  }
  refresh(immeubleId);
}

/** L'étape du bien qu'entraîne chaque étape de l'offre (#563). */
const ETAPE_DU_BIEN: Partial<Record<string, number>> = {
  "Acceptée": 7, "Compromis programmé": 8, "Compromis signé": 9, "Vente prévue": 10, "Vendu": 11,
};

/* ---------- Dossiers de commercialisation (versionnés) ---------- */

/** Génère un dossier complet versionné (V1, V2…) — snapshot chiffré. */
/**
 * Le lien de partage d'un dossier et sa date de fin (MAV, 28/09).
 *
 * Le lien vit sur le DOSSIER : la commercialisation, les relances et l'écran
 * Dossiers le lisent là. Sans date, on prend 89 jours — la durée de vie d'un
 * envoi transfer.it. Le lien vide efface.
 */
export async function majLienDossier(
  immeubleId: string,
  dossierId: string,
  lien: string,
  expireLe?: string,
) {
  const { lienValide, expirationParDefaut } = await import("./lien-dossier");
  const url = lien.trim();
  if (url && !lienValide(url)) {
    return { ok: false as const, message: "Le lien doit être une adresse https complète (transfer.it, WeTransfer…)." };
  }
  const fin = (expireLe ?? "").slice(0, 10);
  if (fin && !/^\d{4}-\d{2}-\d{2}$/.test(fin)) {
    return { ok: false as const, message: "La date de fin n'est pas lisible." };
  }
  const now = new Date().toISOString();
  await rpc("bo_patch_doc", {
    p_table: "bo_dossier",
    p_id: dossierId,
    p_patch: {
      lien_partage: url || null,
      lien_expire_le: url ? (fin || expirationParDefaut()) : null,
      lien_pose_le: url ? now : null,
      "Modified Date": now,
    },
  });
  revalidatePath(`/bien/${immeubleId}`);
  revalidatePath("/relances");
  return { ok: true as const, expireLe: url ? (fin || expirationParDefaut()) : undefined };
}

export async function createDossier(
  immeubleId: string,
  agentId: string,
  input: {
    version: number;
    prix_hai: number;
    honos_pct: number;
    isPublic: boolean;
    /** Bien en copropriété : le dossier nomme-t-il le locataire (enseigne,
     *  société, chiffre d'affaires) ? Un choix à chaque dossier (§7.11). */
    nommerLocataire?: boolean;
    snapshot: {
      surface: number; occupation: number; loyer_hc_an: number; loyer_hc_an_max: number;
      travaux: number; ville?: string; zipcode?: string;
      destination_principale?: string; destinations: string[];
    };
  },
) {
  const id = newId();
  const now = new Date().toISOString();
  /* Le barème toujours, minimum compris (MAV, 03/11)… sauf au prix de la
     fiche, dont le net vendeur est déjà vérifié (taux signé d'un mandat). */
  const imD = await bqOne("bo_immeuble", immeubleId);
  const nvFiche = typeof imD?.prix_nv === "number" && imD.prix_hai === input.prix_hai && imD.prix_nv > 0 && imD.prix_nv < input.prix_hai ? imD.prix_nv : undefined;
  const ventilB = ventilerHai(input.prix_hai, input.honos_pct);
  const nv = nvFiche ?? ventilB.nv;
  const ventil = { taux: nv > 0 ? Math.round(((input.prix_hai - nv) / nv) * 10000) / 100 : 0 };
  const s = input.snapshot;
  await rpc("bo_insert_doc", {
    p_table: "bo_dossier",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      AGENT_CREATOR: agentId,
      version: input.version,
      last_version: true,
      public: input.isPublic,
      locataire_nomme: input.nommerLocataire === true ? true : undefined,
      date: now,
      prix_hai: input.prix_hai,
      prix_nv: nv,
      honos_ttc: input.prix_hai - nv,
      "honos_taux_x,xx": ventil.taux / 100,
      surface: s.surface,
      occupation: s.occupation,
      loyer_hc_an: s.loyer_hc_an,
      loyer_hc_an_max: s.loyer_hc_an_max,
      travaux: s.travaux,
      renta_actuelle: input.prix_hai > 0 ? Math.round((s.loyer_hc_an / input.prix_hai) * 1000) / 10 : 0,
      renta_max: input.prix_hai + s.travaux > 0 ? Math.round((s.loyer_hc_an_max / (input.prix_hai + s.travaux)) * 1000) / 10 : 0,
      ville: s.ville,
      zipcode: s.zipcode,
      Destination_principale: s.destination_principale,
      Destinations: s.destinations,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  // Les versions précédentes ne sont plus « dernière version ».
  await rpc("bo_dossier_demote_others", { p_immeuble: immeubleId, p_keep: id });
  refresh(immeubleId);
  return id;
}

/* ---------- Mandats (registre séquentiel loi Hoguet) ---------- */

export type MandatPatch = Partial<{
  Type: string;
  Type_exclu: string;
  Type_personne: string;
  Statut: string;
  // Mandants (2 max, modèle plat du BO)
  "prénom_m1": string; nom_m1: string; date_naissance_m1: string; "qualité_m1": string;
  "prénom_m2": string; nom_m2: string; date_naissance_m2: string;
  raison_sociale: string; siren: string; rcs: string; capital: number;
  // Objet
  occuped_yn: boolean; ref_cadastre: string; surface_terrain: number; surface_bati: number;
  description: string;
  // Prix
  prix_nv: number; honos_taux: number; honos_ttc: number; prix_hai: number; Charge_hono: string;
  /** La direction est passée outre la charge imposée (#558) — MAV seul. */
  Charge_forcee: boolean;
  // Conditions
  date_effet: string; "durée_tot_month": number; "durée_exclu_jours": number;
  "durée_irrevoc_days": number;
  /** Exclusif : date à partir de laquelle le mandant peut lever la seule
   *  exclusivité, sans dénoncer le mandat (retour #195). */
  date_revoc_exclu: string; renouvelable_yn: boolean; date_fin: string;
  // Pièces et diffusion
  justif_propriete: string; kbis: string;
  /** Publication en ligne : « oui » par défaut, retirable à la demande du client. */
  publication_web_yn: boolean;
  /** « bloc » ou « decoupe » : commande la charge des honoraires (art. 4.3). */
  vente_mode: string;
}>;

/** Lit des mandats du miroir sur un filtre PostgREST, les plus récents d'abord. */
async function mandatsOu(filtre: string, limit = 5): Promise<Record<string, unknown>[]> {
  if (!SB_KEY) return [];
  const res = await fetch(
    `${SB_URL}/rest/v1/bo_mandat?${filtre}&select=data&order=data->>Created%20Date.desc&limit=${limit}`,
    { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
  ).catch(() => null);
  if (!res?.ok) return [];
  const rows = (await res.json().catch(() => [])) as { data: Record<string, unknown> }[];
  return rows.map((r) => r.data).filter(Boolean);
}

/**
 * Le mandat de vente (ou la délégation) SIGNÉ et en vigueur d'un immeuble, ou
 * null. #612 (MAV, 10/11) : « c'est toujours le mandat qui prévaut » — son
 * prix et ses honoraires sont contractuels.
 */
async function mandatSigneDe(immeubleId: string): Promise<Record<string, unknown> | null> {
  const ms = await mandatsOu(`data->IMMEUBLEs=cs.${encodeURIComponent(`["${immeubleId}"]`)}`, 30);
  const signes = ms.filter((m) =>
    ["Vente", "Délégation"].includes(String(m.Type ?? "Vente"))
    && (m.date_signature || m.pdf_signed)
    && !["Annulé", "Expiré", "Vendu"].includes(String(m.Statut ?? "")));
  return signes.sort((a, b) =>
    String(b.date_signature ?? b["Created Date"] ?? "").localeCompare(String(a.date_signature ?? a["Created Date"] ?? "")))[0] ?? null;
}

/** Le taux d'honoraires d'un mandat (en % du net vendeur), s'il le porte. */
function tauxDuMandat(m: Record<string, unknown> | null): number | undefined {
  if (!m) return undefined;
  const nv = typeof m.prix_nv === "number" ? m.prix_nv : 0;
  const h = typeof m.honos_ttc === "number" ? m.honos_ttc : undefined;
  if (nv > 0 && h !== undefined) return (h / nv) * 100;
  return typeof m.honos_taux === "number" ? m.honos_taux : undefined;
}

/**
 * Le mandat dont un nouveau mandat hérite (retour MAV du 21/09).
 *
 * « Quand on fait un nouveau mandat après en avoir fait un, il faut que ça
 * garde toutes les informations du précédent mandat, notamment sur le
 * mandant, société ou personne physique. »
 *
 * Deux sources, dans cet ordre :
 *   1. le dernier mandat DU MÊME IMMEUBLE — on reprend tout : les mandants
 *      tels qu'ils ont été signés, et les conditions (régime, durées, charge,
 *      cadastre, titre, descriptif) ;
 *   2. à défaut, le dernier mandat où LE PROPRIÉTAIRE de la fiche est mandant,
 *      sur un autre immeuble — on ne reprend que SA ligne (sa société, son état
 *      civil, ses pièces), pas les co-indivisaires d'une autre affaire.
 * Un mandat annulé compte quand même : l'identité du mandant n'a pas changé
 * parce qu'un mandat a été annulé.
 */
async function mandatPrecedent(immeubleId: string, proprietaireId?: string): Promise<
  { m: Record<string, unknown>; mandants: MandantEnregistre[]; memeImmeuble: boolean } | null
> {
  const avecMandants = (m: Record<string, unknown>) =>
    Array.isArray(m.mandants) && (m.mandants as MandantEnregistre[]).length > 0;
  const memes = await mandatsOu(`data->IMMEUBLEs=cs.${encodeURIComponent(`["${immeubleId}"]`)}`);
  const dernier = memes.find(avecMandants) ?? memes[0];
  if (dernier) {
    const liste = avecMandants(dernier)
      ? (dernier.mandants as MandantEnregistre[])
      : (lireMandants(dernier) as MandantEnregistre[]);
    if (liste.length) return { m: dernier, mandants: liste, memeImmeuble: true };
  }
  if (!proprietaireId) return null;
  const autres = await mandatsOu(`data->MANDANTs=cs.${encodeURIComponent(`["${proprietaireId}"]`)}`);
  for (const m of autres) {
    const liste = avecMandants(m) ? (m.mandants as MandantEnregistre[]) : (lireMandants(m) as MandantEnregistre[]);
    const siennes = liste.filter((x) => x.contactId === proprietaireId);
    if (siennes.length) return { m, mandants: siennes, memeImmeuble: false };
  }
  return null;
}

/**
 * La première ligne d'un mandat sans précédent : le propriétaire de la fiche,
 * tel que sa fiche contact le connaît — état civil, société principale, pièces.
 */
async function mandantDepuisLaFiche(contactId: string, forcerMorale: boolean): Promise<MandantEnregistre | null> {
  const f = await mandantDepuisContact(contactId).catch(() => null);
  if (!f) return null;
  const societe = f.societes?.[0] ?? (f.societe?.nom ? f.societe : undefined);
  /* Personne physique par défaut : un contact qui a une société sur sa fiche
     vend aussi en son nom, et le passage en personne morale est un clic. On
     ne part en personne morale que si la fiche n'a pas de nom de personne. */
  const morale = forcerMorale || (!f.prenom && !f.nom && !!societe?.nom);
  return {
    uid: "m1",
    contactId,
    qualite: f.civilite,
    prenom: f.prenom,
    nom: f.nom,
    email: f.email,
    dateNaissance: f.dateNaissance,
    lieuNaissance: f.lieuNaissance,
    adresse: f.adresse,
    fonction: f.fonction,
    personne: morale ? "morale" : "physique",
    societe: morale ? societe : undefined,
    representante: morale ? societe?.representante : undefined,
    cni: f.cni,
    kbis: morale ? (societe?.kbis ?? f.kbis) : undefined,
  };
}

/**
 * Crée un mandat rattaché à un immeuble.
 *
 * Il naît du dossier (retour #286) : mandant = propriétaire, objet = l'immeuble,
 * prix = l'estimation (retour #189). Et depuis le retour du 21/09, il naît
 * SURTOUT du mandat d'avant quand il y en a un — voir `mandatPrecedent`.
 */
export async function createMandat(
  immeubleId: string,
  agentId: string,
  input: {
    Type: string;
    Type_personne: string;
    prenom_m1?: string;
    nom_m1?: string;
    raison_sociale?: string;
    remarques?: string;
  },
) {
  const id = newId();
  const now = new Date().toISOString();

  const im = await bqOne("bo_immeuble", immeubleId).catch(() => null);
  const proprietaireId = typeof im?.PROPRIETAIRE === "string" && im.PROPRIETAIRE ? im.PROPRIETAIRE : undefined;
  const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);

  const prec = await mandatPrecedent(immeubleId, proprietaireId).catch(() => null);
  const mandants: MandantEnregistre[] = prec
    ? prec.mandants
    : proprietaireId
      ? [await mandantDepuisLaFiche(proprietaireId, input.Type_personne === "Personne morale").catch(() => null)]
          .filter((x): x is MandantEnregistre => !!x)
      : [];

  /* Le prix part de l'estimation (retour #189) : c'est le montant qu'on vient
     d'annoncer au propriétaire, ce serait absurde de le ressaisir. Il reste
     modifiable, et les honoraires en découlent par le barème. Quand le mandat
     précédent du même immeuble est postérieur à cette estimation, c'est lui
     le dernier prix convenu avec le vendeur : on le garde. */
  const haiEstime = nombre(im?.prix_hai_estim) ?? nombre(im?.prix_hai);
  const prixEstime = haiEstime ? netVendeurDepuisHai(haiEstime) : null;
  const estimeLe = typeof im?.date_last_est === "string" ? Date.parse(im.date_last_est) : 0;
  const precLe = typeof prec?.m["Created Date"] === "string" ? Date.parse(prec.m["Created Date"] as string) : 0;
  const prixDuPrecedent = prec?.memeImmeuble && nombre(prec.m.prix_hai) && precLe >= estimeLe;
  const prix = prixDuPrecedent
    ? { hai: prec!.m.prix_hai, nv: prec!.m.prix_nv, honos: prec!.m.honos_ttc, taux: prec!.m.honos_taux }
    : { hai: haiEstime, nv: prixEstime?.nv, honos: prixEstime?.honos, taux: prixEstime?.taux ?? 5 };

  /* Les conditions du mandat précédent du même immeuble : régime, durées,
     charge des honoraires, cadastre, titre de propriété, descriptif. Sur un
     autre immeuble elles ne veulent rien dire, on repart des défauts. */
  const c = prec?.memeImmeuble ? prec.m : {};
  const reprise = (k: string) => (c[k] === undefined || c[k] === null || c[k] === "" ? undefined : c[k]);

  await rpc("bo_insert_doc", {
    p_table: "bo_mandat",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLEs: [immeubleId],
      AGENT: agentId,
      Type: (reprise("Type") as string | undefined) ?? input.Type,
      Type_exclu: (reprise("Type_exclu") as string | undefined) ?? "Semi-exclusif",
      Statut: "Attente infos",
      /* Les mandants — liste moderne ET champs plats Bubble, comme à
         l'enregistrement de l'onglet, pour que rien ne diverge. Sans
         précédent ni fiche, les trois champs de la modale d'autrefois. */
      ...(mandants.length
        ? champsPlats(mandants)
        : {
            Type_personne: input.Type_personne,
            "prénom_m1": input.prenom_m1,
            nom_m1: input.nom_m1,
            raison_sociale: input.raison_sociale,
          }),
      /* D'où vient ce qu'on a repris : on le dit à l'écran, on le garde ici. */
      repris_de: prec ? String(prec.m._id ?? "") || undefined : undefined,
      repris_meme_immeuble: prec ? prec.memeImmeuble : undefined,
      description: (reprise("description") as string | undefined) ?? input.remarques,
      ref_cadastre: reprise("ref_cadastre"),
      surface_terrain: reprise("surface_terrain"),
      justif_propriete: reprise("justif_propriete"),
      vente_mode: reprise("vente_mode"),
      publication_web_yn: reprise("publication_web_yn"),
      /* Charge acquéreur par défaut en bloc (retour #191) : elle ne bascule
         sur le vendeur que si l'état locatif ne compte qu'un seul locataire,
         seul cas où un droit de préemption d'ensemble peut jouer. C'est
         `regimeHonoraires` qui l'impose alors, sans que l'agent ait à choisir. */
      Charge_hono: (reprise("Charge_hono") as string | undefined) ?? "Acheteur",
      prix_hai: prix.hai,
      prix_nv: prix.nv,
      honos_ttc: prix.honos,
      honos_taux: prix.taux,
      "durée_tot_month": (reprise("durée_tot_month") as number | undefined) ?? 12,
      "durée_exclu_jours": (reprise("durée_exclu_jours") as number | undefined) ?? 90,
      /* #559 : trois mois par défaut, comme l'exclusivité. */
      "durée_irrevoc_days": (reprise("durée_irrevoc_days") as number | undefined) ?? 90,
      // La prise d'effet part d'aujourd'hui (retour #193), et reste modifiable.
      date_effet: now,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  refresh(immeubleId);
  return id;
}

/** Met à jour la fiche mandat (onglets Mandants / Objet / Prix / Conditions). */
export async function updateMandat(mandatId: string, immeubleId: string, patch: MandatPatch) {
  const clean = cleanPatch(patch as Record<string, unknown>);
  if (Object.keys(clean).length === 0) return;
  /* Passer outre la doctrine est réservé à MAV (#558) : vérifié ici, pas
     seulement par le bouton qui ne s'affiche que pour lui. */
  if (clean.Charge_forcee === true && !(await (await import("@/lib/auth/comptes")).peutReviser())) {
    throw new Error("Passer outre la charge imposée est réservé à Marc-Antoine.");
  }
  /* Prix : l'écran résout lui-même les quatre cases (retour #104) et envoie
     les quatre valeurs. On ne recalcule ici que si l'appelant ne l'a pas fait
     — sinon on écraserait un net vendeur déduit d'un prix HAI saisi. */
  if (typeof clean.prix_nv === "number" && clean.honos_ttc === undefined) {
    const taux = typeof clean.honos_taux === "number" ? clean.honos_taux : 5;
    clean.honos_ttc = Math.round((clean.prix_nv as number) * (taux / 100));
    clean.prix_hai = (clean.prix_nv as number) + (clean.honos_ttc as number);
  }
  // Conditions : date de fin dérivée du début + durée.
  if (typeof clean.date_effet === "string" && typeof clean["durée_tot_month"] === "number") {
    const d = new Date(clean.date_effet as string);
    d.setMonth(d.getMonth() + (clean["durée_tot_month"] as number));
    clean.date_fin = d.toISOString();
  }
  await rpc("bo_patch_doc", { p_table: "bo_mandat", p_id: mandatId, p_patch: clean });
  rafraichirMandat(mandatId, immeubleId);
}

/** Réserve le prochain numéro du registre (séquentiel, immuable, sans trou). */
export async function reserveMandatNumero(mandatId: string, immeubleId: string) {
  await rpc("bo_reserve_mandat_numero", { p_id: mandatId });
  refresh(immeubleId);
  revalidatePath(`/mandat/${mandatId}`);
}

/** Marque les infos mandat reçues (Attente infos → A rédiger). */
export async function mandatInfosRecues(mandatId: string, immeubleId: string) {
  await rpc("bo_patch_doc", {
    p_table: "bo_mandat",
    p_id: mandatId,
    p_patch: { Statut: "A rédiger", date_infos: new Date().toISOString() },
  });
  refresh(immeubleId);
  revalidatePath(`/mandat/${mandatId}`);
}

/** Annule le mandat (le numéro, s'il existe, reste au registre). Un agent
 *  n'annule que ses propres mandats ; ceux des collègues, la direction
 *  (MAV, 27/10). */
export async function cancelMandat(mandatId: string, immeubleId: string, motif: string) {
  const m = await bqOne("bo_mandat", mandatId).catch(() => null);
  const { refusChangementAgent } = await import("@/lib/auth/comptes");
  const refus = await refusChangementAgent(typeof m?.AGENT === "string" ? m.AGENT : null);
  if (refus) return { ok: false as const, message: "Ce mandat est suivi par un collègue : seul lui, ou la direction, peut l'annuler." };
  await rpc("bo_patch_doc", {
    p_table: "bo_mandat",
    p_id: mandatId,
    p_patch: { Statut: "Annulé", motif_annulation: motif, date_annulation: new Date().toISOString() },
  });
  refresh(immeubleId);
  revalidatePath(`/mandat/${mandatId}`);
  return { ok: true as const, message: "Mandat annulé." };
}

/**
 * Enregistre la liste des mandants (retour #101).
 *
 * Deux écritures pour un seul geste : la liste moderne `mandants` (illimitée,
 * avec fonction et société), ET les champs plats du BO — `MANDANTs`,
 * prénom/nom m1 et m2, `Type_personne` — pour que les écrans Bubble encore en
 * service et le champ de recherche continuent de fonctionner.
 */
/**
 * Enregistre les mandants — et retient ce qui a été saisi.
 *
 * Trois écritures, pas une (retour MAV) :
 *
 *   1. Le mandat lui-même, liste `mandants` et champs plats Bubble.
 *   2. Les pièces déjà déposées sont RECOLLÉES depuis la version enregistrée :
 *      l'écran ne les renvoie pas toujours (un dépôt suivi d'un changement
 *      d'onglet, une carte rouverte), et sans ce recollement l'enregistrement
 *      écrasait le lien par null — le document paraissait avoir disparu.
 *   3. L'état civil et la société remontent sur la FICHE CONTACT : date de
 *      naissance, lieu, adresse, raison sociale, SIREN, RCS, capital, siège.
 *      Ce sont des informations de la personne, pas de ce mandat-ci ; saisies
 *      une fois, elles resservent au mandat suivant, au compromis, à la vente.
 */
export async function majMandants(
  mandatId: string,
  immeubleId: string,
  mandants: MandantEnregistre[],
) {
  /* Recollement des pièces : on ne perd jamais un lien de document parce que
     l'écran ne l'avait pas en main au moment d'enregistrer. */
  const avant = await bqOne("bo_mandat", mandatId).catch(() => null);
  const ancien = Array.isArray(avant?.mandants)
    ? (avant!.mandants as MandantEnregistre[])
    : [];
  const piecesDe = (x: MandantEnregistre) =>
    ancien.find((v) => v.uid === x.uid || (!!x.contactId && v.contactId === x.contactId));
  mandants = mandants.map((x) => {
    const a = piecesDe(x);
    return { ...x, cni: x.cni || a?.cni, kbis: x.kbis || a?.kbis };
  });

  /* Retour #489 — la société est une ENTITÉ : un mandant personne morale
     crée ou complète sa fiche société et y rattache son représentant avec sa
     qualité. Le mandat garde l'identifiant (`societeId`) pour la retrouver. */
  mandants = await Promise.all(mandants.map(async (x) => {
    if (x.personne !== "morale" || !x.societe?.nom) return x;
    try {
      const { creerOuCompleterSociete } = await import("./societes-actions");
      const societeId = await creerOuCompleterSociete(
        {
          nom: x.societe.nom, siren: x.societe.siren, rcs: x.societe.rcs, capital: x.societe.capital,
          siege: x.societe.siege, kbis: x.kbis, representante: x.representante?.nom ? x.representante : undefined,
        },
        x.contactId ? { contactId: x.contactId, fonction: x.fonction } : undefined,
      );
      return { ...x, societeId };
    } catch {
      return x;
    }
  }));

  const plat: Record<string, unknown> = champsPlats(mandants);
  plat["Modified Date"] = new Date().toISOString();

  await rpc("bo_patch_doc", { p_table: "bo_mandat", p_id: mandatId, p_patch: plat });
  await Promise.all(mandants.map((x) => renvoyerSurLeContact(x)));

  /* Retour #308 — « dans le mandat j'ai changé de propriétaire, je suis passé à
     Aaron VOCI, mais dans l'onglet Propriétaire il y a toujours écrit que c'est
     Jean Pierre le test le propriétaire. C'est pas normal, ça devrait changer
     automatiquement. »
     Il a raison : celui qui signe le mandat de vente EST le propriétaire du
     bien — c'est même ce que le mandat atteste. Laisser les deux se
     contredire, c'est écrire à l'ancien vendeur et fonder un dossier sur un
     nom que le document démentira.
     On ne descend le lien que depuis le PREMIER mandant, et seulement quand la
     fiche désigne quelqu'un d'autre : une indivision a plusieurs mandants pour
     un seul propriétaire de référence, et rien ne justifierait de choisir le
     deuxième. Le changement laisse la même trace horodatée que le bouton de la
     fiche (#288) — un immeuble ne change pas de mains en silence. */
  const premier = mandants[0];
  if (immeubleId && premier?.contactId) {
    const im = await bqOne("bo_immeuble", immeubleId).catch(() => null);
    const actuel = typeof im?.PROPRIETAIRE === "string" ? im.PROPRIETAIRE : "";
    if (im && actuel !== premier.contactId) {
      const ancien = actuel ? await bqOne("bo_contact", actuel).catch(() => null) : null;
      await changerProprietaire({
        immeubleId,
        nouveauId: premier.contactId,
        nouveauNom: [premier.prenom, premier.nom].filter(Boolean).join(" ")
          || premier.societe?.nom || "le mandant",
        ancienId: actuel || null,
        ancienNom: ancien
          ? `${String(ancien["prénom"] ?? "")} ${String(ancien.nom ?? "")}`.trim()
          : undefined,
        motif: "Mandant du mandat de vente",
      });
    }
  }

  rafraichirMandat(mandatId, immeubleId);
}

/**
 * La liste des mandants, ET les champs plats du BO qui la doublent —
 * `MANDANTs`, prénom/nom m1 et m2, `Type_personne`, la société — pour que les
 * écrans Bubble encore en service et le champ de recherche continuent de
 * fonctionner. Même écriture à la création du mandat et à l'enregistrement de
 * l'onglet : c'est ce qui garantit qu'un mandat repris d'un précédent se lit
 * exactement comme un mandat saisi.
 */
function champsPlats(mandants: MandantEnregistre[]): Record<string, unknown> {
  const plat: Record<string, unknown> = {
    mandants,
    MANDANTs: mandants.map((x) => x.contactId).filter(Boolean),
    Type_personne: mandants.some((x) => x.personne === "morale") ? "Morale" : "Physique",
  };
  const [a, b] = mandants;
  // `qualité_m1` porte la qualité au mandat (Gérant, Président…), pas la civilité.
  plat["qualité_m1"] = a?.fonction ?? null;
  plat["prénom_m1"] = a?.prenom ?? null;
  plat.nom_m1 = a?.nom ?? null;
  plat.date_naissance_m1 = a?.dateNaissance ?? null;
  plat.adresse_m1_geo = a?.adresse ?? null;
  plat.lieu_naissance_geo_m1 = a?.lieuNaissance ?? null;
  plat.cni_m1 = a?.cni ?? null;
  plat["prénom_m2"] = b?.prenom ?? null;
  plat.nom_m2 = b?.nom ?? null;
  plat.date_naissance_m2 = b?.dateNaissance ?? null;
  plat.adresse_m2_geo = b?.adresse ?? null;
  plat.cni_m2 = b?.cni ?? null;
  const morale = mandants.find((x) => x.personne === "morale");
  plat.raison_sociale = morale?.societe?.nom ?? null;
  plat.siren = morale?.societe?.siren ?? null;
  plat.rcs = morale?.societe?.rcs ?? null;
  plat.capital = morale?.societe?.capital ?? null;
  plat.siege_geo = morale?.societe?.siege ?? null;
  plat.kbis = morale?.kbis ?? null;
  plat.searchfield = mandants
    .map((x) => [x.prenom, x.nom, x.societe?.nom].filter(Boolean).join(" "))
    .join(" · ");
  return plat;
}

/**
 * Recopie sur la fiche contact ce qui a été saisi au mandat.
 *
 * Retour #228 — « comme j'ai rentré toutes les informations il faudrait que
 * toutes ces infos s'enregistrent dans le contact, de telle façon que quand je
 * rentre un nouveau mandat avec ce contact j'ai toutes ces infos ».
 *
 * Le renvoi ne comblait jusqu'ici que les cases vides de la fiche : c'était la
 * fiche qui faisait foi. À l'usage, c'est l'inverse. La fiche contact se
 * remplit au téléphone, de mémoire ; le mandant, lui, se saisit pièce
 * d'identité en main, sur un acte que le client signe. Quand les deux ne
 * disent pas la même chose, c'est le mandat qui a raison — et laisser la
 * vieille valeur en fiche, c'est la voir revenir au mandat suivant, ce que MAV
 * décrit exactement.
 *
 * On écrit donc ce qui a été saisi, même par-dessus. Deux limites : jamais du
 * vide par-dessus du plein — ne rien saisir n'est pas effacer — et jamais un
 * champ que le mandat n'a pas à connaître (le nom et la civilité s'y affichent
 * en lecture seule depuis les retours #226/#227, ils viennent de la fiche et y
 * restent).
 */
async function renvoyerSurLeContact(x: MandantEnregistre) {
  if (!x.contactId || !SB_KEY) return;
  const c = await bqOne("bo_contact", x.contactId).catch(() => null);
  if (!c) return;

  const vide = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
  const patch: Record<string, unknown> = {};
  /** Écrit ce que le mandat a appris — sauf à effacer, ou à ne rien changer. */
  const poser = (champ: string, valeur: unknown) => {
    if (vide(valeur) || String(c[champ] ?? "") === String(valeur)) return;
    patch[champ] = valeur;
  };
  const poserGeo = (champ: string, valeur?: string) => {
    const actuel = (c[champ] as { address?: string } | undefined)?.address;
    if (vide(valeur) || actuel === valeur) return;
    patch[champ] = { address: valeur };
  };

  poser("date_naissance", x.dateNaissance);
  poserGeo("lieu_naissance_geo", x.lieuNaissance);
  poserGeo("adresse_geo", x.adresse);
  poser("email", x.email);
  poser("poste", x.fonction);
  if (x.societe?.nom) {
    poser("entreprise_nom", x.societe.nom);
    poser("entreprise_siren", x.societe.siren);
    poser("entreprise_rcs", x.societe.rcs);
    poser("entreprise_capital", x.societe.capital);
    poserGeo("entreprise_siege_geo", x.societe.siege);

    /* Retour #200 — « un propriétaire peut avoir plusieurs sociétés, donc on
       peut associer plusieurs sociétés sur sa fiche contact et à chaque fois
       elles s'enregistrent ». Les champs `entreprise_*` ci-dessus n'en tiennent
       qu'une : ils restent, parce que Bubble et la fiche contact les lisent,
       mais la vérité est désormais dans `societes`, qui les collectionne.
       Une société déjà connue est mise à jour, pas dupliquée — le SIREN
       l'identifie, à défaut son nom réduit à ses lettres et ses chiffres.
       Comme pour l'état civil (retour #228), c'est la saisie du mandat qui
       l'emporte : un capital corrigé au mandat doit se retrouver au suivant. */
    type Soc = NonNullable<MandantEnregistre["societe"]>;
    const cle = (s?: Soc) =>
      (s?.siren ?? "").replace(/\D/g, "")
      || (s?.nom ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const liste: Soc[] = Array.isArray(c.societes) ? [...(c.societes as Soc[])] : [];
    const i = liste.findIndex((s) => cle(s) && cle(s) === cle(x.societe));
    /* La société telle que le mandat la connaît, PLUS ce qui n'appartient qu'à
       elle sur la fiche (retour du 21/09) : la holding qui la représente, et
       son Kbis — le mandat suivant les retrouvera en la choisissant. */
    const holding = x.representante?.nom ? x.representante : undefined;
    if (i >= 0) {
      liste[i] = {
        nom: x.societe.nom || liste[i].nom,
        siren: x.societe.siren || liste[i].siren,
        rcs: x.societe.rcs || liste[i].rcs,
        capital: x.societe.capital ?? liste[i].capital,
        siege: x.societe.siege || liste[i].siege,
        representante: holding ?? liste[i].representante,
        kbis: x.kbis || liste[i].kbis,
        kbisLe: x.kbis && x.kbis !== liste[i].kbis ? new Date().toISOString().slice(0, 10) : liste[i].kbisLe,
      };
    } else {
      liste.push({
        ...x.societe,
        representante: holding,
        kbis: x.kbis || undefined,
        kbisLe: x.kbis ? new Date().toISOString().slice(0, 10) : undefined,
      });
    }
    if (JSON.stringify(liste) !== JSON.stringify(c.societes ?? [])) patch.societes = liste;
  }
  if (Object.keys(patch).length === 0) return;

  patch["Modified Date"] = new Date().toISOString();
  await rpc("bo_patch_doc", { p_table: "bo_contact", p_id: x.contactId, p_patch: patch })
    .catch(() => undefined);
  revalidatePath(`/contact/${x.contactId}`);
}

export type MandantEnregistre = {
  uid: string;
  contactId?: string;
  qualite?: string;
  prenom?: string;
  nom?: string;
  dateNaissance?: string;
  lieuNaissance?: string;
  adresse?: string;
  email?: string;
  personne: "physique" | "morale";
  fonction?: string;
  societe?: Societe;
  /** La fiche société du BO que ce mandant représente (#489). */
  societeId?: string;
  /** La société qui représente la société mandante — les holdings (#292). */
  representante?: Societe;
  cni?: string;
  kbis?: string;
};

function rafraichirMandat(mandatId: string, immeubleId: string) {
  refresh(immeubleId);
  revalidatePath(`/mandat/${mandatId}`);
  if (immeubleId) revalidatePath(`/bien/${immeubleId}/mandat/${mandatId}`);
}

/**
 * Dépose une pièce du dossier de mandat.
 *
 * La CNI et le Kbis ne sont pas des pièces « du mandat » : ce sont des pièces
 * DU CONTACT, qui resserviront au mandat suivant, au compromis, à la vente.
 * On les range donc sur la fiche contact (`cni`, `entreprise_kbis`) et on ne
 * garde sur le mandat qu'un renvoi — c'est ce que demandait le retour #101.
 */
export async function deposerPieceMandat(
  mandatId: string,
  immeubleId: string,
  cle: "cni" | "kbis" | "titre",
  contactId: string | undefined,
  fd: FormData,
  /** Le mandant concerné : sans lui, la pièce ne se rattache à personne. */
  mandantUid?: string,
): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  try {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new Error("Aucun fichier");
    if (file.size > 15 * 1024 * 1024) throw new Error("Fichier trop lourd (15 Mo max)");
    const path = `mandats/${mandatId}/${cle}-${newId()}-${safeName(file.name)}`;
    await uploadToBucket(path, file);
    const url = `/api/photo?s=${encodeURIComponent(path)}`;

    if (cle === "titre") {
      await rpc("bo_patch_doc", {
        p_table: "bo_mandat",
        p_id: mandatId,
        p_patch: { justif_propriete: url, "Modified Date": new Date().toISOString() },
      });
    } else {
      /* La pièce est écrite TOUT DE SUITE sur le mandat, sans attendre que
         l'agent pense à enregistrer l'onglet. Elle ne vivait jusqu'ici que
         dans l'état de l'écran : changer d'onglet avant d'enregistrer la
         faisait disparaître, alors que le fichier, lui, était bien déposé. */
      const m = await bqOne("bo_mandat", mandatId).catch(() => null);
      /* Retour #429 — « je l'avais bien mise, j'ai l'impression qu'elle se perd
         parfois ». Trouvé : sur un mandat repris de Bubble, la liste
         `mandants` n'existe pas en base (les mandants vivent dans les champs
         plats : MANDANTs, cni_m1…). L'écran, lui, la reconstitue à la volée.
         La pièce cherchait donc sa ligne dans une liste vide, ne la trouvait
         pas, et n'était écrite NULLE PART sur le mandat — le fichier était
         bien au coffre, le mandat n'en savait rien. On part maintenant de la
         liste telle que l'écran la lit (lireMandants, avec son repli plat) et
         on l'écrit : à partir de là, elle existe. */
      const liste: MandantEnregistre[] = m
        ? (lireMandants(m) as unknown as MandantEnregistre[])
        : [];
      const vise = (x: MandantEnregistre) =>
        (mandantUid && x.uid === mandantUid) || (!!contactId && x.contactId === contactId);
      let i = liste.findIndex(vise);
      if (i < 0 && liste.length === 1) i = 0;
      if (i >= 0) {
        liste[i] = { ...liste[i], [cle]: url };
        const patch: Record<string, unknown> = { mandants: liste, "Modified Date": new Date().toISOString() };
        // Les champs plats que Bubble lit, tenus en phase avec la liste.
        if (cle === "cni") patch[i === 0 ? "cni_m1" : "cni_m2"] = url;
        else patch.kbis = url;
        await rpc("bo_patch_doc", { p_table: "bo_mandat", p_id: mandatId, p_patch: patch });
      } else if (cle === "cni") {
        /* Aucun mandant reconnaissable : au moins le champ plat du premier,
           que l'écran relit — plutôt que rien. */
        await rpc("bo_patch_doc", { p_table: "bo_mandat", p_id: mandatId, p_patch: { cni_m1: url, "Modified Date": new Date().toISOString() } });
      } else {
        await rpc("bo_patch_doc", { p_table: "bo_mandat", p_id: mandatId, p_patch: { kbis: url, "Modified Date": new Date().toISOString() } });
      }

      // Et elle enrichit la fiche contact : elle resservira au mandat suivant,
      // au compromis, à la vente.
      if (contactId) {
        const patchContact: Record<string, unknown> = {
          [cle === "cni" ? "cni" : "entreprise_kbis"]: url,
          /* Retour #289 — « pour le Kbis, ce serait bien d'écrire la date à
             laquelle on a déposé le document aussi. » Un Kbis vaut trois
             mois : sans sa date, on ne peut pas savoir s'il est encore
             recevable, et on le redemande par précaution à chaque fois. */
          [cle === "cni" ? "cni_depose_le" : "entreprise_kbis_depose_le"]: new Date().toISOString(),
          "Modified Date": new Date().toISOString(),
        };
        /* Le Kbis est celui d'UNE société : il se range aussi sur son entrée
           dans la liste des sociétés du contact (retour du 21/09), sans quoi un
           contact à deux sociétés perdait celui de la première en déposant
           celui de la seconde. */
        const soc = i >= 0 ? liste[i]?.societe : undefined;
        if (cle === "kbis" && soc?.nom) {
          const c = await bqOne("bo_contact", contactId).catch(() => null);
          const socs: Societe[] = Array.isArray(c?.societes) ? [...(c!.societes as Societe[])] : [];
          const k = (s?: Societe) =>
            (s?.siren ?? "").replace(/\D/g, "") || (s?.nom ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
          const j = socs.findIndex((s) => k(s) && k(s) === k(soc));
          const jour = new Date().toISOString().slice(0, 10);
          if (j >= 0) socs[j] = { ...socs[j], kbis: url, kbisLe: jour };
          else socs.push({ ...soc, kbis: url, kbisLe: jour });
          patchContact.societes = socs;
        }
        await rpc("bo_patch_doc", { p_table: "bo_contact", p_id: contactId, p_patch: patchContact });
        revalidatePath(`/contact/${contactId}`);
      }
    }
    // Le coffre de l'immeuble garde une trace, comme pour tout document déposé.
    await rpc("bo_insert_doc", {
      p_table: "bo_app_document",
      p_id: newId(),
      p_doc: cleanPatch({
        IMMEUBLE: immeubleId,
        MANDAT: mandatId,
        name: cle === "cni" ? "Pièce d'identité" : cle === "kbis" ? "Kbis" : "Titre de propriété",
        file_name: file.name,
        path,
        format: file.type,
        size_kB: Math.round(file.size / 1024),
        "Created Date": new Date().toISOString(),
        "Modified Date": new Date().toISOString(),
      }),
    });
    rafraichirMandat(mandatId, immeubleId);
    return { ok: true, url };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Retire une pièce justificative de la fiche d'un contact (retour #289).
 *
 * MAV : « il me faudrait également un bouton pour supprimer ou remplacer les
 * documents en question. » Remplacer existait — c'est le même dépôt. Retirer,
 * non : une carte d'identité périmée ou déposée sur la mauvaise fiche restait
 * là, et le dossier se croyait complet.
 *
 * Le fichier lui-même n'est pas effacé du coffre : il reste au dossier de
 * l'immeuble, où il a été journalisé. On ne défait que le rattachement.
 */
export async function retirerPieceContact(contactId: string, cle: "cni" | "kbis") {
  await rpc("bo_patch_doc", {
    p_table: "bo_contact",
    p_id: contactId,
    p_patch: {
      [cle === "cni" ? "cni" : "entreprise_kbis"]: null,
      [cle === "cni" ? "cni_depose_le" : "entreprise_kbis_depose_le"]: null,
      "Modified Date": new Date().toISOString(),
    },
  });
  revalidatePath(`/contact/${contactId}`);
}

/** Fabrique le PDF du mandat depuis sa page imprimable et le range au coffre. */
export async function genererMandat(immeubleId: string, mandatId: string) {
  try {
    const { pdfDepuisUrl } = await import("./pdf");
    const { headers } = await import("next/headers");
    const h = await headers();
    const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
    const url = `${proto}://${hote}/bien/${immeubleId}/mandat/${mandatId}/imprimer?nu=1`;
    const pdf = await pdfDepuisUrl(url, h.get("cookie") ?? undefined);

    const now = new Date().toISOString();
    const m = await bqOne("bo_mandat", mandatId);
    const numero = m?.numero ? String(m.numero) : mandatId.slice(-6);
    /* Un chemin NEUF à chaque génération, et pas un écrasement.
       Deux raisons, la première étant un bug rapporté par MAV : le relais sert
       les fichiers du coffre en « immutable, un jour ». À chemin identique,
       le navigateur rendait l'ancien PDF alors que l'aperçu, lui, montrait
       bien le nouveau — on téléchargeait un exclusif corrigé en simple.
       La seconde est de fond : chaque version reste récupérable, ce qu'un
       mandat contesté deux ans plus tard exige. */
    const horodatage = now.replace(/[-:]/g, "").replace(/\..+$/, "");
    const path = `mandats/${mandatId}/mandat-${numero}-${horodatage}.pdf`;
    if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
    const up = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SB_KEY}`,
        "Content-Type": "application/pdf",
        "x-upsert": "true",
      },
      body: new Uint8Array(pdf),
    });
    if (!up.ok) throw new Error(`Upload storage ${up.status}: ${(await up.text()).slice(0, 200)}`);

    const docId = newId();
    await rpc("bo_insert_doc", {
      p_table: "bo_app_document",
      p_id: docId,
      p_doc: cleanPatch({
        IMMEUBLE: immeubleId,
        MANDAT: mandatId,
        name: `Mandat ${numero}`,
        file_name: `Mandat-${numero}.pdf`,
        path,
        format: "application/pdf",
        size_kB: Math.round(pdf.length / 1024),
        "Created Date": now,
        "Modified Date": now,
      }),
    });
    await rpc("bo_patch_doc", {
      p_table: "bo_mandat",
      p_id: mandatId,
      p_patch: { pdf_mandat: `/api/photo?s=${encodeURIComponent(path)}`, date_generation: now, "Modified Date": now },
    });
    rafraichirMandat(mandatId, immeubleId);
    return { ok: true as const, url: `/api/photo?s=${encodeURIComponent(path)}`, ko: Math.round(pdf.length / 1024) };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[pdf mandat]", message);
    return { ok: false as const, message };
  }
}

/**
 * Journalise l'envoi à la signature. Le connecteur Docusign n'est pas encore
 * branché : l'app prépare et trace, l'envoi effectif se fait depuis Docusign
 * jusqu'à ce que le connecteur soit ouvert (doctrine « validation humaine
 * avant tout envoi »).
 */
export async function envoyerMandatSignature(
  mandatId: string,
  immeubleId: string,
  destinataires: string[],
) {
  const now = new Date().toISOString();
  const m = await bqOne("bo_mandat", mandatId);
  const envois = Array.isArray(m?.MANDAT_ENVOYEs) ? (m!.MANDAT_ENVOYEs as unknown[]) : [];
  await rpc("bo_patch_doc", {
    p_table: "bo_mandat",
    p_id: mandatId,
    p_patch: {
      Statut: "Attente signature",
      date_last_envoi: now,
      MANDAT_ENVOYEs: [...envois, { at: now, to: destinataires }],
      "Modified Date": now,
    },
  });
  rafraichirMandat(mandatId, immeubleId);
}

/** Retour de signature : le mandat est figé, le registre est clos sur ce numéro. */
export async function marquerMandatSigne(
  mandatId: string,
  immeubleId: string,
  dateSignature: string,
  fd?: FormData,
) {
  try {
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = {
      Statut: "En cours",
      date_signature: dateSignature || now,
      locked: true,
      "Modified Date": now,
    };
    const file = fd?.get("file");
    if (file instanceof File && file.size > 0) {
      const path = `mandats/${mandatId}/signe-${safeName(file.name)}`;
      await uploadToBucket(path, file);
      patch.pdf_signed = `/api/photo?s=${encodeURIComponent(path)}`;
    }
    await rpc("bo_patch_doc", { p_table: "bo_mandat", p_id: mandatId, p_patch: patch });
    await prixDuMandatSurFiche(mandatId, immeubleId, "Mandat signé");
    rafraichirMandat(mandatId, immeubleId);
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/* ---------------------------------------------------- Délégations de mandat
 *
 * MAV (10/11) : « j'ai reçu 2 délégations de mandat. J'aimerais que dans
 * l'onglet mandat on puisse ajouter les délégations et que ça compte donc
 * comme un mandat. On indique juste la date de signature, les honos et le
 * pourcentage de partage d'honos puis on ajoute le mandat en PDF. »
 *
 * Une délégation est un `bo_mandat` comme les autres — même liste, même
 * pastille « mandat signé », même diffusion — reconnaissable à `delegation`
 * et à son type « Délégation ». Elle naît signée (Statut « En cours »,
 * verrouillée) et prend un numéro au registre : le délégataire inscrit la
 * délégation reçue dans son propre registre des mandats (Hoguet). Pas de
 * mandant, pas de prix : ils sont chez l'agence délégante.
 */
type DelegationSaisie = { date: string; nv: number; hai: number; taux: number; honos: number; partage: number; agence?: Record<string, string> };

/** L'agence délégante (MAV, 17/12) : facultative, elle sert aux avenants. */
const CLES_AGENCE = ["nom", "siren", "adresse", "carte", "representant", "mandatNumero", "mandatDate"] as const;
function lireAgenceSaisie(fd: FormData): Record<string, string> | undefined {
  if (!CLES_AGENCE.some((k) => fd.has(`agence_${k}`))) return undefined;
  const a: Record<string, string> = {};
  for (const k of CLES_AGENCE) {
    const v = String(fd.get(`agence_${k}`) ?? "").trim().slice(0, 300);
    if (v) a[k] = v;
  }
  return a;
}

function lireDelegation(fd: FormData): DelegationSaisie | string {
  const date = String(fd.get("date") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return "La date de signature est obligatoire.";
  const nombre = (k: string) => {
    const v = Number(String(fd.get(k) ?? "").replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(v) ? v : NaN;
  };
  /* MAV (10/11) : le prix comme dans les mandats ; les honoraires sont TTC,
     en pourcentage du net vendeur. Le serveur revérifie la cohérence. */
  const prix = { nv: nombre("nv"), hai: nombre("hai"), taux: nombre("taux"), honos: nombre("honos") };
  const refus = refusPrixDelegation(prix);
  if (refus) return refus;
  const partage = nombre("partage");
  if (!(partage > 0 && partage <= 100)) return "Le partage des honoraires est un pourcentage entre 1 et 100.";
  return {
    date, nv: Math.round(prix.nv), hai: Math.round(prix.hai), taux: Math.round(prix.taux * 100) / 100,
    honos: Math.round(prix.honos), partage: Math.round(partage * 100) / 100, agence: lireAgenceSaisie(fd),
  };
}

async function deposerPdfDelegation(mandatId: string, fd: FormData): Promise<string | undefined> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return undefined;
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) throw new Error("La délégation se dépose en PDF.");
  const path = `mandats/${mandatId}/delegation-${Date.now()}-${safeName(file.name)}`;
  await uploadToBucket(path, file);
  return `/api/photo?s=${encodeURIComponent(path)}`;
}

export async function ajouterDelegation(immeubleId: string, fd: FormData) {
  try {
    const s = lireDelegation(fd);
    if (typeof s === "string") return { ok: false as const, message: s };
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false as const, message: "Ajoutez le PDF de la délégation." };
    const im = await bqOne("bo_immeuble", immeubleId).catch(() => null);
    if (!im) return { ok: false as const, message: "Immeuble introuvable." };
    const id = newId();
    const pdf = await deposerPdfDelegation(id, fd);
    const now = new Date().toISOString();
    const signee = new Date(`${s.date.slice(0, 10)}T12:00:00`).toISOString();
    await rpc("bo_insert_doc", {
      p_table: "bo_mandat",
      p_id: id,
      p_doc: {
        IMMEUBLEs: [immeubleId],
        AGENT: typeof im.AGENT === "string" && im.AGENT ? im.AGENT : null,
        Type: "Délégation",
        Type_exclu: "",
        delegation: true,
        Statut: "En cours",
        date_signature: signee,
        date_effet: signee,
        prix_nv: s.nv,
        prix_hai: s.hai,
        honos_taux: s.taux,
        honos_ttc: s.honos,
        partage_honos_pct: s.partage,
        ...(s.agence && Object.keys(s.agence).length ? { agence: s.agence } : {}),
        pdf_signed: pdf,
        locked: true,
        "Created Date": now,
        "Modified Date": now,
      },
    });
    /* Le numéro au registre : séquentiel, immuable, sans trou (§8.1). */
    await rpc("bo_reserve_mandat_numero", { p_id: id });
    /* Comme à la signature d'un mandat (#580) : le prix devient celui de la fiche. */
    await prixDuMandatSurFiche(id, immeubleId, "Délégation de mandat").catch(() => undefined);
    refresh(immeubleId);
    revalidatePath("/mandats");
    return { ok: true as const, id };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Corrige une délégation : date, honoraires, partage, et le PDF s'il est redéposé. Le numéro ne bouge pas. */
export async function modifierDelegation(mandatId: string, immeubleId: string, fd: FormData) {
  try {
    const m = await bqOne("bo_mandat", mandatId).catch(() => null);
    if (!m || m.delegation !== true) return { ok: false as const, message: "Délégation introuvable." };
    const s = lireDelegation(fd);
    if (typeof s === "string") return { ok: false as const, message: s };
    const signee = new Date(`${s.date.slice(0, 10)}T12:00:00`).toISOString();
    const pdf = await deposerPdfDelegation(mandatId, fd);
    await rpc("bo_patch_doc", {
      p_table: "bo_mandat",
      p_id: mandatId,
      p_patch: {
        date_signature: signee,
        date_effet: signee,
        prix_nv: s.nv,
        prix_hai: s.hai,
        honos_taux: s.taux,
        honos_ttc: s.honos,
        partage_honos_pct: s.partage,
        ...(s.agence ? { agence: s.agence } : {}),
        ...(pdf ? { pdf_signed: pdf } : {}),
        "Modified Date": new Date().toISOString(),
      },
    });
    await prixDuMandatSurFiche(mandatId, immeubleId, "Délégation de mandat").catch(() => undefined);
    refresh(immeubleId);
    revalidatePath("/mandats");
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Retour #580 : à la signature, le prix du mandat devient le prix de la fiche,
 * sans qu'on ait à passer par « Modifier le prix ». Il laisse sa ligne dans
 * l'historique, comme tout changement de prix. Un mandat de vente seulement,
 * et sur un seul immeuble : un mandat global porte un prix d'ensemble qu'on ne
 * sait pas ventiler. Rien ne bouge si la fiche est déjà à ce prix.
 */
async function prixDuMandatSurFiche(mandatId: string, immeubleId: string, motif: string) {
  const m = await bqOne("bo_mandat", mandatId);
  /* Une délégation porte aussi un prix de vente (MAV, 10/11). */
  if (!m || !["Vente", "Délégation"].includes(String(m.Type ?? "Vente"))) return;
  const ims = Array.isArray(m.IMMEUBLEs) ? (m.IMMEUBLEs as unknown[]) : [];
  if (ims.length > 1) return;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
  const hai = n(m.prix_hai);
  if (!hai) return;
  const nv = n(m.prix_nv);
  const honos = typeof m.honos_ttc === "number" && m.honos_ttc >= 0 ? m.honos_ttc : nv ? hai - nv : 0;
  const im = await bqOne("bo_immeuble", immeubleId);
  if (im && Math.abs((n(im.prix_hai) ?? 0) - hai) < 1 && Math.abs((n(im.prix_honos_ttc) ?? 0) - honos) < 1) return;
  await ecrirePrix(immeubleId, {
    hai, honosTtc: honos, motif,
    remarque: m.delegation === true
      ? `Prix de la délégation de mandat${m.numero ? ` n° ${String(m.numero)}` : ""}.`
      : `Prix du mandat${m.numero ? ` n° ${String(m.numero)}` : ""}, repris à la signature.`,
  }, true);
}

/* ---------------------------------------------------- Avenants au mandat
 *
 * Retour MAV du 22/09 : « j'ai fait un avenant de modification de prix, ce
 * serait bien qu'on puisse faire des avenants aussi côté mandat pour la
 * baisse de prix par exemple. »
 *
 * Un mandat signé est verrouillé : son prix ne bouge plus par l'onglet Prix.
 * Il bouge par avenant — écrit, signé, inscrit en marge du numéro de
 * registre (loi Hoguet). La liste vit sur le mandat (`avenants`), chaque
 * avenant y porte le prix d'avant et le prix d'après, et suit le chemin du
 * mandat : rédigé, généré, envoyé, signé. C'est à la SIGNATURE, et pas
 * avant, que le prix du mandat est réécrit : un avenant qu'on n'a jamais
 * signé n'a rien changé.
 */

const avenantsBruts = (m: Record<string, unknown> | null) =>
  Array.isArray(m?.avenants) ? (m!.avenants as Record<string, unknown>[]) : [];

const nettoyerPrix = (p: Prix): Prix => ({
  nv: typeof p.nv === "number" && p.nv > 0 ? Math.round(p.nv) : undefined,
  hai: typeof p.hai === "number" && p.hai > 0 ? Math.round(p.hai) : undefined,
  honos: typeof p.honos === "number" && p.honos >= 0 ? Math.round(p.honos) : undefined,
  taux: typeof p.taux === "number" && p.taux >= 0 ? Math.round(p.taux * 100) / 100 : undefined,
});

/** Rédige un avenant de prix : le nouveau prix, sa date d'effet, son motif. */
export async function creerAvenantPrix(
  mandatId: string,
  immeubleId: string,
  e: { apres: Prix; dateEffet: string; motif?: string },
) {
  try {
    const m = await bqOne("bo_mandat", mandatId);
    if (!m) throw new Error("Mandat introuvable.");
    if (!m.date_signature) throw new Error("Un avenant ne se fait que sur un mandat signé : avant la signature, le prix se modifie dans l'onglet Prix.");
    const existants = lireAvenants(m);
    const enCours = existants.find((a) => !a.signeLe);
    if (enCours) throw new Error(`L'avenant n° ${enCours.n} n'est pas encore signé : signez-le ou retirez-le avant d'en rédiger un autre.`);
    const apres = nettoyerPrix(e.apres);
    if (!apres.nv || !apres.hai) throw new Error("Le nouveau prix est incomplet : il faut un net vendeur et un HAI.");
    const avant = nettoyerPrix(prixEnVigueur(m));
    if (avant.nv === apres.nv && avant.hai === apres.hai && avant.honos === apres.honos) {
      throw new Error("Le nouveau prix est identique au prix en vigueur : rien à modifier.");
    }
    const now = new Date().toISOString();
    const avenant: Avenant = {
      n: (existants[existants.length - 1]?.n ?? 0) + 1,
      creeLe: now,
      dateEffet: e.dateEffet ? new Date(e.dateEffet).toISOString() : now,
      motif: e.motif?.trim() || undefined,
      avant,
      apres,
      charge: m.Charge_hono ? String(m.Charge_hono) : undefined,
    };
    await rpc("bo_patch_doc", {
      p_table: "bo_mandat",
      p_id: mandatId,
      p_patch: { avenants: [...avenantsBruts(m), cleanPatch(avenant as unknown as Record<string, unknown>)], "Modified Date": now },
    });
    rafraichirMandat(mandatId, immeubleId);
    return { ok: true as const, n: avenant.n };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Retire un avenant jamais signé. Un avenant signé ne se retire pas : il est au registre. */
export async function retirerAvenant(mandatId: string, immeubleId: string, n: number) {
  try {
    const m = await bqOne("bo_mandat", mandatId);
    if (!m) throw new Error("Mandat introuvable.");
    const cible = lireAvenants(m).find((a) => a.n === n);
    if (!cible) throw new Error(`Avenant n° ${n} introuvable.`);
    if (cible.signeLe) throw new Error("Un avenant signé est inscrit au registre : il ne se retire pas.");
    const now = new Date().toISOString();
    await rpc("bo_patch_doc", {
      p_table: "bo_mandat",
      p_id: mandatId,
      p_patch: { avenants: avenantsBruts(m).filter((a) => Number(a.n) !== n), "Modified Date": now },
    });
    rafraichirMandat(mandatId, immeubleId);
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Réécrit un avenant de la liste, à numéro constant. */
async function patcherAvenant(
  m: Record<string, unknown>,
  mandatId: string,
  n: number,
  patch: Record<string, unknown>,
  now: string,
  reste: Record<string, unknown> = {},
) {
  const liste = avenantsBruts(m).map((a) => (Number(a.n) === n ? { ...a, ...patch } : a));
  await rpc("bo_patch_doc", {
    p_table: "bo_mandat",
    p_id: mandatId,
    p_patch: { avenants: liste, ...reste, "Modified Date": now },
  });
}

/** Fabrique le PDF de l'avenant depuis sa page imprimable et le range au coffre. */
export async function genererAvenant(immeubleId: string, mandatId: string, n: number) {
  try {
    const { pdfDepuisUrl } = await import("./pdf");
    const { headers } = await import("next/headers");
    const h = await headers();
    const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
    const url = `${proto}://${hote}/bien/${immeubleId}/mandat/${mandatId}/avenant/${n}/imprimer?nu=1`;
    const pdf = await pdfDepuisUrl(url, h.get("cookie") ?? undefined);

    const now = new Date().toISOString();
    const m = await bqOne("bo_mandat", mandatId);
    if (!m) throw new Error("Mandat introuvable.");
    if (!lireAvenants(m).some((a) => a.n === n)) throw new Error(`Avenant n° ${n} introuvable.`);
    const numero = m.numero ? String(m.numero) : mandatId.slice(-6);
    const deleg = m.delegation === true || String(m.Type ?? "") === "Délégation";
    /* Chemin neuf à chaque génération, comme pour le mandat : le relais sert
       les fichiers en « immutable », et chaque version doit rester lisible. */
    const horodatage = now.replace(/[-:]/g, "").replace(/\..+$/, "");
    const path = `mandats/${mandatId}/avenant-${numero}-A${n}-${horodatage}.pdf`;
    if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
    const up = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/pdf", "x-upsert": "true" },
      body: new Uint8Array(pdf),
    });
    if (!up.ok) throw new Error(`Upload storage ${up.status}: ${(await up.text()).slice(0, 200)}`);

    const docId = newId();
    await rpc("bo_insert_doc", {
      p_table: "bo_app_document",
      p_id: docId,
      p_doc: cleanPatch({
        IMMEUBLE: immeubleId,
        MANDAT: mandatId,
        name: deleg ? `Avenant ${n} à la délégation ${numero}` : `Avenant ${n} au mandat ${numero}`,
        file_name: `Avenant-${numero}-A${n}.pdf`,
        path,
        format: "application/pdf",
        size_kB: Math.round(pdf.length / 1024),
        "Created Date": now,
        "Modified Date": now,
      }),
    });
    const urlPdf = `/api/photo?s=${encodeURIComponent(path)}`;
    await patcherAvenant(m, mandatId, n, { pdf: urlPdf, genereLe: now }, now);
    rafraichirMandat(mandatId, immeubleId);
    return { ok: true as const, url: urlPdf, ko: Math.round(pdf.length / 1024) };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[pdf avenant]", message);
    return { ok: false as const, message };
  }
}

/**
 * MAV, 16/12 : « on change le prix, il nous génère l'avenant, il nous demande
 * de le déposer signé ; si on ne l'a pas, on est obligé d'annuler, mais
 * l'avenant reste dans la partie mandat ». Depuis la fenêtre « Nouveau prix »
 * de la fiche : l'avenant est rédigé au nouveau prix PUIS son PDF est fabriqué.
 * Le prix de la fiche ne bouge pas ici — seulement au dépôt de l'avenant signé
 * (`marquerAvenantSigne`). Un avenant non signé au même prix HAI est repris
 * plutôt que doublé.
 */
export async function avenantDepuisPrix(
  immeubleId: string,
  mandatId: string,
  e: { hai: number; nv: number; honos: number; motif?: string; dateEffet?: string },
) {
  try {
    const m = await bqOne("bo_mandat", mandatId);
    if (!m) throw new Error("Mandat introuvable.");
    const enCours = lireAvenants(m).find((a) => !a.signeLe);
    let n: number;
    if (enCours && enCours.apres.hai === Math.round(e.hai)) {
      n = enCours.n;
    } else {
      const taux = e.nv > 0 ? Math.round((e.honos / e.nv) * 10000) / 100 : undefined;
      const r = await creerAvenantPrix(mandatId, immeubleId, {
        apres: { hai: Math.round(e.hai), nv: Math.round(e.nv), honos: Math.round(e.honos), taux },
        dateEffet: e.dateEffet && /^\d{4}-\d{2}-\d{2}/.test(e.dateEffet) ? e.dateEffet.slice(0, 10) : new Date().toISOString().slice(0, 10),
        motif: e.motif,
      });
      if (!r.ok) throw new Error(r.message);
      n = r.n;
    }
    const g = await genererAvenant(immeubleId, mandatId, n);
    const m2 = await bqOne("bo_mandat", mandatId);
    const avenant = m2 ? lireAvenants(m2).find((a) => a.n === n) : undefined;
    if (!avenant) throw new Error(`Avenant n° ${n} introuvable.`);
    return {
      ok: true as const, avenant, numero: m2?.numero ? String(m2.numero) : "",
      pdfEchec: g.ok ? undefined : g.message,
    };
  } catch (err) {
    return { ok: false as const, message: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * L'avenant d'une délégation reçue (MAV, 17/12 : « même quand ce n'est pas
 * nous qui avons édité de base la délégation »). L'agence délégante se
 * complète au passage — elle est une partie de l'avenant —, puis l'avenant
 * est rédigé et son PDF fabriqué, comme pour un mandat. Le prix de la
 * délégation et de la fiche ne change qu'au dépôt de l'avenant signé.
 */
export async function avenantDelegation(
  immeubleId: string,
  mandatId: string,
  e: { hai: number; nv: number; honos: number; motif?: string; dateEffet?: string },
  fdAgence: FormData,
) {
  try {
    const m = await bqOne("bo_mandat", mandatId);
    if (!m || !(m.delegation === true || String(m.Type ?? "") === "Délégation")) throw new Error("Délégation introuvable.");
    const refus = refusPrixDelegation({
      hai: e.hai, nv: e.nv, honos: e.honos, taux: e.nv > 0 ? (e.honos / e.nv) * 100 : NaN,
    });
    if (refus) throw new Error(refus);
    const agence = lireAgenceSaisie(fdAgence);
    if (agence) {
      await rpc("bo_patch_doc", {
        p_table: "bo_mandat",
        p_id: mandatId,
        p_patch: { agence, "Modified Date": new Date().toISOString() },
      });
    }
    return await avenantDepuisPrix(immeubleId, mandatId, e);
  } catch (err) {
    return { ok: false as const, message: err instanceof Error ? err.message : String(err) };
  }
}

/** Journalise l'envoi de l'avenant à la signature (même doctrine que le mandat : l'app trace, l'envoi se fait depuis Docusign). */
export async function marquerAvenantEnvoye(mandatId: string, immeubleId: string, n: number) {
  try {
    const m = await bqOne("bo_mandat", mandatId);
    if (!m) throw new Error("Mandat introuvable.");
    const now = new Date().toISOString();
    await patcherAvenant(m, mandatId, n, { envoyeLe: now }, now);
    rafraichirMandat(mandatId, immeubleId);
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Retour de signature de l'avenant : c'est ici, et seulement ici, que le prix
 * du mandat est réécrit. Le prix « avant » reste dans l'avenant, on ne perd
 * rien de l'histoire du mandat.
 */
export async function marquerAvenantSigne(
  mandatId: string,
  immeubleId: string,
  n: number,
  dateSignature: string,
  fd?: FormData,
) {
  try {
    const m = await bqOne("bo_mandat", mandatId);
    if (!m) throw new Error("Mandat introuvable.");
    const cible = lireAvenants(m).find((a) => a.n === n);
    if (!cible) throw new Error(`Avenant n° ${n} introuvable.`);
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { signeLe: dateSignature || now };
    const file = fd?.get("file");
    if (file instanceof File && file.size > 0) {
      const path = `mandats/${mandatId}/avenant-A${n}-signe-${safeName(file.name)}`;
      await uploadToBucket(path, file);
      patch.pdfSigne = `/api/photo?s=${encodeURIComponent(path)}`;
    }
    await patcherAvenant(m, mandatId, n, patch, now, cleanPatch({
      prix_nv: cible.apres.nv,
      prix_hai: cible.apres.hai,
      honos_taux: cible.apres.taux,
      honos_ttc: cible.apres.honos,
    }));
    await prixDuMandatSurFiche(mandatId, immeubleId, `Avenant n° ${n} signé`);
    rafraichirMandat(mandatId, immeubleId);
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Met à jour des champs simples du bien (descriptif, prix…). */
export async function updateBien(
  immeubleId: string,
  patch: Partial<{
    descriptif: string;
    /* Le texte automatique au moment où l'agent a pris la main (retour #232) :
       c'est lui qui dira, plus tard, si la fiche a bougé depuis. */
    descriptif_auto: string;
    prix_nv: number;
    prix_honos_ttc: number;
    prix_hai: number;
    prix_nv_min: number;
    prix_financement: boolean;
    prix_permis: boolean;
    Motif_vente: string;
    notes: string;
    /** Année de construction — bloque le dossier tant qu'elle manque (#204). */
    year_constru: number;
    /** À qui s'adresse le bien (#591) : les quatre types de recherche. */
    Cibles: string[];
    /** Noms jamais publiés dans une annonce (MAV, 17/12) : enseigne écrite dans le descriptif, etc. */
    noms_caches: string[];
  }>,
) {
  const clean = Object.fromEntries(
    Object.entries(patch).filter(([, v]) => v !== undefined && v !== null && v !== ""),
  );
  // Un « non » explicite doit s'enregistrer : le filtre ci-dessus l'écarterait
  // s'il valait false uniquement par défaut.
  for (const k of ["prix_financement", "prix_permis"] as const) {
    if (typeof patch[k] === "boolean") clean[k] = patch[k];
  }
  if (Object.keys(clean).length === 0) return;
  if (typeof clean.prix_nv === "number" && typeof clean.prix_honos_ttc === "number") {
    clean.prix_hai = clean.prix_nv + clean.prix_honos_ttc;
  }
  await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: immeubleId, p_patch: clean });
  refresh(immeubleId);
}

/**
 * Enregistre un nouveau prix : il devient le prix de la fiche et laisse une
 * ligne dans l'historique (#93, #94). Les rendements sont recalculés avec les
 * formules de l'estimation, pour que les deux racontent la même chose.
 */
export async function enregistrerPrix(
  immeubleId: string,
  input: { hai: number; honosTtc: number; motif: string; remarque?: string },
) {
  return ecrirePrix(immeubleId, input, false);
}

/**
 * `contractuel` : les honoraires viennent d'un mandat ou d'une délégation
 * SIGNÉS (#611, MAV 10/11 : « j'ai signé la déleg à 6 % TTC d'honos et il
 * m'affiche pas le bon prix ») — ils s'imposent tels quels, le barème ne les
 * réécrit pas. Jamais exporté : l'écran Prix, lui, reste sous le barème.
 */
async function ecrirePrix(
  immeubleId: string,
  input: { hai: number; honosTtc: number; motif: string; remarque?: string },
  contractuel: boolean,
) {
  const im = await bqOne("bo_immeuble", immeubleId);
  const n = (v: unknown) => (typeof v === "number" ? v : 0);
  const loyers = n(im?.fin_loyers_an);
  const loyersMax = n(im?.fin_loyers_an_max) || loyers;
  const charges = n(im?.fin_charges_non_recup);
  const travaux = n(im?.fin_travaux);
  /* La surface Carrez des lots d'abord (`surface_carrez`, tenue par
     bo_recompute_immeuble) : c'est celle que le PDF du dossier divise — le
     prix au m² de la fiche et celui du dossier sont ainsi le même. Le
     `fin_surface_carrez` des fiches venues de Bubble ne sert qu'à défaut. */
  const surface = n(im?.surface_carrez) || n(im?.fin_surface_carrez);

  const hai = Math.round(input.hai);
  /* Le barème toujours, minimum compris (MAV, 03/11) — vérifié ici, côté
     serveur, quoi que l'écran ait envoyé : le taux qu'il proposait est gardé
     s'il est sous le barème, mais jamais sous le minimum de la tranche. */
  const tauxEcran = input.honosTtc > 0 && hai > input.honosTtc ? (input.honosTtc / (hai - input.honosTtc)) * 100 : undefined;
  /* Le taux du mandat signé en vigueur passe tel quel, même au-dessus du
     barème : il a été signé (#611, #612). Vérifié ici sur le mandat lui-même,
     jamais sur la seule parole de l'écran. */
  const tauxMandat = contractuel ? undefined : tauxDuMandat(await mandatSigneDe(immeubleId).catch(() => null));
  const auTauxDuMandat = tauxMandat !== undefined && tauxEcran !== undefined && Math.abs(tauxEcran - tauxMandat) < 0.05;
  const honos = (contractuel || auTauxDuMandat) && input.honosTtc >= 0 && input.honosTtc < hai
    ? Math.round(input.honosTtc)
    : ventilerHai(hai, tauxEcran).honos;
  const nv = hai - honos;
  const haiTravaux = hai + travaux;
  const pc = (x: number) => Math.round(x * 1000) / 10;
  const now = new Date().toISOString();

  await rpc("bo_insert_doc", {
    p_table: "bo_prix",
    p_id: newId(),
    p_doc: cleanPatch({
      in_IMMEUBLE: immeubleId,
      in_Data_source: "Fiche",
      in_Motif: input.motif,
      in_remarque: input.remarque,
      in_prix_hai: hai,
      in_honos_ttc: honos,
      in_loyers: loyers,
      in_loyers_max: loyersMax,
      in_charges: charges,
      in_travaux: travaux,
      in_surface: surface,
      out_prix_nv: nv,
      out_prix_hai_travaux: haiTravaux,
      "out_honos_taux_%": nv > 0 ? Math.round((honos / nv) * 1000) / 10 : 0,
      out_prix_m2: surface > 0 ? Math.round(hai / surface) : 0,
      out_prix_m2_max: surface > 0 ? Math.round(haiTravaux / surface) : 0,
      out_rba: hai > 0 ? pc(loyers / hai) : 0,
      out_rbm: haiTravaux > 0 ? pc(loyersMax / haiTravaux) : 0,
      out_rna: hai > 0 ? pc((loyers - charges) / hai) : 0,
      out_rnm: haiTravaux > 0 ? pc((loyersMax - charges) / haiTravaux) : 0,
      out_rnaema: hai > 0 ? pc((loyers - charges) / (hai * 1.075)) : 0,
      out_rnaemm: haiTravaux > 0 ? pc((loyersMax - charges) / (haiTravaux * 1.075)) : 0,
      "Created Date": now,
      "Modified Date": now,
    }),
  });

  /* Retour #594 — les rendements de la fiche suivent le prix. Ils ne
     changeaient qu'à l'estimation : Paris 18, passé de 800 000 à 1 030 000 €,
     gardait 4,4 % de potentiel au lieu de 3,6 % (carte, RCS, matching). Ce
     sont les mêmes formules que la ligne d'historique ci-dessus. */
  const rendements = {
    fin_renta_ba: hai > 0 ? pc(loyers / hai) : 0,
    fin_renta_bm: haiTravaux > 0 ? pc(loyersMax / haiTravaux) : 0,
    fin_renta_na: hai > 0 ? pc((loyers - charges) / hai) : 0,
    fin_renta_nm: haiTravaux > 0 ? pc((loyersMax - charges) / haiTravaux) : 0,
    fin_renta_naema: hai > 0 ? pc((loyers - charges) / (hai * 1.075)) : 0,
    fin_renta_naemm: haiTravaux > 0 ? pc((loyersMax - charges) / (haiTravaux * 1.075)) : 0,
  };
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: immeubleId,
    p_patch: {
      prix_hai: hai, prix_nv: nv, prix_honos_ttc: honos, ...(loyersMax > 0 ? rendements : {}),
      ...(surface > 0 ? { prix_hai_m2: Math.round(hai / surface) } : {}),
      "Modified Date": now,
    },
  });
  refresh(immeubleId);
}

/* ---------- Typologies personnalisées (retour MAV #22) ---------- */

/** Forme normalisée servant au contrôle de doublon (sans accents ni casse). */
const normalise = (t: string) =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Enregistre une typologie saisie librement. Refuse un doublon, qu'il vienne
 * du référentiel de base ou d'un ajout précédent — on compare sans tenir
 * compte des accents, de la casse ni des espaces multiples.
 */
export async function ajouterTypologie(
  destination: string,
  label: string,
  dejaConnues: string[],
): Promise<{ ok: boolean; message: string }> {
  const propre = label.trim();
  if (propre.length < 2) return { ok: false, message: "Typologie trop courte." };
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : écriture impossible");

  const cle = normalise(propre);
  const collision = dejaConnues.find((t) => normalise(t) === cle);
  if (collision) return { ok: false, message: `« ${collision} » existe déjà pour ${destination}.` };

  const res = await fetch(`${SB_URL}/rest/v1/bo_typologie`, {
    method: "POST",
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({ destination, label: propre }),
    cache: "no-store",
  });
  // 23505 = violation d'unicité : la typologie a déjà été ajoutée ailleurs.
  if (res.status === 409) return { ok: false, message: `« ${propre} » est déjà enregistrée.` };
  if (!res.ok) throw new Error(`Écriture Supabase ${res.status}: ${(await res.text()).slice(0, 200)}`);

  refresh();
  return { ok: true, message: `« ${propre} » ajoutée aux typologies ${destination}.` };
}

/* ---------- Recherche de contacts (modales de sélection, retours #31/#32) ---------- */

export type ContactTrouve = {
  id: string; nom: string; type?: string; tel?: string; email?: string;
  /* Les champs de fusion, pour que l'aperçu d'un message montre le VRAI
     destinataire et non un exemple inventé (retour #131). */
  prenom?: string; nomFamille?: string; civilite?: string; societe?: string;
};

/**
 * Recherche un contact par nom, e-mail ou téléphone.
 *
 * Mot à mot et dans les deux sens : le BO écrit « voci romain » dans son
 * searchfield, et le nom et le prénom sont deux colonnes — chercher la phrase
 * entière ne trouvait donc rien dès qu'on tapait deux mots (retour #123).
 */
export async function chercherContacts(q: string): Promise<ContactTrouve[]> {
  const mots = motsRecherche(q);
  if (!mots.length || q.trim().length < 2 || !SB_KEY) return [];
  const p = new URLSearchParams({ select: "data", limit: "12" });
  const f = filtreMots(
    ["searchfield", "nom", '"prénom"', "email", "portable", "entreprise_nom"],
    mots,
  );
  if (f) p.append(f[0], f[1]);
  // Un contact supprimé ne se propose plus (MAV, 23/11).
  p.append("or", "(data->>archived.is.null,data->>archived.eq.false)");
  const res = await fetch(`${SB_URL}/rest/v1/bo_contact?${p}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return [];
  const rows = (await res.json()) as { data: Record<string, unknown> }[];
  return rows.map(({ data: c }) => contactTrouve(c));
}

/** Un document contact du miroir, sous la forme que les écrans attendent. */
function contactTrouve(c: Record<string, unknown>): ContactTrouve {
  return {
    id: String(c._id),
    nom: `${c["prénom"] ?? ""} ${c.nom ?? ""}`.trim() || String(c.email ?? "Sans nom"),
    type: Array.isArray(c.Types) ? String(c.Types[0] ?? "") : undefined,
    tel: typeof c.portable_formatted === "string" ? c.portable_formatted
      : typeof c.portable === "string" ? c.portable : undefined,
    email: typeof c.email === "string" ? c.email : undefined,
    prenom: typeof c["prénom"] === "string" ? c["prénom"] : undefined,
    nomFamille: typeof c.nom === "string" ? c.nom : undefined,
    civilite: typeof c["Civilité"] === "string" ? c["Civilité"] : undefined,
    societe: typeof c.entreprise_nom === "string" ? c.entreprise_nom : undefined,
  };
}

/**
 * Le contact qui porte déjà cette adresse e-mail (retour #248).
 *
 * MAV : « on ne devrait pas pouvoir créer un contact qui existe déjà : quand
 * on donne une adresse e-mail qui existe déjà dans la base, il nous demande si
 * on veut utiliser le contact en question ou en créer un nouveau avec une
 * autre adresse. »
 *
 * Un doublon d'e-mail ne coûte pas qu'une ligne en trop : les mails reçus se
 * rattachent à l'adresse, et deux fiches pour une adresse coupent l'historique
 * en deux. La comparaison ignore la casse et les espaces — « Kanun78@ » et
 * « kanun78@ » sont la même boîte.
 */
/** La fiche d'un contact, pour ce que la recherche a besoin d'en savoir. */
async function contactParId(id: string): Promise<{ estAgent: boolean } | null> {
  if (!id || !SB_KEY) return null;
  const p = new URLSearchParams({ select: "data", limit: "1" });
  p.append("id", `eq.${id}`);
  const res = await fetch(`${SB_URL}/rest/v1/bo_contact?${p}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return null;
  const c = ((await res.json()) as { data: Record<string, unknown> }[])[0]?.data;
  if (!c) return null;
  return { estAgent: c.agent === true || (Array.isArray(c.Types) && (c.Types as string[]).includes("Agent immobilier")) };
}

export async function contactParEmail(email: string): Promise<ContactTrouve | null> {
  const propre = email.trim().toLowerCase();
  if (!propre || !propre.includes("@") || !SB_KEY) return null;
  const p = new URLSearchParams({ select: "data", limit: "1" });
  p.append("data->>email", `ilike.${propre}`);
  const res = await fetch(`${SB_URL}/rest/v1/bo_contact?${p}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return null;
  const rows = (await res.json()) as { data: Record<string, unknown> }[];
  const c = rows[0]?.data;
  if (!c) return null;
  return {
    id: String(c._id),
    nom: `${c["prénom"] ?? ""} ${c.nom ?? ""}`.trim() || String(c.email ?? "Sans nom"),
    type: Array.isArray(c.Types) ? String(c.Types[0] ?? "") : undefined,
    tel: typeof c.portable_formatted === "string" ? c.portable_formatted
      : typeof c.portable === "string" ? c.portable : undefined,
    email: typeof c.email === "string" ? c.email : undefined,
    prenom: typeof c["prénom"] === "string" ? c["prénom"] : undefined,
    nomFamille: typeof c.nom === "string" ? c.nom : undefined,
    civilite: typeof c["Civilité"] === "string" ? c["Civilité"] : undefined,
    societe: typeof c.entreprise_nom === "string" ? c.entreprise_nom : undefined,
  };
}

/* ---------- La fiche d'un contact, pour remplir un mandant (retour #133) ---------- */

/** Ce qu'une fiche contact sait déjà dire d'un mandant. */
export type MandantDepuisContact = {
  civilite?: string;
  prenom?: string;
  nom?: string;
  email?: string;
  dateNaissance?: string;
  lieuNaissance?: string;
  adresse?: string;
  fonction?: string;
  societe?: Societe;
  /** Toutes celles que la fiche connaît (retour #200), la principale d'abord. */
  societes?: Societe[];
  /* Retour #287 — « pour les pièces justificatives d'une société ou d'un
     mandant (notamment la CNI), j'aimerais que cela soit également enregistré
     dans la fiche contact du client, de telle façon qu'on ne nous la redemande
     pas lorsqu'on remplit à nouveau. » Le dépôt les écrivait bien sur la fiche
     contact ; c'est la relecture qui manquait — le mandat suivant repartait
     d'un dossier vide et redemandait une carte d'identité déjà au coffre. */
  cni?: string;
  kbis?: string;
  /** Quand la pièce a été déposée — le Kbis a une péremption (#289). */
  cniLe?: string;
  kbisLe?: string;
};

/** Une adresse Bubble est `{address, lat, lng}` — on n'en garde que le libellé. */
function texteGeo(v: unknown): string | undefined {
  if (typeof v === "string") return v.trim() || undefined;
  if (v && typeof v === "object" && "address" in v) {
    const a = (v as { address?: unknown }).address;
    return typeof a === "string" && a.trim() ? a.trim() : undefined;
  }
  return undefined;
}

/**
 * Recopie l'état civil du contact dans le mandant.
 *
 * MAV : « comme c'est un contact la personne physique doit déjà être
 * pré-renseignée avec les infos du contact. » Tout est déjà dans la fiche —
 * civilité, naissance, adresse, société — le ressaisir c'est se garantir un
 * mandat qui diverge de la base au premier oubli.
 */
export async function mandantDepuisContact(id: string): Promise<MandantDepuisContact | null> {
  if (!SB_KEY || !id) return null;
  const p = new URLSearchParams({ select: "data", limit: "1" });
  p.append("data->>_id", `eq.${id}`);
  const res = await fetch(`${SB_URL}/rest/v1/bo_contact?${p}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return null;
  const rows = (await res.json()) as { data: Record<string, unknown> }[];
  const c = rows[0]?.data;
  if (!c) return null;

  const civ = typeof c["Civilité"] === "string" ? c["Civilité"] : "";
  const capital = typeof c.entreprise_capital === "number" ? c.entreprise_capital
    : typeof c.entreprise_capital === "string" ? parseFloat(c.entreprise_capital.replace(/[^\d.]/g, "")) : undefined;
  const S3 = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

  return {
    // La fiche dit « Monsieur » ; le mandat écrit « M. ».
    civilite: civ === "Monsieur" ? "M." : civ === "Madame" ? "Mme" : S3(civ),
    prenom: S3(c["prénom"]),
    nom: S3(c.nom),
    email: S3(c.email),
    dateNaissance: jourIso(c.date_naissance),
    lieuNaissance: texteGeo(c.lieu_naissance_geo),
    adresse: texteGeo(c.adresse_geo),
    fonction: S3(c.poste),
    societe: {
      nom: S3(c.entreprise_nom),
      siren: S3(c.entreprise_siren),
      rcs: S3(c.entreprise_rcs),
      capital: Number.isFinite(capital) ? capital : undefined,
      siege: texteGeo(c.entreprise_siege_geo),
    },
    /* Retour #200 — « si le vendeur en a plusieurs, quand on crée un mandat il
       nous propose de sélectionner une des sociétés créées ». Toutes celles que
       la fiche a collectionnées, la principale d'abord pour qu'un contact à une
       seule société se comporte exactement comme avant. */
    societes: societesDuContact(c),
    cni: S3(c.cni),
    kbis: S3(c.entreprise_kbis),
    cniLe: S3(c.cni_depose_le)?.slice(0, 10),
    kbisLe: S3(c.entreprise_kbis_depose_le)?.slice(0, 10),
  };
}

/**
 * Les sociétés d'un contact, sans doublon (retour #200).
 *
 * Deux sources : le tableau `societes`, qui grandit à chaque mandat, et les
 * vieux champs `entreprise_*` des fiches d'avant. On dédoublonne sur le SIREN,
 * à défaut sur le nom réduit à ses lettres et ses chiffres — « SCI DU PARC » et
 * « S.C.I. du Parc » sont la même société.
 */
function societesDuContact(c: Record<string, unknown>): Societe[] {
  const S3 = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const cap = typeof c.entreprise_capital === "number" ? c.entreprise_capital
    : typeof c.entreprise_capital === "string" ? parseFloat(c.entreprise_capital.replace(/[^\d.]/g, "")) : undefined;

  const principale: Societe | undefined = S3(c.entreprise_nom)
    ? {
        nom: S3(c.entreprise_nom),
        siren: S3(c.entreprise_siren),
        rcs: S3(c.entreprise_rcs),
        capital: Number.isFinite(cap) ? cap : undefined,
        siege: texteGeo(c.entreprise_siege_geo),
      }
    : undefined;

  const cle = (s: Societe) =>
    (s.siren ?? "").replace(/\D/g, "") || (s.nom ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const liste = Array.isArray(c.societes) ? (c.societes as Societe[]) : [];
  const out: Societe[] = [];
  const vues = new Set<string>();
  for (const s of [principale, ...liste]) {
    if (!s?.nom) continue;
    const k = cle(s);
    if (!k || vues.has(k)) continue;
    vues.add(k);
    /* La principale (vieux champs `entreprise_*`) se complète de ce que son
       entrée de liste sait en plus : holding, Kbis. Et le Kbis « du contact »
       (`entreprise_kbis`) reste celui de la principale quand l'entrée n'en a
       pas — c'est là qu'il était déposé avant le 21/09. */
    const detail = liste.find((x) => x?.nom && cle(x) === k);
    out.push({
      ...s,
      representante: s.representante ?? detail?.representante,
      kbis: s.kbis ?? detail?.kbis ?? (s === principale ? S3(c.entreprise_kbis) : undefined),
      kbisLe: s.kbisLe ?? detail?.kbisLe ?? (s === principale ? S3(c.entreprise_kbis_depose_le)?.slice(0, 10) : undefined),
    });
  }
  return out;
}

/** Une société déjà connue du BO, et sur la fiche de qui. */
export type SocieteConnue = { societe: Societe; contactId: string; contactNom: string };

/**
 * Les sociétés déjà enregistrées dans le BO, toutes fiches confondues (retour
 * du 21/09 : « qu'on puisse sélectionner une société de la fiche contact si
 * jamais on l'a déjà créée pour un autre immeuble »).
 *
 * Elles vivent sur les fiches contact — c'est là que chaque mandat les dépose.
 * On cherche donc dans les fiches, sur la raison sociale principale et sur la
 * liste, et on rend chaque société avec la personne qui la porte : au mandat,
 * choisir la société rattache aussi son représentant.
 */
export async function societesDuBO(q: string): Promise<SocieteConnue[]> {
  const t = (q ?? "").trim();
  if (!SB_KEY || t.length < 2) return [];
  const motif = `*${t.replace(/[%,()*]/g, " ").trim()}*`;
  const p = new URLSearchParams({ select: "id,data", limit: "30" });
  p.set("or", `(data->>entreprise_nom.ilike.${motif},data->>societes.ilike.${motif})`);
  const res = await fetch(`${SB_URL}/rest/v1/bo_contact?${p}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return [];
  const rows = (await res.json().catch(() => [])) as { id: string; data: Record<string, unknown> }[];
  const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const cible = norm(t);
  const out: SocieteConnue[] = [];
  const vues = new Set<string>();
  for (const r of rows) {
    const c = r.data;
    const nom = `${String(c["prénom"] ?? "")} ${String(c.nom ?? "")}`.trim() || String(c.email ?? "");
    for (const s of societesDuContact(c)) {
      const k = (s.siren ?? "").replace(/\D/g, "") || norm(s.nom ?? "");
      if (!k || vues.has(k)) continue;
      // Le filtre PostgREST a rendu la fiche ; c'est la société qu'on retient.
      if (!norm(s.nom ?? "").includes(cible) && !(s.siren ?? "").replace(/\D/g, "").includes(t.replace(/\D/g, "") || "\u0000")) continue;
      vues.add(k);
      out.push({ societe: s, contactId: r.id, contactNom: nom });
    }
  }
  return out.slice(0, 12);
}

/* ---------- Recherche d'entreprise en open data (retour #135) ---------- */

export type EntrepriseTrouvee = {
  nom: string;
  siren: string;
  siege?: string;
  /** Forme juridique en clair (« SCI », « SAS »…), utile à l'œil. */
  forme?: string;
  ville?: string;
  /** Ville du greffe, déduite du siège (retour #208) — voir lib/bo/greffes.ts. */
  rcs?: string;
};

/**
 * Cherche une société dans l'annuaire des entreprises (API publique de la
 * DINUM, sans clé, alimentée par l'INSEE et l'INPI).
 *
 * Ce qu'elle donne : raison sociale, SIREN, forme juridique, siège. Ce qu'elle
 * ne donne pas : le capital, qui vient du registre du commerce et demande un
 * compte INPI — il reste à saisir. Le greffe du RCS, lui, se déduit du
 * département du siège (retour #208).
 */
export async function chercherEntreprise(q: string): Promise<EntrepriseTrouvee[]> {
  const t = (q ?? "").trim();
  if (t.length < 3) return [];
  const url = `https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(t)}&per_page=8&page=1`;
  const res = await fetch(url, { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return [];
  const d = (await res.json().catch(() => null)) as {
    results?: {
      nom_complet?: string; nom_raison_sociale?: string; siren?: string;
      nature_juridique?: string;
      siege?: {
        adresse?: string; libelle_commune?: string; code_postal?: string;
        departement?: string;
      };
    }[];
  } | null;
  return (d?.results ?? [])
    .filter((r) => r.siren)
    .map((r) => ({
      nom: (r.nom_raison_sociale || r.nom_complet || "").toUpperCase(),
      siren: String(r.siren),
      /* `adresse` porte déjà le code postal et la commune : les recoller les
         écrirait deux fois. */
      siege: r.siege?.adresse
        || [r.siege?.code_postal, r.siege?.libelle_commune].filter(Boolean).join(" ")
        || undefined,
      ville: r.siege?.libelle_commune ?? undefined,
      forme: FORMES[String(r.nature_juridique ?? "")] ?? undefined,
      rcs: greffeDe(r.siege?.departement, r.siege?.libelle_commune),
    }))
    .filter((r) => r.nom);
}

/**
 * Le capital social d'une société, au registre national (retour #208).
 *
 * Appelée au moment où l'agent RETIENT une société, pas à chaque frappe : le
 * registre se consulte une fois, pour la bonne. Rend `undefined` tant que les
 * identifiants INPI ne sont pas configurés — le champ reste alors à saisir,
 * comme avant, sans que rien ne casse.
 */
export async function capitalDuSiren(siren: string): Promise<number | undefined> {
  const { capitalSocial } = await import("@/lib/bo/inpi");
  return capitalSocial(siren).catch(() => undefined);
}

/** Les formes juridiques croisées sur des immeubles de rapport. */
const FORMES: Record<string, string> = {
  "5710": "SAS", "5720": "SASU", "5499": "SA", "5599": "SA",
  "5426": "SARL", "5498": "SARL", "5485": "SARL",
  "6540": "SCI", "6521": "SCPI", "6532": "SC de moyens", "6533": "GAEC",
  "6534": "Groupement forestier", "6537": "Société civile",
  "6540 ": "SCI", "1000": "Personne physique",
};

/* ===================== Matching, commercialisation, propositions ===================== */

export type MatchInput = {
  immeubleId: string;
  agentId?: string;
  /** D'où viennent les critères : estimation, prix saisi, ou dossier. */
  source: "from_est" | "from_imm" | "from_doss";
  dossierId?: string;
  estimationId?: string;
  prix?: number;
  surface?: number;
  occupation?: number;
  renta?: number;
  travaux?: number;
  ville?: string;
  departement?: string;
  cibles?: string[];
  destinations?: string[];
  notes: string[];
  exclureDejaVus: boolean;
  exclureAgents: boolean;
  mandatObligatoire: boolean;
  /** Résultat : recherches retenues, contacts, e-mails, téléphones. */
  rechercheIds: string[];
  contactIds: string[];
  emails: string[];
  telephones: string[];
};

/** Enregistre un matching dans l'historique de l'immeuble. */
export async function saveMatch(input: MatchInput) {
  const id = newId();
  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_match",
    p_id: id,
    p_doc: {
      in_IMMEUBLE: input.immeubleId,
      Source_mode: input.source,
      in_DOSSIER: input.dossierId ?? null,
      in_ESTIMATION: input.estimationId ?? null,
      in_prix: input.prix ?? null,
      in_surface: input.surface ?? null,
      in_occup: input.occupation ?? null,
      in_renta: input.renta ?? null,
      in_travaux: input.travaux ?? null,
      in_ville: input.ville ?? null,
      in_dpt: input.departement ?? null,
      in_Cibles: input.cibles ?? [],
      in_Destinations: input.destinations ?? [],
      in_Notes: input.notes,
      in_proposed: input.exclureDejaVus,
      in_agents: input.exclureAgents,
      in_man_only: input.mandatObligatoire,
      RECHs_matched: input.rechercheIds,
      RECHERCHEs_FINAL: input.rechercheIds,
      CONTACTs: input.contactIds,
      mails: input.emails,
      tels: input.telephones,
      mails_count: input.emails.length,
      tels_count: input.telephones.length,
      contacts_count: input.contactIds.length,
      recherches_count: input.rechercheIds.length,
      rechs_matched_nb: input.rechercheIds.length,
      locked: false,
      date_start: now,
      date_end: now,
      "Created By": input.agentId ?? null,
      "Created Date": now,
      "Modified Date": now,
    },
  });
  revalidatePath(`/bien/${input.immeubleId}`);
  return id;
}

/** Fige la sélection d'un matching (acquéreurs ajoutés / retirés à la main). */
export async function setMatchSelection(immeubleId: string, matchId: string, rechercheIds: string[]) {
  await rpc("bo_patch_doc", {
    p_table: "bo_match",
    p_id: matchId,
    p_patch: {
      RECHERCHEs_FINAL: rechercheIds,
      recherches_count: rechercheIds.length,
      "Modified Date": new Date().toISOString(),
    },
  });
  revalidatePath(`/bien/${immeubleId}`);
}

export type CommercialisationInput = {
  immeubleId: string;
  agentId?: string;
  matchId: string;
  dossierId?: string;
  mandatId?: string;
  lienPartage?: string;
  objet: string;
  message: string;
  smsTexte?: string;
  /** Acquéreurs ciblés : une proposition sera créée pour chacun.
   *  `note` est le grade du contact (A/B/C/D) : c'est lui qui décide de la
   *  colonne où l'immeuble atterrit sur le dashboard — voir `colonneApres`. */
  cibles: { rechercheId: string; contactId?: string; email?: string; telephone?: string; note?: string }[];
};

/** Crée la commercialisation et une proposition par acquéreur ciblé.
 *  Rien n'est envoyé : le BO prépare, l'agent envoie (doctrine §7.1). */
export async function createCommercialisation(input: CommercialisationInput) {
  if (input.cibles.length === 0) throw new Error("Aucun acquéreur ciblé");
  const now = new Date().toISOString();
  const commId = newId();

  /* Retour #438 — « deux fois Romain VOCI, cela ne devrait pas être possible
     d'avoir des doublons ». Une personne qui a plusieurs recherches était
     ciblée une fois par recherche : deux propositions, deux e-mails. Une
     proposition PAR PERSONNE, qui porte toutes ses recherches matchées. */
  const parPersonne = new Map<string, CommercialisationInput["cibles"][number] & { rechercheIds: string[] }>();
  for (const c of input.cibles) {
    const cle = c.contactId ?? `recherche:${c.rechercheId}`;
    const deja = parPersonne.get(cle);
    if (deja) {
      if (!deja.rechercheIds.includes(c.rechercheId)) deja.rechercheIds.push(c.rechercheId);
      deja.email = deja.email ?? c.email;
      deja.telephone = deja.telephone ?? c.telephone;
      deja.note = deja.note ?? c.note;
    } else {
      parPersonne.set(cle, { ...c, rechercheIds: [c.rechercheId] });
    }
  }
  const cibles = [...parPersonne.values()];

  const propositions = cibles.map((c) => ({
    id: newId(),
    doc: {
      IMMEUBLE: input.immeubleId,
      COMMERCIALISATION: commId,
      DOSSIER: input.dossierId ?? null,
      ACHETEUR: c.contactId ?? null,
      RECHERCHEs: c.rechercheIds,
      AGENTs: input.agentId ? [input.agentId] : [],
      Statut: "Envoyée",
      Source_proposition: "Commercialisation",
      date_envoi: now,
      date_modif: now,
      mail_adresse: c.email ?? null,
      mail_subject: input.objet,
      mail_text: input.message,
      portable: c.telephone ?? null,
      stop_relances_yn: false,
      "Created By": input.agentId ?? null,
      "Created Date": now,
      "Modified Date": now,
    },
  }));

  await rpc("bo_insert_doc", {
    p_table: "bo_commercialisation",
    p_id: commId,
    p_doc: {
      IMMEUBLE: input.immeubleId,
      MATCH: input.matchId,
      DOSSIER: input.dossierId ?? null,
      MANDAT: input.mandatId ?? null,
      AGENT: input.agentId ?? null,
      wetransfer_link: input.lienPartage ?? null,
      prop_mail_objet: input.objet,
      prop_mail_text: input.message,
      prop_sms_text: input.smsTexte ?? null,
      prop_date: now,
      prop_sent: false,
      prop_sms_sent: false,
      ok_acheteurs: true,
      diffusion_offmarket: true,
      PROPOSITIONs: propositions.map((p) => p.id),
      /* Les grades des cibles : ils décident de la colonne (A/B ou tous)
         quand les e-mails partent — pas avant. */
      notes_cibles: input.cibles.map((c) => c.note ?? null),
      "Created By": input.agentId ?? null,
      "Created Date": now,
      "Modified Date": now,
    },
  });

  // Insertions en série : le RPC prend un document à la fois.
  for (const p of propositions) {
    await rpc("bo_insert_doc", { p_table: "bo_proposition", p_id: p.id, p_doc: p.doc });
  }

  // Chaque recherche mémorise l'immeuble proposé : il sortira des prochains
  // matchings tant que « déjà vus exclus » est actif.
  for (const c of input.cibles) {
    await rpc("bo_append_ref", {
      p_table: "bo_recherche",
      p_id: c.rechercheId,
      p_key: "IMMEUBLEs_proposed",
      p_value: input.immeubleId,
    }).catch(() => undefined);
  }

  /* L'immeuble ne change PLUS de colonne ici (MAV, 03/11) : « je ne veux pas
     que l'immeuble passe en commercialisé A et B tant que je ne leur ai pas
     envoyé les e-mails, sinon ça peut me donner l'impression que j'ai fait le
     travail alors que non ». Le passage se fait au premier e-mail parti
     (`statutApresEnvoi`) ; les grades des cibles sont gardés pour ce moment. */
  revalidatePath("/", "layout");
  revalidatePath(`/bien/${input.immeubleId}`);
  revalidatePath("/propositions");
  return { commercialisationId: commId, propositions: propositions.length, statut: undefined as string | undefined };
}

/**
 * Envoie les e-mails d'une commercialisation, en un bouton (retour #360).
 *
 * MAV : « tout doit pouvoir s'envoyer d'ici d'un seul bouton », et
 * « ce serait bien qu'on puisse aussi programmer l'heure d'envoi et le jour ».
 *
 * Doctrine §7.1 tenue : l'agent valide le contenu, la liste ET l'heure dans le
 * même geste. La machine attend, elle ne décide de rien.
 *
 * Trois garde-fous appliqués ICI, côté serveur, et pas seulement à l'écran —
 * un contrôle qui ne vit que dans le navigateur n'est pas un contrôle :
 *   • le plafond du jour (§7.1) avant d'ouvrir la moindre connexion ;
 *   • le poids des pièces jointes, 3 Mo au total ;
 *   • la route de masse, refusée si elle n'est pas configurée — une salve ne
 *     part jamais d'une boîte personnelle.
 */
/** Adresses servies par appel : quelques secondes, loin des 60 s de Vercel. */
/* Vingt-quatre par appel, quatre à la fois (05/10) — la file (relances-file.ts)
   demande des paquets de cette taille, les deux doivent rester égaux. */
const LOT_MAILS = 24;

/** Où en est l'envoi des e-mails d'une commercialisation (reprise, compteur). */
export async function etatMailsCommercialisation(commId: string) {
  const doc = await bqOne("bo_commercialisation", commId).catch(() => null);
  const faits = Array.isArray(doc?.mails_faits) ? (doc!.mails_faits as unknown[]).map(String) : [];
  return {
    faits,
    total: typeof doc?.mails_total === "number" ? (doc!.mails_total as number) : undefined,
    echecs: Array.isArray(doc?.mails_echecs) ? (doc!.mails_echecs as { email: string; raison: string }[]) : [],
    termine: doc?.prop_sent === true,
    smsEnvoyes: doc?.prop_sms_sent === true,
    /* Combien de RCS sont partis (#617). */
    smsNombre: typeof doc?.sms_envoyes === "number" ? (doc!.sms_envoyes as number) : undefined,
    /* L'envoi RCS programmé, s'il y en a un : l'écran le montre (et
       l'annule) au lieu de proposer un second envoi. */
    rcsProgramme: (() => {
      const p = doc?.rcs_programme as { etat?: string; quand?: string; numeros?: unknown[]; erreur?: string } | null | undefined;
      return p?.etat && p.quand
        ? { etat: p.etat, quand: p.quand, numeros: Array.isArray(p.numeros) ? p.numeros.length : 0, erreur: p.erreur }
        : null;
    })(),
  };
}

export async function envoyerMailsCommercialisation(input: {
  immeubleId: string;
  commId: string;
  objet: string;
  message: string;
  destinataires: string[];
  /** Chemins dans le coffre (`bo-files`), ou l'adresse d'un fichier déjà en
   *  ligne (le PDF d'un dossier venu de Bubble). */
  pieces?: { nom: string; path?: string; url?: string }[];
  /** Envoi différé (ISO). SendGrid retient le message jusqu'à l'heure dite. */
  quand?: string;
  /** L'agent qui signe. Son e-mail est résolu ICI : la fiche ne le descend pas
   *  au navigateur, et c'est très bien ainsi — le `Reply-To` d'une salve n'a
   *  rien à faire dans du code côté client. */
  agentId?: string;
  /** Le nombre total d'adresses de la salve, pour le compteur (#431). */
  total?: number;
}) {
  try {
    if (!input.objet.trim()) return { ok: false as const, message: "L'objet est vide." };
    if (!input.message.trim()) return { ok: false as const, message: "Le message est vide." };

    const { masseConfiguree, envoyerEnMasse } = await import("./mail");
    if (!masseConfiguree()) {
      return {
        ok: false as const,
        message:
          "Route d'envoi en masse non configurée (MASSE_SMTP_HOST / MASSE_SMTP_USER / "
          + "MASSE_SMTP_PASS, puis MASSE_DOMAINE ou MASSE_FROM). Une salve ne doit pas partir "
          + "d'une boîte personnelle.",
      };
    }

    const { controlerEnvoi, peserPiecesJointes, PLAFOND_PJ_OCTETS } = await import("./controle-envoi");
    const controle = controlerEnvoi(input.destinataires.map((e, i) => ({
      rechercheId: `d${i}`, nom: e, email: e,
    })));
    if (controle.adresses.length === 0) {
      return { ok: false as const, message: "Aucune adresse valide à servir." };
    }

    /* Le plafond du jour d'abord : il ne sert à rien de refuser au 4 001ᵉ
       message d'une salve déjà à moitié partie. */
    /* `PLAFOND_JOUR` ne s'exporte PAS : `mails-actions` est un module
       « use server », et y exporter autre chose qu'une fonction asynchrone
       casse le build. Le quota le rend déjà. */
    const { quotaDuJour } = await import("./mails-actions");
    const q = await quotaDuJour();
    if (q.envoyes + controle.adresses.length > q.plafond) {
      return {
        ok: false as const,
        message:
          `Plafond du jour : ${q.envoyes} message${q.envoyes > 1 ? "s" : ""} déjà parti${q.envoyes > 1 ? "s" : ""} `
          + `sur ${q.plafond}, il en reste ${q.reste} et cette salve en demande `
          + `${controle.adresses.length}. Étalez sur deux jours.`,
      };
    }

    /* Les pièces jointes, tirées du coffre une seule fois pour toute la salve :
       les retélécharger par destinataire multiplierait le trafic par deux cents
       pour un contenu identique. */
    /* MAV (25/09, premier envoi) : « dans les e-mails envoyés il n'y avait
       pas la PJ ». Le dossier choisi n'était jamais joint — seule la seconde
       pièce l'était. Il l'est maintenant, qu'il vive dans notre coffre
       (`path`) ou chez Bubble (`url`). `lirePiece` garde le fichier en
       mémoire d'un paquet à l'autre (05/10). */
    const { lirePiece } = await import("./piece-dossier");
    const pieces: { nom: string; contenu: Buffer; type?: string }[] = [];
    for (const p of input.pieces ?? []) {
      if (!SB_KEY) break;
      const r = await lirePiece(p);
      if (!r.ok) return { ok: false as const, message: r.message };
      pieces.push(r.piece);
    }
    /* MAV (03/11) : « le PDF je veux vraiment qu'il se mette en PJ, qu'il n'y
       ait pas de doute ». Sans pièce lisible, rien ne part : l'écran le dit
       déjà, le serveur le garantit. */
    if (pieces.length === 0) {
      return { ok: false as const, message: "Le PDF du dossier n'est pas joint : aucun e-mail n'est parti. Choisissez un dossier qui a son PDF." };
    }
    const pesee = peserPiecesJointes(pieces.map((p) => p.contenu.length));
    if (pesee.depasse) {
      return {
        ok: false as const,
        message:
          `${pesee.mo.toFixed(1)} Mo de pièces jointes pour un plafond de `
          + `${(PLAFOND_PJ_OCTETS / 1_048_576).toFixed(0)} Mo. Retirez une pièce ou passez par le lien de partage.`,
      };
    }

    const quand = input.quand ? new Date(input.quand) : undefined;
    if (quand && Number.isNaN(quand.getTime())) {
      return { ok: false as const, message: "La date d'envoi n'est pas lisible." };
    }
    const differe = quand && quand.getTime() > Date.now();
    /* SendGrid refuse un `send_at` au-delà de 72 heures. Le dire ici plutôt
       que de laisser le relais rejeter la salve message par message. */
    if (differe && quand!.getTime() - Date.now() > 72 * 3600 * 1000) {
      return {
        ok: false as const,
        message: "SendGrid ne retient un message que 72 heures : choisissez une date plus proche.",
      };
    }
    const differeA = differe ? Math.floor(quand!.getTime() / 1000) : undefined;

    /* Le Reply-To, c'est l'agent : la réponse doit lui revenir à LUI, quel que
       soit l'expéditeur affiché (§7.1). Sans agent identifié, on laisse le
       relais poser son expéditeur de service plutôt que d'inventer une
       adresse. */
    let agent: { nom?: string; email?: string } = {};
    if (input.agentId) {
      const { getAgentFiche } = await import("@/lib/bubble/server");
      const a = await getAgentFiche(input.agentId).catch(() => null);
      if (a) {
        agent = {
          nom: [a["prénom"], a.nom].filter(Boolean).join(" ").trim() || undefined,
          email: typeof a.email === "string" && a.email.includes("@") ? a.email : undefined,
        };
      }
    }
    /* Retour #431 — « la commercialisation a buggé quand j'ai essayé d'envoyer
       les e-mails ». Vercel a coupé la fonction après 60 secondes : cent
       cinquante-neuf messages à la suite, avec la poignée de main SMTP de
       chacun, tiennent dans deux minutes, pas dans une. L'écran envoie donc
       PAR LOTS (`LOT_MAILS` adresses par appel, quelques secondes) et rappelle
       cette fonction jusqu'au bout ; ce qui est parti s'inscrit ici même, sur
       la commercialisation, pour que le compteur soit vrai et qu'un envoi
       interrompu reprenne là où il s'est arrêté. */
    const adresses = controle.adresses.slice(0, LOT_MAILS);
    let envoyes = 0;
    const faitsIci: string[] = [];
    const echecs: { email: string; raison: string }[] = [];
    /* Quatre à la fois, sur les quatre connexions du relais (MAV, 05/10) :
       la cadence reste tenue à quatre messages par seconde par le transport
       lui-même, ce n'est pas une rafale de connexions. */
    const { parGroupes } = await import("./piece-dossier");
    await parGroupes(adresses, 4, async (to) => {
      try {
        await envoyerEnMasse({
          to, subject: input.objet, text: input.message,
          replyTo: agent.email, agent, pieces, differeA,
        });
        envoyes += 1;
        faitsIci.push(to);
      } catch (e) {
        echecs.push({ email: to, raison: e instanceof Error ? e.message : String(e) });
      }
    });

    /* L'avancement, sur la commercialisation elle-même : la liste des adresses
       servies (la reprise l'utilise), le compte, le total attendu. */
    let fait = faitsIci.length;
    let total = input.total ?? adresses.length;
    if (faitsIci.length > 0 || echecs.length > 0) {
      const doc = await bqOne("bo_commercialisation", input.commId).catch(() => null);
      const deja = Array.isArray(doc?.mails_faits) ? (doc!.mails_faits as unknown[]).map(String) : [];
      const faits = [...new Set([...deja, ...faitsIci])];
      const rates = Array.isArray(doc?.mails_echecs) ? (doc!.mails_echecs as { email: string; raison: string }[]) : [];
      fait = faits.length;
      total = input.total ?? Math.max(fait, typeof doc?.mails_total === "number" ? (doc!.mails_total as number) : 0);
      await rpc("bo_patch_doc", {
        p_table: "bo_commercialisation",
        p_id: input.commId,
        p_patch: {
          prop_sent: fait >= total,
          mails_envoyes: fait,
          mails_total: total,
          mails_faits: faits,
          mails_echecs: [...rates.filter((r) => !faitsIci.includes(r.email)), ...echecs].slice(-200),
          mails_programmes_pour: differe ? quand!.toISOString() : null,
          mails_date: new Date().toISOString(),
          "Modified Date": new Date().toISOString(),
        },
      }).catch(() => undefined);
    }

    /* Le premier e-mail parti fait passer le bien en commercialisation sur
       le dashboard (MAV, 03/11) — jamais la seule création des propositions. */
    if (envoyes > 0) await statutApresEnvoi(input.immeubleId, input.commId).catch(() => undefined);
    if (fait >= total) revalidatePath(`/bien/${input.immeubleId}`);
    return {
      ok: envoyes > 0 || adresses.length === 0,
      envoyes,
      fait,
      total,
      echecs,
      programmePour: differe ? quand!.toISOString() : undefined,
      pieces: pieces.length,
      message: envoyes === 0 ? "Aucun message n'est parti." : undefined,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[mails commercialisation]", message);
    return { ok: false as const, message };
  }
}

/**
 * Déclare nos adresses de réception chez MailingVox (réponses, STOP, accusés).
 *
 * L'adresse publique du BO vient des en-têtes de la requête plutôt que d'une
 * variable : c'est celle par laquelle on est réellement joignable, et elle est
 * juste sur la preview comme en production sans rien à régler.
 */
export async function brancherRetoursSms() {
  const { headers } = await import("next/headers");
  const h = await headers();
  const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  if (!hote || hote.startsWith("localhost")) {
    return {
      ok: false as const,
      message:
        "MailingVox doit pouvoir nous appeler : lancez-le depuis la preview ou la production, "
        + "pas depuis un poste local.",
    };
  }
  const proto = h.get("x-forwarded-proto") ?? "https";
  const { poserWebhooks } = await import("./sms");
  return poserWebhooks(`${proto}://${hote}`);
}

/** Les réponses SMS et les STOP reçus, pour l'écran. */
export async function retoursSms(limite = 100) {
  const { smsEntrants } = await import("./sms");
  return smsEntrants({ limite });
}

/** L'état du pont MailingVox, pour que l'écran sache s'il peut envoyer. */
/**
 * Relit chez MailingVox les réponses et les STOP des trente derniers jours et
 * range ce qui manque (Réglages › Envois). Ce que le webhook n'a pas reçu —
 * déclaré après coup, serrure posée après coup — arrive par ici.
 */
export async function relireRetoursSms() {
  const { relireRetours } = await import("./sms-retours");
  const r = await relireRetours(30);
  revalidatePath("/", "layout");
  return r;
}

export async function etatEnvoiSms() {
  const { etatSms, PLAFOND_SMS, NUMERO_STOP } = await import("./sms");
  return { ...etatSms(), plafond: PLAFOND_SMS, numeroStop: NUMERO_STOP };
}

/**
 * Un SMS d'ESSAI, sur un seul numéro — le sien (demande MAV, 25/09, avant le
 * premier envoi de Sens : « je veux qu'il soit concluant »).
 *
 * Même texte, même route, même mention STOP que la campagne : ce qu'on reçoit
 * est exactement ce que recevront les acquéreurs. Mais rien n'est marqué sur
 * la commercialisation, et la campagne porte un nom qui le dit — un essai
 * n'est pas un envoi.
 */
export async function envoyerSmsEssai(input: { texte: string; numero: string }) {
  const { envoyerSms } = await import("./sms");
  const { telE164 } = await import("./matching");
  const numero = telE164(input.numero);
  if (!numero) return { ok: false as const, message: `Numéro d'essai illisible : « ${input.numero} ».` };
  if (!input.texte.trim()) return { ok: false as const, message: "Le message est vide." };
  try {
    const r = await envoyerSms([numero], input.texte, { nom: "Essai BO" });
    if (r.simulation) {
      return { ok: false as const, message: "Mode simulation : MAILINGVOX_KEY n'est pas renseignée, rien n'est parti." };
    }
    return { ok: true as const, segments: r.segments, campagne: r.campagne };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/** L'identifiant d'immeuble dans un lien de fiche ou tel quel. */
const idImmeuble = (s: string) => /(\d{10,}x\d{5,})/.exec(s)?.[1] ?? null;

/**
 * La carte RCS d'un bien, telle qu'elle partira (Réglages › Envois, essai).
 * Réservée au compte de MAV, comme l'envoi.
 */
export async function apercuRcs(bien: string) {
  const { peutReviser } = await import("@/lib/auth/comptes");
  if (!(await peutReviser())) return { ok: false as const, message: "L'essai RCS est réservé à Marc-Antoine." };
  const id = idImmeuble(bien);
  if (!id) return { ok: false as const, message: "Collez le lien de la fiche du bien (ou son identifiant)." };
  const { preparerCarte } = await import("./rcs");
  const c = await preparerCarte(id);
  if (!c) return { ok: false as const, message: "Bien introuvable." };
  return { ok: true as const, carte: { ...c, photo: c.photo ? photoUrlRcs(c.photo) : undefined } };
}

/* ---------- RCS de la commercialisation (MAV, 03/11) ----------
   « Dans la commercialisation c'est des SMS et pas des RCS. Tu peux modifier
   pour qu'on puisse envoyer les RCS comme on a dit hier, et que ça m'affiche
   la façon dont ça va les afficher au client. » La carte est celle de l'essai
   (lib/bo/rcs.ts), signée par l'agent du bien, avec les chiffres du dossier
   qui part et le lien transfer.it saisi à l'écran. Un téléphone sans RCS
   reçoit le SMS de repli. Rien ne part sans le clic de l'agent (§7.1). */

async function signataireDuBien(immeubleId: string): Promise<{ nom: string; tel?: string } | undefined> {
  const im = await bqOne("bo_immeuble", immeubleId).catch(() => null);
  const { getAgents } = await import("@/lib/bubble/server");
  const a = (await getAgents().catch(() => [])).find((x) => x.id === String(im?.AGENT ?? ""));
  return a?.name ? { nom: a.name, tel: a.tel } : undefined;
}

/** La carte telle que l'acquéreur la verra — rien n'est envoyé. */
export async function apercuRcsCommercialisation(input: { immeubleId: string; dossierId?: string; lien?: string; titre?: string; intro?: string; repli?: string }) {
  const { preparerCarte } = await import("./rcs");
  const c = await preparerCarte(input.immeubleId, await signataireDuBien(input.immeubleId), {
    dossierId: input.dossierId, lien: input.lien, titre: input.titre, intro: input.intro, repli: input.repli,
  });
  if (!c) return { ok: false as const, message: "Bien introuvable." };
  return { ok: true as const, carte: { ...c, photo: c.photo ? photoUrlRcs(c.photo) : undefined } };
}

/** La carte à un seul numéro, pour la voir sur son propre téléphone. Rien n'est marqué. */
export async function envoyerRcsEssaiCommercialisation(input: { immeubleId: string; dossierId?: string; lien?: string; titre?: string; intro?: string; repli?: string; numero: string }) {
  const { telE164 } = await import("./matching");
  const numero = telE164(input.numero);
  if (!numero) return { ok: false as const, message: `Numéro illisible : « ${input.numero} ».` };
  try {
    const { preparerCarte, envoyerCarteRcs } = await import("./rcs");
    const c = await preparerCarte(input.immeubleId, await signataireDuBien(input.immeubleId), {
      dossierId: input.dossierId, lien: input.lien, titre: input.titre, intro: input.intro, repli: input.repli,
    });
    if (!c) return { ok: false as const, message: "Bien introuvable." };
    const r = await envoyerCarteRcs(c, [numero], { campagne: `Essai RCS ${input.immeubleId}` });
    return { ok: true as const, campagne: r.campagne, agent: r.agent };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Les RCS de la commercialisation, à tous les numéros ciblés, en une campagne. */
export async function envoyerRcsCommercialisation(input: {
  immeubleId: string; commId: string; dossierId?: string; lien?: string; titre?: string; intro?: string; repli?: string; numeros: string[];
}) {
  if (input.numeros.length === 0) return { ok: false as const, message: "Aucun numéro exploitable." };
  try {
    const comm = await bqOne("bo_commercialisation", input.commId).catch(() => null);
    const prog = comm?.rcs_programme as { etat?: string } | null | undefined;
    if (prog?.etat === "attente" || prog?.etat === "envoi") {
      return { ok: false as const, message: "Un envoi est programmé : annulez la programmation avant d'envoyer tout de suite." };
    }
    const { envoyerRcsDeCommercialisation } = await import("./rcs-programmes");
    const r = await envoyerRcsDeCommercialisation(input);
    return { ok: true as const, ...r };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/** MAV (09/11) : les RCS programmés comme les e-mails — à l'heure dite, le
 *  cron de chaque minute les envoie (lib/bo/rcs-programmes.ts). */
export async function programmerRcsCommercialisation(input: {
  immeubleId: string; commId: string; dossierId?: string; lien?: string; titre?: string; intro?: string; repli?: string; numeros: string[]; quand: string;
}) {
  try {
    const { programmerRcs } = await import("./rcs-programmes");
    const p = await programmerRcs(input);
    return { ok: true as const, quand: p.quand, numeros: p.numeros.length };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

export async function annulerRcsProgrammeCommercialisation(commId: string) {
  try {
    const { annulerRcs } = await import("./rcs-programmes");
    await annulerRcs(commId);
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/* La photo vue dans l'aperçu passe par le relais du BO, comme partout. */
function photoUrlRcs(ref: string) {
  if (ref.startsWith("storage:")) return `/api/photo?s=${encodeURIComponent(ref.slice(8))}`;
  return `/api/photo?u=${encodeURIComponent(ref.startsWith("//") ? `https:${ref}` : ref)}`;
}

/**
 * Un RCS d'ESSAI (MAV, 02/11 : « tu l'envoies à moi-même, on va voir si ça
 * marche »). Un seul numéro, un clic de MAV — la doctrine §7.1 tient. Si une
 * proposition « Envoyée » de ce bien attend un contact qui porte ce numéro,
 * elle garde l'identifiant de campagne : un toucher sur « Intéressé » ou
 * « Pas intéressé » s'y inscrira, comme une réponse SMS.
 */
export async function envoyerRcsEssai(input: { bien: string; numero: string }) {
  const { peutReviser } = await import("@/lib/auth/comptes");
  if (!(await peutReviser())) return { ok: false as const, message: "L'essai RCS est réservé à Marc-Antoine." };
  const id = idImmeuble(input.bien);
  if (!id) return { ok: false as const, message: "Collez le lien de la fiche du bien (ou son identifiant)." };
  const { telE164 } = await import("./matching");
  const numero = telE164(input.numero);
  if (!numero) return { ok: false as const, message: `Numéro illisible : « ${input.numero} ».` };
  try {
    const { preparerCarte, envoyerCarteRcs } = await import("./rcs");
    const c = await preparerCarte(id);
    if (!c) return { ok: false as const, message: "Bien introuvable." };
    const r = await envoyerCarteRcs(c, [numero], { campagne: `Essai RCS ${id}` });

    /* La proposition qui attend ce numéro sur ce bien. */
    let proposition: string | null = null;
    if (r.campagne && SB_KEY) {
      const fin = numero.replace(/\D/g, "").slice(-9);
      const H = { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` };
      const contacts = (await (await fetch(
        `${SB_URL}/rest/v1/bo_contact?select=id&data->>portable=like.*${fin}&limit=20`, { headers: H, cache: "no-store" },
      )).json().catch(() => [])) as { id: string }[];
      if (contacts.length) {
        const liste = contacts.map((x) => `"${x.id}"`).join(",");
        const props = (await (await fetch(
          `${SB_URL}/rest/v1/bo_proposition?select=id&data->>IMMEUBLE=eq.${encodeURIComponent(id)}&data->>ACHETEUR=in.(${liste})&data->>Statut=eq.${encodeURIComponent("Envoyée")}&order=bubble_created.desc.nullslast&limit=1`,
          { headers: H, cache: "no-store" },
        )).json().catch(() => [])) as { id: string }[];
        proposition = props[0]?.id ?? null;
      }
      if (proposition) {
        const now = new Date().toISOString();
        await rpc("bo_patch_doc", {
          p_table: "bo_proposition", p_id: proposition,
          p_patch: { sms_campagne: r.campagne, rcs_envoye_le: now, "Modified Date": now },
        }).catch(() => undefined);
      }
    }
    return { ok: true as const, campagne: r.campagne, agent: r.agent, proposition };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * L'adresse du webhook RCS, à coller une fois dans le compte MailingVox — leur
 * API ne sait pas la poser. Elle porte le secret : seul MAV la voit.
 */
export async function adresseWebhookRcs() {
  const { peutReviser } = await import("@/lib/auth/comptes");
  if (!(await peutReviser())) return { ok: false as const, message: "Réservé à Marc-Antoine." };
  const secret = process.env.MAILINGVOX_WEBHOOK_SECRET?.trim();
  if (!secret) return { ok: false as const, message: "MAILINGVOX_WEBHOOK_SECRET absente : pas d'adresse protégée possible." };
  const { headers } = await import("next/headers");
  const h = await headers();
  const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  if (!hote || hote.startsWith("localhost")) {
    return { ok: false as const, message: "À demander depuis le BO en ligne : MailingVox doit pouvoir appeler l'adresse." };
  }
  const proto = h.get("x-forwarded-proto") ?? "https";
  return { ok: true as const, url: `${proto}://${hote}/api/mailingvox/rcs?cle=${encodeURIComponent(secret)}` };
}

/**
 * Envoie les SMS d'une commercialisation, et marque la ligne.
 *
 * Doctrine §7.1 : l'application prépare, l'agent envoie. Cette fonction n'est
 * appelée que depuis un bouton, jamais par un automatisme — il n'y a
 * volontairement pas de file d'attente ni de rattrapage silencieux.
 *
 * Le marquage « SMS envoyés » n'est posé QUE si au moins un message est
 * réellement parti. Marquer un envoi qui a échoué ferait croire le travail
 * fait, et personne ne le refait jamais.
 */
export async function envoyerSmsCommercialisation(input: {
  immeubleId: string;
  commId: string;
  texte: string;
  numeros: string[];
  /** Envoi PROGRAMMÉ (ISO). MAV : « ce que je veux faire c'est une
   *  programmation » — la date est choisie dans le même geste que la
   *  validation, la machine attend mais ne décide pas. */
  quand?: string;
}) {
  if (!input.texte.trim()) return { ok: false as const, message: "Le message est vide." };
  if (input.numeros.length === 0) return { ok: false as const, message: "Aucun numéro exploitable." };
  const quand = input.quand ? new Date(input.quand) : undefined;
  if (quand && Number.isNaN(quand.getTime())) {
    return { ok: false as const, message: "La date d'envoi n'est pas lisible." };
  }
  try {
    const { envoyerSms } = await import("./sms");
    /* Les numéros que MailingVox sait déjà désinscrits : la plateforme voit
       toutes les campagnes, le BO ne voit que les siennes. Écarter ici coûte
       une requête et évite d'écrire à quelqu'un qui a dit non. */
    const { stopsMailingvox } = await import("./sms");
    const stops = new Set((await stopsMailingvox().catch(() => [])).map((n) => n.replace(/^00/, "+")));
    const retenus = input.numeros.filter((n) => !stops.has(n));
    const ecartes = input.numeros.length - retenus.length;
    if (retenus.length === 0) {
      return { ok: false as const, message: "Tous les numéros ciblés se sont désinscrits (STOP)." };
    }

    const r = await envoyerSms(retenus, input.texte, {
      quand,
      nom: `Commercialisation ${input.commId}`.slice(0, 50),
    });
    if (r.simulation) {
      return {
        ok: false as const,
        simulation: true as const,
        message:
          `Mode simulation : ${retenus.length} numéros et ${r.segments} segments préparés, ` +
          "rien n'est parti. Renseignez MAILINGVOX_KEY (et MAILINGVOX_EXPEDITEUR).",
      };
    }
    if (r.envoyes > 0) {
      await rpc("bo_patch_doc", {
        p_table: "bo_commercialisation",
        p_id: input.commId,
        p_patch: {
          prop_sms_sent: true,
          sms_envoyes: r.envoyes,
          sms_segments: r.segments,
          sms_campagne: r.campagne ?? null,
          sms_programme_pour: r.programmePour ?? null,
          sms_date: new Date().toISOString(),
          "Modified Date": new Date().toISOString(),
        },
      }).catch(() => undefined);
    }
    revalidatePath(`/bien/${input.immeubleId}`);
    return {
      ok: r.envoyes > 0,
      envoyes: r.envoyes,
      echecs: r.echecs,
      segments: r.segments,
      ecartesStop: ecartes,
      campagne: r.campagne,
      programmePour: r.programmePour,
    };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * La colonne du dashboard suit les e-mails PARTIS, pas les propositions créées
 * (MAV, 03/11). Appelée au premier e-mail envoyé, ou quand l'agent marque les
 * e-mails envoyés à la main. Garde le statut d'avant, pour qu'une
 * commercialisation supprimée sache où ramener le bien.
 */
async function statutApresEnvoi(immeubleId: string, commId: string) {
  const [im, comm] = await Promise.all([
    bqOne("bo_immeuble", immeubleId).catch(() => null),
    bqOne("bo_commercialisation", commId).catch(() => null),
  ]);
  if (!im) return;
  const notes = Array.isArray(comm?.notes_cibles) ? (comm!.notes_cibles as (string | null)[]).map((n) => n ?? undefined) : [];
  const avant = String(im.Statut ?? "");
  const cible = colonneApres(avant, notes);
  if (!cible) return;
  const now = new Date().toISOString();
  await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: immeubleId, p_patch: { Statut: cible, "Modified Date": now } });
  if (comm && !comm.statut_avant) {
    await rpc("bo_patch_doc", { p_table: "bo_commercialisation", p_id: commId, p_patch: { statut_avant: avant } }).catch(() => undefined);
  }
  refresh(immeubleId);
}

/**
 * Annule ET supprime une commercialisation dont rien n'est parti (MAV, 03/11 :
 * « tant que les e-mails ne sont pas envoyés, je veux pouvoir annuler et
 * supprimer une commercialisation »).
 *
 * Refusé dès qu'un e-mail, un SMS ou un RCS est parti, ou qu'une proposition a
 * avancé (intérêt, visite, offre) : à ce stade quelqu'un a reçu quelque chose,
 * et l'effacer réécrirait l'histoire. Sinon :
 *   • les propositions sont supprimées (récupérables dans bo_trash) ;
 *   • chaque recherche oublie que le bien lui a été proposé — sauf si une
 *     autre proposition du même bien la vise encore ;
 *   • le bien revient au statut d'avant s'il avait été poussé en
 *     commercialisation (ancien comportement, à la création) et qu'aucune
 *     autre commercialisation n'est partie ;
 *   • les comptes clients du site sont redéposés (refresh).
 * Même règle que les mandats : l'agent du dossier, ou la direction.
 */
export async function supprimerCommercialisation(commId: string) {
  const comm = await bqOne("bo_commercialisation", commId).catch(() => null);
  if (!comm) return { ok: false as const, message: "Commercialisation introuvable." };
  const immeubleId = String(comm.IMMEUBLE ?? "");
  const im = immeubleId ? await bqOne("bo_immeuble", immeubleId).catch(() => null) : null;
  const { refusChangementAgent } = await import("@/lib/auth/comptes");
  const agent = typeof comm.AGENT === "string" && comm.AGENT ? comm.AGENT : typeof im?.AGENT === "string" ? im.AGENT : null;
  if (await refusChangementAgent(agent)) {
    return { ok: false as const, message: "Cette commercialisation est celle d'un collègue : seul lui, ou la direction, peut la supprimer." };
  }
  const mailsPartis = comm.prop_sent === true
    || (typeof comm.mails_envoyes === "number" && comm.mails_envoyes > 0)
    || (Array.isArray(comm.mails_faits) && comm.mails_faits.length > 0);
  if (mailsPartis) {
    return { ok: false as const, message: "Des e-mails sont déjà partis : cette commercialisation ne se supprime plus. Ses relances, elles, s'arrêtent proposition par proposition." };
  }
  if (comm.prop_sms_sent === true || comm.sms_campagne || comm.rcs_campagne) {
    return { ok: false as const, message: "Des SMS ou des RCS sont déjà partis : cette commercialisation ne se supprime plus." };
  }
  const propIds = Array.isArray(comm.PROPOSITIONs) ? (comm.PROPOSITIONs as unknown[]).map(String) : [];
  const props = await bqIn("bo_proposition", propIds);
  const avancees = props.filter((p) => String(p.Statut ?? "Envoyée") !== "Envoyée");
  if (avancees.length > 0) {
    return {
      ok: false as const,
      message: `${avancees.length} proposition${avancees.length > 1 ? "s ont" : " a"} déjà avancé (${[...new Set(avancees.map((p) => String(p.Statut)))].join(", ")}) : la commercialisation ne se supprime plus.`,
    };
  }

  const H = { apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY}` };
  /* Les recherches : on retire le bien de « déjà proposé » sauf si une autre
     proposition de ce bien (hors celles qu'on supprime) les vise encore. */
  const aSupprimer = new Set(propIds);
  const recherches = [...new Set(props.flatMap((p) => (Array.isArray(p.RECHERCHEs) ? (p.RECHERCHEs as unknown[]).map(String) : [])))];
  for (const rid of recherches) {
    const autres = SB_KEY ? ((await (await fetch(
      `${SB_URL}/rest/v1/bo_proposition?select=id&data->>IMMEUBLE=eq.${encodeURIComponent(immeubleId)}&data->RECHERCHEs=cs.${encodeURIComponent(JSON.stringify([rid]))}&limit=50`,
      { headers: H, cache: "no-store" },
    )).json().catch(() => [])) as { id: string }[]) : [];
    if (autres.some((x) => !aSupprimer.has(x.id))) continue;
    await rpc("bo_remove_ref", { p_table: "bo_recherche", p_id: rid, p_key: "IMMEUBLEs_proposed", p_value: immeubleId }).catch(() => undefined);
  }
  for (const id of propIds) {
    await rpc("bo_delete_doc", { p_table: "bo_proposition", p_id: id }).catch(() => undefined);
  }
  await rpc("bo_delete_doc", { p_table: "bo_commercialisation", p_id: commId });

  /* Le statut : seulement s'il avait été poussé par CETTE commercialisation
     (ancien comportement, à la création) et qu'aucune autre n'est partie. */
  let statutRendu: string | undefined;
  if (im && immeubleId) {
    const st = String(im.Statut ?? "");
    const pousse = /^[56] - Commercialis/.test(st);
    const autres = SB_KEY ? ((await (await fetch(
      `${SB_URL}/rest/v1/bo_commercialisation?select=id,data&data->>IMMEUBLE=eq.${encodeURIComponent(immeubleId)}&limit=200`,
      { headers: H, cache: "no-store" },
    )).json().catch(() => [])) as { id: string; data: Record<string, unknown> }[]) : [];
    const autrePartie = autres.some((c) => c.id !== commId
      && (c.data.prop_sent === true || (typeof c.data.mails_envoyes === "number" && c.data.mails_envoyes > 0) || c.data.prop_sms_sent === true));
    if (pousse && !autrePartie) {
      statutRendu = typeof comm.statut_avant === "string" && comm.statut_avant ? comm.statut_avant : STATUTS[4];
      await rpc("bo_patch_doc", {
        p_table: "bo_immeuble", p_id: immeubleId,
        p_patch: { Statut: statutRendu, "Modified Date": new Date().toISOString() },
      }).catch(() => undefined);
    }
  }
  refresh(immeubleId);
  revalidatePath("/propositions");
  return {
    ok: true as const,
    message: `Commercialisation supprimée : ${propIds.length} proposition${propIds.length > 1 ? "s" : ""} effacée${propIds.length > 1 ? "s" : ""}`
      + (statutRendu ? `, le bien revient en « ${statutRendu} ».` : "."),
  };
}

/** Marque les e-mails ou les SMS d'une commercialisation comme envoyés. */
export async function markCommercialisationSent(
  immeubleId: string,
  commId: string,
  canal: "mail" | "sms",
) {
  await rpc("bo_patch_doc", {
    p_table: "bo_commercialisation",
    p_id: commId,
    p_patch: {
      [canal === "mail" ? "prop_sent" : "prop_sms_sent"]: true,
      "Modified Date": new Date().toISOString(),
    },
  });
  if (canal === "mail") await statutApresEnvoi(immeubleId, commId).catch(() => undefined);
  revalidatePath(`/bien/${immeubleId}`);
}

/** Relance, refus motivé ou réactivation d'une proposition. */
export async function setPropositionStatut(
  immeubleId: string,
  propositionId: string,
  action: "relancer" | "refuser" | "reactiver",
  motif?: string,
  /** Ce que la personne a dit en refusant, dans ses mots. Le motif range le
   *  refus dans une catégorie comparable ; les précisions gardent la phrase,
   *  qui est souvent la seule chose exploitable six mois plus tard. */
  precisions?: string,
  /** La fiche contact d'où part le geste, à rafraîchir aussi (#365). */
  contactId?: string,
) {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> =
    action === "relancer"
      ? { date_last_relance: now, Statut: "Envoyée" }
      : action === "refuser"
        ? {
            Statut: "Refusée (sans offre)", motif_refus: motif ?? null, date_fin: now,
            stop_relances_yn: true,
            ...(precisions?.trim() ? { commentaire: precisions.trim(), commentaire_le: now } : {}),
          }
        : { Statut: "Envoyée", motif_refus: null, date_fin: null, stop_relances_yn: false };
  await rpc("bo_patch_doc", {
    p_table: "bo_proposition",
    p_id: propositionId,
    p_patch: { ...patch, date_modif: now, "Modified Date": now },
  });
  if (immeubleId) revalidatePath(`/bien/${immeubleId}`);
  if (contactId) revalidatePath(`/contact/${contactId}`);
  revalidatePath("/propositions");
}

/** La note de suivi qu'on écrit sous une proposition, depuis la fiche contact
 *  (retour #119). Le BO la propose en saisie directe sur la carte. */
export async function noterProposition(propositionId: string, contactId: string, texte: string) {
  const now = new Date().toISOString();
  await rpc("bo_patch_doc", {
    p_table: "bo_proposition",
    p_id: propositionId,
    /* `commentaire_le` : la date du dernier retour écrit, qui fait remonter la
       proposition en tête de liste (retour #437). */
    p_patch: { commentaire: texte.trim() || null, commentaire_le: texte.trim() ? now : null, date_modif: now, "Modified Date": now },
  });
  revalidatePath(`/contact/${contactId}`);
  revalidatePath("/propositions");
}

/**
 * Dépose le PDF d'une offre dans le coffre du bien et rend son chemin
 * (retour #335 : « n'oublie pas de rajouter le bouton pour ajouter l'offre en
 * PDF »). L'offre signée est la pièce qui compte : elle doit vivre avec le
 * bien, pas dans la boîte mail de l'agent.
 */
export async function deposerOffrePdf(immeubleId: string, fd: FormData): Promise<string> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("Aucun fichier");
  if (file.size > 25 * 1024 * 1024) throw new Error("Fichier trop lourd (25 Mo max)");
  const path = `documents/${immeubleId}/offre-${Date.now()}-${safeName(file.name)}`;
  await uploadToBucket(path, file);
  return `storage:${path}`;
}

/**
 * Une pièce jointe de plus sur une proposition (retour #450 : « la possibilité
 * d'en mettre une autre ») : déposée dans le coffre du bien, rendue sous la
 * forme que les envois attendent.
 */
export async function deposerPieceJointe(immeubleId: string | null, fd: FormData): Promise<{ nom: string; path: string }> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("Aucun fichier");
  if (file.size > 20 * 1024 * 1024) throw new Error("Fichier trop lourd (20 Mo max)");
  /* Un e-mail qui ne parle d'aucun bien (boîte e-mail, fiche contact) range
     ses pièces sous le dossier de la personne connectée (lib/bo/pieces-jointes.ts). */
  let dossier: string;
  if (immeubleId && /^[A-Za-z0-9_-]+$/.test(immeubleId)) dossier = `documents/${immeubleId}`;
  else {
    const { compteCourant } = await import("@/lib/auth/comptes");
    const moi = await compteCourant().catch(() => null);
    dossier = `pj-mails/${(moi?.agent_id ?? "bo").replace(/[^A-Za-z0-9_-]/g, "") || "bo"}`;
  }
  const path = `${dossier}/pj-${Date.now()}-${safeName(file.name)}`;
  await uploadToBucket(path, file);
  return { nom: file.name, path };
}

/* ---------- La proposition depuis la barre d'actions (retour #450) ---------- */

export type BienProposition = {
  id: string;
  libelle: string;
  photoUrl?: string;
  /** Ce que l'e-mail de commercialisation a besoin de savoir du bien. */
  mail: BienMail;
  /** Le lien transfer.it du dernier dossier, s'il est valable. */
  lien?: string;
  /** Le PDF du dernier dossier : la pièce jointe. */
  piece?: { nom: string; path?: string; url?: string };
};

/**
 * Les biens d'une proposition, avec de quoi écrire l'e-mail « comme
 * d'habitude » (MAV, 02/10 : « les mêmes e-mails qu'on envoie d'habitude pour
 * les propositions, avec les mêmes objet, le lien et la PJ ») : les champs du
 * bien, le lien du dossier et son PDF. Les lots donnent la nature de
 * l'immeuble (logement, mixte…) et le rendement potentiel.
 */
export async function biensPourProposition(immeubleIds: string[]): Promise<BienProposition[]> {
  const ids = [...new Set(immeubleIds.filter(Boolean))];
  if (ids.length === 0) return [];
  const [{ fetchAll, getAgents, photoProxy }, { derniersDossiers, nomPieceDossier, sourcePdfDossier }, { lienDuDossier }] =
    await Promise.all([
      import("@/lib/bubble/server"),
      import("@/lib/bo/piece-dossier"),
      import("@/lib/bo/lien-dossier"),
    ]);
  const [ims, agents, dossiers] = await Promise.all([
    bqIn("bo_immeuble", ids),
    getAgents().catch(() => []),
    derniersDossiers(ids),
  ]);
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "");
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const out: BienProposition[] = [];
  for (const id of ids) {
    const im = ims.find((x) => String(x._id) === id);
    if (!im) continue;
    const lots = await fetchAll("lot", [{ key: "IMMEUBLE", constraint_type: "equals", value: id }], 250).catch(() => []);
    const somme = (cle: string, secours?: string) => lots.reduce((t, l) => {
      const v = n(l[cle]) ?? (secours ? n(l[secours]) : undefined) ?? 0;
      return t + v;
    }, 0);
    const loyersMax = somme("loyer_max", "loyer");
    const renta = n(im.fin_renta_ba);
    const prixHai = n(im.prix_hai);
    const agent = agents.find((a) => a.id === s(im.AGENT));
    const d = dossiers.get(id);
    const lien = lienDuDossier(d);
    const src = d ? sourcePdfDossier(d) : null;
    /* MAV (03/11) : les chiffres du texte sont ceux du dossier joint. */
    const c = chiffresDossier(d);
    out.push({
      id,
      libelle: `${s(im.adresse_ville)}${s(im.adresse_zipcode) ? ` (${s(im.adresse_zipcode)})` : ""} - ${[s(im.adresse_numero_rue), s(im.adresse_rue)].filter(Boolean).join(" ")}`.trim(),
      photoUrl: photoProxy(im.photo_main_compressed),
      mail: {
        ville: s(im.adresse_ville) || undefined,
        codePostal: im.adresse_zipcode,
        surfaceCarrez: c?.surface ?? im.surface_carrez,
        prixHai: c?.prixHai ?? prixHai,
        prixM2: c?.prixM2 ?? (prixHai && n(im.surface_carrez) ? prixHai / n(im.surface_carrez)! : undefined) ?? n(im.prix_hai_m2),
        occupation: c?.occupation ?? im.occupation_lots,
        renta: c?.rentaActuelle ?? renta,
        /* Retour #594 : loyers potentiels ÷ (prix HAI + travaux). */
        rentaPotentielle: c?.rentaPotentielle ?? rendementPotentiel(loyersMax * 12, prixHai, n(im.fin_travaux)),
        destinations: lots.map((l) => s(l.Destination)).filter(Boolean),
        enCopro: im.en_copropriete === true,
        agentNom: agent?.name,
        agentTel: agent?.tel,
        /* Une fiche de la vente au détail se présente comme un lot (MAV, 18/12). */
        lot: await (async () => {
          const { estDetail } = await import("@/lib/bo/vente-detail");
          if (!estDetail(im)) return undefined;
          const { detailDesLots } = await import("@/lib/bo/particuliers");
          const d = detailDesLots(lots);
          const parent = s(im.lot_de);
          return {
            libelle: s(im.lot_libelle) || undefined,
            type: d.type,
            loue: d.loue,
            immeubleId: parent || id,
            adresse: [s(im.adresse_numero_rue), s(im.adresse_rue)].filter(Boolean).join(" ") || undefined,
          };
        })(),
      },
      lien: lien && !lien.aRemplacer ? lien.url : undefined,
      piece: d && src ? { nom: nomPieceDossier(s(im.adresse_ville) || undefined, d.version), ...src } : undefined,
    });
  }
  return out;
}

/**
 * La formule d'appel d'un contact (#661) : « Bonjour Monsieur LANSKI ». La
 * civilité de la fiche d'abord, sinon celle que son prénom porte dans le
 * fichier (même table que les salves), sinon « Bonjour ».
 */
export async function politesseDe(contactId: string): Promise<string> {
  if (!contactId) return "Bonjour";
  const [{ civiliteDe, formuleAppel, tablePrenoms }, { fetchAll }] = await Promise.all([
    import("@/lib/mails/fusion"), import("@/lib/bubble/server"),
  ]);
  const c = await bqOne("bo_contact", contactId).catch(() => null);
  if (!c) return "Bonjour";
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const fiche = { prenom: s(c["prénom"]), civilite: s(c["Civilité"]) };
  let ref = {};
  if (fiche.civilite !== "Monsieur" && fiche.civilite !== "Madame" && fiche.prenom) {
    const tous = await fetchAll("contact", undefined, 9000, undefined, ["prénom", "Civilité"]).catch(() => []);
    ref = tablePrenoms(tous.map((x) => ({ prenom: s(x["prénom"]), civilite: s(x["Civilité"]) })));
  }
  const nom = s(c.nom)?.split(/\s+/).slice(-1)[0];
  return formuleAppel(civiliteDe(fiche, ref), nom);
}

/**
 * Crée la proposition de chaque acquéreur et lui envoie l'e-mail, pièces
 * jointes comprises — depuis la boîte de l'agent, c'est du un-à-un (§7.1).
 * L'agent a relu l'objet, le message et les pièces à l'écran : c'est son clic
 * qui envoie, rien ne part tout seul.
 */
export async function creerEtEnvoyerProposition(input: {
  immeubleIds: string[];
  /** `rechercheId` : la recherche de la personne, quand on la connaît (une
   *  demande de dossier du site) ; la proposition s'y rattache. */
  personnes: { id: string; email?: string; rechercheId?: string }[];
  objet: string;
  message: string;
  pieces: { nom: string; path?: string; url?: string }[];
  agentId?: string;
}): Promise<{ crees: number; envoyes: number; echecs: string[] }> {
  if (!input.objet.trim()) throw new Error("L'objet est vide.");
  if (!input.message.trim()) throw new Error("Le message est vide.");
  const [{ envoyerPourAgent }, { lirePiece }, { contexteRedaction }] = await Promise.all([
    import("@/lib/bo/mail"), import("@/lib/bo/piece-dossier"), import("@/lib/bo/mails-actions"),
  ]);
  const agentId = input.agentId || (await contexteRedaction()).agent.id || undefined;
  /* Les pièces se lisent une fois pour tous les destinataires. */
  const attachments: { filename: string; content: Buffer; contentType: string }[] = [];
  for (const p of input.pieces) {
    const r = await lirePiece(p);
    if (!r.ok) throw new Error(r.message);
    attachments.push({ filename: r.piece.nom, content: r.piece.contenu, contentType: r.piece.type });
  }
  /* Jusqu'à combien de destinataires une proposition à la main reste de la
     correspondance, copiée dans « Envoyés ». */
  const COPIE_JUSQUA = 5;
  let crees = 0;
  let envoyes = 0;
  const echecs: string[] = [];
  for (const p of input.personnes) {
    const r = await traiterAProposer(p.rechercheId ?? "", input.immeubleIds,
      { mode: "envoyer", objet: input.objet, message: input.message, email: p.email }, agentId, p.id);
    crees += r.crees;
    if (!p.email) { echecs.push("Une fiche sans adresse e-mail : proposition créée, rien d'envoyé."); continue; }
    try {
      await envoyerPourAgent(agentId, {
        to: p.email, subject: input.objet, text: input.message,
        attachments: attachments.length ? attachments : undefined,
        /* Retour #479 : la commercialisation n'encombre pas les « Envoyés ».
           Revirement de MAV le 19/11 : une proposition faite à la main est un
           message individuel — il veut la retrouver dans ses envoyés, sur son
           webmail comme sur son téléphone. Au-delà de quelques personnes,
           c'est un envoi groupé, et la règle #479 reprend. */
        copieEnvoyes: input.personnes.length <= COPIE_JUSQUA,
        boiteObligatoire: true,
      });
      envoyes++;
    } catch (e) {
      echecs.push(`E-mail ${p.email} : ${e instanceof Error ? e.message : "échec d'envoi"}`);
    }
  }
  return { crees, envoyes, echecs };
}

/* ---------- Sélecteur d'immeuble pour les actions rapides (#333-#336) ------ */

export type ImmeubleTrouve = {
  id: string;
  libelle: string;
  statut?: string;
  prix?: string;
  photoUrl?: string;
};

/**
 * Cherche un immeuble par son adresse.
 *
 * Les modales de la barre d'actions rapides partent de nulle part : proposer,
 * faire visiter ou recevoir une offre suppose de désigner le bien. Sans mot-clé
 * on rend les immeubles en commercialisation, les seuls qu'on propose vraiment
 * — c'est le cas courant, et il évite une page blanche.
 */
export async function chercherImmeubles(q: string, pour?: "offre" | "proposition"): Promise<ImmeubleTrouve[]> {
  const { chercherImmeublesBO } = await import("@/lib/bubble/server");
  /* Pour une offre (#445) : sous mandat et déjà distribué, rien d'autre.
     Pour une proposition (#652) : sous mandat, avec un dossier. */
  return chercherImmeublesBO(q, { sousMandat: pour === "offre", aProposer: pour === "proposition" });
}

/**
 * Qui prévenir d'une offre reçue (retour #448) : le propriétaire de la fiche,
 * puis les mandants du mandat en vigueur qui ont une autre adresse. Rendus
 * sous la forme que la fenêtre de rédaction attend pour ses champs de fusion.
 */
export async function proprietairesPourOffre(immeubleId: string): Promise<{
  libelle: string; agentId?: string; destinataires: ContactTrouve[];
}> {
  const im = await bqOne("bo_immeuble", immeubleId).catch(() => null);
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "");
  const libelle = im
    ? `${s(im.adresse_ville)}${s(im.adresse_zipcode) ? ` (${s(im.adresse_zipcode)})` : ""} - ${[s(im.adresse_numero_rue), s(im.adresse_rue)].filter(Boolean).join(" ")}`.trim()
    : "";
  const destinataires: ContactTrouve[] = [];
  const vus = new Set<string>();
  const proprioId = s(im?.PROPRIETAIRE);
  if (proprioId) {
    const c = await bqOne("bo_contact", proprioId).catch(() => null);
    if (c) {
      destinataires.push(contactTrouve(c));
      if (s(c.email)) vus.add(s(c.email).toLowerCase());
    }
  }
  const prec = await mandatPrecedent(immeubleId, proprioId || undefined).catch(() => null);
  for (const m of prec?.memeImmeuble ? prec.mandants : []) {
    const email = (m.email ?? "").trim().toLowerCase();
    if (!email || vus.has(email)) continue;
    vus.add(email);
    destinataires.push({
      id: m.contactId ?? m.uid, nom: [m.prenom, m.nom].filter(Boolean).join(" ") || email,
      email, prenom: m.prenom, nomFamille: m.nom,
      civilite: m.qualite === "Madame" || m.qualite === "Monsieur" ? m.qualite : undefined,
      societe: m.personne === "morale" ? m.nom : undefined,
    });
  }
  return { libelle, agentId: s(im?.AGENT) || undefined, destinataires };
}

/* --------- Créer et modifier une recherche acquéreur (retours #330, #332) -- */

export type SaisieRecherche = {
  /** Absent = création (#332), présent = modification (#330). */
  id?: string;
  contactId?: string;
  cible?: string;
  destinations: string[];
  villes: string[];
  departements: string[];
  prixMin?: number;
  prixMax?: number;
  surfaceMin?: number;
  surfaceMax?: number;
  occupMin?: number;
  occupMax?: number;
  renta?: number;
  commentaire?: string;
  /** D'accord pour des lots de copropriété (§7.11). Absent = on n'y touche pas. */
  okLots?: boolean;
  /** Ce que la recherche refuse (retour #332) — voir lib/bo/exclusions.ts. */
  exclusions: {
    destinations: string[];
    villes: string[];
    departements: string[];
    regions: string[];
    /** Types de locataire refusés : crèche, restaurant… (MAV, 18/12). */
    locataires?: string[];
  };
};

/**
 * Enregistre une recherche, créée ou modifiée (retours #330, #332).
 *
 * MAV : « il faut qu'en cliquant sur une recherche on puisse la modifier avec
 * le popup qui s'ouvre » et « quand on clique sur créer une recherche il faut
 * la modale de recherche qui va créer la recherche pour le client ». Une même
 * modale sert les deux : c'est le même objet, avec ou sans identifiant.
 *
 * Les critères vont dans `bo_recherche`, que Bubble connaît ; les exclusions
 * dans la table de l'application, qu'il n'écrase pas.
 */
export async function enregistrerRecherche(
  saisie: SaisieRecherche,
  agentId?: string,
  /** Pour une recherche venue du site (lot 3) : un identifiant tiré de la
   *  référence du formulaire, qui rend le réessai sans doublon, et sa source. */
  origine?: { id: string; source: string },
) {
  /* MAV, 16/12 : « j'ai créé une recherche mais j'avais pas associé de
     contact, il faut pas que ce soit possible ». Une recherche naît toujours
     avec son contact ; une ancienne recherche orpheline se modifie, mais ne
     perd jamais le contact qu'elle a. */
  if (!saisie.id && !saisie.contactId) {
    throw new Error("Rattachez un contact avant de créer la recherche.");
  }
  /* MAV, 31/12 : « plus jamais l'erreur de rentrer une recherche dans le
     mauvais compte ». Une recherche d'immeubles ne se crée pas sur un contact
     de la base des particuliers : il ne la recevrait jamais. */
  if (!saisie.id && !origine && saisie.contactId) {
    const c = await bqOne("bo_contact", saisie.contactId).catch(() => null);
    if (c?.particulier === true) {
      throw new Error("Ce contact est dans la base des particuliers (Détail) : une recherche d'immeubles ne lui partirait jamais. Créez une recherche de particulier, ou sortez-le de la base par le bouton PARTICULIER de sa fiche.");
    }
  }
  const now = new Date().toISOString();
  const id = saisie.id ?? origine?.id ?? newId();
  const doc = cleanPatch({
    ACHETEUR: saisie.contactId || null,
    Cible: saisie.cible || null,
    Destinations: saisie.destinations,
    villes: saisie.villes,
    dpts: saisie.departements,
    prix_min: saisie.prixMin ?? null,
    prix_max: saisie.prixMax ?? null,
    surface_min: saisie.surfaceMin ?? null,
    surface_max: saisie.surfaceMax ?? null,
    occup_min: saisie.occupMin ?? null,
    occup_max: saisie.occupMax ?? null,
    renta: saisie.renta ?? null,
    commentaire: saisie.commentaire?.trim() || null,
    ok_lots: saisie.okLots,
    date_modif: now,
    "Modified Date": now,
  });

  if (saisie.id) {
    await rpc("bo_patch_doc", { p_table: "bo_recherche", p_id: id, p_patch: doc });
  } else {
    /* Une recherche ouverte pour un confrère en porte le drapeau dès sa
       naissance : c'est lui que le matching lit (24/09). */
    const proprietaire = saisie.contactId ? await contactParId(saisie.contactId) : null;
    await rpc("bo_insert_doc", {
      p_table: "bo_recherche",
      p_id: id,
      p_doc: {
        ...doc,
        agent: proprietaire?.estAgent ?? false,
        SUIVI: agentId ?? null,
        ...(origine ? { source: origine.source } : {}),
        archived: false,
        standby: false,
        "Created By": agentId ?? null,
        "Created Date": now,
      },
    });
    /* La fiche du contact doit connaître sa recherche, sinon l'onglet
       Recherches de la fiche reste vide (même piège de casse qu'au #288 : sur
       un CONTACT, la liste s'appelle RECHERCHEs). */
    if (saisie.contactId) {
      await rpc("bo_append_ref", {
        p_table: "bo_contact",
        p_id: saisie.contactId,
        p_key: "RECHERCHEs",
        p_value: id,
      }).catch(() => undefined);
      /* Retour #646 : une recherche saisie par un agent classe son acquéreur
         en C (on a échangé avec lui). Une recherche venue du site ou d'un
         portail (`origine`) le laisse en D. La porte ne fait que monter : un
         A ou un B ne bouge pas, une note baissée à la main non plus. */
      if (!origine) {
        await rpc("fi_note_monter", { p_contact: saisie.contactId, p_note: "C", p_motif: "recherche saisie par un agent" }).catch(() => undefined);
      }
    }
  }

  await ecrireExclusions(id, {
    destinations: saisie.exclusions.destinations,
    villes: saisie.exclusions.villes,
    departements: saisie.exclusions.departements,
    regions: saisie.exclusions.regions,
    locataires: (saisie.exclusions.locataires ?? []).filter((x) => (ACTIVITES_LOCATAIRE as readonly string[]).includes(x)),
  });

  /* Retour #602 : le compte du site suit la recherche tout de suite. Une
     recherche venue du site (lead) a déjà son propre dépôt ; un second est
     sans effet. */
  if (saisie.contactId) {
    const acheteur = saisie.contactId;
    try {
      after(async () => {
        const { deposerCompte } = await import("./compte-site");
        await deposerCompte(acheteur).catch(() => undefined);
      });
    } catch { /* hors requête : la reprise de nuit s'en charge */ }
  }
  revalidatePath("/recherches");
  if (saisie.contactId) revalidatePath(`/contact/${saisie.contactId}`);
  return id;
}

/** Les exclusions d'une recherche, pour remplir la modale de modification. */
export async function chargerExclusions(rechercheId: string) {
  return lireExclusions(rechercheId);
}

/* ------------- Proposer des biens depuis une recherche (retour #331) ------ */

/** Charge les biens qu'on pourrait proposer à une recherche. */
/** Les lots d'un immeuble découpé à proposer, réunis par personne (MAV, 18/12). */
export async function chargerLotsAProposer(immeubleId: string) {
  const { lotsAProposer } = await import("@/lib/bubble/server");
  return lotsAProposer(immeubleId);
}

export async function chargerAProposer(rechercheId: string) {
  const { getAProposer } = await import("@/lib/bubble/server");
  return getAProposer(rechercheId);
}

export type IssueProposition =
  /** L'e-mail est préparé, l'agent l'envoie : la proposition part « Envoyée ». */
  | { mode: "envoyer"; objet: string; message: string; email?: string }
  /** Le bien ne correspond pas : proposition créée puis refusée, avec le motif. */
  | { mode: "ne_correspond_pas"; motifs: Record<string, string> }
  /** On l'avait déjà envoyé hors de l'outil ; `retour` dit si l'acquéreur a répondu. */
  | { mode: "deja_envoye"; retour?: { statut: string; commentaire?: string } };

/**
 * Traite d'un coup les biens cochés dans le panneau « à proposer » (#331).
 *
 * Les trois issues créent TOUTES une proposition — c'est le point : ce qui a
 * été écarté doit laisser une trace, sinon le bien remonte demain dans la
 * pastille et l'agent refait le même arbitrage. Ce qui les distingue, c'est le
 * statut de départ et ce qu'on inscrit dessus.
 *
 * Rien n'est envoyé ici : l'e-mail est préparé et enregistré sur la
 * proposition, l'agent l'envoie depuis le module Mails. Doctrine maison —
 * validation humaine avant tout envoi.
 */
export async function traiterAProposer(
  rechercheId: string,
  immeubleIds: string[],
  issue: IssueProposition,
  agentId?: string,
  /* Retour #333 : la modale d'actions rapides part d'une PERSONNE, pas d'une
     recherche. Une proposition sans recherche reste une proposition — c'est le
     bien et l'acquéreur qui comptent. */
  acheteurImpose?: string,
) {
  if (immeubleIds.length === 0) return { crees: 0 };
  const now = new Date().toISOString();
  const [r] = rechercheId ? await bqIn("bo_recherche", [rechercheId]) : [];
  const acheteurId = acheteurImpose || (r ? String(r.ACHETEUR ?? "") || null : null);

  /* Le dernier dossier de chaque bien : c'est la pièce jointe de l'e-mail, et
     la proposition doit dire laquelle est partie — sinon, six mois plus tard,
     on ne sait plus quel prix l'acquéreur a vu. Un seul aller-retour pour tout
     le lot. */
  const dossierParImmeuble = new Map<string, Record<string, unknown>>();
  if (SB_KEY) {
    const filtre = `(${immeubleIds.map((i) => `"${i.replace(/"/g, "")}"`).join(",")})`;
    const res = await fetch(
      `${SB_URL}/rest/v1/bo_dossier?data->>IMMEUBLE=in.${encodeURIComponent(filtre)}&select=data&limit=500`,
      { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
    ).catch(() => null);
    if (res?.ok) {
      for (const { data: d } of (await res.json()) as { data: Record<string, unknown> }[]) {
        if (!d) continue;
        const im = String(d.IMMEUBLE ?? "");
        const p = dossierParImmeuble.get(im);
        if (!p || Number(d.version ?? 0) > Number(p.version ?? 0)) dossierParImmeuble.set(im, d);
      }
    }
  }

  let crees = 0;
  for (const immeubleId of immeubleIds) {
    const id = newId();
    const dossier = dossierParImmeuble.get(immeubleId);

    const base: Record<string, unknown> = {
      IMMEUBLE: immeubleId,
      DOSSIER: dossier ? String(dossier._id) : null,
      ACHETEUR: acheteurId,
      RECHERCHEs: rechercheId ? [rechercheId] : undefined,
      AGENTs: agentId ? [agentId] : [],
      Source_proposition: rechercheId ? "Recherche" : "Saisie directe",
      date_modif: now,
      stop_relances_yn: false,
      "Created By": agentId ?? null,
      "Created Date": now,
      "Modified Date": now,
    };

    if (issue.mode === "envoyer") {
      Object.assign(base, {
        Statut: "Envoyée",
        date_envoi: now,
        mail_adresse: issue.email ?? null,
        mail_subject: issue.objet,
        mail_text: issue.message,
      });
    } else if (issue.mode === "ne_correspond_pas") {
      const motif = issue.motifs[immeubleId]?.trim();
      Object.assign(base, {
        Statut: "Refusée (sans offre)",
        motif_refus: motif || "Ne correspond pas à la recherche",
        date_fin: now,
        stop_relances_yn: true,
      });
    } else {
      Object.assign(base, {
        Statut: issue.retour?.statut ?? "Envoyée",
        date_envoi: now,
        commentaire: issue.retour?.commentaire?.trim() || null,
        ...(issue.retour?.statut?.startsWith("Refus")
          ? { date_fin: now, stop_relances_yn: true, motif_refus: issue.retour.commentaire ?? null }
          : {}),
      });
    }

    await rpc("bo_insert_doc", { p_table: "bo_proposition", p_id: id, p_doc: cleanPatch(base) });
    crees++;
  }

  /* La recherche mémorise ce qui a été traité : ces biens sortent de la
     pastille, quelle qu'ait été l'issue. C'est la raison d'être des trois
     boutons — « ne correspond pas » aussi doit faire taire la notification. */
  if (rechercheId) {
    for (const immeubleId of immeubleIds) {
      await rpc("bo_append_ref", {
        p_table: "bo_recherche",
        p_id: rechercheId,
        p_key: "IMMEUBLEs_proposed",
        p_value: immeubleId,
      }).catch(() => undefined);
    }
  }

  revalidatePath("/recherches");
  revalidatePath("/propositions");
  if (acheteurId) revalidatePath(`/contact/${acheteurId}`);
  /* Le bien proposé apparaît dans le compte de l'acquéreur, s'il en a un (§9.2). */
  if (acheteurId) {
    try {
      after(async () => {
        const { deposerCompte } = await import("./compte-site");
        await deposerCompte(acheteurId).catch(() => undefined);
      });
    } catch { /* hors requête : la reprise de nuit s'en charge */ }
  }
  return { crees };
}

/** Charge le vivier acquéreurs à la demande : 1 900 recherches et leurs
 *  contacts n'ont pas à être chargés à l'ouverture de chaque fiche. */
/** L'historique des matchings et commercialisations, sans le vivier (#420). */
export async function chargerHistoriqueAcheteurs(immeubleId: string) {
  const { getHistoriqueAcheteurs } = await import("@/lib/bubble/server");
  return getHistoriqueAcheteurs(immeubleId);
}

/**
 * Une commercialisation à rouvrir (retour #431, suite) : ses cibles sont
 * reconstituées depuis SES propositions — pas depuis le vivier, qui met
 * plusieurs secondes à arriver et dont la carte dépendait. « Je ne peux
 * toujours pas ouvrir la commercialisation qui n'a pas été envoyée » : la
 * carte n'était cliquable qu'une fois le vivier chargé, sans le dire.
 */
export async function chargerCommercialisation(commId: string) {
  const comm = await bqOne("bo_commercialisation", commId);
  if (!comm) return null;
  if (!SB_KEY) return { comm, cibles: [] };
  const res = await fetch(
    `${SB_URL}/rest/v1/bo_proposition?select=data&data->>COMMERCIALISATION=eq.${encodeURIComponent(commId)}&limit=2000`,
    { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
  );
  const props = res.ok ? ((await res.json()) as { data: Record<string, unknown> }[]).map((r) => r.data) : [];
  const rechercheIds = [...new Set(props.flatMap((p) => (Array.isArray(p.RECHERCHEs) ? (p.RECHERCHEs as unknown[]).map(String) : [])))];
  const contactIds = [...new Set(props.map((p) => String(p.ACHETEUR ?? "")).filter(Boolean))];
  const [recherches, contacts] = await Promise.all([bqIn("bo_recherche", rechercheIds), bqIn("bo_contact", contactIds)]);
  const cMap = new Map(contacts.map((c) => [String(c._id), c]));
  const { carte } = await import("@/lib/bo/matching");
  const cibles = recherches.map((r) => carte(r, cMap, true));
  return { comm, cibles };
}

export async function chargerAcheteurs(immeubleId: string) {
  const { getAcheteurs } = await import("@/lib/bubble/server");
  return getAcheteurs(immeubleId);
}

/** Enregistre l'adresse d'un immeuble : champs de la fiche + enregistrement
 *  « adresse » géocodé (cartes, POI, stats de commune) — retour #60. */
export async function saveAdresse(
  immeubleId: string,
  a: { numero?: string; rue?: string; cp?: string; ville?: string; lat?: number; lon?: number; label: string },
) {
  const now = new Date().toISOString();
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: immeubleId,
    p_patch: cleanPatch({
      adresse_numero_rue: a.numero,
      adresse_rue: a.rue,
      adresse_zipcode: a.cp,
      adresse_ville: a.ville,
      // Bubble tient une copie à plat de l'adresse complète ; la capture de
      // façade et les liens externes la lisent. Sans elle, une fiche créée
      // depuis le nouveau BO restait sans adresse exploitable.
      adresse: a.label,
    }),
  });

  // L'enregistrement « adresse » porte le géocodage : les cartes et
  // l'enrichissement (INSEE, POI, zone tendue) le lisent.
  const doc = cleanPatch({
    IMMEUBLE: immeubleId,
    numero_rue: a.numero,
    rue: a.rue,
    zipcode: a.cp,
    ville_name: a.ville,
    ville_name_low_no_accent: a.ville?.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
    formatted: a.label,
    searchfield: a.label.toLowerCase(),
    geo: a.lat !== undefined && a.lon !== undefined ? { lat: a.lat, lng: a.lon, address: a.label } : undefined,
    complete: true,
    "Modified Date": now,
  });

  // Une adresse existe déjà ? On la met à jour, sinon on la crée et on la
  // référence sur l'immeuble.
  const res = await fetch(
    `${SB_URL}/rest/v1/bo_adresse?data->>IMMEUBLE=eq.${immeubleId}&select=id&limit=1`,
    { headers: { apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY!}` }, cache: "no-store" },
  );
  const rows = res.ok ? ((await res.json()) as { id: string }[]) : [];
  if (rows[0]) {
    await rpc("bo_patch_doc", { p_table: "bo_adresse", p_id: rows[0].id, p_patch: doc });
  } else {
    const adrId = newId();
    await rpc("bo_insert_doc", {
      p_table: "bo_adresse",
      p_id: adrId,
      p_doc: { ...doc, "Created Date": now },
    });
    await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: immeubleId, p_patch: { ADRESSE: adrId } });
  }
  refresh(immeubleId);
}

/** Met à jour une ligne de travaux (montant, description…) et recalcule le
 *  total de l'immeuble — l'autre côté (tableau des lots) suit (retour #61). */
export async function updateTravaux(
  immeubleId: string,
  travauxId: string,
  patch: Partial<{
    description: string; commentaire: string; montant: number; Urgence: string;
    YN_devis: boolean; LOTs: string[]; COMPOSANTs: string[];
  }>,
) {
  // Les listes vides sont légitimes ici (on retire le dernier lot) : elles ne
  // passent donc pas par le filtre habituel, qui les garderait telles quelles.
  const clean = cleanPatch(patch as Record<string, unknown>);
  if (Array.isArray(patch.LOTs)) clean.LOTs = patch.LOTs;
  if (Array.isArray(patch.COMPOSANTs)) clean.COMPOSANTs = patch.COMPOSANTs;
  if (typeof patch.YN_devis === "boolean") clean.YN_devis = patch.YN_devis;
  if (Object.keys(clean).length === 0) return;
  clean["Modified Date"] = new Date().toISOString();
  await rpc("bo_patch_doc", { p_table: "bo_travaux", p_id: travauxId, p_patch: clean });
  await rpc("bo_recompute_travaux", { p_id: immeubleId });
  refresh(immeubleId);
}

/** Joint un fichier à des travaux (un devis, le plus souvent). */
export async function joindreDevis(immeubleId: string, travauxId: string, fd: FormData) {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("Aucun fichier");
  if (file.size > 25 * 1024 * 1024) throw new Error("Fichier trop lourd (25 Mo max)");
  const path = `documents/${immeubleId}/travaux-${travauxId}-${Date.now()}-${safeName(file.name)}`;
  await uploadToBucket(path, file);
  const doc = await bqOne("bo_travaux", travauxId);
  const fichiers = Array.isArray(doc?.FILEs) ? (doc.FILEs as string[]) : [];
  await rpc("bo_patch_doc", {
    p_table: "bo_travaux",
    p_id: travauxId,
    p_patch: { FILEs: [...fichiers, `storage:${path}`], YN_devis: true, "Modified Date": new Date().toISOString() },
  });
  refresh(immeubleId);
  return `/api/photo?s=${encodeURIComponent(path)}`;
}

/** Saisie des travaux depuis la cellule du tableau des lots (retour #61) :
 *  la ligne dédiée au lot est créée, ajustée ou supprimée pour que le total
 *  du lot colle à la saisie — les lignes multi-lots ne sont pas touchées. */
export async function setLotTravaux(
  immeubleId: string,
  lotId: string,
  lotLabel: string,
  montantCible: number,
  dedieeId: string | null,
  montantAutres: number,
  /* Ce à quoi les travaux correspondent, demandé à la saisie (retour #254).
     Sans lui, l'onglet Travaux n'affichait que « Travaux lot 6 » : un montant
     sans objet, qu'il fallait rouvrir pour comprendre. */
  objet?: { description?: string; urgence?: "Haute" | "Moyenne" | "Basse" },
) {
  const montantDediee = Math.max(0, montantCible - montantAutres);
  const description = objet?.description?.trim() || `Travaux ${lotLabel}`;
  if (dedieeId) {
    if (montantDediee <= 0) {
      await rpc("bo_delete_doc", { p_table: "bo_travaux", p_id: dedieeId });
    } else {
      await rpc("bo_patch_doc", {
        p_table: "bo_travaux",
        p_id: dedieeId,
        p_patch: cleanPatch({
          montant: montantDediee,
          /* On ne réécrit la description que si l'agent en a donné une : sinon
             une simple correction de montant effacerait ce qu'il avait saisi. */
          description: objet?.description?.trim() || undefined,
          Urgence: objet?.urgence,
          "Modified Date": new Date().toISOString(),
        }),
      });
    }
  } else if (montantDediee > 0) {
    const now = new Date().toISOString();
    await rpc("bo_insert_doc", {
      p_table: "bo_travaux",
      p_id: newId(),
      p_doc: cleanPatch({
        IMMEUBLE: immeubleId,
        LOTs: [lotId],
        description,
        Urgence: objet?.urgence,
        montant: montantDediee,
        YN_devis: false,
        "Created Date": now,
        "Modified Date": now,
      }),
    });
  }
  await rpc("bo_recompute_travaux", { p_id: immeubleId });
  refresh(immeubleId);
}

/* ---------- Module Mails (livraison 1) ---------- */

/**
 * « Noter le retour » : la carte dorée du fil.
 *
 * Écrit une ligne de suivi sur l'immeuble, la relie au mail (la clé `MAIL` de
 * `bo_suivi` existe depuis Bubble, on ne fait que la renseigner enfin) et
 * consigne le retour sur l'estimation. Un seul geste, trois écritures.
 */
export async function noterRetourMail(input: {
  mailId: string;
  immeubleId?: string;
  contactId?: string;
  estimationId?: string;
  retour: string;
}) {
  if (!input.immeubleId) throw new Error("Ce message n'est rattaché à aucun immeuble");
  const now = new Date().toISOString();
  const suiviId = newId();

  await rpc("bo_insert_doc", {
    p_table: "bo_suivi",
    p_id: suiviId,
    p_doc: cleanPatch({
      Type: "Retour e-mail",
      CONTACT: input.contactId,
      IMMEUBLEs: [input.immeubleId],
      MAIL: input.mailId,
      Canals: ["Email"],
      notes: input.retour,
      date_start: now,
      Statut: "Traité",
      "Created Date": now,
      "Modified Date": now,
    }),
  });

  // Le mail garde la trace du suivi qu'il a produit : c'est ce qui évite de
  // reproposer la carte au prochain affichage du fil.
  await rpc("bo_patch_doc", {
    p_table: "bo_mail",
    p_id: input.mailId,
    p_patch: { SUIVI: suiviId, retour_note: input.retour, "Modified Date": now },
  });

  if (input.estimationId) {
    await rpc("bo_patch_doc", {
      p_table: "bo_estimation",
      p_id: input.estimationId,
      p_patch: { retour_vendeur: input.retour, retour_at: now, "Modified Date": now },
    });
  }

  refresh(input.immeubleId);
  revalidatePath("/mails");
  return suiviId;
}

/* ---------- Découpe : la couche opération (option A, ce back-office) ---------- */

/**
 * Ouvre une opération de découpe sur un immeuble — le bouton « Passer en
 * découpe » de la fiche.
 *
 * L'immeuble ne bouge pas : ni son statut de vente, ni ses lots, ni ses
 * photos. On pose une couche au-dessus, et la fiche gagne une section. Un
 * immeuble peut donc être en découpe ET suivi en vente en bloc — c'est
 * précisément ce qui permet de comparer les deux valeurs.
 */
export async function ouvrirOperation(immeubleId: string, valeurBloc?: number) {
  const existante = await operationDe(immeubleId);
  if (existante) return String(existante._id);

  const id = newId();
  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_operation",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      statut: "Prospection",
      phase: 1,
      valeur_bloc: valeurBloc,
      ouverte_le: now,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  refresh(immeubleId);
  revalidatePath("/decoupe");
  return id;
}

/** Relit l'opération d'un immeuble (il y en a au plus une — index unique). */
async function operationDe(immeubleId: string): Promise<Record<string, unknown> | null> {
  if (!SB_KEY) return null;
  const res = await fetch(
    `${SB_URL}/rest/v1/bo_operation?data->>IMMEUBLE=eq.${encodeURIComponent(immeubleId)}&select=data&limit=1`,
    { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as { data: Record<string, unknown> }[];
  return rows[0]?.data ?? null;
}

/** Met à jour l'opération : phase franchie, statut, valeurs, notes. */
export async function majOperation(
  immeubleId: string,
  operationId: string,
  patch: {
    phase?: number;
    statut?: string;
    valeur_bloc?: number;
    valeur_decoupe?: number;
    notes?: string;
  },
) {
  const now = new Date().toISOString();
  await rpc("bo_patch_doc", {
    p_table: "bo_operation",
    p_id: operationId,
    p_patch: {
      ...cleanPatch(patch as Record<string, unknown>),
      /* Statut ou phase changés depuis la fiche : l'étape du tableau de bord
         Détail se déduit de nouveau d'eux (lib/bo/detail-etapes.ts). */
      ...(patch.statut !== undefined || patch.phase !== undefined ? { etape: null } : {}),
      "Modified Date": now,
    },
  });
  refresh(immeubleId);
  revalidatePath("/decoupe");
}

/** Referme l'opération. La ligne reste : c'est l'historique de l'affaire. */
export async function cloturerOperation(immeubleId: string, operationId: string) {
  const now = new Date().toISOString();
  await rpc("bo_patch_doc", {
    p_table: "bo_operation",
    p_id: operationId,
    p_patch: { statut: "Clôturée", fermee_le: now, "Modified Date": now },
  });
  refresh(immeubleId);
  revalidatePath("/decoupe");
}

/* ---------- Questions reçues depuis le site (retour #118) ---------- */

/** Clôture une question, avec la remarque qui explique ce qui a été fait. */
export async function cloturerQuestion(questionId: string, remarques: string, agentId?: string, motif?: string) {
  await rpc("bo_patch_doc", {
    p_table: "bo_question",
    p_id: questionId,
    p_patch: {
      ended: true,
      date_cloture: new Date().toISOString(),
      remarques_cloture: remarques || null,
      ...(agentId ? { CLOTUROR: agentId } : {}),
      /* Retour #512 : le motif coché, lisible par les statistiques ; « test »
         permet de sortir les essais des chiffres. */
      ...(motif ? { motif_cloture: motif, test: motif === "test" } : {}),
    },
  });
  if (agentId && motif !== "test") await attribuerAuTraitant(questionId, agentId);
  revalidatePath("/questions");
}

/**
 * Retour #513 : une demande venue du site n'est attribuée à personne ; le
 * contact (et la recherche née de la demande) va à l'agent qui la traite
 * réellement, au premier geste — appel, envoi du dossier, refus, clôture.
 * Un contact déjà suivi par quelqu'un ne change pas de mains.
 */
export async function attribuerAuTraitant(questionId: string, agentId: string) {
  if (!agentId) return;
  const q = await bqOne("bo_question", questionId);
  if (!q || !(q.demande_dossier === true || q.nature || String(q.source ?? "").startsWith("Site"))) return;
  const contactId = typeof q.CONTACT === "string" ? q.CONTACT : undefined;
  if (contactId) {
    const c = await bqOne("bo_contact", contactId);
    if (c && !c.SUIVI) {
      await rpc("bo_patch_doc", { p_table: "bo_contact", p_id: contactId, p_patch: { SUIVI: agentId, attribue_au_traitement_le: new Date().toISOString() } });
    }
  }
  const rechercheId = typeof q.RECHERCHE === "string" ? q.RECHERCHE : undefined;
  if (rechercheId) {
    const r = await bqOne("bo_recherche", rechercheId);
    if (r && !r.SUIVI) await rpc("bo_patch_doc", { p_table: "bo_recherche", p_id: rechercheId, p_patch: { SUIVI: agentId } });
  }
}

/** « Envoyer le dossier » vient de partir depuis une demande : celui qui l'a envoyé la traite (#513). */
export async function demandeTraitee(questionId: string, agentId: string) {
  await attribuerAuTraitant(questionId, agentId);
  revalidatePath("/questions");
}

/**
 * « J'ai appelé » sur une demande de dossier (lot 3) : l'appel rejoint
 * l'historique du contact et du bien, et la carte le montre. MAV veut qu'on
 * s'appelle avant d'envoyer le dossier ; le BO ne l'impose pas, il le trace.
 */
export async function noterAppelDemande(questionId: string, notes: string, agentId: string) {
  const q = await bqOne("bo_question", questionId);
  if (!q) throw new Error("Demande introuvable.");
  const now = new Date().toISOString();
  const immeubleId = typeof q.IMMEUBLE === "string" ? q.IMMEUBLE : undefined;
  await rpc("bo_insert_doc", {
    p_table: "bo_suivi",
    p_id: newId(),
    p_doc: {
      Type: "Manuel",
      AGENT: agentId,
      CONTACT: typeof q.CONTACT === "string" ? q.CONTACT : null,
      IMMEUBLEs: immeubleId ? [immeubleId] : [],
      Canals: ["Téléphone"],
      notes: `Appel suite à une demande reçue du site.${notes.trim() ? `\n${notes.trim()}` : ""}`,
      date_start: now,
      "Created Date": now,
      "Modified Date": now,
      Statut: "Traité",
    },
  });
  await rpc("bo_patch_doc", { p_table: "bo_question", p_id: questionId, p_patch: { appele_le: now, appele_par: agentId } });
  await attribuerAuTraitant(questionId, agentId);
  /* Demande du site (30/10) : « non encore appelé » = noté D. Le premier
     appel le sort du D (en C : on ne fait que monter) ; son compte reçoit
     alors l'agent attitré et l'accès aux biens off-market (compte_agent). */
  const contactId = typeof q.CONTACT === "string" ? q.CONTACT : undefined;
  if (contactId) {
    const c = await bqOne("bo_contact", contactId).catch(() => null);
    if (c) {
      await rpc("bo_patch_doc", {
        p_table: "bo_contact", p_id: contactId,
        p_patch: {
          appele_le: c.appele_le ?? now,
          ...(c.Note === "D" ? { Note: "C", note_auto: { de: "D", motif: "appel", le: now } } : {}),
        },
      });
    }
    try {
      after(async () => {
        const { deposerCompte } = await import("./compte-site");
        await deposerCompte(contactId).catch(() => undefined);
      });
    } catch { /* hors requête : la reprise de nuit redéposera */ }
  }
  revalidatePath("/questions");
  if (immeubleId) refresh(immeubleId);
}

/**
 * Un rendez-vous demandé depuis le compte du site (§13) : l'agent le confirme
 * ou l'annule. La question se clôture, et l'état revient au client au dépôt
 * (`compte_rendez_vous`).
 */
export async function repondreRendezVous(questionId: string, etat: "confirme" | "annule", agentId?: string) {
  const q = await bqOne("bo_question", questionId);
  if (!q || q.nature !== "rendez_vous") throw new Error("Demande de rendez-vous introuvable.");
  const now = new Date().toISOString();
  await rpc("bo_patch_doc", {
    p_table: "bo_question", p_id: questionId,
    p_patch: {
      rdv_etat: etat, rdv_repondu_le: now, rdv_repondu_par: agentId ?? null,
      ended: true, date_cloture: now, remarques_cloture: etat === "confirme" ? "Rendez-vous confirmé" : "Rendez-vous annulé",
    },
  });
  if (agentId) await attribuerAuTraitant(questionId, agentId);
  const contactId = typeof q.CONTACT === "string" ? q.CONTACT : undefined;
  if (contactId) {
    try {
      after(async () => {
        const { deposerCompte } = await import("./compte-site");
        await deposerCompte(contactId).catch(() => undefined);
      });
    } catch { /* la reprise de nuit redéposera */ }
  }
  revalidatePath("/questions");
}

/**
 * Le retour de visite pour le vendeur (demande du site, 30/10) : un texte
 * écrit POUR lui — jamais le commentaire interne — et l'intérêt du visiteur.
 * L'écrire, c'est la validation humaine : il part à son compte au dépôt.
 */
export async function noterRetourVendeur(
  immeubleId: string, visiteId: string, interet: "faible" | "moyen" | "fort" | "", texte: string,
) {
  await rpc("bo_patch_doc", {
    p_table: "bo_visite", p_id: visiteId,
    p_patch: { commentaire_externe: texte.trim().slice(0, 2000) || null, interet_vendeur: interet || null },
  });
  refresh(immeubleId);
}

/** « Refuser » une demande de dossier : elle se clôture avec son motif. */
export async function refuserDemandeDossier(questionId: string, motif: string, agentId?: string, code?: string) {
  if (!motif.trim() && !code) throw new Error("Le motif est obligatoire.");
  await rpc("bo_patch_doc", { p_table: "bo_question", p_id: questionId, p_patch: { dossier_refuse: true } });
  await cloturerQuestion(questionId, `Dossier refusé : ${motif.trim() || code}`, agentId, code);
}

/** Rouvre une question clôturée par erreur. */
export async function rouvrirQuestion(questionId: string) {
  await rpc("bo_patch_doc", {
    p_table: "bo_question",
    p_id: questionId,
    p_patch: { ended: false, date_cloture: null, dossier_refuse: null },
  });
  revalidatePath("/questions");
}

/**
 * Crée le contact d'une question et l'y rattache.
 *
 * La question devient alors un suivi dans la fiche du contact : c'est ce que
 * MAV demande — une demande venue du site ne doit pas rester dans un coin,
 * elle rejoint l'historique de la personne. La question est rattachée mais
 * PAS clôturée : créer la fiche n'est pas répondre.
 */
export async function creerContactDepuisQuestion(input: {
  questionId: string;
  agentId: string;
  nom: string;
  prenom?: string;
  email?: string;
  telephone?: string;
  message?: string;
}) {
  const contactId = await createContact({
    nom: input.nom,
    "prénom": input.prenom,
    email: input.email,
    portable: input.telephone,
    Source: "Site - Question",
    agentId: input.agentId,
  } as ContactPatch & { agentId?: string });

  await rpc("bo_patch_doc", {
    p_table: "bo_question",
    p_id: input.questionId,
    p_patch: { CONTACT: contactId },
  });

  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_suivi",
    p_id: newId(),
    p_doc: {
      Type: "Question",
      AGENT: input.agentId,
      CONTACT: contactId,
      IMMEUBLEs: [],
      Canals: ["Formulaire"],
      notes: input.message ?? "",
      date_start: now,
      "Created Date": now,
      "Modified Date": now,
      Statut: "Traité",
    },
  });

  revalidatePath("/questions");
  revalidatePath(`/contact/${contactId}`);
  return contactId;
}

/* ======================= Façade en vue de rue =======================
 *
 * Arbitrage MAV : « je veux pas que tu charges x visuels Google à chaque fois
 * que je vais sur le BO ». La façade n'est donc PAS chargée à l'affichage.
 * Elle est capturée **une fois**, rangée dans notre coffre, et promue photo
 * principale. Ensuite le BO ne sert que notre copie : parcourir le dashboard,
 * la liste ou une fiche ne coûte aucun appel d'API.
 *
 * Coût total : un appel de métadonnées (gratuit chez Google) et un appel
 * d'image par immeuble, une seule fois dans sa vie.
 *
 * La capture reste une photo *provisoire* : elle porte la mention « à
 * remplacer » dans l'outil et ne part pas dans le dossier de vente — Google
 * interdit de réutiliser Street View comme photo d'un bien dans un document
 * commercial ou une annonce.
 */

const CLE_MAPS = () =>
  process.env.GOOGLE_MAPS_SERVER_KEY ?? process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;

export type ResultatFacade =
  | { ok: true; deja?: boolean }
  | { ok: false; raison: string };

/**
 * Capture la façade d'un immeuble et l'installe comme photo principale.
 *
 * Ne fait rien si l'immeuble a déjà une photo : une vraie photo prime toujours
 * sur une capture, et on ne redemande jamais deux fois la même image à Google.
 */
export async function capturerFacadeRue(immeubleId: string): Promise<ResultatFacade> {
  const cle = CLE_MAPS();
  if (!cle) return { ok: false, raison: "clé Google Maps non configurée" };

  const [im] = await bqIn("bo_immeuble", [immeubleId]);
  if (!im) return { ok: false, raison: "immeuble introuvable" };
  const actuelle = im.photo_main_compressed;
  if (typeof actuelle === "string" && actuelle.length > 0) return { ok: true, deja: true };

  /* Bubble range l'adresse complète dans `adresse` ; une fiche créée depuis
     le nouveau BO ne l'a pas encore, on la recompose depuis ses morceaux. */
  const rue = [im.adresse_numero_rue, im.adresse_rue].filter(Boolean).join(" ").trim();
  const adresse = typeof im.adresse === "string" && im.adresse.trim()
    ? im.adresse.trim()
    : [rue, [im.adresse_zipcode, im.adresse_ville].filter(Boolean).join(" ")]
        .filter(Boolean).join(", ");
  // Une adresse sans rue (« , 79110 Chef-Boutonne ») situerait un point au
  // hasard dans la commune : la capture ne montrerait pas l'immeuble.
  if (adresse.split(",")[0].trim().length < 4) return { ok: false, raison: "adresse trop imprécise" };

  const lieu = encodeURIComponent(adresse);
  /* L'appel « metadata » est gratuit et dit si une prise de vue existe. Sans
     lui, Google facturerait une image et renverrait une tuile grise. */
  const meta = await fetch(
    `https://maps.googleapis.com/maps/api/streetview/metadata?location=${lieu}&key=${cle}`,
    { cache: "no-store" },
  ).then((r) => r.json() as Promise<{ status?: string }>).catch(() => null);
  if (meta?.status !== "OK") return { ok: false, raison: "pas de vue de rue à cette adresse" };

  /* Une seule taille demandée : 640×480 sert aussi bien la vignette de 82 px
     du dashboard que l'en-tête de fiche. Deux tailles = deux appels facturés
     pour un gain invisible. */
  const r = await fetch(
    `https://maps.googleapis.com/maps/api/streetview?location=${lieu}` +
      `&size=640x480&fov=80&pitch=8&return_error_code=true&key=${cle}`,
    { cache: "no-store" },
  );
  if (!r.ok) return { ok: false, raison: `Google a refusé l'image (${r.status})` };
  const jpeg = Buffer.from(await r.arrayBuffer());

  const { DOSSIER_FACADE } = await import("./facade");
  const id = newId();
  const chemin = `${DOSSIER_FACADE}/${immeubleId}/${id}.jpg`;
  try {
    await deposer(chemin, jpeg, "image/jpeg");
  } catch (e) {
    return { ok: false, raison: e instanceof Error ? e.message : String(e) };
  }

  const now = new Date().toISOString();
  await rpc("bo_insert_doc", {
    p_table: "bo_photo",
    p_id: id,
    p_doc: cleanPatch({
      IMMEUBLE: immeubleId,
      image: `storage:${chemin}`,
      compressed: `storage:${chemin}`,
      /* Un type à part : elle ne doit pas être confondue avec une photo du
         bien, et les trois cases de diffusion restent fermées. */
      Type: "Vue de rue",
      format: "image/jpeg",
      largeur: 640,
      hauteur: 480,
      size_kB: Math.round(jpeg.length / 1024),
      order: 999,
      show_in_doss: false,
      show_in_ann: false,
      show_in_est: false,
      date: now,
      "Created Date": now,
      "Modified Date": now,
    }),
  });
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble",
    p_id: immeubleId,
    p_patch: { photo_main_compressed: `storage:${chemin}`, "Modified Date": now },
  });
  return { ok: true };
}

/**
 * Rattrapage du stock : capture la façade des immeubles qui n'ont pas de photo.
 *
 * Par paquets, pour que l'agent voie l'avancement et puisse s'arrêter. Chaque
 * immeuble n'est traité qu'une fois : dès qu'il a une photo principale, il
 * sort du lot suivant.
 */
export async function capturerFacadesManquantes(paquet = 40): Promise<{
  traites: number; captures: number; echecs: number; restants: number;
}> {
  if (!SB_KEY) return { traites: 0, captures: 0, echecs: 0, restants: 0 };

  const sansPhoto = async (limite: number) => {
    const res = await fetch(
      `${SB_URL}/rest/v1/bo_immeuble` +
        `?or=(data->>photo_main_compressed.is.null,data->>photo_main_compressed.eq.)` +
        /* Les archives ne servent plus à personne : leur capturer une façade
           serait dépenser des appels d'API pour des fiches qu'on ne regarde
           pas. Sur 945 fiches sans photo, 911 sont archivées. */
        `&data->>archived=eq.false&select=id&limit=${limite}`,
      { headers: { apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY!}`, Prefer: "count=exact" },
        cache: "no-store" },
    );
    if (!res.ok) return { ids: [] as string[], total: 0 };
    const ids = ((await res.json()) as { id: string }[]).map((r) => r.id);
    const plage = res.headers.get("content-range") ?? "";
    const total = Number(plage.split("/")[1]) || ids.length;
    return { ids, total };
  };

  const { ids, total } = await sansPhoto(Math.max(1, Math.min(200, paquet)));
  let captures = 0;
  let echecs = 0;
  /* En série, volontairement : Google limite le débit par clé, et une rafale
     de quarante appels simultanés se fait rejeter en bloc. */
  for (const id of ids) {
    const r = await capturerFacadeRue(id).catch(() => ({ ok: false as const, raison: "erreur" }));
    if (r.ok && !("deja" in r && r.deja)) captures++;
    else if (!r.ok) echecs++;
  }
  revalidatePath("/", "layout");
  revalidatePath("/immeubles");
  return { traites: ids.length, captures, echecs, restants: Math.max(0, total - captures) };
}

/* ===================== Réglages de l'agence (retour #191) =====================
 *
 * Ce que l'admin règle ici pilote le reste du site : identité imprimée sur les
 * documents, barème d'honoraires, remise en vente directe au locataire.
 *
 * ⚠️ La restriction au seul compte admin n'est PAS encore réelle : le BO n'a
 * aujourd'hui aucune authentification, il n'existe donc pas de « compte agent »
 * à distinguer d'un « compte admin ». L'écran est en place et la porte se
 * fermera le jour où la connexion existera — d'ici là, qui a l'URL a l'accès.
 * Le code à six chiffres demandé par MAV viendra avec cette même livraison.
 */
/** Les sources de visite : la base, puis celles ajoutées depuis « Autre » (#522). */
export async function sourcesVisite(): Promise<string[]> {
  const { lireReglages } = await import("./reglages");
  const { SOURCES_VISITE_BASE, memeSource } = await import("./sources");
  const ajoutees = (await lireReglages()).sourcesVisite;
  return [...SOURCES_VISITE_BASE, ...ajoutees.filter((a) => !SOURCES_VISITE_BASE.some((b) => memeSource(a, b)))];
}

/**
 * Retour #522 : « s'il y a Autre, la possibilité de noter, et ça devient un
 * item si j'accepte ». On relit la ligne des réglages et on n'y ajoute que la
 * source — le reste des réglages n'est pas réécrit.
 */
export async function ajouterSourceVisite(nom: string) {
  const propre = nom.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!propre || !SB_KEY) return;
  const { memeSource } = await import("./sources");
  if ((await sourcesVisite()).some((s) => memeSource(s, propre))) return;
  const res = await fetch(`${SB_URL}/rest/v1/fi_reglages?cle=eq.agence&select=valeurs&limit=1`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store",
  });
  const valeurs = (((await res.json()) as { valeurs: Record<string, unknown> }[])[0]?.valeurs) ?? {};
  const avant = Array.isArray(valeurs.sourcesVisite) ? (valeurs.sourcesVisite as string[]) : [];
  await majReglages({ ...valeurs, sourcesVisite: [...avant, propre] });
}

export async function majReglages(valeurs: Record<string, unknown>) {
  if (!SB_KEY) return { ok: false as const, message: "SUPABASE_SERVICE_ROLE_KEY absente" };
  const res = await fetch(`${SB_URL}/rest/v1/fi_reglages?cle=eq.agence`, {
    method: "PATCH",
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({ valeurs, maj_le: new Date().toISOString() }),
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) {
    return { ok: false as const, message: `Écriture refusée (${res?.status ?? "réseau"})` };
  }
  /* Les réglages sont lus partout : on décroche l'étiquette et on revalide la
     mise en page, sinon le mandat garderait l'ancien barème en mémoire. */
  const { TAG_REGLAGES } = await import("./reglages");
  revalidateTag(TAG_REGLAGES, { expire: 0 });
  revalidatePath("/", "layout");
  return { ok: true as const };
}

/* ---------- Mise en attente d'une recherche (MAV, 25/09) ----------
 *
 * Le BO Bubble savait le faire ; pas le nôtre. Champs Bubble : `standby`,
 * `standby_start`, `standby_fin`, `standby_motif`. Une recherche en attente
 * sort du « en cours » de l'écran Recherches sans être archivée : le dossier
 * n'est pas mort, il est repoussé jusqu'à une date.
 *
 * MAV : « quand un client a plusieurs recherches et qu'on en met une en
 * attente, quand on valide la date d'attente il nous demande si on veut mettre
 * une autre ou plusieurs recherches en attente et on peut les cocher pour
 * toutes les mettre en attente à la même date ». D'où `autresRecherchesEnCours`
 * — ce que la fenêtre propose de cocher — et une écriture qui prend une liste.
 */

/** Les autres recherches EN COURS de la même personne — celles qu'on peut
 *  proposer de mettre en attente à la même date. */
export async function autresRecherchesEnCours(rechercheId: string): Promise<{ id: string; libelle: string }[]> {
  const r = await bqOne("bo_recherche", rechercheId);
  const contactId = typeof r?.ACHETEUR === "string" ? r.ACHETEUR : "";
  if (!contactId) return [];
  const c = await bqOne("bo_contact", contactId);
  const ids = (Array.isArray(c?.RECHERCHEs) ? (c!.RECHERCHEs as unknown[]).map(String) : []).filter((id) => id !== rechercheId);
  if (ids.length === 0) return [];
  const TITRES: Record<string, string> = {
    Investisseur: "Investissement locatif", Marchand: "Opération marchande",
    Promoteur: "Opération de promotion", Patrimonial: "Immeuble patrimonial",
  };
  return (await bqIn("bo_recherche", ids))
    .filter((x) => x.archived !== true && x.standby !== true)
    .map((x) => {
      const lieux = Array.isArray(x.dpts) ? (x.dpts as unknown[]).map(String).filter(Boolean) : [];
      const prix = typeof x.prix_max === "number" ? `≤ ${Math.round(x.prix_max as number).toLocaleString("fr-FR")} €` : "";
      return {
        id: String(x._id),
        libelle: [TITRES[String(x.Cible ?? "")] ?? (String(x.Cible ?? "") || "Recherche"), lieux.join(", ") || "France entière", prix]
          .filter(Boolean).join(" · "),
      };
    });
}

/**
 * Met une ou plusieurs recherches en attente, jusqu'à une date (yyyy-mm-dd)
 * ou sans date — la pause indéterminée du retour #453 : « si on met en pause
 * on doit avoir un choix genre pause indéterminée ou date de fin de pause ».
 * Sans date, `standby_fin` est effacé : la recherche attend qu'on la réactive.
 */
export async function mettreRecherchesEnAttente(input: { ids: string[]; fin?: string | null; motif?: string; contactId?: string }) {
  const fin = input.fin ? new Date(input.fin) : null;
  if (fin && Number.isNaN(fin.getTime())) return { ok: false as const, message: "La date n'est pas lisible." };
  const now = new Date().toISOString();
  const ids = [...new Set(input.ids.filter(Boolean))];
  for (const id of ids) {
    await rpc("bo_patch_doc", {
      p_table: "bo_recherche",
      p_id: id,
      p_patch: {
        ...cleanPatch({
          standby: true,
          standby_start: now,
          standby_motif: input.motif?.trim() || undefined,
          "Modified Date": now,
        }),
        standby_fin: fin ? fin.toISOString() : null,
      },
    });
  }
  revalidatePath("/recherches");
  if (input.contactId) revalidatePath(`/contact/${input.contactId}`);
  return { ok: true as const, n: ids.length };
}

/** Réactive une recherche mise en attente. */
export async function reactiverRecherche(id: string, contactId?: string) {
  await rpc("bo_patch_doc", {
    p_table: "bo_recherche",
    p_id: id,
    p_patch: { standby: false, "Modified Date": new Date().toISOString() },
  });
  revalidatePath("/recherches");
  if (contactId) revalidatePath(`/contact/${contactId}`);
}

/**
 * Supprime une recherche (retour #453). Elle est ARCHIVÉE, pas effacée : elle
 * sort de tous les écrans « en cours », du matching et des salves, et reste
 * lisible dans l'onglet Archivées — une recherche supprimée par erreur se
 * retrouve, une ligne effacée ne se retrouve pas.
 *
 * MAV : « s'il y a encore des propositions en attente il faut qu'elles soient
 * toutes marquées comme refusées car plus en recherche ». Une proposition en
 * attente est une proposition « Envoyée » sans suite ; elle passe « Refusée
 * (sans offre) » avec le motif que le BO connaît déjà, « N'est plus en
 * recherche », et ses relances s'arrêtent. Les visites programmées et les
 * offres obtenues ne sont pas touchées : ce sont des dossiers vivants, pas des
 * attentes.
 */
export async function supprimerRecherche(id: string, contactId?: string) {
  const now = new Date().toISOString();
  const { fetchAll } = await import("@/lib/bubble/server");
  const propositions = await fetchAll(
    "proposition", [{ key: "RECHERCHEs", constraint_type: "contains", value: id }], 1000, undefined, ["Statut"],
  ).catch(() => []);
  const enAttente = propositions.filter((p) => String(p.Statut ?? "") === "Envoyée");
  await Promise.all(enAttente.map((p) =>
    rpc("bo_patch_doc", {
      p_table: "bo_proposition",
      p_id: String(p._id),
      p_patch: {
        Statut: "Refusée (sans offre)", motif_refus: "N'est plus en recherche", date_fin: now,
        stop_relances_yn: true, date_modif: now, "Modified Date": now,
      },
    })));
  await rpc("bo_patch_doc", {
    p_table: "bo_recherche",
    p_id: id,
    p_patch: { archived: true, standby: false, "Modified Date": now },
  });
  /* Retour #602 : le compte du site apprend la suppression tout de suite, sans
     attendre la reprise de nuit (le dépôt remplace la liste des recherches). */
  const acheteur = contactId || String((await bqOne("bo_recherche", id).catch(() => null))?.ACHETEUR ?? "");
  if (acheteur) {
    try {
      after(async () => {
        const { deposerCompte } = await import("./compte-site");
        await deposerCompte(acheteur).catch(() => undefined);
      });
    } catch { /* hors requête : la reprise de nuit s'en charge */ }
  }
  revalidatePath("/recherches");
  revalidatePath("/propositions");
  if (contactId) revalidatePath(`/contact/${contactId}`);
  return { ok: true as const, propositionsRefusees: enAttente.length };
}

/* ---------- Vente au détail : mise en prospection et étapes (MAV, 19/12/26) ---------- */

/**
 * Met des immeubles « à prospecter en découpe » chez un agent (MAV, 19/12 :
 * « je vais faire un tri et les attribuer à chaque agent »). La fiche ne
 * quitte pas le BO Bloc : on pose seulement `prospection_decoupe`. Un agent
 * ne met en prospection que pour lui-même ; la direction attribue à qui elle
 * veut.
 */
export async function prospecterEnDecoupe(ids: string[], agentId: string): Promise<{ ok: boolean; erreur?: string; n?: number }> {
  const { compteCourant, estDirection } = await import("@/lib/auth/comptes");
  const moi = await compteCourant();
  if (!agentId) return { ok: false, erreur: "Choisissez un agent." };
  if (!(await estDirection()) && moi?.agent_id !== agentId) {
    return { ok: false, erreur: "Vous ne pouvez mettre en prospection que pour vous-même." };
  }
  const uniques = [...new Set(ids.filter((x) => typeof x === "string" && x))].slice(0, 500);
  const le = new Date().toISOString();
  for (const id of uniques) {
    await rpc("bo_patch_doc", {
      p_table: "bo_immeuble",
      p_id: id,
      p_patch: { prospection_decoupe: { agent: agentId, le, par: moi?.agent_id ?? null } },
    });
  }
  revalidatePath("/decoupe");
  revalidatePath("/immeubles");
  return { ok: true, n: uniques.length };
}

/** Retire la mise en prospection (l'opération, s'il y en a une, reste). */
export async function retirerProspectionDecoupe(ids: string[]): Promise<{ ok: boolean; erreur?: string }> {
  const { compteCourant, estDirection } = await import("@/lib/auth/comptes");
  const moi = await compteCourant();
  const direction = await estDirection();
  for (const id of [...new Set(ids)].slice(0, 500)) {
    if (!direction) {
      const im = await bqOne("bo_immeuble", id).catch(() => null);
      const p = im?.prospection_decoupe as { agent?: string } | undefined;
      if (p?.agent && p.agent !== moi?.agent_id) {
        return { ok: false, erreur: "Seule la direction retire une prospection attribuée à un collègue." };
      }
    }
    await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: id, p_patch: { prospection_decoupe: null } });
  }
  revalidatePath("/decoupe");
  revalidatePath("/immeubles");
  return { ok: true };
}

/**
 * Fait passer un immeuble à une étape du tableau de bord Détail. Depuis « À
 * prospecter », l'opération de découpe naît (à l'agent de la prospection) ;
 * ensuite, seule son étape change, et son statut la suit (écran Opérations).
 */
export async function passerEtapeDetail(immeubleId: string, vers: string): Promise<{ ok: boolean; erreur?: string }> {
  const { estEtapeDetail, statutOperation, prospectionDe } = await import("@/lib/bo/detail-etapes");
  if (!estEtapeDetail(vers)) return { ok: false, erreur: "Étape inconnue." };
  const now = new Date().toISOString();
  const op = await operationDe(immeubleId);
  if (vers === "a_prospecter") {
    if (op) return { ok: false, erreur: "L'opération est ouverte : elle ne revient pas à « À prospecter »." };
    return { ok: true };
  }
  if (!op) {
    const im = await bqOne("bo_immeuble", immeubleId).catch(() => null);
    const p = prospectionDe(im);
    const id = newId();
    await rpc("bo_insert_doc", {
      p_table: "bo_operation",
      p_id: id,
      p_doc: cleanPatch({
        IMMEUBLE: immeubleId,
        statut: statutOperation(vers),
        etape: vers,
        phase: 1,
        agent: p?.agent ?? (typeof im?.AGENT === "string" ? im.AGENT : undefined),
        valeur_bloc: typeof im?.prix_hai === "number" ? im.prix_hai : undefined,
        ouverte_le: now,
        "Created Date": now,
        "Modified Date": now,
      }),
    });
  } else {
    await rpc("bo_patch_doc", {
      p_table: "bo_operation",
      p_id: String(op._id),
      p_patch: { etape: vers, statut: statutOperation(vers), "Modified Date": now },
    });
  }
  revalidatePath("/decoupe");
  revalidatePath(`/bien/${immeubleId}`);
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Estimation de découpe (vente au détail, lot B — MAV, 19/12/26)       */
/* ------------------------------------------------------------------ */

type PdfFabrique = { documentId: string; url: string; path: string; ko: number; nom: string };

/**
 * Garde l'estimation de découpe sur la fiche (`estimation_decoupe` : la grille
 * telle que l'agent l'a arrêtée, le prix en bloc, les frais, les formules),
 * puis fabrique ses deux PDF — l'estimation (grille en dernière page) et la
 * grille seule — rangés au coffre. Rien ne part : l'envoi est un autre geste.
 */
export async function fabriquerEstimationDecoupe(
  immeubleId: string,
  input: unknown,
): Promise<{ ok: true; estimation: PdfFabrique; grille: PdfFabrique } | { ok: false; message: string }> {
  try {
    const { lireGardee } = await import("./estimation-decoupe");
    const { compteCourant } = await import("@/lib/auth/comptes");
    const moi = await compteCourant().catch(() => null);
    const g = lireGardee({ ...(input as Record<string, unknown>), le: new Date().toISOString() });
    if (!g || g.lignes.length === 0) return { ok: false, message: "L'état locatif n'a aucun lot à chiffrer." };
    if (!g.lignes.some((l) => l.prixHai > 0)) return { ok: false, message: "Aucun lot n'a de prix : saisissez au moins un prix." };
    if (!(g.bloc.hai > 0)) return { ok: false, message: "Indiquez le prix de la vente en bloc." };
    await rpc("bo_patch_doc", {
      p_table: "bo_immeuble", p_id: immeubleId,
      p_patch: { estimation_decoupe: { ...g, par: moi?.agent_id || undefined } },
    });
    revalidatePath(`/bien/${immeubleId}`);

    const { pdfDepuisUrl } = await import("./pdf");
    const { headers } = await import("next/headers");
    const h = await headers();
    const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
    if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
    const jour = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
    const horo = Date.now();

    const fabriquer = async (quoi: "estimation" | "grille"): Promise<PdfFabrique> => {
      const pdf = await pdfDepuisUrl(
        `${proto}://${hote}/bien/${immeubleId}/estimation-decoupe/imprimer?nu=1&quoi=${quoi}`,
        h.get("cookie") ?? undefined,
      );
      const nom = quoi === "grille" ? "Grille de prix" : "Estimation de découpe";
      const fichier = quoi === "grille" ? `Grille-de-prix-${jour}.pdf` : `Estimation-decoupe-${jour}.pdf`;
      /* Un nom par fabrication : le coffre sert les fichiers avec un cache
         d'un jour, et une estimation envoyée doit rester telle qu'elle est partie. */
      const path = `estimations-decoupe/${immeubleId}/${horo}-${quoi}.pdf`;
      const up = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/pdf", "x-upsert": "true" },
        body: new Uint8Array(pdf),
      });
      if (!up.ok) throw new Error(`Upload storage ${up.status}: ${(await up.text()).slice(0, 200)}`);
      const docId = newId();
      const now = new Date().toISOString();
      await rpc("bo_insert_doc", {
        p_table: "bo_app_document",
        p_id: docId,
        p_doc: cleanPatch({
          IMMEUBLE: immeubleId, name: nom, file_name: fichier, path, decoupe: quoi,
          format: "application/pdf", size_kB: Math.round(pdf.length / 1024),
          "Created Date": now, "Modified Date": now,
        }),
      });
      return { documentId: docId, url: `/api/photo?s=${encodeURIComponent(path)}`, path, ko: Math.round(pdf.length / 1024), nom: fichier };
    };
    const estimation = await fabriquer("estimation");
    const grille = await fabriquer("grille");
    revalidatePath(`/bien/${immeubleId}`);
    return { ok: true, estimation, grille };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[estimation découpe]", message);
    return { ok: false, message };
  }
}

/**
 * Ce qu'il faut pour écrire au propriétaire depuis l'écran de l'estimation de
 * découpe : l'agent aux commandes et ses messages types, l'adresse et le nom
 * du propriétaire, la signature commune.
 */
export async function contexteEnvoiDecoupe(immeubleId: string) {
  const { contexteRedaction } = await import("./mails-actions");
  const ctx = await contexteRedaction();
  const im = await bqOne("bo_immeuble", immeubleId);
  const proprio = typeof im?.PROPRIETAIRE === "string" ? await bqOne("bo_contact", im.PROPRIETAIRE).catch(() => null) : null;
  const civ = typeof proprio?.["Civilité"] === "string" ? proprio["Civilité"] : "";
  const nom = typeof proprio?.nom === "string" ? proprio.nom.toUpperCase() : "";
  return {
    agent: ctx.agent, modeles: ctx.modeles,
    to: typeof proprio?.email === "string" ? proprio.email : "",
    politesse: civ === "Monsieur" || civ === "Madame" ? `Bonjour ${civ} ${nom},` : "Bonjour,",
    signature: signatureMail({ nom: ctx.agent.nom, tel: ctx.agent.telephone }),
  };
}

/* ------------------------------------------------------------------ */
/* Documents de l'opération de découpe (lot C — MAV, 18-19/12/26)        */
/* ------------------------------------------------------------------ */

/**
 * Le contrat de mission ou les courriers aux locataires, en PDF au coffre
 * (`bo_app_document`, marque `decoupe`). La page imprimée lit la fiche au
 * moment même ; rien d'autre n'est écrit.
 */
export async function fabriquerDocumentOperation(
  immeubleId: string,
  quoi: "contrat" | "courriers" | "offre" | "renotif" | "comparatif",
  /** L'offre au locataire (et sa nouvelle notification) se fabrique lot par lot. */
  lotId?: string,
): Promise<{ ok: true; nom: string; ko: number; path: string } | { ok: false; message: string }> {
  try {
    if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : upload impossible");
    const { pdfDepuisUrl } = await import("./pdf");
    const { headers } = await import("next/headers");
    const h = await headers();
    const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
    const parLot = quoi === "offre" || quoi === "renotif";
    if (parLot && !lotId) throw new Error("Lot manquant pour l'offre au locataire.");
    const route = quoi === "contrat" ? "contrat-mission" : parLot ? "offres-locataires"
      : quoi === "comparatif" ? "comparatif-devis" : "courriers-locataires";
    const lot = parLot ? `&lot=${encodeURIComponent(lotId!)}${quoi === "renotif" ? "&renotif=1" : ""}` : "";
    const pdf = await pdfDepuisUrl(`${proto}://${hote}/bien/${immeubleId}/${route}/imprimer?nu=1${lot}`, h.get("cookie") ?? undefined);
    const jour = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
    let numeroLot = "";
    if (parLot) {
      const l = await bqOne("bo_lot", lotId!).catch(() => null);
      numeroLot = String(l?.numero ?? "").trim();
    }
    const nom = quoi === "contrat" ? "Contrat de mission de structuration"
      : quoi === "comparatif" ? "Comparatif des devis"
      : quoi === "offre" ? `Offre de vente au locataire${numeroLot ? ` — lot ${numeroLot}` : ""}`
      : quoi === "renotif" ? `Nouvelle offre de vente au locataire${numeroLot ? ` — lot ${numeroLot}` : ""}`
      : "Courriers d'information aux locataires";
    const fichier = quoi === "contrat" ? `Contrat-de-mission-${jour}.pdf`
      : quoi === "comparatif" ? `Comparatif-devis-${jour}.pdf`
      : quoi === "offre" ? `Offre-locataire${numeroLot ? `-lot-${numeroLot}` : ""}-${jour}.pdf`
      : quoi === "renotif" ? `Nouvelle-offre-locataire${numeroLot ? `-lot-${numeroLot}` : ""}-${jour}.pdf`
      : `Courriers-locataires-${jour}.pdf`;
    const path = `operations/${immeubleId}/${Date.now()}-${quoi}.pdf`;
    const up = await fetch(`${SB_URL}/storage/v1/object/bo-files/${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/pdf", "x-upsert": "true" },
      body: new Uint8Array(pdf),
    });
    if (!up.ok) throw new Error(`Upload storage ${up.status}: ${(await up.text()).slice(0, 200)}`);
    const now = new Date().toISOString();
    await rpc("bo_insert_doc", {
      p_table: "bo_app_document",
      p_id: newId(),
      p_doc: cleanPatch({
        IMMEUBLE: immeubleId, name: nom, file_name: fichier, path, decoupe: quoi, lot: lotId,
        format: "application/pdf", size_kB: Math.round(pdf.length / 1024),
        "Created Date": now, "Modified Date": now,
      }),
    });
    revalidatePath(`/bien/${immeubleId}`);
    return { ok: true, nom: fichier, ko: Math.round(pdf.length / 1024), path };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[document opération]", message);
    return { ok: false, message };
  }
}

/** Les réglages des courriers aux locataires (intro, intervenants, prix indicatif), gardés sur la fiche. */
export async function enregistrerReglagesCourrier(immeubleId: string, r: {
  intro?: string; prixIndicatif?: boolean;
  geometre?: { nom?: string; tel?: string; email?: string };
  diagnostiqueur?: { nom?: string; tel?: string; email?: string };
}) {
  const propre = (x?: { nom?: string; tel?: string; email?: string }) => x
    ? { nom: x.nom?.trim() || undefined, tel: x.tel?.trim() || undefined, email: x.email?.trim() || undefined }
    : undefined;
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble", p_id: immeubleId,
    p_patch: { courrier_locataires: { intro: r.intro?.trim() || undefined, prixIndicatif: r.prixIndicatif === true, geometre: propre(r.geometre), diagnostiqueur: propre(r.diagnostiqueur) } },
  });
  revalidatePath(`/bien/${immeubleId}`);
}

/**
 * Crée le mandat exclusif de vente par lots de l'immeuble (lot C) : un mandat
 * du registre comme les autres — mandants repris du mandat précédent ou du
 * propriétaire par `createMandat` —, qui porte en plus la grille de
 * l'opération figée (`par_lots`, `grille_lots`), ses totaux comme prix, la
 * charge vendeur (§8.2) et l'exclusivité. Le numéro se réserve ensuite depuis
 * la page du mandat, comme pour tout mandat.
 */
export async function creerMandatParLots(immeubleId: string): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  try {
    const b = await getBien(immeubleId);
    if (!b) throw new Error("Fiche introuvable.");
    const { mandatParLotsEnMemoire } = await import("./operation-documents-serveur");
    const m = mandatParLotsEnMemoire(b);
    if (!(Number(m.prix_hai) > 0)) {
      throw new Error("Aucun lot n'a de prix : enregistrer d'abord l'estimation de découpe, ou les prix retenus de l'état locatif.");
    }
    const id = await createMandat(immeubleId, String(b.im.AGENT ?? ""), { Type: "Vente", Type_personne: "Personne physique" });
    const { date_effet: _d, ...reste } = m;
    await rpc("bo_patch_doc", {
      p_table: "bo_mandat", p_id: id,
      p_patch: cleanPatch({ ...reste, grille_lots_le: new Date().toISOString() }),
    });
    rafraichirMandat(id, immeubleId);
    return { ok: true, id };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Reprend la grille de l'opération sur un mandat par lots encore en rédaction. */
export async function reprendreGrilleMandat(mandatId: string, immeubleId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const m = await bqOne("bo_mandat", mandatId);
    if (!m || m.par_lots !== true) throw new Error("Ce mandat n'est pas un mandat par lots.");
    const { verrou } = await import("@/lib/mandat");
    const motif = verrou(m);
    if (motif) throw new Error(motif);
    const b = await getBien(immeubleId);
    if (!b) throw new Error("Fiche introuvable.");
    const { grilleMandatDeLOperation } = await import("./operation-documents-serveur");
    const g = grilleMandatDeLOperation(b);
    await rpc("bo_patch_doc", {
      p_table: "bo_mandat", p_id: mandatId,
      p_patch: {
        grille_lots: g.lignes, prix_nv: g.totaux.nv, honos_ttc: g.totaux.honos, prix_hai: g.totaux.hai,
        honos_taux: g.taux, Charge_hono: "Vendeur", grille_lots_le: new Date().toISOString(),
      },
    });
    rafraichirMandat(mandatId, immeubleId);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Le suivi d'une offre de vente au locataire (lot C) : prix offert, envoi,
 * réception, réponse, vente — rangé sur la fiche, `offres_locataires[lot]`.
 * Chaque date nouvelle s'ajoute à l'historique de l'offre (journal horodaté).
 */
/**
 * Avant d'accepter une offre sur une fiche de lot (vente au détail) : ce que
 * le droit du locataire demande encore (MAV, 24/12 : « poser une question »).
 * Rien pour une fiche qui n'est pas un lot, ou un lot sans locataire à droit.
 */
export async function avantAcceptationOffre(ficheId: string, offreId: string): Promise<string[]> {
  const fiche = await bqOne("bo_immeuble", ficheId).catch(() => null);
  const parentId = typeof fiche?.lot_de === "string" ? fiche.lot_de : "";
  if (!fiche || !parentId) return [];
  const [parent, offre] = await Promise.all([bqOne("bo_immeuble", parentId).catch(() => null), bqOne("bo_offre", offreId).catch(() => null)]);
  if (!parent) return [];
  const ids = Array.isArray(fiche.lots_origine) ? (fiche.lots_origine as unknown[]).map(String) : [];
  const { lotOccupe } = await import("./estimation-decoupe");
  const { avantAcceptation } = await import("./offre-locataire");
  const lots = (await Promise.all(ids.map((i) => bqOne("bo_lot", i).catch(() => null))))
    .filter((l): l is Record<string, unknown> => !!l)
    .map((l) => ({
      id: String(l._id ?? ""), numero: l.numero !== undefined && l.numero !== null ? String(l.numero) : undefined,
      destination: typeof l.Destination === "string" ? l.Destination : undefined, occupe: lotOccupe(l),
    }));
  const nv = typeof offre?.prix_nv === "number" ? offre.prix_nv : Number(offre?.prix_nv) || undefined;
  return avantAcceptation({
    lots, suivis: parent.offres_locataires, prixNv: nv,
    aujourdHui: new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }),
  });
}

export async function enregistrerOffreLocataire(immeubleId: string, lotId: string, suivi: Record<string, unknown>) {
  const { lireSuivi } = await import("./offre-locataire");
  const im = await bqOne("bo_immeuble", immeubleId);
  if (!im) throw new Error("Fiche introuvable.");
  const toutes = (im.offres_locataires && typeof im.offres_locataires === "object" ? im.offres_locataires : {}) as Record<string, Record<string, unknown>>;
  const avant = lireSuivi(toutes[lotId]);
  const apres = lireSuivi(suivi);
  const historique = Array.isArray(toutes[lotId]?.historique) ? [...(toutes[lotId].historique as unknown[])] : [];
  const par = await agentConnecte();
  const note = (quoi: string) => historique.push({ le: new Date().toISOString(), quoi, par });
  const REP = { acceptee: "acceptée", acceptee_pret: "acceptée avec un prêt", refusee: "refusée" } as const;
  const fr = (iso?: string) => (iso ? iso.split("-").reverse().join("/") : "");
  const MODE = { lrar: "recommandé avec AR", commissaire: "commissaire de justice", main_propre: "remise en main propre" } as const;
  if (apres.prix !== avant.prix) note(`Prix offert : ${apres.prix ? `${apres.prix.toLocaleString("fr-FR")} €` : "celui de la grille"}`);
  if (apres.envoyeeLe !== avant.envoyeeLe && apres.envoyeeLe) note(`Envoyée le ${fr(apres.envoyeeLe)} (${apres.mode ? MODE[apres.mode] : "—"}${apres.reference ? `, ${apres.reference}` : ""})`);
  if (apres.nonRetire && !avant.nonRetire) note("Pli non retiré");
  if (apres.recueLe !== avant.recueLe && apres.recueLe) note(`Reçue le ${fr(apres.recueLe)}`);
  if (apres.reponse !== avant.reponse && apres.reponse) note(`Réponse : ${REP[apres.reponse]}${apres.reponseLe ? ` (envoyée le ${fr(apres.reponseLe)})` : ""}`);
  if (apres.venteLe !== avant.venteLe && apres.venteLe) note(`Vendu au locataire le ${fr(apres.venteLe)}`);
  /* La nouvelle notification (prix ou conditions plus avantageux pour un tiers). */
  const rAv = avant.renotifs ?? [];
  const rAp = apres.renotifs ?? [];
  rAp.forEach((r, i) => {
    const a = rAv[i] ?? {};
    const n = rAp.length > 1 ? ` n° ${i + 1}` : "";
    if (!rAv[i]) note(`Nouvelle offre${n} ouverte${r.prix ? ` à ${r.prix.toLocaleString("fr-FR")} €` : ""}`);
    else if (r.prix !== a.prix && r.prix) note(`Nouvelle offre${n} : prix ${r.prix.toLocaleString("fr-FR")} €`);
    if (r.conditions !== a.conditions && r.conditions) note(`Nouvelle offre${n} : conditions « ${r.conditions} »`);
    if (r.envoyeeLe !== a.envoyeeLe && r.envoyeeLe) note(`Nouvelle offre${n} envoyée le ${fr(r.envoyeeLe)} (${r.mode ? MODE[r.mode] : "—"}${r.reference ? `, ${r.reference}` : ""})`);
    if (r.nonRetire && !a.nonRetire) note(`Nouvelle offre${n} : pli non retiré`);
    if (r.recueLe !== a.recueLe && r.recueLe) note(`Nouvelle offre${n} reçue le ${fr(r.recueLe)}`);
    if (r.reponse !== a.reponse && r.reponse) note(`Nouvelle offre${n} : ${REP[r.reponse]}${r.reponseLe ? ` (envoyée le ${fr(r.reponseLe)})` : ""}`);
    if (r.venteLe !== a.venteLe && r.venteLe) note(`Vendu au locataire le ${fr(r.venteLe)} (nouvelle offre${n})`);
  });
  if (rAp.length < rAv.length) note("Nouvelle offre retirée");
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble", p_id: immeubleId,
    p_patch: { offres_locataires: { ...toutes, [lotId]: cleanPatch({ ...apres, ...(apres.renotifs ? { renotifs: apres.renotifs.map((r) => cleanPatch(r as Record<string, unknown>)) } : {}), historique: historique.slice(-30) }) } },
  });
  revalidatePath(`/bien/${immeubleId}`);
}

/* ------------------------------------------------------------------ */
/* Devis des intervenants (lot C, quatrième tranche — MAV, 21/12)        */
/* ------------------------------------------------------------------ */

/** Les consultations de la fiche, relues sans cache (`devis_operation`). */
async function devisDeLaFiche(immeubleId: string) {
  const { lireDevisOperation } = await import("./devis-operation");
  const im = await bqOne("bo_immeuble", immeubleId);
  if (!im) throw new Error("Fiche introuvable.");
  return { im, d: lireDevisOperation(im.devis_operation) };
}

async function ecrireDevis(immeubleId: string, d: { consultations: unknown[]; conclusions: unknown }) {
  await rpc("bo_patch_doc", {
    p_table: "bo_immeuble", p_id: immeubleId,
    p_patch: { devis_operation: { consultations: d.consultations.map((c) => cleanPatch(c as Record<string, unknown>)), conclusions: d.conclusions } },
  });
  revalidatePath(`/bien/${immeubleId}`);
}

/** Ajoute ou met à jour un intervenant consulté (sans id : un nouveau). */
export async function enregistrerConsultation(immeubleId: string, c: Record<string, unknown>): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  try {
    const { lireConsultation } = await import("./devis-operation");
    const { d } = await devisDeLaFiche(immeubleId);
    const id = String(c.id ?? "").trim() || newId();
    const lue = lireConsultation({ ...c, id });
    if (!lue) throw new Error("Poste inconnu.");
    if (!lue.societe) throw new Error("Le nom de la société manque.");
    const i = d.consultations.findIndex((x) => x.id === id);
    const avant = i >= 0 ? d.consultations[i] : undefined;
    /* Le fichier du devis ne se perd pas quand la fenêtre ne le renvoie pas. */
    const apres = { ...lue, fichier: lue.fichier ?? avant?.fichier };
    const consultations = i >= 0 ? d.consultations.map((x, j) => (j === i ? apres : x)) : [...d.consultations, apres];
    await ecrireDevis(immeubleId, { consultations, conclusions: d.conclusions });
    return { ok: true, id };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export async function supprimerConsultation(immeubleId: string, id: string) {
  const { d } = await devisDeLaFiche(immeubleId);
  await ecrireDevis(immeubleId, { consultations: d.consultations.filter((x) => x.id !== id), conclusions: d.conclusions });
}

/** La demande est partie (e-mail envoyé depuis la fenêtre) : date du jour, « Devis demandé ». */
export async function marquerDemandeEnvoyee(immeubleId: string, id: string) {
  const { d } = await devisDeLaFiche(immeubleId);
  const jour = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  await ecrireDevis(immeubleId, {
    consultations: d.consultations.map((x) => (x.id !== id ? x : {
      ...x, demandeLe: x.demandeLe ?? jour, statut: x.statut === "a_consulter" ? "demande" : x.statut,
    })),
    conclusions: d.conclusions,
  });
}

/** La conclusion d'un poste, imprimée sous le comparatif (vide : la proposition du BO). */
export async function enregistrerConclusionDevis(immeubleId: string, poste: string, c: { titre?: string; texte?: string }) {
  const { d } = await devisDeLaFiche(immeubleId);
  const conclusions = { ...d.conclusions } as Record<string, { titre?: string; texte?: string }>;
  const titre = c.titre?.trim() || undefined;
  const texte = c.texte?.trim() || undefined;
  if (titre || texte) conclusions[poste] = { titre, texte }; else delete conclusions[poste];
  await ecrireDevis(immeubleId, { consultations: d.consultations, conclusions });
}

/**
 * Le devis reçu, déposé au coffre de l'immeuble et rattaché à l'intervenant.
 * Une consultation encore « à consulter » ou « demandée » passe « reçue ».
 */
export async function deposerDevisRecu(immeubleId: string, id: string, fd: FormData): Promise<{ ok: true; nom: string } | { ok: false; message: string }> {
  try {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new Error("Aucun fichier.");
    if (file.size > 25 * 1024 * 1024) throw new Error("Fichier trop lourd (25 Mo au plus).");
    const { posteDe } = await import("./devis-operation");
    const { d } = await devisDeLaFiche(immeubleId);
    const c = d.consultations.find((x) => x.id === id);
    if (!c) throw new Error("Intervenant introuvable.");
    const docId = newId();
    const now = new Date().toISOString();
    const path = `documents/${immeubleId}/devis-${docId}-${safeName(file.name)}`;
    await uploadToBucket(path, file);
    await rpc("bo_insert_doc", {
      p_table: "bo_app_document", p_id: docId,
      p_doc: cleanPatch({
        IMMEUBLE: immeubleId, name: `Devis ${posteDe(c.poste).court.toLowerCase()} — ${c.societe}`, file_name: file.name, path,
        format: file.type, size_kB: Math.round(file.size / 1024), decoupe: "devis", consultation: id,
        "Created Date": now, "Modified Date": now,
      }),
    });
    const jour = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
    await ecrireDevis(immeubleId, {
      consultations: d.consultations.map((x) => (x.id !== id ? x : {
        ...x, fichier: { path, nom: file.name }, recuLe: x.recuLe ?? jour,
        statut: x.statut === "a_consulter" || x.statut === "demande" ? "recu" : x.statut,
      })),
      conclusions: d.conclusions,
    });
    return { ok: true, nom: file.name };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * De quoi écrire aux intervenants : l'agent connecté (sa boîte, sa signature)
 * et la description de l'immeuble tirée de la fiche.
 */
export async function contexteDemandesDevis(immeubleId: string) {
  const { contexteRedaction } = await import("./mails-actions");
  const { decrireImmeuble } = await import("./demandes-devis");
  const { mandantsDeLOperation, mandatDeReference } = await import("./operation-documents-serveur");
  const { nomIndivision, nomMandant } = await import("./contrat-mission");
  const ctx = await contexteRedaction();
  const b = await getBien(immeubleId);
  if (!b) throw new Error("Fiche introuvable.");
  const mandants = mandantsDeLOperation(b);
  const indiv = nomIndivision(mandants);
  const proprietaire = indiv
    ?? (mandants.length === 1
      ? (mandants[0].personne === "morale" ? `la société ${nomMandant(mandants[0])}` : nomMandant(mandants[0]))
      : mandants.length > 1 ? mandants.map(nomMandant).join(" et ") : "son propriétaire");
  const m = mandatDeReference(b);
  const description = decrireImmeuble(b.im, b.lots, {
    cadastre: String(m?.ref_cadastre ?? "").trim() || undefined,
    zonePlu: String(b.im.plu_zone ?? "").trim() || undefined,
    proprietaire, indivisaires: indiv ? mandants.length : undefined,
  });
  return {
    agent: ctx.agent, modeles: ctx.modeles,
    signature: signatureMail({ nom: ctx.agent.nom, tel: ctx.agent.telephone }),
    description,
  };
}

/** Les intervenants déjà consultés sur toutes les opérations (l'annuaire qui grandit). */
export async function annuaireIntervenants() {
  const { annuaire, lireDevisOperation } = await import("./devis-operation");
  if (!SB_KEY) return [];
  const res = await fetch(
    `${SB_URL}/rest/v1/bo_immeuble?select=id,devis:data->devis_operation,ville:data->>adresse_ville&data->devis_operation=not.is.null&limit=500`,
    { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
  );
  if (!res.ok) return [];
  const rows = (await res.json()) as { id: string; devis: unknown; ville: string | null }[];
  return annuaire(rows.map((r) => ({ ville: r.ville ?? "", consultations: lireDevisOperation(r.devis).consultations })));
}

/* ---------- La base des particuliers (vente au détail, MAV 18/12/26) ---------- */

export type SaisieRechercheParticulier = {
  id?: string;
  contactId?: string;
  projet?: "habiter" | "louer";
  types: string[];
  villes: string[];
  departements: string[];
  prixMin?: number; prixMax?: number;
  surfaceMin?: number; surfaceMax?: number;
  chambresMin?: number;
  pasRdc?: boolean; ascenseur?: boolean; dernierEtage?: boolean;
  exterieurs: string[];
  annexes: string[];
  sansTravaux?: boolean;
  accepteLoue?: boolean;
  financement?: "accord" | "comptant";
  commentaire?: string;
};

/**
 * Une recherche de particulier : elle ne reçoit que des fiches de la vente au
 * détail (`correspond`, matching.ts) et n'apparaît que dans les Acquéreurs du
 * mode Détail. Un contact qui n'a ni immeuble ni recherche d'immeuble passe
 * dans la base des particuliers (`particulier` sur la fiche) : aucune
 * campagne, salve d'immeuble ni relance automatique ne lui part. Un acheteur
 * d'immeubles qui cherche aussi un appartement garde sa place dans la base des
 * immeubles.
 */
export async function enregistrerRechercheParticulier(saisie: SaisieRechercheParticulier) {
  if (!saisie.id && !saisie.contactId) throw new Error("Rattachez un contact avant de créer la recherche.");
  const { TYPES_BIEN, EXTERIEURS, ANNEXES } = await import("@/lib/bo/particuliers");
  const parmi = (v: string[], liste: readonly string[]) => v.filter((x) => liste.includes(x));
  const now = new Date().toISOString();
  const id = saisie.id ?? newId();
  const doc = cleanPatch({
    ACHETEUR: saisie.contactId || null,
    particulier: true,
    projet: saisie.projet === "habiter" || saisie.projet === "louer" ? saisie.projet : null,
    types_bien: parmi(saisie.types, TYPES_BIEN.map((t) => t.cle)),
    villes: saisie.villes,
    dpts: saisie.departements,
    prix_min: saisie.prixMin ?? null,
    prix_max: saisie.prixMax ?? null,
    surface_min: saisie.surfaceMin ?? null,
    surface_max: saisie.surfaceMax ?? null,
    chambres_min: typeof saisie.chambresMin === "number" ? Math.max(0, Math.min(4, Math.round(saisie.chambresMin))) : null,
    pas_rdc: saisie.pasRdc === true,
    ascenseur: saisie.ascenseur === true,
    dernier_etage: saisie.dernierEtage === true,
    exterieurs: parmi(saisie.exterieurs, EXTERIEURS),
    annexes: parmi(saisie.annexes, ANNEXES),
    sans_travaux: saisie.sansTravaux === true,
    accepte_loue: saisie.accepteLoue === true,
    financement: saisie.financement === "accord" || saisie.financement === "comptant" ? saisie.financement : null,
    commentaire: saisie.commentaire?.trim() || null,
    /* Un lot reste un lot : la case des acheteurs d'immeubles ne sert pas ici. */
    ok_lots: true,
    date_modif: now,
    "Modified Date": now,
  });
  if (saisie.id) {
    await rpc("bo_patch_doc", { p_table: "bo_recherche", p_id: id, p_patch: doc });
  } else {
    const moi = await agentConnecte();
    await rpc("bo_insert_doc", {
      p_table: "bo_recherche",
      p_id: id,
      p_doc: { ...doc, agent: false, SUIVI: moi ?? null, source: "Saisie", archived: false, standby: false, "Created Date": now },
    });
    const cid = saisie.contactId!;
    await rpc("bo_append_ref", { p_table: "bo_contact", p_id: cid, p_key: "RECHERCHEs", p_value: id }).catch(() => undefined);
    await classerParticulier(cid).catch(() => undefined);
  }
  revalidatePath("/decoupe/acquereurs");
  revalidatePath("/recherches");
  return { id, creation: !saisie.id };
}

/** Le contact passe dans la base des particuliers s'il n'a rien à faire dans
 *  celle des immeubles : ni immeuble, ni recherche d'immeuble. */
async function classerParticulier(contactId: string) {
  const { fetchAll } = await import("@/lib/bubble/server");
  const c = await bqOne("bo_contact", contactId).catch(() => null);
  if (!c || c.particulier === true) return;
  if (Array.isArray(c.IMMEUBLES) && c.IMMEUBLES.length) return;
  const rechs = await fetchAll("recherche", [{ key: "ACHETEUR", constraint_type: "equals", value: contactId }], 50, undefined, ["particulier"]);
  if (rechs.some((r) => r.particulier !== true)) return;
  await rpc("bo_patch_doc", { p_table: "bo_contact", p_id: contactId, p_patch: { particulier: true, particulier_le: new Date().toISOString() } });
  revalidatePath(`/contact/${contactId}`);
}

/** Mettre un contact dans la base des particuliers, ou l'en sortir (fiche contact). */
export async function basculerParticulier(contactId: string, oui: boolean) {
  await rpc("bo_patch_doc", {
    p_table: "bo_contact", p_id: contactId,
    p_patch: { particulier: oui, particulier_le: new Date().toISOString() },
  });
  revalidatePath(`/contact/${contactId}`);
  revalidatePath("/contacts");
  revalidatePath("/decoupe/acquereurs");
}

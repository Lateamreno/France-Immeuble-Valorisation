"use server";

// Les relances — la partie qui lit et qui écrit.
//
// Les règles sont dans lib/bo/relances.ts, sans réseau et testées. Ici on va
// chercher les lignes et on repose les marques.
//
// Doctrine §7.1, inchangée : l'application PRÉPARE, l'agent ENVOIE. Rien ne
// part d'ici. « Marquer relancé » se pose APRÈS l'envoi, à la main, et c'est
// volontaire : marquer avant reviendrait à effacer de la liste des gens à qui
// on n'a rien écrit.

import { revalidatePath } from "next/cache";
import { MOTIF_OFFRE_DEPOSEE, cleSuite, couplesAvecOffre } from "./proposition-suites";
import {
  FENETRE_DEFAUT, JOURS_RELANCE, PLAFOND_RELANCES, aRelancer, grouperParClient, joursDepuis, motifHorsRelance,
  type BilanRelances, type PropositionRelance,
} from "./relances";
import { invaliderTable } from "@/lib/bo/cache-tables";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;


const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/**
 * Lit une table du miroir, en pages.
 *
 * PostgREST plafonne une réponse à 1 000 lignes quoi qu'on demande dans
 * `limit` : un `limit=4000` rend mille lignes sans le dire, et l'écran affiche
 * alors une liste tronquée qui a l'air complète. On pagine donc à l'en-tête
 * `Range` jusqu'à ce qu'une page revienne incomplète.
 */
const PAGE = 1000;

async function pgBrut(chemin: string, plafond = 4000): Promise<Record<string, unknown>[]> {
  if (!SB_KEY) return [];
  const out: Record<string, unknown>[] = [];
  for (let d = 0; d < plafond; d += PAGE) {
    const f = Math.min(d + PAGE, plafond) - 1;
    const res = await fetch(`${SB_URL}/rest/v1/${chemin}`, {
      headers: {
        apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`,
        Range: `${d}-${f}`, "Range-Unit": "items",
      },
      cache: "no-store",
    });
    if (!res.ok) break;
    const rows = (await res.json()) as Record<string, unknown>[];
    out.push(...rows);
    if (rows.length < f - d + 1) break;
  }
  return out;
}

/** Les documents `data` d'une table du miroir, paginés. */
async function pg(chemin: string, plafond = 4000): Promise<Record<string, unknown>[]> {
  const rows = await pgBrut(chemin, plafond);
  return rows.map((r) => r.data as Record<string, unknown>).filter(Boolean);
}

/** Le nombre exact de lignes que rend une requête, sans les rapatrier. */
async function compter(chemin: string): Promise<number> {
  if (!SB_KEY) return 0;
  const res = await fetch(`${SB_URL}/rest/v1/${chemin}`, {
    headers: {
      apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`,
      Prefer: "count=exact", Range: "0-0",
    },
    cache: "no-store",
  });
  if (!res.ok) return 0;
  const n = Number(res.headers.get("content-range")?.split("/")[1]);
  return Number.isFinite(n) ? n : 0;
}

async function rpc(fn: string, args: Record<string, unknown>) {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : écriture impossible");
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Écriture Supabase ${res.status} : ${(await res.text()).slice(0, 200)}`);
  /* Sans cela, la cloche écrivait bien la coupure mais l'écran restait sur
     l'ancienne version cinq minutes (MAV, 16/11). */
  invaliderTable(args.p_table);
}

/** La date de référence d'une proposition : le dernier geste connu. */
const dernierGeste = (p: Record<string, unknown>) =>
  S(p.date_last_relance) ?? S(p.date_envoi) ?? S(p["Created Date"]);

function versRelance(p: Record<string, unknown>, nom: string, horsVente?: string): PropositionRelance {
  return {
    horsVente,
    id: String(p._id),
    immeubleId: String(p.IMMEUBLE ?? ""),
    contactId: S(p.ACHETEUR),
    nom,
    email: S(p.mail_adresse),
    statut: String(p.Statut ?? ""),
    depuis: dernierGeste(p),
    stop: p.stop_relances_yn === true,
    commentaire: S(p.commentaire),
  };
}

/**
 * Qui faut-il relancer aujourd'hui, et sur quoi.
 *
 * Le regroupement PAR CLIENT est le cœur du sujet : un acquéreur à qui l'on
 * doit trois relances reçoit un e-mail, pas trois.
 */
export async function relancesDues(
  jours = JOURS_RELANCE,
  fenetre = FENETRE_DEFAUT,
  /** Ces biens seulement (la fenêtre « Relancer » d'un agent) : la lecture
   *  passe de quatorze secondes à une ou deux, et l'arriéré n'est pas compté. */
  seulement?: string[],
): Promise<BilanRelances> {
  const maintenant = Date.now();
  const borne = new Date(maintenant - fenetre * 86400000).toISOString();

  /* On filtre côté base : 27 000 propositions ne transitent pas par le serveur
     applicatif pour en garder 1 200. Le tri fin (statuts clos, coupures) se
     refait ensuite en mémoire — la base ne connaît pas nos règles. */
  const q = [
    "bo_proposition?select=data",
    "data->>Statut=eq." + encodeURIComponent("Envoyée"),
    "data->>stop_relances_yn=not.eq.true",
    "data->>ACHETEUR=not.is.null",
    `or=(data->>date_last_relance.gte.${borne},data->>date_envoi.gte.${borne})`,
    ...(seulement ? [`data->>IMMEUBLE=in.${encodeURIComponent(`(${seulement.map((x) => `"${x.replace(/"/g, "")}"`).join(",")})`)}`] : []),
    "order=id",
  ].join("&");
  const brutes = seulement && !seulement.length ? [] : await pg(q, 6000);

  /* Les contacts et les immeubles, en une passe chacun. */
  const contactIds = [...new Set(brutes.map((p) => String(p.ACHETEUR ?? "")).filter(Boolean))];
  const immeubleIds = [...new Set(brutes.map((p) => String(p.IMMEUBLE ?? "")).filter(Boolean))];
  const { derniersDossiers } = await import("./piece-dossier");
  const { lienDuDossier, urlPdfDossier, nomPdfDossier } = await import("./lien-dossier");
  const { resumeDepuisDoc, objetDepuisDoc } = await import("./resume-immeuble");
  const { sourcePdfDossier } = await import("./piece-dossier");
  const [contacts, immeubles, dossiers] = await Promise.all([
    parPaquets("bo_contact", contactIds),
    parPaquets("bo_immeuble", immeubleIds),
    derniersDossiers(immeubleIds),
  ]);

  const nomDe = (id: string) => {
    const c = contacts.get(id);
    if (!c) return "Acquéreur";
    return `${S(c["prénom"]) ?? ""} ${S(c.nom) ?? ""}`.trim() || S(c.email) || "Acquéreur";
  };
  const libelles = new Map(
    [...immeubles.entries()].map(([id, im]) => [
      id,
      {
        libelle: [
          S(im.adresse_ville) ? `${S(im.adresse_ville)}${S(im.adresse_zipcode) ? ` (${S(im.adresse_zipcode)})` : ""}` : undefined,
          [S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" ") || undefined,
        ].filter(Boolean).join(" — ") || "Immeuble",
        prix: typeof im.prix_hai === "number"
          ? `${Math.round(im.prix_hai as number).toLocaleString("fr-FR")} €`
          : undefined,
        /* Les chiffres du dossier qui part (MAV, 03/11), pas ceux de la fiche. */
        resume: resumeDepuisDoc(im, { dossier: dossiers.get(id) }),
        court: objetDepuisDoc(im, dossiers.get(id)),
        /* Le lien transfer.it du dernier dossier et sa date (MAV, 28/09), et
           si ce dossier a un PDF à joindre. */
        ...(() => {
          const d = dossiers.get(id);
          const l = lienDuDossier(d);
          return {
            lien: l?.url, lienPerime: l?.aRemplacer, lienExpireLe: l?.expireLe,
            sansPdf: !d || !sourcePdfDossier(d),
            dossierId: d ? String(d._id ?? "") || undefined : undefined,
            dossierVersion: d && Number(d.version) > 0 ? Number(d.version) : undefined,
            pdf: urlPdfDossier(d),
            pdfNom: d ? nomPdfDossier(S(im.adresse_ville), d.version) : undefined,
          };
        })(),
      },
    ]),
  );

  /* Un immeuble archivé, vendu ou retiré sort de la relance (MAV, 25/09) ;
     un contact supprimé aussi (MAV, 23/11). */
  const offres = await offresDeposees();
  const props = brutes.filter((p) => contacts.get(String(p.ACHETEUR ?? ""))?.archived !== true).map((p) => versRelance(
    p, nomDe(String(p.ACHETEUR ?? "")),
    motifHorsRelance(immeubles.get(String(p.IMMEUBLE ?? "")))
      ?? (offres.has(cleSuite(String(p.ACHETEUR ?? ""), String(p.IMMEUBLE ?? ""))) ? MOTIF_OFFRE_DEPOSEE : undefined),
  ));
  const clients = grouperParClient(props, libelles, maintenant, jours);

  /* Ce que la fenêtre laisse dehors. On le compte plutôt que de le taire :
     l'agent doit savoir qu'il existe un arriéré, et de quelle taille. */
  const horsFenetre = seulement ? { propositions: 0, clients: 0 } : await compterHorsFenetre(borne);

  return { clients, horsFenetre, jours, fenetre };
}

/**
 * Les couples contact + immeuble qui ont une offre (MAV, 24/11 : « dès qu'il
 * fait une offre il est décoché des relances automatiques »). Deux cents
 * offres en tout : on les lit d'un coup, ou celles d'un seul bien.
 */
async function offresDeposees(immeubleId?: string): Promise<Set<string>> {
  const filtre = immeubleId ? `&data=cs.${encodeURIComponent(JSON.stringify({ IMMEUBLEs: [immeubleId] }))}` : "";
  return couplesAvecOffre(await pg(`bo_offre?select=data${filtre}&order=id`, 4000));
}

async function parPaquets(table: string, ids: string[]) {
  const out = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < ids.length; i += 200) {
    const lot = ids.slice(i, i + 200);
    const filtre = `(${lot.map((x) => `"${x.replace(/"/g, "")}"`).join(",")})`;
    const rows = await pg(`${table}?select=data&id=in.${encodeURIComponent(filtre)}`, 200);
    for (const r of rows) out.set(String(r._id), r);
  }
  return out;
}

/**
 * L'arriéré : ce que la fenêtre laisse dehors.
 *
 * Le nombre de propositions se demande à la base (`count=exact`) plutôt que de
 * rapatrier quinze mille lignes pour les compter ici. Le nombre d'acquéreurs
 * distincts, lui, se calcule bien sur les lignes — mais on n'en tire que
 * l'identifiant, pas le document entier.
 */
async function compterHorsFenetre(borne: string) {
  if (!SB_KEY) return { propositions: 0, clients: 0 };
  /* L'arriéré, c'est exactement la NÉGATION du filtre de fenêtre : une
     proposition encore ouverte dont le dernier geste — relance ou envoi —
     précède la borne. Le premier jet ne prenait que celles jamais relancées et
     rendait zéro : la plupart des vieux dossiers ONT été relancés, il y a trois
     ans. Une bannière d'arriéré qui affiche zéro est pire qu'absente. */
  const filtres = [
    "data->>Statut=eq." + encodeURIComponent("Envoyée"),
    "data->>stop_relances_yn=not.eq.true",
    "data->>ACHETEUR=not.is.null",
    `not.or=(data->>date_last_relance.gte.${borne},data->>date_envoi.gte.${borne})`,
  ].join("&");
  const propositions = await compter(`bo_proposition?select=id&${filtres}`);

  /* Le nombre d'acquéreurs distincts demande les lignes — mais seulement leur
     identifiant, et en pages tirées ensemble : dix-sept mille lignes à la
     queue leu leu feraient attendre l'écran pour une bannière. */
  const chemin = `bo_proposition?select=a:data->>ACHETEUR&${filtres}&order=id`;
  const pages = Math.min(Math.ceil(propositions / PAGE), 30);
  const lots = await Promise.all(
    Array.from({ length: pages }, (_, i) =>
      fetch(`${SB_URL}/rest/v1/${chemin}`, {
        headers: {
          apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`,
          Range: `${i * PAGE}-${(i + 1) * PAGE - 1}`, "Range-Unit": "items",
        },
        cache: "no-store",
      }).then((r) => (r.ok ? (r.json() as Promise<{ a?: string }[]>) : [])).catch(() => [])),
  );
  const vus = new Set<string>();
  for (const lot of lots) for (const r of lot) if (r.a) vus.add(r.a);
  return { propositions, clients: vus.size };
}

/* --------------------------------------------------------- Écritures */

/** Marque un lot de propositions comme relancées aujourd'hui. */
export async function marquerRelances(propositionIds: string[], chemins: string[] = []) {
  const now = new Date().toISOString();
  let n = 0;
  for (const id of propositionIds) {
    try {
      await rpc("bo_patch_doc", {
        p_table: "bo_proposition",
        p_id: id,
        p_patch: { date_last_relance: now, date_modif: now, "Modified Date": now },
      });
      n++;
    } catch {
      /* Une ligne qui résiste n'annule pas les autres : le contraire laisserait
         la moitié d'une relance marquée sans qu'on sache laquelle. */
    }
  }
  revalidatePath("/relances");
  revalidatePath("/propositions");
  for (const c of chemins) revalidatePath(c);
  return { marquees: n, total: propositionIds.length };
}

/**
 * Envoie les relances préparées, une personne après l'autre.
 *
 * MAV : « faut qu'on puisse relancer toutes les personnes à relancer en même
 * temps. » C'est ce bouton — mais l'envoi reste un geste d'agent : l'écran a
 * listé les destinataires, montré chaque message, et c'est un clic explicite
 * qui déclenche la salve (doctrine §7.1). Rien ne part tout seul.
 *
 * Séquentiel et espacé, comme les salves : une rafale de connexions sur la
 * même boîte se fait limiter aussi sûrement qu'un volume excessif. Un échec
 * n'arrête pas les suivants et n'est jamais marqué relancé — sinon la personne
 * disparaîtrait de la liste sans avoir rien reçu.
 */
export async function envoyerRelances(
  envois: import("./relances-file").EnvoiMail[],
  agentId?: string,
  repondreA?: string,
  /** Pages à rafraîchir en plus (la fiche contact d'où part la relance). */
  chemins: string[] = [],
  /**
   * La relance GROUPÉE part par le relais SendGrid (MAV, 29/09 : « option
   * SendGrid ») : sous l'adresse agence de l'agent, réponse vers lui, sans
   * toucher à la boîte OVH ni à son plafond. `salveId` est la ligne
   * `fi_salve` ouverte pour cette salve : elle porte le compte, et c'est par
   * elle que le plafond du jour la voit. La relance d'UNE personne reste sur
   * la boîte de l'agent : c'est une conversation.
   */
  options: {
    voie?: "boite" | "masse"; salveId?: string; avant?: { envoyes: number; echecs: number };
    /** Une salve des relances automatiques (CLAUDE.md §7.7) : chaque personne
     *  est revérifiée juste avant son e-mail, et la règle du lien est celle de
     *  la relance groupée. */
    auto?: boolean;
  } = {},
) {
  const mail = await import("@/lib/bo/mail");
  const { envoyerPourAgent } = mail;
  const parRelais = options.voie === "masse";
  if (parRelais && !mail.masseConfiguree()) {
    throw new Error("Route d'envoi en masse (SendGrid) non configurée : la relance groupée ne peut pas partir.");
  }
  if (!parRelais && !(await mail.envoiPossible(agentId))) {
    throw new Error(
      "Aucune boîte d'envoi n'est branchée : les messages ne peuvent pas partir. "
      + "Utilisez « Ouvrir dans le client mail » en attendant.",
    );
  }
  /* Par le relais : l'expéditeur est l'agent, sous son adresse agence, et le
     plafond du jour (tous envois de masse confondus) se vérifie AVANT le lot. */
  let agentMasse: { nom?: string; email?: string } = {};
  if (parRelais) {
    agentMasse = await agentExpediteur(agentId);
    const { quotaDuJour } = await import("./mails-actions");
    const q = await quotaDuJour();
    if (q.envoyes + envois.length > q.plafond) {
      throw new Error(
        `Plafond du jour : ${q.envoyes} message${q.envoyes > 1 ? "s" : ""} déjà parti${q.envoyes > 1 ? "s" : ""} sur ${q.plafond}, `
        + `il en reste ${q.reste}. Reprenez demain.`,
      );
    }
  }
  const lot = envois.slice(0, PLAFOND_RELANCES);
  const now = new Date().toISOString();
  const journal: string[] = [];
  let envoyes = 0;
  let echecs = 0;

  /* MAV (28/09) : « je veux qu'il y ait toujours une pièce jointe physique ».
     Le dernier dossier de chaque immeuble est lu UNE fois pour toute la salve,
     puis joint à chaque relance qui parle de cet immeuble. Un dossier sans PDF
     est signalé dans le journal, il n'arrête pas l'envoi. */
  const { derniersDossiers, lirePiece, nomPieceDossier, sourcePdfDossier } = await import("./piece-dossier");
  /* Un envoi qui n'annonce pas ses immeubles (relance directe depuis une
     carte) les retrouve par ses propositions : sans ça, il partait sans PDF
     et sans contrôle du lien (vu le 28/09 sur Sens). */
  /* Les propositions du lot, lues une fois : leurs immeubles, leur compteur
     de relances (« n relances sans réponse », MAV 04/12) et, pour une relance
     automatique, leur état juste avant l'envoi. */
  const props = await parPaquets("bo_proposition", [...new Set(lot.flatMap((e) => e.propositionIds))])
    .catch(() => new Map<string, Record<string, unknown>>());
  const sansImmeubles = lot.filter((e) => !e.immeubleIds?.length);
  if (sansImmeubles.length) {
    for (const e of sansImmeubles) {
      e.immeubleIds = [...new Set(e.propositionIds.map((id) => S(props.get(id)?.IMMEUBLE) ?? "").filter(Boolean))];
    }
  }
  const tousImmeubles = [...new Set(lot.flatMap((e) => e.immeubleIds ?? []))];
  const dossiers = await derniersDossiers(tousImmeubles);
  const pieces = new Map<string, { nom: string; contenu: Buffer; type: string }>();
  for (const imId of tousImmeubles) {
    const d = dossiers.get(imId);
    const src = d ? sourcePdfDossier(d) : null;
    if (!d || !src) { journal.push(`Immeuble ${imId} : aucun PDF de dossier à joindre.`); continue; }
    const r = await lirePiece({ nom: nomPieceDossier(S(d.ville) ?? undefined, d.version), ...src });
    if (r.ok) pieces.set(imId, r.piece);
    else journal.push(`Immeuble ${imId} : ${r.message}`);
  }

  /* Le lien transfer.it est OBLIGATOIRE (MAV, 28/09 : « de telle façon qu'on
     envoie toujours un lien ») : un immeuble sans lien valable retient la
     relance, et le journal dit où le poser. Contrôle côté serveur, pas
     seulement à l'écran. */
  const { lienDuDossier } = await import("./lien-dossier");
  const sansLien = new Set(tousImmeubles.filter((id) => { const l = lienDuDossier(dossiers.get(id)); return !l || l.aRemplacer; }));

  /* Un envoi : le message, puis le marquage de ses propositions (en
     parallèle, une écriture par ligne). Rend la ligne de journal s'il a
     échoué — rien n'est marqué relancé dans ce cas. */
  /* Les fichiers ajoutés à la main (MAV, 08/12) : lus une fois par lot de
     pièces, quel que soit le nombre de destinataires. */
  const { lirePiecesJointes } = await import("./pieces-jointes");
  const ajoutsLus = new Map<string, ReturnType<typeof lirePiecesJointes>>();
  const unEnvoi = async (e: (typeof lot)[number]): Promise<string | null | { retenu: string }> => {
    /* Revirement de MAV (retour #642, 26/11) : « c'est pas obligé de mettre
       le lien si on envoie le dossier. Donc m'empêche pas de relancer pour
       cela. » La relance d'UNE personne part donc dès que le PDF du dossier
       est joint ; elle n'est retenue que s'il n'y a ni lien valable ni PDF.
       La relance groupée garde la règle du 28/09 : toujours un lien. */
    const individuelle = envois.length === 1 && !options.auto;
    /* Relance automatique : jamais à quelqu'un qui a répondu, même la nuit
       d'avant (MAV, 04/12). Elle est retenue, pas comptée en échec : la
       personne attend dans la fenêtre « Relancer ». */
    if (options.auto) {
      const { raisonDeSeTaire } = await import("./relances-auto-serveur");
      const docs = e.propositionIds.map((id) => props.get(id)).filter((p): p is Record<string, unknown> => !!p);
      const contact = (await parPaquets("bo_contact", [e.contactId]).catch(() => new Map<string, Record<string, unknown>>())).get(e.contactId);
      const raison = contact?.archived === true ? "contact supprimé"
        : contact?.particulier === true ? "base des particuliers"
        : await raisonDeSeTaire(e, docs).catch(() => "vérification des réponses impossible");
      if (raison) return { retenu: `${e.email} : ${raison} — pas de relance automatique.` };
    }
    const bloques = (e.immeubleIds ?? []).filter((id) => sansLien.has(id) && !(individuelle && pieces.has(id)));
    if (bloques.length) {
      return individuelle
        ? `${e.email} : ni lien transfer.it valable ni PDF de dossier à joindre sur ${bloques.length > 1 ? "des dossiers" : "le dossier"} — à poser sur la fiche (Dossiers).`
        : `${e.email} : pas de lien transfer.it valable sur ${bloques.length > 1 ? "des dossiers" : "le dossier"} — à poser sur la fiche (Dossiers).`;
    }
    try {
      /* MAV, 16/11 : « j'ai reçu un retour à l'une de mes relances et je le
         vois pas dans mes notifs ». La relance partait sans jeton : sa
         réponse ne citait rien que la relève reconnaisse, et restait « à
         choisir ». Elle porte désormais le sien, comme une estimation. */
      const { nouveauJeton, messageIdDuJeton } = await import("./rattachement");
      const jeton = nouveauJeton();
      /* MAV, 17/12 : la relance hebdomadaire réunit tous les dossiers d'une
         personne ; avec un PDF par dossier, l'e-mail pèserait des dizaines de
         mégaoctets. Groupée et automatique : les liens transfer.it seuls. */
      const sansPdf = !!e.auto && (e.immeubleIds?.length ?? 0) > 1;
      const attachments = (sansPdf ? [] : e.immeubleIds ?? [])
        .map((id) => pieces.get(id))
        .filter((p): p is { nom: string; contenu: Buffer; type: string } => !!p)
        .map((p) => ({ filename: p.nom, content: p.contenu, contentType: p.type }));
      if (e.ajouts?.length) {
        const cle = e.ajouts.map((p) => p.path).join("|");
        if (!ajoutsLus.has(cle)) ajoutsLus.set(cle, lirePiecesJointes(e.ajouts, e.immeubleIds ?? []));
        const r = await ajoutsLus.get(cle)!;
        if (!r.ok) return `E-mail ${e.email} : ${r.message}`;
        attachments.push(...r.attachments);
      }
      if (parRelais) {
        await mail.envoyerEnMasse({
          to: e.email, subject: e.objet, text: e.corps,
          replyTo: repondreA ?? agentMasse.email, agent: agentMasse,
          messageId: messageIdDuJeton(jeton, mail.domaineMasse(agentMasse)),
          pieces: attachments.length ? attachments.map((a) => ({ nom: a.filename, contenu: a.content, type: a.contentType })) : undefined,
        });
      } else {
        await envoyerPourAgent(agentId, {
          to: e.email, subject: e.objet, text: e.corps, replyTo: repondreA,
          messageIdPour: (domaine) => messageIdDuJeton(jeton, domaine),
          attachments: attachments.length ? attachments : undefined,
          /* Retour #479 : une relance n'est pas de la correspondance.
             Revirement de MAV le 19/11 : la relance d'UNE personne en est —
             il la retrouve dans ses envoyés, et elle part de sa boîte ou pas
             du tout. La relance groupée reste sans copie. */
          copieEnvoyes: envois.length === 1,
          boiteObligatoire: envois.length === 1,
        });
      }
      const { relancesFaites } = await import("./relances-auto");
      await Promise.all(e.propositionIds.map((id) => {
        const avant = props.get(id) ?? {};
        const n = relancesFaites(avant) + 1;
        /* Ce qui est parti et quand, sur la proposition (MAV, 04/12 : « il
           faut qu'il y ait tout dans le suivi pour que je sache ce qu'on a
           envoyé et quand »). Dix dernières au plus. */
        const historique = Array.isArray(avant.relances) ? (avant.relances as unknown[]) : [];
        return rpc("bo_patch_doc", {
          p_table: "bo_proposition",
          p_id: id,
          p_patch: {
            date_last_relance: now, mail_relance_le: now, date_modif: now, "Modified Date": now,
            /* Ce que la relève cherchera dans la réponse : le jeton, et l'objet
               à défaut (une messagerie qui perd l'In-Reply-To). */
            relance_jeton: jeton, relance_objet: e.objet,
            /* Le numéro du dossier dans la liste d'une relance groupée (MAV,
               17/12) : la réponse qui le cite est rattachée au bon bien. */
            relance_rang: (e.immeubleIds?.length ?? 0) > 1 ? (e.immeubleIds!.indexOf(String(avant.IMMEUBLE ?? "")) + 1) || null : null,
            relances_n: n,
            relances: [...historique, { le: now, n, objet: e.objet, auto: !!e.auto, ...(e.auto ? { genre: e.auto.genre } : {}) }].slice(-10),
            ...(e.auto ? { relance_auto_le: now } : {}),
          },
        }).catch(() => {});
      }));
      return null;
    } catch (err) {
      return `E-mail ${e.email} : ${err instanceof Error ? err.message : "échec d'envoi"}`;
    }
  };

  /* Par le relais : quatre à la fois, sur les quatre connexions du relais
     (MAV, 05/10 : une seule, et 2,5 s par message). Par la boîte de l'agent :
     un par un, espacés — c'est une boîte OVH, pas un relais. */
  const { parGroupes } = await import("./piece-dossier");
  const resultats = parRelais
    ? await parGroupes(lot, 4, unEnvoi)
    : await (async () => {
      const out: (string | null | { retenu: string })[] = [];
      for (const e of lot) { out.push(await unEnvoi(e)); await new Promise((r) => setTimeout(r, 400)); }
      return out;
    })();
  let retenus = 0;
  for (const r of resultats) {
    if (r === null) envoyes++;
    else if (typeof r === "object") { retenus++; journal.push(r.retenu); }
    else { echecs++; journal.push(r); }
  }

  /* Le compte de la salve, sur sa ligne : c'est elle que lit le journal des
     salves (Mails › Salves) et le plafond du jour. */
  if (options.salveId) {
    const avant = options.avant ?? { envoyes: 0, echecs: 0 };
    await ecrireFi("fi_salve", "PATCH", {
      envoyes: avant.envoyes + envoyes, echecs: avant.echecs + echecs,
      journal: journal.slice(0, 50), envoye_at: new Date().toISOString(),
    }, `id=eq.${encodeURIComponent(options.salveId)}`).catch(() => undefined);
  }

  revalidatePath("/relances");
  revalidatePath("/propositions");
  for (const c of chemins) revalidatePath(c);
  return { envoyes, echecs, retenus, journal, restants: Math.max(0, envois.length - lot.length) };
}

/** L'agent tel qu'il signe une salve : nom affiché et adresse (le Reply-To). */
async function agentExpediteur(agentId?: string): Promise<{ nom?: string; email?: string }> {
  if (!agentId) return {};
  const { getAgentFiche } = await import("@/lib/bubble/server");
  const a = await getAgentFiche(agentId).catch(() => null);
  if (!a) return {};
  return {
    nom: [a["prénom"], a.nom].filter(Boolean).join(" ").trim() || undefined,
    email: typeof a.email === "string" && a.email.includes("@") ? a.email : undefined,
  };
}

/** Écrit dans nos tables `fi_*` (jamais dans le miroir `bo_*`). */
async function ecrireFi(table: string, methode: "POST" | "PATCH", corps: Record<string, unknown>, filtre = "") {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : écriture impossible");
  const res = await fetch(`${SB_URL}/rest/v1/${table}${filtre ? `?${filtre}` : ""}`, {
    method: methode,
    headers: {
      apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": "application/json", Prefer: "return=representation",
    },
    body: JSON.stringify(corps),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Écriture ${table} ${res.status} : ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as Record<string, unknown>[];
}

/**
 * Le récapitulatif d'une salve de relances, dans la boîte de l'agent (MAV,
 * 29/09 : « ok pour un récap à la fin de chaque salve »). C'est sa trace :
 * les relances groupées partent par le relais, elles ne sont pas dans ses
 * « Envoyés ». Part de sa boîte vers lui-même ; à défaut, par le relais.
 * Rend l'adresse servie, ou la raison de l'échec.
 */
export async function recapSalveRelances(r: {
  titre: string; agentId?: string; voie: "masse" | "boite"; expediteur?: string;
  objet: string; corps: string;
  mails: { fait: number; total: number; echecs: number };
  sms: { fait: number; total: number; echecs: number };
  journal: string[];
  destinataires: string[];
  arretee?: boolean;
  smsTexte?: string;
  /** Envoi différé (ISO) : les e-mails sont confiés à SendGrid, ils partiront à cette heure-là. */
  programmePour?: string;
  /** Les RCS de la commercialisation, programmés ou partis (MAV, 09/11). */
  rcs?: { etat: "programme" | "parti" | "echec"; quand?: string; numeros: number; texte?: string; repli?: string; erreur?: string };
  /**
   * Relances automatiques (MAV, 18/12 : « envoie le récap aux commerciaux et
   * à moi-même, avec les adresses e-mail et le message de ce que tu envoies ») :
   * chaque message distinct et ses destinataires, à la place du seul premier.
   */
  messages?: { objet: string; corps: string; destinataires: string[] }[];
  /** Une copie du récapitulatif à ces adresses (MAV pour les relances automatiques). */
  copieA?: string[];
}): Promise<{ ok: boolean; adresse?: string; message?: string }> {
  const mail = await import("@/lib/bo/mail");
  const adresse = await mail.adresseCopieCachee(r.agentId);
  if (!adresse) return { ok: false, message: "aucune adresse pour le récapitulatif (MAIL_COPIE ou boîte de l'agent)" };
  const quand = new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" });
  const pl = (n: number, m: string) => `${n} ${m}${n > 1 ? "s" : ""}`;
  /* MAV (09/11) : un récapitulatif d'envoi PROGRAMMÉ disait « salve terminée,
     76 / 76 e-mails envoyés, pas de SMS » la veille au soir, alors que rien
     n'était parti et que 68 RCS attendaient la même heure. Il dit maintenant
     ce qui est programmé, pour quand, et ce qui attend côté RCS. */
  const date = (iso?: string) => iso
    ? new Date(iso).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" })
    : "";
  const differe = !!r.programmePour && Date.parse(r.programmePour) > Date.now() - 60_000;
  const etat = r.arretee ? "arrêtée avant la fin" : differe ? `programmée pour le ${date(r.programmePour)}` : "terminée";
  const bilanMails = r.mails.total
    ? differe
      ? `${r.mails.fait} / ${r.mails.total} e-mail${r.mails.total > 1 ? "s" : ""} programmé${r.mails.fait > 1 ? "s" : ""} pour le ${date(r.programmePour)} (confiés à SendGrid, ils partiront à cette heure-là)${r.mails.echecs ? ` · ${pl(r.mails.echecs, "échec")}` : ""}`
      : `${r.mails.fait} / ${r.mails.total} e-mail${r.mails.total > 1 ? "s" : ""} envoyé${r.mails.fait > 1 ? "s" : ""}${r.mails.echecs ? ` · ${pl(r.mails.echecs, "échec")}` : ""}`
    : "pas d'e-mail";
  const bilanSms = r.sms.total ? `${r.sms.fait} / ${r.sms.total} SMS envoyé${r.sms.fait > 1 ? "s" : ""}${r.sms.echecs ? ` · ${pl(r.sms.echecs, "échec")}` : ""}` : "pas de SMS";
  const bilanRcs = r.rcs
    ? r.rcs.etat === "programme"
      ? `${pl(r.rcs.numeros, "numéro")} programmé${r.rcs.numeros > 1 ? "s" : ""} pour le ${date(r.rcs.quand)}, envoyés par le BO à cette heure-là (annulables depuis l'étape RCS de la commercialisation jusque-là)`
      : r.rcs.etat === "parti"
        ? `${r.rcs.numeros} RCS envoyé${r.rcs.numeros > 1 ? "s" : ""}${r.rcs.quand ? ` le ${date(r.rcs.quand)}` : ""}`
        : `l'envoi programmé n'est pas parti : ${r.rcs.erreur ?? "raison inconnue"}`
    : undefined;
  const sujetRcs = r.rcs?.etat === "programme" ? `, ${r.rcs.numeros} RCS programmés` : r.rcs?.etat === "parti" ? `, ${r.rcs.numeros} RCS envoyés` : "";
  const sujet = differe
    ? `Récapitulatif — ${r.titre} : ${r.mails.fait} e-mails programmés pour le ${date(r.programmePour)}${sujetRcs}`
    : `Récapitulatif — ${r.titre} : ${bilanMails}${r.sms.total ? `, ${bilanSms}` : ""}${sujetRcs}`;
  const lignes = [
    `${r.titre} — salve ${etat}${differe ? ` (confiée le ${quand})` : ` le ${quand}`}.`,
    ...(differe ? [``, `Rien n'est encore parti : les e-mails${r.rcs?.etat === "programme" ? " et les RCS" : ""} partiront le ${date(r.programmePour)}. Une salve confiée à SendGrid ne s'annule plus.`] : []),
    ``,
    `E-mails : ${bilanMails}.`,
    bilanRcs ? `RCS : ${bilanRcs}.` : `SMS : ${bilanSms}.`,
    `Route : ${r.voie === "masse" ? `relais SendGrid${r.expediteur ? `, expéditeur ${r.expediteur}` : ""}` : "votre boîte"}.`,
    ``,
    ...(r.messages?.length
      ? r.messages.flatMap((m, i) => [
          `=== Message ${i + 1} / ${r.messages!.length} — ${m.destinataires.length} destinataire${m.destinataires.length > 1 ? "s" : ""} ===`,
          ...m.destinataires.map((d) => `  • ${d}`),
          ``,
          `Objet : ${m.objet}`,
          ``,
          m.corps.trim(),
          ``,
        ])
      : [
          `Objet ${differe ? "programmé" : "envoyé"} : ${r.objet}`,
          ``,
          `--- Message ${differe ? "programmé" : "envoyé"} ---`,
          r.corps.trim(),
          `--- fin du message ---`,
        ]),
    ...(r.smsTexte ? [``, `--- SMS envoyé ---`, r.smsTexte.trim(), `--- fin du SMS ---`] : []),
    ...(r.rcs?.texte ? [``, `--- Texte de la carte RCS ---`, r.rcs.texte.trim(), `--- fin de la carte ---`] : []),
    ...(r.rcs?.repli ? [``, `--- SMS de repli (téléphones sans RCS) ---`, r.rcs.repli.trim(), `--- fin du SMS de repli ---`] : []),
    ``,
    r.journal.length ? `Échecs et remarques (${r.journal.length}) :` : `Aucun échec.`,
    ...r.journal.slice(0, 60).map((l) => `  • ${l}`),
    ...(r.journal.length > 60 ? [`  … et ${r.journal.length - 60} de plus, voir Mails › Salves.`] : []),
    ...(r.messages?.length ? [] : [``, `Destinataires (${r.destinataires.length}) :`, ...r.destinataires.map((d) => `  • ${d}`)]),
    ``,
    differe
      ? `Ce récapitulatif est envoyé automatiquement par le back-office dès que la salve est confiée à SendGrid.`
      : `Ce récapitulatif est envoyé automatiquement par le back-office à la fin de chaque salve de relances.`,
  ];
  const texte = lignes.join("\n");
  /* La copie (MAV) part par la route commune ; son échec ne retient pas le récapitulatif de l'agent. */
  const copier = async () => {
    for (const c of (r.copieA ?? []).filter((x) => x && x.toLowerCase() !== adresse.toLowerCase())) {
      await mail.envoyerMail({ to: c, subject: sujet, text: texte })
        .catch((e) => console.error("[relances] copie du récapitulatif non envoyée", c, e instanceof Error ? e.message : e));
    }
  };
  try {
    await mail.envoyerPourAgent(r.agentId, { to: adresse, subject: sujet, text: texte, copieEnvoyes: false });
    await copier();
    return { ok: true, adresse };
  } catch (e1) {
    if (!mail.masseConfiguree()) return { ok: false, message: e1 instanceof Error ? e1.message : String(e1) };
    try {
      const a = await agentExpediteur(r.agentId);
      await mail.envoyerEnMasse({ to: adresse, subject: sujet, text: texte, replyTo: a.email, agent: a });
      await copier();
      return { ok: true, adresse };
    } catch (e2) {
      return { ok: false, message: e2 instanceof Error ? e2.message : String(e2) };
    }
  }
}

/**
 * Par où part une relance groupée, et sous quelle adresse : ce que la fenêtre
 * annonce avant le clic. Le relais SendGrid s'il est configuré, la boîte de
 * l'agent sinon (avec son plafond horaire).
 */
export async function voieRelancesGroupees(agentId?: string): Promise<{
  voie: "masse" | "boite"; expediteur: string; repondreA?: string;
  /** Pourquoi une réponse à l'expéditeur affiché rebondirait (MAV, 11/10). */
  alerte?: string;
}> {
  const { masseConfiguree, expediteurDe, receptionSousDomaine, alerteReception } = await import("@/lib/bo/mail");
  if (!masseConfiguree()) return { voie: "boite", expediteur: "" };
  const [a, reception] = await Promise.all([agentExpediteur(agentId), receptionSousDomaine()]);
  return {
    voie: "masse", expediteur: expediteurDe(a), repondreA: a.email,
    alerte: reception.recoit === false ? alerteReception(reception.domaine, a) : undefined,
  };
}

/**
 * Ouvre la ligne de salve d'une relance groupée par le relais : le journal
 * des salves la montre en direct, et le plafond du jour la compte.
 */
export async function ouvrirSalveRelances(s: {
  titre: string; total: number; objet: string; corps: string; agentId?: string; immeubleId?: string;
}): Promise<string> {
  try {
    const [cree] = await ecrireFi("fi_salve", "POST", {
      agent_id: s.agentId ?? null,
      libelle: s.titre,
      cible: "relances",
      filtres: { relance: true, immeubleId: s.immeubleId ?? null, total: s.total },
      objet: s.objet, corps: s.corps,
      destinataires: [],
      statut: "envoyee", envoyes: 0, echecs: 0,
      envoye_at: new Date().toISOString(),
    });
    return String(cree?.id ?? "");
  } catch {
    /* Sans ligne, la salve part quand même : le journal la manquera, pas les
       destinataires. */
    return "";
  }
}

/**
 * Ce que la boîte a envoyé dans l'heure : le nombre de propositions marquées
 * relancées depuis soixante minutes, et la première d'entre elles — c'est elle
 * qui dit quand la fenêtre se libère. La salve (components/salve-relances.tsx)
 * s'en sert pour tenir le plafond horaire toute seule, y compris après une
 * page fermée et rouverte.
 */
export async function relancesDerniereHeure(agentId?: string): Promise<{ n: number; premiere: string | null }> {
  const depuis = new Date(Date.now() - 3_600_000).toISOString();
  /* Par agent quand on le connaît (05/10) : la boîte OVH est la sienne, le
     plafond aussi. Les propositions portent l'agent qui les a créées. */
  const parAgent = agentId ? `&data->AGENTs=cs.${encodeURIComponent(`["${agentId.replace(/"/g, "")}"]`)}` : "";
  const rows = await pgBrut(
    `bo_proposition?select=d:data->>date_last_relance&data->>date_last_relance=gte.${encodeURIComponent(depuis)}${parAgent}&order=data->>date_last_relance.asc`,
    1000,
  );
  const dates = rows.map((r) => S(r.d) ?? "").filter(Boolean);
  return { n: dates.length, premiere: dates[0] ?? null };
}

/** L'envoi est-il possible depuis la boîte de cet agent ? L'écran le demande
 *  avant de proposer un bouton qui enverrait dans le vide. */
export async function relanceEnvoiPossible(agentId?: string) {
  const { envoiPossible } = await import("@/lib/bo/mail");
  return envoiPossible(agentId);
}

/**
 * Coupe — ou rétablit — les relances sur une proposition.
 *
 * C'est la demande de la PERSONNE, pas un réglage d'agence : « ne me relancez
 * plus là-dessus ». On la respecte donc partout, y compris dans la relance
 * hebdomadaire, et elle se rétablit d'un clic si le client change d'avis.
 */
export async function couperRelances(propositionId: string, couper: boolean, immeubleId?: string) {
  return couperRelancesLot([propositionId], couper, immeubleId);
}

/**
 * Coupe — ou rétablit — les relances sur plusieurs propositions d'un coup.
 *
 * Utile parce qu'une même personne porte souvent DEUX lignes sur le même
 * immeuble (l'envoi et le téléchargement du dossier). Ne couper que celle qui
 * s'affiche laisserait la jumelle rappeler quelqu'un qui vient de demander
 * qu'on le laisse tranquille.
 */
export async function couperRelancesLot(propositionIds: string[], couper: boolean, immeubleId?: string) {
  const now = new Date().toISOString();
  for (const id of propositionIds) {
    await rpc("bo_patch_doc", {
      p_table: "bo_proposition",
      p_id: id,
      p_patch: { stop_relances_yn: couper, date_modif: now, "Modified Date": now },
    });
  }
  if (immeubleId) revalidatePath(`/bien/${immeubleId}`);
  revalidatePath("/relances");
  revalidatePath("/propositions");
}

/**
 * Note ce que l'acquéreur a répondu.
 *
 * Un retour REMET LA PENDULE À ZÉRO : on ne relance pas quelqu'un qui vient de
 * répondre. C'est la raison d'être du champ — sans ça, « il étudie le dossier »
 * se ferait relancer le lundi suivant.
 */
export async function noterRetour(propositionId: string, texte: string, immeubleId?: string) {
  const now = new Date().toISOString();
  await rpc("bo_patch_doc", {
    p_table: "bo_proposition",
    p_id: propositionId,
    p_patch: {
      commentaire: texte.trim() || null,
      /* La date du retour écrit : elle fait passer la proposition en tête de
         la liste du bien (#437). Elle manquait ici, sur la fiche du bien —
         seule la fiche contact la posait (12/11). */
      commentaire_le: texte.trim() ? now : null,
      date_last_relance: now,
      date_modif: now,
      "Modified Date": now,
    },
  });
  if (immeubleId) revalidatePath(`/bien/${immeubleId}`);
  revalidatePath("/relances");
  revalidatePath("/propositions");
}

/**
 * La recherche de l'acquéreur d'une proposition, prête pour la modale.
 *
 * MAV : « quand on clique sur refus on demande si on veut modifier la recherche
 * et ça ouvre la modale recherche si on dit oui. » Un refus est le moment où
 * l'on APPREND quelque chose sur le client — « trop cher », « pas ce secteur » —
 * et c'est exactement là que le critère mérite d'être corrigé. Trois minutes
 * plus tard on est passé à autre chose et la recherche reste fausse.
 *
 * On rend `null` quand l'acquéreur n'a aucune recherche : l'écran propose alors
 * d'en créer une, avec le contact déjà posé.
 */
export async function departRechercheDeProposition(propositionId: string) {
  const props = await pg(
    `bo_proposition?select=data&id=eq.${encodeURIComponent(propositionId)}`, 1,
  );
  const p = props[0];
  if (!p) return null;
  const contactId = S(p.ACHETEUR);

  /* La proposition porte souvent sa recherche d'origine ; sinon on prend la
     plus récente de l'acquéreur — c'est celle sur laquelle il vit. */
  const liees = Array.isArray(p.RECHERCHEs) ? (p.RECHERCHEs as unknown[]).map(String) : [];
  let r: Record<string, unknown> | undefined;
  if (liees.length) {
    const m = await parPaquets("bo_recherche", liees.slice(0, 5));
    r = [...m.values()].sort(cmpRecent)[0];
  }
  if (!r && contactId) {
    const autres = await pg(
      `bo_recherche?select=data&data->>ACHETEUR=eq.${encodeURIComponent(contactId)}&order=id`, 200,
    );
    r = autres.sort(cmpRecent)[0];
  }

  const contact = await contactDe(contactId);
  if (!r) return { recherche: null, contact };
  return { contact, recherche: versDepart(r, contact) };
}

/**
 * Une recherche précise, prête pour la modale (#366 : sur la fiche contact,
 * la vignette d'une recherche matchée l'ouvre directement en modification).
 */
export async function departRecherche(rechercheId: string) {
  const r = (await parPaquets("bo_recherche", [rechercheId])).get(rechercheId);
  if (!r) return null;
  const contact = await contactDe(S(r.ACHETEUR));
  return { contact, recherche: versDepart(r, contact) };
}

async function contactDe(contactId?: string) {
  const c = contactId ? (await parPaquets("bo_contact", [contactId])).get(contactId) : undefined;
  return c
    ? {
        id: String(c._id),
        nom: `${S(c["prénom"]) ?? ""} ${S(c.nom) ?? ""}`.trim() || S(c.email) || "Contact",
        tel: S(c.portable) ?? S(c.fixe),
        email: S(c.email),
      }
    : undefined;
}

function versDepart(
  r: Record<string, unknown>,
  contact?: { id: string; nom: string; tel?: string; email?: string },
) {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const liste = (k: string) => (Array.isArray(r[k]) ? (r[k] as unknown[]).map(String) : []);
  return {
    id: String(r._id),
    destinations: liste("Destinations"),
    /* Villes et départements sont deux listes en base ; la modale les
       resépare sur la forme du code, comme l'écran Recherches. */
    lieux: [
      ...liste("villes").filter((v) => !/^\d{13}x\d+$/.test(v)),
      ...liste("dpts").filter((v) => /^(?:\d{2,3}|2[AB])$/.test(v)),
    ],
    commentaire: S(r.commentaire),
    contact,
    brut: {
      cible: S(r.Cible),
      prixMin: n(r.prix_min), prixMax: n(r.prix_max),
      surfaceMin: n(r.surface_min), surfaceMax: n(r.surface_max),
      occupMin: n(r.occup_min), occupMax: n(r.occup_max),
      renta: n(r.renta),
      okLots: r.ok_lots === true,
    },
  };
}

const cmpRecent = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  String(b["Modified Date"] ?? b["Created Date"] ?? "").localeCompare(
    String(a["Modified Date"] ?? a["Created Date"] ?? ""),
  );

/**
 * Toutes les propositions d'un immeuble qui méritent une relance.
 *
 * Rend la liste plutôt que de la relancer : l'écran affiche qui est concerné,
 * l'agent valide. Le nombre est presque toujours une surprise — d'où le refus
 * de le faire d'un clic aveugle.
 */
export async function propositionsARelancer(immeubleId: string, jours = JOURS_RELANCE) {
  const maintenant = Date.now();
  const rows = await pg(
    `bo_proposition?select=data&data->>IMMEUBLE=eq.${encodeURIComponent(immeubleId)}&order=id`,
    3000,
  );
  const contactIds = [...new Set(rows.map((p) => String(p.ACHETEUR ?? "")).filter(Boolean))];
  const [contacts, ims, offres] = await Promise.all([parPaquets("bo_contact", contactIds), parPaquets("bo_immeuble", [immeubleId]), offresDeposees(immeubleId)]);
  const horsVente = motifHorsRelance(ims.get(immeubleId));
  const motifDe = (p: Record<string, unknown>) =>
    horsVente ?? (offres.has(cleSuite(String(p.ACHETEUR ?? ""), immeubleId)) ? MOTIF_OFFRE_DEPOSEE : undefined);
  const nomDe = (id: string) => {
    const c = contacts.get(id);
    if (!c) return "Acquéreur";
    return `${S(c["prénom"]) ?? ""} ${S(c.nom) ?? ""}`.trim() || S(c.email) || "Acquéreur";
  };
  /* Le portable, pour que la relance groupée puisse aussi partir en SMS
     (MAV, 29/09 : « modifier le texte des relances par e-mail et SMS »). */
  const telDe = (id: string) => S(contacts.get(id)?.portable);
  /* Ce que chacun a déjà reçu, canal par canal (MAV, 29/09 : « comment je
     fais pour les SMS ? » après une salve où l'e-mail est parti et pas le
     SMS) : l'e-mail de relance date son canal depuis aujourd'hui ; avant, la
     seule date était `date_last_relance`, qu'on lit comme un e-mail si aucun
     SMS n'a été daté. */
  const canaux = (p: Record<string, unknown>) => {
    const smsLe = S(p.sms_relance_le);
    const mailLe = S(p.mail_relance_le) ?? (smsLe ? undefined : S(p.date_last_relance));
    return { mailLe, smsLe };
  };
  return rows
    // Un contact supprimé n'est jamais relancé (MAV, 23/11).
    .filter((p) => contacts.get(String(p.ACHETEUR ?? ""))?.archived !== true)
    .map((p) => ({ ...versRelance(p, nomDe(String(p.ACHETEUR ?? "")), motifDe(p)), ...canaux(p) }))
    .filter((p) => aRelancer(p, maintenant, jours))
    .map((p) => ({ ...p, jours: joursDepuis(p.depuis, maintenant), tel: telDe(p.contactId ?? "") }))
    .sort((a, b) => (b.jours ?? 999) - (a.jours ?? 999));
}

/* ---------------------------------------------------- La file des salves
   (lib/bo/relances-file.ts) : la salve est écrite en base et c'est le serveur
   qui l'envoie, page ouverte ou non. Ces actions sont ce que les écrans et la
   pastille appellent. */

export async function lancerSalveRelances(s: {
  titre: string; agentId?: string; agentNom?: string; immeubleId?: string;
  mails: { contactId: string; email: string; objet: string; corps: string; propositionIds: string[]; immeubleIds?: string[]; ajouts?: { nom: string; path: string }[] }[];
  sms: { contactId?: string; tel?: string; immeubleId: string; libelle: string; propositionIds: string[]; texte?: string }[];
  chemins?: string[];
  /** Le slug de l'agent aux commandes sur ce poste : la salve est la sienne. */
  lanceParSlug?: string | null;
}) {
  const file = await import("./relances-file");
  /* Dernier verrou avant la file (MAV, 23/11) : un contact supprimé entre
     l'ouverture de l'écran et le clic ne part pas. */
  const ids = [...new Set([...s.mails.map((m) => m.contactId), ...s.sms.map((m) => m.contactId ?? "")].filter(Boolean))];
  const fiches = await parPaquets("bo_contact", ids);
  const garde = <T extends { contactId?: string }>(l: T[]) => l.filter((m) => fiches.get(m.contactId ?? "")?.archived !== true);
  s = { ...s, mails: garde(s.mails), sms: garde(s.sms) };
  /* Plus de « une seule salve à la fois » (05/10) : chaque agent a la sienne,
     elles avancent en parallèle, chacune sous son verrou. */
  const lancePar = (await agentParSlug(s.lanceParSlug))?.id;
  const etat = await file.inscrire({ ...s, lancePar });
  return { ok: true as const, etat };
}

/**
 * L'agent derrière un slug retenu sur le poste — avec le même défaut que
 * l'écran (l'admin) quand rien n'est retenu. Le BO n'a pas d'authentification :
 * c'est ce qui dit « qui clique », et c'est assumé comme tel.
 */
async function agentParSlug(slug?: string | null): Promise<{ id: string; name: string } | undefined> {
  const [{ getAgents }, { AGENT_DEFAUT_INITIALES }] = await Promise.all([
    import("@/lib/bubble/server"), import("./agent-defaut"),
  ]);
  const agents = await getAgents().catch(() => []);
  return agents.find((a) => slug && a.slug === slug) ?? agents.find((a) => a.initials === AGENT_DEFAUT_INITIALES) ?? agents[0];
}

/** Fait avancer une salve pendant `budgetMs` au plus (plafonné à 45 s). */
export async function tournerSalveRelances(id: string, budgetMs = 40_000) {
  const file = await import("./relances-file");
  return file.tourner(id, Math.max(3_000, Math.min(45_000, budgetMs)));
}

export async function etatSalveRelances(id?: string) {
  const file = await import("./relances-file");
  return file.etat(id);
}

/** La salve à montrer dans la pastille de CET agent : la sienne, en cours ou
 *  finie depuis peu, et celles des autres qui tournent. */
export async function derniereSalveRelances(lanceParSlug?: string | null) {
  const file = await import("./relances-file");
  return file.derniere((await agentParSlug(lanceParSlug))?.id);
}

export async function arreterSalveRelances(id: string, lanceParSlug?: string | null) {
  const file = await import("./relances-file");
  return file.arreter(id, (await agentParSlug(lanceParSlug))?.id);
}

/** Les e-mails d'une commercialisation sur la file : même automate que les
 *  relances, l'assistant peut se fermer (MAV, 29/09). */
export async function lancerSalveCommercialisation(s: {
  titre: string; agentNom?: string;
  charge: import("./relances-file").ChargeCommercialisation;
  lanceParSlug?: string | null;
}) {
  const file = await import("./relances-file");
  const lancePar = (await agentParSlug(s.lanceParSlug))?.id;
  const etat = await file.inscrireCommercialisation(s.titre, s.charge, s.agentNom, lancePar);
  return { ok: true as const, etat };
}

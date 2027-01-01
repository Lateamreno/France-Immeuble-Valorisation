import "server-only";

/* L'e-mail d'office à qui répond « pas intéressé » (MAV, 18/12/26) : « pour
 * ceux qui répondent négativement par SMS ce serait bien que l'e-mail soit
 * envoyé automatiquement car ça prend beaucoup de temps à traiter. Il doit
 * toujours partir de la boîte e-mail des agents. »
 *
 * Exception voulue par MAV à la validation humaine avant envoi (§7.1), comme
 * l'e-mail aux « intéressés » : trois textes validés (`messageNon`), qui
 * tournent. Le cron de chaque minute fait le passage, entre 8 h et 20 h (Paris),
 * du lundi au samedi hors fériés.
 *
 * - Une réponse attend dix minutes : les « non » d'une même personne sur
 *   plusieurs cartes partent dans un seul e-mail.
 * - Un e-mail par personne et par semaine au plus ; une réponse « non » de la
 *   même semaine est traitée sans e-mail.
 * - De la boîte de l'agent qui a envoyé le dossier (boîte obligatoire) ; sans
 *   boîte, rien ne part et la réponse reste à traiter.
 * - Rien pour un contact supprimé ou sans e-mail.
 * - Un « non » écrit par SMS refuse la proposition et coupe ses relances, comme
 *   le bouton de la carte (le bouton le fait déjà à l'arrivée).
 * - L'e-mail parti, la réponse passe « traitée » (c'est le temps gagné), et une
 *   note va au suivi du contact. La cloche garde l'e-mail sous la réponse.
 */

import { estNon, choisirVersion, objetNon, messageNon, avecPhraseRecherche, MAX_AUTRES, type VersionNon } from "@/lib/bo/merci-non";
import { horsCreneauLegal, minutesParis } from "@/lib/bo/creneau-legal";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = () => ({ apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });
const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Les réponses reçues avant la mise en ligne ne reçoivent rien d'office. */
const DEPUIS = "2026-12-18T17:00:00Z";
/** Le temps laissé pour réunir les « non » d'une même personne. */
const ATTENTE_MS = 10 * 60_000;
const TYPE = "merci_non";

async function lire<T>(chemin: string): Promise<T[]> {
  if (!SB_KEY) return [];
  const r = await fetch(`${SB_URL}/rest/v1/${chemin}`, { headers: H(), cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json()) as T[]) : [];
}

async function patch(chemin: string, corps: Record<string, unknown>, representation = false) {
  return fetch(`${SB_URL}/rest/v1/${chemin}`, {
    method: "PATCH", headers: { ...H(), Prefer: representation ? "return=representation" : "return=minimal" },
    body: JSON.stringify(corps), cache: "no-store",
  }).catch(() => null);
}

/** Prend les réponses : seules celles qu'aucun autre passage n'a prises reviennent. */
async function prendre(ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const r = await patch(`fi_reponse?id=in.(${ids.join(",")})&auto_mail_le=is.null`, { auto_mail_le: new Date().toISOString() }, true);
  return r?.ok ? ((await r.json()) as { id: string }[]).map((x) => x.id) : [];
}

const noter = (ids: string[], auto: Record<string, unknown>, traiter: boolean) =>
  patch(`fi_reponse?id=in.(${ids.join(",")})`, {
    auto_mail: auto,
    ...(traiter ? { traite_le: new Date().toISOString(), traite_par: "auto" } : {}),
  });

type Rep = { id: string; proposition_id: string; immeuble_id: string | null; contact_id: string | null; agent_id: string | null; canal: string; texte: string | null; recu_le: string };

export async function passageNon(maintenant = new Date()): Promise<{ envoyes: number; sautes: number } | { rien: string }> {
  if (!SB_KEY) return { rien: "base absente" };
  const hors = horsCreneauLegal(maintenant);
  if (hors) return { rien: hors };
  if (minutesParis(maintenant) >= 20 * 60) return { rien: "après 20 h" };

  const reps = (await lire<Rep>(
    `fi_reponse?select=id,proposition_id,immeuble_id,contact_id,agent_id,canal,texte,recu_le`
      + `&canal=in.(rcs_non,sms)&auto_mail_le=is.null&traite_le=is.null&recu_le=gte.${DEPUIS}`
      + `&recu_le=gte.${new Date(maintenant.getTime() - 3 * 86_400_000).toISOString()}&order=recu_le.asc&limit=200`,
  )).filter((r) => estNon(r.canal, r.texte) && r.contact_id);

  /* Une personne, un agent : un e-mail. On n'envoie que quand son dernier
     « non » a dix minutes — elle a pu en toucher plusieurs à la suite. */
  const groupes = new Map<string, Rep[]>();
  for (const r of reps) {
    const k = `${r.contact_id}|${r.agent_id ?? ""}`;
    groupes.set(k, [...(groupes.get(k) ?? []), r]);
  }
  let envoyes = 0, sautes = 0;
  for (const g of groupes.values()) {
    const dernier = Math.max(...g.map((r) => new Date(r.recu_le).getTime()));
    if (maintenant.getTime() - dernier < ATTENTE_MS) continue;
    const pris = await prendre(g.map((r) => r.id));
    if (!pris.length) continue;
    const mes = g.filter((r) => pris.includes(r.id));
    const res = await envoyerUn(mes, maintenant).catch((e) => ({ saute: `erreur : ${e instanceof Error ? e.message : String(e)}`, traiter: false }));
    if ("saute" in res) { sautes++; await noter(pris, { type: TYPE, saute: res.saute }, res.traiter); }
    else { envoyes++; await noter(pris, { type: TYPE, ...res }, true); }
  }
  return { envoyes, sautes };
}

/** « Paris 18e (75) » : l'arrondissement quand la ville en a. */
async function lieuDe(im: Record<string, unknown>): Promise<string> {
  const [{ resumeDepuisDoc }, { villeArrondissement }] = await Promise.all([import("@/lib/bo/resume-immeuble"), import("@/lib/ville")]);
  const premier = resumeDepuisDoc(im).split(",")[0].trim();
  const arr = villeArrondissement(im.adresse_ville, im.adresse_zipcode);
  const dpt = premier.match(/\(([^)]+)\)\s*$/)?.[1];
  return arr ? `${arr}${dpt ? ` (${dpt})` : ""}` : premier;
}

type Envoi = { a: string; objet: string; texte: string; envoye_le: string; version: VersionNon; phrase: boolean };

async function envoyerUn(reps: Rep[], maintenant: Date): Promise<{ saute: string; traiter: boolean } | Envoi> {
  const contactId = reps[0].contact_id!;
  const agentId = reps[0].agent_id ?? undefined;

  /* Ce qu'il a déjà reçu : les versions (pour tourner), la phrase sur la
     recherche (une fois par mois), et la semaine (un e-mail au plus). */
  const passes = await lire<{ auto_mail: Record<string, unknown> }>(
    `fi_reponse?select=auto_mail,auto_mail_le&contact_id=eq.${encodeURIComponent(contactId)}`
      + `&auto_mail->>type=eq.${TYPE}&auto_mail->>envoye_le=not.is.null&order=auto_mail_le.desc&limit=20`,
  );
  const envois = passes.map((p) => p.auto_mail).filter((a) => S(a.envoye_le));
  const derniere = envois.map((a) => String(a.envoye_le)).sort().reverse()[0];
  if (derniere && maintenant.getTime() - new Date(derniere).getTime() < 7 * 86_400_000) {
    return { saute: "déjà remercié par e-mail cette semaine", traiter: true };
  }

  const [[contact], immeubles] = await Promise.all([
    lire<{ data: Record<string, unknown> }>(`bo_contact?select=data&id=eq.${encodeURIComponent(contactId)}&limit=1`),
    lire<{ id: string; data: Record<string, unknown> }>(
      `bo_immeuble?select=id,data&id=in.(${[...new Set(reps.map((r) => r.immeuble_id).filter(Boolean))].map((x) => `"${x}"`).join(",")})`),
  ]);
  const c = contact?.data;
  if (!c) return { saute: "contact introuvable", traiter: false };
  if (c.archived === true) return { saute: "contact supprimé", traiter: true };
  const to = S(c.email);
  if (!to) return { saute: "le contact n'a pas d'adresse e-mail", traiter: false };
  if (!immeubles.length) return { saute: "bien introuvable", traiter: false };

  /* Un « non » écrit par SMS vaut le bouton : la proposition est refusée et
     ses relances coupées (le bouton l'a déjà fait à l'arrivée). */
  const { refuserPasInteresse } = await import("@/lib/bo/sms-retours");
  for (const r of reps.filter((x) => x.canal === "sms")) await refuserPasInteresse(r.proposition_id, "SMS").catch(() => undefined);

  const lieux = await Promise.all(immeubles.map((i) => lieuDe(i.data)));
  const { autresDossiersSansReponse } = await import("@/lib/bo/remerciement-serveur");
  const refuses = new Set(immeubles.map((i) => i.id));
  const autres = (await autresDossiersSansReponse(contactId)).filter((d) => !refuses.has(d.immeubleId)).slice(0, MAX_AUTRES);

  const versions = envois.map((a) => String(a.version ?? "")).filter(Boolean);
  const version = choisirVersion(versions);
  const dernierePhrase = envois.filter((a) => a.phrase === true).map((a) => String(a.envoye_le)).sort().reverse()[0];
  const phrase = avecPhraseRecherche(autres.length, dernierePhrase, maintenant);

  const [{ politesseDe }, { getAgents }] = await Promise.all([import("@/lib/bo/actions"), import("@/lib/bubble/server")]);
  const agent = agentId ? (await getAgents().catch(() => [])).find((a) => a.id === agentId) : undefined;
  const objet = objetNon(version, lieux);
  const texte = messageNon({
    politesse: await politesseDe(contactId), version, lieux, sms: reps.some((r) => r.canal === "sms"),
    autres, phraseRecherche: phrase, agent: { nom: agent?.name, tel: agent?.tel },
  });

  const { envoyerPourAgent } = await import("@/lib/bo/mail");
  try {
    await envoyerPourAgent(agentId, { to, subject: objet, text: texte, boiteObligatoire: true });
  } catch (e) {
    return { saute: `non envoyé : ${e instanceof Error ? e.message : String(e)}`, traiter: false };
  }

  const now = new Date().toISOString();
  await fetch(`${SB_URL}/rest/v1/rpc/bo_insert_doc`, {
    method: "POST", headers: H(), cache: "no-store",
    body: JSON.stringify({
      p_table: "bo_suivi",
      p_id: `app_${Date.now()}x${Math.floor(Math.random() * 1e12).toString().padStart(12, "0")}`,
      p_doc: {
        Type: "Manuel", AGENT: agentId ?? null, CONTACT: contactId, IMMEUBLEs: immeubles.map((i) => i.id),
        Canals: ["Email"], notes: `E-mail envoyé automatiquement après sa réponse « pas intéressé » — objet : ${objet}`,
        date_start: now, "Created Date": now, "Modified Date": now, Statut: "Traité",
      },
    }),
  }).catch(() => undefined);
  return { a: to, objet, texte, envoye_le: now, version, phrase };
}

import "server-only";

/* La relance des acquéreurs intéressés, tant qu'ils n'ont pas fait d'offre —
 * lectures, passage du jour et envoi (MAV, 22/12/26 ; les règles sont dans
 * lib/bo/relance-interet.ts, testées).
 *
 * Un passage par jour ouvré, de 9 h 30 à 18 h (Paris), par le cron de chaque
 * minute, sous l'interrupteur des relances automatiques ; la ligne du jour de
 * `fi_relance_interet_jour` est le verrou et garde le bilan. Un e-mail par
 * personne et par agent, de la BOÎTE DE L'AGENT du dossier (boîte
 * obligatoire, copie dans ses « Envoyés ») : c'est une conversation, la
 * réponse doit lui revenir. Chaque envoi est noté sur la proposition
 * (`interet_relances`) et au suivi du contact.
 */

import { dateParis } from "./creneau-legal";
import { heureDePassage } from "./relances-auto";
import { biensEnVente, docsParIds, lireReglageAuto } from "./relances-auto-serveur";
import { etapeInteret, marqueInteret, messageInteret, objetInteret, type DossierInteret, type ReponseDossier } from "./relance-interet";
import { couplesAvecOffre, cleSuite } from "./proposition-suites";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = () => ({ apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });
const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const enListe = (ids: string[]) => encodeURIComponent(`(${ids.map((x) => `"${x.replace(/"/g, "")}"`).join(",")})`);

async function lire<T>(chemin: string): Promise<T[]> {
  if (!SB_KEY) return [];
  const r = await fetch(`${SB_URL}/rest/v1/${chemin}`, { headers: H(), cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json().catch(() => [])) as T[]) : [];
}

async function parLots<T>(ids: string[], taille: number, f: (lot: string) => string): Promise<T[]> {
  const out: T[] = [];
  const uniques = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < uniques.length; i += taille) out.push(...(await lire<T>(f(enListe(uniques.slice(i, i + taille))))));
  return out;
}

export type DueInteret = {
  propositionId: string; contactId: string; immeubleId: string; email: string; agentId?: string;
  n: number; hebdo: boolean; seulementDossier: boolean;
};
export type GardeInteret = { propositionId: string; contactId: string; immeubleId: string; motif: string };

/** Qui est dû aujourd'hui, et qui est gardé (avec le motif). Rien n'est écrit. */
export async function analyserInterets(maintenant = new Date()): Promise<{ dues: DueInteret[]; gardes: GardeInteret[] }> {
  const cibles = new Set(await biensEnVente(maintenant));
  /* Les propositions « Envoyée » qui portent une marque d'intérêt, et celles
     qu'un SMS « intéressé » désigne. */
  const [marquees, sms] = await Promise.all([
    lire<{ id: string; data: Record<string, unknown> }>(
      `bo_proposition?select=id,data&data->>Statut=eq.Envoy%C3%A9e`
        + `&or=(data->>rcs_interesse_le.not.is.null,data->>rcs_dossier_le.not.is.null,data->>interet_le.not.is.null)&limit=5000`,
    ),
    lire<{ proposition_id: string }>(`fi_reponse?select=proposition_id&canal=eq.sms&proposition_id=not.is.null&limit=5000`),
  ]);
  const props = new Map(marquees.map((r) => [r.id, r.data]));
  const manquantes = sms.map((r) => r.proposition_id).filter((id) => !props.has(id));
  for (const [id, d] of await docsParIds("bo_proposition", manquantes)) if (String(d.Statut ?? "") === "Envoyée") props.set(id, d);
  const enJeu = [...props.entries()].filter(([, p]) => cibles.has(String(p.IMMEUBLE ?? "")));
  const ids = enJeu.map(([id]) => id);
  const contacts = [...new Set(enJeu.map(([, p]) => String(p.ACHETEUR ?? "")).filter(Boolean))];

  const [reponses, fiches, offres, notes] = await Promise.all([
    parLots<{ proposition_id: string; recu_le: string; canal: string; texte: string | null; auto_mail: Record<string, unknown> | null; mail_envoye_le: string | null }>(
      ids, 120, (l) => `fi_reponse?select=proposition_id,recu_le,canal,texte,auto_mail,mail_envoye_le&proposition_id=in.${l}`),
    docsParIds("bo_contact", contacts),
    lire<{ data: Record<string, unknown> }>(`bo_offre?select=data&limit=10000`),
    parLots<{ data: Record<string, unknown> }>(contacts, 120, (l) => `bo_suivi?select=data&data->>CONTACT=in.${l}&data->>Type=eq.Manuel&limit=5000`),
  ]);
  const repsDe = new Map<string, typeof reponses>();
  for (const r of reponses) repsDe.set(r.proposition_id, [...(repsDe.get(r.proposition_id) ?? []), r]);
  const avecOffre = couplesAvecOffre(offres.map((o) => o.data));
  const notesDe = new Map<string, string[]>();
  for (const { data: n } of notes) {
    const c = S(n.CONTACT);
    const le = S(n.date_start) ?? S(n["Created Date"]);
    if (!c || !le || n.auto === true) continue;
    const ims = Array.isArray(n.IMMEUBLEs) ? (n.IMMEUBLEs as string[]) : [];
    /* Les notes que le BO écrit d'office ne comptent pas comme un échange de l'agent. */
    if (/automatiquement|relance d'intérêt/i.test(String(n.notes ?? ""))) continue;
    for (const im of ims) notesDe.set(cleSuite(c, im), [...(notesDe.get(cleSuite(c, im)) ?? []), le]);
  }

  const dues: DueInteret[] = [];
  const gardes: GardeInteret[] = [];
  for (const [id, p] of enJeu) {
    const contactId = String(p.ACHETEUR ?? "");
    const immeubleId = String(p.IMMEUBLE ?? "");
    const garder = (motif: string) => gardes.push({ propositionId: id, contactId, immeubleId, motif });
    const reps: ReponseDossier[] = (repsDe.get(id) ?? []).map((r) => ({ le: r.recu_le, canal: r.canal, texte: r.texte }));
    const interet = marqueInteret(p, reps);
    if (!interet) continue;
    const c = fiches.get(contactId);
    if (!c) { garder("contact introuvable"); continue; }
    if (c.archived === true) { garder("contact supprimé"); continue; }
    if (c.particulier === true) { garder("base des particuliers : pas de relance automatique"); continue; }
    if (avecOffre.has(cleSuite(contactId, immeubleId))) { garder("offre déposée"); continue; }
    /* Nos messages sur ce dossier : l'e-mail d'office « intéressé », et la
       réponse que l'agent a envoyée depuis la cloche. */
    const nosMessages = (repsDe.get(id) ?? []).flatMap((r) => [S(r.auto_mail?.envoye_le), S(r.mail_envoye_le)]).filter((x): x is string => !!x);
    const e = etapeInteret(p, interet, reps, maintenant, { nosMessages, notesAgent: notesDe.get(cleSuite(contactId, immeubleId)) });
    if ("raison" in e) {
      if (/répondu|offre|coupées|statut/.test(e.raison)) garder(e.raison);
      continue;
    }
    const email = S(c.email) ?? S(p.mail_adresse);
    if (!email) { garder("sans adresse e-mail"); continue; }
    const agentId = S(Array.isArray(p.AGENTs) ? p.AGENTs[0] : p.AGENTs) ?? S(p["Created By"]);
    dues.push({ propositionId: id, contactId, immeubleId, email, agentId, n: e.n, hebdo: e.hebdo, seulementDossier: interet.seulementDossier });
  }
  return { dues, gardes };
}

/** Le dossier d'un bien : résumé, objet, lien transfer.it valable, PDF. */
async function dossiersDe(immeubleIds: string[]) {
  const [{ derniersDossiers, sourcePdfDossier }, { lienDuDossier }, { resumeDepuisDoc, objetDepuisDoc }] =
    await Promise.all([import("./piece-dossier"), import("./lien-dossier"), import("./resume-immeuble")]);
  const [ims, ds] = await Promise.all([docsParIds("bo_immeuble", immeubleIds), derniersDossiers(immeubleIds)]);
  const out = new Map<string, { resume: string; court: string; lien?: string; pdf: boolean; ville?: string; version?: unknown; d?: Record<string, unknown> }>();
  for (const id of immeubleIds) {
    const im = ims.get(id);
    if (!im) continue;
    const d = ds.get(id);
    const l = lienDuDossier(d);
    out.set(id, {
      resume: resumeDepuisDoc(im, { dossier: d }), court: objetDepuisDoc(im, d),
      lien: l && !l.aRemplacer ? l.url : undefined, pdf: !!(d && sourcePdfDossier(d)),
      ville: S(im.adresse_ville), version: d?.version, d,
    });
  }
  return out;
}

export type EnvoiInteret = { contactId: string; agentId?: string; email: string; objet: string; texte: string; propositionIds: string[]; immeubleIds: string[]; pdf?: string };

/** Ce qui partirait maintenant : un e-mail par personne et par agent. Rien n'est écrit. */
export async function planInterets(maintenant = new Date()) {
  const { dues, gardes } = await analyserInterets(maintenant);
  const doss = await dossiersDe([...new Set(dues.map((d) => d.immeubleId))]);
  const [{ politesseDe }, { getAgents }] = await Promise.all([import("./actions"), import("@/lib/bubble/server")]);
  const agents = new Map((await getAgents().catch(() => [])).map((a) => [a.id, a]));
  const groupes = new Map<string, DueInteret[]>();
  for (const d of dues) groupes.set(`${d.agentId}|${d.contactId}`, [...(groupes.get(`${d.agentId}|${d.contactId}`) ?? []), d]);
  const envois: EnvoiInteret[] = [];
  for (const g of groupes.values()) {
    /* Plusieurs dossiers : chacun a besoin de son lien (un e-mail groupé ne
       joint pas les PDF). Un seul : le lien, ou à défaut le PDF joint. */
    const avecLien = g.filter((d) => doss.get(d.immeubleId)?.lien);
    let retenus = g.length > 1 ? avecLien : g;
    if (g.length > 1 && avecLien.length === 0) {
      const pdf = g.find((d) => doss.get(d.immeubleId)?.pdf);
      retenus = pdf ? [pdf] : [];
    }
    for (const d of g.filter((x) => !retenus.includes(x))) gardes.push({ propositionId: d.propositionId, contactId: d.contactId, immeubleId: d.immeubleId, motif: "pas de lien transfer.it valable" });
    if (retenus.length === 1 && !doss.get(retenus[0].immeubleId)?.lien && !doss.get(retenus[0].immeubleId)?.pdf) {
      gardes.push({ propositionId: retenus[0].propositionId, contactId: retenus[0].contactId, immeubleId: retenus[0].immeubleId, motif: "ni lien ni PDF du dossier" });
      continue;
    }
    if (!retenus.length) continue;
    const ds: DossierInteret[] = retenus.map((d) => {
      const x = doss.get(d.immeubleId)!;
      return { resume: x.resume, court: x.court, lien: x.lien, seulementDossier: d.seulementDossier };
    });
    const a = retenus[0].agentId ? agents.get(retenus[0].agentId) : undefined;
    envois.push({
      contactId: retenus[0].contactId, agentId: retenus[0].agentId, email: retenus[0].email,
      objet: objetInteret(ds),
      texte: messageInteret(await politesseDe(retenus[0].contactId), ds, { nom: a?.name, tel: a?.tel }),
      propositionIds: retenus.map((d) => d.propositionId), immeubleIds: retenus.map((d) => d.immeubleId),
      pdf: retenus.length === 1 && !ds[0].lien ? retenus[0].immeubleId : undefined,
    });
  }
  return { envois, gardes, dues: dues.length };
}

export type BilanInterets = { jour: string; envoyes: number; echecs: { email: string; raison: string }[]; gardes: GardeInteret[]; detail: { email: string; objet: string; dossiers: number }[] };

/** Le passage du cron : un par jour ouvré, 9 h 30 – 18 h, interrupteur allumé. */
export async function passageInterets(maintenant = new Date()): Promise<BilanInterets | { rien: string }> {
  const r = await lireReglageAuto();
  if (!r.active) return { rien: "interrupteur éteint" };
  const hors = heureDePassage(maintenant);
  if (hors) return { rien: hors };
  if (!SB_KEY) return { rien: "clé de service absente" };
  const jour = dateParis(maintenant);
  const prise = await fetch(`${SB_URL}/rest/v1/fi_relance_interet_jour`, {
    method: "POST", headers: { ...H(), Prefer: "return=minimal" },
    body: JSON.stringify({ jour, bilan: { en_cours: true } }), cache: "no-store",
  }).catch(() => null);
  if (!prise?.ok) return { rien: "passage du jour déjà fait" };

  const bilan: BilanInterets = { jour, envoyes: 0, echecs: [], gardes: [], detail: [] };
  try {
    const plan = await planInterets(maintenant);
    bilan.gardes = plan.gardes.slice(0, 300);
    const { envoyerPourAgent } = await import("./mail");
    const { derniersDossiers, sourcePdfDossier, lirePiece, nomPieceDossier } = await import("./piece-dossier");
    for (const e of plan.envois) {
      let attachments: { filename: string; content: Buffer; contentType: string }[] | undefined;
      if (e.pdf) {
        const d = (await derniersDossiers([e.pdf])).get(e.pdf);
        const im = (await docsParIds("bo_immeuble", [e.pdf])).get(e.pdf);
        const src = d ? sourcePdfDossier(d) : null;
        if (src && d) {
          const p = await lirePiece({ nom: nomPieceDossier(S(im?.adresse_ville), d.version), ...src });
          if (p.ok) attachments = [{ filename: p.piece.nom, content: p.piece.contenu, contentType: p.piece.type }];
        }
        if (!attachments) { bilan.echecs.push({ email: e.email, raison: "PDF du dossier illisible" }); continue; }
      }
      try {
        await envoyerPourAgent(e.agentId, { to: e.email, subject: e.objet, text: e.texte, boiteObligatoire: true, attachments });
      } catch (err) {
        bilan.echecs.push({ email: e.email, raison: err instanceof Error ? err.message : String(err) });
        continue;
      }
      bilan.envoyes++;
      bilan.detail.push({ email: e.email, objet: e.objet, dossiers: e.propositionIds.length });
      await noterEnvoi(e);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await fetch(`${SB_URL}/rest/v1/fi_relance_interet_jour?jour=eq.${jour}`, {
      method: "PATCH", headers: H(), body: JSON.stringify({ bilan: { ...bilan, erreur: message } }), cache: "no-store",
    }).catch(() => null);
    return { rien: `erreur : ${message}` };
  }
  await fetch(`${SB_URL}/rest/v1/fi_relance_interet_jour?jour=eq.${jour}`, {
    method: "PATCH", headers: H(), body: JSON.stringify({ bilan }), cache: "no-store",
  }).catch(() => null);
  console.log(`[relances intérêt] ${jour} : ${bilan.envoyes} e-mails, ${bilan.echecs.length} échecs, ${bilan.gardes.length} gardés`);
  return bilan;
}

/** L'envoi noté sur chaque proposition (les dix dernières) et au suivi du contact. */
async function noterEnvoi(e: EnvoiInteret) {
  const now = new Date().toISOString();
  const props = await docsParIds("bo_proposition", e.propositionIds);
  for (const id of e.propositionIds) {
    const p = props.get(id) ?? {};
    const l = Array.isArray(p.interet_relances) ? (p.interet_relances as unknown[]) : [];
    await fetch(`${SB_URL}/rest/v1/rpc/bo_patch_doc`, {
      method: "POST", headers: H(), cache: "no-store",
      body: JSON.stringify({
        p_table: "bo_proposition", p_id: id,
        p_patch: { interet_relances: [...l, { le: now, objet: e.objet, groupe: e.propositionIds.length > 1 }].slice(-10), interet_relance_le: now, "Modified Date": now },
      }),
    }).catch(() => undefined);
  }
  await fetch(`${SB_URL}/rest/v1/rpc/bo_insert_doc`, {
    method: "POST", headers: H(), cache: "no-store",
    body: JSON.stringify({
      p_table: "bo_suivi",
      p_id: `app_${Date.now()}x${Math.floor(Math.random() * 1e12).toString().padStart(12, "0")}`,
      p_doc: {
        Type: "Manuel", auto: true, AGENT: e.agentId ?? null, CONTACT: e.contactId, IMMEUBLEs: e.immeubleIds,
        Canals: ["Email"], notes: `Relance d'intérêt envoyée automatiquement (il s'était dit intéressé) — objet : ${e.objet}`,
        date_start: now, "Created Date": now, "Modified Date": now, Statut: "Traité",
      },
    }),
  }).catch(() => undefined);
}

/** Les derniers passages, pour l'écran. */
export async function derniersPassagesInterets(n = 10): Promise<{ jour: string; bilan: Partial<BilanInterets> & { erreur?: string } }[]> {
  return lire(`fi_relance_interet_jour?select=jour,bilan&order=jour.desc&limit=${n}`);
}

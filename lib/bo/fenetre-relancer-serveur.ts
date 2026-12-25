// La fenêtre « Relancer » — les lectures et l'envoi au propriétaire (les règles
// sont dans lib/bo/fenetre-relancer.ts, testées). Module serveur seulement.
//
// Les acquéreurs passent par la file des relances, comme la relance groupée
// d'un bien (lancerSalveRelances) : rien de neuf de ce côté. Le propriétaire
// reçoit un e-mail de la boîte de la personne connectée — c'est une
// conversation, elle part de qui l'écrit (boîte obligatoire, MAV 19/11) —,
// noté au suivi du bien et sur la fiche (`relances_proprio`).
import "server-only";
import { messagesDepuis, phaseDe, ranger, type FaitsBien, type MessageProprio, type Phase, type Rangement, type TypeRelance } from "./fenetre-relancer";
import type { ImmeubleRelance } from "./relances";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = () => ({ apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY}` });
const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

async function lignes<T>(chemin: string): Promise<T[]> {
  if (!SB_KEY) return [];
  const out: T[] = [];
  /* PostgREST rend mille lignes au plus : on pagine, une liste tronquée qui a
     l'air complète est le pire des défauts. */
  for (let d = 0; d < 20_000; d += 1000) {
    const r = await fetch(`${SB_URL}/rest/v1/${chemin}`, {
      headers: { ...H(), Range: `${d}-${d + 999}`, "Range-Unit": "items" }, cache: "no-store",
    }).catch(() => null);
    if (!r?.ok) break;
    const lot = (await r.json().catch(() => [])) as T[];
    out.push(...lot);
    if (lot.length < 1000) break;
  }
  return out;
}

const enListe = (ids: string[]) => encodeURIComponent(`(${ids.map((x) => `"${x.replace(/"/g, "")}"`).join(",")})`);
const contient = (col: string, ids: string[]) =>
  `or=(${ids.map((id) => `${col}.cs.${encodeURIComponent(JSON.stringify([id]))}`).join(",")})`;
const paquets = <T,>(l: T[], n: number) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));

/** Le statut du tableau de bord : un bien estimé encore en 1 ou 2 compte en 3. */
function statutOf(im: Record<string, unknown>) {
  const n = parseInt(String(im.Statut ?? "").split(" ")[0], 10) || 0;
  const estime = typeof im.prix_hai_estim === "number" || !!im.date_last_est
    || (Array.isArray(im.ESTIMATIONs) && im.ESTIMATIONs.length > 0);
  return estime && n > 0 && n < 3 ? 3 : n;
}

export type PersonneRelancer = {
  contactId: string; nom: string; email?: string; propositionIds: string[];
  etape?: number; finale?: boolean;
  /** Due aujourd'hui (cochée), ou gardée par la machine (motif). */
  due: boolean; motif?: string; genre?: "reponse" | "lien" | "agent" | "particulier";
};

export type LigneRelancer = {
  id: string;
  libelle: string;
  ville?: string;
  /** « 12 rue Damrémont, 75018 Paris » : l'objet de la demande de documents (#683). */
  adresseComplete?: string;
  statut: number;
  phase: Phase;
  rangement: Rangement | null;
  proprio?: { contactId: string; nom: string; email?: string; civilite?: string; nomFamille?: string; societe: boolean };
  copro: boolean;
  /** Pour la liste des pièces (09/12) : mandat déjà signé, lots de bureaux. */
  mandatSigne: boolean;
  bureaux: boolean;
  /** Le prix net vendeur de la fiche, rappelé dans la demande de documents (MAV, 09/12). */
  prixNv?: number;
  /** Noms des pièces au coffre, pour décocher ce qu'on a déjà. */
  documents: string[];
  estimationLe?: string;
  /** Rang de la prochaine relance « avis » (1 à 3). */
  avisN: number;
  messages: MessageProprio[];
  acquereurs?: { immeuble: ImmeubleRelance; personnes: PersonneRelancer[]; lienManque: boolean };
  /** L'agent de la fiche : il signe les relances aux acquéreurs. */
  agentId?: string;
};

export type DonneesRelancer = {
  agent?: { id: string; nom: string; tel?: string };
  /** Qui écrit au propriétaire : la personne connectée, à défaut l'agent du tableau de bord. */
  expediteur?: { id: string; nom: string; tel?: string };
  /** Relances automatiques allumées : les dues partent seules, la fenêtre montre ce qu'elles gardent. */
  auto: boolean;
  lignes: LigneRelancer[];
  /** Biens confiés à Victoire, hors de la fenêtre. */
  chezVictoire: number;
};

/**
 * Les biens de l'agent, rangés. `seul` : un bien précis (menu des trois
 * petits points), même s'il n'est pas de l'agent, même s'il n'est rangé nulle
 * part — c'est l'agent qui a choisi le message.
 */
export async function donneesRelancer(agentId: string | undefined, seul?: string, expediteurId?: string): Promise<DonneesRelancer> {
  const maintenant = Date.now();
  const { getAgents } = await import("@/lib/bubble/server");
  const agents = await getAgents().catch(() => []);
  const parId = new Map(agents.map((a) => [a.id, a]));

  const filtre = seul
    ? `id=eq.${encodeURIComponent(seul)}`
    : `data->>AGENT=eq.${encodeURIComponent(agentId ?? "-")}&or=(data->>archived.is.null,data->>archived.eq.false)`;
  const ims = (await lignes<{ data: Record<string, unknown> }>(`bo_immeuble?select=data&${filtre}`))
    .map((r) => r.data)
    .filter((im) => seul || (statutOf(im) >= 3 && statutOf(im) <= 6));
  const ids = ims.map((im) => String(im._id));
  const chezVictoire = ims.filter((im) => (im.victoire as { etat?: string } | undefined)?.etat === "en_cours").length;
  const fiche = seul ? ims[0] : undefined;
  const agentRef = agentId ?? S(fiche?.AGENT);
  const a = agentRef ? parId.get(agentRef) : undefined;
  const e = (expediteurId && parId.get(expediteurId)) || a;
  const { lireReglageAuto } = await import("./relances-auto-serveur");
  const reglage = await lireReglageAuto();
  const base: DonneesRelancer = {
    agent: a ? { id: a.id, nom: a.name, tel: a.tel } : undefined,
    expediteur: e ? { id: e.id, nom: e.name, tel: e.tel } : undefined,
    auto: reglage.active, lignes: [], chezVictoire,
  };
  if (!ids.length) return base;

  const t0 = Date.now();
  /* Tout ce qui range un bien, lu en quelques requêtes groupées. */
  const estimations: { im: string; envoi?: string; sent?: string; st?: string }[] = [];
  const dossiers = new Set<string>();
  const documents = new Map<string, string[]>();
  const mandatSigne = new Set<string>();
  const suivis = new Map<string, { le: string; relance?: string }[]>();
  for (const lot of paquets(ids, 40)) {
    const [est, dos, docs, man, sv] = await Promise.all([
      lignes<{ im: string; envoi?: string; sent?: string; st?: string }>(`bo_estimation?select=im:data->>IMMEUBLE,envoi:data->>date_envoi,sent:data->>sent_at,st:data->>Statut&data->>IMMEUBLE=in.${enListe(lot)}`),
      lignes<{ im: string }>(`bo_dossier?select=im:data->>IMMEUBLE&data->>IMMEUBLE=in.${enListe(lot)}`),
      lignes<{ im: string; n?: string; f?: string }>(`bo_app_document?select=im:data->>IMMEUBLE,n:data->>name,f:data->>file_name&data->>IMMEUBLE=in.${enListe(lot)}`),
      lignes<{ ims?: string[]; st?: string }>(`bo_mandat?select=ims:data->IMMEUBLEs,st:data->>Statut&${contient("data->IMMEUBLEs", lot)}`),
      lignes<{ ims?: string[]; le?: string; t?: string; rel?: string }>(`bo_suivi?select=ims:data->IMMEUBLEs,le:data->>Created Date,t:data->>Type,rel:data->>date_relance&${contient("data->IMMEUBLEs", lot)}`),
    ]);
    estimations.push(...est);
    for (const d of dos) if (d.im) dossiers.add(d.im);
    for (const d of docs) if (d.im) documents.set(d.im, [...(documents.get(d.im) ?? []), [d.n, d.f].filter(Boolean).join(" ")]);
    for (const m of man) if (m.st === "En cours" || m.st === "Vendu") for (const id of m.ims ?? []) mandatSigne.add(id);
    for (const s of sv) {
      if (s.t === "Formulaire" || !s.le) continue;
      for (const id of s.ims ?? []) suivis.set(id, [...(suivis.get(id) ?? []), { le: s.le, relance: s.rel }]);
    }
  }
  const envoiDe = new Map<string, string>();
  for (const x of estimations) {
    const d = S(x.sent) ?? (/^3/.test(x.st ?? "") ? S(x.envoi) : undefined);
    if (d && d > (envoiDe.get(x.im) ?? "")) envoiDe.set(x.im, d);
  }

  const t1 = Date.now();
  /* Les propriétaires, et leurs e-mails reçus (toutes boîtes). */
  const { docsParIds, reponsesDes, analyserRelances } = await import("./relances-auto-serveur");
  const ownerIds = [...new Set(ims.map((im) => S(im.PROPRIETAIRE)).filter((x): x is string => !!x))];
  const owners = await docsParIds("bo_contact", ownerIds);
  const borne = new Date(maintenant - 400 * 86_400_000).toISOString();
  const recus = await reponsesDes(
    ownerIds.map((id) => ({ contactId: id, email: S(owners.get(id)?.email) })),
    borne,
  ).catch(() => new Map<string, { le: string; canal: string }[]>());

  const t2 = Date.now();
  /* Les acquéreurs des biens en vente, à la cadence des relances automatiques. */
  const enVente = new Set(ims.filter((im) => { const s = statutOf(im); return s >= 5 && s <= 6; }).map((im) => String(im._id)));
  const parBien = new Map<string, { immeuble?: ImmeubleRelance; personnes: PersonneRelancer[]; lienManque: boolean }>();
  if (enVente.size) {
    const { dues, gardes, immeubles: immeubleDe } = await analyserRelances(new Date(maintenant), undefined, { agentRequis: false, immeubles: enVente });
    const borneAuto = reglage.active ? (S(reglage.depuis) ?? "") : undefined;
    for (const d of dues) {
      /* Allumées, les relances automatiques s'occupent de ce qui est parti
         depuis l'allumage : la fenêtre ne le montre pas, pour ne pas doubler. */
      if (borneAuto !== undefined && (d.envoi ?? "") >= borneAuto) continue;
      const b = parBien.get(d.i.immeubleId) ?? { personnes: [], lienManque: false };
      b.immeuble ??= d.i;
      b.personnes.push({ contactId: d.c.contactId, nom: d.c.nom, email: d.c.email, propositionIds: [d.i.propositionId, ...d.i.autresIds], etape: d.etape, finale: d.finale, due: true });
      parBien.set(d.i.immeubleId, b);
    }
    for (const g of gardes) {
      const b = parBien.get(g.immeubleId) ?? { personnes: [], lienManque: false };
      b.immeuble ??= immeubleDe.get(g.immeubleId);
      if (g.genre === "lien") b.lienManque = true;
      b.personnes.push({ contactId: g.contactId, nom: g.nom, email: g.email, propositionIds: g.propositionIds, etape: g.etape, finale: g.finale, due: false, motif: g.motif, genre: g.genre });
      parBien.set(g.immeubleId, b);
    }
  }

  console.log(`[relancer] ${ims.length} biens : fiches ${t1 - t0} ms, propriétaires ${t2 - t1} ms, acquéreurs ${Date.now() - t2} ms`);
  const out: LigneRelancer[] = [];
  for (const im of ims) {
    const id = String(im._id);
    const statut = statutOf(im);
    const owner = owners.get(S(im.PROPRIETAIRE) ?? "");
    const messages = (Array.isArray(im.relances_proprio) ? im.relances_proprio : []) as MessageProprio[];
    const sv = (suivis.get(id) ?? []).sort((x, y) => y.le.localeCompare(x.le));
    const enAttente = !!S(im.standby_Statut) && im.standby_Statut !== "Traité"
      && !!sv[0]?.relance && Date.parse(sv[0].relance!) > maintenant;
    const recu = (recus.get(S(im.PROPRIETAIRE) ?? "") ?? []).map((r) => r.le).sort().pop();
    const estimationLe = envoiDe.get(id);
    const acq = parBien.get(id);
    const faits: FaitsBien = {
      statut, enAttente,
      victoireEnCours: (im.victoire as { etat?: string } | undefined)?.etat === "en_cours",
      proprioEmail: !!S(owner?.email) && owner?.archived !== true,
      estimationLe, reponseProprioLe: recu, dernierEchangeLe: sv[0]?.le, messages,
      mandatSigne: mandatSigne.has(id), avecDossier: dossiers.has(id),
      acquereurs: acq ? {
        dus: acq.personnes.filter((p) => p.due).length,
        finales: acq.personnes.filter((p) => p.due && p.finale).length,
        gardes: acq.personnes.filter((p) => !p.due).length,
        auto: reglage.active,
      } : undefined,
    };
    const rangement = ranger(faits, maintenant);
    if (!rangement && !seul) continue;
    const ville = S(im.adresse_ville);
    const adresse = [im.adresse_numero_rue, im.adresse_rue].map(S).filter(Boolean).join(" ");
    const envoi = estimationLe ? Date.parse(estimationLe) : undefined;
    const prenom = S(owner?.["prénom"]);
    const nomFamille = S(owner?.nom);
    out.push({
      id, statut, phase: phaseDe(statut), rangement, ville,
      adresseComplete: [adresse, [S(im.adresse_zipcode), ville].filter(Boolean).join(" ")].filter(Boolean).join(", ") || undefined,
      libelle: [ville && `${ville}${S(im.adresse_dpt) ? ` (${S(im.adresse_dpt)})` : ""}`, adresse].filter(Boolean).join(" — ") || "Immeuble",
      proprio: owner ? {
        contactId: String(owner._id), nom: [prenom, nomFamille].filter(Boolean).join(" ") || "Propriétaire",
        email: owner.archived === true ? undefined : S(owner.email), civilite: S(owner["Civilité"]), nomFamille,
        societe: !!(S(owner.entreprise_siren) || S(owner.entreprise_nom)),
      } : undefined,
      copro: im.en_copropriete === true,
      mandatSigne: mandatSigne.has(id),
      prixNv: typeof im.prix_nv === "number" && im.prix_nv > 0 ? im.prix_nv : undefined,
      bureaux: Array.isArray(im.Destinations) && (im.Destinations as unknown[]).some((d) => /bureau/i.test(String(d))),
      documents: documents.get(id) ?? [],
      estimationLe,
      avisN: Math.min(3, messagesDepuis(messages, "avis", envoi).length + 1),
      messages,
      acquereurs: acq?.immeuble ? { immeuble: acq.immeuble, personnes: acq.personnes, lienManque: acq.lienManque } : undefined,
      agentId: S(im.AGENT),
    });
  }
  return { ...base, lignes: out };
}

/* ------------------------------------------------ L'envoi au propriétaire */

export type EnvoiProprio = {
  immeubleId: string; type: TypeRelance; objet: string; corps: string;
  /** Les fichiers ajoutés à la main (MAV, 08/12). */
  ajouts?: { nom: string; path: string }[];
};

/**
 * Un e-mail par bien, au propriétaire, depuis la boîte de `expediteurId`.
 * Chaque envoi est revérifié (fiche non archivée, contact non supprimé,
 * adresse), noté au suivi du bien et sur la fiche. Un échec n'arrête pas les
 * suivants.
 */
export async function envoyerAuxProprietaires(
  envois: EnvoiProprio[],
  expediteurId: string,
  par?: string,
): Promise<{ immeubleId: string; ok: boolean; message: string }[]> {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente");
  const { docsParIds } = await import("./relances-auto-serveur");
  const { envoyerPourAgent } = await import("./mail");
  const { titreType } = await import("./fenetre-relancer");
  const ims = await docsParIds("bo_immeuble", envois.map((e) => e.immeubleId));
  const owners = await docsParIds("bo_contact", [...ims.values()].map((im) => S(im.PROPRIETAIRE) ?? ""));
  const rpc = async (fn: string, body: Record<string, unknown>) => {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
      method: "POST", headers: { ...H(), "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store",
    });
    if (!r.ok) throw new Error(`${fn} : ${r.status} ${(await r.text()).slice(0, 200)}`);
  };
  const out: { immeubleId: string; ok: boolean; message: string }[] = [];
  for (const e of envois) {
    const im = ims.get(e.immeubleId);
    const owner = im ? owners.get(S(im.PROPRIETAIRE) ?? "") : undefined;
    const to = S(owner?.email);
    if (!im || im.archived === true) { out.push({ immeubleId: e.immeubleId, ok: false, message: "fiche archivée ou introuvable" }); continue; }
    if (!owner || owner.archived === true || !to) { out.push({ immeubleId: e.immeubleId, ok: false, message: "pas d'adresse e-mail du propriétaire" }); continue; }
    if (!e.objet.trim() || !e.corps.trim()) { out.push({ immeubleId: e.immeubleId, ok: false, message: "message vide" }); continue; }
    const { lirePiecesJointes } = await import("./pieces-jointes");
    const pj = await lirePiecesJointes(e.ajouts, [e.immeubleId]);
    if (!pj.ok) { out.push({ immeubleId: e.immeubleId, ok: false, message: pj.message }); continue; }
    try {
      await envoyerPourAgent(expediteurId, {
        to, subject: e.objet.trim(), text: e.corps, boiteObligatoire: true,
        attachments: pj.attachments.length ? pj.attachments : undefined,
      });
    } catch (err) {
      out.push({ immeubleId: e.immeubleId, ok: false, message: err instanceof Error ? err.message : String(err) });
      continue;
    }
    const now = new Date().toISOString();
    /* MAV, 04/12 : « il faut qu'il y ait tout dans le suivi pour que je sache
       ce qu'on a envoyé et quand ». */
    await rpc("bo_insert_doc", {
      p_table: "bo_suivi",
      p_id: `app_${Date.now()}x${Math.floor(Math.random() * 1e12).toString().padStart(12, "0")}`,
      p_doc: {
        Type: "Manuel", AGENT: expediteurId, CONTACT: String(owner._id), IMMEUBLEs: [e.immeubleId], Canals: ["Email"],
        notes: `E-mail « ${titreType(e.type)} » envoyé à ${to} — objet : ${e.objet.trim()}`
          + (pj.attachments.length ? ` — pièces jointes : ${pj.attachments.map((a) => a.filename).join(", ")}` : ""),
        date_start: now, "Created Date": now, "Modified Date": now, Statut: "Traité",
      },
    }).catch((err) => console.error("[relancer] suivi non écrit", err));
    const avant = (Array.isArray(im.relances_proprio) ? im.relances_proprio : []) as MessageProprio[];
    await rpc("bo_patch_doc", {
      p_table: "bo_immeuble", p_id: e.immeubleId,
      p_patch: { relances_proprio: [...avant, { le: now, type: e.type, objet: e.objet.trim(), par }].slice(-20), "Modified Date": now },
    }).catch((err) => console.error("[relancer] fiche non marquée", err));
    out.push({ immeubleId: e.immeubleId, ok: true, message: `envoyé à ${to}` });
  }
  const { invaliderTable } = await import("./cache-tables");
  invaliderTable("bo_immeuble");
  invaliderTable("bo_suivi");
  return out;
}

/* Relève IMAP des boîtes de l'agence (tâche #57).
 *
 * Elle relit les boîtes, fait passer chaque message par le moteur de
 * reconnaissance (lib/bo/rattachement.ts) et range le résultat dans
 * `fi_mail_entrant` — notre table, pas le miroir `bo_mail` que Bubble réécrit
 * chaque nuit.
 *
 * PLUSIEURS BOÎTES, ET C'EST LE POINT. MAV demandait si les réponses aux
 * e-mails pouvaient revenir dans le BO comme celles aux SMS. La route de masse
 * pose `Reply-To` sur l'agent (§7.1) : la réponse ne revient donc PAS chez
 * SendGrid, elle arrive dans la vraie boîte du commercial. Ne relever qu'une
 * seule boîte — ce que faisait cette relève, sur les variables `IMAP_*` —
 * laissait forcément tomber les réponses de l'autre agent. On relève
 * maintenant toutes les boîtes connues (`fi_boite_agent` + variables
 * `MAIL_n_*`), chacune avec son propre curseur.
 *
 * Deux principes tenus d'un bout à l'autre :
 *   • rejouable — l'identifiant du message est unique en base, relancer la
 *     relève deux fois ne crée pas de doublon ;
 *   • rien n'est jugé — le moteur reconnaît ou ne reconnaît pas ; ce qui se
 *     déclare envoi de masse est écarté, le reste entre et attend l'agent.
 */

import { ImapFlow } from "imapflow";
import { simpleParser, type AddressObject, type ParsedMail } from "mailparser";
import {
  adresseSeule, estRetenu, reconnaitre,
  type Enveloppe, type Recherches, type Reference,
} from "@/lib/bo/rattachement";
import { toutesLesBoites } from "@/lib/mails/boites";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

/* Une relève s'arrête d'elle-même sous la coupure Vercel (soixante secondes),
   toutes boîtes confondues ; et la première relève d'une boîte ne remonte que
   ses derniers messages. */
const BUDGET_RELEVE_MS = 35_000;
const PREMIERE_RELEVE = 300;

/** Une boîte à relever, telle que la relève en a besoin. */
type ARelever = {
  /** Clé du curseur en base : une adresse peut avoir plusieurs dossiers. */
  cle: string;
  adresse: string;
  host: string; port: number; user: string; pass: string;
  dossier: string;
};

/** Boîte de service héritée, déclarée en variables `IMAP_*`. */
function boiteHeritee(): ARelever | undefined {
  const host = process.env.IMAP_HOST ?? process.env.SMTP_HOST?.replace(/^smtp/, "imap");
  const user = process.env.IMAP_USER ?? process.env.SMTP_USER;
  const pass = process.env.IMAP_PASS ?? process.env.SMTP_PASS;
  if (!host || !user || !pass) return undefined;
  const dossier = process.env.IMAP_BOITE ?? "INBOX";
  return {
    cle: `${adresseSeule(user)}/${dossier}`,
    adresse: adresseSeule(user),
    host, port: Number(process.env.IMAP_PORT ?? 993), user, pass, dossier,
  };
}

/**
 * Toutes les boîtes à relever.
 *
 * Les boîtes des agents priment : ce sont elles qui reçoivent les réponses.
 * La boîte de service héritée reste relevée tant qu'elle est déclarée, mais
 * jamais deux fois si un agent l'a reprise à son nom.
 */
export async function boitesARelever(): Promise<ARelever[]> {
  const agents = (await toutesLesBoites().catch(() => [])).map((b) => ({
    cle: `${adresseSeule(b.adresse)}/INBOX`,
    adresse: adresseSeule(b.adresse),
    host: b.imap.host, port: b.imap.port, user: b.imap.user, pass: b.imap.pass,
    dossier: b.dossiers?.reception ?? "INBOX",
  }));
  const heritee = boiteHeritee();
  if (heritee && !agents.some((a) => a.adresse === heritee.adresse)) agents.push(heritee);
  return agents;
}

/**
 * La relève est-elle branchée ?
 *
 * Ne répond que pour les variables d'environnement — les boîtes en base
 * demandent un aller-retour, et `relever()` le fait déjà. L'écran se fie au
 * bilan, pas à cette réponse, qui n'est plus qu'un raccourci sans accès base.
 */
export function releveConfiguree() {
  return !!boiteHeritee() || !!process.env.MAIL_1_PASS;
}

/* ---------------------------------------------------------- accès base --- */

async function sb<T>(chemin: string, init?: RequestInit): Promise<T[]> {
  if (!SB_KEY) return [];
  const res = await fetch(`${SB_URL}/rest/v1/${chemin}`, {
    ...init,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init?.headers as Record<string, string> | undefined),
    },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Supabase ${res.status} : ${(await res.text()).slice(0, 200)}`);
  const txt = await res.text();
  return txt ? (JSON.parse(txt) as T[]) : [];
}

/** Les trois recherches dont le moteur a besoin, branchées sur le miroir. */
export function recherchesSupabase(): Recherches {
  return {
    /* Le jeton est posé sur l'envoi et revient dans `In-Reply-To`. Il vit
       aujourd'hui sur les estimations : c'est le seul envoi du BO qui en
       pose un. Les autres suivront sans que ce moteur change. */
    parJeton: async (jeton) => {
      const rows = await sb<{ data: Record<string, unknown> }>(
        `bo_estimation?select=data&data->>sent_jeton=eq.${encodeURIComponent(jeton)}&limit=1`,
      );
      const e = rows[0]?.data;
      if (!e) {
        /* Les relances portent leur jeton depuis le 16/11 (relance_jeton sur
           chaque proposition relancée). Une relance groupée couvre plusieurs
           propositions : on ne tranche que si elles parlent du même bien. */
        const ps = await sb<{ data: Record<string, unknown> }>(
          `bo_proposition?select=data&data->>relance_jeton=eq.${encodeURIComponent(jeton)}&limit=20`,
        );
        const ims = [...new Set(ps.map((x) => String(x.data.IMMEUBLE ?? "")))];
        if (ps.length === 0) return null;
        if (ims.length > 1) {
          /* Une relance groupée (MAV, 17/12) : ses dossiers, dans l'ordre de
             l'e-mail, pour que le texte de la réponse désigne le bon. */
          const biens = await sb<{ id: string; data: Record<string, unknown> }>(
            `bo_immeuble?select=id,data&id=in.(${ims.map((x) => `"${x}"`).join(",")})`,
          );
          const bMap = new Map(biens.map((b) => [b.id, b.data]));
          const { villeArrondissement } = await import("@/lib/ville");
          const parBien = new Map<string, Record<string, unknown>>();
          for (const x of ps) if (!parBien.has(String(x.data.IMMEUBLE))) parBien.set(String(x.data.IMMEUBLE), x.data);
          const groupe = [...parBien.entries()].map(([im, p]) => {
            const b = bMap.get(im) ?? {};
            const ville = typeof b.adresse_ville === "string" ? b.adresse_ville : "";
            const arr = villeArrondissement(b.adresse_ville, b.adresse_zipcode);
            return {
              ref: { propositionId: String(p._id), immeubleId: im },
              rang: typeof p.relance_rang === "number" ? p.relance_rang : undefined,
              villes: [arr, /^paris$/i.test(ville) ? null : ville].filter((v): v is string => !!v),
              rues: [typeof b.adresse_rue === "string" ? b.adresse_rue.replace(/^(rue|avenue|boulevard|bd|place|quai|allée|impasse|chemin|cours|route)\s+(de la |du |des |de l'|de |d')?/i, "") : ""].filter(Boolean),
            };
          }).sort((a, b) => (a.rang ?? 99) - (b.rang ?? 99));
          const p0 = ps[0].data;
          return { groupe, contactId: typeof p0.ACHETEUR === "string" ? p0.ACHETEUR : undefined };
        }
        const p = [...ps].sort((a, b) => String(b.data.date_envoi ?? "").localeCompare(String(a.data.date_envoi ?? "")))[0].data;
        return {
          ref: { propositionId: String(p._id), immeubleId: ims[0] || undefined },
          contactId: typeof p.ACHETEUR === "string" ? p.ACHETEUR : undefined,
        };
      }
      const immeubleId = typeof e.IMMEUBLE === "string" ? e.IMMEUBLE : undefined;
      let contactId: string | undefined;
      if (immeubleId) {
        const ims = await sb<{ data: Record<string, unknown> }>(
          `bo_immeuble?select=data&data->>_id=eq.${encodeURIComponent(immeubleId)}&limit=1`,
        );
        const p = ims[0]?.data?.PROPRIETAIRE;
        contactId = typeof p === "string" ? p : undefined;
      }
      return { ref: { estimationId: String(e._id), immeubleId }, contactId };
    },

    parAdresse: async (adresse) => {
      /* `ilike` et non `eq` : les adresses sont saisies avec des casses
         variables, et la comparaison d'e-mail est insensible à la casse.
         Mais `%` et `_` sont des jokers : sans échappement, `jean_dupont@x.fr`
         attraperait aussi `jeanXdupont@x.fr`. */
      const motif = adresse.replace(/([%_\\])/g, "\\$1");
      const rows = await sb<{ data: Record<string, unknown> }>(
        `bo_contact?select=data&data->>email=ilike.${encodeURIComponent(motif)}&limit=1`,
      );
      const c = rows[0]?.data;
      if (!c) return null;
      const nom = [c["prénom"], c.nom].filter((x) => typeof x === "string" && x).join(" ").trim();
      return { id: String(c._id), nom: nom || undefined };
    },

    indicesDe: async (refs) => {
      const props = refs.map((r) => r.propositionId).filter((x): x is string => !!x);
      const ims = [...new Set(refs.map((r) => r.immeubleId).filter((x): x is string => !!x))];
      const liste = (l: string[]) => l.map((x) => `"${x}"`).join(",");
      const [ps, is] = await Promise.all([
        props.length ? sb<{ id: string; data: Record<string, unknown> }>(`bo_proposition?select=id,data&id=in.(${liste(props)})`) : [],
        ims.length ? sb<{ id: string; data: Record<string, unknown> }>(`bo_immeuble?select=id,data&id=in.(${liste(ims)})`) : [],
      ]);
      const comms = [...new Set(ps.map((p) => p.data.COMMERCIALISATION).filter((x): x is string => typeof x === "string" && !!x))];
      const cs = comms.length ? await sb<{ id: string; data: Record<string, unknown> }>(`bo_commercialisation?select=id,data&id=in.(${liste(comms)})`) : [];
      const pMap = new Map(ps.map((p) => [p.id, p.data]));
      const iMap = new Map(is.map((i) => [i.id, i.data]));
      const cMap = new Map(cs.map((c) => [c.id, c.data]));
      const { villeArrondissement } = await import("@/lib/ville");
      const txt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
      return refs.map((ref) => {
        const p = ref.propositionId ? pMap.get(ref.propositionId) : undefined;
        const im = ref.immeubleId ? iMap.get(ref.immeubleId) : undefined;
        const c = p && typeof p.COMMERCIALISATION === "string" ? cMap.get(p.COMMERCIALISATION) : undefined;
        const ville = txt(im?.adresse_ville);
        const arr = villeArrondissement(im?.adresse_ville, im?.adresse_zipcode);
        return {
          ref,
          objets: [txt(p?.mail_subject), txt(c?.prop_mail_objet), txt(p?.relance_objet)].filter((x): x is string => !!x),
          /* Paris : l'arrondissement seul départage (« Paris 1er » contre
             « Paris 18e ») ; ailleurs, la ville. Les objets de relance disent
             « Paris 18 », sans le « e » (16/11) : les deux formes comptent. */
          villes: [arr, arr?.replace(/(\d+)\s*(er|e|ème|eme)$/i, "$1"), arr ? null : (ville && !/^paris$/i.test(ville) ? ville : null)]
            .filter((x, i, l): x is string => !!x && l.indexOf(x) === i),
          le: txt(p?.date_envoi) ?? txt(p?.["Created Date"]) ?? undefined,
          relanceLe: txt(p?.mail_relance_le) ?? txt(p?.date_last_relance) ?? undefined,
        };
      });
    },

    affairesDe: async (contactId) => {
      const [ims, props] = await Promise.all([
        sb<{ data: Record<string, unknown> }>(
          `bo_immeuble?select=data&data->>PROPRIETAIRE=eq.${encodeURIComponent(contactId)}&data->>archived=eq.false&limit=20`,
        ),
        sb<{ data: Record<string, unknown> }>(
          /* Jusqu'à deux cents : un acquéreur ancien garde des propositions
             « Envoyée » depuis 2021 ; avec vingt, celle de la semaine (à
             laquelle il répond) manquait (12/11). */
          /* Et les propositions des soixante derniers jours, quel que soit
             leur statut : un acquéreur répond aussi à une proposition déjà
             refusée (« pas intéressé », 12/11). */
          `bo_proposition?select=data&data->>ACHETEUR=eq.${encodeURIComponent(contactId)}&or=(${encodeURIComponent(`data->>Statut.eq.Envoyée,bubble_created.gt.${new Date(Date.now() - 60 * 86_400_000).toISOString()}`)})&order=bubble_created.desc.nullslast&limit=200`,
        ),
      ]);
      const refs: Reference[] = [];
      for (const r of ims) refs.push({ immeubleId: String(r.data._id) });
      for (const r of props) {
        refs.push({
          propositionId: String(r.data._id),
          immeubleId: typeof r.data.IMMEUBLE === "string" ? r.data.IMMEUBLE : undefined,
        });
      }
      /* Un immeuble cité deux fois (propriétaire ET proposition) ne fait pas
         deux affaires : sans ça un vendeur qui est aussi acquéreur tomberait
         systématiquement en « à choisir ». */
      const vus = new Set<string>();
      return refs.filter((r) => {
        const cle = `${r.immeubleId ?? ""}|${r.propositionId ?? ""}`;
        if (vus.has(cle)) return false;
        vus.add(cle);
        return true;
      });
    },
  };
}

/* --------------------------------------------------------- la relève --- */

export type Bilan = {
  configuree: boolean;
  lus: number;
  entres: number;
  ignores: number;
  doublons: number;
  dernierUid: number;
  erreurs: string[];
  /** Le détail par boîte : sans lui, une boîte muette passe inaperçue. */
  boites?: { adresse: string; lus: number; entres: number; erreurs: number }[];
};

const adresses = (a?: AddressObject | AddressObject[]) => {
  const liste = Array.isArray(a) ? a : a ? [a] : [];
  return liste.flatMap((x) => x.value.map((v) => (v.address ?? "").toLowerCase())).filter(Boolean);
};

/** Le texte du message, sans le HTML quand les deux sont là. */
const corpsTexte = (m: ParsedMail) =>
  (m.text ?? "").trim() || (typeof m.html === "string" ? m.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "");

/**
 * Relève toutes les boîtes connues.
 *
 * Une boîte qui tombe (mot de passe changé, serveur muet) n'empêche pas les
 * autres d'être relevées : son erreur est rangée dans le bilan et la suivante
 * démarre. C'est le seul comportement acceptable dès qu'il y a deux agents.
 */
export async function relever(max = 100): Promise<Bilan> {
  const boites = await boitesARelever();
  const total: Bilan = {
    configuree: boites.length > 0,
    lus: 0, entres: 0, ignores: 0, doublons: 0, dernierUid: 0, erreurs: [], boites: [],
  };
  if (!boites.length) return total;

  const r = recherchesSupabase();
  /* Le budget vaut pour TOUTES les boîtes : deux boîtes qui prendraient
     chacune leur temps plein feraient couper la route. */
  const finAvant = Date.now() + BUDGET_RELEVE_MS;
  for (const c of boites) {
    if (Date.now() > finAvant) break;
    const b = await releverUne(c, r, max, finAvant).catch((e): Bilan => ({
      configuree: true, lus: 0, entres: 0, ignores: 0, doublons: 0, dernierUid: 0,
      erreurs: [e instanceof Error ? e.message : String(e)],
    }));
    total.lus += b.lus;
    total.entres += b.entres;
    total.ignores += b.ignores;
    total.doublons += b.doublons;
    total.dernierUid = Math.max(total.dernierUid, b.dernierUid);
    total.erreurs.push(...b.erreurs.map((m) => `${c.adresse} — ${m}`));
    total.boites!.push({ adresse: c.adresse, lus: b.lus, entres: b.entres, erreurs: b.erreurs.length });
  }
  return total;
}

async function releverUne(c: ARelever, r: Recherches, max: number, finAvant: number): Promise<Bilan> {
  const bilan: Bilan = {
    configuree: true,
    lus: 0, entres: 0, ignores: 0, doublons: 0, dernierUid: 0, erreurs: [],
  };

  /* On repart du dernier UID vu : relire toute la boîte à chaque passage
     coûterait cher et n'apporterait rien. Le curseur porte l'adresse, pas
     seulement le nom du dossier : deux boîtes ont toutes les deux un INBOX,
     et les confondre ferait sauter les messages de la seconde. */
  const etats = await sb<{ boite: string; dernier_uid: number }>(
    `fi_releve_etat?select=boite,dernier_uid&boite=eq.${encodeURIComponent(c.cle)}&limit=1`,
  );
  let depuis = etats[0]?.dernier_uid ?? 0;
  bilan.dernierUid = depuis;

  /* Le curseur s'enregistre EN COURS de route, pas seulement à la fin : la
     route Vercel coupe à soixante secondes, et une relève coupée avant d'avoir
     posé son curseur repartait du même endroit au passage suivant. C'est ce
     qui a bloqué la boîte de MAV sur ses cent premiers messages de 2018
     (vu le 29/09 : aucune réponse récente dans l'écran Mails). */
  const sauver = async () => {
    await sb("fi_releve_etat", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify([{
        boite: c.cle,
        dernier_uid: bilan.dernierUid,
        derniere_le: new Date().toISOString(),
        dernier_message: bilan.erreurs.length
          ? `${bilan.erreurs.length} erreur(s) : ${bilan.erreurs[0]}`
          : `${bilan.entres} message(s) entré(s)`,
        lus: bilan.lus,
        ignores: bilan.ignores,
      }]),
    }).catch(() => undefined);
  };

  const client = new ImapFlow({
    host: c.host, port: c.port, secure: c.port === 993,
    auth: { user: c.user, pass: c.pass },
    logger: false,
  });

  await client.connect();
  const verrou = await client.getMailboxLock(c.dossier);
  try {
    /* Première relève d'une boîte (aucun curseur) : on part des derniers
       messages, pas du premier de la boîte. L'écran Mails sert à voir les
       réponses qui arrivent, pas à réimporter des années de courrier — et à
       cent messages par quart d'heure, les remonter prendrait des mois. */
    if (!etats[0]) {
      const bal = client.mailbox;
      const uidNext = bal && typeof bal === "object" && typeof bal.uidNext === "number" ? bal.uidNext : 0;
      if (uidNext > PREMIERE_RELEVE + 1) {
        depuis = uidNext - 1 - PREMIERE_RELEVE;
        bilan.dernierUid = depuis;
      }
    }
    /* `uid:*` renvoie toujours au moins le dernier message même quand il n'y
       a rien de neuf : le filtre sur `uid > depuis` reste indispensable. */
    for await (const msg of client.fetch(
      { uid: `${depuis + 1}:*` },
      { uid: true, source: true, envelope: true },
    )) {
      if (msg.uid <= depuis) continue;
      if (bilan.lus >= max || Date.now() > finAvant) break;
      bilan.lus += 1;
      bilan.dernierUid = Math.max(bilan.dernierUid, msg.uid);
      if (bilan.lus % 10 === 0) await sauver();

      try {
        const parse = await simpleParser(msg.source as Buffer);
        const de = adresses(parse.from)[0] ?? "";
        const env: Enveloppe = {
          de,
          pour: [...adresses(parse.to), ...adresses(parse.cc)],
          objet: parse.subject ?? undefined,
          messageId: parse.messageId ?? undefined,
          inReplyTo: parse.inReplyTo ?? undefined,
          references: Array.isArray(parse.references)
            ? parse.references
            : parse.references ? [parse.references] : [],
          entetes: Object.fromEntries(
            [...parse.headers.entries()].map(([k, v]) => [k.toLowerCase(), String(v)]),
          ),
          date: (parse.date ?? new Date()).toISOString(),
          corps: corpsTexte(parse).slice(0, 20000),
        };

        const rec = await reconnaitre(env, r);
        if (!estRetenu(rec)) { bilan.ignores += 1; continue; }

        const messageId = env.messageId ?? `imap-${c.cle}-${msg.uid}@france-immeuble`;
        /* `on_conflict` est obligatoire : la contrainte d'unicité porte sur
           `message_id`, pas sur la clé primaire. Sans lui, PostgREST lève une
           erreur 23505 au lieu d'ignorer — et la relève plantait au deuxième
           passage sur chaque message déjà vu. */
        const lignes = await sb<{ id: string }>("fi_mail_entrant?on_conflict=message_id", {
          method: "POST",
          headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
          body: JSON.stringify([{
            message_id: messageId,
            uid: msg.uid,
            boite: c.cle,
            de,
            de_nom: parse.from?.value?.[0]?.name || null,
            pour: env.pour,
            objet: env.objet ?? null,
            recu_le: (parse.date ?? new Date()).toISOString(),
            corps: corpsTexte(parse).slice(0, 60000),
            corps_html: typeof parse.html === "string" ? parse.html.slice(0, 200000) : null,
            in_reply_to: env.inReplyTo ?? null,
            references_: env.references ?? [],
            pieces: (parse.attachments ?? []).map((a) => ({
              nom: a.filename ?? "pièce jointe",
              type: a.contentType,
              taille: a.size,
            })),
            niveau: rec.niveau,
            raison: rec.raison,
            certain: rec.certain,
            contact_id: rec.contactId ?? null,
            immeuble_id: rec.ref?.immeubleId ?? null,
            estimation_id: rec.ref?.estimationId ?? null,
            proposition_id: rec.ref?.propositionId ?? null,
            dossier_id: rec.ref?.dossierId ?? null,
            mandat_id: rec.ref?.mandatId ?? null,
            candidats: rec.candidats ?? [],
            groupe: rec.groupe ?? false,
          }]),
        });
        /* Rien en retour = la ligne existait déjà : la relève est rejouable,
           c'est le comportement voulu, pas une erreur. */
        if (lignes.length === 0) bilan.doublons += 1; else bilan.entres += 1;
      } catch (e) {
        bilan.erreurs.push(`UID ${msg.uid} : ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } finally {
    verrou.release();
    await client.logout().catch(() => undefined);
  }

  await sb("fi_releve_etat", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify([{
      boite: c.cle,
      dernier_uid: bilan.dernierUid,
      derniere_le: new Date().toISOString(),
      dernier_message: bilan.erreurs.length
        ? `${bilan.erreurs.length} erreur(s) : ${bilan.erreurs[0]}`
        : `${bilan.entres} message(s) entré(s)`,
      lus: bilan.lus,
      ignores: bilan.ignores,
    }]),
  }).catch((e) => bilan.erreurs.push(`état de relève : ${String(e)}`));

  return bilan;
}

/** Adresse de la boîte relevée, pour l'afficher dans l'écran. */
/** Les adresses relevées, pour les afficher dans l'écran. */
export const boitesRelevees = async () => (await boitesARelever()).map((b) => b.adresse);

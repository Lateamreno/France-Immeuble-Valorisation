"use server";

// Leboncoin et SeLoger — ce que l'écran demande au serveur.
//
// Ce fichier prépare et mémorise : la case de chaque portail, le texte de
// l'annonce (automatique, ou celui que l'agent a retouché). Le transport vers
// les portails n'est pas encore écrit : il attend leur documentation et leurs
// identifiants. Rien ne part donc d'ici.

import { revalidatePath } from "next/cache";
import { getAgentFiche, getBien } from "@/lib/bubble/server";
import { blocages, chargeUtile, mandatEnVigueur, statutCible, type Blocage } from "@/lib/diffusion";
import { BAREME_HONORAIRES } from "@/lib/vitrine";
import { invaliderTable } from "@/lib/bo/cache-tables";
import { annoncePortail, PORTAILS, type AnnoncePortail, type Portail } from "./portails";

const BAREME = process.env.FI_BAREME_HONORAIRES_URL ?? BAREME_HONORAIRES;
const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function rpc(fn: string, args: Record<string, unknown>) {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : écriture impossible");
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Écriture Supabase ${res.status}: ${(await res.text()).slice(0, 200)}`);
  invaliderTable(args.p_table);
}

type Memoire = { coche?: boolean; titre?: string; texte?: string };
const memoire = (im: Record<string, unknown>): Partial<Record<Portail, Memoire>> =>
  (im.portails && typeof im.portails === "object" ? im.portails : {}) as Partial<Record<Portail, Memoire>>;

/** Le portail a-t-il ses identifiants dans l'environnement ? */
function branche(p: Portail): boolean {
  return p === "lbc"
    ? !!(process.env.LBC_API_KEY && process.env.LBC_PARTNER_NAME)
    : !!(process.env.SELOGER_CLIENT_ID && process.env.SELOGER_CLIENT_SECRET);
}

export type ApercuPortail = {
  portail: Portail;
  nom: string;
  sous: string;
  coche: boolean;
  branche: boolean;
  /** L'annonce calculée depuis la fiche. */
  auto: AnnoncePortail;
  /** Ce que l'agent a retouché, s'il l'a fait : c'est cela qui partira. */
  titre?: string;
  texte?: string;
  titreMax: number;
  texteMax: number;
};

export type ApercuPortails =
  | { ok: false; message: string }
  | { ok: true; blocages: Blocage[]; motif?: string; photo: boolean; portails: ApercuPortail[] };

export async function apercuPortails(immeubleId: string): Promise<ApercuPortails> {
  const b = await getBien(immeubleId);
  if (!b) return { ok: false, message: "Fiche introuvable." };
  const mandat = mandatEnVigueur(b.mandats);
  const { statut, motif } = statutCible(b, mandat);
  const agent = await getAgentFiche(String(b.im.AGENT ?? "")).catch(() => null);
  /* Le texte se prépare même quand le bien n'est pas publiable : on le relit
     avant d'avoir le droit de l'envoyer. */
  const charge = chargeUtile(b, mandat, agent, statut ?? "draft", BAREME);
  const m = memoire(b.im);
  return {
    ok: true,
    blocages: blocages(b, mandat),
    motif: statut ? undefined : motif,
    photo: charge.photos.length > 0,
    portails: (Object.keys(PORTAILS) as Portail[]).map((p) => ({
      portail: p,
      nom: PORTAILS[p].nom,
      sous: PORTAILS[p].sous,
      /* Décochés au départ, contrairement à Plein Bail et au site : une
         annonce sur un portail grand public se décide bien par bien. */
      coche: m[p]?.coche === true,
      branche: branche(p),
      auto: annoncePortail(charge, p, { enCopropriete: b.im.en_copropriete === true }),
      titre: m[p]?.titre,
      texte: m[p]?.texte,
      titreMax: PORTAILS[p].titreMax,
      texteMax: PORTAILS[p].texteMax,
    })),
  };
}

async function ecrire(immeubleId: string, portail: Portail, patch: Memoire) {
  const b = await getBien(immeubleId);
  if (!b) return { ok: false as const, message: "Fiche introuvable." };
  const m = memoire(b.im);
  const suivant = { ...m[portail], ...patch };
  for (const k of Object.keys(suivant) as (keyof Memoire)[]) if (suivant[k] === undefined || suivant[k] === "") delete suivant[k];
  await rpc("bo_patch_doc", { p_table: "bo_immeuble", p_id: immeubleId, p_patch: { portails: { ...m, [portail]: suivant } } });
  revalidatePath(`/bien/${immeubleId}`);
  return { ok: true as const };
}

/** Coche ou décoche un portail pour ce bien. Rien ne part : c'est le choix de l'agent, gardé. */
export async function cocherPortail(immeubleId: string, portail: Portail, coche: boolean) {
  if (!(portail in PORTAILS)) return { ok: false as const, message: "Portail inconnu." };
  return ecrire(immeubleId, portail, { coche });
}

/** Garde le titre et le texte retouchés ; vides, on revient au texte automatique. */
export async function enregistrerTextePortail(immeubleId: string, portail: Portail, v: { titre?: string; texte?: string }) {
  if (!(portail in PORTAILS)) return { ok: false as const, message: "Portail inconnu." };
  const { titreMax, texteMax } = PORTAILS[portail];
  const titre = (v.titre ?? "").trim();
  const texte = (v.texte ?? "").trim();
  if (titre.length > titreMax) return { ok: false as const, message: `Le titre dépasse ${titreMax} caractères.` };
  if (texte.length > texteMax) return { ok: false as const, message: `Le texte dépasse ${texteMax} caractères.` };
  return ecrire(immeubleId, portail, { titre: titre || undefined, texte: texte || undefined });
}

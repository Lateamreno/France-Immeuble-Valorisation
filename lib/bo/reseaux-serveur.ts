// Les réseaux sociaux sur la fiche d'un bien : préparer, publier, retirer.
//
// Mêmes trois règles que les portails (§7.13) : rien ne part sans le clic
// d'une personne connectée ; seulement un bien au statut 6 ou 7, sous un
// mandat qui autorise la publication en ligne, réseau coché, publication
// complète ; et une fiche qui change ne touche pas une publication déjà
// faite. Différence assumée : un bien qui perd son droit n'est PAS retiré
// d'office des réseaux — une publication est un message daté, pas une
// annonce tenue à jour. L'écran le signale et propose de la retirer.
//
// Module serveur seulement.
import { estDetail } from "@/lib/bo/vente-detail";
import "server-only";
import { getAgentFiche, getBien } from "@/lib/bubble/server";
import { blocages, chargeUtile, lireEtatSite, mandatEnVigueur, nomsACacher, mandatPermetLigne, type Blocage } from "@/lib/diffusion";
import { masquerNoms } from "@/lib/masquer-noms";
import { BAREME_HONORAIRES } from "@/lib/vitrine";
import { invaliderTable } from "@/lib/bo/cache-tables";
import { deposerPhotos, planPhotos } from "./photos-portails";
import { RESEAUX, droitReseau, photosPour, publicationReseau, type Publication, type Reseau } from "./reseaux";
import { lireConnexion, type CompteReseau } from "./reseaux-connexion";
import { ErreurMeta, publierFacebook, publierInstagram, retirerFacebook } from "./reseaux-meta";
import { ErreurLinkedin, clientLinkedin, publierLinkedin, retirerLinkedin } from "./reseaux-linkedin";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BAREME = process.env.FI_BAREME_HONORAIRES_URL ?? BAREME_HONORAIRES;
const SITE = (process.env.SITE_FI_PUBLIC_URL ?? "https://france-immeuble-refonte-site.vercel.app").replace(/\/+$/, "");

export type PublieReseau = { id: string; url?: string; le: string; par?: string; retireLe?: string; retireMotif?: string; remarque?: string };
export type MemoireReseau = { coche?: boolean; texte?: string; publie?: PublieReseau; anciennes?: PublieReseau[] };
type Memoires = Partial<Record<Reseau, MemoireReseau>>;

async function lireFiche(id: string): Promise<{ reseaux: Memoires; journal: unknown[] } | null> {
  if (!SB_KEY) return null;
  const r = await fetch(`${SB_URL}/rest/v1/bo_immeuble?select=reseaux:data->reseaux,journal:data->diffusion_journal&id=eq.${encodeURIComponent(id)}&limit=1`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store",
  }).catch(() => null);
  if (!r?.ok) return null;
  const [l] = (await r.json().catch(() => [])) as { reseaux: Memoires | null; journal: unknown[] | null }[];
  return l ? { reseaux: l.reseaux ?? {}, journal: Array.isArray(l.journal) ? l.journal : [] } : null;
}

/** Relit juste avant d'écrire : `bo_patch_doc` remplace la clé `reseaux` entière. */
export async function ecrireReseau(id: string, reseau: Reseau, fn: (m: MemoireReseau) => MemoireReseau, geste?: { par?: string; texte: string }) {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : écriture impossible");
  const f = await lireFiche(id);
  if (!f) throw new Error("Fiche introuvable.");
  const suivant = fn(f.reseaux[reseau] ?? {});
  for (const k of Object.keys(suivant) as (keyof MemoireReseau)[]) if (suivant[k] === undefined || suivant[k] === "") delete suivant[k];
  const p: Record<string, unknown> = { reseaux: { ...f.reseaux, [reseau]: suivant } };
  if (geste) p.diffusion_journal = [...f.journal, { le: new Date().toISOString(), agent: geste.par, destination: reseau, geste: geste.texte }].slice(-100);
  const r = await fetch(`${SB_URL}/rest/v1/rpc/bo_patch_doc`, {
    method: "POST",
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_table: "bo_immeuble", p_id: id, p_patch: p }),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Écriture Supabase ${r.status}: ${(await r.text()).slice(0, 200)}`);
  invaliderTable("bo_immeuble");
}

/** Où en est le branchement d'un réseau : prêt, ou ce qui manque. Jamais de secret. */
export type Branchement = { pret: boolean; manque?: string; compte?: CompteReseau; expireLe?: string | null };

export async function branchements(): Promise<Record<Reseau, Branchement>> {
  const [meta, li] = await Promise.all([lireConnexion("meta"), lireConnexion("linkedin")]);
  const fb: Branchement = meta?.compte.pageId
    ? { pret: true, compte: meta.compte }
    : { pret: false, manque: "La page Facebook n'est pas connectée (Réglages › Réseaux sociaux)." };
  const ig: Branchement = !meta
    ? { pret: false, manque: "Instagram n'est pas connecté (Réglages › Réseaux sociaux)." }
    : meta.compte.instagramId
      ? { pret: true, compte: meta.compte }
      : { pret: false, manque: "Aucun compte Instagram professionnel n'est relié à la page Facebook connectée." };
  const org = li?.compte.organisation ?? clientLinkedin()?.organisation;
  const expire = li?.expireLe && new Date(li.expireLe).getTime() < Date.now();
  const ln: Branchement = !li
    ? { pret: false, manque: "LinkedIn n'est pas connecté (Réglages › Réseaux sociaux)." }
    : !org ? { pret: false, manque: "Le numéro de la page LinkedIn (LINKEDIN_ORGANIZATION_ID) n'est pas posé dans Vercel." }
      : expire ? { pret: false, manque: "La connexion à LinkedIn a expiré (60 jours) : reconnectez le BO.", expireLe: li.expireLe }
        : { pret: true, compte: { ...li.compte, organisation: org }, expireLe: li.expireLe };
  return { facebook: fb, instagram: ig, linkedin: ln };
}

export type ReseauPret = {
  reseau: Reseau;
  nom: string;
  coche: boolean;
  auto: Publication;
  /** Le texte retouché par l'agent, s'il l'a fait : c'est lui qui partira. */
  texte?: string;
  texteMax: number;
  photos: number;
  manquePhotos?: string;
  branchement: Branchement;
  publie?: PublieReseau;
  anciennes: PublieReseau[];
};

export type PreparationReseaux = {
  droit: { ok: boolean; motif?: string };
  blocages: Blocage[];
  lien?: string;
  premierePhoto?: string;
  reseaux: ReseauPret[];
};

const enLigne = (p?: PublieReseau) => !!p?.id && !p.retireLe;

export async function preparerReseaux(immeubleId: string): Promise<PreparationReseaux | null> {
  const b = await getBien(immeubleId);
  if (!b) return null;
  const mandat = mandatEnVigueur(b.mandats);
  const agent = await getAgentFiche(String((mandat?.AGENT as string | undefined) ?? b.im.AGENT ?? "")).catch(() => null);
  const charge = chargeUtile(b, mandat, agent, "online", BAREME);
  const enCopropriete = b.im.en_copropriete === true;
  const venduSeul = enCopropriete || estDetail(b.im);
  const site = lireEtatSite(b.im);
  const lien = site.publie && site.slug ? `${SITE}/immeubles-a-vendre/${site.slug}/` : undefined;
  const memo = (b.im.reseaux && typeof b.im.reseaux === "object" ? b.im.reseaux : {}) as Memoires;
  const br = await branchements();
  const plan = planPhotos(immeubleId, charge, publicationReseau(charge, "facebook", { enCopropriete, venduSeul }).etiquette).photos;
  const reseaux = (Object.keys(RESEAUX) as Reseau[]).map((reseau): ReseauPret => {
    const pub = publicationReseau(charge, reseau, { enCopropriete, venduSeul, lien });
    /* MAV, 17/12 : ni enseigne ni locataire dans une publication. */
    const auto = { ...pub, texte: masquerNoms(pub.texte, nomsACacher(b)) };
    const ph = photosPour(reseau, plan.map((p) => p.url));
    const m = memo[reseau] ?? {};
    return {
      reseau, nom: RESEAUX[reseau].nom, coche: m.coche === true, auto, texte: m.texte ? masquerNoms(m.texte, nomsACacher(b)) : undefined, texteMax: RESEAUX[reseau].texteMax,
      photos: ph.urls.length, manquePhotos: ph.manque, branchement: br[reseau],
      publie: enLigne(m.publie) ? m.publie : undefined, anciennes: m.anciennes ?? [],
    };
  });
  return {
    droit: droitReseau(b.im.Statut, mandatPermetLigne(mandat)),
    blocages: blocages(b, mandat),
    lien,
    premierePhoto: plan[0]?.source,
    reseaux,
  };
}

export type ResultatReseau = { ok: boolean; message: string; details?: string[]; url?: string };

export async function publierReseau(immeubleId: string, reseau: Reseau, par: string | undefined): Promise<ResultatReseau> {
  const b = await getBien(immeubleId);
  if (!b) return { ok: false, message: "Fiche introuvable." };
  const prep = await preparerReseaux(immeubleId);
  const r = prep?.reseaux.find((x) => x.reseau === reseau);
  if (!prep || !r) return { ok: false, message: "Fiche introuvable." };
  if (!r.coche) return { ok: false, message: `Cochez d'abord ${r.nom} pour ce bien.` };
  if (!prep.droit.ok) return { ok: false, message: prep.droit.motif ?? "Ce bien ne peut pas être publié en ligne." };
  if (prep.blocages.length) return { ok: false, message: "Le bien n'est pas publiable.", details: prep.blocages.map((x) => x.label) };
  if (r.auto.manques.length) return { ok: false, message: "La publication est incomplète.", details: r.auto.manques };
  if (r.manquePhotos) return { ok: false, message: r.manquePhotos };
  if (!r.branchement.pret) return { ok: false, message: r.branchement.manque ?? `${r.nom} n'est pas connecté.` };
  if (r.publie) return { ok: false, message: `Ce bien est déjà publié sur ${r.nom} (le ${new Date(r.publie.le).toLocaleDateString("fr-FR")}). Retirez cette publication avant d'en refaire une.` };
  const texte = r.texte ?? r.auto.texte;

  /* Les photos d'abord, dans le seau public des annonces : les réseaux les téléchargent par leur adresse. */
  const mandat = mandatEnVigueur(b.mandats);
  const agent = await getAgentFiche(String((mandat?.AGENT as string | undefined) ?? b.im.AGENT ?? "")).catch(() => null);
  const charge = chargeUtile(b, mandat, agent, "online", BAREME);
  const plan = planPhotos(immeubleId, charge, r.auto.etiquette).photos.slice(0, RESEAUX[reseau].photosMax);
  const depot = await deposerPhotos(plan);
  if (!depot.urls.length || depot.echecs) return { ok: false, message: "Les photos n'ont pas pu être préparées : rien n'a été publié. Réessayez." };

  try {
    let fait: { id: string; url?: string; remarque?: string };
    if (reseau === "linkedin") {
      const c = await lireConnexion("linkedin");
      const org = c?.compte.organisation ?? clientLinkedin()?.organisation;
      if (!c || !org) return { ok: false, message: "LinkedIn n'est pas connecté." };
      fait = await publierLinkedin(c.jeton, org, texte, depot.urls, `Photo de l'immeuble à vendre à ${String(charge.bien.ville ?? "")}`.trim());
    } else {
      const c = await lireConnexion("meta");
      if (!c?.compte.pageId) return { ok: false, message: "Facebook n'est pas connecté." };
      fait = reseau === "facebook"
        ? await publierFacebook(c.jeton, c.compte.pageId, texte, depot.urls)
        : await publierInstagram(c.jeton, c.compte.instagramId ?? "", texte, depot.urls);
    }
    await ecrireReseau(immeubleId, reseau, (m) => ({
      ...m,
      publie: { id: fait.id, url: fait.url, le: new Date().toISOString(), par, remarque: fait.remarque },
    }), { par, texte: `publié sur ${RESEAUX[reseau].nom}` });
    return { ok: true, message: `Publié sur ${RESEAUX[reseau].nom}.${fait.remarque ? ` ${fait.remarque}` : ""}`, url: fait.url };
  } catch (e) {
    const m = e instanceof ErreurMeta || e instanceof ErreurLinkedin || e instanceof Error ? e.message : String(e);
    console.error(`[reseaux] ${reseau} refusé`, m);
    return { ok: false, message: `${RESEAUX[reseau].nom} a refusé la publication : ${m}` };
  }
}

export async function retirerReseau(immeubleId: string, reseau: Reseau, motif: string, par: string | undefined): Promise<ResultatReseau> {
  const f = await lireFiche(immeubleId);
  const p = f?.reseaux[reseau]?.publie;
  if (!f || !enLigne(p)) return { ok: false, message: "Aucune publication en cours sur ce réseau." };
  if (reseau === "instagram") {
    /* L'API d'Instagram ne supprime pas une publication : on la note retirée,
       et l'agent la supprime dans l'application. */
    await ecrireReseau(immeubleId, reseau, (m) => ({ ...m, publie: undefined, anciennes: [...(m.anciennes ?? []), { ...p!, retireLe: new Date().toISOString(), retireMotif: motif }].slice(-10) }), { par, texte: `noté retiré d'Instagram (${motif})` });
    return { ok: true, message: "Noté. Instagram ne permet pas de supprimer une publication depuis le BO : supprimez-la dans l'application Instagram.", url: p!.url };
  }
  try {
    if (reseau === "facebook") {
      const c = await lireConnexion("meta");
      if (!c) return { ok: false, message: "Facebook n'est pas connecté." };
      await retirerFacebook(c.jeton, p!.id);
    } else {
      const c = await lireConnexion("linkedin");
      if (!c) return { ok: false, message: "LinkedIn n'est pas connecté." };
      await retirerLinkedin(c.jeton, p!.id);
    }
  } catch (e) {
    return { ok: false, message: `${RESEAUX[reseau].nom} a refusé le retrait : ${e instanceof Error ? e.message : String(e)}` };
  }
  await ecrireReseau(immeubleId, reseau, (m) => ({ ...m, publie: undefined, anciennes: [...(m.anciennes ?? []), { ...p!, retireLe: new Date().toISOString(), retireMotif: motif }].slice(-10) }), { par, texte: `retiré de ${RESEAUX[reseau].nom} (${motif})` });
  return { ok: true, message: `Publication retirée de ${RESEAUX[reseau].nom}.` };
}

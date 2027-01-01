"use server";

// Scinder un immeuble en lots à vendre (CLAUDE.md §7.11, étape 2). Le calcul
// est dans lib/bo/scission.ts ; ici, on écrit.
//
// Une fiche par unité de vente (un lot, et les caves ou parkings qui partent
// avec lui). La fiche reçoit sa propre ligne d'état locatif — copie du lot, de
// son bail et de son locataire, chacune gardant le lien vers sa ligne d'origine
// (`origine`) — et se range sous le mandat de l'immeuble : un seul mandat pour
// tous les lots (MAV, 20/11). Rien n'est commercialisé d'office.

import { revalidatePath } from "next/cache";
import { fetchAll } from "@/lib/bubble/server";
import { authActive, compteCourant } from "@/lib/auth/comptes";
import { invaliderTable } from "@/lib/bo/cache-tables";
import { mandatEnVigueur } from "@/lib/diffusion";
import {
  concerne, copiePour, docFicheLot, docFicheReunie, ficheDeLUnite, ficheLotDe, grilleDesMandats, refusReunion, unitesDeVente,
} from "@/lib/bo/scission";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";

async function rpc(fn: string, args: Record<string, unknown>) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente : écriture impossible");
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Écriture Supabase ${res.status} (${fn}) : ${(await res.text()).slice(0, 200)}`);
  invaliderTable(args.p_table);
}

const newId = () => `app_${Date.now()}x${Math.floor(Math.random() * 1e12).toString().padStart(12, "0")}`;
const ID = /^[\w-]+$/;
const egal = (cle: string, value: string) => [{ key: cle, constraint_type: "equals" as const, value }];

export type ResultatScission =
  | { ok: true; creees: { id: string; libelle: string }[]; dejaFaites: number }
  | { ok: false; message: string };

/**
 * Crée la fiche de chaque unité demandée (désignée par son lot principal).
 * Une unité qui a déjà sa fiche est passée, pas dupliquée.
 */
export async function scinderLots(immeubleId: string, unites: string[]): Promise<ResultatScission> {
  if (!ID.test(immeubleId) || unites.length === 0 || unites.some((u) => !ID.test(u))) {
    return { ok: false, message: "Demande incomplète." };
  }
  const moi = await compteCourant();
  if (!moi && authActive()) return { ok: false, message: "Session expirée : reconnectez-vous." };

  const [[im], lots, baux, locataires, adresses, mandats, enfants] = await Promise.all([
    fetchAll("immeuble", egal("_id", immeubleId), 1),
    fetchAll("lot", egal("IMMEUBLE", immeubleId), 250),
    fetchAll("bail", egal("IMMEUBLE", immeubleId), 100).catch(() => []),
    fetchAll("locataire", egal("IMMEUBLE", immeubleId), 100).catch(() => []),
    fetchAll("adresse", egal("IMMEUBLE", immeubleId), 2).catch(() => []),
    fetchAll("mandat", [{ key: "IMMEUBLEs", constraint_type: "contains", value: immeubleId }], 50).catch(() => []),
    fetchAll("immeuble", egal("lot_de", immeubleId), 300).catch(() => []),
  ]);
  if (!im) return { ok: false, message: "Immeuble introuvable." };
  if (typeof im.lot_de === "string" && im.lot_de) return { ok: false, message: "Cette fiche est déjà celle d'un lot : elle ne se scinde pas." };

  /* Le prix signé au mandat par lots fait foi ; à défaut, les prix retenus. */
  const grille = grilleDesMandats(mandats);
  const toutes = unitesDeVente(lots, grille?.lignes ?? []);
  const fiches = enfants.map(ficheLotDe);
  const mandat = mandatEnVigueur(mandats);
  /* Même règle que la vue Copropriété : le taux du mandat (par lots d'abord),
     5 % à défaut. */
  const tauxMandat = Number(String(mandat?.honos_taux ?? "").replace(",", "."));
  const taux = grille?.taux ?? (tauxMandat > 0 ? tauxMandat : 5);
  const creees: { id: string; libelle: string }[] = [];
  let dejaFaites = 0;

  for (const uid of unites) {
    const u = toutes.find((x) => x.id === uid);
    if (!u) return { ok: false, message: "Un des lots demandés n'est plus à l'état locatif : rechargez la page." };
    if (ficheDeLUnite(u, fiches)) { dejaFaites++; continue; }

    const ficheId = newId();
    const maintenant = new Date().toISOString();
    await rpc("bo_insert_doc", {
      p_table: "bo_immeuble",
      p_id: ficheId,
      p_doc: { ...docFicheLot(im, u, taux, maintenant), ...(moi?.agent_id ? { "Created By": moi.agent_id } : {}) },
    });

    /* Les copies : d'abord les identifiants, pour traduire les renvois
       (cave → son lot, bail → ses lots et ses locataires). */
    const lotsUnite = lots.filter((l) => u.lotIds.includes(String(l._id)));
    const bauxUnite = baux.filter((b) => concerne(b, u.lotIds));
    const locsUnite = locataires.filter((l) => concerne(l, u.lotIds));
    const corr = new Map<string, string>();
    for (const d of [...lotsUnite, ...bauxUnite, ...locsUnite]) corr.set(String(d._id), newId());
    const inserer = (table: string, d: Record<string, unknown>) => rpc("bo_insert_doc", {
      p_table: table, p_id: corr.get(String(d._id)), p_doc: copiePour(d, ficheId, maintenant, corr),
    });
    await Promise.all([
      ...lotsUnite.map((l) => inserer("bo_lot", l)),
      ...bauxUnite.map((b) => inserer("bo_bail", b)),
      ...locsUnite.map((l) => inserer("bo_locataire", l)),
      ...(adresses[0] ? [rpc("bo_insert_doc", {
        p_table: "bo_adresse", p_id: newId(), p_doc: copiePour(adresses[0], ficheId, maintenant, corr),
      })] : []),
    ]);
    /* Surface, loyers et occupation de la fiche se calculent sur ses lots. */
    await rpc("bo_recompute_immeuble", { p_id: ficheId });
    creees.push({ id: ficheId, libelle: u.libelle });
    fiches.push(ficheLotDe({ _id: ficheId, lots_origine: u.lotIds, lot_libelle: u.libelle }));
  }

  /* Un seul mandat pour tous les lots : celui de l'immeuble couvre aussi ses
     fiches de lots. Le registre n'est pas touché — même numéro, même mandat. */
  /* Le mandat par lots est celui de la vente lot par lot : quand il existe,
     c'est lui seul qui couvre les fiches (le mandat en bloc a un autre prix) ;
     sinon, le mandat en vigueur de l'immeuble. */
  const parLots = mandats.filter((m) => m.par_lots === true && String(m.Statut ?? "") !== "Annulé");
  const couvrants = parLots.length ? parLots : mandat ? [mandat] : [];
  if (creees.length > 0) {
    for (const m of [...new Map(couvrants.map((x) => [String(x._id), x])).values()]) {
      const couverts = Array.isArray(m.IMMEUBLEs) ? (m.IMMEUBLEs as unknown[]).map(String) : [immeubleId];
      await rpc("bo_patch_doc", {
        p_table: "bo_mandat", p_id: String(m._id),
        p_patch: { IMMEUBLEs: [...new Set([...couverts, ...creees.map((c) => c.id)])] },
      });
    }
  }

  revalidatePath("/", "layout");
  revalidatePath("/decoupe");
  revalidatePath(`/bien/${immeubleId}`);
  return { ok: true, creees, dejaFaites };
}

export type ResultatReunion = { ok: true; id: string; libelle: string } | { ok: false; message: string };

/**
 * Une offre sur plusieurs lots (MAV, 20/11) : les fiches choisies se
 * réunissent en une seule, qui porte l'offre et le suivi de la vente. Chaque
 * fiche réunie est archivée (« Réunie dans … ») et ses lignes d'état locatif
 * sont recopiées dans la nouvelle, liées à leur ligne de l'immeuble. Le mandat
 * qui couvrait les lots couvre la fiche réunie.
 */
export async function reunirLots(immeubleId: string, ficheIds: string[]): Promise<ResultatReunion> {
  if (!ID.test(immeubleId) || ficheIds.some((f) => !ID.test(f))) return { ok: false, message: "Demande incomplète." };
  const moi = await compteCourant();
  if (!moi && authActive()) return { ok: false, message: "Session expirée : reconnectez-vous." };
  const ids = [...new Set(ficheIds)];
  const fiches = (await Promise.all(ids.map((id) => fetchAll("immeuble", egal("_id", id), 1).then((r) => r[0])))).filter(Boolean);
  if (fiches.length !== ids.length) return { ok: false, message: "Un des lots est introuvable : rechargez la page." };
  const refus = refusReunion(fiches, immeubleId);
  if (refus) return { ok: false, message: refus };

  const maintenant = new Date().toISOString();
  const nouvelleId = newId();
  const doc = docFicheReunie(fiches, maintenant);
  await rpc("bo_insert_doc", {
    p_table: "bo_immeuble", p_id: nouvelleId,
    p_doc: { ...doc, ...(moi?.agent_id ? { "Created By": moi.agent_id } : {}) },
  });
  for (const f of fiches) {
    const fid = String(f._id);
    const [lots, baux, locataires] = await Promise.all([
      fetchAll("lot", egal("IMMEUBLE", fid), 100),
      fetchAll("bail", egal("IMMEUBLE", fid), 50).catch(() => []),
      fetchAll("locataire", egal("IMMEUBLE", fid), 50).catch(() => []),
    ]);
    const corr = new Map<string, string>();
    for (const d of [...lots, ...baux, ...locataires]) corr.set(String(d._id), newId());
    const inserer = (table: string, d: Record<string, unknown>) => rpc("bo_insert_doc", {
      p_table: table, p_id: corr.get(String(d._id)),
      /* Le lien reste vers la ligne de l'IMMEUBLE, pas vers la copie du lot. */
      p_doc: { ...copiePour(d, nouvelleId, maintenant, corr), origine: typeof d.origine === "string" && d.origine ? d.origine : String(d._id) },
    });
    await Promise.all([
      ...lots.map((l) => inserer("bo_lot", l)),
      ...baux.map((b) => inserer("bo_bail", b)),
      ...locataires.map((l) => inserer("bo_locataire", l)),
    ]);
    await rpc("bo_patch_doc", {
      p_table: "bo_immeuble", p_id: fid,
      p_patch: {
        archived: true, motif_archivage: `Réuni avec d'autres lots pour une offre (${String(doc.lot_libelle)})`,
        date_archivage: maintenant, reuni_dans: nouvelleId,
      },
    });
  }
  await rpc("bo_recompute_immeuble", { p_id: nouvelleId });

  /* Le mandat qui couvrait ces lots couvre la fiche réunie. */
  const mandats = await fetchAll("mandat", [{ key: "IMMEUBLEs", constraint_type: "contains", value: ids[0] }], 20).catch(() => []);
  for (const m of mandats) {
    const couverts = Array.isArray(m.IMMEUBLEs) ? (m.IMMEUBLEs as unknown[]).map(String) : [];
    await rpc("bo_patch_doc", { p_table: "bo_mandat", p_id: String(m._id), p_patch: { IMMEUBLEs: [...new Set([...couverts, nouvelleId])] } });
  }

  revalidatePath("/", "layout");
  revalidatePath("/decoupe");
  revalidatePath(`/bien/${immeubleId}`);
  return { ok: true, id: nouvelleId, libelle: String(doc.lot_libelle) };
}

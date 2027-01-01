import "server-only";

/* Les autres dossiers envoyés à un acquéreur et restés sans réponse, pour les
 * glisser dans son remerciement (MAV, 18/12 : « demande en plus leur avis sur
 * tous les immeubles sur lesquels ils n'ont pas répondu »).
 *
 * Retenu : une proposition « Envoyée » à ce contact, relances non coupées, sur
 * un bien encore à proposer (statut 5 ou 6, pas en attente, mandat vivant —
 * `biensEnVente`), sans réponse enregistrée (`fi_reponse`) et sans offre du
 * contact sur ce bien. Le bien de la réponse elle-même est écarté. Un seul
 * dossier par bien, le plus récent d'abord.
 */

import { biensEnVente } from "@/lib/bo/relances-auto-serveur";
import { derniersDossiers } from "@/lib/bo/piece-dossier";
import { lienDuDossier } from "@/lib/bo/lien-dossier";
import { resumeDepuisDoc } from "@/lib/bo/resume-immeuble";
import { couplesAvecOffre, cleSuite } from "@/lib/bo/proposition-suites";
import type { AutreDossier } from "@/lib/bo/remerciement";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

async function lire<T>(chemin: string): Promise<T[]> {
  if (!SB_KEY) return [];
  const r = await fetch(`${SB_URL}/rest/v1/${chemin}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store",
  }).catch(() => null);
  return r?.ok ? ((await r.json()) as T[]) : [];
}

const enListe = (ids: string[]) => encodeURIComponent(`(${ids.map((x) => `"${x.replace(/"/g, "")}"`).join(",")})`);

export async function autresDossiersSansReponse(contactId: string, saufImmeuble?: string | null): Promise<AutreDossier[]> {
  if (!contactId) return [];
  const props = (await lire<{ data: Record<string, unknown> }>(
    `bo_proposition?select=data&data->>ACHETEUR=eq.${encodeURIComponent(contactId)}`
      + `&data->>Statut=eq.${encodeURIComponent("Envoyée")}&data->>stop_relances_yn=not.eq.true&limit=500`,
  )).map((r) => r.data).filter((p) => S(p.IMMEUBLE) && S(p.IMMEUBLE) !== saufImmeuble);
  if (!props.length) return [];

  const propIds = props.map((p) => String(p._id ?? "")).filter(Boolean);
  const [enVente, reponses, offres] = await Promise.all([
    biensEnVente().then((x) => new Set(x)),
    lire<{ proposition_id: string }>(`fi_reponse?select=proposition_id&proposition_id=in.${enListe(propIds)}`),
    lire<{ data: Record<string, unknown> }>(`bo_offre?select=data&data=cs.${encodeURIComponent(JSON.stringify({ ACHETEURs: [contactId] }))}`),
  ]);
  const repondu = new Set(reponses.map((r) => r.proposition_id));
  const avecOffre = couplesAvecOffre(offres.map((o) => o.data));

  const geste = (p: Record<string, unknown>) => S(p.date_last_relance) ?? S(p.date_envoi) ?? S(p["Created Date"]) ?? "";
  const vus = new Set<string>();
  const retenues = props
    .filter((p) => !repondu.has(String(p._id)))
    .sort((a, b) => geste(b).localeCompare(geste(a)))
    .filter((p) => {
      const im = String(p.IMMEUBLE);
      if (vus.has(im) || !enVente.has(im) || avecOffre.has(cleSuite(contactId, im))) return false;
      vus.add(im);
      return true;
    });
  /* Un bien dont une autre proposition a déjà reçu une réponse n'est pas « sans réponse ». */
  const imRepondus = new Set(props.filter((p) => repondu.has(String(p._id))).map((p) => String(p.IMMEUBLE)));
  const finales = retenues.filter((p) => !imRepondus.has(String(p.IMMEUBLE)));
  if (!finales.length) return [];

  const ims = finales.map((p) => String(p.IMMEUBLE));
  const [immeubles, dossiers] = await Promise.all([
    lire<{ id: string; data: Record<string, unknown> }>(`bo_immeuble?select=id,data&id=in.${enListe(ims)}`),
    derniersDossiers(ims),
  ]);
  const parId = new Map(immeubles.map((r) => [r.id, r.data]));
  return ims.flatMap((id) => {
    const im = parId.get(id);
    if (!im) return [];
    const d = dossiers.get(id);
    const l = lienDuDossier(d);
    return [{ immeubleId: id, resume: resumeDepuisDoc(im, { dossier: d }), lien: l && !l.aRemplacer ? l.url : undefined }];
  });
}

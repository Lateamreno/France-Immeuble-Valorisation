// Les photos d'une annonce, telles qu'un portail vient les chercher.
//
// SeLoger et Leboncoin ne reçoivent pas les images : ils les TÉLÉCHARGENT à
// l'adresse qu'on leur donne. Il leur faut donc une adresse publique, stable
// (pas de jeton qui expire) et courte (256 caractères au plus chez SeLoger).
// D'où le seau public `annonces` : il ne reçoit que les copies des photos
// d'une annonce qu'un agent a décidé de publier — des images publiques par
// nature —, ramenées à 1 600 px, la première portant l'étiquette de rendement.
// Rien n'y est déposé avant le clic « Publier », et le retrait de l'annonce
// l'efface.
//
// Le nom du fichier porte l'empreinte de la photo (et de l'étiquette) : une
// photo qui change a une nouvelle adresse, ce qui est exactement le signal
// que SeLoger attend pour la retélécharger.
import "server-only";
import { createHash } from "node:crypto";
import type { ChargeUtile } from "@/lib/diffusion";
import { DOSSIER_FACADE } from "@/lib/bo/facade";
import { octetsPhoto, photoEtiquetee, type Etiquette } from "./photo-portail";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SEAU = "annonces";

export type PhotoPrevue = { source: string; chemin: string; url: string; etiquette?: Etiquette };

const propre = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, "-");

/** Une capture Street View n'a rien à faire dans une annonce (conditions de Google). */
const estFacadeRue = (url: string) => new URL(url, "https://bo.invalid").searchParams.get("s")?.startsWith(`${DOSSIER_FACADE}/`) === true;

/**
 * Ce qui partira, sans rien télécharger ni déposer : les adresses sont
 * calculées d'avance, ce qui permet de montrer l'annonce complète avant le clic.
 */
export function planPhotos(immeubleId: string, charge: ChargeUtile, etiquette?: Etiquette): { photos: PhotoPrevue[]; ecartees: number } {
  const retenues = charge.photos.filter((p) => !estFacadeRue(p.url));
  const photos = retenues.map((p, i) => {
    const e = i === 0 ? etiquette : undefined;
    /* « r2 » : le dessin retenu par MAV le 15/12 ; changer de dessin change
       l'adresse, et SeLoger retélécharge la photo. Le cadre aussi (une photo
       par portail). */
    const marque = e ? `-${createHash("sha256").update(`r2|${e.libelle}|${e.valeur}|${e.cadre ?? 1}`).digest("hex").slice(0, 8)}` : "";
    const chemin = `${propre(immeubleId)}/${i}-${p.empreinte}${marque}.jpg`;
    return { source: p.url, chemin, url: `${SB_URL}/storage/v1/object/public/${SEAU}/${chemin}`, etiquette: e };
  });
  return { photos, ecartees: charge.photos.length - retenues.length };
}

/** Dépose les photos qui n'y sont pas encore. Rend celles qui sont en place, dans l'ordre. */
export async function deposerPhotos(plan: PhotoPrevue[]): Promise<{ urls: string[]; echecs: number }> {
  if (!SB_KEY) return { urls: [], echecs: plan.length };
  const faites = await Promise.all(
    plan.map(async (p) => {
      try {
        const deja = await fetch(p.url, { method: "HEAD", cache: "no-store" }).catch(() => null);
        if (deja?.ok) return p.url;
        const brut = await octetsPhoto(p.source);
        if (!brut) return null;
        const jpeg = await photoEtiquetee(brut, p.etiquette);
        const res = await fetch(`${SB_URL}/storage/v1/object/${SEAU}/${p.chemin}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${SB_KEY}`, "Content-Type": "image/jpeg", "x-upsert": "true", "Cache-Control": "public, max-age=31536000" },
          body: new Uint8Array(jpeg),
          cache: "no-store",
        });
        if (!res.ok) console.error("[portails] photo non déposée", { chemin: p.chemin, status: res.status });
        return res.ok ? p.url : null;
      } catch (e) {
        console.error("[portails] photo non déposée", { chemin: p.chemin, message: e instanceof Error ? e.message : String(e) });
        return null;
      }
    }),
  );
  const urls = faites.filter((u): u is string => !!u);
  return { urls, echecs: plan.length - urls.length };
}

/** Efface les photos d'un bien du seau public : l'annonce est retirée de tous les portails. */
export async function effacerPhotos(immeubleId: string): Promise<number> {
  if (!SB_KEY) return 0;
  const dossier = propre(immeubleId);
  const entetes = { Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" };
  const liste = await fetch(`${SB_URL}/storage/v1/object/list/${SEAU}`, {
    method: "POST", headers: entetes, body: JSON.stringify({ prefix: `${dossier}/`, limit: 200 }), cache: "no-store",
  }).catch(() => null);
  if (!liste?.ok) return 0;
  const noms = ((await liste.json().catch(() => [])) as { name?: string }[]).map((o) => o.name).filter((n): n is string => !!n);
  if (!noms.length) return 0;
  const res = await fetch(`${SB_URL}/storage/v1/object/${SEAU}`, {
    method: "DELETE", headers: entetes, body: JSON.stringify({ prefixes: noms.map((n) => `${dossier}/${n}`) }), cache: "no-store",
  }).catch(() => null);
  return res?.ok ? noms.length : 0;
}

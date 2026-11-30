import "server-only";
import sharp from "sharp";

// Les cartes Google du BO, demandées côté serveur.
//
// 30/11/26 — le dossier de Paris 4e est sorti avec deux images cassées à la
// place de ses cartes. La page du dossier demandait ses cartes au relais
// `/api/staticmap` depuis le navigateur qui fabrique le PDF : une requête de
// plus, qui pouvait échouer sans que personne ne le voie, et dont la raison
// n'était écrite nulle part. Désormais le serveur va chercher la carte
// lui-même, réessaie une fois, écrit le refus de Google au journal, et la
// page reçoit l'image toute faite. Une carte qui manque se dit en toutes
// lettres, avec sa raison.

export type DemandeCarte = { lat: number; lon: number; z: number; w: number; h: number; pin?: string | null; sat?: boolean };
export type Carte =
  | { ok: true; octets: Buffer; type: string }
  | { ok: false; status: number; motif: string };

const cle = () => process.env.GOOGLE_MAPS_SERVER_KEY ?? process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
export const cartesConfigurees = () => !!cle();

const borne = (v: number, min: number, max: number, defaut: number) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : defaut);

/** L'adresse Google d'une carte. La clé y figure : ne jamais la rendre ni l'écrire au journal. */
function adresseGoogle(d: DemandeCarte, k: string): string {
  const z = borne(d.z, 1, 20, 14), w = borne(d.w, 80, 640, 400), h = borne(d.h, 80, 640, 300);
  /* Retour #203 : un point discret au zoom région, la goutte au zoom quartier. */
  const marqueur = d.pin === "0" ? ""
    : d.pin === "petit" ? `&markers=size:tiny%7Ccolor:red%7C${d.lat},${d.lon}`
      : `&markers=color:red%7C${d.lat},${d.lon}`;
  return `https://maps.googleapis.com/maps/api/staticmap?center=${d.lat},${d.lon}`
    + `&zoom=${z}&size=${w}x${h}&scale=2&maptype=${d.sat ? "hybrid" : "roadmap"}${marqueur}&key=${k}`;
}

/** Une carte, avec une seconde tentative : un refus passager de Google ne doit pas trouer un dossier. */
export async function carteGoogle(d: DemandeCarte): Promise<Carte> {
  const k = cle();
  if (!k) return { ok: false, status: 404, motif: "clé Google Maps non configurée" };
  if (!Number.isFinite(d.lat) || !Number.isFinite(d.lon)) return { ok: false, status: 400, motif: "coordonnées manquantes" };
  let dernier: Carte = { ok: false, status: 0, motif: "aucune réponse" };
  for (let essai = 1; essai <= 2; essai++) {
    try {
      const r = await fetch(adresseGoogle(d, k), { next: { revalidate: 86400 }, signal: AbortSignal.timeout(12_000) });
      const type = r.headers.get("Content-Type") ?? "";
      if (r.ok && type.startsWith("image/")) return { ok: true, octets: Buffer.from(await r.arrayBuffer()), type };
      /* Google donne le motif du refus en clair (clé restreinte, facturation, quota). */
      dernier = { ok: false, status: r.status, motif: (await r.text()).replace(/\s+/g, " ").slice(0, 300) || `réponse ${type || "vide"}` };
    } catch (e) {
      dernier = { ok: false, status: 0, motif: e instanceof Error ? e.message : String(e) };
    }
    console.error("[cartes] Google Maps a refusé", { essai, zoom: d.z, status: dernier.status, motif: dernier.motif });
    if (essai === 1) await new Promise((ok) => setTimeout(ok, 600));
  }
  return dernier;
}

/** Relit une adresse du relais (`/api/staticmap?lat=…&lon=…&z=…`). */
export function demandeDepuisUrl(url: string): DemandeCarte | null {
  const p = new URL(url, "https://bo.invalid").searchParams;
  const nb = (c: string) => { const v = p.get(c); return v === null || v.trim() === "" ? NaN : Number(v); };
  const lat = nb("lat"), lon = nb("lon");
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon, z: nb("z"), w: nb("w"), h: nb("h"), pin: p.get("pin"), sat: p.get("sat") === "1" };
}

export type CartesDossier = { region: string; quartier: string };

/**
 * Les deux cartes du dossier, incrustées dans la page (JPEG en `data:`), pour
 * que le PDF ne dépende plus d'aucune requête d'image. Si Google refuse, on
 * rend la raison : le dossier l'écrit à la place de la carte.
 */
export async function incrusterCartes(cartes: CartesDossier | null): Promise<{ cartes: CartesDossier | null; erreur?: string }> {
  if (!cartes) return { cartes: null };
  const une = async (url: string) => {
    const d = demandeDepuisUrl(url);
    if (!d) return { ok: false as const, status: 400, motif: "coordonnées manquantes" };
    const c = await carteGoogle(d);
    if (!c.ok) return c;
    const jpeg = await sharp(c.octets).jpeg({ quality: 88 }).toBuffer().catch(() => null);
    return { ok: true as const, uri: jpeg ? `data:image/jpeg;base64,${jpeg.toString("base64")}` : `data:${c.type};base64,${c.octets.toString("base64")}` };
  };
  const [region, quartier] = await Promise.all([une(cartes.region), une(cartes.quartier)]);
  if (region.ok && quartier.ok) return { cartes: { region: region.uri, quartier: quartier.uri } };
  const ko = !region.ok ? region : !quartier.ok ? quartier : null;
  return { cartes: null, erreur: `Carte indisponible : Google Maps a répondu ${ko?.status || "sans réponse"} — ${ko?.motif ?? ""}`.trim() };
}

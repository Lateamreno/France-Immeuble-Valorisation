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

export type DemandeCarte = { lat: number; lon: number; z: number; w: number; h: number; pin?: string | null; sat?: boolean;
  /** Sans les points d'intérêt ni les stations de Google : le dossier d'un local y pose les siens (lot 2, 14/12). */
  epure?: boolean };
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
    + `&zoom=${z}&size=${w}x${h}&scale=2&maptype=${d.sat ? "hybrid" : "roadmap"}${marqueur}`
    + (d.epure ? "&style=feature:poi%7Cvisibility:off&style=feature:transit%7Cvisibility:off" : "")
    + `&key=${k}`;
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
  return { lat, lon, z: nb("z"), w: nb("w"), h: nb("h"), pin: p.get("pin"), sat: p.get("sat") === "1", epure: p.get("epure") === "1" };
}

/** Le refus de Google, dit pour quelqu'un qui n'a pas la console sous les yeux. */
export function raisonEnClair(status: number, motif: string): string {
  if (/enable billing/i.test(motif)) return "la facturation est désactivée sur le projet Google Cloud de la clé Google Maps";
  if (/api key is invalid|api key not valid/i.test(motif)) return "la clé Google Maps est refusée";
  if (/not authorized|referer|ip address/i.test(motif)) return "la clé Google Maps n'est pas autorisée pour cet usage (restriction de la clé)";
  if (/quota|rate limit|exceeded/i.test(motif)) return "le quota de cartes Google est dépassé";
  if (status === 404) return "la clé Google Maps n'est pas posée";
  if (status === 0) return `Google Maps n'a pas répondu (${motif})`;
  return `Google Maps a répondu ${status} : ${motif}`;
}

export type CartesDossier = { region: string; quartier: string;
  /** Le fond épuré de la carte des points d'intérêt d'un local commercial. */
  commerce?: string };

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
  const [region, quartier, commerce] = await Promise.all([une(cartes.region), une(cartes.quartier), cartes.commerce ? une(cartes.commerce) : null]);
  if (region.ok && quartier.ok) {
    /* Sans son fond, la carte du local retombe sur la carte de quartier ordinaire. */
    return { cartes: { region: region.uri, quartier: quartier.uri, ...(commerce?.ok ? { commerce: commerce.uri } : null) } };
  }
  const ko = !region.ok ? region : !quartier.ok ? quartier : null;
  return { cartes: null, erreur: `Cartes indisponibles : ${raisonEnClair(ko?.status ?? 0, ko?.motif ?? "")}.` };
}

/** Les cartes d'un dossier se dessinent-elles ? Rend la raison du refus, sinon rien. */
export async function refusCartes(lat: number | undefined, lon: number | undefined): Promise<string | undefined> {
  if (!cartesConfigurees() || lat === undefined || lon === undefined) return undefined;
  const c = await carteGoogle({ lat, lon, z: 15, w: 560, h: 460, pin: "1" });
  return c.ok ? undefined : raisonEnClair(c.status, c.motif);
}

/**
 * À quel projet Google Cloud appartient la clé des cartes ? (MAV, 30/11 :
 * « regarde quel compte c'était, pour que je puisse payer ».) Google ne dit
 * pas le compte, mais une API que le projet n'a pas activée répond en nommant
 * le projet : on lui en demande une exprès. Rend le numéro du projet, et s'il
 * est celui de la connexion Google Ads du BO. Jamais la clé.
 */
export async function projetDeLaCle(): Promise<{ numero?: string; memeProjetQueGoogleAds?: boolean; indice?: string }> {
  const k = cle();
  if (!k) return { indice: "clé Google Maps non posée" };
  const sondes = [
    `https://translation.googleapis.com/language/translate/v2?q=a&target=fr&key=${k}`,
    `https://www.googleapis.com/youtube/v3/search?part=id&q=a&maxResults=1&key=${k}`,
  ];
  let indice: string | undefined;
  for (const u of sondes) {
    const texte = await fetch(u, { cache: "no-store", signal: AbortSignal.timeout(10_000) }).then((r) => r.text()).catch(() => "");
    const m = /projects?[\/ ]+(\d{6,})/.exec(texte);
    if (m) {
      const ads = (process.env.GOOGLE_ADS_OAUTH_CLIENT_ID ?? "").split("-")[0];
      return { numero: m[1], memeProjetQueGoogleAds: /^\d{6,}$/.test(ads) ? ads === m[1] : undefined };
    }
    indice = (/"reason"\s*:\s*"([A-Z_]+)"/.exec(texte)?.[1]) ?? indice;
  }
  return { indice: indice ?? "Google n'a pas nommé le projet" };
}

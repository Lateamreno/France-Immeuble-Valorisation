// Facebook et Instagram, par l'API Graph de Meta.
//
// Lu le 04/12/26 dans la documentation de Meta :
// - une application de type « Business » a d'office l'accès standard à toutes
//   les permissions ; en mode Développement, elle s'en sert pour les personnes
//   qui ont un rôle sur l'application. MAV, administrateur de l'application et
//   de la page, connecte donc le BO SANS examen de l'application par Meta ;
// - page : `pages_manage_posts`, `pages_read_engagement`, `pages_show_list` ;
//   Instagram (connexion Facebook) : `instagram_basic`,
//   `instagram_content_publish` ;
// - Instagram : JPEG seulement, adresse publique au moment de la publication,
//   20 images au plus par carrousel, recadrées au format de la première ;
// - jeton utilisateur long : environ 60 jours. Le jeton de PAGE obtenu à
//   partir de lui est celui qu'on garde.
//
// Variables (posées par MAV dans Vercel) : META_APP_ID, META_APP_SECRET ;
// facultatives : META_PAGE_ID (la page à prendre d'office), META_GRAPH_VERSION.
//
// Module serveur seulement.
import "server-only";
import type { CompteReseau } from "./reseaux-connexion";

export const versionGraph = () => process.env.META_GRAPH_VERSION?.trim() || "v27.0";
const G = () => `https://graph.facebook.com/${versionGraph()}`;

export const PERMISSIONS_META = [
  "pages_show_list", "pages_read_engagement", "pages_manage_posts",
  "instagram_basic", "instagram_content_publish", "business_management",
].join(",");

export function clientMeta(): { id: string; secret: string } | null {
  const id = process.env.META_APP_ID?.trim();
  const secret = process.env.META_APP_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

export function urlAutorisation(client: { id: string }, retour: string, etat: string): string {
  const u = new URL(`https://www.facebook.com/${versionGraph()}/dialog/oauth`);
  u.search = new URLSearchParams({
    client_id: client.id, redirect_uri: retour, state: etat, response_type: "code", scope: PERMISSIONS_META,
  }).toString();
  return u.toString();
}

type ErreurGraph = { error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string } };

export class ErreurMeta extends Error {
  constructor(message: string, readonly code?: number) { super(message); }
}

async function graph<T>(chemin: string, init: { method?: string; params?: Record<string, string>; jeton?: string } = {}): Promise<T> {
  const params = new URLSearchParams(init.params ?? {});
  if (init.jeton) params.set("access_token", init.jeton);
  const get = (init.method ?? "GET") === "GET" || init.method === "DELETE";
  const url = `${G()}${chemin}${get ? `?${params}` : ""}`;
  const r = await fetch(url, {
    method: init.method ?? "GET",
    ...(get ? {} : { headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: params }),
    cache: "no-store",
  });
  const j = (await r.json().catch(() => ({}))) as T & ErreurGraph;
  if (!r.ok || j.error) {
    const e = j.error;
    throw new ErreurMeta(e?.error_user_msg || e?.message || `Meta a répondu ${r.status}`, e?.code);
  }
  return j;
}

/**
 * Le code rendu par Meta → la page à publier et son jeton. Le jeton court
 * est échangé contre un jeton long, puis on lit les pages que la personne
 * administre, avec le compte Instagram relié.
 */
export async function connecterMeta(
  client: { id: string; secret: string }, code: string, retour: string, pageVoulue?: string,
): Promise<{ jeton: string; compte: CompteReseau }> {
  const court = await graph<{ access_token: string }>("/oauth/access_token", {
    params: { client_id: client.id, client_secret: client.secret, redirect_uri: retour, code },
  });
  const long = await graph<{ access_token: string }>("/oauth/access_token", {
    params: { grant_type: "fb_exchange_token", client_id: client.id, client_secret: client.secret, fb_exchange_token: court.access_token },
  });
  const pages = await graph<{ data: { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } }[] }>(
    "/me/accounts", { jeton: long.access_token, params: { fields: "id,name,access_token,instagram_business_account{id,username}", limit: "100" } },
  );
  if (!pages.data?.length) throw new ErreurMeta("Aucune page Facebook n'est administrée par ce compte, ou l'accès aux pages n'a pas été accordé.");
  const voulue = pageVoulue || process.env.META_PAGE_ID?.trim();
  const page = pages.data.find((p) => p.id === voulue) ?? pages.data[0];
  return {
    jeton: page.access_token,
    compte: {
      pageId: page.id, pageNom: page.name,
      instagramId: page.instagram_business_account?.id,
      instagramNom: page.instagram_business_account?.username,
      autresPages: pages.data.filter((p) => p.id !== page.id).map((p) => ({ id: p.id, nom: p.name })),
    },
  };
}

/** Le jeton est-il encore accepté ? Rend une raison sinon. */
export async function verifierMeta(jeton: string, pageId: string): Promise<string | null> {
  try {
    await graph(`/${pageId}`, { jeton, params: { fields: "id,name" } });
    return null;
  } catch (e) {
    return e instanceof ErreurMeta && e.code === 190
      ? "La connexion à Meta a expiré ou a été révoquée : reconnectez le BO."
      : e instanceof Error ? e.message : String(e);
  }
}

/**
 * Une publication sur la page, avec ses photos : chaque photo est déposée
 * sans être publiée, puis une seule publication les réunit. Si Meta refuse
 * l'assemblage, on retombe sur une publication à une seule photo plutôt que
 * de ne rien publier — et on le dit.
 */
export async function publierFacebook(jeton: string, pageId: string, texte: string, photos: string[]): Promise<{ id: string; url: string; remarque?: string }> {
  const ids: string[] = [];
  for (const url of photos) {
    const p = await graph<{ id: string }>(`/${pageId}/photos`, { method: "POST", jeton, params: { url, published: "false" } });
    ids.push(p.id);
  }
  try {
    const params: Record<string, string> = { message: texte };
    ids.forEach((id, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
    const r = await graph<{ id: string }>(`/${pageId}/feed`, { method: "POST", jeton, params });
    return { id: r.id, url: `https://www.facebook.com/${r.id}` };
  } catch (e) {
    if (!photos.length) throw e;
    const r = await graph<{ id: string; post_id?: string }>(`/${pageId}/photos`, { method: "POST", jeton, params: { url: photos[0], caption: texte } });
    const id = r.post_id ?? r.id;
    return { id, url: `https://www.facebook.com/${id}`, remarque: "Meta a refusé l'album : la publication ne porte que la première photo." };
  }
}

export async function retirerFacebook(jeton: string, postId: string): Promise<void> {
  await graph(`/${postId}`, { method: "DELETE", jeton });
}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Attend qu'Instagram ait fini de préparer un conteneur (une minute au plus). */
async function pret(jeton: string, conteneur: string): Promise<void> {
  for (let i = 0; i < 20; i++) {
    const s = await graph<{ status_code?: string; status?: string }>(`/${conteneur}`, { jeton, params: { fields: "status_code,status" } });
    if (s.status_code === "FINISHED" || s.status_code === "PUBLISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new ErreurMeta(`Instagram n'a pas pu préparer l'image : ${s.status ?? s.status_code}`);
    await attendre(3000);
  }
  throw new ErreurMeta("Instagram met trop de temps à préparer les images : réessayez dans quelques minutes.");
}

/** Une photo seule, ou un carrousel de 2 à 10 photos, avec sa légende. */
export async function publierInstagram(jeton: string, igId: string, legende: string, photos: string[]): Promise<{ id: string; url?: string }> {
  if (!photos.length) throw new ErreurMeta("Instagram refuse une publication sans image.");
  let conteneur: string;
  if (photos.length === 1) {
    conteneur = (await graph<{ id: string }>(`/${igId}/media`, { method: "POST", jeton, params: { image_url: photos[0], caption: legende } })).id;
  } else {
    const enfants: string[] = [];
    for (const url of photos) {
      enfants.push((await graph<{ id: string }>(`/${igId}/media`, { method: "POST", jeton, params: { image_url: url, is_carousel_item: "true" } })).id);
    }
    for (const e of enfants) await pret(jeton, e);
    conteneur = (await graph<{ id: string }>(`/${igId}/media`, {
      method: "POST", jeton, params: { media_type: "CAROUSEL", children: enfants.join(","), caption: legende },
    })).id;
  }
  await pret(jeton, conteneur);
  const pub = await graph<{ id: string }>(`/${igId}/media_publish`, { method: "POST", jeton, params: { creation_id: conteneur } });
  const lien = await graph<{ permalink?: string }>(`/${pub.id}`, { jeton, params: { fields: "permalink" } }).catch(() => ({ permalink: undefined }));
  return { id: pub.id, url: lien.permalink };
}

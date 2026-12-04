// LinkedIn, page entreprise de France Immeuble.
//
// Lu le 04/12/26 dans la documentation de LinkedIn :
// - publier au nom d'une organisation demande `w_organization_social`, pour
//   un membre administrateur (ou éditeur de contenu) de la page ; ce droit
//   vient du produit « Community Management API », accordé sur demande à une
//   entreprise enregistrée, l'application vérifiée par un super-admin de la
//   page ;
// - toute application commence au palier « Development » : 500 appels par
//   jour pour l'application, 100 par membre — largement assez pour publier
//   nos biens ;
// - jeton d'accès de 60 jours, sans jeton de renouvellement pour la plupart
//   des applications : il faut reconnecter le BO tous les deux mois (l'écran
//   prévient une semaine avant) ;
// - photos : `images?action=initializeUpload`, envoi des octets à l'adresse
//   rendue, puis `posts` avec `multiImage` (2 à 20 images) ; en-têtes
//   `Linkedin-Version` (AAAAMM) et `X-Restli-Protocol-Version: 2.0.0`.
//
// Variables (posées par MAV dans Vercel) : LINKEDIN_CLIENT_ID,
// LINKEDIN_CLIENT_SECRET, LINKEDIN_ORGANIZATION_ID (le numéro de la page,
// dans l'adresse de son espace d'administration) ; facultative :
// LINKEDIN_VERSION.
//
// Module serveur seulement.
import "server-only";
import { texteLinkedin } from "./reseaux";

export const versionLinkedin = () => process.env.LINKEDIN_VERSION?.trim() || "202611";
export const PORTEE_LINKEDIN = "w_organization_social";

export function clientLinkedin(): { id: string; secret: string; organisation?: string } | null {
  const id = process.env.LINKEDIN_CLIENT_ID?.trim();
  const secret = process.env.LINKEDIN_CLIENT_SECRET?.trim();
  const organisation = process.env.LINKEDIN_ORGANIZATION_ID?.trim().replace(/^urn:li:organization:/, "") || undefined;
  return id && secret ? { id, secret, organisation } : null;
}

export function urlAutorisation(client: { id: string }, retour: string, etat: string): string {
  const u = new URL("https://www.linkedin.com/oauth/v2/authorization");
  u.search = new URLSearchParams({
    response_type: "code", client_id: client.id, redirect_uri: retour, state: etat, scope: PORTEE_LINKEDIN,
  }).toString();
  return u.toString();
}

export class ErreurLinkedin extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

export async function connecterLinkedin(
  client: { id: string; secret: string }, code: string, retour: string,
): Promise<{ jeton: string; expireLe: string | null }> {
  const r = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: retour, client_id: client.id, client_secret: client.secret }),
    cache: "no-store",
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; scope?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new ErreurLinkedin(j.error_description || `LinkedIn a répondu ${r.status}`, r.status);
  if (j.scope && !j.scope.split(/[ ,]/).includes(PORTEE_LINKEDIN)) {
    throw new ErreurLinkedin("LinkedIn n'a pas accordé la publication au nom de la page (le produit « Community Management API » n'est sans doute pas encore accordé à l'application).");
  }
  return { jeton: j.access_token, expireLe: j.expires_in ? new Date(Date.now() + j.expires_in * 1000).toISOString() : null };
}

const entetes = (jeton: string) => ({
  Authorization: `Bearer ${jeton}`,
  "Linkedin-Version": versionLinkedin(),
  "X-Restli-Protocol-Version": "2.0.0",
});

async function appel<T>(chemin: string, jeton: string, init: { method?: string; corps?: unknown } = {}): Promise<{ corps: T; entetes: Headers }> {
  const r = await fetch(`https://api.linkedin.com/rest${chemin}`, {
    method: init.method ?? "GET",
    headers: { ...entetes(jeton), ...(init.corps ? { "Content-Type": "application/json" } : {}) },
    body: init.corps ? JSON.stringify(init.corps) : undefined,
    cache: "no-store",
  });
  const t = await r.text();
  if (!r.ok) {
    let msg = t.slice(0, 300);
    try { msg = (JSON.parse(t) as { message?: string }).message ?? msg; } catch { /* texte brut */ }
    throw new ErreurLinkedin(r.status === 401 ? "La connexion à LinkedIn a expiré : reconnectez le BO." : `LinkedIn : ${msg}`, r.status);
  }
  return { corps: (t ? JSON.parse(t) : {}) as T, entetes: r.headers };
}

async function deposerImage(jeton: string, organisation: string, url: string): Promise<string> {
  const init = await appel<{ value: { uploadUrl: string; image: string } }>("/images?action=initializeUpload", jeton, {
    method: "POST", corps: { initializeUploadRequest: { owner: `urn:li:organization:${organisation}` } },
  });
  const img = await fetch(url, { cache: "no-store" });
  if (!img.ok) throw new ErreurLinkedin(`Photo introuvable (${img.status}) : ${url}`);
  const octets = new Uint8Array(await img.arrayBuffer());
  const up = await fetch(init.corps.value.uploadUrl, {
    method: "PUT", headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "image/jpeg" }, body: octets, cache: "no-store",
  });
  if (!up.ok) throw new ErreurLinkedin(`LinkedIn a refusé une photo (${up.status}).`);
  return init.corps.value.image;
}

/** Une publication de la page, avec une ou plusieurs photos. */
export async function publierLinkedin(jeton: string, organisation: string, texte: string, photos: string[], altTexte: string): Promise<{ id: string; url: string }> {
  const images: string[] = [];
  for (const url of photos.slice(0, 20)) images.push(await deposerImage(jeton, organisation, url));
  const content = images.length >= 2
    ? { multiImage: { images: images.map((id) => ({ id, altText: altTexte })) } }
    : images.length === 1 ? { media: { id: images[0], altText: altTexte } } : undefined;
  const r = await appel<Record<string, never>>("/posts", jeton, {
    method: "POST",
    corps: {
      author: `urn:li:organization:${organisation}`,
      commentary: texteLinkedin(texte),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      ...(content ? { content } : {}),
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    },
  });
  const id = r.entetes.get("x-restli-id") ?? "";
  return { id, url: id ? `https://www.linkedin.com/feed/update/${id}/` : "https://www.linkedin.com/" };
}

export async function retirerLinkedin(jeton: string, id: string): Promise<void> {
  await appel(`/posts/${encodeURIComponent(id)}`, jeton, { method: "DELETE" });
}

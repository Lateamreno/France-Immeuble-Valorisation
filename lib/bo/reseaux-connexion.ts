// Les connexions du BO aux réseaux sociaux, gardées dans `fi_reseau`.
//
// Une ligne par réseau : « meta » (la page Facebook et le compte Instagram qui
// lui est relié) et « linkedin » (la page de l'entreprise). Le jeton est
// CHIFFRÉ (MAIL_CRYPTO_KEY), comme la connexion Google Ads ; il ne redescend
// jamais dans le navigateur et ne passe jamais par la conversation.
//
// Module serveur seulement.
import "server-only";
import { chiffrer, chiffrementDisponible, dechiffrer } from "@/lib/mails/coffre";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

export type Plateforme = "meta" | "linkedin";

/** Ce qu'on sait du compte connecté : noms et identifiants, jamais de secret. */
export type CompteReseau = {
  /** Meta : la page Facebook. */
  pageId?: string;
  pageNom?: string;
  /** Meta : le compte Instagram professionnel relié à la page, s'il y en a un. */
  instagramId?: string;
  instagramNom?: string;
  /** Meta : les autres pages que la personne administre, pour choisir. */
  autresPages?: { id: string; nom: string }[];
  /** LinkedIn : l'organisation (page entreprise). */
  organisation?: string;
  organisationNom?: string;
};

export type Connexion = {
  jeton: string;
  compte: CompteReseau;
  expireLe: string | null;
  connectePar: string | null;
  connecteLe: string;
};

const entetes = () => ({ apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY}` });

export async function lireConnexion(p: Plateforme): Promise<Connexion | null> {
  if (!SB_KEY) return null;
  const r = await fetch(`${SB_URL}/rest/v1/fi_reseau?id=eq.${p}&select=jeton_chiffre,compte,expire_le,connecte_par,connecte_le`, {
    headers: entetes(), cache: "no-store",
  }).catch(() => null);
  if (!r?.ok) return null;
  const [l] = (await r.json().catch(() => [])) as {
    jeton_chiffre: string; compte: CompteReseau; expire_le: string | null; connecte_par: string | null; connecte_le: string;
  }[];
  const jeton = l ? dechiffrer(l.jeton_chiffre) : undefined;
  return l && jeton
    ? { jeton, compte: l.compte ?? {}, expireLe: l.expire_le, connectePar: l.connecte_par, connecteLe: l.connecte_le }
    : null;
}

export async function enregistrerConnexion(
  p: Plateforme, jeton: string, compte: CompteReseau, expireLe: string | null, par: string | null,
): Promise<void> {
  if (!SB_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY absente");
  if (!chiffrementDisponible()) throw new Error("MAIL_CRYPTO_KEY absente : le BO refuse de garder le jeton en clair.");
  const r = await fetch(`${SB_URL}/rest/v1/fi_reseau?on_conflict=id`, {
    method: "POST",
    headers: { ...entetes(), "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: p, jeton_chiffre: chiffrer(jeton), compte, expire_le: expireLe, connecte_par: par, connecte_le: new Date().toISOString(),
    }),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Enregistrement de la connexion : ${r.status} ${(await r.text()).slice(0, 200)}`);
}

/** Change le compte retenu (la page choisie) sans toucher au jeton. */
export async function majCompte(p: Plateforme, compte: CompteReseau): Promise<void> {
  if (!SB_KEY) return;
  await fetch(`${SB_URL}/rest/v1/fi_reseau?id=eq.${p}`, {
    method: "PATCH",
    headers: { ...entetes(), "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ compte }),
    cache: "no-store",
  });
}

export async function oublierConnexion(p: Plateforme): Promise<void> {
  if (!SB_KEY) return;
  await fetch(`${SB_URL}/rest/v1/fi_reseau?id=eq.${p}`, { method: "DELETE", headers: entetes(), cache: "no-store" });
}

/** Le cookie qui prouve, au retour de Meta ou de LinkedIn, que c'est ce BO qui a lancé la demande. */
export const cookieEtat = (p: Plateforme) => `fi_reseau_etat_${p}`;
export const adresseRetour = (origine: string, p: Plateforme) => `${origine}/api/reseaux/${p}/retour`;

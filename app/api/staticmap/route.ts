// Relais Google Static Maps.
//
// La clé reste côté serveur : le navigateur demande /api/staticmap, jamais
// Google directement. Deux avantages — la clé n'est pas lisible dans le code
// de la page, et elle n'a pas besoin d'être ouverte à un domaine référent
// (une clé restreinte « par référent HTTP » ne marche que dans un navigateur,
// pas pour la capture serveur).
//
// Sans clé configurée, on répond 404 : l'écran retombe alors sur la mosaïque
// OpenStreetMap, qui ne demande rien.
import { NextRequest } from "next/server";
import { carteGoogle, demandeDepuisUrl } from "@/lib/bo/cartes";

export const revalidate = 86400;

export async function GET(req: NextRequest) {
  /* Attention : Number(null) vaut 0, pas NaN. `demandeDepuisUrl` refuse une
     coordonnée absente — sans quoi Google renvoyait une carte du large de
     l'Afrique, une image valide, donc une erreur invisible. */
  const d = demandeDepuisUrl(req.nextUrl.toString());
  if (!d) return new Response("coordonnées manquantes", { status: 400 });
  const c = await carteGoogle(d);
  // Le motif du refus remonte en clair (clé restreinte, facturation
  // désactivée…) : c'est ce qui permet de corriger. Il est aussi au journal.
  if (!c.ok) return new Response(c.motif, { status: c.status || 502 });
  return new Response(new Uint8Array(c.octets), {
    headers: { "Content-Type": c.type, "Cache-Control": "public, max-age=86400, immutable" },
  });
}

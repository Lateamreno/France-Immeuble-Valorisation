// Ouvre Street View sur un bien, d'un clic sur son adresse (retour #670, MAV,
// 11/12 : « quand on clique sur l'adresse d'un bien j'aimerai que ça ouvre le
// streetview direct »).
//
// Le point du bien est son adresse géocodée. On demande à Google la prise de
// vue la plus proche (appel « metadata », gratuit) pour se placer dessus et
// regarder la façade ; sans clé, sans point ou sans prise de vue, on retombe
// sur Google Maps à l'adresse. La clé reste côté serveur : la redirection ne
// la porte jamais.
import { NextRequest } from "next/server";
import { pointDuBien } from "@/lib/bubble/server";
import { urlVueDeRue } from "@/lib/bo/vue-de-rue";

export async function GET(req: NextRequest) {
  const id = (req.nextUrl.searchParams.get("bien") ?? "").trim();
  if (!/^[\w-]{6,80}$/.test(id)) return new Response("bien inconnu", { status: 400 });
  const p = await pointDuBien(id).catch(() => ({ adresse: "" } as { lat?: number; lng?: number; adresse: string }));
  const cle = process.env.GOOGLE_MAPS_SERVER_KEY ?? process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
  let pano: { lat: number; lng: number; id?: string } | undefined;
  if (cle && p.lat !== undefined && p.lng !== undefined) {
    const meta = await fetch(
      `https://maps.googleapis.com/maps/api/streetview/metadata?location=${p.lat},${p.lng}&radius=60&source=outdoor&key=${cle}`,
      { next: { revalidate: 2592000 } },
    ).then((r) => r.json() as Promise<{ status?: string; pano_id?: string; location?: { lat: number; lng: number } }>).catch(() => null);
    if (meta?.status === "OK" && meta.location) pano = { ...meta.location, id: meta.pano_id };
  }
  const cible = urlVueDeRue({
    point: p.lat !== undefined && p.lng !== undefined ? { lat: p.lat, lng: p.lng } : undefined,
    pano, adresse: p.adresse,
  });
  if (!cible) return new Response("adresse inconnue", { status: 404 });
  return Response.redirect(cible, 302);
}


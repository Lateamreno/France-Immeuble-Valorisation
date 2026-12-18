// Relais OpenStreetMap (Overpass) par le serveur du BO — MAV, 17/12 : « j'ai
// pas les infos OpenStreetMap ». Le navigateur interroge d'abord les miroirs
// lui-même (lib/overpass.ts) ; quand tous refusent, il passe par ici. Le
// serveur peut, lui, se présenter (User-Agent), ce que les miroirs demandent,
// et attendre plus longtemps. Réservé aux personnes connectées (middleware) ;
// on n'y relaie que des requêtes de lecture Overpass, courtes.
import type { NextRequest } from "next/server";
import { MIROIRS_OVERPASS } from "@/lib/overpass";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const corps = (await req.json().catch(() => null)) as { requete?: unknown } | null;
  const requete = typeof corps?.requete === "string" ? corps.requete : "";
  if (!requete.startsWith("[out:json]") || requete.length > 4000) {
    return Response.json({ ok: false, message: "Requête refusée." }, { status: 400 });
  }
  const essais: string[] = [];
  const tenter = async (url: string) => {
    const r = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "FranceImmeubleBO/1.0 (+https://www.france-immeuble.fr)",
        Accept: "application/json",
      },
      body: "data=" + encodeURIComponent(requete),
      signal: AbortSignal.timeout(45_000),
      cache: "no-store",
    });
    const hote = new URL(url).host;
    if (!r.ok) { essais.push(`${hote} ${r.status}`); throw new Error(String(r.status)); }
    const d = (await r.json().catch(() => null)) as { elements?: unknown[] } | null;
    if (!d?.elements?.length) { essais.push(`${hote} vide`); throw new Error("vide"); }
    return d;
  };
  try {
    const d = await Promise.any(MIROIRS_OVERPASS.map(tenter));
    return Response.json({ ok: true, elements: d.elements });
  } catch {
    console.warn("[overpass] aucun miroir n'a répondu au serveur :", essais.join(", ") || "délai dépassé");
    return Response.json({ ok: false, message: "OpenStreetMap ne répond pas, ni au navigateur ni au serveur.", essais }, { status: 502 });
  }
}

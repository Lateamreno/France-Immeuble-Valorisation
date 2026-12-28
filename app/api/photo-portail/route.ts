// La première photo d'un bien telle qu'elle partira sur Leboncoin et SeLoger :
// avec le rendement écrit dessus. Sert l'aperçu de l'écran de diffusion.
//
// L'étiquette se calcule ICI, depuis la fiche : l'adresse ne prend que
// l'identifiant du bien, jamais un texte à écrire sur une image.
import { estDetail } from "@/lib/bo/vente-detail";
import { NextRequest } from "next/server";
import { getAgentFiche, getBien } from "@/lib/bubble/server";
import { chargeUtile, mandatEnVigueur, statutCible } from "@/lib/diffusion";
import { annoncePortail } from "@/lib/bo/portails";
import { octetsPhoto, photoEtiquetee } from "@/lib/bo/photo-portail";
import { planPhotos } from "@/lib/bo/photos-portails";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("im");
  if (!id) return new Response("bien manquant", { status: 400 });
  const b = await getBien(id);
  if (!b) return new Response("bien introuvable", { status: 404 });
  const mandat = mandatEnVigueur(b.mandats);
  const agent = await getAgentFiche(String(b.im.AGENT ?? "")).catch(() => null);
  const charge = chargeUtile(b, mandat, agent, statutCible(b, mandat).statut ?? "draft");
  /* La même première photo que celle qui partira : une capture Street View est écartée. */
  const premiere = planPhotos(id, charge).photos[0]?.source;
  const brut = premiere ? await octetsPhoto(premiere) : null;
  if (!brut) return new Response("aucune photo retenue pour la diffusion", { status: 404 });
  /* Une photo par portail (MAV, 15/12, R2) : SeLoger garde le centre en 4:3,
     Leboncoin et les réseaux sont calés sur un carré. */
  const portail = req.nextUrl.searchParams.get("portail") === "seloger" ? "seloger" : "lbc";
  const a = annoncePortail(charge, portail, { enCopropriete: b.im.en_copropriete === true, venduSeul: b.im.en_copropriete === true || estDetail(b.im) });
  const jpeg = await photoEtiquetee(brut, a.etiquette ? { ...a.etiquette, cadre: portail === "seloger" ? 4 / 3 : 1 } : undefined);
  return new Response(new Uint8Array(jpeg), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=60" },
  });
}

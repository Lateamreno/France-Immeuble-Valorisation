"use server";

// Trace d'une tentative de capture ou d'impression d'un écran du BO par un
// compte autre que celui de la direction (MAV, 30/11/26). Écrite au journal
// du serveur : qui, quoi, sur quelle page. Rien d'autre.
import { compteCourant } from "@/lib/auth/comptes";

export async function signalerCapture(quoi: "touche" | "raccourci" | "impression", chemin: string) {
  const c = await compteCourant().catch(() => null);
  console.warn("[captures]", quoi, "—", c?.email ?? "compte inconnu", "—", String(chemin).slice(0, 200));
}

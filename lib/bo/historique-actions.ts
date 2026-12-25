"use server";

/* L'historique complet du suivi d'un bien, demandé au clic (MAV, 10/12,
 * retour #668 : « quand on clique sur le suivi j'aimerais que ce soit tout
 * l'historique qui s'affiche »). La carte du tableau de bord ne porte que les
 * six derniers suivis, coupés : tout l'historique de toutes les cartes
 * alourdirait chaque affichage, il se lit donc à la demande. */

import { compteCourant } from "@/lib/auth/comptes";
import { fetchAll } from "@/lib/bubble/server";
import { dmy } from "@/lib/format";

export type LigneHistorique = { date: string; motif: string; note: string };

export async function historiqueDuBien(immeubleId: string): Promise<LigneHistorique[]> {
  if (!/^[\w-]+$/.test(immeubleId)) return [];
  if (!(await compteCourant()) && process.env.BO_AUTH?.trim().toLowerCase() === "on") return [];
  const suivis = await fetchAll("suivi", [{ key: "IMMEUBLEs", constraint_type: "contains", value: immeubleId }], 500,
    { field: "Created Date", desc: true }, ["notes", "Created Date", "date_start", "Type", "Motif_standby"]).catch(() => []);
  // Les plus récents d'abord, dans l'ordre de la carte.
  return suivis.map((s) => ({
    date: dmy(s.date_start ?? s["Created Date"]) ?? "",
    motif: String(s.Motif_standby ?? s.Type ?? ""),
    note: typeof s.notes === "string" ? s.notes.trim() : "",
  }));
}

// L'automate des salves de relances (lib/bo/relances-file.ts), appelé par le
// cron Vercel chaque minute. Si une salve est en cours et que la page qui l'a
// lancée est fermée ou suspendue, c'est lui qui la finit.
//
// Il vide aussi la file des campagnes du module Mailing (lib/bo/campagnes.ts),
// sur le temps que les relances lui laissent, et envoie les RCS programmés
// des commercialisations arrivés à leur heure (lib/bo/rcs-programmes.ts), et
// le récapitulatif des réponses d'acquéreurs à 8 h et 14 h (lib/bo/reponses.ts),
// et fait le passage quotidien des relances automatiques (lib/bo/relances-auto-serveur.ts).
//
// Protégé par le secret du cron : sans lui, n'importe qui pourrait faire
// tourner l'automate en boucle. Même règle que la relève des mails.
import { NextRequest } from "next/server";
import { tournerLaFile } from "@/lib/bo/relances-file";
import { tournerCampagnes } from "@/lib/bo/campagnes";
import { tournerOrdreRecits } from "@/lib/bo/ordre-recits";
import { tournerRcsProgrammes } from "@/lib/bo/rcs-programmes";
import { envoyerRecapitulatifs } from "@/lib/bo/reponses";
import { passageDuJour } from "@/lib/bo/relances-auto-serveur";
import { passageVictoire } from "@/lib/bo/victoire-serveur";
import { passageLiens } from "@/lib/bo/liens-rappel-serveur";
import { passageInteresses } from "@/lib/bo/interesse-serveur";
import { passageNon } from "@/lib/bo/merci-non-serveur";
import { passageInterets } from "@/lib/bo/relance-interet-serveur";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function autorise(req: NextRequest) {
  const entete = req.headers.get("authorization") ?? "";
  const donne = entete.replace(/^Bearer\s+/i, "").trim() || req.nextUrl.searchParams.get("cle")?.trim() || "";
  if (!donne) return false;
  const attendus = [process.env.CRON_SECRET, process.env.RELEVE_SECRET].map((s) => s?.trim()).filter((s): s is string => !!s);
  return attendus.includes(donne);
}

export async function GET(req: NextRequest) {
  if (!autorise(req)) return Response.json({ erreur: "Secret absent ou faux." }, { status: 401 });
  try {
    const debut = Date.now();
    // Les RCS programmés d'une commercialisation, arrivés à leur heure (MAV, 09/11) : d'abord, c'est l'heure dite qui compte.
    const rcs = await tournerRcsProgrammes().catch((e) => ({ erreur: String(e) }));
    // Les relances automatiques des dossiers envoyés (MAV, 04/12) : un passage par jour ouvré, après 9 h 30, interrupteur allumé.
    const auto = await passageDuJour().catch((e) => ({ rien: `erreur : ${String(e)}` }));
    // Victoire Vauclair (MAV, 04/12) : rend les fiches dont quelqu'un a répondu, relance les autres. Toutes les cinq minutes.
    const victoire = await passageVictoire().catch((e) => ({ rien: `erreur : ${String(e)}` }));
    const etat = await tournerLaFile(Math.max(10_000, 30_000 - (Date.now() - debut)));
    const campagne = await tournerCampagnes(50_000 - (Date.now() - debut)).catch((e) => ({ erreur: String(e) }));
    // Un ordre de publication des récits relus donné par MAV (lib/bo/ordre-recits.ts) : sinon rien.
    const recits = await tournerOrdreRecits().catch((e) => ({ erreur: String(e) }));
    // Le récapitulatif des réponses d'acquéreurs, à 8 h et 14 h (MAV, 12/11) : sinon rien.
    const reponses = await envoyerRecapitulatifs().catch((e) => ({ erreur: String(e) }));
    // Les liens transfer.it qui arrivent à expiration (MAV, 18/12) : un e-mail à l'agent, jours ouvrés, 8 h – 12 h.
    const liens = await passageLiens().catch((e) => ({ rien: `erreur : ${String(e)}` }));
    // L'e-mail aux acquéreurs qui ont répondu « intéressé » par SMS ou RCS (MAV, 18/12), de la boîte de l'agent.
    const interesses = await passageInteresses().catch((e) => ({ rien: `erreur : ${String(e)}` }));
    // Le remerciement d'office à qui répond « pas intéressé » (MAV, 18/12), de la boîte de l'agent.
    const non = await passageNon().catch((e) => ({ rien: `erreur : ${String(e)}` }));
    // La relance des intéressés tant qu'ils n'ont pas fait d'offre (MAV, 22/12), de la boîte de l'agent :
    // un passage par jour ouvré, 9 h 30 – 18 h, interrupteur des relances automatiques allumé.
    const interets = await passageInterets().catch((e) => ({ rien: `erreur : ${String(e)}` }));
    return Response.json({
      relances: etat ? { salve: etat.id, statut: etat.statut, mails: etat.mails, sms: etat.sms } : null,
      campagne,
      recits,
      rcs,
      reponses,
      auto,
      victoire,
      liens,
      interesses,
      non,
      interets: "rien" in interets ? interets : { envoyes: interets.envoyes, echecs: interets.echecs.length, gardes: interets.gardes.length },
    });
  } catch (e) {
    return Response.json({ erreur: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

// Le rendez-vous du site France Immeuble, appelé par le cron Vercel chaque heure.
//
// Il ne fait quelque chose qu'à quatre heures de Paris (contrat §5 et §8) :
//   · 9 h et 19 h : le compteur off-market et les chiffres de l'accueil
//     (`chiffres`) sont redéposés sur le site ;
//   · 8 h : la relève des portails d'annonces (statut, vues et contacts des
//     annonces en ligne chez SeLoger) — rien tant que le portail n'est pas branché ;
//   · 3 h : le rapprochement de nuit retire ce qui ne doit plus être en ligne,
//     remet à jour le reste, écrit les deux témoins du site (`chiffres`), et
//     chaque compte client du site est redéposé en entier (§9.5) ;
//   · 4 h : la base des particuliers — une fiche sans échange depuis trois
//     ans est effacée (MAV, 18/12) ;
//   · CHAQUE heure : les retraits seuls — site, Plein Bail, portails. Une fiche
//     archivée, vendue ou dont le mandat est arrivé à échéance sort dans
//     l'heure, même si personne n'a touché à la fiche (demande du site, 11/12).
// Le cron de Vercel tourne en UTC : l'heure de Paris se lit ici, ce qui règle
// le passage à l'heure d'hiver sans toucher à vercel.json.
//
// Protégé par le secret du cron, comme la relève des mails. `?faire=offmarket`
// `?faire=chiffres`, `?faire=rapprochement`, `?faire=retraits`, `?faire=comptes` ou `?faire=portails` force un passage, toujours avec le secret.
import { NextRequest } from "next/server";
import { deposerChiffres, deposerOffmarket, rapprocherSite } from "@/lib/bo/site-fi";
import { deposerTousLesComptes } from "@/lib/bo/compte-site";
import { releverPortails } from "@/lib/bo/portails-serveur";
import { retraitsPleinBailEtPortails } from "@/lib/bo/retraits-office";
import { passageConservation } from "@/lib/bo/particuliers-serveur";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function autorise(req: NextRequest) {
  const entete = req.headers.get("authorization") ?? "";
  const donne = entete.replace(/^Bearer\s+/i, "").trim() || req.nextUrl.searchParams.get("cle")?.trim() || "";
  if (!donne) return false;
  const attendus = [process.env.CRON_SECRET, process.env.RELEVE_SECRET].map((s) => s?.trim()).filter((s): s is string => !!s);
  return attendus.includes(donne);
}

/** L'heure qu'il est à Paris, de 0 à 23. */
function heureParis(d = new Date()): number {
  return parseInt(
    new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false }).format(d),
    10,
  );
}

export async function GET(req: NextRequest) {
  if (!autorise(req)) return Response.json({ erreur: "Secret absent ou faux." }, { status: 401 });
  const force = req.nextUrl.searchParams.get("faire");
  const h = heureParis();
  const out: Record<string, unknown> = { heure: h };
  try {
    if (force === "offmarket" || (!force && (h === 9 || h === 19))) out.offmarket = await deposerOffmarket();
    if (force === "chiffres" || (!force && (h === 9 || h === 19))) out.chiffres = await deposerChiffres();
    if (force === "rapprochement" || (!force && h === 3)) out.rapprochement = await rapprocherSite();
    else if (force === "retraits" || !force) {
      /* Chaque heure, hors 3 h (le rapprochement complet retire déjà). */
      out.retraits = await rapprocherSite({ retraitsSeuls: true }).catch((e) => ({ erreur: String(e) }));
    }
    if (force === "retraits" || force === "rapprochement" || !force) {
      out.retraitsAnnonces = await retraitsPleinBailEtPortails().catch((e) => ({ erreur: String(e) }));
    }
    if (force === "comptes" || (!force && h === 3)) out.comptes = await deposerTousLesComptes();
    /* 8 h : les chiffres de la veille sont complets chez SeLoger. Lecture seule chez le portail ; rien tant qu'il n'est pas branché. */
    if (force === "portails" || (!force && h === 8)) out.portails = await releverPortails().catch((e) => ({ erreur: String(e) }));
    /* 4 h : la base des particuliers, gardée trois ans après le dernier échange (MAV, 18/12). */
    if (force === "particuliers" || (!force && h === 4)) out.particuliers = await passageConservation().catch((e) => ({ erreur: String(e) }));
    if (!out.offmarket && !out.chiffres && !out.rapprochement && !out.retraits && !out.comptes && !out.portails) out.rien = true;
    return Response.json(out);
  } catch (e) {
    return Response.json({ erreur: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

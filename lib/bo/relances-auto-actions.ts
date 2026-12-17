"use server";

// Réglages › Envois › Relances automatiques : l'interrupteur (MAV seul), ce
// qui partirait aujourd'hui, et les derniers passages. Voir
// lib/bo/relances-auto-serveur.ts.
import { revalidatePath } from "next/cache";
import { compteCourant, estMav } from "@/lib/auth/comptes";

export type ApercuAuto = {
  jour: string;
  salves: { agentNom?: string; mails: number }[];
  parEtape: Record<number, number>;
  reportees: number;
  gardes: { nom: string; libelle: string; motif: string }[];
  /** Un exemple réel de chaque message, tel qu'il partirait. */
  exemples: { genre: "relance" | "classer"; etapes: number[]; objet: string; corps: string; a: string }[];
};

export async function etatRelancesAuto() {
  const { lireReglageAuto, derniersPassages } = await import("./relances-auto-serveur");
  const [reglage, passages] = await Promise.all([lireReglageAuto(), derniersPassages(10)]);
  return { reglage, passages, mav: await estMav() };
}

/** Ce qui partirait si le passage avait lieu maintenant (rien n'est écrit). */
export async function apercuRelancesAuto(depuis?: string): Promise<{ ok: true; apercu: ApercuAuto } | { ok: false; message: string }> {
  if (!(await estMav())) return { ok: false, message: "Réservé à Marc-Antoine." };
  try {
    const { planDuJour, lireReglageAuto } = await import("./relances-auto-serveur");
    const r = await lireReglageAuto();
    const plan = await planDuJour(new Date(), { ...r, depuis: depuis === "tous" ? undefined : depuis || r.depuis || new Date().toISOString() });
    const tous = plan.salves.flatMap((s) => s.mails);
    const exemple = (genre: "relance" | "classer", multi: boolean) => {
      const m = tous.find((x) => x.auto?.genre === genre && (x.immeubleIds?.length ?? 1) > 1 === multi);
      return m ? { genre, etapes: [...new Set(Object.values(m.auto?.etapes ?? {}))], objet: m.objet, corps: m.corps, a: m.email } : null;
    };
    const exemples = [exemple("relance", false), exemple("relance", true), exemple("classer", false), exemple("classer", true)]
      .filter((x): x is NonNullable<typeof x> => !!x);
    return {
      ok: true,
      apercu: {
        jour: plan.jour,
        salves: plan.salves.map((s) => ({ agentNom: s.agentNom, mails: s.mails.length })),
        parEtape: plan.parEtape, reportees: plan.reportees,
        gardes: plan.gardes.map((g) => ({ nom: g.nom, libelle: g.libelle, motif: g.motif })),
        exemples,
      },
    };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Allumer ou éteindre. `depuis` : les dossiers envoyés à partir de cette date. */
export async function reglerRelancesAuto(active: boolean, depuis?: string) {
  if (!(await estMav())) return { ok: false as const, message: "Seul Marc-Antoine allume ou éteint les relances automatiques." };
  const { lireReglageAuto, ecrireReglageAuto } = await import("./relances-auto-serveur");
  const avant = await lireReglageAuto();
  /* « tous » (MAV, 17/12) : tous les dossiers des biens en vente, sans borne. */
  const d = depuis === "tous" ? undefined : depuis && /^\d{4}-\d{2}-\d{2}$/.test(depuis) ? `${depuis}T00:00:00+01:00` : avant.depuis ?? new Date().toISOString();
  const c = await compteCourant().catch(() => null);
  await ecrireReglageAuto({ ...avant, active, depuis: d, par: c?.email ?? undefined, le: new Date().toISOString() });
  console.log(`[relances auto] ${active ? "allumées" : "éteintes"} par ${c?.email ?? "?"}, dossiers ${d ? `depuis ${d}` : "des biens en vente, sans borne"}`);
  revalidatePath("/reglages");
  return { ok: true as const };
}

/** Allumer ou éteindre Victoire (relances aux vendeurs des fiches confiées). */
export async function reglerVictoire(active: boolean) {
  if (!(await estMav())) return { ok: false as const, message: "Seul Marc-Antoine allume ou éteint Victoire." };
  const { lireReglageAuto, ecrireReglageAuto } = await import("./relances-auto-serveur");
  const avant = await lireReglageAuto();
  const c = await compteCourant().catch(() => null);
  await ecrireReglageAuto({ ...avant, victoire: active, victoirePar: c?.email ?? undefined, victoireLe: new Date().toISOString() });
  console.log(`[victoire] ${active ? "allumée" : "éteinte"} par ${c?.email ?? "?"}`);
  revalidatePath("/reglages");
  return { ok: true as const };
}

/** Les trois messages de Victoire, sur une vraie fiche à l'estimation. */
export async function exemplesMessagesVictoire() {
  if (!(await estMav())) return { ok: false as const, message: "Réservé à Marc-Antoine." };
  const { exemplesVictoire } = await import("./victoire-serveur");
  const { boiteDe } = await import("@/lib/mails/boites");
  const { VICTOIRE } = await import("./victoire");
  const boite = await boiteDe(VICTOIRE.id).catch(() => undefined);
  return { ok: true as const, exemples: await exemplesVictoire(), boite: boite?.adresse };
}

"use server";

// La fenêtre « Relancer » du tableau de bord (CLAUDE.md §7.7) : ce que
// l'écran lit, et l'envoi au propriétaire. Les acquéreurs partent par la file
// des relances (lancerSalveRelances), comme la relance groupée d'un bien.
import { revalidatePath } from "next/cache";
import { compteCourant } from "@/lib/auth/comptes";
import type { DonneesRelancer, EnvoiProprio } from "./fenetre-relancer-serveur";

/** Les biens de l'agent du tableau de bord, rangés ; ou un seul bien (menu de la carte). */
export async function ouvrirRelancer(agentSlug: string | null, seul?: string): Promise<{ ok: true; donnees: DonneesRelancer } | { ok: false; message: string }> {
  try {
    const [{ getAgents }, { donneesRelancer }] = await Promise.all([
      import("@/lib/bubble/server"), import("./fenetre-relancer-serveur"),
    ]);
    const agents = await getAgents().catch(() => []);
    const agentId = agentSlug ? agents.find((a) => a.slug === agentSlug)?.id : undefined;
    if (!seul && !agentId) return { ok: false, message: "Choisissez d'abord le tableau de bord d'un agent." };
    const compte = await compteCourant().catch(() => null);
    return { ok: true, donnees: await donneesRelancer(agentId, seul, compte?.agent_id ?? undefined) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Les messages relus à l'étape 2, partis un à un de la boîte de la personne
 * connectée (à défaut, l'agent du tableau de bord). Rien ne part sans ce clic.
 */
export async function envoyerRelancesProprio(envois: EnvoiProprio[], agentSlug: string | null) {
  if (!envois.length) return { ok: true as const, resultats: [] };
  if (envois.length > 60) return { ok: false as const, message: "Soixante messages au plus d'un coup." };
  const [{ getAgents }, { envoyerAuxProprietaires }] = await Promise.all([
    import("@/lib/bubble/server"), import("./fenetre-relancer-serveur"),
  ]);
  const compte = await compteCourant().catch(() => null);
  const agents = await getAgents().catch(() => []);
  const expediteur = compte?.agent_id ?? agents.find((a) => a.slug === agentSlug)?.id;
  if (!expediteur) return { ok: false as const, message: "Personne pour signer : connectez-vous." };
  try {
    const resultats = await envoyerAuxProprietaires(envois, expediteur, compte?.email ?? undefined);
    console.log(`[relancer] ${resultats.filter((r) => r.ok).length}/${resultats.length} e-mails aux propriétaires, par ${compte?.email ?? expediteur}`);
    revalidatePath("/");
    for (const r of resultats) if (r.ok) revalidatePath(`/bien/${r.immeubleId}`);
    return { ok: true as const, resultats };
  } catch (e) {
    return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
  }
}

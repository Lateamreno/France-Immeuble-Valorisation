"use server";

// Confier une fiche à Victoire Vauclair, la reprendre, voir son alerte
// (lib/bo/victoire-serveur.ts). Mêmes droits qu'un transfert : un agent ne
// confie que SES fiches (MAV, 27/10 ; refusChangementAgent).
import { revalidatePath } from "next/cache";
import { compteCourant, refusChangementAgent } from "@/lib/auth/comptes";

async function agentDe(immeubleId: string): Promise<string | null> {
  const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
  const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SB_KEY) return null;
  const r = await fetch(`${SB_URL}/rest/v1/bo_immeuble?select=a:data->>AGENT&id=eq.${encodeURIComponent(immeubleId)}&limit=1`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store",
  }).catch(() => null);
  const [l] = r?.ok ? ((await r.json().catch(() => [])) as { a: string | null }[]) : [];
  return l?.a ?? null;
}

export async function confierAVictoire(immeubleId: string): Promise<{ ok: boolean; message: string }> {
  const refus = await refusChangementAgent(await agentDe(immeubleId));
  if (refus) return { ok: false, message: refus };
  const c = await compteCourant().catch(() => null);
  const { confier } = await import("./victoire-serveur");
  const r = await confier(immeubleId, c?.email ?? undefined).catch((e) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }));
  revalidatePath("/");
  revalidatePath(`/bien/${immeubleId}`);
  return r;
}

/** Reprendre la main sur une fiche confiée, ou marquer l'alerte « vue ». */
export async function reprendreDeVictoire(immeubleId: string): Promise<{ ok: boolean; message: string }> {
  const c = await compteCourant().catch(() => null);
  const { reprendre } = await import("./victoire-serveur");
  await reprendre(immeubleId, c?.email ?? undefined).catch(() => undefined);
  revalidatePath("/");
  revalidatePath(`/bien/${immeubleId}`);
  return { ok: true, message: "Fiche reprise." };
}

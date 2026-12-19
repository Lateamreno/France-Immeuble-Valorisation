import { MaquetteProspecter } from "@/components/maquette-prospecter";
import { getAgents } from "@/lib/bubble/server";

export const dynamic = "force-dynamic";

/* ESSAI — fenêtre « Prospecter en découpe » (MAV, 19/12/26). Ne pas livrer. */
export default async function MaquetteAttribuer() {
  const agents = (await getAgents().catch(() => [])).filter((a) => a.actif);
  return <MaquetteProspecter agents={agents.map((a) => ({ id: a.id, nom: a.name.split(" ")[0], initiales: a.initials, couleur: a.color }))} />;
}

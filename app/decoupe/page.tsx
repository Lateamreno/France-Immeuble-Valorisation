import { getVenteDetail } from "@/lib/bubble/server";
import { VenteDetail } from "@/components/vente-detail";

export const dynamic = "force-dynamic";

/* Le tableau de bord du mode « Détail » (MAV, 18/12/26) : la vente lot par
   lot. L'avancement des opérations de découpe (phases, valeurs bloc et
   découpe) vit dans « Opérations ». */
export default async function DecoupePage() {
  const operations = await getVenteDetail().catch(() => []);
  return <VenteDetail operations={operations} />;
}

import { listRecherchesBO } from "@/lib/bubble/server";
import { AcquereursDetail } from "@/components/acquereurs-detail";

export const dynamic = "force-dynamic";

/* La base des acquéreurs particuliers (vente au détail, MAV 18/12/26). */
export default async function AcquereursDetailPage() {
  const rows = await listRecherchesBO(undefined, "particuliers").catch(() => []);
  return <AcquereursDetail rows={rows} />;
}

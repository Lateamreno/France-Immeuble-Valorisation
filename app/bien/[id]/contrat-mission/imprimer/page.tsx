// Le contrat de mission de structuration (vente au détail, lot C), en A4 :
// aperçu à l'écran et source du PDF (`?nu=1`). Lu de la fiche au moment de
// l'impression : mandants du mandat en cours (sinon propriétaires), lots de
// l'estimation de découpe, honoraires et frais de ses réglages.
import Link from "next/link";
import { getBien } from "@/lib/bubble/server";
import { redigerContratMission } from "@/lib/bo/contrat-mission";
import { entreeContrat } from "@/lib/bo/operation-documents-serveur";
import { ContratMissionDoc } from "@/components/documents-decoupe";
import { BarreImpression } from "@/components/barre-impression";
import "../../../../documents-decoupe.css";

export const dynamic = "force-dynamic";

export default async function ImprimerContratMission({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ nu?: string }> }) {
  const { id } = await params;
  const { nu } = await searchParams;
  const b = await getBien(id);
  if (!b) return <div style={{ padding: 40 }}>Fiche introuvable. <Link href="/immeubles">← Immeubles</Link></div>;
  const c = redigerContratMission(entreeContrat(b));
  return (
    <>
      {!nu && (
        <BarreImpression retour={`/bien/${id}?ecran=decoupe&sous=documents`} fiches={[id]}>
          Contrat de mission de structuration — projet{c.trous.length ? ` · à compléter : ${c.trous.join(", ")}` : ""}
        </BarreImpression>
      )}
      <ContratMissionDoc c={c} nu={!!nu} />
    </>
  );
}

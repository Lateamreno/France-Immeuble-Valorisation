// Le comparatif des devis des intervenants (vente au détail, lot C) : une
// page A4 couchée. Aperçu et source du PDF.
import Link from "next/link";
import { getBien } from "@/lib/bubble/server";
import { redigerContratMission } from "@/lib/bo/contrat-mission";
import { comparatifDeLOperation, entreeContrat } from "@/lib/bo/operation-documents-serveur";
import { ComparatifDevisDoc } from "@/components/comparatif-devis-doc";
import { BarreImpression } from "@/components/barre-impression";
import "../../../../documents-decoupe.css";
import "../../../../comparatif-devis.css";

export const dynamic = "force-dynamic";
const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

export default async function ImprimerComparatifDevis({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ nu?: string }> }) {
  const { id } = await params;
  const { nu } = await searchParams;
  const b = await getBien(id);
  if (!b) return <div style={{ padding: 40 }}>Fiche introuvable. <Link href="/immeubles">← Immeubles</Link></div>;
  const im = b.im;
  const { cp, budgetDeLEstimation, lots } = comparatifDeLOperation(b);
  const client = redigerContratMission(entreeContrat(b)).nomClient;
  const rue = [S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" ");
  const adresse = `${rue}${rue ? " — " : ""}${S(im.adresse_ville)}${S(im.adresse_zipcode) ? ` (${S(im.adresse_zipcode).slice(0, 2)})` : ""}`;
  return (
    <>
      {!nu && (
        <BarreImpression retour={`/bien/${id}?ecran=decoupe&sous=prestataires`} fiches={[id]}>
          Comparatif des devis — {cp.groupes.reduce((t, g) => t + g.lignes.length, 0)} devis
        </BarreImpression>
      )}
      <ComparatifDevisDoc
        cp={cp} nu={!!nu}
        c={{
          client: client.charAt(0).toUpperCase() + client.slice(1), adresse, lots, budgetDeLEstimation,
          date: new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" }),
        }}
      />
    </>
  );
}

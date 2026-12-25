import { BienFiche } from "@/components/bien-fiche";
import { MaquetteDocsDecoupe } from "@/components/maquette-docs-decoupe";
import { getBien } from "@/lib/bubble/server";

export const dynamic = "force-dynamic";

/* ESSAI — la fiche d'un immeuble en découpe, rail de droite compris, ouverte
   sur le récapitulatif des documents (MAV, 19/12/26). Ne pas livrer. */
export default async function MaquetteFicheDecoupe({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getBien(id);
  if (!data) return <div className="wrap">Fiche introuvable.</div>;
  return (
    <BienFiche b={data} contenu={<MaquetteDocsDecoupe />} contenuLabel="Découpe — en cours" contenuIcone="mandat" contenuFige
      railDecoupe={[{ label: "Avancement" }, { label: "Lots (11)" }, { label: "Documents", on: true }, { label: "Prestataires" }, { label: "Locataires" }]} />
  );
}

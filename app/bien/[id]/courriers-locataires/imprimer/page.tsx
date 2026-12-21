// Les courriers d'information aux locataires (vente au détail, lot C) : un
// par lot principal occupé, `?lot=<id>` pour un seul. Aperçu et source du PDF.
import Link from "next/link";
import { getAgentFiche, getBien } from "@/lib/bubble/server";
import { courriersDesLots, introParDefaut } from "@/lib/bo/courrier-locataires";
import { lireReglages, lireGardee } from "@/lib/bo/estimation-decoupe";
import { redigerContratMission } from "@/lib/bo/contrat-mission";
import { entreeContrat, grilleDeLOperation, reglagesCourrier } from "@/lib/bo/operation-documents-serveur";
import { CourriersLocatairesDoc } from "@/components/documents-decoupe";
import { BarreImpression } from "@/components/barre-impression";
import { SOCIETE } from "@/lib/bo/textes-cible";
import "../../../../documents-decoupe.css";

export const dynamic = "force-dynamic";
const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

export default async function ImprimerCourriers({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ nu?: string; lot?: string }> }) {
  const { id } = await params;
  const { nu, lot } = await searchParams;
  const b = await getBien(id);
  if (!b) return <div style={{ padding: 40 }}>Fiche introuvable. <Link href="/immeubles">← Immeubles</Link></div>;
  const im = b.im;
  const { lignes } = grilleDeLOperation(b);
  const { formules } = lireReglages(lireGardee(im.estimation_decoupe));
  const tous = courriersDesLots(lignes, b.locataires, formules.tauxForfait);
  const courriers = lot ? tous.filter((k) => k.lotId === lot) : tous;
  const r = reglagesCourrier(im);
  const nomClient = redigerContratMission(entreeContrat(b)).nomClient;
  const adresse = [S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(", ");
  const agent = await getAgentFiche(S(im.AGENT)).catch(() => null);
  return (
    <>
      {!nu && (
        <BarreImpression retour={`/bien/${id}?ecran=decoupe&sous=locataires`} fiches={[id]}>
          Courriers d&apos;information aux locataires — {courriers.length} courrier{courriers.length > 1 ? "s" : ""}
        </BarreImpression>
      )}
      <CourriersLocatairesDoc
        courriers={courriers} r={r} nu={!!nu}
        c={{
          adresse, ville: S(im.adresse_ville), cp: S(im.adresse_zipcode), nomClient,
          intro: r.intro || introParDefaut(nomClient, adresse, S(im.adresse_ville)),
          agent: {
            nom: `${S(agent?.["prénom"])} ${S(agent?.nom).toUpperCase()}`.trim() || "France Immeuble",
            tel: SOCIETE.tel, portable: S(agent?.["portable (TXT)"]) || S(agent?.portable) || undefined, email: S(agent?.email) || undefined,
          },
          date: new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" }),
        }}
      />
    </>
  );
}

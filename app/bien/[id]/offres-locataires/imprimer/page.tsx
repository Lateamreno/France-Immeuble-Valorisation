// L'offre de vente au locataire (vente au détail, lot C) : `?lot=<id>`, un lot
// à la fois. Aperçu et source du PDF. Faite au nom des bailleurs (mandants du
// mandat de référence, sinon propriétaires de la fiche), qui la signent.
import Link from "next/link";
import { getBien } from "@/lib/bubble/server";
import { euroEnLettres } from "@/lib/nombre-lettres";
import { mandantsDeLOperation, offresDeLOperation } from "@/lib/bo/operation-documents-serveur";
import { ART10_LOI_1975, L145_46_1 } from "@/lib/bo/textes-loi";
import { OffreLocataireDoc } from "@/components/documents-decoupe";
import { BarreImpression } from "@/components/barre-impression";
import "../../../../documents-decoupe.css";

export const dynamic = "force-dynamic";
const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

export default async function ImprimerOffre({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ nu?: string; lot?: string; renotif?: string }> }) {
  const { id } = await params;
  const { nu, lot, renotif } = await searchParams;
  const b = await getBien(id);
  if (!b) return <div style={{ padding: 40 }}>Fiche introuvable. <Link href="/immeubles">← Immeubles</Link></div>;
  const o = offresDeLOperation(b).find((x) => x.lotId === lot);
  if (!o) return <div style={{ padding: 40 }}>Lot introuvable parmi les lots occupés. <Link href={`/bien/${id}?ecran=decoupe`}>← Retour</Link></div>;
  const im = b.im;
  const bailleurs = mandantsDeLOperation(b).map((m) => ({
    nom: m.personne === "morale"
      ? S(m.societe?.nom) || "……"
      : [S(m.qualite), S(m.prenom), S(m.nom).toUpperCase()].filter(Boolean).join(" ") || "……",
    adresse: (m.personne === "morale" ? S(m.societe?.siege) : S(m.adresse)) || "……",
  }));
  const loi = o.regime === "loi1975" ? ART10_LOI_1975 : L145_46_1;
  /* La nouvelle notification : la dernière ouverte (`?renotif=1`). */
  const r = renotif ? o.suivi.renotifs?.[o.suivi.renotifs.length - 1] : undefined;
  if (renotif && !r) return <div style={{ padding: 40 }}>Aucune nouvelle offre ouverte pour ce lot. <Link href={`/bien/${id}?ecran=decoupe&sous=locataires`}>← Retour</Link></div>;
  /* La lettre cite la notification d'avant : la nouvelle offre précédente
     envoyée, sinon la première offre. */
  const precedente = r
    ? [...(o.suivi.renotifs ?? []).slice(0, -1)].reverse().find((x) => x.envoyeeLe) ?? { envoyeeLe: o.suivi.envoyeeLe, prix: o.prix }
    : undefined;
  const enLettres = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })} € (${euroEnLettres(n)})`;
  const trous = [
    !(r ? r.prix : o.prix) && "le prix",
    !o.suivi.lotsEdd && "les numéros de lots de l'état descriptif de division",
    bailleurs.some((x) => x.adresse === "……") && "l'adresse d'un bailleur",
    loi.alineas.length === 0 && "le texte de loi à reproduire",
  ].filter(Boolean) as string[];
  return (
    <>
      {!nu && (
        <BarreImpression retour={`/bien/${id}?ecran=decoupe&sous=locataires`} fiches={[id]}>
          {r ? "Nouvelle offre de vente au locataire" : "Offre de vente au locataire"} — lot {o.numero}{trous.length ? ` · à compléter : ${trous.join(", ")}` : ""}
        </BarreImpression>
      )}
      <OffreLocataireDoc
        o={o} nu={!!nu}
        c={{
          adresse: [S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" "),
          ville: S(im.adresse_ville), cp: S(im.adresse_zipcode), bailleurs,
          date: new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" }),
          prixLettres: o.prix ? enLettres(o.prix) : "……",
          loi,
          renotif: r ? {
            prixLettres: r.prix ? enLettres(r.prix) : "……",
            conditions: r.conditions,
            premiereLe: precedente?.envoyeeLe,
            prixPremiereLettres: precedente?.prix ? enLettres(precedente.prix) : undefined,
          } : undefined,
        }}
      />
    </>
  );
}

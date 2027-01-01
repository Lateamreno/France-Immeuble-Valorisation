// Aperçu du mandat exclusif de vente par lots (lot C) : le document tel que
// le BO le créerait aujourd'hui depuis la grille de l'opération, composé en
// mémoire. Rien n'est écrit, aucun numéro du registre n'est consommé : le
// numéro n'existe qu'une fois le mandat créé et réservé depuis sa page.
import Link from "next/link";
import { getAgentFiche, getBien } from "@/lib/bubble/server";
import { redigerMandatBloc } from "@/lib/bo/mandat-doc";
import { mandantsDeLOperation, mandatParLotsEnMemoire } from "@/lib/bo/operation-documents-serveur";
import { MandatDoc } from "@/components/mandat-doc";
import { BarreImpression } from "@/components/barre-impression";
import "../../../../../mandat-doc.css";

export const dynamic = "force-dynamic";

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

export default async function ApercuMandatParLots({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ nu?: string }> }) {
  const { id } = await params;
  const { nu } = await searchParams;
  const b = await getBien(id);
  if (!b) return <div style={{ padding: 40 }}>Fiche introuvable. <Link href="/immeubles">← Immeubles</Link></div>;
  const a = S(b.im.AGENT) ? await getAgentFiche(S(b.im.AGENT)).catch(() => null) : null;
  const { doc, trous } = redigerMandatBloc({
    m: mandatParLotsEnMemoire(b),
    im: b.im,
    lots: b.lots,
    mandants: mandantsDeLOperation(b),
    negociateur: a
      ? {
          nom: [S(a["prénom"]), S(a.nom).toUpperCase()].filter(Boolean).join(" ") || undefined,
          email: S(a.email) || undefined,
          tel: S(a["portable (TXT)"]) || S(a.portable) || undefined,
        }
      : undefined,
  });
  /* Le numéro manque toujours dans un aperçu : il ne compte pas parmi les trous. */
  const reste = trous.filter((t) => !t.includes("registre"));
  return (
    <>
      {!nu && (
        <BarreImpression retour={`/bien/${id}?ecran=decoupe&sous=documents`} fiches={[id]}>
          Aperçu — {doc.titre}, sans numéro de registre{reste.length ? ` · à compléter : ${reste.join(", ")}` : ""}
        </BarreImpression>
      )}
      <MandatDoc d={doc} nu={!!nu} />
    </>
  );
}

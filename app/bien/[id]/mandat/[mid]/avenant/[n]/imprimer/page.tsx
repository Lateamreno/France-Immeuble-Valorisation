// L'avenant de prix imprimable : aperçu à l'écran et source du PDF.
//
// Même chaîne que le mandat (`../../../imprimer`) : un seul rendu pour l'écran
// et le PDF, `?nu=1` pour la capture sans barre.
import Link from "next/link";
import { getAgentFiche, getMandat } from "@/lib/bubble/server";
import { lireAvenants, lireMandants, prixEnVigueur } from "@/lib/mandat";
import { redigerAvenantDelegation, redigerAvenantPrix } from "@/lib/bo/avenant-doc";
import { AvenantDoc } from "@/components/avenant-doc";
import { BarreImpression } from "@/components/barre-impression";
import "../../../../../../../mandat-doc.css";

export const dynamic = "force-dynamic";

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v));

export default async function ImprimerAvenant({
  params, searchParams,
}: {
  params: Promise<{ id: string; mid: string; n: string }>;
  searchParams: Promise<{ nu?: string; hai?: string; nv?: string; honos?: string; taux?: string; effet?: string; motif?: string }>;
}) {
  const { id, mid, n } = await params;
  const q = await searchParams;
  const { nu } = q;
  const d = await getMandat(mid).catch(() => null);
  if (!d) {
    return (
      <div style={{ padding: 40 }}>
        Mandat introuvable. <Link href={`/bien/${id}`}>← Retour à la fiche</Link>
      </div>
    );
  }
  const a = d.agent ? await getAgentFiche(d.agent.id).catch(() => null) : null;

  /* MAV, 16/12 : l'avenant se lit AVANT d'être rédigé. « apercu » au lieu du
     numéro : le prix tapé dans la fenêtre arrive dans l'adresse, l'avenant est
     composé en mémoire avec le numéro qu'il aurait, et rien n'est écrit. */
  const essai = n === "apercu";
  let m = d.m;
  let numero = Number(n) || 0;
  if (essai) {
    const existants = lireAvenants(d.m);
    const nb = (v?: string) => (v === undefined || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));
    numero = (existants[existants.length - 1]?.n ?? 0) + 1;
    m = {
      ...d.m,
      avenants: [...(Array.isArray(d.m.avenants) ? d.m.avenants : []), {
        n: numero,
        creeLe: new Date().toISOString(),
        dateEffet: q.effet ? new Date(q.effet).toISOString() : new Date().toISOString(),
        motif: q.motif?.trim() || undefined,
        avant: prixEnVigueur(d.m),
        apres: { hai: nb(q.hai), nv: nb(q.nv), honos: nb(q.honos), taux: nb(q.taux) },
        charge: d.m.Charge_hono ? String(d.m.Charge_hono) : undefined,
      }],
    };
  }

  const negociateur = d.agent
    ? {
        nom: d.agent.name,
        email: S(a?.email) || undefined,
        tel: S(a?.["portable (TXT)"]) || S(a?.portable) || undefined,
      }
    : undefined;
  /* MAV, 17/12 : une délégation reçue se modifie aussi par avenant — entre
     l'agence délégante et France Immeuble, sans le propriétaire. */
  const delegation = m.delegation === true || S(m.Type) === "Délégation";
  const { doc, trous } = delegation
    ? redigerAvenantDelegation({ m, im: d.im ?? {}, negociateur }, numero)
    : redigerAvenantPrix({ m, im: d.im ?? {}, lots: d.lots, mandants: lireMandants(m), negociateur }, numero);

  return (
    <>
      {!nu && (
        <BarreImpression retour={delegation ? `/bien/${id}?ecran=mandats` : `/bien/${id}/mandat/${mid}`} fiches={[id, mid]}>
          {essai ? "Aperçu, rien n'est enregistré · " : ""}{doc.titre} · {delegation ? "délégation" : "mandat"} n° {doc.numeroMandat}
          {trous.length > 0 ? ` · ${trous.length} information(s) manquante(s)` : ""}
        </BarreImpression>
      )}
      <AvenantDoc d={doc} nu={!!nu} />
    </>
  );
}

// L'estimation de découpe (et la grille de prix seule, `?quoi=grille`) en
// pages A4 : aperçu à l'écran, source des PDF fabriqués par le serveur
// (`?nu=1`). Elle lit l'estimation gardée sur la fiche au moment de la
// dernière fabrication — jamais l'état locatif du jour, pour que l'aperçu et
// le PDF disent la même chose.
import Link from "next/link";
import { getAgentFiche, getBien } from "@/lib/bubble/server";
import { calculerEstimationDecoupe, lireGardee } from "@/lib/bo/estimation-decoupe";
import { apercuEstimationDecoupe } from "@/lib/bo/estimation-decoupe-serveur";
import { EstimationDecoupeDoc, type ContexteDoc } from "@/components/estimation-decoupe-doc";
import { BarreImpression } from "@/components/barre-impression";
import "../../../../estimation-decoupe.css";

export const dynamic = "force-dynamic";

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

/* L'estimation gardée se relit SANS cache : le PDF est imprimé dans la foulée
   de son enregistrement, et une lecture en cache rendait « Aucune estimation
   de découpe sur cette fiche » (vu à l'essai du 21/12). */
async function gardeeFraiche(id: string): Promise<unknown> {
  const url = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return undefined;
  const r = await fetch(`${url}/rest/v1/bo_immeuble?id=eq.${encodeURIComponent(id)}&select=data->estimation_decoupe`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store",
  }).catch(() => null);
  if (!r?.ok) return undefined;
  const rows = (await r.json()) as { estimation_decoupe?: unknown }[];
  return rows[0]?.estimation_decoupe;
}

export default async function ImprimerEstimationDecoupe({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ nu?: string; quoi?: string; apercu?: string }>;
}) {
  const { id } = await params;
  const { nu, quoi, apercu } = await searchParams;
  const b = await getBien(id);
  /* `?apercu=1` : l'estimation telle qu'elle sortirait aujourd'hui, depuis
     l'état locatif, sans rien enregistrer. Sinon celle gardée sur la fiche. */
  const g = !b ? null : apercu ? await apercuEstimationDecoupe(b) : lireGardee((await gardeeFraiche(id)) ?? b.im.estimation_decoupe);
  if (!b || !g) {
    return (
      <div style={{ padding: 40 }}>
        Aucune estimation de découpe sur cette fiche. <Link href={`/bien/${id}?ecran=estimations`}>← Retour à la fiche</Link>
      </div>
    );
  }
  const im = b.im;
  const p = b.proprietaire;
  const vendeur = S(p?.entreprise_nom)
    || [S(p?.["Civilité"]) === "Madame" ? "Mme" : S(p?.["Civilité"]) === "Monsieur" ? "M." : "", S(p?.["prénom"]), S(p?.nom).toUpperCase()].filter(Boolean).join(" ");
  const agent = await getAgentFiche(S(im.AGENT)).catch(() => null);
  const d = new Date(g.le);
  const c: ContexteDoc = {
    vendeur,
    adresse: [S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(" ") || S(im.title),
    ville: [S(im.adresse_ville), S(im.adresse_dpt) ? `(${S(im.adresse_dpt)})` : ""].filter(Boolean).join(" "),
    agent: { nom: `${S(agent?.["prénom"])} ${S(agent?.nom).toUpperCase()}`.trim() || "France Immeuble", poste: S(agent?.Poste) || undefined },
    date: Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }),
  };
  const e = calculerEstimationDecoupe(g);
  const q = quoi === "grille" ? "grille" : "estimation";
  return (
    <>
      {!nu && (
        <BarreImpression retour={`/bien/${id}?ecran=estimations`} fiches={[id]}>
          {apercu ? "Aperçu non enregistré — " : ""}{q === "grille" ? "Grille de prix" : "Estimation de découpe"} · au {c.date}
        </BarreImpression>
      )}
      <EstimationDecoupeDoc g={g} e={e} c={c} quoi={q} nu={!!nu} />
    </>
  );
}

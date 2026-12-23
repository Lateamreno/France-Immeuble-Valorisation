import Link from "next/link";
import { TopBar } from "@/components/topbar";
import { DashboardBlocs } from "@/components/dashboard-blocs";
import { getAgents, getTableauDetail, TOUS_AGENTS } from "@/lib/bubble/server";
import { compteCourant } from "@/lib/auth/comptes";

export const dynamic = "force-dynamic";

/* Le tableau de bord « Vente au détail » (MAV, 18 et 19/12/26) : de la mise
   en prospection à la commercialisation des lots, agent par agent. Mêmes
   cartes que le BO Bloc ; un immeuble est dans les deux. L'avancement des
   opérations par phases reste sous « Opérations ». */
export default async function DecoupePage({
  searchParams,
}: {
  searchParams: Promise<{ agent?: string; q?: string }>;
}) {
  const { agent: demande, q = "" } = await searchParams;
  const agentList = (await getAgents().catch(() => [])).filter((a) => a.actif);
  const compte = await compteCourant();
  const moi = compte ? agentList.find((a) => a.id === compte.agent_id)?.slug : undefined;
  const voulu = demande ?? moi ?? agentList[0]?.slug ?? TOUS_AGENTS;
  const slug = voulu === TOUS_AGENTS || agentList.some((a) => a.slug === voulu) ? voulu : TOUS_AGENTS;
  const t = await getTableauDetail(slug).catch(() => null);

  return (
    <>
      <TopBar title="Vente au détail" enCours={t?.total ?? 0} enAttente={0} vue="cours" sansVues base="/decoupe"
        agent={t?.agentName ?? ""} agentSlug={slug} recherche={q}
        agents={[
          ...agentList.map((a) => ({
            slug: a.slug, name: a.name, couleur: a.color, initiales: a.initials,
            libelle: `${a.initials} · Découpe suivie par ${a.name}`,
          })),
          { slug: TOUS_AGENTS, name: "tous les agents", initiales: "Tous", libelle: "Découpe : tous les agents" },
        ]} />
      {!t && (
        <div style={{ margin: "10px 26px", fontSize: 12, color: "var(--red)", fontWeight: 700 }}>
          Lecture des données indisponible.
        </div>
      )}
      {t && t.total === 0 && (
        <div className="vs-bandeau" style={{ cursor: "default" }}>
          Rien en découpe pour l&apos;instant. Dans Immeubles (mode Bloc), cochez des fiches puis « Prospecter en
          découpe » ; ou créez un immeuble par la barre du bas en cochant « À prospecter en découpe ».
        </div>
      )}
      {/* Les délais des offres aux locataires qui courent (lot C3, 23/12) :
          ce qui demande un geste ou une date à tenir, les plus pressés d'abord. */}
      {t && t.delais.length > 0 && (
        <div className="dl-loc">
          <div className="dl-loc-t">Délais des locataires</div>
          {t.delais.slice(0, 8).map((d, i) => (
            <Link key={i} href={`/bien/${d.immeubleId}?ecran=decoupe&sous=locataires`} className={`dl-loc-l ${d.ton}`}>
              <b>{d.jours !== undefined ? `J-${d.jours}` : "À faire"}</b>
              <span>{d.ville}{d.adresse ? ` · ${d.adresse}` : ""}{d.lot ? ` · lot ${d.lot}` : ""}</span>
              <span>{d.texte}</span>
            </Link>
          ))}
          {t.delais.length > 8 && <div className="dl-loc-plus">et {t.delais.length - 8} autres : voir l&apos;onglet Locataires de chaque opération.</div>}
        </div>
      )}
      <DashboardBlocs blocs={t?.blocs ?? []} recherche={q}
        agents={agentList.map((a) => ({ id: a.id, name: a.name }))} />
    </>
  );
}

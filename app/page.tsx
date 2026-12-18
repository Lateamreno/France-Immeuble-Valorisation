import { TopBar } from "@/components/topbar";
import { DashboardBlocs } from "@/components/dashboard-blocs";
import { DASHBOARD } from "@/lib/data/dashboard";
import Link from "next/link";
import { getDashboardLive, getAgents, TOUS_AGENTS, VUE_VICTOIRE } from "@/lib/bubble/server";
import { ventesAPublier } from "@/lib/bo/ventes-site";
import { demandesDossierOuvertes } from "@/lib/bo/leads-site";
import { compteCourant } from "@/lib/auth/comptes";
import { compterReponses, reponsesDe } from "@/lib/bo/reponses";
import { BlocReponses } from "@/components/cloche";
import { BoutonRelancer } from "@/components/fenetre-relancer";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ agent?: string; vue?: string; q?: string }>;
}) {
  const { agent: demande, vue, q = "" } = await searchParams;
  const onglet = vue === "attente" ? "attente" : "cours";
  const agentList = await getAgents().catch(() => []);
  const actifs = agentList.filter((a) => a.actif);
  /* MAV, 27/10 : « pour les salariés, je veux que leur dashboard de base soit
     toujours le leur ». Sans choix dans l'adresse, c'est le tableau de bord de
     la personne connectée ; celui d'un collègue reste à un clic. */
  const compte = await compteCourant();
  const moi = compte ? actifs.find((a) => a.id === compte.agent_id)?.slug : undefined;
  const agent = demande ?? moi ?? "marc-antoine";
  const slug = agent === TOUS_AGENTS || agent === VUE_VICTOIRE || actifs.some((a) => a.slug === agent)
    ? agent : (actifs[0]?.slug ?? "marc-antoine");
  /* MAV (10/12) : Victoire a son onglet, pour voir ce qu'elle gère. Ce n'est
     pas un portefeuille : ni demandes du site, ni réponses d'acquéreurs, ni
     fenêtre « Relancer » — les fiches restent celles de leurs agents. */
  const victoire = slug === VUE_VICTOIRE;

  let blocs = DASHBOARD;
  let agentName = "Marc-Antoine";
  let enCours = 5;
  let enAttente = 0;
  let liveError: string | null = null;

  try {
    const live = await getDashboardLive(slug, onglet);
    if (live) {
      blocs = live.blocs;
      agentName = live.agentName;
      enCours = live.enCours;
      enAttente = live.enAttente;
    } else {
      liveError =
        "Mode démonstration : ajoutez SUPABASE_SERVICE_ROLE_KEY (projet france-immeuble-bo) dans les variables Vercel — scopes Production ET Preview — puis redéployez.";
    }
  } catch (e) {
    liveError = `Lecture données indisponible (${e instanceof Error ? e.message : "erreur"}) — mode démonstration.`;
  }

  /* Les ventes neuves qui attendent d'être publiées sur le site (contrat
     §4) : un rappel ici, en rouge au-delà de sept jours, jamais un e-mail. */
  const agentId = actifs.find((a) => a.slug === slug)?.id;
  /* MAV (12/11) : les réponses des acquéreurs aux dossiers envoyés par
     l'agent du tableau de bord (tous, sur la vue « tous les agents »). */
  const agentReponses = slug === TOUS_AGENTS ? null : agentId ?? null;
  const [vap, demandes, reponses, totalReponses] = await Promise.all([
    ventesAPublier().catch(() => null),
    /* Les demandes de dossier venues des fiches à vendre du site (lot 3) :
       à l'agent du bien, qui appelle avant d'envoyer. */
    agentId ? demandesDossierOuvertes(agentId).catch(() => 0) : Promise.resolve(0),
    victoire ? Promise.resolve([]) : reponsesDe(agentReponses, "a_traiter", 60).catch(() => []),
    victoire ? Promise.resolve(0) : compterReponses(agentReponses).catch(() => 0),
  ]);

  return (
    <>
      <TopBar title="Dashboard" enCours={enCours} enAttente={enAttente} vue={onglet}
        agent={agentName} agentSlug={slug} recherche={q}
        actions={<BoutonRelancer agentSlug={slug === TOUS_AGENTS || victoire ? null : slug} />}
        agents={[
          ...agentList.filter((a) => a.actif).map((a) => ({ slug: a.slug, name: a.name.split(' ')[0], couleur: a.color, initiales: a.initials })),
          /* Retour #509 : la vue de tous les portefeuilles, la seule où les
             vignettes portent les initiales de l'agent. */
          { slug: TOUS_AGENTS, name: "tous les agents", initiales: "Tous" },
          { slug: VUE_VICTOIRE, name: "Victoire", libelle: "Immeubles confiés à Victoire (relances)", couleur: "#5b3fa0", initiales: "VV" },
        ]} />
      {liveError && (
        <div style={{ margin: "10px 26px -6px", fontSize: 12, color: "var(--late, #a85a3a)", fontWeight: 700 }}>{liveError}</div>
      )}
      {demandes > 0 && (
        <Link href="/questions" className="vs-bandeau">
          {demandes} demande{demandes > 1 ? "s" : ""} du site à traiter
        </Link>
      )}
      {vap && vap.nombre > 0 && (
        <Link href="/ventes-site" className={`vs-bandeau${vap.enRetard ? " ko" : ""}`}>
          {vap.nombre} vente{vap.nombre > 1 ? "s" : ""} à publier sur le site
          {vap.enRetard > 0 && `, dont ${vap.enRetard} depuis plus de sept jours`}
        </Link>
      )}
      {!victoire && <BlocReponses reponses={reponses} total={totalReponses} qui={slug === TOUS_AGENTS ? "tous les agents" : agentName.split(" ")[0]} />}
      <DashboardBlocs blocs={blocs} mock={!!liveError} recherche={q}
        agents={agentList.filter((a) => a.actif).map((a) => ({ id: a.id, name: a.name }))} />
    </>
  );
}

import { cartesDuParc, fichesEnProspection, getAgents, listImmeubles } from "@/lib/bubble/server";
import { compteCourant, estDirection } from "@/lib/auth/comptes";
import { ListeShell } from "@/components/liste";
import { RattrapageFacades } from "@/components/facades-rattrapage";

export const dynamic = "force-dynamic";

export default async function ImmeublesPage() {
  const [liste, cartes, agents, enProspection, moi, direction] = await Promise.all([
    listImmeubles().catch(() => []),
    cartesDuParc().catch(() => ({} as Awaited<ReturnType<typeof cartesDuParc>>)),
    getAgents().catch(() => []),
    fichesEnProspection().catch(() => ({} as Record<string, Record<string, unknown>>)),
    compteCourant().catch(() => null),
    estDirection().catch(() => false),
  ]);
  /* « Prospecter en découpe » (MAV, 19/12) : qui a déjà chaque fiche en prospection. */
  const parAgent = new Map(agents.map((a) => [a.id, a]));
  const marques = Object.fromEntries(Object.entries(enProspection).map(([id, d]) => {
    const ag = parAgent.get(String((d.prospection_decoupe as Record<string, unknown>).agent));
    return [id, ag?.initials ?? "?"];
  }));
  /* Retour #561 : la vignette d'un bien est sa carte du tableau de bord. */
  const rows = liste.map((r) => (cartes[r.id] ? { ...r, carte: cartes[r.id] } : r));
  /* Le stock d'avant la capture de façade : ces fiches n'ont ni photo ni
     repère visuel. Le bouton les rattrape par paquets, une fois pour toutes.
     Les archives sont hors du compte — on ne dépense pas d'appel d'API pour
     une fiche que personne ne rouvrira. */
  const manquantes = rows.filter((r) => !r.photoUrl && r.group !== "archives").length;
  return (
    /* Pleine largeur : la barre de recherche est collée en haut d'un bord à
       l'autre, et le panneau de filtres colle à gauche. C'est la disposition
       du BO (retour #110) — la marge centrée d'avant écrasait les deux. */
    <ListeShell
      filtres
      /* Façade et Street View : sans la photo, une liste d'immeubles ne dit
         rien de ce qu'elle liste (retour #122). */
      vignettes
      cartes
      agents={agents.filter((a) => a.actif).map((a) => ({ id: a.id, name: a.name }))}
      prospection={{
        agents: agents.filter((a) => a.actif).map((a) => ({ id: a.id, nom: a.name, initiales: a.initials, couleur: a.color })),
        moi: moi?.agent_id ?? null, direction, marques,
      }}
      titre="Immeubles"
      actions={<RattrapageFacades manquantes={manquantes} />}
      rows={rows}
      searchPlaceholder="Recherchez un immeuble..."
      tabs={[
        { key: "en_cours", label: "En cours" },
        { key: "en_attente", label: "En attente" },
        { key: "archives", label: "Archivés" },
      ]}
    />
  );
}

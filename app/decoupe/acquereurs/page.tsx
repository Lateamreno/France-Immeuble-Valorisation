import { EcranRecherches } from "@/components/recherches";
import { getAgents, type RechercheCard } from "@/lib/bubble/server";

export const dynamic = "force-dynamic";

/* ESSAI — maquette de la base des particuliers (vente au détail, MAV 18/12/26).
   Données d'exemple, aucune personne réelle. Ne pas livrer. */
export default async function MaquetteAcquereurs() {
  const agents = (await getAgents().catch(() => [])).filter((a) => a.actif);
  const a1 = agents[0], a2 = agents[1] ?? agents[0];
  const ex: [string, string, string[], string, string, string, string | undefined, number, typeof a1, string][] = [
    ["Claire MOREAU", "Résidence principale", ["Ivry-sur-Seine (94)", "Vitry-sur-Seine (94)"], "45 à 65 m²", "Libre", "250 000 € à 340 000 €", undefined, 2, a2, "Leboncoin — T3 Ivry, lot 2"],
    ["Karim BENALI", "Investissement locatif", ["Saint-Ouen (93)", "Clichy (92)"], "18 à 35 m²", "Occupé", "120 000 € à 190 000 €", "5 %", 3, a1, "SeLoger — studio Saint-Ouen, lot 7"],
    ["Julie et Thomas PERRIN", "Résidence principale", ["Le Perreux-sur-Marne (94)", "Nogent-sur-Marne (94)"], "100 à 140 m²", "Libre", "600 000 € à 720 000 €", undefined, 1, a2, "Leboncoin — maison Le Perreux"],
    ["Sophie NGUYEN", "Investissement locatif", ["Paris (75)"], "15 à 30 m²", "Occupé", "150 000 € à 250 000 €", "4,5 %", 0, a1, "Site Plein Bail — lots loués"],
    ["Marc DUBOIS", "Résidence principale", ["Ivry-sur-Seine (94)"], "70 à 90 m²", "Libre", "350 000 € à 430 000 €", undefined, 1, a2, "SeLoger — T4 Ivry, lot 1"],
    ["Inès HADDAD", "Résidence principale", ["Clichy (92)", "Levallois-Perret (92)"], "30 à 45 m²", "Libre", "200 000 € à 260 000 €", undefined, 2, a2, "Leboncoin — T2 Clichy, lot 1"],
    ["Paul LEMAIRE", "Investissement locatif", ["Nanterre (92)", "Rueil-Malmaison (92)"], "25 à 50 m²", "Indifférent", "150 000 € à 280 000 €", "5,5 %", 4, a1, "SeLoger — alerte Nanterre"],
    ["Amandine ROUX", "Résidence principale", ["Montreuil (93)", "Bagnolet (93)"], "50 à 70 m²", "Libre", "280 000 € à 360 000 €", undefined, 0, a1, "Leboncoin — T3 Montreuil"],
  ];
  const rows: RechercheCard[] = ex.map(([nom, cible, lieux, surface, occupation, prix, renta, aProposer, ag, origine], i) => ({
    id: `mq-${i}`,
    agent: ag?.name ?? "",
    agentCouleur: ag?.color,
    lieux,
    destinations: ["Logement"],
    cible,
    surface,
    occupation,
    prix,
    renta,
    commentaire: `Venu par ${origine}`,
    contact: {
      id: `mq-c${i}`, nom, qualite: "Particulier", immeubles: 0, recherches: 1,
      agent: ag ? { initiales: ag.initials, couleur: ag.color } : undefined,
    },
    brut: { okLots: true },
    aProposer,
    group: "en_cours",
    date: ["17/12/26", "16/12/26", "16/12/26", "14/12/26", "12/12/26", "11/12/26", "09/12/26", "05/12/26"][i],
  }));
  return (
    <EcranRecherches titre="Acquéreurs — particuliers" premieres={rows} total={rows.length}
      agents={agents.map((a) => ({ id: a.id, name: a.name, initials: a.initials }))} />
  );
}

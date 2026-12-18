import { MaquetteAcquereurs, type Particulier } from "@/components/maquette-acquereurs";
import { getAgents } from "@/lib/bubble/server";

export const dynamic = "force-dynamic";

/* ESSAI — maquette de la base des particuliers (vente au détail, MAV 18/12/26).
   Données d'exemple, aucune personne réelle. Ne pas livrer. */
export default async function MaquetteAcquereursPage({ searchParams }: { searchParams: Promise<{ fenetre?: string }> }) {
  const { fenetre } = await searchParams;
  const agents = (await getAgents().catch(() => [])).filter((a) => a.actif);
  const a1 = agents[0], a2 = agents[1] ?? agents[0];
  const ag = (a: typeof a1) => ({ agent: a?.initials ?? "", couleur: a?.color });
  const rows: Particulier[] = [
    { id: "p1", nom: "Claire MOREAU", ...ag(a2), projet: "Habiter", types: ["Appartement"], lieux: ["Ivry-sur-Seine (94)", "Vitry-sur-Seine (94)"], budget: "250 000 € à 340 000 €", surface: "45 à 65 m²", chambres: "2 et +", criteres: ["Balcon", "Pas de RDC", "Cave"], source: "Leboncoin — T3 Ivry, lot 2", aProposer: 2 },
    { id: "p2", nom: "Karim BENALI", ...ag(a1), projet: "Investir", types: ["Appartement"], lieux: ["Nanterre (92)", "Rueil-Malmaison (92)"], budget: "150 000 € à 260 000 €", surface: "25 à 50 m²", chambres: "1 et +", criteres: ["Loué accepté"], source: "SeLoger — alerte Nanterre", aProposer: 6 },
    { id: "p3", nom: "Julie et Thomas PERRIN", ...ag(a2), projet: "Habiter", types: ["Maison"], lieux: ["Le Perreux-sur-Marne (94)", "Nogent-sur-Marne (94)"], budget: "600 000 € à 720 000 €", surface: "100 à 140 m²", chambres: "3 et +", criteres: ["Jardin", "Parking"], source: "Leboncoin — maison Le Perreux", aProposer: 1 },
    { id: "p4", nom: "Sophie NGUYEN", ...ag(a1), projet: "Investir", types: ["Appartement", "Local commercial"], lieux: ["Paris (75)"], budget: "150 000 € à 400 000 €", surface: "15 à 60 m²", criteres: ["Loué accepté"], source: "Plein Bail — lots loués", aProposer: 0 },
    { id: "p5", nom: "Marc DUBOIS", ...ag(a2), projet: "Habiter", types: ["Appartement", "Maison"], lieux: ["Ivry-sur-Seine (94)"], budget: "350 000 € à 430 000 €", surface: "70 à 90 m²", chambres: "3 et +", criteres: ["Ascenseur", "Parking"], source: "SeLoger — T4 Ivry, lot 1", aProposer: 1 },
    { id: "p6", nom: "Inès HADDAD", ...ag(a1), projet: "Habiter", types: ["Appartement"], lieux: ["Nanterre (92)", "Puteaux (92)"], budget: "200 000 € à 280 000 €", surface: "35 à 50 m²", chambres: "1 et +", criteres: ["Balcon", "Sans travaux"], source: "Leboncoin — T2 Nanterre, lot 5", aProposer: 3 },
    { id: "p7", nom: "Amandine ROUX", ...ag(a1), projet: "Habiter", types: ["Appartement"], lieux: ["Montreuil (93)", "Bagnolet (93)"], budget: "280 000 € à 360 000 €", surface: "50 à 70 m²", chambres: "2 et +", criteres: ["Dernier étage", "Balcon"], source: "Leboncoin — T3 Montreuil", aProposer: 0 },
  ];
  return <MaquetteAcquereurs rows={rows} fenetre={fenetre === "1"} />;
}

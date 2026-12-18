import { TopBar } from "@/components/topbar";
import { DashboardBlocs } from "@/components/dashboard-blocs";
import { getAgents } from "@/lib/bubble/server";
import type { KBloc, KCard } from "@/lib/data/dashboard";

export const dynamic = "force-dynamic";

/* ESSAI — maquette du tableau de bord « Vente au détail » (MAV, 18/12/26).
   Données d'exemple, aucune fiche réelle. Ne pas livrer. */
export default async function MaquetteDetail() {
  const agents = (await getAgents().catch(() => [])).filter((a) => a.actif);
  const a1 = agents[0], a2 = agents[1] ?? agents[0];
  const ag = (a: typeof a1) => (a ? { rv: true, rvText: a.initials, rvCouleur: a.color } : {});
  const A = ag(a1), B = ag(a2);

  const PERF: Record<string, KCard["perf"]> = {
    e1: { rentaPot: 5.9, occupation: 80 }, e2: { rentaPot: 5.2, occupation: 70 }, m1: { rentaPot: 4.9, occupation: 82 },
    v1: { rentaPot: 4.9, occupation: 82 }, v2: { rentaPot: 5.4, occupation: 57 }, p1: { rentaPot: 5.1, occupation: 60 },
    o1: { rentaPot: 4.7, occupation: 78 }, o2: { rentaPot: 5.1, occupation: 60 }, ivr: { rentaPot: 5.4, occupation: 57 },
    i1: { occupation: 0, prixM2: 6017, prixM2Ref: 6200, ecartM2: -3 }, i2: { occupation: 100, rentaPot: 4.8, prixM2: 5463, prixM2Ref: 6200, ecartM2: -12 },
    dam: { occupation: 100, rentaPot: 6.5 }, w1: { occupation: 0, prixM2: 6017, prixM2Ref: 6200, ecartM2: -3 },
    w2: { occupation: 0, prixM2: 6205, prixM2Ref: 6400, ecartM2: -3 }, x1: { occupation: 0, prixM2: 6103, prixM2Ref: 6200, ecartM2: -2 },
    x2: { occupation: 100, rentaPot: 5.0, prixM2: 5944, prixM2Ref: 6300, ecartM2: -6 }, y1: { occupation: 0, prixM2: 5215, prixM2Ref: 6200, ecartM2: -16 },
    z1: { occupation: 0, prixM2: 6115, prixM2Ref: 6200, ecartM2: -1 },
  };
  const carte = (c: Partial<KCard> & { id: string }): KCard => ({ ville: "", contact: "", adresse: "", photo: true, history: true, perf: PERF[c.id], ...c });

  const blocs: KBloc[] = [
    {
      key: "prospection", titre: "PROSPECTION", icon: "in", nred: 2, nsq: 9, openDefault: true,
      cols: [
        { key: "demarcher", titre: "Immeubles à démarcher", icon: "building", count: 4, cards: [
          carte({ id: "d1", villeNom: "Nanterre", dpt: "92", contact: "SCI DES ACACIAS", ...A, statutNum: 2, date: "12/12/26", note: "Courrier envoyé, rappel prévu le 21/12", loyerAn: "118 k€", surface: "642 m²", perf: { occupation: 82 }, pastille: { texte: "11 lots", ton: "or" }, action: { label: "Démarcher" } }),
          carte({ id: "d2", villeNom: "Vincennes", dpt: "94", contact: "SCI VILLA DAUMESNIL", ...B, statutNum: 2, date: "09/12/26", note: "Gérant joint, rappeler après les fêtes", loyerAn: "74 k€", surface: "410 m²", perf: { occupation: 100 }, pastille: { texte: "8 lots", ton: "or" }, action: { label: "Démarcher" } }),
          carte({ id: "d3", villeNom: "Bagnolet", dpt: "93", contact: "SARL FONCIÈRE GAMBETTA", ...A, statutNum: 2, date: "15/12/26", note: "Repéré : détenu depuis 1987, mono-propriété", loyerAn: "61 k€", surface: "380 m²", perf: { occupation: 67 }, pastille: { texte: "6 lots", ton: "or" }, action: { label: "Démarcher" } }),
        ] },
        { key: "estim-decoupe", titre: "Estimations de découpe", icon: "spread", count: 3, cards: [
          carte({ id: "e1", villeNom: "Maisons-Alfort", dpt: "94", contact: "M. BERTRAND", ...B, statutNum: 2, loyerAn: "104 k€", surface: "455 m²", date: "16/12/26", note: "Estimation envoyée : bloc 1,9 M€, découpe 2,6 M€", prix: "2 600 000 €", fee: "découpe", action: { label: "Mandat" } }),
          carte({ id: "e2", villeNom: "Montreuil", dpt: "93", contact: "INDIVISION LAURENT", ...A, statutNum: 2, loyerAn: "141 k€", surface: "690 m²", date: "10/12/26", note: "Visite faite, état locatif reçu", prix: "3 150 000 €", fee: "découpe", action: { label: "Mandat" } }),
        ] },
        { key: "mandat", titre: "Mandats à signer", icon: "pdf", count: 2, cards: [
          carte({ id: "m1", villeNom: "Nanterre", dpt: "92", contact: "INDIVISION VOLANT", ...A, statutNum: 4, statusMandat: "Mandat à signer", date: "17/12/26", note: "3 indivisaires sur 4 ont signé", prix: "4 180 000 €", fee: "11 lots", action: { label: "Mandat signé" } }),
        ] },
      ],
    },
    {
      key: "montage", titre: "MONTAGE", icon: "megaphone", nred: 1, nsq: 5, openDefault: true,
      cols: [
        { key: "division", titre: "Division (géomètre, EDD)", icon: "tool", count: 2, cards: [
          carte({ id: "v1", villeNom: "Nanterre", dpt: "92", contact: "INDIVISION VOLANT", ...A, statutNum: 4, date: "17/12/26", note: "Géomètre : 3 devis reçus, RDV le 06/01", prix: "4 180 000 €", fee: "11 lots", counts: { prop: 0, vis: 0, off: 0 } }),
          carte({ id: "v2", villeNom: "Ivry-sur-Seine", dpt: "94", contact: "SCI DU PORT", ...B, statutNum: 4, date: "02/12/26", note: "EDD et règlement chez le notaire", prix: "2 240 000 €", fee: "7 lots" }),
        ] },
        { key: "prix", titre: "Prix et diagnostics", icon: "spread", count: 1, cards: [
          carte({ id: "p1", villeNom: "Clichy", dpt: "92", contact: "M. ROUSSEAU", ...B, statutNum: 4, date: "11/12/26", note: "Grille de prix validée, 2 DPE à refaire", prix: "1 960 000 €", fee: "5 lots" }),
        ] },
        { key: "offre-loc", titre: "Offre aux locataires", icon: "form", count: 2, cards: [
          carte({ id: "o1", villeNom: "Saint-Ouen", dpt: "93", contact: "SCI GARIBALDI", ...A, statutNum: 4, wait: { from: "02/12/26", to: "02/02/27", motif: "Délai des locataires (2 lots)", pct: 28 }, prix: "2 480 000 €", fee: "9 lots" }),
          carte({ id: "o2", villeNom: "Clichy", dpt: "92", contact: "M. ROUSSEAU", ...B, statutNum: 4, wait: { from: "20/10/26", to: "20/12/26", motif: "Délai du locataire (lot 3)", pct: 96 }, prix: "1 960 000 €", fee: "5 lots" }),
        ] },
      ],
    },
    {
      key: "commercialisation", titre: "COMMERCIALISATION", icon: "megaphone", nred: 2, nsq: 11, openDefault: true,
      cols: [
        { key: "preparer", titre: "Lots à préparer", icon: "pdf", count: 3, cards: [
          carte({ id: "sto", villeNom: "Saint-Ouen", dpt: "93", contact: "SCI GARIBALDI", ...A, statutNum: 4, prix: "2 480 000 €", fee: "9 lots", pastille: { texte: "2 lots à préparer", ton: "or" }, perf: { occupation: 78 } }),
          carte({ id: "l1", villeNom: "Saint-Ouen", dpt: "93", lotDe: "sto", lot: "Lot 4 — T2, 1er étage, 38 m² · vide", contact: "SCI GARIBALDI", ...A, statutNum: 4, prix: "265 000 €", manque: ["Photos", "DPE"], perf: { occupation: 0, prixM2: 6974, prixM2Ref: 6650, ecartM2: 5 } }),
          carte({ id: "l2", villeNom: "Saint-Ouen", dpt: "93", lotDe: "sto", lot: "Lot 7 — Studio, 3e étage, 21 m² + cave", contact: "SCI GARIBALDI", ...A, statutNum: 4, prix: "168 000 €", manque: ["Dossier"], perf: { occupation: 100, rentaPot: 4.6, prixM2: 8000, prixM2Ref: 6650, ecartM2: 20 } }),
          carte({ id: "mai", villeNom: "Le Perreux-sur-Marne", dpt: "94", lot: "Maison — 5 pièces, 112 m², jardin", contact: "MME FONTAINE", ...B, statutNum: 4, prix: "695 000 €", manque: ["DPE"], perf: { occupation: 0, prixM2: 6205, prixM2Ref: 6400, ecartM2: -3 } }),
        ] },
        { key: "en-ligne", titre: "Lots en ligne", icon: "globe", count: 5, cards: [
          carte({ id: "ivr", villeNom: "Ivry-sur-Seine", dpt: "94", contact: "SCI DU PORT", ...B, statutNum: 6, prix: "2 240 000 €", fee: "7 lots", pastille: { texte: "4 lots en ligne", ton: "vert" } }),
          carte({ id: "i1", villeNom: "Ivry-sur-Seine", dpt: "94", lotDe: "ivr", lot: "Lot 2 — T3, 2e étage, 58 m² · vide", contact: "SCI DU PORT", ...B, statutNum: 6, date: "15/12/26", note: "Leboncoin 412 vues · SeLoger 268 vues", prix: "349 000 €", counts: { prop: 6, vis: 2, off: 0 } }),
          carte({ id: "i2", villeNom: "Ivry-sur-Seine", dpt: "94", lotDe: "ivr", lot: "Lot 5 — T2, 4e étage, 41 m² · loué 890 €", contact: "SCI DU PORT", ...B, statutNum: 6, date: "15/12/26", note: "Sous réserve du droit du locataire", prix: "224 000 €", counts: { prop: 3, vis: 0, off: 0 } }),
          carte({ id: "dam", villeNom: "Paris 18e", dpt: "75", lot: "Murs commerciaux loués — 156 m²", contact: "SCI DAMRÉMONT", ...A, statutNum: 6, date: "16/12/26", note: "Site FI (murs occupés), SeLoger", prix: "890 000 €", counts: { prop: 14, vis: 1, off: 0 } }),
        ] },
        { key: "visites", titre: "Visites", icon: "building", count: 3, cards: [
          carte({ id: "w1", villeNom: "Ivry-sur-Seine", dpt: "94", lot: "Lot 2 — T3, 2e étage, 58 m² · vide", contact: "SCI DU PORT", ...B, statutNum: 6, date: "Sam. 20/12/26", note: "2 visites à 10 h et 11 h (Leboncoin)", prix: "349 000 €", counts: { prop: 6, vis: 2, off: 0 } }),
          carte({ id: "w2", villeNom: "Le Perreux-sur-Marne", dpt: "94", lot: "Maison — 5 pièces, 112 m², jardin", contact: "MME FONTAINE", ...B, statutNum: 6, date: "16/12/26", note: "Visite faite, couple primo-accédant intéressé", prix: "695 000 €", counts: { prop: 9, vis: 3, off: 0 } }),
        ] },
      ],
    },
    {
      key: "ventes", titre: "VENTES", icon: "flag", nred: 0, nsq: 4, openDefault: true,
      ventes: { left: "38 k€ HT", right: "120 k€ HT", pctGreen: 32 },
      cols: [
        { key: "offres", titre: "Offres acceptées", icon: "tool", count: 2, fee: "21 k€ HT", cards: [
          carte({ id: "x1", villeNom: "Ivry-sur-Seine", dpt: "94", lot: "Lot 6 — T2, 5e étage, 39 m² · vide", contact: "SCI DU PORT", ...B, statutNum: 7, date: "12/12/26", note: "Offre au prix, financement en cours", prix: "238 000 €", fee: "11 k€", action: { label: "Programmer le compromis" } }),
          carte({ id: "x2", villeNom: "Clichy", dpt: "92", lot: "Lot 1 — T2, RDC, 36 m² · loué", contact: "M. ROUSSEAU", ...B, statutNum: 7, date: "08/12/26", note: "Acceptée — vente après la purge du locataire (20/12)", prix: "214 000 €", fee: "10 k€", action: { label: "Programmer le compromis" } }),
        ] },
        { key: "compromis", titre: "Compromis signés", icon: "bank", count: 1, fee: "17 k€ HT", cards: [
          carte({ id: "y1", villeNom: "Ivry-sur-Seine", dpt: "94", lot: "Lot 1 — T4, 1er étage, 79 m² · vide", contact: "SCI DU PORT", ...B, statutNum: 8, date: "05/12/26", note: "Acte prévu le 12/03/27", prix: "412 000 €", fee: "17 k€" }),
        ] },
        { key: "vendus", titre: "Vendus en 2026", icon: "flag", count: 1, fee: "38 k€ HT", cards: [
          carte({ id: "z1", villeNom: "Ivry-sur-Seine", dpt: "94", lot: "Lot 3 + Lot 4 — T3 et studio, 2e étage", contact: "SCI DU PORT", ...B, statutNum: 11, date: "28/11/26", note: "Acte signé, un seul acquéreur pour 2 lots", prix: "538 000 €", fee: "38 k€" }),
        ] },
      ],
    },
  ];

  return (
    <>
      <TopBar title="Vente au détail" enCours={23} enAttente={3} vue="cours" agent="tous les agents" agentSlug="tous"
        agents={[...agents.map((a) => ({ slug: a.slug, name: a.name.split(" ")[0], couleur: a.color, initiales: a.initials })),
          { slug: "tous", name: "tous les agents", initiales: "Tous" }]} />
      <DashboardBlocs blocs={blocs} mock agents={agents.map((a) => ({ id: a.id, name: a.name }))} />
    </>
  );
}

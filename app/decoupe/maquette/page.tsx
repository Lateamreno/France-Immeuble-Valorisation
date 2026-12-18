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

  /* Nanterre, 55 rue Volant : la vraie fiche (lots, loyers, DPE, photos), prix des lots pas encore fixés. */
  const ph = (f: string) => `/api/photo?s=${encodeURIComponent(`photos/1688111916771x101983729207214080/bubble-${f}.jpg`)}`;
  const agN = agents.find((a) => a.id === "1565404488771x470475486480623740");
  const N = agN ? { rv: true, rvText: agN.initials, rvCouleur: agN.color } : A;
  const PHOTOS_LOTS = ["f1689001624591x948977615930958600", "f1689001631652x527932421775223940", "f1689001635621x898901401849614600", "f1689001650950x575895515367841540"];
  /* Prix : le « prix moyen » HAI de la grille prévisionnelle (deux avis d'agences). */
  const LOTS_N: [number, string, number, number, number, string, number][] = [
    [1, "T3", 1, 57.91, 1180, "D", 299625], [2, "T2", 1, 42.68, 978, "E", 230375], [3, "T2", 1, 47.94, 995, "F", 256125],
    [4, "T3", 2, 58.2, 1020, "E", 302250], [5, "T2", 2, 42.79, 1033, "E", 233000], [6, "T2", 2, 48.13, 900, "E", 258750],
    [7, "T3", 3, 58.1, 1180, "E", 304875], [8, "T2", 3, 42.36, 825, "E", 235625], [9, "T2", 3, 48.26, 915, "F", 258750],
  ];
  const eur = (n: number) => `${n.toLocaleString("fr-FR")} €`;
  const etg = (e: number) => (e === 0 ? "RDC" : e === 1 ? "1er étage" : `${e}e étage`);
  const m2 = (x: number) => x.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  const NANTERRE: KCard[] = [
    carte({ id: "nan", villeNom: "Nanterre", dpt: "92", contact: "INDIVISION", ...N, statutNum: 4, photoUrl: ph("f1695203873546x396746248502564200"),
      prix: "2 825 255 €", fee: "11 lots", pastille: { texte: "11 lots à préparer", ton: "or" }, perf: { occupation: 100 } }),
    ...LOTS_N.map(([n, t, e, s2, loyer, dpe, prix], i) => carte({ id: `nan${n}`, villeNom: "Nanterre", dpt: "92", lotDe: "nan",
      lot: `Lot ${n} — ${t}, ${etg(e)}, ${m2(s2)} m² · loué ${loyer.toLocaleString("fr-FR")} €/mois`,
      contact: "INDIVISION", ...N, statutNum: 4, prix: eur(prix), photoUrl: i < PHOTOS_LOTS.length ? ph(PHOTOS_LOTS[i]) : undefined,
      pastille: { texte: `DPE ${dpe}`, ton: dpe === "F" ? "rouge" : undefined }, perf: { occupation: 100, rentaPot: Math.round(loyer * 12 / prix * 1000) / 10, prixM2: prix / s2 },
      manque: i < PHOTOS_LOTS.length ? ["Dossier"] : ["Photos", "Dossier"] })),
    carte({ id: "nan10", villeNom: "Nanterre", dpt: "92", lotDe: "nan", lot: "Lot 101 — Commerce, RDC et sous-sol, 186,2 m² · loué", contact: "INDIVISION", ...N, statutNum: 4, prix: eur(310045), perf: { occupation: 100, rentaPot: 8.8 }, manque: ["Photos", "Dossier"] }),
    carte({ id: "nan11", villeNom: "Nanterre", dpt: "92", lotDe: "nan", lot: "Lot 102 — Commerce, RDC, 35,7 m² · loué", contact: "INDIVISION", ...N, statutNum: 4, prix: eur(135835), perf: { occupation: 100, rentaPot: 7.8 }, manque: ["Photos", "Dossier"] }),
  ];

  const blocs: KBloc[] = [
    {
      key: "prospection", titre: "PROSPECTION", icon: "in", nred: 2, nsq: 9, openDefault: true,
      cols: [
        { key: "demarcher", titre: "Immeubles à démarcher", icon: "building", count: 4, cards: [
          carte({ id: "d1", villeNom: "Colombes", dpt: "92", contact: "SCI DES ACACIAS", ...A, statutNum: 2, date: "12/12/26", note: "Courrier envoyé, rappel prévu le 21/12", loyerAn: "118 k€", surface: "642 m²", perf: { occupation: 82 }, pastille: { texte: "11 lots", ton: "or" }, action: { label: "Démarcher" } }),
          carte({ id: "d2", villeNom: "Vincennes", dpt: "94", contact: "SCI VILLA DAUMESNIL", ...B, statutNum: 2, date: "09/12/26", note: "Gérant joint, rappeler après les fêtes", loyerAn: "74 k€", surface: "410 m²", perf: { occupation: 100 }, pastille: { texte: "8 lots", ton: "or" }, action: { label: "Démarcher" } }),
          carte({ id: "d3", villeNom: "Bagnolet", dpt: "93", contact: "SARL FONCIÈRE GAMBETTA", ...A, statutNum: 2, date: "15/12/26", note: "Repéré : détenu depuis 1987, mono-propriété", loyerAn: "61 k€", surface: "380 m²", perf: { occupation: 67 }, pastille: { texte: "6 lots", ton: "or" }, action: { label: "Démarcher" } }),
        ] },
        { key: "estim-decoupe", titre: "Estimations de découpe", icon: "spread", count: 3, cards: [
          carte({ id: "e1", villeNom: "Maisons-Alfort", dpt: "94", contact: "M. BERTRAND", ...B, statutNum: 2, loyerAn: "104 k€", surface: "455 m²", date: "16/12/26", note: "Estimation envoyée : bloc 1,9 M€, découpe 2,6 M€", prix: "2 600 000 €", fee: "découpe", action: { label: "Mandat" } }),
          carte({ id: "e2", villeNom: "Montreuil", dpt: "93", contact: "INDIVISION LAURENT", ...A, statutNum: 2, loyerAn: "141 k€", surface: "690 m²", date: "10/12/26", note: "Visite faite, état locatif reçu", prix: "3 150 000 €", fee: "découpe", action: { label: "Mandat" } }),
        ] },
        { key: "mandat", titre: "Mandats à signer", icon: "pdf", count: 2, cards: [
          carte({ id: "m1", villeNom: "Courbevoie", dpt: "92", contact: "INDIVISION LEMOINE", ...A, statutNum: 4, statusMandat: "Mandat à signer", date: "17/12/26", note: "3 indivisaires sur 4 ont signé", prix: "4 180 000 €", fee: "11 lots", action: { label: "Mandat signé" } }),
        ] },
      ],
    },
    {
      key: "montage", titre: "MONTAGE", icon: "megaphone", nred: 1, nsq: 5, openDefault: true,
      cols: [
        { key: "prestataires", titre: "Recherche des prestataires", icon: "form", count: 2, cards: [
          carte({ id: "v2", villeNom: "Courbevoie", dpt: "92", contact: "INDIVISION LEMOINE", ...A, statutNum: 4, date: "17/12/26", note: "Géomètre : 3 devis reçus · diagnostiqueur : 2 demandés", prix: "3 480 000 €", fee: "10 lots" }),
          carte({ id: "v1", villeNom: "Ivry-sur-Seine", dpt: "94", contact: "SCI DU PORT", ...B, statutNum: 4, date: "11/12/26", note: "Notaire pour l'EDD : 2 devis à comparer", prix: "2 240 000 €", fee: "7 lots" }),
        ] },
        { key: "prestations", titre: "Prestations en cours", icon: "tool", count: 1, cards: [
          carte({ id: "p1", villeNom: "Clichy", dpt: "92", contact: "M. ROUSSEAU", ...B, statutNum: 4, date: "11/12/26", note: "Géomètre passé le 09/12 · EDD chez le notaire · 2 DPE à refaire", prix: "1 960 000 €", fee: "5 lots" }),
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
        { key: "preparer", titre: "Lots à préparer", icon: "pdf", count: 12, cards: [
          ...NANTERRE,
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

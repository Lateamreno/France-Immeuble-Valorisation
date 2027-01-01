import { test } from "node:test";
import assert from "node:assert/strict";
import {
  annuaire, comparatif, comparerPoste, conclusionProposee, delaiReponse, lireDevisOperation, liensRecherche, prevuDesFrais, resumeDevis,
  type Consultation,
} from "./devis-operation.ts";

let n = 0;
const c = (x: Partial<Consultation>): Consultation => ({ id: `c${++n}`, poste: "geometre", societe: "X", statut: "recu", ...x });

/* Les devis de Nanterre, tels que le comparatif de MAV les donne. */
const NANTERRE: Consultation[] = [
  c({ societe: "Cabinet Géoprécis", montantTtc: 2694.6, statut: "a_valider", demandeLe: "2026-07-01", recuLe: "2026-07-02" }),
  c({ societe: "Cabinet Tassou Cavel", montantTtc: 6424.8, marque: "OGE", demandeLe: "2026-07-01", recuLe: "2026-07-01" }),
  c({ societe: "Gexpertise Conseil", montantTtc: 8172 }),
  c({ poste: "notaire", societe: "Étude Me Mariotte", montantTtc: 3000, statut: "retenu" }),
  c({ poste: "notaire", societe: "SCP Lepany & Associés", montantTtc: 3200, statut: "retenu" }),
  c({ poste: "notaire", societe: "Étude Me Chantelard", montantTtc: 7000 }),
  c({ poste: "diagnostiqueur", societe: "Actif Diagnostic IDF", volet: "Copropriété", montantTtc: 3640.01, statut: "retenu" }),
  c({ poste: "diagnostiqueur", societe: "Actif Diagnostic IDF", volet: "Appartements", montantTtc: 3443.09, statut: "retenu" }),
  c({ poste: "diagnostiqueur", societe: "IDF Experts", volet: "Copropriété", montantTtc: 4530 }),
  c({ poste: "diagnostiqueur", societe: "IDF Experts", volet: "Appartements", montantTtc: 4938 }),
  c({ poste: "diagnostiqueur", societe: "Gexpertise Bâtiment & VRD", volet: "Copropriété", montantTtc: 4686 }),
  c({ poste: "syndic", societe: "Syndic sans réponse", statut: "demande", demandeLe: "2026-07-01" }),
];

const PREVU = prevuDesFrais([
  { cle: "geometre", montant: 6000 }, { cle: "notaire", montant: 3500 }, { cle: "dtg", montant: 2100 },
  { cle: "dpeImmeuble", montant: 1750 }, { cle: "diagnosticLot", montant: 4125 }, { cle: "huissierActe", montant: 1650 },
  { cle: "syndic", montant: 0 }, { cle: "evictions", montant: 0 },
]);

test("le budget prévu de l'estimation, poste par poste", () => {
  assert.deepEqual(PREVU, { geometre: 6000, notaire: 3500, diagnostiqueur: 7975, commissaire: 1650 });
});

test("le comparatif de Nanterre : moins cher, médian et plus cher, volet par volet", () => {
  assert.deepEqual(comparerPoste(NANTERRE, "geometre", 6000), { poste: "geometre", prevu: 6000, min: 2694.6, mediane: 6424.8, max: 8172, n: 3 });
  assert.deepEqual(comparerPoste(NANTERRE, "notaire", 3500), { poste: "notaire", prevu: 3500, min: 3000, mediane: 3200, max: 7000, n: 3 });
  assert.deepEqual(comparerPoste(NANTERRE, "diagnostiqueur", 7975), { poste: "diagnostiqueur", prevu: 7975, min: 7083.1, mediane: 7973.09, max: 9624, n: 5 });
  const cp = comparatif({ consultations: NANTERRE, conclusions: {} }, PREVU);
  assert.deepEqual(cp.total, { prevu: 17475, min: 12777.7, mediane: 17597.89, max: 24796 });
  assert.deepEqual(cp.groupes.map((g) => g.poste), ["geometre", "notaire", "diagnostiqueur"]);
});

test("une société regroupée, la moins chère d'abord, ses volets dans l'ordre saisi", () => {
  const g = comparatif({ consultations: NANTERRE, conclusions: {} }, PREVU).groupes.find((x) => x.poste === "diagnostiqueur")!;
  assert.deepEqual(g.lignes.map((l) => `${l.societe} ${l.volet}`), [
    "Gexpertise Bâtiment & VRD Copropriété",
    "Actif Diagnostic IDF Copropriété", "Actif Diagnostic IDF Appartements",
    "IDF Experts Copropriété", "IDF Experts Appartements",
  ]);
});

test("le délai de réponse en jours", () => {
  assert.equal(delaiReponse({ demandeLe: "2026-07-01", recuLe: "2026-07-04" }), 3);
  assert.equal(delaiReponse({ demandeLe: "2026-07-01" }), undefined);
  assert.equal(delaiReponse({ demandeLe: "2026-07-05", recuLe: "2026-07-01" }), undefined);
  const g = comparatif({ consultations: NANTERRE, conclusions: {} }, PREVU).groupes[0];
  assert.equal(g.lignes[0].delai, 1);
});

test("la conclusion proposée : retenus, à valider, sinon le mieux-disant", () => {
  assert.deepEqual(conclusionProposee(NANTERRE, "notaire", 3500), {
    titre: "Étude Me Mariotte ou SCP Lepany & Associés",
    texte: "Retenus : 3 000 € TTC pour le moins cher, 500 € sous le budget prévu.",
  });
  assert.deepEqual(conclusionProposee(NANTERRE, "diagnostiqueur", 7975), {
    titre: "Actif Diagnostic IDF", texte: "Retenu : 7 083,10 € TTC, 891,90 € sous le budget prévu.",
  });
  assert.equal(conclusionProposee(NANTERRE, "geometre", 6000).texte, "À valider avant de confirmer : 2 694,60 € TTC, 3 305,40 € sous le budget prévu.");
  const sans = NANTERRE.filter((x) => x.poste === "geometre").map((x) => ({ ...x, statut: "recu" as const }));
  assert.equal(conclusionProposee(sans, "geometre").texte, "Le mieux-disant sur 3 offres : 2 694,60 € TTC.");
  assert.equal(conclusionProposee([c({ poste: "commissaire", societe: "Seul", montantTtc: 720 })], "commissaire", 600).texte, "Un seul devis : 720 € TTC, 120 € au-dessus du budget prévu.");
  const saisie = comparatif({ consultations: NANTERRE, conclusions: { geometre: { titre: "Cabinet Géoprécis", texte: "À confirmer avec le notaire." } } }, PREVU);
  assert.equal(saisie.conclusions[0].texte, "À confirmer avec le notaire.");
});

test("la lecture de la fiche écarte ce qui ne tient pas", () => {
  const d = lireDevisOperation({
    consultations: [
      { id: "a", poste: "geometre", societe: "A", montantTtc: "2 694,60", note: 7, demandeLe: "01/07/2026" },
      { id: "b", poste: "plombier", societe: "B" },
      { poste: "notaire", societe: "sans id" },
    ],
    conclusions: { geometre: { titre: "A" }, inconnu: { titre: "x" } },
  });
  assert.equal(d.consultations.length, 1);
  assert.equal(d.consultations[0].montantTtc, 2694.6);
  assert.equal(d.consultations[0].note, undefined);
  assert.equal(d.consultations[0].demandeLe, undefined);
  assert.equal(d.consultations[0].statut, "recu");
  assert.deepEqual(d.conclusions, { geometre: { titre: "A", texte: undefined } });
});

test("le résumé pour les pièces du dossier", () => {
  assert.equal(resumeDevis({ consultations: [], conclusions: {} }).texte, "Aucun intervenant consulté");
  const r = resumeDevis({ consultations: NANTERRE, conclusions: {} });
  assert.equal(r.recus, 11);
  assert.equal(r.texte, "12 demandes · 11 devis reçus · 2 postes attribués");
});

test("l'annuaire des intervenants déjà consultés", () => {
  const a = annuaire([
    { ville: "Nanterre", consultations: NANTERRE },
    { ville: "Montreuil", consultations: [c({ poste: "notaire", societe: "Étude Me Mariotte", montantTtc: 2800, recuLe: "2026-10-02", statut: "retenu" })] },
  ]);
  const m = a.find((x) => x.societe === "Étude Me Mariotte")!;
  assert.deepEqual(m.devis.map((d) => `${d.ville} ${d.montantTtc}`), ["Montreuil 2800", "Nanterre 3000"]);
  assert.equal(a.filter((x) => x.societe === "Actif Diagnostic IDF").length, 1);
});

test("les recherches gratuites près de l'immeuble", () => {
  const l = liensRecherche("geometre", "Nanterre", "92000");
  assert.equal(l[0].url, "https://www.google.com/maps/search/g%C3%A9om%C3%A8tre-expert%20Nanterre%2092000");
});

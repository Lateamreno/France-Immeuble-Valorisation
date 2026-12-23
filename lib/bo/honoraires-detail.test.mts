import { test } from "node:test";
import assert from "node:assert/strict";
import { barreDetail, etatMontage, montageDeLaFiche, partMontage, partVente } from "./honoraires-detail.ts";

const ligne = (id: string, occupe: boolean, extra: Record<string, unknown> = {}) =>
  ({ id, numero: id, designation: "T2", destination: "Logement", surface: 40, occupe, loyerAnnuel: 0, annexes: [], annexesIds: [], prixHai: 250000, source: "saisi", ...extra });
const gardee = { le: "2026-12-20", lignes: [ligne("1", true), ligne("2", true), ligne("3", false), ligne("c", false, { annexeSeule: true })], bloc: { hai: 600000, nv: 570000 } };

test("le montage de l'estimation de découpe, en HT", () => {
  // 2 occupés × 2 000 + 1 libre × 1 500 = 5 500 € TTC ; acompte 5 000 € TTC.
  const m = montageDeLaFiche(gardee)!;
  assert.equal(m.total, Math.round(5500 / 1.2));
  assert.equal(m.acompte, Math.round(5000 / 1.2));
  assert.equal(m.solde, m.total - m.acompte);
  assert.equal(montageDeLaFiche(null), null);
});

test("acquis, à venir, espéré", () => {
  const m = { total: 10000, acompte: 4000, solde: 6000 };
  assert.deepEqual(etatMontage(m, "mandat", false), { acquis: 0, aVenir: 0, espere: 10000 });
  assert.deepEqual(etatMontage(m, "prestations", false), { acquis: 4000, aVenir: 6000, espere: 0 });
  assert.deepEqual(etatMontage(m, "commercialisation", true), { acquis: 10000, aVenir: 0, espere: 0 });
  assert.deepEqual(etatMontage(null, "prestations", false), { acquis: 0, aVenir: 0, espere: 0 });
});

test("20 % du montage à l'agent qui a rentré le mandat", () => {
  const co = { tous: false, id: "romain", agentCo: true };
  const direction = { tous: false, id: "mav", agentCo: false };
  assert.equal(partMontage(10000, { tous: true, agentCo: false }, "romain", true), 10000);
  assert.equal(partMontage(10000, co, "romain", true), 2000);
  assert.equal(partMontage(10000, co, "autre", true), 0);
  assert.equal(partMontage(10000, direction, "romain", true), 8000);
  // Une opération de la direction : tout à l'agence.
  assert.equal(partMontage(10000, direction, "mav", false), 10000);
});

test("la vente d'un lot suit la répartition du BO Bloc", () => {
  const h = { total: 12000, agence: 7000, parts: { romain: 5000 } };
  assert.equal(partVente(h, { tous: true, agentCo: false }), 12000);
  assert.equal(partVente(h, { tous: false, id: "romain", agentCo: true }), 5000);
  assert.equal(partVente(h, { tous: false, id: "mav", agentCo: false }), 7000);
  assert.equal(partVente(undefined, { tous: true, agentCo: false }), 0);
});

test("la barre réunit ventes et montage", () => {
  const b = barreDetail({ venteRealise: 20000, venteAVenir: 30000, montageAcquis: 4000, montageAVenir: 6000 });
  assert.equal(b.left, "24 k€ HT");
  assert.equal(b.right, "36 k€ HT");
  assert.equal(Math.round(b.pctGreen), 40);
  assert.equal(b.detail, "dont montage : 4 k€ HT acquis, 6 k€ HT à venir");
  assert.equal(barreDetail({ venteRealise: 0, venteAVenir: 0, montageAcquis: 0, montageAVenir: 0 }).detail, undefined);
});

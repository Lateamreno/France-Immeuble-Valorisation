import { test } from "node:test";
import assert from "node:assert/strict";
import { departementDuCp, emolumentsHT, fraisActe, tauxDepartemental, tauxDroits } from "./frais-acte.ts";

test("le département et son taux (tableau DGFiP au 1er juin 2026)", () => {
  assert.equal(departementDuCp("75018"), "75");
  assert.equal(departementDuCp("20000"), "2A");
  assert.equal(departementDuCp("20200"), "2B");
  assert.equal(departementDuCp("97100"), "971");
  assert.equal(departementDuCp("n.c."), undefined);
  assert.equal(tauxDepartemental("75"), 5);
  assert.equal(tauxDepartemental("06"), 4.5);
  assert.equal(tauxDepartemental("36"), 3.8);
  assert.equal(tauxDepartemental(undefined), 5);
  assert.equal(tauxDroits(5), 6.3185);
  assert.equal(tauxDroits(4.5), 5.80665);
  assert.equal(tauxDroits(3.8), 5.09006);
});

test("les émoluments du notaire par tranches", () => {
  // 6 500 × 3,87 % + 10 500 × 1,596 % + 43 000 × 1,064 % + 240 000 × 0,799 %
  assert.equal(emolumentsHT(300000), 251.55 + 167.58 + 457.52 + 1917.6);
  assert.equal(emolumentsHT(5000), 193.5);
  assert.equal(emolumentsHT(0), 0);
});

test("les frais d'un appartement à 304 762 € net vendeur dans le Val-de-Marne", () => {
  const f = fraisActe(304762, "94200");
  assert.equal(f.departement, "94");
  assert.equal(f.droits, Math.round(304762 * 0.063185));
  assert.equal(f.emoluments, Math.round(emolumentsHT(304762) * 1.2));
  assert.equal(f.csi, 305);
  assert.equal(f.formalites, 1200);
  assert.equal(f.total, f.droits + f.emoluments + f.csi + f.formalites);
  assert.equal(f.taux, 7.9);
  // Moins cher là où le département est resté à 4,5 %.
  assert.ok(fraisActe(304762, "06000").total < f.total);
  assert.equal(fraisActe(0, "75001").total, 0);
});

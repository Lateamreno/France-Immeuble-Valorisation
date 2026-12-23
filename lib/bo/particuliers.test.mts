import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aEffacer, aVerifier, chambresDuType, convientAuParticulier, dernierEchange, detailDesLots, etageDe,
  gardeJusquAu, patchEffacement, pucesParticulier,
} from "./particuliers.ts";
import { correspond, type CriteresBien } from "./matching.ts";

const t3 = [
  { Destination: "Logement", Type_lot: "T3 + ext", etage: "2", surface_carrez: 61.5, Type_bail: "" },
  { Destination: "Cave", Type_lot: "Cave", surface_sol: 4 },
];

test("le type de lot dit les chambres, l'étage se lit malgré les saisies libres", () => {
  assert.equal(chambresDuType("T3"), 2);
  assert.equal(chambresDuType("Duplex T4"), 3);
  assert.equal(chambresDuType("Studio + ext"), 0);
  assert.equal(chambresDuType("T1"), 0);
  assert.equal(chambresDuType("Maison"), undefined);
  assert.equal(etageDe("RDC"), 0);
  assert.equal(etageDe("1er"), 1);
  assert.equal(etageDe("-1"), -1);
  assert.equal(etageDe("104"), undefined);
  assert.equal(etageDe(null), undefined);
});

test("ce que les lots disent d'une fiche de détail", () => {
  const d = detailDesLots(t3);
  assert.deepEqual(d, { type: "appartement", chambres: 2, etage: 2, loue: false, cave: true, parking: false, exterieur: true, surface: 61.5 });
  assert.equal(detailDesLots([{ Destination: "Logement", Type_lot: "Maison" }]).type, "maison");
  assert.equal(detailDesLots([{ Destination: "Commerce", Type_lot: "Restaurant", loyer: 2000 }]).type, "local");
  assert.equal(detailDesLots([{ Destination: "Commerce", Type_lot: "Restaurant", loyer: 2000 }]).loue, true);
});

test("une recherche de particulier : type, budget, chambres, étage, annexes, occupation", () => {
  const bien = { prix: 320000, detail: detailDesLots(t3) };
  const r = { particulier: true, types_bien: ["appartement"], prix_max: 340000, chambres_min: 2, pas_rdc: true, annexes: ["Cave"] };
  assert.equal(convientAuParticulier(r, bien), true);
  assert.equal(convientAuParticulier({ ...r, prix_max: 300000 }, bien), false);
  assert.equal(convientAuParticulier({ ...r, chambres_min: 3 }, bien), false);
  assert.equal(convientAuParticulier({ ...r, types_bien: ["maison"] }, bien), false);
  assert.equal(convientAuParticulier({ ...r, annexes: ["Parking"] }, bien), false);
  const rdc = { prix: 300000, detail: { ...detailDesLots(t3), etage: 0 } };
  assert.equal(convientAuParticulier(r, rdc), false);
  /* Loué : seulement pour louer, ou si la case l'accepte. */
  const loue = { prix: 300000, detail: { ...detailDesLots(t3), loue: true } };
  assert.equal(convientAuParticulier(r, loue), false);
  assert.equal(convientAuParticulier({ ...r, projet: "louer" }, loue), true);
  assert.equal(convientAuParticulier({ ...r, accepte_loue: true }, loue), true);
  /* Ce que la fiche ne dit pas n'écarte rien. */
  assert.equal(convientAuParticulier(r, { prix: 300000 }), true);
  assert.equal(convientAuParticulier({ ...r, sans_travaux: true }, { prix: 300000, travaux: 15000 }), false);
});

test("ce qui reste à vérifier à la main, et les puces de la carte", () => {
  const r = { exterieurs: ["Balcon"], ascenseur: true, chambres_min: 1 };
  assert.deepEqual(aVerifier(r, detailDesLots(t3)), ["ascenseur"]);
  assert.deepEqual(aVerifier(r, undefined), ["balcon", "ascenseur", "chambres"]);
  assert.deepEqual(pucesParticulier({ pas_rdc: true, exterieurs: ["Balcon"], annexes: ["Cave"], financement: "accord" }),
    ["Pas de RDC", "Balcon", "Cave", "Accord bancaire"]);
});

test("le matching : un particulier ne reçoit que des fiches de détail, un acheteur d'immeubles pas sans ok_lots", () => {
  const immeuble: CriteresBien = { immeubleId: "i", prix: 2_000_000, ville: "Ivry-sur-Seine", departement: "94" };
  const lot: CriteresBien = { immeubleId: "l", prix: 320000, ville: "Ivry-sur-Seine", departement: "94", lot: true,
    repartition: { revenus: {}, surfaces: {}, detail: detailDesLots(t3) } };
  const part = { particulier: true, villes: ["Ivry-sur-Seine (94)"], prix_max: 340000 };
  assert.equal(correspond(part, immeuble), false);
  assert.equal(correspond(part, lot), true);
  assert.equal(correspond({ ...part, villes: ["Vitry-sur-Seine (94)"] }, lot), false);
  /* La règle des acheteurs d'immeubles ne change pas. */
  assert.equal(correspond({ prix_max: 3_000_000 }, lot), false);
  assert.equal(correspond({ prix_max: 3_000_000, ok_lots: true }, lot), true);
  assert.equal(correspond({ prix_max: 3_000_000 }, immeuble), true);
});

test("gardé trois ans après le dernier échange, puis effacé sans trace d'identité", () => {
  const d = dernierEchange(["2026-03-01T10:00:00Z", undefined, "2026-12-20T09:00:00Z", "n'importe quoi"]);
  assert.equal(d, "2026-12-20T09:00:00.000Z");
  assert.equal(gardeJusquAu(d), "2029-12-20T09:00:00.000Z");
  assert.equal(aEffacer(d, new Date("2029-12-19T00:00:00Z")), false);
  assert.equal(aEffacer(d, new Date("2029-12-21T00:00:00Z")), true);
  assert.equal(aEffacer(undefined, new Date("2040-01-01")), false);
  const p = patchEffacement(new Date("2029-12-21T00:00:00Z"));
  assert.equal(p.email, null);
  assert.equal(p.portable, null);
  assert.equal(p.nom, "Particulier effacé");
  assert.equal(p.archived, true);
  assert.equal(p.notif_email, false);
});

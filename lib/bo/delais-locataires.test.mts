import { test } from "node:test";
import assert from "node:assert/strict";
import { alertesOffres, pastilleOffres } from "./delais-locataires.ts";

const lots = [
  { id: "a", numero: "1", destination: "Logement" },
  { id: "b", numero: "2", destination: "Logement" },
  { id: "c", numero: "3", destination: "Commerce" },
  { id: "d", numero: "4", destination: "Logement" },
  { id: "e", numero: "5", destination: "Logement" },
  { id: "f", numero: "6", destination: "Bureau" },
];

test("les délais qui courent, les plus pressés d'abord", () => {
  const suivis = {
    a: { envoyeeLe: "2026-12-01", recueLe: "2026-12-03" },          // logement : 2 mois → 03/02/2027
    b: { envoyeeLe: "2026-12-01", nonRetire: true },                // pli non retiré
    c: { envoyeeLe: "2026-11-20", recueLe: "2026-11-25" },          // commerce : 1 mois → 25/12/2026
    d: { envoyeeLe: "2026-12-20" },                                  // réception à noter
    e: { envoyeeLe: "2026-10-01", recueLe: "2026-10-02", reponse: "refusee" }, // rien
    f: { envoyeeLe: "2026-12-01", recueLe: "2026-12-02" },          // bureaux : sans droit
  };
  const a = alertesOffres(suivis, lots, "2026-12-23");
  assert.deepEqual(a.map((x) => x.numero), ["3", "2", "1", "4"]);
  assert.equal(a[0].texte, "Réponse du locataire avant le 25/12/2026");
  assert.equal(a[0].jours, 2);
  assert.equal(a[0].ton, "rouge");
  assert.equal(a[2].texte, "Réponse du locataire avant le 03/02/2027");
  assert.equal(a[2].ton, "or");
  assert.deepEqual(pastilleOffres(a), { texte: "Lot 3 : locataire J-2 · +3", ton: "rouge" });
});

test("acceptée : la vente à signer avant la date", () => {
  const a = alertesOffres({ a: { envoyeeLe: "2026-12-01", recueLe: "2026-12-02", reponse: "acceptee_pret", reponseLe: "2026-12-10" } }, lots, "2026-12-23");
  assert.equal(a[0].texte, "Vente au locataire à signer avant le 10/04/2027");
  assert.equal(pastilleOffres([]), undefined);
  assert.deepEqual(alertesOffres(undefined, lots, "2026-12-23"), []);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agentDeLaCarte, etapeDeLaFiche, etapeDeLOperation, etapePrecedente, etapeSuivante,
  libelleBouton, prospectionDe, statutOperation,
} from "./detail-etapes.ts";

test("l'étape suit la chaîne, du « à prospecter » à la commercialisation", () => {
  assert.equal(etapeSuivante("a_prospecter"), "estimation");
  assert.equal(etapeSuivante("locataires"), "commercialisation");
  assert.equal(etapeSuivante("commercialisation"), null);
  assert.equal(etapePrecedente("estimation"), "a_prospecter");
  assert.equal(etapePrecedente("a_prospecter"), null);
  assert.equal(libelleBouton("commercialisation"), null);
  assert.equal(libelleBouton("a_prospecter"), "Estimation de découpe");
});

test("une opération sans étape la déduit de son statut et de sa phase", () => {
  assert.equal(etapeDeLOperation({ statut: "Prospection", phase: 2 }), "estimation");
  assert.equal(etapeDeLOperation({ statut: "Mandat" }), "mandat");
  assert.equal(etapeDeLOperation({ statut: "Montage", phase: 1 }), "prestataires");
  assert.equal(etapeDeLOperation({ statut: "Montage", phase: 3 }), "prestations");
  assert.equal(etapeDeLOperation({ statut: "Montage", phase: 5 }), "locataires");
  assert.equal(etapeDeLOperation({ statut: "Commercialisation" }), "commercialisation");
  assert.equal(etapeDeLOperation({ statut: "Clôturée", etape: "mandat" }), null);
  assert.equal(etapeDeLOperation({ statut: "Prospection", etape: "prestations" }), "prestations");
});

test("le statut de l'opération suit l'étape", () => {
  assert.equal(statutOperation("estimation"), "Prospection");
  assert.equal(statutOperation("prestations"), "Montage");
  assert.equal(statutOperation("commercialisation"), "Commercialisation");
});

test("la fiche : l'opération d'abord, la prospection à défaut", () => {
  const im = { prospection_decoupe: { agent: "a1", le: "2026-12-19" }, AGENT: "a2" };
  assert.equal(etapeDeLaFiche(im, null), "a_prospecter");
  assert.equal(etapeDeLaFiche(im, { statut: "Mandat" }), "mandat");
  assert.equal(etapeDeLaFiche({ AGENT: "a2" }, null), null);
  assert.equal(etapeDeLaFiche({ prospection_decoupe: { le: "x" } }, null), null);
  assert.deepEqual(prospectionDe(im), { agent: "a1", le: "2026-12-19", par: undefined });
});

test("l'agent de la carte : opération, puis prospection, puis fiche", () => {
  const im = { prospection_decoupe: { agent: "a1", le: "" }, AGENT: "a2" };
  assert.equal(agentDeLaCarte(im, { agent: "a3" }), "a3");
  assert.equal(agentDeLaCarte(im, {}), "a1");
  assert.equal(agentDeLaCarte({ AGENT: "a2" }, null), "a2");
  assert.equal(agentDeLaCarte({}, null), null);
});

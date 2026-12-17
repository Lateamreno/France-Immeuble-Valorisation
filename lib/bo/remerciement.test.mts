import { test } from "node:test";
import assert from "node:assert/strict";
import { messageRemerciement, objetRemerciement } from "./remerciement.ts";

test("l'objet répond au message reçu, sans doubler le RE (#691)", () => {
  assert.equal(objetRemerciement("Immeuble Montreuil (93)"), "RE : Immeuble Montreuil (93)");
  assert.equal(objetRemerciement("Re: Immeuble Montreuil"), "RE : Immeuble Montreuil");
  assert.equal(objetRemerciement("Re : Relance murs commerciaux"), "RE : Relance murs commerciaux");
  assert.equal(objetRemerciement("RE: Re : TR: Dossier"), "RE : Dossier");
  assert.equal(objetRemerciement(undefined, "Montreuil (93)"), "Votre retour — Montreuil (93)");
});

test("le message : la politesse, le merci, la signature commune", () => {
  const m = messageRemerciement("Bonjour Monsieur DUPONT", { nom: "Marc-Antoine Voci", tel: "0630768381" });
  assert.match(m, /^Bonjour Monsieur DUPONT,\n\nMerci beaucoup pour votre retour, c'est bien noté\.\n\nCordialement\n\nMarc-Antoine VOCI\nFrance Immeuble\n06 30 76 83 81$/);
  assert.match(messageRemerciement(undefined), /^Bonjour,/);
});

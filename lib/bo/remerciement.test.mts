import { test } from "node:test";
import assert from "node:assert/strict";
import { avecDossiers, messageRemerciement, objetRemerciement, sujetConversation } from "./remerciement.ts";

test("l'objet : celui de son e-mail, comme une messagerie (MAV, 18/12)", () => {
  assert.equal(objetRemerciement("Immeuble Montreuil (93)"), "RE: Immeuble Montreuil (93)");
  assert.equal(objetRemerciement("Re: RE : Local commercial à vendre"), "Re: RE : Local commercial à vendre");
  assert.equal(objetRemerciement("RE : Relance murs commerciaux"), "RE : Relance murs commerciaux");
  assert.equal(objetRemerciement("TR: Dossier"), "RE: TR: Dossier");
  assert.equal(objetRemerciement(undefined, "Montreuil (93)"), "Votre retour — Montreuil (93)");
  assert.equal(sujetConversation("Re: RE : TR: Local commercial"), "Local commercial");
});

test("le message : la politesse, le merci, la signature commune", () => {
  const m = messageRemerciement("Bonjour Monsieur DUPONT", { nom: "Marc-Antoine Voci", tel: "0630768381" });
  assert.match(m, /^Bonjour Monsieur DUPONT,\n\nMerci beaucoup pour votre retour, c'est bien noté\.\n\nCordialement\n\nMarc-Antoine VOCI\nFrance Immeuble\n06 30 76 83 81$/);
  assert.match(messageRemerciement(undefined), /^Bonjour,/);
});

test("les autres dossiers sans réponse : un paragraphe, et les cases qui l'ajustent (MAV, 18/12)", () => {
  const a = { immeubleId: "a", resume: "Grigny (91), 725 m², 8,4 %, 1,6 M€ HAI", lien: "https://transfer.it/t/x" };
  const b = { immeubleId: "b", resume: "Sens (89), 479 m², 9 %, 840 k€ HAI" };
  const agent = { nom: "Marc-Antoine Voci", tel: "0630768381" };
  const m = messageRemerciement("Bonjour Monsieur DUPONT", agent, [a, b]);
  assert.match(m, /c'est bien noté\.\n\nJe profite de ce message pour vous demander votre avis sur les autres dossiers que je vous ai adressés :\n  • Grigny \(91\), 725 m², 8,4 %, 1,6 M€ HAI\. Dossier, photos et plans : https:\/\/transfer\.it\/t\/x\n  • Sens \(89\), 479 m², 9 %, 840 k€ HAI\.\n\nCordialement/);
  // Décocher Sens : sa ligne part, l'intro passe au singulier.
  const un = avecDossiers(m, [a]);
  assert.match(un, /sur l'autre dossier que je vous ai adressé :\n  • Grigny/);
  assert.doesNotMatch(un, /Sens/);
  // Tout décocher : le paragraphe disparaît, le texte revient au message simple.
  assert.equal(avecDossiers(m, []), messageRemerciement("Bonjour Monsieur DUPONT", agent));
  // Un texte retouché garde sa retouche ; recocher remet le paragraphe avant la signature.
  const retouche = avecDossiers(m, []).replace("c'est bien noté.", "c'est bien noté, je vous rappelle demain.");
  const re = avecDossiers(retouche, [b]);
  assert.match(re, /je vous rappelle demain\.\n\nJe profite de ce message pour vous demander votre avis sur l'autre dossier que je vous ai adressé :\n  • Sens \(89\), 479 m², 9 %, 840 k€ HAI\.\n\nCordialement/);
});

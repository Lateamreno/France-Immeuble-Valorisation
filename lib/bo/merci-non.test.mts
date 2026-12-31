import { test } from "node:test";
import assert from "node:assert/strict";
import { avecPhraseRecherche, choisirVersion, estNon, lesLieux, messageNon, objetNon } from "./merci-non.ts";

test("ce qui dit « pas intéressé »", () => {
  assert.equal(estNon("rcs_non", null), true);
  for (const t of ["2", "Non", "Non merci", "Pas intéressé", "Pas pour moi", "Bonjour\n\nMerci mais pas pour moi \n\nÀ bientôt \n\nBien à vous,", "Ça ne m'intéresse pas", "Non je cherche plutôt sur Paris"]) {
    assert.equal(estNon("sms", t), true, t);
  }
  for (const t of ["1", "Oui", "Intéressé", "Quel part dans la copro ? (En terme de tantièmes )", "Pouvez vous m'envoyer les éléments du dossier SVP", "Merci", "Bonjour je l'ai reçu"]) {
    assert.equal(estNon("sms", t), false, t);
  }
  assert.equal(estNon("rcs_interesse", "Pas intéressé"), false);
  assert.equal(estNon("email", "non"), false, "un e-mail se lit à la main");
});

test("une version qu'il n'a pas reçue, sinon la plus ancienne", () => {
  assert.equal(choisirVersion([]), "A");
  assert.equal(choisirVersion(["A"]), "B");
  assert.equal(choisirVersion(["B", "A"]), "D");
  assert.equal(choisirVersion(["D", "B", "A"]), "A");
  assert.equal(choisirVersion(["A", "D", "B"]), "B");
});

test("lieux et objets", () => {
  assert.equal(lesLieux(["Paris 18e (75)"]), "Paris 18e (75)");
  assert.equal(lesLieux(["Paris 18e (75)", "Sarcelles (95)"]), "Paris 18e (75) et Sarcelles (95)");
  assert.equal(objetNon("A", ["Paris 18e (75)"]), "Merci pour votre retour — Paris 18e (75)");
  assert.equal(objetNon("B", ["Paris 18e (75)", "Sarcelles (95)"]), "Votre retour sur Paris 18e (75) et Sarcelles (95)");
  assert.equal(objetNon("D", ["A (1)", "B (2)", "C (3)"]), "Suite à votre réponse — A (1) et 2 autres dossiers");
});

test("la phrase sur la recherche : plus de cinq dossiers, ou aucun, une fois par mois", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  assert.equal(avecPhraseRecherche(6, null, now), true);
  assert.equal(avecPhraseRecherche(5, null, now), false);
  assert.equal(avecPhraseRecherche(0, null, now), true);
  assert.equal(avecPhraseRecherche(8, "2026-12-01T12:00:00Z", now), false);
  assert.equal(avecPhraseRecherche(8, "2026-11-10T12:00:00Z", now), true);
});

test("le message de MAV (version A)", () => {
  const autres = Array.from({ length: 6 }, (_, i) => ({ immeubleId: `i${i}`, resume: `Ville ${i} (9${i}), 300 m², 9 %, 1 M€ HAI`, lien: `https://transfer.it/t/x${i}` }));
  const m = messageNon({ politesse: "Bonjour Monsieur LESTREIT", version: "A", lieux: ["Paris 18e (75)"], sms: true, autres, phraseRecherche: true, agent: { nom: "Marc-Antoine Voci", tel: "+33630768381" } });
  assert.match(m, /^Bonjour Monsieur LESTREIT,\n\nMerci beaucoup pour votre retour par SMS sur le dossier de Paris 18e \(75\)\. Cela nous aide beaucoup pour les retours aux propriétaires/);
  assert.match(m, /J'en profite pour vous demander votre retour sur les autres dossiers que je vous ai adressés\. Un mot sur chacun m'aiderait beaucoup :\n\n {2}• Ville 0/);
  assert.match(m, /N'hésitez pas à me l'indiquer si votre recherche a changé/);
  assert.match(m, /Cordialement\n\nMarc-Antoine VOCI\nFrance Immeuble\n06 30 76 83 81/);
});

test("sans autres dossiers, sans phrase : le merci et une dernière ligne", () => {
  const m = messageNon({ version: "D", lieux: ["Sens (89)"], sms: false, autres: [], phraseRecherche: false });
  assert.equal(m.split("\n")[2], "Merci pour votre retour sur Sens (89). C'est ce qui nous permet de répondre précisément aux propriétaires, et de vous relancer moins souvent.");
  /* MAV, 31/12 : la ligne qui demande la raison, juste après le merci. */
  assert.match(m.split("\n")[4], /^Si vous avez une seconde : qu'est-ce qui vous a arrêté/);
  assert.equal(m.split("\n")[6], "Je ne manquerai pas de vous faire signe pour le prochain dossier qui vous correspond.");
  assert.ok(!/autres dossiers|évolué/.test(m));
  assert.match(messageNon({ version: "A", lieux: ["Sens (89)"], sms: true, autres: [], phraseRecherche: true }), /recherche a changé/);
  assert.ok(!/Je reviens vers vous/.test(messageNon({ version: "A", lieux: ["Sens (89)"], sms: true, autres: [], phraseRecherche: true })), "pas les deux");
  assert.ok(!/Je reviens vers vous/.test(messageNon({ version: "A", lieux: ["Sens (89)"], sms: true, autres: [{ immeubleId: "x", resume: "Grigny (91)" }], phraseRecherche: false })), "pas avec une liste");
});

test("un seul autre dossier : le singulier", () => {
  const m = messageNon({ version: "B", lieux: ["Sens (89)"], sms: true, autres: [{ immeubleId: "x", resume: "Grigny (91)" }], phraseRecherche: false });
  assert.match(m, /sur le dossier suivant \? Quelques mots me rendraient service :/);
});

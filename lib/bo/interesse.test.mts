import { test } from "node:test";
import assert from "node:assert/strict";
import { avecCitation, citation, estInteresse, messageInteresse, objetInteresse } from "./interesse.ts";

test("« intéressé » : le bouton RCS, « 1 », « oui », une phrase courte qui ne le nie pas (MAV, 18/12)", () => {
  assert.equal(estInteresse("rcs_interesse", "Intéressé"), true);
  assert.equal(estInteresse("sms", "1"), true);
  assert.equal(estInteresse("sms", " Oui "), true);
  assert.equal(estInteresse("sms", "Intéressé"), true);
  assert.equal(estInteresse("sms", "Je suis intéressée, appelez-moi"), true);
  assert.equal(estInteresse("sms", "2"), false);
  assert.equal(estInteresse("sms", "Pas intéressé"), false);
  assert.equal(estInteresse("sms", "Je ne suis pas vraiment intéressé"), false);
  assert.equal(estInteresse("sms", "Non merci, pas pour moi"), false);
  assert.equal(estInteresse("sms", "Bonjour, pouvez-vous m'envoyer les éléments ?"), false);
  assert.equal(estInteresse("rcs_non", "Pas intéressé"), false);
  assert.equal(estInteresse("email", "intéressé"), false);
});

test("l'e-mail : la réponse vue, le PDF et le lien, la journée, la signature commune", () => {
  const m = messageInteresse("Bonjour Monsieur DUPONT",
    { resume: "Grigny (91), 725 m², 8,4 %, 1,6 M€ HAI", lien: "https://transfer.it/t/x", pdf: true },
    { nom: "Marc-Antoine Voci", tel: "0630768381" });
  assert.match(m, /^Bonjour Monsieur DUPONT,\n\nJe viens de voir que vous avez répondu être intéressé par SMS pour ce dossier : Grigny \(91\), 725 m², 8,4 %, 1,6 M€ HAI\.\n\nVous trouverez le dossier en pièce jointe, et le dossier complet avec les photos et les plans ici : https:\/\/transfer\.it\/t\/x\n\nSeriez-vous disponible dans la journée pour échanger sur ce dossier \?\n\nCordialement\n\nMarc-Antoine VOCI\nFrance Immeuble\n06 30 76 83 81$/);
  assert.match(messageInteresse(undefined, { resume: "Sens (89)", pdf: true }), /pièce jointe\.\n/);
  assert.doesNotMatch(messageInteresse(undefined, { resume: "Sens (89)", pdf: false }), /Vous trouverez/);
  assert.equal(objetInteresse("Immeuble de Sens (89) - 9 % - 840 k€", "Sens (89), 479 m²"), "Immeuble de Sens (89) - 9 % - 840 k€");
  assert.equal(objetInteresse(undefined, "Sens (89), 479 m²"), "Sens (89)");
});

test("répondre comme à son e-mail : son message cité dessous", () => {
  const c = citation({ de: "j@x.fr", deNom: "Jean Dupont", recuLe: "2026-12-18T09:12:00Z", texte: "Bonjour,\n\nPas pour moi.\n" });
  assert.equal(c, "Le 18/12/2026 à 10:12, Jean Dupont <j@x.fr> a écrit :\n> Bonjour,\n>\n> Pas pour moi.");
  assert.equal(avecCitation("Merci.\n", c), `Merci.\n\n${c}`);
  assert.equal(avecCitation("Merci.", ""), "Merci.");
  assert.match(citation({ texte: Array.from({ length: 70 }, (_, i) => `l${i}`).join("\n") }), /> \[…\]$/);
});

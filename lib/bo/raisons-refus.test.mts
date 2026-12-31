import { test } from "node:test";
import assert from "node:assert/strict";
import { classerTexte, decompter, lireRaisons, messagePrix, montantCite, motifSite, raisonDuTexte, resumeRaisons, LIGNE_RAISON_NON } from "./raisons-refus.ts";

test("le texte libre se classe par mots-clés, « recherche » n'est pas « cher »", () => {
  assert.equal(raisonDuTexte("n'est plus en recherche"), "plus");
  assert.equal(raisonDuTexte("Pas assez de renta"), "prix");
  assert.equal(raisonDuTexte("trop cher selon lui"), "prix");
  assert.equal(raisonDuTexte("type de bien hors de sa recherche"), "hors");
  assert.equal(raisonDuTexte("pas sur ce secteur"), "emp");
  assert.equal(raisonDuTexte("occupé à 100 % en nu alors qu'elle ne fait que du meublé"), "loc");
  assert.equal(raisonDuTexte("il veut avec un commerce au rdc"), "loc");
  assert.equal(raisonDuTexte("Pas intéressé (bouton RCS)"), "sans");
  assert.equal(raisonDuTexte("trop de travaux"), "etat");
  assert.equal(raisonDuTexte("trop petit"), "imm");
  assert.equal(raisonDuTexte("je viens d'acheter un camion"), "autre");
});

test("« pas d'habitation » est un critère de l'acquéreur, pas du locatif", () => {
  assert.equal(raisonDuTexte("pas d'habitation"), "hors");
  assert.equal(raisonDuTexte("Ils ne font pas d'habitation."), "hors");
});

test("les fermetures administratives ne se classent pas", () => {
  assert.deepEqual(classerTexte("***** ANNULEE AUTOMATIQUEMENT suite a l'acceptation d'une offre *****"), []);
  assert.deepEqual(classerTexte("Doublon - envoi du dossier mis à jour"), []);
  assert.deepEqual(classerTexte(""), []);
  assert.deepEqual(classerTexte("trop cher"), [{ cle: "prix", texte: "trop cher", auto: true }]);
});

test("le montant d'une réponse : formes courantes, et ce qui n'en est pas un", () => {
  assert.equal(montantCite("Je serais à 850 000 € maximum"), 850000);
  assert.equal(montantCite("850k"), 850000);
  assert.equal(montantCite("autour de 850 k€"), 850000);
  assert.equal(montantCite("0,85 M€"), 850000);
  assert.equal(montantCite("1,2 million"), 1200000);
  assert.equal(montantCite("850.000"), 850000);
  assert.equal(montantCite("rendement 7 % minimum"), undefined);
  assert.equal(montantCite("on en reparle en 2027"), undefined);
  assert.equal(montantCite("appelez-moi au 06 12 34 56 78"), undefined);
  assert.equal(montantCite("trop cher"), undefined);
  assert.equal(montantCite("3 lots"), undefined);
});

test("raisons lues, résumées, décomptées", () => {
  const rs = lireRaisons([{ cle: "prix", texte: "Trop cher" }, { cle: "emp" }, { cle: "prix" }, { cle: "inconnue" }, { cle: "autre", texte: "Déjà vu ailleurs" }]);
  assert.equal(rs.length, 3);
  assert.equal(resumeRaisons(rs), "Prix / rendement : Trop cher · Emplacement · Déjà vu ailleurs");
  const d = decompter([{ raisons: rs }, { raisons: [{ cle: "sans" }] }, { raisons: [] }]);
  assert.equal(d.total, 2);
  assert.equal(d.bien, 1);
  assert.equal(d.parCle.prix, 1);
  assert.equal(d.parCle.sans, 1);
});

test("le motif du site : prix ou rendement, locataire ou bail, taille", () => {
  assert.equal(motifSite([{ cle: "prix", texte: "Trop cher" }]), "prix");
  assert.equal(motifSite([{ cle: "prix", texte: "Rendement insuffisant" }]), "rendement");
  assert.equal(motifSite([{ cle: "loc", texte: "Bail trop court" }]), "bail");
  assert.equal(motifSite([{ cle: "loc", texte: "Locataire fragile" }]), "locataire");
  assert.equal(motifSite([{ cle: "imm", texte: "Trop petit" }]), "taille");
  assert.equal(motifSite([{ cle: "imm", texte: "Copropriété" }]), undefined);
  assert.equal(motifSite([{ cle: "sans" }, { cle: "emp" }]), "emplacement");
  assert.equal(motifSite([{ cle: "plus" }]), undefined);
});

test("l'e-mail « à combien »", () => {
  const m = messagePrix("Bonjour Monsieur DUPONT", "Corbeil-Essonnes", ["Cordialement", "", "Romain VOCI", "France Immeuble"]);
  assert.match(m, /^Bonjour Monsieur DUPONT,\n\nMerci pour votre retour sur l'immeuble de Corbeil-Essonnes\. Vous le trouvez trop cher : à quel prix vous positionneriez-vous \?/);
  assert.match(m, /Romain VOCI\nFrance Immeuble$/);
  assert.match(LIGNE_RAISON_NON, /prix, l'emplacement/);
});

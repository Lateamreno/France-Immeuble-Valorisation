import { test } from "node:test";
import assert from "node:assert/strict";
import { redigerContratMission, nomIndivision, POINTILLES, type EntreeContrat } from "./contrat-mission.ts";
import { FORMULES_DEFAUT, FRAIS_DEFAUT, calculerEstimationDecoupe } from "./estimation-decoupe.ts";
import type { Mandant } from "../mandat.ts";

const m = (prenom: string, nom: string, qualite = "Monsieur", extra: Partial<Mandant> = {}): Mandant =>
  ({ uid: prenom, personne: "physique", prenom, nom, qualite, adresse: "1 rue X, 75001 Paris", dateNaissance: "1956-05-04", ...extra });

const frais = calculerEstimationDecoupe({ lignes: [], bloc: { hai: 0, nv: 0 }, frais: FRAIS_DEFAUT, formules: FORMULES_DEFAUT });

const base = (mandants: Mandant[]): EntreeContrat => ({
  mandants,
  immeuble: { rue: "55, rue Volant", cp: "92000", ville: "Nanterre", surface: 545, logements: 9, commerces: 2, autres: 0, occupes: 10, libres: 1 },
  formules: FORMULES_DEFAUT, frais: frais.frais, totalFrais: frais.totalFrais,
  tauxVente: 5, tauxLocataire: 4,
  prestataire: {
    raisonSociale: "France Immeuble S.A.S. — SAS au capital de 100 000,00 €", siren: "835 369 562 — RCS Paris",
    siege: "66 avenue des Champs-Élysées, 75008 Paris", carte: "CPI 7501 2018 000 026 00 — CCI Paris Île-de-France",
    garantie: "Garantie financière 120 000 € (GALIAN) · RCP MMA Entreprises n° 120 137 405", representant: "Marc-Antoine VOCI, Président",
  },
  mediateur: "Médiation – Vivons mieux ensemble.",
});

const texte = (c: ReturnType<typeof redigerContratMission>) =>
  [c.client, ...c.expose, ...c.articles.flatMap((a) => a.blocs.map((b) => ("p" in b ? b.p : "liste" in b ? b.liste.join(" ") : b.table.lignes.flat().join(" "))))].join(" ");

test("une indivision de trois BOURICHON", () => {
  const ms = [m("Gilles", "Bourichon"), m("Bernadette", "BOURICHON épouse GEISWILLER", "Madame"), m("Marie-Agnès", "Bourichon", "Madame")];
  assert.equal(nomIndivision(ms), "l'indivision BOURICHON");
  const c = redigerContratMission(base(ms));
  assert.match(c.client, /^L'indivision BOURICHON, composée de Monsieur Gilles BOURICHON, né le 04\/05\/1956/);
  assert.match(c.client, /Madame Bernadette BOURICHON ÉPOUSE GEISWILLER, née le/);
  assert.ok(c.articles.some((a) => a.titre === "Indivision et représentation"));
  assert.equal(c.signatairesClient.length, 3);
});

test("honoraires de montage : 10 occupés, 1 libre → 21 500 €, acompte 5 000, solde 16 500", () => {
  const c = redigerContratMission(base([m("Jean", "Dupont")]));
  const t = texte(c);
  assert.match(t, /vingt et un mille cinq cents euros \(21 500 €\)/);
  assert.match(t, /17 916,67 € hors taxes et 3 583,33 € de TVA/);
  assert.match(t, /16 500 €/);
  assert.match(t, /onze \(11\) lots, dont dix \(10\) actuellement occupés et un \(1\) vacant/);
});

test("vente au détail : 5 % du net vendeur, et la vente au locataire comme un service à 4 %", () => {
  const t = texte(redigerContratMission(base([m("Jean", "Dupont")])));
  assert.match(t, /cinq pour cent \(5 %\) TTC du prix net vendeur de chaque lot/);
  assert.match(t, /quatre pour cent \(4 %\) TTC du prix net vendeur du lot, à la charge exclusive du Client/);
  assert.match(t, /ne sont jamais répercutés sur le prix proposé au locataire/);
  assert.doesNotMatch(t, /minorés de vingt pour cent/);
});

test("un propriétaire seul : pas d'article d'indivision ; sans propriétaire, des pointillés", () => {
  const c = redigerContratMission(base([m("Jean", "Dupont")]));
  assert.ok(!c.articles.some((a) => /Indivision|Pluralité/.test(a.titre)));
  assert.equal(c.articles.at(-1)?.n, "17");
  const vide = redigerContratMission(base([]));
  assert.ok(vide.client.startsWith(POINTILLES));
  assert.ok(vide.trous.length > 0);
});

test("une société cliente", () => {
  const c = redigerContratMission(base([{ uid: "s", personne: "morale", societe: { nom: "SCI DU PARC", capital: 1000, siege: "2 rue Y, Paris" }, prenom: "Paul", nom: "Martin", qualite: "Monsieur", fonction: "Gérant" }]));
  assert.match(c.client, /^La société SCI DU PARC, au capital de 1 000 €, dont le siège social est sis 2 rue Y, Paris, représentée par Monsieur Paul MARTIN, en sa qualité de gérant/);
});

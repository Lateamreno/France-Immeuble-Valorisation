import { test } from "node:test";
import assert from "node:assert/strict";
import { decrireImmeuble, demandeDevis, lotsACreer } from "./demandes-devis.ts";

/* Nanterre : 9 logements (3 T3, 6 T2), 2 commerces, 9 caves, 9 parkings. */
const lot = (x: Record<string, unknown>) => ({ Type_bail: "Nue", loyer: 800, ...x });
const LOTS = [
  ...[1, 2, 3].map((i) => lot({ _id: `t3${i}`, Destination: "Logement", Type_lot: "T3", surface_carrez: 58 })),
  ...[1, 2, 3, 4, 5, 6].map((i) => lot({ _id: `t2${i}`, Destination: "Logement", Type_lot: "T2", surface_carrez: 45.33 })),
  lot({ _id: "c1", Destination: "Commerce", Type_lot: "Boutique", surface_carrez: 63, surface_sol: 186 }),
  lot({ _id: "c2", Destination: "Commerce", Type_lot: "Boutique", surface_carrez: 36, surface_sol: 36 }),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ _id: `cave${i}`, Destination: "Cave", Type_bail: "Rattaché à un lot" })),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ _id: `pk${i}`, Destination: "Parking" })),
  { _id: "vieux", Destination: "Logement", archived: true },
];
const IM = { adresse_numero_rue: "55", adresse_rue: "rue Volant", adresse_zipcode: "92000", adresse_ville: "Nanterre", year_constru: 1960, surface_carrez: 544.68, surface_sol: 668.27 };
const D = decrireImmeuble(IM, LOTS, { cadastre: "section CP n° 5", proprietaire: "l'indivision BOURICHON", indivisaires: 3, zonePlu: "UA" });

test("la composition se lit sur l'état locatif", () => {
  assert.equal(D.logements, 9);
  assert.equal(D.typologies, "3 T3 et 6 T2");
  assert.equal(D.commerces, 2);
  assert.equal(D.caves, 9);
  assert.equal(D.parkings, 9);
  assert.equal(lotsACreer(D), 29);
  assert.equal(D.logementsLoues, 9);
  assert.equal(D.annee, 1960);
});

test("le géomètre : le modèle n° 1 de Nanterre", () => {
  const m = demandeDevis("geometre", D);
  assert.equal(m.objet, "Demande de devis — État descriptif de division et plans — Immeuble 55 rue Volant, 92000 Nanterre");
  assert.match(m.corps, /^Madame, Monsieur,\n\nFrance Immeuble coordonne, pour le compte de l'indivision BOURICHON, propriétaire de l'immeuble sis 55 rue Volant, Nanterre \(92000\), cadastré section CP n° 5, sa mise en copropriété/);
  assert.match(m.corps, /- 9 appartements \(3 T3 et 6 T2\), pour environ 446 m² carrez ;\n- 2 locaux commerciaux \(environ 99 m² carrez, 222 m² au sol\) ;\n- 9 caves et 9 emplacements de stationnement ;\nsoit environ 29 lots à créer, pour une surface totale de 545 m² carrez, 668 m² au sol\./);
  assert.match(m.corps, /charges spéciales \(habitation \/ commerces\)/);
  assert.match(m.corps, /\(l'immeuble est occupé\)/);
});

test("le diagnostiqueur : amiante seulement avant 1997", () => {
  const m = demandeDevis("diagnostiqueur", D);
  assert.match(m.corps, /2\. Dossier technique amiante des parties communes \(permis antérieur à juillet 1997\)\./);
  assert.match(m.corps, /VOLET B — Diagnostics de vente, par lot \(9 appartements \+ 2 locaux commerciaux\) :/);
  const recent = demandeDevis("diagnostiqueur", { ...D, annee: 2005 });
  assert.doesNotMatch(recent.corps, /amiante/);
  assert.match(recent.corps, /4\. Le cas échéant, attestation de superficie Carrez/);
});

test("le notaire : la purge des préemptions et les pouvoirs de l'indivision", () => {
  const m = demandeDevis("notaire", D);
  assert.match(m.corps, /^Maître,/);
  assert.match(m.corps, /\(loi du 31 décembre 1975 pour les logements ; article L\.145-46-1 du code de commerce pour les locaux commerciaux\)/);
  assert.match(m.corps, /en indivision par 3 indivisaires/);
  assert.doesNotMatch(demandeDevis("notaire", { ...D, indivisaires: 1 }).corps, /indivisaires/);
});

test("le syndic, le commissaire de justice et la mairie", () => {
  assert.match(demandeDevis("syndic", D).corps, /dont 11 lots principaux, pour 545 m² carrez/);
  assert.match(demandeDevis("syndic", D).corps, /environ 11 à prévoir/);
  const cj = demandeDevis("commissaire", D).corps;
  assert.match(cj, /une vente par lots \(9 logements loués en baux nus et 2 locaux commerciaux\)/);
  assert.match(cj, /3\. Le cas échéant, notification aux locataires commerciaux/);
  const mairie = demandeDevis("mairie", D);
  assert.equal(mairie.objet, "Demande de renseignements d'urbanisme — Division en lots d'un immeuble — 55 rue Volant, 92000 Nanterre (parcelle section CP n° 5)");
  assert.match(mairie.corps, /\(parcelle cadastrée section CP n° 5, zone UA du PLU\), sa mise en copropriété/);
});

test("ce que le BO ne sait pas disparaît", () => {
  const nu = decrireImmeuble({ adresse_ville: "Montreuil", adresse_zipcode: "93100" }, [{ _id: "a", Destination: "Logement" }, { _id: "b", Destination: "Logement" }], { proprietaire: "Monsieur Jean DUPONT" });
  const m = demandeDevis("geometre", nu);
  assert.match(m.corps, /L'immeuble se compose de :\n- 2 appartements ;\nsoit environ 2 lots à créer\./);
  assert.doesNotMatch(m.corps, /cadastré|construit|occupé|charges spéciales/);
  assert.match(demandeDevis("diagnostiqueur", nu).corps, /si le permis de construire est antérieur à juillet 1997/);
});

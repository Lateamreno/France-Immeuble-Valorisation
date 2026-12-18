import { test } from "node:test";
import assert from "node:assert/strict";
import { activitesDuLot, activitesDuLocataire, activitesDuTexte, activiteDuNaf } from "./activites-locataires.ts";
import { correspond, type CriteresBien } from "./matching.ts";

const lot = (Type_lot: string, commentaire = "", Destination = "Commerce") => activitesDuLot({ Destination, Type_lot, commentaire });

test("le type du lot dit le locataire", () => {
  assert.deepEqual(lot("Restaurant"), ["Restaurant"]);
  assert.deepEqual(lot("Pizzeria"), ["Restaurant"]);
  assert.deepEqual(lot("Café"), ["Café / bar"]);
  assert.deepEqual(lot("Crèche"), ["Crèche"]);
  assert.deepEqual(lot("Salon de coiffure"), ["Coiffure / beauté"]);
  assert.deepEqual(lot("Boutique"), []);
});

test("le commentaire aussi, tel que les agents l'écrivent", () => {
  assert.deepEqual(lot("Autre", "micro Crèche cour de 47 m2"), ["Crèche"]);
  assert.deepEqual(lot("Local commercial", "creche 140 m² SDP"), ["Crèche"]);
  assert.deepEqual(lot("Autre", "Restaurant Kebab"), ["Restaurant"]);
  assert.deepEqual(lot("Autre", "Rembourse une partie de TF. Restauration rapide"), ["Restaurant"]);
  assert.deepEqual(lot("Autre", "restaurant bar à chicha"), ["Restaurant", "Café / bar"]);
});

test("une négation ne classe pas", () => {
  assert.deepEqual(lot("Local commercial", "pas de restaurant possible"), []);
  assert.deepEqual(lot("Local commercial", "sans extraction, restauration interdite"), []);
  assert.deepEqual(lot("Local commercial", "ancien restaurant, libre"), []);
});

test("un logement, une cave ou un parking n'a pas de locataire professionnel", () => {
  assert.deepEqual(lot("T2", "au-dessus du restaurant", "Logement"), []);
  assert.deepEqual(lot("Cave", "réserve du restaurant", "Cave"), []);
});

test("le locataire d'un local : activité et code NAF", () => {
  assert.equal(activiteDuNaf("88.91A"), "Crèche");
  assert.equal(activiteDuNaf("56.10A"), "Restaurant");
  assert.equal(activiteDuNaf("56.30Z"), "Café / bar");
  assert.equal(activiteDuNaf("47.11B"), "Alimentation");
  assert.equal(activiteDuNaf("70.10Z"), undefined);
  assert.deepEqual(activitesDuLocataire({ naf: "88.91A", activite: "Accueil de jeunes enfants" }), ["Crèche"]);
  assert.deepEqual(activitesDuTexte(""), []);
});

test("exclure les crèches et les restaurants d'une recherche", () => {
  const e = { destinations: [], villes: [], departements: [], regions: [], locataires: ["Crèche", "Restaurant"] };
  const bien = (activites: string[], loc: string[] = [], principaux = 1): CriteresBien => ({
    immeubleId: "i", departement: "75",
    repartition: { revenus: { Commerce: 20000 }, surfaces: {}, activites, principaux },
    activites: loc,
  });
  assert.equal(correspond({}, bien(["Crèche"]), e), false, "un lot unique loué à une crèche est écarté");
  assert.equal(correspond({}, bien(["Café / bar"]), e), true, "un café ne l'écarte pas");
  assert.equal(correspond({}, bien([]), e), true, "un locataire inconnu n'écarte rien");
  assert.equal(correspond({}, bien([], ["Restaurant"]), e), false, "le locataire d'un local compte aussi");
  assert.equal(correspond({}, bien(["Crèche"]), { ...e, locataires: [] }), true, "sans exclusion, rien ne change");
  /* Revirement de MAV le 18/12 : seulement pour un bien vendu seul. */
  assert.equal(correspond({}, bien(["Crèche"], [], 6), e), true, "un immeuble de six lots dont une crèche n'est pas écarté");
  assert.equal(correspond({}, { ...bien(["Restaurant"], [], 3), enCopro: true }, e), false, "un bien en copropriété vendu seul l'est");
});

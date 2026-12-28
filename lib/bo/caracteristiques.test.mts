import { test } from "node:test";
import assert from "node:assert/strict";
import { aCompleter, champsLeboncoin, champsSeLoger, lignesLogement, orientationSeLoger, piecesEtChambres } from "./caracteristiques.ts";

const maison = { typeLot: "Maison", maison: true, surfaceHabitable: 193.32, caves: 0, parkings: 0 };

test("pièces et chambres : la saisie d'abord, sinon le T de l'état locatif", () => {
  assert.deepEqual(piecesEtChambres({}, { typeLot: "T6 + ext" }), { pieces: 6, chambres: 5 });
  assert.deepEqual(piecesEtChambres({}, { typeLot: "Studio" }), { pieces: 1, chambres: 0 });
  assert.deepEqual(piecesEtChambres({}, { typeLot: "Maison" }), { pieces: undefined, chambres: undefined });
  assert.deepEqual(piecesEtChambres({ pieces: 6, chambres: 4 }, { typeLot: "Maison" }), { pieces: 6, chambres: 4 });
});

test("l'exposition pour SeLoger : une seule valeur, la plus ensoleillée ; deux opposées font un traversant", () => {
  assert.equal(orientationSeLoger(["Nord", "Sud-Ouest"]), "SOUTH_WEST");
  assert.equal(orientationSeLoger(["Est", "Ouest"]), "EAST_WEST");
  assert.equal(orientationSeLoger(["Nord", "Sud"]), "SOUTH_NORTH");
  assert.equal(orientationSeLoger([]), undefined);
});

test("une maison : SeLoger et Leboncoin reçoivent les mêmes faits, rien de vide", () => {
  const i = { pieces: 6, chambres: 4, salles_bain: 1, salles_eau: 1, wc: 2, niveaux: 2, jardin: "Privatif" as const, surface_jardin: 300, surface_terrain: 420,
    garages: 1, cave: true, exposition: ["Sud", "Ouest"], chauffage: "Individuel" as const, energies: ["Gaz" as const], cuisine: "Séparée" as const, cuisine_equipee: true, etat: "Bon état" as const };
  const sl = champsSeLoger(i, maison);
  assert.deepEqual(sl.rooms, { numberOfRooms: 6, numberOfBedRooms: 4, numberOfBathRooms: 2, numberOfToilets: 2 });
  assert.equal(sl.plotSpace, 420);
  assert.equal(sl.floorNumber, undefined, "une maison n'a pas d'étage");
  assert.deepEqual(sl.features?.garden, { private: true });
  assert.equal(sl.features?.propertyOrientation, "SOUTH");
  assert.deepEqual(sl.energyType, { heatMethod: "INDIVIDUAL", energySource: { gas: true } });
  assert.equal(sl.conditions?.buildState, "WELL_KEPT");
  const lb = champsLeboncoin(i, maison);
  assert.deepEqual(lb.rooms, { nb_rooms: 6, nb_bedrooms: 4, nb_bathrooms: 1, nb_shower_room: 1, nb_toilets: 2, nb_cellars: 1, nb_parkings: 1, has_garage: true, has_garden: true });
  assert.deepEqual(lb.surfaces, { living_surface: 193.32, land_plot_surface: 420 });
  assert.deepEqual(lb.details, { nb_floors: 2, has_kitchen: true });
});

test("Leboncoin refuse 0 chambre ou 0 balcon : rien ne part plutôt qu'un 0", () => {
  const lb = champsLeboncoin({ chambres: 0, balcons: 0 }, { typeLot: "Studio", maison: false, etage: 3, caves: 0, parkings: 0 });
  assert.equal(lb.rooms?.nb_bedrooms, undefined);
  assert.equal(lb.rooms?.nb_balconies, undefined);
  assert.equal(lb.rooms?.nb_rooms, 1);
  assert.equal(lb.details?.floor_number, 3);
});

test("le texte de l'annonce et ce qu'il reste à remplir", () => {
  const i = { pieces: 6, chambres: 4, salles_bain: 1, niveaux: 2, jardin: "Privatif" as const, surface_jardin: 300, surface_terrain: 420, exposition: ["Sud", "Ouest"], chauffage: "Individuel" as const, energies: ["Gaz" as const], etat: "Bon état" as const };
  assert.deepEqual(lignesLogement(i, maison), [
    "6 pièces, dont 4 chambres · 193 m² habitables",
    "1 salle de bains",
    "Maison sur 2 niveaux",
    "Jardin privatif de 300 m², terrain de 420 m²",
    "Exposition Sud et Ouest",
    "Chauffage individuel (gaz)",
    "État : bon état",
  ]);
  assert.deepEqual(aCompleter({}, maison), ["le nombre de pièces", "le nombre de chambres", "les salles de bains ou d'eau", "la surface du terrain", "l'exposition", "le chauffage", "l'état"]);
  assert.deepEqual(aCompleter(i, maison), []);
});

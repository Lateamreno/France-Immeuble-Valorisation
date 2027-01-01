import { test } from "node:test";
import assert from "node:assert/strict";
import { capVers, urlVueDeRue } from "./vue-de-rue.ts";

test("Le cap vers la façade", () => {
  assert.equal(capVers({ lat: 48.89, lng: 2.33 }, { lat: 48.891, lng: 2.33 }), 0); // nord
  assert.equal(capVers({ lat: 48.89, lng: 2.33 }, { lat: 48.89, lng: 2.331 }), 90); // est
});

test("L'adresse Street View, avec ses replis", () => {
  const u = urlVueDeRue({ point: { lat: 48.8915, lng: 2.335 }, pano: { lat: 48.8914, lng: 2.335, id: "abc" } })!;
  assert.match(u, /map_action=pano&viewpoint=48.8914,2.335&heading=0&pano=abc$/);
  assert.match(urlVueDeRue({ point: { lat: 1, lng: 2 } })!, /viewpoint=1,2$/);
  assert.match(urlVueDeRue({ adresse: "74 rue Damrémont 75018 Paris" })!, /maps\/search\/\?api=1&query=74%20rue/);
  assert.equal(urlVueDeRue({}), undefined);
});

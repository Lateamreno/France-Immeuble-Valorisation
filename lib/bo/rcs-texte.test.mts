import { test } from "node:test";
import assert from "node:assert/strict";
import { natureCopro } from "./rcs-texte.ts";

test("#694 : un bien en copropriété vendu seul se nomme par son lot, pas « immeuble »", () => {
  assert.deepEqual(natureCopro(["Commerce"]), { titre: "Local commercial", article: "un local commercial" });
  assert.deepEqual(natureCopro(["Cave", "Commerce"]), { titre: "Local commercial", article: "un local commercial" });
  assert.equal(natureCopro(["Bureau"]).titre, "Bureaux");
  assert.equal(natureCopro(["Logement"]).titre, "Logement");
  assert.equal(natureCopro([]).titre, "Local");
});

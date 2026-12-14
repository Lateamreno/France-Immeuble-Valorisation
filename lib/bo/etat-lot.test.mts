import { test } from "node:test";
import assert from "node:assert/strict";
import { etatCourt } from "./etat-lot.ts";

test("#672 — l'état d'un lot tient dans sa case", () => {
  assert.deepEqual(["Bon etat", "Bon état", "Renove", "A renover", "Mauvais état", "Neuf", "n.c.", ""].map(etatCourt),
    ["Bon", "Bon", "Rénové", "À rénover", "Mauvais", "Neuf", "n.c.", ""]);
});

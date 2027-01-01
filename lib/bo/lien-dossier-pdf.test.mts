import { test } from "node:test";
import assert from "node:assert/strict";
import { pdfAOuvrir } from "./lien-dossier.ts";

const bubble = { pdf: "https://vente.france-immeuble.fr/fileupload/f1/Dossier.pdf", version: 1 };
const coffre = { pdf: "storage:dossiers/x/V3.pdf", version: 3, lien_partage: "https://transfer.it/t/abc", lien_expire_le: "2027-01-30" };
const jour = new Date("2026-12-22T10:00:00");

test("le dossier envoyé, s'il est au coffre", () => {
  const r = pdfAOuvrir(coffre, coffre, "Sens", jour)!;
  assert.match(r.url, /^\/api\/photo\?s=dossiers%2Fx%2FV3\.pdf&nom=Dossier-Sens-V3\.pdf$/);
  assert.match(r.titre, /envoyé \(V3\)/);
});

test("un ancien PDF Bubble : le dernier dossier du bien", () => {
  const r = pdfAOuvrir(bubble, coffre, "Sens", jour)!;
  assert.match(r.url, /^\/api\/photo\?s=/);
  assert.match(r.titre, /dernier dossier du bien \(V3\)/);
});

test("rien au coffre : le lien transfer.it encore valable, sinon rien", () => {
  const dernier = { ...bubble, lien_partage: "https://transfer.it/t/abc", lien_expire_le: "2027-01-30" };
  assert.equal(pdfAOuvrir(bubble, dernier, "Sens", jour)!.url, "https://transfer.it/t/abc");
  assert.equal(pdfAOuvrir(bubble, { ...dernier, lien_expire_le: "2026-12-01" }, "Sens", jour), undefined);
  assert.equal(pdfAOuvrir(bubble, bubble, "Sens", jour), undefined);
  assert.equal(pdfAOuvrir(undefined, undefined, "Sens", jour), undefined);
});

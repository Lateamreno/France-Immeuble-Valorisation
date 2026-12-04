import { test } from "node:test";
import assert from "node:assert/strict";
import { chargeUtile } from "./diffusion.ts";
import type { BienData } from "./bubble/server.ts";

const bien = (lots: Record<string, unknown>[]) => ({
  im: { _id: "im1", ville: "Corbeil-Essonnes", code_postal: "91100", prix_hai: 1_050_000 },
  lots: lots.map((l, i) => ({ _id: `l${i}`, numero: i + 1, Destination: "Logement", Type_lot: "T2", ...l })),
  photos: [], baux: [], travaux: [], locataires: [], mandats: [], charges: [], composants: [], parcelles: [], estimations: [], dossiers: [], offres: [], suivis: [],
}) as unknown as BienData;

test("un lot au bail « n.c. » dont le loyer est saisi part loué, avec son loyer (#634)", () => {
  const c = chargeUtile(bien([{ Type_bail: "n.c.", loyer: 696 }, { Type_bail: "n.c." }, { Type_bail: "Vide", loyer: 650 }, { Type_bail: "Nu", loyer: 700 }]), null, null, "online");
  assert.deepEqual(c.lots.map((l) => l.statut), ["occupe", "libre", "libre", "occupe"]);
  assert.equal(c.lots[0].loyer_mensuel_hc, 696);
  assert.equal(c.lots[2].loyer_mensuel_hc, undefined);
});

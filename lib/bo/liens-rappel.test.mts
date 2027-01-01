import { test } from "node:test";
import assert from "node:assert/strict";
import { alertesDues, objetAlerte, palierDu, sansLien, texteAlerte, type BienLien } from "./liens-rappel.ts";

const maintenant = new Date("2026-12-18T09:00:00");
const bien = (p: Partial<BienLien>): BienLien => ({ immeubleId: "im1", libelle: "Sens (89100) — 16 rue d'Alsace Lorraine", dossierId: "d1", lien: "https://transfer.it/t/x", ...p });

test("palier : rien au-delà de 7 jours, « j7 » à 7 jours ou moins, « fin » une fois périmé", () => {
  assert.equal(palierDu(bien({ expireLe: "2026-12-26" }), maintenant), null);
  assert.equal(palierDu(bien({ expireLe: "2026-12-25" }), maintenant)?.palier, "j7");
  assert.equal(palierDu(bien({ expireLe: "2026-12-18" }), maintenant)?.palier, "j7");
  assert.equal(palierDu(bien({ expireLe: "2026-12-17" }), maintenant)?.palier, "fin");
  assert.equal(palierDu(bien({ expireLe: undefined }), maintenant), null, "sans date, on ne crie pas");
  assert.equal(palierDu(bien({ lien: "" , expireLe: "2026-12-17" }), maintenant), null);
});

test("une alerte par palier et par date de lien, jamais deux fois", () => {
  const b = bien({ expireLe: "2026-12-24" });
  assert.equal(alertesDues([b], maintenant).length, 1);
  assert.equal(alertesDues([{ ...b, alertes: ["2026-12-24:j7"] }], maintenant).length, 0);
  /* Périmé : la « fin » part même si la « j7 » est déjà partie. */
  const p = bien({ expireLe: "2026-12-17", alertes: ["2026-12-17:j7"] });
  assert.equal(alertesDues([p], maintenant)[0].marque, "2026-12-17:fin");
  assert.equal(alertesDues([{ ...p, alertes: ["2026-12-17:j7", "2026-12-17:fin"] }], maintenant).length, 0);
  /* Nouveau lien, nouvelle date : les anciennes marques ne comptent plus. */
  assert.equal(alertesDues([bien({ expireLe: "2026-12-20", alertes: ["2026-12-17:fin"] })], maintenant).length, 1);
  assert.equal(alertesDues([bien({ dossierId: undefined, expireLe: "2026-12-20" })], maintenant).length, 0);
});

test("le texte : la date, les jours, le lien vers la fiche, les biens sans lien", () => {
  const a = alertesDues([bien({ expireLe: "2026-12-24" })], maintenant);
  assert.equal(objetAlerte(a), "Lien transfer.it à changer : Sens (89100) — 16 rue d'Alsace Lorraine");
  const t = texteAlerte(a, { prenom: "Romain", base: "https://bo.exemple", sansLien: [{ immeubleId: "im2", libelle: "Alès (30100)" }] });
  assert.match(t, /^Bonjour Romain,/);
  assert.match(t, /expire le 24\/12\/2026, dans 6 jours/);
  assert.match(t, /https:\/\/bo\.exemple\/bien\/im1\?ecran=dossiers/);
  assert.match(t, /sans aucun lien transfer\.it \(1\)/);
  assert.equal(objetAlerte([...a, ...a]), "2 liens transfer.it à changer");
  assert.deepEqual(sansLien([bien({ lien: "" }), bien({})]).length, 1);
});

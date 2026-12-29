import { test } from "node:test";
import assert from "node:assert/strict";
import { chargeUtile, ficheArchivee, ligneSite, natureVente, statutCible, statutSite } from "./diffusion.ts";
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

/* Demande du site, 11/12/26 : Montereau et Melun, archivées au statut 6,
   sont restées en ligne. Une fiche archivée sort, quel que soit son statut. */
test("une fiche archivée n'est publiable ni sur le site ni sur Plein Bail", () => {
  const mandat = { Type: "Vente", Statut: "En cours", date_signature: "2026-07-06", date_fin: "2099-01-01" };
  const b = (im: Record<string, unknown>) => ({ im, lots: [], mandats: [mandat] }) as unknown as BienData;
  assert.equal(statutSite(b({ Statut: "6 - Commercialisé (all)" }), mandat, true).statut, "en_vente");
  assert.equal(statutCible(b({ Statut: "6 - Commercialisé (all)" }), mandat).statut, "online");
  for (const archived of [true, "true"]) {
    const im = { Statut: "6 - Commercialisé (all)", archived };
    assert.equal(ficheArchivee(im), true);
    assert.equal(statutSite(b(im), mandat, true).statut, null);
    assert.equal(statutCible(b(im), mandat).statut, null);
  }
  assert.equal(ficheArchivee({ archived: false }), false);
});

test("un mandat arrivé à sa date de fin retire le bien du site", () => {
  const echu = { Type: "Vente", Statut: "En cours", date_signature: "2026-06-15", date_fin: "2026-12-11T08:00:28.318Z" };
  const b = { im: { Statut: "6 - Commercialisé (all)" }, lots: [], mandats: [echu] } as unknown as BienData;
  assert.equal(statutSite(b, echu, true).statut, null);
});

test("nature de la vente : un local commercial n'est pas un immeuble (MAV, 17/12)", () => {
  assert.deepEqual(natureVente(false, [{ type_lot: "commerce" }]), { categorie: "immeuble", libelle: "Immeuble de rapport", seul: false });
  assert.equal(natureVente(true, [{ type_lot: "cave" }, { type_lot: "commerce" }]).categorie, "commerce");
  assert.equal(natureVente(true, [{ type_lot: "commerce" }]).libelle, "Local commercial");
  assert.equal(natureVente(true, [{ type_lot: "habitation_t2" }]).categorie, "appartement");
  assert.equal(natureVente(true, [{ type_lot: "bureau" }]).categorie, "bureau");
});

test("Plein Bail et le site : un local commercial part en « commerce », en copropriété (MAV, 17/12)", () => {
  const b = bien([{ Destination: "Commerce", Type_lot: "Restaurant", Type_bail: "3/6/9", loyer: 28750, surface_sol: 502 }]);
  (b.im as Record<string, unknown>).en_copropriete = true;
  (b.im as Record<string, unknown>).adresse_ville = "Paris";
  const c = chargeUtile(b, null, null, "online");
  assert.equal(c.bien.categorie, "commerce");
  assert.equal(c.bien.copropriete, true);
  assert.match(String(c.bien.titre), /^Local commercial — 502 m²/);
  const l = ligneSite(b, c, "en_vente");
  assert.equal(l.type, "Local commercial");
  assert.equal(l.titre, "Local commercial de 502 m² à Paris");
  assert.equal(l.monopropriete, false);
  const imm = chargeUtile(bien([{ Destination: "Commerce", Type_bail: "3/6/9", loyer: 1000 }]), null, null, "online");
  assert.equal(imm.bien.categorie, "immeuble");
  assert.equal(imm.bien.copropriete, false);
});

test("photos des annonces en ligne (MAV, 29/12) : 30 au plus, la principale, puis le dossier, puis les autres", async () => {
  const { photosEnLigne, MAX_PHOTOS_EN_LIGNE } = await import("./diffusion.ts");
  const photos = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, url: `https://x/p${i}.jpg`, ordre: i, dossier: i % 2 === 0, type: i === 7 ? "Principale" : "Photo" }));
  const r = photosEnLigne({ photos } as unknown as BienData);
  assert.equal(MAX_PHOTOS_EN_LIGNE, 30);
  assert.equal(r.length, 30);
  assert.equal(r[0].url, "https://x/p7.jpg");
  assert.equal(r[0].is_cover, true);
  assert.deepEqual(r.slice(1, 4).map((p) => p.url), ["https://x/p0.jpg", "https://x/p2.jpg", "https://x/p4.jpg"]);
  assert.equal(r[20].url, "https://x/p38.jpg");
  assert.equal(r[21].url, "https://x/p1.jpg");
});

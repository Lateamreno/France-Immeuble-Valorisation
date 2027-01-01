import { correspond, matcher, FILTRES_MATCH_DEFAUT, type CriteresBien } from "./matching.ts";
import { arrondissementsPredits } from "./villes.ts";

let ko = 0;
const ok = (cond: boolean, quoi: string) => { if (!cond) ko++; console.log(`${cond ? "✓" : "✗"} ${quoi}`); };

/** Un immeuble décrit par ses loyers annuels potentiels, type par type. */
const im = (revenus: Record<string, number>, o: Partial<CriteresBien> = {}): CriteresBien => ({
  immeubleId: "i", departement: "75", destinations: [],
  repartition: { revenus, surfaces: {} }, ...o,
});
const recoit = (types: string[], bien: CriteresBien) => correspond({ Destinations: types, dpts: ["75"] }, bien);

const choisy = im({ Logement: 94632 });
const charonne = im({ Logement: 90929, Commerce: 61196 });            // 60 / 40
const livry = im({ Logement: 53319, Commerce: 86600 });               // 38 / 62
const courbevoie = im({ Logement: 10750, Commerce: 35748 });          // 23 / 77
const vingt = im({ Logement: 20000, Commerce: 80000 });               // 20 / 80
const oleron = im({ Logement: 7920, Logistique: 103140 });            // 7 / 93
const herblay = im({ Commerce: 103464, Logistique: 114312 });         // 48 / 52
const sebastopol = im({ Commerce: 600000 });
const argenteuil = im({ Bureau: 235505, Parking: 3495 });

console.log("— Recherche « logement » : au moins 20 % de logement —");
ok(recoit(["Logement"], choisy), "100 % habitation → reçoit");
ok(recoit(["Logement"], charonne), "60 % de logement → reçoit");
ok(recoit(["Logement"], livry), "38 % de logement → reçoit");
ok(recoit(["Logement"], courbevoie), "23 % de logement → reçoit");
ok(recoit(["Logement"], vingt), "20 % pile → reçoit");
ok(!recoit(["Logement"], im({ Logement: 19, Commerce: 81 })), "19 % de logement → ne reçoit plus");
ok(!recoit(["Logement"], oleron), "7 % de logement → ne reçoit plus");
ok(!recoit(["Logement"], sebastopol), "100 % commerce → aucun type en commun");
ok(recoit(["Cave", "Logement", "Parking"], charonne), "caves et parkings cochés ne changent rien");

console.log("— Recherche pro seulement : 20 % de logement au plus, ses types à 50 % —");
ok(recoit(["Commerce"], sebastopol), "100 % commerce → reçoit");
ok(recoit(["Commerce"], vingt), "20 % de logement, 80 % de commerce → reçoit");
ok(!recoit(["Commerce"], courbevoie), "23 % de logement → trop (« à 21 déjà c'est trop »)");
ok(!recoit(["Commerce"], im({ Logement: 21, Commerce: 79 })), "21 % de logement → ne reçoit pas");
ok(recoit(["Logistique"], oleron), "7 % de logement, 93 % de logistique → reçoit");
ok(!recoit(["Commerce"], herblay), "48 % de commerce → moins de la moitié");
ok(recoit(["Logistique"], herblay), "52 % de logistique → reçoit");
ok(recoit(["Bureau", "Commerce"], im({ Bureau: 60, Commerce: 40 })), "bureau + commerce font 100 % → reçoit");
ok(recoit(["Commerce", "Logistique"], im({ Bureau: 50, Commerce: 40, Logistique: 10 })),
  "commerce + logistique : 40 % + 10 % = 50 % → reçoit (exemple de MAV)");
ok(!recoit(["Commerce", "Logistique"], im({ Bureau: 51, Commerce: 39, Logistique: 10 })), "39 % + 10 % = 49 % → ne reçoit pas");
ok(!recoit(["Commerce", "Logistique"], im({ Logement: 50, Commerce: 40, Logistique: 10 })),
  "50 % + 50 % de logement → trop de logement pour une recherche pro");
ok(!recoit(["Commerce"], im({ Bureau: 60, Commerce: 40 })), "commerce seul à 40 % → ne reçoit pas");
ok(recoit(["Bureau"], argenteuil), "bureaux + parkings → les parkings ne comptent pas");
ok(!recoit(["Bureau"], im({}, { repartition: undefined, destinations: ["Logement", "Bureau"] })),
  "sans lot, fiche avec logement → une recherche pro ne le reçoit pas");

console.log("— Recherche logement + pro : l'une des deux voies —");
ok(recoit(["Commerce", "Logement"], courbevoie), "23 % de logement mais du commerce → reçoit");
ok(recoit(["Bureau", "Logement"], courbevoie), "23 % de logement → reçoit par le logement");
ok(!recoit(["Bureau", "Logement"], oleron), "7 % de logement et pas de bureau → ne reçoit pas");
ok(recoit(["Commerce", "Logement"], herblay), "pas de logement, 48 % de commerce → reçoit (Q3 : un type en commun suffit)");
ok(recoit(["Bureau", "Commerce", "Logement", "Logistique"], oleron), "les 4 types → reçoit");

console.log("— Loyers manquants : on passe à la surface —");
const vides = { immeubleId: "i", departement: "75", destinations: [],
  repartition: { revenus: { Commerce: 20000 }, surfaces: { Commerce: 40, Logement: 200 }, loyersIncomplets: true } };
ok(recoit(["Logement"], vides), "logements vides sans loyer : 83 % de la surface → reçoit");
ok(!recoit(["Commerce"], vides), "et une recherche commerce ne le reçoit pas");
ok(!recoit(["Logement"], { ...vides, repartition: { ...vides.repartition, loyersIncomplets: false } }),
  "sans le drapeau, la part serait lue en loyers (0 % de logement)");

console.log("— Sans type ni lot —");
ok(recoit([], courbevoie), "recherche sans type → reçoit tout");
ok(recoit(["Commerce"], im({}, { repartition: undefined })), "bien sans lot ni fiche → pas d'opposition");

console.log("— Villes : la ville choisie, et pas une autre (MAV, 13/11) —");
const a = (ville: string, departement: string) => im({ Logement: 100 }, { ville, departement });
const geo = (villes: string[], bien: CriteresBien, exclues: string[] = []) =>
  correspond({ villes }, bien, { destinations: [], villes: exclues, departements: [], regions: [] });
ok(geo(["Saint-Denis (93)"], a("Saint-Denis", "93")), "Saint-Denis (93) → l'immeuble de Saint-Denis du 93");
ok(!geo(["Saint-Denis (93)"], a("Saint-Denis", "974")), "Saint-Denis (93) → pas celui de La Réunion");
ok(!geo(["Saint-Denis (93)"], a("Saint-Denis-en-Val", "45")), "Saint-Denis (93) → pas Saint-Denis-en-Val");
ok(geo(["Saint-Denis (974)"], a("Saint-Denis", "974")), "Saint-Denis (974) → celui de La Réunion");
ok(geo(["L'Haÿ-les-Roses (94)"], a("L'Hay-les-Roses", "94")), "accents et apostrophes ne comptent pas");
ok(geo(["Saint-Denis"], a("Saint-Denis", "974")), "ancienne saisie sans département : toutes les Saint-Denis, comme avant");
ok(!geo([], a("Saint-Denis", "93"), ["Saint-Denis (93)"]), "exclure Saint-Denis (93) écarte celui du 93");
ok(geo([], a("Saint-Denis", "974"), ["Saint-Denis (93)"]), "… et pas celui de La Réunion");
ok(correspond({ dpts: ["2A"] }, a("Ajaccio", "2A")), "la Corse-du-Sud (2A) se reconnaît");

console.log("— Arrondissements : Paris 18e, et pas tout Paris (#636) —");
const paris = (codePostal?: string) => im({ Logement: 100 }, { ville: "Paris", departement: "75", codePostal });
ok(geo(["Paris 18e (75)"], paris("75018")), "Paris 18e → l'immeuble du 75018");
ok(!geo(["Paris 18e (75)"], paris("75011")), "Paris 18e → pas celui du 75011");
ok(geo(["Paris 16e (75)"], paris("75116")), "75116, c'est le 16e");
ok(geo(["Paris 1er (75)"], paris("75001")) && !geo(["Paris 1er (75)"], paris("75010")), "le 1er n'est pas le 10e");
ok(geo(["Paris (75)"], paris("75018")), "Paris (75) vaut pour tous les arrondissements, comme avant");
ok(geo(["Paris"], paris("75018")), "… et l'ancienne saisie « Paris » aussi");
ok(geo(["Paris 18e (75)"], paris(undefined)), "sans code postal sur la fiche, on n'écarte pas");
ok(!geo(["Paris 18e (75)"], a("Lyon", "69")), "Paris 18e → jamais Lyon");
ok(geo(["Lyon 3e (69)"], im({ Logement: 100 }, { ville: "Lyon", departement: "69", codePostal: "69003" })), "Lyon 3e → 69003");
ok(!geo([], paris("75018"), ["Paris 18e (75)"]) && geo([], paris("75011"), ["Paris 18e (75)"]), "exclure Paris 18e n'écarte que le 18e");
ok(JSON.stringify(arrondissementsPredits("paris 1").map((x) => x.nom)) === JSON.stringify(["Paris 1er", "Paris 10e", "Paris 11e", "Paris 12e", "Paris 13e", "Paris 14e", "Paris 15e", "Paris 16e", "Paris 17e", "Paris 18e", "Paris 19e"]), "« paris 1 » propose le 1er et les 10e à 19e");
ok(arrondissementsPredits("paris").length === 20 && arrondissementsPredits("75018")[0]?.nom === "Paris 18e", "« paris » les donne tous, « 75018 » le 18e");
ok(arrondissementsPredits("parisot").length === 0 && arrondissementsPredits("nanterre").length === 0, "rien pour une autre ville");

console.log("— Déjà reçu : jamais deux fois (MAV, 13/11, Sin-le-Noble) —");
const rech = (id: string, contact: string) => ({ _id: id, ACHETEUR: contact, Note: "A", Destinations: [], IMMEUBLEs_proposed: [] });
const vivier = [rech("r1", "c1"), rech("r2", "c2")];
const bienX = im({ Logement: 100 }, { immeubleId: "imX" });
const sortis = (f: Partial<typeof FILTRES_MATCH_DEFAUT> & { dejaRecus?: string[] }) =>
  matcher(vivier, new Map(), bienX, { ...FILTRES_MATCH_DEFAUT, ...f }).map((a) => a.rechercheId).join(",");
ok(sortis({ dejaRecus: ["c1"] }) === "r2", "c1 a déjà une proposition pour l'immeuble → il ne la reçoit pas de nouveau");
ok(sortis({ dejaRecus: ["c1"], exclureDejaVus: false }) === "r1,r2", "case « renvoyer aussi » cochée → il la reçoit");
ok(FILTRES_MATCH_DEFAUT.exclureDejaVus === true, "par défaut, les déjà vus sont exclus");
/* MAV, 13/11 : cocher « renvoyer aussi » ne lève QUE le filtre du déjà-reçu ;
   la recherche doit toujours correspondre. Cas réel : une recherche « commerce
   seul » qui exclut le logement, face à Sin-le-Noble (50 % d'habitation). */
const sinLeNoble = im({ Commerce: 30024, Logement: 30348 }, { immeubleId: "imSLN", prix: 586000, renta: 10.3, departement: "59" });
const commerceSeul = { _id: "rF", ACHETEUR: "cF", Note: "C", Destinations: ["Commerce"], prix_min: 500000, prix_max: 30000000, renta: 6 };
const exclLogement = new Map([["rF", { destinations: ["Logement"], villes: [], departements: [], regions: [] }]]);
ok(matcher([commerceSeul], new Map(), sinLeNoble, { ...FILTRES_MATCH_DEFAUT, exclureDejaVus: false, dejaRecus: ["cF"] }, exclLogement).length === 0,
  "déjà reçu ET case cochée : une recherche « commerce seul » ne reçoit toujours pas un immeuble à 50 % d'habitation");

// Un lot vendu à part ne part qu'aux recherches qui acceptent les lots de
// copropriété (MAV, 20/11).
const unLot: CriteresBien = { immeubleId: "lot1", prix: 190000, lot: true };
ok(correspond({}, unLot) === false, "lot : une recherche qui n'a rien dit ne le reçoit pas");
ok(correspond({ ok_lots: false }, unLot) === false, "lot : ni celle qui a dit non");
ok(correspond({ ok_lots: true }, unLot) === true, "lot : celle qui a coché « d'accord pour des lots » le reçoit");
ok(correspond({ ok_lots: true, prix_max: 150000 }, unLot) === false, "lot : les autres critères continuent de jouer");
ok(correspond({}, { immeubleId: "im1", prix: 190000 }) === true, "un immeuble n'est pas concerné par la case");

/* --- Un contact supprimé ne reçoit plus rien (MAV, 23/11) --- */
{
  const bien = { immeubleId: "im1", prix: 1_000_000, departement: "75", ville: "Paris", destinations: [] } as never;
  const filtres = { notes: [], exclureDejaVus: false, exclureAgents: false, mandatObligatoire: false } as never;
  const rech = [{ _id: "r1", ACHETEUR: "c1" }, { _id: "r2", ACHETEUR: "c2" }];
  const tous = matcher(rech, new Map([["c1", {}], ["c2", {}]]), bien, filtres);
  const sans = matcher(rech, new Map([["c1", { archived: true }], ["c2", {}]]), bien, filtres);
  ok(tous.length === 2, "contact supprimé : sans suppression, les deux recherches sortent");
  ok(sans.length === 1, "contact supprimé : sa recherche encore active ne sort plus du matching");
}

if (ko) { console.log(`\n${ko} échec(s)`); process.exit(1); }

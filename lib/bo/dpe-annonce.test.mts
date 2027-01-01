import { classeDeConso, dpeMoyenDesLots, energieLeboncoin, energieSeLoger, lireDpeAnnonce, resumeDpe } from "./dpe-annonce.ts";

let ko = 0;
const ok = (c: boolean, q: string) => { if (!c) ko++; console.log(`${c ? "✓" : "✗"} ${q}`); };

const vide = lireDpeAnnonce(undefined);
ok(!vide.energie && vide.incomplet.length === 0 && !energieSeLoger(vide) && !energieLeboncoin(vide), "rien de saisi : case vide sur les deux portails");
ok(resumeDpe(vide).startsWith("Case vide"), "le résumé dit que la case reste vide");

const d = lireDpeAnnonce({ classe: "d", conso: "212,4", ges_classe: "C", ges: 25 });
const sl = energieSeLoger(d) as any;
ok(sl.countrySpecific.fr.energyCertificate.efficiencyClass === "D" && sl.countrySpecific.fr.energyCertificate.overallEnergyNeed === 212.4, "SeLoger : lettre + valeur (virgule acceptée)");
ok(sl.countrySpecific.fr.energyCertificate.GHGEmissionClass === "C" && sl.countrySpecific.fr.energyCertificate.GHGEmission === 25, "SeLoger : GES lettre + valeur");
const lbc = energieLeboncoin(d) as any;
ok(lbc.energy_rate_label === "D" && lbc.energy_rate_value === 212.4 && lbc.ges_label === "C" && lbc.ges_value === 25, "Leboncoin : lettre + valeur, DPE et GES");

const lettreSeule = lireDpeAnnonce({ classe: "E" });
ok(!lettreSeule.energie && lettreSeule.incomplet.length === 1 && !energieSeLoger(lettreSeule), "une lettre sans valeur ne part pas, et on le dit");
const gesSansDpe = lireDpeAnnonce({ ges_classe: "B", ges: 8 });
ok(!gesSansDpe.ges && gesSansDpe.incomplet.some((x) => x.includes("GES ne part pas")), "un GES sans DPE ne part pas");
const sansGes = lireDpeAnnonce({ classe: "C", conso: 150, ges_classe: "B" });
ok(!!sansGes.energie && !sansGes.ges && !("GHGEmissionClass" in (energieSeLoger(sansGes) as any).countrySpecific.fr.energyCertificate), "un GES incomplet ne part pas, le DPE si");
ok(!lireDpeAnnonce({ classe: "H", conso: 100 }).energie, "lettre hors A–G refusée");

/* Moyenne des logements (MAV, 15/12) : milieu de chaque classe, pondéré par la surface. */
const moy = dpeMoyenDesLots([
  { type_lot: "habitation_t2", dpe_lot: "C", surface_m2: 40 },  // 145
  { type_lot: "habitation_t1", dpe_lot: "G", surface_m2: 20 },  // 470
  { type_lot: "habitation_t3", dpe_lot: "F", surface_carrez: 60, surface_m2: 70 }, // 375 (Carrez d'abord)
  { type_lot: "commerce", dpe_lot: "D", surface_m2: 120 },       // pas un logement
  { type_lot: "habitation_t1", surface_m2: 18 },                 // sans lettre
  { type_lot: "habitation_t1", dpe_lot: "E" },                   // sans surface
]);
ok(!!moy && moy.conso === Math.round((40 * 145 + 20 * 470 + 60 * 375) / 120) && moy.classe === "E", `moyenne pondérée : ${moy?.conso} kWh → ${moy?.classe}`);
ok(!!moy && moy.logements === 3 && moy.surface === 120 && moy.sansLettre === 1 && moy.sansSurface === 1, "logements comptés et écartés");
ok(!!moy && moy.detail.map((d) => d.lettre).join("") === "CFG", "détail par lettre, dans l'ordre");
ok(dpeMoyenDesLots([{ type_lot: "habitation_t2", surface_m2: 30 }]) === undefined, "aucune lettre : pas de calcul");
ok(classeDeConso(70) === "A" && classeDeConso(71) === "B" && classeDeConso(250) === "D" && classeDeConso(421) === "G", "seuils du DPE 2021");

/* Les dépenses d'énergie (29/12) : les trois ou rien, et jamais sans DPE. */
const cout = lireDpeAnnonce({ classe: "D", conso: 204, cout_min: 2760, cout_max: "3 780", cout_annee: 2021 });
ok(JSON.stringify(cout.couts) === JSON.stringify({ min: 2760, max: 3780, annee: 2021 }), "dépenses d'énergie lues (espaces des milliers compris)");
ok(!lireDpeAnnonce({ classe: "D", conso: 204, cout_min: 2760 }).couts && lireDpeAnnonce({ classe: "D", conso: 204, cout_min: 2760 }).incomplet.length > 0, "dépenses incomplètes : rien ne part, c'est signalé");
ok(lireDpeAnnonce({ cout_min: 1, cout_max: 2, cout_annee: 2021 }).incomplet.some((m) => m.includes("DPE")), "pas de dépenses sans DPE");
ok(lireDpeAnnonce({ classe: "D", conso: 204, cout_min: 3000, cout_max: 2000, cout_annee: 2021 }).incomplet.some((m) => m.includes("ordre")), "minimum avant maximum");
ok(/dépenses d'énergie 2 760 à 3 780 €\/an \(prix 2021\)/.test(resumeDpe(cout)), "le résumé donne les dépenses");
ok((energieSeLoger(cout) as any).countrySpecific.fr.energyCertificate.energyConsumptionCostMax === 3780, "SeLoger reçoit les dépenses");
ok((energieLeboncoin(cout) as any).annual_energy_budget_year === 2021, "Leboncoin reçoit les dépenses");

if (ko) { console.log(`\n${ko} échec(s)`); process.exit(1); }

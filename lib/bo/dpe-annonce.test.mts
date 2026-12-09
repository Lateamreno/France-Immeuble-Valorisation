import { energieLeboncoin, energieSeLoger, lireDpeAnnonce, resumeDpe } from "./dpe-annonce.ts";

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

if (ko) { console.log(`\n${ko} échec(s)`); process.exit(1); }

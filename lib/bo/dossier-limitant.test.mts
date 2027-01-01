import { rendementMethode } from "./dossier-limitant.ts";

let ko = 0;
const ok = (c: boolean, q: string) => { if (!c) ko++; console.log(`${c ? "✓" : "✗"} ${q}`); };

/* Le cas de MAV (04/12) : 1 713 000 € au rendement de 7,5 % → loyers potentiels ≈ 128 500 €, travaux 1 000 €. */
const loyers = (1_713_000 + 1_000) * 0.075;
ok(Math.abs(rendementMethode(loyers, 1_713_000, 1_000) - 7.5) < 0.01, "la ligne Rendement retrouve son 7,5 %");
const r = rendementMethode(loyers, 1_353_000, 1_000);
ok(r > 7.5, `un prix plus bas donne un rendement plus haut (${r.toFixed(1)} %)`);
ok(Math.abs(r - 9.49) < 0.05, "≈ 9,5 % à 1 353 000 €");
ok(rendementMethode(100_000, 0, 0) === 0, "sans prix, pas de rendement");

if (ko) { console.log(`${ko} échec(s)`); process.exit(1); }

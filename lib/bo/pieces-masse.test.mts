import { avertissementPjMasse, PJ_MASSE_JOUR_CONSEILLE } from "./pieces-masse.ts";

let ko = 0;
const ok = (c: boolean, q: string) => { if (!c) ko++; console.log(`${c ? "✓" : "✗"} ${q}`); };
const Mo = 1024 * 1024;

ok(avertissementPjMasse({ destinataires: 120, octets: 1 * Mo }).attention.length === 0, "120 envois, 1 Mo : rien à dire");
const gros = avertissementPjMasse({ destinataires: 900, octets: 1 * Mo });
ok(!gros.bloque && gros.attention[0].includes(`pas plus de ${PJ_MASSE_JOUR_CONSEILLE}`) && gros.attention[0].includes("3 jours"), "900 envois : attention, étalez sur 3 jours, sans bloquer");
ok(!!avertissementPjMasse({ destinataires: 10, octets: 6 * Mo }).bloque, "6 Mo : refusé");
ok(avertissementPjMasse({ destinataires: 10, octets: 3 * Mo }).attention.some((x) => x.includes("indésirables")), "3 Mo : attention au poids");
ok(avertissementPjMasse({ destinataires: 200, octets: Mo, dejaAujourdhui: 250 }).attention.some((x) => x.includes("déjà partis")), "200 de plus après 250 dans la journée : attention");

if (ko) { console.log(`\n${ko} échec(s)`); process.exit(1); }

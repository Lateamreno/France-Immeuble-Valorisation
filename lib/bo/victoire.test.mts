import { dateParis } from "./creneau-legal.ts";
import {
  dansLaVueVictoire, departVictoire, messageVictoire, pastilleVictoire, relanceVictoireDue, salutation, signeDeVie, type Victoire,
} from "./victoire.ts";

let ko = 0;
const ok = (c: boolean, q: string) => { if (!c) ko++; console.log(`${c ? "✓" : "✗"} ${q}`); };

const v = (o: Partial<Victoire> = {}): Victoire => ({
  etat: "en_cours", depuis: "2026-12-01T10:00:00Z", depart: "2026-12-01T10:00:00Z", relances: [], ...o,
});
const j = (s: string) => new Date(s);

console.log("— Le départ —");
ok(departVictoire("2026-12-03T10:00:00Z", "2026-12-01T10:00:00Z") === "2026-12-03T10:00:00.000Z", "estimation envoyée après le transfert : on part de l'envoi");
ok(departVictoire("2026-09-01T10:00:00Z", "2026-12-01T10:00:00Z") === "2026-12-01T10:00:00.000Z", "vieille estimation : on part du transfert");
ok(departVictoire(undefined, "2026-12-01T10:00:00Z") === "2026-12-01T10:00:00.000Z", "sans date d'envoi : le transfert");

console.log("\n— Les relances dues (J+2, J+7, J+15) —");
ok(relanceVictoireDue(v(), j("2026-12-02T10:00:00Z"), dateParis) === undefined, "J+1 : rien");
ok(relanceVictoireDue(v(), j("2026-12-03T10:00:00Z"), dateParis) === 1, "J+2 : la 1re");
const une = v({ relances: [{ le: "2026-12-03T10:00:00Z", n: 1, objet: "x", a: "p@x.fr" }] });
ok(relanceVictoireDue(une, j("2026-12-03T15:00:00Z"), dateParis) === undefined, "jamais deux le même jour");
ok(relanceVictoireDue(une, j("2026-12-07T10:00:00Z"), dateParis) === undefined, "J+6 : pas encore la 2e");
ok(relanceVictoireDue(une, j("2026-12-08T10:00:00Z"), dateParis) === 2, "J+7 : la 2e");
const trois = v({ relances: [1, 2, 3].map((n) => ({ le: "2026-12-16T10:00:00Z", n, objet: "x", a: "p@x.fr" })) });
ok(relanceVictoireDue(trois, j("2027-01-20T10:00:00Z"), dateParis) === undefined, "après la 3e : plus rien");
ok(relanceVictoireDue(v({ etat: "rendue" }), j("2026-12-10T10:00:00Z"), dateParis) === undefined, "rendue : plus rien");

console.log("\n— Le signe de vie —");
ok(signeDeVie("2026-12-01T10:00:00Z", [{ le: "2026-11-20T10:00:00Z", quoi: "vieux" }]) === undefined, "une réponse d'avant le départ ne compte pas");
ok(signeDeVie("2026-12-01T10:00:00Z", [{ le: "2026-12-05T10:00:00Z", quoi: "b" }, { le: "2026-12-02T10:00:00Z", quoi: "a" }])?.quoi === "a", "le premier signe depuis le départ");

console.log("\n— Les messages —");
ok(salutation({ civilite: "Monsieur", nom: "DUPONT" }) === "Bonjour Monsieur Dupont,", "Bonjour Monsieur Dupont,");
ok(salutation({ nom: "Dupont" }) === "Bonjour,", "sans civilité : Bonjour,");
const ctx = { civilite: "Madame", nom: "MARTIN", ville: "Sens", agentPrenom: "Romain", agentNom: "VOCI", agentTel: "06 00 00 00 00", estimationLe: "2026-12-01T10:00:00Z" };
const m1 = messageVictoire(1, ctx);
ok(m1.objet === "Estimation de votre immeuble de Sens", "objet de la 1re");
ok(m1.corps.includes("assistante de Romain Voci") && m1.corps.includes("le 1er décembre 2026"), "elle se présente et date l'envoi");
ok(messageVictoire(2, ctx).objet.startsWith("Re : "), "les suivantes en « Re : »");
const m4 = messageVictoire(1, { ...ctx, agentPrenom: "Antoine", agentNom: "BRUNET" });
ok(m4.corps.includes("assistante d'Antoine Brunet") && m4.corps.includes("Ligne directe d'Antoine"), "« d'Antoine Brunet », sans capitales");
ok(!/class|archiv/i.test(messageVictoire(3, ctx).corps), "la 3e ne ferme pas la porte");

console.log("\n— La pastille —");
ok(pastilleVictoire(v())?.texte === "Victoire · 0/3", "confiée : Victoire · 0/3");
ok(pastilleVictoire(v({ etat: "rendue", motif: "M. X a répondu" }))?.ton === "alerte", "rendue : alerte");
ok(pastilleVictoire(v({ etat: "rendue", vu: true })) === undefined, "vue : plus de pastille");

// L'onglet « Victoire » du tableau de bord (MAV, 10/12).
ok(dansLaVueVictoire(v()), "vue Victoire : relances en cours");
ok(dansLaVueVictoire(v({ etat: "rendue" })), "vue Victoire : rendue, pas encore vue");
ok(!dansLaVueVictoire(v({ etat: "rendue", vu: true })), "vue Victoire : rendue et vue, sortie");
ok(!dansLaVueVictoire(v({ etat: "terminee", vu: true })), "vue Victoire : terminée et vue, sortie");
ok(!dansLaVueVictoire(undefined), "vue Victoire : fiche jamais confiée");

if (ko) { console.log(`\n${ko} échec(s)`); process.exit(1); }

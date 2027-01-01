import { commentaireApres, ligneVisite, propositionASuivre, statutApres } from "./visite-proposition.ts";

let ko = 0;
const ok = (c: boolean, q: string) => { if (!c) ko++; console.log(`${c ? "✓" : "✗"} ${q}`); };

const prog = { type: "programmee" as const, date: "2026-12-12T09:00:00Z", texte: "avec son associé" };
const faite = { type: "effectuee" as const, date: "2026-12-12T09:00:00Z", texte: "intéressé, réserve sur la toiture" };

console.log("— La ligne —");
ok(ligneVisite(prog) === "Visite programmée le 12/12/26 à 10 h 00 — avec son associé", ligneVisite(prog));
ok(ligneVisite({ type: "effectuee", date: "2026-12-11T23:00:00Z" }) === "Visite effectuée le 12/12/26", "minuit à Paris : sans heure, sans tiret");

console.log("\n— Le statut ne recule jamais —");
ok(statutApres("Envoyée", prog) === "Visite programmée", "Envoyée → Visite programmée");
ok(statutApres(undefined, prog) === "Visite programmée", "proposition neuve → Visite programmée");
ok(statutApres("Visite programmée", faite) === "Visite effectuée", "programmée → effectuée");
ok(statutApres("Refusée (sans offre)", faite) === "Visite effectuée", "un refus sans offre suivi d'une visite reprend vie");
ok(statutApres("Offre obtenue", faite) === undefined, "une offre ne redevient pas une visite");
ok(statutApres("Visite effectuée", prog) === undefined, "une seconde visite programmée ne fait pas reculer");
ok(statutApres("Envoyée", { type: "annulee", date: prog.date }) === undefined, "une annulation ne change pas le statut");

console.log("\n— Le commentaire —");
ok(commentaireApres("", prog) === ligneVisite(prog), "commentaire vide : la ligne seule");
ok(commentaireApres("Rappeler lundi", faite) === `Rappeler lundi\n${ligneVisite(faite)}`, "ajoutée sous l'existant");
ok(commentaireApres(ligneVisite(faite), faite) === ligneVisite(faite), "pas de doublon");

console.log("\n— La proposition suivie —");
ok(propositionASuivre([{ id: "a", "Created Date": "2026-10-01" }, { id: "b", "Created Date": "2026-11-01" }])?.id === "b", "la plus récente");

if (ko) { console.log(`\n${ko} échec(s)`); process.exit(1); }

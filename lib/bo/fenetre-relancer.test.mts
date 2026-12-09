import { messageProprio, basculerPiece, prixCourt, piecesDemandees, ranger, type FaitsBien } from "./fenetre-relancer.ts";

let ko = 0;
const ok = (c: boolean, q: string) => { if (!c) ko++; console.log(`${c ? "✓" : "✗"} ${q}`); };

const M = Date.parse("2026-12-10T10:00:00Z");
const ilYa = (j: number) => new Date(M - j * 86_400_000).toISOString();
const f = (o: Partial<FaitsBien>): FaitsBien => ({ statut: 3, messages: [], proprioEmail: true, ...o });

console.log("— Ce qui ne se relance pas —");
ok(ranger(f({ statut: 1 }), M) === null, "un formulaire s'appelle, il ne se relance pas");
ok(ranger(f({ statut: 7 }), M) === null, "sous offre : rien");
ok(ranger(f({ enAttente: true, estimationLe: ilYa(10) }), M) === null, "mis en attente : rien");
ok(ranger(f({ victoireEnCours: true, estimationLe: ilYa(10) }), M) === null, "confié à Victoire : rien");

console.log("\n— Estimation envoyée : avis à J+2, J+7, J+15 —");
ok(ranger(f({ estimationLe: ilYa(1) }), M)?.coche === false, "J+1 : rangé en avis, décoché (trop tôt)");
ok(ranger(f({ estimationLe: ilYa(1) }), M)?.situation.includes("la 1re à J+2") === true, "« trop tôt, la 1re à J+2 »");
const a2 = ranger(f({ estimationLe: ilYa(3) }), M);
ok(a2?.type === "avis" && a2.coche && a2.n === 1, "J+3 : avis coché, 1re relance");
const a3 = ranger(f({ estimationLe: ilYa(8), messages: [{ le: ilYa(6), type: "avis" }] }), M);
ok(a3?.type === "avis" && a3.coche && a3.n === 2, "J+8 après une relance : la 2e");
ok(ranger(f({ estimationLe: ilYa(6), messages: [{ le: ilYa(4), type: "avis" }] }), M)?.coche === false, "J+6 après une relance : pas encore");
ok(ranger(f({ estimationLe: ilYa(9), messages: [{ le: ilYa(2), type: "point" }] }), M)?.coche === false, "écrit il y a deux jours : décoché");
const fin = ranger(f({ estimationLe: ilYa(30), messages: [1, 2, 3].map((k) => ({ le: ilYa(30 - k * 5), type: "avis" as const })) }), M);
ok(fin?.type === "point" && !fin.coche, "trois relances sans réponse : « faire le point », décoché — on ne classe pas");
const rep = ranger(f({ estimationLe: ilYa(10), reponseProprioLe: ilYa(5) }), M);
ok(rep?.type === "point" && !rep.coche && rep.situation.startsWith("A répondu"), "le propriétaire a répondu : à vous de voir");
ok(ranger(f({ estimationLe: ilYa(5), proprioEmail: false }), M)?.coche === false, "sans e-mail : jamais coché");

console.log("\n— Estimé sans envoi : faire le point —");
ok(ranger(f({ dernierEchangeLe: ilYa(30) }), M)?.coche === true, "un mois sans nouvelles : coché");
ok(ranger(f({ dernierEchangeLe: ilYa(10) }), M)?.coche === false, "dix jours : décoché");
ok(ranger(f({ dernierEchangeLe: ilYa(90) }), M)?.coche === false, "trois mois : décoché, à vous de voir");
ok(ranger(f({ dernierEchangeLe: ilYa(500) }), M)?.situation.includes("17 mois") === true && ranger(f({ dernierEchangeLe: ilYa(800) }), M)?.situation.includes("2 ans") === true, "« 17 mois », « 2 ans »");
const vieille = ranger(f({ estimationLe: ilYa(1500) }), M);
ok(vieille?.type === "point" && !vieille.coche, "estimation de 2022 sans réponse : faire le point, décoché (pas un avis)");
ok(ranger(f({ estimationLe: ilYa(60), dernierEchangeLe: ilYa(25) }), M)?.coche === true, "estimation ancienne, dernier échange il y a 25 j : point coché");

console.log("\n— Mandat et dossier —");
ok(ranger(f({ statut: 4 }), M)?.type === "docs-vente", "OK pour vendre : documents pour le mandat et le dossier, une seule ligne");
ok(ranger(f({ statut: 4, messages: [{ le: ilYa(9), type: "docs-mandat" }] }), M)?.coche === false, "déjà demandés sous l'ancien nom : décoché");
ok(ranger(f({ statut: 4, mandatSigne: true }), M)?.type === "docs-vente", "mandat signé : la même ligne, pour le dossier");
ok(ranger(f({ statut: 4, mandatSigne: true, avecDossier: true }), M) === null, "dossier fait : rien");

console.log("\n— En vente : les acquéreurs —");
ok(ranger(f({ statut: 6 }), M) === null, "personne à relancer : rien");
const d = ranger(f({ statut: 6, acquereurs: { dus: 9, finales: 2, gardes: 1, auto: false } }), M);
ok(d?.type === "dossier" && d.coche && d.situation.includes("9 acquéreurs") && d.situation.includes("dont 2 à la 4e"), "9 dus dont 2 à la 4e");
ok(ranger(f({ statut: 6, acquereurs: { dus: 0, finales: 0, gardes: 3, auto: true } }), M)?.coche === false, "seulement des gardés : décoché");

console.log("\n— Les pièces —");
const pm = piecesDemandees("docs-vente", { societe: false }, ["Acte de vente 1998.pdf"]).filter((p) => p.groupe === "mandat");
ok(pm.map((p) => p.cle).join() === "identite,titre,prix-nv" && !pm[0].auCoffre && pm[1].auCoffre, "personne : pièce d'identité, titre (au coffre), prix net vendeur");
ok(piecesDemandees("docs-vente", { societe: true }, []).filter((p) => p.groupe === "mandat").map((p) => p.cle).join() === "kbis,gerant,titre,prix-nv", "société : K-bis, identité du gérant, justificatif de propriété, prix net vendeur");
ok(!piecesDemandees("docs-vente", { mandatSigne: true }, []).some((p) => p.groupe === "mandat"), "mandat signé : plus de pièces du mandat");
const pd = piecesDemandees("docs-vente", { copro: false }, ["Etat locatif 2026.xlsx", "TF 2025.pdf"]).filter((p) => p.groupe === "dossier");
ok(!pd.some((p) => p.cle === "reglement") && !pd.some((p) => p.cle === "taxe-bureaux"), "hors copropriété, sans bureaux : ni règlement ni taxe sur les bureaux");
ok(pd.find((p) => p.cle === "etat-locatif")?.auCoffre === true && pd.find((p) => p.cle === "taxe-fonciere")?.auCoffre === true, "état locatif et taxe foncière reconnus au coffre");
ok(piecesDemandees("docs-vente", { copro: true }, []).some((p) => p.cle === "pv-ag"), "copropriété : PV d'AG demandé");
ok(piecesDemandees("docs-vente", { bureaux: true }, []).some((p) => p.cle === "taxe-bureaux"), "bureaux : taxe sur les bureaux demandée");
ok(piecesDemandees("docs-appel", {}, []).every((p) => !p.groupe), "après un appel : la liste du dossier, sans parties");

console.log("\n— Les messages —");
const ctx = { civilite: "Madame", nom: "MARTIN", ville: "Sens", statut: 3, agentPrenom: "Romain", agentNom: "VOCI", agentTel: "06 00 00 00 00", estimationLe: "2026-12-01T10:00:00Z" };
const m1 = messageProprio("avis", { ...ctx, n: 1 });
ok(m1.objet === "L'estimation de votre immeuble de Sens", "objet de l'avis");
ok(m1.corps.startsWith("Bonjour Madame Martin,") && m1.corps.includes("le 1er décembre") && m1.corps.includes("Romain Voci"), "salutation, date, signature");
ok(messageProprio("avis", { ...ctx, n: 2 }).objet.startsWith("Re : "), "la 2e en « Re : »");
ok(!/class|archiv|dernière fois/i.test(messageProprio("avis", { ...ctx, n: 3 }).corps), "la 3e ne ferme pas la porte");
ok(messageProprio("point", { ...ctx, statut: 6 }).objet === "La commercialisation de votre immeuble de Sens", "point en vente : la commercialisation");
const dv = messageProprio("docs-vente", ctx, [
  { libelle: "Un justificatif de propriété (attestation ou acte de vente)", groupe: "mandat" },
  { libelle: "Les baux", groupe: "dossier" },
]);
ok(dv.objet.startsWith("Documents pour la mise en vente") && dv.corps.indexOf("Pour le mandat") < dv.corps.indexOf("Pour la constitution du dossier"), "un seul e-mail : la partie mandat, puis la partie dossier");
ok(dv.corps.includes("- Un justificatif de propriété") && dv.corps.includes("- Les baux"), "les pièces cochées sont dans leur partie");
const seulDossier = messageProprio("docs-vente", ctx, [{ libelle: "Les baux", groupe: "dossier" }]);
ok(!seulDossier.corps.includes("Pour le mandat") && seulDossier.corps.includes("Pour la constitution du dossier"), "mandat signé : la seule partie dossier");

console.log("\n— Le modèle de MAV (09/12) —");
const psMav = piecesDemandees("docs-vente", { societe: true, prixNv: 1_900_000 }, []);
ok(psMav.find((p) => p.cle === "prix-nv")?.libelle === "Le prix net vendeur dans l'état (j'avais noté 1,9 M€)", "le prix net vendeur de la fiche dans la partie mandat");
ok(piecesDemandees("docs-vente", { societe: true }, []).find((p) => p.cle === "prix-nv")?.libelle === "Le prix net vendeur dans l'état", "sans prix sur la fiche : la ligne sans parenthèse");
ok(prixCourt(850_000) === "850 k€" && prixCourt(2_150_000) === "2,15 M€" && prixCourt(0) === undefined, "prix courts");
const choisies = psMav.filter((p) => ["kbis", "gerant", "titre", "prix-nv", "diagnostics", "taxe-fonciere", "plans"].includes(p.cle));
const mav = messageProprio("docs-vente", { civilite: "Monsieur", nom: "DE SAINT BLANQUAT", ville: "La Garenne-Colombes", statut: 4, agentPrenom: "Marc-Antoine", agentNom: "Voci", agentTel: "06 30 76 83 81" }, choisies);
const attendu = [
  "Suite à notre rendez-vous, vous trouverez ci-après les éléments dont nous aurons besoin pour la mise en vente de votre immeuble de La Garenne-Colombes.",
  "",
  "Pour le mandat, qui nous permettra de présenter le bien à nos clients :",
  "",
  "- Le K-bis de la société",
  "- Un justificatif d'identité du gérant",
  "- Un justificatif de propriété (attestation ou acte de vente)",
  "- Le prix net vendeur dans l'état (j'avais noté 1,9 M€)",
  "",
  "Pour la constitution du dossier :",
  "",
  "- Les diagnostics",
  "- La dernière taxe foncière (recto verso)",
  "- Les plans",
  "",
  "Cordialement",
  "",
  "Marc-Antoine Voci",
  "France Immeuble",
  "06.30.76.83.81",
].join("\n");
ok(mav.corps.endsWith(attendu), "mot pour mot le message de MAV");
if (!mav.corps.endsWith(attendu)) console.log(mav.corps);

console.log("\n— Cocher une pièce dans un texte retouché —");
const retouche = mav.corps.replace("Suite à notre rendez-vous", "Merci pour ce rendez-vous. Suite à celui-ci");
const sansPlans = basculerPiece(retouche, psMav, psMav.find((p) => p.cle === "plans")!, false);
ok(!sansPlans.includes("- Les plans") && sansPlans.includes("Merci pour ce rendez-vous"), "décocher retire la seule ligne, la retouche reste");
const avecBaux = basculerPiece(sansPlans, psMav, psMav.find((p) => p.cle === "baux")!, true);
ok(avecBaux.indexOf("- Les baux") < avecBaux.indexOf("- Les diagnostics") && avecBaux.indexOf("- Les baux") > avecBaux.indexOf("Pour la constitution"), "cocher remet la ligne à sa place, dans sa partie");
let vide = avecBaux;
for (const k of ["baux", "diagnostics", "taxe-fonciere"]) vide = basculerPiece(vide, psMav, psMav.find((p) => p.cle === k)!, false);
ok(!vide.includes("Pour la constitution du dossier"), "une partie vidée perd son titre");
const renait = basculerPiece(vide, psMav, psMav.find((p) => p.cle === "plans")!, true);
ok(/Pour la constitution du dossier :\n\n- Les plans\n\nCordialement/.test(renait), "une partie qui renaît retrouve son titre, avant la formule de politesse");
let sansMandat = mav.corps;
for (const k of ["kbis", "gerant", "titre", "prix-nv"]) sansMandat = basculerPiece(sansMandat, psMav, psMav.find((p) => p.cle === k)!, false);
const kbis = basculerPiece(sansMandat, psMav, psMav.find((p) => p.cle === "kbis")!, true);
ok(kbis.indexOf("Pour le mandat") < kbis.indexOf("Pour la constitution") && kbis.includes("- Le K-bis"), "la partie mandat renaît avant la partie dossier");

if (ko) { console.log(`\n${ko} échec(s)`); process.exit(1); }

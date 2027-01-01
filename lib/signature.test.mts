import { nomSignature, signatureMail, telSignature } from "./signature.ts";

let ko = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) ko++; };

console.log("— La signature des e-mails (MAV, 10/12) —");
ok(nomSignature("Marc-Antoine Voci") === "Marc-Antoine VOCI", "Prénom NOM");
ok(nomSignature("VOCI Marc-Antoine") === "Marc-Antoine VOCI", "« NOM Prénom » remis dans l'ordre");
ok(nomSignature("Romain VOCI") === "Romain VOCI", "déjà juste : inchangé");
ok(nomSignature("Anne de Saint Blanquat") === "Anne DE SAINT BLANQUAT", "nom en plusieurs mots");
ok(nomSignature("Victoire") === "Victoire" && nomSignature("") === "", "un seul mot, ou rien");
ok(telSignature("06.30.76.83.81") === "06 30 76 83 81", "points → espaces");
ok(telSignature("+33 6 30 76 83 81") === "06 30 76 83 81", "+33 → 0");
ok(telSignature("0630768381") === "06 30 76 83 81", "collé → espaces");
ok(telSignature("+44 20 7946 0958") === "+44 20 7946 0958", "étranger : tel quel");
ok(signatureMail({ nom: "Marc-Antoine Voci", tel: "06.30.76.83.81" }).join("\n")
  === "Cordialement\n\nMarc-Antoine VOCI\nFrance Immeuble\n06 30 76 83 81", "le bloc complet");
ok(signatureMail({}).join("\n") === "Cordialement\n\nFrance Immeuble", "sans nom ni téléphone : pas de ligne vide");

if (ko) { console.log(`\n${ko} échec(s)`); process.exit(1); }

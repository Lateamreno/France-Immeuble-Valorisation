import { manquesDossier } from "./completude.ts";

let ko = 0;
const ok = (c: boolean, q: string) => { if (!c) ko++; console.log(`${c ? "✓" : "✗"} ${q}`); };
const base = { lots: [], parcelles: [], secteur: null, estimations: [] };
const photos = (n: number, principale = true) =>
  Array.from({ length: n }, (_, i) => ({ type: i === 0 && principale ? "Principale" : undefined }));
const de = (im: Record<string, unknown>, ph: { type?: string }[]) =>
  manquesDossier({ ...base, im, photos: ph }).filter((m) => m.cle.startsWith("photos"));

const avec = { photo_main_compressed: "storage:photos/x/a.jpg" };
ok(de(avec, photos(4)).length === 1 && de(avec, photos(4))[0].bloquant === false, "4 photos dont celle de l'immeuble : avertissement, pas de blocage (#663)");
ok(de(avec, photos(4))[0].detail.includes("peut quand même"), "l'avertissement dit que le dossier peut être généré");
ok(de(avec, photos(2))[0].bloquant === false, "la photo de l'immeuble et une autre : on peut générer");
ok(de(avec, photos(1))[0].bloquant === true, "la photo de l'immeuble seule : bloqué");
ok(de({}, photos(5, false))[0].bloquant === true, "pas de photo de l'immeuble : bloqué");
ok(de(avec, photos(8)).length === 0, "8 photos : rien à dire");
ok(de(avec, [{ type: undefined }]).length === 1 && de(avec, [{ type: undefined }])[0].bloquant === false, "photo principale hors de la liste + une photo : on peut générer");
ok(de(avec, [{ type: "Principale" }, { type: "Cadastre" }])[0].bloquant === true, "le cadastre ne compte pas comme photo");

if (ko) { console.log(`\n${ko} échec(s)`); process.exit(1); }

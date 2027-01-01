// Le bien en une ligne, sur la carte d'une proposition (MAV, 22/12/26) :
// « qu'il y ait écrit le prix du bien, le nombre de lots habitation et commerce
// avec les pictos, et le rendement actuel et potentiel avec l'occupation […]
// pour savoir de quoi il s'agit quand on les a au téléphone ».
//
// Pur : la fiche du bien et ses lots entrent, les chiffres sortent. Mêmes
// règles que le reste du BO :
//   - un lot rattaché (« Rattaché à un lot ») n'est pas un lot de plus ;
//   - caves, parkings et annexes ne se comptent pas parmi les lots ;
//   - l'occupation se lit sur les lots principaux renseignés (retour #634,
//     règle de `bo_recompute_immeuble` et de `repartitionDes`) ;
//   - le rendement potentiel = loyers potentiels ÷ (prix HAI + travaux),
//     recalculé sur le prix du jour (#659) ; l'actuel = loyers ÷ prix HAI.

import { situationLot } from "../referentiels";

/** Les destinations qui se comptent sur la carte, dans cet ordre. */
export const DESTINATIONS_FICHE = ["Logement", "Commerce", "Bureau", "Logistique"] as const;
export type DestinationFiche = (typeof DESTINATIONS_FICHE)[number];

export type FicheProposition = {
  prixHai?: number;
  lots: { destination: DestinationFiche; n: number }[];
  /** En pourcent, une décimale. */
  rentaActuelle?: number;
  rentaPotentielle?: number;
  /** En pourcent, entier. */
  occupation?: number;
};

type Doc = Record<string, unknown>;

const nb = (v: unknown): number | undefined => {
  const x = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(x) ? x : undefined;
};
const pos = (v: unknown) => {
  const x = nb(v);
  return x !== undefined && x > 0 ? x : undefined;
};
const un = (x: number) => Math.round(x * 10) / 10;

export function ficheProposition(im: Doc | null | undefined, lots: Doc[] = []): FicheProposition | undefined {
  if (!im) return undefined;
  const prix = pos(im.prix_hai);

  const compte = new Map<DestinationFiche, number>();
  let principaux = 0, occupes = 0;
  for (const l of lots) {
    const d = String(l.Destination ?? "").trim();
    if (!d || ["cave", "parking", "annexe"].includes(d.toLowerCase())) continue;
    if (situationLot(l.Type_bail) === "rattache") continue;
    const dest = (DESTINATIONS_FICHE as readonly string[]).includes(d) ? (d as DestinationFiche) : undefined;
    if (dest) compte.set(dest, (compte.get(dest) ?? 0) + 1);
    const loyer = nb(l.loyer) ?? 0;
    const inconnu = ["", "n.c."].includes(String(l.Type_bail ?? "").trim()) && !(loyer > 0);
    if (inconnu) continue;
    principaux++;
    if (situationLot(l.Type_bail) === "loue" || loyer > 0) occupes++;
  }

  const loyers = pos(im.fin_loyers_an);
  const loyersMax = pos(im.fin_loyers_an_max);
  const travaux = Math.max(0, nb(im.fin_travaux) ?? 0);
  const rentaActuelle = prix && loyers ? un((loyers / prix) * 100) : pos(im.fin_renta_ba);
  const rentaPotentielle = prix && loyersMax ? un((loyersMax / (prix + travaux)) * 100) : pos(im.fin_renta_bm) ?? rentaActuelle;
  const occupation = principaux > 0
    ? Math.round((occupes / principaux) * 100)
    : nb(im.occupation_lots) !== undefined ? Math.round(nb(im.occupation_lots)!) : undefined;

  return {
    prixHai: prix,
    lots: DESTINATIONS_FICHE.filter((d) => compte.get(d)).map((d) => ({ destination: d, n: compte.get(d)! })),
    rentaActuelle,
    rentaPotentielle,
    occupation,
  };
}

/** « 1 250 000 € » */
export const prixFiche = (n: number) => `${Math.round(n).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ")} €`;
/** « 6,5 % » */
export const pctFiche = (n: number) => `${String(un(n)).replace(".", ",")} %`;

/** Le rendement potentiel ne s'écrit à part que s'il diffère de l'actuel au dixième (#693). */
export const potentielDistinct = (f: FicheProposition) =>
  f.rentaPotentielle !== undefined && (f.rentaActuelle === undefined || un(f.rentaPotentielle) !== un(f.rentaActuelle));

/** Les noms des destinations, au singulier et au pluriel, pour le survol. */
export const NOM_DEST: Record<DestinationFiche, [string, string]> = {
  Logement: ["logement", "logements"],
  Commerce: ["commerce", "commerces"],
  Bureau: ["bureau", "bureaux"],
  Logistique: ["entrepôt", "entrepôts"],
};

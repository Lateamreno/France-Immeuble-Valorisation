/**
 * Le mandat exclusif de vente par lots (lot C, deuxième tranche).
 *
 * Un seul mandat pour tous les lots de l'immeuble, chacun à son prix (MAV,
 * 20/11 : faire signer un mandat par lot à des indivisaires serait trop
 * lourd ; Nanterre, mandat n° 2106). C'est un mandat du registre comme les
 * autres (`bo_mandat`, numéro réservé par la base) : ce module ne fait que la
 * grille de prix qu'il porte et les phrases propres à la vente par lots.
 *
 * Les honoraires sont pris sur le net vendeur (5 %, comme le mandat), à la
 * charge du vendeur : sur un lot occupé, le prix notifié au locataire est le
 * net vendeur, jamais majoré (§8.2). Si le locataire achète, aucun honoraire
 * n'est dû au titre du mandat pour ce lot ; c'est le rappel de l'article 8 bis
 * du contrat de mission (MAV, 19/12 : « un rappel dans le mandat pour que la
 * clause ne se perde pas »).
 *
 * Pur et testé. Imports relatifs : les tests tournent sous node.
 */
import type { LigneGrille } from "./estimation-decoupe";

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const N = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
};

/** Une ligne de la grille du mandat, figée sur le mandat (`grille_lots`). */
export type LigneMandatLots = {
  /** Le lot principal (« 1 ») ou l'annexe vendue seule. */
  numero: string;
  designation: string;
  /** Annexes vendues avec le lot : « cave 24 ». */
  annexes: string[];
  destination: string;
  surface: number;
  occupe: boolean;
  /** Montants en euros, honoraires TTC. 0 = prix à fixer. */
  nv: number;
  honos: number;
  hai: number;
};

export type GrilleMandat = {
  lignes: LigneMandatLots[];
  totaux: { nv: number; honos: number; hai: number };
  /** Les lots sans prix : « 3 », « cave 12 ». */
  sansPrix: string[];
  /** Taux des honoraires, en % TTC du net vendeur. */
  taux: number;
};

/** Le net vendeur d'un prix HAI au taux pris sur le net : HAI ÷ (1 + taux). */
export function netDepuisHai(hai: number, tauxPct: number): number {
  return Math.round(hai / (1 + tauxPct / 100));
}

/** La grille du mandat depuis celle de l'opération (estimation de découpe ou prix retenus). */
export function grilleMandat(lignes: LigneGrille[], tauxPct = 5): GrilleMandat {
  const out: LigneMandatLots[] = lignes.map((l) => {
    const hai = Math.max(0, Math.round(l.prixHai || 0));
    const nv = hai ? netDepuisHai(hai, tauxPct) : 0;
    return {
      numero: l.numero, designation: l.designation, annexes: [...l.annexes],
      destination: l.destination, surface: l.surface, occupe: l.occupe,
      nv, honos: hai - nv, hai,
    };
  });
  return { lignes: out, totaux: totaux(out), sansPrix: sansPrix(out), taux: tauxPct };
}

const totaux = (ls: LigneMandatLots[]) => ({
  nv: ls.reduce((t, l) => t + l.nv, 0),
  honos: ls.reduce((t, l) => t + l.honos, 0),
  hai: ls.reduce((t, l) => t + l.hai, 0),
});

const sansPrix = (ls: LigneMandatLots[]) =>
  ls.filter((l) => !l.hai).map((l) => (/^\d/.test(l.numero) ? l.numero : `${l.designation.toLowerCase()} ${l.numero}`.trim()));

/** La grille gardée sur le mandat ; `null` si le mandat n'est pas par lots. */
export function lireGrilleMandat(m: Record<string, unknown>): GrilleMandat | null {
  if (m.par_lots !== true || !Array.isArray(m.grille_lots)) return null;
  const lignes: LigneMandatLots[] = (m.grille_lots as unknown[])
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => ({
      numero: S(x.numero), designation: S(x.designation),
      annexes: Array.isArray(x.annexes) ? (x.annexes as unknown[]).map(S).filter(Boolean) : [],
      destination: S(x.destination), surface: N(x.surface) ?? 0, occupe: x.occupe === true,
      nv: N(x.nv) ?? 0, honos: N(x.honos) ?? 0, hai: N(x.hai) ?? 0,
    }));
  return { lignes, totaux: totaux(lignes), sansPrix: sansPrix(lignes), taux: N(m.honos_taux) ?? 5 };
}

/** Le libellé d'une ligne : « Lot 1 — T3, 1er étage + cave 24 ». */
export function libelleLigne(l: LigneMandatLots): string {
  const tete = /^\d/.test(l.numero) ? `Lot ${l.numero} — ${l.designation}` : `${l.designation}${l.numero ? ` ${l.numero}` : ""}`;
  return l.annexes.length ? `${tete} + ${l.annexes.join(" + ")}` : tete;
}

/** Les lignes de la grille par page du mandat (la première page porte l'en-tête de l'annexe). */
export const LIGNES_PREMIERE = 26;
export const LIGNES_SUITE = 32;
export function pagesGrilleMandat<T>(lignes: T[]): T[][] {
  if (lignes.length <= LIGNES_PREMIERE) return [lignes];
  const pages: T[][] = [lignes.slice(0, LIGNES_PREMIERE)];
  for (let i = LIGNES_PREMIERE; i < lignes.length; i += LIGNES_SUITE) pages.push(lignes.slice(i, i + LIGNES_SUITE));
  return pages;
}

/* ------------------------------------------------------------------ */
/* Les phrases du mandat par lots                                       */
/* ------------------------------------------------------------------ */

/** Ajouté à la désignation : la mise en copropriété et la vente lot par lot. */
export function paragrapheParLots(g: GrilleMandat): string {
  const n = g.lignes.length;
  const occ = g.lignes.filter((l) => l.occupe).length;
  return (
    "Le Mandant entend placer l'immeuble sous le régime de la copropriété et le <b>vendre lot par lot</b>. "
    + `La vente porte sur <b>${n} unité${n > 1 ? "s" : ""} de vente</b>${occ ? `, dont ${occ} occupée${occ > 1 ? "s" : ""}` : ""}, `
    + "désignées à la grille des prix annexée au présent mandat, dont elle fait partie intégrante. "
    + "Leur numérotation et leurs tantièmes définitifs résulteront de l'état descriptif de division ; "
    + "la correspondance sera constatée par avenant, sans modification des prix."
  );
}

/** La clause qui suit les vignettes de prix : prix par lot, honoraires par acte, locataires, article 8 bis. */
export function noteParLots(g: GrilleMandat): string {
  const occ = g.lignes.some((l) => l.occupe);
  return (
    "Chaque lot est vendu à son prix, selon la grille annexée ; une offre peut porter sur plusieurs lots. "
    + "Les honoraires, à la charge du vendeur, sont dus lot par lot et payables au comptant à la signature de chaque acte authentique, "
    + "par prélèvement sur le prix entre les mains du notaire. "
    + (occ
      ? "Pour tout lot occupé, le prix notifié au locataire titulaire d'un droit de préemption ou de préférence est le prix net vendeur, "
        + "non majoré d'honoraires. <b>Si un lot est acquis par son locataire en place, aucun honoraire n'est dû au titre du présent mandat "
        + "pour ce lot</b> ; seule s'applique, le cas échéant, la rémunération de l'article 8 bis du contrat de mission de structuration conclu "
        + "entre les parties. "
      : "")
    + "Le prix d'un lot peut être modifié par avenant."
  );
}

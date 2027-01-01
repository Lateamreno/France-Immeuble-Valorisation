/**
 * Le bloc « La copropriété » de la page État financier (cadrage du 11/12, MAV :
 * « un bloc sur la page État financier, pas une page à part, pour un lot
 * comme pour un immeuble »). Pur et testé. La page Copropriété détaillée ne
 * sort que si des travaux votés ou un résumé d'AG sont saisis (`pageCopro`).
 */
import { aUneCopro, chargesAnnuelles, coproDe } from "./lot-copro";
import { lotsCoproDuBien, tantiemesDuBien } from "./lots-copro";

export type CaseCopro = { cle: string; libelle: string; valeur: string; sous?: string };

const nb = (v: number) => v.toLocaleString("fr-FR").replace(/\s/g, "\u00a0");
const eur = (v: number) => `${nb(Math.round(v))}\u00a0€`;

export function blocCopro(im: Record<string, unknown>, lots: Record<string, unknown>[] = []): CaseCopro[] {
  if (!aUneCopro(im)) return [];
  const c = coproDe(im);
  const td = tantiemesDuBien(lotsCoproDuBien(im, lots), c.tantiemes_base);
  const vendus = td.total;
  const annee = chargesAnnuelles(c);
  /* MAV, 16/12 : la procédure ne s'imprime que si la case est cochée. */
  const procedure = c.procedure_imprimer === true ? ((c.procedure ?? "").trim() || "Aucune") : "";
  const cases: (CaseCopro | null)[] = [
    c.lots_total ? { cle: "lots", libelle: "Copropriété", valeur: `${nb(c.lots_total)} lots`, sous: c.lots_principaux ? `dont ${nb(c.lots_principaux)} principaux` : undefined } : null,
    vendus ? { cle: "tantiemes", libelle: "Tantièmes", valeur: `${nb(vendus)}${td.sur ? ` / ${nb(td.sur)}` : ""}` } : null,
    c.charges_trimestre ? { cle: "appel", libelle: "Appel de fonds", valeur: eur(c.charges_trimestre), sous: annee ? `par trimestre, soit ${eur(annee)}\u00a0par\u00a0an` : "par trimestre" } : null,
    c.coproprietaires ? { cle: "coproprietaires", libelle: "Copropriétaires", valeur: nb(c.coproprietaires) } : null,
    c.syndic ? { cle: "syndic", libelle: "Syndic", valeur: c.syndic, sous: c.immatriculation ? `immatriculée ${c.immatriculation}` : undefined } : null,
    procedure ? { cle: "procedure", libelle: "Procédure en cours", valeur: procedure } : null,
  ];
  return cases.filter((x): x is CaseCopro => !!x).slice(0, 5);
}

/** La page Copropriété détaillée : seulement si des travaux votés ou l'AG ont quelque chose à dire. */
export function pageCopro(im: Record<string, unknown>): boolean {
  if (!aUneCopro(im)) return false;
  const c = coproDe(im);
  return (c.travaux ?? []).some((t) => (t.libelle ?? "").trim()) || !!(c.resume ?? "").trim() || !!(c.a_prevoir ?? "").trim();
}

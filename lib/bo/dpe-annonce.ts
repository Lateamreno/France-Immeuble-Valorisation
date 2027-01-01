/**
 * Le DPE de la case « DPE » des annonces SeLoger et Leboncoin (MAV, 09/12).
 *
 * Par défaut la case reste VIDE : un immeuble a un DPE par logement, et
 * SeLoger (08/12) veut « lettre + valeur, soit rien » — pour un immeuble à
 * plusieurs DPE, rien. Le texte de l'annonce détaille le DPE de chaque lot.
 *
 * L'agent peut la remplir lui-même, bien par bien, quand il a un DPE qui vaut
 * pour tout le bien (DPE collectif, ou un bien qui n'a qu'un logement) : la
 * lettre ET la valeur, pour l'énergie, et s'il le veut pour le GES. Une paire
 * incomplète ne part pas. Rien n'est calculé d'office à partir des lots : une
 * moyenne de DPE n'est pas un DPE, et la lettre d'une annonce engage l'agence.
 *
 * Pur, sans réseau (testé dans dpe-annonce.test.mts).
 */

export type DpeAnnonce = {
  /** Classe énergie, A à G. */
  classe?: string;
  /** Consommation d'énergie primaire, kWh/m²/an. */
  conso?: number;
  /** Classe climat (GES), A à G. */
  ges_classe?: string;
  /** Émissions, kg CO2/m²/an. */
  ges?: number;
  /** Dépenses annuelles d'énergie estimées par le DPE, € par an (MAV, 29/12) :
   *  mention obligatoire de toute annonce de logement, et deux champs chez
   *  SeLoger comme chez Leboncoin. Avec l'année des prix de référence. */
  cout_min?: number;
  cout_max?: number;
  cout_annee?: number;
};

const LETTRES = ["A", "B", "C", "D", "E", "F", "G"];

const lettre = (v: unknown) => {
  const s = typeof v === "string" ? v.trim().toUpperCase() : "";
  return LETTRES.includes(s) ? s : undefined;
};
const valeur = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n >= 0 && n < 10000 ? Math.round(n * 10) / 10 : undefined;
};

export type DpeLu = {
  energie?: { classe: string; conso: number };
  ges?: { classe: string; valeur: number };
  couts?: { min: number; max: number; annee: number };
  /** Ce qui manque pour qu'une paire parte (affiché à l'agent). */
  incomplet: string[];
};

/** Lit ce que l'agent a saisi : seules les paires complètes partent. */
export function lireDpeAnnonce(d: unknown): DpeLu {
  const o = (d && typeof d === "object" ? d : {}) as Record<string, unknown>;
  const out: DpeLu = { incomplet: [] };
  const c = lettre(o.classe), v = valeur(o.conso);
  if (c && v !== undefined) out.energie = { classe: c, conso: v };
  else if (c || v !== undefined) out.incomplet.push(c ? "la consommation (kWh/m²/an) qui va avec la lettre DPE" : "la lettre DPE qui va avec la consommation");
  const gc = lettre(o.ges_classe), gv = valeur(o.ges);
  if (gc && gv !== undefined) {
    /* Pas de GES sans DPE : les portails le rangent dans le même bloc. */
    if (out.energie) out.ges = { classe: gc, valeur: gv };
    else out.incomplet.push("le DPE (lettre et consommation), sans lequel le GES ne part pas");
  } else if (gc || gv !== undefined) {
    out.incomplet.push(gc ? "les émissions (kg CO2/m²/an) qui vont avec la lettre GES" : "la lettre GES qui va avec les émissions");
  }
  const euros = (x: unknown) => {
    const n = typeof x === "number" ? x : typeof x === "string" && x.trim() ? Number(x.replace(/\s/g, "").replace(",", ".")) : NaN;
    return Number.isFinite(n) && n >= 0 && n < 1_000_000 ? Math.round(n) : undefined;
  };
  const mi = euros(o.cout_min), ma = euros(o.cout_max);
  const an = typeof o.cout_annee === "number" || typeof o.cout_annee === "string" ? Number(o.cout_annee) : NaN;
  const annee = Number.isInteger(an) && an >= 2015 && an <= 2100 ? an : undefined;
  if (mi !== undefined && ma !== undefined && annee !== undefined && mi <= ma) {
    if (out.energie) out.couts = { min: mi, max: ma, annee };
    else out.incomplet.push("le DPE (lettre et consommation), sans lequel les dépenses d'énergie ne partent pas");
  } else if (mi !== undefined || ma !== undefined || annee !== undefined) {
    out.incomplet.push(mi !== undefined && ma !== undefined && mi > ma ? "des dépenses d'énergie dans l'ordre (le minimum avant le maximum)" : "les dépenses d'énergie complètes (minimum, maximum et année des prix)");
  }
  return out;
}

/** `data.energy` de SeLoger, ou rien. */
export function energieSeLoger(d: DpeLu): Record<string, unknown> | undefined {
  if (!d.energie) return undefined;
  return {
    countrySpecific: {
      fr: {
        energyCertificate: {
          certificateType: "DPE_V07_2021",
          efficiencyClass: d.energie.classe,
          overallEnergyNeed: d.energie.conso,
          ...(d.ges ? { GHGEmissionClass: d.ges.classe, GHGEmission: d.ges.valeur } : {}),
          ...(d.couts ? { energyConsumptionCostMin: d.couts.min, energyConsumptionCostMax: d.couts.max, yearOfConsumptionCostEstimation: d.couts.annee } : {}),
        },
      },
    },
  };
}

/** `real_estate.energy_performance_diagnostic` de Leboncoin, ou rien. */
export function energieLeboncoin(d: DpeLu): Record<string, unknown> | undefined {
  if (!d.energie) return undefined;
  return {
    energy_rate_label: d.energie.classe,
    energy_rate_value: d.energie.conso,
    is_dpe_subject: true,
    ...(d.ges ? { ges_label: d.ges.classe, ges_value: d.ges.valeur } : {}),
    ...(d.couts ? { annual_energy_budget_min: d.couts.min, annual_energy_budget_max: d.couts.max, annual_energy_budget_year: d.couts.annee } : {}),
  };
}

/** La ligne « DPE » de « Ce qui partira ». */
export function resumeDpe(d: DpeLu): string {
  if (!d.energie) return "Case vide (le texte détaille le DPE de chaque lot)";
  return `${d.energie.classe} (${d.energie.conso} kWh/m²/an)${d.ges ? ` · GES ${d.ges.classe} (${d.ges.valeur} kg CO2/m²/an)` : ""}${d.couts ? ` · dépenses d'énergie ${milliers(d.couts.min)} à ${milliers(d.couts.max)} €/an (prix ${d.couts.annee})` : ""}`;
}

const milliers = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** La mention que la loi impose dans une annonce de logement (décret
 *  2020-1609) : les dépenses annuelles d'énergie estimées par le DPE. */
export function mentionDepensesEnergie(d: DpeLu): string | undefined {
  if (!d.couts) return undefined;
  return `Montant estimé des dépenses annuelles d'énergie pour un usage standard : entre ${milliers(d.couts.min)} € et ${milliers(d.couts.max)} € par an. Prix moyens des énergies indexés au 1er janvier ${d.couts.annee} (abonnements compris).`;
}

/* ------------------------------------------------- Moyenne des logements */
/* MAV, 15/12 : « quand j'ai les DPE des logements tu fais une moyenne […] et
   un kWh/m²/an moyen ; si tu veux pas me mettre direct ce truc là tu me mets
   directement le calcul juste en dessous ». Le calcul est PROPOSÉ sous la case,
   un clic le reprend : rien n'est écrit d'office (la lettre d'une annonce
   engage l'agence).
   Le BO n'a que la LETTRE de chaque logement, pas sa consommation : chaque
   lettre vaut le milieu de sa classe (seuils d'énergie primaire du DPE 2021),
   pondéré par la surface. La lettre de l'immeuble se relit sur la moyenne. */

/** Bornes hautes des classes, kWh/m²/an (énergie primaire, DPE 2021). */
const SEUILS: [string, number][] = [["A", 70], ["B", 110], ["C", 180], ["D", 250], ["E", 330], ["F", 420]];
/** La valeur retenue pour une lettre : le milieu de sa classe ; G (420 et plus) vaut 470. */
export const MILIEU_CLASSE: Record<string, number> = { A: 35, B: 90, C: 145, D: 215, E: 290, F: 375, G: 470 };

export function classeDeConso(kwh: number): string {
  for (const [l, max] of SEUILS) if (kwh <= max) return l;
  return "G";
}

export type LotPourDpe = { type_lot: string; dpe_lot?: string; surface_m2?: number; surface_carrez?: number };

export type DpeMoyen = {
  classe: string;
  conso: number;
  /** Logements comptés (lettre et surface connues). */
  logements: number;
  surface: number;
  /** Par lettre : nombre de logements et surface. */
  detail: { lettre: string; n: number; surface: number }[];
  /** Logements écartés : sans lettre, ou sans surface. */
  sansLettre: number;
  sansSurface: number;
};

/** La moyenne des DPE des logements, pondérée par la surface ; rien sans logement noté. */
export function dpeMoyenDesLots(lots: LotPourDpe[]): DpeMoyen | undefined {
  const logements = lots.filter((l) => l.type_lot.startsWith("habitation_"));
  const detail = new Map<string, { n: number; surface: number }>();
  let sansLettre = 0, sansSurface = 0, surface = 0, energie = 0;
  for (const l of logements) {
    const c = lettre(l.dpe_lot);
    if (!c) { sansLettre++; continue; }
    const s = l.surface_carrez ?? l.surface_m2;
    if (!s || !(s > 0)) { sansSurface++; continue; }
    surface += s; energie += s * MILIEU_CLASSE[c];
    const d = detail.get(c) ?? { n: 0, surface: 0 };
    d.n++; d.surface += s; detail.set(c, d);
  }
  if (!surface) return undefined;
  const conso = Math.round(energie / surface);
  return {
    classe: classeDeConso(conso), conso,
    logements: [...detail.values()].reduce((t, d) => t + d.n, 0),
    surface: Math.round(surface * 10) / 10,
    detail: [...detail.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([l, d]) => ({ lettre: l, n: d.n, surface: Math.round(d.surface * 10) / 10 })),
    sansLettre, sansSurface,
  };
}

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
  };
}

/** La ligne « DPE » de « Ce qui partira ». */
export function resumeDpe(d: DpeLu): string {
  if (!d.energie) return "Case vide (le texte détaille le DPE de chaque lot)";
  return `${d.energie.classe} (${d.energie.conso} kWh/m²/an)${d.ges ? ` · GES ${d.ges.classe} (${d.ges.valeur} kg CO2/m²/an)` : ""}`;
}

// Les documents de l'opération de découpe (lot C), côté serveur : ce que le
// contrat de mission et les courriers aux locataires lisent de la fiche.
// Les textes eux-mêmes sont purs (contrat-mission.ts, courrier-locataires.ts).
import type { BienData } from "@/lib/bubble/server";
import { lireMandants, type Mandant } from "@/lib/mandat";
import { MANDATAIRE, MEDIATEUR } from "./mandat-doc";
import {
  calculerEstimationDecoupe, grilleDepuisRetenus, lireGardee, lireReglages, type LigneGrille,
} from "./estimation-decoupe";
import type { EntreeContrat } from "./contrat-mission";
import { grilleMandat, lireGrilleMandat } from "./mandat-lots";
import { offresDuBien } from "./offre-locataire";
import { comparatif, lireDevisOperation, prevuDesFrais } from "./devis-operation";
import type { ReglagesCourrier } from "./courrier-locataires";

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

/** Une adresse Bubble est `{address, lat, lng}` : on n'en garde que le libellé. */
const texteGeo = (v: unknown) =>
  typeof v === "string" ? v.trim() : v && typeof v === "object" && "address" in v ? S((v as { address?: unknown }).address) : "";

/** Le mandat qui fait foi pour les parties : en cours d'abord, puis le plus récent. */
export function mandatDeReference(b: BienData): Record<string, unknown> | undefined {
  const ms = [...b.mandats].filter((m) => !/annul/i.test(S(m.Statut)));
  return ms.find((m) => /en cours/i.test(S(m.Statut))) ?? ms[0];
}

/** Les clients du contrat : les mandants du mandat de référence, sinon les propriétaires de la fiche. */
export function mandantsDeLOperation(b: BienData): Mandant[] {
  const m = mandatDeReference(b);
  const ms = m ? lireMandants(m).filter((x) => S(x.nom) || S(x.prenom) || S(x.societe?.nom)) : [];
  if (ms.length) return ms;
  return b.proprietaires.map((c, i) => {
    const civ = S(c["Civilité"]);
    const societe = S(c.entreprise_nom);
    return {
      uid: `p${i}`, contactId: S(c._id),
      qualite: civ === "Monsieur" || civ === "Madame" ? civ : undefined,
      prenom: S(c["prénom"]) || undefined, nom: S(c.nom) || undefined,
      dateNaissance: S(c.date_naissance).slice(0, 10) || undefined,
      lieuNaissance: texteGeo(c.lieu_naissance_geo) || undefined,
      adresse: texteGeo(c.adresse_geo) || undefined,
      personne: societe && !S(c.nom) ? "morale" : "physique",
      societe: societe ? { nom: societe, siege: texteGeo(c.entreprise_siege_geo) || undefined } : undefined,
    } satisfies Mandant;
  });
}

/** La grille de l'opération : celle de la dernière estimation de découpe, sinon l'état locatif sans prix. */
export function grilleDeLOperation(b: BienData): { lignes: LigneGrille[]; gardee: boolean } {
  const g = lireGardee(b.im.estimation_decoupe);
  if (g) return { lignes: g.lignes, gardee: true };
  return { lignes: grilleDepuisRetenus(b.lots), gardee: false };
}

export function entreeContrat(b: BienData): EntreeContrat {
  const im = b.im;
  const { lignes } = grilleDeLOperation(b);
  const g = lireGardee(im.estimation_decoupe);
  const { frais, formules } = lireReglages(g);
  const e = calculerEstimationDecoupe({ lignes, bloc: { hai: 0, nv: 0 }, frais, formules });
  const principales = lignes.filter((l) => !l.annexeSeule);
  const m = mandatDeReference(b);
  return {
    mandants: mandantsDeLOperation(b),
    immeuble: {
      rue: [S(im.adresse_numero_rue), S(im.adresse_rue)].filter(Boolean).join(", "),
      cp: S(im.adresse_zipcode), ville: S(im.adresse_ville),
      cadastre: S(m?.ref_cadastre) || undefined,
      surface: e.surface || undefined,
      logements: principales.filter((l) => l.destination === "Logement").length,
      commerces: principales.filter((l) => l.destination === "Commerce" || l.destination === "Bureau").length,
      autres: principales.filter((l) => !["Logement", "Commerce", "Bureau"].includes(l.destination)).length,
      occupes: e.occupes, libres: e.libres,
    },
    formules, frais: e.frais, totalFrais: e.totalFrais,
    tauxVente: formules.tauxForfait, tauxLocataire: 4,
    prestataire: MANDATAIRE, mediateur: MEDIATEUR,
  };
}

/** Les réglages des courriers aux locataires, gardés sur la fiche (`courrier_locataires`). */
export function reglagesCourrier(im: Record<string, unknown>): ReglagesCourrier {
  const r = im.courrier_locataires;
  if (!r || typeof r !== "object") return {};
  const o = r as Record<string, unknown>;
  const inter = (v: unknown) => {
    if (!v || typeof v !== "object") return undefined;
    const x = v as Record<string, unknown>;
    return { nom: S(x.nom) || undefined, tel: S(x.tel) || undefined, email: S(x.email) || undefined };
  };
  return { intro: S(o.intro) || undefined, geometre: inter(o.geometre), diagnostiqueur: inter(o.diagnostiqueur), prixIndicatif: o.prixIndicatif === true };
}

/**
 * La grille du mandat par lots, tirée de celle de l'opération : prix HAI de
 * l'estimation de découpe (sinon les prix retenus), ventilés au taux de vente
 * de ses réglages (5 % du net vendeur par défaut).
 */
export function grilleMandatDeLOperation(b: BienData) {
  const { lignes } = grilleDeLOperation(b);
  const { formules } = lireReglages(lireGardee(b.im.estimation_decoupe));
  return grilleMandat(lignes, formules.tauxForfait || 5);
}

/**
 * Le mandat par lots tel qu'il serait créé aujourd'hui, en mémoire : pour
 * l'aperçu (rien n'est écrit, aucun numéro n'est consommé) et comme base de
 * la création. Conditions reprises du mandat de référence de l'immeuble
 * (durées, cadastre, publication), exclusif par défaut, charge vendeur.
 */
export function mandatParLotsEnMemoire(b: BienData): Record<string, unknown> {
  const ref = mandatDeReference(b) ?? {};
  const g = grilleMandatDeLOperation(b);
  const reprise = (k: string) => (ref[k] === undefined || ref[k] === null || ref[k] === "" ? undefined : ref[k]);
  return {
    Type: "Vente",
    Type_exclu: "Exclusif",
    par_lots: true,
    grille_lots: g.lignes,
    prix_nv: g.totaux.nv, honos_ttc: g.totaux.honos, prix_hai: g.totaux.hai, honos_taux: g.taux,
    Charge_hono: "Vendeur",
    "durée_tot_month": reprise("durée_tot_month") ?? 12,
    "durée_irrevoc_days": reprise("durée_irrevoc_days") ?? 90,
    "durée_exclu_jours": reprise("durée_exclu_jours") ?? 90,
    ref_cadastre: reprise("ref_cadastre"),
    surface_terrain: reprise("surface_terrain"),
    justif_propriete: reprise("justif_propriete"),
    publication_web_yn: reprise("publication_web_yn"),
    date_effet: new Date().toISOString(),
  };
}

/**
 * Les offres de vente aux locataires de l'immeuble (lot C) : une ligne par
 * lot principal occupé, prix du mandat par lots en cours quand il existe.
 */
export function offresDeLOperation(b: BienData, aujourdHui = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" })) {
  const { lignes } = grilleDeLOperation(b);
  const { formules } = lireReglages(lireGardee(b.im.estimation_decoupe));
  const ml = [...b.mandats]
    .filter((m) => m.par_lots === true && !/annul|expir/i.test(S(m.Statut)))
    .sort((a, c) => S(c["Created Date"]).localeCompare(S(a["Created Date"])))[0];
  const g = ml ? lireGrilleMandat(ml) : null;
  return offresDuBien({
    unites: lignes,
    mandat: g?.lignes.map((l) => ({ numero: l.numero, nv: l.nv, annexes: l.annexes })),
    tauxVente: formules.tauxForfait || 5,
    lots: b.lots,
    locataires: b.locataires,
    suivis: b.im.offres_locataires,
    aujourdHui,
    offresTiers: b.offresTiers,
  });
}

/**
 * Le comparatif des devis de l'opération (lot C) : les consultations de la
 * fiche, comparées au budget des frais de l'estimation de découpe — ses
 * réglages enregistrés, sinon les fourchettes par défaut.
 */
export function comparatifDeLOperation(b: BienData) {
  const d = lireDevisOperation(b.im.devis_operation);
  const e = entreeContrat(b);
  return {
    d,
    cp: comparatif(d, prevuDesFrais(e.frais)),
    budgetDeLEstimation: !!lireGardee(b.im.estimation_decoupe),
    lots: e.immeuble.logements + e.immeuble.commerces + e.immeuble.autres,
  };
}

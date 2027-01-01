/**
 * Les pages qu'un bien en copropriété ajoute au dossier de présentation
 * (étape 1 du cadrage du 20/11/26, CLAUDE.md §7.11) : le bail, le locataire
 * et les chiffres, la copropriété.
 *
 * Trois règles tenues ici, pas dans la mise en page :
 *  - une ligne vide ne s'imprime pas (MAV : « je ne suis pas sûr d'avoir
 *    toutes les infos dès le début ») ; une page sans ligne non plus ;
 *  - le locataire n'est nommé — enseigne, société, chiffre d'affaires — que
 *    si l'agent l'a choisi en fabriquant le dossier ;
 *  - le dirigeant et la note interne ne sortent jamais du BO (§8.3).
 */
import {
  aUneCopro, bailLocalDe, chargesAnnuelles, coproDe, emplacementCommerceDe, enCopropriete, estBailCommercial,
  etatLocatifDuLot, locataireLocalDe, reperesBail, type Echeance,
} from "./lot-copro";
import { pageCopro } from "./dossier-copro";
import { lotsCoproDuBien, tantiemesDuBien } from "./lots-copro";

export type Ligne = [string, string];

export type PagesLot = {


  bail?: {
    frise?: { effet: string; echeances: Echeance[]; avancement: number };
    lignes: Ligne[];
    quiPaie: Ligne[];
    aSavoir: string[];
  };
  locataire?: { nomme: boolean; lignes: Ligne[]; chiffres: { valeur: string; libelle: string }[]; lecture: Ligne[] };
  copro?: {
    /** Un immeuble entier en copropriété : « les lots vendus », pas « le lot ». */
    immeuble?: boolean;
    lignes: Ligne[];
    lot: Ligne[];
    travaux: { libelle: string; montant: string; part: string; appels: string; charge: string }[];
    assemblee?: string;
    resume?: string;
    aPrevoir?: string;
  };
  /** L'emplacement commercial : sur la page du locataire quand elle existe,
   *  sinon sur sa propre page — la page Copropriété, pleine, débordait. */
  emplacement?: Ligne[];
};

const eur = (n?: number) => (n === undefined ? "" : `${Math.round(n).toLocaleString("fr-FR").replace(/[  ]/g, " ")} €`);
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const enLettres = (iso?: string) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "";
  const j = Number(iso.slice(8, 10));
  return `${j === 1 ? "1ᵉʳ" : j} ${MOIS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
};
const moisAnnee = (iso?: string) => (iso && /^\d{4}-\d{2}/.test(iso) ? `${MOIS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : "");
const pct = (n: number, d: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: 2 })} %`;
const garder = (l: [string, string | undefined | false][]) => l.filter((x): x is Ligne => typeof x[1] === "string" && x[1].trim() !== "");
const anneesDepuis = (iso: string, auj: Date) => {
  const a = auj.getUTCFullYear() - Number(iso.slice(0, 4)) - (auj.toISOString().slice(5, 10) < iso.slice(5, 10) ? 1 : 0);
  return a >= 1 ? `plus de ${a} an${a > 1 ? "s" : ""}` : "moins d'un an";
};

export function pagesLot(
  b: { im: Record<string, unknown>; lots: Record<string, unknown>[]; baux: Record<string, unknown>[]; locataires: Record<string, unknown>[] },
  o: { prixHai?: number; nommerLocataire?: boolean; aujourdHui: Date },
): PagesLot | null {
  const im = b.im;
  /* Un immeuble entier en copropriété (cadrage du 11/12) n'a que la page
     Copropriété : ni bail, ni locataire, ni emplacement de lot. */
  if (!aUneCopro(im)) return null;
  const seulementCopro = !enCopropriete(im);
  const el = etatLocatifDuLot(b);
  const bail = bailLocalDe(im);
  const loc = locataireLocalDe(im);
  const copro = coproDe(im);
  const emp = emplacementCommerceDe(im);
  const commercial = estBailCommercial(el.typeBail);
  const r = reperesBail({
    loyerAnnuel: el.loyerAnnuel, prixHai: o.prixHai, surface: el.surface,
    effet: commercial || bail.fin ? el.effet : undefined, bail, locataire: loc, aujourdHui: o.aujourdHui,
  });
  const out: PagesLot = {};
  const loue = !!el.loyerAnnuel;

  /* --- Le bail : seulement si le local est loué --- */
  if (loue && !seulementCopro) {
    const aSavoir: string[] = [];
    if (commercial && r.prochaineEcheance && r.congeAvant) {
      aSavoir.push(`Le locataire peut donner congé pour le ${enLettres(r.prochaineEcheance)}, en prévenant au plus tard le ${enLettres(r.congeAvant)}.`);
    }
    if (bail.droit_preference) aSavoir.push("Le locataire dispose d'un droit de préférence : la vente lui est proposée en premier, au même prix.");
    if (bail.tva) aSavoir.push("Le loyer est soumis à la TVA.");
    out.bail = {
      frise: r.echeances.length && r.avancement !== undefined && el.effet ? { effet: el.effet, echeances: r.echeances, avancement: r.avancement } : undefined,
      lignes: garder([
        ["Type", commercial ? "Commercial 3/6/9" : el.typeBail && !["Vide", "n.c."].includes(el.typeBail) ? el.typeBail : ""],
        ["Signé le", enLettres(bail.signe_le)],
        ["Date d'effet", enLettres(el.effet)],
        ["Prochaine échéance", enLettres(r.prochaineEcheance)],
        ["Durée ferme restante", r.dureeFerme],
        ["Loyer annuel HT HC", eur(el.loyerAnnuel)],
        ["Loyer à la signature", el.loyerInitial ? eur(el.loyerInitial * 12) : ""],
        ["Indexation", [el.indice, r.prochaineRevision ? `prochaine révision le ${enLettres(r.prochaineRevision)}` : ""].filter(Boolean).join(", ")],
        ["Dépôt de garantie", eur(el.depot)],
        ["Autre garantie", bail.garantie],
        ["Destination", bail.destination],
        ["Cession, sous-location", bail.cession],
        /* MAV, 16/12 : imprimé seulement si la case est cochée. */
        ["Impayés, procédure", bail.impayes_imprimer === true ? (bail.impayes?.trim() || "Aucun") : ""],
      ]),
      quiPaie: garder([
        ["Taxe foncière", bail.taxe_fonciere],
        ["Charges de copropriété", bail.charges_copro],
        ["Gros travaux", bail.gros_travaux],
      ]),
      aSavoir,
    };

    /* --- Le locataire et les chiffres --- */
    const nomme = o.nommerLocataire === true;
    const entree = loc.entree || el.effet;
    const profil = loc.etablissements === undefined ? "" : loc.etablissements <= 1 ? "Indépendant, 1 établissement" : `${loc.etablissements} établissements`;
    const lignes = nomme
      ? garder([
          ["Enseigne", loc.enseigne],
          ["Société", loc.societe],
          ["Activité", loc.activite],
          ["Créée en", loc.creee_le?.slice(0, 4)],
          ["Dans les lieux depuis", entree ? `${moisAnnee(entree)} · ${anneesDepuis(entree, o.aujourdHui)}` : ""],
          ["Profil", profil],
          [loc.ca && loc.ca_annee ? `Chiffre d'affaires ${loc.ca_annee}` : "Chiffre d'affaires", loc.ca ? `${eur(loc.ca)} (comptes publiés)` : ""],
          ["Taux d'effort", r.tauxEffort !== undefined ? `${pct(r.tauxEffort, 1)} du chiffre d'affaires` : ""],
        ])
      : garder([
          ["Activité", loc.activite],
          ["Exploitant", loc.creee_le ? `Société créée en ${loc.creee_le.slice(0, 4)}` : ""],
          ["Dans les lieux depuis", entree ? `${moisAnnee(entree)} · ${anneesDepuis(entree, o.aujourdHui)}` : ""],
          ["Profil", profil],
          ["Chiffre d'affaires", loc.ca || loc.ca_declare ? "Communiqué sur demande" : ""],
        ]);
    const chiffres = [
      r.rendement !== undefined ? { valeur: pct(r.rendement, 2), libelle: "rendement brut" } : null,
      r.loyerM2 !== undefined ? { valeur: `${r.loyerM2.toLocaleString("fr-FR").replace(/[  ]/g, " ")} €`, libelle: "loyer par m² et par an" } : null,
      r.prixM2 !== undefined ? { valeur: `${r.prixM2.toLocaleString("fr-FR").replace(/[  ]/g, " ")} €`, libelle: "prix par m²" } : null,
    ].filter((x): x is { valeur: string; libelle: string } => !!x);
    const reste = [bail.taxe_fonciere, bail.charges_copro, bail.gros_travaux].some(Boolean)
      ? ([["Taxe foncière", bail.taxe_fonciere], ["Charges de copropriété", bail.charges_copro], ["Gros travaux", bail.gros_travaux]] as const)
          .filter(([, q]) => q === "Le bailleur").map(([k]) => k.toLowerCase())
      : null;
    const lecture = garder([
      ["Prochaine révision", enLettres(r.prochaineRevision)],
      ["Reste à la charge du bailleur", reste === null ? "" : reste.length ? reste.join(", ") : "rien, hors vacance"],
    ]);
    if (lignes.length || chiffres.length) out.locataire = { nomme, lignes, chiffres, lecture };
  }

  /* --- La copropriété --- */
  const annee = chargesAnnuelles(copro);
  const lignesCopro = garder([
    ["Nombre de lots", copro.lots_total ? `${copro.lots_total}${copro.lots_principaux ? `, dont ${copro.lots_principaux} principaux` : ""}` : ""],
    ["Syndic", copro.syndic],
    ["Immatriculation", copro.immatriculation],
    ["Règlement", copro.reglement],
    ["Procédure en cours", copro.procedure_imprimer === true ? (copro.procedure?.trim() || "Aucune") : ""],
    ["Chauffage, eau", copro.chauffage],
    ["Fonds de travaux", copro.fonds_travaux ? `${eur(copro.fonds_travaux)}${copro.fonds_travaux_au ? ` au ${enLettres(copro.fonds_travaux_au)}` : ""}` : ""],
  ]);
  /* Une ligne par lot de copropriété : deux lots sous un même bail gardent
     chacun leurs tantièmes (MAV, 20/11). */
  const nb = (n: number) => n.toLocaleString("fr-FR").replace(/\s/g, " ");
  /* Lots de copro et tantièmes : ceux de l'état locatif (lot ou parties), complétés par la page (#675). */
  const lotsCopro = lotsCoproDuBien(im, b.lots);
  const td = tantiemesDuBien(lotsCopro, copro.tantiemes_base);
  const sur = (t: number, base?: number) => `${nb(t)}${(base ?? td.sur) ? ` / ${nb((base ?? td.sur)!)}` : ""}`;
  const vendus = td.total;
  const lotsVendus: [string, string][] = lotsCopro.map((l) => [
    [l.numero ? `Lot n° ${l.numero}` : "Lot", l.designation].filter(Boolean).join(" — "),
    lotsCopro.length > 1 && l.tantiemes ? `${sur(l.tantiemes, l.sur ?? copro.tantiemes_base)} tantièmes` : "compris dans la vente",
  ]);
  const lot = garder([
    ...lotsVendus,
    [lotsVendus.length > 1 ? "Tantièmes, ensemble" : "Tantièmes généraux", vendus ? sur(vendus) : ""],
    ["Charges", copro.charges_trimestre ? `${eur(copro.charges_trimestre)} par trimestre · ${eur(annee)} par an` : ""],
    ["dont récupérables", copro.charges_recuperables ? `${eur(copro.charges_recuperables)} par an` : ""],
    [seulementCopro ? "Fonds de travaux, part des lots" : "Fonds de travaux, part du lot", copro.fonds_travaux_lot ? `${eur(copro.fonds_travaux_lot)} par an` : ""],
    ["Usage permis", copro.usage],
  ]);
  const travaux = (copro.travaux ?? []).filter((t) => (t.libelle ?? "").trim()).map((t) => ({
    libelle: t.libelle.trim(), montant: eur(t.montant), part: eur(t.part), appels: t.appels ?? "", charge: t.charge ?? "",
  }));
  /* MAV, 16/12 : des dix champs de l'ancien onglet « Emplacement
     commercial », seule la qualité de l'emplacement reste. Les autres ne se
     saisissent plus : ils ne s'impriment plus, même gardés sur une fiche. */
  const emplacement = garder([
    ["Qualité de l'emplacement", emp.qualite],
  ]);
  if (emplacement.length && !seulementCopro) out.emplacement = emplacement;
  /* Cadrage du 11/12 : l'essentiel de la copropriété va en bloc sur la page
     État financier (`blocCopro`) ; la page détaillée ne sort que si des
     travaux votés ou un résumé d'AG ont quelque chose à dire. */
  if (pageCopro(im)) {
    out.copro = {
      lignes: lignesCopro, lot, travaux, immeuble: seulementCopro,
      assemblee: enLettres(copro.ag_date) || undefined,
      resume: copro.resume?.trim() || undefined,
      aPrevoir: copro.a_prevoir?.trim() || undefined,
    };
  }
  return out;
}

/**
 * Les pages du dossier d'un local commercial (maquette validée par MAV du 11
 * au 14/12/26, artifact « Dossier Damrémont, maquette ») : couverture C2,
 * « Le local », « État locatif et bail », « Le locataire », et ce que
 * l'état financier et les conditions de la vente en reprennent.
 *
 * Un dossier passe en « local commercial » quand le bien est en copropriété
 * et que l'état locatif porte un lot « Commerce ». Tout ce qui n'est pas
 * saisi ne s'imprime pas : une case vide disparaît, elle ne dit pas « n.c. ».
 *
 * Pur et testé (dossier-commerce.test.mts) : la page ne fait que mettre en forme.
 */
import {
  aUnCommerce, bailLocalDe, coproDe, dureeEnClair, emplacementCommerceDe, enCopropriete, etatLocatifDuLot, locataireLocalDe,
  libellePeriode, periodesBail, reperesBail,
} from "./lot-copro";
import { lotsCoproDuBien, tantiemesDuBien } from "./lots-copro";
import {
  entreesEnClair, placer, releveDe, stationProche, CADRE_QUARTIER, RAYON_SECTEUR, SORTES_QUARTIER, SORTES_SECTEUR,
  type CadreCarte, type SortePoint,
} from "./quartier";
import { STATIONS_IDF } from "./stations-idf";
import { coefRetenu, niveauxDesLots, niveauxEnClair, surfacePonderee, totauxPonderation, LIBELLE_NIVEAU, type Niveau } from "./ponderation";
import { atoutsDuDossier } from "./atouts-local";

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const S = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const N = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const nb = (n: number, d = 0) => n.toLocaleString("fr-FR", { maximumFractionDigits: d }).replace(/[\u00a0\u202f]/g, " ");
export const eurC = (n?: number) => (n === undefined ? "" : `${nb(Math.round(n))} €`);
const jma = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const moisAnnee = (iso?: string) => (iso && /^\d{4}-\d{2}/.test(iso) ? `${MOIS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : "");
const jourIso = (d: Date) => d.toISOString().slice(0, 10);
const dateDe = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T00:00:00Z`) : undefined);
const plusAns = (d: Date, n: number, j = 0) => { const x = new Date(d); x.setUTCFullYear(x.getUTCFullYear() + n); return new Date(x.getTime() + j * 86_400_000); };

export type Frise = {
  /** Bornes en ISO, et la position de chaque repère de 0 à 1. */
  debut: string; fin: string;
  segments: { libelle: string; du: string; au: string; de: number; a: number; or: boolean }[];
  reperes: { annee: string; x: number }[];
  aujourdHui?: number;
  conge?: { date: string; x: number };
};

export type Tuile = { cle: string; libelle: string; valeur: string; sous?: string; vide?: boolean;
  /** Un chiffre estimé, pas constaté : il s'imprime en orange, avec sa source (MAV, 14/12). */
  estime?: boolean };
/** Les cases à imprimer : celles qui ont quelque chose à dire. */
const cases = (xs: (Tuile | null | undefined | false)[]): Tuile[] => xs.filter((x): x is Tuile => !!x);

export type DossierCommerce = {
  adresse: string;
  /** Les chiffres de la couverture et du récapitulatif des conditions. */
  chiffres: {
    surface?: number; ponderee?: number;
    loyerAnnuel?: number; loyerM2?: number; prixM2?: number; m2Pondere: boolean;
  };
  chargeVendeur: boolean;
  recap: [string, string][];
  atouts: { cle: string; libelle: string; valeur: string }[];
  lots: { numero: string; niveau: string; utilisation: string; surface?: number; coef?: number; ponderee?: number; tantiemes?: string }[];
  totalLots?: { surface: number; coef?: number; ponderee?: number; tantiemes?: string };
  repartition: { libelle: string; surface: number; pct: number }[];
  copro: Tuile[];
  bail?: {
    tuiles: Tuile[];
    frise?: Frise;
    ligne: { surface?: string; bail?: string; signe?: string; dg?: string; paiement?: string; echeance?: string; loyerAnnuel?: string };
    charges: { libelle: string; qui: string }[];
    clauses: Tuile[];
  };
  locataire?: {
    photo?: string;
    lignes: { cle: string; libelle: string; valeur: string }[];
    exploitant: Tuile[];
    chiffres: Tuile[];
  };
  passants?: number;
  /** La carte des points d'intérêt (page Emplacement) : son cadre et ses points placés. */
  quartier?: { cadre: CadreCarte; points: PointPlace[]; legende: SortePoint[]; le: string };
  /** « Le local dans sa rue » : commerces et enseignes à 150 m, la station, les passants. */
  rue: Tuile[];
  /** La page « Le secteur », si l'agent l'a cochée. */
  secteur?: { points: PointPlace[]; comptes: { t: SortePoint; n: number }[]; tuiles: Tuile[]; sources: string[] };
};

export type PointPlace = { t: SortePoint; nom?: string; x: number; y: number };

export function estLocalCommercial(b: { im: Record<string, unknown>; lots: Record<string, unknown>[] }) {
  return enCopropriete(b.im) && aUnCommerce(b.lots);
}

export function dossierCommerce(
  b: {
    im: Record<string, unknown>; lots: Record<string, unknown>[]; baux: Record<string, unknown>[];
    locataires: Record<string, unknown>[]; photos: { id: string; url?: string; urlPleine?: string }[];
  },
  o: { prixHai: number; chargeVendeur: boolean; nommerLocataire: boolean; aujourdHui: Date; adresse: string },
): DossierCommerce | null {
  if (!estLocalCommercial(b)) return null;
  const im = b.im;
  const el = etatLocatifDuLot(b);
  const bail = bailLocalDe(im);
  const loc = locataireLocalDe(im);
  const copro = coproDe(im);
  const emp = emplacementCommerceDe(im);

  /* --- Surfaces. MAV, 14/12 : la pondération se saisit à l'état locatif, sur
     la ligne du commerce, niveau par niveau. Les lots de copropriété ne
     servent plus qu'aux numéros et aux tantièmes ; une pondération saisie sur
     eux avant le 14/12 reste lue à défaut. --- */
  const lotsSaisis = (copro.lots ?? []).filter((l) => (l.numero ?? "").trim() || (l.designation ?? "").trim() || l.surface || l.tantiemes);
  const niveaux = niveauxDesLots(b.lots);
  const parNiveaux = niveaux.some((n) => n.surface);
  const tp = totauxPonderation(parNiveaux ? niveaux : lotsSaisis);
  const surface = tp?.surface ?? el.surface;
  const ponderee = tp?.ponderee;
  const base = copro.tantiemes_base;
  const sur = (t?: number) => (t ? `${nb(t)}${base ? ` / ${nb(base)}` : ""}` : undefined);
  const loyer = el.loyerAnnuel;
  const ref = ponderee ?? surface;

  /* --- Le local --- */
  const destination = S(bail.destination) || S(loc.activite);
  const recap: [string, string][] = ([
    ["Destination", destination],
    ["Niveaux", tp?.niveaux.length ? niveauxEnClair(tp.niveaux) : ""],
    ["Surface totale", surface ? `${nb(surface, 2)} m²` : ""],
    ["Surface pondérée", ponderee ? `${nb(ponderee, 1)} m²` : ""],
  ] as [string, string][]).filter(([, v]) => v);
  const lots = parNiveaux ? niveaux.map((l) => ({
    /* La partie porte son lot de copro et ses tantièmes, quand elle en a (#675). */
    numero: S(l.lots_copro),
    niveau: l.niveau ?? "",
    utilisation: S(l.utilisation) || (l.niveau ? LIBELLE_NIVEAU[l.niveau as Niveau] ?? "" : ""),
    surface: N(l.surface),
    coef: N(l.surface) ? coefRetenu(l) : undefined,
    ponderee: surfacePonderee(l),
    tantiemes: l.tantiemes ? `${nb(l.tantiemes)}${(l.tantiemes_sur ?? base) ? ` / ${nb((l.tantiemes_sur ?? base)!)}` : ""}` : undefined as string | undefined,
  })) : lotsSaisis.map((l) => ({
    numero: S(l.numero),
    niveau: l.niveau ?? "",
    utilisation: S(l.designation) || (l.niveau ? LIBELLE_NIVEAU[l.niveau as Niveau] ?? "" : ""),
    surface: N(l.surface),
    coef: N(l.surface) ? coefRetenu(l) : undefined,
    ponderee: surfacePonderee(l),
    tantiemes: sur(N(l.tantiemes)),
  }));
  /* Lots de copro et tantièmes : l'état locatif (lot ou parties), complété par la page (#675). */
  const lignesCopro = lotsCoproDuBien(b.im, b.lots);
  const td = tantiemesDuBien(lignesCopro, base);
  const vendus = td.total;
  const surT = (t?: number) => (t ? `${nb(t)}${td.sur ? ` / ${nb(td.sur)}` : ""}` : undefined);
  const numeros = lignesCopro.map((l) => S(l.numero)).filter(Boolean);
  const coproTuiles: Tuile[] = cases([
    numeros.length ? { cle: "lots", libelle: numeros.length > 1 ? "Lots" : "Lot", valeur: `n° ${numeros.length > 1 ? `${numeros.slice(0, -1).join(", ")} et ${numeros[numeros.length - 1]}` : numeros[0]}` } : null,
    vendus ? { cle: "tantiemes", libelle: "Tantièmes", valeur: surT(vendus)! } : null,
    copro.charges_trimestre ? { cle: "appel", libelle: "Appel de fonds", valeur: eurC(copro.charges_trimestre), sous: "par trimestre" } : null,
    copro.lots_total ? { cle: "copro", libelle: "Copropriété", valeur: `${nb(copro.lots_total)} lots` } : null,
  ]);

  /* --- Le bail --- */
  let bailOut: DossierCommerce["bail"];
  if (loyer) {
    /* Le bail en cours : sa date d'effet (état locatif), sinon neuf ans avant sa fin. */
    const fin = dateDe(bail.fin);
    const effet = el.effet || (fin ? jourIso(plusAns(fin, -9, 1)) : undefined);
    const r = reperesBail({ loyerAnnuel: loyer, prixHai: o.prixHai, surface, effet, bail, locataire: loc, aujourdHui: o.aujourdHui });
    const finBail = fin ? jourIso(fin) : effet ? jourIso(plusAns(dateDe(effet)!, 9, -1)) : undefined;
    const rythme = bail.paiement;
    const echeance = rythme ? loyer / (rythme === "Trimestriel" ? 4 : 12) : undefined;
    const tuiles: Tuile[] = cases([
      { cle: "loyer", libelle: "Loyer annuel HT HC", valeur: eurC(loyer), sous: echeance ? `échéance ${rythme === "Trimestriel" ? "trimestrielle" : "mensuelle"} de ${eurC(echeance)}` : undefined },
      r.prochaineEcheance ? { cle: "echeance", libelle: "Prochaine échéance", valeur: jma(r.prochaineEcheance), sous: "triennale" } : null,
      finBail ? {
        cle: "fin", libelle: "Fin du bail", valeur: jma(finBail),
        sous: dateDe(finBail)!.getTime() > o.aujourdHui.getTime() ? `${dureeEnClair(o.aujourdHui, dateDe(finBail)!)} restants` : undefined,
      } : null,
    ]);

    /* La frise : du premier bail (entrée dans les lieux) à la fin du bail en cours. */
    let frise: Frise | undefined;
    const entree = S(loc.entree) || effet;
    if (entree && finBail && effet) {
      const t0 = dateDe(entree)!.getTime(), t1 = dateDe(finBail)!.getTime();
      const x = (iso: string) => Math.max(0, Math.min(1, (dateDe(iso)!.getTime() - t0) / (t1 - t0)));
      /* Premier bail, chaque renouvellement, bail en cours (cadrage du 11/12). */
      const periodes = periodesBail(entree, bail.renouvellements, effet, finBail);
      const segments: Frise["segments"] = periodes.map((p) => ({
        libelle: libellePeriode(p.rang, periodes.length), du: jma(p.du), au: jma(p.au), de: x(p.du), a: p.enCours ? 1 : x(jourIso(new Date(dateDe(p.au)!.getTime() + 86_400_000))), or: p.enCours,
      }));
      const a0 = Number(entree.slice(0, 4)), a1 = Number(finBail.slice(0, 4));
      const pas = a1 - a0 > 12 ? 3 : a1 - a0 > 6 ? 2 : 1;
      const reperes: Frise["reperes"] = [];
      for (let a = a0; a <= a1; a += pas) reperes.push({ annee: String(a), x: x(`${a}${entree.slice(4, 10)}`) });
      if (reperes[reperes.length - 1]?.annee !== String(a1)) reperes.push({ annee: String(a1), x: 1 });
      const auj = jourIso(o.aujourdHui);
      frise = {
        debut: entree, fin: finBail, segments, reperes,
        aujourdHui: auj > entree && auj < finBail ? x(auj) : undefined,
        conge: r.congeAvant && r.congeAvant > auj ? { date: jma(r.congeAvant), x: x(r.congeAvant) } : undefined,
      };
    }

    const indice = el.indice;
    const revision = bail.revision && /^\d{2}-\d{2}$/.test(bail.revision)
      ? `au ${Number(bail.revision.slice(3)) === 1 ? "1er" : Number(bail.revision.slice(3))} ${MOIS[Number(bail.revision.slice(0, 2)) - 1]}` : undefined;
    const clauses: Tuile[] = cases([
      destination ? { cle: "destination", libelle: "Destination", valeur: destination } : null,
      revision ? { cle: "revision", libelle: "Révision", valeur: "Annuelle", sous: revision } : null,
      indice ? { cle: "indice", libelle: "Indice", valeur: indice } : null,
      el.depot || bail.dg_revisable !== undefined ? {
        cle: "dg", libelle: "Dépôt de garantie",
        valeur: bail.dg_revisable ? "Révisable" : "Fixe",
        sous: bail.dg_revisable ? `avec le loyer${indice ? `, selon l'${indice}` : ""}` : undefined,
      } : null,
      bail.tva ? { cle: "tva", libelle: "TVA sur les loyers", valeur: "Oui" } : null,
    ]);
    const qui = (v?: string) => (v === "Le bailleur" ? "Bailleur" : v === "Le locataire" ? "Locataire" : v === "Partagé" ? "Partagé" : "");
    const charges = ([["Taxe foncière", bail.taxe_fonciere], ["Charges de copropriété", bail.charges_copro]] as [string, string | undefined][])
      .map(([libelle, v]) => ({ libelle, qui: qui(v) })).filter((c) => c.qui);
    bailOut = {
      tuiles, frise, charges, clauses,
      ligne: {
        surface: surface ? `${nb(surface, 0)} m²` : undefined,
        bail: el.typeBail && !["Vide", "n.c."].includes(el.typeBail) ? el.typeBail : undefined,
        signe: jma(bail.signe_le) || jma(effet) || undefined,
        dg: el.depot ? eurC(el.depot) : undefined,
        paiement: rythme,
        echeance: echeance ? eurC(echeance) : undefined,
        loyerAnnuel: eurC(loyer),
      },
    };
  }

  /* --- Le locataire --- */
  let locOut: DossierCommerce["locataire"];
  if (loyer) {
    const nomme = o.nommerLocataire;
    const entree = S(loc.entree) || el.effet;
    const lignes = [
      nomme && loc.enseigne ? { cle: "enseigne", libelle: "Enseigne", valeur: S(loc.enseigne) } : null,
      nomme && loc.societe ? { cle: "societe", libelle: "Société", valeur: S(loc.societe) } : null,
      loc.activite ? { cle: "activite", libelle: "Activité", valeur: S(loc.activite) } : null,
      entree ? { cle: "entree", libelle: "Dans les murs depuis", valeur: moisAnnee(entree) } : null,
    ].filter((x): x is { cle: string; libelle: string; valeur: string } => !!x);
    const ans = loc.creee_le ? Math.floor((o.aujourdHui.getTime() - dateDe(loc.creee_le)!.getTime()) / (365.25 * 86_400_000)) : undefined;
    const exploitant: Tuile[] = cases([
      loc.naf ? { cle: "naf", libelle: "Code NAF", valeur: S(loc.naf) } : null,
      loc.creee_le ? { cle: "creation", libelle: "Création", valeur: moisAnnee(loc.creee_le), sous: ans && ans > 0 ? `${ans} an${ans > 1 ? "s" : ""} d'activité` : undefined } : null,
      nomme && loc.capital ? { cle: "capital", libelle: "Capital social", valeur: eurC(loc.capital) } : null,
      loc.effectif ? { cle: "effectif", libelle: "Effectif", valeur: S(loc.effectif).replace(/ salariés?$/, ""), sous: "salariés" } : null,
    ]);
    const r = reperesBail({ loyerAnnuel: loyer, prixHai: o.prixHai, surface, effet: el.effet, bail, locataire: loc, aujourdHui: o.aujourdHui });
    /* MAV, 14/12 : sans le CA du locataire, le taux d'effort au CA moyen du
       secteur, et on le dit. */
    const effortSecteur: Tuile | null = r.tauxEffort === undefined && loyer && N(emp.ca_secteur)
      ? { cle: "effort", libelle: "Taux d'effort estimé", valeur: `${nb((loyer / N(emp.ca_secteur)!) * 100, 1)} %`, sous: "selon le CA moyen du secteur", estime: true }
      : null;
    const kE = (n: number) => `${n >= 0 ? "+ " : "− "}${nb(Math.abs(n) / 1000, 1)} k€`;
    const chiffres: Tuile[] = nomme
      ? cases([
          loc.ca ? { cle: "ca", libelle: "Chiffre d'affaires", valeur: `${nb(loc.ca / 1000, 0)} k€`, sous: loc.ca_annee ? `exercice ${loc.ca_annee}` : "comptes publiés" }
            : loc.ca_declare ? { cle: "ca", libelle: "Chiffre d'affaires", valeur: `${nb(loc.ca_declare / 1000, 0)} k€`, sous: `déclaré${loc.ca_declare_annee ? `, ${loc.ca_declare_annee}` : ""}` }
              : { cle: "ca", libelle: "Chiffre d'affaires", valeur: "non publié", sous: "comptes confidentiels", vide: true },
          loc.resultat !== undefined ? { cle: "resultat", libelle: "Résultat net", valeur: kE(loc.resultat), sous: loc.ca_annee ? `exercice ${loc.ca_annee}` : undefined } : null,
          r.tauxEffort !== undefined ? { cle: "effort", libelle: "Taux d'effort", valeur: `${nb(r.tauxEffort, 1)} %`, sous: `loyer ÷ chiffre d'affaires (${r.tauxEffortSource})` } : effortSecteur,
        ])
      : cases([loc.ca || loc.ca_declare ? { cle: "ca", libelle: "Chiffre d'affaires", valeur: "sur demande", vide: true } : null, effortSecteur]);
    const ph = loc.photo ? b.photos.find((p) => p.id === loc.photo) : undefined;
    if (lignes.length || exploitant.length || chiffres.length) {
      locOut = { photo: ph?.urlPleine ?? ph?.url, lignes, exploitant, chiffres };
    }
  }

  return {
    adresse: o.adresse,
    chiffres: {
      surface, ponderee, loyerAnnuel: loyer,
      loyerM2: loyer && ref ? Math.round(loyer / ref) : undefined,
      prixM2: o.prixHai > 0 && ref ? Math.round(o.prixHai / ref / 10) * 10 : undefined,
      m2Pondere: !!ponderee,
    },
    chargeVendeur: o.chargeVendeur,
    recap,
    atouts: atoutsDuDossier(emp.atouts),
    lots,
    totalLots: tp ? { surface: tp.surface, coef: tp.coefMoyen, ponderee: tp.ponderee, tantiemes: lots.some((l) => l.tantiemes) ? surT(vendus) : undefined } : undefined,
    repartition: tp?.repartition.length && tp.repartition.length > 1 ? tp.repartition : [],
    copro: coproTuiles,
    bail: bailOut,
    locataire: locOut,
    passants: N(emp.passants),
    ...quartierDuDossier(emp, loyer),
  };
}

/* ------------------------------------------------ Quartier et secteur --- */

/** La carte, la rue et le secteur, depuis le relevé gardé sur la fiche (lot 2, 14/12). */
function quartierDuDossier(emp: ReturnType<typeof emplacementCommerceDe>, loyer?: number) {
  const q = releveDe(emp.quartier);
  const cadre: CadreCarte | undefined = q ? { lat: q.lat, lon: q.lon, ...CADRE_QUARTIER } : undefined;
  const placer_ = (sortes: readonly SortePoint[], rayon = Infinity) => (q && cadre ? q.points.filter((p) => sortes.includes(p.t) && p.d <= rayon).flatMap((p) => {
    const pos = placer(cadre, p.lat, p.lon);
    return pos ? [{ t: p.t, nom: p.nom, ...pos }] : [];
  }) : []);
  const pointsQ = placer_(SORTES_QUARTIER);
  const station = q ? stationProche(q.lat, q.lon, STATIONS_IDF) : undefined;
  const passants = N(emp.passants);
  const rue = cases([
    q ? { cle: "commerces", libelle: "Commerces", valeur: String(q.commerces150), sous: "à moins de 150 m" } : null,
    q ? { cle: "enseignes", libelle: "Enseignes nationales", valeur: String(q.enseignes150.length),
      sous: q.enseignes150.length ? q.enseignes150.slice(0, 3).join(", ") + (q.enseignes150.length > 3 ? "…" : "") : "à moins de 150 m" } : null,
    station ? { cle: "station", libelle: `Station ${station.nom}`, valeur: entreesEnClair(station.entrees),
      sous: `entrées par an, à ${station.distance} m (Île-de-France Mobilités)` } : null,
    passants !== undefined ? { cle: "passants", libelle: "Passants", valeur: nb(passants), sous: "par semaine devant le local (Apur)" } : null,
  ]);
  let secteur: DossierCommerce["secteur"];
  if (emp.secteur_page === true && q) {
    const points = placer_(SORTES_SECTEUR, RAYON_SECTEUR);
    const comptes = SORTES_SECTEUR.map((t) => ({ t, n: q.points.filter((p) => p.t === t && p.d <= RAYON_SECTEUR).length }));
    const ca = N(emp.ca_secteur);
    const sir = emp.sirene;
    const tuiles = cases([
      sir ? { cle: "sirene", libelle: "Même activité", valeur: String(sir.n), sous: `établissements à ${sir.rayon} m (NAF ${sir.naf})` } : null,
      sir ? { cle: "ouverts", libelle: "Ouvertures", valeur: String(sir.ouverts12), sous: "depuis un an, même activité" } : null,
      ca ? { cle: "ca", libelle: "CA moyen du secteur", valeur: `${nb(ca / 1000, 0)} k€`, sous: "par établissement et par an" } : null,
      ca && loyer ? { cle: "effort", libelle: "Taux d'effort estimé", valeur: `${nb((loyer / ca) * 100, 1)} %`, sous: "loyer ÷ CA moyen du secteur", estime: true } : null,
    ]);
    const sources = [
      `Restauration à moins de ${RAYON_SECTEUR} m : OpenStreetMap, relevé du ${q.le.split("-").reverse().join("/")}.`,
      sir ? `Établissements : répertoire Sirene (INSEE), le ${sir.le.split("-").reverse().join("/")}.` : "",
      ca ? `Chiffre d'affaires moyen : ${S(emp.ca_secteur_source) || "source non précisée"}. Ce sont des chiffres du secteur, pas ceux du locataire.` : "",
    ].filter(Boolean);
    secteur = { points, comptes, tuiles, sources };
  }
  return {
    quartier: q && cadre ? { cadre, points: pointsQ, legende: SORTES_QUARTIER.filter((s) => pointsQ.some((p) => p.t === s)), le: q.le } : undefined,
    rue,
    secteur,
  };
}

// Les pages du dossier d'un local commercial (maquette validée par MAV du 11
// au 14/12/26). Elles ne calculent rien : tout vient de lib/bo/dossier-commerce.ts
// (`d.commerce`). Même tenue que le reste du dossier : bandeau, tranche,
// cartes sombres, pictos au trait.
/* eslint-disable @next/next/no-img-element */
import type { DossierVente } from "@/lib/bo/dossier-vente";
import type { DossierCommerce, PointPlace, Tuile } from "@/lib/bo/dossier-commerce";
import { LIBELLE_SORTE, type SortePoint } from "@/lib/bo/quartier";
import type { CaseCopro } from "@/lib/bo/dossier-copro";
import { RAYON_COMPTE, type CarteEmplacement } from "@/lib/bo/carte-emplacement";
import { I, Ic, Page } from "@/components/dossier-vente";
import { group } from "@/lib/format";

type C = DossierCommerce;
const fr1 = (x?: number) => (x === undefined ? "n.c." : x.toFixed(1).replace(".", ","));
const m2 = (x?: number) => (x === undefined ? "n.c." : x.toLocaleString("fr-FR", { maximumFractionDigits: 1 }).replace(/[  ]/g, " "));

/* --- Pictos propres au commerce, au trait comme les autres --- */
export const IC = {
  vitrine: <><rect x="3" y="4" width="18" height="16" rx="1" /><path d="M3 9h18M12 9v11" /><path d="M5 4l1.5-2h11L19 4" /></>,
  hauteur: <><path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4" /></>,
  extraction: <><path d="M8 3h8v5l4 5H4l4-5z" /><path d="M7 17h10M9 21h6" /></>,
  erp: <><path d="M4 21V9l8-5 8 5v12z" /><path d="M9 21v-6h6v6" /></>,
  places: <><path d="M6 10V4h12v6" /><path d="M4 10h16v4H4zM6 14v6M18 14v6" /></>,
  pmr: <><circle cx="11" cy="4.5" r="2" /><path d="M11 7v6h5l2 6M11 10h5" /><path d="M8.5 10a6 6 0 1 0 7 8" /></>,
  reserve: <><path d="M3 8l9-4 9 4v10l-9 4-9-4z" /><path d="M3 8l9 4 9-4M12 12v10" /></>,
  cuisine: <><path d="M7 14a4 4 0 1 1 1.5-7.7A4 4 0 0 1 16 6a4 4 0 1 1 1 8" /><path d="M7 14v6h10v-6" /></>,
  terrasse: <><path d="M12 3 3 9h18z" /><path d="M12 9v12M7 21h10" /></>,
  licence: <><path d="M8 3h8l-1 7a3 3 0 0 1-6 0z" /><path d="M12 13v7M8 21h8" /></>,
  clim: <><rect x="3" y="5" width="18" height="7" rx="1.5" /><path d="M7 15v3M12 15v4M17 15v3" /></>,
  rideau: <><path d="M4 3h16v18H4z" /><path d="M4 7h16M4 11h16M4 15h16" /></>,
  livraison: <><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" /><circle cx="7" cy="18" r="1.8" /><circle cx="17" cy="18" r="1.8" /></>,
  lumiere: <><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" /></>,
  angle: <><path d="M4 20V4h16" /><path d="M8 20V8h12" /></>,
  etat: <><path d="M3 12h4l2.5-6 4 12L16 12h5" /></>,
  sanitaires: <><circle cx="8" cy="5" r="2" /><circle cx="16" cy="5" r="2" /><path d="M8 8v13M5 10h6M16 8l-3 8h6zM16 16v5" /></>,
  balance: <><path d="M12 3v18M6 21h12M4 8h16" /><path d="M4 8l-2.5 6a3 3 0 0 0 5 0zM20 8l-2.5 6a3 3 0 0 0 5 0z" /></>,
  niveaux: <><path d="M12 3 3 8l9 5 9-5z" /><path d="M3 13l9 5 9-5" /><path d="M3 17.5l9 5 9-5" /></>,
  fleches: <><path d="M4 7h13l-3-3M20 17H7l3 3" /></>,
  pourcent: <><path d="M5 19 19 5" /><circle cx="7" cy="7" r="2.5" /><circle cx="17" cy="17" r="2.5" /></>,
  tampon: <><path d="M9 3h6l-1 7h-4z" /><path d="M5 14h14v3H5zM4 20h16" /></>,
  siren: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 9h10M7 13h6M7 17h4" /></>,
  enseigne: <><path d="M4 4h16v6H4z" /><path d="M8 10v10M16 10v10" /></>,
  /* Le rendement acte en main : un acte et son sceau (MAV, 14/12). */
  acte: <><path d="M6 3h8l4 4v8" /><path d="M14 3v4h4" /><path d="M6 3v18h7" /><circle cx="17.5" cy="17.5" r="3.5" /><path d="M16 21.5l1.5-1 1.5 1" /></>,
  pieton: <><circle cx="13" cy="4" r="2" /><path d="M11 21l2-6-3-3 1-5 4 3 3 1M10 12l-3 2-1 4" /></>,
};
/* Construite au premier rendu : `I` vient de dossier-vente.tsx, qui importe ce
   fichier — la lire au chargement du module tomberait avant son initialisation. */
let PICTOS: Record<string, React.ReactNode> | null = null;
const pictoDe = (cle: string): React.ReactNode => ((PICTOS ??= {
  ...IC, lots: I.cle, tantiemes: I.camembert, appel: I.carte, copro: I.gens,
  loyer: I.main, echeance: I.cal, fin: I.graphique,
  destination: IC.cuisine, revision: IC.fleches, indice: IC.pourcent, dg: IC.tampon, tva: I.euro,
  naf: IC.siren, creation: I.cal, capital: IC.tampon, effectif: I.gens,
  ca: I.graphique, resultat: I.graphique, effort: IC.balance,
  activite: IC.cuisine, entree: I.cal, societe: IC.siren,
  commerces: I.boutique, enseignes: IC.enseigne, station: I.train, passants: IC.pieton,
  sirene: IC.siren, ouverts: I.cal,
  coproprietaires: I.gens, syndic: IC.siren, procedure: IC.balance,
}) as Record<string, React.ReactNode>)[cle] ?? I.coche;

function Case({ t, cls = "" }: { t: Tuile; cls?: string }) {
  return (
    <div className={`dc-t ${cls}${t.vide ? " vide" : ""}${t.estime ? " estime" : ""}`}>
      <Ic d={pictoDe(t.cle)} cls="dc-t-ic" />
      <span className="dc-t-l">{t.libelle}</span>
      {/* Une valeur longue (« Restauration/Traiteur ») passe en plus petit et
          se coupe au besoin, plutôt que de déborder de sa case. */}
      <b className={String(t.valeur ?? "").length > 13 ? "long" : undefined}>{String(t.valeur ?? "").replace(/\//g, "/\u200b")}</b>
      {t.sous && <span className="dc-t-s">{t.sous}</span>}
    </div>
  );
}
const Cases = ({ t, cls = "" }: { t: Tuile[]; cls?: string }) =>
  t.length ? <div className={`dc-g ${cls}`} style={{ gridTemplateColumns: `repeat(${t.length}, minmax(0, 1fr))` }}>{t.map((x) => <Case key={x.cle} t={x} />)}</div> : null;

/* Le bloc « La copropriété » de la page État financier (cadrage du 11/12/26),
   pour un lot ou un immeuble en copropriété. Les cases viennent de `blocCopro`. */
export function BlocCopro({ cases }: { cases: CaseCopro[] }) {
  if (!cases.length) return null;
  return (<>
    <h2 className="dv-h"><Ic d={I.gens} /> La copropriété</h2>
    <Cases t={cases} cls="copro" />
  </>);
}

/* ------------------------------------------------------- Couverture C2 */
const St = ({ p, l, v, u }: { p: React.ReactNode; l: string; v: string; u: string }) => (
  <div className="dv-stat"><Ic d={p} cls="dv-stat-ic" /><span className="dv-stat-l">{l}</span><b>{v} <i>{u}</i></b></div>
);
export function CouvertureCommerce({ d }: { d: DossierVente }) {
  const c = d.commerce!;
  const ch = c.chiffres;
  const groupes = [
    { t: "Surfaces", x: [ch.surface !== undefined && <St key="s" p={I.plans} l="Totale" v={m2(ch.surface)} u="m²" />, ch.ponderee !== undefined && <St key="p" p={IC.balance} l="Pondérée" v={m2(ch.ponderee)} u="m²" />] },
    { t: "Loyer HT HC", x: [ch.loyerAnnuel !== undefined && <St key="a" p={I.main} l="Par an" v={group(ch.loyerAnnuel)} u="€" />, ch.loyerM2 !== undefined && <St key="m" p={I.carte} l={ch.m2Pondere ? "Au m² pondéré" : "Au m²"} v={group(ch.loyerM2)} u="€/an" />] },
    { t: "Rendement", x: [<St key="b" p={I.graphique} l="Brut" v={fr1(d.rendement.actuel.brut)} u="%" />, <St key="e" p={IC.acte} l="Net acte en main" v={fr1(d.rendement.actuel.acteEnMain)} u="%" />] },
  ].map((g) => ({ ...g, x: g.x.filter(Boolean) })).filter((g) => g.x.length);
  return (
    <section className="dv-page dv-cv">
      <div className="dv-tranche"><span className="dv-tr-t">Dossier complet</span><Ic d={I.doc} cls="dv-tr-ic" /></div>
      <div className="dv-in">
        <div className="dv-cv-h">
          <div className="dv-cv-card">
            <img className="dv-logo" src="/logos/fi-creme-bronze-fond-sombre.svg" alt="France Immeuble" />
            <b>{d.agence.nom}</b>
            <p>{d.agence.tel}<br />{d.agence.email}<br />{d.agence.site}</p>
          </div>
          <div className="dv-cv-ag">
            {d.agent.photo ? <img className="dv-ag-ph" src={d.agent.photo} alt="" /> : <span className="dv-ag-ph vide" />}
            <b>{d.agent.nom}</b>
            <p>{d.agent.tel}<br />{d.agent.email}</p>
          </div>
        </div>
        <div className="dc-titre"><b>Local commercial</b><span>{c.adresse}</span></div>
        <div className="dv-cv-photo dc-cv-ph">
          {d.photoPrincipale ? <img src={d.photoPrincipale} alt="" /> : <span className="dv-vide">Photo principale à ajouter</span>}
        </div>
        <div className="dc-grp" style={{ gridTemplateColumns: `repeat(${groupes.length}, minmax(0, 1fr))` }}>
          {groupes.map((g) => (
            <div key={g.t} className="dc-gr"><span className="t">{g.t}</span><div style={{ gridTemplateColumns: `repeat(${g.x.length}, 1fr)` }}>{g.x}</div></div>
          ))}
          <div className="dc-pb">
            <span className="g">Prix de vente</span>
            <b className="m">{group(d.prix.hai)} <i>€*</i></b>
            {ch.prixM2 !== undefined && <span className="d"><b>{group(ch.prixM2)} €</b> / m²{ch.m2Pondere ? " pondéré" : ""}</span>}
          </div>
        </div>
        <p className="dc-ast">* Honoraires à la charge {c.chargeVendeur ? "du vendeur" : "de l'acquéreur"}{c.chargeVendeur ? "." : `, compris dans le prix (${fr1(d.prix.taux)} % TTC du prix net vendeur).`}</p>
      </div>
    </section>
  );
}

/* ----------------------------------------------- Emplacement : la rue */
export function RueCommerce({ c }: { c: C }) {
  if (!c.rue.length) return null;
  return (
    <div className="dc-rue">
      <h2 className="dv-h"><Ic d={IC.pieton} /> Le local dans sa rue</h2>
      <Cases t={c.rue} />
    </div>
  );
}

/* ----------------------------------------------- Carte des points d'intérêt */
/* MAV, 14/12 puis 16/12 (maquette A1) : métro rond blanc M bleu, bus dessiné,
   parking rond bleu P, supermarchés en gros avec le caddie (rose), et le reste
   du commerce en petits points de couleur ; pharmacies en vert. Les repères
   (transports, parkings, supermarchés) en gros quelle que soit la distance. */
const BLEU = "#1c3f94";
export const COULEUR_POINT: Record<string, string> = {
  resto: "#ee7d14", supermarche: "#e0457b", epicerie: "#e0457b", bouche: "#7b3fbf", boutique: "#2f6fd6",
  pharmacie: "#2e9e4f", banque: "#0e8f99", poste: "#f2b705", ecole_prim: "#c0392b", ecole_sec: "#34495e", ecole_sup: "#111111",
};
export const COULEUR_SECTEUR: Record<string, string> = { restaurant: "#f08a24", cafe: "#2f7fd8", bar: "#8e44ad", rapide: "#2ea84f" };
const Lettre = ({ fond, bord, encre, txt, taille = 12 }: { fond: string; bord?: string; encre: string; txt: string; taille?: number }) => (
  <svg viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="10.5" fill={fond} stroke={bord ?? "#fff"} strokeWidth="1.8" />
    <text x="12" y="12" dy=".36em" textAnchor="middle" fontSize={taille} fontWeight="800" fill={encre} fontFamily="Arial, Helvetica, sans-serif">{txt}</text>
  </svg>
);
const Point = ({ fond, children }: { fond: string; children?: React.ReactNode }) => (
  <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill={fond} stroke="#fff" strokeWidth="2.6" />{children}</svg>
);
const CADDIE = <g fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M6.2 8h1.9l1.9 6.6h5.6l1.5-4.7h-8" /><circle cx="10.6" cy="16.8" r=".9" fill="#fff" /><circle cx="15" cy="16.8" r=".9" fill="#fff" /></g>;
const BUS = <g><rect x="7.2" y="6.4" width="9.6" height="9.6" rx="2" fill="#fff" /><rect x="8.6" y="8" width="6.8" height="3.2" rx=".5" fill="#2f3038" /><circle cx="9.6" cy="13.6" r=".9" fill="#2f3038" /><circle cx="14.4" cy="13.6" r=".9" fill="#2f3038" /><rect x="8" y="16" width="2" height="1.8" rx=".4" fill="#fff" /><rect x="14" y="16" width="2" height="1.8" rx=".4" fill="#fff" /></g>;
const PICTO_POINT: Record<SortePoint, React.ReactNode> = {
  metro: <Lettre fond="#fff" bord={BLEU} encre={BLEU} txt="M" taille={14} />,
  train: <Lettre fond="#fff" bord={BLEU} encre={BLEU} txt="RER" taille={7.5} />,
  tram: <Lettre fond="#fff" bord={BLEU} encre={BLEU} txt="T" taille={14} />,
  bus: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.5" fill="#2f3038" stroke="#fff" strokeWidth="1.8" />{BUS}</svg>,
  parking: <Lettre fond="#1f5bb8" encre="#fff" txt="P" taille={14} />,
  supermarche: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.5" fill={COULEUR_POINT.supermarche} stroke="#fff" strokeWidth="1.8" />{CADDIE}</svg>,
  pharmacie: <Point fond={COULEUR_POINT.pharmacie}><path d="M12 7.6v8.8M7.6 12h8.8" stroke="#fff" strokeWidth="2.6" /></Point>,
  banque: <Point fond={COULEUR_POINT.banque}><text x="12" y="12" dy=".36em" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff" fontFamily="Arial, Helvetica, sans-serif">€</text></Point>,
  poste: <Point fond={COULEUR_POINT.poste}><path d="M7.8 9h8.4v6.2H7.8zM7.8 9.3l4.2 3.2 4.2-3.2" fill="none" stroke="#5a4200" strokeWidth="1.3" /></Point>,
  restaurant: <Point fond={COULEUR_POINT.resto} />,
  cafe: <Point fond={COULEUR_POINT.resto} />,
  bar: <Point fond={COULEUR_POINT.resto} />,
  rapide: <Point fond={COULEUR_POINT.resto} />,
  epicerie: <Point fond={COULEUR_POINT.epicerie} />,
  bouche: <Point fond={COULEUR_POINT.bouche} />,
  boutique: <Point fond={COULEUR_POINT.boutique} />,
  ecole_prim: <Lettre fond={COULEUR_POINT.ecole_prim} encre="#fff" txt="É" taille={12} />,
  ecole_sec: <Lettre fond={COULEUR_POINT.ecole_sec} encre="#fff" txt="C" taille={12} />,
  ecole_sup: <Lettre fond={COULEUR_POINT.ecole_sup} encre="#fff" txt="U" taille={12} />,
};
/** Le picto d'une sorte de point, pour la liste « À pied » et le BO. */
export const pictoPoint = (t: SortePoint) => PICTO_POINT[t];
/** Le picto d'un groupe de la légende. */
const PICTO_GROUPE: Record<string, React.ReactNode> = {
  resto: PICTO_POINT.restaurant, supermarche: PICTO_POINT.supermarche, epicerie: PICTO_POINT.epicerie, bouche: PICTO_POINT.bouche,
  boutique: PICTO_POINT.boutique, pharmacie: PICTO_POINT.pharmacie, banque: PICTO_POINT.banque, poste: PICTO_POINT.poste,
  ecole_prim: PICTO_POINT.ecole_prim, ecole_sec: PICTO_POINT.ecole_sec, ecole_sup: PICTO_POINT.ecole_sup,
};
const PETITS = new Set<SortePoint>(["restaurant", "cafe", "bar", "rapide", "epicerie", "bouche", "boutique", "pharmacie", "banque", "poste"]);
/** Le pion du bien, celui des maquettes : anthracite, point or. */
export const PionBien = () => (
  <svg viewBox="0 0 44 54"><path d="M22 52 L4 22 A20 20 0 1 1 40 22 Z" fill="#2f3038" stroke="#fff" strokeWidth="3.5" /><circle cx="22" cy="18" r="7.5" fill="#b99b63" /></svg>
);

/** La carte de la page Emplacement (A1 / I2) : fond Google épuré, points, légende dans la carte, encart de la France pour un immeuble. */
export function CarteEmplacementVue({ fond, carte, local, france }: {
  fond: string; carte: CarteEmplacement; local: boolean; france?: { fond: string; x: number; y: number };
}) {
  return (
    <div className="dc-carte dc-emp">
      <img src={fond} alt="" />
      {carte.cercle && (
        <span className="dc-cercle" style={{ left: `${carte.bien.x}%`, top: `${carte.bien.y}%`, width: `${carte.cercle.rx * 2}%`, height: `${carte.cercle.ry * 2}%` }}>
          <i>{RAYON_COMPTE} m</i>
        </span>
      )}
      {carte.points.map((p, i) => (
        <span key={i} className={`dc-poi${PETITS.has(p.t) ? " pt" : p.t.startsWith("ecole") ? " ec" : ""}`} style={{ left: `${p.x}%`, top: `${p.y}%` }} title={p.nom}>
          {PICTO_POINT[p.t]}
        </span>
      ))}
      <span className="dc-local" style={{ left: `${carte.bien.x}%`, top: `${carte.bien.y}%` }}><PionBien /></span>
      {france && (
        <span className="dc-france">
          <img src={france.fond} alt="" />
          <span className="dc-local mini" style={{ left: `${france.x}%`, top: `${france.y}%` }}><PionBien /></span>
        </span>
      )}
      {carte.legende.length > 0 && (
        <div className="dc-leg-in">
          {carte.legende.map((l) => (
            <span key={l.cle}><i>{PICTO_GROUPE[l.cle]}</i>{l.n !== undefined && <b>{l.n}</b>}{l.libelle}</span>
          ))}
          {local && <span className="tot">à moins de 150 m</span>}
        </div>
      )}
    </div>
  );
}

/** La carte du secteur : le même fond, la restauration à 300 m en quatre couleurs. */
export function CarteQuartier({ fond, points, bien }: { fond: string; points: PointPlace[]; bien: { x: number; y: number } }) {
  return (
    <div className="dc-carte dc-emp">
      <img src={fond} alt="" />
      {points.map((p, i) => (
        <span key={i} className="dc-poi pt" style={{ left: `${p.x}%`, top: `${p.y}%` }} title={p.nom}>
          <Point fond={COULEUR_SECTEUR[p.t] ?? "#888"} />
        </span>
      ))}
      <span className="dc-local" style={{ left: `${bien.x}%`, top: `${bien.y}%` }}><PionBien /></span>
    </div>
  );
}

/* ---------------------------------------------------------- Le secteur */
export function PageSecteur({ d, pied }: { d: DossierVente; pied: string }) {
  const c = d.commerce!;
  const s = c.secteur!;
  const fond = d.cartes?.quartier;
  return (
    <Page titre="Le secteur" picto={IC.cuisine} pied={pied} compact enfants={<>
      <h2 className="dv-h"><Ic d={IC.cuisine} /> La restauration à moins de 300 m</h2>
      {fond ? <CarteQuartier fond={fond} points={s.points} bien={s.bien} /> : null}
      <div className="dc-g dc-sect" style={{ gridTemplateColumns: `repeat(${s.comptes.length}, minmax(0, 1fr))` }}>
        {s.comptes.map((x) => (
          <div key={x.t} className="dc-t">
            <svg viewBox="0 0 24 24" className="dc-t-ic plein"><circle cx="12" cy="12" r="8" fill={COULEUR_SECTEUR[x.t]} /></svg>
            <span className="dc-t-l">{LIBELLE_SORTE[x.t]}</span>
            <b>{x.n}</b>
          </div>
        ))}
      </div>
      {s.tuiles.length > 0 && (
        <>
          <h2 className="dv-h"><Ic d={I.graphique} /> Les chiffres du secteur</h2>
          <Cases t={s.tuiles} />
        </>
      )}
      <div className="dc-sources">{s.sources.map((x) => <p key={x}>{x}</p>)}</div>
    </>} />
  );
}

/* Le détail des surfaces (lots ou niveaux) : page « Le local » et page « L'essentiel ». */
function TableSurfaces({ c }: { c: C }) {
  const avecLot = c.lots.some((l) => l.numero);
  const avecTant = c.lots.some((l) => l.tantiemes) || !!c.totalLots?.tantiemes;
  return (
    <table className="dv-tab fin dc-lots">
      <thead><tr>{avecLot && <th>Lot</th>}<th className="c">Niveau</th><th>Utilisation</th><th className="c">Surface</th><th className="c">Pondération</th><th className="c">Pondérée</th>{avecTant && <th className="r">Tantièmes</th>}</tr></thead>
      <tbody>
        {c.lots.map((l, i) => (
          <tr key={i}>
            {avecLot && <td>{l.numero}</td>}<td className="c">{l.niveau}</td><td>{l.utilisation}</td>
            <td className="c">{l.surface !== undefined ? `${m2(l.surface)} m²` : ""}</td>
            <td className="c">{l.coef !== undefined ? `${l.coef} %` : ""}</td>
            <td className="c">{l.ponderee !== undefined ? `${m2(l.ponderee)} m²` : ""}</td>
            {avecTant && <td className="r">{l.tantiemes ?? ""}</td>}
          </tr>
        ))}
      </tbody>
      {c.totalLots && c.lots.length > 1 && (
        <tfoot><tr>{avecLot && <td />}<td /><td className="tot">Total</td><td className="c">{m2(c.totalLots.surface)} m²</td><td className="c">{c.totalLots.coef !== undefined ? `${c.totalLots.coef} %` : ""}</td><td className="c">{c.totalLots.ponderee !== undefined ? `${m2(c.totalLots.ponderee)} m²` : ""}</td>{avecTant && <td className="r">{c.totalLots.tantiemes ?? ""}</td>}</tr></tfoot>
      )}
    </table>
  );
}

/* ------------------------------------------------------------ Le local */
export function PageLocal({ d, pied }: { d: DossierVente; pied: string }) {
  const c = d.commerce!;
  const photo = d.photos[0]?.src;
  return (
    <Page titre="Le local" picto={I.boutique} pied={pied} compact enfants={<>
      {(photo || c.recap.length > 0) && (
        <div className={`dc-id petit${photo ? "" : " sans"}`}>
          {photo && <img src={photo} alt="" />}
          <div className="dc-id-t">
            {c.recap.map(([k, v]) => (
              <div key={k} className="dc-ligne">
                <Ic d={k === "Destination" ? IC.cuisine : k === "Niveaux" ? IC.niveaux : k === "Surface pondérée" ? IC.balance : I.plans} cls="dv-ic" />
                <span>{k}</span><b>{v}</b>
              </div>
            ))}
          </div>
        </div>
      )}
      {c.atouts.length > 0 && (
        <>
          <h2 className="dv-h"><Ic d={I.coche} /> Les atouts du local</h2>
          <Cases t={c.atouts.map((a) => ({ cle: a.cle, libelle: a.libelle, valeur: a.valeur || "✓" }))} />
        </>
      )}
      {c.lots.length > 0 && (() => {
        /* Saisi par niveau à l'état locatif (MAV, 14/12) : ni numéro de lot ni
           tantièmes par ligne — ces colonnes ne s'impriment que remplies. */
        const avecLot = c.lots.some((l) => l.numero);
        return (
        <>
          <h2 className="dv-h"><Ic d={I.cle} /> {avecLot ? "Le détail des lots" : "Le détail des surfaces"}</h2>
          <TableSurfaces c={c} />
          {c.repartition.length > 1 && (
            <div className="dc-rep">
              {c.repartition.map((r, i) => (
                <div key={r.libelle} style={{ width: `${r.pct}%` }} className={i === 0 ? "or" : undefined}><b>{r.libelle}</b><span>{m2(r.surface)} m² · {r.pct} %</span></div>
              ))}
            </div>
          )}
        </>
        );
      })()}
      {c.copro.length > 0 && (
        <>
          <h2 className="dv-h"><Ic d={I.brique} /> La copropriété</h2>
          <Cases t={c.copro} cls="bas" />
        </>
      )}
    </>} />
  );
}

/* ------------------------------------ La frise du bail (MAV, 16/12, « C1 ») */
/* Le bail en cours en une jauge : le temps écoulé en or, le temps restant en
   gris, la durée écrite dans chaque couleur. Les échéances triennales coupent
   la barre, la limite du congé est un tiret or. Au-dessus : aujourd'hui et le
   congé ; dessous : chaque date avec ce qu'elle est. Or et gris seulement. */
function FriseBail({ f }: { f: NonNullable<NonNullable<C["bail"]>["frise"]> }) {
  const j = f.jauge;
  const pc = (x: number) => `${(x * 100).toFixed(2)}%`;
  const auj = j.aujourdHui;
  /* Une durée ne s'écrit dans sa couleur que si elle y tient (un quart de la barre). */
  const dansOr = auj !== undefined && auj >= 0.25;
  const dansGris = auj !== undefined && 1 - auj >= 0.25;
  const notes = [
    auj !== undefined && !dansOr ? j.ecoule : undefined,
    auj !== undefined && !dansGris ? j.reste : undefined,
  ].filter(Boolean);
  return (
    <div className="dc-c1">
      <div className="dc-c1-haut">
        {auj !== undefined && <span className="auj" style={{ left: pc(auj) }}>aujourd&apos;hui</span>}
        {j.conge && <span className="cg" style={{ left: pc(j.conge.x) }}>congé possible jusqu&apos;au <b>{j.conge.date}</b></span>}
      </div>
      <div className="dc-c1-bar">
        {auj !== undefined ? (
          <>
            <i className="or" style={{ left: 0, width: pc(auj) }}>{dansOr && <span>{j.ecoule}</span>}</i>
            <i className="gr" style={{ left: pc(auj), width: pc(1 - auj) }}>{dansGris && <span>{j.reste}</span>}</i>
          </>
        ) : (
          <i className="gr tout" style={{ left: 0, width: "100%" }} />
        )}
        {j.triennales.map((t) => <s key={t.date} style={{ left: pc(t.x) }} />)}
        {auj !== undefined && <u style={{ left: pc(auj) }} />}
        {j.conge && <em style={{ left: pc(j.conge.x) }} />}
      </div>
      <div className="dc-c1-dates">
        <span className="g"><small>Début du bail</small>{j.du}</span>
        {j.triennales.map((t) => (
          <span key={t.date} className={t.prochaine ? "p" : undefined} style={{ left: pc(t.x) }}>
            <small>{t.prochaine ? "Prochaine échéance" : "Triennale"}</small>{t.date}
          </span>
        ))}
        <span className="d"><small>Fin du bail</small>{j.au}</span>
      </div>
      {(j.avant || notes.length > 0) && (
        <p className="dc-c1-note">{[notes.length ? `Bail en cours : ${notes.join(", ")}.` : "", j.avant ?? ""].filter(Boolean).join(" ")}</p>
      )}
    </div>
  );
}

/* La ligne de l'état locatif : un seul tableau, sur une ligne. */
function TableEtatLocatif({ b }: { b: NonNullable<C["bail"]> }) {
  const col = [
    ["Surface", b.ligne.surface], ["Bail", b.ligne.bail], ["Signé le", b.ligne.signe], ["DG", b.ligne.dg],
    ["Paiement", b.ligne.paiement], ["Échéance", b.ligne.echeance], ["Loyer annuel", b.ligne.loyerAnnuel],
  ].filter(([, v]) => v) as [string, string][];
  return (
    <table className="dv-tab fin dc-el">
      <thead><tr>{col.map(([k]) => <th key={k} className={k === "Loyer annuel" ? "r" : "c"}>{k}</th>)}</tr></thead>
      <tbody><tr>{col.map(([k, v]) => (
        <td key={k} className={k === "Loyer annuel" ? "r or" : "c"}>
          {v}{(k === "Échéance" || k === "Loyer annuel") && <small>HT HC</small>}
        </td>
      ))}</tr></tbody>
    </table>
  );
}

/* --------------------------------------- Le bail et le locataire (16/12) */
export function PageEtatBail({ c, pied }: { c: C; pied: string }) {
  const b = c.bail!;
  return (
    <Page titre="Le bail et le locataire" picto={I.cle} pied={pied} compact enfants={<>
      <Cases t={b.tuiles} cls="haut" />
      {b.frise && (
        <>
          <h2 className="dv-h"><Ic d={I.cal} /> Les échéances du bail</h2>
          <FriseBail f={b.frise} />
        </>
      )}
      <h2 className="dv-h"><Ic d={I.boutique} /> L&apos;état locatif</h2>
      <TableEtatLocatif b={b} />
      {b.charges.length > 0 && (
        <>
          <h2 className="dv-h"><Ic d={I.billet} /> Répartition des charges</h2>
          <div className="dc-g" style={{ gridTemplateColumns: `repeat(${b.charges.length}, minmax(0, 1fr))` }}>
            {b.charges.map((x) => (
              <div key={x.libelle} className="dc-t">
                <Ic d={x.libelle === "Taxe foncière" ? I.carte : I.brique} cls="dc-t-ic" />
                <span className="dc-t-l">{x.libelle}</span>
                <span className={`dc-chip${x.qui === "Locataire" ? " or" : ""}`}>{x.qui}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {b.clauses.length > 0 && (
        <>
          <h2 className="dv-h"><Ic d={I.doc} /> Les clauses</h2>
          <Cases t={b.clauses} />
        </>
      )}
      {c.locataire && (
        <>
          <h2 className="dv-h"><Ic d={I.perso} /> Le locataire</h2>
          <Cases t={c.locataire.tuiles} />
          <p className="dv-note dc-src">Registre national des entreprises (INSEE, INPI) et comptes déposés au greffe.</p>
        </>
      )}
    </>} />
  );
}

/* --------------------- L'essentiel : la même chose, en listes (MAV, 16/12) */
/* « Dans une liste on lit et basta » : une page de synthèse, comme l'état
   financier — des lignes libellé | valeur, de petits pictos dans les titres
   seulement. Elle précède les pages détaillées (le local, le bail). */
type Ligne = [string, string, string?];
function Liste({ l }: { l: Ligne[] }) {
  if (!l.length) return null;
  return (
    <table className="dv-tab cond dc-liste">
      <tbody>{l.map(([k, v, sous], i) => (
        /* MAV, 16/12 : jamais deux lignes. Une valeur longue (« Au sous-sol
           avec monte-charge ») passe en corps plus petit plutôt qu'à la ligne. */
        <tr key={k + i} className={k.length * 0.9 + v.length * 1.05 + (sous?.length ?? 0) * 0.75 > 35 ? "long" : undefined}>
          <td>{k}</td><td className="r">{v}{sous && <i> · {sous}</i>}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}
const lignesDe = (t: Tuile[]): Ligne[] => t.map((x) => [x.libelle, String(x.valeur ?? ""), x.sous]);

export function PageEssentiel({ c, pied }: { c: C; pied: string }) {
  const local: Ligne[] = [
    ...c.recap.filter(([, v]) => v).map(([k, v]) => [k, v] as Ligne),
    /* Un atout sans valeur propre (« Extraction ») se lit « oui ». */
    ...c.atouts.map((a) => [a.libelle, a.valeur && a.valeur !== a.libelle ? a.valeur : "oui"] as Ligne),
  ];
  /* MAV, 16/12 : des libellés courts pour que rien ne passe sur deux lignes ;
     la révision porte son indice, le dépôt de garantie dit s'il est révisable. */
  const bail = lignesDe(c.essentiel.bail);
  const aPart = c.essentiel.surfacesAPart;
  return (
    <>
      <Page titre="L'essentiel" picto={I.doc} pied={pied} compact enfants={<>
        <div className="dc-ess">
          <div className="dc-duo">
            <div><h2 className="dv-h"><Ic d={I.boutique} /> Le local</h2><Liste l={local} /></div>
            {bail.length > 0 && <div><h2 className="dv-h"><Ic d={I.cal} /> Le bail</h2><Liste l={bail} /></div>}
          </div>
          {c.bail && (<><h2 className="dv-h"><Ic d={I.cle} /> L&apos;état locatif</h2><TableEtatLocatif b={c.bail} /></>)}
          {c.lots.length > 1 && !aPart && (<><h2 className="dv-h"><Ic d={I.plans} /> Le détail des surfaces</h2><TableSurfaces c={c} /></>)}
          <div className="dc-duo">
            <div>{c.copro.length > 0 && <><h2 className="dv-h"><Ic d={I.brique} /> La copropriété</h2><Liste l={lignesDe(c.copro)} /></>}</div>
            <div>{c.locataire && <><h2 className="dv-h"><Ic d={I.perso} /> Le locataire</h2><Liste l={lignesDe(c.locataire.tuiles)} /></>}</div>
          </div>
        </div>
      </>} />
      {/* MAV, 16/12 : « si ça déborde on passe sur deux pages en mettant le
          détail des surfaces seul sur la page d'après ». */}
      {aPart && (
        <Page titre="Le détail des surfaces" picto={I.plans} pied={pied} compact enfants={<>
          <div className="dc-ess"><TableSurfaces c={c} /></div>
        </>} />
      )}
    </>
  );
}

/* ------------------------- État financier : revenus et charges, un tableau */
export function RevenusCharges({ d }: { d: DossierVente }) {
  const loyer = d.revenusTot.actuel;
  /* Le revenu net se cumule ligne après ligne : chaque charge retire sa part non récupérable. */
  const nonRecup = (x: DossierVente["charges"][number]) => x.nonRecup ?? Math.max(0, (x.total ?? 0) - (x.recup ?? 0));
  const avec = d.charges.filter((x) => (x.total ?? 0) > 0);
  const lignes = avec.map((x, i) => ({ ...x, net: loyer - avec.slice(0, i + 1).reduce((s, y) => s + nonRecup(y), 0) }));
  const net = lignes.length ? lignes[lignes.length - 1].net : loyer;
  const e = (n?: number) => (n === undefined ? "n.c." : `${group(Math.round(n))} €/an`);
  return (
    <>
      <h2 className="dv-h"><Ic d={I.main} /> Revenus et charges</h2>
      <table className="dv-tab fin">
        <thead><tr><th>Poste</th><th className="c">Montant</th><th className="c">dont récupérable</th><th className="r">Revenu net</th></tr></thead>
        <tbody>
          <tr><td>Loyer hors charges</td><td className="c">{e(loyer)}</td><td className="c gris">—</td><td className="r">{e(loyer)}</td></tr>
          {lignes.map((x, i) => (
            <tr key={i}><td>− {x.type}</td><td className="c">{e(x.total)}</td><td className="c">{e(x.recup ?? 0)}</td><td className="r">{e(x.net)}</td></tr>
          ))}
        </tbody>
        {lignes.length > 0 && (
          <tfoot><tr><td className="tot">Total des charges</td><td className="c">{e(d.chargesTot.total)}</td><td className="c">{e(d.chargesTot.recup)}</td><td className="r or">{e(net)}</td></tr></tfoot>
        )}
      </table>
    </>
  );
}

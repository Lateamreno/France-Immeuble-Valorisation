// L'estimation de découpe et la grille de prix, en pages A4 (lot B de la
// vente au détail, MAV, 19/12/26). La page sert d'aperçu à l'écran et de
// source des deux PDF : `quoi = "estimation"` donne l'estimation complète, la
// grille en dernière page ; `quoi = "grille"` la grille seule, document à part
// de l'opération. Rien n'est recalculé ici hors `calculerEstimationDecoupe`.
import type { EstimationDecoupe, EstimationDecoupeGardee, LigneGrille } from "@/lib/bo/estimation-decoupe";

const eur = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;
const signe = (n: number) => `${n >= 0 ? "+" : "−"} ${Math.abs(Math.round(n)).toLocaleString("fr-FR")} €`;
const pct = (n?: number, d = 2) => (n === undefined ? "—" : `${n.toFixed(d).replace(".", ",")} %`);
const m2 = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} m²`;
const millions = (n: number) => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} M€`;
  return eur(n);
};

export type ContexteDoc = {
  vendeur: string;
  adresse: string;
  /** « Nanterre (92) ». */
  ville: string;
  agent: { nom: string; poste?: string };
  date: string;
};

function Entete() {
  return (
    <div className="edc-entete">
      <b>FRANCE <i>IMMEUBLE</i></b>
      <span className="tr" />
      <span>Spécialiste de l&apos;immeuble de rapport</span>
    </div>
  );
}

function Pied({ n, total, quoi }: { n: number; total: number; quoi: string }) {
  return (
    <div className="edc-pied">
      <span>FRANCE IMMEUBLE · {quoi} — document confidentiel, sans valeur contractuelle</span>
      <span>{n} / {total}</span>
    </div>
  );
}

/* Les fourchettes de la V2 (Île-de-France). */
const FOURCHETTES = [
  ["Géomètre-expert", "Rédige l'EDD et le règlement de copropriété, plans et Carrez", "4 000 € – 8 000 € HT"],
  ["Notaire", "Enregistre le règlement de copropriété", "2 000 € – 5 000 €"],
  ["Diagnostiqueur — DTG", "Diagnostic technique global", "1 200 € – 3 000 € HT"],
  ["Diagnostiqueur — DPE immeuble", "DPE collectif de l'immeuble", "1 000 € – 2 500 €"],
  ["Diagnostiqueur — par lot", "DPE, amiante, plomb, électricité, gaz, ERP", "250 € – 500 € / lot"],
  ["Commissaire de justice", "Signification des congés et des offres", "100 € – 200 € / acte"],
  ["Syndic provisoire", "Gestion la première année", "150 € – 250 € / lot / an"],
];
const TRAVAUX = [
  ["Rafraîchissement", "au m²", "250 € – 450 € / m²"],
  ["Rénovation complète", "au m²", "800 € – 1 500 € / m²"],
  ["Peinture complète F2 / F3", "forfait", "5 000 € – 7 500 €"],
  ["Sol complet", "au m²", "40 € – 120 € / m²"],
  ["Mise aux normes électriques", "forfait", "4 000 € – 8 000 €"],
  ["Salle de bain", "forfait", "4 000 € – 8 000 €"],
  ["Cuisine équipée", "forfait", "4 000 € – 10 000 €"],
];

type Rangee =
  | { k: "titre"; titre: string }
  | { k: "ligne"; l: LigneGrille }
  | { k: "annexes"; libelle: string; lignes: LigneGrille[] }
  | { k: "sous"; titre: string; surface: number; prix: number }
  | { k: "total"; unites: number; prix: number };

/** Le poids d'une rangée dans la page : une ligne qui porte ses annexes en prend plus. */
const poids = (r: Rangee) =>
  r.k === "ligne" && r.l.annexes.length ? 1.45
  /* La dernière rangée emporte avec elle la note (et l'alerte) de bas de grille. */
  : r.k === "total" ? 4.5 : 1;
/** Ce que tient une page : la première a son en-tête et ses trois cases. */
const PLACE_PREMIERE = 30;
const PLACE_SUITE = 37;

/**
 * Les rangées de la grille, à plat : titres de groupe, lots, sous-totaux,
 * total. Les annexes vendues seules d'une même nature tiennent sur une rangée
 * (« 4 parkings — n° 12, 13, 18, 20 ») : chiffrées une à une, elles noieraient
 * la grille.
 */
function rangeesGrille(lignes: LigneGrille[], total: number): Rangee[] {
  const out: Rangee[] = [];
  const groupe = (titre: string, ls: LigneGrille[], annexes = false) => {
    if (!ls.length) return;
    out.push({ k: "titre", titre });
    if (annexes) {
      const parNature = new Map<string, LigneGrille[]>();
      for (const l of ls) parNature.set(l.designation, [...(parNature.get(l.designation) ?? []), l]);
      for (const [nature, xs] of parNature) {
        const lib = `${xs.length} ${nature.toLowerCase()}${xs.length > 1 && !/s$/i.test(nature) ? "s" : ""}`;
        out.push({ k: "annexes", libelle: lib, lignes: xs });
      }
    } else {
      for (const l of ls) out.push({ k: "ligne", l });
    }
    out.push({
      k: "sous", titre: `Sous-total ${titre.toLowerCase()}`,
      surface: ls.reduce((t, l) => t + (l.surface || 0), 0), prix: ls.reduce((t, l) => t + (l.prixHai || 0), 0),
    });
  };
  groupe("Logements", lignes.filter((l) => !l.annexeSeule && l.destination === "Logement"));
  groupe("Locaux", lignes.filter((l) => !l.annexeSeule && l.destination !== "Logement"));
  groupe("Annexes vendues seules", lignes.filter((l) => l.annexeSeule), true);
  out.push({ k: "total", unites: lignes.length, prix: total });
  return out;
}

/** Les rangées réparties en pages. */
export function pagesGrille(lignes: LigneGrille[], total: number): Rangee[][] {
  const rangs = rangeesGrille(lignes, total);
  const pages: Rangee[][] = [[]];
  let place = PLACE_PREMIERE;
  let pris = 0;
  for (const r of rangs) {
    const w = poids(r);
    /* Un titre de groupe ne reste pas seul en bas de page. */
    const besoin = r.k === "titre" ? w + 1 : w;
    if (pris + besoin > place && pages[pages.length - 1].length) {
      pages.push([]);
      place = PLACE_SUITE;
      pris = 0;
    }
    pages[pages.length - 1].push(r);
    pris += w;
  }
  return pages;
}

function TableGrille({ rangees, taux }: { rangees: Rangee[]; taux: number }) {
  const net = (hai: number) => Math.round(hai / (1 + taux / 100));
  return (
    <table className="edc-t serre">
      <thead>
        <tr>
          <th>Lot</th><th>Désignation</th><th className="n">Surface</th><th>Situation</th>
          <th className="n">Prix HAI</th><th className="n">Prix au m²</th><th className="n">Net vendeur</th>
        </tr>
      </thead>
      <tbody>
        {rangees.map((r, i) => {
          if (r.k === "titre") return <tr key={i} className="grp"><td colSpan={7}>{r.titre}</td></tr>;
          if (r.k === "sous") {
            return (
              <tr key={i} className="tot">
                <td colSpan={2}>{r.titre}</td>
                <td className="n">{r.surface > 0 ? m2(r.surface) : "—"}</td><td />
                <td className="n">{eur(r.prix)}</td><td /><td className="n">{eur(net(r.prix))}</td>
              </tr>
            );
          }
          if (r.k === "total") {
            return (
              <tr key={i} className="fort">
                <td colSpan={4}>Total — {r.unites} unité{r.unites > 1 ? "s" : ""} de vente</td>
                <td className="n">{eur(r.prix)}</td><td /><td className="n">{eur(net(r.prix))}</td>
              </tr>
            );
          }
          if (r.k === "annexes") {
            const prix = r.lignes.reduce((t, l) => t + (l.prixHai || 0), 0);
            const tous = r.lignes.every((l) => l.prixHai > 0);
            return (
              <tr key={i}>
                <td>{r.lignes.map((l) => l.numero).filter(Boolean).join(", ") || "—"}</td>
                <td>{r.libelle}</td>
                <td className="n">—</td>
                <td>{r.lignes.every((l) => !l.occupe) ? "Libres" : r.lignes.every((l) => l.occupe) ? "Occupés" : "Mixte"}</td>
                <td className="n or">{tous ? eur(prix) : prix > 0 ? `${eur(prix)} (en partie)` : "à chiffrer"}</td>
                <td className="n">—</td>
                <td className="n">{prix > 0 ? eur(net(prix)) : "—"}</td>
              </tr>
            );
          }
          const l = r.l;
          return (
            <tr key={i}>
              <td>{l.numero || "—"}</td>
              <td>{l.designation}{l.annexes.length > 0 && <small>avec {l.annexes.join(", ")}</small>}</td>
              <td className="n">{l.surface > 0 ? m2(l.surface) : "—"}</td>
              <td>{l.occupe ? "Occupé" : "Libre"}</td>
              <td className="n or">{l.prixHai > 0 ? eur(l.prixHai) : "à chiffrer"}</td>
              <td className="n">{l.prixHai > 0 && l.surface > 0 ? eur(l.prixHai / l.surface) : "—"}</td>
              <td className="n">{l.prixHai > 0 ? eur(net(l.prixHai)) : "—"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function PagesGrille({ g, e, c, depart, totalPages }: { g: EstimationDecoupeGardee; e: EstimationDecoupe; c: ContexteDoc; depart: number; totalPages: number }) {
  const taux = g.formules.tauxForfait;
  const pages = pagesGrille(g.lignes, e.decoupeHai);
  return (
    <>
      {pages.map((rangees, i) => {
        const derniere = i === pages.length - 1;
        return (
          <section className="edc-page" key={i}>
            <Entete />
            {i === 0 ? (
              <>
                <div>
                  <div className="edc-sur">Vente à la découpe · confidentiel</div>
                  <h2 className="edc-h1" style={{ fontSize: "18pt" }}>Grille de prix prévisionnelle</h2>
                  <p className="edc-lead" style={{ marginTop: "2mm" }}>
                    {c.vendeur ? `${c.vendeur} · ` : ""}{c.adresse}{c.ville ? ` — ${c.ville}` : ""} · {e.lotsPrincipaux} lot{e.lotsPrincipaux > 1 ? "s" : ""} principa{e.lotsPrincipaux > 1 ? "ux" : "l"} · au {c.date}
                  </p>
                </div>
                <div className="edc-cartes">
                  <div className="edc-carte"><small>Surface des lots</small><b>{m2(Math.round(e.surface * 100) / 100)}</b><span>lots principaux</span></div>
                  <div className="edc-carte"><small>Total HAI</small><b>{eur(e.decoupeHai)}</b><span>honoraires inclus</span></div>
                  <div className="edc-carte"><small>Net vendeur</small><b>{eur(e.decoupeHai - e.forfait.commission)}</b><span>honoraires de {pct(taux, 0)} du net vendeur</span></div>
                </div>
              </>
            ) : (
              <div className="edc-sur">Grille de prix prévisionnelle — suite</div>
            )}
            <TableGrille rangees={rangees} taux={taux} />
            {derniere && e.sansPrix.length > 0 && (
              <div className="edc-alerte">
                {e.sansPrix.length} unité{e.sansPrix.length > 1 ? "s" : ""} sans prix ({e.sansPrix.map((l) => l.numero || l.designation).join(", ")}) : elle{e.sansPrix.length > 1 ? "s ne sont" : " n'est"} pas comptée{e.sansPrix.length > 1 ? "s" : ""} dans le total.
              </div>
            )}
            {derniere && (
              <p className="edc-note">
                Prix honoraires d&apos;agence inclus, pour des lots vendus libres sauf mention ; un lot vendu occupé peut subir une décote
                qui dépend du bail et du profil du locataire. Les caves et parkings rattachés sont compris dans le prix du lot avec lequel
                ils se vendent. Net vendeur après honoraires de {pct(taux, 0)} du net vendeur. Grille prévisionnelle, à confirmer lot par lot
                au lancement de la commercialisation.
              </p>
            )}
            <Pied n={depart + i} total={totalPages} quoi="grille de prix" />
          </section>
        );
      })}
    </>
  );
}

export function EstimationDecoupeDoc({
  g, e, c, quoi, nu,
}: {
  g: EstimationDecoupeGardee; e: EstimationDecoupe; c: ContexteDoc;
  quoi: "estimation" | "grille"; nu?: boolean;
}) {
  const nbGrille = pagesGrille(g.lignes, e.decoupeHai).length;
  if (quoi === "grille") {
    return <div className={`edc${nu ? " nu" : ""}`}><PagesGrille g={g} e={e} c={c} depart={1} totalPages={nbGrille} /></div>;
  }
  const T = 6 + nbGrille;
  const fo = g.formules;
  return (
    <div className={`edc${nu ? " nu" : ""}`}>
      {/* 1 — l'écart de valeur */}
      <section className="edc-page">
        <Entete />
        <div>
          <div className="edc-sur">Estimation de découpe · vente au détail · confidentiel</div>
          <h1 className="edc-h1">Mise en copropriété &amp; <mark>vente à la découpe</mark></h1>
        </div>
        <div className="edc-cartes">
          <div className="edc-carte"><small>Vendeur</small><b>{c.vendeur || "—"}</b><span>{c.adresse}{c.ville ? ` — ${c.ville}` : ""}</span></div>
          <div className="edc-carte">
            <small>Immeuble</small><b>{c.adresse}{c.ville ? ` — ${c.ville}` : ""}</b>
            <span>{e.lotsPrincipaux} lots · {e.occupes} occupé{e.occupes > 1 ? "s" : ""} · {e.libres} libre{e.libres > 1 ? "s" : ""}{e.surface > 0 ? ` · ${m2(Math.round(e.surface))}` : ""}</span>
          </div>
        </div>
        <div className="edc-signe">Un immeuble, France Immeuble.</div>
        <div>
          <div className="edc-sur">L&apos;écart de valeur</div>
          <h2 className="edc-h2">Découpe ou bloc : le prix que le marché de l&apos;investissement ne peut pas payer</h2>
          <p className="edc-lead">
            En bloc, l&apos;acheteur est un investisseur : il achète un rendement, donc un prix plafonné. À la découpe, chaque lot
            s&apos;adresse à un occupant ou à un petit investisseur, à un prix au m² que le rendement rendrait inatteignable pour un
            acheteur en bloc.
          </p>
        </div>
        <div className="edc-bloc">
          <span className="tag">Vente en bloc</span>
          <div className="gros">{millions(e.bloc.hai)}</div>
          <div className="edc-lignes">
            <div><span>Prix au m²</span><b>{e.bloc.prixM2 ? `${eur(e.bloc.prixM2)}/m²` : "—"}</b></div>
            <div><span>Rendement (loyers en place)</span><b>{pct(e.bloc.rendement)}</b></div>
            <div><span>Profil acheteur</span><b>Investisseur professionnel</b></div>
          </div>
        </div>
        <div className="edc-bloc fort">
          <span className="tag">Vente à la découpe</span>
          <div className="gros">{millions(e.decoupeHai)}</div>
          <div className="edc-lignes">
            <div><span>Prix au m²</span><b>{e.decoupe.prixM2 ? `${eur(e.decoupe.prixM2)}/m²` : "—"}</b></div>
            <div><span>Rendement implicite</span><b>{pct(e.decoupe.rendement)}</b></div>
            <div><span>Profil acheteur</span><b>Occupants et particuliers</b></div>
          </div>
        </div>
        <div className="edc-surplus">
          <b>{signe(e.surplus).replace(" €", "")} €{e.surplusPct !== undefined ? ` · ${e.surplusPct >= 0 ? "+" : "−"}${Math.abs(Math.round(e.surplusPct))} %` : ""}</b>
          <span>Écart de valeur entre la découpe et le bloc, prix honoraires inclus</span>
        </div>
        <Pied n={1} total={T} quoi="estimation de découpe" />
      </section>

      {/* 2 — les deux voies, les obligations */}
      <section className="edc-page">
        <Entete />
        <div>
          <div className="edc-sur">Les deux voies, lucidement</div>
          <h2 className="edc-h2">Vente en bloc ou vente à la découpe</h2>
          <span className="edc-pill">Vente en bloc</span>
          <ul className="edc-liste">
            <li>Acheteurs investisseurs professionnels</li>
            <li>Pas de difficulté de financement</li>
            <li>Vente rapide, en off-market</li>
            <li>Mais un prix plafonné par le rendement</li>
          </ul>
          <span className="edc-pill">Vente à la découpe</span>
          <ul className="edc-liste">
            <li>Demande du temps : congés pour vente, commercialisation, mise en copropriété</li>
            <li>Demande l&apos;avance de frais : syndic, mise en copropriété, travaux le cas échéant</li>
            <li>Indemnités d&apos;éviction : en résidentiel pour accélérer un départ ; en commercial seulement le cas échéant, lorsque le loyer est manifestement sous-évalué</li>
            <li>Mais une valeur nettement supérieure au bloc</li>
          </ul>
          <p className="edc-lead">Les deux voies restent ouvertes : tant que le premier lot n&apos;est pas vendu, l&apos;immeuble demeure cessible en bloc.</p>
        </div>
        <div>
          <div className="edc-sur">Le cadre à respecter</div>
          <h2 className="edc-h2">Les obligations de la vente à la découpe</h2>
          <div className="edc-puces">
            <span><b>Congé pour vente</b> · pour vendre libres les lots qui peuvent l&apos;être</span>
            <span><b>Préemption du locataire</b> · loi du 31 décembre 1975 et loi du 6 juillet 1989</span>
            <span><b>DTG</b> · diagnostic technique global</span>
            <span><b>DPE de l&apos;immeuble</b> · collectif</span>
            <span><b>Diagnostics</b> · par lot</span>
            <span><b>PPPT</b> · plan pluriannuel de travaux</span>
            <span><b>Carnet d&apos;entretien</b></span>
            <span><b>Géomètre-expert</b> · EDD et règlement de copropriété (Carrez compris)</span>
            <span><b>Notaire</b> · publie le règlement de copropriété</span>
            <span><b>Syndic provisoire</b> · mis en place à la première vente</span>
            <span><b>Travaux</b> · lots libres, le cas échéant</span>
            <span><b>PLU / mairie</b> · autorisation préalable si requise</span>
            <span><b>Commerces</b> · droit de préférence du locataire (loi Pinel) le cas échéant</span>
          </div>
        </div>
        <Pied n={2} total={T} quoi="estimation de découpe" />
      </section>

      {/* 3 — postes de frais, travaux */}
      <section className="edc-page">
        <Entete />
        <div>
          <div className="edc-sur">Postes de frais</div>
          <h2 className="edc-h2">Postes de frais et fourchettes indicatives</h2>
          <table className="edc-t">
            <thead><tr><th>Intervenant</th><th>Mission</th><th className="n">Fourchette</th></tr></thead>
            <tbody>{FOURCHETTES.map(([a, b, f]) => <tr key={a}><td><b>{a}</b></td><td>{b}</td><td className="n or">{f}</td></tr>)}</tbody>
          </table>
          <p className="edc-note">Fourchettes indicatives en Île-de-France, affinées par des devis réels lors de la sélection des intervenants. Ces frais sont à la charge du vendeur.</p>
        </div>
        <div>
          <div className="edc-sur">Travaux des lots libres — le cas échéant</div>
          <h2 className="edc-h2">Grille de prix indicative des travaux</h2>
          <table className="edc-t">
            <thead><tr><th>Prestation</th><th>Unité</th><th className="n">Fourchette</th></tr></thead>
            <tbody>{TRAVAUX.map(([a, b, f]) => <tr key={a}><td><b>{a}</b></td><td>{b}</td><td className="n or">{f}</td></tr>)}</tbody>
          </table>
        </div>
        <Pied n={3} total={T} quoi="estimation de découpe" />
      </section>

      {/* 4 — la mission, les deux formules */}
      <section className="edc-page">
        <Entete />
        <div>
          <div className="edc-sur">Notre mission</div>
          <h2 className="edc-h2">Les prestations France Immeuble</h2>
          <ol className="edc-etapes">
            <li><i>1</i><div><b>Définition de la grille de prix</b><span>Valorisation lot par lot et stratégie de séquencement des ventes.</span></div></li>
            <li><i>2</i><div><b>Gestion des congés et des offres</b><span>Négociation et envoi des congés pour vente et des offres valant préemption, dans le respect du calendrier légal.</span></div></li>
            <li><i>3</i><div><b>Devis, négociation et sélection des intervenants</b><span>Géomètre, notaire, diagnostiqueur, entreprises : mise en concurrence et coordination.</span></div></li>
            <li><i>4</i><div><b>Commercialisation</b><span>En interne sur les principaux canaux de diffusion, avec les équipes France Immeuble.</span></div></li>
            <li><i>5</i><div><b>Mise en place du syndic provisoire</b><span>Mise en concurrence et sélection : proximité, notation, sérieux et prix.</span></div></li>
          </ol>
        </div>
        <div>
          <div className="edc-sur">Proposition financière</div>
          <h2 className="edc-h2">Deux formules au choix</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: "4mm" }}>
            <div className="edc-formule">
              <header><small>Formule 1</small><b>Forfaitaire</b></header>
              <div className="edc-lignes">
                <div><span>Honoraires de montage</span><b>{eur(fo.montageOccupe)} / lot occupé · {eur(fo.montageLibre)} / lot libre</b></div>
                <div><span>Montant total ({e.occupes} occupé{e.occupes > 1 ? "s" : ""}, {e.libres} libre{e.libres > 1 ? "s" : ""})</span><b>{eur(e.forfait.montage)} TTC</b></div>
                <div><span>dont à la signature</span><b>{eur(e.forfait.signature)}</b></div>
                <div><span>solde à la première vente</span><b>{eur(e.forfait.solde)}</b></div>
                <div><span>Commission de vente (charge vendeur)</span><b>{pct(fo.tauxForfait, 0)} TTC du net vendeur — {eur(e.forfait.commission)}</b></div>
              </div>
              <div className="illu"><span>Illustration sur la découpe</span><b>{eur(e.forfait.total)} TTC</b></div>
            </div>
            <div className="edc-formule fort">
              <header><small>Formule 2</small><b>Au succès</b></header>
              <div className="edc-lignes">
                <div><span>Forfait de montage à la signature</span><b>{eur(fo.forfaitSucces)} TTC</b></div>
                <div><span>Commission de vente (charge vendeur)</span><b>{pct(fo.tauxSucces, 0)} TTC du net vendeur — {eur(e.succes.commission)}</b></div>
              </div>
              <div className="illu"><span>Illustration sur la découpe</span><b>{eur(e.succes.total)} TTC</b></div>
            </div>
          </div>
          <p className="edc-note barre">
            Honoraires de montage facturés au titre d&apos;une mission de structuration distincte du mandat, réglés à la signature
            puis, pour le solde, à l&apos;issue de la première vente. Commission de vente à la charge exclusive du vendeur, perçue à
            chaque acte, sous mandat exclusif. Le prix notifié aux locataires en place est le prix net vendeur, non majoré des honoraires.
          </p>
        </div>
        <Pied n={4} total={T} quoi="estimation de découpe" />
      </section>

      {/* 5 — le déroulé */}
      <section className="edc-page">
        <Entete />
        <div>
          <div className="edc-sur">Calendrier prévisionnel</div>
          <h2 className="edc-h2">Déroulé indicatif et décaissements</h2>
          <ol className="edc-frise">
            <li><i>J0</i><div><b>Signature du contrat de mission</b><span>Lancement de la mission de structuration.</span><br /><em>Tranche signature : {eur(e.forfait.signature)}</em></div></li>
            <li><i>J+7</i><div><b>Réception des devis</b><span>Géomètre, diagnostiqueur, notaire, syndic.</span></div></li>
            <li><i>J+10</i><div><b>Sélection des intervenants</b><span>Mise en concurrence finalisée.</span></div></li>
            <li><i>J+15</i><div><b>Information des locataires et lancement des études</b><span>Explication du projet et premiers échanges ; lancement du DTG, des diagnostics et de la mission du géomètre.</span><br /><em>Acompte études</em></div></li>
            <li><i>J+45</i><div><b>Réception des livrables</b><span>DTG et diagnostics reçus.</span><br /><em>DTG et diagnostics : {eur(g.frais.dtg + g.frais.dpeImmeuble + g.frais.diagnosticLot * e.lotsPrincipaux)}</em></div></li>
            <li><i>J+60</i><div><b>Règlement de copropriété, congés et lancement des ventes</b><span>Réception du règlement de copropriété et de l&apos;EDD ; signature du mandat exclusif ; envoi des congés pour vente ; commercialisation des lots libres ou dont le départ est négocié.</span><br /><em>Géomètre et commissaire de justice : {eur(g.frais.geometre + g.frais.huissierActe * e.occupes)}</em></div></li>
            <li><i>J+60 →</i><div><b>Commercialisation, travaux et préemptions</b><span>Diffusion, travaux des lots libres le cas échéant, purge des préemptions.</span><br /><em>Travaux selon grille</em></div></li>
            <li><i>1re vente</i><div><b>Règlement de copropriété, syndic et solde du montage</b><span>L&apos;acte de règlement de copropriété est passé à la première vente, pour ne pas engager les frais avant ; mise en place du syndic provisoire ; solde des honoraires de montage ; première commission.</span><br /><em>Notaire, solde du montage, syndic</em></div></li>
            <li><i>Ensuite</i><div><b>Ventes successives</b><span>Vente des lots restants au fil des congés et des préemptions (lots occupés).</span><br /><em>Commissions successives</em></div></li>
          </ol>
          <p className="edc-note">Calendrier indicatif. Les lots occupés vendus occupés relèvent de l&apos;information préalable des locataires ; leur sortie s&apos;étale au fil des congés et des préemptions.</p>
        </div>
        <div className="edc-sign">
          <div className="tr" />
          <b>{c.agent.nom}</b>
          <span>{c.agent.poste || "France Immeuble"}</span>
        </div>
        <Pied n={5} total={T} quoi="estimation de découpe" />
      </section>

      {/* 6 — le bilan */}
      <section className="edc-page">
        <Entete />
        <div>
          <div className="edc-sur">Votre gain réel</div>
          <h2 className="edc-h2">Bilan simplifié : bloc ou découpe, frais déduits</h2>
          <p className="edc-lead">Les frais d&apos;opération sont retenus au prix médian des fourchettes, hors travaux.</p>
        </div>
        <table className="edc-t">
          <thead><tr><th>Frais d&apos;opération — hors travaux</th><th className="n">Base</th><th className="n">Total</th></tr></thead>
          <tbody>
            {e.frais.map((f) => <tr key={f.cle}><td>{f.libelle}</td><td className="n">{f.detail}</td><td className="n or">{eur(f.montant)}</td></tr>)}
            <tr className="tot"><td colSpan={2}>Total des frais d&apos;opération (hors travaux)</td><td className="n or">{eur(e.totalFrais)}</td></tr>
          </tbody>
        </table>
        <table className="edc-t noir">
          <thead><tr><th>Poste</th><th className="n">Vente en bloc</th><th className="n">Découpe — forfaitaire</th><th className="n">Découpe — au succès</th></tr></thead>
          <tbody>
            <tr><td>Prix de vente (honoraires inclus)</td><td className="n"><b>{eur(e.bilan.bloc.prix)}</b></td><td className="n"><b>{eur(e.bilan.forfait.prix)}</b></td><td className="n"><b>{eur(e.bilan.succes.prix)}</b></td></tr>
            <tr><td className="moins">− Honoraires France Immeuble</td><td className="n moins">− {eur(e.bilan.bloc.honoraires)}</td><td className="n moins">− {eur(e.bilan.forfait.honoraires)}</td><td className="n moins">− {eur(e.bilan.succes.honoraires)}</td></tr>
            <tr><td className="moins">− Frais d&apos;opération (hors travaux)</td><td className="n">—</td><td className="n moins">− {eur(e.bilan.forfait.frais)}</td><td className="n moins">− {eur(e.bilan.succes.frais)}</td></tr>
            <tr className="fort"><td>Net vendeur</td><td className="n">{eur(e.bilan.bloc.net)}</td><td className="n">{eur(e.bilan.forfait.net)}</td><td className="n">{eur(e.bilan.succes.net)}</td></tr>
          </tbody>
        </table>
        <div className="edc-gains">
          <div><small>Gain sur le bloc — formule forfaitaire</small><b>{signe(e.gainForfait)}</b><span>tous frais déduits</span></div>
          <div><small>Gain sur le bloc — formule au succès</small><b>{signe(e.gainSucces)}</b><span>tous frais déduits</span></div>
        </div>
        <p className="edc-note">Document confidentiel — proposition de mission, non contractuelle, à formaliser par un contrat de mission et un mandat. Estimation établie le {c.date}.</p>
        <Pied n={6} total={T} quoi="estimation de découpe" />
      </section>

      {/* 7 et suivantes — la grille */}
      <PagesGrille g={g} e={e} c={c} depart={7} totalPages={T} />
    </div>
  );
}

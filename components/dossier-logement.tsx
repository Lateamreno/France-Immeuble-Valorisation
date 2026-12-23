/* Le dossier d'un logement vide vendu seul (MAV, 18/12/26) : axé sur les
 * photos, les plans et l'emplacement ; ni état locatif ni état financier.
 * « Le logement » remplace l'état technique, et « Conditions financières et
 * copropriété » réunit le prix, la copropriété, les charges et la taxe
 * foncière, le vendeur et notre avis. */

import type { DossierVente } from "@/lib/bo/dossier-vente";
import { accepte, I, Ic, Page } from "@/components/dossier-vente";
import { BlocCopro } from "@/components/dossier-commerce";
import { group } from "@/lib/format";

const fr1 = (x?: number) => (x === undefined ? "n.c." : x.toFixed(1).replace(".", ","));
const eur = (x?: number) => (x === undefined ? "n.c." : `${group(x)} €`);
const nc = (s?: string) => (s && s.trim() ? s : "n.c.");

type L = NonNullable<DossierVente["logement"]>;

/** La couverture : la photo, l'essentiel du logement, le prix. */
export function CouvertureLogement({ d, l }: { d: DossierVente; l: L }) {
  return (
    <section className="dv-page dv-cv">
      <div className="dv-tranche">
        <span className="dv-tr-t">{l.nature}</span>
        <Ic d={I.doc} cls="dv-tr-ic" />
      </div>
      <div className="dv-in">
        <div className="dv-cv-h">
          <div className="dv-cv-card">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="dv-logo" src="/logos/fi-creme-bronze-fond-sombre.svg" alt="France Immeuble" />
            <b>{d.agence.nom}</b>
            <p>{d.agence.tel}<br />{d.agence.email}<br />{d.agence.site}</p>
          </div>
          <div className="dv-cv-ag">
            {d.agent.photo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img className="dv-ag-ph" src={d.agent.photo} alt="" />
              : <span className="dv-ag-ph vide" />}
            <b>{d.agent.nom}</b>
            <p>{d.agent.tel}<br />{d.agent.email}</p>
          </div>
        </div>
        <div className="dv-cv-photo">
          {d.photoPrincipale
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={d.photoPrincipale} alt="" />
            : <span className="dv-vide">Photo principale à ajouter</span>}
        </div>
        <div className="dv-cv-g">
          <div className="dv-case"><span className="dv-lab">Surface carrez</span><b>{d.surface > 0 ? group(d.surface) : "n.c."} <i>m²</i></b></div>
          <div className="dv-case large">
            <b className="dv-cible">{l.nature} libre</b>
            <div className="dv-chips"><span className="dv-chip"><Ic d={I.maison} cls="dv-chip-ic" />{l.resume}</span></div>
          </div>
          <div className="dv-case"><span className="dv-lab">DPE</span><b>{l.dpe ?? "n.c."}</b></div>
          <div className="dv-case"><span className="dv-lab">Prix au m²</span><b>{d.prix.m2 > 0 ? group(d.prix.m2) : "n.c."} <i>€/m²</i></b></div>
          <div className="dv-case large">
            <span className="dv-lab">{l.chargeVendeur ? "Prix de vente" : "Prix honoraires inclus"}</span>
            <b className="dv-prix">{group(d.prix.hai)} <i>€</i></b>
            <span className="dv-tvx">
              <Ic d={I.molette} cls="dv-ic pt" />
              {d.prix.travaux > 0 ? `${group(d.prix.travaux)} € de travaux à prévoir` : "Pas de travaux à prévoir"}
            </span>
          </div>
          <div className="dv-case"><span className="dv-lab">Étage</span><b>{l.etage ?? "—"}</b></div>
        </div>
        <div className="dv-cv-adr">{d.adresse}</div>
      </div>
    </section>
  );
}

/** « Le logement » : ce qu'on achète, ligne à ligne, puis l'immeuble. */
export function PageLogement({ d, l, pied }: { d: DossierVente; l: L; pied: string }) {
  return (
    <Page titre="Le logement" picto={I.maison} pied={pied} compact enfants={<>
      <h2 className="dv-h"><Ic d={I.maison} /> {l.nature}</h2>
      <table className="dv-tab cond">
        <tbody>{l.lignes.map(([k, v]) => <tr key={k}><td>{k}</td><td className="r">{v}</td></tr>)}</tbody>
      </table>
      {(l.quotidien.length > 0 || l.quotidienNote) && (
        <>
          <h2 className="dv-h"><Ic d={I.pin} /> Au quotidien</h2>
          {l.quotidien.length > 0 && (
            <table className="dv-tab cond">
              <tbody>{l.quotidien.map(([k, v]) => <tr key={k}><td>{k}</td><td className="r">{v}</td></tr>)}</tbody>
            </table>
          )}
          {l.quotidienNote && <div className="dv-savoir"><p>{l.quotidienNote}</p></div>}
          {l.quotidien.length > 0 && l.releveLe && (
            <p className="dv-note">Distances à vol d&apos;oiseau depuis l&apos;adresse, à 80 m par minute de marche. Source : OpenStreetMap, relevé du {l.releveLe.split("-").reverse().join("/")}.</p>
          )}
        </>
      )}
      <h2 className="dv-h"><Ic d={I.brique} /> L&apos;immeuble</h2>
      <table className="dv-tab cond">
        <tbody>
          <tr><td>Année de construction</td><td className="r">{d.annee ?? "n.c."}</td></tr>
          {d.etatGeneral && <tr><td>État général</td><td className="r">{d.etatGeneral}</td></tr>}
          {/* La page tient sur une feuille : avec « Au quotidien », les composants
              ne s'impriment que s'il reste de la place. */}
          {l.lignes.length + l.quotidien.length + d.composants.length <= 26 && d.composants.filter((c) => c.etat).map((c, i) => (
            <tr key={i}><td>{c.type}{c.materiau ? ` (${c.materiau})` : ""}</td><td className="r">{c.etat}</td></tr>
          ))}
        </tbody>
      </table>
    </>} />
  );
}

/** « Conditions financières et copropriété » : tout le récapitulatif (MAV, 18/12). */
export function PageConditionsLogement({ d, l, pied }: { d: DossierVente; l: L; pied: string }) {
  const f = l.frais;
  const total = d.prix.hai + f.total + d.prix.travaux;
  const copro = d.lot?.copro;
  return (
    <Page titre="Conditions financières et copropriété" picto={I.euro} pied={pied} compact enfants={<>
      <h2 className="dv-h"><Ic d={I.camembert} /> Coût d&apos;acquisition</h2>
      <table className="dv-tab fin">
        <thead><tr><th>Type de coût</th><th className="c">Montant</th><th className="c">Type de prix</th><th className="r">Prix</th></tr></thead>
        <tbody>
          {l.chargeVendeur ? (
            <tr><td>Prix de vente <i>(honoraires à la charge du vendeur)</i></td><td className="c">{eur(d.prix.hai)}</td><td className="c">= Prix de vente</td><td className="r">{eur(d.prix.hai)}</td></tr>
          ) : (<>
            <tr><td>Net vendeur</td><td className="c">{eur(d.prix.nv)}</td><td className="c">= Prix net vendeur</td><td className="r">{eur(d.prix.nv)}</td></tr>
            <tr><td>+ Honoraires TTC <i>({fr1(d.prix.taux)} %)</i></td><td className="c">{eur(d.prix.honos)}</td><td className="c">= Prix honoraires inclus</td><td className="r">{eur(d.prix.hai)}</td></tr>
          </>)}
          <tr><td>+ Frais d&apos;acte <i>({fr1(f.taux)} %)</i></td><td className="c">{eur(f.total)}</td><td className="c">= Prix acte en main</td><td className="r">{eur(d.prix.hai + f.total)}</td></tr>
          {d.prix.travaux > 0 && <tr><td>+ Travaux à prévoir</td><td className="c">{eur(d.prix.travaux)}</td><td className="c">= Coût total après travaux</td><td className="r">{eur(total)}</td></tr>}
        </tbody>
        <tfoot><tr><td colSpan={2} /><td className="c tot">Total</td><td className="r">{eur(total)}</td></tr></tfoot>
      </table>

      {f.total > 0 && (
        <p className="dv-note">
          Frais d&apos;acte au barème : droits de mutation {eur(f.droits)} ({String(f.tauxDroits).replace(".", ",")} %{f.departement ? `, taux du département ${f.departement}` : ""}),
          émoluments du notaire {eur(f.emoluments)} TTC, contribution de sécurité immobilière {eur(f.csi)},
          formalités et débours {eur(f.formalites)} (forfait), calculés sur {eur(f.base)}{l.chargeVendeur ? "" : ", le prix hors honoraires"}.
        </p>
      )}

      <BlocCopro cases={d.coproBloc} />
      {copro && copro.lot.length > 0 && (
        <table className="dv-tab cond">
          <tbody>{copro.lot.map(([k, v]) => <tr key={k}><td>{k}</td><td className="r">{v}</td></tr>)}</tbody>
        </table>
      )}

      <h2 className="dv-h"><Ic d={I.carte} /> Charges et taxe foncière</h2>
      <table className="dv-tab cond">
        <tbody>
          {d.charges.map((c, i) => <tr key={i}><td>{c.type}</td><td className="r">{c.total !== undefined ? `${group(c.total)} €/an` : "n.c."}</td></tr>)}
          {d.charges.length === 0 && <tr><td colSpan={2} className="gris">Charges et taxe foncière à venir.</td></tr>}
        </tbody>
      </table>
      {copro && (copro.travaux.length > 0 || copro.aPrevoir) && (
        <div className="dv-savoir">
          {copro.travaux.map((t) => <p key={t.libelle}><b>Travaux votés :</b> {t.libelle}{t.montant ? ` — ${t.montant}` : ""}{t.charge ? `, à la charge ${t.charge === "Vendeur" ? "du vendeur" : `de ${t.charge.toLowerCase()}`}` : ""}</p>)}
          {copro.aPrevoir && <p><b>À prévoir :</b> {copro.aPrevoir}</p>}
        </div>
      )}

      <h2 className="dv-h"><Ic d={I.perso} /> Vendeur et conditions</h2>
      <table className="dv-tab cond">
        <tbody>
          <tr><td>Profil du vendeur</td><td className="r">{nc(d.vendeur.profil)}</td></tr>
          <tr><td>Motif de la vente</td><td className="r">{nc(d.vendeur.motif)}</td></tr>
          <tr><td>Conditions de financement</td><td className="r">{accepte(d.conditions.financement)}</td></tr>
        </tbody>
      </table>

      {d.avis && (
        <>
          <h2 className="dv-h or"><Ic d={I.ampoule} /> Notre avis</h2>
          <div className="dv-avis">
            {d.agent.photo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={d.agent.photo} alt="" />
              : <span className="dv-ag-ph vide petite" />}
            <div className="dv-avis-t">{d.avis.split("\n").filter((p) => p.trim()).map((p, i) => <p key={i}>{p}</p>)}</div>
          </div>
        </>
      )}

      <div className="dv-prix-bar">{group(d.prix.hai)} <i>{l.chargeVendeur ? "€*" : "€ HAI"}</i></div>
      <p className="dv-note">
        {l.chargeVendeur
          ? <>*Honoraires d&apos;agence à la charge du vendeur, compris dans le prix.</>
          : <>*Prix TTC dont {group(d.prix.honos)} € d&apos;honoraires d&apos;agence à la charge de l&apos;acheteur soit {fr1(d.prix.taux)} % TTC du prix net vendeur.</>}
      </p>
    </>} />
  );
}

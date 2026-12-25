// Le comparatif des devis des intervenants d'une découpe (lot C), sur une
// page A4 couchée, au dessin de celui de Nanterre. Rien n'est calculé ici :
// tout sort de `comparatif` (lib/bo/devis-operation.ts).
import { posteDe, type Comparatif } from "@/lib/bo/devis-operation";

const eur2 = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const eur0 = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;
/** Un écart signé, à l'euro : « − 3 305 € », « + 425 € ». */
const ecart = (n: number) => {
  const r = Math.round(n);
  return r === 0 ? "0 €" : `${r > 0 ? "+" : "−"} ${Math.abs(r).toLocaleString("fr-FR")} €`;
};
const note = (n?: number) => (n === undefined ? "—" : `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} / 5`);

export type ContexteComparatif = {
  client: string;
  adresse: string;
  lots: number;
  /** D'où vient le budget : l'estimation de découpe enregistrée, ou les fourchettes par défaut. */
  budgetDeLEstimation: boolean;
  date: string;
};

export function ComparatifDevisDoc({ cp, c, nu }: { cp: Comparatif; c: ContexteComparatif; nu?: boolean }) {
  const vide = cp.groupes.length === 0;
  return (
    <div className={`ddc cdv${nu ? " nu" : ""}`}>
      <section className="ddc-feuille cdv-feuille">
        <div className="cdv-haut">
          <b className="marque">FRANCE <i>IMMEUBLE</i></b>
          <span>Spécialiste de l&apos;immeuble de rapport</span>
        </div>
        <div className="cdv-titre">
          <div>
            <small>Consultation prestataires · confidentiel</small>
            <h1>Comparatif des devis</h1>
          </div>
          <div className="cl">
            <b>{c.client}</b>
            <span>{c.adresse}{c.lots ? ` · ${c.lots} lot${c.lots > 1 ? "s" : ""} principa${c.lots > 1 ? "ux" : "l"}` : ""}</span>
            <span>Mise en copropriété &amp; vente à la découpe · Montants TTC</span>
          </div>
        </div>

        {vide ? <p className="cdv-vide">Aucun devis chiffré pour l&apos;instant.</p> : (
          <table className="cdv-t">
            <thead>
              <tr><th>Société</th><th>Prestations</th><th className="n">Prix TTC</th><th className="c">Note Google</th><th className="c">Avis</th><th className="c">Délai de réponse</th></tr>
            </thead>
            {cp.groupes.map((g) => (
              <tbody key={g.poste}>
                <tr className="poste"><td colSpan={6}>{posteDe(g.poste).titre}</td></tr>
                {g.lignes.map((l) => (
                  <tr key={l.id} className={l.statut === "retenu" ? "ret" : undefined}>
                    <td className="so">
                      {l.societe}
                      {(l.statut === "retenu" || l.statut === "a_valider" || l.marque) && (
                        <span className="bs">
                          {l.statut === "retenu" && <span className="b ret">Retenu</span>}
                          {l.statut === "a_valider" && <span className="b val">À valider</span>}
                          {l.marque && <span className="b mrq">{l.marque}</span>}
                        </span>
                      )}
                    </td>
                    <td className="pr">
                      {l.volet && !(l.prestations ?? "").toLowerCase().startsWith(l.volet.toLowerCase()) && <b>{l.volet} : </b>}
                      {l.prestations || "—"}
                    </td>
                    <td className="n">{eur2(l.montantTtc!)}</td>
                    <td className="c">{note(l.note)}</td>
                    <td className="c">{l.avis ?? "—"}</td>
                    <td className="c">{l.delai === undefined ? "—" : `${l.delai} j`}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        )}

        {!vide && (
          <>
            <h2 className="cdv-h2">Comparaison au budget prévisionnel</h2>
            <table className="cdv-t cdv-b">
              <thead>
                <tr><th>Poste</th><th className="n">Prévisionnel</th><th className="n">Devis le moins cher</th><th className="n">Écart</th><th className="n">Devis médian</th><th className="n">Écart</th><th className="n">Devis le plus cher</th></tr>
              </thead>
              <tbody>
                {cp.comparaison.map((l) => (
                  <tr key={l.poste}>
                    <td>{posteDe(l.poste).court}{l.n === 1 ? <small> (un seul devis)</small> : null}</td>
                    <td className="n">{l.prevu === undefined ? "—" : eur0(l.prevu)}</td>
                    <td className="n">{eur2(l.min)}</td>
                    <td className={`n e${l.prevu !== undefined && l.min > l.prevu ? " plus" : ""}`}>{l.prevu === undefined ? "—" : ecart(l.min - l.prevu)}</td>
                    <td className="n">{eur2(l.mediane)}</td>
                    <td className={`n e${l.prevu !== undefined && l.mediane > l.prevu ? " plus" : ""}`}>{l.prevu === undefined ? "—" : ecart(l.mediane - l.prevu)}</td>
                    <td className="n">{eur0(l.max)}</td>
                  </tr>
                ))}
                <tr className="tot">
                  <td>Total</td>
                  <td className="n">{cp.total.prevu === undefined ? "—" : eur0(cp.total.prevu)}</td>
                  <td className="n">{eur2(cp.total.min)}</td>
                  <td className="n e">{cp.total.prevu === undefined ? "—" : ecart(cp.total.min - cp.total.prevu)}</td>
                  <td className="n">{eur2(cp.total.mediane)}</td>
                  <td className="n e">{cp.total.prevu === undefined ? "—" : ecart(cp.total.mediane - cp.total.prevu)}</td>
                  <td className="n">{eur0(cp.total.max)}</td>
                </tr>
              </tbody>
            </table>
            <p className="cdv-note">
              Prévisionnel : {c.budgetDeLEstimation ? "frais d'opération de l'estimation de découpe" : "fourchettes usuelles d'Île-de-France (aucune estimation de découpe enregistrée)"}.
              Un poste chiffré en plusieurs volets se compare volet par volet.
            </p>

            <div className="cdv-concl" style={{ gridTemplateColumns: `22mm repeat(${cp.conclusions.length}, 1fr)` }}>
              <div className="lib">Conclusion</div>
              {cp.conclusions.map((k) => (
                <div key={k.poste}>
                  <small>{posteDe(k.poste).court}</small>
                  <b>{k.titre || "—"}</b>
                  <span>{k.texte}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="cdv-pied">FRANCE IMMEUBLE · Document confidentiel établi à partir des devis reçus — montants TTC, susceptibles de révision par les prestataires · {c.date}</div>
      </section>
    </div>
  );
}

// Le tableau de bord de la vente au détail (MAV, 18/12/26 ; cadrage validé :
// artifact « Vente au détail »). Une opération par immeuble découpé, ou par
// bien vendu seul (une maison) ; ses lots rangés par étape. En tête de chaque
// opération, l'avancement et le chiffre d'affaires réalisé sur le visé.
//
// Composant serveur : rien à cliquer ici que des liens vers les fiches.
import Link from "next/link";
import { euros } from "@/lib/format";
import { ETAPES, type OperationDetail } from "@/lib/bo/vente-detail";

const ke = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} M€` : `${Math.round(n / 1000).toLocaleString("fr-FR")} k€`);

export function VenteDetail({ operations }: { operations: OperationDetail[] }) {
  const t = operations.reduce((a, o) => ({
    lots: a.lots + o.totaux.lots, vendus: a.vendus + o.totaux.vendus, enLigne: a.enLigne + o.totaux.enLigne,
    offres: a.offres + o.totaux.offres, realise: a.realise + o.totaux.realise, vise: a.vise + o.totaux.vise,
  }), { lots: 0, vendus: 0, enLigne: 0, offres: 0, realise: 0, vise: 0 });

  return (
    <div className="dec vdt">
      <div className="dec-top">
        <span className="dec-h">Vente au détail</span>
        <span className="dec-sub">
          {operations.length} opération{operations.length > 1 ? "s" : ""} · {t.lots} lot{t.lots > 1 ? "s" : ""} · lots de découpe, appartements et maisons
        </span>
      </div>

      <div className="dec-tuiles">
        <Tuile k="Lots en vente" v={String(t.lots - t.vendus)} d={`${t.lots} au total`} />
        <Tuile k="En ligne" v={String(t.enLigne)} d="Leboncoin, SeLoger" />
        <Tuile k="Offres, compromis" v={String(t.offres)} />
        <Tuile k="Vendus" v={String(t.vendus)} />
        <Tuile k="Réalisé" v={t.realise ? ke(t.realise) : "—"} d={t.vise ? `sur ${ke(t.vise)} visés` : "aucun prix saisi"} />
      </div>

      {operations.length === 0 && (
        <div className="fempty vdt-vide">
          <b>Aucune vente au détail en cours.</b>
          <p>Deux façons d&apos;en ouvrir une :</p>
          <ul>
            <li>un immeuble découpé : sa fiche › État locatif › vue <i>Copropriété</i> › « Vendre les lots à part » ;</li>
            <li>une maison ou un appartement vendu seul : « Immeuble » dans la barre du bas, puis « Un logement ou une maison (vente au détail) ».</li>
          </ul>
        </div>
      )}

      {operations.map((o) => (
        <section key={o.id} className="vdt-op">
          <header className="vdt-op-t">
            <Link href={`/bien/${o.id}`} className="vdt-op-n">{o.titre}</Link>
            {o.sousTitre && <span className="vdt-op-v">{o.sousTitre}</span>}
            <span className="vdt-op-c">
              {o.seul ? "vente seule" : `${o.totaux.lots} lot${o.totaux.lots > 1 ? "s" : ""}`}
              {" · "}{o.totaux.vendus} vendu{o.totaux.vendus > 1 ? "s" : ""}
              {o.totaux.enLigne > 0 && ` · ${o.totaux.enLigne} en ligne`}
              {o.totaux.offres > 0 && ` · ${o.totaux.offres} offre${o.totaux.offres > 1 ? "s" : ""}`}
            </span>
            {o.totaux.vise > 0 && (
              <span className="vdt-op-ca">
                <b>{o.totaux.realise ? ke(o.totaux.realise) : "0 €"}</b> réalisés sur {ke(o.totaux.vise)}
                <i style={{ width: `${Math.min(100, Math.round((o.totaux.realise / o.totaux.vise) * 100))}%` }} />
              </span>
            )}
          </header>
          <div className="vdt-cols">
            {ETAPES.map((e) => {
              const ls = o.lots.filter((l) => l.etape === e.cle);
              return (
                <div key={e.cle} className="vdt-col">
                  <h4>{e.titre} <span>{ls.length || ""}</span></h4>
                  {ls.map((l) => (
                    <Link key={l.id} href={`/bien/${l.id}`} className={`vdt-lot vdt-${e.cle}`}>
                      <b>{l.libelle}</b>
                      <span>
                        {l.prix ? euros(l.prixVendu ?? l.prix) : "prix à fixer"}
                        {l.loue && <em className="vdt-loue">loué</em>}
                      </span>
                      {l.manques.length > 0 && <span className="vdt-manque">manque : {l.manques.join(", ")}</span>}
                    </Link>
                  ))}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function Tuile({ k, v, d }: { k: string; v: string; d?: string }) {
  return (
    <div className="dec-tuile">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      {d && <div className="d">{d}</div>}
    </div>
  );
}

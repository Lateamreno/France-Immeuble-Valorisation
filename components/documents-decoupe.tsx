// Le contrat de mission de structuration et les courriers d'information aux
// locataires, en pages A4 (vente au détail, lot C). Rien n'est calculé ici :
// les textes sortent de lib/bo/contrat-mission.ts et courrier-locataires.ts.
import type { Bloc, Contrat } from "@/lib/bo/contrat-mission";
import { paragrapheDroit, type CourrierLot, type ReglagesCourrier } from "@/lib/bo/courrier-locataires";
import { MANDATAIRE } from "@/lib/bo/mandat-doc";
import { paragrapheOffre, paragrapheRenotif, type LigneOffre } from "@/lib/bo/offre-locataire";

const eur = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;
/* Une case chiffrée (« 5 000 € », « 11 ») s'aligne à droite sur une ligne ; un texte reste à gauche et revient à la ligne. */
const chiffre = (c: string) => c.length < 22 && /^[\d\s  .,—–-]+(€|%)?( TTC)?$/.test(c.trim());

function Entete() {
  return (
    <div className="ddc-entete">
      <b>FRANCE <i>IMMEUBLE</i></b><span className="tr" /><span>Spécialiste de l&apos;immeuble de rapport</span>
    </div>
  );
}

function Blocs({ blocs }: { blocs: Bloc[] }) {
  return (
    <>
      {blocs.map((b, i) => {
        if ("p" in b) return <p key={i}>{b.p}</p>;
        if ("liste" in b) return <ul key={i}>{b.liste.map((x, j) => <li key={j}>{x}</li>)}</ul>;
        const t = b.table;
        return (
          <table key={i}>
            <thead><tr>{t.entetes.map((h, j) => <th key={j} className={j > 0 && t.lignes.every((l) => chiffre(l[j] ?? "")) ? "n" : undefined}>{h}</th>)}</tr></thead>
            <tbody>
              {t.lignes.map((l, j) => <tr key={j}>{l.map((c, k) => <td key={k} className={k > 0 && chiffre(c) ? "n" : undefined}>{c}</td>)}</tr>)}
              {t.total && <tr className="tot">{t.total.map((c, k) => <td key={k} className={k > 0 && chiffre(c) ? "n" : undefined}>{c}</td>)}</tr>}
            </tbody>
          </table>
        );
      })}
    </>
  );
}

export function ContratMissionDoc({ c, nu }: { c: Contrat; nu?: boolean }) {
  return (
    <div className={`ddc${nu ? " nu" : ""}`}>
      <section className="ddc-feuille">
        <Entete />
        <div className="ddc-rappel">Projet — document à faire valider par votre conseil avant signature.</div>
        <span className="ddc-projet">Projet de contrat</span>
        <h1>{c.titre}<small>{c.sousTitre}</small></h1>
        <div className="objet">{c.objetImmeuble}</div>

        <h2 className="sec">Entre les soussignés</h2>
        <p>{c.client}</p>
        <p className="ligne-d">d&apos;une part,</p>
        <p>{c.prestataire}</p>
        <p className="ligne-d">d&apos;autre part,</p>
        <p>Ci-après ensemble dénommées « les Parties » et individuellement « une Partie ».</p>

        <h2 className="sec">Il a été préalablement exposé ce qui suit</h2>
        {c.expose.map((x, i) => <p key={i}>{x}</p>)}
        <p><b>CECI EXPOSÉ, IL A ÉTÉ CONVENU CE QUI SUIT :</b></p>

        {c.articles.map((a) => (
          <div key={a.n}>
            <h2>Article {a.n} — {a.titre}</h2>
            <Blocs blocs={a.blocs} />
          </div>
        ))}

        <div style={{ breakInside: "avoid" }}>
        <p style={{ marginTop: "6mm" }}>Fait à ……………………………, le ……………………………,<br />en deux (2) exemplaires originaux, chaque Partie reconnaissant avoir reçu le sien.</p>
        <div className="sign">
          <div>
            <b>Pour le Client</b>
            <small>{c.indivision ? c.nomClient.replace(/^l'/, "L'") : ""} (signature de chacun, précédée de la mention manuscrite « Lu et approuvé »)</small>
            {(c.signatairesClient.length ? c.signatairesClient : [{ nom: "……………………………" }]).map((s, i) => (
              <div key={i} style={{ marginTop: "3mm" }}><div className="case" />{s.nom}{s.detail ? <small> — représentée par {s.detail}</small> : null}</div>
            ))}
          </div>
          <div>
            <b>Pour le Prestataire</b>
            <small>France Immeuble</small>
            <div style={{ marginTop: "3mm" }}><div className="case" />{MANDATAIRE.representant.replace(/^(.*), (.*)$/, "Monsieur $1, $2")}</div>
          </div>
        </div>
        </div>

        {c.annexes.map((a) => (
          <div key={a.n} style={{ breakBefore: "page" }}>
            <h2 className="sec">{a.n} — {a.titre}</h2>
            <Blocs blocs={a.blocs} />
          </div>
        ))}
        <div className="ddc-pied">{MANDATAIRE.pied} · {MANDATAIRE.garantie}</div>
      </section>
    </div>
  );
}

export type ContexteCourrier = {
  adresse: string;
  ville: string;
  cp: string;
  nomClient: string;
  intro: string;
  agent: { nom: string; tel?: string; portable?: string; email?: string };
  date: string;
};

function Intervenant({ titre, x, role }: { titre: string; x?: { nom?: string; tel?: string; email?: string }; role: string }) {
  return (
    <p><b>{titre}{x?.nom ? ` — ${x.nom}` : ""}</b>{x?.tel ? `, ${x.tel}` : ""}{x?.email ? `, ${x.email}` : ""}. {role}</p>
  );
}

export function CourriersLocatairesDoc({ courriers, r, c, nu }: { courriers: CourrierLot[]; r: ReglagesCourrier; c: ContexteCourrier; nu?: boolean }) {
  return (
    <div className={`ddc ddc-lettre${nu ? " nu" : ""}`}>
      {courriers.length === 0 && <section className="ddc-feuille"><p>Aucun lot occupé : pas de courrier à faire.</p></section>}
      {courriers.map((k) => {
        const droit = paragrapheDroit(k.nature);
        const logementOuLocal = k.nature === "logement" ? "votre logement" : k.nature === "commerce" ? "votre local" : "votre lot";
        return (
          <section className="ddc-feuille" key={k.lotId}>
            <Entete />
            <div className="reflot"><b>{c.adresse} — {c.ville}</b>Lot n° {k.numero || "…"} · {k.designation}</div>
            <div className="adr">
              <div>France Immeuble<br />Pour {c.nomClient}<br />66, avenue des Champs-Élysées<br />75008 Paris</div>
              <div>{k.destinataires.map((d, i) => <span key={i}>{d}<br /></span>)}{c.adresse}<br />{c.cp} {c.ville}<br />{k.designation}</div>
            </div>
            <div className="date">Paris, le {c.date}</div>
            <p><b>Objet : mise en copropriété de l&apos;immeuble — information et demande d&apos;accès</b></p>
            <p>Madame, Monsieur,</p>
            {c.intro.split(/\n+/).map((x, i) => <p key={i}>{x}</p>)}

            <h2 className="sec">Deux visites techniques à organiser</h2>
            <p>Avant toute division, deux professionnels doivent intervenir dans chaque lot, annexes comprises — environ 45 minutes au total. Leur passage est à la charge du propriétaire.</p>
            <Intervenant titre="Géomètre" x={r.geometre} role="Il mesure la surface exacte de votre lot (loi Carrez) et établit le plan de division." />
            <Intervenant titre="Diagnostiqueur" x={r.diagnostiqueur} role="Il réalise le diagnostic technique global de l'immeuble, obligatoire avant toute mise en copropriété (article L. 731-4 du code de la construction et de l'habitation), et les diagnostics des lots." />
            <p>Merci de nous indiquer vos disponibilités habituelles — par exemple « les mardis après 18 h ». Répondez-nous par courriel, téléphone, SMS ou courrier : nous fixerons ensuite les rendez-vous avec vous.</p>

            <div className="cadre">
              <b className="t">VOTRE INTERLOCUTEUR</b>
              {c.agent.nom === "France Immeuble" ? "France Immeuble" : `${c.agent.nom} — France Immeuble`}<br />
              {[c.agent.tel && `Téléphone ${c.agent.tel}`, c.agent.portable && `Portable ${c.agent.portable}`].filter(Boolean).join(" · ")}{(c.agent.tel || c.agent.portable) && <br />}
              {c.agent.email && <>Courriel {c.agent.email}<br /></>}
              Adresse 66, avenue des Champs-Élysées — 75008 Paris
            </div>

            <h2 className="sec">En ce qui vous concerne</h2>
            <h2>Continuité de votre bail</h2>
            <p>Votre bail se poursuit aux mêmes conditions et pour la même durée. Votre loyer est inchangé. La mise en copropriété n&apos;a aucun effet sur votre situation locative.</p>
            <h2>{droit.titre}</h2>
            <p>{droit.texte}</p>
            {r.prixIndicatif && k.prixNet && (
              <p>À titre indicatif, {logementOuLocal} est aujourd&apos;hui estimé à {eur(k.prixNet)}, prix net, sans honoraires d&apos;agence à votre charge. Cette estimation reste provisoire : elle sera arrêtée après le mesurage du géomètre et le rendu des diagnostics.</p>
            )}
            <p><b>Le présent courrier ne vaut pas proposition et n&apos;a valeur que de courrier d&apos;information.</b></p>
            {k.nature === "logement" && <p>Si l&apos;acquisition vous intéresse, parlez-en à votre banque ; nous pouvons aussi vous mettre en relation avec un courtier partenaire, gratuitement et sans engagement.</p>}
            <p>Nous restons à votre entière disposition pour toute question.</p>
            <div className="sig"><small>France Immeuble, pour {c.nomClient}</small>{c.agent.nom}</div>
            <div className="ddc-pied">{MANDATAIRE.pied} · {MANDATAIRE.garantie}</div>
          </section>
        );
      })}
    </div>
  );
}

export type ContexteOffre = {
  adresse: string;
  ville: string;
  cp: string;
  /** Les bailleurs, qui notifient et signent : nom et adresse. */
  bailleurs: { nom: string; adresse: string }[];
  date: string;
  prixLettres: string;
  /** Les alinéas que la loi impose de reproduire, et d'où ils viennent. */
  loi: { reference: string; alineas: string[] };
  /** La nouvelle notification (prix ou conditions plus avantageux pour un tiers). */
  renotif?: { prixLettres: string; conditions?: string; premiereLe?: string; prixPremiereLettres?: string };
};

const T = ({ t }: { t: string }) => <span dangerouslySetInnerHTML={{ __html: t }} />;

/**
 * L'offre de vente au locataire (lot C) : une notification par lot, faite au
 * nom des bailleurs et signée d'eux, suivie de la reproduction des alinéas
 * que la loi impose « à peine de nullité ».
 */
export function OffreLocataireDoc({ o, c, nu }: { o: LigneOffre; c: ContexteOffre; nu?: boolean }) {
  if (o.regime === "aucun") return <div className="ddc"><section className="ddc-feuille"><p>Ce lot n&apos;ouvre aucun droit de préemption ni de préférence : pas d&apos;offre à notifier.</p></section></div>;
  const paras = c.renotif
    ? paragrapheRenotif({
      regime: o.regime, designation: o.designation, annexes: o.annexes, lotsEdd: o.suivi.lotsEdd,
      adresse: `${c.adresse}, ${c.cp} ${c.ville}`, premiereLe: c.renotif.premiereLe,
      prixPremiereLettres: c.renotif.prixPremiereLettres, prixLettres: c.renotif.prixLettres, conditions: c.renotif.conditions,
    })
    : paragrapheOffre({
      regime: o.regime, designation: o.designation, annexes: o.annexes, lotsEdd: o.suivi.lotsEdd,
      adresse: `${c.adresse}, ${c.cp} ${c.ville}`, prix: o.prix ?? 0, prixLettres: c.prixLettres,
    });
  const repondre = c.bailleurs[0];
  return (
    <div className={`ddc ddc-lettre${nu ? " nu" : ""}`}>
      <section className="ddc-feuille">
        <div className="adr">
          <div>{c.bailleurs.map((x, i) => <span key={i}><b>{x.nom}</b><br />{x.adresse}<br /></span>)}</div>
          <div>{(o.locataires.length ? o.locataires : [`Au locataire du lot n° ${o.numero || "…"}`]).map((d, i) => <span key={i}>{d}<br /></span>)}{c.adresse}<br />{c.cp} {c.ville}<br />{o.designation}</div>
        </div>
        <div className="date">Le {c.date}</div>
        <p className="mode"><b>Lettre recommandée avec demande d&apos;avis de réception</b></p>
        <p><b>Objet : {c.renotif ? "notification de nouvelles conditions de vente, valant offre de vente" : "notification valant offre de vente"} — {o.regime === "loi1975"
          ? `article 10, I${c.renotif ? ", alinéa 4" : ""}, de la loi n° 75-1351 du 31 décembre 1975`
          : `article L. 145-46-1${c.renotif ? ", alinéa 3" : ""}, du code de commerce`}</b></p>
        <p>Madame, Monsieur,</p>
        {paras.map((x, i) => <p key={i}><T t={x} /></p>)}
        <p>Votre réponse est à adresser à {repondre ? `${repondre.nom}, ${repondre.adresse}` : "l'adresse indiquée en tête de la présente"}.
          Vous trouverez ci-dessous, comme la loi l&apos;impose, la reproduction des dispositions qui régissent la présente offre.</p>
        <p>Nous vous prions d&apos;agréer, Madame, Monsieur, l&apos;expression de nos salutations distinguées.</p>
        <div className="sigs">
          {c.bailleurs.map((x, i) => <div className="sig" key={i}><small>Le bailleur</small>{x.nom}</div>)}
        </div>
        <div className="loi" style={{ breakInside: "avoid" }}>
          <h2 className="sec">Reproduction de l&apos;{c.loi.reference}</h2>
          {c.loi.alineas.map((a, i) => <p key={i}>{a}</p>)}
        </div>
      </section>
    </div>
  );
}

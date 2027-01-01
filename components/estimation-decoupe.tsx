"use client";

/**
 * L'estimation de découpe, dans la fiche (vente au détail, lot B — MAV, 19/12).
 *
 * « L'étude de découpe se fait sur la même fiche que l'estimation bloc […]
 * deux PDF dans le même e-mail, et la possibilité de faire chaque estimation
 * à part. » Sous la liste des estimations : la grille lot par lot (prix
 * retenu de la vue Valeurs, à défaut la prédiction de l'étude de découpe,
 * retouchable ici), le prix en bloc, les frais d'opération et les deux
 * formules. « Enregistrer et fabriquer les PDF » garde le tout sur la fiche et
 * range au coffre l'estimation (grille en dernière page) et la grille seule.
 * « Écrire au propriétaire » ouvre l'e-mail flottant, pièces jointes cochées ;
 * l'estimation bloc, elle, la propose à son étape d'envoi.
 */
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import type { BienData } from "@/lib/bubble/server";
import { ventilerHai } from "@/lib/bareme";
import {
  calculerEstimationDecoupe, lireGardee, lireReglages, unitesDeVente,
  FORMULES_DEFAUT, FRAIS_DEFAUT,
  type FraisOperation, type Formules, type LigneGrille,
} from "@/lib/bo/estimation-decoupe";
import { usePredictionsLots } from "@/components/predictions-lots";
import { useBrouillonEcran, phraseReprise } from "@/components/brouillon";
import { contexteEnvoiDecoupe, fabriquerEstimationDecoupe } from "@/lib/bo/actions";
import { ouvrirRedaction } from "@/components/mails/hote-redaction";

const N = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/\s/g, "").replace(",", ".")) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const eur = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;
const signe = (n: number) => `${n >= 0 ? "+" : "−"} ${Math.abs(Math.round(n)).toLocaleString("fr-FR")} €`;
const arrondiMille = (n: number) => Math.round(n / 1000) * 1000;

type Saisie = {
  /** Prix HAI tapés ici, par unité de vente (chaîne : ce qui est dans la case). */
  prix: Record<string, string>;
  blocHai: string;
  frais: Record<keyof FraisOperation, string>;
  formules: Record<keyof Formules, string>;
};

const versTexte = <K extends string>(o: Record<K, number>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) as Record<K, string>;
const versNombres = <K extends string>(o: Record<K, string>, defaut: Record<K, number>) =>
  Object.fromEntries((Object.keys(defaut) as K[]).map((k) => {
    const n = N(o[k]);
    return [k, n !== undefined && n >= 0 ? n : defaut[k]];
  })) as Record<K, number>;

const LIB_FRAIS: [keyof FraisOperation, string, string][] = [
  ["geometre", "Géomètre (EDD, règlement)", "€"], ["notaire", "Notaire (enregistrement)", "€"],
  ["dtg", "DTG", "€"], ["dpeImmeuble", "DPE de l'immeuble", "€"],
  ["diagnosticLot", "Diagnostics", "€ / lot"], ["huissierActe", "Commissaire de justice", "€ / lot occupé"],
  ["syndicLotAn", "Syndic provisoire", "€ / lot / an"], ["syndicMois", "Durée du syndic comptée", "mois"],
  ["evictions", "Indemnités d'éviction (budget)", "€"],
];
const LIB_FORMULES: [keyof Formules, string, string][] = [
  ["montageOccupe", "Montage, par lot occupé", "€"], ["montageLibre", "Montage, par lot libre", "€"],
  ["signature", "dont à la signature", "€"], ["tauxForfait", "Commission (formule 1)", "% du net vendeur"],
  ["forfaitSucces", "Forfait à la signature (formule 2)", "€"], ["tauxSucces", "Commission (formule 2)", "% du net vendeur"],
];

export function EstimationDecoupeBloc({ b }: { b: BienData }) {
  const immeubleId = String(b.im._id);
  const gardee = useMemo(() => lireGardee(b.im.estimation_decoupe), [b.im.estimation_decoupe]);
  const unites = useMemo(() => unitesDeVente(b.lots), [b.lots]);
  const [ouvert, setOuvert] = useState(false);
  const pred = usePredictionsLots(b, ouvert);

  /* Le prix d'une unité, sans saisie : le prix retenu de la vue Valeurs (lot +
     annexes), à défaut la prédiction de l'étude, arrondie au millier. */
  const prixDe = (u: (typeof unites)[number]): { prix: number; source: LigneGrille["source"] } => {
    const lots = [u.id, ...u.annexesIds].map((id) => b.lots.find((l) => S(l._id) === id));
    const retenus = lots.map((l) => N(l?.prix_retenu));
    if (retenus[0] !== undefined && retenus[0] > 0) return { prix: retenus.reduce<number>((t, x) => t + (x ?? 0), 0), source: "retenu" };
    if (pred.etat === "ok") {
      const v = [u.id, ...u.annexesIds].reduce((t, id) => t + (pred.parLot.get(id)?.valeurLibre ?? 0), 0);
      if (v > 0) return { prix: arrondiMille(v), source: "prediction" };
    }
    return { prix: 0, source: "aucun" };
  };

  const reglages = lireReglages(gardee);
  const blocDefaut = gardee?.bloc.hai || N(b.im.prix_hai_estim) || N(b.im.prix_hai) || 0;
  const base: Saisie = useMemo(() => ({
    prix: Object.fromEntries((gardee?.lignes ?? []).filter((l) => l.source === "saisi").map((l) => [l.id, String(l.prixHai)])),
    blocHai: blocDefaut ? String(blocDefaut) : "",
    frais: versTexte(reglages.frais),
    formules: versTexte(reglages.formules),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [gardee, blocDefaut]);
  const [s, setS] = useState<Saisie>(base);
  const modifie = JSON.stringify(s) !== JSON.stringify(base);
  const { reprise, oublier } = useBrouillonEcran<Saisie>(
    { fiche: immeubleId, ecran: "estimation-decoupe", etat: s, base, restaurer: setS },
    modifie,
  );

  const lignes: LigneGrille[] = unites.map((u) => {
    const tape = N(s.prix[u.id]);
    if (tape !== undefined && tape > 0) return { ...u, prixHai: tape, source: "saisi" };
    const p = prixDe(u);
    return { ...u, prixHai: p.prix, source: p.source };
  });
  const blocHai = N(s.blocHai) ?? 0;
  const bloc = { hai: blocHai, nv: blocHai > 0 ? ventilerHai(blocHai).nv : 0 };
  const frais = versNombres(s.frais, FRAIS_DEFAUT);
  const formules = versNombres(s.formules, FORMULES_DEFAUT);
  const e = calculerEstimationDecoupe({ lignes, bloc, frais, formules });

  const docs = b.documents.filter((d) => d.decoupe === "estimation" || d.decoupe === "grille")
    .sort((x, y) => S(y["Created Date"]).localeCompare(S(x["Created Date"])));
  const derniere = docs.find((d) => d.decoupe === "estimation");
  const derniereGrille = docs.find((d) => d.decoupe === "grille");

  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [joindre, setJoindre] = useState({ estimation: true, grille: false });

  const fabriquer = () => start(async () => {
    setErreur(null); setFait(null);
    const r = await fabriquerEstimationDecoupe(immeubleId, { lignes, bloc, frais, formules });
    if (!r.ok) { setErreur(r.message); return; }
    oublier();
    setFait(`Les deux PDF sont au coffre : ${r.estimation.nom} (${r.estimation.ko} ko) et ${r.grille.nom} (${r.grille.ko} ko).`);
  });

  const ecrire = () => start(async () => {
    setErreur(null);
    const ctx = await contexteEnvoiDecoupe(immeubleId).catch(() => null);
    if (!ctx) { setErreur("Impossible de préparer l'e-mail."); return; }
    const pieces = [
      joindre.estimation && derniere ? { nom: S(derniere.file_name) || "Estimation-decoupe.pdf", path: S(derniere.path) } : null,
      joindre.grille && derniereGrille ? { nom: S(derniereGrille.file_name) || "Grille-de-prix.pdf", path: S(derniereGrille.path) } : null,
    ].filter((p): p is { nom: string; path: string } => !!p && !!p.path);
    const adresse = [S(b.im.adresse_numero_rue), S(b.im.adresse_rue)].filter(Boolean).join(" ");
    const ville = S(b.im.adresse_ville);
    const corps = [
      ctx.politesse, "",
      `Suite à notre échange, vous trouverez ci-joint notre estimation de votre immeuble${adresse ? ` du ${adresse}` : ""}${ville ? ` à ${ville}` : ""} en vente à la découpe${joindre.grille ? ", avec la grille de prix lot par lot" : ""}.`,
      "",
      e.gainForfait > 0
        ? `Vendu lot par lot, l'immeuble pourrait atteindre environ ${eur(e.decoupeHai)} honoraires inclus, contre ${eur(e.bloc.hai)} en bloc, soit, tous frais d'opération déduits, ${eur(e.gainForfait)} de plus en net vendeur avec la formule forfaitaire.`
        : `Vous y trouverez la comparaison avec une vente en bloc (${eur(e.bloc.hai)}), tous frais d'opération déduits.`,
      "",
      "Je reste à votre disposition pour en parler et vous présenter le déroulé de l'opération.",
      "",
      ...ctx.signature,
    ].join("\n");
    ouvrirRedaction({
      agent: ctx.agent, modeles: ctx.modeles,
      amorce: { to: ctx.to, objet: `Estimation de découpe de votre immeuble${ville ? ` - ${ville}` : ""}`, corps },
      flottante: { titre: "Estimation de découpe" },
      pieces, immeuble: [adresse, ville].filter(Boolean).join(", "),
    });
  });

  if (b.im.en_copropriete === true || unites.filter((u) => !u.annexeSeule).length < 2) return null;

  const majPrix = (id: string, v: string) => setS({ ...s, prix: { ...s.prix, [id]: v } });
  const SOURCE: Record<LigneGrille["source"], string> = {
    saisi: "saisi ici", retenu: "prix retenu (Valeurs)", prediction: "prédiction de l'étude", aucun: "à chiffrer",
  };

  return (
    <div className="edcb">
      <div className="edcb-h">
        <div>
          <b>Estimation de découpe</b>
          <span>
            {derniere
              ? <>Dernière fabriquée le {new Date(S(derniere["Created Date"])).toLocaleDateString("fr-FR")} · {eur(gardee ? calculerEstimationDecoupe(gardee).decoupeHai : 0)} HAI</>
              : "La vente lot par lot, comparée au bloc, avec la grille de prix."}
          </span>
        </div>
        <span style={{ flex: 1 }} />
        {derniere && <a className="fbtn" href={`/api/photo?s=${encodeURIComponent(S(derniere.path))}`} target="_blank" rel="noreferrer">PDF de l&apos;estimation</a>}
        {derniereGrille && <a className="fbtn" href={`/api/photo?s=${encodeURIComponent(S(derniereGrille.path))}`} target="_blank" rel="noreferrer">PDF de la grille</a>}
        <button type="button" className="fbtn" onClick={() => setOuvert(!ouvert)}>{ouvert ? "Replier" : gardee ? "Reprendre" : "Faire l'estimation de découpe"}</button>
      </div>

      {ouvert && (
        <div className="edcb-c">
          {reprise && <p className="edcb-avis">{phraseReprise(reprise)}</p>}
          <table className="edcb-t">
            <thead><tr><th>Lot</th><th>Désignation</th><th className="n">Surface</th><th>Situation</th><th className="n">Prix HAI</th><th>Source</th></tr></thead>
            <tbody>
              {lignes.map((l) => (
                <tr key={l.id}>
                  <td>{l.numero || "—"}</td>
                  <td>{l.designation}{l.annexes.length > 0 && <i> · avec {l.annexes.join(", ")}</i>}</td>
                  <td className="n">{l.surface > 0 ? `${l.surface.toLocaleString("fr-FR")} m²` : "—"}</td>
                  <td>{l.occupe ? "Occupé" : "Libre"}</td>
                  <td className="n">
                    <input inputMode="numeric" value={s.prix[l.id] ?? ""} placeholder={l.source !== "saisi" && l.prixHai > 0 ? l.prixHai.toLocaleString("fr-FR") : "—"}
                      onChange={(ev) => majPrix(l.id, ev.target.value)} />
                  </td>
                  <td className={`src ${l.source}`}>{SOURCE[l.source]}</td>
                </tr>
              ))}
              <tr className="tot"><td colSpan={2}>Total découpe</td><td className="n">{e.surface ? `${Math.round(e.surface).toLocaleString("fr-FR")} m²` : ""}</td><td>{e.occupes} occ. · {e.libres} libre{e.libres > 1 ? "s" : ""}</td><td className="n">{eur(e.decoupeHai)}</td><td /></tr>
            </tbody>
          </table>
          <p className="edcb-aide">
            Le prix d&apos;un lot vient du prix retenu de la vue <Link href={`/bien/${immeubleId}?ecran=locatif`}>Valeurs</Link>{" "}de
            l&apos;état locatif, à défaut de la prédiction de l&apos;étude de découpe (ventes DVF autour, valeur libre, arrondie au millier).
            Une case remplie ici prime, pour cette estimation seulement.
            {pred.etat === "attente" && " Prédictions en cours de chargement…"}
            {pred.etat === "erreur" && ` Prédictions indisponibles : ${pred.message}`}
          </p>

          <div className="edcb-g">
            <fieldset>
              <legend>Vente en bloc</legend>
              <label><span>Prix HAI</span><input inputMode="numeric" value={s.blocHai} onChange={(ev) => setS({ ...s, blocHai: ev.target.value })} /><i>€</i></label>
              <p className="edcb-aide">Net vendeur {eur(bloc.nv)} au barème (honoraires {eur(bloc.hai - bloc.nv)}).</p>
            </fieldset>
            <fieldset>
              <legend>Frais d&apos;opération (prix médians)</legend>
              {LIB_FRAIS.map(([k, lib, u]) => (
                <label key={k}><span>{lib}</span><input inputMode="numeric" value={s.frais[k]} onChange={(ev) => setS({ ...s, frais: { ...s.frais, [k]: ev.target.value } })} /><i>{u}</i></label>
              ))}
            </fieldset>
            <fieldset>
              <legend>Formules</legend>
              {LIB_FORMULES.map(([k, lib, u]) => (
                <label key={k}><span>{lib}</span><input inputMode="decimal" value={s.formules[k]} onChange={(ev) => setS({ ...s, formules: { ...s.formules, [k]: ev.target.value } })} /><i>{u}</i></label>
              ))}
            </fieldset>
          </div>

          <div className="edcb-res">
            <div><small>Découpe</small><b>{eur(e.decoupeHai)}</b><span>HAI · {signe(e.surplus)} sur le bloc</span></div>
            <div><small>Frais d&apos;opération</small><b>{eur(e.totalFrais)}</b><span>hors travaux</span></div>
            <div><small>Net vendeur — forfaitaire</small><b>{eur(e.bilan.forfait.net)}</b><span>{signe(e.gainForfait)} sur le bloc</span></div>
            <div><small>Net vendeur — au succès</small><b>{eur(e.bilan.succes.net)}</b><span>{signe(e.gainSucces)} sur le bloc</span></div>
          </div>
          {e.sansPrix.length > 0 && <p className="edcb-avis">{e.sansPrix.length} lot{e.sansPrix.length > 1 ? "s" : ""} sans prix ({e.sansPrix.map((l) => l.numero || l.designation).join(", ")}) : ils ne comptent pas dans le total.</p>}
          {erreur && <p className="edcb-avis rouge">{erreur}</p>}
          {fait && <p className="edcb-fait">✓ {fait}</p>}
          <div className="edcb-act">
            {modifie && <button type="button" className="fbtn" disabled={pending} onClick={() => { setS(base); oublier(); }}>Annuler les modifications</button>}
            <span style={{ flex: 1 }} />
            {gardee
              ? <Link className="fbtn" href={`/bien/${immeubleId}/estimation-decoupe/imprimer`} target="_blank">Aperçu de la dernière</Link>
              : <Link className="fbtn" href={`/bien/${immeubleId}/estimation-decoupe/imprimer?apercu=1`} target="_blank" title="Depuis l'état locatif et l'étude, sans les cases saisies ici">Aperçu</Link>}
            <button type="button" className="kgo" disabled={pending || !(e.decoupeHai > 0) || !(bloc.hai > 0)} onClick={fabriquer}>
              <span className="ch">›</span> {pending ? "Fabrication…" : "Enregistrer et fabriquer les PDF"}
            </button>
          </div>
        </div>
      )}

      {derniere && (
        <div className="edcb-envoi">
          <span>Écrire au propriétaire avec :</span>
          <label><input type="checkbox" checked={joindre.estimation} onChange={(ev) => setJoindre({ ...joindre, estimation: ev.target.checked })} /> l&apos;estimation de découpe</label>
          {derniereGrille && <label><input type="checkbox" checked={joindre.grille} onChange={(ev) => setJoindre({ ...joindre, grille: ev.target.checked })} /> la grille de prix</label>}
          <span style={{ flex: 1 }} />
          <button type="button" className="fbtn" disabled={pending || modifie} title={modifie ? "Enregistrez d'abord : le PDF qui partirait est l'ancien" : undefined} onClick={ecrire}>Écrire au propriétaire</button>
        </div>
      )}
    </div>
  );
}

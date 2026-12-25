"use client";

/**
 * Les sous-entrées « Documents » et « Locataires » de la section Découpe de la
 * fiche (vente au détail, lot C — MAV, 19/12 : « une entrée Découpe et ses
 * sous-entrées, et un récapitulatif des documents »).
 */
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import type { BienData } from "@/lib/bubble/server";
import { piecesOperation } from "@/lib/bo/documents-operation";
import { courriersDesLots, type ReglagesCourrier } from "@/lib/bo/courrier-locataires";
import { grilleDepuisRetenus, lireGardee, lireReglages, unitesDeVente } from "@/lib/bo/estimation-decoupe";
import { creerMandatParLots, enregistrerOffreLocataire, enregistrerReglagesCourrier, fabriquerDocumentOperation } from "@/lib/bo/actions";
import { etatRenotif, offresDuBien, resumeOffres, type LigneOffre, type Renotif, type SuiviOffre } from "@/lib/bo/offre-locataire";
import { lireGrilleMandat } from "@/lib/bo/mandat-lots";
import { lireDevisOperation, resumeDevis } from "@/lib/bo/devis-operation";
import { Modale } from "@/components/modale";
import { useRouter } from "next/navigation";
import { useQuestion } from "@/components/modale";
import { useBrouillonEcran, phraseReprise } from "@/components/brouillon";

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const dmy = (iso: string) => (iso ? new Date(iso).toLocaleDateString("fr-FR") : "");
const lien = (path: string) => `/api/photo?s=${encodeURIComponent(path)}`;

const ETAT: Record<string, { libelle: string; cls: string }> = {
  fait: { libelle: "Fait", cls: "ok" },
  a_faire: { libelle: "À faire dans le BO", cls: "todo" },
  attendu: { libelle: "Attendu", cls: "att" },
  a_venir: { libelle: "Bientôt dans le BO", cls: "venir" },
};

function Fabriquer({ immeubleId, quoi, libelle, lotId }: { immeubleId: string; quoi: "contrat" | "courriers" | "offre" | "renotif"; libelle: string; lotId?: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  return (
    <>
      <button type="button" className="kgo" disabled={pending}
        onClick={() => start(async () => {
          setMsg(null);
          const r = await fabriquerDocumentOperation(immeubleId, quoi, lotId);
          setMsg(r.ok ? { ok: true, t: `${r.nom} (${r.ko} ko) est au coffre.` } : { ok: false, t: r.message });
        })}>
        <span className="ch">›</span> {pending ? "Fabrication…" : libelle}
      </button>
      {msg && <span className={msg.ok ? "dcd-ok" : "dcd-ko"}>{msg.t}</span>}
    </>
  );
}

/**
 * Le mandat par lots depuis la liste des pièces : aperçu sans rien écrire,
 * création (un mandat du registre, numéro réservé ensuite depuis sa page), ou
 * ouverture du mandat déjà créé.
 */
function GestesMandatLots({ immeubleId, mandat }: { immeubleId: string; mandat?: { id: string; numero: string } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const { confirmer, question } = useQuestion();
  if (mandat) {
    return <Link className="fbtn" href={`/bien/${immeubleId}/mandat/${mandat.id}`}>Ouvrir le mandat</Link>;
  }
  /* La question se pose HORS de la transition : posée dedans, sa fenêtre
     n'apparaissait qu'à la fin de la transition, qui l'attendait. */
  const creer = async () => {
    const ok = await confirmer(
      "Un mandat exclusif, aux prix de la grille de l'opération, honoraires à la charge du vendeur. Il naît en rédaction, sans numéro : le numéro du registre se réserve depuis sa page, comme pour tout mandat.",
      { titre: "Créer le mandat par lots ?", oui: "Créer le mandat" },
    );
    if (!ok) return;
    start(async () => {
      setErreur(null);
      const r = await creerMandatParLots(immeubleId);
      if (r.ok) router.push(`/bien/${immeubleId}/mandat/${r.id}`);
      else setErreur(r.message);
    });
  };
  return (
    <>
      <Link className="fbtn" href={`/bien/${immeubleId}/mandat-lots/apercu/imprimer`} target="_blank">Aperçu</Link>
      <button type="button" className="fbtn" disabled={pending} onClick={creer}>{pending ? "Création…" : "Créer"}</button>
      {erreur && <span className="dcd-ko">{erreur}</span>}
      {question}
    </>
  );
}

/** Le récapitulatif des pièces de l'opération, et le contrat de mission. */
export function DocumentsOperation({ b, onAller }: { b: BienData; onAller: (ecran: string, sous?: string) => void }) {
  const immeubleId = String(b.im._id);
  const occupes = useMemo(() => unitesDeVente(b.lots).filter((u) => !u.annexeSeule && u.occupe).length, [b.lots]);
  const offres = useOffres(b);
  const pieces = piecesOperation(b.documents, b.mandats, occupes, resumeOffres(offres), resumeDevis(lireDevisOperation(b.im.devis_operation)));
  const faits = pieces.filter((p) => p.etat === "fait").length;
  return (
    <>
      <div className="fsub">Les pièces de l&apos;opération · {faits}/{pieces.length}</div>
      <div className="dcd-liste">
        {pieces.map((p) => (
          <div key={p.cle} className={`dcd-l ${ETAT[p.etat].cls}`}>
            <span className="pt" />
            <div className="tx">
              <b>{p.titre}</b>
              <span>{p.detail}</span>
              {p.docs.length > 0 && (
                <span className="docs">
                  {p.docs.slice(0, 3).map((d) => <a key={d.id} href={lien(d.path)} target="_blank" rel="noreferrer">{d.nom}{d.le ? ` · ${dmy(d.le)}` : ""}</a>)}
                  {p.docs.length > 3 && <i>+ {p.docs.length - 3}</i>}
                </span>
              )}
            </div>
            <span className={`et ${ETAT[p.etat].cls}`}>{ETAT[p.etat].libelle}</span>
            {p.ecran === "estimations" && <button type="button" className="fbtn" onClick={() => onAller("estimations")}>Ouvrir</button>}
            {p.ecran === "decoupe-locataires" && <button type="button" className="fbtn" onClick={() => onAller("decoupe", "locataires")}>Ouvrir</button>}
            {p.ecran === "decoupe-prestataires" && <button type="button" className="fbtn" onClick={() => onAller("decoupe", "prestataires")}>Ouvrir</button>}
            {p.ecran === "mandats" && <button type="button" className="fbtn" onClick={() => onAller("mandats")}>Mandats</button>}
            {p.ecran === "mandat-lots" && <GestesMandatLots immeubleId={immeubleId} mandat={p.mandat} />}
          </div>
        ))}
      </div>

      <div className="fsub">Contrat de mission de structuration</div>
      <p className="dcd-aide">
        Le projet reprend ton contrat de Nanterre. Les parties viennent des mandants du mandat en cours, sinon des propriétaires de la fiche ;
        les lots, les honoraires de montage et les frais, de la dernière estimation de découpe. Vente au locataire en place : service à 4 %
        du net vendeur (article 8 bis), à faire valider par un avocat avant usage.
      </p>
      <div className="dcd-act">
        <Link className="fbtn" href={`/bien/${immeubleId}/contrat-mission/imprimer`} target="_blank">Aperçu</Link>
        <Fabriquer immeubleId={immeubleId} quoi="contrat" libelle="Fabriquer le PDF du contrat" />
      </div>
    </>
  );
}

type Saisie = { intro: string; prixIndicatif: boolean; gNom: string; gTel: string; gEmail: string; dNom: string; dTel: string; dEmail: string };

/** Les lots occupés et le courrier d'information aux locataires. */
export function LocatairesOperation({ b }: { b: BienData }) {
  const immeubleId = String(b.im._id);
  const im = b.im;
  const g = lireGardee(im.estimation_decoupe);
  const lignes = g?.lignes ?? grilleDepuisRetenus(b.lots);
  const taux = lireReglages(g).formules.tauxForfait;
  const courriers = courriersDesLots(lignes, b.locataires, taux);
  const r = (im.courrier_locataires && typeof im.courrier_locataires === "object" ? im.courrier_locataires : {}) as ReglagesCourrier;
  const base: Saisie = useMemo(() => ({
    intro: S(r.intro), prixIndicatif: r.prixIndicatif === true,
    gNom: S(r.geometre?.nom), gTel: S(r.geometre?.tel), gEmail: S(r.geometre?.email),
    dNom: S(r.diagnostiqueur?.nom), dTel: S(r.diagnostiqueur?.tel), dEmail: S(r.diagnostiqueur?.email),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [im.courrier_locataires]);
  const [s, setS] = useState<Saisie>(base);
  const modifie = JSON.stringify(s) !== JSON.stringify(base);
  const { reprise, oublier } = useBrouillonEcran<Saisie>({ fiche: immeubleId, ecran: "courriers-locataires", etat: s, base, restaurer: setS }, modifie);
  const [pending, start] = useTransition();
  const champ = (k: keyof Saisie, lib: string) => (
    <label><span>{lib}</span><input value={String(s[k])} onChange={(e) => setS({ ...s, [k]: e.target.value })} /></label>
  );
  const dejaFaits = b.documents.filter((d) => d.decoupe === "courriers").sort((x, y) => S(y["Created Date"]).localeCompare(S(x["Created Date"])));

  return (
    <>
      <div className="fsub">Les lots occupés · {courriers.length}</div>
      {courriers.length === 0 ? <div className="fempty">Aucun lot principal occupé à l&apos;état locatif.</div> : (
        <table className="edcb-t">
          <thead><tr><th>Lot</th><th>Désignation</th><th>Locataire</th><th>Droit</th><th className="n">Prix net indicatif</th><th /></tr></thead>
          <tbody>
            {courriers.map((k) => (
              <tr key={k.lotId}>
                <td>{k.numero || "—"}</td>
                <td>{k.designation}</td>
                <td className={k.anonyme ? "src aucun" : undefined}>{k.anonyme ? "Nom à saisir (état locatif)" : k.destinataires.join(", ")}</td>
                <td>{k.nature === "logement" ? "Préemption (loi 1975)" : k.nature === "commerce" ? "Préférence (Pinel)" : "—"}</td>
                <td className="n">{k.prixNet ? `${k.prixNet.toLocaleString("fr-FR")} €` : "—"}</td>
                <td><Link className="lienclair" href={`/bien/${immeubleId}/courriers-locataires/imprimer?lot=${k.lotId}`} target="_blank">Courrier</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <OffresLocataires b={b} />

      <div className="fsub">Courrier d&apos;information aux locataires</div>
      {reprise && <p className="edcb-avis">{phraseReprise(reprise)}</p>}
      <div className="dcd-form">
        <label className="large"><span>Paragraphe d&apos;ouverture</span>
          <textarea rows={4} value={s.intro} placeholder="Laissé vide, le courrier prend le texte par défaut (visible dans l'aperçu) : le propriétaire met l'immeuble en copropriété pour vendre les lots un par un, France Immeuble l'accompagne."
            onChange={(e) => setS({ ...s, intro: e.target.value })} />
        </label>
        <fieldset><legend>Géomètre</legend>{champ("gNom", "Cabinet")}{champ("gTel", "Téléphone")}{champ("gEmail", "E-mail")}</fieldset>
        <fieldset><legend>Diagnostiqueur</legend>{champ("dNom", "Cabinet")}{champ("dTel", "Téléphone")}{champ("dEmail", "E-mail")}</fieldset>
        <label className="coche"><input type="checkbox" checked={s.prixIndicatif} onChange={(e) => setS({ ...s, prixIndicatif: e.target.checked })} />
          Indiquer le prix net indicatif du lot (de l&apos;estimation de découpe, sans honoraires)</label>
      </div>
      <p className="dcd-aide">
        Un courrier par lot occupé. Il informe, il ne vaut pas offre : l&apos;offre de vente au locataire est notifiée plus tard par les bailleurs, par recommandé (section Offres de vente ci-dessus).
        Les noms viennent des locataires de l&apos;état locatif ; sans nom, le courrier part « Au locataire du lot n° … ».
      </p>
      <div className="dcd-act">
        {modifie && <button type="button" className="fbtn" disabled={pending} onClick={() => { setS(base); oublier(); }}>Annuler</button>}
        {modifie && (
          <button type="button" className="fbtn" disabled={pending} onClick={() => start(async () => {
            await enregistrerReglagesCourrier(immeubleId, {
              intro: s.intro, prixIndicatif: s.prixIndicatif,
              geometre: { nom: s.gNom, tel: s.gTel, email: s.gEmail }, diagnostiqueur: { nom: s.dNom, tel: s.dTel, email: s.dEmail },
            });
            oublier();
          })}>{pending ? "Enregistrement…" : "Enregistrer"}</button>
        )}
        <span style={{ flex: 1 }} />
        <Link className="fbtn" href={`/bien/${immeubleId}/courriers-locataires/imprimer`} target="_blank">Aperçu</Link>
        {!modifie && courriers.length > 0 && <Fabriquer immeubleId={immeubleId} quoi="courriers" libelle="Fabriquer le PDF des courriers" />}
      </div>
      {dejaFaits.length > 0 && (
        <p className="dcd-aide">Déjà fabriqués : {dejaFaits.slice(0, 3).map((d) => (
          <a key={S(d._id)} href={lien(S(d.path))} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>{S(d.file_name)}</a>
        ))}</p>
      )}
    </>
  );
}

const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
const euro = (n?: number) => (n ? `${n.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} €` : "—");

/** Les offres d'un immeuble, comme le serveur les calcule (`offresDeLOperation`). */
function useOffres(b: BienData): LigneOffre[] {
  return useMemo(() => {
    const g = lireGardee(b.im.estimation_decoupe);
    const lignes = g?.lignes ?? grilleDepuisRetenus(b.lots);
    const ml = [...b.mandats]
      .filter((m) => m.par_lots === true && !/annul|expir/i.test(S(m.Statut)))
      .sort((a, c) => S(c["Created Date"]).localeCompare(S(a["Created Date"])))[0];
    const gm = ml ? lireGrilleMandat(ml) : null;
    return offresDuBien({
      unites: lignes, mandat: gm?.lignes.map((l) => ({ numero: l.numero, nv: l.nv, annexes: l.annexes })), lots: b.lots,
      tauxVente: lireReglages(g).formules.tauxForfait || 5,
      locataires: b.locataires, suivis: b.im.offres_locataires, aujourdHui: aujourdhui(),
      offresTiers: b.offresTiers,
    });
  }, [b]);
}

/** Le journal horodaté d'une offre, gardé sur la fiche. */
function historiqueDe(b: BienData, lotId: string): { le: string; quoi: string }[] {
  const t = b.im.offres_locataires;
  const h = t && typeof t === "object" ? (t as Record<string, Record<string, unknown>>)[lotId]?.historique : undefined;
  return Array.isArray(h) ? h.filter((x): x is { le: string; quoi: string } => !!x && typeof x === "object" && typeof (x as { le?: unknown }).le === "string") : [];
}

const CLS_ETAPE: Record<string, string> = {
  sans_droit: "venir", a_preparer: "todo", a_envoyer: "todo", envoyee: "att", non_retiree: "ko",
  en_cours: "att", acceptee: "ok", refusee: "ok", purgee: "ok", caduque: "ok", vendue: "ok",
};

const derniereRenotif = (o: LigneOffre) => o.suivi.renotifs?.[o.suivi.renotifs.length - 1];

/** Les offres de vente aux locataires : prix, état, compte à rebours, suivi lot par lot. */
function OffresLocataires({ b }: { b: BienData }) {
  const immeubleId = String(b.im._id);
  const offres = useOffres(b);
  const [ouvert, setOuvert] = useState<LigneOffre | null>(null);
  const avecDroit = offres.filter((o) => o.regime !== "aucun");
  return (
    <>
      <div className="fsub">Offres de vente aux locataires · {avecDroit.filter((o) => o.suivi.envoyeeLe).length}/{avecDroit.length} notifiées</div>
      {offres.length === 0 ? <div className="fempty">Aucun lot principal occupé.</div> : (
        <table className="edcb-t ofl-t">
          <thead><tr><th>Lot</th><th>Locataire</th><th>Droit</th><th className="n">Prix offert (net)</th><th>Où en est l&apos;offre</th><th /></tr></thead>
          <tbody>
            {offres.map((o) => (
              <tr key={o.lotId}>
                <td>{o.numero || "—"} <small>{o.designation}</small></td>
                <td className={o.locataires.length ? undefined : "src aucun"}>{o.locataires.length ? o.locataires.join(", ") : "Nom à saisir"}</td>
                <td>{o.regime === "loi1975" ? "Préemption · 2 mois" : o.regime === "commerce" ? "Préférence · 1 mois" : "Aucun"}</td>
                <td className="n">{euro(o.prix)}{o.suivi.prix && o.prixGrille && o.suivi.prix !== o.prixGrille ? <small> (grille {euro(o.prixGrille)})</small> : null}
                  {derniereRenotif(o)?.prix ? <small className="ofl-nv">nouvelle offre {euro(derniereRenotif(o)!.prix)}</small> : null}</td>
                <td><span className={`ofl-et ${CLS_ETAPE[o.etat.etape]}`}>{o.etat.libelle}</span>
                  {o.etat.joursRestants !== undefined && <span className={`ofl-j${o.etat.joursRestants <= 10 ? " urgent" : ""}`}>J-{o.etat.joursRestants}</span>}
                  {o.renotifDue && o.offreTiers && (
                    <span className="ofl-renotif">Offre d&apos;un tiers à {euro(o.offreTiers.prixNv)} net, sous les {euro(o.prixNotifie)} notifiés : notifier à nouveau le locataire avant de vendre</span>
                  )}
                  {o.renotifAVerifier && (
                    <span className="ofl-renotif verif">Offre globale sur plusieurs lots : vérifier si le prix de ce lot passe sous les {euro(o.prixNotifie)} notifiés</span>
                  )}</td>
                <td>{o.regime !== "aucun" && <button type="button" className="fbtn" onClick={() => setOuvert(o)}>Suivre</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="dcd-aide">
        L&apos;offre est notifiée par les bailleurs, au net vendeur, sans honoraires à la charge du locataire. Le délai part de la réception du
        recommandé, ou de la remise par le commissaire de justice si le pli n&apos;est pas retiré. Le lot ne peut être vendu à un tiers qu&apos;une fois
        l&apos;offre refusée ou purgée ; à un prix ou des conditions plus avantageux, le locataire doit être notifié à nouveau
        (« Suivre » › Nouvelle offre) : un mois pour répondre, à compter de la réception. Le BO compare le prix notifié aux offres
        faites sur la fiche du lot ; des conditions plus avantageuses (sans prêt, délai…) se signalent à la main.
      </p>
      {ouvert && <FenetreOffre immeubleId={immeubleId} o={ouvert} onFermer={() => setOuvert(null)} historique={historiqueDe(b, ouvert.lotId)} />}
    </>
  );
}

function FenetreOffre({ immeubleId, o, historique, onFermer }: {
  immeubleId: string; o: LigneOffre; onFermer: () => void;
  historique: { le: string; quoi: string }[];
}) {
  const [s, setS] = useState<SuiviOffre>(o.suivi);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const router = useRouter();
  const set = (k: keyof SuiviOffre, v: unknown) => setS((x) => ({ ...x, [k]: v === "" ? undefined : v }));
  const date = (k: "envoyeeLe" | "recueLe" | "reponseLe" | "venteLe", lib: string) => (
    <label><span>{lib}</span><input type="date" value={s[k] ?? ""} onChange={(e) => set(k, e.target.value)} /></label>
  );
  /* La nouvelle offre en cours d'édition : la dernière ouverte. */
  const renotifs = s.renotifs ?? [];
  const r = renotifs[renotifs.length - 1];
  const setR = (k: keyof Renotif, v: unknown) => setS((x) => {
    const l = [...(x.renotifs ?? [])];
    l[l.length - 1] = { ...l[l.length - 1], [k]: v === "" ? undefined : v };
    return { ...x, renotifs: l };
  });
  const dateR = (k: "envoyeeLe" | "recueLe" | "reponseLe" | "venteLe", lib: string) => (
    <label><span>{lib}</span><input type="date" value={r?.[k] ?? ""} onChange={(e) => setR(k, e.target.value)} /></label>
  );
  /* Une nouvelle offre ne s'ouvre qu'une fois la notification d'avant purgée
     (refusée, sans réponse, caduque) — sinon le locataire a encore la main. */
  const etatR = r && o.regime !== "aucun" ? etatRenotif(o.regime, r, aujourdhui()) : undefined;
  const peutOuvrir = o.regime !== "aucun" && o.etatPremiere.libreAuxTiers && (!r || (etatR?.libreAuxTiers ?? false));
  const enregistre = (o.suivi.renotifs?.length ?? 0) === renotifs.length && !!r;
  const enregistrer = () => start(async () => {
    setMsg(null);
    try {
      /* Le prix notifié est figé à l'envoi : la grille peut bouger ensuite. */
      const fige = s.envoyeeLe && !s.prix && o.prix ? { ...s, prix: o.prix } : s;
      await enregistrerOffreLocataire(immeubleId, o.lotId, fige as Record<string, unknown>);
      router.refresh();
      onFermer();
    } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) }); }
  });
  return (
    <Modale titre={`Offre au locataire — lot ${o.numero} · ${o.designation}`} onFermer={onFermer} fermeDehors={false} largeur={760}
      pied={<>
        <button type="button" className="fbtn" onClick={onFermer}>Annuler</button>
        <button type="button" className="fbtn" disabled={pending} onClick={enregistrer}>{pending ? "Enregistrement…" : "Enregistrer"}</button>
      </>}>
      <div className="dcd-form ofl-f">
        <fieldset><legend>L&apos;offre</legend>
          <label><span>Prix offert, net vendeur (€)</span>
            <input inputMode="decimal" value={s.prix ?? ""} placeholder={o.prixGrille ? `${o.prixGrille} (grille)` : "à fixer"}
              onChange={(e) => set("prix", e.target.value ? Number(e.target.value.replace(/\s/g, "").replace(",", ".")) || undefined : undefined)} /></label>
          <label><span>Lots de l&apos;EDD</span>
            <input value={s.lotsEdd ?? ""} placeholder="lots n° 12 (appartement) et 45 (cave)" onChange={(e) => set("lotsEdd", e.target.value)} /></label>
          <p className="dcd-aide">Prix de la grille : {euro(o.prixGrille)}{o.sourcePrix === "mandat"
            ? ` (mandat par lots${o.ligneMandat && o.ligneMandat.numero !== o.numero ? `, lot ${o.ligneMandat.numero}` : ""}${o.ligneMandat?.annexes.length ? `, avec ${o.ligneMandat.annexes.join(" et ")}` : ""})`
            : o.sourcePrix === "operation" ? " (estimation de découpe)" : ""}. Un prix plus bas avantage le locataire ; jamais plus haut que le net vendeur.</p>
          <div className="dcd-act">
            <Link className="fbtn" href={`/bien/${immeubleId}/offres-locataires/imprimer?lot=${o.lotId}`} target="_blank">Aperçu de l&apos;offre</Link>
            <Fabriquer immeubleId={immeubleId} quoi="offre" lotId={o.lotId} libelle="Fabriquer le PDF" />
          </div>
        </fieldset>
        <fieldset><legend>Notification</legend>
          {date("envoyeeLe", "Envoyée le")}
          <label><span>Par</span><select value={s.mode ?? ""} onChange={(e) => set("mode", e.target.value)}>
            <option value="">—</option><option value="lrar">Recommandé avec AR</option><option value="commissaire">Commissaire de justice</option><option value="main_propre">Remise en main propre</option>
          </select></label>
          <label><span>N° du recommandé / de l&apos;acte</span><input value={s.reference ?? ""} onChange={(e) => set("reference", e.target.value)} /></label>
          {date("recueLe", "Reçue le (AR signé ou remise)")}
          <label className="coche"><input type="checkbox" checked={!!s.nonRetire} onChange={(e) => set("nonRetire", e.target.checked || undefined)} /> Pli non retiré : à faire signifier par commissaire de justice</label>
        </fieldset>
        <fieldset><legend>Réponse du locataire</legend>
          <label><span>Réponse</span><select value={s.reponse ?? ""} onChange={(e) => set("reponse", e.target.value)}>
            <option value="">Pas encore</option><option value="acceptee">Acceptée</option><option value="acceptee_pret">Acceptée avec un prêt</option><option value="refusee">Refusée</option>
          </select></label>
          {date("reponseLe", "Réponse envoyée le")}
          {date("venteLe", "Vente signée le")}
        </fieldset>
        {(peutOuvrir || r) && (
          <fieldset className="large ofl-nf"><legend>Nouvelle offre — vente à un tiers à un prix ou des conditions plus avantageux</legend>
            <div className="ofl-nf-g">
            {renotifs.length > 1 && (
              <p className="dcd-aide">Nouvelles offres précédentes : {renotifs.slice(0, -1).map((x, i) => `n° ${i + 1} ${euro(x.prix)}${x.envoyeeLe ? `, envoyée le ${x.envoyeeLe.split("-").reverse().join("/")}` : ""}`).join(" · ")}</p>
            )}
            {o.renotifDue && o.offreTiers && (
              <p className="ofl-renotif">Offre d&apos;un tiers à {euro(o.offreTiers.prixNv)} net, sous les {euro(o.prixNotifie)} déjà notifiés : la vente serait nulle sans nouvelle notification au locataire.</p>
            )}
            {r && etatR ? (
              <>
                <p><span className={`ofl-et ${CLS_ETAPE[etatR.etape]}`}>{etatR.libelle}</span>
                  {etatR.joursRestants !== undefined && <span className={`ofl-j${etatR.joursRestants <= 10 ? " urgent" : ""}`}>J-{etatR.joursRestants}</span>}</p>
                <label><span>Nouveau prix offert, net vendeur (€)</span>
                  <input inputMode="decimal" value={r.prix ?? ""} onChange={(e) => setR("prix", e.target.value ? Number(e.target.value.replace(/\s/g, "").replace(",", ".")) || undefined : undefined)} /></label>
                <label><span>Conditions plus avantageuses</span>
                  <input value={r.conditions ?? ""} placeholder="sans condition suspensive de prêt, signature sous un mois…" onChange={(e) => setR("conditions", e.target.value)} /></label>
                {dateR("envoyeeLe", "Envoyée le")}
                <label><span>Par</span><select value={r.mode ?? ""} onChange={(e) => setR("mode", e.target.value)}>
                  <option value="">—</option><option value="lrar">Recommandé avec AR</option><option value="commissaire">Commissaire de justice</option><option value="main_propre">Remise en main propre</option>
                </select></label>
                <label><span>N° du recommandé / de l&apos;acte</span><input value={r.reference ?? ""} onChange={(e) => setR("reference", e.target.value)} /></label>
                {dateR("recueLe", "Reçue le (AR signé ou remise)")}
                <label className="coche" style={{ justifyContent: "flex-start" }}><input type="checkbox" style={{ flex: "none", width: "auto" }} checked={!!r.nonRetire} onChange={(e) => setR("nonRetire", e.target.checked || undefined)} /> Pli non retiré : à faire signifier par commissaire de justice</label>
                <label><span>Réponse</span><select value={r.reponse ?? ""} onChange={(e) => setR("reponse", e.target.value)}>
                  <option value="">Pas encore</option><option value="acceptee">Acceptée</option><option value="acceptee_pret">Acceptée avec un prêt</option><option value="refusee">Refusée</option>
                </select></label>
                {dateR("reponseLe", "Réponse envoyée le")}
                {dateR("venteLe", "Vente signée le")}
                <p className="dcd-aide large">Un mois pour répondre à compter de la réception ; acceptée, deux mois pour signer, quatre avec un prêt. Le notaire la fait si le bailleur ne l&apos;a pas faite : la lettre est préparée au nom des bailleurs.</p>
                <div className="dcd-act large">
                  {enregistre ? (
                    <>
                      <Link className="fbtn" href={`/bien/${immeubleId}/offres-locataires/imprimer?lot=${o.lotId}&renotif=1`} target="_blank">Aperçu de la nouvelle offre</Link>
                      <Fabriquer immeubleId={immeubleId} quoi="renotif" lotId={o.lotId} libelle="Fabriquer le PDF" />
                    </>
                  ) : <span className="dcd-aide">Enregistrer pour voir l&apos;aperçu et fabriquer le PDF.</span>}
                  <span style={{ flex: 1 }} />
                  {!r.envoyeeLe && <button type="button" className="fbtn" onClick={() => setS((x) => ({ ...x, renotifs: (x.renotifs ?? []).slice(0, -1) }))}>Retirer cette nouvelle offre</button>}
                  {peutOuvrir && <button type="button" className="fbtn" onClick={() => setS((x) => ({ ...x, renotifs: [...(x.renotifs ?? []), { prix: o.offreTiers?.prixNv }] }))}>Ouvrir une autre nouvelle offre</button>}
                </div>
              </>
            ) : (
              <div className="dcd-act large">
                <span className="dcd-aide">Le droit du locataire est purgé. Si le lot se vend à un tiers à un prix plus bas que celui notifié, ou à des conditions plus avantageuses, il faut lui notifier ces nouvelles conditions.</span>
                <button type="button" className="fbtn" onClick={() => setS((x) => ({ ...x, renotifs: [...(x.renotifs ?? []), { prix: o.offreTiers?.prixNv }] }))}>Ouvrir une nouvelle offre</button>
              </div>
            )}
            </div>
          </fieldset>
        )}
        <label className="large"><span>Notes</span><textarea rows={2} value={s.notes ?? ""} onChange={(e) => set("notes", e.target.value)} /></label>
      </div>
      {historique.length > 0 && (
        <div className="ofl-h"><b>Historique</b>
          {historique.slice().reverse().map((h, i) => <div key={i}><span>{new Date(h.le).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" })}</span>{h.quoi}</div>)}
        </div>
      )}
      {msg && <p className={msg.ok ? "dcd-ok" : "dcd-ko"}>{msg.t}</p>}
    </Modale>
  );
}

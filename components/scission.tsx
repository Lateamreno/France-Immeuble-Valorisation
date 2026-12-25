"use client";

/**
 * Vendre les lots à part (CLAUDE.md §7.11, étape 2 — MAV, 20/11 : « un bouton
 * sur chaque lot de l'état locatif pour me demander si je veux déclencher le
 * lot à part, et un bouton pour tout déclencher »).
 *
 * Sur la vue Copropriété de l'état locatif : une ligne par chose à vendre (un
 * lot, et les caves ou parkings qui partent avec lui), son prix honoraires
 * inclus, et soit le bouton, soit la fiche déjà créée. Rien n'est commercialisé
 * d'office : la fiche d'un lot naît « OK pour vendre », l'agent la lance.
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { BienData } from "@/lib/bubble/server";
import { useQuestion } from "@/components/modale";
import { reunirLots, scinderLots } from "@/lib/bo/scission-actions";
import { aSavoirAvant, ficheDeLUnite, grilleDesMandats, reglementAuCoffre, statutInitial, unitesDeVente, type Unite } from "@/lib/bo/scission";

const euros = (n?: number) => (n ? `${new Intl.NumberFormat("fr-FR").format(Math.round(n))} €` : "");

export function VenteParLot({ b, vide }: {
  b: BienData;
  /** Sur l'écran de l'opération : dire pourquoi il n'y a rien, plutôt que rien. */
  vide?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ton: "ok" | "non"; texte: string } | null>(null);
  const { confirmer, question } = useQuestion();

  /* Le prix signé au mandat par lots fait foi ; à défaut, les prix retenus. */
  const grille = grilleDesMandats(b.mandats);
  const unites = unitesDeVente(b.lots, grille?.lignes ?? []);
  if (unites.length === 0) {
    return vide ? <p className="vpl-msg">L&apos;état locatif de l&apos;immeuble n&apos;a aucun lot : rien à mettre en vente à part.</p> : null;
  }
  const aFaire = unites.filter((u) => !ficheDeLUnite(u, b.lotsEnVente));
  const reglement = reglementAuCoffre(b.documents);
  const sousMandat = b.mandats.some((m) => String(m.Statut ?? "") !== "Annulé");
  /* Le statut que portera la fiche : celui de l'immeuble avant la vente,
     « OK pour vendre » ensuite — jamais commercialisée d'office. */
  const statutDepart = statutInitial(b.im.Statut).replace(/^\d+\s*-\s*/, "");

  const scinder = async (cibles: Unite[]) => {
    const un = cibles.length === 1;
    const remarques = cibles.flatMap(aSavoirAvant);
    const ok = await confirmer(
      <>
        <p>
          {un
            ? <>Créer la fiche de vente de <b>{cibles[0].libelle}</b> ?</>
            : <>Créer une fiche de vente pour chacun des <b>{cibles.length} lots</b> qui n&apos;en ont pas encore ?</>}
        </p>
        {/* En une seule chaîne : le texte découpé autour des accolades perdait
            ses espaces à l'affichage (« reprendl'adresse »). */}
        <p>
          {`${un ? "La fiche reprend" : "Chaque fiche reprend"} l'adresse, le propriétaire, l'agent, la ligne d'état locatif, le bail et le locataire. ${sousMandat ? "Le mandat de l'immeuble la couvre. " : ""}Elle naît au statut « ${statutDepart} » : rien n'est envoyé ni publié tant que vous ne le lancez pas. L'immeuble reste proposé en bloc.`}
        </p>
        {!reglement && <p><b>Le règlement de copropriété n&apos;est pas au coffre.</b> Vous pouvez scinder quand même ; pensez à l&apos;y déposer.</p>}
        {remarques.length > 0 && <p>{remarques.slice(0, 4).join(" ")}{remarques.length > 4 ? " …" : ""}</p>}
      </>,
      { titre: un ? "Mettre ce lot en vente à part" : "Mettre tous les lots en vente à part", oui: un ? "Créer la fiche" : `Créer les ${cibles.length} fiches` },
    );
    if (!ok) return;
    setMessage(null);
    start(async () => {
      const r = await scinderLots(String(b.im._id), cibles.map((u) => u.id)).catch((e: unknown) => ({
        ok: false as const, message: e instanceof Error ? e.message : "La création a échoué.",
      }));
      if (!r.ok) { setMessage({ ton: "non", texte: r.message }); return; }
      setMessage({
        ton: "ok",
        texte: r.creees.length === 1 ? `Fiche créée : ${r.creees[0].libelle}.`
          : r.creees.length > 1 ? `${r.creees.length} fiches créées.` : "Ces lots avaient déjà leur fiche.",
      });
      router.refresh();
    });
  };

  return (
    <div className="vpl">
      {question}
      <div className="vpl-tete">
        <div>
          <b>Vendre les lots à part</b>
          <p>
            Chaque lot mis en vente reçoit sa propre fiche, rattachée à cet immeuble : propositions, visites, offres et dossier
            s&apos;y font comme pour un immeuble, et elle se suit au tableau de bord Détail. Une cave ou un parking « vendu
            avec » un lot, ou « rattaché à » lui, part avec lui. {grille ? "Prix : la grille du mandat par lots, à défaut le prix retenu." : "Prix : le prix retenu de la vue Valeurs."}
          </p>
        </div>
        {aFaire.length > 1 && (
          <button type="button" className="fadd" disabled={pending} onClick={() => scinder(aFaire)}>
            Mettre tous les lots en vente ({aFaire.length})
          </button>
        )}
      </div>
      {!reglement && (
        <p className="vpl-rappel">Le règlement de copropriété n&apos;est pas encore au coffre de l&apos;immeuble (Documents) : à déposer avant de vendre.</p>
      )}
      {message && <p className={`vpl-msg ${message.ton}`}>{message.texte}</p>}
      <ul className="vpl-liste">
        {unites.map((u) => {
          const fiche = ficheDeLUnite(u, b.lotsEnVente);
          return (
            <li key={u.id} className={fiche ? "fait" : ""}>
              <span className="l">{u.libelle}</span>
              <span className="o">{u.loue ? `loué ${euros(u.loyer)} / mois` : "libre"}</span>
              <span className="p" title={u.source === "mandat" ? "Prix de la grille du mandat par lots" : u.source === "retenus" ? "Prix retenu (état locatif, vue Valeurs)" : undefined}>
                {u.prixHai ? <>{euros(u.prixHai)} HAI{u.source === "mandat" && <small> · mandat{u.mandat && u.mandat.numero !== String(u.principal.numero ?? "") ? `, lot ${u.mandat.numero}` : ""}</small>}</> : <i>sans prix</i>}
              </span>
              {fiche ? (
                <span className="a">
                  <span className="vpl-etat">{fiche.statut.replace(/^\d+\s*-\s*/, "")}</span>
                  <Link className="mopt" href={`/bien/${fiche.id}`}>Ouvrir la fiche ›</Link>
                </span>
              ) : (
                <span className="a">
                  <button type="button" className="mopt" disabled={pending} onClick={() => scinder([u])}>
                    Mettre en vente à part
                  </button>
                </span>
              )}
              {u.ecartAnnexes && <span className="vpl-ecart">{u.ecartAnnexes}</span>}
            </li>
          );
        })}
      </ul>
      {pending && <p className="vpl-msg">Création en cours…</p>}
    </div>
  );
}

/** En tête de la fiche : d'où vient ce lot, ou combien de lots l'immeuble vend à part. */
/**
 * Sur l'état locatif : les lignes d'un lot vendu à part sont tenues à jour des
 * deux côtés (déclencheur `fi_synchro_lignes`, 25/12). On le dit à l'agent.
 */
export function SynchroLignes({ b }: { b: BienData }) {
  if (b.immeubleParent) {
    return (
      <p className="synchro-lignes">
        Ces lignes sont celles de l&apos;immeuble : un loyer, un bail ou un locataire modifié ici l&apos;est aussi sur la
        fiche de l&apos;immeuble, et inversement.
      </p>
    );
  }
  const actives = b.lotsEnVente.filter((f) => !f.archivee);
  if (actives.length === 0) return null;
  return (
    <p className="synchro-lignes">
      {/* En une seule chaîne : découpé autour de l'accolade, le texte perdait l'espace avant « : ». */}
      {`${actives.length === 1 ? "1 lot est en vente à part" : `${actives.length} lots sont en vente à part`} : un loyer, un bail ou un locataire modifié ici l'est aussi sur la fiche du lot, et inversement. Ajouter ou supprimer une ligne ne passe pas d'une fiche à l'autre.`}
    </p>
  );
}

export function LienLots({ b }: { b: BienData }) {
  if (b.immeubleParent) {
    return (
      <div className="lien-lots">
        {typeof b.im.lot_libelle === "string" && <b title={b.im.lot_libelle}>{b.im.lot_libelle}</b>}
        <Link href={`/bien/${b.immeubleParent.id}?ecran=locatif&sous=copro`} title={b.immeubleParent.adresse}>
          ‹ Lot de l&apos;immeuble
        </Link>
      </div>
    );
  }
  const actives = b.lotsEnVente.filter((f) => !f.archivee);
  if (actives.length === 0) return null;
  return (
    <div className="lien-lots">
      <Link href={`/bien/${String(b.im._id)}?ecran=locatif&sous=copro`}>
        {actives.length === 1 ? "1 lot en vente à part" : `${actives.length} lots en vente à part`} ›
      </Link>
    </div>
  );
}

/**
 * Une offre sur plusieurs lots (MAV, 20/11 : « on choisit les lots depuis la
 * fiche de l'immeuble, ils se réunissent en une seule fiche pour le suivi de
 * la vente »). Découpe › Lots en vente.
 */
export function ReunirLots({ b }: { b: BienData }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const { confirmer, question } = useQuestion();
  const [choix, setChoix] = useState<string[]>([]);
  const [fait, setFait] = useState<{ id: string; libelle: string } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const rang = (s: string) => parseInt(s, 10) || 0;
  const possibles = b.lotsEnVente.filter((f) => !f.archivee && rang(f.statut) < 8);
  if (possibles.length < 2 && !fait) return null;
  const choisis = possibles.filter((f) => choix.includes(f.id));
  const total = choisis.reduce((t, f) => t + (f.prixHai ?? 0), 0);

  const reunir = async () => {
    const ok = await confirmer(
      <>Réunir <b>{choisis.length} lots</b> en une seule fiche ({euros(total) || "prix à revoir"} HAI au total) ? Les fiches
        de ces lots sont archivées (« réunies ») et sortent des propositions et des annonces ; la nouvelle fiche porte
        l&apos;offre et le suivi de la vente.</>,
      { titre: "Une offre sur plusieurs lots", oui: "Réunir" },
    );
    if (!ok) return;
    start(async () => {
      setErreur(null);
      const r = await reunirLots(String(b.im._id), choisis.map((f) => f.id)).catch(() => ({ ok: false as const, message: "Le BO n'a pas répondu." }));
      if (r.ok) { setFait({ id: r.id, libelle: r.libelle }); setChoix([]); router.refresh(); } else setErreur(r.message);
    });
  };

  return (
    <div className="ppl">
      <div className="ppl-tete">
        <h3>Une offre sur plusieurs lots</h3>
        <span className="ppl-aide">
          Cochez les lots visés par l&apos;offre : ils se réunissent en une seule fiche, où l&apos;offre se saisit et
          la vente se suit. Leurs prix s&apos;additionnent ; corrigez le prix sur la fiche si l&apos;offre est globale.
        </span>
      </div>
      {fait && (
        <p className="ppl-aide">
          Fiche créée : <Link href={`/bien/${fait.id}`}><b>{fait.libelle}</b></Link> — ouvrez-la pour saisir l&apos;offre.
        </p>
      )}
      {possibles.length >= 2 && (
        <>
          <span className="ppl-lots">
            {possibles.map((f) => (
              <label key={f.id} className={`ppl-lot${choix.includes(f.id) ? " on" : ""}`}>
                <input type="checkbox" checked={choix.includes(f.id)}
                  onChange={() => setChoix((c) => (c.includes(f.id) ? c.filter((x) => x !== f.id) : [...c, f.id]))} />
                {f.libelle}{f.prixHai ? ` · ${euros(f.prixHai)}` : ""}
              </label>
            ))}
          </span>
          <div className="ppl-pied">
            <button type="button" className="kgo" disabled={pending || choisis.length < 2} onClick={reunir}>
              <span className="ch">›</span> {pending ? "Réunion…" : choisis.length < 2 ? "Cochez au moins deux lots" : `Réunir ${choisis.length} lots en une fiche`}
            </button>
          </div>
        </>
      )}
      {erreur && <p className="claude-err">{erreur}</p>}
      {question}
    </div>
  );
}

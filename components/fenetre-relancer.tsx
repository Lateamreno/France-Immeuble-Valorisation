"use client";

import React from "react";

// La fenêtre « Relancer » du tableau de bord (CLAUDE.md §7.7, maquette validée
// par MAV le 04/12). Étape 1 : une colonne par message type, chaque bien rangé
// d'office, coché ou non ; l'agent coche, décoche, change de colonne. Étape 2 :
// chaque message se relit et se retouche (sans changer le modèle), puis part
// d'un clic. Rien ne part avant.
//
// Le même écran sert au menu des trois petits points d'une carte : un seul
// bien, un message choisi, directement à l'étape 2.
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Modale } from "@/components/modale";
import { useSalveRelances } from "@/components/salve-relances";
import {
  TYPES_RELANCE, basculerPiece, messageProprio, piecesDemandees, titreType, type Phase, type TypeRelance,
} from "@/lib/bo/fenetre-relancer";
import type { DonneesRelancer, LigneRelancer } from "@/lib/bo/fenetre-relancer-serveur";
import { envoyerRelancesProprio, ouvrirRelancer } from "@/lib/bo/fenetre-relancer-actions";
import { messageRelance, objetRelance, type ClientRelance } from "@/lib/bo/relances";
import { messageClasser, objetClasser } from "@/lib/bo/relances-auto";
import { couperRelancesLot } from "@/lib/bo/relances-actions";
import { PiecesJointes, type PieceDeposee } from "@/components/pieces-jointes";

const FILTRES: [Phase | "tous", string][] = [["tous", "Tous mes biens"], ["estimation", "Estimations"], ["mandat", "Sous mandat"], ["vente", "En vente"]];

type Texte = { objet: string; corps: string; edite?: boolean };

export function FenetreRelancer({ agentSlug, seul, onFermer }: {
  agentSlug: string | null;
  /** Menu d'une carte : ce bien, ce message. */
  seul?: { immeubleId: string; type: TypeRelance };
  onFermer: () => void;
}) {
  const [donnees, setDonnees] = useState<DonneesRelancer | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [choix, setChoix] = useState<Record<string, { type: TypeRelance; coche: boolean }>>({});
  const [filtre, setFiltre] = useState<Phase | "tous">("tous");
  const [etape, setEtape] = useState<1 | 2>(seul ? 2 : 1);
  /* Étape 2 : textes retouchés, pièces cochées, acquéreurs retenus. */
  const [textes, setTextes] = useState<Record<string, Texte>>({});
  const [pieces, setPieces] = useState<Record<string, Set<string>>>({});
  const [personnes, setPersonnes] = useState<Record<string, Set<string>>>({});
  const [textesAcq, setTextesAcq] = useState<Record<string, { relance?: Texte; classer?: Texte }>>({});
  const [coupes, setCoupes] = useState<Set<string>>(new Set());
  /* MAV, 08/12 : des pièces jointes dans tous les e-mails — par bien. */
  const [ajouts, setAjouts] = useState<Record<string, PieceDeposee[]>>({});
  const [rapport, setRapport] = useState<{ ok: string[]; ko: string[] } | null>(null);
  const [pending, start] = useTransition();
  const { salve, lancer } = useSalveRelances();

  useEffect(() => {
    let vivant = true;
    ouvrirRelancer(agentSlug, seul?.immeubleId).then((r) => {
      if (!vivant) return;
      if (!r.ok) { setErreur(r.message); return; }
      setDonnees(r.donnees);
      setChoix(Object.fromEntries(r.donnees.lignes.map((l) => [l.id, seul
        ? { type: seul.type, coche: true }
        : { type: l.rangement?.type ?? "point", coche: !!l.rangement?.coche }])));
      setPersonnes(Object.fromEntries(r.donnees.lignes.filter((l) => l.acquereurs)
        .map((l) => [l.id, new Set(l.acquereurs!.personnes.filter((p) => p.due && p.email).map((p) => p.contactId))])));
    }).catch((e) => { if (vivant) setErreur(e instanceof Error ? e.message : String(e)); });
    return () => { vivant = false; };
  }, [agentSlug, seul?.immeubleId, seul?.type]);

  const lignes = donnees?.lignes ?? [];
  /* L'ordre suit la suggestion d'origine, pas chaque clic : une case décochée ne fait pas sauter la liste. */
  const rangOrigine = Object.fromEntries(lignes.map((l) => [l.id, !!l.rangement?.coche]));
  const visibles = lignes.filter((l) => seul || filtre === "tous" || l.phase === filtre);
  const retenues = visibles.filter((l) => choix[l.id]?.coche);

  /* -------------------------------------------- Les messages, à la demande */
  const signataire = donnees?.expediteur;
  const piecesDe = (l: LigneRelancer, type: TypeRelance) =>
    piecesDemandees(type, { copro: l.copro, societe: l.proprio?.societe, bureaux: l.bureaux, mandatSigne: l.mandatSigne, prixNv: l.prixNv }, l.documents);
  const piecesCochees = (l: LigneRelancer, type: TypeRelance) =>
    pieces[`${l.id}|${type}`] ?? new Set(piecesDe(l, type).filter((p) => !p.auCoffre).map((p) => p.cle));
  const texteGenere = (l: LigneRelancer, type: TypeRelance): Texte => {
    const coches = piecesCochees(l, type);
    return messageProprio(type, {
      civilite: l.proprio?.civilite, nom: l.proprio?.nomFamille, ville: l.ville, adresse: l.adresseComplete, statut: l.statut,
      agentPrenom: signataire?.nom, agentTel: signataire?.tel, estimationLe: l.estimationLe, n: l.avisN,
    }, piecesDe(l, type).filter((p) => coches.has(p.cle)).map((p) => ({ libelle: p.libelle, groupe: p.groupe })));
  };
  const cle = (l: LigneRelancer) => `${l.id}|${choix[l.id]?.type}`;
  const texteDe = (l: LigneRelancer) => textes[cle(l)] ?? texteGenere(l, choix[l.id].type);

  const modele = (l: LigneRelancer): ClientRelance => ({ contactId: "", nom: "", email: "", joursMax: 0, immeubles: [l.acquereurs!.immeuble] });
  const signeAcq = { nom: donnees?.agent?.nom, tel: donnees?.agent?.tel };
  const texteAcq = (l: LigneRelancer, genre: "relance" | "classer"): Texte =>
    textesAcq[l.id]?.[genre] ?? (genre === "relance"
      ? { objet: objetRelance(modele(l)), corps: messageRelance(modele(l), signeAcq) }
      : { objet: objetClasser(modele(l)), corps: messageClasser(modele(l), signeAcq) });

  /* Ce qui partira, pour le bouton. */
  const plan = (() => {
    const proprio: { l: LigneRelancer; t: Texte }[] = [];
    const acq: { l: LigneRelancer; relance: string[]; classer: string[] }[] = [];
    for (const l of retenues) {
      const type = choix[l.id].type;
      if (type === "dossier") {
        if (!l.acquereurs || l.acquereurs.lienManque) continue;
        const pris = l.acquereurs.personnes.filter((p) => p.email && personnes[l.id]?.has(p.contactId) && !coupes.has(p.contactId + l.id));
        acq.push({ l, relance: pris.filter((p) => !p.finale).map((p) => p.contactId), classer: pris.filter((p) => p.finale).map((p) => p.contactId) });
      } else if (l.proprio?.email) {
        proprio.push({ l, t: texteDe(l) });
      }
    }
    return { proprio, acq, nAcq: acq.reduce((n, a) => n + a.relance.length + a.classer.length, 0) };
  })();
  const total = plan.proprio.length + plan.nAcq;

  const envoyer = () => start(async () => {
    const ok: string[] = [];
    const ko: string[] = [];
    if (plan.proprio.length) {
      const r = await envoyerRelancesProprio(
        plan.proprio.map(({ l, t }) => ({ immeubleId: l.id, type: choix[l.id].type, objet: t.objet, corps: t.corps, ajouts: ajouts[l.id] })),
        agentSlug,
      );
      if (!r.ok) ko.push(r.message);
      else for (const x of r.resultats) {
        const l = lignes.find((y) => y.id === x.immeubleId);
        (x.ok ? ok : ko).push(`${l?.libelle ?? x.immeubleId} : ${x.message}`);
      }
    }
    if (plan.nAcq) {
      const mails = plan.acq.flatMap(({ l, relance, classer }) => {
        const personnesDe = (ids: string[]) => l.acquereurs!.personnes.filter((p) => ids.includes(p.contactId));
        const de = (ids: string[], t: Texte) => personnesDe(ids).map((p) => ({
          contactId: p.contactId, email: p.email!, objet: t.objet, corps: t.corps,
          propositionIds: p.propositionIds, immeubleIds: [l.id],
          ajouts: ajouts[l.id]?.length ? ajouts[l.id] : undefined,
        }));
        return [...de(relance, texteAcq(l, "relance")), ...de(classer, texteAcq(l, "classer"))];
      });
      const r = await lancer({
        titre: `Relances du ${new Date().toLocaleDateString("fr-FR")} (fenêtre Relancer)`,
        agent: { id: donnees?.agent?.id, nom: donnees?.agent?.nom }, mails, sms: [], chemins: ["/"],
      });
      if (r.ok) ok.push(`${mails.length} relance${mails.length > 1 ? "s" : ""} d'acquéreurs en file : la pastille en bas de l'écran suit l'envoi.`);
      else ko.push(r.message ?? "La salve n'a pas pu partir.");
    }
    setRapport({ ok, ko });
  });

  /* ------------------------------------------------------------ Rendu */
  const titre = seul
    ? `${titreType(seul.type)}${lignes[0] ? ` — ${lignes[0].libelle}` : ""}`
    : "Relancer";
  const enTete = !seul && donnees ? `${retenues.length} bien${retenues.length > 1 ? "s" : ""} à relancer` : undefined;

  const pied = rapport ? (
    <><span className="sp" style={{ flex: 1 }} /><button className="kgo" type="button" onClick={onFermer}>Fermer</button></>
  ) : etape === 1 ? (
    <>
      <span className="rlc-mute">{retenues.length} bien{retenues.length > 1 ? "s" : ""} coché{retenues.length > 1 ? "s" : ""}</span>
      <span className="sp" style={{ flex: 1 }} />
      <button className="fadd" type="button" onClick={() => setChoix((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, { ...v, coche: false }])))}>Tout décocher</button>
      <button className="kgo" type="button" disabled={!retenues.length} onClick={() => setEtape(2)}><span className="ch">›</span> Préparer les envois</button>
    </>
  ) : (
    <>
      {seul
        ? <button className="fadd" type="button" onClick={onFermer}>Annuler</button>
        : <button className="fadd" type="button" onClick={() => setEtape(1)}>‹ Revenir au choix</button>}
      <span className="sp" style={{ flex: 1 }} />
      {plan.nAcq > 0 && salve?.enCours && <span className="rlc-alerte">Une salve est déjà en cours : attendez qu&apos;elle finisse.</span>}
      <button className="kgo" type="button" disabled={pending || !total || (plan.nAcq > 0 && !!salve?.enCours)} onClick={envoyer}>
        {pending ? <><i className="asst-spin" aria-hidden /> Envoi…</> : <><span className="ch">›</span> Envoyer {total ? `${total} e-mail${total > 1 ? "s" : ""}` : ""}</>}
      </button>
    </>
  );

  return (
    <Modale titre={titre} apresTitre={enTete ? <span className="rlc-total">{enTete}</span> : undefined}
      onFermer={onFermer} largeur={seul ? 720 : 1180} fermeDehors={false} pied={pied} className="rlc">
      {erreur && <div className="rlc-alerte">{erreur}</div>}
      {!donnees && !erreur && <div className="fempty">Lecture des biens, des estimations et des réponses…</div>}

      {rapport && (
        <div className="rlc-rapport">
          {rapport.ok.map((x, i) => <div key={`o${i}`} className="ok">✓ {x}</div>)}
          {rapport.ko.map((x, i) => <div key={`k${i}`} className="ko">✗ {x}</div>)}
          {!rapport.ok.length && !rapport.ko.length && <div>Rien n&apos;est parti.</div>}
        </div>
      )}

      {donnees && !rapport && etape === 1 && (
        <>
          <div className="rlc-outils">
            {FILTRES.map(([k, lib]) => (
              <button key={k} type="button" className={`rlc-chip${filtre === k ? " on" : ""}`} onClick={() => setFiltre(k)}>{lib}</button>
            ))}
            <span className="rlc-mute" style={{ marginLeft: "auto" }}>
              Rangés d&apos;office selon le statut et la dernière action
              {donnees.chezVictoire > 0 && ` · ${donnees.chezVictoire} fiche${donnees.chezVictoire > 1 ? "s" : ""} chez Victoire, hors de la fenêtre`}
            </span>
          </div>
          {donnees.auto && (
            <div className="rlc-info">Les relances automatiques sont allumées : les dossiers envoyés depuis l&apos;allumage
              se relancent seuls à 9 h 30. Ici, ce qu&apos;elles ont gardé (réponses, liens manquants) et ce qui est parti avant.</div>
          )}
          <div className="rlc-cols">
            {TYPES_RELANCE.map((ty) => {
              const ds = visibles.filter((l) => choix[l.id]?.type === ty.k)
                /* Les cochés d'abord : ce qui partira se lit sans défiler. */
                .sort((x, y) => Number(!!rangOrigine[y.id]) - Number(!!rangOrigine[x.id]));
              const n = ds.filter((l) => choix[l.id].coche).length;
              return (
                <div className="rlc-col" key={ty.k}>
                  <div className="rlc-col-h"><b>{ty.titre}</b><span className="n">{n}</span></div>
                  <p className="rlc-col-d">{ty.desc}</p>
                  {ds.length ? ds.map((l) => (
                    <label key={l.id} className={`rlc-bien${choix[l.id].coche ? "" : " off"}`}>
                      <input type="checkbox" checked={choix[l.id].coche}
                        onChange={(e) => setChoix((c) => ({ ...c, [l.id]: { ...c[l.id], coche: e.target.checked } }))} />
                      <span className="t">{l.libelle}</span>
                      <span className="s">{l.proprio && ty.pour === "proprietaire" ? `${l.proprio.nom} · ` : ""}{l.rangement?.situation}</span>
                      <select value={choix[l.id].type} aria-label="Changer de message"
                        onChange={(e) => setChoix((c) => ({ ...c, [l.id]: { ...c[l.id], type: e.target.value as TypeRelance } }))}>
                        {TYPES_RELANCE.map((x) => (
                          <option key={x.k} value={x.k} disabled={x.k === "dossier" && !l.acquereurs}>{x.titre}</option>
                        ))}
                      </select>
                    </label>
                  )) : <div className="rlc-vide">Aucun bien ici</div>}
                </div>
              );
            })}
          </div>
        </>
      )}

      {donnees && !rapport && etape === 2 && (
        <div className="rlc-etape2">
          {!seul && <p className="rlc-mute" style={{ margin: 0 }}>Étape 2 : chaque message se relit. Une retouche ici ne change pas le modèle.</p>}
          {retenues.length === 0 && <div className="fempty">Rien à envoyer.</div>}
          {retenues.map((l) => {
            const type = choix[l.id].type;
            if (type === "dossier") return <div key={l.id}>{blocAcquereurs(l)}</div>;
            const t = texteDe(l);
            const ps = type.startsWith("docs-") ? piecesDe(l, type) : [];
            const coches = piecesCochees(l, type);
            const regle = (p: Partial<Texte>) => setTextes((x) => ({ ...x, [cle(l)]: { ...t, ...p, edite: true } }));
            return (
              <div className="rlc-msg" key={l.id}>
                <h3>{l.libelle}</h3>
                <p className="rlc-mute">
                  {titreType(type)} · {l.proprio
                    ? <>à {l.proprio.nom}{l.proprio.email ? ` <${l.proprio.email}>` : ""}</>
                    : "propriétaire inconnu"}
                  {signataire && <> · part de la boîte de {signataire.nom}</>}
                </p>
                {!l.proprio?.email && <div className="rlc-alerte">Pas d&apos;adresse e-mail du propriétaire : ce message ne partira pas.</div>}
                {ps.length > 0 && (
                  <div className="rlc-pieces">
                    {ps.map((p, i) => (
                      <React.Fragment key={p.cle}>
                      {p.groupe && p.groupe !== ps[i - 1]?.groupe && (
                        <div className="rlc-pieces-groupe">{p.groupe === "mandat" ? "Pour le mandat" : "Pour le dossier"}</div>
                      )}
                      <label>
                        <input type="checkbox" checked={coches.has(p.cle)} onChange={(e) => {
                          const s = new Set(coches);
                          if (e.target.checked) s.add(p.cle); else s.delete(p.cle);
                          setPieces((x) => ({ ...x, [`${l.id}|${type}`]: s }));
                          /* Le texte suit les cases ; retouché, il gagne ou perd la
                             seule ligne de la pièce, le reste ne bouge pas (MAV, 09/12). */
                          if (!t.edite) setTextes((x) => { const y = { ...x }; delete y[cle(l)]; return y; });
                          else setTextes((x) => ({ ...x, [cle(l)]: { ...t, corps: basculerPiece(t.corps, ps, p, e.target.checked) } }));
                        }} />
                        {p.libelle}{p.auCoffre && <span className="rlc-coffre">déjà au coffre</span>}
                      </label>
                      </React.Fragment>
                    ))}
                  </div>
                )}
                <input className="rlc-objet" value={t.objet} onChange={(e) => regle({ objet: e.target.value })} aria-label="Objet" />
                <textarea value={t.corps} rows={Math.min(18, t.corps.split("\n").length + 1)} onChange={(e) => regle({ corps: e.target.value })} aria-label={`Message pour ${l.libelle}`} />
                <PiecesJointes immeubleId={l.id} valeur={ajouts[l.id] ?? []} onChange={(v) => setAjouts((x) => ({ ...x, [l.id]: v }))} desactive={pending} />
                {t.edite && (
                  <button type="button" className="rlc-lien" onClick={() => setTextes((x) => { const y = { ...x }; delete y[cle(l)]; return y; })}>
                    Revenir au texte du modèle{ps.length ? " (selon les cases)" : ""}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Modale>
  );

  function blocAcquereurs(l: LigneRelancer) {
    const a = l.acquereurs;
    if (!a) return (
      <div className="rlc-msg">
        <h3>{l.libelle}</h3>
        <p className="rlc-mute">Personne à relancer à la cadence sur ce bien. <Link href={`/bien/${l.id}?ecran=propositions&relancer=1`}>Relancer tous ceux sans réponse depuis la fiche ›</Link></p>
      </div>
    );
    const pris = personnes[l.id] ?? new Set<string>();
    const coche = (id: string, v: boolean) => setPersonnes((x) => { const s = new Set(pris); if (v) s.add(id); else s.delete(id); return { ...x, [l.id]: s }; });
    const retenus = a.personnes.filter((p) => pris.has(p.contactId) && !coupes.has(p.contactId + l.id));
    const genres = (["relance", "classer"] as const).filter((g) => retenus.some((p) => (g === "classer") === !!p.finale));
    return (
      <div className="rlc-msg">
        <h3>{l.libelle}</h3>
        <p className="rlc-mute">{titreType("dossier")} · {retenus.length} acquéreur{retenus.length > 1 ? "s" : ""}, un message chacun, PDF du dossier joint
          {donnees?.agent && <> · signé {donnees.agent.nom}</>}</p>
        {a.lienManque && (
          <div className="rlc-alerte">Le lien transfer.it du dernier dossier manque ou a expiré : la relance groupée l&apos;exige.{" "}
            <Link href={`/bien/${l.id}?ecran=propositions&relancer=1`}>Le poser depuis la fiche ›</Link></div>
        )}
        <div className="rlc-pers">
          {a.personnes.map((p) => {
            const coupe = coupes.has(p.contactId + l.id);
            return (
              <div key={p.contactId} className={`rlc-p${pris.has(p.contactId) && !coupe ? "" : " off"}`}>
                <label>
                  <input type="checkbox" disabled={!p.email || a.lienManque || coupe} checked={pris.has(p.contactId) && !coupe}
                    onChange={(e) => coche(p.contactId, e.target.checked)} />
                  <b>{p.nom}</b>
                </label>
                <span className="rlc-mute">{p.etape ? `${p.finale ? "4e relance, « puis-je classer ? »" : `relance ${p.etape}`}` : ""}{p.motif ? ` · gardé : ${p.motif}` : ""}</span>
                <span className="sp" style={{ flex: 1 }} />
                {!p.due && !coupe && (
                  <button type="button" className="rlc-lien" disabled={pending} onClick={() => start(async () => {
                    await couperRelancesLot(p.propositionIds, true, l.id);
                    setCoupes((s) => new Set(s).add(p.contactId + l.id));
                  })}>Ne plus le relancer</button>
                )}
                {coupe && <span className="rlc-mute">relances coupées</span>}
              </div>
            );
          })}
        </div>
        {!a.lienManque && genres.map((g) => {
          const t = texteAcq(l, g);
          const regle = (p: Partial<Texte>) => setTextesAcq((x) => ({ ...x, [l.id]: { ...x[l.id], [g]: { ...t, ...p, edite: true } } }));
          return (
            <div key={g} className="rlc-acq-txt">
              <span className="rlc-mute">{g === "classer" ? "Le message de la 4e relance" : "Le message de relance"} (le même pour chacun)</span>
              <input className="rlc-objet" value={t.objet} onChange={(e) => regle({ objet: e.target.value })} aria-label="Objet" />
              <textarea value={t.corps} rows={Math.min(16, t.corps.split("\n").length + 1)} onChange={(e) => regle({ corps: e.target.value })} aria-label="Message" />
            </div>
          );
        })}
        {!a.lienManque && genres.length > 0 && (
          <PiecesJointes immeubleId={l.id} valeur={ajouts[l.id] ?? []} onChange={(v) => setAjouts((x) => ({ ...x, [l.id]: v }))}
            titre="Autres pièces" aide="Jointes à chaque acquéreur, en plus du PDF du dossier." desactive={pending} />
        )}
      </div>
    );
  }
}

/** Le bouton en tête du tableau de bord (MAV, 04/12). */
export function BoutonRelancer({ agentSlug }: { agentSlug: string | null }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <button type="button" className="dash-relancer" disabled={!agentSlug}
        title={agentSlug ? "Relancer propriétaires et acquéreurs, bien par bien" : "Choisissez le tableau de bord d'un agent"}
        onClick={() => setOuvert(true)}>
        <svg viewBox="0 0 24 24" aria-hidden><path d="M4 9a8 8 0 1 1-1 5" /><path d="M4 4v5h5" /></svg>
        Relancer
      </button>
      {ouvert && <FenetreRelancer agentSlug={agentSlug} onFermer={() => setOuvert(false)} />}
    </>
  );
}

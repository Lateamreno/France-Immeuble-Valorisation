"use client";

/* Proposer les lots d'un immeuble découpé (MAV, 18/12/26 : « plusieurs lots
 * d'un immeuble pour une même personne : un e-mail, tous les lots », une
 * proposition par lot pour le suivi). Découpe › Lots en vente.
 *
 * Le BO réunit, pour chaque personne, les lots en vente qui lui conviennent
 * et qu'on ne lui a pas encore proposés ; l'agent coche, relit chaque e-mail,
 * puis envoie. Chaque e-mail part de SA boîte, à une seule personne
 * (correspondance : copie dans ses « Envoyés »), et crée une proposition par
 * lot. Rien ne part sans son clic (§7.1). */

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  biensPourProposition, chargerLotsAProposer, creerEtEnvoyerProposition, politesseDe, type BienProposition,
} from "@/lib/bo/actions";
import { avecPolitesse, messageCommercialisationPlusieurs, objetCommercialisationPlusieurs } from "@/lib/bo/mail-commercialisation";
import { useSession } from "@/components/session";
import { useQuestion } from "@/components/modale";
import type { PersonneLots } from "@/lib/bo/propositions-lots";

type Donnees = { lots: { id: string; libelle: string; prix?: number }[]; personnes: PersonneLots[] };
type Mail = { contactId: string; nom: string; email?: string; rechercheId: string; lots: string[]; objet: string; message: string };

const euros = (n?: number) => (n === undefined ? "" : `${Math.round(n).toLocaleString("fr-FR")} €`);
/** Au-delà de trois dossiers, les PDF pèseraient trop : les liens suffisent. */
const PDF_JUSQUA = 3;

export function ProposerLots({ immeubleId }: { immeubleId: string }) {
  const router = useRouter();
  const session = useSession();
  const { confirmer, question } = useQuestion();
  const [data, setData] = useState<Donnees | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  /** Par personne, les lots cochés (absente = personne décochée). */
  const [choix, setChoix] = useState<Record<string, string[]>>({});
  const [mails, setMails] = useState<Mail[] | null>(null);
  const [biens, setBiens] = useState<Record<string, BienProposition>>({});
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [bilan, setBilan] = useState<string[]>([]);
  const [progres, setProgres] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const charger = () => {
    setErreur(null);
    chargerLotsAProposer(immeubleId)
      .then((d) => {
        setData(d);
        setChoix(Object.fromEntries(d.personnes.filter((p) => p.email).map((p) => [p.contactId, p.lots])));
      })
      .catch(() => setErreur("Impossible de lire les lots à proposer."));
  };
  useEffect(charger, [immeubleId]);

  const libelle = useMemo(() => new Map((data?.lots ?? []).map((l) => [l.id, l])), [data]);
  const retenues = (data?.personnes ?? []).filter((p) => (choix[p.contactId]?.length ?? 0) > 0);

  const basculerPersonne = (p: PersonneLots) =>
    setChoix((c) => { const n = { ...c }; if (n[p.contactId]) delete n[p.contactId]; else n[p.contactId] = p.lots; return n; });
  const basculerLot = (p: PersonneLots, id: string) =>
    setChoix((c) => {
      const l = c[p.contactId] ?? [];
      const n = l.includes(id) ? l.filter((x) => x !== id) : [...l, id];
      const out = { ...c };
      if (n.length) out[p.contactId] = p.lots.filter((x) => n.includes(x)); else delete out[p.contactId];
      return out;
    });

  /* Les e-mails, rédigés comme ceux des propositions : « Bonjour Madame X »,
     une ligne par lot, son lien, la signature de la personne connectée. */
  const preparer = () => start(async () => {
    setErreur(null);
    try {
      const ids = [...new Set(retenues.flatMap((p) => choix[p.contactId]))];
      const lus = await biensPourProposition(ids);
      const parId = Object.fromEntries(lus.map((b) => [b.id, b]));
      setBiens(parId);
      const signataire = session.nom ? { nom: session.nom, tel: session.tel } : undefined;
      const out: Mail[] = [];
      for (const p of retenues) {
        const ses = choix[p.contactId].map((id) => parId[id]).filter((b): b is BienProposition => !!b);
        if (!ses.length) continue;
        const politesse = await politesseDe(p.contactId).catch(() => "Bonjour");
        out.push({
          contactId: p.contactId, nom: p.nom, email: p.email, rechercheId: p.rechercheId, lots: ses.map((b) => b.id),
          objet: objetCommercialisationPlusieurs(ses.map((b) => b.mail)),
          message: avecPolitesse(messageCommercialisationPlusieurs(ses.map((b) => ({ mail: b.mail, lien: b.lien })), signataire), politesse),
        });
      }
      setMails(out);
    } catch {
      setErreur("Les lots n'ont pas pu être lus pour les e-mails.");
    }
  });

  const piecesDe = (m: Mail) => (m.lots.length <= PDF_JUSQUA
    ? m.lots.map((id) => biens[id]?.piece).filter((x): x is NonNullable<BienProposition["piece"]> => !!x) : []);
  const sansRien = (m: Mail) => m.lots.filter((id) => !biens[id]?.lien && !(m.lots.length <= PDF_JUSQUA && biens[id]?.piece));

  const envoyer = async () => {
    if (!mails?.length) return;
    const ok = await confirmer(
      <>Envoyer <b>{mails.length} e-mail{mails.length > 1 ? "s" : ""}</b> depuis votre boîte, un par personne, avec
        une proposition par lot ?</>,
      { titre: "Proposer les lots", oui: "Envoyer" },
    );
    if (!ok) return;
    start(async () => {
      const lignes: string[] = [];
      let i = 0;
      for (const m of mails) {
        i++;
        setProgres(`${i} / ${mails.length} — ${m.nom}`);
        try {
          const r = await creerEtEnvoyerProposition({
            immeubleIds: m.lots,
            personnes: [{ id: m.contactId, email: m.email, rechercheId: m.rechercheId }],
            objet: m.objet, message: m.message, pieces: piecesDe(m),
          });
          lignes.push(r.echecs.length ? `${m.nom} : ${r.echecs.join(" ")}` : `${m.nom} : e-mail envoyé, ${r.crees} proposition${r.crees > 1 ? "s" : ""}.`);
        } catch (e) {
          lignes.push(`${m.nom} : rien n'est parti — ${e instanceof Error ? e.message : "échec"}`);
        }
      }
      setProgres(null);
      setBilan(lignes);
      setMails(null);
      router.refresh();
      charger();
    });
  };

  if (erreur) return <div className="ppl"><p className="claude-err">{erreur}</p></div>;
  if (!data) return <div className="ppl"><p className="ppl-aide">Recherche des acquéreurs des lots…</p></div>;

  return (
    <div className="ppl">
      <div className="ppl-tete">
        <h3>Proposer les lots aux acquéreurs</h3>
        <span className="ppl-aide">
          Un e-mail par personne avec tous les lots qui lui conviennent, une proposition par lot.
          Particuliers, et acheteurs d&apos;immeubles d&apos;accord pour des lots.
        </span>
      </div>
      {bilan.length > 0 && <ul className="ppl-bilan">{bilan.map((l) => <li key={l}>{l}</li>)}</ul>}
      {data.lots.length === 0 ? (
        <p className="ppl-aide">Aucun lot à proposer : un lot se propose au statut 5 ou 6, sous mandat en cours.</p>
      ) : data.personnes.length === 0 ? (
        <p className="ppl-aide">Personne ne correspond à ces {data.lots.length} lots, ou ils leur ont déjà été proposés.</p>
      ) : !mails ? (
        <>
          <ul className="ppl-liste">
            {data.personnes.map((p) => {
              const on = !!choix[p.contactId];
              return (
                <li key={p.contactId} className={on ? "on" : ""}>
                  <label className="ppl-qui">
                    <input type="checkbox" checked={on} disabled={!p.email} onChange={() => basculerPersonne(p)} />
                    <a href={`/contact/${p.contactId}`} target="_blank" rel="noreferrer">{p.nom}</a>
                    {p.particulier && <span className="ppl-badge">Particulier</span>}
                    {!p.email && <span className="ppl-badge ko">pas d&apos;e-mail</span>}
                  </label>
                  <span className="ppl-lots">
                    {p.lots.map((id) => (
                      <label key={id} className={`ppl-lot${choix[p.contactId]?.includes(id) ? " on" : ""}`}>
                        <input type="checkbox" checked={!!choix[p.contactId]?.includes(id)} disabled={!p.email}
                          onChange={() => basculerLot(p, id)} />
                        {libelle.get(id)?.libelle}{libelle.get(id)?.prix ? ` · ${euros(libelle.get(id)?.prix)}` : ""}
                      </label>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="ppl-pied">
            <button type="button" className="kgo" disabled={pending || retenues.length === 0} onClick={preparer}>
              <span className="ch">›</span> {pending ? "Préparation…" : `Préparer ${retenues.length} e-mail${retenues.length > 1 ? "s" : ""}`}
            </button>
          </div>
        </>
      ) : (
        <>
          <ul className="ppl-mails">
            {mails.map((m, i) => (
              <li key={m.contactId}>
                <button type="button" className="ppl-mail-t" onClick={() => setOuvert(ouvert === m.contactId ? null : m.contactId)}>
                  <b>{m.nom}</b> · {m.email} · {m.lots.length} lot{m.lots.length > 1 ? "s" : ""}
                  <span className="ch">{ouvert === m.contactId ? "▾" : "▸"}</span>
                </button>
                {sansRien(m).length > 0 && (
                  <p className="ppl-alerte">
                    Ni lien transfer.it ni PDF pour {sansRien(m).map((id) => libelle.get(id)?.libelle).join(", ")} : le
                    dossier n&apos;est pas joint, l&apos;e-mail donne seulement le prix.
                  </p>
                )}
                {ouvert === m.contactId && (
                  <div className="ppl-mail">
                    <input className="min" value={m.objet}
                      onChange={(e) => setMails(mails.map((x, j) => (j === i ? { ...x, objet: e.target.value } : x)))} />
                    <textarea rows={14} value={m.message}
                      onChange={(e) => setMails(mails.map((x, j) => (j === i ? { ...x, message: e.target.value } : x)))} />
                    <span className="ppl-aide">
                      {piecesDe(m).length ? `PDF joints : ${piecesDe(m).map((p) => p.nom).join(", ")}` : "Pas de PDF joint : les liens du texte suffisent."}
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="ppl-pied">
            <button type="button" className="fadd" disabled={pending} onClick={() => setMails(null)}>Retour</button>
            <span style={{ flex: 1 }} />
            {progres && <span className="ppl-aide">Envoi {progres}</span>}
            <button type="button" className="kgo green" disabled={pending} onClick={envoyer}>
              <span className="ch">›</span> {pending ? "Envoi…" : `Envoyer ${mails.length} e-mail${mails.length > 1 ? "s" : ""}`}
            </button>
          </div>
        </>
      )}
      {question}
    </div>
  );
}

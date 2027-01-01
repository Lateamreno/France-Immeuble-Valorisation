"use client";

/**
 * Les biens à proposer à une recherche (retour #331).
 *
 * MAV : « les pastilles de notification qui s'affichent rouge dans une
 * recherche, c'est parce qu'un immeuble correspondant à la recherche n'a pas
 * encore été proposé à l'acquéreur. Si on clique sur la pastille on voit les
 * modales des biens concernés et on peut les sélectionner soit :
 *   · pour lui envoyer par e-mail, auquel cas ça crée la proposition […] ;
 *   · pour dire que cela ne correspond pas — là ça devrait nous ouvrir une
 *     ligne par dossier et on écrit pourquoi ça correspond pas avant
 *     d'enregistrer […] ;
 *   · pour dire qu'on a déjà envoyé. Dans ce cas ça crée la proposition et ça
 *     demande si on a eu un retour. »
 *
 * Trois issues, une seule règle : chacune laisse une trace. Un bien écarté
 * sans proposition remonterait dans la pastille le lendemain et l'agent
 * referait le même arbitrage — c'est exactement ce qu'on veut arrêter.
 *
 * « Envoyer par e-mail » ENVOIE (MAV, 08/12 : « les clients n'ont pas reçu »).
 * Jusqu'au 08/12 l'e-mail était rédigé et rangé sur la proposition, et rien ne
 * partait. Désormais c'est l'e-mail de la fenêtre « Proposition » — même objet,
 * même texte, lien transfer.it et PDF du dossier — et il part de la boîte de
 * la personne connectée, copié dans ses « Envoyés » (#662). C'est le clic
 * « Créer et envoyer » qui envoie : la validation humaine tient.
 *
 * Le panneau ne se ferme pas entre deux décisions (#332) : « chaque fois qu'on
 * fait un choix ça ferme pas la modale car il reste d'autres dossiers, ça
 * enlève juste les dossiers traités. »
 */

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import type { APropositions, BienAProposer } from "@/lib/bubble/server";
import {
  biensPourProposition, chargerAProposer, creerEtEnvoyerProposition, politesseDe, traiterAProposer,
  type BienProposition,
} from "@/lib/bo/actions";
import {
  avecPolitesse, messageCommercialisationPlusieurs, objetCommercialisationPlusieurs,
} from "@/lib/bo/mail-commercialisation";
import { Modale } from "@/components/modale";
import { useSession } from "@/components/session";
import { PiecesJointes, type PieceDeposee } from "@/components/pieces-jointes";

type Mode = "envoyer" | "ne_correspond_pas" | "deja_envoye";

const MODES: { cle: Mode; titre: string; aide: string }[] = [
  { cle: "envoyer", titre: "Envoyer par e-mail",
    aide: "Le dernier dossier en pièce jointe et son lien, le message rédigé — vous relisez, et l'e-mail part de votre boîte." },
  { cle: "ne_correspond_pas", titre: "Ne correspond pas",
    aide: "Une ligne par bien pour dire pourquoi. La proposition est créée puis refusée avec ce motif." },
  { cle: "deja_envoye", titre: "Déjà envoyé",
    aide: "La proposition est créée telle qu'elle aurait dû l'être, et on note s'il y a eu un retour." },
];

export function PanneauAProposer({
  rechercheId, agentId, onFermer,
}: {
  rechercheId: string;
  agentId?: string;
  onFermer: () => void;
}) {
  const [data, setData] = useState<APropositions | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  /** Les biens déjà traités dans cette session : ils quittent la liste (#332). */
  const [traites, setTraites] = useState<string[]>([]);
  const [choisis, setChoisis] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode | null>(null);
  const [pending, start] = useTransition();

  /* Champs propres à chaque issue.

     L'objet et le message suivent la sélection tant que l'agent n'y a pas
     touché : cocher un deuxième bien doit réécrire le récapitulatif. `null`
     veut dire « pas encore touché » — c'est plus sûr que de comparer le texte
     au texte servi, qui obligeait à deviner qui l'avait écrit. */
  const [objetSaisi, setObjetSaisi] = useState<string | null>(null);
  const [messageSaisi, setMessageSaisi] = useState<string | null>(null);
  const [motifs, setMotifs] = useState<Record<string, string>>({});
  const [retour, setRetour] = useState<"aucun" | "interesse" | "refus">("aucun");
  const [retourTexte, setRetourTexte] = useState("");
  /* L'e-mail de commercialisation : les biens lus pour l'e-mail (lien,
     chiffres du dossier, PDF), la formule d'appel du contact (#661), les
     dossiers qu'on décoche et les pièces en plus. */
  const [lus, setLus] = useState<Record<string, BienProposition>>({});
  const [lecture, setLecture] = useState(false);
  const [politesse, setPolitesse] = useState<string>();
  const [retires, setRetires] = useState<string[]>([]);
  const [ajouts, setAjouts] = useState<PieceDeposee[]>([]);
  const [bilan, setBilan] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    chargerAProposer(rechercheId)
      .then((d) => { if (vivant) setData(d); })
      .catch(() => { if (vivant) setErreur("Impossible de charger les biens à proposer."); });
    return () => { vivant = false; };
  }, [rechercheId]);

  const restants = useMemo(
    () => (data?.biens ?? []).filter((b) => !traites.includes(b.id)),
    [data, traites],
  );
  const selection = useMemo(
    () => restants.filter((b) => choisis.includes(b.id)),
    [restants, choisis],
  );

  /* Les biens cochés se lisent pour l'e-mail dès qu'on choisit de l'envoyer. */
  const manquants = useMemo(
    () => (mode === "envoyer" ? selection.map((b) => b.id).filter((id) => !lus[id]) : []),
    [mode, selection, lus],
  );
  useEffect(() => {
    if (manquants.length === 0) return;
    let vivant = true;
    setLecture(true);
    biensPourProposition(manquants)
      .then((l) => { if (vivant) setLus((m) => ({ ...m, ...Object.fromEntries(l.map((b) => [b.id, b])) })); })
      .catch(() => { if (vivant) setErreur("Les biens n'ont pas pu être lus pour l'e-mail."); })
      .finally(() => { if (vivant) setLecture(false); });
    return () => { vivant = false; };
  }, [manquants]);
  const contactId = data?.contact?.id;
  useEffect(() => {
    if (!contactId) return;
    let vivant = true;
    politesseDe(contactId).then((p) => { if (vivant) setPolitesse(p); }).catch(() => undefined);
    return () => { vivant = false; };
  }, [contactId]);

  const pourMail = useMemo(
    () => selection.map((b) => lus[b.id]).filter((b): b is BienProposition => !!b),
    [selection, lus],
  );
  /* Qui signe : la personne connectée, celle dont la boîte envoie (16/11). */
  const session = useSession();
  const servi = useMemo(() => {
    if (pourMail.length === 0) return { objet: "", message: "" };
    const signataire = session.nom ? { nom: session.nom, tel: session.tel } : undefined;
    return {
      objet: objetCommercialisationPlusieurs(pourMail.map((b) => b.mail)),
      message: avecPolitesse(
        messageCommercialisationPlusieurs(pourMail.map((b) => ({ mail: b.mail, lien: b.lien })), signataire),
        politesse,
      ),
    };
  }, [pourMail, session.nom, session.tel, politesse]);
  const dossiers = pourMail.filter((b) => b.piece && !retires.includes(b.id));
  const sansLien = pourMail.filter((b) => !b.lien);
  const objet = objetSaisi ?? servi.objet;
  const message = messageSaisi ?? servi.message;

  const cocher = (id: string) =>
    setChoisis((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const valider = () => {
    if (!mode || selection.length === 0) return;
    start(async () => {
      const ids = selection.map((b) => b.id);
      if (mode === "envoyer") {
        if (!data?.contact) return;
        setErreur(null);
        try {
          const r = await creerEtEnvoyerProposition({
            immeubleIds: ids,
            personnes: [{ id: data.contact.id, email: data.contact.email, rechercheId }],
            objet, message,
            pieces: [...dossiers.map((b) => b.piece!), ...ajouts],
          });
          setBilan(r.echecs.length
            ? `${r.crees} proposition${r.crees > 1 ? "s" : ""} créée${r.crees > 1 ? "s" : ""}, mais l'e-mail n'est pas parti : ${r.echecs.join(" ")}`
            : `E-mail envoyé à ${data.contact.email} depuis votre boîte (${ids.length} dossier${ids.length > 1 ? "s" : ""}).`);
        } catch (e) {
          /* Rien n'est créé quand une pièce ne se lit pas : on reste sur place. */
          setErreur(e instanceof Error ? e.message : "L'envoi a échoué.");
          return;
        }
        window.dispatchEvent(new Event("bo:propositions"));
      } else if (mode === "ne_correspond_pas") {
        await traiterAProposer(rechercheId, ids, { mode: "ne_correspond_pas", motifs }, agentId);
      } else {
        await traiterAProposer(rechercheId, ids, {
          mode: "deja_envoye",
          retour: retour === "aucun" ? undefined : {
            statut: retour === "refus" ? "Refusée (sans offre)" : "Intéressé",
            commentaire: retourTexte,
          },
        }, agentId);
      }
      /* On retire les traités et on garde le panneau ouvert : il reste souvent
         d'autres biens, et les rouvrir un par un est le travail qu'on
         supprime. */
      setTraites((t) => [...t, ...ids]);
      setChoisis([]);
      setMode(null);
      setObjetSaisi(null);
      setMessageSaisi(null);
      setMotifs({});
      setRetour("aucun");
      setRetourTexte("");
      setRetires([]);
      setAjouts([]);
    });
  };

  const envoiImpossible = mode === "envoyer" && (
    !data?.contact?.email || lecture || pourMail.length < selection.length || !objet.trim() || !message.trim()
  );

  return (
    <Modale
      titre={data?.contact?.nom ? `À proposer à ${data.contact.nom}` : "Biens à proposer"}
      onFermer={onFermer}
      className="lg"
      pied={
        <>
          {traites.length > 0 && (
            <span className="apr-fait">
              {traites.length} traité{traites.length > 1 ? "s" : ""}
            </span>
          )}
          <span style={{ flex: 1 }} />
          <button className="fadd" type="button" onClick={onFermer}>Fermer</button>
          <button className="kgo" type="button"
            disabled={pending || !mode || selection.length === 0 || envoiImpossible}
            style={pending || !mode || selection.length === 0 || envoiImpossible ? { opacity: 0.5 } : undefined}
            onClick={valider}>
            <span className="ch">›</span>{" "}
            {pending ? (mode === "envoyer" ? "Envoi…" : "Enregistrement…")
              : mode === "envoyer" ? `Créer et envoyer (${selection.length} dossier${selection.length > 1 ? "s" : ""})`
              : mode === "ne_correspond_pas" ? "Enregistrer les motifs"
              : mode === "deja_envoye" ? "Enregistrer"
              : "Choisissez une action"}
          </button>
        </>
      }
    >
      {erreur && <div className="warnbox" style={{ color: "var(--red)", borderColor: "var(--red)" }}>{erreur}</div>}
      {bilan && <div className="warnbox"><b>{bilan}</b></div>}
      {!data && !erreur && <div className="fempty">Recherche des immeubles qui correspondent…</div>}

      {data && restants.length === 0 && (
        <div className="fempty">
          {traites.length > 0
            ? `${traites.length} bien${traites.length > 1 ? "s" : ""} traité${traites.length > 1 ? "s" : ""}. Plus rien à proposer sur cette recherche.`
            : "Rien de nouveau : tout ce qui correspond lui a déjà été envoyé."}
        </div>
      )}

      {restants.length > 0 && (
        <>
          <div className="apr-barre">
            <b>{restants.length} bien{restants.length > 1 ? "s" : ""} à proposer</b>
            <span style={{ flex: 1 }} />
            <button type="button" className="fadd"
              onClick={() => setChoisis(restants.map((b) => b.id))}>Tout cocher</button>
            <button type="button" className="fadd"
              disabled={choisis.length === 0} onClick={() => setChoisis([])}>Tout décocher</button>
          </div>

          <div className="apr-liste">
            {restants.map((b) => (
              <label key={b.id} className={`apr${choisis.includes(b.id) ? " on" : ""}`}>
                <input type="checkbox" checked={choisis.includes(b.id)} onChange={() => cocher(b.id)} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {b.photoUrl ? <img src={b.photoUrl} alt="" /> : <span className="apr-vide" />}
                <span className="apr-txt">
                  <b>{b.libelle}</b>
                  <span>
                    {[b.prix && `${b.prix} HAI`, b.surface, b.occupation && `${b.occupation} occupé`, b.renta]
                      .filter(Boolean).join(" · ") || "Chiffres non renseignés"}
                  </span>
                  <em>
                    {b.destinations.join(", ") || "Destination non précisée"}
                    {b.dossier
                      ? ` · dossier V${b.dossier.version} en pièce jointe`
                      : " · aucun dossier généré"}
                  </em>
                </span>
                <Link className="apr-lien" href={`/bien/${b.id}`} target="_blank"
                  onClick={(e) => e.stopPropagation()}>Fiche ↗</Link>
              </label>
            ))}
          </div>

          <span className="mlab">Que fait-on de {selection.length > 0 ? `ces ${selection.length}` : "ces"} bien{selection.length > 1 ? "s" : ""} ?</span>
          <div className="mrow" style={{ flexWrap: "wrap" }}>
            {MODES.map((m) => (
              <button key={m.cle} type="button" className={`mopt${mode === m.cle ? " on" : ""}`}
                disabled={selection.length === 0} title={m.aide}
                onClick={() => setMode(m.cle)}>{m.titre}</button>
            ))}
          </div>
          {mode && <p className="rm-aide">{MODES.find((m) => m.cle === mode)?.aide}</p>}

          {mode === "envoyer" && (
            <>
              {!data?.contact?.email && (
                <p className="rm-avert">
                  Cet acquéreur n&apos;a pas d&apos;adresse e-mail sur sa fiche : rien ne peut partir.
                  Ajoutez-la sur sa fiche, ou choisissez « Déjà envoyé » si le dossier est parti autrement.
                </p>
              )}
              {lecture && <div className="fempty">Préparation de l&apos;e-mail…</div>}
              {!lecture && pourMail.length > 0 && (
                <>
                  <span className="mlab">Objet</span>
                  <input className="min" value={objet} onChange={(e) => setObjetSaisi(e.target.value)} />
                  <span className="mlab">Message</span>
                  <textarea className="min" rows={12} value={message}
                    onChange={(e) => setMessageSaisi(e.target.value)} />
                  {(objetSaisi !== null || messageSaisi !== null) && (
                    <div className="mrow" style={{ marginTop: 6 }}>
                      <button className="fadd" type="button" onClick={() => { setObjetSaisi(null); setMessageSaisi(null); }}>
                        Régénérer l&apos;objet et le message
                      </button>
                    </div>
                  )}
                  <span className="mlab">Dossiers joints</span>
                  <div className="mrow" style={{ alignItems: "center", flexWrap: "wrap" }}>
                    {pourMail.filter((b) => b.piece).map((b) => (
                      <label key={b.id} className="fchip" style={{ cursor: "pointer" }}>
                        <input type="checkbox" checked={!retires.includes(b.id)}
                          onChange={() => setRetires((l) => (l.includes(b.id) ? l.filter((x) => x !== b.id) : [...l, b.id]))} />
                        {" "}{b.piece!.nom}
                      </label>
                    ))}
                  </div>
                  {pourMail.some((b) => !b.piece) && (
                    <p className="rm-avert">
                      Pas de dossier PDF sur {pourMail.filter((b) => !b.piece).map((b) => b.libelle).join(", ")} : rien de joint pour ce bien.
                    </p>
                  )}
                  {sansLien.length > 0 && (
                    <p className="rm-avert">
                      Pas de lien transfer.it valable sur {sansLien.map((b) => b.libelle).join(", ")} : l&apos;e-mail part avec le PDF joint, sans lien. Pour le citer, posez-le sur la fiche (Dossiers).
                    </p>
                  )}
                  <PiecesJointes immeubleId={selection[0]?.id} valeur={ajouts} onChange={setAjouts}
                    titre="Autres pièces" desactive={pending} />
                  <p className="rm-aide">
                    L&apos;e-mail part de votre boîte, avec copie dans vos « Envoyés ». C&apos;est votre clic qui l&apos;envoie.
                  </p>
                </>
              )}
            </>
          )}

          {mode === "ne_correspond_pas" && (
            <div className="apr-motifs">
              {selection.map((b) => (
                <label key={b.id}>
                  <b>{b.libelle}</b>
                  <input className="min" placeholder="Pourquoi ça ne correspond pas…"
                    value={motifs[b.id] ?? ""}
                    onChange={(e) => setMotifs({ ...motifs, [b.id]: e.target.value })} />
                </label>
              ))}
            </div>
          )}

          {mode === "deja_envoye" && (
            <>
              <span className="mlab">A-t-on eu un retour ?</span>
              <div className="mrow">
                {([["aucun", "Pas encore"], ["interesse", "Intéressé"], ["refus", "Refus"]] as const)
                  .map(([k, l]) => (
                    <button key={k} type="button" className={`mopt${retour === k ? " on" : ""}`}
                      onClick={() => setRetour(k)}>{l}</button>
                  ))}
              </div>
              {retour !== "aucun" && (
                <>
                  <span className="mlab">Ce qu&apos;il a dit</span>
                  <input className="min" value={retourTexte}
                    onChange={(e) => setRetourTexte(e.target.value)}
                    placeholder={retour === "refus" ? "Motif du refus…" : "Ce qu'il retient…"} />
                </>
              )}
              {retour === "aucun" && (
                <p className="rm-aide">
                  La proposition reste ouverte, comme toutes celles en attente de réponse :
                  elle rejoindra les relances.
                </p>
              )}
            </>
          )}
        </>
      )}
    </Modale>
  );
}

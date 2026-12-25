"use client";

/**
 * Découpe › Prestataires (lot C, quatrième tranche — MAV, 18/12 : « le
 * comparatif des devis » ; 04/12 : « des liens de recherche préremplis,
 * gratuits, MAV choisit »). Poste par poste : chercher des intervenants près
 * de l'immeuble, leur écrire (modèles du dossier de Nanterre, e-mail
 * flottant, rien ne part sans le clic), noter et déposer leur devis, choisir ;
 * puis le comparatif en PDF.
 */
import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BienData } from "@/lib/bubble/server";
import {
  annuaireIntervenants, contexteDemandesDevis, deposerDevisRecu, enregistrerConclusionDevis, enregistrerConsultation,
  fabriquerDocumentOperation, marquerDemandeEnvoyee, supprimerConsultation,
} from "@/lib/bo/actions";
import {
  chiffre, conclusionProposee, delaiReponse, lireDevisOperation, liensRecherche, POSTES, posteDe, resumeDevis, STATUTS,
  type Consultation, type IntervenantConnu, type Poste,
} from "@/lib/bo/devis-operation";
import { demandeDevis } from "@/lib/bo/demandes-devis";
import { ouvrirRedaction } from "@/components/mails/hote-redaction";
import { Modale, useQuestion } from "@/components/modale";

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const lien = (path: string) => `/api/photo?s=${encodeURIComponent(path)}`;
const eur = (n?: number) => (n ? `${n.toLocaleString("fr-FR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })} €` : "—");
const dmy = (iso?: string) => (iso ? iso.split("-").reverse().join("/") : "");
const CLS: Record<Consultation["statut"], string> = {
  a_consulter: "venir", demande: "att", recu: "todo", a_valider: "todo", retenu: "ok", ecarte: "venir",
};
const libelleStatut = (c: Consultation) =>
  c.poste === "mairie"
    ? ({ a_consulter: "À écrire", demande: "Demande envoyée", recu: "Réponse reçue", a_valider: "À relire", retenu: "Réponse reçue", ecarte: "Sans suite" } as const)[c.statut]
    : STATUTS.find((s) => s.cle === c.statut)!.libelle;

export function PrestatairesOperation({ b }: { b: BienData }) {
  const immeubleId = String(b.im._id);
  const router = useRouter();
  const d = useMemo(() => lireDevisOperation(b.im.devis_operation), [b.im.devis_operation]);
  const resume = resumeDevis(d);
  const [fenetre, setFenetre] = useState<{ poste: Poste; c?: Consultation } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [pending, start] = useTransition();
  const ville = S(b.im.adresse_ville);
  const cp = S(b.im.adresse_zipcode);
  const avecDevis = d.consultations.some(chiffre);

  /* Écrire à un intervenant : son modèle, la signature de l'agent, la boîte de la personne connectée. */
  const ecrire = (c: Consultation) => start(async () => {
    setMsg(null);
    try {
      const ctx = await contexteDemandesDevis(immeubleId);
      const m = demandeDevis(c.poste, ctx.description);
      ouvrirRedaction({
        agent: ctx.agent, modeles: ctx.modeles,
        amorce: { to: c.email ?? "", objet: m.objet, corps: [m.corps, "", ...ctx.signature].join("\n") },
        flottante: { titre: `${posteDe(c.poste).court} — ${c.societe}` },
        immeuble: [S(b.im.adresse_numero_rue), S(b.im.adresse_rue), ville].filter(Boolean).join(" "),
        onEnvoye: () => { void marquerDemandeEnvoyee(immeubleId, c.id).then(() => router.refresh()); },
      });
    } catch (e) { setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) }); }
  });

  const fabriquer = () => start(async () => {
    setMsg(null);
    const r = await fabriquerDocumentOperation(immeubleId, "comparatif");
    setMsg(r.ok ? { ok: true, t: `${r.nom} (${r.ko} ko) est au coffre.` } : { ok: false, t: r.message });
    if (r.ok) router.refresh();
  });

  return (
    <>
      <div className="fsub">Intervenants et devis · {resume.texte}</div>
      <p className="dcd-aide">
        Pour chaque poste : chercher des intervenants près de l&apos;immeuble, leur écrire (le message reprend tes modèles de Nanterre et part de ta
        boîte, rien ne part sans ton clic), noter leur devis, choisir. La note Google et le nombre d&apos;avis se recopient de la fiche Google Maps.
      </p>
      {POSTES.map((p) => {
        const cs = d.consultations.filter((c) => c.poste === p.cle);
        return (
          <div key={p.cle} className="dvp-poste">
            <div className="dvp-h">
              <b>{p.titre}</b>
              <span className="dvp-cherche">Chercher près de l&apos;immeuble :
                {liensRecherche(p.cle, ville, cp).map((l) => <a key={l.libelle} href={l.url} target="_blank" rel="noreferrer">{l.libelle}</a>)}
              </span>
              <span style={{ flex: 1 }} />
              <button type="button" className="fbtn" onClick={() => setFenetre({ poste: p.cle })}>+ {p.devis ? "Ajouter un intervenant" : "Ajouter la mairie"}</button>
            </div>
            {cs.length === 0 ? <div className="dvp-vide">{p.devis ? "Personne n'a encore été consulté." : "Pas encore écrit à la mairie."}</div> : (
              <table className="edcb-t dvp-t">
                <tbody>
                  {cs.map((c) => {
                    const delai = delaiReponse(c);
                    return (
                      <tr key={c.id}>
                        <td className="so"><b>{c.societe}</b>{c.marque && <span className="dvp-mq">{c.marque}</span>}
                          <small>{[c.volet, c.email].filter(Boolean).join(" · ")}</small></td>
                        <td><span className={`ofl-et ${CLS[c.statut]}`}>{libelleStatut(c)}</span></td>
                        <td className="n">{p.devis ? <>{eur(c.montantTtc)}{c.montantTtc ? <small> TTC</small> : null}</> : null}</td>
                        {!p.devis ? <td className="nt" /> : <td className="nt">{c.note !== undefined ? `${c.note.toLocaleString("fr-FR")}/5` : ""}{c.avis !== undefined ? <small> · {c.avis} avis</small> : null}</td>}
                        <td className="dt">
                          {c.demandeLe && <small>Demandé le {dmy(c.demandeLe)}</small>}
                          {c.recuLe && <small>{p.devis ? "Reçu" : "Réponse"} le {dmy(c.recuLe)}{delai !== undefined ? ` · ${delai} j` : ""}</small>}
                        </td>
                        <td className="g">
                          {c.fichier && <a className="fbtn" href={lien(c.fichier.path)} target="_blank" rel="noreferrer">{p.devis ? "Devis" : "Réponse"}</a>}
                          <button type="button" className="fbtn" disabled={pending} title={p.devis ? "Écrire à l'intervenant (modèle de demande de devis)" : "Écrire à la mairie (demande de renseignements d'urbanisme)"}
                            onClick={() => ecrire(c)}>{c.recuLe || ["recu", "a_valider", "retenu", "ecarte"].includes(c.statut) ? "Écrire" : c.demandeLe ? "Relancer" : p.devis ? "Demander" : "Écrire"}</button>
                          <button type="button" className="fbtn" onClick={() => setFenetre({ poste: p.cle, c })}>Suivre</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        );
      })}

      <div className="fsub">Comparatif des devis</div>
      {avecDevis ? <Conclusions immeubleId={immeubleId} consultations={d.consultations} saisies={d.conclusions} /> : (
        <p className="dcd-aide">Le comparatif se fait dès qu&apos;un devis est chiffré.</p>
      )}
      <div className="dcd-act">
        <Link className="fbtn" href={`/bien/${immeubleId}/comparatif-devis/imprimer`} target="_blank">Aperçu du comparatif</Link>
        <button type="button" className="kgo" disabled={pending || !avecDevis} onClick={fabriquer}><span className="ch">›</span> {pending ? "Patience…" : "Fabriquer le PDF du comparatif"}</button>
        {msg && <span className={msg.ok ? "dcd-ok" : "dcd-ko"}>{msg.t}</span>}
      </div>

      {fenetre && (
        <FenetreConsultation immeubleId={immeubleId} poste={fenetre.poste} c={fenetre.c}
          onFermer={() => setFenetre(null)} onFait={() => { setFenetre(null); router.refresh(); }} />
      )}
    </>
  );
}

/** La conclusion imprimée sous le comparatif : la proposition du BO, retouchable. */
function Conclusions({ immeubleId, consultations, saisies }: {
  immeubleId: string; consultations: Consultation[]; saisies: Partial<Record<Poste, { titre?: string; texte?: string }>>;
}) {
  const router = useRouter();
  const postes = POSTES.filter((p) => p.devis && consultations.some((c) => c.poste === p.cle && chiffre(c)));
  const [v, setV] = useState(() => Object.fromEntries(postes.map((p) => [p.cle, { titre: saisies[p.cle]?.titre ?? "", texte: saisies[p.cle]?.texte ?? "" }])) as Record<string, { titre: string; texte: string }>);
  const [pending, start] = useTransition();
  const [fait, setFait] = useState(false);
  const change = postes.some((p) => (v[p.cle]?.titre ?? "") !== (saisies[p.cle]?.titre ?? "") || (v[p.cle]?.texte ?? "") !== (saisies[p.cle]?.texte ?? ""));
  return (
    <div className="dvp-concl">
      {postes.map((p) => {
        const prop = conclusionProposee(consultations, p.cle);
        const x = v[p.cle] ?? { titre: "", texte: "" };
        return (
          <label key={p.cle}>
            <span>{p.court}</span>
            <input value={x.titre} placeholder={prop.titre} onChange={(e) => { setFait(false); setV({ ...v, [p.cle]: { ...x, titre: e.target.value } }); }} />
            <textarea rows={2} value={x.texte} placeholder={prop.texte} onChange={(e) => { setFait(false); setV({ ...v, [p.cle]: { ...x, texte: e.target.value } }); }} />
          </label>
        );
      })}
      <div className="dcd-act">
        <span className="dcd-aide" style={{ margin: 0 }}>Laissé vide, le comparatif imprime la proposition en gris (retenus, sinon le mieux-disant ; l&apos;écart au budget y est ajouté).</span>
        <button type="button" className="fbtn" disabled={pending || !change} onClick={() => start(async () => {
          for (const p of postes) await enregistrerConclusionDevis(immeubleId, p.cle, v[p.cle] ?? {});
          setFait(true); router.refresh();
        })}>{pending ? "Enregistrement…" : "Enregistrer la conclusion"}</button>
        {fait && !change && <span className="dcd-ok">Enregistrée.</span>}
      </div>
    </div>
  );
}

const vide = (poste: Poste): Consultation => ({ id: "", poste, societe: "", statut: "a_consulter" });
type Champs = Record<"societe" | "email" | "tel" | "note" | "avis" | "marque" | "volet" | "prestations" | "montantTtc" | "demandeLe" | "recuLe" | "statut" | "notes", string>;
const versChamps = (c: Consultation): Champs => ({
  societe: c.societe, email: c.email ?? "", tel: c.tel ?? "", note: c.note !== undefined ? String(c.note).replace(".", ",") : "",
  avis: c.avis !== undefined ? String(c.avis) : "", marque: c.marque ?? "", volet: c.volet ?? "", prestations: c.prestations ?? "",
  montantTtc: c.montantTtc !== undefined ? String(c.montantTtc).replace(".", ",") : "", demandeLe: c.demandeLe ?? "", recuLe: c.recuLe ?? "",
  statut: c.statut, notes: c.notes ?? "",
});

function FenetreConsultation({ immeubleId, poste, c, onFermer, onFait }: {
  immeubleId: string; poste: Poste; c?: Consultation; onFermer: () => void; onFait: () => void;
}) {
  const p = posteDe(poste);
  const [f, setF] = useState<Champs>(versChamps(c ?? vide(poste)));
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const [connus, setConnus] = useState<IntervenantConnu[] | null>(null);
  const fichier = useRef<HTMLInputElement>(null);
  const { confirmer, question } = useQuestion();
  const set = (k: keyof Champs, x: string) => setF((v) => ({ ...v, [k]: x }));

  /* L'annuaire des intervenants déjà consultés, lu à la première frappe. */
  const charger = () => { if (!connus) void annuaireIntervenants().then(setConnus).catch(() => setConnus([])); };
  const proches = (connus ?? []).filter((x) => x.poste === poste && (!f.societe || x.societe.toLowerCase().includes(f.societe.toLowerCase())) && x.societe !== f.societe);
  const reprendre = (x: IntervenantConnu) => setF((v) => ({
    ...v, societe: x.societe, email: v.email || x.email || "", tel: v.tel || x.tel || "",
    note: v.note || (x.note !== undefined ? String(x.note).replace(".", ",") : ""), avis: v.avis || (x.avis !== undefined ? String(x.avis) : ""), marque: v.marque || x.marque || "",
  }));

  const enregistrer = (apres?: (id: string) => Promise<void>) => start(async () => {
    setErreur(null);
    const r = await enregistrerConsultation(immeubleId, { ...f, id: c?.id ?? "", poste });
    if (!r.ok) { setErreur(r.message); return; }
    if (apres) {
      try { await apres(r.id); } catch (e) { setErreur(e instanceof Error ? e.message : String(e)); return; }
    }
    onFait();
  });
  const deposer = (file: File) => enregistrer(async (id) => {
    const fd = new FormData();
    fd.append("file", file);
    const r = await deposerDevisRecu(immeubleId, id, fd);
    if (!r.ok) throw new Error(r.message);
  });
  const supprimer = async () => {
    if (!c) return;
    const ok = await confirmer(`${c.societe} sort de la liste de l'opération. Le devis déposé reste au coffre.`, { titre: "Retirer cet intervenant ?", oui: "Retirer" });
    if (!ok) return;
    start(async () => { await supprimerConsultation(immeubleId, c.id); onFait(); });
  };

  const champ = (k: keyof Champs, lib: string, attrs: Record<string, unknown> = {}) => (
    <label><span>{lib}</span><input value={f[k]} onChange={(e) => set(k, e.target.value)} {...attrs} /></label>
  );
  return (
    <Modale titre={`${p.court} — ${c ? c.societe : "nouvel intervenant"}`} onFermer={onFermer} fermeDehors={false} largeur={760}
      pied={<>
        {c && <button type="button" className="fbtn" disabled={pending} onClick={supprimer} style={{ marginRight: "auto" }}>Retirer</button>}
        <button type="button" className="fbtn" onClick={onFermer}>Annuler</button>
        <button type="button" className="fbtn" disabled={pending || !f.societe.trim()} onClick={() => enregistrer()}>{pending ? "Enregistrement…" : "Enregistrer"}</button>
      </>}>
      <div className="dcd-form ofl-f">
        <fieldset><legend>{p.devis ? "L'intervenant" : "La mairie"}</legend>
          <label><span>{p.devis ? "Société" : "Service"}</span>
            <input value={f.societe} onFocus={charger} placeholder={p.devis ? "Cabinet, étude, société" : `Mairie — service urbanisme`} onChange={(e) => { charger(); set("societe", e.target.value); }} /></label>
          {p.devis && proches.length > 0 && (
            <div className="dvp-connus">
              <small>Déjà consultés sur une opération :</small>
              {proches.slice(0, 5).map((x) => (
                <button key={x.societe} type="button" onClick={() => reprendre(x)}>
                  <b>{x.societe}</b>
                  {x.devis[0] ? <span>{eur(x.devis[0].montantTtc)} à {x.devis[0].ville}{x.devis[0].retenu ? " · retenu" : ""}{x.devis.length > 1 ? ` · ${x.devis.length} devis` : ""}</span> : <span>sans devis chiffré</span>}
                </button>
              ))}
            </div>
          )}
          {champ("email", "E-mail", { type: "email" })}
          {champ("tel", "Téléphone")}
          {p.devis && champ("note", "Note Google", { placeholder: "4,6", inputMode: "decimal" })}
          {p.devis && champ("avis", "Nombre d'avis", { inputMode: "numeric" })}
          {p.devis && champ("marque", "Mention", { placeholder: "OGE, certifié…" })}
        </fieldset>
        <fieldset><legend>{p.devis ? "Le devis" : "La réponse"}</legend>
          <label><span>Où en est-on</span><select value={f.statut} onChange={(e) => set("statut", e.target.value)}>
            {STATUTS.map((s) => <option key={s.cle} value={s.cle}>{libelleStatut({ ...vide(poste), statut: s.cle })}</option>)}
          </select></label>
          <label><span>Demandé le</span><input type="date" value={f.demandeLe} onChange={(e) => set("demandeLe", e.target.value)} /></label>
          <label><span>Reçu le</span><input type="date" value={f.recuLe} onChange={(e) => set("recuLe", e.target.value)} /></label>
          {p.devis && champ("montantTtc", "Montant TTC (€)", { inputMode: "decimal" })}
          {p.devis && champ("volet", "Volet", { placeholder: poste === "diagnostiqueur" ? "Copropriété, Appartements" : "si le devis est en plusieurs morceaux" })}
          <div className="dcd-act" style={{ marginTop: 6 }}>
            {c?.fichier && <a className="fbtn" href={lien(c.fichier.path)} target="_blank" rel="noreferrer">{c.fichier.nom}</a>}
            <button type="button" className="fbtn" disabled={pending || !f.societe.trim()} onClick={() => fichier.current?.click()}>{c?.fichier ? "Remplacer le fichier" : p.devis ? "Déposer le devis" : "Déposer la réponse"}</button>
            <input ref={fichier} type="file" hidden accept=".pdf,image/*,.doc,.docx" onChange={(e) => { const x = e.target.files?.[0]; if (x) deposer(x); }} />
          </div>
        </fieldset>
        {p.devis && (
          <label className="large"><span>Prestations (imprimées dans le comparatif)</span>
            <textarea rows={2} value={f.prestations} placeholder="Relevé, plans de division, EDD, tantièmes, Carrez…" onChange={(e) => set("prestations", e.target.value)} /></label>
        )}
        <label className="large"><span>Notes internes</span><textarea rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></label>
      </div>
      {erreur && <p className="dcd-ko">{erreur}</p>}
      {question}
    </Modale>
  );
}

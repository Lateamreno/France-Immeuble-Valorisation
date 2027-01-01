"use client";

// Leboncoin et SeLoger sur la fiche d'un bien : choisir le portail, relire le
// texte de l'annonce et voir la première photo telle qu'elle partira.
//
// MAV, 30/11/26 : « cliquer sur un bouton pour choisir celui sur lequel on veut
// publier », « un texte spécifique pour SeLoger et Leboncoin », « que la
// première photo affiche le rendement ».
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { dpeMoyenDesLots, MILIEU_CLASSE, type LotPourDpe } from "@/lib/bo/dpe-annonce";
import type { Portail } from "@/lib/bo/portails";
import {
  actualiserPortail, apercuPortails, cocherPortail, enregistrerDpeAnnonce, enregistrerTextePortail, publierPortail, retirerPortail,
  type ApercuPortail, type ApercuPortails,
} from "@/lib/bo/portails-actions";
import { useQuestion } from "@/components/modale";

const TON: Record<string, string> = { ok: "online", attente: "sous_offre", erreur: "expired", neutre: "hors" };
const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "");
const nombre = (n: number) => n.toLocaleString("fr-FR");

type Saisie = { titre: string; texte: string };

const LETTRES_DPE = ["A", "B", "C", "D", "E", "F", "G"];

/**
 * Le DPE de la case « DPE » des annonces SeLoger et Leboncoin (MAV, 09/12).
 * Vide par défaut : un immeuble a un DPE par logement, et SeLoger veut
 * « lettre + valeur, ou rien ». L'agent le remplit quand un DPE vaut pour tout
 * le bien (DPE collectif, ou un seul logement). Le texte de l'annonce donne
 * toujours le DPE de chaque lot.
 */
function DpeAnnonceBloc({ immeubleId, valeur, lots, pending, onEnregistre }: {
  immeubleId: string;
  lots: LotPourDpe[];
  valeur: { classe?: string; conso?: number; ges_classe?: string; ges?: number; cout_min?: number; cout_max?: number; cout_annee?: number } | null;
  pending: boolean;
  onEnregistre: (message: string) => void;
}) {
  const depart = {
    classe: valeur?.classe ?? "", conso: valeur?.conso !== undefined ? String(valeur.conso) : "",
    ges_classe: valeur?.ges_classe ?? "", ges: valeur?.ges !== undefined ? String(valeur.ges) : "",
    cout_min: valeur?.cout_min !== undefined ? String(valeur.cout_min) : "",
    cout_max: valeur?.cout_max !== undefined ? String(valeur.cout_max) : "",
    cout_annee: valeur?.cout_annee !== undefined ? String(valeur.cout_annee) : "",
  };
  const [v, setV] = useState(depart);
  const moyen = useMemo(() => dpeMoyenDesLots(lots), [lots]);
  const [enCours, start] = useTransition();
  const nb = (x: string) => (x.trim() ? Number(x.replace(",", ".")) : undefined);
  const change = JSON.stringify(v) !== JSON.stringify(depart);
  const couts = [v.cout_min, v.cout_max, v.cout_annee].filter((x) => x.trim()).length;
  const incomplet = (!!v.classe !== !!v.conso.trim()) || (!!v.ges_classe !== !!v.ges.trim()) || (!!v.ges_classe && !v.classe) || (couts > 0 && (couts < 3 || !v.classe));
  const vide = !v.classe && !v.conso.trim() && !v.ges_classe && !v.ges.trim() && couts === 0;
  const enregistrer = () => start(async () => {
    const r = await enregistrerDpeAnnonce(immeubleId, vide ? null : {
      classe: v.classe || undefined, conso: nb(v.conso), ges_classe: v.ges_classe || undefined, ges: nb(v.ges),
      cout_min: nb(v.cout_min.replace(/\s/g, "")), cout_max: nb(v.cout_max.replace(/\s/g, "")), cout_annee: nb(v.cout_annee),
    });
    onEnregistre(r.ok ? (vide ? "DPE de l'annonce vidé : la case restera vide." : "DPE de l'annonce enregistré. Une annonce déjà en ligne change à sa prochaine mise à jour.") : r.message);
  });
  return (
    <div className="ptl-dpe">
      <div className="ptl-dpe-t">
        <b>DPE de la case « DPE » des annonces</b>
        <span>Facultatif, pour Leboncoin et SeLoger. Vide, la case reste vide et le texte donne le DPE de chaque lot. Remplie, il faut la lettre <i>et</i> la valeur : un DPE collectif, celui du seul logement, ou la moyenne des logements calculée ci-dessous.</span>
      </div>
      <div className="ptl-dpe-l">
        <label>DPE <select value={v.classe} disabled={pending || enCours} onChange={(e) => setV({ ...v, classe: e.target.value })}>
          <option value="">—</option>{LETTRES_DPE.map((l) => <option key={l}>{l}</option>)}
        </select></label>
        <label><input inputMode="decimal" value={v.conso} disabled={pending || enCours} placeholder="kWh/m²/an"
          onChange={(e) => setV({ ...v, conso: e.target.value })} /> kWh/m²/an</label>
        <label>GES <select value={v.ges_classe} disabled={pending || enCours} onChange={(e) => setV({ ...v, ges_classe: e.target.value })}>
          <option value="">—</option>{LETTRES_DPE.map((l) => <option key={l}>{l}</option>)}
        </select></label>
        <label><input inputMode="decimal" value={v.ges} disabled={pending || enCours} placeholder="kg CO2/m²/an"
          onChange={(e) => setV({ ...v, ges: e.target.value })} /> kg CO2/m²/an</label>
        <button type="button" className="fadd" disabled={pending || enCours || !change || incomplet} onClick={enregistrer}>
          {enCours ? "Enregistrement…" : "Enregistrer"}
        </button>
        {!vide && (
          <button type="button" className="fadd" disabled={pending || enCours}
            onClick={() => { setV({ classe: "", conso: "", ges_classe: "", ges: "", cout_min: "", cout_max: "", cout_annee: "" }); }}>Vider</button>
        )}
      </div>
      {/* MAV, 29/12 : les dépenses d'énergie du DPE, mention obligatoire d'une annonce de logement. */}
      <div className="ptl-dpe-l">
        <label>Dépenses d&apos;énergie : entre <input inputMode="numeric" value={v.cout_min} disabled={pending || enCours} placeholder="min" style={{ width: 80 }}
          onChange={(e) => setV({ ...v, cout_min: e.target.value })} /></label>
        <label>et <input inputMode="numeric" value={v.cout_max} disabled={pending || enCours} placeholder="max" style={{ width: 80 }}
          onChange={(e) => setV({ ...v, cout_max: e.target.value })} /> €/an</label>
        <label>prix de <input inputMode="numeric" value={v.cout_annee} disabled={pending || enCours} placeholder="2021" style={{ width: 64 }}
          onChange={(e) => setV({ ...v, cout_annee: e.target.value })} /></label>
        <span className="ptl-dpe-det">Sur le DPE : « Montant estimé des dépenses annuelles d&apos;énergie », et l&apos;année des prix (« indexés au 1er janvier … »). Obligatoire dans l&apos;annonce d&apos;un logement.</span>
      </div>
      {incomplet && <p className="rm-avert">Il faut la lettre ET la valeur (et le DPE avant le GES et les dépenses d&apos;énergie, qui demandent minimum, maximum et année) : une saisie incomplète ne part pas.</p>}
      {moyen && (
        <div className="ptl-dpe-calc">
          <div>
            <b>Moyenne des logements : {moyen.classe} — {moyen.conso} kWh/m²/an</b>
            {" "}({moyen.logements} logement{moyen.logements > 1 ? "s" : ""}, {String(moyen.surface).replace(".", ",")} m²)
          </div>
          <div className="ptl-dpe-det">
            {moyen.detail.map((d) => `${d.n} × ${d.lettre} (${String(d.surface).replace(".", ",")} m² × ${MILIEU_CLASSE[d.lettre]})`).join(" + ")}
            {" "}÷ {String(moyen.surface).replace(".", ",")} m² = {moyen.conso} kWh/m²/an, classe {moyen.classe}.
          </div>
          <div className="ptl-dpe-det">
            Estimation : le BO n&apos;a que la lettre de chaque logement, chacune compte pour le milieu de sa classe (seuils du DPE 2021), pondéré par la surface.
            {moyen.sansLettre + moyen.sansSurface > 0 && <> Pas comptés : {[
              moyen.sansLettre ? `${moyen.sansLettre} logement${moyen.sansLettre > 1 ? "s" : ""} sans lettre` : "",
              moyen.sansSurface ? `${moyen.sansSurface} sans surface` : "",
            ].filter(Boolean).join(", ")}.</>}
          </div>
          {(v.classe !== moyen.classe || nb(v.conso) !== moyen.conso) && (
            <button type="button" className="fadd" disabled={pending || enCours}
              onClick={() => setV({ ...v, classe: moyen.classe, conso: String(moyen.conso) })}>
              Reprendre ce calcul
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function PanneauPortails({ immeubleId }: { immeubleId: string }) {
  const [a, setA] = useState<ApercuPortails | null>(null);
  const [onglet, setOnglet] = useState<Portail>("lbc");
  const [saisies, setSaisies] = useState<Partial<Record<Portail, Saisie>>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [retour, setRetour] = useState<{ ok: boolean; message: string; details?: string[] } | null>(null);
  const [pending, start] = useTransition();
  const { confirmer, saisir, question } = useQuestion();

  const relire = useCallback(async () => {
    const r = await apercuPortails(immeubleId);
    setA(r);
    if (r.ok) {
      setSaisies(Object.fromEntries(r.portails.map((p) => [p.portail, { titre: p.titre ?? p.auto.titre, texte: p.texte ?? p.auto.texte }])));
    }
  }, [immeubleId]);
  useEffect(() => { void relire(); }, [relire]);

  if (!a) return <div className="fempty">Préparation des annonces Leboncoin et SeLoger…</div>;
  if (!a.ok) return <div className="dif-bloc ko"><b>Portails</b> {a.message}</div>;

  const p = a.portails.find((x) => x.portail === onglet) ?? a.portails[0];
  const s = saisies[p.portail] ?? { titre: p.auto.titre, texte: p.auto.texte };
  const retouche = s.titre !== p.auto.titre || s.texte !== p.auto.texte;
  const enregistre = (p.titre ?? p.auto.titre) === s.titre && (p.texte ?? p.auto.texte) === s.texte;
  const poser = (v: Partial<Saisie>) => setSaisies((x) => ({ ...x, [p.portail]: { ...s, ...v } }));

  const cocher = (x: ApercuPortail, coche: boolean) => start(async () => {
    const r = await cocherPortail(immeubleId, x.portail, coche);
    setMsg(r.ok ? null : r.message);
    await relire();
  });
  const enregistrer = (v: Saisie) => start(async () => {
    /* Un texte resté identique au texte automatique ne se garde pas : la fiche
       peut changer, et l'annonce doit suivre. */
    const r = await enregistrerTextePortail(immeubleId, p.portail, {
      titre: v.titre === p.auto.titre ? "" : v.titre,
      texte: v.texte === p.auto.texte ? "" : v.texte,
    });
    setMsg(r.ok ? "Texte enregistré." : r.message);
    await relire();
  });

  /* La question se pose AVANT la transition (voir components/modale.tsx). */
  const publier = async () => {
    const maj = p.enLigne;
    const ou = p.env === "sandbox" ? `${p.nom} (bac à sable : rien ne sera visible du public)` : p.nom;
    const oui = await confirmer(
      maj
        ? `Remplacer l'annonce en ligne sur ${ou} par la version affichée ici ?`
        : `Envoyer cette annonce sur ${ou} ? Le titre, le texte, les ${p.envoi.photos} photo${p.envoi.photos > 1 ? "s" : ""} et les chiffres affichés ci-dessous partent tels quels.`,
      { titre: maj ? "Mettre à jour l'annonce" : `Publier sur ${p.nom}`, oui: maj ? "Mettre à jour" : "Publier" },
    );
    if (!oui) return;
    start(async () => { setRetour(await publierPortail(immeubleId, p.portail)); await relire(); });
  };
  const retirer = async () => {
    const motif = await saisir(`Pourquoi retirer l'annonce de ${p.nom} ?`, { titre: "Retirer l'annonce", oui: "Retirer", obligatoire: true, placeholder: "Vendu, mandat terminé, à la demande du vendeur…" });
    if (motif === null) return;
    start(async () => { setRetour(await retirerPortail(immeubleId, p.portail, motif)); await relire(); });
  };
  const actualiser = () => start(async () => { setRetour(await actualiserPortail(immeubleId, p.portail)); await relire(); });

  const pret = p.coche && a.droit.ok && a.blocages.length === 0 && p.envoi.manques.length === 0 && p.envoi.conforme;
  const pub = p.publication;

  return (
    <div className="ptl">
      <div className="dif-tete">
        <div className="t">
          <b>Portails d&apos;annonces</b>
          <span>Leboncoin et SeLoger n&apos;affichent pas d&apos;état locatif : l&apos;annonce le porte dans son texte, et sa première photo affiche le rendement</span>
        </div>
      </div>

      <div className="dif-dest">
        {a.portails.map((x) => (
          <div key={x.portail} className={`dif-dest-c${x.coche ? "" : " off"}`}>
            <label className="h">
              <input type="checkbox" checked={x.coche} disabled={pending} onChange={(e) => cocher(x, e.target.checked)} />
              <span className="t">{x.nom}<small>{x.sous}</small></span>
              <span className={`dif-pastille ${x.publication?.id ? TON[x.etat.ton] : "hors"}`}>
                {x.publication?.id ? x.etat.libelle : x.branche ? "Non publiée" : "Non branché"}
              </span>
            </label>
            <div className="n">
              {x.publication?.id
                ? `Envoyée le ${date(x.publication.le)}${x.publication.par ? ` par ${x.publication.par}` : ""}${x.env === "sandbox" || x.publication.env === "sandbox" ? " — bac à sable" : ""}${x.ecart ? ". La fiche a changé depuis." : "."}`
                : !x.branche
                  ? `${x.blocage ?? "Le portail n'est pas encore branché."} Rien ne part ; l'annonce se prépare et se vérifie déjà ici.`
                  : !x.coche ? `Case décochée : rien ne part sur ${x.nom}.` : a.droit.motif ?? "Prêt à publier."}
              {!x.publication?.id && x.ailleurs && (
                <> {x.ailleurs.env === "sandbox"
                  ? `Une annonce d'essai avait été envoyée dans l'environnement de test le ${date(x.ailleurs.le)} : elle n'est pas en ligne.`
                  : `Ce bien a une annonce en production${x.ailleurs.enLigne ? "" : " (retirée)"} : cet environnement d'essai ne la touche pas.`}</>
              )}
            </div>
          </div>
        ))}
      </div>

      <DpeAnnonceBloc key={JSON.stringify(a.dpe)} immeubleId={immeubleId} valeur={a.dpe} lots={a.lotsDpe} pending={pending}
        onEnregistre={(m) => { setMsg(m); void relire(); }} />

      <div className="ptl-onglets" role="tablist">
        {a.portails.map((x) => (
          <button key={x.portail} type="button" role="tab" aria-selected={x.portail === p.portail}
            className={x.portail === p.portail ? "on" : undefined} onClick={() => { setOnglet(x.portail); setMsg(null); setRetour(null); }}>
            Annonce {x.nom}{x.titre || x.texte ? " · retouchée" : ""}
          </button>
        ))}
      </div>

      <div className="ptl-corps">
        <div className="ptl-texte">
          <label className="ptl-l" htmlFor={`ptl-titre-${p.portail}`}>Titre <i>{s.titre.length} / {p.titreMax}</i></label>
          <input id={`ptl-titre-${p.portail}`} className="ptl-titre" value={s.titre} maxLength={p.titreMax}
            onChange={(e) => poser({ titre: e.target.value })} />
          <label className="ptl-l" htmlFor={`ptl-texte-${p.portail}`}>Texte <i>{s.texte.length} / {p.texteMax}</i></label>
          <textarea id={`ptl-texte-${p.portail}`} className="ptl-zone" value={s.texte} rows={22} maxLength={p.texteMax}
            onChange={(e) => poser({ texte: e.target.value })} />
          <div className="ptl-gestes">
            <button type="button" className="savebar-go" disabled={pending || enregistre} onClick={() => enregistrer(s)}>
              {pending ? "Enregistrement…" : "Enregistrer ce texte"}
            </button>
            {retouche && (
              <button type="button" className="fadd" disabled={pending}
                onClick={() => { const auto = { titre: p.auto.titre, texte: p.auto.texte }; poser(auto); if (p.titre || p.texte) enregistrer(auto); }}>
                Revenir au texte automatique
              </button>
            )}
            {msg && <span className="ptl-msg">{msg}</span>}
          </div>
          <p className="ptl-note">
            Le texte automatique suit la fiche : loyers, taxe foncière, prix et agent s&apos;y mettent à jour seuls,
            et une annonce en ligne est renvoyée au portail à chaque enregistrement de la fiche qui la change.
            Un texte retouché reste tel que vous l&apos;avez écrit, tant que le prix et l&apos;état locatif ne bougent pas ;
            s&apos;ils bougent, le texte automatique le remplace.
          </p>
        </div>

        <div className="ptl-cote">
          <div className="ptl-l">Première photo</div>
          {a.photo ? (
            /* eslint-disable-next-line @next/next/no-img-element -- image fabriquée à la demande, hors du redimensionneur */
            <img className="ptl-photo" src={`/api/photo-portail?im=${encodeURIComponent(immeubleId)}&portail=${p.portail}`} alt="Première photo de l'annonce, avec le rendement" />
          ) : (
            <div className="ptl-vide">Aucune photo retenue pour la diffusion.</div>
          )}
          <p className="ptl-note">
            {p.auto.etiquette
              ? `« ${p.auto.etiquette.libelle} ${p.auto.etiquette.valeur} » est écrit sur une copie de la photo ; l'originale n'est pas touchée.`
              : "Pas de rendement à afficher sur ce bien : la photo part telle quelle."}
          </p>

          {p.auto.manques.length > 0 && (
            <div className="dif-bloc ko">
              <b>À régler avant de publier</b>
              <ul>{p.auto.manques.map((m) => <li key={m}>{m}</li>)}</ul>
            </div>
          )}
          {a.blocages.length > 0 && (
            <div className="dif-bloc ko">
              <b>Le bien n&apos;est pas publiable</b>
              <ul>{a.blocages.map((x) => <li key={x.cle}>{x.label}{x.ou ? <i> — {x.ou}</i> : null}</li>)}</ul>
            </div>
          )}
        </div>
      </div>

      <div className="ptl-envoi">
        <div className="ptl-l">Ce qui partira chez {p.nom}</div>
        <div className="ptl-envoi-g">
          <dl className="ptl-res">
            {p.envoi.resume.map((l) => (
              <div key={l.label}><dt>{l.label}</dt><dd>{l.valeur}</dd></div>
            ))}
            <div>
              <dt>Photos</dt>
              <dd>
                {p.envoi.photos} photo{p.envoi.photos > 1 ? "s" : ""}, la première avec son étiquette
                {p.envoi.photosEcartees > 0 && ` — ${p.envoi.photosEcartees} écartée${p.envoi.photosEcartees > 1 ? "s" : ""} (capture Street View, interdite dans une annonce)`}
              </dd>
            </div>
          </dl>

          <div className="ptl-verif">
            <div className={`dif-bloc ${p.envoi.conforme ? "ok" : "ko"}`}>
              <b>{p.envoi.conforme ? `Conforme au format de ${p.nom}` : `Refusé par le format de ${p.nom}`}</b>
              {p.envoi.conforme
                ? "L'annonce a été vérifiée, champ par champ, contre le schéma publié par le portail."
                : <ul>{p.envoi.erreurs.slice(0, 8).map((e) => <li key={e}>{e}</li>)}</ul>}
            </div>
            {p.envoi.manques.length > 0 && (
              <div className="dif-bloc ko">
                <b>Il manque, pour {p.nom}</b>
                <ul>{p.envoi.manques.map((m) => <li key={m}>{m}</li>)}</ul>
              </div>
            )}
            {!a.droit.ok && (
              <div className="dif-bloc att"><b>Pas encore en ligne</b>{a.droit.motif}</div>
            )}
            {p.envoi.remarques.length > 0 && (
              <div className="dif-bloc att">
                <b>À savoir</b>
                <ul>{p.envoi.remarques.map((m) => <li key={m}>{m}</li>)}</ul>
              </div>
            )}
          </div>
        </div>

        {pub?.id && (
          <div className="ptl-suivi">
            <div className="ptl-l">Chez {p.nom}</div>
            <div className="ptl-tuiles">
              <div className="ptl-tuile"><span>Statut</span><b className={`ton-${p.etat.ton}`}>{p.etat.libelle}</b>{pub.statutLe && <i>le {date(pub.statutLe)}</i>}</div>
              {pub.note !== undefined && <div className="ptl-tuile"><span>Note de qualité</span><b>{pub.note} / 100</b>{p.note && <i>{p.note.libelle}</i>}</div>}
              {pub.stats && (
                <>
                  {pub.stats.affichages !== undefined && <div className="ptl-tuile"><span>Affichages en recherche</span><b>{nombre(pub.stats.affichages)}</b></div>}
                  <div className="ptl-tuile"><span>Ouvertures de l&apos;annonce</span><b>{nombre(pub.stats.vues)}</b><i>du {date(pub.stats.depuis)} au {date(pub.stats.jusquA)}</i></div>
                  <div className="ptl-tuile"><span>Contacts</span><b>{nombre(pub.stats.emails + pub.stats.appels + (pub.stats.appelsManques ?? 0))}</b><i>{pub.stats.appels} appel{pub.stats.appels > 1 ? "s" : ""}{pub.stats.appelsManques ? `, ${pub.stats.appelsManques} manqué${pub.stats.appelsManques > 1 ? "s" : ""}` : ""}, {pub.stats.emails} {p.portail === "lbc" ? "message" : "e-mail"}{pub.stats.emails > 1 ? "s" : ""}{p.tauxContact !== undefined ? ` — ${String(p.tauxContact).replace(".", ",")} % des ouvertures` : ""}</i></div>
                  {pub.stats.favoris !== undefined && <div className="ptl-tuile"><span>Mises en favori</span><b>{nombre(pub.stats.favoris)}</b></div>}
                  {pub.stats.telephones !== undefined && <div className="ptl-tuile"><span>Numéro affiché</span><b>{nombre(pub.stats.telephones)}</b><i>fois</i></div>}
                </>
              )}
            </div>
            {pub.message && <p className="ptl-note"><b>Message du portail :</b> {pub.message}</p>}
            {pub.photosEnErreur ? <p className="ptl-note">{pub.photosEnErreur} photo{pub.photosEnErreur > 1 ? "s n'ont" : " n'a"} pas pu être chargée{pub.photosEnErreur > 1 ? "s" : ""} par le portail.</p> : null}
            {pub.urls && pub.urls.length > 0 && (
              <p className="ptl-note">
                En ligne : {pub.urls.map((u, i) => (
                  <span key={u.site}>{i > 0 && " · "}<a href={u.url} target="_blank" rel="noreferrer">{u.site}</a>{u.message ? ` (${u.message})` : ""}</span>
                ))}
              </p>
            )}
            {pub.conseils && pub.conseils.length > 0 && (
              <div className="dif-bloc att">
                <b>Ce que {p.nom} conseille pour monter la note</b>
                <ul>{pub.conseils.map((c) => <li key={c.texte}>{c.texte}{c.gain > 0 ? <i> — jusqu&apos;à {c.gain} point{c.gain > 1 ? "s" : ""}</i> : null}</li>)}</ul>
              </div>
            )}
          </div>
        )}

        <div className="ptl-gestes">
          <button type="button" className="savebar-go" disabled={pending || !pret || !enregistre} onClick={publier}>
            {pending ? "En cours…" : p.enLigne ? "Mettre à jour l'annonce" : p.branche ? `Publier sur ${p.nom}` : `Essayer l'envoi (simulation)`}
          </button>
          {p.enLigne && <button type="button" className="fadd" disabled={pending} onClick={retirer}>Retirer l&apos;annonce</button>}
          {pub?.id && !pub.retireLe && p.branche && <button type="button" className="fadd" disabled={pending} onClick={actualiser}>Relire le statut et les chiffres</button>}
          {!p.coche && <span className="ptl-msg">Cochez {p.nom} pour ce bien avant de publier.</span>}
          {p.coche && !enregistre && <span className="ptl-msg">Enregistrez d&apos;abord le texte.</span>}
        </div>
        {retour && (
          <div className={`dif-bloc ${retour.ok ? "ok" : "att"}`}>
            <b>{retour.ok ? "Fait" : "Rien n'est parti"}</b>
            {retour.message}
            {retour.details && retour.details.length > 0 && <ul>{retour.details.slice(0, 8).map((d) => <li key={d}>{d}</li>)}</ul>}
          </div>
        )}
      </div>
      {question}
    </div>
  );
}

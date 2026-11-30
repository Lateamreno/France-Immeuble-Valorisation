"use client";

// Leboncoin et SeLoger sur la fiche d'un bien : choisir le portail, relire le
// texte de l'annonce et voir la première photo telle qu'elle partira.
//
// MAV, 30/11/26 : « cliquer sur un bouton pour choisir celui sur lequel on veut
// publier », « un texte spécifique pour SeLoger et Leboncoin », « que la
// première photo affiche le rendement ».
import { useCallback, useEffect, useState, useTransition } from "react";
import type { Portail } from "@/lib/bo/portails";
import { apercuPortails, cocherPortail, enregistrerTextePortail, type ApercuPortail, type ApercuPortails } from "@/lib/bo/portails-actions";

type Saisie = { titre: string; texte: string };

export function PanneauPortails({ immeubleId }: { immeubleId: string }) {
  const [a, setA] = useState<ApercuPortails | null>(null);
  const [onglet, setOnglet] = useState<Portail>("lbc");
  const [saisies, setSaisies] = useState<Partial<Record<Portail, Saisie>>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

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
              <span className="dif-pastille hors">{x.branche ? "Non publiée" : "Non branché"}</span>
            </label>
            <div className="n">
              {!x.branche
                ? "Le portail n'est pas encore branché : rien ne part. Le texte et la photo se préparent déjà ici."
                : !x.coche ? `Case décochée : rien ne part sur ${x.nom}.` : a.motif ?? "Prêt à publier."}
            </div>
          </div>
        ))}
      </div>

      <div className="ptl-onglets" role="tablist">
        {a.portails.map((x) => (
          <button key={x.portail} type="button" role="tab" aria-selected={x.portail === p.portail}
            className={x.portail === p.portail ? "on" : undefined} onClick={() => { setOnglet(x.portail); setMsg(null); }}>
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
            Le texte automatique suit la fiche : loyers, taxe foncière, prix et agent s&apos;y mettent à jour seuls.
            Un texte retouché reste tel que vous l&apos;avez écrit.
          </p>
        </div>

        <div className="ptl-cote">
          <div className="ptl-l">Première photo</div>
          {a.photo ? (
            /* eslint-disable-next-line @next/next/no-img-element -- image fabriquée à la demande, hors du redimensionneur */
            <img className="ptl-photo" src={`/api/photo-portail?im=${encodeURIComponent(immeubleId)}`} alt="Première photo de l'annonce, avec le rendement" />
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
    </div>
  );
}

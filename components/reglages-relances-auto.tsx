"use client";

// Réglages › Envois › Relances automatiques (CLAUDE.md §7.7, cadrage MAV du
// 04/12) : l'interrupteur, éteint au départ, MAV seul ; « Voir ce qui
// partirait aujourd'hui » montre les vrais textes avant l'allumage ; les
// derniers passages disent ce qui est parti et qui a été gardé.
import { useEffect, useState, useTransition } from "react";
import { apercuInterets, apercuRelancesAuto, etatRelancesAuto, exemplesMessagesVictoire, reglerRelancesAuto, reglerVictoire, type ApercuAuto, type ApercuInterets } from "@/lib/bo/relances-auto-actions";
import { useQuestion } from "@/components/modale";

type Etat = Awaited<ReturnType<typeof etatRelancesAuto>>;

const jj = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "Europe/Paris" }) : "");
const aujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

export function ReglagesRelancesAuto() {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [depuis, setDepuis] = useState<string>("");
  const [apercu, setApercu] = useState<ApercuAuto | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texte: string } | null>(null);
  const [pending, start] = useTransition();
  const { confirmer, question } = useQuestion();

  const relire = () => etatRelancesAuto().then((e) => {
    setEtat(e);
    /* MAV, 17/12 : tous les dossiers encore en vente, quelle que soit leur date. */
    setDepuis((d) => d || (e.reglage.depuis ? new Date(e.reglage.depuis).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }) : "tous"));
  }).catch(() => undefined);
  useEffect(() => { void relire(); }, []);

  if (!etat) return null;
  const r = etat.reglage;

  const voir = () => start(async () => {
    setMsg(null);
    const x = await apercuRelancesAuto(depuis === "tous" ? "tous" : depuis ? `${depuis}T00:00:00+01:00` : undefined);
    if (x.ok) setApercu(x.apercu); else setMsg({ ok: false, texte: x.message });
  });
  const basculer = async () => {
    const allumer = !r.active;
    if (allumer) {
      const oui = await confirmer(
        `Allumer les relances automatiques ? Chaque jour ouvré à 9 h 30, ${depuis === "tous" ? "tous les dossiers envoyés sur un bien encore en vente" : `les dossiers envoyés depuis le ${depuis.split("-").reverse().join("/")}`} et restés sans réponse seront relancés à J+2, J+4, J+7, puis chaque lundi tant que le bien est en vente — en un seul e-mail par personne le lundi —, par le relais, au nom de l'agent qui a envoyé le dossier. Personne qui a répondu ne reçoit rien.`,
        { titre: "Relances automatiques", oui: "Allumer" },
      );
      if (!oui) return;
    }
    start(async () => {
      const x = await reglerRelancesAuto(allumer, depuis);
      setMsg(x.ok ? { ok: true, texte: allumer ? "Relances automatiques allumées : premier passage au prochain jour ouvré à 9 h 30 (ou aujourd'hui s'il n'est pas 18 h)." : "Relances automatiques éteintes : plus rien ne part d'office." } : { ok: false, texte: x.message });
      await relire();
    });
  };

  return (
    <>
      <h2 className="fsub" id="relances-auto">Relances automatiques des dossiers envoyés</h2>
      <p className="rgl-aide">
        Un dossier envoyé et resté sans réponse est relancé tout seul à J+2, J+4 et J+7, puis chaque lundi tant que le bien est
        en vente (MAV, 17/12). Le lundi, une personne reçoit un seul e-mail qui numérote tous ses dossiers ; sa réponse qui cite
        un numéro ou une ville est rattachée au bon bien. Chaque relance demande si l&apos;on peut archiver. Jamais de relance à
        quelqu&apos;un qui a répondu (e-mail, SMS, carte RCS) : c&apos;est revérifié juste avant chaque envoi. Classer reste à la main.
      </p>
      <ul className="rgl-env">
        <li className={`rgl-env-l ${r.active ? "ok" : "info"}`}>
          <span className="rgl-env-p" aria-hidden>{r.active ? "✓" : "·"}</span>
          <span>
            <b>{r.active ? "Allumées" : "Éteintes"}</b>
            {r.active
              ? <> — {r.depuis ? `dossiers envoyés depuis le ${jj(r.depuis)}` : "tous les dossiers des biens en vente"}{r.par ? `, allumées par ${r.par} le ${jj(r.le)}` : ""}.</>
              : <> — rien ne part d&apos;office{r.le ? ` (éteintes le ${jj(r.le)}${r.par ? ` par ${r.par}` : ""})` : ""}.</>}
          </span>
        </li>
      </ul>

      {etat.mav && (
        <div className="ptl-gestes">
          <label className="rgl-aide" style={{ display: "inline-flex", gap: 6, alignItems: "center", margin: 0 }}>
            <input type="checkbox" checked={depuis === "tous"} disabled={pending || r.active}
              onChange={(e) => { setDepuis(e.target.checked ? "tous" : aujourdhui()); setApercu(null); }} />
            Tous les dossiers des biens en vente
          </label>
          {depuis !== "tous" && (
          <label className="rgl-aide" style={{ display: "inline-flex", gap: 6, alignItems: "center", margin: 0 }}>
            Dossiers envoyés depuis le
            <input type="date" style={{ padding: "4px 6px", border: "1px solid var(--line, #d0d5dd)", borderRadius: 4 }} value={depuis} max={aujourdhui()} disabled={pending || r.active}
              onChange={(e) => { setDepuis(e.target.value); setApercu(null); }} />
          </label>
          )}
          <button type="button" className="fadd" disabled={pending} onClick={voir}>
            {pending ? "Calcul…" : "Voir ce qui partirait aujourd'hui"}
          </button>
          <button type="button" className="savebar-go" disabled={pending} onClick={basculer}>
            {r.active ? "Éteindre" : "Allumer"}
          </button>
        </div>
      )}
      {msg && <div className={`dif-bloc ${msg.ok ? "ok" : "att"}`}>{msg.texte}</div>}

      {apercu && (
        <div className="dif-bloc">
          <b>Si le passage avait lieu maintenant ({apercu.jour.split("-").reverse().join("/")})</b>
          <ul>
            <li>
              {apercu.salves.reduce((n, s) => n + s.mails, 0)} e-mail(s) :{" "}
              {Object.keys(apercu.parEtape).map(Number).sort((a, b) => a - b).filter((k) => apercu.parEtape[k]).map((k) => `${apercu.parEtape[k]} en ${k}${k === 1 ? "re" : "e"} relance`).join(", ") || "aucune relance due"}
              {apercu.salves.length > 0 && <> — {apercu.salves.map((s) => `${s.agentNom ?? "?"} : ${s.mails}`).join(", ")}</>}
            </li>
            {apercu.reportees > 0 && <li>{apercu.reportees} 4<sup>e</sup> relance(s) reportée(s) au jour ouvré suivant (la même personne reçoit déjà une relance aujourd&apos;hui).</li>}
            <li>{apercu.gardes.length} gardé(s), sans envoi : ils attendront dans la fenêtre « Relancer ».</li>
          </ul>
          {apercu.gardes.length > 0 && (
            <details>
              <summary>Qui est gardé, et pourquoi</summary>
              <ul>{apercu.gardes.slice(0, 60).map((g, i) => <li key={i}>{g.nom} — {g.libelle} : {g.motif}</li>)}</ul>
            </details>
          )}
          {apercu.exemples.map((x, i) => (
            <div key={i} style={{ marginTop: 12 }}>
              <div className="ptl-l">
                {x.genre === "classer" ? "4e relance : « puis-je classer ? »" : `Relance ordinaire (${x.etapes.map((k) => `${k}${k === 1 ? "re" : "e"}`).join(", ")})`}
                {" "}— exemple réel, à {x.a}
              </div>
              <div style={{ margin: "4px 0", fontSize: 13 }}><b>Objet :</b> {x.objet}</div>
              <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 13, background: "var(--chip)", padding: 10, borderRadius: 6, margin: 0 }}>{x.corps}</pre>
            </div>
          ))}
          {!apercu.exemples.length && <p className="rgl-aide">Aucune relance ne serait due aujourd&apos;hui avec cette date de départ.</p>}
          <p className="rgl-aide">Le dernier dossier en PDF est joint quand l&apos;e-mail ne porte qu&apos;un dossier ; l&apos;e-mail du lundi qui en réunit plusieurs n&apos;a que les liens transfer.it.</p>
        </div>
      )}

      {etat.mav && <RelanceInterets active={r.active} />}

      {etat.passages.length > 0 && (
        <details>
          <summary className="rgl-aide">Derniers passages</summary>
          <ul className="rgl-aide">
            {etat.passages.map((p) => (
              <li key={p.jour}>
                {p.jour.split("-").reverse().join("/")} : {p.bilan.erreur
                  ? `erreur — ${p.bilan.erreur}`
                  : `${p.bilan.mails ?? 0} e-mail(s) en file, ${p.bilan.gardes ?? 0} gardé(s)${p.bilan.reportees ? `, ${p.bilan.reportees} reportée(s)` : ""}`}
              </li>
            ))}
          </ul>
        </details>
      )}
      {etat.mav && <BlocVictoire actif={r.victoire === true} par={r.victoirePar} le={r.victoireLe} relire={relire} />}
      {question}
    </>
  );
}

/**
 * Victoire Vauclair (MAV, 04/12) : les vendeurs des fiches qu'un agent lui
 * confie par « Transférer à un collègue ». Son interrupteur, ses trois
 * messages sur une vraie fiche, l'état de sa boîte.
 */
function BlocVictoire({ actif, par, le, relire }: { actif: boolean; par?: string; le?: string; relire: () => Promise<void> }) {
  const [ex, setEx] = useState<{ n: number; objet: string; corps: string }[] | null>(null);
  const [boite, setBoite] = useState<string | undefined>(undefined);
  const [lu, setLu] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texte: string } | null>(null);
  const [pending, start] = useTransition();
  const { confirmer, question } = useQuestion();

  const voir = () => start(async () => {
    const x = await exemplesMessagesVictoire();
    if (!x.ok) { setMsg({ ok: false, texte: x.message }); return; }
    setEx(x.exemples); setBoite(x.boite); setLu(true);
  });
  const basculer = async () => {
    if (!actif) {
      const oui = await confirmer(
        "Allumer Victoire ? Les fiches que les agents lui confient (Transférer à un collègue › Victoire Vauclair) recevront ses trois relances au propriétaire, J+2, J+7 et J+15, depuis sa boîte ; la fiche revient à l'agent dès que quelqu'un répond.",
        { titre: "Victoire Vauclair", oui: "Allumer" },
      );
      if (!oui) return;
    }
    start(async () => {
      const x = await reglerVictoire(!actif);
      setMsg(x.ok ? { ok: true, texte: !actif ? "Victoire est allumée." : "Victoire est éteinte : plus rien ne part, les fiches confiées attendent." } : { ok: false, texte: x.message });
      await relire();
    });
  };

  return (
    <>
      <h3 className="fsub" id="victoire" style={{ marginTop: 18 }}>Victoire Vauclair — les vendeurs</h3>
      <p className="rgl-aide">
        Un agent confie une fiche à l&apos;estimation par « Transférer à un collègue › Victoire Vauclair ». La fiche reste la
        sienne ; Victoire, « assistante de » cet agent, relance le propriétaire par e-mail à J+2, J+7 et J+15 depuis sa boîte, et
        rend la fiche avec une alerte (son message recopié) dès qu&apos;un vendeur, un acquéreur ou quiconque répond sur le
        dossier, ou que le dossier avance. Trois relances sans réponse : elle s&apos;arrête, rien n&apos;est classé.
      </p>
      <ul className="rgl-env">
        <li className={`rgl-env-l ${actif ? "ok" : "info"}`}>
          <span className="rgl-env-p" aria-hidden>{actif ? "✓" : "·"}</span>
          <span><b>{actif ? "Allumée" : "Éteinte"}</b>{le ? ` — le ${jj(le)}${par ? ` par ${par}` : ""}` : " — rien ne part."}</span>
        </li>
        {lu && (
          <li className={`rgl-env-l ${boite ? "ok" : "ko"}`}>
            <span className="rgl-env-p" aria-hidden>{boite ? "✓" : "!"}</span>
            <span><b>Sa boîte</b> — {boite ?? "pas encore branchée : Mails › Réglages, ligne « Victoire Vauclair ». Sans elle, rien ne part."}</span>
          </li>
        )}
      </ul>
      <div className="ptl-gestes">
        <button type="button" className="fadd" disabled={pending} onClick={voir}>{pending ? "Calcul…" : "Lire ses trois messages"}</button>
        <button type="button" className="savebar-go" disabled={pending} onClick={basculer}>{actif ? "Éteindre Victoire" : "Allumer Victoire"}</button>
      </div>
      {msg && <div className={`dif-bloc ${msg.ok ? "ok" : "att"}`}>{msg.texte}</div>}
      {ex && ex.map((x) => (
        <div key={x.n} style={{ marginTop: 12 }}>
          <div className="ptl-l">{x.n === 1 ? "J+2" : x.n === 2 ? "J+7" : "J+15"} — {x.n}{x.n === 1 ? "re" : "e"} relance, sur une vraie fiche à l&apos;estimation</div>
          <div style={{ margin: "4px 0", fontSize: 13 }}><b>Objet :</b> {x.objet}</div>
          <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 13, background: "var(--chip)", padding: 10, borderRadius: 6, margin: 0 }}>{x.corps}</pre>
        </div>
      ))}
      {question}
    </>
  );
}

/**
 * La relance des intéressés (MAV, 22/12) : sous le même interrupteur, de la
 * boîte de l'agent du dossier ; le jour même d'un « Intéressé », le lendemain
 * d'un téléchargement, puis J+2, J+2, J+7, puis chaque lundi, tant qu'il n'a
 * pas fait d'offre.
 */
function RelanceInterets({ active }: { active: boolean }) {
  const [pending, start] = useTransition();
  const [a, setA] = useState<ApercuInterets | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const voir = () => start(async () => {
    setErr(null);
    const x = await apercuInterets();
    if (x.ok) setA(x.apercu); else setErr(x.message);
  });
  return (
    <div className="dif-bloc" style={{ marginTop: 14 }}>
      <b>Relance des intéressés</b>
      <p className="rgl-aide" style={{ margin: "4px 0 8px" }}>
        Ceux qui ont touché « Intéressé » ou « Télécharger le dossier », répondu « 1 » par SMS, ou dont la réponse par e-mail a été marquée
        « Intéressé » dans la cloche : relancés de la boîte de l&apos;agent du dossier, le jour même d&apos;un « Intéressé » (l&apos;e-mail d&apos;office),
        le lendemain d&apos;un téléchargement, puis J+2, J+2, J+7, puis chaque lundi, tant qu&apos;ils n&apos;ont pas fait d&apos;offre, refusé ou
        visité. Une réponse de leur part sur le dossier arrête tout : c&apos;est à l&apos;agent de jouer. {active ? "Allumée avec les relances automatiques." : "Éteinte : elle suit l'interrupteur des relances automatiques."}
      </p>
      <button type="button" className="fadd" disabled={pending} onClick={voir}>{pending ? "Calcul…" : "Voir les intéressés qui seraient relancés aujourd'hui"}</button>
      {err && <p className="rgl-aide" style={{ color: "#b02a2a" }}>{err}</p>}
      {a && (
        <>
          <ul>
            <li>{a.envois} e-mail(s) pour {a.dues} dossier(s){a.parAgent.length > 0 && <> — {a.parAgent.map((x) => `${x.agentNom} : ${x.mails}`).join(", ")}</>}</li>
            {a.gardes.length > 0 && <li>Gardés : {a.gardes.map((g) => `${g.n} ${g.motif}`).join(" · ")}</li>}
          </ul>
          {a.exemples.map((x, i) => (
            <div key={i} style={{ marginTop: 10 }}>
              <div className="ptl-l">{x.dossiers > 1 ? `Plusieurs dossiers (${x.dossiers})` : "Un dossier"} — exemple réel, à {x.a}</div>
              <div style={{ margin: "4px 0", fontSize: 13 }}><b>Objet :</b> {x.objet}</div>
              <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 13, background: "var(--chip)", padding: 10, borderRadius: 6, margin: 0 }}>{x.corps}</pre>
            </div>
          ))}
          {a.passages.length > 0 && (
            <details style={{ marginTop: 8 }}>
              <summary className="rgl-aide">Derniers passages</summary>
              <ul>{a.passages.map((p) => <li key={p.jour}>{p.jour.split("-").reverse().join("/")} : {p.erreur ? `erreur — ${p.erreur}` : `${p.envoyes ?? 0} envoyé(s), ${p.echecs ?? 0} échec(s), ${p.gardes ?? 0} gardé(s)`}</li>)}</ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}

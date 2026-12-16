"use client";

/**
 * Le quartier d'un local commercial (lot 2, MAV, 14/12) : un clic relève ce
 * qu'il y a autour dans OpenStreetMap, depuis le navigateur de l'agent comme
 * les vignettes de l'Emplacement, et le garde sur la fiche avec le reste de
 * l'écran (bouton Enregistrer). Le dossier en tire la carte des points
 * d'intérêt, « Le local dans sa rue » et, si on la coche, la page « Le
 * secteur ».
 */
import { useState, useTransition } from "react";
import type { BienData } from "@/lib/bubble/server";
import type { EmplacementCommerce } from "@/lib/bo/lot-copro";
import { interrogerOverpass } from "@/lib/overpass";
import { etablissementsAutour } from "@/lib/bo/actions";
import { Champ } from "@/components/champ";
import {
  entreesEnClair, lireQuartier, requeteQuartier, stationProche, LIBELLE_SORTE, RAYON_SECTEUR, SORTES_COMMERCE, SORTES_ECOLE, SORTES_QUARTIER, SORTES_SECTEUR,
  type SortePoint,
} from "@/lib/bo/quartier";
import { STATIONS_IDF, STATIONS_PERIODE } from "@/lib/bo/stations-idf";
import { reperesChoisissables } from "@/lib/bo/carte-emplacement";
import { cleRepere } from "@/lib/bo/quartier";
import { PICTO_POINT } from "@/components/pictos-carte";

const jourFr = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");
const nb = (s: string) => {
  const v = Number(s.replace(/\s/g, "").replace(",", "."));
  return s.trim() && Number.isFinite(v) ? v : undefined;
};

export function BlocQuartier({ b, e, maj, local = true }: {
  b: BienData;
  /** Un immeuble n'a ni « Le local dans sa rue » ni page « Le secteur » (MAV, 16/12). */
  local?: boolean;
  e: EmplacementCommerce;
  maj: <K extends keyof EmplacementCommerce>(k: K, v: EmplacementCommerce[K]) => void;
}) {
  const geo = (b.adr?.geo ?? {}) as { lat?: number; lng?: number };
  const lat = typeof geo.lat === "number" ? geo.lat : undefined;
  const lon = typeof geo.lng === "number" ? geo.lng : undefined;
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [sirene, startSirene] = useTransition();
  const naf = String((b.im.locataire_local as { naf?: string } | undefined)?.naf ?? "");
  const q = e.quartier;
  const station = lat !== undefined && lon !== undefined ? stationProche(lat, lon, STATIONS_IDF) : undefined;

  const relever = async () => {
    if (lat === undefined || lon === undefined) return;
    setEnCours(true);
    setErreur(null);
    const rep = await interrogerOverpass(requeteQuartier(lat, lon));
    setEnCours(false);
    if (!rep) { setErreur("OpenStreetMap ne répond pas. Réessayez dans un instant : le relevé précédent est gardé."); return; }
    const jour = new Date().toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" });
    /* Les repères retirés de la carte le restent d'un relevé à l'autre. */
    maj("quartier", { ...lireQuartier(rep.elements, lat, lon, jour), ...(q?.masques?.length ? { masques: q.masques } : {}) });
  };

  const compte = (sortes: readonly SortePoint[], rayon = Infinity) =>
    sortes.map((s) => [s, (q?.points ?? []).filter((p) => p.t === s && p.d <= rayon).length] as const).filter(([, n]) => n > 0);

  return (
    <div className="lc-bloc">
      <Titre>Le quartier</Titre>
      <p className="mhint">
        Un clic relève dans OpenStreetMap les transports, parkings, commerces, services{local ? "" : " et écoles"} autour {local ? "du local" : "de l'immeuble"}. Le dossier en tire
        la carte de la page Emplacement{local ? " et « Le local dans sa rue »" : ""}. Le relevé se garde avec le bouton Enregistrer ; refaites-le quand le quartier change.
      </p>
      <div className="qc-act">
        <button type="button" className="fadd" disabled={enCours || lat === undefined} onClick={relever}>
          {enCours ? "Relevé en cours…" : q ? "Refaire le relevé" : "Relever le quartier"}
        </button>
        {lat === undefined && <span className="qc-ko">Adresse non géolocalisée : renseignez-la dans Emplacement › Adresse.</span>}
        {q && <span className="mhint">Relevé du {jourFr(q.le)}</span>}
        {erreur && <span className="qc-ko">{erreur}</span>}
      </div>
      {(q || station) && (
        <div className="qc-chiffres">
          {q && local && <div><b>{q.commerces150}</b><span>commerces à moins de 150 m</span></div>}
          {q && local && (
            <div title={q.enseignes150.join(", ")}>
              <b>{q.enseignes150.length}</b>
              <span>enseigne{q.enseignes150.length > 1 ? "s" : ""} nationale{q.enseignes150.length > 1 ? "s" : ""} à 150 m{q.enseignes150.length ? ` : ${q.enseignes150.slice(0, 4).join(", ")}${q.enseignes150.length > 4 ? "…" : ""}` : ""}</span>
            </div>
          )}
          {station && (
            <div>
              <b>{entreesEnClair(station.entrees)}</b>
              <span>d&apos;entrées en un an à {station.nom} ({station.distance} m), {station.rang}<sup>e</sup> station sur {station.sur} — Île-de-France Mobilités, {STATIONS_PERIODE}</span>
            </div>
          )}
        </div>
      )}
      {q && (
        <p className="qc-liste">
          Relevé : {compte([...SORTES_QUARTIER, ...SORTES_COMMERCE, ...(local ? [] : SORTES_ECOLE)]).map(([s, n]) => `${LIBELLE_SORTE[s].toLowerCase()} ${n}`).join(", ") || "rien"}.
          {" "}Restauration à 300 m : {compte(SORTES_SECTEUR, RAYON_SECTEUR).map(([s, n]) => `${LIBELLE_SORTE[s].toLowerCase()} ${n}`).join(", ") || "aucune"}.
        </p>
      )}

      {q && (() => {
        /* MAV, 16/12 : « pouvoir choisir les points d'intérêt » de la carte. */
        const reperes = reperesChoisissables(q, local).slice().sort((a, b) => a.d - b.d);
        if (!reperes.length) return null;
        const masques = new Set(q.masques ?? []);
        const basculer = (cle: string, garder: boolean) => {
          const m = new Set(masques);
          if (garder) m.delete(cle); else m.add(cle);
          maj("quartier", { ...q, masques: m.size ? [...m] : undefined });
        };
        return (
          <>
            <p className="mhint">Repères dessinés en gros sur la carte du dossier — décochez ceux qui n&apos;ont rien à y faire :</p>
            <div className="qc-reperes">
              {reperes.map((p) => {
                const cle = cleRepere(p);
                const garde = !masques.has(cle);
                return (
                  <label key={cle} className={garde ? undefined : "off"} title={`${p.d} m`}>
                    <input type="checkbox" checked={garde} onChange={(ev) => basculer(cle, ev.target.checked)} />
                    <span className="qc-pic">{PICTO_POINT[p.t]}</span>
                    {p.nom || LIBELLE_SORTE[p.t]}
                  </label>
                );
              })}
            </div>
          </>
        );
      })()}

      {local && <>
      <label className="qc-opt">
        <input type="checkbox" checked={e.secteur_page === true} onChange={(ev) => maj("secteur_page", ev.target.checked || undefined)} />
        Ajouter la page « Le secteur » au dossier
        <span className="mhint"> — carte des restaurants, cafés, bars et restauration rapide à 300 m, chiffres du secteur. Une option, jamais d&apos;office.</span>
      </label>
      {e.secteur_page && (
        <div className="lc-grille">
          <Champ libelle="Établissements de la même activité (Sirene)">
            <span className="lc-nb">
              <span className="qc-sir">
                {e.sirene ? `${e.sirene.n} à moins de ${e.sirene.rayon} m (NAF ${e.sirene.naf}), dont ${e.sirene.ouverts12} ouvert${e.sirene.ouverts12 > 1 ? "s" : ""} depuis un an — le ${jourFr(e.sirene.le)}` : "Pas encore compté"}
              </span>
              <button type="button" className="fadd" disabled={sirene || !naf || lat === undefined}
                title={naf ? undefined : "Il faut d'abord le code NAF du locataire (Bail et locataire)"}
                onClick={() => startSirene(async () => {
                  setErreur(null);
                  const r = await etablissementsAutour(lat!, lon!, naf, 300);
                  if (!r.ok) { setErreur(r.erreur); return; }
                  maj("sirene", { naf: naf.toUpperCase(), rayon: 300, n: r.n, ouverts12: r.ouverts12, le: new Date().toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" }) });
                })}>
                {sirene ? "Comptage…" : "Compter dans Sirene"}
              </button>
            </span>
          </Champ>
          <span />
          <Champ libelle="Chiffre d'affaires moyen du secteur" aide="Par établissement et par an. Sert au taux d'effort quand le CA du locataire n'est pas connu ; le dossier le dit.">
            <span className="lc-nb">
              <input className="min n" inputMode="numeric" value={e.ca_secteur !== undefined ? e.ca_secteur.toLocaleString("fr-FR") : ""}
                onChange={(ev) => maj("ca_secteur", nb(ev.target.value.replace(/\D/g, "")))} />
              <i>€ / an</i>
            </span>
          </Champ>
          <Champ libelle="Source de ce chiffre" aide="Ex. INSEE, Esane 2023, restauration traditionnelle">
            <input className="min" value={e.ca_secteur_source ?? ""} onChange={(ev) => maj("ca_secteur_source", ev.target.value || undefined)} />
          </Champ>
        </div>
      )}
      </>}
    </div>
  );
}

function Titre({ children }: { children: React.ReactNode }) {
  return <h3 className="lc-t"><span>{children}</span></h3>;
}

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
import { carteEmplacement, carteSansReleve, encartFrance, fondEmplacement, reperesChoisissables, type PointAjoute } from "@/lib/bo/carte-emplacement";
import { cleRepere, placer, type ReleveQuartier } from "@/lib/bo/quartier";
import { CarteEmplacementVue } from "@/components/carte-emplacement-vue";
import { PICTO_POINT } from "@/components/pictos-carte";

const jourFr = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");
const nb = (s: string) => {
  const v = Number(s.replace(/\s/g, "").replace(",", "."));
  return s.trim() && Number.isFinite(v) ? v : undefined;
};

/** Relever le quartier dans OpenStreetMap (le navigateur d'abord, le serveur
 *  du BO en secours). Les repères retirés de la carte restent retirés. */
export async function releverQuartier(lat: number, lon: number, ancien?: ReleveQuartier): Promise<{ releve: ReleveQuartier } | { erreur: string }> {
  const rep = await interrogerOverpass(requeteQuartier(lat, lon));
  if (!rep) return { erreur: "OpenStreetMap ne répond pas, ni au navigateur ni au serveur du BO. Réessayez dans quelques minutes : le relevé précédent est gardé." };
  const jour = new Date().toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" });
  return { releve: { ...lireQuartier(rep.elements, lat, lon, jour), ...(ancien?.masques?.length ? { masques: ancien.masques } : {}) } };
}

/**
 * Ce que le relevé donne au dossier d'un local en plus de la carte (MAV,
 * 17/12 : le relevé lui-même et la carte sont montés près des points
 * d'intérêt, dans « La carte du dossier ») : les comptes à 150 m, la station
 * la plus proche, la page « Le secteur ».
 */
export function BlocQuartier({ b, e, maj }: {
  b: BienData;
  e: EmplacementCommerce;
  maj: <K extends keyof EmplacementCommerce>(k: K, v: EmplacementCommerce[K]) => void;
}) {
  const local = true;
  const geo = (b.adr?.geo ?? {}) as { lat?: number; lng?: number };
  const lat = typeof geo.lat === "number" ? geo.lat : undefined;
  const lon = typeof geo.lng === "number" ? geo.lng : undefined;
  const [erreur, setErreur] = useState<string | null>(null);
  const [sirene, startSirene] = useTransition();
  const naf = String((b.im.locataire_local as { naf?: string } | undefined)?.naf ?? "");
  const q = e.quartier;
  const station = lat !== undefined && lon !== undefined ? stationProche(lat, lon, STATIONS_IDF) : undefined;

  const compte = (sortes: readonly SortePoint[], rayon = Infinity) =>
    sortes.map((s) => [s, (q?.points ?? []).filter((p) => p.t === s && p.d <= rayon).length] as const).filter(([, n]) => n > 0);

  return (
    <div className="lc-bloc">
      <Titre>Le local dans sa rue</Titre>
      {!q && <p className="mhint">Relevez le quartier dans « La carte du dossier », plus haut : les commerces et enseignes à 150 m en viennent.</p>}
      {erreur && <span className="qc-ko">{erreur}</span>}
      {(q || station) && (
        <div className="qc-chiffres">
          {q && <div><b>{q.commerces150}</b><span>commerces à moins de 150 m</span></div>}
          {q && (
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
          Restauration à 300 m : {compte(SORTES_SECTEUR, RAYON_SECTEUR).map(([s, n]) => `${LIBELLE_SORTE[s].toLowerCase()} ${n}`).join(", ") || "aucune"}.
        </p>
      )}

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

/**
 * « La carte du dossier » (MAV, 17/12 : « voir directement dans le BO la map
 * que c'est censé afficher » ; « l'option doit être au niveau des points
 * d'intérêt ») : le relevé du quartier, l'aperçu de la carte telle que la
 * page Emplacement l'imprimera, et les repères qu'on retire de la carte.
 */
export function CarteDuDossier({ q, local, lat, lon, ajoutes, enCours, erreur, onRelever, onMasques }: {
  q?: ReleveQuartier; local: boolean; lat: number; lon: number; ajoutes: PointAjoute[];
  enCours: boolean; erreur: string | null;
  onRelever: () => void; onMasques: (m: string[] | undefined) => void;
}) {
  const carte = q ? carteEmplacement(q, { local, ajoutes }) : carteSansReleve(lat, lon, ajoutes);
  const france = local ? undefined : (() => {
    const e = encartFrance(lat, lon);
    const pos = placer(e.cadre, lat, lon) ?? { x: 50, y: 50 };
    return { fond: e.fond, x: pos.x, y: pos.y };
  })();
  const reperes = q ? reperesChoisissables(q, local).slice().sort((a, b) => a.d - b.d) : [];
  const masques = new Set(q?.masques ?? []);
  const basculer = (cle: string, garder: boolean) => {
    const m = new Set(masques);
    if (garder) m.delete(cle); else m.add(cle);
    onMasques(m.size ? [...m] : undefined);
  };
  return (
    <div className="cdd">
      <div className="cdd-tete">
        <h3>La carte du dossier</h3>
        <button type="button" className="emp-lien auto" disabled={enCours} onClick={onRelever}>
          {enCours ? "Relevé en cours…" : q ? "Refaire le relevé du quartier" : "Relever le quartier"}
        </button>
        {q && !enCours && <span className="mhint">Relevé du {jourFr(q.le)} dans OpenStreetMap</span>}
      </div>
      {erreur && <p className="qc-ko">{erreur}</p>}
      {q && (
        <p className="qc-liste">
          Trouvé : {[...SORTES_QUARTIER, ...SORTES_COMMERCE, ...(local ? [] : SORTES_ECOLE)]
            .map((t) => [t, q.points.filter((p) => p.t === t).length] as const).filter(([, n]) => n > 0)
            .map(([t, n]) => `${LIBELLE_SORTE[t].toLowerCase()} ${n}`).join(", ") || "rien"}.
        </p>
      )}
      {!q && !enCours && !erreur && (
        <p className="cdd-alerte">Le quartier n&apos;a pas été relevé : la carte du dossier ne montrera que le bien. « Relever le quartier » ou « Remplir automatiquement » le font.</p>
      )}
      <div className="cdd-g">
        <div className="cdd-carte">
          <CarteEmplacementVue fond={fondEmplacement(carte.cadre)} carte={carte} local={local} france={france} />
        </div>
        {reperes.length > 0 && (
          <div className="cdd-rep">
            <p className="mhint">Dessinés en gros sur la carte — décochez ceux qui n&apos;ont rien à y faire :</p>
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
            <p className="mhint">Les points ajoutés à la main cochés « Sur la carte » s&apos;y posent aussi, avec leur picto.</p>
          </div>
        )}
      </div>
    </div>
  );
}

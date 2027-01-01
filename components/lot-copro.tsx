"use client";

/**
 * Les pages d'un bien vendu par lot (étape 1 du cadrage du 20/11/26,
 * CLAUDE.md §7.11) : la puce « nature du bien » du rail, puis « Bail et
 * locataire », « Copropriété » et « Emplacement commercial ».
 *
 * Ce que l'état locatif porte déjà (loyer, type de bail, date d'entrée, dépôt,
 * indice, nom du locataire) n'est pas ressaisi ici : la page le relit et
 * renvoie à l'état locatif pour le corriger. Elle n'ajoute que ce qui manque à
 * un investisseur — les clauses du bail, la société qui exploite, les repères.
 */

import { piecesEtChambres, aCompleter, ETATS, CUISINES, CHAUFFAGES, ENERGIES, JARDINS, MITOYENNETES, COMBLES, DISPOSITIONS, DIFFUSIONS } from "@/lib/bo/caracteristiques";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BienData } from "@/lib/bubble/server";
import { chercherLocataire, coproprietesAutour, societeDuSiren, updateLotCopro } from "@/lib/bo/actions";
import type { LocataireTrouve } from "@/lib/bo/recherche-locataire";
import type { CoproRegistre } from "@/lib/bo/registre-copro";
import {
  QUALITES_EMPLACEMENT, QUI_PAIE, aUnCommerce, bailLocalDe, chargesAnnuelles, coproDe, emplacementCommerceDe,
  enCopropriete, immeubleEnCopro, estBailCommercial, etatLocatifDuLot, locataireLocalDe, reperesBail, tonTauxEffort,
  type BailLocal, type Copro, type EmplacementCommerce, type LocataireLocal, type LotCopro, type TravauxVotes,
} from "@/lib/bo/lot-copro";
import { cleLotsCopro, lotsCoproDuBien, tantiemesDuBien } from "@/lib/bo/lots-copro";
import { INDICES_BAIL } from "@/lib/referentiels";
import { ATOUTS } from "@/lib/bo/atouts-local";
import { BlocQuartier } from "@/components/quartier-commerce";
import { useBaseSaisie } from "@/lib/base-saisie";
import { auQuotidien, DONNE_SUR, infosLogementDe, ORIENTATIONS, type InfosLogement } from "@/lib/bo/dossier-logement";
import { releveDe } from "@/lib/bo/quartier";
import { BarreEnregistrer } from "@/components/barre-enregistrer";
import { Modale } from "@/components/modale";
import { Champ } from "@/components/champ";

/* ------------------------------------------------------------- outils --- */

const N = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const S = (v: unknown) => (typeof v === "string" ? v : "");
const nb = (v: string) => {
  const x = Number(v.replace(/\s/g, "").replace(",", "."));
  return v.trim() && Number.isFinite(x) ? x : undefined;
};
const eur = (n?: number) => (n === undefined ? "" : `${Math.round(n).toLocaleString("fr-FR")} €`);
const jjmmaaaa = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const pct = (n?: number, d = 1) => (n === undefined ? "" : `${n.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: 2 })} %`);

/** Retire les cases vides : une ligne effacée ne doit pas rester à « » en base. */
function nettoyer<T extends Record<string, unknown>>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null || v === "" || (typeof v === "number" && !Number.isFinite(v))) continue;
    out[k] = v;
  }
  return out as T;
}

const depuisEtatLocatif = (b: BienData) => etatLocatifDuLot(b);

function Titre({ children, droite }: { children: React.ReactNode; droite?: React.ReactNode }) {
  return <h3 className="lc-t"><span>{children}</span>{droite}</h3>;
}

function Texte({ libelle, valeur, onChange, aide, lignes, obligatoire }: {
  libelle: string; valeur?: string; onChange: (v: string) => void; aide?: string; lignes?: number; obligatoire?: boolean;
}) {
  return (
    <Champ libelle={libelle} aide={aide} obligatoire={obligatoire}>
      {lignes
        ? <textarea className="min" rows={lignes} value={valeur ?? ""} onChange={(e) => onChange(e.target.value)} />
        : <input className="min" value={valeur ?? ""} onChange={(e) => onChange(e.target.value)} />}
    </Champ>
  );
}

/** Une case de montant. La saisie reste du texte tant qu'on tape (#625) ; un
 *  retour arrière de la page (Annuler) la remet d'accord avec la valeur. */
function SaisieNombre({ valeur, onChange, className = "min", ...reste }: {
  valeur?: number; onChange: (v: number | undefined) => void; className?: string;
  placeholder?: string; "aria-label"?: string;
}) {
  const [brut, setBrut] = useState(valeur === undefined ? "" : String(valeur));
  const [dernier, setDernier] = useState(valeur);
  if (valeur !== dernier) {
    setDernier(valeur);
    if (nb(brut) !== valeur) setBrut(valeur === undefined ? "" : String(valeur));
  }
  return (
    <input className={className} inputMode="decimal" value={brut} {...reste}
      onChange={(e) => { setBrut(e.target.value); onChange(nb(e.target.value)); }} />
  );
}

function Nombre({ libelle, valeur, onChange, aide, suffixe, obligatoire }: {
  libelle: string; valeur?: number; onChange: (v: number | undefined) => void; aide?: string; suffixe?: string; obligatoire?: boolean;
}) {
  return (
    <Champ libelle={libelle} aide={aide} obligatoire={obligatoire}>
      <span className="lc-nb">
        <SaisieNombre valeur={valeur} onChange={onChange} />
        {suffixe && <i>{suffixe}</i>}
      </span>
    </Champ>
  );
}

/** Le jour de la révision annuelle, saisi « jj/mm », gardé « mm-jj ». */
function JourDuMois({ valeur, onChange }: { valeur?: string; onChange: (v: string | undefined) => void }) {
  const enClair = (v?: string) => (v && /^\d{2}-\d{2}$/.test(v) ? `${v.slice(3)}/${v.slice(0, 2)}` : "");
  const lire = (t: string) => {
    const m = t.trim().match(/^(\d{1,2})\D(\d{1,2})$/);
    if (!m) return undefined;
    const [j, mo] = [Number(m[1]), Number(m[2])];
    return j >= 1 && j <= 31 && mo >= 1 && mo <= 12 ? `${String(mo).padStart(2, "0")}-${String(j).padStart(2, "0")}` : undefined;
  };
  const [brut, setBrut] = useState(enClair(valeur));
  const [dernier, setDernier] = useState(valeur);
  if (valeur !== dernier) {
    setDernier(valeur);
    if (lire(brut) !== valeur) setBrut(enClair(valeur));
  }
  return <input className="min" placeholder="jj/mm" value={brut} onChange={(e) => { setBrut(e.target.value); onChange(lire(e.target.value)); }} />;
}

function Jour({ libelle, valeur, onChange, aide }: { libelle: string; valeur?: string; onChange: (v: string) => void; aide?: string }) {
  return (
    <Champ libelle={libelle} aide={aide}>
      <input className="min" type="date" value={valeur ?? ""} onChange={(e) => onChange(e.target.value)} />
    </Champ>
  );
}

function Choix({ libelle, valeur, options, onChange, obligatoire }: { libelle: string; valeur?: string; options: readonly string[]; onChange: (v: string) => void; obligatoire?: boolean }) {
  return (
    <Champ libelle={libelle} obligatoire={obligatoire}>
      <select className="min" value={valeur ?? ""} onChange={(e) => onChange(e.target.value)}>
        <option value="" />
        {options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </Champ>
  );
}

/* ------------------------------------- la copropriété, dans le rail --- */

/**
 * La puce du rail : immeuble entier, ou bien en copropriété. Un clic la
 * corrige. Ce que le bien contient ne se demande pas ici : il se lit dans
 * l'état locatif (MAV, 20/11).
 */
export function PuceCopro({ b }: { b: BienData }) {
  const router = useRouter();
  const id = String(b.im._id);
  const [ouverte, setOuverte] = useState(false);
  const [copro, setCopro] = useState(enCopropriete(b.im));
  /* Cadrage du 11/12 : un immeuble entier peut être en copropriété — la page
     Copropriété s'ouvre, le bien reste vendu en bloc. */
  const [immCopro, setImmCopro] = useState(immeubleEnCopro(b.im));
  /* Vendu au détail (MAV, 18/12) : une maison, un appartement. Une fiche de
     lot (née d'une scission) l'est toujours : la case ne s'y montre pas. */
  const detailDe = (im: Record<string, unknown>) => im.vente_detail === true || im.vente_detail === "true";
  const ficheDeLot = typeof b.im.lot_de === "string" && !!b.im.lot_de;
  const [detail, setDetail] = useState(detailDe(b.im));
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" className="lc-puce" title="Immeuble entier ou bien en copropriété ?"
        onClick={() => { setCopro(enCopropriete(b.im)); setImmCopro(immeubleEnCopro(b.im)); setDetail(detailDe(b.im)); setOuverte(true); }}>
        {enCopropriete(b.im) ? "Bien en copropriété" : immeubleEnCopro(b.im) ? "Immeuble en copropriété" : detailDe(b.im) ? "Maison" : "Immeuble entier"}
        {(detailDe(b.im) || ficheDeLot) && " · vente au détail"}
      </button>
      {ouverte && (
        <Modale titre={<b>Que vend-on ?</b>} onFermer={() => setOuverte(false)} largeur={520}
          pied={<>
            <span style={{ flex: 1 }} />
            <button type="button" className="fadd" onClick={() => setOuverte(false)}>Annuler</button>
            <button type="button" className="kgo" disabled={pending}
              onClick={() => start(async () => {
                await updateLotCopro(id, { en_copropriete: copro, immeuble_copro: !copro && immCopro, ...(ficheDeLot ? {} : { vente_detail: detail }) });
                setOuverte(false);
                router.refresh();
              })}>{pending ? "Enregistrement…" : "Enregistrer"}</button>
          </>}>
          <div className="nat-choix">
            <div className="seg">
              <button type="button" className={!copro ? "on" : undefined} onClick={() => setCopro(false)}>Un immeuble entier</button>
              <button type="button" className={copro ? "on" : undefined} onClick={() => setCopro(true)}>Un bien en copropriété</button>
            </div>
            {!copro && (
              <label className="qc-opt">
                <input type="checkbox" checked={immCopro} onChange={(e) => setImmCopro(e.target.checked)} />
                L&apos;immeuble est en copropriété
                <span className="mhint"> — la page « Copropriété » s&apos;ouvre (registre, lots et tantièmes, appel de fonds, travaux votés) et son bloc s&apos;imprime au dossier.</span>
              </label>
            )}
            {!ficheDeLot && (
              <label className="qc-opt">
                <input type="checkbox" checked={detail} onChange={(e) => setDetail(e.target.checked)} />
                Vente au détail
                <span className="mhint"> — une maison ou un appartement vendu seul, surtout par les portails : suivi dans le tableau de bord du mode « Détail », plus chez les immeubles, et proposé seulement aux recherches qui acceptent les lots.</span>
              </label>
            )}
            <p className="mhint">
              Un bien en copropriété ouvre les pages « Bail et locataire » et « Copropriété » de la fiche, et les ajoute au dossier.
              Ce que le bien contient (commerce, bureaux, logement, cave, parking) se saisit dans l&apos;état locatif.
            </p>
          </div>
        </Modale>
      )}
    </>
  );
}

/* ------------------------------------------------- Bail et locataire --- */

export function BailLocataireSection({ b, versLocatif }: { b: BienData; versLocatif: () => void }) {
  const router = useRouter();
  const id = String(b.im._id);
  const [bail, setBail] = useState<BailLocal>(() => bailLocalDe(b.im));
  const [loc, setLoc] = useState<LocataireLocal>(() => locataireLocalDe(b.im));
  const courant = { bail: nettoyer(bail), loc: nettoyer(loc) };
  const { modifie, avant, poser } = useBaseSaisie(courant);
  const [pending, start] = useTransition();
  const [recherche, startRecherche] = useTransition();
  const [message, setMessage] = useState<{ ton: "ok" | "ko"; texte: string } | null>(null);
  const majBail = <K extends keyof BailLocal>(k: K, v: BailLocal[K]) => setBail((p) => ({ ...p, [k]: v }));
  const majLoc = <K extends keyof LocataireLocal>(k: K, v: LocataireLocal[K]) => setLoc((p) => ({ ...p, [k]: v }));

  const el = depuisEtatLocatif(b);
  /* Le jour ne compte que pour les durées : pris une fois à l'ouverture. */
  const [aujourdHui] = useState(() => new Date());
  const commercial = estBailCommercial(el.typeBail);
  /* MAV, 16/12 : un local commercial ne demande que ce que son dossier
     imprime. Les cases retirées gardent leur valeur en base. */
  const local = aUnCommerce(b.lots);
  const r = reperesBail({
    loyerAnnuel: el.loyerAnnuel, prixHai: N(b.im.prix_hai), surface: el.surface,
    effet: commercial || bail.fin ? el.effet : undefined, bail, locataire: loc, aujourdHui,
  });
  const loue = !!el.loyerAnnuel;

  const preremplir = (siren: string, trouve?: LocataireTrouve) => startRecherche(async () => {
    setMessage(null);
    const rep = await societeDuSiren(siren);
    if (!rep.ok) { setMessage({ ton: "ko", texte: rep.erreur }); return; }
    const s = rep.societe;
    setLoc((p) => ({
      ...p, siren: s.siren,
      /* L'enseigne de l'établissement choisi, seulement si rien n'est saisi. */
      enseigne: p.enseigne || trouve?.enseigne || p.enseigne,
      societe: s.societe ?? p.societe, creee_le: s.creee_le ?? p.creee_le, dirigeant: s.dirigeant ?? p.dirigeant,
      etablissements: s.etablissements ?? p.etablissements,
      naf: s.naf ?? p.naf, effectif: s.effectif ?? p.effectif,
      /* Sans comptes publiés, on ne touche pas aux chiffres déjà saisis. */
      ...(s.ca !== undefined ? { ca: s.ca, ca_annee: s.ca_annee, resultat: s.resultat } : null),
      source_le: new Date().toISOString().slice(0, 10),
    }));
    setMessage({
      ton: "ok",
      texte: s.ca !== undefined
        ? `Société retrouvée, comptes ${s.ca_annee} publiés. Relisez, puis enregistrez.`
        : "Société retrouvée. Elle ne publie pas ses comptes : le chiffre d'affaires reste à saisir. Relisez, puis enregistrez.",
    });
  });

  const enregistrer = () => start(async () => {
    await updateLotCopro(id, { bail_local: courant.bail, locataire_local: courant.loc });
    poser(courant);
    router.refresh();
  });
  const annuler = () => { const a = avant(); setBail(a.bail); setLoc(a.loc); setMessage(null); };

  const ton = tonTauxEffort(r.tauxEffort);
  return (
    <div className="lc">
      <div className="lc-bloc">
        <Titre droite={<button type="button" className="fadd" onClick={versLocatif}>Modifier dans l&apos;état locatif</button>}>
          Ce que l&apos;outil en tire
        </Titre>
        {!loue && (
          <p className="lc-vide">
            Aucun loyer à l&apos;état locatif : le local est vendu libre. Les repères du bail apparaîtront dès qu&apos;un loyer y sera saisi.
          </p>
        )}
        <div className="lc-tuiles">
          {r.rendement !== undefined && <div className="lc-tuile"><b>{pct(r.rendement, 2)}</b><span>rendement brut<br />{eur(el.loyerAnnuel)} ÷ {eur(N(b.im.prix_hai))}</span></div>}
          {r.tauxEffort !== undefined && <div className={`lc-tuile ${ton}`}><b>{pct(r.tauxEffort)}</b><span>taux d&apos;effort<br />loyer ÷ chiffre d&apos;affaires ({r.tauxEffortSource})</span></div>}
          {r.dureeFerme && <div className="lc-tuile"><b>{r.dureeFerme}</b><span>durée ferme restante<br />jusqu&apos;au {jjmmaaaa(r.prochaineEcheance)}</span></div>}
          {r.loyerM2 !== undefined && <div className="lc-tuile"><b>{r.loyerM2.toLocaleString("fr-FR")} €/m²</b><span>loyer annuel<br />sur {el.surface} m²{el.annexes ? ` (+ ${el.annexes} m² d'annexes)` : ""}</span></div>}
          {!loue && r.prixM2 !== undefined && <div className="lc-tuile"><b>{r.prixM2.toLocaleString("fr-FR")} €/m²</b><span>prix honoraires inclus<br />sur {el.surface} m²</span></div>}
          {loue && r.prochaineRevision && <div className="lc-tuile"><b>{jjmmaaaa(r.prochaineRevision)}</b><span>prochaine révision{el.indice ? <><br />indice {el.indice}</> : null}</span></div>}
        </div>
        {r.echeances.length > 0 && r.avancement !== undefined && (
          <div className="lc-frise" role="img"
            aria-label={`Bail du ${jjmmaaaa(el.effet)} : ${r.echeances.map((e) => `${e.libelle} le ${jjmmaaaa(e.date)}`).join(", ")}`}>
            <div className="lc-rail" /><div className="lc-fait" style={{ width: `${r.avancement * 100}%` }} />
            <div className="lc-rep deb" style={{ left: 0 }}><b>Effet</b><span>{jjmmaaaa(el.effet)}</span></div>
            {r.echeances.map((e, i) => {
              const dernier = i === r.echeances.length - 1;
              return (
                <div key={e.date} className={`lc-rep${dernier ? " fin" : ""}`}
                  style={{ left: dernier ? "calc(100% - 2px)" : `${((i + 1) / r.echeances.length) * 100}%` }}>
                  <b>{e.libelle}</b><span>{jjmmaaaa(e.date)}</span>
                </div>
              );
            })}
            {r.avancement < 1 && <div className="lc-auj" style={{ left: `${r.avancement * 100}%` }}><b>aujourd&apos;hui</b></div>}
          </div>
        )}
        {commercial && r.prochaineEcheance && r.congeAvant && (
          <p className="lc-alerte">
            Le locataire peut donner congé pour le {jjmmaaaa(r.prochaineEcheance)} en prévenant six mois avant,
            soit au plus tard le {jjmmaaaa(r.congeAvant)}. À dire à l&apos;acquéreur.
          </p>
        )}
      </div>

      <div className="lc-duo">
        <div className="lc-bloc">
          <Titre>Le bail</Titre>
          <dl className="lc-tlu">
            <div><dt>Type</dt><dd>{el.typeBail ? (commercial ? "Commercial 3/6/9" : el.typeBail) : <i>non saisi</i>}</dd></div>
            <div><dt>Date d&apos;effet</dt><dd>{jjmmaaaa(el.effet) || <i>non saisie</i>}</dd></div>
            <div><dt>Loyer annuel HT HC</dt><dd>{el.loyerAnnuel ? <><b>{eur(el.loyerAnnuel)}</b>{el.loyerInitial ? ` · initial ${eur(el.loyerInitial * 12)}` : ""}</> : <i>aucun</i>}</dd></div>
            <div><dt>Dépôt de garantie</dt><dd>{el.depot ? eur(el.depot) : <i>non saisi</i>}</dd></div>
            <div><dt>Indice</dt><dd>{el.indice ?? <i>non saisi</i>}</dd></div>
          </dl>
          <p className="mhint">Ces cinq lignes viennent de l&apos;état locatif. Le reste se saisit ici.{local ? " * Obligatoire pour fabriquer le dossier du local." : ""}</p>
          <div className="lc-grille">
            <Jour libelle="Signé le" valeur={bail.signe_le} onChange={(v) => majBail("signe_le", v)} />
            <Jour libelle="Fin du bail" valeur={bail.fin} onChange={(v) => majBail("fin", v)} aide="Vide : neuf ans après la date d'effet" />
            <Champ libelle="Révision chaque" aide={`Indice : ${el.indice ?? INDICES_BAIL.join(", ")} (état locatif)`}>
              <JourDuMois valeur={bail.revision} onChange={(v) => majBail("revision", v)} />
            </Champ>
            <Texte libelle="Destination" valeur={bail.destination} onChange={(v) => majBail("destination", v)} aide="L'activité permise par le bail" />
            <Choix libelle="Taxe foncière" valeur={bail.taxe_fonciere} options={QUI_PAIE} onChange={(v) => majBail("taxe_fonciere", v)} />
            <Choix libelle="Charges de copropriété" valeur={bail.charges_copro} options={QUI_PAIE} onChange={(v) => majBail("charges_copro", v)} />
            {!local && <Choix libelle="Gros travaux" valeur={bail.gros_travaux} options={QUI_PAIE} onChange={(v) => majBail("gros_travaux", v)} />}
            <Choix libelle="Paiement du loyer" valeur={bail.paiement} options={["Mensuel", "Trimestriel"]} onChange={(v) => majBail("paiement", (v || undefined) as BailLocal["paiement"])} obligatoire={local} />
            {!local && <Texte libelle="Autre garantie" valeur={bail.garantie} onChange={(v) => majBail("garantie", v)} aide="Caution, garantie bancaire…" />}
            {!local && <Texte libelle="Cession, sous-location" valeur={bail.cession} onChange={(v) => majBail("cession", v)} />}
            <Texte libelle="Impayés, procédure" valeur={bail.impayes} onChange={(v) => majBail("impayes", v)}
              aide={local ? "S'imprime seulement si la case ci-dessous est cochée" : "« Aucun » s'imprime dans le dossier"} />
          </div>
          {/* MAV, 16/12 : « on garde et on choisit si on veut imprimer ou pas ». */}
          {local && (
            <label className="lc-case">
              <input type="checkbox" checked={bail.impayes_imprimer === true} onChange={(e) => majBail("impayes_imprimer", e.target.checked || undefined)} />
              Imprimer « Impayés, procédure » dans le dossier
              <i>dans les clauses du bail ; vide, le dossier écrit « Aucun »</i>
            </label>
          )}
          {/* Le premier bail et chaque renouvellement (cadrage du 11/12) : le
              dossier les met bout à bout sur la frise des échéances. */}
          {commercial && (
            <div className="lc-baux">
              <b className="lc-baux-t">Les baux successifs</b>
              <div className="lc-baux-l">
                <span>Premier bail</span>
                <span>{loc.entree ? `depuis le ${jjmmaaaa(loc.entree)}` : <i>entrée dans les lieux à saisir (Le locataire)</i>}</span>
              </div>
              {(bail.renouvellements ?? []).map((d, i) => (
                <div key={i} className="lc-baux-l">
                  <span>{(bail.renouvellements ?? []).length > 1 || el.effet ? `${i === 0 ? "1ᵉʳ" : `${i + 1}ᵉ`} renouvellement` : "Renouvellement"}</span>
                  <input className="min" type="date" aria-label="Date d'effet du renouvellement" value={d}
                    onChange={(e) => majBail("renouvellements", (bail.renouvellements ?? []).map((x, j) => (j === i ? e.target.value : x)))} />
                  <button type="button" className="lc-x" title="Retirer ce renouvellement" aria-label="Retirer ce renouvellement"
                    onClick={() => majBail("renouvellements", (bail.renouvellements ?? []).filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
              <div className="lc-baux-l">
                <span>Bail en cours</span>
                <span>{el.effet ? `depuis le ${jjmmaaaa(el.effet)} (état locatif)` : <i>date d&apos;effet à saisir à l&apos;état locatif</i>}</span>
              </div>
              <button type="button" className="fadd" onClick={() => majBail("renouvellements", [...(bail.renouvellements ?? []), ""])}>+ Ajouter un renouvellement passé</button>
              <p className="mhint">Les renouvellements entre le premier bail et le bail en cours, par leur date d&apos;effet. Le dossier les met bout à bout sur la frise des échéances.</p>
            </div>
          )}
          <label className="lc-case">
            <input type="checkbox" checked={bail.tva === true} onChange={(e) => majBail("tva", e.target.checked || undefined)} />
            Loyer soumis à la TVA
          </label>
          <label className="lc-case">
            <input type="checkbox" checked={bail.dg_revisable === true} onChange={(e) => majBail("dg_revisable", e.target.checked || undefined)} />
            Le dépôt de garantie est révisé avec le loyer
            <i>le dossier écrit « révisable selon l&apos;{el.indice ?? "indice du bail"} », sinon « fixe »</i>
          </label>
          {!local && <label className="lc-case">
            <input type="checkbox" checked={bail.droit_preference === true} onChange={(e) => majBail("droit_preference", e.target.checked || undefined)} />
            Le locataire a un droit de préférence sur la vente
            <i>à faire confirmer par le notaire ; le dossier le dit à l&apos;acquéreur</i>
          </label>}
        </div>

        <div className="lc-bloc">
          <Titre>Le locataire</Titre>
          <RechercheLocataire
            siren={loc.siren} occupe={recherche}
            bien={{ cp: String(b.im.adresse_zipcode ?? ""), rue: String(b.im.adresse_rue ?? "") }}
            nomEtatLocatif={el.nomLocataire}
            onChoisir={(t) => preremplir(t.siren, t)} />
          {message && <p className={`lc-msg ${message.ton}`} role="status">{message.texte}</p>}
          {el.nomLocataire && <p className="mhint">À l&apos;état locatif : {el.nomLocataire}.</p>}
          <div className="lc-grille">
            <Texte libelle="Enseigne" valeur={loc.enseigne} onChange={(v) => majLoc("enseigne", v)} />
            <Texte libelle="Activité" valeur={loc.activite} onChange={(v) => majLoc("activite", v)} />
            <Texte libelle="Société" valeur={loc.societe} onChange={(v) => majLoc("societe", v)} />
            <Jour libelle="Créée le" valeur={loc.creee_le} onChange={(v) => majLoc("creee_le", v)} />
            {!local && <Texte libelle="Dirigeant" valeur={loc.dirigeant} onChange={(v) => majLoc("dirigeant", v)} aide="Ne sort jamais du BO" />}
            {!local && <Nombre libelle="Établissements" valeur={loc.etablissements} onChange={(v) => majLoc("etablissements", v)} />}
            <Texte libelle="Code NAF" valeur={loc.naf} onChange={(v) => majLoc("naf", v)} aide="Prérempli depuis le SIREN, ex. 56.10A" />
            <Texte libelle="Effectif" valeur={loc.effectif} onChange={(v) => majLoc("effectif", v)} aide="Prérempli depuis le SIREN, ex. 10 à 19 salariés" />
            <Nombre libelle="Capital social" valeur={loc.capital} onChange={(v) => majLoc("capital", v)} suffixe="€" aide="Sur le K-bis ou sur pappers.fr" />
            <Jour libelle="Entré dans les lieux" valeur={loc.entree} onChange={(v) => majLoc("entree", v)} aide="Vide : la date d'effet du bail" />
            {!local && <span />}
            <Nombre libelle="Chiffre d'affaires publié" valeur={loc.ca} onChange={(v) => majLoc("ca", v)} suffixe="€" />
            <Nombre libelle="Exercice" valeur={loc.ca_annee} onChange={(v) => majLoc("ca_annee", v)} />
            <Nombre libelle="Résultat publié" valeur={loc.resultat} onChange={(v) => majLoc("resultat", v)} suffixe="€" />
            {!local && <span />}
            {!local && <Nombre libelle="Chiffre d'affaires déclaré" valeur={loc.ca_declare} onChange={(v) => majLoc("ca_declare", v)} suffixe="€" aide="Ce qu'on vous a dit, gardé à part des comptes" />}
            {!local && <Nombre libelle="Année" valeur={loc.ca_declare_annee} onChange={(v) => majLoc("ca_declare_annee", v)} />}
          </div>
          {loc.source_le && <p className="mhint">Registre des entreprises consulté le {jjmmaaaa(loc.source_le)}.</p>}
          {!local && b.photos.length > 0 && (
            <Champ libelle="Photo du locataire dans le dossier" aide="Le logo, la devanture ou l'exploitation : une photo de la fiche. Aucune : pas de photo sur la page.">
              <div className="lc-photos">
                {b.photos.slice(0, 16).map((ph) => (
                  <button key={ph.id} type="button" className={`lc-ph${loc.photo === ph.id ? " on" : ""}`} title="Choisir cette photo"
                    onClick={() => majLoc("photo", loc.photo === ph.id ? undefined : ph.id)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={ph.url} alt="" />
                  </button>
                ))}
              </div>
            </Champ>
          )}
          <Texte libelle="Note interne" valeur={loc.note_interne} onChange={(v) => majLoc("note_interne", v)} lignes={2} aide="Ne sort jamais du BO" />
        </div>
      </div>
      <BarreEnregistrer modifie={modifie} pending={pending} onEnregistrer={enregistrer} onAnnuler={annuler}
        brouillon={{ fiche: id, ecran: "bail", etat: courant, base: avant(), restaurer: (v) => { setBail(v.bail); setLoc(v.loc); } }} />
    </div>
  );
}

/* ------------------------------------------------------- Copropriété --- */

/**
 * Retrouver la société locataire par son nom, son enseigne ou son SIREN, avec
 * des propositions au fil de la frappe (comme les sociétés de la fiche
 * client). L'établissement à l'adresse du bien passe devant ; choisir une
 * société préremplit depuis le registre, rien n'est enregistré sans la barre.
 */
function RechercheLocataire({ siren, occupe, bien, nomEtatLocatif, onChoisir }: {
  siren?: string; occupe: boolean; bien: { cp: string; rue: string };
  nomEtatLocatif?: string; onChoisir: (t: LocataireTrouve) => void;
}) {
  const [q, setQ] = useState("");
  const [trouves, setTrouves] = useState<LocataireTrouve[] | null>(null);
  const [cherche, setCherche] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const demande = useRef(0);
  useEffect(() => {
    const t = q.trim();
    if (t.replace(/\s/g, "").length < 3) return;
    const n = ++demande.current;
    const minuteur = setTimeout(async () => {
      setCherche(true);
      const rep = await chercherLocataire(t, bien).catch(() => ({ ok: false as const, erreur: "Recherche impossible pour l'instant." }));
      if (n !== demande.current) return;
      setCherche(false);
      if (!rep.ok) { setErreur(rep.erreur); setTrouves(null); return; }
      setErreur(null);
      setTrouves(rep.trouves);
    }, 350);
    return () => clearTimeout(minuteur);
  }, [q, bien.cp, bien.rue]); // eslint-disable-line react-hooks/exhaustive-deps

  const choisir = (t: LocataireTrouve) => { setTrouves(null); setQ(""); onChoisir(t); };
  const sirenLisible = (x: string) => x.replace(/(\d{3})(?=\d)/g, "$1 ");
  /* #686 (MAV, 17/12) : la même recherche que la création d'une société sur la
     fiche contact (loupe, liste sous le champ), et un lien vers la fiche Pappers. */
  return (
    <div className="lc-rloc socp">
      <div className="lc-siren">
        <label className="mdt-soc-q">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m21 21-4-4" /></svg>
          <input value={q} placeholder="Raison sociale, enseigne ou SIREN"
            onChange={(e) => {
              setQ(e.target.value);
              if (e.target.value.replace(/\s/g, "").length < 3) { setTrouves(null); setErreur(null); }
            }}
            onKeyDown={(e) => { if (e.key === "Enter" && trouves?.length) { e.preventDefault(); choisir(trouves[0]); } if (e.key === "Escape") setTrouves(null); }} />
          {(cherche || occupe) && <i>…</i>}
        </label>
        {nomEtatLocatif && !q && (
          <button type="button" className="fadd" onClick={() => setQ(nomEtatLocatif)}>Chercher « {nomEtatLocatif} »</button>
        )}
        {siren && (
          <span className="lc-siren-pris">
            SIREN retenu : <b>{sirenLisible(siren)}</b>{" "}
            <a href={`https://www.pappers.fr/entreprise/${siren.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">Fiche Pappers ↗</a>
          </span>
        )}
      </div>
      <p className="mhint">Celles qui ont un établissement dans la rue du bien passent en tête. Choisir une société préremplit depuis le registre.</p>
      {occupe && <p className="mhint">Lecture du registre…</p>}
      {erreur && <p className="lc-msg ko" role="status">{erreur}</p>}
      {trouves && !cherche && (trouves.length === 0
        ? <div className="mdt-soc-v">Aucune société trouvée sous ce nom.</div>
        : (
          <div className="socp-l">
            <span className="src haut">Annuaire des entreprises</span>
            {trouves.map((t) => (
              <div key={t.siren} className={`lc-rloc-l${t.ouvert ? "" : " ferme"}`}>
                <button type="button" disabled={occupe} onClick={() => choisir(t)}>
                  <b>{t.enseigne ? `${t.enseigne} — ` : ""}{t.nom}</b>
                  <span>
                    {t.aLAdresse && <em className="ici">dans la rue du bien</em>}
                    {!t.ouvert && <em className="clos">fermé</em>}
                    {[t.adresse, t.naf ? `NAF ${t.naf}` : "", `SIREN ${sirenLisible(t.siren)}`].filter(Boolean).join(" · ")}
                  </span>
                </button>
                <a className="lc-pappers" href={`https://www.pappers.fr/entreprise/${t.siren}`} target="_blank" rel="noreferrer" title="Voir la fiche sur Pappers">Pappers ↗</a>
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}

/** Préremplir depuis le registre national des copropriétés : l'agent choisit
 *  parmi les copropriétés inscrites autour de l'adresse (cadrage du 11/12). */
function PreremplirRegistre({ b, onChoix }: { b: BienData; onChoix: (r: CoproRegistre) => void }) {
  const [liste, setListe] = useState<CoproRegistre[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const geo = (b.adr?.geo ?? {}) as { lat?: number; lng?: number };
  const adresse = [b.im.adresse_numero_rue, b.im.adresse_rue, b.im.adresse_zipcode, b.im.adresse_ville].filter(Boolean).join(" ");
  const chercher = () => start(async () => {
    setErreur(null);
    const r = await coproprietesAutour(Number(geo.lat), Number(geo.lng), adresse);
    if (!r.ok) { setErreur(r.erreur); setListe([]); return; }
    setListe(r.coproprietes);
  });
  return (
    <>
      <button type="button" className="fadd" disabled={pending} onClick={chercher}>
        {pending ? "Recherche…" : "Préremplir depuis le registre"}
      </button>
      {liste && (
        <Modale titre={<b>Registre des copropriétés</b>} onFermer={() => setListe(null)} largeur={620}>
          {erreur ? <p className="qc-ko">{erreur}</p> : (
            <>
              <p className="mhint">Les copropriétés inscrites autour de {adresse || "l'adresse"}, celles de la même adresse d&apos;abord. Choisissez la bonne : ses chiffres remplissent la page, à relire avant d&apos;enregistrer.</p>
              <div className="rc-liste">
                {liste.map((r) => (
                  <button key={r.immatriculation} type="button" className={`rc-l${r.memeAdresse ? " meme" : ""}`}
                    onClick={() => { onChoix(r); setListe(null); }}>
                    <b>{r.nom || r.adresse}</b>
                    <span>{r.adresse}{r.memeAdresse ? " · même adresse" : ` · à ${r.distance} m`}</span>
                    <span>{[r.lots !== undefined ? `${r.lots} lots${r.lotsPrincipaux !== undefined ? `, dont ${r.lotsPrincipaux} principaux` : ""}` : "", r.syndic, r.construction ? `construit ${r.construction}` : "", r.immatriculation].filter(Boolean).join(" · ")}</span>
                  </button>
                ))}
              </div>
              <p className="mhint">Source : registre national d&apos;immatriculation des copropriétés (Anah).</p>
            </>
          )}
        </Modale>
      )}
    </>
  );
}

export function CoproSection({ b, versLocatif }: { b: BienData; versLocatif?: () => void }) {
  const router = useRouter();
  const id = String(b.im._id);
  /* MAV, 16/12 : pour un local commercial, l'écran dit ce que le dossier
     exige (l'astérisque) ; le reste est utile, pas obligatoire. Les tantièmes
     se saisissent à l'état locatif seulement. */
  const local = enCopropriete(b.im) && aUnCommerce(b.lots);
  const [c, setC] = useState<Copro>(() => coproDe(b.im));
  const travaux = c.travaux ?? [];
  /* Les lots de copropriété se saisissent ici, à part de l'état locatif : un
     seul bail peut couvrir deux lots aux tantièmes différents (MAV, 20/11). */
  const lots = c.lots ?? [];
  const courant = nettoyer({
    ...c,
    travaux: travaux.map((t) => nettoyer(t)).filter((t) => (t.libelle ?? "").trim()),
    lots: lots.map((l) => nettoyer(l)).filter((l) => Object.keys(l).length > 0),
  }) as Copro;
  if (courant.travaux && courant.travaux.length === 0) delete courant.travaux;
  if (courant.lots && courant.lots.length === 0) delete courant.lots;
  const majLot = (i: number, patch: Partial<LotCopro>) =>
    setC((p) => ({ ...p, lots: (p.lots ?? []).map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  /* Les lots de copro : ceux que l'état locatif porte (au bail ou à ses
     parties, MAV 15/12, #675), puis ceux saisis ici seulement. */
  const lignes = lotsCoproDuBien({ ...b.im, copro: { ...c, lots } }, b.lots);
  const parEtat = new Map(lotsCoproDuBien({ ...b.im, copro: {} }, b.lots).map((l) => [l.numero ?? "", l]));
  const td = tantiemesDuBien(lignes, c.tantiemes_base);
  const vendus = td.total;
  /** La ligne de la page qui complète un lot tiré de l'état locatif (créée au besoin). */
  const majParNumero = (numero: string, patch: Partial<LotCopro>) => setC((p) => {
    const ls = p.lots ?? [];
    const i = ls.findIndex((l) => cleLotsCopro(l.numero) === numero);
    return { ...p, lots: i >= 0 ? ls.map((l, j) => (j === i ? { ...l, ...patch } : l)) : [...ls, { numero, ...patch }] };
  });
  const clesEtat = new Set(lignes.filter((l) => l.source === "etat" && l.numero).map((l) => l.numero));
  const { modifie, avant, poser } = useBaseSaisie(courant);
  const [pending, start] = useTransition();
  const maj = <K extends keyof Copro>(k: K, v: Copro[K]) => setC((p) => ({ ...p, [k]: v }));
  const majTravaux = (i: number, patch: Partial<TravauxVotes>) =>
    setC((p) => ({ ...p, travaux: (p.travaux ?? []).map((t, j) => (j === i ? { ...t, ...patch } : t)) }));
  const annee = chargesAnnuelles(c);
  const baseVendus = td.sur ?? c.tantiemes_base;
  const quote = vendus && baseVendus && baseVendus > 0 ? vendus / baseVendus : undefined;

  const enregistrer = () => start(async () => {
    await updateLotCopro(id, { copro: courant });
    poser(courant);
    router.refresh();
  });
  return (
    <div className="lc">
      <div className="lc-duo">
        <div className="lc-bloc">
          <Titre droite={<PreremplirRegistre b={b} onChoix={(r) => setC((p) => ({
            ...p,
            lots_total: r.lots ?? p.lots_total,
            lots_principaux: r.lotsPrincipaux ?? p.lots_principaux,
            syndic: r.syndic ?? p.syndic,
            immatriculation: r.immatriculation,
            reglement: r.reglement ? `Règlement du ${r.reglement.split("-").reverse().join("/")}` : p.reglement,
            registre: { immatriculation: r.immatriculation, nom: r.nom, le: new Date().toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" }) },
          }))} />}>La copropriété</Titre>
          {c.registre && (
            <p className="mhint">Prérempli depuis le registre national des copropriétés le {c.registre.le.split("-").reverse().join("/")} : {c.registre.nom} ({c.registre.immatriculation}). À relire, puis enregistrer.</p>
          )}
          {local && <p className="mhint">* Obligatoire pour le dossier du local. Le reste est utile, mais facultatif.</p>}
          <div className="lc-grille">
            <Nombre libelle="Nombre de lots" valeur={c.lots_total} onChange={(v) => maj("lots_total", v)} obligatoire={local} />
            <Nombre libelle="dont lots principaux" valeur={c.lots_principaux} onChange={(v) => maj("lots_principaux", v)} />
            <Texte libelle="Syndic" valeur={c.syndic} onChange={(v) => maj("syndic", v)} />
            <Texte libelle="Immatriculation" valeur={c.immatriculation} onChange={(v) => maj("immatriculation", v)} aide="Registre des copropriétés" />
            <Nombre libelle="Nombre de copropriétaires" valeur={c.coproprietaires} onChange={(v) => maj("coproprietaires", v)} aide="Sur le dernier procès-verbal d'AG" />
            <Texte libelle="Règlement" valeur={c.reglement} onChange={(v) => maj("reglement", v)} aide="Date, modificatifs" />
            <Texte libelle="Procédure en cours" valeur={c.procedure} onChange={(v) => maj("procedure", v)}
              aide={local ? "S'imprime si la case « Imprimer la procédure » est cochée" : "« Aucune » s'imprime dans le dossier"} />
            <Texte libelle="Chauffage, eau" valeur={c.chauffage} onChange={(v) => maj("chauffage", v)} aide="Collectifs ou individuels" />
            <Nombre libelle="Fonds de travaux" valeur={c.fonds_travaux} onChange={(v) => maj("fonds_travaux", v)} suffixe="€" />
            <Jour libelle="Arrêté au" valeur={c.fonds_travaux_au} onChange={(v) => maj("fonds_travaux_au", v)} />
          </div>
          {/* MAV, 16/12 : « on garde, et on coche si on veut imprimer ou pas ». */}
          {local && (
            <label className="lc-case">
              <input type="checkbox" checked={c.procedure_imprimer === true} onChange={(e) => maj("procedure_imprimer", e.target.checked || undefined)} />
              Imprimer la procédure en cours dans le dossier
              <i>vide, le dossier écrit « Aucune »</i>
            </label>
          )}
        </div>
        <div className="lc-bloc">
          <Titre>{immeubleEnCopro(b.im) ? "Les lots de copropriété" : "Les lots de copropriété vendus"}</Titre>
          <div className="lc-tab-w">
          <table className="lc-tab lots">
            <thead><tr><th>N° de lot</th><th>Désignation</th><th>Tantièmes</th><th>Sur</th><th /></tr></thead>
            <tbody>
              {/* Tirés de l'état locatif : le n° et ce qui les porte s'y corrigent ;
                  la désignation se retouche ici, les tantièmes aussi tant que
                  l'état locatif n'en porte pas. */}
              {lignes.filter((l) => l.source === "etat").map((l, k) => {
                const e = parEtat.get(l.numero ?? "");
                const tantEtat = e?.tantiemes !== undefined;
                const page = lots.find((x) => cleLotsCopro(x.numero) === l.numero);
                return (
                  <tr key={`e${k}`} className="lc-etat">
                    <td><b>{l.numero || "—"}</b></td>
                    <td>
                      {l.numero ? (
                        <input className="min" aria-label="Désignation" value={page?.designation ?? l.designation ?? ""}
                          onChange={(ev) => majParNumero(l.numero!, { designation: ev.target.value })} />
                      ) : <span>{l.designation}</span>}
                      <span className="lc-porte">Porté par {l.porte}</span>
                    </td>
                    {tantEtat || !l.numero || local ? (
                      <>
                        <td className="lc-tlu" title="Saisi à l'état locatif (vue Copropriété)">{l.tantiemes?.toLocaleString("fr-FR") ?? "—"}</td>
                        <td className="lc-tlu">{(l.sur ?? c.tantiemes_base)?.toLocaleString("fr-FR") ?? ""}</td>
                      </>
                    ) : (
                      <>
                        <td><SaisieNombre className="min n" aria-label="Tantièmes" valeur={page?.tantiemes} onChange={(v) => majParNumero(l.numero!, { tantiemes: v })} /></td>
                        <td><SaisieNombre className="min n" aria-label="Sur combien" placeholder={c.tantiemes_base ? String(c.tantiemes_base) : "1 000"} valeur={page?.sur} onChange={(v) => majParNumero(l.numero!, { sur: v })} /></td>
                      </>
                    )}
                    <td />
                  </tr>
                );
              })}
              {lots.map((l, i) => (cleLotsCopro(l.numero) && clesEtat.has(cleLotsCopro(l.numero))) ? null : (
                <tr key={i}>
                  <td><input className="min" aria-label="Numéro de lot" value={l.numero ?? ""} onChange={(e) => majLot(i, { numero: e.target.value })} /></td>
                  <td><input className="min" aria-label="Désignation" placeholder="Boutique, réserves, cave…" value={l.designation ?? ""} onChange={(e) => majLot(i, { designation: e.target.value })} /></td>
                  <td><SaisieNombre className="min n" aria-label="Tantièmes" valeur={l.tantiemes} onChange={(v) => majLot(i, { tantiemes: v })} /></td>
                  <td><SaisieNombre className="min n" aria-label="Sur combien" placeholder={c.tantiemes_base ? String(c.tantiemes_base) : "1 000"} valeur={l.sur} onChange={(v) => majLot(i, { sur: v })} /></td>
                  <td>
                    <button type="button" className="lc-x" title="Retirer ce lot" aria-label="Retirer ce lot"
                      onClick={() => setC((p) => ({ ...p, lots: (p.lots ?? []).filter((_, j) => j !== i) }))}>✕</button>
                  </td>
                </tr>
              ))}
              {lignes.length === 0 && lots.length === 0 && <tr><td colSpan={5} className="lc-rien">Aucun lot saisi.</td></tr>}
            </tbody>
          </table>
          </div>
          <div className="lc-btns">
            {/* MAV, 16/12 : les tantièmes d'un local se saisissent à l'état locatif. */}
            {versLocatif && (
              <button type="button" className="fadd" onClick={versLocatif}>Saisir n° de lots et tantièmes dans l&apos;état locatif</button>
            )}
            {!local && <button type="button" className="fadd" onClick={() => setC((p) => ({ ...p, lots: [...(p.lots ?? []), {}] }))}>+ Ajouter un lot de copropriété</button>}
          </div>
          {immeubleEnCopro(b.im) ? (
            <p className="mhint">
              Les lots du règlement de copropriété que la vente comprend, avec leurs tantièmes : ils ne suivent pas forcément les lignes de l&apos;état locatif.
              Un n° de copro posé à l&apos;état locatif (vue Copropriété), sur un lot ou sur une de ses parties, apparaît ici d&apos;office.
            </p>
          ) : local ? (
            <p className="mhint">
              Les n° de lots de copro et leurs tantièmes se saisissent à l&apos;état locatif (vue Copropriété), sur le bail ou sur ses parties : ils
              apparaissent ici d&apos;office, avec ce qui les porte. Deux parties du même lot de copro n&apos;ont qu&apos;un montant.
            </p>
          ) : (
            <p className="mhint">
              Un n° de copro posé à l&apos;état locatif (vue Copropriété), sur le bail ou sur une de ses parties, apparaît ici d&apos;office, avec ce qui le
              porte ; ses tantièmes se saisissent là-bas (« sur combien » compris) ou ici. Deux parties du même lot de copro n&apos;ont qu&apos;un montant.
              Ajoutez ici les lots que l&apos;état locatif ne connaît pas.
            </p>
          )}
          <div className="lc-grille">
            <Champ libelle="Tantièmes vendus">
              <span className="lc-total">{vendus !== undefined ? `${vendus.toLocaleString("fr-FR")}${td.sur && td.sur !== c.tantiemes_base ? ` / ${td.sur.toLocaleString("fr-FR")}` : ""}` : "—"}</span>
              {td.bases > 1 && <span className="mhint">Bases différentes d&apos;un lot à l&apos;autre : le total ne se lit pas sur une seule.</span>}
            </Champ>
            <Nombre libelle="sur" valeur={c.tantiemes_base} onChange={(v) => maj("tantiemes_base", v)} aide={quote !== undefined ? `Soit ${pct(quote * 100)} de l'immeuble` : "1 000, 10 000…"} />
            <Nombre libelle="Charges par trimestre" valeur={c.charges_trimestre} onChange={(v) => maj("charges_trimestre", v)} suffixe="€" obligatoire={local}
              aide={annee !== undefined ? `Soit ${eur(annee)} par an` : undefined} />
            <Nombre libelle="dont récupérables, par an" valeur={c.charges_recuperables} onChange={(v) => maj("charges_recuperables", v)} suffixe="€" />
            <Nombre libelle={immeubleEnCopro(b.im) ? "Fonds de travaux, part des lots vendus" : "Fonds de travaux, part du lot"} valeur={c.fonds_travaux_lot} onChange={(v) => maj("fonds_travaux_lot", v)} suffixe="€ / an" />
            <span />
            {/* La taxe foncière se saisit dans les charges de l'état locatif,
                que la fabrication du dossier réclame déjà : pas deux fois. */}
          </div>
          <Texte libelle="Usage permis par le règlement" valeur={c.usage} onChange={(v) => maj("usage", v)} lignes={2} />
        </div>
      </div>

      <div className="lc-bloc">
        <Titre droite={<span className="lc-ag"><Jour libelle="Dernière assemblée" valeur={c.ag_date} onChange={(v) => maj("ag_date", v)} /></span>}>
          Assemblée et travaux
        </Titre>
        <div className="lc-tab-w">
          <table className="lc-tab">
            <thead><tr><th>Travaux votés</th><th>Montant</th><th>{immeubleEnCopro(b.im) ? "Part des lots" : "Part du lot"}</th><th>Appels de fonds</th><th>À la charge de</th><th /></tr></thead>
            <tbody>
              {travaux.map((t, i) => (
                <tr key={i}>
                  <td><input className="min" aria-label="Travaux votés" value={t.libelle ?? ""} onChange={(e) => majTravaux(i, { libelle: e.target.value })} /></td>
                  <td><SaisieNombre className="min n" aria-label="Montant" valeur={t.montant} onChange={(v) => majTravaux(i, { montant: v })} /></td>
                  <td>
                    <SaisieNombre className="min n" aria-label="Part du lot" valeur={t.part}
                      placeholder={quote !== undefined && t.montant ? String(Math.round(t.montant * quote)) : undefined}
                      onChange={(v) => majTravaux(i, { part: v })} />
                  </td>
                  <td><input className="min" aria-label="Appels de fonds" value={t.appels ?? ""} onChange={(e) => majTravaux(i, { appels: e.target.value })} /></td>
                  <td>
                    <select className="min" aria-label="À la charge de" value={t.charge ?? ""} onChange={(e) => majTravaux(i, { charge: e.target.value })}>
                      <option value="" /><option>Vendeur</option><option>Acquéreur</option><option>Soldé</option>
                    </select>
                  </td>
                  <td>
                    <button type="button" className="lc-x" title="Retirer cette ligne" aria-label="Retirer cette ligne"
                      onClick={() => setC((p) => ({ ...p, travaux: (p.travaux ?? []).filter((_, j) => j !== i) }))}>✕</button>
                  </td>
                </tr>
              ))}
              {travaux.length === 0 && <tr><td colSpan={6} className="lc-rien">Aucuns travaux votés saisis.</td></tr>}
            </tbody>
          </table>
        </div>
        <button type="button" className="fadd" onClick={() => setC((p) => ({ ...p, travaux: [...(p.travaux ?? []), { libelle: "" }] }))}>+ Ajouter des travaux votés</button>
        <div className="lc-grille une">
          <Texte libelle="Résumé pour le dossier" valeur={c.resume} onChange={(v) => maj("resume", v)} lignes={2} aide="Trois lignes au plus : ce qu'un acquéreur doit retenir de la dernière assemblée" />
          <Texte libelle="À prévoir" valeur={c.a_prevoir} onChange={(v) => maj("a_prevoir", v)} lignes={2} aide="Travaux évoqués ou inscrits au plan pluriannuel, pas encore votés" />
        </div>
      </div>
      <BarreEnregistrer modifie={modifie} pending={pending} onEnregistrer={enregistrer}
        onAnnuler={() => setC(avant())}
        brouillon={{ fiche: id, ecran: "copro", etat: courant, base: avant(), restaurer: setC }} />
    </div>
  );
}

/* ------------------------------------------------------- Le local --- */

/* MAV, 16/12 : « l'emplacement commercial devient finalement le local ».
   L'onglet ne garde que les atouts ; la qualité de l'emplacement, les passants
   et le relevé du quartier passent à l'onglet Emplacement (`EmplacementDuLocal`),
   les dix champs de texte (rue, vitrine, terrasse…) disparaissent. Chaque
   écran n'enregistre que ses clés (`emp_commerce_partiel`) : l'un n'efface
   pas ce que l'autre a saisi. */
export function LeLocalSection({ b }: { b: BienData }) {
  const router = useRouter();
  const id = String(b.im._id);
  const [atouts, setAtouts] = useState<NonNullable<EmplacementCommerce["atouts"]>>(() => emplacementCommerceDe(b.im).atouts ?? []);
  const courant = { atouts };
  const { modifie, avant, poser } = useBaseSaisie(courant);
  const [pending, start] = useTransition();
  return (
    <div className="lc">
      <div className="lc-bloc">
        <Titre>Les atouts du local</Titre>
        <p className="mhint">Cochez quatre à six atouts : ils s&apos;impriment en cases sur la page « Le local » du dossier, dans cet ordre. La valeur est facultative. La qualité de l&apos;emplacement, les passants et le quartier se saisissent à l&apos;onglet Emplacement.</p>
        <div className="lc-atouts">
          {ATOUTS.map((a) => {
            const pris = atouts.find((x) => x.cle === a.cle);
            const basculer = () => setAtouts((p) => (pris ? p.filter((x) => x.cle !== a.cle) : [...p, { cle: a.cle }]));
            return (
              <div key={a.cle} className={`lc-atout${pris ? " on" : ""}`}>
                <label><input type="checkbox" checked={!!pris} onChange={basculer} /> {a.libelle}</label>
                {pris && (
                  <input className="min" placeholder={a.exemple} value={pris.valeur ?? ""}
                    onChange={(ev) => setAtouts((p) => p.map((x) => (x.cle === a.cle ? { ...x, valeur: ev.target.value || undefined } : x)))} />
                )}
              </div>
            );
          })}
          {/* #688 (MAV, 17/12) : « j'aimerais pouvoir ajouter des trucs ici ». */}
          {atouts.filter((x) => x.cle.startsWith("libre-")).map((x) => (
            <div key={x.cle} className="lc-atout on libre">
              <span className="lc-atout-l">
                <input className="min" placeholder="Atout (ex. Cave voûtée)" value={x.libelle ?? ""} aria-label="Nom de l'atout"
                  onChange={(ev) => setAtouts((p) => p.map((y) => (y.cle === x.cle ? { ...y, libelle: ev.target.value } : y)))} />
                <button type="button" className="xdel" title="Retirer cet atout" onClick={() => setAtouts((p) => p.filter((y) => y.cle !== x.cle))}>✕</button>
              </span>
              <input className="min" placeholder="Précision (facultative)" value={x.valeur ?? ""}
                onChange={(ev) => setAtouts((p) => p.map((y) => (y.cle === x.cle ? { ...y, valeur: ev.target.value || undefined } : y)))} />
            </div>
          ))}
          <button type="button" className="lc-atout lc-atout-plus" onClick={() => setAtouts((p) => [...p, { cle: `libre-${Date.now().toString(36)}`, libelle: "" }])}>
            + Ajouter un atout
          </button>
        </div>
        {atouts.length > 6 && <p className="mhint">Le dossier n&apos;imprime que six atouts : ceux de la liste d&apos;abord, puis ceux ajoutés à la main.</p>}
      </div>
      <BarreEnregistrer modifie={modifie} pending={pending}
        onEnregistrer={() => start(async () => {
          await updateLotCopro(id, { emp_commerce_partiel: { atouts: atouts.length ? atouts.filter((x) => !x.cle.startsWith("libre-") || (x.libelle ?? "").trim()) : null } });
          poser(courant); router.refresh();
        })}
        onAnnuler={() => setAtouts(avant().atouts)}
        brouillon={{ fiche: id, ecran: "local", etat: courant, base: avant(), restaurer: (v) => setAtouts(v.atouts) }} />
    </div>
  );
}

/**
 * « Le logement » (23/12) : ce que le dossier d'un logement vide ne peut pas
 * deviner — l'exposition, ce sur quoi il donne, la vue — et un mot sur les
 * écoles et les commerces. Le tableau « Au quotidien » se calcule, lui, sur le
 * relevé du quartier de l'onglet Emplacement.
 */
export function LeLogementSection({ b, versEmplacement }: { b: BienData; versEmplacement?: () => void }) {
  const router = useRouter();
  const id = String(b.im._id);
  const [l, setL] = useState<InfosLogement>(() => infosLogementDe(b.im));
  const { modifie, avant, poser } = useBaseSaisie(l);
  const [pending, start] = useTransition();
  const maj = (p: Partial<InfosLogement>) => setL((x) => nettoyer({ ...x, ...p }));
  const expo = l.exposition ?? [];
  const releve = releveDe(emplacementCommerceDe(b.im).quartier);
  const quotidien = auQuotidien(releve);
  /* Les caractéristiques des annonces (MAV, 28/12) : ce que SeLoger et
     Leboncoin acceptent tous les deux. La ligne de l'état locatif donne le
     type (« Maison », « T3 ») et l'étage. */
  const ligne = b.lots.find((x) => /^(logement|habitation)/i.test(String(x.Destination ?? "")) && String(x.Type_bail ?? "") !== "Rattaché à un lot");
  const typeLot = typeof ligne?.Type_lot === "string" ? ligne.Type_lot : "";
  const maison = /maison/i.test(typeLot);
  const etageN = Number(ligne?.etage);
  const duLot = { typeLot, maison, etage: Number.isFinite(etageN) && String(ligne?.etage ?? "") !== "" ? etageN : undefined, caves: 0, parkings: 0 };
  const duType = piecesEtChambres({}, duLot);
  const reste = aCompleter(l, duLot);
  const coche = (k: keyof InfosLogement, libelle: string) => (
    <label key={k} className={`lc-atout${l[k] ? " on" : ""}`} style={{ flexDirection: "row", alignItems: "center", cursor: "pointer" }}>
      <input type="checkbox" checked={!!l[k]} onChange={() => maj({ [k]: l[k] ? undefined : true } as Partial<InfosLogement>)} /> {libelle}
    </label>
  );
  return (
    <div className="lc">
      <div className="lc-bloc">
        <Titre>Pour les annonces (SeLoger et Leboncoin)</Titre>
        <p className="mhint">
          {typeLot ? <>Type lu à l&apos;état locatif : <b>{typeLot}</b>{maison ? " — les annonces partent en « Maison »." : " — les annonces partent en « Appartement »."} </> : "Aucune ligne de logement à l'état locatif. "}
          Les champs que les deux portails acceptent ; une case vide ne part pas. L&apos;exposition, l&apos;état et le chauffage, que Leboncoin ne sait pas recevoir en clair, sont écrits dans le texte de l&apos;annonce.
        </p>
        {reste.length > 0 && <p className="mhint warn">Conseillé avant de publier : {reste.join(", ")}.</p>}
        <div className="lc-grille">
          <Nombre libelle="Pièces" aide={duType.pieces ? `${duType.pieces} d'après « ${typeLot} » si vide.` : undefined} valeur={l.pieces} onChange={(v) => maj({ pieces: v })} />
          <Nombre libelle="Chambres" aide={duType.chambres !== undefined ? `${duType.chambres} d'après « ${typeLot} » si vide.` : undefined} valeur={l.chambres} onChange={(v) => maj({ chambres: v })} />
          <Nombre libelle="Salles de bains" valeur={l.salles_bain} onChange={(v) => maj({ salles_bain: v })} />
          <Nombre libelle="Salles d'eau" valeur={l.salles_eau} onChange={(v) => maj({ salles_eau: v })} />
          <Nombre libelle="WC" valeur={l.wc} onChange={(v) => maj({ wc: v })} />
          <Nombre libelle={maison ? "Niveaux de la maison" : "Étages de l'immeuble"} valeur={l.niveaux} onChange={(v) => maj({ niveaux: v })} />
          <Nombre libelle="Surface du séjour" suffixe="m²" valeur={l.surface_sejour} onChange={(v) => maj({ surface_sejour: v })} />
          {maison
            ? <Choix libelle="Mitoyenneté" valeur={l.mitoyennete} options={MITOYENNETES} onChange={(v) => maj({ mitoyennete: (v || undefined) as InfosLogement["mitoyennete"] })} />
            : <Choix libelle="Disposition" valeur={l.disposition} options={DISPOSITIONS} onChange={(v) => maj({ disposition: (v || undefined) as InfosLogement["disposition"] })} />}
          {maison && <Choix libelle="Combles" valeur={l.combles} options={COMBLES} onChange={(v) => maj({ combles: (v || undefined) as InfosLogement["combles"] })} />}
        </div>
        <div className="lc-grille">
          <Nombre libelle="Balcons" valeur={l.balcons} onChange={(v) => maj({ balcons: v })} />
          <Nombre libelle="Surface des balcons" suffixe="m²" valeur={l.surface_balcon} onChange={(v) => maj({ surface_balcon: v })} />
          <Nombre libelle="Terrasses" valeur={l.terrasses} onChange={(v) => maj({ terrasses: v })} />
          <Nombre libelle="Surface des terrasses" suffixe="m²" valeur={l.surface_terrasse} onChange={(v) => maj({ surface_terrasse: v })} />
          <Choix libelle="Jardin" valeur={l.jardin} options={JARDINS} onChange={(v) => maj({ jardin: (v || undefined) as InfosLogement["jardin"] })} />
          <Nombre libelle="Surface du jardin" suffixe="m²" valeur={l.surface_jardin} onChange={(v) => maj({ surface_jardin: v })} />
          <Nombre libelle="Surface du terrain" suffixe="m²" valeur={l.surface_terrain} onChange={(v) => maj({ surface_terrain: v })} />
          <Nombre libelle="Surface de la cave" suffixe="m²" valeur={l.surface_cave} onChange={(v) => maj({ surface_cave: v })} />
          <Nombre libelle="Garages" valeur={l.garages} onChange={(v) => maj({ garages: v })} />
          <Nombre libelle="Places de parking" valeur={l.places_parking} onChange={(v) => maj({ places_parking: v })} />
        </div>
        <div className="lc-grille">
          <Choix libelle="État" valeur={l.etat} options={ETATS} onChange={(v) => maj({ etat: (v || undefined) as InfosLogement["etat"] })} />
          <Nombre libelle="Année des derniers travaux" valeur={l.annee_renovation} onChange={(v) => maj({ annee_renovation: v })} />
          <Choix libelle="Chauffage" valeur={l.chauffage} options={CHAUFFAGES} onChange={(v) => maj({ chauffage: (v || undefined) as InfosLogement["chauffage"] })} />
          <Choix libelle="Cuisine" valeur={l.cuisine} options={CUISINES} onChange={(v) => maj({ cuisine: (v || undefined) as InfosLogement["cuisine"] })} />
        </div>
        <p className="mhint" style={{ marginTop: 10 }}>Énergie du chauffage</p>
        <div className="lc-atouts">
          {ENERGIES.map((e) => {
            const en = l.energies ?? [];
            return (
              <label key={e} className={`lc-atout${en.includes(e) ? " on" : ""}`} style={{ flexDirection: "row", alignItems: "center", cursor: "pointer" }}>
                <input type="checkbox" checked={en.includes(e)} onChange={() => maj({ energies: en.includes(e) ? en.filter((x) => x !== e) : [...en, e] })} /> {e}
              </label>
            );
          })}
        </div>
        <p className="mhint" style={{ marginTop: 10 }}>Diffusion de la chaleur</p>
        <div className="lc-atouts">
          {DIFFUSIONS.map((e) => {
            const en = l.diffusion ?? [];
            return (
              <label key={e} className={`lc-atout${en.includes(e) ? " on" : ""}`} style={{ flexDirection: "row", alignItems: "center", cursor: "pointer" }}>
                <input type="checkbox" checked={en.includes(e)} onChange={() => maj({ diffusion: en.includes(e) ? en.filter((x) => x !== e) : [...en, e] })} /> {e}
              </label>
            );
          })}
        </div>
        {maison ? (
          <>
            <p className="mhint" style={{ marginTop: 10 }}>La maison</p>
            <div className="lc-atouts">
              {coche("plain_pied", "Plain-pied")}
              {coche("sous_sol", "Sous-sol")}
              {coche("veranda", "Véranda")}
              {coche("tennis", "Court de tennis")}
            </div>
          </>
        ) : (
          <>
            <p className="mhint" style={{ marginTop: 10 }}>L&apos;appartement</p>
            <div className="lc-atouts">
              {coche("dernier_etage", "Dernier étage")}
            </div>
          </>
        )}
        <p className="mhint" style={{ marginTop: 10 }}>Équipements</p>
        <div className="lc-atouts">
          {!maison && coche("ascenseur", "Ascenseur")}
          {coche("cave", "Cave")}
          {coche("cuisine_equipee", "Cuisine équipée")}
          {coche("cheminee", "Cheminée")}
          {coche("piscine", "Piscine")}
          {coche("climatisation", "Climatisation")}
          {coche("alarme", "Alarme")}
          {coche("interphone", "Interphone")}
          {coche("digicode", "Digicode")}
          {!maison && coche("gardien", "Gardien")}
          {coche("calme", "Calme")}
          {coche("lumineux", "Lumineux")}
          {coche("meuble", "Vendu meublé")}
          {coche("buanderie", "Buanderie")}
          {coche("wc_separes", "WC séparés")}
          {coche("placards", "Placards")}
          {coche("parquet", "Parquet")}
          {coche("lave_linge", "Lave-linge")}
          {coche("lave_vaisselle", "Lave-vaisselle")}
          {coche("fibre", "Fibre optique")}
          {coche("tv_cable", "Câble TV")}
          {coche("pmr", "Accessible PMR")}
          {coche("monument", "Monument historique")}
          {coche("prestige", "Bien de prestige")}
        </div>
        <p className="mhint" style={{ marginTop: 6 }}>Ce que SeLoger ne prend pas en champ (plain-pied, WC séparés, lave-linge, monument historique, prestige…) part en champ chez Leboncoin, et dans le texte chez les deux. « Possibilité de mitoyenneté » de l&apos;écran SeLoger n&apos;existe pas dans leur format d&apos;échange : il se règle chez eux.</p>
      </div>
      <div className="lc-bloc">
        <Titre>Exposition et vue</Titre>
        <p className="mhint">Le dossier l&apos;imprime sur la page « Le logement ». Cochez l&apos;orientation des pièces principales.</p>
        <div className="lc-atouts">
          {ORIENTATIONS.map((o) => (
            <label key={o} className={`lc-atout${expo.includes(o) ? " on" : ""}`} style={{ flexDirection: "row", alignItems: "center", cursor: "pointer" }}>
              <input type="checkbox" checked={expo.includes(o)}
                onChange={() => maj({ exposition: expo.includes(o) ? expo.filter((x) => x !== o) : [...expo, o] })} /> {o}
            </label>
          ))}
          <label className={`lc-atout${l.traversant ? " on" : ""}`} style={{ flexDirection: "row", alignItems: "center", cursor: "pointer" }}>
            <input type="checkbox" checked={!!l.traversant} onChange={() => maj({ traversant: !l.traversant || undefined })} /> Traversant
          </label>
        </div>
        <div className="lc-grille">
          <Choix libelle="Donne sur" valeur={l.donne_sur} options={DONNE_SUR} onChange={(v) => maj({ donne_sur: v || undefined })} />
          <Texte libelle="Vue" aide="Facultatif : « dégagée sur les toits », « sur le parc »…" valeur={l.vue} onChange={(v) => maj({ vue: v || undefined })} />
        </div>
      </div>
      <div className="lc-bloc">
        <Titre>Écoles et commerces</Titre>
        {quotidien.length ? (
          <>
            <p className="mhint">Ce que le dossier imprimera sous « Au quotidien », d&apos;après le relevé du quartier du {releve!.le.split("-").reverse().join("/")} :</p>
            <table className="lc-quot"><tbody>{quotidien.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
          </>
        ) : (
          <p className="mhint warn">Le quartier n&apos;a pas été relevé : le dossier n&apos;aura pas les écoles ni les commerces.{" "}
            {versEmplacement && <button type="button" className="lnk" onClick={versEmplacement}>Relever le quartier (onglet Emplacement)</button>}</p>
        )}
        <Texte libelle="Un mot sur le quotidien" lignes={3}
          aide="Facultatif, imprimé sous le tableau : « Groupe scolaire au bout de la rue, marché le dimanche place… »."
          valeur={l.quotidien_note} onChange={(v) => maj({ quotidien_note: v || undefined })} />
      </div>
      <BarreEnregistrer modifie={modifie} pending={pending}
        onEnregistrer={() => start(async () => {
          await updateLotCopro(id, { logement: l });
          poser(l); router.refresh();
        })}
        onAnnuler={() => setL(avant())}
        brouillon={{ fiche: id, ecran: "logement", etat: l, base: avant(), restaurer: (v) => setL(v) }} />
    </div>
  );
}

/** Les clés de `emp_commerce` que l'onglet Emplacement enregistre (MAV, 16/12). */
export const CLES_EMPLACEMENT_LOCAL = ["qualite", "passants", "quartier", "secteur_page", "ca_secteur", "ca_secteur_source", "sirene"] as const;
export type EmplacementLocal = Pick<EmplacementCommerce, (typeof CLES_EMPLACEMENT_LOCAL)[number]>;
export const emplacementLocalDe = (im: Record<string, unknown>): EmplacementLocal => {
  const e = emplacementCommerceDe(im);
  return Object.fromEntries(CLES_EMPLACEMENT_LOCAL.filter((k) => e[k] !== undefined).map((k) => [k, e[k]])) as EmplacementLocal;
};

/**
 * Le bloc d'un local commercial dans l'onglet Emplacement : qualité de
 * l'emplacement, passants par semaine (Apur) et relevé du quartier. Pas de
 * barre à lui : c'est celle de l'onglet qui l'enregistre.
 */
export function EmplacementDuLocal({ b, e, maj }: {
  b: BienData;
  e: EmplacementLocal;
  maj: <K extends keyof EmplacementCommerce>(k: K, v: EmplacementCommerce[K]) => void;
}) {
  return (
    <div className="lc">
      <div className="lc-bloc">
        <Titre>L&apos;emplacement du local</Titre>
        <div className="lc-duo">
          <Champ libelle="Qualité de l'emplacement" aide="N° 1 : l'axe le plus passant du quartier. N° 1 bis : une rue adjacente. N° 2 : à l'écart du flux. S'imprime dans « Le local dans sa rue ».">
            <div className="nat-puces">
              {QUALITES_EMPLACEMENT.map((q) => (
                <button key={q} type="button" className={`nat-puce${e.qualite === q ? " on" : ""}`}
                  onClick={() => maj("qualite", e.qualite === q ? undefined : q)}>{q}</button>
              ))}
            </div>
          </Champ>
          <Champ libelle="Passants par semaine" aide="Chiffre du tronçon de rue dans l'atlas de l'Apur (Paris). S'imprime dans « Le local dans sa rue ».">
            <span className="lc-nb">
              <SaisieNombre valeur={e.passants} onChange={(v) => maj("passants", v)} />
              <a className="fadd" href="https://www.apur.org/fr/mobilites-espace-public/usages-espace-public/atlas-frequentation-pietonne-espaces-publics-parisiens" target="_blank" rel="noreferrer">Ouvrir l&apos;atlas de l&apos;Apur</a>
            </span>
          </Champ>
        </div>
      </div>
      <BlocQuartier b={b} e={e} maj={maj} />
    </div>
  );
}

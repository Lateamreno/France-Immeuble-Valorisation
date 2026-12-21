"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PREFIXE, cleBrouillon, ficheDeCle, reprendre, sansEffet, type Brouillon } from "@/lib/brouillons";

/**
 * La mémoire des saisies non enregistrées (MAV, 02/12), dans le navigateur de
 * l'agent : elle survit à un changement d'onglet, de page, et à la fermeture
 * de la fenêtre. Elle ne quitte jamais ce poste — rien n'est envoyé tant que
 * l'agent n'a pas cliqué sur Enregistrer. La règle de reprise est dans
 * lib/brouillons.ts.
 *
 * Le stockage peut manquer (navigation privée, quota) : on fait alors comme
 * avant, sans mémoire, sans jamais bloquer la saisie.
 */

const EVENEMENT = "fi-brouillons";

function stockage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

const prevenir = () => { try { window.dispatchEvent(new Event(EVENEMENT)); } catch { /* rien */ } };

export function lireBrouillon<T>(cle: string): Brouillon<T> | null {
  try {
    const t = stockage()?.getItem(cle);
    return t ? (JSON.parse(t) as Brouillon<T>) : null;
  } catch { return null; }
}

export function ecrireBrouillon<T>(cle: string, b: Brouillon<T>) {
  try {
    const s = stockage();
    if (!s) return;
    const t = JSON.stringify(b);
    if (s.getItem(cle) === t) return;
    s.setItem(cle, t);
    prevenir();
  } catch { /* quota plein : la saisie continue, sans mémoire */ }
}

export function effacerBrouillon(cle: string) {
  try {
    const s = stockage();
    if (!s || s.getItem(cle) === null) return;
    s.removeItem(cle);
    prevenir();
  } catch { /* rien */ }
}

/** Les clés des brouillons d'une fiche (tous écrans confondus). */
function clesDe(fiche: string): string[] {
  const s = stockage();
  if (!s) return [];
  const cles: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k && k.startsWith(PREFIXE) && ficheDeCle(k) === fiche) cles.push(k);
  }
  return cles.sort();
}

function abonner(f: () => void) {
  window.addEventListener(EVENEMENT, f);
  window.addEventListener("storage", f); // un autre onglet du navigateur
  return () => { window.removeEventListener(EVENEMENT, f); window.removeEventListener("storage", f); };
}

/**
 * Les écrans d'une fiche qui ont une saisie non enregistrée : « prix »,
 * « locatif »… Sert à refuser l'édition d'un document tant qu'il en reste
 * (MAV : « on ne peut pas faire d'édition de document si ce n'est pas
 * enregistré »).
 */
export function useBrouillonsDe(fiche: string | null | undefined): string[] {
  const t = useSyncExternalStore(
    abonner,
    () => (fiche ? clesDe(fiche).join("|") : ""),
    () => "",
  );
  return t ? t.split("|").map((k) => k.slice(PREFIXE.length + (fiche?.length ?? 0) + 1)) : [];
}

/** Le nom lisible d'un écran, pour dire à l'agent où est sa saisie. */
export const NOMS_ECRANS: Record<string, string> = {
  prix: "Prix", locatif: "État locatif", technique: "Technique", emplacement: "Emplacement",
  plu: "Parcelles et PLU", descriptif: "Descriptif", copro: "Copropriété", bail: "Bail et locataire",
  commerce: "Le local", local: "Le local", vente: "Suivi de la vente", mandat: "Mandat",
  contact: "Fiche contact", societe: "Fiche société", charges: "Charges",
  "mandat-mandants": "Mandat · mandants", "mandat-objet": "Mandat · objet",
  "mandat-prix": "Mandat · prix", "mandat-conditions": "Mandat · conditions", reglages: "Réglages",
  "estimation-decoupe": "Estimation de découpe", "courriers-locataires": "Courriers aux locataires",
};

export function nomEcran(cle: string): string {
  const base = cle.split(":")[0];
  if (base.startsWith("vente-")) return NOMS_ECRANS.vente;
  return NOMS_ECRANS[base] ?? base;
}

/**
 * Ce qu'un écran donne pour que sa saisie soit gardée : ce qu'il affiche
 * (`etat`), ce qui est enregistré (`base`), et de quoi remettre une saisie
 * (`restaurer`).
 */
export type BrouillonEcran<T> = {
  /** La fiche (immeuble, contact, mandat…) : ses documents attendent l'enregistrement. */
  fiche: string;
  /** L'écran, dans la fiche : « prix », « locatif »… */
  ecran: string;
  etat: T;
  base: T;
  restaurer: (etat: T) => void;
};

/**
 * Garde la saisie d'un écran tant qu'elle n'est ni enregistrée ni annulée,
 * et la remet au retour (MAV, 02/12). L'écran appelle `oublier()` après un
 * enregistrement réussi et à l'annulation. `reprise` dit qu'une saisie
 * laissée là a été remise, et si la fiche a changé ailleurs sur le même point.
 */
export function useBrouillonEcran<T>(b: BrouillonEcran<T> | undefined, modifie: boolean) {
  const cle = b ? cleBrouillon(b.fiche, b.ecran) : null;
  const [reprise, setReprise] = useState<{ le: string; conflit: boolean } | null>(null);
  const pret = useRef<string | null>(null);
  const dernier = useRef(b);
  useEffect(() => { dernier.current = b; });

  /* Au montage : la saisie laissée là, calée sur la fiche telle qu'elle est. */
  useEffect(() => {
    if (!cle) return;
    const ecran = dernier.current!;
    const garde = lireBrouillon<T>(cle);
    if (garde) {
      const r = reprendre(ecran.base, garde);
      if (sansEffet(ecran.base, r.etat)) effacerBrouillon(cle);
      else {
        ecran.restaurer(r.etat);
        setReprise({ le: garde.le, conflit: r.conflit });
      }
    }
    pret.current = cle;
  }, [cle]);

  /* Pendant la saisie : on garde à chaque changement. La base gardée est
     celle du début de la saisie, pas celle du moment. */
  const etatJson = b && modifie ? JSON.stringify(b.etat) : "";
  useEffect(() => {
    if (!cle || pret.current !== cle || !etatJson) return;
    const ecran = dernier.current!;
    const avant = lireBrouillon<T>(cle);
    ecrireBrouillon<T>(cle, { etat: ecran.etat, base: avant?.base ?? ecran.base, le: avant?.le ?? new Date().toISOString() });
  }, [cle, etatJson]);

  return {
    reprise,
    oublier: () => { if (cle) effacerBrouillon(cle); setReprise(null); },
  };
}

/** La phrase de la barre quand une saisie a été reprise. */
export function phraseReprise(r: { le: string; conflit: boolean }): string {
  if (r.conflit) return "Saisie non enregistrée reprise — la fiche a aussi changé ailleurs sur ce point : vérifiez avant d'enregistrer";
  const quand = new Date(r.le).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return `Saisie non enregistrée du ${quand}, reprise`;
}

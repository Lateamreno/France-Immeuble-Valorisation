"use client";

/**
 * La composition d'un lot (MAV, 14/12/26 : « 1 lot c'est un bail et je
 * rajoute de quoi il est composé »). Ses parties s'affichent en lignes de
 * l'état locatif, décalées sous le lot (`lignesParties`,
 * components/lots-editor.tsx) : étage = niveau, n° = lots de copropriété de
 * la partie, type = désignation, au sol = surface, la case du bail = le
 * coefficient, Carrez = la pondérée. La saisie vit dans la ligne (`niveaux`,
 * en JSON) et part avec le bouton Enregistrer du tableau.
 */
import { surfacesDuLot, type NiveauLot } from "@/lib/bo/ponderation";

export const lireComposition = (json: string): NiveauLot[] => {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/** Ce que la composition impose au lot, ou `null` s'il n'en a pas. */
export const surfacesComposees = (niveaux: string) => surfacesDuLot(lireComposition(niveaux));

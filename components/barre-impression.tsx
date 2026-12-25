"use client";

// Barre de l'aperçu du dossier : elle ne s'imprime pas et disparaît du PDF.
import Link from "next/link";
import { useEffect } from "react";
import { nomEcran, useBrouillonsDe } from "@/components/brouillon";

/**
 * MAV, 02/12 : « on ne peut pas faire d'édition de document si ce n'est pas
 * enregistré ». Toute page d'impression (dossier, mandat, avenant, estimation,
 * état locatif) passe par cette barre : tant qu'une saisie de la fiche
 * attend Enregistrer ou Annuler sur ce poste, le document est masqué — à
 * l'écran comme à l'impression — et la page dit où est la saisie.
 *
 * La saisie vit dans le navigateur de l'agent : la fabrication des PDF côté
 * serveur, qui n'a pas de navigateur à lui, n'est pas concernée.
 */
export function BarreImpression({
  retour, children, fiches = [],
}: {
  retour: string;
  children?: React.ReactNode;
  /** L'immeuble, et le mandat s'il y en a un : leurs saisies en attente bloquent le document. */
  fiches?: string[];
}) {
  const a = useBrouillonsDe(fiches[0]);
  const b = useBrouillonsDe(fiches[1]);
  const ecrans = [...new Set([...a, ...b].map(nomEcran))];
  const bloque = ecrans.length > 0;
  useEffect(() => {
    document.body.classList.toggle("doc-bloque-actif", bloque);
    return () => document.body.classList.remove("doc-bloque-actif");
  }, [bloque]);

  return (
    <>
      <div className="dos-bar">
        <Link href={retour}>← Retour à la fiche</Link>
        <span className="sp" />
        <span>{children}</span>
        <button type="button" disabled={bloque} onClick={() => window.print()}>Imprimer / Enregistrer en PDF</button>
      </div>
      {bloque && (
        <div className="doc-bloque" role="alert">
          <div className="doc-bloque-c">
            <b>Ce document attend un enregistrement</b>
            <p>
              Des modifications ne sont pas enregistrées sur ce bien : {ecrans.join(", ")}. Enregistrez-les ou
              annulez-les, puis revenez ici : le document est fait à partir de ce qui est enregistré.
            </p>
            <Link className="savebar-go" href={retour}>Revenir à la fiche</Link>
          </div>
        </div>
      )}
    </>
  );
}

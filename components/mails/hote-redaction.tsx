"use client";

/**
 * Les e-mails flottants, qui survivent à la navigation (MAV, 21/12).
 *
 * « J'étais en train de rédiger l'e-mail pour une offre mais ce dernier s'est
 * fermé ; il faut que le message reste en place même si je bouge sur le BO,
 * pour que je puisse le remplir grâce aux infos du BO — et que je puisse le
 * réduire comme sur Gmail. »
 *
 * La fenêtre vivait dans l'écran qui l'ouvrait (la fiche du bien, la carte
 * d'un contact) : changer de page la démontait, et le texte avec. Elle vit
 * désormais ici, dans la mise en page commune (barre du bas), comme les
 * fenêtres « Contact », « Offre »… : `ouvrirRedaction` la pose, seul « ✕ »
 * ou l'envoi l'enlèvent. Plusieurs peuvent être ouvertes, côte à côte.
 */
import { useEffect, useState } from "react";
import { FenetreRedaction } from "@/components/mails/redaction";

type Props = Parameters<typeof FenetreRedaction>[0];
export type Redaction = Omit<Props, "onClose" | "rang"> & { onClose?: () => void };

const EVT = "bo:rediger";

/** Ouvre une fenêtre d'e-mail flottante, qui reste ouverte d'une page à l'autre. */
export function ouvrirRedaction(r: Redaction) {
  try { window.dispatchEvent(new CustomEvent<Redaction>(EVT, { detail: r })); } catch { /* hors navigateur */ }
}

let compteur = 0;

export function HoteRedactions() {
  const [liste, setListe] = useState<{ cle: number; r: Redaction }[]>([]);
  useEffect(() => {
    const ouvrir = (e: Event) => {
      const r = (e as CustomEvent<Redaction>).detail;
      if (!r) return;
      compteur += 1;
      const cle = compteur;
      setListe((l) => [...l, { cle, r }]);
    };
    window.addEventListener(EVT, ouvrir);
    return () => window.removeEventListener(EVT, ouvrir);
  }, []);
  return (
    <>
      {liste.map(({ cle, r }, i) => (
        <FenetreRedaction
          key={cle} {...r}
          flottante={r.flottante ?? { titre: "Nouveau message" }}
          rang={liste.length - 1 - i}
          onClose={() => { setListe((l) => l.filter((x) => x.cle !== cle)); r.onClose?.(); }}
        />
      ))}
    </>
  );
}

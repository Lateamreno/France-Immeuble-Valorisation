"use client";

// Captures d'écran et impressions du BO : freins pour les comptes autres que
// celui de Marc-Antoine (MAV, 30/11/26 : « bloque les captures d'écran du
// back-office pour les agents autres que moi »).
//
// Un site ne peut PAS interdire une capture : l'outil de capture du système,
// un second écran ou un téléphone lui échappent. Ce composant fait ce qu'un
// navigateur permet, et rien de plus :
//   • l'impression d'un écran sort une page vide (les documents faits pour
//     être imprimés — mandat, dossier, estimation, état locatif — restent
//     imprimables) ;
//   • la touche « Impr. écran » et les raccourcis de capture que le
//     navigateur voit passer masquent l'écran, vident le presse-papiers et
//     laissent une trace au journal ;
//   • en option (éteintes au départ) : un filigrane au nom de la personne, et
//     le masquage de l'écran dès que la fenêtre n'est plus au premier plan.
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { signalerCapture } from "@/lib/bo/garde-actions";

/** Les pages faites pour être imprimées : là, l'impression reste permise. */
const DOCUMENT = /\/(imprimer|apercu)(\/|$)|^\/mandat-essai\//;

export function GardeCaptures({ nom, filigrane, horsFocus }: { nom?: string; filigrane?: boolean; horsFocus?: boolean }) {
  const chemin = usePathname() ?? "";
  const document_ = DOCUMENT.test(chemin);
  const [masque, setMasque] = useState<string | null>(null);
  const [absent, setAbsent] = useState(false);
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* La classe sur <html> porte la règle d'impression (app/globals.css). */
  useEffect(() => {
    const h = document.documentElement;
    h.classList.add("garde");
    h.classList.toggle("garde-doc", document_);
    return () => { h.classList.remove("garde", "garde-doc"); };
  }, [document_]);

  useEffect(() => {
    const masquer = (message: string, quoi: "touche" | "raccourci" | "impression") => {
      setMasque(message);
      if (minuterie.current) clearTimeout(minuterie.current);
      minuterie.current = setTimeout(() => setMasque(null), 3000);
      /* La capture de la touche « Impr. écran » part au presse-papiers : on l'écrase. */
      void navigator.clipboard?.writeText("").catch(() => undefined);
      void signalerCapture(quoi, location.pathname).catch(() => undefined);
    };
    const touche = (e: KeyboardEvent) => {
      if (e.key === "PrintScreen") masquer("Les captures d'écran du back-office sont réservées à la direction.", "touche");
    };
    const raccourci = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      /* Outil de capture de Windows (Win + Maj + S) et de macOS (Cmd + Maj + 3, 4, 5) :
         le système les prend souvent avant le navigateur ; quand il les laisse passer, on masque. */
      if (e.metaKey && e.shiftKey && ["s", "3", "4", "5"].includes(k)) masquer("Les captures d'écran du back-office sont réservées à la direction.", "raccourci");
      if ((e.ctrlKey || e.metaKey) && k === "p" && !DOCUMENT.test(location.pathname)) {
        e.preventDefault();
        masquer("L'impression des écrans du back-office est réservée à la direction.", "impression");
      }
    };
    const perdu = () => setAbsent(true);
    const revenu = () => setAbsent(false);
    window.addEventListener("keyup", touche);
    window.addEventListener("keydown", raccourci);
    if (horsFocus) { window.addEventListener("blur", perdu); window.addEventListener("focus", revenu); }
    return () => {
      window.removeEventListener("keyup", touche);
      window.removeEventListener("keydown", raccourci);
      window.removeEventListener("blur", perdu);
      window.removeEventListener("focus", revenu);
      if (minuterie.current) clearTimeout(minuterie.current);
    };
  }, [horsFocus]);

  const jour = new Date().toLocaleDateString("fr-FR");
  const texte = `${nom ?? "France Immeuble"} · ${jour}`.replace(/[<>&"']/g, "");
  const motif = `url("data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='420' height='240'><text x='20' y='130' transform='rotate(-24 210 120)' font-family='Arial, sans-serif' font-size='17' fill='#808080'>${texte}</text></svg>`,
  )}")`;

  return (
    <>
      {filigrane && !document_ && <div className="garde-filigrane" aria-hidden style={{ backgroundImage: motif }} />}
      {(masque || (horsFocus && absent && !document_)) && (
        <div className="garde-masque" role="status">
          <b>{masque ?? "Écran masqué"}</b>
          {!masque && <span>Le back-office se masque quand sa fenêtre n&apos;est plus au premier plan. Cliquez ici pour le retrouver.</span>}
        </div>
      )}
    </>
  );
}

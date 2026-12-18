import Link from "next/link";
import { redirect } from "next/navigation";
import { getBien, getMandat, getOperation } from "@/lib/bubble/server";
import { BienFiche } from "@/components/bien-fiche";
import { MandatFiche } from "@/components/mandat-fiche";
import { lireReglages } from "@/lib/bo/reglages";
import { verrou } from "@/lib/mandat";

export const dynamic = "force-dynamic";
// Génération du PDF : Chromium met quelques secondes à démarrer à froid.
export const maxDuration = 60;

/**
 * Le mandat est une PAGE DE LA FICHE, pas une modale (retour #100).
 *
 * On perdait le rail de droite en ouvrant un mandat : impossible d'aller
 * vérifier l'état locatif ou une photo sans tout fermer. Même montage que
 * l'estimation en cours — l'écran occupe toute la largeur, le rail reste.
 */
export default async function MandatDansFiche({
  params, searchParams,
}: {
  params: Promise<{ id: string; mid: string }>;
  searchParams: Promise<{ avenant?: string }>;
}) {
  const { id, mid } = await params;
  const { avenant } = await searchParams;
  const [b, d] = await Promise.all([
    getBien(id).catch(() => null),
    getMandat(mid).catch(() => null),
  ]);
  if (!b || !d) {
    return (
      <div style={{ padding: 40 }}>
        Mandat introuvable. <Link href={`/bien/${id}`}>← Retour à la fiche</Link>
      </div>
    );
  }
  /* Une délégation de mandat n'a pas de fiche de rédaction : elle se lit et se
     corrige dans l'onglet Mandats de la fiche (MAV, 10/11). */
  if (d.m.delegation === true || String(d.m.Type ?? "") === "Délégation") redirect(`/bien/${id}?ecran=mandats`);
  const operation = await getOperation(id).catch(() => null);
  /* Le barème vient des Réglages de l'agence : sans ça, l'écran de réglage
     serait décoratif et le mandat continuerait sur les valeurs du code. */
  const { bareme } = await lireReglages();

  return (
    <BienFiche
      b={b}
      operation={operation}
      contenu={<MandatFiche d={d} bareme={bareme} ouvrirAvenant={avenant === "1"} />}
      contenuLabel={`Mandat ${d.m.numero ? `n° ${d.m.numero}` : "en cours"}`}
      contenuIcone="mandat"
      /* Retour #583 : un mandat signé (ou annulé, expiré) n'a plus rien à
         « reprendre » — pas de bandeau « laissée ouverte » pour lui. */
      contenuFige={verrou(d.m) !== null}
      /* L'identifiant demandé : sans lui, cliquer sur un autre mandat changeait
         l'adresse sans rouvrir l'écran (retour #137). */
      cleEcran={`mandat:${mid}`}
    />
  );
}

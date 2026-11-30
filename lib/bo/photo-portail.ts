import "server-only";
import { createElement as h } from "react";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { POPPINS_500, POPPINS_700 } from "./polices-etiquette";

// La première photo d'une annonce Leboncoin ou SeLoger, avec le rendement
// écrit dessus (MAV, 30/11/26 : « en clair, sans être trop grosse »).
//
// L'étiquette est dessinée à part, en vectoriel, avec la police de la maison
// embarquée — sur les serveurs de Vercel il n'y a aucune police du système, et
// un texte dessiné avec elles sortirait en carrés vides. Elle est ensuite
// posée sur la photo. L'original n'est jamais modifié : c'est une copie.

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

/** Largeur de la photo envoyée aux portails : nette en plein écran, légère à charger. */
const LARGEUR = 1600;

export type Etiquette = { libelle: string; valeur: string };

/**
 * Les octets d'une photo du BO, depuis l'adresse que porte la charge utile
 * (`/api/photo?s=<chemin du seau>` ou `/api/photo?u=<adresse d'origine>`).
 */
export async function octetsPhoto(url: string): Promise<Buffer | null> {
  const q = new URL(url, "https://bo.invalid").searchParams;
  const chemin = q.get("s");
  const directe = q.get("u") ?? (/^https:\/\//.test(url) ? url : null);
  const cible = chemin ? `${SB_URL}/storage/v1/object/bo-files/${chemin}` : directe;
  if (!cible || !/^https:\/\//.test(cible)) return null;
  const jetonBubble = process.env.BUBBLE_API_TOKEN;
  const res = await fetch(cible, {
    headers: chemin && SB_KEY ? { Authorization: `Bearer ${SB_KEY}` }
      : jetonBubble && new URL(cible).hostname === "vente.france-immeuble.fr" ? { Authorization: `Bearer ${jetonBubble}` } : {},
    redirect: "follow",
    cache: "no-store",
  }).catch(() => null);
  return res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

const police = (b64: string) => { const b = Buffer.from(b64, "base64"); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

/**
 * L'étiquette seule, sur fond transparent, à la taille de la photo.
 * En bas à gauche : c'est le coin que les portails laissent libre (leurs
 * propres pastilles — « Pro », nombre de photos, cœur — sont en haut et à droite).
 */
async function calque(largeur: number, hauteur: number, e: Etiquette): Promise<Buffer> {
  /* Tout se règle sur le petit côté : l'étiquette garde la même présence sur
     une photo en portrait que sur une photo en paysage. Sa hauteur fait
     environ 10 % de ce côté. */
  const u = Math.min(largeur, hauteur) / 100;
  const marge = Math.round(u * 3.2);
  const image = new ImageResponse(
    h("div", { style: { width: "100%", height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "flex-start", padding: marge } },
      h("div", {
        style: {
          display: "flex", alignItems: "center", gap: Math.round(u * 1.6),
          background: "rgba(24, 30, 38, 0.86)", borderRadius: Math.round(u * 1.3),
          borderLeft: `${Math.max(3, Math.round(u * 0.7))}px solid #c9a646`,
          padding: `${Math.round(u * 1.5)}px ${Math.round(u * 2.4)}px ${Math.round(u * 1.5)}px ${Math.round(u * 2)}px`,
        },
      },
        h("div", { style: { display: "flex", fontFamily: "Poppins", fontWeight: 500, fontSize: Math.round(u * 2.7), letterSpacing: u * 0.12, color: "#e9dfc2", textTransform: "uppercase" } }, e.libelle),
        h("div", { style: { display: "flex", fontFamily: "Poppins", fontWeight: 700, fontSize: Math.round(u * 5.6), color: "#ffffff", lineHeight: 1 } }, e.valeur),
      ),
    ),
    {
      width: largeur, height: hauteur,
      fonts: [
        { name: "Poppins", data: police(POPPINS_500), weight: 500, style: "normal" },
        { name: "Poppins", data: police(POPPINS_700), weight: 700, style: "normal" },
      ],
    },
  );
  return Buffer.from(await image.arrayBuffer());
}

/** La photo ramenée à 1600 px de large, en JPEG, avec l'étiquette si on en donne une. */
export async function photoEtiquetee(source: Buffer, e?: Etiquette): Promise<Buffer> {
  const base = await sharp(source, { failOn: "none" }).rotate().resize({ width: LARGEUR, withoutEnlargement: true })
    .jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true });
  if (!e) return base.data;
  const dessus = await calque(base.info.width, base.info.height, e);
  return sharp(base.data).composite([{ input: dessus, top: 0, left: 0 }]).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
}

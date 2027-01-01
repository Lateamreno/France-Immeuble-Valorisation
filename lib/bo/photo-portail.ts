import "server-only";
import { createElement as h } from "react";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { INTER_600, INTER_800, LOGO_FI_PNG, LOGO_FI_RATIO } from "./etiquette-medias";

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

/** `cadre` : la proportion que le portail garde de la photo (SeLoger 4:3, mesuré le
 *  15/12 ; 1 = carré, le cas le plus serré). Logo et pastille restent dedans. */
export type Etiquette = { libelle: string; valeur: string; cadre?: number };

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
 * Le calque de la première photo — choix R2 de MAV (15/12) : le logo France
 * Immeuble en haut à gauche, à la place où SeLoger pose celui des agences, et
 * une gélule noire « Rendement 9 % » en haut à droite, du style de « 1 / 9 ».
 * Tout se place dans la partie que le portail garde : SeLoger recadre au
 * centre en 4:3 sur toute la hauteur (mesuré sur une vignette Orpi) ; marges
 * de 4,5 % du bord et 5,6 % du haut, comme le logo Orpi.
 */
async function calque(largeur: number, hauteur: number, e: Etiquette): Promise<Buffer> {
  const r = e.cadre && e.cadre > 0 ? e.cadre : 1;
  const zw = largeur / hauteur > r ? hauteur * r : largeur;
  const zh = largeur / hauteur > r ? hauteur : largeur / r;
  const zx = (largeur - zw) / 2, zy = (hauteur - zh) / 2;
  const mx = zw * 0.045, my = zh * 0.056;
  const hLogo = zh * 0.06, hPill = zh * 0.085, fs = hPill * 0.48;
  const abs = (style: Record<string, unknown>, ...k: ReturnType<typeof h>[]) => h("div", { style: { position: "absolute", display: "flex", ...style } }, ...k);
  const image = new ImageResponse(
    h("div", { style: { width: largeur, height: hauteur, display: "flex", position: "relative" } },
      abs({ left: zx + mx, top: zy + my, background: "#fff", borderRadius: zh * 0.022, padding: `${zh * 0.022}px ${zh * 0.03}px`, boxShadow: "0 1px 6px rgba(0,0,0,.25)" },
        h("img", { src: `data:image/png;base64,${LOGO_FI_PNG}`, height: hLogo, width: hLogo * LOGO_FI_RATIO })),
      abs({ right: largeur - (zx + zw - mx), top: zy + my, height: hPill, alignItems: "center", gap: fs * 0.35, background: "rgba(26,26,26,.88)", borderRadius: hPill / 2, padding: `0 ${hPill * 0.42}px`, boxShadow: "0 1px 6px rgba(0,0,0,.25)" },
        h("div", { style: { display: "flex", fontFamily: "Inter", fontWeight: 600, fontSize: fs, color: "#fff" } }, e.libelle),
        h("div", { style: { display: "flex", fontFamily: "Inter", fontWeight: 800, fontSize: fs * 1.08, color: "#fff" } }, e.valeur)),
    ),
    {
      width: largeur, height: hauteur,
      fonts: [
        { name: "Inter", data: police(INTER_600), weight: 600, style: "normal" },
        { name: "Inter", data: police(INTER_800), weight: 800, style: "normal" },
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

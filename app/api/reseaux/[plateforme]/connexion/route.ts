import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { estMav } from "@/lib/auth/comptes";
import { adresseRetour, cookieEtat, type Plateforme } from "@/lib/bo/reseaux-connexion";
import { clientMeta, urlAutorisation as urlMeta } from "@/lib/bo/reseaux-meta";
import { clientLinkedin, urlAutorisation as urlLinkedin } from "@/lib/bo/reseaux-linkedin";

export const dynamic = "force-dynamic";

/**
 * « Connecter Facebook et Instagram » / « Connecter LinkedIn » (Réglages ›
 * Réseaux sociaux) : à MAV seul. Un jeton aléatoire, gardé en cookie, prouve
 * au retour que c'est bien ce BO qui a lancé la demande. `?page=` choisit la
 * page Facebook quand le compte en administre plusieurs.
 */
export async function GET(req: Request, ctx: { params: Promise<{ plateforme: string }> }) {
  const u = new URL(req.url);
  const origine = u.origin;
  const { plateforme } = await ctx.params;
  if (plateforme !== "meta" && plateforme !== "linkedin") return NextResponse.redirect(`${origine}/reglages`);
  const p = plateforme as Plateforme;
  if (!(await estMav())) return NextResponse.redirect(`${origine}/`);
  const client = p === "meta" ? clientMeta() : clientLinkedin();
  if (!client) return NextResponse.redirect(`${origine}/reglages?reseaux=${p}_client_absent#reseaux`);
  const etat = randomBytes(24).toString("base64url");
  const page = u.searchParams.get("page")?.replace(/\D/g, "") ?? "";
  const url = p === "meta" ? urlMeta(client, adresseRetour(origine, p), etat) : urlLinkedin(client, adresseRetour(origine, p), etat);
  const res = NextResponse.redirect(url);
  res.cookies.set(cookieEtat(p), `${etat}.${page}`, {
    httpOnly: true, secure: origine.startsWith("https"), sameSite: "lax", path: `/api/reseaux/${p}`, maxAge: 600,
  });
  return res;
}

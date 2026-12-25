import { NextResponse } from "next/server";
import { compteCourant, estMav } from "@/lib/auth/comptes";
import { adresseRetour, cookieEtat, enregistrerConnexion, type Plateforme } from "@/lib/bo/reseaux-connexion";
import { clientMeta, connecterMeta } from "@/lib/bo/reseaux-meta";
import { clientLinkedin, connecterLinkedin } from "@/lib/bo/reseaux-linkedin";

export const dynamic = "force-dynamic";

/** Le retour de Meta ou de LinkedIn après « Connecter ». */
export async function GET(req: Request, ctx: { params: Promise<{ plateforme: string }> }) {
  const u = new URL(req.url);
  const origine = u.origin;
  const { plateforme } = await ctx.params;
  if (plateforme !== "meta" && plateforme !== "linkedin") return NextResponse.redirect(`${origine}/reglages`);
  const p = plateforme as Plateforme;
  const vers = (motif: string, detail?: string) => {
    const d = detail ? `&detail=${encodeURIComponent(detail.slice(0, 220))}` : "";
    const res = NextResponse.redirect(`${origine}/reglages?reseaux=${encodeURIComponent(`${p}_${motif}`)}${d}#reseaux`);
    res.cookies.delete({ name: cookieEtat(p), path: `/api/reseaux/${p}` });
    return res;
  };
  if (!(await estMav())) return NextResponse.redirect(`${origine}/`);
  if (u.searchParams.get("error")) return vers(/denied|cancel/i.test(u.searchParams.get("error") ?? "") ? "refuse" : "erreur");
  const cookie = req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${cookieEtat(p)}=([^;]+)`))?.[1] ?? "";
  const [attendu, page] = decodeURIComponent(cookie).split(".");
  if (!attendu || attendu !== u.searchParams.get("state")) return vers("etat");
  const code = u.searchParams.get("code");
  if (!code) return vers("erreur");
  const moi = await compteCourant();
  try {
    if (p === "meta") {
      const client = clientMeta();
      if (!client) return vers("client_absent");
      const r = await connecterMeta(client, code, adresseRetour(origine, p), page || undefined);
      await enregistrerConnexion(p, r.jeton, r.compte, null, moi?.email ?? null);
    } else {
      const client = clientLinkedin();
      if (!client) return vers("client_absent");
      const r = await connecterLinkedin(client, code, adresseRetour(origine, p));
      await enregistrerConnexion(p, r.jeton, { organisation: client.organisation }, r.expireLe, moi?.email ?? null);
    }
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    console.error(`[reseaux/${p}/retour]`, m);
    return vers("erreur", m);
  }
  return vers("connecte");
}

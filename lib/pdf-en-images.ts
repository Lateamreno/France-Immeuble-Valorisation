// Les pages d'un PDF, rendues en images dans le navigateur (MAV, 11/12 : les
// plans arrivent souvent en PDF ; « chaque page devient un plan »).
//
// Le rendu se fait ici, pas sur le serveur : le navigateur a ce qu'il faut
// pour dessiner une page (la bibliothèque `unpdf`, déjà utilisée pour lire les
// règlements de PLU, et un canvas), alors que le serveur n'a pas de canvas.
// Chaque page sort en JPEG sur fond blanc, au plus `cote` pixels de côté.

/** Au-delà, un PDF n'est pas un jeu de plans : on s'arrête et on le dit. */
export const PAGES_MAX = 40;

export async function pagesPdfEnImages(
  f: File,
  cote = 3000,
  surPage?: (fait: number, total: number) => void,
): Promise<File[]> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(await f.arrayBuffer()));
  const total = Math.min(pdf.numPages, PAGES_MAX);
  const nom = f.name.replace(/\.pdf$/i, "");
  const out: File[] = [];
  for (let n = 1; n <= total; n++) {
    const page = await pdf.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const scale = cote / Math.max(base.width, base.height);
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Le navigateur ne sait pas dessiner la page.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
    if (!blob) throw new Error(`Page ${n} : image impossible.`);
    out.push(new File([blob], `${nom}-p${n}.jpg`, { type: "image/jpeg" }));
    page.cleanup();
    surPage?.(n, total);
  }
  await pdf.cleanup();
  return out;
}

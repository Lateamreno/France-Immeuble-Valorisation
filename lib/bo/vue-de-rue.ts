/**
 * L'adresse Street View d'un bien (retour #670), pure et testée : placée sur
 * la prise de vue la plus proche et tournée vers la façade.
 */

/** Le cap, en degrés depuis le nord, pour regarder de `a` vers `b`. */
export function capVers(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return Math.round(((Math.atan2(y, x) / r) + 360) % 360);
}

export function urlVueDeRue(o: {
  point?: { lat: number; lng: number };
  pano?: { lat: number; lng: number; id?: string };
  adresse?: string;
}): string | undefined {
  if (o.pano && o.point) {
    const cap = capVers(o.pano, o.point);
    return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${o.pano.lat},${o.pano.lng}&heading=${cap}`
      + (o.pano.id ? `&pano=${encodeURIComponent(o.pano.id)}` : "");
  }
  if (o.point) return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${o.point.lat},${o.point.lng}`;
  const a = (o.adresse ?? "").trim();
  return a ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a)}` : undefined;
}

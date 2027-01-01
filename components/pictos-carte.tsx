// Les pictos de la carte de la page Emplacement (MAV, 16/12), partagés entre
// le dossier et l'onglet Emplacement du BO (« que les pictos s'affichent dans
// le BO aussi »). Du JSX pur, sans état : utilisable côté serveur et client.
import type { SortePoint } from "@/lib/bo/quartier";

const BLEU = "#1c3f94";
export const COULEUR_POINT: Record<string, string> = {
  resto: "#ee7d14", supermarche: "#e0457b", epicerie: "#e0457b", bouche: "#7b3fbf", boutique: "#2f6fd6",
  pharmacie: "#2e9e4f", banque: "#0e8f99", poste: "#f2b705", ecole_prim: "#c0392b", ecole_sec: "#34495e", ecole_sup: "#111111",
};
export const COULEUR_SECTEUR: Record<string, string> = { restaurant: "#f08a24", cafe: "#2f7fd8", bar: "#8e44ad", rapide: "#2ea84f" };
const Lettre = ({ fond, bord, encre, txt, taille = 12 }: { fond: string; bord?: string; encre: string; txt: string; taille?: number }) => (
  <svg viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="10.5" fill={fond} stroke={bord ?? "#fff"} strokeWidth="1.8" />
    <text x="12" y="12" dy=".36em" textAnchor="middle" fontSize={taille} fontWeight="800" fill={encre} fontFamily="Arial, Helvetica, sans-serif">{txt}</text>
  </svg>
);
export const Point = ({ fond, children }: { fond: string; children?: React.ReactNode }) => (
  <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill={fond} stroke="#fff" strokeWidth="2.6" />{children}</svg>
);
const CADDIE = <g fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M6.2 8h1.9l1.9 6.6h5.6l1.5-4.7h-8" /><circle cx="10.6" cy="16.8" r=".9" fill="#fff" /><circle cx="15" cy="16.8" r=".9" fill="#fff" /></g>;
const BUS = <g><rect x="7.2" y="6.4" width="9.6" height="9.6" rx="2" fill="#fff" /><rect x="8.6" y="8" width="6.8" height="3.2" rx=".5" fill="#2f3038" /><circle cx="9.6" cy="13.6" r=".9" fill="#2f3038" /><circle cx="14.4" cy="13.6" r=".9" fill="#2f3038" /><rect x="8" y="16" width="2" height="1.8" rx=".4" fill="#fff" /><rect x="14" y="16" width="2" height="1.8" rx=".4" fill="#fff" /></g>;
const TRAIN = <g fill={BLEU}><path d="M9 5.6h6a2.2 2.2 0 0 1 2.2 2.2v6.4a2 2 0 0 1-2 2H8.8a2 2 0 0 1-2-2V7.8A2.2 2.2 0 0 1 9 5.6z" /><rect x="8.4" y="7.4" width="7.2" height="3.4" rx=".6" fill="#fff" /><circle cx="9.6" cy="13.4" r=".95" fill="#fff" /><circle cx="14.4" cy="13.4" r=".95" fill="#fff" /><path d="M9.4 16.2 8 18.6M14.6 16.2l1.4 2.4" stroke={BLEU} strokeWidth="1.3" strokeLinecap="round" /></g>;
export const PICTO_POINT: Record<SortePoint | "autre", React.ReactNode> = {
  autre: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.5" fill="#6b6c76" stroke="#fff" strokeWidth="1.8" /><path d="M12 6.8l1.6 3.3 3.6.5-2.6 2.5.6 3.6-3.2-1.7-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z" fill="#fff" /></svg>,
  metro: <Lettre fond="#fff" bord={BLEU} encre={BLEU} txt="M" taille={14} />,
  rer: <Lettre fond="#fff" bord={BLEU} encre={BLEU} txt="RER" taille={7.5} />,
  /* Un train vu de face : toutes les gares qui ne sont pas du RER (MAV, 16/12). */
  train: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.5" fill="#fff" stroke={BLEU} strokeWidth="1.8" />{TRAIN}</svg>,
  tram: <Lettre fond="#fff" bord={BLEU} encre={BLEU} txt="T" taille={14} />,
  bus: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.5" fill="#2f3038" stroke="#fff" strokeWidth="1.8" />{BUS}</svg>,
  parking: <Lettre fond="#1f5bb8" encre="#fff" txt="P" taille={14} />,
  supermarche: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.5" fill={COULEUR_POINT.supermarche} stroke="#fff" strokeWidth="1.8" />{CADDIE}</svg>,
  pharmacie: <Point fond={COULEUR_POINT.pharmacie}><path d="M12 7.6v8.8M7.6 12h8.8" stroke="#fff" strokeWidth="2.6" /></Point>,
  banque: <Point fond={COULEUR_POINT.banque}><text x="12" y="12" dy=".36em" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff" fontFamily="Arial, Helvetica, sans-serif">€</text></Point>,
  poste: <Point fond={COULEUR_POINT.poste}><path d="M7.8 9h8.4v6.2H7.8zM7.8 9.3l4.2 3.2 4.2-3.2" fill="none" stroke="#5a4200" strokeWidth="1.3" /></Point>,
  restaurant: <Point fond={COULEUR_POINT.resto} />,
  cafe: <Point fond={COULEUR_POINT.resto} />,
  bar: <Point fond={COULEUR_POINT.resto} />,
  rapide: <Point fond={COULEUR_POINT.resto} />,
  epicerie: <Point fond={COULEUR_POINT.epicerie} />,
  bouche: <Point fond={COULEUR_POINT.bouche} />,
  boutique: <Point fond={COULEUR_POINT.boutique} />,
  ecole_prim: <Lettre fond={COULEUR_POINT.ecole_prim} encre="#fff" txt="É" taille={12} />,
  ecole_sec: <Lettre fond={COULEUR_POINT.ecole_sec} encre="#fff" txt="C" taille={12} />,
  ecole_sup: <Lettre fond={COULEUR_POINT.ecole_sup} encre="#fff" txt="U" taille={12} />,
};
/** Le picto d'une sorte de point, pour la liste « À pied » et le BO. */
export const pictoPoint = (t: SortePoint | "autre") => PICTO_POINT[t];
/** Le picto d'un groupe de la légende. */
export const PICTO_GROUPE: Record<string, React.ReactNode> = {
  resto: PICTO_POINT.restaurant, supermarche: PICTO_POINT.supermarche, epicerie: PICTO_POINT.epicerie, bouche: PICTO_POINT.bouche,
  boutique: PICTO_POINT.boutique, pharmacie: PICTO_POINT.pharmacie, banque: PICTO_POINT.banque, poste: PICTO_POINT.poste,
  ecole_prim: PICTO_POINT.ecole_prim, ecole_sec: PICTO_POINT.ecole_sec, ecole_sup: PICTO_POINT.ecole_sup,
};
export const PETITS = new Set<SortePoint>(["restaurant", "cafe", "bar", "rapide", "epicerie", "bouche", "boutique", "pharmacie", "banque", "poste"]);
/** Le pion du bien, celui des maquettes : anthracite, point or. */
/* Le pion du bien : la forme classique d'un repère Google Maps, aux couleurs
   de France Immeuble (MAV, 16/12 : « un picto classique genre Google Maps,
   juste avec la couleur France Immeuble »). La pointe est en bas, au centre. */
export const PionBien = () => (
  <svg viewBox="0 0 27 43"><path d="M13.5 1.2C6.7 1.2 1.2 6.7 1.2 13.5c0 9.3 12.3 27.8 12.3 27.8S25.8 22.8 25.8 13.5C25.8 6.7 20.3 1.2 13.5 1.2z" fill="#b99b63" stroke="#7d6334" strokeWidth="1.6" /><circle cx="13.5" cy="13.5" r="4.6" fill="#2f3038" /></svg>
);


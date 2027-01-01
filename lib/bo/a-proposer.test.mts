import { mandatsParImmeuble, pourquoiPasProposable, proposable } from "./a-proposer.ts";

let ko = 0;
const ok = (c: boolean, q: string) => { if (!c) ko++; console.log(`${c ? "✓" : "✗"} ${q}`); };
const auj = new Date("2026-12-08T10:00:00Z");
const enCours = { Type: "Vente", Statut: "En cours", date_fin: "2027-05-01" };

ok(proposable({ Statut: "6 - Commercialisé (all)", standby_Statut: "Traité" }, [enCours], auj), "commercialisé, traité, mandat en cours : se propose");
ok(proposable({ Statut: "5 - Commercialisé (A/B)" }, [{ Type: "Délégation", Statut: "En cours" }], auj), "délégation en cours sans fin : se propose");
ok(pourquoiPasProposable({ Statut: "7 - Sous offre" }, [enCours], auj) === "sous offre ou plus loin", "sous offre (Corbeil-Essonnes) : non");
ok(pourquoiPasProposable({ Statut: "6 - Commercialisé (all)" }, [{ Type: "Vente", Statut: "Expiré", date_fin: "2026-10-07" }], auj) === "pas de mandat en cours", "mandat expiré (Verneuil) : non");
ok(pourquoiPasProposable({ Statut: "6 - Commercialisé (all)" }, [{ Type: "Vente", Statut: "En cours", date_fin: "2026-12-01" }], auj) === "pas de mandat en cours", "mandat en cours mais échu : non");
ok(pourquoiPasProposable({ Statut: "6 - Commercialisé (all)", standby_Statut: "En attente" }, [enCours], auj) === "en attente", "en attente (Drancy) : non");
ok(pourquoiPasProposable({ Statut: "6 - Commercialisé (all)" }, [{ Type: "Vente", Statut: "Attente signature" }], auj) === "pas de mandat en cours", "mandat pas encore signé : non");
ok(pourquoiPasProposable({ Statut: "6 - Commercialisé (all)" }, [{ Type: "Recherche", Statut: "En cours" }], auj) === "pas de mandat en cours", "mandat de recherche : ne compte pas");
ok(pourquoiPasProposable({ Statut: "4 - OK pour vendre" }, [enCours], auj) === "pas encore commercialisé", "statut 4 : non");
ok(proposable({ Statut: "6 - Commercialisé (all)" }, [{ Type: "Vente", Statut: "Annulé" }, enCours], auj), "un annulé et un en cours : se propose");
ok(proposable({ Statut: "6 - Commercialisé (all)" }, [{ Type: "Vente", Statut: "En cours", date_fin: "2026-12-08T00:00:00Z" }], auj), "mandat qui finit aujourd'hui : encore valable");

const parIm = mandatsParImmeuble([{ IMMEUBLEs: ["a", "b"], Statut: "En cours" }, { IMMEUBLE: "c" }]);
ok(parIm.get("a")?.length === 1 && parIm.get("b")?.length === 1 && parIm.get("c")?.length === 1, "mandats rangés par immeuble, liste ou référence seule");

if (ko) { console.error(`${ko} échec(s)`); process.exit(1); }

// ============================================================
// 🏰 carcassonne-coach — enregistrement d'un fichier (bouton 💾)
// ============================================================
// Module partagé par content-script.js et les tests (node --test) : le document,
// la fenêtre et le relais vers la page principale sont passés en paramètres.
//
// Pourquoi l'ancien téléchargement naviguait (« Page not found: <uuid>.js ») :
// le lien <a href="blob:…" download> était ajouté à la page, puis cliqué. Le clic
// remontait jusqu'au document de BGA, dont le routeur intercepte les clics sur les
// liens : il annulait le téléchargement et chargeait la « page » nommée d'après la
// fin de l'adresse du Blob. Ici, le lien n'est JAMAIS inséré dans la page : un clic
// sur un élément détaché ne passe par aucun écouteur de BGA (la spécification HTML
// permet le téléchargement depuis un lien détaché ; FileSaver.js fait de même), et
// l'adresse de la page n'est jamais modifiée.
//
// Où se fait le téléchargement :
//   • page principale (/archive/replay/…, /<jeu>?table=…) : directement ;
//   • cadre intérieur (/tablereplay) : le fichier est confié, via le script
//     d'arrière-plan, au script de la page principale (un cadre « sandbox » peut
//     bloquer les téléchargements sans rien dire) ;
//   • si ce relais échoue : copie dans le presse-papiers (le résultat le dit).
// Aucune permission supplémentaire (ni « downloads » ni « clipboardWrite ») : la
// copie se fait pendant le clic de l'utilisateur.
// ============================================================
(function (root) {
  "use strict";

  // Télécharge text sous le nom filename, sans insérer d'élément dans la page.
  function downloadText(doc, win, text, filename, type = "application/json") {
    const blob = new win.Blob([text], { type });
    const url = win.URL.createObjectURL(blob);
    const a = doc.createElement("a");       // détaché : BGA ne voit pas le clic
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    a.click();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 60000);
  }

  // Copie text dans le presse-papiers. Renvoie true si la copie a réussi.
  async function copyText(doc, win, text) {
    const nav = win.navigator;
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === "function") {
      try { await nav.clipboard.writeText(text); return true; } catch (e) { /* repli ci-dessous */ }
    }
    // Repli : zone de texte temporaire (jamais un lien), commande « copier »
    try {
      const ta = doc.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
      (doc.body || doc.documentElement).appendChild(ta);
      ta.select();
      const ok = !!(doc.execCommand && doc.execCommand("copy"));
      ta.remove();
      return ok;
    } catch (e) {
      return false;
    }
  }

  // Enregistre le fichier depuis le cadre courant.
  //   inFrame : true dans un cadre intérieur (window !== window.top)
  //   relay   : async ({ text, filename }) → { ok, error? } (page principale)
  //   clipboard : false pour l'export automatique (pas de clic : on ne touche pas
  //               au presse-papiers de l'utilisateur)
  // Renvoie { ok: true, how: "download" | "relay" | "clipboard" }
  //      ou { ok: false, error }.
  async function saveFile({ doc, win, inFrame, relay, text, filename, clipboard = true }) {
    if (!inFrame) {
      try {
        downloadText(doc, win, text, filename);
        return { ok: true, how: "download" };
      } catch (e) {
        if (clipboard && await copyText(doc, win, text)) return { ok: true, how: "clipboard" };
        return { ok: false, error: (e && e.message) || String(e) };
      }
    }
    let why = "";
    if (relay) {
      try {
        const r = await relay({ text, filename });
        if (r && r.ok) return { ok: true, how: "relay" };
        why = (r && r.error) || "?";
      } catch (e) {
        why = (e && e.message) || String(e);
      }
    }
    if (clipboard && await copyText(doc, win, text)) return { ok: true, how: "clipboard", why };
    return { ok: false, error: why || "?" };
  }

  const API = { downloadText, copyText, saveFile };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.CarcTelechargement = API;
})(typeof globalThis !== "undefined" ? globalThis : this);

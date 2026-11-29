// Tests du bouton 💾 (telechargement.js) : un clic ne doit JAMAIS changer l'adresse
// de la page.   Lancer : node --test tests/telechargement.test.js
//
// Faux DOM minimal, fidèle sur ce qui compte ici : propagation d'un clic (capture
// depuis la fenêtre, cible, remontée), puis action par défaut d'un lien (télécharger
// si « download » et adresse blob:, sinon naviguer). La page simule le routeur de
// BGA : un écouteur sur la fenêtre qui intercepte tout clic sur un lien et navigue
// vers « /<fin de l'adresse>.js » (d'où « Page not found: <uuid>.js »).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const TL = require("../telechargement.js");

class FakeEvent {
  constructor(type) { this.type = type; this.defaultPrevented = false; this.stopped = false; }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
}

class FakeTarget {
  constructor() { this.listeners = []; }
  addEventListener(type, fn, capture = false) {
    this.listeners.push({ type, fn, capture: !!(capture && (capture === true || capture.capture)) });
  }
  fire(ev, phase) {
    for (const l of this.listeners) {
      if (l.type !== ev.type) continue;
      if (phase === "capture" && !l.capture) continue;
      if (phase === "bubble" && l.capture) continue;
      l.fn.call(this, ev);
    }
  }
}

class FakeElement extends FakeTarget {
  constructor(page, tag) {
    super();
    this.page = page; this.tagName = tag.toUpperCase(); this.parentNode = null;
    this.children = []; this.style = {}; this.attrs = {}; this.value = "";
  }
  appendChild(c) { c.parentNode = this; this.children.push(c); this.page.inserted.push(c); return c; }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter(c => c !== this);
    this.parentNode = null;
  }
  setAttribute(k, v) { this.attrs[k] = v; }
  select() { this.page.selection = this.value; }
  get isConnected() {
    let n = this;
    while (n.parentNode) n = n.parentNode;
    return n === this.page.document;
  }
  closest(tag) {
    for (let n = this; n && n instanceof FakeElement; n = n.parentNode) {
      if (n.tagName === tag.toUpperCase()) return n;
    }
    return null;
  }
  click() {
    const ev = new FakeEvent("click");
    ev.target = this;
    const ancestors = [];
    for (let n = this.parentNode; n; n = n.parentNode) ancestors.push(n);
    if (this.isConnected) ancestors.push(this.page.window);   // la fenêtre seulement si attaché
    for (const n of [...ancestors].reverse()) { if (!ev.stopped) n.fire(ev, "capture"); }
    if (!ev.stopped) { this.fire(ev, "capture"); this.fire(ev, "bubble"); }
    for (const n of ancestors) { if (!ev.stopped) n.fire(ev, "bubble"); }
    // Action par défaut d'un lien
    const a = this.closest("a");
    if (a && !ev.defaultPrevented) {
      if (a.download && String(a.href).startsWith("blob:")) {
        this.page.downloads.push({ filename: a.download, text: this.page.blobs[a.href] });
      } else {
        this.page.window.location.href = a.href;
      }
    }
  }
}

// Une page BGA : document, fenêtre, routeur, presse-papiers, Blob, URL.
function bgaPage({ clipboard = true } = {}) {
  const page = { downloads: [], blobs: {}, inserted: [], navigations: [], clipboard: null, selection: null };
  const doc = new FakeElement(page, "#document");
  page.document = doc;
  doc.body = doc.appendChild(new FakeElement(page, "body"));
  doc.documentElement = doc.body;
  doc.createElement = tag => new FakeElement(page, tag);
  doc.execCommand = cmd => { if (cmd === "copy" && page.selection != null) { page.clipboard = page.selection; return true; } return false; };
  const start = "https://boardgamearena.com/archive/replay/251126-1000/?table=123456789";
  const win = new FakeTarget();
  let href = start;
  win.location = {
    get href() { return href; },
    set href(v) { page.navigations.push(v); href = v; },
    assign(v) { this.href = v; },
    replace(v) { this.href = v; },
  };
  let n = 0;
  win.Blob = class { constructor(parts, opts) { this.text = parts.join(""); this.type = opts && opts.type; } };
  win.URL = {
    createObjectURL: b => {
      const u = `blob:https://boardgamearena.com/7a1595e9-f555-428f-9773-${String(++n).padStart(12, "0")}`;
      page.blobs[u] = b.text;
      return u;
    },
    revokeObjectURL: () => {},
  };
  win.setTimeout = () => 0;
  win.navigator = clipboard
    ? { clipboard: { writeText: async t => { page.clipboard = t; } } }
    : {};
  // Routeur de BGA : intercepte les clics sur les liens et charge « la page »
  win.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a");
    if (a && a.href) {
      e.preventDefault();
      win.location.href = "https://boardgamearena.com/" + String(a.href).split("/").pop() + ".js";
    }
  }, true);
  page.window = win;
  page.start = start;
  return page;
}

// Bouton 💾 du panneau, attaché à la page, qui appelle saveFile comme content-script.js
function saveButton(page, opts) {
  const btn = page.document.body.appendChild(page.document.createElement("button"));
  btn.result = null;
  btn.addEventListener("click", () => {
    btn.result = TL.saveFile({ doc: page.document, win: page.window, text: '{"partie":1}',
                               filename: "carcassonne_Rouge_vs_Bleu_t72_123456789.json", ...opts });
  });
  return btn;
}

const noAnchorInPage = page => !page.inserted.some(e => e.tagName === "A");

test("ancienne méthode (lien inséré dans la page) : le routeur de BGA navigue — le bug", () => {
  const page = bgaPage();
  const url = page.window.URL.createObjectURL(new page.window.Blob(["{}"], {}));
  const a = page.document.createElement("a");
  a.href = url; a.download = "partie.json";
  page.document.body.appendChild(a);
  a.click();
  assert.equal(page.downloads.length, 0);
  assert.match(page.window.location.href, /^https:\/\/boardgamearena\.com\/7a1595e9-.*\.js$/);
});

test("page principale (/archive/replay/) : téléchargement, adresse inchangée", async () => {
  const page = bgaPage();
  const btn = saveButton(page, { inFrame: false });
  btn.click();
  const r = await btn.result;
  assert.deepEqual(r, { ok: true, how: "download" });
  assert.equal(page.window.location.href, page.start);
  assert.deepEqual(page.navigations, []);
  assert.deepEqual(page.downloads, [{ filename: "carcassonne_Rouge_vs_Bleu_t72_123456789.json", text: '{"partie":1}' }]);
  assert.ok(noAnchorInPage(page), "aucun lien inséré dans la page");
  assert.equal(page.clipboard, null);
});

test("cadre intérieur (/tablereplay) : fichier confié à la page principale, adresse inchangée", async () => {
  const frame = bgaPage(), top = bgaPage();
  const relay = async ({ text, filename }) => {        // background.js → cadre 0
    TL.downloadText(top.document, top.window, text, filename);
    return { ok: true };
  };
  const btn = saveButton(frame, { inFrame: true, relay });
  btn.click();
  assert.deepEqual(await btn.result, { ok: true, how: "relay" });
  for (const p of [frame, top]) {
    assert.equal(p.window.location.href, p.start);
    assert.deepEqual(p.navigations, []);
    assert.ok(noAnchorInPage(p));
  }
  assert.equal(top.downloads.length, 1);
  assert.equal(frame.downloads.length, 0);
});

test("cadre intérieur, relais impossible : copie dans le presse-papiers, adresse inchangée", async () => {
  const frame = bgaPage();
  const btn = saveButton(frame, { inFrame: true, relay: async () => { throw new Error("pas de page principale"); } });
  btn.click();
  const r = await btn.result;
  assert.equal(r.ok, true);
  assert.equal(r.how, "clipboard");
  assert.equal(frame.clipboard, '{"partie":1}');
  assert.equal(frame.window.location.href, frame.start);
  assert.deepEqual(frame.navigations, []);
});

test("presse-papiers sans API asynchrone : repli sur une zone de texte, jamais un lien", async () => {
  const frame = bgaPage({ clipboard: false });
  const btn = saveButton(frame, { inFrame: true, relay: async () => ({ ok: false, error: "refusé" }) });
  btn.click();
  const r = await btn.result;
  assert.equal(r.how, "clipboard");
  assert.equal(frame.clipboard, '{"partie":1}');
  assert.ok(noAnchorInPage(frame));
  assert.equal(frame.document.body.children.filter(e => e.tagName === "TEXTAREA").length, 0, "zone retirée");
  assert.deepEqual(frame.navigations, []);
});

test("export automatique (sans clic) : le presse-papiers n'est jamais touché", async () => {
  const frame = bgaPage();
  const r = await TL.saveFile({ doc: frame.document, win: frame.window, inFrame: true, clipboard: false,
                                relay: async () => ({ ok: false, error: "refusé" }), text: "{}", filename: "x.json" });
  assert.deepEqual(r, { ok: false, error: "refusé" });
  assert.equal(frame.clipboard, null);
  assert.deepEqual(frame.navigations, []);
});

test("code de l'extension : aucun lien de téléchargement inséré, aucune navigation", () => {
  const root = path.join(__dirname, "..");
  const cs = fs.readFileSync(path.join(root, "content-script.js"), "utf8");
  const tl = fs.readFileSync(path.join(root, "telechargement.js"), "utf8");
  assert.doesNotMatch(cs, /createObjectURL/, "le Blob n'est créé que dans telechargement.js");
  for (const src of [cs, tl]) {
    assert.doesNotMatch(src, /location\.(href\s*=[^=]|assign\(|replace\()/);
  }
  assert.doesNotMatch(tl, /appendChild\(a\)/);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const js = manifest.content_scripts[0].js;
  assert.ok(js.indexOf("telechargement.js") >= 0 && js.indexOf("telechargement.js") < js.indexOf("content-script.js"));
});

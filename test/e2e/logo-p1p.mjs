/* Logo P1Planner (tuiles violettes « P1P ») et icônes du site.
   LG1  index, auth, comptepremium, mentions-legales, tableur (connecté), ordinateur et téléphone : la case du logo garde la
        taille de l'ancien logo (ancienne version servie à côté), contient le dessin, sans fond, ombre ni arrondi ; styles en
        ligne dans le HTML servi (rien derrière le logo pendant le chargement) ; « P1P » tient dans la tuile foncée ; tracé ECG, plus de croix.
   LG2  tableur dans les thèmes sombre et pastel : pas de fond de thème derrière le logo ; JavaScript désactivé : idem.
   LG3  icônes : tailles, fond (transparent / blanc), .ico 16 / 32 / 48, manifeste « P1Planner », favicon.svg recadré.
   Lancer : node test/e2e/logo-p1p.mjs   (OLD_DIR = copie complète de la version précédente) */
import "./env-e2e.mjs";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, scenario, report, assert, BASE } from "./lib.mjs";
import { compte, ouvrir, sleep, pc, tel } from "./semaine-lib.mjs";

const OPEN = [];
const S = (id, title, fn) => scenario(`${id} ${title}`, async () => { try { return await fn(); } finally { while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} } } });
const server = await startServer(), proxy = await startProxy(), browser = await launch();
const OLD = process.env.OLD_DIR || "rollback/public-avant-todo-aujourdhui", VIEUX = "http://127.0.0.1:8993";
const child = spawn(process.execPath, [path.resolve("test/e2e/e2e-server.mjs")], { env: { ...process.env, PORT: "8993", PUBLIC_DIR: OLD }, stdio: "ignore" });
await sleep(1500);

const PAGES = [["index.html", ".brand-mark"], ["auth.html", ".brand-mark"], ["comptepremium.html", ".brand-mark"], ["mentions-legales.html", ".brand-mark"]];
async function mesurer(base, nom, sel, vp, { js = true } = {}) {
  const ctx = await browser.createBrowserContext(); OPEN.push(ctx);
  const page = await ctx.newPage(); await page.setViewport(vp); await page.setJavaScriptEnabled(js);
  page.__errors = []; page.on("pageerror", (e) => page.__errors.push(String(e.message || e)));
  await page.goto(base + "/" + nom, { waitUntil: "load" }); await sleep(600);
  return { page, m: await mesure(page, sel) };
}
const mesure = (page, sel) => page.evaluate((sel) => {
  const n = [].find.call(document.querySelectorAll(sel), (x) => x.getClientRects().length > 0); if (!n) return null;
  const r = n.getBoundingClientRect(), s = getComputedStyle(n), svg = n.querySelector("svg"), t = svg && svg.querySelector("text");
  let tuile = null; if (t) { const b = t.getBBox(); tuile = { x0: b.x, x1: b.x + b.width, y0: b.y, y1: b.y + b.height }; }
  return { ecg: !!(svg && svg.querySelector("g polyline")) && !(svg && svg.querySelector('rect[x="45.6"]')), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, bg: s.backgroundColor, img: s.backgroundImage, ombre: s.boxShadow, rayon: s.borderTopLeftRadius, svg: !!svg, texte: t ? t.textContent : "", tuile, enLigne: n.getAttribute("style") || "" };
}, sel);
const propre = (m) => m && m.svg && m.ecg && m.texte === "P1P" && m.img === "none" && /rgba\(0, 0, 0, 0\)|transparent/.test(m.bg) && m.ombre === "none" && m.rayon === "0px";
const dansTuile = (t) => t && t.x0 >= 5.5 && t.x1 <= 35.5 && t.y0 >= 19 && t.y1 <= 50;

await S("LG1", "case du logo : même taille qu'avant, dessin « P1P » dans la tuile, sans fond, ombre ni arrondi, styles en ligne", async () => {
  const bilan = [];
  for (const vp of [pc(1440), tel()]) {
    for (const [nom, sel] of PAGES) {
      const n = await mesurer(BASE, nom, sel, vp), v = await mesurer(VIEUX, nom, sel, vp);
      const ok = n.m && v.m && n.m.w === v.m.w && n.m.h === v.m.h && propre(n.m) && dansTuile(n.m.tuile) && /background:none!important/.test(n.m.enLigne);
      bilan.push(nom + "@" + vp.width + (ok ? " ok" : " " + JSON.stringify({ n: n.m, avant: v.m && [v.m.w, v.m.h] })));
    }
    const u = await compte();
    const a = await ouvrir(browser, u, { vp, semaine: false }); OPEN.push(a.ctx);
    const b = await ouvrir(browser, u, { vp, semaine: false, base: VIEUX }); OPEN.push(b.ctx);
    const n = await mesure(a.page, "#header .logo-icon"), v = await mesure(b.page, "#header .logo-icon");
    const ok = n && v && n.w === v.w && n.h === v.h && propre(n) && dansTuile(n.tuile) && /background:none!important/.test(n.enLigne);
    bilan.push("tableur@" + vp.width + (ok ? " ok" : " " + JSON.stringify({ n, avant: v && [v.w, v.h] })));
    assert(a.page.__errors.length === 0, "erreurs JS tableur : " + a.page.__errors.join(" | "));
  }
  assert(bilan.every((x) => / ok$/.test(x)), bilan.filter((x) => !/ ok$/.test(x)).join(" ; "));
  /* HTML servi : styles en ligne sur la case (chargement : aucune case colorée derrière le logo) */
  for (const nom of ["index.html", "auth.html", "comptepremium.html", "mentions-legales.html", "tableur.html"]) {
    const h = fs.readFileSync(path.join("public", nom), "utf8");
    const spans = h.match(/<span class="(?:brand-mark|logo-icon) p1-logo-p1p"[^>]*>/g) || [];
    assert(spans.length >= 1 && spans.every((s) => /style="background:none!important;box-shadow:none!important;border-radius:0!important;padding:0!important"/.test(s)), nom + " : " + JSON.stringify(spans));
    assert(!/<span class="brand-mark" aria-hidden="true">P1<\/span>|fa-graduation-cap"><\/i><span class="logo-crown"/.test(h), nom + " : ancien logo encore présent");
  }
});

await S("LG2", "tableur : thèmes sombre et pastel sans fond derrière le logo ; JavaScript désactivé : case nue dès le HTML", async () => {
  for (const theme of ["dark", "pastel"]) {
    const u = await compte({ prefs: { theme } });
    const a = await ouvrir(browser, u, { semaine: false }); OPEN.push(a.ctx);
    await a.page.waitForFunction((t) => document.documentElement.getAttribute("data-theme") === t || document.body.getAttribute("data-theme") === t, { timeout: 15000 }, theme);
    const m = await mesure(a.page, "#header .logo-icon");
    assert(propre(m), theme + " : " + JSON.stringify(m));
  }
  for (const [nom, sel] of PAGES.concat([["tableur.html", "#header .logo-icon"]])) {
    const { m } = await mesurer(BASE, nom, sel, pc(1440), { js: false });
    assert(propre(m), nom + " sans JavaScript : " + JSON.stringify(m));
  }
});

await S("LG3", "icônes : tailles, fonds, .ico 16 / 32 / 48, manifeste, favicon.svg", async () => {
  const png = (f) => { const b = fs.readFileSync(path.join("public", f)); assert(b.slice(1, 4).toString() === "PNG", f + " n'est pas un PNG"); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), b }; };
  const tailles = { "favicon-96x96.png": 96, "apple-touch-icon.png": 180, "icon-192.png": 192, "icon-512.png": 512 };
  for (const [f, t] of Object.entries(tailles)) { const p = png(f); assert(p.w === t && p.h === t, f + " : " + p.w + "×" + p.h); }
  const ico = fs.readFileSync("public/favicon.ico");
  const n = ico.readUInt16LE(4), dims = []; for (let i = 0; i < n; i++) dims.push(ico.readUInt8(6 + 16 * i));
  assert(ico.readUInt16LE(2) === 1 && dims.join(",") === "16,32,48", "favicon.ico : " + dims.join(","));
  const man = JSON.parse(fs.readFileSync("public/site.webmanifest", "utf8"));
  assert(man.name === "P1Planner" && man.short_name === "P1Planner" && man.icons.some((i) => i.src === "/icon-192.png?v=2" && i.purpose === "maskable") && man.icons.some((i) => i.src === "/icon-512.png?v=2" && i.purpose === "maskable") && man.icons.every((i) => /\?v=2$/.test(i.src)), "manifeste : " + JSON.stringify(man));
  const svg = fs.readFileSync("public/favicon.svg", "utf8");
  assert(/viewBox="3 4 57 57"/.test(svg) && />P1P</.test(svg) && /#5b21b6/.test(svg) && /<polyline points="36,45 40,45 42.5,38 45.5,52 48.5,40 50.5,45 58,45"/.test(svg) && !/x="45.6"/.test(svg), "favicon.svg");
  /* fonds : coin transparent (96), blanc (180 / 192 / 512), dessin violet au centre ; rendu dans le navigateur */
  const ctx = await browser.createBrowserContext(); OPEN.push(ctx);
  const page = await ctx.newPage(); await page.setJavaScriptEnabled(false); await page.goto(BASE + "/mentions-legales.html"); await page.setJavaScriptEnabled(true);
  const MARGE = { "favicon-96x96.png": 0, "apple-touch-icon.png": 0.1, "icon-192.png": 0.16, "icon-512.png": 0.16 };
  const px = await page.evaluate(async (files, MARGE) => {
    const out = {};
    for (const f of files) {
      const img = new Image(); img.src = "/" + f + "?v=" + Date.now(); await img.decode();
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0);
      /* point (30, 55) du dessin : grande tuile violette, loin du tracé ECG */ const m = MARGE[f], inner = img.width * (1 - 2 * m), X = Math.round(img.width * m + (30 - 3) / 57 * inner), Y = Math.round(img.width * m + (55 - 4) / 57 * inner);
      const coin = [...g.getImageData(1, 1, 1, 1).data], centre = [...g.getImageData(X, Y, 1, 1).data];
      out[f] = { coin, centre };
    }
    return out;
  }, Object.keys(tailles), MARGE);
  assert(px["favicon-96x96.png"].coin[3] === 0, "96 : coin non transparent " + px["favicon-96x96.png"].coin);
  for (const f of ["apple-touch-icon.png", "icon-192.png", "icon-512.png"]) assert(px[f].coin.join() === "255,255,255,255", f + " : coin " + px[f].coin);
  for (const f of Object.keys(tailles)) { const [r, g, b] = px[f].centre; assert(r > 90 && r < 150 && g < 80 && b > 200, f + " : centre " + px[f].centre); }
  /* pages : mêmes fichiers qu'avant, adresses versionnées (?v=2) pour que le cache d'icônes du navigateur se renouvelle */
  for (const nom of ["index.html", "auth.html", "comptepremium.html", "admin.html", "mentions-legales.html", "tableur.html"]) {
    const h = fs.readFileSync(path.join("public", nom), "utf8");
    assert(["favicon-96x96.png", "favicon.svg", "favicon.ico", "apple-touch-icon.png", "site.webmanifest"].every((u) => h.includes('href="/' + u + '?v=2"')), nom + " : liens d'icônes");
  }
});

const code = report();
child.kill();
await browser.close(); await server.close?.(); await proxy.close?.();
process.exit(code);

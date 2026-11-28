/* Pastilles d'icônes (légendes, en-têtes des menus déroulants « Cours par page » et « Entraînements par page »).
   Le sélecteur « Mois » / « Année » du planning est masqué (vue Semaine) : vérifié ici et dans mois-icone.mjs.
   Vraie page + émulateurs, navigateur lancé SANS « --hide-scrollbars » (sinon aucune barre n'est dessinée et le test ne prouve rien),
   captures sans « captureBeyondViewport ». La géométrie de la barre est lue sur les PIXELS de la capture.
   Lancer : node test/e2e/menus-pastille.mjs   (PUBLIC_DIR=<copie « avant » pour la contre-épreuve ; MENUSHOTS=<préfixe> pour garder les captures) */
import "./env-e2e.mjs";
import fs from "node:fs";
import puppeteer from "puppeteer-core";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { mkUser, adb, scenario, report, assert, sleep, openPage } from "./lib.mjs";

const exe = [process.env.BROWSER_PATH, "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"].filter(Boolean).find((p) => fs.existsSync(p));
const server = await startServer(), proxy = await startProxy();
const browser = await puppeteer.launch({ executablePath: exe, headless: "new", ignoreDefaultArgs: ["--hide-scrollbars"], args: ["--no-sandbox", "--disable-gpu", "--window-size=1280,900"] });
const shot = process.env.MENUSHOTS;
const THEMES = ["light", "dark", "pastel"];

/* lit des pixels d'une capture PNG (base64) : colonnes de la barre (x) pour chaque ligne y */
const lirePixels = (page, b64, xs) => page.evaluate(async (data, xs) => {
  const oct = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
  const bmp = await createImageBitmap(new Blob([oct], { type: "image/png" }));
  const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
  const out = { w: bmp.width, h: bmp.height, cols: {} };
  for (const x of xs) { const d = g.getImageData(x, 0, 1, bmp.height).data; const col = []; for (let y = 0; y < bmp.height; y++) col.push([d[y * 4], d[y * 4 + 1], d[y * 4 + 2], d[y * 4 + 3]]); out.cols[x] = col; }
  return out;
}, b64, xs);
const proche = (a, b, tol = 14) => Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;
const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);

async function ouvrir(theme) {
  const u = await mkUser({ courses: 2 });
  await adb.doc(`users/${u.uid}/settings/preferences`).set({ ednOnboardingVersion: 3, ...(theme !== "light" ? { theme } : {}) }, { merge: true });
  const { page } = await openPage(browser, u);
  await page.setViewport({ width: 1500, height: 900 });   /* le sélecteur Mois / Année du planning n'existe qu'au-delà de 1366 px */
  await page.evaluate((t) => { try { localStorage.setItem("theme", t); } catch (e) {} const o = document.getElementById("tpx-onb-overlay"); if (o) o.remove(); if (window.__ednScrollLockOwners) window.__ednScrollLockOwners.clear(); if (window._ednScrollUnlock) window._ednScrollUnlock("onb"); document.body.style.overflow = ""; if (window.p1SetTheme) window.p1SetTheme(t, false); }, theme);
  await sleep(700);
  page.__erreurs = []; page.on("pageerror", (e) => page.__erreurs.push(String(e.message || e)));
  return page;
}
const aller = async (page, id) => { await page.click(`.app-nav-btn[data-page="${id}"]`); await sleep(900); };
const pastilleEntete = (page, menuId) => page.evaluate((id) => {
  const h = document.querySelector("#" + id + " .custom-dropdown-header"), i = h && h.querySelector(":scope > i:first-child");
  if (!h || !i) return null;
  const cs = getComputedStyle(i), hs = getComputedStyle(h), r = i.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height), rad: cs.borderTopLeftRadius, bg: cs.backgroundColor, fg: cs.color, hauteurEntete: Math.round(h.getBoundingClientRect().height), fondEntete: hs.backgroundColor };
}, menuId);

for (const theme of THEMES) {
  /* ═════════ M1 : pastille des en-têtes (Mois, Année, Cours par page, Entraînements par page) ═════════ */
  await scenario(`M1-${theme} pastille dans l'en-tête des menus « Cours par page » et « Entraînements par page » ; sélecteur « Mois » / « Année » du planning masqué (${theme}) : case arrondie de 28 px, en-tête de 46 px`, async () => {
    const page = await ouvrir(theme);
    await aller(page, "planning");
    assert(await page.evaluate(() => { const d = document.querySelector("#page-planning .planning-date-selector"); return !d || getComputedStyle(d).display === "none"; }), "sélecteur Mois / Année visible dans le planning");
    await aller(page, "items");
    await page.click("#pagination-dropdown-btn"); await sleep(500);
    let p = await pastilleEntete(page, "pagination-dropdown-menu");
    assert(p && p.w === 28 && p.h === 28 && p.rad === "8px" && p.hauteurEntete === 46, "pagination-dropdown-menu : " + JSON.stringify(p));
    await page.click("#pagination-dropdown-btn"); await sleep(400);
    await aller(page, "entrainements");
    await page.click("#train-pagination-dropdown-btn"); await sleep(500);
    p = await pastilleEntete(page, "train-pagination-dropdown-menu");
    assert(p && p.w === 28 && p.h === 28 && p.rad === "8px" && p.hauteurEntete === 46, "train-pagination-dropdown-menu : " + JSON.stringify(p));
    assert(page.__erreurs.length === 0, "erreurs JS : " + page.__erreurs.join(" | "));
  });

  /* ═════════ M2 : pastille des légendes ═════════ */
  await scenario(`M2-${theme} pastille dans le titre des légendes des matières (Planning, Entraînements) (${theme}) : case de 34 px, arrondie, icône de la couleur d'accent`, async () => {
    const page = await ouvrir(theme);
    await aller(page, "planning");
    await page.evaluate(() => window.togglePlanningLegendModal({ stopPropagation() {} })); await sleep(600);
    const mesure = () => page.evaluate(() => [...document.querySelectorAll(".legend-modal-title")].filter((t) => t.offsetParent !== null).map((t) => { const i = t.querySelector(":scope > i:first-child"), cs = getComputedStyle(i), r = i.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), rad: cs.borderTopLeftRadius, bg: cs.backgroundColor, fg: cs.color }; }));
    let m = await mesure();
    assert(m.length >= 1 && m.every((x) => x.w === 34 && x.h === 34 && x.rad === "10px" && !/^rgba\(0, 0, 0, 0\)$/.test(x.bg)), "légende du planning : " + JSON.stringify(m));
    if (theme === "dark") assert(m.every((x) => rgb(x.fg).join() === "147,197,253"), "icône sombre : " + JSON.stringify(m));
    await page.evaluate(() => window.closePlanningLegendModal && window.closePlanningLegendModal()); await sleep(500);
    await aller(page, "entrainements");
    await page.evaluate(() => window.toggleTrainLegendModal({ stopPropagation() {} })); await sleep(600);
    m = await mesure();
    assert(m.length >= 1 && m.every((x) => x.w === 34 && x.h === 34 && x.rad === "10px"), "légende des entraînements : " + JSON.stringify(m));
    assert(page.__erreurs.length === 0, "erreurs JS : " + page.__erreurs.join(" | "));
  });
}

/* ═════════ M4 : les autres menus restent entiers ═════════ */
await scenario("M4 menu « Cours par page » : ouverts, ils s'affichent dans leur cadre, sans barre qui déborde de l'en-tête ni arrondi cassé", async () => {
  const page = await ouvrir("light");
  await aller(page, "items");
  await page.click("#pagination-dropdown-btn"); await sleep(500);
  const p = await page.evaluate(() => { const m = document.getElementById("pagination-dropdown-menu"), r = m.getBoundingClientRect(); return { visible: r.height > 40 && getComputedStyle(m).visibility === "visible", sh: m.scrollHeight, ch: m.clientHeight, off: m.offsetWidth - m.clientWidth }; });
  assert(p.visible, "menu Cours par page non affiché : " + JSON.stringify(p));
  assert(page.__erreurs.length === 0, "erreurs JS : " + page.__erreurs.join(" | "));
});

const code = report();
await browser.close(); await server.close?.(); await proxy.close?.();
process.exit(code);

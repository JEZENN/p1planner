/* Aides communes aux tests de la vue Semaine du Planning (vraie page + émulateurs).
   Les actions passent par de vrais clics / de vraies touches (souris, clavier, doigt) ; l'état est lu dans la page
   (window.tpxWk.etat, window.p1Agenda) et sur le serveur (Admin SDK de l'émulateur). */
import { BASE, mkUser, adb, sleep } from "./lib.mjs";

export const pc = (w, h = 900) => ({ width: w, height: h });
export const ipad = (w, h = 1024) => ({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
export const tel = (w = 390, h = 844) => ({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

export async function compte(opts = {}) {
  const u = await mkUser({ courses: opts.courses || 4 });
  await adb.doc(`users/${u.uid}/settings/preferences`).set(Object.assign({ ednOnboardingVersion: 3 }, opts.prefs || {}), { merge: true });
  return u;
}

/* nouvelle page connectée (base = autre serveur pour l'ancienne version) */
export async function ouvrir(browser, u, { vp = pc(1440), base = BASE, semaine = true, avant = null } = {}) {
  const ctx = await browser.createBrowserContext(), page = await ctx.newPage();
  page.__errors = []; page.__logs = [];
  page.on("pageerror", (e) => page.__errors.push(String(e.message || e)));
  page.on("console", (m) => page.__logs.push(m.type() + " " + m.text()));
  page.setDefaultNavigationTimeout(120000);
  await page.setViewport(vp);
  if (avant) await page.evaluateOnNewDocument(avant);
  await page.goto(base + "/tableur.html", { waitUntil: "load" });
  await page.waitForFunction(() => window.__authApi && window.__auth, { timeout: 30000 });
  await page.evaluate(async (e, p) => { await window.__authApi.signInWithEmailAndPassword(window.__auth, e, p); }, u.email, u.password);
  await pret(page);
  if (semaine) await allerSemaine(page);
  return { page, ctx };
}
export async function pret(page) {
  await page.waitForFunction(() => window._p1GetCoursesById && Object.keys(window._p1GetCoursesById()).length > 0 && window.firebaseDataLoaded !== false && !document.documentElement.classList.contains("p1-skel"), { timeout: 60000 });
  await degager(page);
  await sleep(600);
}
export const degager = (page) => page.evaluate(() => {
  const o = document.getElementById("tpx-onb-overlay"); if (o) o.remove();
  if (window.__ednScrollLockOwners) window.__ednScrollLockOwners.clear();
  if (window._ednScrollUnlock) window._ednScrollUnlock("onb");
  document.body.style.overflow = "";
});
export async function allerPlanning(page) {
  const vis = await page.evaluate(() => { const p = document.getElementById("page-planning"); return !!p && p.classList.contains("active"); });
  if (!vis) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('.app-nav-btn[data-page="planning"]');
    await page.waitForFunction(() => document.getElementById("page-planning").classList.contains("active"), { timeout: 10000 });
    await sleep(400);
  }
}
export async function allerSemaine(page) {
  await allerPlanning(page);
  await page.waitForSelector('.tpx-wk-tbtn[data-vue="semaine"]', { timeout: 15000 });
  if (!(await page.evaluate(() => window.tpxWk && window.tpxWk.etat().on))) {
    await page.click('.tpx-wk-tbtn[data-vue="semaine"]');
    await page.waitForFunction(() => window.tpxWk.etat().on && !document.getElementById("tpx-wk").hidden, { timeout: 10000 });
    await sleep(700);
  }
}
/* clé du jour i (0 = lundi) de la semaine affichée */
export async function jour(page, i) {
  return page.evaluate((i) => { const l = window.tpxWk.etat().lundi.split("-").map(Number), d = new Date(l[0], l[1] - 1, l[2] + i); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }, i);
}
/* point d'écran de l'heure h (en minutes) dans la colonne du jour k, après avoir amené cette heure dans la fenêtre */
export async function point(page, k, min) {
  const r = await page.evaluate((k, min) => {
    const col = document.querySelector('#tpx-wk .tpx-wk-col[data-k="' + k + '"]'); if (!col) return null;
    const b0 = col.getBoundingClientRect(), y = b0.top + window.scrollY + window.tpxWk.y(min);
    window.scrollTo({ top: Math.max(0, y - window.innerHeight / 2), behavior: "instant" });
    const board = document.getElementById("tpx-wk");
    if (board.scrollWidth > board.clientWidth) { const bb = board.getBoundingClientRect(), cb = col.getBoundingClientRect(); if (cb.left < bb.left + 50 || cb.right > bb.right) board.scrollLeft += cb.left - bb.left - 60; }
    const b = col.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + window.tpxWk.y(min) };
  }, k, min);
  await sleep(120);
  return r;
}
/* ajoute un créneau par la grille : clic sur la case horaire, second clic → « Nouveau créneau », titre, Ajouter */
export async function ajouter(page, k, heure, titre, { doigt = false } = {}) {
  const p = await point(page, k, heure * 60 + 10);
  if (!p) throw new Error("colonne introuvable : " + k);
  if (doigt) { await page.touchscreen.tap(p.x, p.y); await sleep(250); await page.touchscreen.tap(p.x, p.y); }
  else { await page.mouse.click(p.x, p.y); await sleep(250); await page.mouse.click(p.x, p.y); }
  await page.waitForFunction(() => { const o = document.getElementById("tpx-wk-ov"); return o && o.classList.contains("active") && document.getElementById("tpx-wk-ft"); }, { timeout: 8000 });
  await page.type("#tpx-wk-ft", titre);
  await page.click('#tpx-wk-ov [data-wkf="ok"]');
  await page.waitForFunction(() => { const o = document.getElementById("tpx-wk-ov"); return !o || !o.classList.contains("active"); }, { timeout: 8000 });
  await sleep(300);
}
/* élément affiché d'une entrée (par titre) */
export async function cases(page, k) {
  return page.evaluate((k) => [].map.call(document.querySelectorAll('#tpx-wk [data-wk="modif"]' + (k ? '[data-k="' + k + '"]' : "")), (n) => ({ k: n.getAttribute("data-k"), id: n.getAttribute("data-id"), t: (n.querySelector(".tpx-wk-tx") || n).textContent.trim() })), k);
}
export async function centre(page, k, titre) {
  return page.evaluate((k, titre) => {
    const n = [].find.call(document.querySelectorAll('#tpx-wk [data-wk="modif"][data-k="' + k + '"]'), (x) => (x.querySelector(".tpx-wk-tx") || x).textContent.trim() === titre);
    if (!n) return null;
    n.scrollIntoView({ block: "center", behavior: "instant" });
    const tx = n.querySelector(".tpx-wk-tx") || n, b = tx.getBoundingClientRect();   /* sur le titre : jamais sur la case à cocher */
    return { x: b.left + Math.min(b.width / 2, 40), y: b.top + b.height / 2, id: n.getAttribute("data-id") };
  }, k, titre);
}
/* titre de la fenêtre vidé au clavier (Ctrl + A, Retour arrière) */
export async function viderTitre(page) { await page.focus("#tpx-wk-ft"); await page.keyboard.down("Control"); await page.keyboard.press("a"); await page.keyboard.up("Control"); await page.keyboard.press("Backspace"); }
export async function serveur(uid, k) { const s = await adb.doc(`users/${uid}/calendarDays/${k}`).get(); return s.exists ? s.data() : null; }
export const vivantes = (d) => ((d && d.agenda) || []).filter((e) => e && !e.x);
export async function attendre(fn, ms = 20000, pas = 300) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch (e) {} await sleep(pas); } return false; }
export { sleep, adb };

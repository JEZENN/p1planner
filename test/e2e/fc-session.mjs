/* Flashcards : pastille du cours en session (suit « Modifier » → autre cours / « Non classé », carte suivante intacte)
   et pied de la fenêtre de carte (plus d'« Annuler », Supprimer juste à gauche d'Enregistrer, Créer seul à droite).
   Vraie page + émulateurs, PC 1366 × 900 et téléphone 390 × 844. Lancer : node test/e2e/fc-session.mjs [préfixes]
   (FCSHOTS=1 : captures dans docs/captures-15-10/) */
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, scenario, report, assert, adb } from "./lib.mjs";
import { compte, ouvrir, sleep, attendre } from "./semaine-lib.mjs";

const only = process.argv.slice(2);
const want = (id) => only.length === 0 || only.some((p) => id.startsWith(p));
const OPEN = [];
const S = (id, title, fn) => (want(id) ? scenario(`${id} ${title}`, async () => { try { return await fn(); } finally { while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} } } }) : null);
const server = await startServer(), proxy = await startProxy(), browser = await launch();

const PC = { width: 1366, height: 900 }, TEL = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const DAY = 864e5, iso = (t) => new Date(t).toISOString();
const DIR = "docs/captures-15-10";
const carte = (i) => ({ speId: "s1", itemId: "c1", recto: "<p>Question " + i + "</p>", verso: "<p>Réponse " + i + "</p>", interval: 1, nextReview: iso(Date.now() - DAY), lastReview: iso(Date.now() - 2 * DAY), createdAt: iso(Date.now() - 9 * DAY), updatedAt: iso(Date.now() - 9 * DAY), source: "manuel" });

async function cahier(vp) {
  const u = await compte({ courses: 3 });
  for (const i of [0, 1]) await adb.doc(`users/${u.uid}/flashcards/k${i}`).set(carte(i));
  const o = await ouvrir(browser, u, { vp, semaine: false }); OPEN.push(o.ctx);
  const { page } = o;
  await page.evaluate(() => window.openSpeErrModal("s1"));
  assert(await attendre(() => page.evaluate(() => !!document.querySelector("#speFlashView_manage .flash-item-group-rev")), 15000, 200), "liste des flashcards non affichée");
  await sleep(700);
  return { u, page };
}
const clic = async (page, sel) => { await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center" }), sel); await sleep(150); await page.click(sel); };
const editOuverte = (page) => page.evaluate(() => document.getElementById("flashEditOverlay").classList.contains("active"));
/* pastille du cours visible en haut de la session (en-tête de la fenêtre ou carte en ligne) */
const pastille = (page) => page.evaluate(() => {
  const vis = (e) => !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0;
  const m = document.getElementById("flashSessItemLabel");
  const st = [...document.querySelectorAll(".flash-sess-item-chip")].filter((e) => e.id !== "flashSessItemLabel" && vis(e));
  return { modal: vis(m) ? m.textContent.trim() : null, inline: st.map((e) => e.textContent.trim()), title: !!(m && m.hasAttribute("title")) };
});
const txt = (p) => p.modal || p.inline[0] || null;
/* pied de la fenêtre de carte */
const pied = (page) => page.evaluate(() => {
  const f = document.querySelector("#flashEditOverlay .flash-edit-footer"), fr = f.getBoundingClientRect(), pr = parseFloat(getComputedStyle(f).paddingRight);
  const d = document.getElementById("flashEditDelBtn"), s = document.getElementById("flashEditSaveBtn");
  const dv = getComputedStyle(d).display !== "none", dr = d.getBoundingClientRect(), sr = s.getBoundingClientRect();
  const vis = [...f.querySelectorAll("button")].filter((b) => getComputedStyle(b).display !== "none").map((b) => b.textContent.trim());
  return { dv, vis, annuler: document.querySelectorAll("#flashEditOverlay .flash-form-cancel").length, gap: dv ? Math.round((sr.left - dr.right) * 10) / 10 : null,
    droite: Math.round((fr.right - pr - sr.right) * 10) / 10, dyC: dv ? Math.round(((dr.top + dr.bottom) - (sr.top + sr.bottom)) / 2 * 10) / 10 : 0, delBg: getComputedStyle(d).backgroundColor,
    box: { x: fr.left, y: fr.top - 4, w: fr.width, h: fr.height + 8 } };
});
async function capturePied(page, nom, vp) {
  if (!process.env.FCSHOTS) return;
  const p = await pied(page);
  await page.screenshot({ path: `${DIR}/fc-session-${nom}.png`, clip: { x: Math.max(0, p.box.x), y: Math.max(0, p.box.y), width: Math.min(p.box.w, vp.width), height: p.box.h } });
}
async function choisirCours(page, valeur) {
  /* valeur : "" = Non classé ; sinon id du cours */
  await clic(page, "#flashItemPicker .tpx-picker-btn"); await sleep(350);
  const sel = `#flashItemPicker .tpx-picker-opt[data-value="${valeur}"]`;
  await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "nearest" }), sel); await sleep(100);
  await page.click(sel); await sleep(350);
  return page.evaluate((s) => { const c = document.querySelector(s + " .flash-item-chip"); return c ? c.textContent.trim() : ""; }, sel);
}
async function enregistrer(page) {
  await clic(page, "#flashEditSaveBtn");
  assert(await attendre(async () => !(await editOuverte(page)), 10000, 150), "fenêtre de carte restée ouverte après Enregistrer");
  await sleep(500);
}
const sansErreur = (page) => assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));

for (const [vn, vp] of [["PC", PC], ["tel", TEL]]) {
  await S("FS1-" + vn, `${vn} : pastille du cours en session, « Modifier » → autre cours puis « Non classé », carte suivante ; serveur`, async () => {
    const { u, page } = await cahier(vp);
    await clic(page, "#speFlashView_manage .flash-item-group-rev");
    assert(await attendre(() => page.evaluate(() => !!document.getElementById("speFlashCard")), 8000, 150), "session non lancée");
    await sleep(600);
    const p0 = await pastille(page);
    assert(txt(p0) === "1" && !p0.title, "pastille au départ : " + JSON.stringify(p0));
    if (process.env.FCSHOTS) await page.screenshot({ path: `${DIR}/fc-session-${vn}-depart.png` });
    const premiere = await page.evaluate(() => document.querySelector("#speFlashCard .front").textContent.trim());
    /* autre cours */
    await page.evaluate(() => window._flashFlip()); await sleep(700);
    await clic(page, "#flashSessEditBtn");
    assert(await attendre(() => editOuverte(page), 5000, 100), "fenêtre de modification non ouverte");
    await sleep(500);
    const badge = await choisirCours(page, "c2");
    assert(badge === "2", "pastille de l'option : " + badge);
    const pf = await pied(page);
    assert(pf.annuler === 0 && !pf.vis.includes("Annuler"), "Annuler encore présent : " + JSON.stringify(pf.vis));
    assert(pf.dv && pf.gap >= 4 && pf.gap <= 16 && Math.abs(pf.droite) <= 1 && Math.abs(pf.dyC) <= 1, "pied en modification : " + JSON.stringify(pf));
    await capturePied(page, vn + "-pied-modif", vp);
    await enregistrer(page);
    const p1 = await pastille(page);
    assert(txt(p1) === "2", "après changement de cours : " + JSON.stringify(p1));
    if (process.env.FCSHOTS) await page.screenshot({ path: `${DIR}/fc-session-${vn}-apres-changement.png` });
    const id0 = premiere === "Question 0" ? "k0" : "k1", id1 = id0 === "k0" ? "k1" : "k0";
    assert(await attendre(async () => (await adb.doc(`users/${u.uid}/flashcards/${id0}`).get()).data().itemId === "c2", 8000, 200), "cours non enregistré sur le serveur");
    /* « Non classé » */
    await clic(page, "#flashSessEditBtn");
    assert(await attendre(() => editOuverte(page), 5000, 100), "fenêtre de modification non rouverte");
    await sleep(500);
    await choisirCours(page, "");
    await enregistrer(page);
    const p2 = await pastille(page);
    assert(txt(p2) === null, "« Non classé » : pastille encore visible " + JSON.stringify(p2));
    assert(await attendre(async () => { const d = (await adb.doc(`users/${u.uid}/flashcards/${id0}`).get()).data(); return d.itemId == null || d.itemId === ""; }, 8000, 200), "« Non classé » non enregistré");
    /* carte suivante : son propre cours */
    await clic(page, ".flash-eval-btn.know");
    await attendre(async () => (await page.evaluate(() => (document.querySelector("#speFlashCard .front") || {}).textContent || "")).trim() !== premiere && txt(await pastille(page)) !== null, 3000, 100);
    const suivante = await page.evaluate(() => document.querySelector("#speFlashCard .front").textContent.trim());
    const p3 = await pastille(page);
    assert(suivante !== premiere && txt(p3) === "1", "carte suivante : " + JSON.stringify({ suivante, p3 }));
    assert((await adb.doc(`users/${u.uid}/flashcards/${id1}`).get()).data().itemId === "c1", "l'autre carte a changé de cours");
    sansErreur(page);
  });

  await S("FS2-" + vn, `${vn} : pied de la fenêtre de carte — création : « Créer » seul à droite ; modification depuis la liste : Supprimer collé à gauche d'Enregistrer ; croix de fermeture`, async () => {
    const { page } = await cahier(vp);
    await clic(page, "#speFlashView_manage .flash-create-btn");
    assert(await attendre(() => editOuverte(page), 5000, 100), "fenêtre de création non ouverte");
    await sleep(500);
    let p = await pied(page);
    assert(p.annuler === 0 && !p.dv && p.vis.length === 1 && /Créer/.test(p.vis[0]) && Math.abs(p.droite) <= 1, "création : " + JSON.stringify(p));
    await capturePied(page, vn + "-pied-creation", vp);
    await clic(page, "#flashEditOverlay .notes-close-btn");
    assert(await attendre(async () => !(await editOuverte(page)), 4000, 100), "la croix ne ferme pas la fenêtre de création");
    await sleep(400);
    /* 1er clic : sélection ; 2e clic : « Modifier la carte » */
    await clic(page, "#speFlashView_manage .flash-list-row"); await sleep(250);
    await page.click("#speFlashView_manage .flash-list-row");
    assert(await attendre(() => editOuverte(page), 5000, 100), "fenêtre de modification non ouverte depuis la liste");
    await sleep(500);
    p = await pied(page);
    assert(p.annuler === 0 && p.dv && p.vis.length === 2 && p.gap >= 4 && p.gap <= 16 && Math.abs(p.droite) <= 1 && Math.abs(p.dyC) <= 1, "modification : " + JSON.stringify(p));
    await clic(page, "#flashEditOverlay .notes-close-btn");
    assert(await attendre(async () => !(await editOuverte(page)), 4000, 100), "la croix ne ferme pas la fenêtre de modification");
    sansErreur(page);
  });
}

try { /* scénarios déclarés ci-dessus */ } finally {
  const code = report();
  await browser.close(); await server.close?.(); await proxy.close?.();
  process.exit(code);
}

/* Tours : case « QCM fait » (fenêtre du tour, repère Q, réglage, hors ligne), fenêtre resserrée, ligne « Faciles » du récap des flashcards.
   Vraie page + émulateurs. Lancer : node test/e2e/tour-qcm.mjs [préfixes]   (QCSHOTS=1 : captures dans docs/captures-15-10/) */
import "./env-e2e.mjs";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, mkUser, openPage, adb, scenario, report, assert, sleep, waitFor, proxyMode } from "./lib.mjs";

const only = process.argv.slice(2);
const want = (id) => only.length === 0 || only.some((p) => id.startsWith(p));
const OPEN = [];
const S = (id, title, fn) => (want(id) ? scenario(`${id} ${title}`, async () => { try { return await fn(); } finally { while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} } } }) : null);
const server = await startServer(), proxy = await startProxy(), browser = await launch();
const DIR = "docs/captures-15-10";
const DAY = 864e5, iso = (t) => new Date(t).toISOString();
const PC705 = { width: 1366, height: 705 }, TEL = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const shot = async (pg, nom) => { if (process.env.QCSHOTS) await pg.screenshot({ path: `${DIR}/tour-qcm-${nom}.png` }); };

async function open({ vp = PC705, prefs = {}, compact = false, scale = 5, theme = "light", seed = null, page0 = "items" } = {}) {
  const u = await mkUser({ courses: 2 });
  await adb.doc(`users/${u.uid}/settings/preferences`).set({ ednOnboardingVersion: 3, ...(scale === 10 ? { confidenceScale: 10 } : {}), ...prefs }, { merge: true });
  if (seed) await seed(u.uid);
  const ctx = await openPage(browser, u); OPEN.push(ctx.ctx); const page = ctx.page; page.setDefaultNavigationTimeout(120000); await page.bringToFront();
  await page.setViewport(vp); await sleep(vp.isMobile ? 2500 : 600);
  await page.waitForFunction(() => window.currentUser && document.getElementById("user-avatar"), { timeout: 60000 });
  await page.evaluate(() => { const o = document.getElementById("tpx-onb-overlay"); if (o) o.remove(); if (window.__ednScrollLockOwners) window.__ednScrollLockOwners.clear(); if (window._ednScrollUnlock) window._ednScrollUnlock("onb"); document.body.style.overflow = ""; });
  await page.evaluate((uid, c, sc) => { try { if (c) localStorage.setItem("toursViewMode__" + uid, "compact"); if (sc === 10) localStorage.setItem("confidenceScale__" + uid, "10"); } catch (e) {} }, u.uid, compact, scale);
  if (theme !== "light") { await page.evaluate((t) => window.p1SetTheme(t, false), theme); await sleep(500); }
  if (page0 === "items") { await page.evaluate(() => document.querySelector('[data-page="items"]').click()); await sleep(1100); await page.evaluate(() => { window.applyToursModeToStats && window.applyToursModeToStats(); window.renderItemsTable && window.renderItemsTable(); }); await sleep(600); }
  return { u, page };
}
const cours = async (uid, id = "c1") => (await adb.doc(`users/${uid}/courses/${id}`).get()).data() || {};
const modalOuverte = (pg) => pg.evaluate(() => document.getElementById("confidence-modal").classList.contains("active"));
async function ouvrirTour(pg, i, fc = "c1") {
  const sel = `.tour-badge[data-fc="${fc}"][data-tour="${i}"]`;
  await pg.waitForSelector(sel, { timeout: 10000 });
  await pg.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center", behavior: "instant" }), sel); await sleep(250);
  await pg.click(sel);
  await waitFor(() => modalOuverte(pg), { timeout: 6000 }); await sleep(700);
}
const choisirNiveau = (pg, v) => pg.click(`#confidence-buttons .confidence-btn[data-confidence="${v}"]`);
async function enregistrerTour(pg) { await pg.click("#btn-save-tour"); await waitFor(async () => !(await modalOuverte(pg)), { timeout: 10000 }); await sleep(900); }
const caseVisible = (pg) => pg.evaluate(() => { const s = document.getElementById("tour-section-qcm"); return !!s && getComputedStyle(s).display !== "none" && s.getClientRects().length > 0; });
const coche = (pg) => pg.evaluate(() => document.getElementById("tour-qcm").checked);
const marques = (pg) => pg.evaluate(() => [].map.call(document.querySelectorAll(".tpx-qcm-mk"), (m) => [].indexOf.call(m.closest("tr").querySelectorAll(".tour-badge"), m.parentElement)));
const sansErreur = (pg) => assert(pg.__errors.length === 0, "erreurs JS : " + pg.__errors.join(" | "));
const propre = (a) => Array.isArray(a) && a.every((v) => v === true || v === null);

await S("QC1", "PC 1366 × 705 : case sous Support, enregistrement par tour, Q et infobulle, décocher, supprimer, nouveau tour décoché ; champ créé à la première coche seulement", async () => {
  const { u, page } = await open();
  await ouvrirTour(page, 0);
  const lay = await page.evaluate(() => {
    const m = document.getElementById("confidence-modal"), sup = document.getElementById("tour-section-support"), q = document.getElementById("tour-section-qcm"), b = m.querySelector(".confidence-modal-body");
    return { ordre: !!(sup.compareDocumentPosition(q) & Node.DOCUMENT_POSITION_FOLLOWING), lab: q.querySelector(".modal-label").textContent.trim(), txt: q.querySelector("label span").textContent.trim(), bas: Math.round(q.getBoundingClientRect().bottom), h: window.innerHeight, defile: b.scrollHeight - b.clientHeight };
  });
  assert(lay.ordre && lay.lab === "QCM" && lay.txt === "QCM fait" && lay.bas <= lay.h && lay.defile <= 1, "fenêtre du tour : " + JSON.stringify(lay));
  assert(!(await coche(page)), "nouveau tour : case cochée");
  await shot(page, "fenetre-705");
  await choisirNiveau(page, 3); await enregistrerTour(page);
  assert(await waitFor(async () => (await cours(u.uid)).tourConfidences?.[0] === 3, { timeout: 15000 }), "T1 non enregistré");
  assert(!("tourQcm" in (await cours(u.uid))), "champ tourQcm créé sans coche : " + JSON.stringify((await cours(u.uid)).tourQcm));
  /* T2 coché */
  await ouvrirTour(page, 1);
  await page.click("#confidence-modal .tpx-qcm-row"); await sleep(200);
  assert(await coche(page), "case non cochée après clic");
  await choisirNiveau(page, 4); await enregistrerTour(page);
  assert(await waitFor(async () => (await cours(u.uid)).tourQcm?.[1] === true, { timeout: 15000 }), "tourQcm[1] non enregistré : " + JSON.stringify((await cours(u.uid)).tourQcm));
  let c = await cours(u.uid);
  assert(propre(c.tourQcm) && c.tourQcm[0] === null && c.tourConfidences[0] === 3 && c.tourConfidences[1] === 4, "serveur : " + JSON.stringify({ q: c.tourQcm, t: c.tourConfidences }));
  await sleep(1800);
  assert((await marques(page)).join() === "1", "repères Q : " + (await marques(page)).join());
  const mk = await page.evaluate(() => { const m = document.querySelector(".tpx-qcm-mk"); m.scrollIntoView({ block: "center", behavior: "instant" }); const r = m.getBoundingClientRect(), b = getComputedStyle(m); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, fond: b.backgroundColor, txt: m.textContent }; });
  assert(mk.txt === "Q" && mk.w === 16 && mk.fond === "rgb(37, 99, 235)", "repère : " + JSON.stringify(mk));
  await page.mouse.move(mk.x, mk.y); await sleep(700);
  const tip = await page.evaluate(() => { const t = document.getElementById("p1-tl-tip"); return t && t.classList.contains("show") ? t.textContent.trim() : null; });
  assert(tip === "QCM fait", "infobulle : " + tip);
  await shot(page, "repere-Q");
  await page.mouse.move(5, 5); await sleep(400);
  /* réouverture de T2 : case cochée ; décocher */
  await ouvrirTour(page, 1);
  assert(await coche(page), "T2 rouvert : case décochée");
  await page.click("#confidence-modal .tpx-qcm-row"); await sleep(200);
  await enregistrerTour(page);
  assert(await waitFor(async () => (await cours(u.uid)).tourQcm?.[1] === null, { timeout: 15000 }), "décocher : tourQcm[1] non remis à null");
  assert(Array.isArray((await cours(u.uid)).tourQcm), "le champ doit rester un tableau");
  await sleep(1500);
  assert((await marques(page)).length === 0, "Q encore affiché");
  /* recocher puis supprimer le tour */
  await ouvrirTour(page, 1);
  await page.click("#confidence-modal .tpx-qcm-row"); await sleep(200); await enregistrerTour(page);
  assert(await waitFor(async () => (await cours(u.uid)).tourQcm?.[1] === true, { timeout: 15000 }), "recoche non enregistrée");
  await ouvrirTour(page, 1);
  await page.click("#btn-reset-tour"); await sleep(800);
  const conf = await page.$(".custom-confirm-btn, .confirm-delete-btn, #confirm-delete-tour, .modal-confirm-btn");
  if (conf) { await conf.click(); await sleep(800); }
  assert(await waitFor(async () => { const d = await cours(u.uid); return d.tourConfidences?.[1] == null && d.tourQcm?.[1] === null; }, { timeout: 15000 }), "suppression : " + JSON.stringify(await cours(u.uid)));
  await sleep(1000);
  await ouvrirTour(page, 1);
  assert(!(await coche(page)), "nouveau tour au même rang : case cochée");
  sansErreur(page);
});

await S("QC2", "PC 1366 × 705 avec 10 niveaux, iPad et téléphone : la partie QCM se voit sans défiler", async () => {
  for (const [vp, scale] of [[PC705, 10], [{ width: 834, height: 1112, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 5], [{ width: 1440, height: 900 }, 5], [TEL, 5]]) {
    const { page } = await open({ vp, scale });
    await ouvrirTour(page, 0);
    const lay = await page.evaluate(() => { const q = document.getElementById("tour-section-qcm"), b = document.querySelector("#confidence-modal .confidence-modal-body"); return { bas: Math.round(q.getBoundingClientRect().bottom), h: window.innerHeight, defile: b.scrollHeight - b.clientHeight, dedans: q.getBoundingClientRect().bottom <= b.getBoundingClientRect().bottom + 0.5, niveaux: document.querySelectorAll("#confidence-buttons .confidence-btn").length }; });
    assert(lay.bas <= lay.h && lay.dedans, `${vp.width}×${vp.height} (${scale} niveaux) : ` + JSON.stringify(lay));
    if (scale === 10) await shot(page, "fenetre-705-10");
    await page.click("#confidence-close"); await sleep(400);
    sansErreur(page);
    while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} }
  }
});

await S("QC3", "réglage Paramètres → Mes tours : Retirée masque la case et les Q (données gardées), reste Retirée au rechargement cache local effacé, Affichée les ramène", async () => {
  const { u, page } = await open({ seed: async (uid) => { await adb.doc(`users/${uid}/courses/c1`).set({ tourConfidences: [3, 4, null, null, null, null, null, null], tourDates: [iso(Date.now() - 3 * DAY), iso(Date.now() - DAY), null, null, null, null, null, null], tourDurations: [null, null, null, null, null, null, null, null], tourSupports: [null, null, null, null, null, null, null, null], tourQcm: [true, null, null, null, null, null, null, null], tourCount: 2 }, { merge: true }); } });
  await sleep(1200);
  assert((await marques(page)).join() === "0", "Q de départ : " + (await marques(page)).join());
  await page.evaluate(() => window.openSettingsModal()); await page.waitForSelector("#settings-modal-overlay.active", { timeout: 8000 }); await sleep(1200);
  await page.evaluate(() => { const c = document.querySelector('.settings-card[data-setting="tour-qcm"]'); c.scrollIntoView({ block: "center", behavior: "instant" }); });
  await sleep(500);
  const car = await page.evaluate(() => { const c = document.querySelector('.settings-card[data-setting="tour-qcm"]'); const r = c.getBoundingClientRect(); const sw = document.getElementById("tpx-qcm-switch"), th = sw.querySelector(".seg-thumb"); return { t: c.querySelector(".settings-card-title").textContent.trim(), vis: r.height > 0, on: sw.getAttribute("aria-checked"), thumb: Math.round(th.getBoundingClientRect().width), sw: Math.round(sw.getBoundingClientRect().width), opts: [].map.call(sw.querySelectorAll(".seg-opt"), (o) => o.textContent.trim()).join("|") }; });
  assert(car.t === "QCM fait" && car.vis && car.on === "true" && car.opts === "Affichée|Retirée" && car.thumb > 40 && car.thumb < car.sw, "carte : " + JSON.stringify(car));
  await shot(page, "reglage");
  await page.click('#tpx-qcm-switch .seg-opt-right'); await sleep(900);
  assert(await waitFor(async () => (await adb.doc(`users/${u.uid}/settings/preferences`).get()).data().tourQcmLine === false, { timeout: 10000 }), "tourQcmLine non enregistré");
  await page.evaluate(() => window.closeSettingsModal && window.closeSettingsModal()); await sleep(700);
  await page.evaluate(() => document.querySelector('[data-page="items"]').click()); await sleep(900);
  assert((await marques(page)).length === 0, "Q encore affiché après « Retirée »");
  await ouvrirTour(page, 2).catch(() => {});
  if (await modalOuverte(page)) { assert(!(await caseVisible(page)), "case encore visible après « Retirée »"); await page.click("#confidence-close"); await sleep(500); }
  assert((await cours(u.uid)).tourQcm?.[0] === true, "données perdues");
  /* rechargement, cache local effacé */
  await page.evaluate(() => { try { Object.keys(localStorage).filter((k) => /^tourQcmLine__/.test(k)).forEach((k) => localStorage.removeItem(k)); } catch (e) {} });
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => window.currentUser && document.getElementById("user-avatar"), { timeout: 60000 }); await sleep(2500);
  await page.evaluate(() => { const o = document.getElementById("tpx-onb-overlay"); if (o) o.remove(); if (window.__ednScrollLockOwners) window.__ednScrollLockOwners.clear(); if (window._ednScrollUnlock) window._ednScrollUnlock("onb"); document.body.style.overflow = ""; });
  await page.evaluate(() => document.querySelector('[data-page="items"]').click()); await sleep(1500);
  assert(await page.evaluate(() => window.tpxQcmActif() === false) && (await marques(page)).length === 0, "après rechargement : réglage perdu");
  /* Affichée */
  await page.evaluate(() => window.openSettingsModal()); await page.waitForSelector("#settings-modal-overlay.active", { timeout: 8000 }); await sleep(1200);
  await page.evaluate(() => document.querySelector('.settings-card[data-setting="tour-qcm"]').scrollIntoView({ block: "center", behavior: "instant" })); await sleep(400);
  await page.click('#tpx-qcm-switch .seg-opt-left'); await sleep(900);
  await page.evaluate(() => window.closeSettingsModal && window.closeSettingsModal()); await sleep(700);
  await page.evaluate(() => document.querySelector('[data-page="items"]').click()); await sleep(1000);
  assert((await marques(page)).join() === "0" && (await adb.doc(`users/${u.uid}/settings/preferences`).get()).data().tourQcmLine === true, "« Affichée » : Q absents ou réglage non enregistré");
  sansErreur(page);
});

await S("QC4", "fenêtre du tour : masquée depuis la To-Do en mode Compact, visible depuis le planning / la To-Do en Détaillé ; la modification d'un tour garde sa coche quand la case est masquée", async () => {
  const seed = async (uid) => { await adb.doc(`users/${uid}/courses/c1`).set({ tourConfidences: [3, null, null, null, null, null, null, null], tourDates: [iso(Date.now() - 3 * DAY), null, null, null, null, null, null, null], tourDurations: [null, null, null, null, null, null, null, null], tourSupports: [null, null, null, null, null, null, null, null], tourQcm: [true, null, null, null, null, null, null, null], tourCount: 1 }, { merge: true }); };
  const { u, page } = await open({ compact: true, seed });
  await page.evaluate(() => { window._tourFromChecklist = true; window.openTourModalFromChecklist("essai-qcm", "s1-c1"); }); await sleep(1000);
  assert((await modalOuverte(page)) && !(await caseVisible(page)), "To-Do en Compact : case visible");
  await page.click("#confidence-close"); await sleep(600);
  await page.evaluate((uid) => { localStorage.setItem("toursViewMode__" + uid, "classic"); }, u.uid);
  await page.evaluate(() => { window._tourFromChecklist = true; window.openTourModalFromChecklist("essai-qcm", "s1-c1"); }); await sleep(1000);
  assert((await modalOuverte(page)) && (await caseVisible(page)), "To-Do en Détaillé : case masquée");
  await page.click("#confidence-close"); await sleep(600);
  /* Compact : retirer le tour remet la case à null */
  await page.evaluate((uid) => { localStorage.setItem("toursViewMode__" + uid, "compact"); }, u.uid);
  await page.evaluate(() => { window.applyToursModeToStats && window.applyToursModeToStats(); window.renderItemsTable && window.renderItemsTable(); }); await sleep(900);
  await page.evaluate(() => document.querySelector("#items-table-body .tour-cell .ct-zone-l").click());
  await page.waitForSelector(".ct-rm-pop .ctrm-btn", { timeout: 5000 }); await sleep(500);
  await page.evaluate(() => document.querySelector(".ct-rm-pop .ctrm-btn").click());
  assert(await waitFor(async () => { const d = await cours(u.uid); return d.tourConfidences?.[0] == null && d.tourQcm?.[0] === null; }, { timeout: 15000 }), "retrait Compact : " + JSON.stringify(await cours(u.uid)));
  /* Compact : un tour ajouté ne porte pas de coche */
  await page.evaluate(() => document.querySelector("#items-table-body .tour-cell .ct-zone-r").click());
  await page.waitForSelector(".ct-conf-pop", { timeout: 5000 }); await sleep(500);
  await page.evaluate(() => { const bs = [...document.querySelectorAll(".ct-conf-pop button")]; (bs[2] || bs[0]).click(); });
  assert(await waitFor(async () => { const d = await cours(u.uid); return d.tourConfidences?.[0] != null && d.tourQcm?.[0] === null; }, { timeout: 15000 }), "ajout Compact : " + JSON.stringify(await cours(u.uid)));
  sansErreur(page);
});

await S("QC5", "hors ligne : la coche d'un tour enregistré sans réseau arrive sur le serveur au retour du réseau", async () => {
  const { u, page } = await open();
  await ouvrirTour(page, 0);
  await page.click("#confidence-modal .tpx-qcm-row"); await sleep(200); await choisirNiveau(page, 4);
  await proxyMode("down"); await sleep(500);
  await page.click("#btn-save-tour"); await sleep(6000);
  assert((await cours(u.uid)).tourQcm == null, "écrit alors que le réseau est coupé");
  await proxyMode("up");
  assert(await waitFor(async () => { const d = await cours(u.uid); return d.tourConfidences?.[0] === 4 && d.tourQcm?.[0] === true; }, { timeout: 60000 }), "coche non arrivée au retour du réseau : " + JSON.stringify(await cours(u.uid)));
  sansErreur(page);
});

await S("QC6", "superposition : le Q du tour survolé reste devant le tour suivant (PC, au repos sur téléphone)", async () => {
  const seed = async (uid) => { await adb.doc(`users/${uid}/courses/c1`).set({ tourConfidences: [3, 4, null, null, null, null, null, null], tourDates: [iso(Date.now() - 6 * DAY), iso(Date.now() - 2 * DAY), null, null, null, null, null, null], tourDurations: [null, null, null, null, null, null, null, null], tourSupports: [null, null, null, null, null, null, null, null], tourQcm: [true, true, null, null, null, null, null, null], tourCount: 2 }, { merge: true }); };
  const { page } = await open({ vp: { width: 1366, height: 900 }, seed });
  await sleep(1800);
  const pt = () => page.evaluate(() => { const m = document.querySelector('.tour-badge[data-tour="0"] .tpx-qcm-mk, .tour-badge:has(+ *) .tpx-qcm-mk') || document.querySelectorAll(".tpx-qcm-mk")[0]; m.scrollIntoView({ block: "center", behavior: "instant" }); const r = m.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width * 0.8, r.top + r.height / 2); return { x: r.left + r.width / 2, y: r.top + r.height / 2, ok: e === m || (e && m.contains(e)), el: e && (e.className || e.tagName) }; });
  let p = await pt();
  assert(p.ok, "au repos : le Q est recouvert : " + JSON.stringify(p));
  const b = await page.evaluate(() => { const t = document.querySelectorAll(".tpx-qcm-mk")[0].parentElement.getBoundingClientRect(); return { x: t.left + t.width / 2, y: t.top + t.height / 2 }; });
  await page.mouse.move(b.x, b.y); await sleep(700);
  p = await pt();
  assert(p.ok, "au survol du tour : le Q est recouvert : " + JSON.stringify(p));
  const { page: tel } = await open({ vp: TEL, seed });
  await sleep(1800);
  await tel.evaluate(() => document.querySelectorAll(".tpx-qcm-mk")[0].scrollIntoView({ block: "center", behavior: "instant" })); await sleep(400);
  const q = await tel.evaluate(() => { const m = document.querySelectorAll(".tpx-qcm-mk")[0], r = m.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width * 0.8, r.top + r.height / 2); return { w: r.width, ok: e === m || (e && m.contains(e)) }; });
  assert(q.ok && q.w === 14, "téléphone : " + JSON.stringify(q));
  await shot(tel, "repere-tel");
  sansErreur(page); sansErreur(tel);
});

const FC = (id, o) => ({ speId: "s1", recto: "<p>Recto " + id + "</p>", verso: "<p>Verso " + id + "</p>", itemId: null, interval: 0, nextReview: iso(Date.now() - 1000), lastReview: null, createdAt: iso(Date.now() - 30 * DAY), updatedAt: iso(Date.now() - 30 * DAY), source: "manuel", ...o });
async function sessionRecap(prefs, reponses) {
  const { page } = await open({ page0: "x", prefs, seed: async (uid) => { for (let i = 0; i < reponses.length; i++) await adb.doc(`users/${uid}/flashcards/f${i}`).set(FC("f" + i, {})); } });
  await page.waitForFunction(() => window.P1FlashAlgo, { timeout: 30000 });
  await page.evaluate(() => window.openFlashDrawer()); await sleep(1500);
  await page.evaluate(() => window.launchMultiFlashSession());
  await page.waitForSelector("#flashSessionOverlay.active .flash-reveal-btn", { timeout: 10000 }); await sleep(900);
  for (const r of reponses) {
    await page.evaluate(() => window._flashFlip()); await sleep(450);
    await page.evaluate((x) => window._flashEval(x), r); await sleep(700);
  }
  await page.waitForSelector(".flash-end-stats", { timeout: 15000 }); await sleep(600);
  const r = await page.evaluate(() => ({ lignes: [].map.call(document.querySelectorAll(".flash-end-stat"), (e) => e.textContent.replace(/\s+/g, " ").trim()), sub: document.querySelector(".flash-end-sub").textContent.trim() }));
  return { page, r };
}
await S("QC7", "récap des flashcards : Facile proposé → ligne « Faciles » (Sues sans les faciles, total inchangé)", async () => {
  const { page, r } = await sessionRecap({ flashSettings: { mode: "anki", easy: true } }, ["know", "easy", "easy", "hesitant"]);
  assert(r.lignes.length === 4 && /Ratéess*0/.test(r.lignes[0]) && /Hésitantess*1/.test(r.lignes[1]) && /Suess*1/.test(r.lignes[2]) && /Faciless*2/.test(r.lignes[3]) && /^4 cartes révisées/.test(r.sub), "récap : " + JSON.stringify(r));
  await shot(page, "recap-faciles");
  const st = await page.evaluate(() => { const e = document.querySelector(".flash-end-stat.easy"); return getComputedStyle(e).color; });
  assert(st === "rgb(3, 105, 161)", "couleur de la ligne : " + st);
  sansErreur(page);
});
await S("QC8", "récap : Facile proposé mais jamais choisi → « Faciles 0 » ; Facile désactivé et mode Simple → pas de ligne", async () => {
  let x = await sessionRecap({ flashSettings: { mode: "anki", easy: true } }, ["know", "hesitant"]);
  assert(x.r.lignes.length === 4 && /Faciless*0/.test(x.r.lignes[3]) && /Suess*1/.test(x.r.lignes[2]), "Facile jamais choisi : " + JSON.stringify(x.r));
  while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} }
  x = await sessionRecap({ flashSettings: { mode: "anki", easy: false } }, ["know", "hesitant"]);
  assert(x.r.lignes.length === 3, "Facile désactivé : " + JSON.stringify(x.r));
  while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} }
  x = await sessionRecap({ flashSettings: { mode: "simple", easy: true } }, ["know", "fail"]);
  assert(x.r.lignes.length === 3, "mode Simple : " + JSON.stringify(x.r));
});

try { /* scénarios déclarés ci-dessus */ } finally {
  const code = report();
  await browser.close(); await server.close?.(); await proxy.close?.();
  process.exit(code);
}

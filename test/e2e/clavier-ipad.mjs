/* Clavier virtuel sur tablette : fenêtre de carte (iPad en paysage) et « Nouveau créneau » (suggestions de cours).
   Le clavier est simulé : la hauteur de la zone visible (visualViewport) est réduite et l'événement resize est émis ;
   la mise en page, elle, est réelle. Un vrai clavier d'iPad n'est pas couvert (voir docs/QA.md).
   Vraie page + émulateurs. Lancer : node test/e2e/clavier-ipad.mjs [préfixes]   (KBSHOTS=1 : captures dans docs/captures-15-10/) */
import "./env-e2e.mjs";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, scenario, report, assert, adb } from "./lib.mjs";
import { compte, ouvrir, jour, point, sleep, attendre } from "./semaine-lib.mjs";

const only = process.argv.slice(2);
const want = (id) => only.length === 0 || only.some((p) => id.startsWith(p));
const OPEN = [];
const S = (id, title, fn) => (want(id) ? scenario(`${id} ${title}`, async () => { try { return await fn(); } finally { while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} } } }) : null);
const server = await startServer(), proxy = await startProxy(), browser = await launch();

const DIR = "docs/captures-15-10";
const IPAD_PAYSAGE = { width: 1180, height: 820, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const IPAD_MINI_PAYSAGE = { width: 1024, height: 768, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const IPAD_PORTRAIT = { width: 820, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const shot = async (pg, nom) => { if (process.env.KBSHOTS) await pg.screenshot({ path: `${DIR}/clavier-ipad-${nom}.png` }); };

/* clavier simulé : la zone visible passe à `h` px de haut (null = clavier fermé) */
const clavier = (pg, h) => pg.evaluate((h) => {
  const vv = window.visualViewport;
  if (!window.__kbMock) { window.__kbMock = true; Object.defineProperty(vv, "height", { get: () => window.__kbH || window.innerHeight, configurable: true }); }
  window.__kbH = h || 0; vv.dispatchEvent(new Event("resize"));
}, h);

async function compteCours() {
  const u = await compte({ courses: 5 });
  await adb.doc(`users/${u.uid}/subjects/s2`).set({ name: "Cardiologie", color: "#ef4444", order: 20, archivedAt: null, createdAt: new Date() });
  const noms = { d1: "Insuffisance cardiaque", d2: "Hypertension artérielle", d3: "Troubles du rythme" }, nums = { d1: 12, d2: 13, d3: 14 };
  for (const id of ["d1", "d2", "d3"]) await adb.doc(`users/${u.uid}/courses/${id}`).set({ subjectId: "s2", name: noms[id], order: nums[id] * 10, courseNum: nums[id], archivedAt: null, revisionMode: "libre", tourCount: 0, createdAt: new Date() });
  return u;
}

/* mesure de la fenêtre de carte */
const mesureCarte = (pg) => pg.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) }; };
  const m = document.querySelector("#flashEditOverlay .flash-edit-modal"), rec = document.getElementById("flashFormRecto"), ver = document.getElementById("flashFormVerso");
  const cl = document.getElementById("flashItemFieldWrap"), dr = document.getElementById("p1fcEditFlag"), tb = document.getElementById("flashSharedToolbar");
  const head = document.querySelector("#flashEditOverlay .flash-edit-header"), close = head.querySelector(".notes-close-btn"), foot = document.querySelector("#flashEditOverlay .flash-edit-footer"), body = document.querySelector("#flashEditOverlay .flash-edit-body");
  return { vv: Math.round(window.visualViewport.height), m: r(m), rec: r(rec), ver: r(ver), cl: r(cl), dr: r(dr), tb: r(tb), body: r(body), head: getComputedStyle(head).display, hd: r(head), close: r(close), foot: getComputedStyle(foot).display, defile: body.scrollHeight > body.clientHeight, kbClasses: document.body.className.split(/\s+/).filter((c) => /^tc-kb/.test(c)).join(" ") };
});
const ouvrirCarte = async (pg) => {
  await pg.evaluate(() => { window.speErrCurrentId = "s1"; window._flashNewCard(); });
  await pg.waitForSelector("#flashEditOverlay.active", { timeout: 8000 }); await sleep(900);
};

await S("KB1", "fenêtre de carte, iPad 1180 × 820 en paysage, clavier ouvert : recto, verso, classement et drapeau lisibles, dans la zone visible", async () => {
  const u = await compteCours();
  const { page, ctx } = await ouvrir(browser, u, { vp: IPAD_PAYSAGE, semaine: false }); OPEN.push(ctx);
  await ouvrirCarte(page);
  const repos = await mesureCarte(page);
  assert(repos.rec.top < repos.ver.top && repos.ver.top < repos.cl.top && repos.cl.top < repos.dr.top, "ordre recto, verso, classement, drapeau : " + JSON.stringify(repos));
  await page.tap("#flashFormRecto"); await sleep(500);
  await clavier(page, 470); await sleep(1100);
  const m = await mesureCarte(page);
  await shot(page, "carte-paysage");
  assert(m.kbClasses.includes("tc-kb-open"), "clavier non détecté : " + m.kbClasses);
  assert(m.head !== "none" && m.hd.h > 30 && m.hd.top >= -1 && m.close.top >= -1 && m.close.bottom <= m.vv, "en-tête ou croix de fermeture masqués : " + JSON.stringify({ head: m.head, hd: m.hd, close: m.close }));
  assert(m.rec.h >= 100 && m.ver.h >= 100, "champs écrasés : recto " + m.rec.h + " px, verso " + m.ver.h + " px");
  assert(m.rec.bottom <= m.ver.top, "recto et verso se chevauchent : " + JSON.stringify([m.rec, m.ver]));
  assert(m.m.bottom <= m.vv + 1 && m.m.top >= -1, "fenêtre hors de la zone visible : " + JSON.stringify(m.m) + " / " + m.vv);
  assert(m.tb.h > 20 && m.tb.top >= 0, "barre de mise en forme masquée : " + JSON.stringify(m.tb));
  assert(m.rec.top >= m.tb.bottom - 1 && m.rec.bottom <= m.body.bottom + 1, "recto hors du corps de la fenêtre : " + JSON.stringify([m.rec, m.body]));
  assert(m.foot !== "none" && m.defile, "pied absent ou corps non défilant : " + JSON.stringify({ foot: m.foot, defile: m.defile }));
  /* le classement et le drapeau s'atteignent en faisant défiler le corps */
  await page.evaluate(() => { const b = document.querySelector("#flashEditOverlay .flash-edit-body"); b.scrollTop = b.scrollHeight; }); await sleep(300);
  const bas = await mesureCarte(page);
  assert(bas.dr.bottom <= bas.body.bottom + 1 && bas.dr.h > 20 && bas.cl.h > 20, "classement ou drapeau inaccessible : " + JSON.stringify([bas.cl, bas.dr, bas.body]));
  /* saisie réelle dans le verso, après le recto */
  await page.evaluate(() => { const b = document.querySelector("#flashEditOverlay .flash-edit-body"); b.scrollTop = 0; });
  await page.tap("#flashFormRecto"); await page.keyboard.type("Signes ECG"); await page.evaluate(() => document.getElementById("flashFormVerso").scrollIntoView({ block: "center", behavior: "instant" })); await sleep(300);
  await page.tap("#flashFormVerso"); await page.keyboard.type("Onde delta"); await sleep(400);
  const txt = await page.evaluate(() => [document.getElementById("flashFormRecto").textContent, document.getElementById("flashFormVerso").textContent]);
  assert(txt[0] === "Signes ECG" && txt[1] === "Onde delta", "saisie : " + JSON.stringify(txt));
  /* clavier fermé : retour à l'état d'origine */
  await page.evaluate(() => document.activeElement && document.activeElement.blur()); await clavier(page, 0); await sleep(1200);
  const apres = await mesureCarte(page);
  assert(!apres.kbClasses.includes("tc-kb-open") && apres.head !== "none" && apres.foot !== "none", "état non rétabli : " + apres.kbClasses + " / " + apres.head);
  assert(Math.abs(apres.rec.h - repos.rec.h) <= 2 && Math.abs(apres.ver.h - repos.ver.h) <= 2, "hauteurs non rétablies : " + JSON.stringify([repos.rec, apres.rec, repos.ver, apres.ver]));
  assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
});

await S("KB2", "fenêtre de carte, iPad mini 1024 × 768 en paysage (zone visible ~ 400 px) : champs lisibles", async () => {
  const u = await compteCours();
  const { page, ctx } = await ouvrir(browser, u, { vp: IPAD_MINI_PAYSAGE, semaine: false }); OPEN.push(ctx);
  await ouvrirCarte(page);
  await page.tap("#flashFormVerso"); await sleep(500);
  await clavier(page, 400); await sleep(1100);
  const m = await mesureCarte(page);
  await shot(page, "carte-mini");
  assert(m.rec.h >= 100 && m.ver.h >= 100, "champs écrasés : " + m.rec.h + " / " + m.ver.h);
  assert(m.head !== "none" && m.hd.h > 30 && m.close.top >= -1 && m.close.bottom <= m.vv, "en-tête ou croix de fermeture masqués : " + JSON.stringify({ hd: m.hd, close: m.close }));
  assert(m.m.bottom <= m.vv + 1 && m.m.top >= -1, "fenêtre hors zone : " + JSON.stringify(m.m));
  assert(m.tb.h > 20 && m.foot !== "none", "barre ou pied masqués");
});

await S("KB3", "fenêtre de carte, iPad 820 × 1180 en portrait : zone visible haute, mise en page inchangée (en-tête visible)", async () => {
  const u = await compteCours();
  const { page, ctx } = await ouvrir(browser, u, { vp: IPAD_PORTRAIT, semaine: false }); OPEN.push(ctx);
  await ouvrirCarte(page);
  await page.tap("#flashFormRecto"); await sleep(500);
  await clavier(page, 820); await sleep(1100);
  const m = await mesureCarte(page);
  assert(m.kbClasses.includes("tc-kb-open"), "classes : " + m.kbClasses);
  assert(m.head !== "none" && m.rec.h >= 80 && m.ver.h >= 80, "portrait : " + JSON.stringify({ head: m.head, rec: m.rec.h, ver: m.ver.h }));
  assert(m.m.bottom <= m.vv + 1, "fenêtre sous le clavier : " + JSON.stringify(m.m));
});

/* « Nouveau créneau » : ouverture par la grille, titre « 1 » → suggestions de cours */
async function ouvrirCreneau(page) {
  const k = await jour(page, 2);
  const p = await point(page, k, 9 * 60 + 10);
  await page.touchscreen.tap(p.x, p.y); await sleep(250); await page.touchscreen.tap(p.x, p.y);
  await page.waitForFunction(() => { const o = document.getElementById("tpx-wk-ov"); return o && o.classList.contains("active") && document.getElementById("tpx-wk-ft"); }, { timeout: 8000 });
  await sleep(700);
}
const mesureCreneau = (pg) => pg.evaluate(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) }; };
  const d = document.querySelector("#tpx-wk-ov .tpx-wk-dlg"), ta = document.getElementById("tpx-wk-ft"), sug = document.getElementById("tpx-wk-sug"), body = document.querySelector("#tpx-wk-ov .tpx-wk-fb");
  const foot = document.querySelector("#tpx-wk-ov .tpx-wk-ff"), head = document.querySelector("#tpx-wk-ov .unified-modal-header"), close = head.querySelector(".notes-close-btn");
  const lignes = [].map.call(sug.querySelectorAll(".tpx-wk-sg"), (l) => r(l));
  return { vv: Math.round(window.visualViewport.height), d: r(d), ta: r(ta), sug: sug.hidden ? null : r(sug), lignes, body: r(body), foot: r(foot), head: r(head), close: r(close), kb: document.body.className.split(/\s+/).filter((c) => /^tc-kb/.test(c)).join(" ") };
});

for (const [id, vp, kb, nom] of [["KB4", IPAD_PAYSAGE, 470, "iPad 1180 × 820 en paysage"], ["KB5", IPAD_MINI_PAYSAGE, 400, "iPad mini 1024 × 768 en paysage"], ["KB6", IPAD_PORTRAIT, 820, "iPad 820 × 1180 en portrait"]]) {
  await S(id, `« Nouveau créneau », ${nom}, clavier ouvert : la fenêtre remonte, le champ et toutes les suggestions de cours (numéros) restent visibles`, async () => {
    const u = await compteCours();
    const { page, ctx } = await ouvrir(browser, u, { vp, semaine: true }); OPEN.push(ctx);
    await ouvrirCreneau(page);
    const repos = await mesureCreneau(page);
    await page.tap("#tpx-wk-ft"); await sleep(400);
    await clavier(page, kb); await sleep(1000);
    await page.keyboard.type("1"); await sleep(900);
    const m = await mesureCreneau(page);
    await shot(page, "creneau-" + id.toLowerCase());
    assert(m.kb.includes("tc-kb-open"), "clavier non détecté : " + m.kb);
    assert(m.d.top >= -1 && m.d.bottom <= m.vv + 1, "fenêtre hors de la zone visible : " + JSON.stringify(m.d) + " / " + m.vv + " (repos " + JSON.stringify(repos.d) + ")");
    assert(m.head.h > 30 && m.head.top >= -1 && m.close.top >= -1 && m.close.bottom <= m.vv && m.foot.bottom <= m.vv + 1, "en-tête, croix ou pied hors zone : " + JSON.stringify([m.head, m.close, m.foot]));
    assert(m.ta.top >= m.body.top - 1 && m.ta.bottom <= m.body.bottom + 1, "champ de saisie non visible : " + JSON.stringify([m.ta, m.body]));
    assert(m.lignes.length >= 3, "suggestions : " + m.lignes.length);
    const haut = Math.min(m.body.bottom, m.vv);
    const cachees = m.lignes.filter((l) => l.bottom > haut + 1);
    /* zone visible très basse : les suggestions restantes s'atteignent en faisant défiler le contenu, mais les 3 premières sont lisibles */
    assert(m.lignes.length - cachees.length >= (id === "KB5" ? 3 : m.lignes.length), cachees.length + " suggestion(s) sous le clavier ou rognée(s) : " + JSON.stringify({ lignes: m.lignes, haut }));
    /* choix d'une suggestion au doigt, puis clavier fermé : fenêtre revenue à sa place */
    await page.tap('#tpx-wk-sug [data-wkf="sug"][data-i="0"]'); await sleep(500);
    const lie = await page.evaluate(() => document.getElementById("tpx-wk-ft").value);
    assert(/Cours|1/.test(lie), "suggestion non choisie : " + lie);
    await page.evaluate(() => document.activeElement && document.activeElement.blur()); await clavier(page, 0); await sleep(1200);
    const f = await mesureCreneau(page);
    assert(!f.kb.includes("tc-kb-open") && Math.abs(f.d.top - repos.d.top) <= 3 && Math.abs(f.d.h - repos.d.h) <= 3, "fenêtre non rétablie : " + JSON.stringify([repos.d, f.d, f.kb]));
    assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
  });
}

const code = report();
await browser.close(); await server.close?.(); await proxy.close?.();
process.exit(code);

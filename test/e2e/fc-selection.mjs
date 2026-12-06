/* Flashcards : sélection dans la liste du cahier d'erreurs, comme les tâches du planning.
   FS1  PC : 1er clic sélectionne, 2e clic « Modifier la carte » (sélection gardée après fermeture, Échap la lève, cahier ouvert),
        Ctrl+clic + Suppr, clic droit → Modifier / Supprimer, Échap, clic ailleurs, Suppr sans sélection, Entrée.
   FSD  PC et téléphone : fenêtre d'import animée dès la 1re ouverture ; sélection gardée pendant toute l'ouverture de
        « Modifier la carte » et après un clic dans la fenêtre ; « Supprimer » dans la fenêtre : fenêtre fermée d'abord,
        carte encore visible et sélectionnée, effacement seulement une fois la fenêtre fermée, puis liste et serveur.
   FSR  PC, prefers-reduced-motion : « Supprimer » dans la fenêtre, effacement sans délai.
   Vraie page + émulateurs. Lancer : node test/e2e/fc-selection.mjs [préfixes] (FCSHOTS=1 : captures dans docs/captures-15-10/) */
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
const carte = (i) => ({ speId: "s1", itemId: null, recto: "<p>Question " + i + "</p>", verso: "<p>Réponse " + i + "</p>", interval: 3, nextReview: iso(Date.now() + (i + 2) * DAY), lastReview: iso(Date.now() - DAY), createdAt: iso(Date.now() - 9 * DAY), updatedAt: iso(Date.now() - 9 * DAY), source: "manuel" });
const LIGNES = "#speFlashView_manage .flash-list-row[data-fcid]";

async function cahier(vp, n, avant) {
  const u = await compte({ courses: 2 });
  for (let i = 0; i < n; i++) await adb.doc(`users/${u.uid}/flashcards/k${i}`).set(carte(i));
  const o = await ouvrir(browser, u, { vp, semaine: false }); OPEN.push(o.ctx);
  const { page } = o;
  page.on("dialog", (d) => { page.__errors.push("dialog : " + d.message()); d.dismiss().catch(() => {}); });
  if (avant) await avant(page);
  await page.evaluate(() => window.openSpeErrModal("s1"));
  assert(await attendre(() => page.evaluate((s, n) => document.querySelectorAll(s).length === n, LIGNES, n), 15000, 200), "liste des flashcards non affichée");
  await sleep(700);
  return { u, page };
}
const lignes = (page) => page.evaluate((s) => [...document.querySelectorAll(s)].map((r) => ({ id: r.getAttribute("data-fcid"), sel: r.classList.contains("is-sel") })), LIGNES);
const nbSel = (page) => page.evaluate(() => document.querySelectorAll("#speFlashView_manage .flash-list-row.is-sel").length);
const editOuverte = (page) => page.evaluate(() => document.getElementById("flashEditOverlay").classList.contains("active"));
const cahierOuvert = (page) => page.evaluate(() => document.getElementById("speErrOverlay").classList.contains("active"));
const serveur = async (uid) => (await adb.collection(`users/${uid}/flashcards`).get()).docs.map((d) => d.id);
const voir = (page, sel) => page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center" }), sel);
async function fermerEdit(page) {
  await page.click("#flashEditOverlay .notes-close-btn");
  assert(await attendre(async () => !(await editOuverte(page)), 4000, 100), "la croix ne ferme pas « Modifier la carte »");
  await sleep(400);
}
const sansErreur = (page) => assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));

await S("FS1", "PC : sélection, 2e clic = modifier (sélection gardée, Échap), Ctrl+clic + Suppr, clic droit, Échap, clic ailleurs, Entrée", async () => {
  const { u, page } = await cahier(PC, 4);
  let l = await lignes(page);
  assert(l.length === 4 && l.every((x) => x.id && !x.sel), "4 cartes identifiées, aucune sélectionnée : " + JSON.stringify(l));
  let rows = await page.$$(LIGNES);
  await rows[0].click(); await sleep(700);
  const s1 = await page.evaluate(() => {
    const r = document.querySelector("#speFlashView_manage .flash-list-row.is-sel"); if (!r) return null;
    const cs = getComputedStyle(r), p = document.createElement("i"); p.style.color = cs.getPropertyValue("--fcs"); document.body.appendChild(p); const fcs = getComputedStyle(p).color; p.remove();
    return { n: document.querySelectorAll("#speFlashView_manage .flash-list-row.is-sel").length, bl: cs.borderLeftWidth, bc: cs.borderTopColor, blc: cs.borderLeftColor, fcs, edit: document.getElementById("flashEditOverlay").classList.contains("active") };
  });
  assert(s1 && s1.n === 1 && s1.bl === "6px" && s1.bc === s1.fcs && s1.blc === s1.fcs && !s1.edit, "1er clic : " + JSON.stringify(s1));
  if (process.env.FCSHOTS) await page.screenshot({ path: `${DIR}/fc-selection-PC-selection.png` });
  await rows[0].click();
  assert(await attendre(() => editOuverte(page), 4000, 100), "2e clic : « Modifier la carte » non ouverte");
  await sleep(500);
  await fermerEdit(page);
  assert(await nbSel(page) === 1, "fenêtre fermée : la carte doit rester sélectionnée");
  await page.keyboard.press("Escape"); await sleep(250);
  assert(await nbSel(page) === 0 && await cahierOuvert(page), "Échap après fermeture : sélection levée, cahier ouvert");
  /* Ctrl+clic puis Suppr */
  rows = await page.$$(LIGNES);
  await rows[0].click(); await sleep(150);
  await page.keyboard.down("Control"); await rows[1].click(); await page.keyboard.up("Control"); await sleep(200);
  l = await lignes(page);
  const visees = l.filter((x) => x.sel).map((x) => x.id);
  assert(visees.length === 2, "Ctrl+clic : " + JSON.stringify(l));
  await page.keyboard.press("Delete");
  assert(await attendre(async () => { const c = await serveur(u.uid); return c.length === 2 && c.every((id) => !visees.includes(id)); }, 15000, 300), "Suppr : cartes non supprimées sur le serveur");
  await attendre(async () => (await lignes(page)).length === 2, 5000, 150);
  await sleep(500);
  l = await lignes(page);
  const toast = await page.evaluate(() => (document.querySelector(".tpx-fcs-toast") || {}).textContent || "");
  assert(l.length === 2 && l.every((x) => !visees.includes(x.id)) && toast === "", "Suppr, liste : " + JSON.stringify({ l, toast }));
  /* clic droit → Modifier / Supprimer */
  rows = await page.$$(LIGNES);
  await rows[0].click({ button: "right" }); await sleep(300);
  const m = await page.evaluate(() => { const c = document.querySelector(".tpx-fcs-ctx"); return c ? [...c.querySelectorAll(".tpx-wk-ctx-i span")].map((s) => s.textContent) : null; });
  assert(m && m.join("|") === "Modifier|Supprimer" && (await lignes(page))[0].sel, "clic droit : " + JSON.stringify(m));
  if (process.env.FCSHOTS) await page.screenshot({ path: `${DIR}/fc-selection-PC-clic-droit.png` });
  const sup = (await page.$$(".tpx-fcs-ctx .tpx-wk-ctx-i"))[1];
  await sup.click();
  assert(await attendre(async () => (await serveur(u.uid)).length === 1, 15000, 300), "« Supprimer » du menu : carte non supprimée");
  await attendre(async () => (await lignes(page)).length === 1, 5000, 150);
  await sleep(500);
  /* Échap, clic ailleurs, Suppr sans sélection */
  rows = await page.$$(LIGNES);
  await rows[0].click(); await sleep(150);
  await page.keyboard.press("Escape"); await sleep(300);
  assert(await nbSel(page) === 0 && await cahierOuvert(page), "Échap : sélection levée, cahier ouvert");
  await rows[0].click(); await sleep(150);
  await voir(page, "#speFlashView_manage .tpx-fcb-tx"); await page.click("#speFlashView_manage .tpx-fcb-tx"); await sleep(250);
  assert(await nbSel(page) === 0, "clic ailleurs : sélection levée");
  await page.keyboard.press("Delete"); await sleep(800);
  assert((await serveur(u.uid)).length === 1, "Suppr sans sélection : rien ne doit être supprimé");
  /* Entrée sur une carte focalisée */
  await page.focus(LIGNES); await page.keyboard.press("Enter");
  assert(await attendre(() => editOuverte(page), 4000, 100), "Entrée : « Modifier la carte » non ouverte");
  await sleep(400);
  await fermerEdit(page);
  sansErreur(page);
});

for (const [vn, vp] of [["PC", PC], ["tel", TEL]]) {
  await S("FSD-" + vn, `${vn} : import animé dès la 1re ouverture ; sélection gardée à l'ouverture de « Modifier la carte » ; « Supprimer » dans la fenêtre`, async () => {
    const { u, page } = await cahier(vp, 3);
    /* 1. fenêtre d'import : 1re et 2e ouverture animées */
    const imp = [];
    for (let n = 0; n < 2; n++) {
      await voir(page, ".tpx-fci-open"); await sleep(200);
      const h = await page.$(".tpx-fci-open");
      const box = await h.boundingBox();
      const pr = page.evaluate(() => new Promise((ok) => {
        const b = document.querySelector(".tpx-fci-open");
        b.addEventListener("click", () => {
          const o = document.getElementById("tpx-fci"); if (!o) return ok({ err: "fenêtre absente" });
          const m = o.querySelector(".tpx-fci-m");
          ok({ op0: +getComputedStyle(o).opacity, an: o.getAnimations().length + (m ? m.getAnimations().length : 0), on: o.classList.contains("is-on") });
        }, { once: true });
      }));
      await sleep(50);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      imp.push(await pr);
      await sleep(600);
      await page.click('#tpx-fci .notes-close-btn[data-a="fermer"]');
      await attendre(() => page.evaluate(() => !document.getElementById("tpx-fci").classList.contains("is-on")), 3000, 100);
      await sleep(500);
    }
    assert(imp.every((x) => !x.err && x.on && x.op0 < 0.5 && x.an > 0), "import, ouvertures 1 et 2 : " + JSON.stringify(imp));
    /* 2. sélection gardée pendant l'ouverture de « Modifier la carte » */
    const sel = '#speFlashView_manage .flash-list-row[data-fcid="k1"]';
    await voir(page, sel); await sleep(300);
    await page.click(sel + " .flash-list-recto"); await sleep(400);
    assert(await page.evaluate((s) => document.querySelector(s).classList.contains("is-sel"), sel), "1er clic : carte non sélectionnée");
    const box = await (await page.$(sel + " .flash-list-recto")).boundingBox();
    const tlP = page.evaluate((s) => new Promise((ok) => {
      const r = document.querySelector(s), ov = document.getElementById("flashEditOverlay"), rec = [];
      r.addEventListener("click", () => {
        const t0 = performance.now();
        (function tick() { const t = performance.now() - t0; rec.push({ t: Math.round(t), sel: r.isConnected && r.classList.contains("is-sel"), act: ov.classList.contains("active") }); if (t < 700) requestAnimationFrame(tick); else ok(rec); })();
      }, { once: true });
    }), sel);
    await sleep(50);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const tl = await tlP;
    const perdue = tl.filter((x) => !x.sel);
    assert(tl[tl.length - 1].act && perdue.length === 0 && tl.length >= 4 && tl[tl.length - 1].t >= 690, "2e clic, sélection pendant 700 ms : " + JSON.stringify({ n: tl.length, perdue: perdue.slice(0, 5), fin: tl[tl.length - 1] }));
    await sleep(300);
    await page.click("#flashEditTitle"); await sleep(250);
    assert(await page.evaluate((s) => document.querySelector(s).classList.contains("is-sel"), sel), "clic dans la fenêtre : sélection retirée");
    if (process.env.FCSHOTS) await page.screenshot({ path: `${DIR}/fc-selection-${vn}-modifier.png` });
    /* 3. « Supprimer » dans la fenêtre */
    assert(await page.evaluate(() => getComputedStyle(document.getElementById("flashEditDelBtn")).display !== "none"), "« Supprimer » absent de « Modifier la carte »");
    await voir(page, "#flashEditDelBtn"); await sleep(150);
    const db = await (await page.$("#flashEditDelBtn")).boundingBox();
    const dP = page.evaluate((s) => new Promise((ok) => {
      const r = document.querySelector(s), ov = document.getElementById("flashEditOverlay"), rec = [];
      document.getElementById("flashEditDelBtn").addEventListener("click", () => {
        const t0 = performance.now();
        (function tick() {
          const t = performance.now() - t0, c = r.isConnected;
          rec.push({ t: Math.round(t), act: ov.classList.contains("active"), ovOp: Math.round(+getComputedStyle(ov).opacity * 100) / 100, conn: c, sel: c && r.classList.contains("is-sel"), out: c && r.classList.contains("is-out"), op: c ? Math.round(+getComputedStyle(r).opacity * 100) / 100 : 0 });
          if (t < 1600) requestAnimationFrame(tick); else ok({ rec, reste: document.querySelectorAll(s).length, n: document.querySelectorAll("#speFlashView_manage .flash-list-row[data-fcid]").length });
        })();
      }, { once: true });
    }), sel);
    await sleep(50);
    await page.mouse.click(db.x + db.width / 2, db.y + db.height / 2);
    const d = await dP, R = d.rec, iOut = R.findIndex((x) => x.out), avant = iOut > 0 ? R.slice(0, iOut) : [];
    assert(R[0] && !R[0].act && R[0].conn && R[0].sel && !R[0].out && R[0].op >= 0.99, "Supprimer : fenêtre fermée tout de suite, carte visible et sélectionnée : " + JSON.stringify(R.slice(0, 3)));
    assert(iOut > 0 && R[iOut].ovOp <= 0.05 && avant.every((x) => x.conn && x.op >= 0.99 && x.sel), "effacement seulement après la fermeture : " + JSON.stringify({ iOut, a: R[iOut], avant: avant.slice(-3) }));
    assert(d.reste === 0 && d.n === 2 && R.some((x) => x.out && x.op < 0.5), "carte retirée de la liste : " + JSON.stringify({ reste: d.reste, n: d.n, fin: R.slice(-2) }));
    assert(await attendre(async () => !(await serveur(u.uid)).includes("k1"), 8000, 200), "carte non supprimée sur le serveur");
    assert((await serveur(u.uid)).length === 2, "les autres cartes doivent rester");
    sansErreur(page);
  });
}

await S("FSR", "PC, mouvement réduit : « Supprimer » dans la fenêtre, effacement sans délai", async () => {
  const { u, page } = await cahier(PC, 2, (p) => p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]));
  const sel = '#speFlashView_manage .flash-list-row[data-fcid="k0"]';
  await voir(page, sel); await sleep(200);
  await page.click(sel); await sleep(250); await page.click(sel);
  assert(await attendre(() => editOuverte(page), 4000, 100), "« Modifier la carte » non ouverte");
  await sleep(400);
  const db = await (await page.$("#flashEditDelBtn")).boundingBox();
  const dP = page.evaluate((s) => new Promise((ok) => {
    const r = document.querySelector(s);
    document.getElementById("flashEditDelBtn").addEventListener("click", () => {
      const t0 = performance.now();
      (function tick() { if (r.classList.contains("is-out")) return ok(Math.round(performance.now() - t0)); if (performance.now() - t0 > 1000) return ok(null); requestAnimationFrame(tick); })();
    }, { once: true });
  }), sel);
  await sleep(50);
  await page.mouse.click(db.x + db.width / 2, db.y + db.height / 2);
  const t = await dP;
  assert(t !== null && t < 250, "is-out sans délai : " + t + " ms");
  assert(await attendre(async () => !(await serveur(u.uid)).includes("k0"), 8000, 200), "carte non supprimée sur le serveur");
  sansErreur(page);
});

try { /* scénarios déclarés ci-dessus */ } finally {
  const code = report();
  await browser.close(); await server.close?.(); await proxy.close?.();
  process.exit(code);
}

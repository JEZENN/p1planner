/* Fin du chargement : le squelette s'efface bloc par bloc pendant que la vraie page apparaît au même endroit, mesuré
   image par image ; champ « ami » : exemple caché dès qu'il est actif. Vraie page + émulateurs.
   Lancer : node test/e2e/skel-fondu.mjs [préfixes]   (SHOTS=<dossier> : images du fondu) */
import "./env-e2e.mjs";
import fs from "node:fs";
import puppeteer from "puppeteer-core";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { BASE, launch, mkUser, adb, scenario, report, assert, sleep } from "./lib.mjs";

const only = process.argv.slice(2);
const S = (id, title, fn) => (only.length === 0 || only.some((p) => id.startsWith(p)) ? scenario(`${id} ${title}`, fn) : null);
const server = await startServer(), proxy = await startProxy(), browser = await launch();
/* Barres de défilement visibles (le mode sans interface les masque par défaut). */
const avecBarres = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH, headless: "new", ignoreDefaultArgs: ["--hide-scrollbars"], args: ["--no-sandbox", "--disable-gpu", "--window-size=1280,900"] });
const SHOTS = process.env.SHOTS || "";
const PC = { width: 1366, height: 900 };
const TEL = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

/* Posée avant le chargement : à chaque image, opacité réelle des blocs du squelette et des vrais blocs. */
const SONDE = (redessiner) => {
  const im = (window.__im = []);
  const op = (e) => { let o = 1; for (; e && e.nodeType === 1; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === "none" || c.visibility === "hidden") return 0; o *= +c.opacity; } return o; };
  let vu = false, fondus = 0;
  (function tick() {
    const sk = document.getElementById("p1-skel"), h = document.documentElement;
    const montre = !!sk && getComputedStyle(sk).display !== "none" && sk.getBoundingClientRect().height > 0;
    if (montre) vu = true;
    if (vu && document.body) {
      const tous = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetWidth);
      const paires = [], faux = [], vrais = [];
      const lier = (a, b) => {
        const A = tous(a), B = tous(b);
        A.forEach((e, i) => { faux.push(+op(e).toFixed(3)); });
        B.forEach((e) => { vrais.push(+op(e).toFixed(3)); });
        A.forEach((e, i) => { if (B[i] && montre) paires.push([+op(e).toFixed(3), +op(B[i]).toFixed(3), a, i]); });
      };
      lier("#p1-skel .p1-sk-navbar", ".app-nav");
      lier("#p1-skel .p1-sk-j", ".edn-jrev-btn");
      lier("#p1-skel .p1-sk-todo", "#global-todo-btn");
      lier("#p1-skel .p1-sk-tools > .p1-sk", ".app-page.active .filter-bar > *");
      lier("#p1-skel .p1-sk-head", ".app-page.active .section-header");
      lier("#p1-skel .p1-sk-card", ".app-page.active .specialty-card");
      const nb = montre && sk.querySelector(".p1-sk-navbar").getBoundingClientRect();
      const nav = document.querySelector(".app-nav"), r = nav && nav.offsetWidth ? nav.getBoundingClientRect() : null;
      const fondu = h.classList.contains("p1-skel-fondu"), cale = h.classList.contains("p1-skel-cale");
      im.push({ t: performance.now(), montre, fondu, cale, faux, vrais, paires, pos: nb ? [nb.left, nb.top, nb.width].map((v) => Math.round(v * 10) / 10).join() : null, nav: r ? Math.round(r.left * 10) / 10 + "," + Math.round(r.width * 10) / 10 : null,
        fab: tous(".tpx-trial-fab, .tpx-premium-fab").map((e) => +op(e).toFixed(2)) });
      if (redessiner && fondu && !cale && ++fondus === 4) { const g = document.getElementById("dashboard-specialties"); g.innerHTML = g.innerHTML; window.__redessine = true; }
    }
    requestAnimationFrame(tick);
  })();
};

async function compte({ vp = PC, theme = "light", j = false, courses = 6, matieres = 4, nav = browser, calme = false } = {}) {
  const u = await mkUser({ courses });
  for (let i = 2; i <= matieres; i++) await adb.doc(`users/${u.uid}/subjects/s${i}`).set({ name: "Matiere" + i, color: "#3b82f6", order: i * 10, archivedAt: null, createdAt: new Date() });
  await adb.doc(`users/${u.uid}/settings/preferences`).set({ ednOnboardingVersion: 3, theme }, { merge: true });
  const ctx = await nav.createBrowserContext(), page = await ctx.newPage();
  page.__errors = []; page.on("pageerror", (e) => page.__errors.push(String(e.message || e)));
  await page.setViewport(vp);
  if (calme) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.goto(BASE + "/tableur.html", { waitUntil: "load" });
  await page.waitForFunction(() => window.__authApi && window.__auth, { timeout: 30000 });
  await page.evaluate(async (e, p) => { await window.__authApi.signInWithEmailAndPassword(window.__auth, e, p); }, u.email, u.password);
  await page.waitForFunction(() => window._p1GetCoursesById && Object.keys(window._p1GetCoursesById()).length > 0 && window.firebaseDataLoaded !== false, { timeout: 40000 });
  await sleep(1200);
  await page.evaluate((t, uid, on) => { localStorage.setItem("theme", t); if (on) localStorage.setItem("jMethodEnabled__" + uid, "1"); else localStorage.removeItem("jMethodEnabled__" + uid); }, theme, u.uid, j);
  return { u, page, ctx };
}
const fini = (page) => page.waitForFunction(() => !document.getElementById("p1-skel") && !/p1-skel(-fondu|-cale|-out|-in)?(\s|$)/.test(document.documentElement.className), { timeout: 30000 });
async function recharger(page, { redessiner = false, images = null } = {}) {
  await page.evaluateOnNewDocument(SONDE, redessiner);
  let cdp = null; const film = [];
  if (images && SHOTS) {
    cdp = await page.createCDPSession();
    cdp.on("Page.screencastFrame", (e) => { film.push([e.metadata.timestamp, e.data]); cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => {}); });
    await cdp.send("Page.startScreencast", { format: "png", maxWidth: 900, maxHeight: 900 });
  }
  await page.reload({ waitUntil: "domcontentloaded" });
  await fini(page);
  await sleep(700);
  const r = await page.evaluate(() => ({ im: window.__im, origine: performance.timeOrigin }));
  if (cdp) {
    await cdp.send("Page.stopScreencast");
    const f = r.im.filter((i) => i.fondu);
    const pris = film.filter((x) => { const t = x[0] * 1000 - r.origine; return f.length && t > f[0].t - 40 && t < f.at(-1).t + 60; });
    [0, 0.3, 0.5, 0.7, 1].forEach((q, k) => { const x = pris[Math.round(q * (pris.length - 1))]; if (x) fs.writeFileSync(`${SHOTS}/${images}-${k}.png`, Buffer.from(x[1], "base64")); });
  }
  return r.im;
}

function verifierFondu(im) {
  const vides = im.filter((i) => Math.max(0, ...i.faux, ...i.vrais) < 0.3);
  assert(!vides.length, `page vide sur ${vides.length} images : ${JSON.stringify(vides.slice(0, 3))}`);
  const f = im.filter((i) => i.fondu);
  assert(f.length > 8, "fondu absent ou trop court : " + f.length + " images");
  assert(f.some((i) => i.faux.some((v) => v > 0.2 && v < 0.8)), "pas de valeur intermédiaire");
  assert(f.some((i) => Math.max(...i.faux) > 0.6 && Math.min(...i.faux) < 0.4), "pas de décalage d'un bloc à l'autre");
  const sous = f.flatMap((i) => i.paires).filter(([a, b]) => a + b > 1.15);
  assert(!sous.length, "vrai bloc visible sous un bloc encore plein : " + JSON.stringify(sous.slice(0, 4)));
  const trous = f.flatMap((i) => i.paires).filter(([a, b]) => a + b < 0.8);
  assert(!trous.length, "trou entre le bloc et le vrai bloc : " + JSON.stringify(trous.slice(0, 4)));
  const avant = im.slice(0, im.indexOf(f[0])).filter((i) => i.montre).slice(-10);
  const pos = [...new Set(avant.concat(f.filter((i) => i.montre)).map((i) => i.pos))];
  assert(pos.length === 1, "le squelette a bougé : " + JSON.stringify(pos));
  const depart = f.find((i) => i.faux.some((v) => v < 0.99)) || f.at(-1);
  assert(depart.t - f[0].t < 1900, "départ tardif : " + Math.round(depart.t - f[0].t) + " ms");
  assert(f.at(-1).t - depart.t < 1000, "fondu trop long : " + Math.round(f.at(-1).t - depart.t) + " ms");
  const fabs = f.filter((i) => i.cale).flatMap((i) => i.fab).filter((v) => v > 0);
  assert(!fabs.length, "bouton flottant visible par-dessus le squelette plein");
}
async function verifierFin(page, im) {
  const dernier = im.at(-1);
  assert(dernier.vrais.length >= 6 && dernier.vrais.every((v) => v === 1), "blocs pas tous à opacité 1 : " + JSON.stringify(dernier.vrais));
  const r = await page.evaluate(() => {
    const p = document.querySelector(".app-nav-pill"), b = document.querySelector(".app-nav-btn.active");
    const c = document.querySelector(".specialty-card").getBoundingClientRect();
    const sur = document.elementFromPoint(c.left + c.width / 2, c.top + Math.min(c.height / 2, 40));
    const restes = document.getAnimations().filter((a) => a.constructor.name === "Animation" && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest(".app-nav, .app-page.active .filter-bar, .app-page.active .section-header, .specialties-grid"));
    return {
      skel: !!document.getElementById("p1-skel"), classes: document.documentElement.className,
      pastille: p && b ? [Math.abs(p.getBoundingClientRect().left - b.getBoundingClientRect().left), Math.abs(p.getBoundingClientRect().width - b.getBoundingClientRect().width)] : null,
      cliquable: !!(sur && sur.closest(".specialty-card")), restes: restes.length
    };
  });
  assert(!r.skel && !/p1-skel(-fondu|-cale)/.test(r.classes), "squelette ou classes restants : " + JSON.stringify(r));
  assert(r.pastille && r.pastille[0] <= 2 && r.pastille[1] <= 2, "pastille mal placée : " + JSON.stringify(r.pastille));
  assert(r.cliquable, "page non cliquable");
  assert(r.restes === 0, "animations non annulées : " + r.restes);
  assert(!page.__errors.length, "erreurs JS : " + page.__errors.join(" | "));
}

try {
  for (const [nomVp, vp] of [["pc", PC], ["tel", TEL]]) {
    for (const theme of ["light", "dark", "pastel"]) {
      for (const j of [true, false]) {
        await S(`F-${nomVp}-${theme}-${j ? "J" : "sansJ"}`, "fondu image par image", async () => {
          const { page, ctx } = await compte({ vp, theme, j });
          try {
            const im = await recharger(page, { images: j ? `fondu-${nomVp}-${theme}` : null });
            verifierFondu(im);
            const boutonJ = await page.evaluate(() => { const b = document.querySelector(".edn-jrev-btn"); return !!b && !!b.offsetWidth; });
            assert(boutonJ === j, "bouton « Révisions J » : " + boutonJ);
            await verifierFin(page, im);
          } finally { await ctx.close(); }
        });
      }
    }
  }

  await S("R", "liste reconstruite pendant le fondu : les nouvelles cases reprennent au même point", async () => {
    const { page, ctx } = await compte({ j: true });
    try {
      const im = await recharger(page, { redessiner: true });
      assert(await page.evaluate(() => window.__redessine === true), "la liste n'a pas été reconstruite pendant le fondu");
      verifierFondu(im);
      await verifierFin(page, im);
    } finally { await ctx.close(); }
  });

  for (const [hauteur, matieres] of [[900, 1], [1500, 2], [900, 12]]) {
    await S(`B-${hauteur}-${matieres}`, "barres de défilement visibles : ni le squelette ni la page ne bougent", async () => {
      const { page, ctx } = await compte({ vp: { width: 1280, height: hauteur }, matieres, courses: 2, nav: avecBarres });
      try {
        const im = await recharger(page);
        verifierFondu(im);
        const f = im.indexOf(im.find((i) => i.fondu));
        const navs = [...new Set(im.slice(f + 3).map((i) => i.nav).filter(Boolean))];
        assert(navs.length === 1, "la vraie page bouge après le départ du fondu : " + JSON.stringify(navs));
        await verifierFin(page, im);
      } finally { await ctx.close(); }
    });
  }

  for (const [nomVp, vp] of [["pc", PC], ["tel", TEL]]) {
    await S("C-" + nomVp, "animations réduites : pas de fondu, page affichée directement", async () => {
      const { page, ctx } = await compte({ vp, calme: true, j: true });
      try {
        const im = await recharger(page);
        assert(!im.some((i) => i.fondu || i.cale), "un fondu a eu lieu");
        assert(!im.some((i) => i.montre && i.vrais.some((v) => v > 0)), "squelette et page affichés ensemble");
        await verifierFin(page, im);
      } finally { await ctx.close(); }
    });
  }

  for (const theme of ["light", "dark", "pastel"]) {
    await S("A-" + theme, "champ ami : exemple visible au repos, caché au clic, de retour ensuite", async () => {
      const { page, ctx } = await compte({ theme });
      try {
        await page.evaluate(() => { document.getElementById("tpx-onb-overlay")?.remove(); window.__ednScrollLockOwners?.clear(); window.p1SetTheme(localStorage.getItem("theme")); window.openFriendsModal(); });
        await page.waitForSelector("#friends-add-input", { visible: true });
        await sleep(600);
        const couleur = () => page.evaluate(() => getComputedStyle(document.getElementById("friends-add-input"), "::placeholder").color);
        const cachee = (c) => /rgba\(.*,\s*0\)$/.test(c);
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        const repos = await couleur();
        assert(!cachee(repos), "exemple invisible au repos : " + repos);
        await page.click("#friends-add-input"); await sleep(200);
        const actif = await couleur();
        assert(cachee(actif), "exemple encore visible au clic : " + actif);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/ami-${theme}.png` });
        await page.click(".friends-add-label"); await sleep(200);
        assert((await couleur()) === repos, "exemple absent après avoir quitté le champ vide : " + (await couleur()));
        assert(!page.__errors.length, "erreurs JS : " + page.__errors.join(" | "));
      } finally { await ctx.close(); }
    });
  }
} finally {
  const code = report();
  await browser.close(); await avecBarres.close(); server.close(); proxy.close?.();
  process.exit(code);
}

/* « Mes cours » et « Entraînements » : colonnes déplaçables (appui prolongé), colonne « Ressources faites » masquable,
   liste des numéros de « Nouveau créneau » bornée au clavier, entrée des Nouveautés.
   Vraies souris / vrais doigts (CDP) ; l'état serveur est relu par le SDK d'administration de l'émulateur.
   Le toucher et le clavier sont émulés : un iPad / iPhone réel n'est pas couvert (voir docs/QA.md).
   Lancer : node test/e2e/colonnes.mjs [préfixes]   (COLSHOTS=dossier : captures) */
import "./env-e2e.mjs";
import admin from "firebase-admin";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, scenario, report, assert, adb, proxyMode } from "./lib.mjs";
import { compte, ouvrir, pret, pc, ipad, tel, jour, point, sleep, attendre } from "./semaine-lib.mjs";

const only = process.argv.slice(2);
const want = (id) => only.length === 0 || only.some((p) => id === p);
const OPEN = [];
const S = (id, title, fn) => (want(id) ? scenario(`${id} ${title}`, async () => { try { return await fn(); } finally { while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} } } }) : null);
const server = await startServer(), proxy = await startProxy(), browser = await launch();
const SHOTS = process.env.COLSHOTS || "";
const shot = async (pg, nom) => { if (SHOTS) await pg.screenshot({ path: `${SHOTS}/${nom}.png` }); };

const DEF = "num,name,specialty,tours,days,resources";
const TB = "#page-items .items-container > .items-table";
const PC = pc(1440), IPAD = ipad(820, 1180), TEL = tel();

/* compte avec une liste variée : deux matières, tours faits, ressources cochées */
async function compteCols({ n = 14, prefs = {} } = {}) {
  const u = await compte({ courses: n, prefs: Object.assign({ selectedResources: ["annale", "tutorat", "prepa"] }, prefs) });
  await adb.doc(`users/${u.uid}/subjects/s2`).set({ name: "Cardiologie", color: "#ef4444", order: 20, archivedAt: null, createdAt: new Date() });
  for (let i = 1; i <= n; i += 2) await adb.doc(`users/${u.uid}/courses/c${i}`).set({ subjectId: "s2", name: "Insuffisance cardiaque " + i, resources: { annale: true, prepa: i % 4 === 1 } }, { merge: true });
  return u;
}
const pref = async (uid) => (await adb.doc(`users/${uid}/settings/preferences`).get()).data() || {};
const ordreServeur = async (uid) => ((await pref(uid)).coursesColOrder || []).join();

async function aller(page, p) { await page.evaluate((p) => document.querySelector(`.app-nav-btn[data-page="${p}"]`).click(), p); await sleep(500); }
async function cours(u, vp = PC, extra = {}) {
  const r = await ouvrir(browser, u, Object.assign({ vp, semaine: false }, extra)); OPEN.push(r.ctx);
  await aller(r.page, "items");
  await r.page.waitForSelector("#items-table-body tr td", { timeout: 20000 });
  await sleep(700);
  return r;
}

/* ordre visuel des intitulés et de la première ligne */
const vue = (pg, t = TB) => pg.evaluate((TB) => {
  const vis = (p) => [...p.children].filter((c) => c.getBoundingClientRect().width > 0).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((c) => c.dataset.col).join();
  const t = document.querySelector(TB);
  return { tete: vis(t.tHead.rows[0]), ligne: t.tBodies[0].rows[0] ? vis(t.tBodies[0].rows[0]) : "" };
}, t);
/* écart maximal (px) entre chaque case et son intitulé, sur les 12 premières lignes */
const decalage = (pg, t = TB) => pg.evaluate((TB) => {
  const t = document.querySelector(TB), h = {}; [...t.tHead.rows[0].children].forEach((c) => { h[c.dataset.col] = c.getBoundingClientRect(); });
  let max = 0;
  [...t.tBodies[0].rows].slice(0, 12).forEach((l) => [...l.children].forEach((c) => { const r = c.getBoundingClientRect(), x = h[c.dataset.col]; if (x.width) max = Math.max(max, Math.abs(r.left - x.left), Math.abs(r.width - x.width)); }));
  return Math.round(max * 10) / 10;
}, t);
const lignes = (pg) => pg.evaluate(() => [...document.querySelectorAll("#items-table-body tr")].slice(0, 8).map((l) => l.querySelector('[data-col="name"]').textContent.trim()).join("|"));
const triClasses = (pg) => pg.evaluate((TB) => [...document.querySelector(TB).tHead.querySelectorAll("th[data-sort]")].map((h) => h.dataset.sort + ":" + h.querySelector("i").className + ":" + h.className).join(";"), TB);
const restes = (pg, t = TB) => pg.evaluate((TB) => {
  let n = document.querySelectorAll(".tpx-cols-voile, .tpx-col-plaque, .tpx-col-prise, .tpx-col-teinte, .tpx-cols-hote, .tpx-cols-fige").length;
  document.querySelector(TB).querySelectorAll("th, td").forEach((c) => { if (c.style.transform || c.style.willChange || c.style.transition) n++; });
  return n;
}, t);
const centre = (pg, k, t = TB) => pg.evaluate((TB, k) => {
  const th = document.querySelector(`${TB} thead th[data-col="${k}"]`); let r = th.getBoundingClientRect();
  if (r.top < 90 || r.bottom > window.innerHeight - 90) { window.scrollBy(0, r.top - 250); r = th.getBoundingClientRect(); }
  return { x: r.left + r.width / 2, y: r.top + r.height * 0.65, g: r.left, d: r.right, w: r.width, h: r.height };
}, t, k);
/* distance à parcourir : nombre de px, ou { k, cote } = bord gauche / droit d'une autre colonne */
async function ecartVers(pg, k, dest, t) {
  if (typeof dest === "number") return dest;
  const a = await centre(pg, k, t), b = await centre(pg, dest.k, t);
  return dest.cote === "g" ? b.g - a.g : b.d - a.d;
}
const posee = (pg) => pg.waitForFunction(() => !document.querySelector(".tpx-col-plaque, .tpx-cols-voile"), { timeout: 8000 });

async function souris(pg, k, dest, o = {}) {
  await centre(pg, k, o.t); await sleep(80);
  const p = await centre(pg, k, o.t), dx = await ecartVers(pg, k, dest, o.t);
  await pg.mouse.move(p.x, p.y); await pg.mouse.down();
  try { await pg.waitForSelector(".tpx-cols-voile", { timeout: 4000 }); } catch (e) { await pg.mouse.up(); return false; }
  if (o.pris) await o.pris();
  for (let i = 1; i <= 14; i++) await pg.mouse.move(p.x + (dx * i) / 14, p.y);
  await sleep(120);
  if (o.mi) await o.mi();
  if (o.annule) await pg.keyboard.press("Escape");
  await pg.mouse.up(); await posee(pg); await sleep(250);
  return true;
}
/* doigt réel (CDP) : appui prolongé puis glissé ; rapide = glissé immédiat (défilement) */
async function doigt(pg, k, dx, o = {}) {
  await centre(pg, k, o.t); await sleep(120);
  const p = await centre(pg, k, o.t), c = await pg.createCDPSession();
  const t = (type, x) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: p.y }] });
  await t("touchStart", p.x);
  if (!o.rapide) await sleep(520);
  const leve = await pg.evaluate(() => !!document.querySelector(".tpx-cols-voile"));
  const n = o.rapide ? 8 : 14;
  for (let i = 1; i <= n; i++) { await t("touchMove", p.x + (dx * i) / n); await sleep(o.rapide ? 8 : 16); }
  if (o.attente) await sleep(o.attente);
  if (o.mi) await o.mi();
  await t("touchEnd"); await c.detach();
  await posee(pg); await sleep(350);
  return leve;
}

/* ── 1. souris ─────────────────────────────────────────────────────────── */
await S("C1", "souris : glisser, tri conservé, clic court trie, Échap, appui sans bouger, aucun style résiduel", async () => {
  const u = await compteCols(), { page } = await cours(u);
  assert((await vue(page)).tete === DEF, "ordre d'origine : " + JSON.stringify(await vue(page)));
  /* clic court : trie, sans soulever */
  const l0 = await lignes(page), p = await centre(page, "name");
  await page.mouse.click(p.x, p.y); await sleep(500);
  const l1 = await lignes(page), t1 = await triClasses(page);
  assert(l1 !== l0 || /fa-sort-(up|down)/.test(t1), "le clic court ne trie pas");
  /* glisser « Ressources » avant l'intitulé : ordre changé, tri et lignes inchangés */
  const ok = await souris(page, "resources", { k: "name", cote: "g" }, { mi: () => shot(page, "geste-souris") });
  const v = await vue(page), att = "num,resources,name,specialty,tours,days";
  assert(ok && v.tete === att && v.ligne === att, "déplacement : " + JSON.stringify([ok, v]));
  assert(await lignes(page) === l1 && await triClasses(page) === t1, "le dépôt a changé le tri");
  assert(await decalage(page) <= 1, "cases décalées : " + await decalage(page));
  assert(await restes(page) === 0, "style résiduel : " + await restes(page));
  assert(await attendre(async () => await ordreServeur(u.uid) === att, 15000, 200), "non enregistré : " + await ordreServeur(u.uid));
  /* Échap annule */
  await souris(page, "days", { k: "num", cote: "g" }, { annule: true });
  assert((await vue(page)).tete === att && await restes(page) === 0, "Échap : " + JSON.stringify(await vue(page)));
  /* appui prolongé sans bouger : rien ne change, pas de tri */
  const q = await centre(page, "name");
  await page.mouse.move(q.x, q.y); await page.mouse.down(); await page.waitForSelector(".tpx-cols-voile", { timeout: 4000 }); await page.mouse.up(); await posee(page); await sleep(500);
  assert((await vue(page)).tete === att && await lignes(page) === l1 && await triClasses(page) === t1 && await restes(page) === 0, "appui sans bouger : " + JSON.stringify([await vue(page), await lignes(page) === l1]));
  /* le clic court trie toujours après des déplacements */
  const r = await centre(page, "name"); await page.mouse.click(r.x, r.y); await sleep(500);
  assert(await triClasses(page) !== t1 || await lignes(page) !== l1, "le tri ne répond plus");
  assert((await ordreServeur(u.uid)) === att, "ordre serveur modifié par un geste annulé");
  assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
});

/* ── 2. toucher (émulé) ────────────────────────────────────────────────── */
for (const [id, vp, nom] of [["C2A", IPAD, "iPad 820"], ["C2B", TEL, "téléphone 390"]]) {
  await S(id, `doigt, ${nom} : glissé rapide = défilement, appui prolongé = déplacement, défilement au bord, page immobile`, async () => {
    const u = await compteCols(), { page } = await cours(u, vp);
    const larg = await page.evaluate(() => { const c = document.querySelector("#page-items .items-container"); return c.scrollWidth - c.clientWidth; });
    const sx = () => page.evaluate(() => document.querySelector("#page-items .items-container").scrollLeft);
    const raz = async () => { await page.evaluate(() => { document.querySelector("#page-items .items-container").scrollLeft = 0; }); await sleep(250); };
    if (larg > 40) {
      await doigt(page, "name", -130, { rapide: true });
      assert(await sx() > 20 && (await vue(page)).tete === DEF, "glissé rapide : " + JSON.stringify([larg, await sx(), await vue(page)]));
      await raz();
    }
    await centre(page, "num"); const y1 = await page.evaluate(() => window.scrollY);
    const w = (await centre(page, "name")).w;
    const leve = await doigt(page, "num", w, { mi: () => shot(page, "geste-" + id.toLowerCase()) });
    const v = await vue(page), att = "name,num,specialty,tours,days,resources";
    assert(leve && v.tete === att && v.ligne === att, "échange des deux premières : " + JSON.stringify([leve, v]));
    assert(Math.abs(await page.evaluate(() => window.scrollY) - y1) < 2, "la page a bougé verticalement");
    assert(await decalage(page) <= 1 && await restes(page) === 0, "décalage ou style résiduel");
    await raz();
    if (larg > 40) {
      const p = await centre(page, "name"); let max = 0;
      await doigt(page, "name", vp.width - 14 - p.x, { attente: 2800, mi: async () => { max = await sx(); } });
      const w2 = await vue(page);
      assert(max > 40 && w2.tete.endsWith("name") && w2.ligne === w2.tete, "défilement au bord : " + JSON.stringify([max, larg, w2]));
      await raz();
    }
    const t0 = await triClasses(page), l0 = await lignes(page), q = await centre(page, "specialty");
    await page.touchscreen.tap(q.x, q.y); await sleep(600);
    assert(await triClasses(page) !== t0 || await lignes(page) !== l0, "un toucher court ne trie pas");
    assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
  });
}

/* ── 3. compte ─────────────────────────────────────────────────────────── */
await S("C3", "compte : enregistré, repris sur un 2e appareil, suivi en direct, autre compte inchangé, clé inconnue ignorée", async () => {
  const u = await compteCols(), autre = await compteCols({ n: 3 });
  const a = await cours(u), b = await cours(u, IPAD);
  await a.page.bringToFront();
  await souris(a.page, "resources", { k: "name", cote: "g" });
  const att = "num,resources,name,specialty,tours,days";
  assert(await attendre(async () => await ordreServeur(u.uid) === att, 15000, 200), "non enregistré : " + await ordreServeur(u.uid));
  assert((await adb.doc(`users/${u.uid}`).get()).data().coursesColOrder === undefined, "écrit dans users/{uid}");
  await b.page.bringToFront();
  assert(await attendre(async () => (await vue(b.page)).tete === att, 10000, 150), "l'appareil déjà ouvert ne suit pas : " + JSON.stringify(await vue(b.page)));
  const c = await cours(u, TEL);
  assert(await attendre(async () => { const x = await vue(c.page); return x.tete === att && x.ligne === att; }, 10000, 150), "appareil neuf : " + JSON.stringify(await vue(c.page)));
  /* ordre reçu avec une clé inconnue et des colonnes absentes */
  await adb.doc(`users/${u.uid}/settings/preferences`).set({ coursesColOrder: ["days", "zzz", "num", "name"] }, { merge: true });
  const att2 = "days,resources,num,name,specialty,tours";
  assert(await attendre(async () => (await vue(b.page)).tete === att2, 10000, 150), "clé inconnue : " + JSON.stringify(await vue(b.page)));
  assert((await vue(b.page)).ligne === att2 && await decalage(b.page) <= 1, "lignes non suivies");
  /* un autre compte sur le même appareil */
  await a.page.bringToFront();
  await a.page.evaluate(async () => { await window.__authApi.signOut(window.__auth); }).catch(() => {});
  await sleep(2500);
  await a.page.goto("http://127.0.0.1:8991/tableur.html", { waitUntil: "load" });
  await a.page.waitForFunction(() => window.__authApi && window.__auth, { timeout: 30000 });
  await a.page.evaluate(async (e, p) => { await window.__authApi.signInWithEmailAndPassword(window.__auth, e, p); }, autre.email, autre.password);
  await a.page.waitForFunction((uid) => window.currentUser && window.currentUser.uid === uid, { timeout: 30000 }, autre.uid);
  await pret(a.page); await aller(a.page, "items"); await sleep(1500);
  assert((await vue(a.page)).tete === DEF && await ordreServeur(autre.uid) === "", "autre compte : " + JSON.stringify([await vue(a.page), await ordreServeur(autre.uid)]));
  assert(b.page.__errors.length === 0 && c.page.__errors.length === 0, "erreurs JS : " + b.page.__errors.concat(c.page.__errors).join(" | "));
});

/* ── 4. réseau ─────────────────────────────────────────────────────────── */
await S("C4A", "hors connexion, onglet fermé, retour en ligne : l'ordre et la colonne masquée sont gardés et envoyés au compte", async () => {
  const u = await compteCols(), a = await cours(u);
  await proxyMode("down"); await a.page.setOfflineMode(true); await sleep(1500);
  await souris(a.page, "resources", { k: "name", cote: "g" });
  const att = "num,resources,name,specialty,tours,days";
  assert((await vue(a.page)).tete === att, "geste hors connexion : " + JSON.stringify(await vue(a.page)));
  assert(await a.page.evaluate((uid) => localStorage.getItem("p1_cols_courses__" + uid + "__du"), u.uid) === "1", "non noté comme dû");
  await sleep(500); await a.page.close();
  assert(await ordreServeur(u.uid) === "", "le serveur a reçu l'ordre alors qu'il était coupé");
  await proxyMode("up");
  const page = await a.ctx.newPage(); page.__errors = []; page.on("pageerror", (e) => page.__errors.push(String(e.message || e)));
  await page.setViewport(PC); await page.goto("http://127.0.0.1:8991/tableur.html", { waitUntil: "load" }); await pret(page); await aller(page, "items"); await sleep(1500);
  assert((await vue(page)).tete === att, "perdu sur l'appareil : " + JSON.stringify(await vue(page)));
  assert(await attendre(async () => await ordreServeur(u.uid) === att, 20000, 300), "jamais envoyé : " + await ordreServeur(u.uid));
  assert(await attendre(async () => await page.evaluate((uid) => localStorage.getItem("p1_cols_courses__" + uid + "__du"), u.uid) === null, 10000, 200), "drapeau « dû » non levé");
  assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
});

await S("C4B", "écriture refusée (compte en lecture seule) : l'ordre reste sur l'appareil, aucun réessai en boucle, un seul à la visite suivante", async () => {
  const u = await compteCols();
  const past = admin.firestore.Timestamp.fromDate(new Date(Date.now() - 2 * 864e5));
  await adb.doc(`entitlements/${u.uid}`).set({ status: "expired", trialStartedAt: past, trialEndsAt: past, writeAccessUntil: past, premiumUntil: null, planType: null });
  const { page } = await cours(u);
  const refus = () => page.__logs.filter((l) => l.includes("[Colonnes] réglage gardé")).length;
  await souris(page, "resources", { k: "name", cote: "g" });
  const att = "num,resources,name,specialty,tours,days";
  await sleep(6000);
  assert((await vue(page)).tete === att && await ordreServeur(u.uid) === "", "lecture seule : " + JSON.stringify([await vue(page), await ordreServeur(u.uid)]));
  assert(refus() === 1, "tentatives pendant la visite : " + refus());
  page.__logs.length = 0;
  await page.reload({ waitUntil: "load" }); await pret(page); await aller(page, "items"); await sleep(6000);
  assert((await vue(page)).tete === att, "ordre perdu après rechargement : " + JSON.stringify(await vue(page)));
  assert(refus() === 1, "tentatives à la visite suivante : " + refus());
  assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
});

/* ── 5. aucun saut quand le tableau est redessiné ──────────────────────── */
await S("C5", "tableau redessiné par un instantané des préférences pendant le geste puis pendant le dépôt : colonne gardée en main, mouvement mené à son terme", async () => {
  const u = await compteCols(), { page } = await cours(u);
  let n = 0;
  const toucher = () => adb.doc(`users/${u.uid}/settings/preferences`).set({ e2eTouche: ++n }, { merge: true });
  const marque = () => page.evaluate(() => { document.querySelector("#items-table-body tr").dataset.e2e = "1"; });
  const redessine = () => page.waitForFunction(() => !document.querySelector("#items-table-body tr").dataset.e2e, { timeout: 8000 });
  /* pendant le geste */
  let tenu = null;
  await souris(page, "resources", { k: "name", cote: "g" }, { mi: async () => {
    const avant = await page.evaluate(() => document.querySelector('#page-items thead th[data-col="resources"]').getBoundingClientRect().left);
    await marque(); await toucher(); await redessine(); await sleep(250);
    tenu = await page.evaluate((a) => ({ voile: !!document.querySelector(".tpx-cols-voile"), plaques: document.querySelectorAll(".tpx-col-plaque").length, prises: document.querySelectorAll(".tpx-col-prise").length, ecart: Math.abs(document.querySelector('#page-items thead th[data-col="resources"]').getBoundingClientRect().left - a), corps: Math.abs(document.querySelector('#items-table-body tr td[data-col="resources"]').getBoundingClientRect().left - a) }), avant);
  } });
  assert(tenu && tenu.voile && tenu.plaques === 1 && tenu.prises > 3 && tenu.ecart <= 1 && tenu.corps <= 1, "pendant le geste : " + JSON.stringify(tenu));
  assert((await vue(page)).ligne === "num,resources,name,specialty,tours,days" && await decalage(page) <= 1 && await restes(page) === 0, "après : " + JSON.stringify([await vue(page), await restes(page)]));
  /* pendant le dépôt : redessin demandé comme le fait l'instantané, à la 2e image après le relâchement */
  const pb = []; let reprises = 0;
  for (let i = 0; i < 6; i++) {
    await page.evaluate(() => {
      window.__m = []; window.__fin = false; let leve = false, n = 0, fait = false; const id = (window.__id = (window.__id || 0) + 1);
      (function f() {
        if (window.__fin || window.__id !== id) return;
        const vl = !!document.querySelector(".tpx-cols-voile"); if (vl) leve = true;
        if (leve && !vl && !fait && ++n === 2) { fait = true; window.renderItemsTable(); }
        const c = document.querySelector('#page-items thead th[data-col="resources"]');
        window.__m.push({ p: leve && !vl, fait, h: !!document.querySelector(".tpx-col-plaque"), x: c.getBoundingClientRect().left });
        requestAnimationFrame(f);
      })();
    });
    await souris(page, "resources", { k: i % 2 ? "days" : "num", cote: i % 2 ? "d" : "g" });
    const r = await page.evaluate(() => {
      window.__fin = true; const m = window.__m.filter((x) => x.p), q = m.findIndex((x) => x.fait), l = m.filter((x) => x.h), fin = m[m.length - 1].x, sens = Math.sign(fin - m[0].x);
      let recul = 0; for (let i = 1; i < m.length; i++) recul = Math.max(recul, -sens * (m[i].x - m[i - 1].x));
      return { q, apres: q < 0 ? -1 : m.slice(q).filter((x) => x.h).length, recul: Math.round(recul), saut: l.length ? Math.round(Math.abs(fin - l[l.length - 1].x)) : -1 };
    });
    if (r.apres >= 1) reprises++;
    if (r.q < 0 || r.recul > 2 || r.saut < 0 || r.saut > 6 || await restes(page) || await decalage(page) > 1) pb.push([i, r]);
  }
  assert(!pb.length && reprises >= 3, "pendant le dépôt : " + JSON.stringify({ reprises, pb }));
  assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
});

/* ── 6. aucune barre pendant le geste, échelles d'affichage ────────────── */
await S("C6", "aucune barre de défilement et largeur constante pendant le geste, à 100 %, 125 % et 150 %", async () => {
  const u = await compteCols(), r = [];
  for (const z of [1, 1.25, 1.5]) {
    const { page, ctx } = await cours(u, { width: Math.round(1900 / z), height: Math.round(1000 / z), deviceScaleFactor: z });
    const mesure = () => page.evaluate(() => { const c = document.querySelector("#page-items .items-container"), t = c.querySelector(":scope > .items-table"); return { dpr: devicePixelRatio, bv: c.offsetWidth - c.clientWidth, bh: c.offsetHeight - c.clientHeight, tw: Math.round(t.getBoundingClientRect().width * 10) / 10, sh: c.scrollHeight - c.clientHeight, sw: c.scrollWidth - c.clientWidth, page: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
    const avant = await mesure(); let pendant = null;
    await souris(page, "resources", { k: "name", cote: "g" }, { mi: async () => { pendant = await mesure(); await shot(page, "echelle-" + z * 100); } });
    const apres = await mesure();
    r.push({ z, avant, pendant, apres, decal: await decalage(page) });
    await souris(page, "resources", { k: "days", cote: "d" });
    await ctx.close(); OPEN.pop();
  }
  for (const x of r) assert(Math.abs(x.avant.dpr - x.z) < 0.01 && x.pendant.bv === x.avant.bv && x.pendant.bh === x.avant.bh && Math.abs(x.pendant.tw - x.avant.tw) <= 0.2 && Math.abs(x.apres.tw - x.avant.tw) <= 0.2 && x.pendant.page === x.avant.page && x.decal <= 1, "échelle " + x.z + " : " + JSON.stringify(x));
});

/* ── 7. colonne Ressources ─────────────────────────────────────────────── */
const ouvrirReglage = async (page) => {
  await page.evaluate(() => window.openSettingsModal());
  await page.waitForSelector("#settings-modal-overlay.active", { timeout: 8000 }); await sleep(900);
  await page.click('.p1-set-it[data-id="res-col"]'); await sleep(900);
};
const fermerReglage = async (page) => { await page.evaluate(() => window.closeSettingsModal()); await sleep(700); };
const choisir = async (page, v) => { await page.click(`#p1-res-switch .seg-opt[data-res="${v}"]`); await sleep(600); };
const barre = (p) => p.evaluate(() => {
  const bt = document.querySelector('#page-items .filter-bar .config-resources-btn[onclick^="openResourcesConfigModal"]'), b = bt.parentElement, B = b.getBoundingClientRect(), cs = getComputedStyle(b);
  const l = [...b.children].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).sort((x, y) => x.top - y.top || x.left - y.left), rg = [];
  l.forEach((r) => { const d = rg[rg.length - 1]; if (d && Math.abs(d.h - r.top) < 14) { d.d = Math.max(d.d, r.right); d.g = Math.min(d.g, r.left); d.n++; } else rg.push({ h: r.top, d: r.right, g: r.left, n: 1 }); });
  const dr = B.right - parseFloat(cs.paddingRight), ga = B.left + parseFloat(cs.paddingLeft);
  return { rangs: rg.map((r) => r.n).join(), droite: rg.map((r) => Math.round(dr - r.d)), gauche: rg.map((r) => Math.round(r.g - ga)), bouton: bt.getBoundingClientRect().width > 0 };
});

await S("C7A", "Paramètres : masquer la colonne (bouton des filtres compris), enregistrer, 2e appareil, ressources cochées intactes, réafficher", async () => {
  const u = await compteCols();
  const avantC = (await adb.doc(`users/${u.uid}/courses/c1`).get()).data().resources;
  const a = await cours(u), b = await cours(u, IPAD);
  await a.page.bringToFront();
  const sections = await a.page.evaluate(() => window.p1SettingsSections().map((s) => s.id + "=" + s.label));
  assert(sections.includes("res-col=Colonne Ressources"), "menu : " + JSON.stringify(sections));
  await ouvrirReglage(a.page);
  const carte = await a.page.evaluate(() => { const c = document.querySelector('.settings-card[data-setting="res-col"]'), sw = document.getElementById("p1-res-switch"), th = sw.querySelector(".seg-thumb").getBoundingClientRect(), act = sw.querySelector(".seg-opt.active"); const r = act.getBoundingClientRect(); return { h: c.getBoundingClientRect().height, choix: act.textContent.trim(), pouce: Math.abs(th.left - r.left) + Math.abs(th.width - r.width), note: c.querySelector(".p1-res-note").textContent.trim(), titre: c.querySelector(".settings-card-title").textContent.trim() }; });
  assert(carte.h > 80 && carte.choix === "Affichée" && carte.pouce < 6 && carte.titre === "Colonne Ressources" && carte.note === "Masquer la colonne ne supprime aucune ressource enregistrée.", "carte : " + JSON.stringify(carte));
  await choisir(a.page, "off"); await shot(a.page, "reglage");
  await fermerReglage(a.page);
  const v = await vue(a.page), att = "num,name,specialty,tours,days";
  assert(v.tete === att && v.ligne === att && await decalage(a.page) <= 1, "masquée : " + JSON.stringify(v));
  assert(!(await barre(a.page)).bouton, "bouton « Ressources » toujours là");
  assert(await attendre(async () => (await pref(u.uid)).itemsResCol === false, 15000, 200), "non enregistré");
  await b.page.bringToFront();
  assert(await attendre(async () => (await vue(b.page)).tete === att, 10000, 150) && !(await barre(b.page)).bouton, "2e appareil : " + JSON.stringify(await vue(b.page)));
  /* les autres colonnes se déplacent toujours ; la colonne masquée suit sa voisine de gauche */
  await a.page.bringToFront();
  await souris(a.page, "days", { k: "name", cote: "g" });
  assert((await vue(a.page)).tete === "num,days,name,specialty,tours", "déplacement sans la colonne : " + JSON.stringify(await vue(a.page)));
  assert(await attendre(async () => await ordreServeur(u.uid) === "num,days,resources,name,specialty,tours", 15000, 200), "rang de la colonne masquée : " + await ordreServeur(u.uid));
  await ouvrirReglage(a.page); await choisir(a.page, "on"); await fermerReglage(a.page);
  const v2 = await vue(a.page);
  assert(v2.tete === "num,days,resources,name,specialty,tours" && v2.ligne === v2.tete && (await barre(a.page)).bouton && await decalage(a.page) <= 1, "réaffichée : " + JSON.stringify(v2));
  const coches = await a.page.evaluate(() => document.querySelectorAll("#items-table-body .resource-box.validated").length);
  const apresC = (await adb.doc(`users/${u.uid}/courses/c1`).get()).data().resources, p = await pref(u.uid);
  assert(coches > 0 && JSON.stringify(apresC) === JSON.stringify(avantC) && p.selectedResources.join() === "annale,tutorat,prepa" && p.customResources === undefined, "ressources touchées : " + JSON.stringify([coches, avantC, apresC, p.selectedResources]));
  assert(a.page.__errors.length === 0 && b.page.__errors.length === 0, "erreurs JS : " + a.page.__errors.concat(b.page.__errors).join(" | "));
});

for (const [id, vp, nom] of [["C7B", pc(390, 844), "390"], ["C7C", pc(820, 1100), "820"], ["C7D", pc(1180), "1180"], ["C7E", PC, "1440"]]) {
  await S(id, `${nom} px : barre de filtres sans trou quand la colonne est masquée ; « Ajouter » des Entraînements toujours visible`, async () => {
    const u = await compteCols({ n: 4 });
    const { page } = await cours(u, id === "C7B" ? TEL : vp);
    const av = await barre(page); await shot(page, "barre-avant-" + nom);
    await adb.doc(`users/${u.uid}/settings/preferences`).set({ itemsResCol: false }, { merge: true });
    assert(await attendre(async () => !(await barre(page)).bouton, 10000, 150), "bouton toujours là");
    await sleep(500);
    const ap = await barre(page); await shot(page, "barre-apres-" + nom);
    assert(av.bouton && ap.droite.every((t) => Math.abs(t) <= 2 || av.droite.includes(t)) && ap.gauche.every((t) => Math.abs(t) <= 2 || av.gauche.includes(t)), "trou dans la barre : " + JSON.stringify({ av, ap }));
    await aller(page, "entrainements"); await sleep(600);
    const aj = await page.evaluate(() => { const b = document.querySelector(".train-add-main-btn"); return !!b && b.getBoundingClientRect().width > 0 && getComputedStyle(b).display !== "none"; });
    assert(aj, "bouton « Ajouter » des Entraînements masqué");
    assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
  });
}

/* ── 8. modes, tours, thèmes, animations réduites ──────────────────────── */
await S("C8", "Détaillé et Compact, 14 tours, clair / sombre / pastel, animations réduites : même geste, cases alignées", async () => {
  const u = await compteCols({ prefs: { extendedTours: true } });
  const { page } = await cours(u);
  assert(await page.evaluate(() => document.querySelector('#items-table-body .tour-cell').querySelectorAll(".tour-badge").length > 0), "aucune case de tour");
  const ordres = [];
  const essai = async (nom) => {
    await souris(page, "tours", { k: "name", cote: "g" }, { mi: () => shot(page, "mode-" + nom) });
    const v = await vue(page); ordres.push(v.tete);
    assert(v.tete === "num,tours,name,specialty,days,resources" && v.ligne === v.tete && await decalage(page) <= 1 && await restes(page) === 0, nom + " : " + JSON.stringify([v, await decalage(page), await restes(page)]));
    await souris(page, "tours", { k: "specialty", cote: "d" });
    assert((await vue(page)).tete === DEF, nom + " retour : " + JSON.stringify(await vue(page)));
  };
  for (const theme of ["light", "dark", "pastel"]) { await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme); await sleep(300); await essai(theme); }
  await page.evaluate(() => window.toggleToursMode()); await sleep(900);
  assert(await page.evaluate(() => document.body.classList.contains("tours-compact")), "mode compact non actif");
  await essai("compact");
  await souris(page, "days", { k: "num", cote: "g" });
  await page.evaluate(() => window.toggleToursMode()); await sleep(900);
  assert((await vue(page)).tete === "days,num,name,specialty,tours,resources" && (await vue(page)).ligne === "days,num,name,specialty,tours,resources", "ordre différent en Détaillé : " + JSON.stringify(await vue(page)));
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await souris(page, "days", { k: "tours", cote: "d" });
  assert((await vue(page)).tete === DEF && await restes(page) === 0, "animations réduites : " + JSON.stringify(await vue(page)));
  assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
});

/* ── 9. Nouveautés ─────────────────────────────────────────────────────── */
await S("C9", "Nouveautés : entrée « Colonnes » en tête, aucune pastille pour un compte qui avait lu les précédentes", async () => {
  const u = await compteCols({ n: 3, prefs: { whatsNewSeen_v11: true } });
  const { page } = await cours(u);
  await sleep(2000);
  const past = () => page.evaluate(() => document.getElementById("whats-new-badge").classList.contains("show") || document.getElementById("avatar-whatsnew-dot").classList.contains("show"));
  assert(!(await past()), "pastille rallumée");
  for (const [nom, vp] of [["pc", PC], ["tel", pc(390, 844)]]) {
    await page.setViewport(vp); await page.evaluate(() => window.openWhatsNewModal()); await sleep(900);
    const r = await page.evaluate(() => { const b = document.querySelector(".whats-new-modal-body"), s = b.querySelector(".whats-new-section"), ic = s.querySelector(".whats-new-section-icon"), z = s.getBoundingClientRect(); return { h: s.querySelector("h4").textContent.trim(), p: s.querySelector("p").textContent.replace(/\s+/g, " ").trim(), cls: ic.className, i: ic.querySelector("i").className, gl: getComputedStyle(ic.querySelector("i"), "::before").content, vu: z.height > 40 && s.scrollWidth <= s.clientWidth + 1 }; });
    assert(r.h === "Colonnes : votre tableau, votre ordre" && /purple/.test(r.cls) && /fa-arrows-left-right/.test(r.i) && r.gl !== "none" && r.vu, "entrée : " + JSON.stringify(r));
    assert(r.p === "Dans Mes cours et Entraînements, maintenez l’intitulé d’une colonne appuyé, puis glissez-le pour la déplacer. La colonne Ressources ne vous sert pas ? Masquez-la dans Paramètres → Colonne Ressources.".replace(/ \?/, " ?"), "texte : " + JSON.stringify(r.p));
    await shot(page, "nouveaute-" + nom);
    await page.evaluate(() => window.closeWhatsNewModal()); await sleep(500);
  }
  assert(!(await past()), "pastille après lecture");
  assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
});

/* ── 10. liste des numéros au clavier ──────────────────────────────────── */
const clavier = (pg, h) => pg.evaluate((h) => {
  const vv = window.visualViewport;
  if (!window.__kbMock) { window.__kbMock = true; Object.defineProperty(vv, "height", { get: () => window.__kbH || window.innerHeight, configurable: true }); }
  window.__kbH = h || 0; vv.dispatchEvent(new Event("resize"));
}, h);
for (const [id, vp, kb, nom] of [["C10A", { width: 1180, height: 820, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 400, "iPad paysage"], ["C10B", { width: 1024, height: 768, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 340, "iPad mini paysage"], ["C10C", IPAD, 700, "iPad portrait"]]) {
  await S(id, `« Nouveau créneau », ${nom} : la liste des numéros tient au-dessus du clavier, défile seule, puis reprend sa hauteur`, async () => {
    const u = await compte({ courses: 24 });
    for (let i = 10; i <= 19; i++) await adb.doc(`users/${u.uid}/courses/c${i}`).set({ courseNum: i }, { merge: true });
    const { page, ctx } = await ouvrir(browser, u, { vp, semaine: true }); OPEN.push(ctx);
    const ouvrirCreneau = async () => {
      const k = await jour(page, 2), p = await point(page, k, 9 * 60 + 10);
      await page.touchscreen.tap(p.x, p.y); await sleep(250); await page.touchscreen.tap(p.x, p.y);
      await page.waitForFunction(() => { const o = document.getElementById("tpx-wk-ov"); return o && o.classList.contains("active") && document.getElementById("tpx-wk-ft"); }, { timeout: 8000 });
      await sleep(700);
    };
    const mesure = () => page.evaluate(() => { const s = document.getElementById("tpx-wk-sug"), t = document.getElementById("tpx-wk-ft"), b = document.querySelector("#tpx-wk-ov .tpx-wk-fb"), r = s.getBoundingClientRect(), a = t.getBoundingClientRect(), B = b.getBoundingClientRect(); return { cache: s.hidden, h: Math.round(r.height), bas: Math.round(r.bottom), limite: Math.round(Math.min(B.bottom, window.visualViewport.height)), max: s.style.maxHeight, contenu: s.scrollHeight, vue: s.clientHeight, n: s.querySelectorAll(".tpx-wk-sg").length, st: b.scrollTop, sh: b.scrollHeight, ch: b.clientHeight, Bh: Math.round(B.top), Bb: Math.round(B.bottom), top: Math.round(r.top), tt: Math.round(a.top), tb: Math.round(a.bottom), champ: a.top >= B.top - 1 && a.bottom <= Math.min(B.bottom, window.visualViewport.height) + 1 }; });
    await ouvrirCreneau();
    await page.tap("#tpx-wk-ft"); await sleep(400);
    /* clavier fermé : aucune limite */
    await page.keyboard.type("1"); await sleep(700);
    const ferme = await mesure();
    assert(ferme.max === "" && ferme.n > 0, "clavier fermé : " + JSON.stringify(ferme));
    await clavier(page, kb); for (const t of [30, 120, 300, 500, 800]) { await sleep(t); if (process.env.COLDBG) console.log(JSON.stringify(await mesure())); }
    await sleep(300);
    const m = await mesure(); await shot(page, "numeros-" + id.toLowerCase());
    assert(!m.cache && m.champ && m.h >= 40 && (m.bas <= m.limite || m.max === "96px"), "liste sous le clavier : " + JSON.stringify(m));
    if (m.max) {
      assert(m.h >= 90 && m.contenu > m.vue, "liste bornée non défilante : " + JSON.stringify(m));
      const bout = await page.evaluate(() => { const s = document.getElementById("tpx-wk-sug"); s.scrollTop = 1e5; const d = [...s.querySelectorAll(".tpx-wk-sg")].pop().getBoundingClientRect(); return d.bottom <= s.getBoundingClientRect().bottom + 1; });
      assert(bout, "dernière proposition inatteignable");
    }
    /* clavier refermé : hauteur normale */
    await clavier(page, 0); await sleep(1200);
    const f = await mesure();
    assert(f.max === "" && Math.abs(f.h - ferme.h) <= 2, "hauteur non rétablie : " + JSON.stringify([ferme, f]));
    assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
    console.log("      liste " + JSON.stringify({ ferme: ferme.h, clavier: m.h, bornee: !!m.max }));
  });
}

/* ── 11. fluidité ──────────────────────────────────────────────────────── */
await S("C11", "fluidité : pendant le geste, pas d'image nettement plus longue qu'au repos", async () => {
  const u = await compteCols({ n: 60 }), { page } = await cours(u);
  await sleep(3000);
  const suivre = () => page.evaluate(() => { window.__stop = false; window.__im = []; window.__anim = []; let p = performance.now(); (function f(t) { window.__im.push(t - p); if (!document.querySelector(".tpx-cols-voile") && document.querySelector(".tpx-col-plaque")) window.__anim.push(t - p); p = t; if (!window.__stop) requestAnimationFrame(f); })(p); });
  const lire = () => page.evaluate(() => { window.__stop = true; const a = window.__im.slice(2).sort((x, y) => x - y); return { n: a.length, med: +a[a.length >> 1].toFixed(1), p95: +a[Math.floor(a.length * 0.95)].toFixed(1), max: +a[a.length - 1].toFixed(1), anim: window.__anim.map((x) => Math.round(x)) }; });
  await suivre(); await sleep(1200); const repos = await lire();
  let mvt = null, pose = null;
  await souris(page, "resources", { k: "name", cote: "g" }, { pris: async () => { await sleep(100); await suivre(); }, mi: async () => { mvt = await lire(); await suivre(); } });
  pose = await lire();
  console.log("      repos " + JSON.stringify(repos) + " · mouvement " + JSON.stringify(mvt) + " · dépôt " + JSON.stringify(pose));
  assert(mvt.med <= repos.med + 17 && mvt.p95 <= repos.p95 + 34, "images plus longues pendant le geste : " + JSON.stringify([repos, mvt]));
  assert(pose.anim.length >= 6 && pose.anim.filter((x) => x > repos.p95 + 34).length <= 1, "images longues pendant le dépôt : " + JSON.stringify(pose.anim));
});

/* ── 12. Entraînements ─────────────────────────────────────────────────── */
const TT = "#page-entrainements .items-container > .items-table";
const DEFT = "type,plateforme,title,matiere,statut,score,actions";
async function compteTrain(n = 6) {
  const u = await compteCols({ n: 3 });
  for (let i = 1; i <= n; i++) await adb.doc(`users/${u.uid}/trainingItems/${7000 + i}`).set({ id: 7000 + i, title: "Colle de cardiologie " + i, type: i % 2 ? "colle" : "qcm", matiere: "s2", plateforme: "edni", statut: "a-faire", score: 10 + i, archivedAt: null, createdAt: new Date(), updatedAt: new Date() });
  return u;
}
async function trains(u, vp = PC) {
  const r = await ouvrir(browser, u, { vp, semaine: false }); OPEN.push(r.ctx);
  await aller(r.page, "entrainements");
  await r.page.waitForSelector("#train-table-body tr td", { timeout: 20000 });
  await sleep(900);
  return r;
}
const ordreTrain = async (uid) => ((await pref(uid)).trainColOrder || []).join();
const vueT = (pg) => vue(pg, TT);
const largeurs = (pg) => pg.evaluate((TT) => Object.fromEntries([...document.querySelector(TT).tHead.rows[0].children].map((c) => [c.dataset.col, Math.round(c.getBoundingClientRect().width)])), TT);
const titres = (pg) => pg.evaluate(() => [...document.querySelectorAll('#train-table-body tr td[data-col="title"]')].map((c) => c.textContent).join("|"));

await S("C12", "Entraînements, souris : glisser, largeurs qui suivent la colonne, tri, saisie de note, 2e appareil, « Mes cours » inchangé", async () => {
  const u = await compteTrain(), a = await trains(u), b = await trains(u, IPAD);
  await a.page.bringToFront();
  assert((await vueT(a.page)).tete === DEFT && (await vueT(a.page)).ligne === DEFT, "ordre d'origine : " + JSON.stringify(await vueT(a.page)));
  const l0 = await largeurs(a.page), t0 = await titres(a.page);
  const ok = await souris(a.page, "score", { k: "title", cote: "g" }, { t: TT, mi: () => shot(a.page, "train-geste") });
  const att = "type,plateforme,score,title,matiere,statut,actions";
  const v = await vueT(a.page);
  assert(ok && v.tete === att && v.ligne === att, "déplacement : " + JSON.stringify([ok, v]));
  const l1 = await largeurs(a.page);
  assert(Object.keys(l0).every((k) => Math.abs(l0[k] - l1[k]) <= 1), "largeurs : " + JSON.stringify([l0, l1]));
  assert(await titres(a.page) === t0 && await decalage(a.page, TT) <= 1 && await restes(a.page, TT) === 0, "tri, alignement ou style résiduel");
  await shot(a.page, "train-apres");
  assert(await attendre(async () => await ordreTrain(u.uid) === att, 15000, 200), "non enregistré : " + await ordreTrain(u.uid));
  assert(await ordreServeur(u.uid) === "", "ordre de « Mes cours » touché");
  await b.page.bringToFront();
  assert(await attendre(async () => (await vueT(b.page)).tete === att, 10000, 150), "2e appareil : " + JSON.stringify(await vueT(b.page)));
  await a.page.bringToFront();
  /* le clic court trie toujours */
  const p = await centre(a.page, "title", TT); await a.page.mouse.click(p.x, p.y); await sleep(500);
  assert(await a.page.evaluate((TT) => document.querySelector(TT + ' th[data-col="title"]').classList.contains("sorted"), TT), "le clic ne trie plus");
  /* note : saisie en cours, ordre changé sur un autre appareil → la saisie garde le curseur, l'ordre s'applique ensuite */
  await a.page.click('#train-table-body tr[data-train-id="7001"] .p1-score-badge');
  await a.page.waitForSelector("#train-table-body .p1-score-input", { timeout: 4000 });
  await a.page.keyboard.down("Control"); await a.page.keyboard.press("KeyA"); await a.page.keyboard.up("Control");
  await a.page.keyboard.type("17");
  const att2 = "actions,type,plateforme,title,matiere,statut,score";
  await sleep(4200);
  await adb.doc(`users/${u.uid}/settings/preferences`).set({ trainColOrder: att2.split(",") }, { merge: true });
  await sleep(2500);
  const s1 = await a.page.evaluate(() => { const i = document.querySelector("#train-table-body .p1-score-input"); return { la: !!i, curseur: document.activeElement === i, v: i && i.value }; });
  assert(s1.la && s1.curseur && s1.v === "17" && (await vueT(a.page)).tete === att, "saisie interrompue : " + JSON.stringify([s1, await vueT(a.page)]));
  await a.page.keyboard.press("Enter");
  assert(await attendre(async () => (await adb.doc(`users/${u.uid}/trainingItems/7001`).get()).data().score === 17, 15000, 200), "note non enregistrée");
  assert(await attendre(async () => (await vueT(a.page)).tete === att2 && (await vueT(a.page)).ligne === att2, 10000, 200), "ordre reçu non appliqué : " + JSON.stringify(await vueT(a.page)));
  assert(await decalage(a.page, TT) <= 1, "décalage après ordre reçu");
  /* « Mes cours » : ordre d'origine */
  await aller(a.page, "items"); await sleep(700);
  assert((await vue(a.page)).tete === DEF, "« Mes cours » : " + JSON.stringify(await vue(a.page)));
  assert(a.page.__errors.length === 0 && b.page.__errors.length === 0, "erreurs JS : " + a.page.__errors.concat(b.page.__errors).join(" | "));
});

await S("C13", "Entraînements, redessin pendant le geste : colonne gardée en main ; Échap annule ; 390 px et iPad au doigt", async () => {
  const u = await compteTrain(), { page } = await trains(u);
  let tenu = null;
  await souris(page, "statut", { k: "type", cote: "g" }, { t: TT, mi: async () => {
    await page.evaluate(() => window.renderTrainTable()); await sleep(250);
    tenu = await page.evaluate((TT) => ({ voile: !!document.querySelector(".tpx-cols-voile"), plaques: document.querySelectorAll(".tpx-col-plaque").length, prises: document.querySelectorAll(TT + " .tpx-col-prise").length }), TT);
  } });
  assert(tenu && tenu.voile && tenu.plaques === 1 && tenu.prises === 7, "pendant le geste : " + JSON.stringify(tenu));
  const att = "statut,type,plateforme,title,matiere,score,actions";
  assert((await vueT(page)).tete === att && (await vueT(page)).ligne === att && await restes(page, TT) === 0, "après : " + JSON.stringify(await vueT(page)));
  await souris(page, "actions", { k: "statut", cote: "g" }, { t: TT, annule: true });
  assert((await vueT(page)).tete === att && await restes(page, TT) === 0, "Échap : " + JSON.stringify(await vueT(page)));
  for (const [nom, vp] of [["iPad", IPAD], ["téléphone", TEL]]) {
    const x = await compteTrain(), r = await trains(x, vp), pg = r.page;
    const sx = () => pg.evaluate(() => document.querySelector("#page-entrainements .items-container").scrollLeft);
    await doigt(pg, "type", -130, { rapide: true, t: TT });
    const large = await pg.evaluate(() => { const c = document.querySelector("#page-entrainements .items-container"); return c.scrollWidth - c.clientWidth; });
    assert((await vueT(pg)).tete === DEFT && (large <= 40 || await sx() > 20), nom + " glissé rapide : " + JSON.stringify([large, await sx(), await vueT(pg)]));
    await pg.evaluate(() => { document.querySelector("#page-entrainements .items-container").scrollLeft = 0; }); await sleep(250);
    const w = (await centre(pg, "plateforme", TT)).w;
    const leve = await doigt(pg, "type", w, { t: TT, mi: () => shot(pg, "train-geste-" + nom) });
    const v = await vueT(pg), a2 = "plateforme,type,title,matiere,statut,score,actions";
    assert(leve && v.tete === a2 && v.ligne === a2 && await decalage(pg, TT) <= 1 && await restes(pg, TT) === 0, nom + " : " + JSON.stringify([leve, v]));
    assert(pg.__errors.length === 0, "erreurs JS : " + pg.__errors.join(" | "));
  }
});

const code = report();
await browser.close(); await server.close?.(); await proxy.close?.();
process.exit(code);

/* Vue Semaine du Planning — sûreté des données (champ agenda de users/{uid}/calendarDays/{date}).
   Vraie page + émulateurs ; coupures réseau par le proxy (jamais le mode hors ligne du navigateur) ; deux appareils =
   deux contextes de navigateur sur le même compte. Lancer : node test/e2e/semaine-donnees.mjs [préfixes]
   (PUBLIC_DIR=<copie « avant »> pour la contre-épreuve ; OLD_DIR=<copie de la version précédente> pour SD7). */
import "./env-e2e.mjs";
import { spawn } from "node:child_process";
import path from "node:path";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, scenario, report, assert, proxyMode } from "./lib.mjs";
import { compte, ouvrir, jour, ajouter, cases, centre, serveur, vivantes, attendre, sleep, adb, pc, allerSemaine, pret, viderTitre } from "./semaine-lib.mjs";

const only = process.argv.slice(2);
const want = (id) => only.length === 0 || only.some((p) => id.startsWith(p));
const OPEN = [];
const S = (id, title, fn) => (want(id) ? scenario(`${id} ${title}`, async () => { try { return await fn(); } finally { await proxyMode("up").catch(() => {}); while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} } } }) : null);
const server = await startServer(), proxy = await startProxy(), browser = await launch();
const garde = (x) => { OPEN.push(x.ctx); return x; };
const sansErreur = (...pages) => { for (const p of pages) assert(p.__errors.length === 0, "erreurs JS : " + p.__errors.join(" | ")); };
const JOUR0 = { status: "revision", notes: "Note du jour à garder", specialties: null };

try {
  /* ═════ SD1 : ajout, modification, déplacement, suppression ; le reste du jour intact ═════ */
  await S("SD1", "ajout, modification, déplacement (glisser à la souris) et suppression : justes sur le serveur ; statut, notes et autres jours intacts ; un changement de statut garde l'agenda", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const k1 = await jour(page, 1), k2 = await jour(page, 3);
    const marque = new Date("2026-01-01T00:00:00Z");
    await adb.doc(`users/${u.uid}/calendarDays/${k1}`).set({ ...JOUR0, updatedAt: marque });
    await adb.doc(`users/${u.uid}/calendarDays/${k2}`).set({ status: "repos", notes: "Autre jour", specialties: null, updatedAt: marque });
    await sleep(1200);
    await ajouter(page, k1, 9, "Créneau A");
    await ajouter(page, k1, 14, "Créneau B");
    assert(await attendre(async () => vivantes(await serveur(u.uid, k1)).length === 2), "ajouts absents du serveur : " + JSON.stringify(await serveur(u.uid, k1)));
    let d1 = await serveur(u.uid, k1);
    assert(d1.status === "revision" && d1.notes === JOUR0.notes && d1.updatedAt.toDate().getTime() === marque.getTime(), "champs du jour modifiés par l'ajout : " + JSON.stringify(d1));
    /* modification : sélection, second clic → Modifier, nouveau titre */
    let c = await centre(page, k1, "Créneau A");
    await page.mouse.click(c.x, c.y); await sleep(250); await page.mouse.click(c.x, c.y);
    await page.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
    await viderTitre(page); await page.type("#tpx-wk-ft", "Créneau A modifié");
    await page.click('#tpx-wk-ov [data-wkf="ok"]'); await sleep(600);
    assert(await attendre(async () => vivantes(await serveur(u.uid, k1)).some((e) => e.t === "Créneau A modifié")), "modification absente du serveur");
    /* déplacement : glisser « Créneau B » vers le jour k2, 10 h */
    c = await centre(page, k1, "Créneau B");
    await page.mouse.move(c.x, c.y); await page.mouse.down();
    const p2 = await page.evaluate((k) => { const col = document.querySelector('#tpx-wk .tpx-wk-col[data-k="' + k + '"]'), b = col.getBoundingClientRect(); return { x: b.left + b.width / 2 }; }, k2);
    await page.mouse.move(c.x + 20, c.y + 4, { steps: 4 }); await page.mouse.move(p2.x, c.y, { steps: 12 }); await sleep(200); await page.mouse.up(); await sleep(800);
    assert(await attendre(async () => vivantes(await serveur(u.uid, k2)).some((e) => e.t === "Créneau B") && !vivantes(await serveur(u.uid, k1)).some((e) => e.t === "Créneau B")), "déplacement absent du serveur : " + JSON.stringify([await serveur(u.uid, k1), await serveur(u.uid, k2)]));
    const d2 = await serveur(u.uid, k2);
    assert(d2.status === "repos" && d2.notes === "Autre jour", "champs du jour d'arrivée modifiés : " + JSON.stringify(d2));
    /* suppression : sélection puis Suppr */
    c = await centre(page, k1, "Créneau A modifié");
    await page.mouse.click(c.x, c.y); await sleep(200); await page.keyboard.press("Delete"); await sleep(800);
    assert(await attendre(async () => vivantes(await serveur(u.uid, k1)).length === 0), "suppression absente du serveur");
    d1 = await serveur(u.uid, k1);
    assert(d1.agenda.some((e) => e.x && e.id === c.id), "pas de marqueur de suppression : " + JSON.stringify(d1.agenda));
    assert(d1.status === "revision" && d1.notes === JOUR0.notes, "champs du jour modifiés : " + JSON.stringify(d1));
    /* changement de statut du jour (fenêtre Organisation de la journée → même enregistrement) : l'agenda reste */
    await ajouter(page, k1, 11, "Créneau C");
    assert(await attendre(async () => vivantes(await serveur(u.uid, k1)).some((e) => e.t === "Créneau C")), "Créneau C absent");
    await page.evaluate((k) => window._ednPlanningBridge.setDayStatus(k, "examen"), k1); await sleep(2500);
    d1 = await serveur(u.uid, k1);
    assert(d1.status === "examen" && vivantes(d1).some((e) => e.t === "Créneau C") && d1.agenda.length === 3, "le changement de statut a touché l'agenda : " + JSON.stringify(d1));
    assert(await page.evaluate(() => window.p1Agenda.enAttente()) === 0, "file locale non vidée");
    sansErreur(page);
  });

  /* ═════ SD2 : deux appareils ajoutent en même temps le même jour ═════ */
  await S("SD2", "deux appareils ajoutent en même temps le même jour : les deux ajouts sont gardés, partout", async () => {
    const u = await compte();
    const A = garde(await ouvrir(browser, u)).page, B = garde(await ouvrir(browser, u)).page;
    const k = await jour(A, 2);
    for (const [p, t, h] of [[A, "De A", 9], [B, "De B", 10]]) {
      const pt = await (await import("./semaine-lib.mjs")).point(p, k, h * 60 + 10);
      await p.mouse.click(pt.x, pt.y); await sleep(200); await p.mouse.click(pt.x, pt.y);
      await p.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
      await p.type("#tpx-wk-ft", t);
    }
    await Promise.all([A.click('#tpx-wk-ov [data-wkf="ok"]'), B.click('#tpx-wk-ov [data-wkf="ok"]')]);
    assert(await attendre(async () => vivantes(await serveur(u.uid, k)).length === 2, 25000), "serveur : " + JSON.stringify(await serveur(u.uid, k)));
    for (const [n, p] of [["A", A], ["B", B]]) assert(await attendre(async () => (await cases(p, k)).length === 2, 20000), "appareil " + n + " : " + JSON.stringify(await cases(p, k)));
    sansErreur(A, B);
  });

  /* ═════ SD3 : suppression sur A pendant une modification sur B ═════ */
  await S("SD3", "suppression sur A pendant une modification sur B : supprimée partout, sans résurrection", async () => {
    const u = await compte();
    const A = garde(await ouvrir(browser, u)).page, B = garde(await ouvrir(browser, u)).page;
    const k = await jour(A, 4);
    await ajouter(A, k, 10, "À supprimer");
    assert(await attendre(async () => (await cases(B, k)).length === 1, 20000), "B ne voit pas l'entrée");
    const cb = await centre(B, k, "À supprimer");
    await B.mouse.click(cb.x, cb.y); await sleep(200); await B.mouse.click(cb.x, cb.y);
    await B.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
    await viderTitre(B); await B.type("#tpx-wk-ft", "Modifiée sur B");
    const ca = await centre(A, k, "À supprimer");
    await A.mouse.click(ca.x, ca.y); await sleep(150);
    await Promise.all([A.keyboard.press("Delete"), B.click('#tpx-wk-ov [data-wkf="ok"]')]);
    await sleep(6000);
    const d = await serveur(u.uid, k);
    assert(vivantes(d).length === 0 && d.agenda.some((e) => e.x), "serveur : " + JSON.stringify(d));
    for (const [n, p] of [["A", A], ["B", B]]) assert(await attendre(async () => (await cases(p, k)).length === 0, 15000), "appareil " + n + " : " + JSON.stringify(await cases(p, k)));
    assert(await attendre(async () => (await A.evaluate(() => window.p1Agenda.enAttente())) === 0 && (await B.evaluate(() => window.p1Agenda.enAttente())) === 0, 25000), "files locales non vidées");
    sansErreur(A, B);
  });

  /* ═════ SD4 : coupure réseau pendant un ajout ═════ */
  await S("SD4", "coupure réseau (proxy) pendant un ajout : affiché tout de suite, envoyé au retour du réseau", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const k = await jour(page, 5);
    await proxyMode("down"); await sleep(500);
    await ajouter(page, k, 15, "Hors réseau");
    const vu = await cases(page, k);
    assert(vu.some((c) => c.t === "Hors réseau"), "pas affiché tout de suite : " + JSON.stringify(vu));
    await sleep(2500);
    assert(vivantes(await serveur(u.uid, k)).length === 0, "écrit sans réseau ?");
    assert((await page.evaluate(() => window.p1Agenda.enAttente())) === 1, "file locale : " + (await page.evaluate(() => window.p1Agenda.enAttente())));
    assert(await page.evaluate(() => !document.body.classList.contains("tpx-premium-locked")), "la page est passée en lecture seule");
    await proxyMode("up");
    assert(await attendre(async () => vivantes(await serveur(u.uid, k)).some((e) => e.t === "Hors réseau"), 45000), "non envoyé au retour du réseau");
    assert(await attendre(async () => (await page.evaluate(() => window.p1Agenda.enAttente())) === 0, 20000), "file non vidée");
    sansErreur(page);
  });

  /* ═════ SD5 : rechargement avec une copie locale en attente ═════ */
  await S("SD5", "rechargement avec une copie locale en attente (ajout + suppression) : envoyée, rien ne revient", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const k = await jour(page, 0);
    await ajouter(page, k, 8, "Existant");
    assert(await attendre(async () => vivantes(await serveur(u.uid, k)).length === 1), "Existant absent");
    await proxyMode("down"); await sleep(500);
    await ajouter(page, k, 13, "Ajout en attente");
    const c = await centre(page, k, "Existant");
    await page.mouse.click(c.x, c.y); await sleep(200); await page.keyboard.press("Delete"); await sleep(700);
    const n = await page.evaluate(() => window.p1Agenda.enAttente());
    assert(n === 2, "file locale avant rechargement : " + n);
    await page.reload({ waitUntil: "load" });
    await proxyMode("up");
    await pret(page); await allerSemaine(page);
    assert(await attendre(async () => { const d = await serveur(u.uid, k); return vivantes(d).length === 1 && vivantes(d)[0].t === "Ajout en attente"; }, 45000), "serveur : " + JSON.stringify(await serveur(u.uid, k)));
    assert(await attendre(async () => { const l = await cases(page, k); return l.length === 1 && l[0].t === "Ajout en attente"; }, 15000), "écran : " + JSON.stringify(await cases(page, k)));
    assert(await attendre(async () => (await page.evaluate(() => window.p1Agenda.enAttente())) === 0, 20000), "file non vidée");
    sansErreur(page);
  });

  /* ═════ SD6 : même milliseconde forcée sur deux appareils ═════ */
  await S("SD6", "même milliseconde forcée sur deux appareils (horloge figée) : rien de perdu", async () => {
    const u = await compte();
    const A = garde(await ouvrir(browser, u)).page, B = garde(await ouvrir(browser, u)).page;
    const k = await jour(A, 6);
    const T = Date.now() + 1000;
    const figer = (p) => p.evaluate((T) => { const vrai = Date.now; window.__vraiNow = vrai; Date.now = function () { return T; }; }, T);
    await figer(A); await figer(B);
    for (const [p, t, h] of [[A, "Même ms A", 9], [B, "Même ms B", 9]]) {
      const pt = await (await import("./semaine-lib.mjs")).point(p, k, h * 60 + 10);
      await p.mouse.click(pt.x, pt.y); await sleep(200); await p.mouse.click(pt.x, pt.y);
      await p.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
      await p.type("#tpx-wk-ft", t);
    }
    await Promise.all([A.click('#tpx-wk-ov [data-wkf="ok"]'), B.click('#tpx-wk-ov [data-wkf="ok"]')]);
    await sleep(5000);
    await A.evaluate(() => { Date.now = window.__vraiNow; }); await B.evaluate(() => { Date.now = window.__vraiNow; });
    const d = await serveur(u.uid, k);
    assert(vivantes(d).length === 2 && vivantes(d).every((e) => e.m === T), "serveur : " + JSON.stringify(d));
    for (const [n, p] of [["A", A], ["B", B]]) assert(await attendre(async () => (await cases(p, k)).length === 2, 20000), "appareil " + n + " : " + JSON.stringify(await cases(p, k)));
    sansErreur(A, B);
  });

  /* ═════ SD7 : ancienne version + nouvelle version en même temps ═════ */
  if (want("SD7")) {
    const OLD = process.env.OLD_DIR || "rollback/public-avant-vue-semaine";
    const child = spawn(process.execPath, [path.resolve("test/e2e/e2e-server.mjs")], { env: { ...process.env, PORT: "8992", PUBLIC_DIR: OLD }, stdio: "ignore" });
    await sleep(1500);
    await S("SD7", "ancienne version (statut du jour réécrit en entier) + nouvelle version ouvertes en même temps : rien de perdu", async () => {
      const u = await compte();
      const N = garde(await ouvrir(browser, u)).page;
      const V = garde(await ouvrir(browser, u, { base: "http://127.0.0.1:8992", semaine: false })).page;
      const k = await jour(N, 2);
      await ajouter(N, k, 9, "Nouvelle version 1"); await ajouter(N, k, 12, "Nouvelle version 2");
      assert(await attendre(async () => vivantes(await serveur(u.uid, k)).length === 2), "ajouts absents");
      /* l'ancienne version change le statut du jour (écriture complète du document : le champ agenda disparaît) */
      await V.evaluate((k) => window._ednPlanningBridge.setDayStatus(k, "revision"), k);
      assert(await attendre(async () => { const d = await serveur(u.uid, k); return d && d.status === "revision"; }, 15000), "statut de l'ancienne version absent");
      assert(await attendre(async () => { const d = await serveur(u.uid, k); return d.status === "revision" && vivantes(d).length === 2; }, 30000), "agenda perdu : " + JSON.stringify(await serveur(u.uid, k)));
      assert(await attendre(async () => (await cases(N, k)).length === 2, 15000), "écran : " + JSON.stringify(await cases(N, k)));
      sansErreur(N);
    });
    child.kill();
  }

  /* ═════ SD8 : fusion entrée par entrée (fonction) ═════ */
  await S("SD8", "fusion entrée par entrée : union, plus récent, suppression prioritaire, égalité → cet appareil, doublons d'un même identifiant", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u, { semaine: false }));
    const r = await page.evaluate(() => {
      /* horodatages récents : un marqueur de suppression de plus de 20 jours est retiré par la fusion */
      const T = Date.now() - 60000, M = window._p1MergeAgenda, ids = (l) => l.map((e) => e.id + (e.x ? "x" : "") + ":" + (e.t || "") + ":" + (e.m - T)).join(",");
      return {
        union: ids(M([{ id: "a", t: "A", m: T + 1 }], [{ id: "b", t: "B", m: T + 1 }])),
        recent: ids(M([{ id: "a", t: "serveur", m: T + 5 }], [{ id: "a", t: "local", m: T + 3 }])),
        local: ids(M([{ id: "a", t: "serveur", m: T + 3 }], [{ id: "a", t: "local", m: T + 5 }])),
        suppr: ids(M([{ id: "a", x: 1, m: T + 2 }], [{ id: "a", t: "local", m: T + 9 }])),
        suppr2: ids(M([{ id: "a", t: "serveur", m: T + 9 }], [{ id: "a", x: 1, m: T + 2 }])),
        egal: ids(M([{ id: "a", t: "serveur", m: T + 4 }], [{ id: "a", t: "local", m: T + 4 }])),
        double: ids(M([{ id: "a", x: 1, m: T + 1 }, { id: "a", t: "revenue", m: T + 7 }], [])),
        vide: ids(M(undefined, null))
      };
    });
    assert(r.union === "a:A:1,b:B:1", "union : " + r.union);
    assert(r.recent === "a:serveur:5" && r.local === "a:local:5", "plus récent : " + r.recent + " / " + r.local);
    assert(r.suppr === "ax::2" && r.suppr2 === "ax::2", "suppression : " + r.suppr + " / " + r.suppr2);
    assert(r.egal === "a:local:4", "égalité : " + r.egal);
    assert(r.double === "a:revenue:7", "doublon : " + r.double);
    assert(r.vide === "", "vide : " + r.vide);
  });
} finally {
  const code = report();
  await browser.close(); await server.close?.(); await proxy.close?.();
  process.exit(code);
}

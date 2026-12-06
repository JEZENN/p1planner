/* Vue Semaine du Planning — écrans et gestes (vraie page + émulateurs, vrais clics / touches / doigt).
   Lancer : node test/e2e/semaine-ecrans.mjs [préfixes]   (PUBLIC_DIR=<copie « avant »> pour la contre-épreuve) */
import "./env-e2e.mjs";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, scenario, report, assert } from "./lib.mjs";
import { compte, ouvrir, jour, ajouter, point, cases, centre, serveur, vivantes, attendre, sleep, adb, pc, ipad, tel, viderTitre, allerPlanning } from "./semaine-lib.mjs";

const only = process.argv.slice(2);
const want = (id) => only.length === 0 || only.some((p) => id.startsWith(p));
const OPEN = [];
const S = (id, title, fn) => (want(id) ? scenario(`${id} ${title}`, async () => { try { return await fn(); } finally { while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} } } }) : null);
const server = await startServer(), proxy = await startProxy(), browser = await launch();
const garde = (x) => { OPEN.push(x.ctx); return x; };
const sansErreur = (...pages) => { for (const p of pages) assert(p.__errors.length === 0, "erreurs JS : " + p.__errors.join(" | ")); };
const ts = () => new Date();
/* doigt : suite de points (x, y) avec pauses, par le protocole du navigateur (touchstart / touchmove / touchend réels) */
async function doigt(page, pts, { pause = 16, tenir = 0 } = {}) {
  const c = await page.createCDPSession();
  await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: pts[0].x, y: pts[0].y }] });
  if (tenir) await sleep(tenir);
  for (let i = 1; i < pts.length; i++) { await c.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: pts[i].x, y: pts[i].y }] }); await sleep(pause); }
  await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await c.detach();
}
/* tiroir de la To-Do List ouvert par son bouton (« To-Do ») */
async function ouvrirTodo(page) {
  const vis = () => page.evaluate(() => { const b = document.getElementById("tpx-wk-envoi"); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth; });
  if (!(await vis())) {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    if (!(await page.evaluate(() => document.getElementById("global-todo-overlay").classList.contains("active")))) await page.click("#global-todo-btn");
    /* le panneau s'ouvre sur « Aujourd'hui » : la liste est dans l'onglet « À planifier » */
    await page.waitForSelector('#tpx-td-tabs [data-tdv="liste"]', { visible: true, timeout: 8000 }); await sleep(350);
    await page.click('#tpx-td-tabs [data-tdv="liste"]');
  }
  await page.waitForFunction(() => { const b = document.getElementById("tpx-wk-envoi"); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth; }, { timeout: 8000 });
  await sleep(400);
}
const ligne = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n }));
async function seedAgenda(uid, k, entrees) { await adb.doc(`users/${uid}/calendarDays/${k}`).set({ agenda: entrees }, { merge: true }); }
const E = (id, t, s, e, extra) => Object.assign({ id, t, m: Date.now() }, s ? { s, e } : {}, extra || {});

try {
  /* ═════ WE1 : téléphone ═════ */
  await S("WE1", "(390 px, tactile) vue jour par jour, balayage pour changer de jour, rien ne déborde, icône du titre absente", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u, { vp: tel(390) }));
    const st = await page.evaluate(() => { const t = document.querySelector(".tpx-wk-title"), i = t && t.querySelector("i"); return { mode: window.tpxWk.etat().mode, icone: i ? getComputedStyle(i).display : null, sw: document.documentElement.scrollWidth, iw: innerWidth }; });
    assert(st.mode === "jour", "mode : " + st.mode);
    assert(st.icone === "none", "icône du titre visible : " + st.icone);
    assert(st.sw <= st.iw, "débordement : " + JSON.stringify(st));
    const av = await page.evaluate(() => window.tpxWk.etat().sel);
    const r = await page.evaluate(() => { const d = document.querySelector("#tpx-wk .tpx-wk-day"); d.scrollIntoView({ block: "center", behavior: "instant" }); const b = d.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + 60 }; });
    await doigt(page, ligne({ x: r.x + 120, y: r.y }, { x: r.x - 120, y: r.y }, 10), { pause: 12 });
    await sleep(700);
    const ap = await page.evaluate(() => window.tpxWk.etat().sel);
    const attendu = await page.evaluate((k) => { const p = k.split("-").map(Number), d = new Date(p[0], p[1] - 1, p[2] + 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }, av);
    assert(ap === attendu, "balayage : " + av + " → " + ap + " (attendu " + attendu + ")");
    sansErreur(page);
  });

  /* ═════ WE2 : iPad ═════ */
  for (const w of [768, 820, 1024, 1180]) {
    await S("WE2-" + w, `(${w} px, iPad tactile) colonnes ≥ 180 px, défilement horizontal dans la carte, page sans débordement, colonne des heures fixe ; toucher 15 h → « Nouveau créneau » à 15:00`, async () => {
      const u = await compte();
      const { page } = garde(await ouvrir(browser, u, { vp: ipad(w) }));
      const g = await page.evaluate(() => { const b = document.getElementById("tpx-wk"), c = b.querySelector(".tpx-wk-col"); return { mode: window.tpxWk.etat().mode, col: c.getBoundingClientRect().width, sw: b.scrollWidth, cw: b.clientWidth, dsw: document.documentElement.scrollWidth, iw: innerWidth }; });
      assert(g.mode === "grille" && g.col >= 180, "colonnes : " + JSON.stringify(g));
      assert(g.sw > g.cw + 50, "pas de défilement horizontal dans la carte : " + JSON.stringify(g));
      assert(g.dsw <= g.iw, "la page déborde : " + JSON.stringify(g));
      const h0 = await page.evaluate(() => { const b = document.getElementById("tpx-wk"), h = b.querySelector(".tpx-wk-hours"); const x0 = h.getBoundingClientRect().left; b.scrollLeft = 400; return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r({ x0, x1: h.getBoundingClientRect().left, sl: b.scrollLeft })))); });
      assert(h0.sl > 100 && Math.abs(h0.x1 - h0.x0) <= 1, "colonne des heures non fixe : " + JSON.stringify(h0));
      await page.evaluate(() => { document.getElementById("tpx-wk").scrollLeft = 0; });
      const k = await jour(page, 0), p = await point(page, k, 15 * 60 + 10);
      await page.touchscreen.tap(p.x, p.y); await sleep(350); await page.touchscreen.tap(p.x, p.y);
      await page.waitForFunction(() => document.querySelector('#tpx-wk-ov.active [data-dd="debut"]'), { timeout: 8000 });
      const deb = await page.evaluate(() => document.querySelector('#tpx-wk-ov [data-wkf="dd"][data-dd="debut"]').getAttribute("data-v"));
      assert(deb === "15:00", "début : " + deb);
      sansErreur(page);
    });
  }

  /* ═════ WE3 : ordinateur ═════ */
  for (const w of [1280, 1440, 1920]) {
    await S("WE3-" + w, `(${w} px) en-tête sur une ligne, interrupteur Mois | Semaine à droite, en-têtes de jour collés en haut au défilement`, async () => {
      const u = await compte();
      const { page } = garde(await ouvrir(browser, u, { vp: pc(w) }));
      const h = await page.evaluate(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { top: b.top, height: b.height, left: b.left, right: b.right }; }; const tg = r(".tpx-wk-toggle"), tt = r(".tpx-wk-title"), nav = r(".tpx-wk-navctl"), card = r(".planning-header-card"); return { tg, tt, nav, card }; });
      const cy = (b) => b.top + b.height / 2;
      assert(Math.abs(cy(h.tg) - cy(h.tt)) < 12 && Math.abs(cy(h.nav) - cy(h.tt)) < 12, "pas sur une ligne : " + JSON.stringify(h));
      assert(h.tg.right > h.card.right - 60 && h.tg.left > h.nav.right, "interrupteur pas à droite : " + JSON.stringify(h));
      const s = await page.evaluate(async () => {
        const dh = document.querySelector("#tpx-wk .tpx-wk-dh"), g = document.querySelector("#tpx-wk .tpx-wk-g");
        const top0 = dh.getBoundingClientRect().top;
        window.scrollTo({ top: g.getBoundingClientRect().top + window.scrollY + 300, behavior: "instant" });
        await new Promise((r) => setTimeout(r, 200));
        return { top0, top1: dh.getBoundingClientRect().top, hdr: document.getElementById("header").getBoundingClientRect().bottom, pos: getComputedStyle(dh).position };
      });
      assert(s.pos === "sticky" && s.top1 >= s.hdr - 2 && s.top1 < s.hdr + 60, "en-tête de jour non collé : " + JSON.stringify(s));
      sansErreur(page);
    });
  }

  /* ═════ WE4 : sélection, clavier ═════ */
  await S("WE4", "(1440 px) sélection (contour à la couleur de la case, pas de cadre bleu après une touche), Ctrl + C / case vide / Ctrl + V, Suppr, Échap ; case vide rognée autour des créneaux voisins", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const k = await jour(page, 2), k2 = await jour(page, 3);
    await seedAgenda(u.uid, k, [E("a1", "Bloc 9h", "09:00", "10:00"), E("a2", "Bloc 10h30", "10:30", "11:30")]);
    assert(await attendre(async () => (await cases(page, k)).length === 2), "entrées non affichées");
    let c = await centre(page, k, "Bloc 9h");
    await page.mouse.click(c.x, c.y); await sleep(250);
    await page.keyboard.press("Shift");   /* une touche : le navigateur considère ensuite le focus comme clavier */
    const o = await page.evaluate(() => { const n = document.querySelector("#tpx-wk .tpx-wk-ev.is-sel"); if (!n) return null; const cs = getComputedStyle(n); return { ow: cs.outlineStyle + " " + cs.outlineColor, bs: cs.boxShadow, col: cs.color, focus: document.activeElement === n }; });
    assert(o && !/rgb\(59, 130, 246\)|rgb\(37, 99, 235\)/.test(o.ow) && (o.ow.startsWith("none") || o.ow.includes(o.col)), "cadre du navigateur sur la sélection : " + JSON.stringify(o));
    await page.keyboard.down("Control"); await page.keyboard.press("c"); await page.keyboard.up("Control"); await sleep(200);
    const p = await point(page, k2, 14 * 60 + 10);
    await page.mouse.click(p.x, p.y); await sleep(200);
    await page.keyboard.down("Control"); await page.keyboard.press("v"); await page.keyboard.up("Control"); await sleep(800);
    const col = await cases(page, k2);
    assert(col.length === 1 && col[0].t === "Bloc 9h", "collage : " + JSON.stringify(col));
    /* case vide entre 10:00 et 10:30 : rognée (ne recouvre pas les créneaux voisins) */
    await page.keyboard.press("Escape"); await sleep(150);
    const q = await point(page, k, 10 * 60 + 12);
    await page.mouse.click(q.x, q.y); await sleep(250);
    const sl = await page.evaluate((k) => { const s = document.querySelector('#tpx-wk .tpx-wk-col[data-k="' + k + '"] .tpx-wk-slot'); if (!s) return null; const r = s.getBoundingClientRect(); const evs = [].map.call(document.querySelectorAll('#tpx-wk .tpx-wk-col[data-k="' + k + '"] .tpx-wk-ev'), (n) => n.getBoundingClientRect()); return { top: r.top, bottom: r.bottom, over: evs.some((e) => e.top < r.bottom - 1 && e.bottom > r.top + 1) }; }, k);
    assert(sl && !sl.over, "case vide qui recouvre un créneau : " + JSON.stringify(sl));
    await page.keyboard.press("Escape"); await sleep(150);
    assert(await page.evaluate(() => !document.querySelector("#tpx-wk .tpx-wk-slot, #tpx-wk .is-sel")), "Échap ne désélectionne pas");
    c = await centre(page, k, "Bloc 10h30");
    await page.mouse.click(c.x, c.y); await sleep(200); await page.keyboard.press("Delete"); await sleep(900);
    assert(await attendre(async () => !(await cases(page, k)).some((x) => x.t === "Bloc 10h30")), "Suppr sans effet");
    assert(await attendre(async () => vivantes(await serveur(u.uid, k)).length === 1), "serveur après Suppr");
    sansErreur(page);
  });

  /* ═════ WE5 : menu du clic droit ═════ */
  await S("WE5", "(1440 px) clic droit : sur une case (Modifier, Copier, Supprimer, raccourcis), sur une case vide (« Rien à coller » grisé), flèches et Échap", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const k = await jour(page, 1);
    await seedAgenda(u.uid, k, [E("b1", "Clic droit", "09:00", "10:00")]);
    assert(await attendre(async () => (await cases(page, k)).length === 1), "entrée absente");
    const c = await centre(page, k, "Clic droit");
    await page.mouse.click(c.x, c.y, { button: "right" }); await sleep(300);
    const m = await page.evaluate(() => { const m = document.querySelector(".tpx-wk-ctx.is-on"); return m ? [].map.call(m.querySelectorAll(".tpx-wk-ctx-i"), (b) => b.textContent.trim() + (b.disabled ? "[off]" : "")) : null; });
    assert(m && m[0].startsWith("Modifier") && m.some((x) => x.startsWith("Copier")) && m.some((x) => x.startsWith("Supprimer")), "menu d'une case : " + JSON.stringify(m));
    await page.keyboard.press("ArrowDown"); await sleep(80);
    const f = await page.evaluate(() => document.activeElement && document.activeElement.textContent.trim());
    assert(/^Copier/.test(f || ""), "flèche bas : " + f);
    await page.keyboard.press("Escape"); await sleep(250);
    assert(await page.evaluate(() => !document.querySelector(".tpx-wk-ctx.is-on")), "Échap ne ferme pas");
    const p = await point(page, k, 15 * 60 + 10);
    await page.mouse.click(p.x, p.y, { button: "right" }); await sleep(300);
    const m2 = await page.evaluate(() => { const m = document.querySelector(".tpx-wk-ctx.is-on"); return m ? [].map.call(m.querySelectorAll(".tpx-wk-ctx-i"), (b) => b.textContent.trim() + (b.disabled ? "[off]" : "")) : null; });
    assert(m2 && m2.length === 1 && m2[0].indexOf("Rien à coller") === 0 && m2[0].endsWith("[off]"), "menu d'une case vide : " + JSON.stringify(m2));
    await page.mouse.click(5, 300); await sleep(250);
    assert(await page.evaluate(() => !document.querySelector(".tpx-wk-ctx.is-on")), "clic à côté ne ferme pas");
    sansErreur(page);
  });

  /* ═════ WE6 : glisser à la souris ═════ */
  await S("WE6", "(1440 px) glisser à la souris : copie translucide, groupe (tout ou rien, pastille du nombre entière), vers la semaine suivante", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const k = await jour(page, 1), kPlein = await jour(page, 2);
    await seedAgenda(u.uid, k, [E("g1", "Groupe 1", "09:00", "10:00"), E("g2", "Groupe 2", "11:00", "12:00")]);
    const plein = []; for (let i = 0; i < 39; i++) plein.push(E("p" + i, "Plein " + i)); await seedAgenda(u.uid, kPlein, plein);
    assert(await attendre(async () => (await cases(page, k)).length === 2 && (await cases(page, kPlein)).length === 39), "données absentes");
    const c1 = await centre(page, k, "Groupe 1");
    await page.mouse.click(c1.x, c1.y); await sleep(150);
    const c2 = await centre(page, k, "Groupe 2");
    await page.keyboard.down("Control"); await page.mouse.click(c2.x, c2.y); await page.keyboard.up("Control"); await sleep(150);
    const c1b = await centre(page, k, "Groupe 1");
    const cible = await page.evaluate((k) => { const col = document.querySelector('#tpx-wk .tpx-wk-col[data-k="' + k + '"]').getBoundingClientRect(); return { x: col.left + col.width / 2 }; }, kPlein);
    await page.mouse.move(c1b.x, c1b.y); await page.mouse.down(); await page.mouse.move(c1b.x + 12, c1b.y + 3, { steps: 3 });
    await page.mouse.move(cible.x, c1b.y, { steps: 10 }); await sleep(250);
    const gh = await page.evaluate(() => { const g = document.querySelector(".tpx-wk-ghost"); if (!g) return null; const cs = getComputedStyle(g), a = getComputedStyle(g, "::after"); return { op: +cs.opacity, ov: cs.overflow, n: g.getAttribute("data-n"), badge: a.content, bg: cs.backgroundColor }; });
    assert(gh && gh.n === "2" && gh.ov === "visible" && (gh.op < 1 || /rgba\(.*0\.\d+\)/.test(gh.bg)), "copie tenue : " + JSON.stringify(gh));
    await page.mouse.up(); await sleep(900);
    assert((await cases(page, k)).length === 2 && (await cases(page, kPlein)).length === 39, "jour complet : quelque chose a bougé");
    assert(await page.evaluate(() => /rien n.a été déplacé/.test((document.getElementById("tpx-wk-avis") || {}).textContent || "")), "avis « rien n'a été déplacé » absent");
    sansErreur(page);
  });

  await S("WE6b", "(1440 px) glisser une case sur la flèche › de l'en-tête : repère de la semaine visée, case au lundi suivant", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const k = await jour(page, 1);
    await seedAgenda(u.uid, k, [E("g1", "Groupe 1", "09:00", "10:00")]);
    assert(await attendre(async () => (await cases(page, k)).length === 1), "donnée absente");
    /* vers la semaine suivante : lâcher sur la flèche › de l'en-tête */
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" })); await sleep(200);
    const c4 = await page.evaluate((k) => { const n = [].find.call(document.querySelectorAll('#tpx-wk [data-wk="modif"][data-k="' + k + '"]'), (x) => x.textContent.includes("Groupe 1")); const b = n.querySelector(".tpx-wk-tx").getBoundingClientRect(); return { x: b.left + 20, y: b.top + b.height / 2 }; }, k);
    await page.mouse.click(c4.x, c4.y); await sleep(150);
    await page.mouse.move(c4.x, c4.y); await page.mouse.down(); await page.mouse.move(c4.x + 15, c4.y + 2, { steps: 3 });
    const fl2 = await page.evaluate(() => { const r = document.querySelector('.tpx-wk-navctl [data-sem="1"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.move(fl2.x, fl2.y, { steps: 14 }); await sleep(250);
    const rep = await page.evaluate(() => { const m = document.getElementById("tpx-wk-semdrop"); return m && m.classList.contains("is-on") ? m.textContent : null; });
    await page.mouse.up(); await sleep(900);
    assert(rep && /Semaine suivante/.test(rep), "repère de la semaine visée : " + rep);
    const lundiSuiv = await jour(page, 7);
    assert(await attendre(async () => vivantes(await serveur(u.uid, lundiSuiv)).some((e) => e.t === "Groupe 1")), "pas au lundi suivant : " + JSON.stringify(await serveur(u.uid, lundiSuiv)));
    sansErreur(page);
  });

  /* ═════ WE7 : au doigt ═════ */
  await S("WE7", "(1024 px, iPad tactile) glisser immédiat au doigt (sans appui long), appui long 500 ms = menu qui reste ouvert après le relâchement", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u, { vp: ipad(1024) }));
    const k = await jour(page, 0), k2 = await jour(page, 1);
    await seedAgenda(u.uid, k, [E("t1", "Au doigt", "09:00", "10:00")]);
    assert(await attendre(async () => (await cases(page, k)).length === 1), "entrée absente");
    const c = await centre(page, k, "Au doigt");
    const dst = await page.evaluate((k) => { const col = document.querySelector('#tpx-wk .tpx-wk-col[data-k="' + k + '"]').getBoundingClientRect(); return { x: col.left + col.width / 2 }; }, k2);
    await doigt(page, ligne(c, { x: dst.x, y: c.y }, 14), { pause: 20 });
    await sleep(900);
    assert(await attendre(async () => vivantes(await serveur(u.uid, k2)).some((e) => e.t === "Au doigt")), "glisser au doigt sans effet : " + JSON.stringify(await serveur(u.uid, k2)));
    const c2 = await centre(page, k2, "Au doigt");
    await doigt(page, [c2], { tenir: 750 }); await sleep(400);
    const m = await page.evaluate(() => { const m = document.querySelector(".tpx-wk-ctx.is-on"); return m ? m.textContent : null; });
    assert(m && /Modifier/.test(m), "menu de l'appui long absent après le relâchement : " + m);
    assert(await page.evaluate(() => !document.querySelector("#tpx-wk-ov.active")), "une fenêtre s'est ouverte derrière le menu");
    sansErreur(page);
  });

  await S("WE7b", "(1024 px, iPad tactile, mode compact) cocher au doigt → appui sur l'encadré « Valider un tour + la tâche » : les niveaux se déplient", async () => {
    const u = await compte({ prefs: { toursViewMode: "compact" } });
    const { page } = garde(await ouvrir(browser, u, { vp: ipad(1024) }));
    await page.evaluate((uid) => { try { localStorage.setItem("toursViewMode__" + uid, "compact"); } catch (e) {} }, u.uid);
    const k = await jour(page, 0);
    await seedAgenda(u.uid, k, [E("w1", "Cours 1 - Cours1", "09:00", "10:00", { k: "s1-c1", p: "s1" })]);
    assert(await attendre(async () => (await cases(page, k)).length === 1), "entrée absente");
    const ck = await page.evaluate((k) => { const b = document.querySelector('#tpx-wk .tpx-wk-ck[data-k="' + k + '"]'); b.scrollIntoView({ block: "center", behavior: "instant" }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, k);
    await page.touchscreen.tap(ck.x, ck.y); await sleep(500);
    const lab = await page.evaluate(() => { const p = document.getElementById("tpx-wk-vpop"); if (!p || !p.classList.contains("show")) return null; const r = p.querySelector("#tpx-wk-vtour .train-cl-status-label").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    assert(lab, "menu non ouvert au doigt");
    await page.touchscreen.tap(lab.x, lab.y); await sleep(500);
    const ex = await page.evaluate(() => { const t = document.getElementById("tpx-wk-vtour"), b = t.querySelector(".p1-tl-lv"); return { ex: t.classList.contains("expanded"), h: b ? b.getBoundingClientRect().height : 0 }; });
    assert(ex.ex && ex.h > 10, "encadré non déplié à l'appui : " + JSON.stringify(ex));
    sansErreur(page);
  });

  /* ═════ WE8 : validation d'un cours ═════ */
  await S("WE8", "(1440 px) cours relié : titre verrouillé (croix, ⌫), titre vide refusé ; cocher → menu de la To-Do (compact : niveaux, dernier niveau entouré) → tour enregistré + tâche faite ; détaillé : fenêtre du tour, tâche faite une fois le tour enregistré", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const k = await jour(page, 2);
    const p = await point(page, k, 9 * 60 + 10);
    await page.mouse.click(p.x, p.y); await sleep(200); await page.mouse.click(p.x, p.y);
    await page.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
    await page.type("#tpx-wk-ft", "1"); await sleep(300);
    const sug = await page.evaluate(() => [].map.call(document.querySelectorAll("#tpx-wk-sug .tpx-wk-sg"), (n) => n.textContent.trim()));
    assert(sug.length >= 1, "pas de suggestion pour « 1 » : " + JSON.stringify(sug));
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await sleep(300);
    const lie = await page.evaluate(() => { const t = document.getElementById("tpx-wk-ft"); return { v: t.value, ro: t.readOnly, x: !document.querySelector("#tpx-wk-ftw .tpx-wk-fx").hidden }; });
    assert(/^Cours 1 - /.test(lie.v) && lie.ro && lie.x, "titre relié : " + JSON.stringify(lie));
    await page.focus("#tpx-wk-ft"); await page.keyboard.press("Backspace"); await sleep(200);
    const ef = await page.evaluate(() => { const t = document.getElementById("tpx-wk-ft"); return { v: t.value, ro: t.readOnly }; });
    assert(ef.v === "" && !ef.ro, "⌫ n'efface pas le titre relié : " + JSON.stringify(ef));
    await page.click('#tpx-wk-ov [data-wkf="ok"]'); await sleep(300);
    const er = await page.evaluate(() => (document.getElementById("tpx-wk-et") || {}).textContent || "");
    assert(/Écrivez d.abord un titre/.test(er), "titre vide accepté : " + er);
    await page.type("#tpx-wk-ft", "Cours 1"); await sleep(300);
    await page.click("#tpx-wk-sug .tpx-wk-sg"); await sleep(200);
    await page.click('#tpx-wk-ov [data-wkf="ok"]'); await sleep(900);
    const d = vivantes(await serveur(u.uid, k));
    assert(d.length === 1 && /^Cours 1 - /.test(d[0].t) && d[0].k && d[0].p, "entrée reliée : " + JSON.stringify(d));
    /* mode détaillé (par défaut) : « Valider un tour + la tâche » → tâche faite, puis fenêtre du tour */
    const ck = await page.evaluate((k) => { const b = document.querySelector('#tpx-wk .tpx-wk-ck[data-k="' + k + '"]'); b.scrollIntoView({ block: "center", behavior: "instant" }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, k);
    await page.mouse.click(ck.x, ck.y); await sleep(500);
    const pop = await page.evaluate(() => { const p = document.getElementById("tpx-wk-vpop"); return p && p.classList.contains("show") ? { mode: p.getAttribute("data-p1-mode"), cible: !!document.querySelector("#tpx-wk .tpx-wk-cible") } : null; });
    assert(pop && pop.mode === "detail" && pop.cible, "menu détaillé : " + JSON.stringify(pop));
    await page.click("#tpx-wk-vtour"); await sleep(900);
    assert(await page.evaluate(() => document.getElementById("confidence-modal").classList.contains("active")), "fenêtre du tour non ouverte");
    assert(!vivantes(await serveur(u.uid, k))[0].d, "détaillé : tâche cochée alors que le tour n'est pas enregistré");
    await page.evaluate(() => { document.querySelector('.confidence-btn[data-confidence="3"]').click(); document.getElementById("btn-save-tour").click(); });
    assert(await attendre(async () => vivantes(await serveur(u.uid, k))[0].d === 1), "tâche non faite après l'enregistrement du tour (détaillé)");
    sansErreur(page);
  });
  await S("WE8c", "(1440 px, mode compact) cocher un cours relié → niveaux (dernier niveau entouré, infobulle), niveau choisi → tour enregistré + tâche faite", async () => {
    const u = await compte({ prefs: { toursViewMode: "compact" } });
    const { page } = garde(await ouvrir(browser, u));
    await page.evaluate((uid) => { try { localStorage.setItem("toursViewMode__" + uid, "compact"); } catch (e) {} }, u.uid);
    const k = await jour(page, 2);
    await seedAgenda(u.uid, k, [E("v1", "Cours 1 - Cours1", "09:00", "10:00", { k: "s1-c1", p: "s1" })]);
    assert(await attendre(async () => (await cases(page, k)).length === 1), "entrée absente");
    assert(await page.evaluate(() => window.getToursViewMode() === "compact"), "mode compact non actif");
    const ck = await page.evaluate((k) => { const b = document.querySelector('#tpx-wk .tpx-wk-ck[data-k="' + k + '"]'); b.scrollIntoView({ block: "center", behavior: "instant" }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, k);
    await page.mouse.click(ck.x, ck.y); await sleep(500);
    const pop = await page.evaluate(() => { const p = document.getElementById("tpx-wk-vpop"); return p && p.classList.contains("show") ? { mode: p.getAttribute("data-p1-mode"), lv: p.querySelectorAll(".p1-tl-lv").length, subj: (p.querySelector(".p1-tl-subj") || {}).textContent } : null; });
    assert(pop && pop.mode === "compact" && pop.lv >= 5 && /MatiereE2E/.test(pop.subj || ""), "menu compact : " + JSON.stringify(pop));
    const tour = await page.evaluate(() => { const r = document.getElementById("tpx-wk-vtour").getBoundingClientRect(); return { x: r.left + 40, y: r.top + 14 }; });
    await page.mouse.move(tour.x, tour.y); await sleep(500);
    const lv = await page.evaluate(() => { const b = document.querySelector('#tpx-wk-vpop .p1-tl-lv[data-v="4"]'); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, vis: r.height > 10 }; });
    assert(lv.vis, "niveaux non dépliés au survol");
    await page.mouse.click(lv.x, lv.y); await sleep(1200);
    assert(await attendre(async () => vivantes(await serveur(u.uid, k))[0].d === 1), "tâche non faite après le tour rapide");
    const tours = await page.evaluate(() => { const d = window.getItemData("s1", "c1"); return d && d.tours ? d.tours.filter((x) => x != null) : null; });
    assert(tours && tours.length === 1 && tours[0] === 4, "tour non enregistré : " + JSON.stringify(tours));
    /* niveau du dernier tour : entouré au prochain menu */
    await seedAgenda(u.uid, k, ((await serveur(u.uid, k)).agenda || []).concat([E("v2", "Cours 1 - Cours1 bis", "11:00", "12:00", { k: "s1-c1", p: "s1" })]));
    assert(await attendre(async () => (await cases(page, k)).length === 2), "2e entrée absente");
    const ck2 = await page.evaluate((k) => { const b = document.querySelector('#tpx-wk .tpx-wk-ck[data-k="' + k + '"][data-id="v2"]'); b.scrollIntoView({ block: "center", behavior: "instant" }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, k);
    await page.mouse.click(ck2.x, ck2.y); await sleep(500);
    const cur = await page.evaluate(() => { const b = document.querySelector("#tpx-wk-vpop .p1-tl-lv.current"); return b ? b.getAttribute("data-v") : null; });
    assert(cur === "4", "dernier niveau non entouré : " + cur);
    sansErreur(page);
  });

  /* ═════ WE9 : entraînement → note ═════ */
  await S("WE9", "(1440 px) To-Do « Tout déplacer » (entraînement relié) puis cocher : Fait → étape note (note actuelle affichée), Échap garde l'ancienne note, Entrée enregistre ; Relu sans note", async () => {
    const u = await compte();
    await adb.doc(`users/${u.uid}/trainingItems/777`).set({ titre: "Entraînement test", statut: "a-faire", type: "QCM", score: 12.5, createdAt: ts(), updatedAt: ts() });
    await adb.doc(`users/${u.uid}/tasks/tt1`).set({ text: "Entraînement test", itemKey: "train-777", completed: false, archivedAt: null, createdAt: ts(), updatedAt: ts() });
    const { page } = garde(await ouvrir(browser, u));
    assert(await attendre(async () => page.evaluate(() => (window.userData.trainings || []).some((t) => t.id === 777) && window._ednPlanningBridge.getChecklist().length === 1)), "données d'entraînement absentes");
    const k = await jour(page, 3);
    await ouvrirTodo(page);
    await page.click("#tpx-wk-envoi"); await sleep(500);
    await page.click(`#tpx-wk-ov [data-wkf="env-jour"][data-k="${k}"]`); await sleep(200);
    await page.click('#tpx-wk-ov [data-wkf="envoi-ok"]'); await sleep(1500);
    assert(await attendre(async () => vivantes(await serveur(u.uid, k)).some((e) => e.k === "train-777")), "entraînement non envoyé");
    assert(await attendre(async () => page.evaluate(() => window._ednPlanningBridge.getChecklist().length === 0), 10000), "To-Do non vidée");
    await page.evaluate(() => { const c = document.getElementById("global-todo-close"); if (c && c.getClientRects().length) c.click(); }); await sleep(600);
    const coche = async () => { const ck = await page.evaluate((k) => { const b = document.querySelector('#tpx-wk .tpx-wk-ck[data-k="' + k + '"]'); b.scrollIntoView({ block: "center", behavior: "instant" }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, k); await page.mouse.click(ck.x, ck.y); await sleep(500); };
    await coche();
    assert(await page.evaluate(() => document.getElementById("tpx-wk-tpop").classList.contains("show")), "menu entraînement absent");
    await page.evaluate(() => document.getElementById("tpx-wk-tstat").classList.add("expanded")); await sleep(300);
    await page.click('#tpx-wk-tpop .train-cl-statut-pill[data-statut="fait"]'); await sleep(600);
    const n = await page.evaluate(() => ({ note: document.getElementById("tpx-wk-tpop").classList.contains("is-note"), old: document.getElementById("tpx-wk-told").textContent }));
    assert(n.note && /12,5/.test(n.old), "étape note : " + JSON.stringify(n));
    await page.keyboard.press("Escape"); await sleep(600);
    const s1 = await page.evaluate(() => { const t = window.userData.trainings.find((t) => t.id === 777); return { statut: t.statut, score: t.score }; });
    assert(s1.statut === "fait" && s1.score === 12.5, "Échap : " + JSON.stringify(s1));
    /* entrée faite : décocher puis re-cocher pour rouvrir le menu */
    await coche(); await sleep(300); await coche();
    await page.evaluate(() => document.getElementById("tpx-wk-tstat").classList.add("expanded")); await sleep(300);
    await page.click('#tpx-wk-tpop .train-cl-statut-pill[data-statut="a-refaire"]'); await sleep(600);
    await page.type("#tpx-wk-tinp", "16,75"); await page.keyboard.press("Enter"); await sleep(1500);
    assert(await attendre(async () => { const d = (await adb.doc(`users/${u.uid}/trainingItems/777`).get()).data(); return d.score === 16.75 && d.statut === "a-refaire"; }), "note non enregistrée : " + JSON.stringify((await adb.doc(`users/${u.uid}/trainingItems/777`).get()).data()));
    await coche(); await sleep(300); await coche();
    await page.evaluate(() => document.getElementById("tpx-wk-tstat").classList.add("expanded")); await sleep(300);
    await page.click('#tpx-wk-tpop .train-cl-statut-pill[data-statut="relu"]'); await sleep(600);
    assert(await page.evaluate(() => !document.getElementById("tpx-wk-tpop").classList.contains("show")), "Relu : le menu reste ouvert");
    sansErreur(page);
  });

  /* ═════ WE10 : To-Do ═════ */
  await S("WE10", "(1440 px) To-Do : « Tout déplacer » vers un jour presque complet (le reste reste dans la To-Do, avis), To-Do vide → bulle, « Tout supprimer » (confirmation, tâches archivées)", async () => {
    const u = await compte();
    for (let i = 1; i <= 3; i++) await adb.doc(`users/${u.uid}/tasks/td${i}`).set({ text: "Tâche " + i, completed: false, archivedAt: null, createdAt: ts(), updatedAt: ts() });
    const { page } = garde(await ouvrir(browser, u));
    const k = await jour(page, 4);
    const plein = []; for (let i = 0; i < 38; i++) plein.push(E("q" + i, "Occupé " + i)); await seedAgenda(u.uid, k, plein);
    assert(await attendre(async () => (await page.evaluate(() => window._ednPlanningBridge.getChecklist().length)) === 3 && (await cases(page, k)).length === 38), "données absentes");
    await ouvrirTodo(page);
    await page.click("#tpx-wk-envoi"); await sleep(500);
    assert(await page.evaluate(() => document.querySelector('#tpx-wk-ov [data-wkf="envoi-ok"]').disabled), "« Déplacer » actif sans jour choisi");
    await page.click(`#tpx-wk-ov [data-wkf="env-jour"][data-k="${k}"]`); await sleep(200);
    await page.click('#tpx-wk-ov [data-wkf="envoi-ok"]'); await sleep(1500);
    assert(await attendre(async () => vivantes(await serveur(u.uid, k)).length === 40), "jour pas rempli à 40 : " + vivantes(await serveur(u.uid, k)).length);
    assert(await attendre(async () => (await page.evaluate(() => window._ednPlanningBridge.getChecklist().length)) === 1, 10000), "To-Do : la tâche sans place devait rester");
    assert(await page.evaluate(() => /reste dans votre To-Do List/.test((document.getElementById("tpx-wk-avis") || {}).textContent || "")), "avis du reste absent");
    await page.click("#tpx-wk-vider"); await sleep(400);
    assert(await page.evaluate(() => /Êtes-vous sûr/.test((document.getElementById("tpx-wk-vpopc") || {}).textContent || "")), "confirmation absente");
    await page.click('#tpx-wk-vpopc [data-vider="1"]'); await sleep(1500);
    assert(await attendre(async () => (await page.evaluate(() => window._ednPlanningBridge.getChecklist().length)) === 0, 10000), "To-Do non vidée");
    const arch = (await adb.collection(`users/${u.uid}/tasks`).get()).docs.filter((d) => !d.data().archivedAt).length;
    assert(arch === 0, "tâches non archivées sur le serveur : " + arch);
    await page.click("#tpx-wk-envoi"); await sleep(400);
    assert(await page.evaluate(() => { const n = document.querySelector(".checklist-error-notification.show"); return !!n && /vide/.test(n.textContent); }), "bulle « To-Do vide » absente");
    assert(await page.evaluate(() => !document.querySelector("#tpx-wk-ov.active")), "fenêtre ouverte avec une To-Do vide");
    sansErreur(page);
  });

  /* ═════ WE11 : réglage « Planning » ═════ */
  await S("WE11", "(1440 px) Paramètres → carte « Planning » dans le sommaire (juste avant le compte) ; Hebdomadaire choisi → enregistré sur le compte, un 2e appareil ouvre le planning en semaine", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u, { semaine: false }));
    await page.evaluate(() => window.openSettingsModal()); await sleep(900);
    const som = await page.evaluate(() => [].map.call(document.querySelectorAll(".p1-set-it"), (b) => b.getAttribute("data-id")));
    const iP = som.indexOf("p1-planning"), iA = som.findIndex((x) => /account/.test(x));
    assert(iP >= 0 && (iA < 0 || iP === iA - 1), "sommaire : " + JSON.stringify(som));
    await page.click('.p1-set-it[data-id="p1-planning"]'); await sleep(500);
    await page.click('#tpx-wk-settings [data-vdef="semaine"]'); await sleep(1200);
    const pref = (await adb.doc(`users/${u.uid}/settings/preferences`).get()).data();
    assert(pref.planningDefaultView === "week", "préférence : " + JSON.stringify(pref.planningDefaultView));
    const B = garde(await ouvrir(browser, u, { semaine: false })).page;
    await allerPlanning(B);
    assert(await attendre(async () => B.evaluate(() => window.tpxWk.etat().on), 10000), "2e appareil : pas en semaine");
    sansErreur(page, B);
  });

  /* ═════ WE13 : halo vert de la case qui vient d'être ajoutée au formulaire ═════ */
  /* formulaire « Nouveau créneau » ouvert par la grille (clic, second clic) et titre saisi, sans valider */
  const formNouveau = async (page, k, h, titre) => {
    const p = await point(page, k, h * 60 + 10);
    await page.mouse.click(p.x, p.y); await sleep(250); await page.mouse.click(p.x, p.y);
    await page.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
    await page.type("#tpx-wk-ft", titre);
  };
  /* échantillon à chaque image : case portant le halo, délai de l'animation, opacité du voile, ombre propre de la case */
  const echantillonner = (page, ms) => page.evaluate((ms) => {
    window.__nf = []; const t0 = performance.now();
    (function f() {
      const n = document.querySelector("#tpx-wk .tpx-wk-neuf");
      const a = n ? getComputedStyle(n, "::after") : null;
      window.__nf.push({ t: Math.round(performance.now() - t0), id: n ? n.getAttribute("data-id") : null, d: n ? n.style.getPropertyValue("--tpx-wk-neuf-d") : "", op: a ? +a.opacity : null, bg: a ? a.backgroundColor : null, bs: n ? getComputedStyle(n).boxShadow : null, top: n ? n.getBoundingClientRect().top : null });
      if (performance.now() - t0 < ms) requestAnimationFrame(f);
    })();
  }, ms);
  const nf = (page) => page.evaluate(() => window.__nf);
  const avecHalo = (l) => l.filter((x) => x.id);

  await S("WE13a", "(1440 px) halo : créneau créé au formulaire → la case porte le halo ≈ 1,5 s puis plus ; idem pour une tâche « À faire » ; l'ombre propre de la case n'est pas touchée", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const k = await jour(page, 2);
    await formNouveau(page, k, 10, "Nouveau créneau halo");
    await echantillonner(page, 2600);
    await page.click('#tpx-wk-ov [data-wkf="ok"]'); await sleep(2800);
    let l = await nf(page), h = avecHalo(l);
    assert(h.length > 10, "halo jamais posé : " + h.length + " images");
    const id = h[0].id, duree = h[h.length - 1].t - h[0].t;
    assert(h.every((x) => x.id === id) && duree >= 1250 && duree <= 1650, "durée du halo : " + duree + " ms");
    assert(!l[l.length - 1].id, "halo encore présent à la fin");
    assert(await page.evaluate(() => !document.querySelector("#tpx-wk .tpx-wk-neuf")), "classe restée");
    const bs = await page.evaluate((id) => getComputedStyle(document.querySelector('#tpx-wk [data-id="' + id + '"]')).boxShadow, id);
    assert(h.every((x) => x.bs === bs), "l'ombre de la case change pendant le halo : " + bs + " / " + h[0].bs);
    assert(h.some((x) => x.op > 0.9) && /134, 239, 172/.test(h[0].bg), "voile clair : " + JSON.stringify(h[Math.floor(h.length / 3)]));
    /* tâche « À faire » : bouton « + Tâche » du jour */
    await page.evaluate((k) => { const b = document.querySelector('#tpx-wk .tpx-wk-afadd[data-k="' + k + '"]'); b.scrollIntoView({ block: "center", behavior: "instant" }); }, k); await sleep(200);
    await page.click(`#tpx-wk .tpx-wk-afadd[data-k="${k}"]`);
    await page.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
    await page.type("#tpx-wk-ft", "Tâche halo");
    await echantillonner(page, 2600);
    await page.click('#tpx-wk-ov [data-wkf="ok"]'); await sleep(2800);
    l = await nf(page); h = avecHalo(l);
    assert(h.length > 10 && h[h.length - 1].t - h[0].t >= 1250 && !l[l.length - 1].id, "tâche « À faire » : " + h.length + " images");
    assert(await page.evaluate((id) => !!document.querySelector('#tpx-wk .tpx-wk-af .tpx-wk-task[data-id="' + id + '"]'), h[0].id), "le halo n'était pas sur la tâche « À faire »");
    sansErreur(page);
  });

  await S("WE13a-tel", "(390 px, téléphone, jour par jour) créneau créé au formulaire → halo sur sa ligne", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u, { vp: tel(390) }));
    await page.evaluate(() => { const b = document.querySelector("#tpx-wk .tpx-wk-addb"); b.scrollIntoView({ block: "center", behavior: "instant" }); }); await sleep(200);
    await page.tap("#tpx-wk .tpx-wk-addb");
    await page.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
    await page.type("#tpx-wk-ft", "Halo téléphone");
    await echantillonner(page, 2600);
    await page.tap('#tpx-wk-ov [data-wkf="ok"]'); await sleep(2800);
    const l = await nf(page), h = avecHalo(l);
    assert(h.length > 10 && !l[l.length - 1].id, "halo : " + h.length + " images");
    assert(await page.evaluate((id) => !!document.querySelector('#tpx-wk .tpx-wk-row[data-id="' + id + '"]'), h[0].id), "le halo n'était pas sur une ligne de la vue jour");
    sansErreur(page);
  });

  await S("WE13b", "(1440 px) halo : la modification d'une case existante ne le pose pas", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const k = await jour(page, 1);
    await seedAgenda(u.uid, k, [E("h1", "Existante", "09:00", "10:00")]);
    assert(await attendre(async () => (await cases(page, k)).length === 1), "entrée absente");
    const c = await centre(page, k, "Existante");
    await page.mouse.click(c.x, c.y); await sleep(250); await page.mouse.click(c.x, c.y);
    await page.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
    await viderTitre(page); await page.type("#tpx-wk-ft", "Existante modifiée");
    await echantillonner(page, 2200);
    await page.click('#tpx-wk-ov [data-wkf="ok"]'); await sleep(2400);
    assert(avecHalo(await nf(page)).length === 0, "halo posé sur une modification");
    assert((await cases(page, k)).some((x) => x.t === "Existante modifiée"), "modification absente");
    sansErreur(page);
  });

  await S("WE13c", "(1440 px) halo : un redessin forcé à mi-animation garde la classe sur la nouvelle case, avec un délai négatif", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const k = await jour(page, 3);
    await formNouveau(page, k, 11, "Redessin halo");
    await page.click('#tpx-wk-ov [data-wkf="ok"]');
    await page.waitForFunction(() => document.querySelector("#tpx-wk .tpx-wk-neuf"), { timeout: 3000 });
    await sleep(600);
    const r = await page.evaluate(() => {
      const avant = document.querySelector("#tpx-wk .tpx-wk-neuf"); avant.__ancien = true;
      window.tpxWk.rendre();
      const apres = document.querySelector("#tpx-wk .tpx-wk-neuf");
      return { neuf: !!apres && !apres.__ancien, d: apres ? apres.style.getPropertyValue("--tpx-wk-neuf-d") : null, delai: apres ? getComputedStyle(apres, "::after").animationDelay : null };
    });
    const d = parseFloat(r.d);
    assert(r.neuf, "pas de nouvelle case portant le halo après le redessin : " + JSON.stringify(r));
    assert(d <= -500 && d >= -1200 && /^-/.test(r.delai), "délai : " + JSON.stringify(r));
    await sleep(1300);
    assert(await page.evaluate(() => !document.querySelector("#tpx-wk .tpx-wk-neuf")), "halo encore là après 1,5 s");
    await page.evaluate(() => window.tpxWk.rendre()); await sleep(100);
    assert(await page.evaluate(() => !document.querySelector("#tpx-wk .tpx-wk-neuf")), "halo reposé par un redessin après 1,5 s");
    sansErreur(page);
  });

  await S("WE13d", "(1440 px puis iPad 1024 px) halo : case ajoutée hors de l'écran (22 h, page en haut ; dimanche caché par le défilement horizontal) → ramenée dans la fenêtre", async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u));
    const choisir = async (dd, val, attr) => {
      await page.click(`#tpx-wk-ov [data-wkf="dd"][data-dd="${dd}"]`); await sleep(300);
      await page.evaluate((s) => { const o = document.querySelector(s); o.scrollIntoView({ block: "center", behavior: "instant" }); }, `.tpx-wk-menu [${attr}="${val}"]`);
      await page.click(`.tpx-wk-menu [${attr}="${val}"]`); await sleep(250);
    };
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" })); await sleep(200);
    await page.click('#tpx-wk .tpx-wk-c0 [data-wk="ajout"]');
    await page.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
    await page.type("#tpx-wk-ft", "Tard le soir");
    await choisir("debut", "22:00", "data-v");
    await page.click('#tpx-wk-ov [data-wkf="ok"]'); await sleep(1300);
    const v = await page.evaluate(() => { const n = [].find.call(document.querySelectorAll('#tpx-wk [data-wk="modif"]'), (x) => /Tard le soir/.test(x.textContent)); const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, ih: innerHeight, sy: scrollY }; });
    assert(v.sy > 100 && v.top >= 0 && v.bottom <= v.ih, "case non ramenée à l'écran : " + JSON.stringify(v));
    /* iPad : colonne du dimanche cachée par le défilement horizontal de la grille */
    const u2 = await compte();
    const t = garde(await ouvrir(browser, u2, { vp: ipad(1024) })).page;
    const dim = await jour(t, 6);
    await t.evaluate(() => { document.getElementById("tpx-wk").scrollLeft = 0; window.scrollTo({ top: 0, behavior: "instant" }); }); await sleep(200);
    assert(await t.evaluate((k) => { const c = document.querySelector('#tpx-wk .tpx-wk-col[data-k="' + k + '"]').getBoundingClientRect(), b = document.getElementById("tpx-wk").getBoundingClientRect(); return c.left > b.right; }, dim), "le dimanche n'est pas caché au départ");
    await t.tap('#tpx-wk .tpx-wk-c0 [data-wk="ajout"]');
    await t.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
    await t.type("#tpx-wk-ft", "Dimanche caché");
    await t.tap('#tpx-wk-ov [data-wkf="dd"][data-dd="jour"]'); await sleep(300);
    await t.tap(`.tpx-wk-menu [data-jour="${dim}"]`); await sleep(250);
    await t.tap('#tpx-wk-ov [data-wkf="ok"]'); await sleep(1300);
    const w = await t.evaluate((k) => { const n = document.querySelector('#tpx-wk [data-wk="modif"][data-k="' + k + '"]'), r = n.getBoundingClientRect(), b = document.getElementById("tpx-wk").getBoundingClientRect(); return { l: r.left, r: r.right, bl: b.left, br: b.right, sl: document.getElementById("tpx-wk").scrollLeft }; }, dim);
    assert(w.sl > 100 && w.l >= w.bl && w.r <= w.br + 1, "dimanche non ramené dans la grille : " + JSON.stringify(w));
    sansErreur(page, t);
  });

  await S("WE13e", "(1440 px, sombre, « réduire les animations ») halo visible, voile sombre, sans pulsation, puis effacé", async () => {
    const u = await compte({ prefs: { theme: "dark" } });
    const { page } = garde(await ouvrir(browser, u));
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    const k = await jour(page, 4);
    await formNouveau(page, k, 9, "Halo sobre");
    await echantillonner(page, 2600);
    await page.click('#tpx-wk-ov [data-wkf="ok"]'); await sleep(2800);
    const l = await nf(page), h = avecHalo(l);
    assert(h.length > 10 && !l[l.length - 1].id, "halo : " + h.length + " images");
    assert(/74, 222, 128/.test(h[0].bg), "voile du thème sombre : " + h[0].bg);
    const debut = h[0].t, palier = h.filter((x) => x.t - debut < 1100);
    assert(palier.length > 5 && palier.every((x) => Math.abs(x.op - 0.9) < 0.02), "pulsation en mouvement réduit : " + palier.map((x) => x.op).join(","));
    sansErreur(page);
  });

  /* ═════ WE12 : thèmes ═════ */
  for (const th of ["dark", "pastel"]) {
    await S("WE12-" + th, `(1440 px, ${th}) grille, case et fenêtre lisibles, aucune erreur JS`, async () => {
      const u = await compte({ prefs: { theme: th } });
      const { page } = garde(await ouvrir(browser, u));
      const k = await jour(page, 1);
      await seedAgenda(u.uid, k, [E("c1", "Thème", "09:00", "10:00")]);
      assert(await attendre(async () => (await cases(page, k)).length === 1), "entrée absente");
      const v = await page.evaluate(() => { const ev = document.querySelector("#tpx-wk .tpx-wk-ev"), cs = getComputedStyle(ev); return { th: document.documentElement.getAttribute("data-theme"), col: cs.color, bg: cs.backgroundColor }; });
      assert(v.th === th && v.col !== v.bg, "thème : " + JSON.stringify(v));
      await page.evaluate(() => document.querySelector('#tpx-wk [data-wk="heures"]').click()); await sleep(500);
      assert(await page.evaluate(() => /Plage horaire/.test(document.getElementById("tpx-wk-dlg-t").textContent)), "fenêtre Plage horaire absente");
      sansErreur(page);
    });
  }
} finally {
  const code = report();
  await browser.close(); await server.close?.(); await proxy.close?.();
  process.exit(code);
}

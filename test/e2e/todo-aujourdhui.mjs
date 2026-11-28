/* To-Do List : onglets « Aujourd'hui » | « À planifier » (tâches et créneaux du jour du planning), vraie page + émulateurs.
   Actions par vrais clics, touches et doigt ; état lu dans la page et sur le serveur (Admin SDK de l'émulateur).
   TA1  ordinateur : « Aujourd'hui » par défaut à chaque ouverture, contenu exact du jour, titres sans compteur, plus de n/m,
        pastilles rouge (à planifier) et bleue (onglet + bouton To-Do), coche → serveur, autres champs intacts, clavier.
   TA2  ordinateur : sélection (clic, Ctrl + clic), clic droit Modifier / Supprimer (n), Suppr, Échap par étapes, pas de glisser.
   TA3  ordinateur : « Ajouter » (halo vert, serveur), « Organiser la journée » (date, point rouge, bleu au survol du bouton
        seul, Échap ne ferme que la fenêtre), « Voir le planning » (To-Do fermée, Semaine actuelle).
   TA4  ordinateur : haut fixe, seules les listes défilent (position gardée après une coche), pas d'animation rejouée dans
        « À planifier », préchauffage invisible du panneau, barre d'avancement (apparition, progression, disparition),
        pas de coche « tout est fait ».
   TA5  téléphone 390 × 844 (tactile) : rien ne déborde, date + pastilles sur une ligne et à la même hauteur, toucher =
        sélection puis Modifier, Échap ne ferme que la fenêtre, appui long = menu, Supprimer, coche au doigt, pastille bleue.
   TA6  iPad tactile 1024 × 1366 et 820 × 1180 : panneau entier, coche, appui long, « Ajouter », « À planifier ».
   TA7  ordinateur : pastille bleue aussi sur le raccourci To-Do de l'en-tête, coin opposé à la rouge.
   TA8  thème sombre + mouvement réduit : halo fixe, sélecteur sans transition, aucune erreur.
   TA9  vue Semaine : au survol de l'en-tête d'un jour, son bouton « Organiser la journée » devient bleu.
   TA10 Méthode des J avec révisions dues : pastille rouge des J au coin haut-gauche de « Révisions J » (et de son raccourci),
        jamais sur la pastille bleue du bouton To-Do voisin ; dans l'écran ; ordinateur, iPad, téléphone.
   Lancer : node test/e2e/todo-aujourdhui.mjs [TA1 TA5 …] */
import "./env-e2e.mjs";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, scenario, report, assert } from "./lib.mjs";
import { compte, ouvrir, allerSemaine, serveur, vivantes, attendre, sleep, adb, pc, ipad, tel } from "./semaine-lib.mjs";

const only = process.argv.slice(2);
const want = (id) => only.length === 0 || only.some((p) => id.startsWith(p));
const OPEN = [];
const S = (id, title, fn) => (want(id) ? scenario(`${id} ${title}`, async () => { try { return await fn(); } finally { while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} } } }) : null);
const server = await startServer(), proxy = await startProxy(), browser = await launch();
const garde = (x) => { OPEN.push(x.ctx); return x; };
const sansErreur = (...pages) => { for (const p of pages) assert(p.__errors.length === 0, "erreurs JS : " + p.__errors.join(" | ")); };
const dk = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const K = (o = 0) => { const n = new Date(); return dk(new Date(n.getFullYear(), n.getMonth(), n.getDate() + o)); };
const E = (id, t, s, e, extra) => Object.assign({ id, t, m: Date.now() }, s ? { s, e } : {}, extra || {});
const jourDoc = (uid, k, data) => adb.doc(`users/${uid}/calendarDays/${k}`).set(data, { merge: true });
const tache = (uid, id, text, completed = false) => adb.doc(`users/${uid}/tasks/${id}`).set({ text, completed, createdAt: new Date(), updatedAt: new Date() });

async function doigt(page, pts, { pause = 16, tenir = 0 } = {}) {
  const c = await page.createCDPSession();
  await c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: pts[0].x, y: pts[0].y }] });
  if (tenir) await sleep(tenir);
  for (let i = 1; i < pts.length; i++) { await c.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: pts[i].x, y: pts[i].y }] }); await sleep(pause); }
  await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await c.detach();
}
const ouvertTD = (page) => page.evaluate(() => { const o = document.getElementById("global-todo-overlay"); return !!o && o.classList.contains("active") && !o.classList.contains("closing"); });
async function ouvrirTD(page, { toucher = false } = {}) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await sleep(150);
  if (toucher) await page.tap("#global-todo-btn"); else await page.click("#global-todo-btn");
  await page.waitForFunction(() => { const o = document.getElementById("global-todo-overlay"), b = document.getElementById("tpx-td"); return o && o.classList.contains("active") && b && b.getClientRects().length > 0; }, { timeout: 8000 });
  await sleep(650);
}
async function fermerTD(page) {
  await page.click("#global-todo-close");
  await page.waitForFunction(() => { const o = document.getElementById("global-todo-overlay"); return !o.classList.contains("active"); }, { timeout: 8000 });
  await sleep(500);
}
const lignes = (page) => page.evaluate(() => {
  const out = []; let sec = null;
  for (const n of document.querySelectorAll("#tpx-td .tpx-td-defil > *")) {
    if (n.classList.contains("tpx-wk-sec")) { sec = n.textContent.trim(); continue; }
    if (n.getAttribute("data-wk") === "td") out.push({ sec, id: n.getAttribute("data-id"), t: (n.querySelector(".tpx-wk-tx") || n.querySelector(".tpx-wk-rt")).textContent.trim(), fait: n.classList.contains("is-done"), sel: n.classList.contains("is-sel") });
  }
  return out;
});
/* point sur le texte d'une ligne (jamais sur la case à cocher) ou sur sa case */
const pt = (page, id, quoi = "texte") => page.evaluate((id, quoi) => {
  const r = document.querySelector('#tpx-td [data-wk="td"][data-id="' + id + '"]'); if (!r) return null;
  const el = quoi === "coche" ? r.querySelector('[data-wk="coche"]') : (r.querySelector(".tpx-wk-rt") || r);
  const b = el.getBoundingClientRect(); return { x: b.left + Math.min(b.width / 2, 50), y: b.top + b.height / 2 };
}, id, quoi);
const ctxItems = (page) => page.evaluate(() => [].map.call(document.querySelectorAll(".tpx-wk-ctx .tpx-wk-ctx-i"), (b) => b.textContent.replace(/\s+/g, " ").trim()));
const formOuvert = (page) => page.evaluate(() => { const o = document.getElementById("tpx-wk-ov"); return !!o && o.classList.contains("active"); });
const badges = (page) => page.evaluate(() => {
  const v = (el) => (el && !el.hidden && getComputedStyle(el).display !== "none" ? el.textContent.trim() : "");
  return { rouge: v(document.getElementById("tpx-td-badge")), bleue: v(document.getElementById("tpx-td-badge-jour")), nav: v(document.querySelector("#global-todo-btn .tpx-td-nj")) };
});
const onglet = (page) => page.evaluate(() => { const t = document.querySelector('#tpx-td-tabs [aria-selected="true"]'); return t ? t.getAttribute("data-tdv") : null; });

/* ═════ TA1 ═════ */
await S("TA1", "(1440 px) « Aujourd'hui » par défaut, contenu exact du jour, titres sans compteur, pastilles, coche → serveur, autres champs intacts, clavier", async () => {
  const u = await compte(), k = K(0);
  await jourDoc(u.uid, k, { status: "revision", notes: "Note du jour", agenda: [E("a1", "Lire le chapitre"), E("a2", "Créneau 14h", "14:00", "15:00"), E("a3", "Créneau 9h", "09:00", "10:00"), E("a4", "Déjà fait", null, null, { d: 1 }), E("a5", "Supprimée", null, null, { x: 1 })] });
  await jourDoc(u.uid, K(1), { agenda: [E("b1", "Demain")] });
  await tache(u.uid, "t1", "Planifier A"); await tache(u.uid, "t2", "Planifier B"); await tache(u.uid, "t3", "Planifier C", true);
  const { page } = garde(await ouvrir(browser, u, { semaine: false }));
  await sleep(1800);
  await ouvrirTD(page);
  assert((await onglet(page)) === "jour", "onglet par défaut : " + (await onglet(page)));
  const l = await lignes(page);
  const vu = l.map((x) => x.sec + ":" + x.t).join(" | ");
  assert(vu === "À faire:Lire le chapitre | À faire:Déjà fait | Heure par heure:Créneau 9h | Heure par heure:Créneau 14h", "contenu : " + vu);
  const ui = await page.evaluate(() => ({
    secs: [].map.call(document.querySelectorAll("#tpx-td .tpx-wk-sec"), (s) => s.textContent.trim() + "|" + getComputedStyle(s, "::after").content),
    nm: getComputedStyle(document.querySelector("#global-todo-panel .gt-count")).display,
    tabs: [].map.call(document.querySelectorAll("#tpx-td-tabs .tpx-td-tab"), (t) => t.querySelector(".tpx-td-tl").firstChild.textContent + (t.querySelector("i,svg") ? "+icône" : "")),
    date: document.querySelector("#tpx-td .tpx-td-date").textContent, statut: (document.querySelector("#tpx-td .tpx-td-meta") || {}).textContent || "",
  }));
  assert(ui.secs.every((s) => /^(À faire|Heure par heure)\|(none|normal)$/.test(s)), "titres : " + JSON.stringify(ui.secs));
  assert(ui.nm === "none", "compteur n/m encore affiché");
  assert(JSON.stringify(ui.tabs) === JSON.stringify(["Aujourd’hui", "À planifier"]), "onglets : " + JSON.stringify(ui.tabs));
  assert(/révision/i.test(ui.statut), "statut du jour absent : " + ui.statut);
  let b = await badges(page);
  assert(b.rouge === "2" && b.bleue === "3" && b.nav === "3", "pastilles : " + JSON.stringify(b));
  const avantTaches = (await adb.collection(`users/${u.uid}/tasks`).get()).docs.map((d) => d.id + JSON.stringify(d.data().completed)).sort().join();
  /* coche par un vrai clic */
  const c = await pt(page, "a1", "coche"); await page.mouse.click(c.x, c.y);
  assert(await attendre(async () => { const d = await serveur(u.uid, k); return d.agenda.find((e) => e.id === "a1").d; }), "coche absente du serveur");
  const d = await serveur(u.uid, k);
  assert(d.status === "revision" && d.notes === "Note du jour", "autres champs du jour modifiés : " + JSON.stringify(d));
  assert(d.agenda.find((e) => e.id === "a5").x, "marqueur de suppression perdu");
  assert((await serveur(u.uid, K(1))).agenda.length === 1, "autre jour modifié");
  assert((await adb.collection(`users/${u.uid}/tasks`).get()).docs.map((x) => x.id + JSON.stringify(x.data().completed)).sort().join() === avantTaches, "tâches « À planifier » modifiées");
  assert(await attendre(async () => { b = await badges(page); return b.bleue === "2" && b.nav === "2"; }, 5000), "pastille bleue non mise à jour : " + JSON.stringify(b));
  /* « À planifier » par un vrai clic, puis réouverture → « Aujourd'hui » */
  await page.click('#tpx-td-tabs [data-tdv="liste"]'); await sleep(450);
  const vl = await page.evaluate(() => ({ td: document.getElementById("tpx-td").getClientRects().length, liste: document.querySelector("#global-todo-body .checklist-card").getClientRects().length, n: document.querySelectorAll("#checklist-items .checklist-item").length }));
  assert((await onglet(page)) === "liste" && vl.td === 0 && vl.liste > 0 && vl.n === 3, "onglet « À planifier » : " + JSON.stringify(vl));
  await fermerTD(page); await ouvrirTD(page);
  assert((await onglet(page)) === "jour", "réouverture : onglet " + (await onglet(page)));
  /* clavier : flèches / Début / Fin sur le sélecteur */
  await page.focus("#tpx-td-tab-jour"); await page.keyboard.press("ArrowRight"); await sleep(250);
  assert((await onglet(page)) === "liste" && (await page.evaluate(() => document.activeElement.id)) === "tpx-td-tab-liste", "flèche droite");
  await page.keyboard.press("Home"); await sleep(250);
  assert((await onglet(page)) === "jour", "Début");
  sansErreur(page);
});

/* ═════ TA2 ═════ */
await S("TA2", "(1440 px) sélection (clic, Ctrl + clic), clic droit Modifier / Supprimer (2), Échap par étapes, Suppr, pas de glisser", async () => {
  const u = await compte(), k = K(0);
  await jourDoc(u.uid, k, { status: "revision", agenda: [E("r1", "Ligne un"), E("r2", "Ligne deux"), E("r3", "Ligne trois"), E("r4", "Ligne quatre")] });
  const { page } = garde(await ouvrir(browser, u, { semaine: false }));
  await sleep(1500); await ouvrirTD(page);
  let p = await pt(page, "r1"); await page.mouse.click(p.x, p.y); await sleep(200);
  assert(!(await formOuvert(page)), "un premier clic a ouvert la fenêtre");
  p = await pt(page, "r2"); await page.keyboard.down("Control"); await page.mouse.click(p.x, p.y); await page.keyboard.up("Control"); await sleep(200);
  let sel = (await lignes(page)).filter((x) => x.sel).map((x) => x.id).join();
  assert(sel === "r1,r2", "sélection : " + sel);
  await page.mouse.click(p.x, p.y, { button: "right" }); await sleep(300);
  const items = await ctxItems(page);
  assert(items.length === 2 && /^Modifier/.test(items[0]) && /^Supprimer \(2\)/.test(items[1]), "menu : " + JSON.stringify(items));
  await page.keyboard.press("Escape"); await sleep(250);
  assert((await ctxItems(page)).length === 0 && (await ouvertTD(page)), "Échap 1 : menu fermé, To-Do ouverte");
  p = await pt(page, "r3"); await page.mouse.click(p.x, p.y); await sleep(200);
  assert((await lignes(page)).filter((x) => x.sel).length === 1, "sélection avant Échap");
  await page.keyboard.press("Escape"); await sleep(250);
  assert((await lignes(page)).every((x) => !x.sel) && (await ouvertTD(page)), "Échap 2 : sélection levée, To-Do ouverte");
  /* Suppr sur une sélection */
  p = await pt(page, "r1"); await page.mouse.click(p.x, p.y); await sleep(150);
  await page.keyboard.press("Delete");
  assert(await attendre(async () => (await serveur(u.uid, k)).agenda.find((e) => e.id === "r1").x), "Suppr : pas de marqueur sur le serveur");
  assert((await lignes(page)).every((x) => x.id !== "r1") && (await ouvertTD(page)), "Suppr : ligne encore là ou To-Do fermée");
  /* clic droit → Modifier → fenêtre ; Échap ne ferme qu'elle */
  p = await pt(page, "r3"); await page.mouse.click(p.x, p.y, { button: "right" }); await sleep(250);
  await page.click(".tpx-wk-ctx .tpx-wk-ctx-i[data-i='0']"); await sleep(500);
  assert(await formOuvert(page), "Modifier : fenêtre fermée");
  assert((await page.$eval("#tpx-wk-ft", (i) => i.value)) === "Ligne trois", "Modifier : mauvais titre");
  await page.keyboard.press("Escape"); await sleep(500);
  assert(!(await formOuvert(page)) && (await ouvertTD(page)), "Échap dans la fenêtre : To-Do fermée aussi");
  /* deuxième clic sur une ligne déjà sélectionnée = Modifier */
  p = await pt(page, "r4"); await page.mouse.click(p.x, p.y); await sleep(200); await page.mouse.click(p.x, p.y); await sleep(500);
  assert(await formOuvert(page), "second clic : fenêtre non ouverte");
  await page.keyboard.press("Escape"); await sleep(500);
  /* pas de glisser-déposer */
  const avant = JSON.stringify((await serveur(u.uid, k)).agenda.map((e) => [e.id, e.s || "", !!e.x]));
  p = await pt(page, "r3"); await page.mouse.move(p.x, p.y); await page.mouse.down(); for (let i = 1; i <= 12; i++) { await page.mouse.move(p.x + i * 3, p.y + i * 12); await sleep(16); } await page.mouse.up(); await sleep(800);
  const gh = await page.evaluate(() => document.querySelectorAll(".tpx-wk-ghost").length);
  assert(gh === 0 && JSON.stringify((await serveur(u.uid, k)).agenda.map((e) => [e.id, e.s || "", !!e.x])) === avant, "glisser a modifié quelque chose");
  await page.keyboard.press("Escape"); await sleep(200); await page.keyboard.press("Escape"); await sleep(600);
  assert(!(await ouvertTD(page)), "Échap sans sélection : To-Do toujours ouverte");
  sansErreur(page);
});

/* ═════ TA3 ═════ */
await S("TA3", "(1440 px) « Ajouter » (halo, serveur), « Organiser la journée » (date, point rouge, bleu au survol du bouton seul, Échap), « Voir le planning »", async () => {
  const u = await compte(), k = K(0);
  await jourDoc(u.uid, k, { status: "revision", notes: "Penser au QCM", agenda: [E("n1", "Existante")] });
  const { page } = garde(await ouvrir(browser, u, { semaine: false }));
  await sleep(1500); await ouvrirTD(page);
  await page.click('#tpx-td [data-td="ajout"]');
  await page.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 }); await sleep(300);
  await page.type("#tpx-wk-ft", "Ajoutée depuis la To-Do");
  await page.evaluate(() => { window.__halo = []; const t0 = performance.now(); (function f() { const n = document.querySelector("#tpx-td .tpx-wk-neuf"); window.__halo.push(n ? (n.querySelector(".tpx-wk-tx") || n).textContent.trim() : null); if (performance.now() - t0 < 2400) requestAnimationFrame(f); })(); });
  await page.click('#tpx-wk-ov [data-wkf="ok"]'); await sleep(2600);
  const h = await page.evaluate(() => window.__halo);
  assert(h.filter((x) => x === "Ajoutée depuis la To-Do").length > 10 && h[h.length - 1] === null, "halo : " + h.filter(Boolean).length + " images, fin " + h[h.length - 1]);
  assert((await lignes(page)).some((x) => x.t === "Ajoutée depuis la To-Do") && (await ouvertTD(page)), "ligne ajoutée absente ou To-Do fermée");
  assert(await attendre(async () => vivantes(await serveur(u.uid, k)).some((e) => e.t === "Ajoutée depuis la To-Do")), "ajout absent du serveur");
  /* « Organiser la journée » */
  const jb = await page.evaluate(() => { const b = document.querySelector('#tpx-td [data-td="journee"]'); return { date: b.getAttribute("data-date"), cls: b.className, point: getComputedStyle(b, "::after").backgroundColor }; });
  assert(jb.date === k && /day-detail-open-btn/.test(jb.cls) && /tpx-wk-notes-ok/.test(jb.cls) && jb.point === "rgb(239, 68, 68)", "bouton de la journée : " + JSON.stringify(jb));
  const fond = () => page.evaluate(() => { const b = document.querySelector('#tpx-td [data-td="journee"]'), s = getComputedStyle(b); return s.backgroundColor + "|" + s.borderColor; });
  const repos = await fond();
  const dl = await page.evaluate(() => { const r = document.querySelector("#tpx-td .tpx-td-date").getBoundingClientRect(); return { x: r.left + 10, y: r.top + r.height / 2 }; });
  await page.mouse.move(dl.x, dl.y); await sleep(400);
  const surCarte = await fond();
  const bb = await page.evaluate(() => { const r = document.querySelector('#tpx-td [data-td="journee"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(bb.x, bb.y); await sleep(400);
  const surBouton = await fond();
  assert(surCarte === repos, "le survol de la carte change le bouton : " + repos + " → " + surCarte);
  assert(surBouton !== repos && /37, 99, 235/.test(surBouton), "survol du bouton : " + repos + " → " + surBouton);
  await page.mouse.click(bb.x, bb.y); await sleep(900);
  const jo = () => page.evaluate(() => !!document.querySelector(".pdd-overlay.active:not(.closing), .planning-day-detail-overlay.active:not(.closing)"));
  assert(await jo(), "fenêtre de la journée non ouverte");
  await page.keyboard.press("Escape"); await sleep(900);
  assert(!(await jo()) && (await ouvertTD(page)), "Échap : fenêtre de la journée " + (await jo()) + ", To-Do " + (await ouvertTD(page)));
  /* « Voir le planning » */
  await page.click('#tpx-td [data-td="voir"]'); await sleep(1500);
  const vp = await page.evaluate(() => ({ td: document.getElementById("global-todo-overlay").classList.contains("active"), pl: document.getElementById("page-planning").classList.contains("active"), on: window.tpxWk.etat().on, lundi: window.tpxWk.etat().lundi }));
  const n = new Date(), lun = dk(new Date(n.getFullYear(), n.getMonth(), n.getDate() - ((n.getDay() + 6) % 7)));
  assert(!vp.td && vp.pl && vp.on && vp.lundi === lun, "Voir le planning : " + JSON.stringify(vp) + " attendu lundi " + lun);
  sansErreur(page);
});

/* ═════ TA4 ═════ */
await S("TA4", "(1440 px) haut fixe, listes seules défilantes, position gardée, pas d'animation rejouée, préchauffage, barre d'avancement, pas de coche « tout est fait »", async () => {
  const u = await compte(), k = K(0);
  const ag = []; for (let i = 0; i < 24; i++) ag.push(E("f" + i, "Tâche " + i)); for (let h = 8; h < 18; h++) ag.push(E("h" + h, "Créneau " + h, String(h).padStart(2, "0") + ":00", String(h).padStart(2, "0") + ":45"));
  await jourDoc(u.uid, k, { agenda: ag });
  for (let i = 1; i <= 4; i++) await tache(u.uid, "t" + i, "Planifier " + i);
  const avant = () => { window.__chauffe = 0; document.addEventListener("DOMContentLoaded", () => { const go = () => { const o = document.getElementById("global-todo-overlay"); if (!o) return setTimeout(go, 100); new MutationObserver(() => { if (o.classList.contains("tpx-td-chauffe")) window.__chauffe++; }).observe(o, { attributes: true, attributeFilter: ["class"] }); }; go(); }); };
  const { page } = garde(await ouvrir(browser, u, { semaine: false, avant }));
  assert(await attendre(() => page.evaluate(() => window.__chauffe > 0), 12000), "préchauffage jamais fait");
  await sleep(400);
  assert(!(await ouvertTD(page)) && (await page.evaluate(() => !document.getElementById("global-todo-overlay").classList.contains("tpx-td-chauffe"))), "préchauffage visible ou panneau resté ouvert");
  await ouvrirTD(page);
  const geo = () => page.evaluate(() => { const d = document.querySelector("#tpx-td .tpx-td-defil"); return { haut: document.querySelector("#tpx-td .tpx-td-haut").getBoundingClientRect().top, defil: d.scrollTop, sh: d.scrollHeight, ch: d.clientHeight, body: document.getElementById("global-todo-body").scrollTop }; });
  const g0 = await geo();
  assert(g0.sh > g0.ch + 200, "la liste ne défile pas : " + JSON.stringify(g0));
  const lp = await pt(page, "f5"); await page.mouse.move(lp.x, lp.y); await page.mouse.wheel({ deltaY: 500 }); await sleep(700);
  const g1 = await geo();
  assert(g1.defil > 300 && Math.abs(g1.haut - g0.haut) < 1 && g1.body === 0, "défilement : " + JSON.stringify([g0, g1]));
  /* coche en bas de liste : la position est gardée */
  const cp = await page.evaluate(() => { const r = [].find.call(document.querySelectorAll('#tpx-td [data-wk="td"]'), (n) => { const b = n.getBoundingClientRect(); return b.top > 200 && b.bottom < innerHeight - 20; }); const c = r.querySelector('[data-wk="coche"]').getBoundingClientRect(); return { id: r.getAttribute("data-id"), x: c.left + c.width / 2, y: c.top + c.height / 2 }; });
  await page.mouse.click(cp.x, cp.y); await sleep(700);
  const g2 = await geo();
  assert(Math.abs(g2.defil - g1.defil) < 2, "position perdue après la coche : " + g1.defil + " → " + g2.defil);
  /* « À planifier » : aucune animation d'entrée rejouée */
  for (let i = 0; i < 2; i++) {
    await page.click('#tpx-td-tabs [data-tdv="liste"]'); await sleep(60);
    const anim = await page.evaluate(() => [].reduce.call(document.querySelectorAll("#checklist-items .checklist-item"), (n, el) => n + el.getAnimations().length, 0));
    assert(anim === 0, "animation rejouée dans « À planifier » (" + anim + ")");
    await page.click('#tpx-td-tabs [data-tdv="jour"]'); await sleep(400);
  }
  sansErreur(page);
});

await S("TA4b", "(1440 px) barre d'avancement : apparition, progression animée, pas de coche « tout est fait », disparition", async () => {
  const u = await compte(), k = K(0);
  const { page } = garde(await ouvrir(browser, u, { semaine: false }));
  await sleep(1500); await ouvrirTD(page);
  const vide = await page.evaluate(() => ({ prog: !!document.querySelector("#tpx-td .tpx-td-prog"), vide: (document.querySelector("#tpx-td .tpx-td-vide") || {}).textContent || "" }));
  assert(!vide.prog && /Rien de prévu aujourd’hui/.test(vide.vide), "jour vide : " + JSON.stringify(vide));
  /* deux tâches ajoutées par « Ajouter » : la barre apparaît (classe d'apparition puis retirée) */
  for (const t of ["Premier", "Second"]) {
    await page.click('#tpx-td [data-td="ajout"]'); await page.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 }); await sleep(250);
    await page.type("#tpx-wk-ft", t);
    if (t === "Premier") await page.evaluate(() => { window.__in = false; const box = document.getElementById("tpx-td"); new MutationObserver(() => { if (box.querySelector(".tpx-td-prog.is-in")) window.__in = true; }).observe(box, { childList: true, subtree: true, attributes: true }); });
    await page.click('#tpx-wk-ov [data-wkf="ok"]'); await sleep(900);
  }
  const ap = await page.evaluate(() => ({ vu: window.__in, reste: !!document.querySelector("#tpx-td .tpx-td-prog.is-in"), w: document.querySelector("#tpx-td .tpx-td-prog > span").style.width }));
  assert(ap.vu && !ap.reste && ap.w === "0%", "apparition de la barre : " + JSON.stringify(ap));
  const ids = (await lignes(page)).map((x) => x.id);
  /* une coche : la largeur passe progressivement de 0 à 50 % */
  let c = await pt(page, ids[0], "coche");
  await page.evaluate(() => { window.__w = []; const t0 = performance.now(); (function f() { const s = document.querySelector("#tpx-td .tpx-td-prog > span"); if (s) window.__w.push(Math.round(100 * s.getBoundingClientRect().width / s.parentNode.getBoundingClientRect().width)); if (performance.now() - t0 < 900) requestAnimationFrame(f); })(); });
  await page.mouse.click(c.x, c.y); await sleep(1100);
  const w = await page.evaluate(() => window.__w);
  assert(w[w.length - 1] === 50 && w.some((x) => x > 3 && x < 47), "progression : " + JSON.stringify(w.filter((x, i) => i % 4 === 0)));
  c = await pt(page, ids[1], "coche"); await page.mouse.click(c.x, c.y); await sleep(900);
  const tout = await page.evaluate(() => { const d = document.querySelector("#tpx-td .tpx-td-day"); return { n: !!d.querySelector(".tpx-td-n"), coches: d.querySelectorAll(".fa-check, .fa-check-circle, .fa-circle-check, .fa-check-double").length, w: d.querySelector(".tpx-td-prog > span").style.width }; });
  assert(!tout.n && tout.coches === 0 && tout.w === "100%", "tout fait : " + JSON.stringify(tout));
  /* suppression des deux : la barre se replie puis disparaît */
  let p = await pt(page, ids[0]); await page.mouse.click(p.x, p.y); p = await pt(page, ids[1]); await page.keyboard.down("Control"); await page.mouse.click(p.x, p.y); await page.keyboard.up("Control");
  await page.evaluate(() => { window.__out = false; const box = document.getElementById("tpx-td"); new MutationObserver(() => { if (box.querySelector(".tpx-td-prog.is-out")) window.__out = true; }).observe(box, { childList: true, subtree: true, attributes: true }); });
  await page.keyboard.press("Delete"); await sleep(2000);
  const sortie = await page.evaluate(() => window.__out);
  const fin = await page.evaluate(() => !!document.querySelector("#tpx-td .tpx-td-prog"));
  assert(sortie && !fin, "disparition de la barre : sortie " + sortie + ", encore là " + fin);
  sansErreur(page);
});

/* ═════ TA5 ═════ */
await S("TA5", "(téléphone 390 × 844, tactile) rien ne déborde, date + pastilles sur une ligne, toucher = sélection puis Modifier, Échap, appui long = menu, Supprimer, coche, pastille bleue", async () => {
  const u = await compte(), k = K(0);
  await adb.doc(`users/${u.uid}/settings/preferences`).set({ ednOnboardingVersion: 3 }, { merge: true });
  await jourDoc(u.uid, k, { status: "revision", specialties: ["s1"], agenda: [E("p1", "Relire la fiche du cours 2"), E("p2", "Exercices"), E("p3", "Bloc 10h", "10:00", "11:00")] });
  await tache(u.uid, "t1", "À planifier téléphone");
  const { page } = garde(await ouvrir(browser, u, { vp: tel(), semaine: false }));
  await sleep(1500);
  assert((await page.evaluate(() => { const b = document.querySelector("#global-todo-btn .tpx-td-nj"); return b && !b.hidden ? b.textContent : ""; })) === "3", "pastille bleue du bouton To-Do");
  await ouvrirTD(page, { toucher: true });
  const geo = await page.evaluate(() => {
    const p = document.getElementById("global-todo-panel"), W = innerWidth, hors = [];
    for (const el of p.querySelectorAll("*")) { const r = el.getBoundingClientRect(); if (r.width && el.getClientRects().length && (r.right > W + 0.5 || r.left < -0.5) && !el.closest("#global-todo-body > .checklist-card")) hors.push(el.className || el.tagName); }
    const dl = document.querySelector("#tpx-td .tpx-td-dl").getBoundingClientRect(), bs = [].map.call(document.querySelectorAll("#tpx-td .tpx-td-meta > *"), (b) => { const r = b.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), fs: getComputedStyle(b).fontSize }; });
    return { hors: hors.slice(0, 5), sw: Math.max(p.scrollWidth, document.getElementById("global-todo-body").scrollWidth, document.getElementById("tpx-td").scrollWidth), W, dl: { top: dl.top, bottom: dl.bottom }, bs, titre: getComputedStyle(document.querySelector(".global-todo-head .gt-title")).display };
  });
  assert(geo.hors.length === 0 && geo.sw <= geo.W, "débordement : " + JSON.stringify(geo.hors) + " largeur " + geo.sw);
  assert(geo.bs.length >= 2 && geo.bs.every((b) => b.top === geo.bs[0].top && b.h === geo.bs[0].h) && geo.bs[0].top >= geo.dl.top - 2 && geo.bs[0].top + geo.bs[0].h <= geo.dl.bottom + 2, "pastilles hors de la ligne de la date : " + JSON.stringify(geo));
  assert(parseFloat(geo.bs[0].fs) < 11, "pastilles non réduites sur téléphone : " + geo.bs[0].fs);
  /* toucher = sélection, second toucher = Modifier */
  let p = await pt(page, "p2"); await page.touchscreen.tap(p.x, p.y); await sleep(350);
  assert((await lignes(page)).find((x) => x.id === "p2").sel && !(await formOuvert(page)), "premier toucher : pas de sélection");
  await page.touchscreen.tap(p.x, p.y); await sleep(700);
  assert(await formOuvert(page), "second toucher : fenêtre fermée");
  await page.keyboard.press("Escape"); await sleep(700);
  assert(!(await formOuvert(page)) && (await ouvertTD(page)), "Échap sur téléphone : To-Do fermée aussi");
  /* appui long = menu, Supprimer au doigt */
  p = await pt(page, "p1"); await doigt(page, [p], { tenir: 700 }); await sleep(300);
  const items = await ctxItems(page);
  assert(items.length === 2 && /^Modifier/.test(items[0]) && /^Supprimer(Suppr)?$/.test(items[1]), "appui long : " + JSON.stringify(items));
  const sp = await page.evaluate(() => { const b = document.querySelector(".tpx-wk-ctx .tpx-wk-ctx-i[data-i='1']").getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, dans: b.right <= innerWidth && b.bottom <= innerHeight }; });
  assert(sp.dans, "menu hors de l'écran");
  await page.touchscreen.tap(sp.x, sp.y);
  assert(await attendre(async () => (await serveur(u.uid, k)).agenda.find((e) => e.id === "p1").x), "Supprimer au doigt : serveur");
  /* coche au doigt */
  p = await pt(page, "p3", "coche"); await page.touchscreen.tap(p.x, p.y);
  assert(await attendre(async () => (await serveur(u.uid, k)).agenda.find((e) => e.id === "p3").d), "coche au doigt : serveur");
  assert(await attendre(async () => (await badges(page)).bleue === "1"), "pastille bleue après coche : " + JSON.stringify(await badges(page)));
  sansErreur(page);
});

/* ═════ TA6 ═════ */
for (const [w, h] of [[1024, 1366], [820, 1180]]) {
  await S("TA6-" + w, `(iPad tactile ${w} × ${h}) panneau entier, coche, appui long, « Ajouter », « À planifier »`, async () => {
    const u = await compte(), k = K(0);
    await jourDoc(u.uid, k, { agenda: [E("i1", "Tâche iPad"), E("i2", "Créneau iPad", "15:00", "16:00")] });
    await tache(u.uid, "t1", "Planifier iPad");
    const { page } = garde(await ouvrir(browser, u, { vp: ipad(w, h), semaine: false }));
    await sleep(1500); await ouvrirTD(page, { toucher: true });
    const r = await page.evaluate(() => { const b = document.getElementById("global-todo-panel").getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, W: innerWidth, H: innerHeight, sw: document.documentElement.scrollWidth }; });
    assert(r.l >= 0 && r.r <= r.W + 0.5 && r.t >= -0.5 && r.b <= r.H + 0.5 && r.sw <= r.W, "panneau : " + JSON.stringify(r));
    let p = await pt(page, "i1", "coche"); await page.touchscreen.tap(p.x, p.y);
    assert(await attendre(async () => (await serveur(u.uid, k)).agenda.find((e) => e.id === "i1").d), "coche au doigt");
    p = await pt(page, "i2"); await doigt(page, [p], { tenir: 700 }); await sleep(300);
    assert((await ctxItems(page)).length === 2, "appui long : menu absent");
    await page.keyboard.press("Escape"); await sleep(300);
    const a = await page.evaluate(() => { const b = document.querySelector('#tpx-td [data-td="ajout"]').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    await page.touchscreen.tap(a.x, a.y); await sleep(800);
    assert(await formOuvert(page), "« Ajouter » au doigt : fenêtre fermée");
    await page.keyboard.press("Escape"); await sleep(700);
    assert(await ouvertTD(page), "To-Do fermée avec la fenêtre");
    await page.tap('#tpx-td-tabs [data-tdv="liste"]'); await sleep(500);
    assert((await page.evaluate(() => document.querySelectorAll("#checklist-items .checklist-item").length)) === 1 && (await onglet(page)) === "liste", "« À planifier » au doigt");
    sansErreur(page);
  });
}

/* ═════ TA7 ═════ */
await S("TA7", "(1440 px) pastille bleue sur le raccourci To-Do de l'en-tête, au coin opposé de la rouge", async () => {
  const u = await compte(), k = K(0);
  await jourDoc(u.uid, k, { agenda: [E("x1", "Un"), E("x2", "Deux")] });
  await tache(u.uid, "t1", "Planifier");
  const { page } = garde(await ouvrir(browser, u, { semaine: false }));
  await sleep(1200);
  await page.evaluate(() => window.scrollTo({ top: 900, behavior: "instant" }));
  assert(await attendre(() => page.evaluate(() => { const b = document.querySelector("#p1HdrNav .p1-hdr-b.todo .tpx-td-nj"); return b && !b.hidden && b.textContent === "2" && b.getClientRects().length > 0; }), 8000), "pastille bleue absente du raccourci de l'en-tête");
  const pos = await page.evaluate(() => [document.querySelector("#global-todo-btn"), document.querySelector("#p1HdrNav .p1-hdr-b.todo")].map((btn) => {
    const rouge = btn.id === "global-todo-btn" ? document.getElementById("global-todo-count") : btn.querySelector(".p1-hdr-cnt"), bleue = btn.querySelector(".tpx-td-nj"), b = btn.getBoundingClientRect();
    const rb = rouge.getBoundingClientRect(), bb = bleue.getBoundingClientRect();
    return { visibles: rb.width > 0 && bb.width > 0, rougeDroite: rb.left + rb.width / 2 > b.left + b.width / 2, bleueGauche: bb.left + bb.width / 2 < b.left + b.width / 2, bg: getComputedStyle(bleue).backgroundColor };
  }));
  assert(pos.every((x) => !x.visibles || (x.rougeDroite && x.bleueGauche && x.bg === "rgb(59, 130, 246)")), "positions : " + JSON.stringify(pos));
  sansErreur(page);
});

/* ═════ TA8 ═════ */
await S("TA8", "(1440 px, sombre + mouvement réduit) halo fixe, sélecteur sans transition, aucune erreur", async () => {
  const u = await compte({ prefs: { theme: "dark" } });
  const { page } = garde(await ouvrir(browser, u, { semaine: false }));
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await sleep(1200); await ouvrirTD(page);
  const tr = await page.evaluate(() => getComputedStyle(document.querySelector("#tpx-td-tabs .tpx-td-pill")).transitionDuration);
  assert(/^0s/.test(tr), "transition du sélecteur : " + tr);
  await page.click('#tpx-td [data-td="ajout"]'); await page.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 }); await sleep(250);
  await page.type("#tpx-wk-ft", "Sombre");
  await page.evaluate(() => { window.__op = []; const t0 = performance.now(); (function f() { const n = document.querySelector("#tpx-td .tpx-wk-neuf"); window.__op.push(n ? +getComputedStyle(n, "::after").opacity : null); if (performance.now() - t0 < 1000) requestAnimationFrame(f); })(); });
  await page.click('#tpx-wk-ov [data-wkf="ok"]'); await sleep(1200);
  const op = (await page.evaluate(() => window.__op)).filter((v) => v != null);
  assert(op.length >= 5 && op.every((v) => Math.abs(v - 0.9) < 0.02), "halo en mouvement réduit : " + op.length + " images, min " + Math.min(...op) + " max " + Math.max(...op));
  sansErreur(page);
});

/* ═════ TA9 ═════ */
await S("TA9", "(1440 px) vue Semaine : au survol de l'en-tête d'un jour, son bouton « Organiser la journée » devient bleu (les autres non)", async () => {
  const u = await compte();
  const { page } = garde(await ouvrir(browser, u));
  const c = () => page.evaluate(() => [].map.call(document.querySelectorAll("#tpx-wk .tpx-wk-dh .day-detail-open-btn"), (b) => getComputedStyle(b).backgroundColor));
  const repos = await c();
  const hd = await page.evaluate(() => { const h = document.querySelectorAll("#tpx-wk .tpx-wk-dh")[2]; h.scrollIntoView({ block: "center", behavior: "instant" }); const r = h.getBoundingClientRect(); return { x: r.left + 12, y: r.top + r.height / 2 }; });
  await page.mouse.move(hd.x, hd.y); await sleep(450);
  const sur = await c();
  assert(repos.length === 7 && sur[2] === "rgb(37, 99, 235)" && sur[2] !== repos[2] && sur.every((v, i) => i === 2 || v === repos[i]), "survol : " + JSON.stringify({ repos, sur }));
  sansErreur(page);
});

/* ═════ TA10 ═════ */
for (const [nom, vp] of [["pc", pc(1440)], ["ipad", ipad(1024, 1366)], ["tel", tel()]]) {
  await S("TA10-" + nom, `(${vp.width} px) pastille des J à gauche de « Révisions J », sans chevauchement avec la pastille bleue de la To-Do`, async () => {
    const u = await compte();
    await adb.doc(`users/${u.uid}/courses/c1`).set({ jCheckpoints: { steps: [{ offset: 1, dueDate: K(0), status: "pending" }, { offset: 3, dueDate: K(-1), status: "pending" }] } }, { merge: true });
    await jourDoc(u.uid, K(0), { agenda: [E("j1", "Tâche du jour")] });
    const avant = `try { localStorage.setItem("jMethodEnabled__" + ${JSON.stringify(u.uid)}, "1"); } catch (e) {}`;
    const { page } = garde(await ouvrir(browser, u, { vp, semaine: false, avant }));
    await sleep(1200);
    const rect = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e || !e.getClientRects().length || e.hidden || getComputedStyle(e).display === "none") return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, txt: e.textContent.trim() }; }, sel);
    const croise = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    assert(await attendre(async () => { const j = await rect("#global-jrev-count"), t = await rect("#global-todo-btn .tpx-td-nj"); return j && j.txt === "2" && t && t.txt === "1"; }, 10000), "pastilles absentes : " + JSON.stringify([await rect("#global-jrev-count"), await rect("#global-todo-btn .tpx-td-nj")]));
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" })); await sleep(300);
    const j = await rect("#global-jrev-count"), t = await rect("#global-todo-btn .tpx-td-nj"), bj = await rect("#global-jrev-btn");
    assert(!croise(j, t), "pastilles superposées : " + JSON.stringify({ j, t }));
    assert((j.l + j.r) / 2 < (bj.l + bj.r) / 2 && j.l >= 0 && j.r <= vp.width, "pastille des J pas à gauche ou hors de l'écran : " + JSON.stringify({ j, bj }));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "défilement horizontal de la page");
    if (nom === "pc") {
      await page.evaluate(() => window.scrollTo({ top: 900, behavior: "instant" }));
      assert(await attendre(async () => !!(await rect("#p1HdrNav .p1-hdr-b.jrev .p1-hdr-cnt")) && !!(await rect("#p1HdrNav .p1-hdr-b.todo .tpx-td-nj")), 8000), "raccourcis de l'en-tête sans pastilles");
      const hj = await rect("#p1HdrNav .p1-hdr-b.jrev .p1-hdr-cnt"), ht = await rect("#p1HdrNav .p1-hdr-b.todo .tpx-td-nj"), hb = await rect("#p1HdrNav .p1-hdr-b.jrev");
      assert(!croise(hj, ht) && (hj.l + hj.r) / 2 < (hb.l + hb.r) / 2, "en-tête : " + JSON.stringify({ hj, ht, hb }));
    }
    sansErreur(page);
  });
}

const code = report();
await browser.close(); await server.close?.(); await proxy.close?.();
process.exit(code);

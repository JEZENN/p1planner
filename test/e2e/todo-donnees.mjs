/* To-Do List et planning : données entre appareils, nettoyage des marqueurs de suppression, vue Semaine, menu de validation.
   Vraie page + émulateurs ; actions par vrais clics / touches / doigt ; serveur lu par l'Admin SDK de l'émulateur.
   MD1  deux appareils, même compte : A supprime une tâche « À planifier », puis B (qui l'avait encore) en supprime une autre
        → la première reste supprimée partout.
   MD2  deux appareils : suppressions simultanées → les deux restent supprimées.
   MD3  deux appareils : suppression sur A pendant un ajout sur B → la suppression et l'ajout sont gardés.
   MD4  deux appareils : « Tout déplacer » vers aujourd'hui sur A pendant un ajout sur B → tâches envoyées retirées partout,
        présentes dans « Aujourd'hui », ajout de B gardé.
   PG1  marqueurs de suppression de plus de 20 jours retirés du serveur (après le démarrage), récents gardés, entrées et
        autres champs du jour intacts.
   PG2  compte en lecture seule : rien n'est retiré, aucune écriture.
   PG3  hors ligne au moment du nettoyage : rien n'est retiré (pas d'écriture différée).
   PG4  écriture d'un jour qui contient un vieux marqueur (ajout par la vue Semaine) : le marqueur est retiré par la fusion,
        le reste est gardé ; fusion (_p1MergeAgenda) : vieux marqueur retiré, récent gardé.
   VS1  Mois → Semaine revient sur la semaine affichée avant ; « Aujourd'hui » ramène à la semaine actuelle.
   VS2  iPad 1024 × 1366 et 820 × 1180 : marges intérieures 6 / 8 px de la grille, colonne fixe couvrant la marge gauche
        (la grille défilée n'y apparaît pas).
   VM1  téléphone 390 × 844, barème sur 10 : menu « Valider un tour + la tâche » depuis « Aujourd'hui », 2 lignes de 5,
        aucun niveau rogné, menu dans l'écran.
   Lancer : node test/e2e/todo-donnees.mjs [MD PG …] */
import "./env-e2e.mjs";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, scenario, report, assert } from "./lib.mjs";
import { compte, ouvrir, allerSemaine, jour, point, cases, serveur, vivantes, attendre, sleep, adb, pc, ipad, tel } from "./semaine-lib.mjs";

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
const tache = (uid, id, text) => adb.doc(`users/${uid}/tasks/${id}`).set({ text, completed: false, archivedAt: null, createdAt: new Date(), updatedAt: new Date() });
const J = 86400000;

/* ── To-Do « À planifier » ── */
async function liste(page) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  if (!(await page.evaluate(() => document.getElementById("global-todo-overlay").classList.contains("active")))) await page.click("#global-todo-btn");
  await page.waitForSelector('#tpx-td-tabs [data-tdv="liste"]', { visible: true, timeout: 8000 }); await sleep(350);
  await page.click('#tpx-td-tabs [data-tdv="liste"]'); await sleep(450);
}
const affichees = (page) => page.evaluate(() => [].map.call(document.querySelectorAll("#checklist-items .checklist-item"), (n) => n.getAttribute("data-todo-id")).sort().join(","));
/* la liste est redessinée dès qu'une suppression d'un autre appareil arrive : le bouton visé peut disparaître entre sa recherche et le clic, on le cherche de nouveau */
async function supprimer(page, id) {
  const sel = `#checklist-items .checklist-item[data-todo-id="${id}"] .checklist-delete`;
  for (let i = 0; ; i++) {
    try { await page.click(sel); return; }
    catch (e) { if (i >= 4 || !/detached|No element|not clickable|not visible/i.test(String(e && e.message))) throw e; await sleep(250); }
  }
}
async function ajouterTache(page, texte) { await page.click("#checklist-new-item"); await page.type("#checklist-new-item", texte); await page.keyboard.press("Enter"); }
async function serveurTaches(uid) { const q = await adb.collection(`users/${uid}/tasks`).get(); const vivant = [], archive = []; q.docs.forEach((d) => (d.data().archivedAt ? archive : vivant).push(d.data().text)); return { vivant: vivant.sort().join(","), archive: archive.sort().join(",") }; }
async function deux(u) {
  const a = garde(await ouvrir(browser, u, { semaine: false })), b = garde(await ouvrir(browser, u, { semaine: false }));
  await sleep(1200); await liste(a.page); await liste(b.page);
  return [a.page, b.page];
}

/* ═════ MD1 ═════ */
await S("MD1", "(deux appareils) A supprime, puis B (qui l'avait encore) supprime une autre tâche → la première reste supprimée", async () => {
  const u = await compte();
  for (const [id, t] of [["t1", "Un"], ["t2", "Deux"], ["t3", "Trois"]]) await tache(u.uid, id, t);
  const [A, B] = await deux(u);
  assert((await affichees(A)) === "t1,t2,t3" && (await affichees(B)) === "t1,t2,t3", "départ");
  await supprimer(A, "t1");
  assert(await attendre(async () => (await serveurTaches(u.uid)).archive === "Un"), "suppression de A absente du serveur");
  await supprimer(B, "t2"); await sleep(3000);
  const s = await serveurTaches(u.uid);
  assert(s.vivant === "Trois" && s.archive === "Deux,Un", "serveur : " + JSON.stringify(s));
  assert(await attendre(async () => (await affichees(A)) === "t3" && (await affichees(B)) === "t3", 8000), "affichage : A " + (await affichees(A)) + " / B " + (await affichees(B)));
  sansErreur(A, B);
});

/* ═════ MD2 ═════ */
await S("MD2", "(deux appareils) suppressions simultanées → les deux restent supprimées", async () => {
  const u = await compte();
  for (const [id, t] of [["t1", "Un"], ["t2", "Deux"], ["t3", "Trois"]]) await tache(u.uid, id, t);
  const [A, B] = await deux(u);
  await Promise.all([supprimer(A, "t1"), supprimer(B, "t2")]); await sleep(3000);
  const s = await serveurTaches(u.uid);
  assert(s.vivant === "Trois" && s.archive === "Deux,Un", "serveur : " + JSON.stringify(s));
  assert(await attendre(async () => (await affichees(A)) === "t3" && (await affichees(B)) === "t3", 8000), "affichage : A " + (await affichees(A)) + " / B " + (await affichees(B)));
  sansErreur(A, B);
});

/* ═════ MD3 ═════ */
await S("MD3", "(deux appareils) suppression sur A pendant un ajout sur B → suppression et ajout gardés", async () => {
  const u = await compte();
  for (const [id, t] of [["t1", "Un"], ["t2", "Deux"]]) await tache(u.uid, id, t);
  const [A, B] = await deux(u);
  await Promise.all([supprimer(A, "t1"), ajouterTache(B, "Ajout B")]); await sleep(3000);
  const s = await serveurTaches(u.uid);
  assert(s.vivant === "Ajout B,Deux" && s.archive === "Un", "serveur : " + JSON.stringify(s));
  const txt = (p) => p.evaluate(() => [].map.call(document.querySelectorAll("#checklist-items .checklist-item-text"), (n) => n.textContent.trim()).sort().join(","));
  assert(await attendre(async () => (await txt(A)) === "Ajout B,Deux" && (await txt(B)) === "Ajout B,Deux", 8000), "affichage : A " + (await txt(A)) + " / B " + (await txt(B)));
  sansErreur(A, B);
});

/* ═════ MD4 ═════ */
await S("MD4", "(deux appareils) « Tout déplacer » vers aujourd'hui sur A pendant un ajout sur B → envoyées retirées partout et dans « Aujourd'hui », ajout gardé", async () => {
  const u = await compte();
  for (const [id, t] of [["t1", "Envoi un"], ["t2", "Envoi deux"]]) await tache(u.uid, id, t);
  const [A, B] = await deux(u);
  const k = K(0);
  await A.click("#tpx-wk-envoi"); await sleep(500);
  await A.click(`#tpx-wk-ov [data-wkf="env-jour"][data-k="${k}"]`); await sleep(200);
  await Promise.all([A.click('#tpx-wk-ov [data-wkf="envoi-ok"]'), ajouterTache(B, "Ajout pendant envoi")]); await sleep(3500);
  const s = await serveurTaches(u.uid);
  assert(s.vivant === "Ajout pendant envoi" && s.archive === "Envoi deux,Envoi un", "serveur (tâches) : " + JSON.stringify(s));
  const ag = vivantes(await serveur(u.uid, k)).map((e) => e.t).sort().join(",");
  assert(ag === "Envoi deux,Envoi un", "aujourd'hui (serveur) : " + ag);
  const txt = (p) => p.evaluate(() => [].map.call(document.querySelectorAll("#checklist-items .checklist-item-text"), (n) => n.textContent.trim()).join(","));
  assert(await attendre(async () => (await txt(A)) === "Ajout pendant envoi" && (await txt(B)) === "Ajout pendant envoi", 8000), "listes : A " + (await txt(A)) + " / B " + (await txt(B)));
  await B.click('#tpx-td-tabs [data-tdv="jour"]'); await sleep(500);
  const td = await B.evaluate(() => [].map.call(document.querySelectorAll('#tpx-td [data-wk="td"] .tpx-wk-rt'), (n) => n.textContent.trim()).sort().join(","));
  assert(td === "Envoi deux,Envoi un", "« Aujourd'hui » sur B : " + td);
  sansErreur(A, B);
});

/* ═════ PG : marqueurs de suppression de plus de 20 jours ═════ */
const graine = (k) => ({ status: "revision", notes: "Note gardée", specialties: ["s1"], agenda: [
  { id: "v1", t: "Vivante", m: Date.now() - 30 * J },
  { id: "x1", t: "Vieux marqueur", x: 1, m: Date.now() - 25 * J },
  { id: "x2", t: "Marqueur récent", x: 1, m: Date.now() - 2 * J },
] });
const ids = (d) => ((d && d.agenda) || []).map((e) => e.id).sort().join(",");

await S("PG1", "marqueurs de plus de 20 jours retirés après le démarrage, récents gardés, entrées et autres champs intacts", async () => {
  const u = await compte(), k = K(-3);
  await jourDoc(u.uid, k, graine(k));
  const { page } = garde(await ouvrir(browser, u, { semaine: false }));
  assert(await attendre(async () => ids(await serveur(u.uid, k)) === "v1,x2", 25000), "serveur : " + ids(await serveur(u.uid, k)));
  const d = await serveur(u.uid, k);
  assert(d.status === "revision" && d.notes === "Note gardée" && JSON.stringify(d.specialties) === '["s1"]' && d.agenda.find((e) => e.id === "v1").t === "Vivante", "autres champs : " + JSON.stringify(d));
  sansErreur(page);
});

await S("PG2", "compte en lecture seule : aucun marqueur retiré", async () => {
  const u = await compte(), k = K(-3);
  const ts = (j) => new Date(Date.now() + j * J);
  await adb.doc(`entitlements/${u.uid}`).set({ status: "expired", trialStartedAt: ts(-40), trialEndsAt: ts(-25), writeAccessUntil: ts(-25), premiumUntil: null, planType: null });
  await jourDoc(u.uid, k, graine(k));
  const avant = JSON.stringify(await serveur(u.uid, k));
  const { page } = garde(await ouvrir(browser, u, { semaine: false }));
  assert(await page.evaluate(() => window.tpxPremiumLocked === true), "compte non verrouillé");
  await sleep(16000);
  assert(JSON.stringify(await serveur(u.uid, k)) === avant, "document modifié : " + ids(await serveur(u.uid, k)));
  sansErreur(page);
});

await S("PG3", "hors ligne au moment du nettoyage : rien n'est retiré, même après le retour du réseau", async () => {
  const u = await compte(), k = K(-3);
  await jourDoc(u.uid, k, graine(k));
  const { page } = garde(await ouvrir(browser, u, { semaine: false }));
  await page.setOfflineMode(true);
  await sleep(12000);
  await page.setOfflineMode(false);
  await sleep(6000);
  assert(ids(await serveur(u.uid, k)) === "v1,x1,x2", "serveur : " + ids(await serveur(u.uid, k)));
  sansErreur(page);
});

await S("PG4", "écriture d'un jour qui contient un vieux marqueur : retiré par la fusion, le reste gardé ; fusion directe", async () => {
  const u = await compte();
  /* nettoyage du démarrage déjà passé (un jour existant, sans marqueur) avant que le jour testé reçoive son vieux marqueur */
  await jourDoc(u.uid, K(-10), { status: "revision" });
  const { page } = garde(await ouvrir(browser, u));
  await sleep(11000);
  const k = await jour(page, 1);
  await jourDoc(u.uid, k, graine(k));
  assert(await attendre(async () => (await cases(page, k)).length === 1), "entrée absente de la grille");
  const p = await point(page, k, 14 * 60 + 10);
  await page.mouse.click(p.x, p.y); await sleep(250); await page.mouse.click(p.x, p.y);
  await page.waitForFunction(() => document.getElementById("tpx-wk-ft"), { timeout: 8000 });
  await page.type("#tpx-wk-ft", "Nouvelle");
  await page.click('#tpx-wk-ov [data-wkf="ok"]');
  assert(await attendre(async () => { const d = await serveur(u.uid, k); return vivantes(d).some((e) => e.t === "Nouvelle") && !d.agenda.some((e) => e.id === "x1"); }), "serveur : " + ids(await serveur(u.uid, k)));
  const d = await serveur(u.uid, k);
  assert(d.agenda.some((e) => e.id === "x2" && e.x) && d.agenda.some((e) => e.id === "v1") && d.notes === "Note gardée", "reste du jour : " + JSON.stringify(d));
  const f = await page.evaluate(() => { const n = Date.now(), J = 86400000; return window._p1MergeAgenda([{ id: "a", x: 1, m: n - 21 * J }, { id: "b", m: n - 40 * J }], [{ id: "c", x: 1, m: n - 19 * J }]).map((e) => e.id).join(","); });
  assert(f === "b,c", "fusion : " + f);
  sansErreur(page);
});

/* ═════ VS1 ═════ */
await S("VS1", "(1440 px) Mois → Semaine revient sur la semaine affichée avant ; « Aujourd'hui » ramène à la semaine actuelle", async () => {
  const u = await compte();
  const { page } = garde(await ouvrir(browser, u));
  const lundi = () => page.evaluate(() => window.tpxWk.etat().lundi);
  const l0 = await lundi();
  for (let i = 0; i < 2; i++) { await page.click('.tpx-wk-navctl [data-sem="1"]'); await sleep(450); }
  const l2 = await lundi();
  assert(l2 !== l0, "flèche suivante sans effet");
  await page.click('.tpx-wk-tbtn[data-vue="mois"]'); await sleep(700);
  await page.click('.tpx-wk-tbtn[data-vue="semaine"]'); await sleep(800);
  assert((await lundi()) === l2, "retour en Semaine : " + (await lundi()) + " au lieu de " + l2);
  await page.click('.tpx-wk-navctl [data-sem="0"]'); await sleep(600);
  assert((await lundi()) === l0, "« Aujourd'hui » : " + (await lundi()) + " au lieu de " + l0);
  sansErreur(page);
});

/* ═════ VS2 ═════ */
for (const [w, h] of [[1024, 1366], [820, 1180]]) {
  await S("VS2-" + w, `(iPad tactile ${w} × ${h}) grille : marges 6 / 8 px, colonne fixe couvrant la marge gauche une fois défilée`, async () => {
    const u = await compte();
    const { page } = garde(await ouvrir(browser, u, { vp: ipad(w, h), avant: process.env.SANS_OMBRE ? "document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent='#tpx-wk.tpx-wk-grille .tpx-wk-c0,#tpx-wk.tpx-wk-grille .tpx-wk-lab,#tpx-wk.tpx-wk-grille .tpx-wk-hours{box-shadow:none!important}';document.head.appendChild(s);})" : null }));
    for (let i = 0; i < 3; i++) await jourDoc(u.uid, await jour(page, i), { agenda: [E("z" + i, "Long créneau", "06:00", "22:00", { p: "s1" })] });
    await sleep(2500);
    const st = await page.evaluate(() => { const b = document.getElementById("tpx-wk"), s = getComputedStyle(b); return { grille: b.classList.contains("tpx-wk-grille"), pl: s.paddingLeft, pr: s.paddingRight, ombre: getComputedStyle(b.querySelector(".tpx-wk-c0, .tpx-wk-lab, .tpx-wk-hours")).boxShadow, deb: b.scrollWidth > b.clientWidth }; });
    assert(st.grille && st.deb && st.pl === "6px" && st.pr === "8px" && (process.env.SANS_OMBRE || /-7px 0px 0px/.test(st.ombre)), "styles : " + JSON.stringify(st));
    /* défilement horizontal (molette / pavé tactile) au-dessus de la grille : la marge de gauche ne montre aucune colonne de jour */
    const z = await page.evaluate(() => { const b = document.getElementById("tpx-wk"), h = b.querySelector(".tpx-wk-hours") || b; h.scrollIntoView({ block: "center", behavior: "instant" }); const r = b.getBoundingClientRect(); return { x: r.left + r.width * 0.6, y: innerHeight / 2 }; });
    await page.mouse.move(z.x, z.y); await page.mouse.wheel({ deltaX: 260 }); await sleep(800);
    /* pixels de la marge intérieure gauche (6 px) sur la hauteur visible des heures : uniquement le fond de la colonne fixe */
    const zone = await page.evaluate(() => { const b = document.getElementById("tpx-wk"), r = b.getBoundingClientRect(), h = (b.querySelector(".tpx-wk-hours") || b).getBoundingClientRect(); const lab = [].filter.call((b.querySelector(".tpx-wk-hours") || b).children, (x) => x.getClientRects().length).map((x) => x.getBoundingClientRect()), top = Math.max(lab.length ? lab[0].top : h.top, 90), bot = Math.min(lab.length ? lab[lab.length - 1].bottom : h.bottom, innerHeight, top + 500) - 2;   /* hauteur des heures seulement, au-dessus du bouton flottant du bas */ return { x: r.left + b.clientLeft + window.scrollX, y: top + window.scrollY, w: 6, h: Math.max(10, bot - top), sl: b.scrollLeft, fond: getComputedStyle(b.querySelector(".tpx-wk-hours") || b).backgroundColor }; });
    const png = await page.screenshot({ clip: { x: zone.x, y: zone.y, width: zone.w, height: zone.h }, encoding: "base64" });
    const m = await page.evaluate(async (png, fond) => {
      const img = new Image(); img.src = "data:image/png;base64," + png; await img.decode();
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data, f = (String(fond).match(/[0-9]+/g) || [-99, -99, -99]).map(Number); let ok = 0, n = 0; const autres = {};
      for (let i = 0; i < d.length; i += 4) { n++; if (Math.abs(d[i] - f[0]) <= 2 && Math.abs(d[i + 1] - f[1]) <= 2 && Math.abs(d[i + 2] - f[2]) <= 2) ok++; else { const k = d[i] + "," + d[i + 1] + "," + d[i + 2]; autres[k] = (autres[k] || 0) + 1; } }
      return { part: ok / n, n, autres: Object.entries(autres).sort((a, b) => b[1] - a[1]).slice(0, 4) };
    }, png, zone.fond);
    assert(zone.sl > 40 && m.part > 0.995, "marge gauche après défilement (" + zone.fond + ", " + zone.sl + " px) : " + JSON.stringify(m));
    sansErreur(page);
  });
}

/* ═════ VM1 ═════ */
await S("VM1", "(téléphone 390 × 844, barème sur 10, compact) « Valider un tour + la tâche » depuis « Aujourd'hui » : 2 lignes de 5, rien de rogné, dans l'écran", async () => {
  const u = await compte({ prefs: { toursViewMode: "compact" } });
  await jourDoc(u.uid, K(0), { agenda: [E("c1", "Cours 1 - Cours1", null, null, { k: "s1-c1", p: "s1" })] });
  const avant = new Function("uid", "try { localStorage.setItem('confidenceScale__' + uid, '10'); localStorage.setItem('toursViewMode__' + uid, 'compact'); } catch (e) {}");
  const { page } = garde(await ouvrir(browser, u, { vp: tel(), semaine: false, avant: `(${avant.toString()})(${JSON.stringify(u.uid)})` }));
  assert(await page.evaluate(() => window.getConfidenceScale() === 10 && window.getToursViewMode() === "compact"), "barème 10 / compact non actifs");
  await sleep(800);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.tap("#global-todo-btn"); await page.waitForSelector('#tpx-td [data-wk="coche"]', { visible: true, timeout: 8000 }); await sleep(600);
  await page.tap('#tpx-td [data-wk="coche"]'); await sleep(600);
  const lab = await page.evaluate(() => { const p = document.getElementById("tpx-wk-vpop"); if (!p || !p.classList.contains("show")) return null; const r = p.querySelector("#tpx-wk-vtour .train-cl-status-label").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  assert(lab, "menu de validation non ouvert");
  await page.touchscreen.tap(lab.x, lab.y); await sleep(700);
  const g = await page.evaluate(() => {
    const p = document.getElementById("tpx-wk-vpop"), ex = p.querySelector(".p1-tl-expand").getBoundingClientRect(), pr = p.getBoundingClientRect();
    const rows = [].map.call(p.querySelectorAll(".p1-tl-row"), (r) => r.querySelectorAll(".p1-tl-lv").length);
    const lv = [].map.call(p.querySelectorAll(".p1-tl-lv"), (b) => { const r = b.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right, h: r.height }; });
    return { rows, rogne: lv.filter((r) => r.b > ex.bottom + 0.5 || r.t < ex.top - 0.5 || r.h < 30).length, ecran: pr.top >= 0 && pr.bottom <= innerHeight && pr.left >= 0 && pr.right <= innerWidth, pr: [pr.top, pr.bottom, innerHeight] };
  });
  assert(JSON.stringify(g.rows) === "[5,5]" && g.rogne === 0 && g.ecran, "menu : " + JSON.stringify(g));
  sansErreur(page);
});

const code = report();
await browser.close(); await server.close?.(); await proxy.close?.();
process.exit(code);

/* Planning : liste des cours dans « Nouveau créneau » (colonnes, classements, recherche, un ou plusieurs cours, fin de journée),
   retouches du formulaire (croix, cases, Modifier), tour depuis la grille et la To-Do, infobulle du dernier niveau, Nouveautés.
   Vraie page + émulateurs. Lancer : node test/e2e/planning-liste.mjs [préfixes]   (PLSHOTS=1 : captures dans docs/captures-15-10/) */
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, scenario, report, assert, adb } from "./lib.mjs";
import { compte, ouvrir, jour, point, sleep, attendre, serveur, vivantes, centre } from "./semaine-lib.mjs";

const only = process.argv.slice(2);
const want = (id) => only.length === 0 || only.some((p) => id.startsWith(p));
const OPEN = [];
const S = (id, title, fn) => (want(id) ? scenario(`${id} ${title}`, async () => { try { return await fn(); } finally { while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} } } }) : null);
const server = await startServer(), proxy = await startProxy(), browser = await launch();

const PC = { width: 1366, height: 900 }, IPAD = { width: 768, height: 1024, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, TEL = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const DIR = "docs/captures-15-10";
const dkey = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const K = (o) => { const n = new Date(); return dkey(new Date(n.getFullYear(), n.getMonth(), n.getDate() + o)); };
const T = (...a) => { const t = Array(14).fill(null); a.forEach((v, i) => { t[i] = v; }); return t; };
const mins = (h) => { const [a, b] = String(h).split(":").map(Number); return a * 60 + b; };

/* Cours revus : niveaux, dates, durées. Les autres n'ont jamais été revus. */
const SUIVI = {
  c1: { subjectId: "s1", tourConfidences: T(2, 4), tourDates: T(K(-40), K(-3)), tourDurations: T(null, "01:30") },
  c2: { subjectId: "s1", tourConfidences: T(3), tourDates: T(K(-20)), tourDurations: T("00:05") },
  c3: { subjectId: "s1", tourConfidences: T(1, 1, 1), tourDates: T(K(-100), K(-95), K(-91)), tourDurations: T(null, null, null) },
  d1: { subjectId: "s2", tourConfidences: T(5), tourDates: T(K(-1)), tourDurations: T("02:00") },
  d3: { subjectId: "s2", tourConfidences: T(2, 3, 4, 5), tourDates: T(K(-60), K(-45), K(-12), K(-8)), tourDurations: T(null, "00:45", null, null) },
};
const NUM = { c1: "1", c2: "2", c3: "3", c4: "4", c5: "5", d1: "12", d2: "13", d3: "14" };
const TOUS = ["s1-c1", "s1-c2", "s1-c3", "s1-c4", "s1-c5", "s2-d1", "s2-d2", "s2-d3"];
/* matières : s1 « MatiereE2E » (c1..c5, numéros 1..5), s2 « Cardiologie » (d1..d3, numéros 12..14) */
async function compteListe(prefs) {
  const u = await compte({ courses: 5, prefs });
  await adb.doc(`users/${u.uid}/subjects/s2`).set({ name: "Cardiologie", color: "#ef4444", order: 20, archivedAt: null, createdAt: new Date() });
  const noms = { d1: "Insuffisance cardiaque", d2: "Hypertension artérielle", d3: "Troubles du rythme" }, nums = { d1: 12, d2: 13, d3: 14 };
  for (const id of ["d1", "d2", "d3"]) await adb.doc(`users/${u.uid}/courses/${id}`).set({ subjectId: "s2", name: noms[id], order: nums[id] * 10, courseNum: nums[id], archivedAt: null, revisionMode: "libre", tourCount: 0, createdAt: new Date() });
  for (const [id, d] of Object.entries(SUIVI)) await adb.doc(`users/${u.uid}/courses/${id}`).set(Object.assign({ lastRevision: d.tourDates.filter(Boolean).pop() }, d), { merge: true });
  return u;
}
async function page(u, vp, o = {}) {
  const r = await ouvrir(browser, u, Object.assign({ vp }, o)); OPEN.push(r.ctx);
  await r.page.evaluate(() => { try { localStorage.removeItem("tpx-planning-liste-p1"); } catch (e) {} });
  return r.page;
}
/* « Nouveau créneau » sur le jour k : deux clics (ou appuis) sur une case horaire */
async function nouveau(pg, k, heure = 8, doigt = false) {
  if (doigt && (await pg.evaluate(() => window.tpxWk.etat().mode)) === "jour") {
    /* téléphone : vue jour par jour, bouton « + » de la journée */
    const b = await pg.evaluate(() => { const e = document.querySelector("#tpx-wk .tpx-wk-addb, #tpx-wk .tpx-wk-add"); e.scrollIntoView({ block: "center", behavior: "instant" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await pg.touchscreen.tap(b.x, b.y);
  } else {
    const p = await point(pg, k, heure * 60 + 10);
    if (doigt) { await pg.touchscreen.tap(p.x, p.y); await sleep(250); await pg.touchscreen.tap(p.x, p.y); }
    else { await pg.mouse.click(p.x, p.y); await sleep(250); await pg.mouse.click(p.x, p.y); }
  }
  await pg.waitForFunction(() => { const o = document.getElementById("tpx-wk-ov"); return o && o.classList.contains("active") && document.getElementById("tpx-wk-ft"); }, { timeout: 8000 });
  await sleep(450);
}
const dlgOuverte = (pg) => pg.evaluate(() => { const o = document.getElementById("tpx-wk-ov"); return !!o && o.classList.contains("active"); });
const ouvrirListe = async (pg, doigt = false) => {
  if (doigt) await pg.tap('#tpx-wk-ov [data-wkf="liste"]'); else await pg.click('#tpx-wk-ov [data-wkf="liste"]');
  await pg.waitForSelector("#tpx-wk-ll .tpx-wk-li", { timeout: 8000 }); await sleep(900);
};
const lignes = (pg) => pg.evaluate(() => [].map.call(document.querySelectorAll("#tpx-wk-ll .tpx-wk-li"), (n) => ({
  k: n.getAttribute("data-k"), on: n.classList.contains("is-on"),
  num: n.querySelector(".tpx-wk-li-n b").textContent, nom: n.querySelector(".tpx-wk-li-t").textContent, badge: (n.querySelector(".tpx-wk-li-n .day-specialty-badge") || {}).textContent || "",
  v: [].map.call(n.querySelectorAll(".tpx-wk-li-v"), (z) => z.textContent.trim()), cls: [].map.call(n.querySelectorAll(".tpx-wk-lpill"), (z) => z.className.replace("tpx-wk-lpill", "").trim()) })));
const nums = (l) => l.map((x) => x.num).join(",");
const choisirMenu = async (pg, btnSel, valeur, doigt = false) => {
  if (doigt) await pg.tap(btnSel); else await pg.click(btnSel);
  await sleep(400);
  const sel = `.tpx-wk-menu .tpx-wk-opt[data-v="${valeur}"]`;
  await pg.waitForSelector(sel, { timeout: 4000 });
  await pg.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "nearest" }), sel); await sleep(100);
  if (doigt) await pg.tap(sel); else await pg.click(sel);
  await sleep(500);
};
const cocher = async (pg, ...ids) => { for (const id of ids) { await pg.click(`#tpx-wk-ll .tpx-wk-li[data-k="${id}"]`); await sleep(350); } };
const form = (pg) => pg.evaluate(() => {
  const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
  const t = document.getElementById("tpx-wk-ft"), dn = document.getElementById("tpx-wk-dn"), box = document.getElementById("tpx-wk-multi"), ok = document.querySelector('#tpx-wk-ov .tpx-wk-ff [data-wkf="ok"]');
  const txt = (id) => { const b = document.getElementById(id); return b ? b.querySelector(".custom-select-text").textContent.trim() : null; };
  return { lab: document.getElementById("tpx-wk-ftl").textContent.trim(), t: t.value, ro: t.readOnly, titreVis: vis(document.getElementById("tpx-wk-ftw")),
    s: txt("tpx-wk-fs"), e: txt("tpx-wk-fe"), finVis: vis(document.getElementById("tpx-wk-fe")), dpi: txt("tpx-wk-fd"), dpiVis: vis(document.getElementById("tpx-wk-fd")),
    mat: txt("tpx-wk-fc"), matVis: vis(document.getElementById("tpx-wk-fc")), note: vis(dn) ? dn.textContent.trim() : null, alerte: dn.classList.contains("is-alerte"),
    multi: [].map.call(box.querySelectorAll(".tpx-wk-mch"), (n) => n.textContent.replace(/\s+/g, " ").trim()), hors: box.querySelectorAll(".is-hors").length, ok: ok.textContent.trim(),
    erreurs: [].filter.call(document.querySelectorAll("#tpx-wk-ov .tpx-wk-err"), (e) => !e.hidden).map((e) => e.textContent.trim()), sansHeure: document.getElementById("tpx-wk-fsh").checked };
});
const sansErreur = (pg) => assert(pg.__errors.length === 0, "erreurs JS : " + pg.__errors.join(" | "));
const photo = async (pg, nom) => { if (process.env.PLSHOTS) await pg.screenshot({ path: `${DIR}/planning-liste-${nom}.png` }); };
const fermerDlg = async (pg) => { await pg.keyboard.press("Escape"); await sleep(500); if (await dlgOuverte(pg)) { await pg.keyboard.press("Escape"); await sleep(500); } };
const agenda = async (uid, k) => vivantes(await serveur(uid, k));
const seedAgenda = (uid, k, l) => adb.doc(`users/${uid}/calendarDays/${k}`).set({ agenda: l }, { merge: true });
const E = (id, t, s, e, extra) => Object.assign({ id, t, m: Date.now() }, s ? { s, e } : {}, extra || {});

/* priorité attendue : ressenti moyen 40 %, ancienneté 40 %, nombre de tours 20 %, normalisés sur les cours revus */
function prioAttendue() {
  const v = { c1: [3, 3, 2], c2: [3, 20, 1], c3: [1, 91, 3], d1: [5, 1, 1], d3: [3.5, 8, 4] };
  const ids = Object.keys(v), nz = (x, a, b) => (b === a ? 0 : (x - a) / (b - a));
  const mm = (i) => [Math.min(...ids.map((k) => v[k][i])), Math.max(...ids.map((k) => v[k][i]))];
  const [f0, f1] = mm(0), [d0, d1] = mm(1), [t0, t1] = mm(2);
  const sc = {}; ids.forEach((k) => { sc[k] = 0.4 * (1 - nz(v[k][0], f0, f1)) + 0.4 * nz(v[k][1], d0, d1) + 0.2 * (1 - nz(v[k][2], t0, t1)); });
  return ids.sort((a, b) => sc[b] - sc[a]).map((id) => NUM[id]);
}

await S("PL1", "PC : bouton, volet à gauche, colonnes, valeurs, classements, matière, réouverture, aucun cours créé", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  const k = await jour(pg, 2);
  await nouveau(pg, k);
  const av = await pg.evaluate(() => { const d = document.querySelector("#tpx-wk-ov .tpx-wk-dlg"); const b = document.querySelector('#tpx-wk-ov [data-wkf="liste"]'); return { w: Math.round(d.getBoundingClientRect().width), btn: b && b.textContent.trim(), lp: document.getElementById("tpx-wk-lp").childElementCount, ll: !!document.getElementById("tpx-wk-ll") }; });
  assert(av.btn === "Choisir dans la liste des cours" && av.lp === 0 && !av.ll && av.w <= 470, "avant ouverture : " + JSON.stringify(av));
  await ouvrirListe(pg);
  const ap = await pg.evaluate(() => {
    const d = document.querySelector("#tpx-wk-ov .tpx-wk-dlg"), r = d.getBoundingClientRect(), lp = document.getElementById("tpx-wk-lp").getBoundingClientRect(), fz = document.querySelector("#tpx-wk-ov .tpx-wk-fz").getBoundingClientRect();
    return { w: Math.round(r.width), gauche: lp.right <= fz.left + 1, btn: document.querySelector('#tpx-wk-ov [data-wkf="liste"]').textContent.trim(), cols: [].map.call(document.querySelectorAll(".tpx-wk-lcols > span"), (s) => s.textContent),
      mat: document.getElementById("tpx-wk-lm").textContent.trim(), tri: document.getElementById("tpx-wk-lt").textContent.trim(), aide: document.querySelector(".tpx-wk-laide").textContent };
  });
  assert(ap.w > 900 && ap.gauche && ap.btn === "Masquer la liste des cours", "volet à gauche : " + JSON.stringify(ap));
  assert(ap.cols.join("|") === "Cours|Confiance|Dernier tour|Tours|Temps", "colonnes : " + ap.cols.join("|"));
  assert(ap.mat === "Toutes les matières" && ap.tri === "Priorité de révision", "réglages : " + ap.mat + " / " + ap.tri);
  assert(ap.aide === "Cochez un ou plusieurs cours : ils seront ajoutés à la suite.", "aide : " + ap.aide);
  const l0 = await lignes(pg), att = prioAttendue();
  assert(nums(l0).startsWith(att.join(",")) && l0.length === 8, "ordre « priorité » : " + nums(l0) + " attendu " + att.join(",") + " puis les cours jamais revus");
  assert(nums(l0.slice(5)) === "4,5,13", "jamais revus en fin de liste, par numéro : " + nums(l0));
  const par = Object.fromEntries(l0.map((x) => [x.num, x]));
  assert(par["1"].v.join("|") === "4/5|3 j|2|1 h 30" && par["1"].cls.join("|") === "c4|d1", "cours 1 : " + JSON.stringify(par["1"]));
  assert(par["2"].v.join("|") === "3/5|20 j|1|5 min" && par["2"].cls.join("|") === "c3|d2", "cours 2 : " + JSON.stringify(par["2"]));
  assert(par["3"].v.join("|") === "1/5|91 j|3|—" && par["3"].cls.join("|") === "c1|d4", "cours 3 : " + JSON.stringify(par["3"]));
  assert(par["12"].v.join("|") === "5/5|1 j|1|2 h" && par["12"].badge.length > 0 && par["12"].nom === "Insuffisance cardiaque", "cours 12 : " + JSON.stringify(par["12"]));
  assert(par["14"].v.join("|") === "5/5|8 j|4|45 min" && par["14"].cls.join("|") === "c5|d1".replace("d1", "d2"), "cours 14 : " + JSON.stringify(par["14"]));
  assert(par["4"].v.join("|") === "—|Jamais vu|0|—", "jamais vu : " + JSON.stringify(par["4"]));
  await photo(pg, "PC-liste");
  /* classements */
  await choisirMenu(pg, "#tpx-wk-lt", "date");
  const ld = await lignes(pg), vus = ld.filter((x) => x.v[1] !== "Jamais vu").map((x) => parseInt(x.v[1], 10));
  assert(vus.length === 5 && vus.every((n, i) => i === 0 || vus[i - 1] >= n) && ld[0].num === "3", "« Dernier tour le plus ancien » : " + vus.join(",") + " / " + nums(ld));
  await choisirMenu(pg, "#tpx-wk-lt", "conf");
  const lc = await lignes(pg), cs = lc.filter((x) => x.v[0] !== "—").map((x) => parseInt(x.v[0], 10));
  assert(cs.length === 5 && cs.every((n, i) => i === 0 || cs[i - 1] <= n) && lc[0].num === "3", "« Confiance la plus basse » : " + cs.join(",") + " / " + nums(lc));
  await choisirMenu(pg, "#tpx-wk-lt", "num");
  assert(nums(await lignes(pg)) === "1,2,3,4,5,12,13,14", "« Numéro de cours » : " + nums(await lignes(pg)));
  /* matière */
  await pg.click("#tpx-wk-lm"); await sleep(400);
  const opts = await pg.evaluate(() => [].map.call(document.querySelectorAll(".tpx-wk-menu .tpx-wk-opt"), (o) => o.getAttribute("data-v") + ":" + o.textContent.trim()));
  assert(opts.length === 3 && opts[0] === ":Toutes les matières" && opts.some((o) => /^s2:.*Cardiologie/.test(o)), "options Matière : " + opts.join(" ; "));
  await pg.click('.tpx-wk-menu .tpx-wk-opt[data-v="s2"]'); await sleep(500);
  const lm = await pg.evaluate(() => document.getElementById("tpx-wk-lm").textContent.trim());
  assert(nums(await lignes(pg)) === "12,13,14" && lm.includes("Cardiologie"), "filtre Matière : " + nums(await lignes(pg)) + " / " + lm);
  /* réouverture : classement et matière par défaut, volet ouvert d'office */
  await fermerDlg(pg);
  assert(!(await dlgOuverte(pg)), "Échap : fenêtre fermée");
  await nouveau(pg, k); await sleep(900);
  const r2 = await pg.evaluate(() => ({ ouvert: document.querySelector("#tpx-wk-ov .tpx-wk-dlg").classList.contains("is-liste"), mat: (document.getElementById("tpx-wk-lm") || {}).textContent, tri: (document.getElementById("tpx-wk-lt") || {}).textContent }));
  assert(r2.ouvert && r2.mat.trim() === "Toutes les matières" && r2.tri.trim() === "Priorité de révision", "réouverture : " + JSON.stringify(r2));
  assert(nums(await lignes(pg)).startsWith(att.join(",")), "réouverture : classement par priorité");
  assert((await adb.collection(`users/${u.uid}/courses`).get()).size === 8, "cours en base modifiés");
  sansErreur(pg);
});

await S("PL2", "PC, affichage « Compact » : pas de colonne Temps, durée non reprise", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  await pg.evaluate((uid) => { try { localStorage.setItem("toursViewMode__" + uid, "compact"); } catch (e) {} }, u.uid);
  const k = await jour(pg, 2);
  await nouveau(pg, k); await ouvrirListe(pg);
  const c = await pg.evaluate(() => ({ cols: [].map.call(document.querySelectorAll(".tpx-wk-lcols > span"), (s) => s.textContent).join("|"), tps: document.querySelectorAll(".tpx-wk-li-tps").length, v: document.querySelectorAll("#tpx-wk-ll .tpx-wk-li")[0].querySelectorAll(".tpx-wk-li-v").length }));
  assert(c.cols === "Cours|Confiance|Dernier tour|Tours" && c.tps === 0 && c.v === 3, "compact : " + JSON.stringify(c));
  const f0 = await form(pg);
  await cocher(pg, "s1-c1");
  const f = await form(pg);
  assert(f.t === "Cours 1 - Cours1" && mins(f.e) - mins(f.s) === 60 && f.note === null && f.s === f0.s, "durée non reprise : " + JSON.stringify(f));
  sansErreur(pg);
});

await S("PL3", "PC, un cours : titre relié, matière, fin = début + temps du dernier tour (15 min au minimum), rappel, De garde la durée, À la libère, enregistrement", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  const k = await jour(pg, 2);
  await nouveau(pg, k); await ouvrirListe(pg);
  const f0 = await form(pg);
  await cocher(pg, "s1-c1");
  let f = await form(pg);
  assert(f.lab === "Titre / Cours" && f.t === "Cours 1 - Cours1" && f.ro && f.mat.includes("MatiereE2E") && mins(f.e) - mins(f.s) === 90 && f.s === f0.s, "cours 1 : " + JSON.stringify(f));
  assert(f.note === "Durée de votre dernier tour sur ce cours : 1 h 30.", "rappel : " + f.note);
  await photo(pg, "PC-un-cours");
  await cocher(pg, "s1-c1");
  f = await form(pg);
  assert(f.t === "" && !f.ro && f.note === null, "décocher : " + JSON.stringify(f));
  await cocher(pg, "s1-c2");
  f = await form(pg);
  assert(mins(f.e) - mins(f.s) === 15 && f.note === "Durée de votre dernier tour sur ce cours : 5 min (créneau de 15 min au minimum).", "tour de 5 min : " + JSON.stringify(f));
  await choisirMenu(pg, "#tpx-wk-fs", "09:00");
  f = await form(pg);
  assert(f.s === "09:00" && f.e === "09:15" && f.note !== null, "« De » garde la durée : " + JSON.stringify(f));
  await choisirMenu(pg, "#tpx-wk-fe", "10:00");
  f = await form(pg);
  assert(f.e === "10:00" && f.note === null, "« À » libère la durée : " + JSON.stringify(f));
  await choisirMenu(pg, "#tpx-wk-fs", "09:30");
  f = await form(pg);
  assert(f.s === "09:30" && f.e === "10:00", "« De » ne touche plus « À » : " + JSON.stringify(f));
  await pg.click('#tpx-wk-ov .tpx-wk-ff [data-wkf="ok"]');
  assert(await attendre(async () => (await agenda(u.uid, k)).length === 1), "créneau non enregistré");
  const e = (await agenda(u.uid, k))[0];
  assert(e.k === "s1-c2" && e.s === "09:30" && e.e === "10:00" && e.p === "s1" && e.t === "Cours 2 - Cours2", "serveur : " + JSON.stringify(e));
  sansErreur(pg);
});

await S("PL4", "PC, plusieurs cours : liste numérotée, « Durée par cours », rappel exact, croix, retour à un cours, créneaux à la suite", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  const k = await jour(pg, 3);
  await nouveau(pg, k); await ouvrirListe(pg);
  await choisirMenu(pg, "#tpx-wk-fs", "08:30");
  await cocher(pg, "s1-c1", "s1-c2", "s1-c4", "s2-d1");
  let f = await form(pg);
  assert(f.lab === "Cours choisis (4)" && f.multi.length === 4 && f.ok === "Ajouter 4 créneaux" && !f.titreVis && !f.finVis && !f.matVis && f.dpiVis && f.dpi === "1 h", "4 cours : " + JSON.stringify(f));
  assert(f.multi[0].startsWith("1") && /Cours1/.test(f.multi[0]) && /08:30 – 10:00/.test(f.multi[0]) && /10:00 – 10:15/.test(f.multi[1]) && /10:15 – 11:15/.test(f.multi[2]) && /11:15 – 13:15/.test(f.multi[3]), "horaires : " + JSON.stringify(f.multi));
  assert(f.note === "4 créneaux à la suite, de 08:30 à 13:15 : temps du dernier tour quand il est enregistré, « Durée par cours » pour les autres.", "rappel : " + f.note);
  await photo(pg, "PC-plusieurs");
  await choisirMenu(pg, "#tpx-wk-fd", "30");
  f = await form(pg);
  assert(f.dpi === "30 min" && /10:15 – 10:45/.test(f.multi[2]) && /10:45 – 12:45/.test(f.multi[3]), "durée par cours 30 min : " + JSON.stringify(f.multi));
  /* croix sur un cours, rappel tous chronométrés */
  await pg.click('#tpx-wk-multi .tpx-wk-mch-x[data-k="s1-c4"]'); await sleep(400);
  f = await form(pg);
  assert(f.lab === "Cours choisis (3)" && f.note === "3 créneaux à la suite, de 08:30 à 12:15 (temps du dernier tour de chaque cours).", "3 cours chronométrés : " + JSON.stringify(f));
  /* aucun chronométré */
  await cocher(pg, "s1-c1", "s1-c2", "s2-d1");
  await cocher(pg, "s1-c4", "s1-c5");
  f = await form(pg);
  assert(f.multi.length === 2 && f.note === "2 créneaux à la suite, de 08:30 à 09:30 (« Durée par cours » pour chacun).", "aucun chronométré : " + JSON.stringify(f));
  /* retour à un seul cours : titre entier, rien de coupé */
  await pg.click('#tpx-wk-multi .tpx-wk-mch-x[data-k="s1-c5"]'); await sleep(500);
  f = await form(pg);
  const ta = await pg.evaluate(() => { const t = document.getElementById("tpx-wk-ft"); return { h: t.clientHeight, sh: t.scrollHeight }; });
  assert(f.lab === "Titre / Cours" && f.t === "Cours 4 - Cours4" && f.ro && f.titreVis && f.finVis && f.matVis && !f.dpiVis && ta.sh <= ta.h + 1 && f.ok === "Ajouter", "retour à un cours : " + JSON.stringify({ f, ta }));
  /* enregistrement de plusieurs */
  await cocher(pg, "s1-c1", "s1-c2");
  await photo(pg, "PC-plusieurs-bis");
  f = await form(pg);
  assert(f.multi.length === 3 && f.ok === "Ajouter 3 créneaux", "3 cours : " + JSON.stringify(f));
  await pg.click('#tpx-wk-ov .tpx-wk-ff [data-wkf="ok"]');
  assert(await attendre(async () => (await agenda(u.uid, k)).length === 3), "créneaux non enregistrés");
  const l = (await agenda(u.uid, k)).sort((a, b) => mins(a.s) - mins(b.s));
  const att = [["s1-c4", "08:30", "09:00"], ["s1-c1", "09:00", "10:30"], ["s1-c2", "10:30", "10:45"]];
  assert(l.every((e, i) => e.k === att[i][0] && e.s === att[i][1] && e.e === att[i][2] && e.p === "s1"), "serveur : " + JSON.stringify(l.map((e) => [e.k, e.s, e.e, e.p])));
  assert(await pg.evaluate(() => document.querySelectorAll('#tpx-wk [data-wk="modif"].is-sel, #tpx-wk .is-sel[data-id]').length) >= 1, "créneaux ajoutés non sélectionnés dans la grille");
  sansErreur(pg);
});

await S("PL5", "PC, « Sans horaire » : « Ajouter N tâches », entrées sans heure ; rond avec son point", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  const k = await jour(pg, 1);
  await nouveau(pg, k); await ouvrirListe(pg);
  await cocher(pg, "s1-c1", "s1-c3", "s2-d3");
  await pg.click("#tpx-wk-fsh"); await sleep(500);
  const f = await form(pg);
  assert(f.sansHeure && f.ok === "Ajouter 3 tâches" && f.multi.length === 3 && !/\d\d:\d\d/.test(f.multi.join(" ")), "sans horaire : " + JSON.stringify(f));
  await pg.click('#tpx-wk-ov .tpx-wk-ff [data-wkf="ok"]');
  assert(await attendre(async () => (await agenda(u.uid, k)).length === 3), "tâches non enregistrées");
  const l = await agenda(u.uid, k);
  assert(l.every((e) => !e.s && !e.e) && l.map((e) => e.k).sort().join() === "s1-c1,s1-c3,s2-d3", "serveur : " + JSON.stringify(l));
  sansErreur(pg);
});

await S("PL6", "PC, début tardif : « Hors journée », un seul message, liste descendue au premier, rien d'enregistré", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  const k = await jour(pg, 4);
  await nouveau(pg, k); await ouvrirListe(pg);
  await choisirMenu(pg, "#tpx-wk-fs", "20:00");
  await cocher(pg, ...TOUS);
  let f = await form(pg);
  assert(f.multi.length === 8 && f.hors >= 1 && f.alerte && f.note === "La journée se termine avant le dernier créneau : choisissez un début plus tôt ou retirez-en un.", "hors journée : " + JSON.stringify(f));
  await pg.click('#tpx-wk-ov .tpx-wk-ff [data-wkf="ok"]'); await sleep(1000);
  f = await form(pg);
  const dn = await pg.evaluate(() => [].filter.call(document.querySelectorAll("#tpx-wk-ov *"), (e) => e.children.length === 0 && /La journée se termine/.test(e.textContent)).length);
  assert(await dlgOuverte(pg) && f.erreurs.length === 0 && dn === 1 && f.alerte, "un seul message, pas d'erreur en double : " + JSON.stringify({ f, dn }));
  const vis = await pg.evaluate(() => {
    const box = document.getElementById("tpx-wk-multi"), rb = box.getBoundingClientRect(), h = box.querySelector(".is-hors").closest(".tpx-wk-mch"), p = h.previousElementSibling;
    const dedans = (e) => { const r = e.getBoundingClientRect(); return r.top >= rb.top - 1 && r.bottom <= rb.bottom + 1; };
    return { st: Math.round(box.scrollTop), scroll: box.scrollHeight > box.clientHeight, prec: dedans(p), hors: dedans(h) };
  });
  assert(vis.scroll && vis.st > 0 && vis.prec && vis.hors, "liste descendue : " + JSON.stringify(vis));
  await photo(pg, "PC-hors-journee");
  assert((await agenda(u.uid, k)).length === 0, "des créneaux ont été enregistrés");
  sansErreur(pg);
});

await S("PL7", "PC, recherche : numéro, nom, matière, code de matière, « Rien n'a été trouvé. », croix, Échap", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  const k = await jour(pg, 2);
  await nouveau(pg, k); await ouvrirListe(pg);
  const code = (await lignes(pg)).find((x) => x.num === "12").badge;
  const q = async (v) => { await pg.focus("#tpx-wk-lq"); await pg.keyboard.down("Control"); await pg.keyboard.press("a"); await pg.keyboard.up("Control"); await pg.keyboard.press("Backspace"); if (v) await pg.type("#tpx-wk-lq", v); await sleep(500); return nums(await lignes(pg)); };
  assert(await q("12") === "12", "« 12 » : " + await q("12"));
  const tri = async (v) => (await q(v)).split(",").sort((x, y) => x - y).join();
  { const r = (await q("cours 1")).split(",").sort((x, y) => x - y).join(); assert(r === "1,12,13,14", "« cours 1 » (numéros commençant par 1) : " + r); }
  assert(await q("hypertension") === "13", "nom : " + await q("hypertension"));
  assert(await q("rythme") === "14", "nom : " + await q("rythme"));
  assert((await tri("cardiologie")) === "12,13,14", "nom de matière : " + await tri("cardiologie"));
  assert((await tri(code.toLowerCase())) === "12,13,14", "code de matière « " + code + " » : " + await tri(code.toLowerCase()));
  await q("zzzz");
  const vide = await pg.evaluate(() => (document.querySelector("#tpx-wk-ll .tpx-wk-lvide") || {}).textContent);
  assert(vide && vide.trim() === "Rien n’a été trouvé.", "rien trouvé : " + vide);
  assert(await pg.evaluate(() => !document.querySelector(".tpx-wk-lqx").hidden), "croix de recherche absente");
  await pg.click(".tpx-wk-lqx"); await sleep(500);
  assert(nums(await lignes(pg)).split(",").length === 8 && await pg.evaluate(() => document.getElementById("tpx-wk-lq").value === "" && document.querySelector(".tpx-wk-lqx").hidden), "croix : recherche non vidée");
  await q("12");
  await pg.keyboard.press("Escape"); await sleep(500);
  assert(await dlgOuverte(pg) && await pg.evaluate(() => document.getElementById("tpx-wk-lq").value === "") && nums(await lignes(pg)).split(",").length === 8, "Échap : doit vider la recherche d'abord");
  await pg.keyboard.press("Escape"); await sleep(600);
  assert(!(await dlgOuverte(pg)), "second Échap : fenêtre non fermée");
  sansErreur(pg);
});

await S("PL8", "téléphone : liste plein écran, « Retour au créneau », « Ajouter » en bas, valeurs sur une ligne, rien de coupé ni de débordant", async () => {
  const u = await compteListe(); const pg = await page(u, TEL);
  await pg.evaluate(() => { try { localStorage.setItem("tpx-planning-liste-p1", "1"); } catch (e) {} });
  const k = K(0);
  await nouveau(pg, k, 8, true);
  assert(await pg.evaluate(() => { const lp = document.getElementById("tpx-wk-lp"); return getComputedStyle(lp).display === "none" && !!document.getElementById("tpx-wk-ft").getClientRects().length; }), "téléphone : le volet ne doit jamais s'ouvrir d'office");
  await ouvrirListe(pg, true); await sleep(400);
  const g = await pg.evaluate(() => {
    const ll = document.getElementById("tpx-wk-ll"), d = document.querySelector("#tpx-wk-ov .tpx-wk-dlg").getBoundingClientRect(), r = ll.querySelector(".tpx-wk-li"), n = r.querySelector(".tpx-wk-li-n").getBoundingClientRect(), v = r.querySelector(".tpx-wk-li-v").getBoundingClientRect();
    const lignes = [].slice.call(ll.querySelectorAll(".tpx-wk-li"));
    return { fz: getComputedStyle(document.querySelector(".tpx-wk-fz")).display, back: !!document.querySelector(".tpx-wk-lback").getClientRects().length, deborde: ll.scrollWidth - ll.clientWidth, doc: document.documentElement.scrollWidth - window.innerWidth,
      dl: Math.round(d.left), dr: Math.round(d.right), deuxNiveaux: v.top >= n.bottom - 1, uneLigne: lignes.every((row) => new Set([].map.call(row.querySelectorAll(".tpx-wk-li-v"), (x) => Math.round(x.getBoundingClientRect().top))).size === 1),
      tronque: lignes.some((row) => [].some.call(row.querySelectorAll(".tpx-wk-lpill"), (p) => p.scrollWidth > p.clientWidth + 1)), lab: document.querySelector(".tpx-wk-lcols").textContent, lcols: getComputedStyle(document.querySelector(".tpx-wk-lcols")).display, foot: !document.getElementById("tpx-wk-lfoot").hidden };
  });
  assert(g.fz === "none" && g.back && g.dl >= 0 && g.dr <= 390 && !g.foot, "liste plein écran : " + JSON.stringify(g));
  assert(g.deuxNiveaux && g.uneLigne && g.lcols === "grid" && /Confiance/.test(g.lab) && /Dernier tour/.test(g.lab) && /Temps/.test(g.lab), "valeurs sur une ligne : " + JSON.stringify(g));
  assert(!g.tronque && g.deborde <= 0 && g.doc <= 0, "rien de coupé ni de débordant : " + JSON.stringify(g));
  await photo(pg, "tel-liste");
  await pg.tap('#tpx-wk-ll .tpx-wk-li[data-k="s1-c1"]'); await sleep(450);
  let pb = await pg.evaluate(() => { const b = document.querySelector("#tpx-wk-lfoot .tpx-btn"); if (!b || !b.getClientRects().length) return null; const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), bas: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right) }; });
  assert(pb && pb.t === "Ajouter" && pb.bas <= 844 && pb.l >= 0 && pb.r <= 390, "bouton en bas : " + JSON.stringify(pb));
  await pg.tap('#tpx-wk-ll .tpx-wk-li[data-k="s1-c2"]'); await sleep(450);
  pb = await pg.evaluate(() => document.querySelector("#tpx-wk-lfoot .tpx-btn").textContent.trim());
  assert(pb === "Ajouter 2 créneaux", "2 cours : " + pb);
  await pg.tap(".tpx-wk-lback"); await sleep(500);
  const f = await form(pg);
  assert(f.lab === "Cours choisis (2)" && f.multi.length === 2 && f.dpiVis && !f.finVis && !f.titreVis, "retour au créneau : " + JSON.stringify(f));
  assert(await pg.evaluate(() => { const b = document.querySelector(".tpx-wk-fb"); return b.scrollWidth <= b.clientWidth; }), "formulaire : débordement horizontal");
  await photo(pg, "tel-plusieurs");
  await pg.tap('#tpx-wk-ov [data-wkf="liste"]'); await sleep(500);
  await pg.focus("#tpx-wk-ll .tpx-wk-li");
  await pg.keyboard.press("Escape"); await sleep(450);
  { const st = await pg.evaluate(() => ({ ouv: !!document.querySelector("#tpx-wk-ov.active"), liste: document.querySelector("#tpx-wk-ov .tpx-wk-dlg").className, ft: !!document.getElementById("tpx-wk-multi").getClientRects().length, act: document.activeElement && (document.activeElement.id || document.activeElement.className) })); assert(st.ouv && st.ft, "Échap : retour au formulaire : " + JSON.stringify(st)); }
  await pg.tap('#tpx-wk-ov [data-wkf="liste"]'); await sleep(500);
  await pg.tap('#tpx-wk-lfoot .tpx-btn'); await sleep(1300);
  assert(!(await dlgOuverte(pg)), "« Ajouter » depuis la liste : fenêtre non fermée");
  assert(await attendre(async () => (await agenda(u.uid, k)).length === 2), "créneaux non enregistrés");
  const l = (await agenda(u.uid, k)).sort((a, b) => mins(a.s) - mins(b.s));
  assert(l[0].k === "s1-c1" && l[1].k === "s1-c2" && l[1].s === l[0].e, "serveur : " + JSON.stringify(l.map((e) => [e.k, e.s, e.e])));
  sansErreur(pg);
});

await S("PL9", "iPad portrait : volet à gauche, valeurs sur une ligne, rien de coupé ni de débordant", async () => {
  const u = await compteListe(); const pg = await page(u, IPAD);
  const k = await jour(pg, 0);
  await nouveau(pg, k, 8, true);
  if (!(await pg.evaluate(() => !!document.getElementById("tpx-wk-ll")))) await ouvrirListe(pg, true);
  await sleep(500);
  const g = await pg.evaluate(() => {
    const ll = document.getElementById("tpx-wk-ll"), d = document.querySelector("#tpx-wk-ov .tpx-wk-dlg").getBoundingClientRect(), lp = document.getElementById("tpx-wk-lp").getBoundingClientRect(), fz = document.querySelector("#tpx-wk-ov .tpx-wk-fz").getBoundingClientRect();
    const r = ll.querySelector(".tpx-wk-li"), n = r.querySelector(".tpx-wk-li-n").getBoundingClientRect(), v = r.querySelector(".tpx-wk-li-v").getBoundingClientRect(), lignes = [].slice.call(ll.querySelectorAll(".tpx-wk-li"));
    return { dl: Math.round(d.left), dr: Math.round(d.right), lpw: Math.round(lp.width), fzw: Math.round(fz.width), gauche: lp.right <= fz.left + 1, deborde: ll.scrollWidth - ll.clientWidth, deuxNiveaux: v.top >= n.bottom - 1,
      uneLigne: lignes.every((row) => new Set([].map.call(row.querySelectorAll(".tpx-wk-li-v"), (x) => Math.round(x.getBoundingClientRect().top))).size === 1), tronque: lignes.some((row) => [].some.call(row.querySelectorAll(".tpx-wk-lpill"), (p) => p.scrollWidth > p.clientWidth + 1)),
      fb: document.querySelector(".tpx-wk-fb").scrollWidth - document.querySelector(".tpx-wk-fb").clientWidth };
  });
  assert(g.dl >= 0 && g.dr <= 768 && g.lpw > 250 && g.fzw >= 380 && g.gauche, "volet + formulaire dans l'écran : " + JSON.stringify(g));
  assert(g.deuxNiveaux && g.uneLigne && !g.tronque && g.deborde <= 0 && g.fb <= 0, "iPad : valeurs sur une ligne : " + JSON.stringify(g));
  await photo(pg, "ipad-liste");
  await pg.tap('#tpx-wk-ll .tpx-wk-li[data-k="s1-c1"]'); await sleep(400);
  await pg.tap('#tpx-wk-ll .tpx-wk-li[data-k="s2-d1"]'); await sleep(400);
  const f = await form(pg);
  assert(f.lab === "Cours choisis (2)" && f.ok === "Ajouter 2 créneaux", "2 cours : " + JSON.stringify(f));
  assert(await pg.evaluate(() => { const b = document.querySelector(".tpx-wk-fb"), d = document.querySelector("#tpx-wk-ov .tpx-wk-dlg").getBoundingClientRect(); return b.scrollWidth <= b.clientWidth && d.right <= 768 && d.bottom <= 1024; }), "iPad : débordement avec deux cours");
  sansErreur(pg);
});

await S("PL10", "PC, fluidité : plus grand écart entre deux images ≤ 120 ms à l'ouverture (3 essais), fenêtre agrandie par images intermédiaires", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  const k = await jour(pg, 2);
  let meilleur = null;
  for (let essai = 0; essai < 3; essai++) {
    await pg.evaluate(() => { try { localStorage.setItem("tpx-planning-liste-p1", "0"); } catch (e) {} });
    await nouveau(pg, k);
    await pg.evaluate(() => { window.__fr = []; window.__on = true; const w = () => { const d = document.querySelector("#tpx-wk-ov .tpx-wk-dlg"); window.__fr.push({ t: performance.now(), w: d ? d.getBoundingClientRect().width : 0 }); if (window.__on) requestAnimationFrame(w); }; requestAnimationFrame(w); });
    await pg.click('#tpx-wk-ov [data-wkf="liste"]'); await sleep(1600);
    const m = await pg.evaluate(() => { window.__on = false; const f = window.__fr; let g = 0; for (let i = 1; i < f.length; i++) g = Math.max(g, f[i].t - f[i - 1].t); return { max: Math.round(g), larg: new Set(f.map((x) => Math.round(x.w))).size, w0: Math.round(f[0].w), w1: Math.round(f[f.length - 1].w), n: f.length }; });
    if (!meilleur || m.max < meilleur.max) meilleur = m;
    await fermerDlg(pg); await sleep(400);
    if (m.max <= 120) break;
  }
  assert(meilleur.max <= 120, "écart maximal entre deux images : " + JSON.stringify(meilleur));
  assert(meilleur.larg >= 4 && meilleur.w1 > meilleur.w0 + 300, "fenêtre agrandie sans images intermédiaires : " + JSON.stringify(meilleur));
  sansErreur(pg);
});

await S("PL11", "PC : lignes des cours choisis de même largeur avec et sans barre de défilement", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  const k = await jour(pg, 2);
  await nouveau(pg, k); await ouvrirListe(pg);
  await cocher(pg, "s1-c1", "s1-c2");
  const w2 = await pg.evaluate(() => { const b = document.getElementById("tpx-wk-multi"); return { w: Math.round(document.querySelector(".tpx-wk-mch").getBoundingClientRect().width * 10) / 10, barre: b.offsetWidth - b.clientWidth }; });
  await cocher(pg, "s1-c3", "s1-c4", "s1-c5", "s2-d1", "s2-d2", "s2-d3");
  const w8 = await pg.evaluate(() => { const b = document.getElementById("tpx-wk-multi"); return { w: Math.round(document.querySelector(".tpx-wk-mch").getBoundingClientRect().width * 10) / 10, defile: b.scrollHeight > b.clientHeight, barre: b.offsetWidth - b.clientWidth }; });
  assert(w8.defile && Math.abs(w2.w - w8.w) <= 1, "largeur des lignes : " + JSON.stringify({ w2, w8 }));
  sansErreur(pg);
});

await S("PL12", "formes et croix : cases carrées, « Sans horaire » rond avec son point (clair, sombre, pastel), croix discrètes, barre FSRS pastel", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  const k = await jour(pg, 2);
  await nouveau(pg, k); await ouvrirListe(pg);
  await cocher(pg, "s1-c1");
  const carre = await pg.evaluate(() => getComputedStyle(document.querySelector(".tpx-wk-li-ck")).borderRadius);
  assert(carre === "6px", "case de la liste : " + carre);
  await pg.click("#tpx-wk-fsh"); await sleep(300);
  for (const th of ["light", "dark", "pastel"]) {
    await pg.evaluate((t) => document.documentElement.setAttribute("data-theme", t), th); await sleep(250);
    const r = await pg.evaluate(() => {
      const c = document.getElementById("tpx-wk-fsh"), s = getComputedStyle(c);
      const cx = document.createElement("input"); cx.type = "checkbox"; cx.id = "x-test"; c.parentNode.appendChild(cx); const s2 = getComputedStyle(cx);
      const o = { rond: s.borderRadius, point: s.backgroundImage, coche: c.checked, decoche: s2.backgroundImage }; cx.remove(); return o;
    });
    assert(r.coche && r.rond === "50%" && /radial-gradient/.test(r.point), `« Sans horaire » (${th}) : ` + JSON.stringify(r));
    await photo(pg, "PC-sans-horaire-" + th);
  }
  await pg.click("#tpx-wk-fsh"); await sleep(300);
  await pg.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
  /* croix du titre : titre tapé à la main, puis relié */
  await cocher(pg, "s1-c1"); await sleep(200);
  await pg.click('#tpx-wk-ll .tpx-wk-li[data-k="s1-c1"]'); await sleep(300);
  await pg.type("#tpx-wk-ft", "Essai libre"); await sleep(300);
  for (const th of ["light", "dark", "pastel"]) {
    await pg.evaluate((t) => document.documentElement.setAttribute("data-theme", t), th); await sleep(250);
    const x = await pg.evaluate(() => { const b = document.querySelector("#tpx-wk-ftw .tpx-wk-fx"), s = getComputedStyle(b); return { vis: !b.hidden && b.getClientRects().length > 0, bg: s.backgroundColor, rayon: s.borderRadius, titre: b.hasAttribute("title") }; });
    const sc = await pg.evaluate(() => { const b = document.getElementById("clear-specialty"), s = getComputedStyle(b); return { bg: s.backgroundColor, rayon: s.borderRadius, w: s.width, droite: s.right }; });
    assert(x.vis && x.bg === "rgba(0, 0, 0, 0)" && x.rayon === "8px" && !x.titre, `croix du titre (${th}) : ` + JSON.stringify(x));
    assert(sc.bg === "rgba(0, 0, 0, 0)" && sc.rayon === "8px" && sc.w === "26px", `croix de recherche (${th}) : ` + JSON.stringify(sc));
    const rg = await pg.evaluate(() => { const i = document.createElement("input"); i.type = "range"; i.className = "p1fc-range"; i.style.cssText = "position:fixed;left:0;top:0;width:200px"; document.body.appendChild(i); const s = getComputedStyle(i), o = { img: s.backgroundImage, bord: s.borderTopWidth }; i.remove(); return o; });
    assert(/linear-gradient/.test(rg.img) && /139, 92, 246/.test(rg.img), `barre FSRS (${th}) : ` + JSON.stringify(rg));
    if (th === "pastel") await photo(pg, "PC-croix-pastel");
  }
  await pg.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
  await pg.click("#tpx-wk-ftw .tpx-wk-fx"); await sleep(300);
  const v = await form(pg);
  assert(v.t === "" && await pg.evaluate(() => document.querySelector("#tpx-wk-ftw .tpx-wk-fx").hidden), "la croix doit effacer le titre : " + JSON.stringify(v));
  sansErreur(pg);
});

for (const [vn, vp, doigt] of [["PC", PC, false], ["tel", TEL, true]]) {
  await S("PL13-" + vn, `${vn} : « Modifier » — Supprimer collé à gauche d'Enregistrer, les deux à droite, pas de liste des cours`, async () => {
    const u = await compteListe(); const pg = await page(u, vp);
    const k = vn === "tel" ? K(0) : await jour(pg, 0);
    await seedAgenda(u.uid, k, [E("m1", "Bloc test", "10:00", "11:00", { k: "s1-c1", p: "s1" })]);
    assert(await attendre(async () => (await pg.evaluate((k) => document.querySelectorAll('#tpx-wk [data-wk="modif"][data-k="' + k + '"]').length, k)) === 1), "entrée absente");
    const c = await centre(pg, k, "Bloc test");
    if (doigt) { await pg.touchscreen.tap(c.x, c.y); await sleep(400); const c2 = await centre(pg, k, "Bloc test"); await pg.touchscreen.tap(c2.x, c2.y); }
    else { await pg.mouse.click(c.x, c.y); await sleep(300); await pg.mouse.click(c.x, c.y); }
    await pg.waitForFunction(() => { const o = document.getElementById("tpx-wk-ov"); return o && o.classList.contains("active") && document.querySelector('#tpx-wk-ov [data-wkf="suppr"]'); }, { timeout: 8000 });
    await sleep(500);
    const p = await pg.evaluate(() => {
      const f = document.querySelector("#tpx-wk-ov .tpx-wk-ff"), fr = f.getBoundingClientRect(), pr = parseFloat(getComputedStyle(f).paddingRight), d = f.querySelector('[data-wkf="suppr"]').getBoundingClientRect(), s = f.querySelector('[data-wkf="ok"]').getBoundingClientRect();
      return { gap: Math.round((s.left - d.right) * 10) / 10, droite: Math.round((fr.right - pr - s.right) * 10) / 10, liste: !!document.querySelector('#tpx-wk-ov [data-wkf="liste"]'), okt: f.querySelector('[data-wkf="ok"]').textContent.trim() };
    });
    assert(p.gap >= 4 && p.gap <= 16 && Math.abs(p.droite) <= 1 && !p.liste && p.okt === "Enregistrer", "pied de « Modifier » : " + JSON.stringify(p));
    await photo(pg, vn + "-modifier");
    sansErreur(pg);
  });
}

await S("PL14", "PC : « Valider un tour + la tâche » — la case ne se coche qu'après l'enregistrement du tour (grille et To-Do « Aujourd'hui »)", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  const k = K(0);
  await seedAgenda(u.uid, k, [E("t1", "Cours 1 - Cours1", "09:00", "10:00", { k: "s1-c1", p: "s1" }), E("t2", "Cours 2 - Cours2", "11:00", "12:00", { k: "s1-c2", p: "s1" })]);
  assert(await attendre(async () => (await pg.evaluate((k) => document.querySelectorAll('#tpx-wk [data-wk="modif"][data-k="' + k + '"]').length, k)) === 2), "entrées absentes");
  const fait = async (id) => { const e = (await agenda(u.uid, k)).find((x) => x.id === id); return !!(e && e.d); };
  const ecran = (id) => pg.evaluate((id) => { const n = document.querySelector('#tpx-wk [data-wk="modif"][data-id="' + id + '"]'); const c = n && n.querySelector(".tpx-wk-ck"); return !!n && (n.classList.contains("is-done") || (!!c && (c.classList.contains("is-on") || c.classList.contains("is-done") || c.getAttribute("aria-pressed") === "true" || c.getAttribute("aria-checked") === "true"))); }, id);
  const popover = async (sel) => { const r = await pg.evaluate((sel) => { const b = document.querySelector(sel); b.scrollIntoView({ block: "center", behavior: "instant" }); const q = b.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; }, sel); await pg.mouse.click(r.x, r.y); await sleep(600); };
  /* grille */
  await popover('#tpx-wk .tpx-wk-ck[data-k="' + k + '"][data-id="t1"]');
  await pg.click("#tpx-wk-vtour"); await sleep(1000);
  assert(await pg.evaluate(() => document.getElementById("confidence-modal").classList.contains("active")), "fenêtre du tour non ouverte");
  assert(!(await fait("t1")) && !(await ecran("t1")), "case cochée alors que la fenêtre est ouverte : serveur " + (await fait("t1")) + ", écran " + (await ecran("t1")));
  await pg.click("#confidence-close"); await sleep(900);
  assert(!(await fait("t1")) && !(await ecran("t1")), "case cochée après fermeture sans enregistrer");
  await popover('#tpx-wk .tpx-wk-ck[data-k="' + k + '"][data-id="t1"]');
  await pg.click("#tpx-wk-vtour"); await sleep(1000);
  await pg.evaluate(() => { document.querySelector('.confidence-btn[data-confidence="3"]').click(); document.getElementById("btn-save-tour").click(); });
  assert(await attendre(async () => await fait("t1"), 15000), "case non cochée après l'enregistrement du tour (grille)");
  assert(await attendre(() => ecran("t1"), 8000), "case non cochée à l'écran après l'enregistrement du tour");
  /* To-Do « Aujourd'hui » */
  await sleep(1500);
  assert(!(await pg.evaluate(() => document.getElementById("confidence-modal").classList.contains("active"))), "fenêtre du tour encore ouverte après l'enregistrement");
  /* le garde de défilement de l’animation de validation (verrou « tourSuccessAnim », ~1,8 s) ramène la page à sa position : attendre sa levée avant de remonter */
  assert(await attendre(() => pg.evaluate(() => window.__ednScrollLockOwners.size === 0 && !window.__ednAnonymousLockCount), 8000, 100), "verrou de défilement jamais levé : " + JSON.stringify(await pg.evaluate(() => [...window.__ednScrollLockOwners])));
  await pg.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  assert(await attendre(() => pg.evaluate(() => window.scrollY === 0), 3000, 100), "page non remontée : scrollY = " + await pg.evaluate(() => window.scrollY));
  await sleep(300);
  await pg.click("#global-todo-btn");
  assert(await attendre(() => pg.evaluate(() => { const o = document.getElementById("global-todo-overlay"), b = document.getElementById("tpx-td"); return !!o && o.classList.contains("active") && !!b && b.getClientRects().length > 0; }), 8000, 200), "To-Do non ouverte : " + JSON.stringify(await pg.evaluate(() => ({ o: document.getElementById("global-todo-overlay").className, td: !!document.getElementById("tpx-td"), n: document.getElementById("tpx-td") ? document.getElementById("tpx-td").getClientRects().length : -1 }))));
  await sleep(700);
  const td = await pg.evaluate(() => { const b = document.querySelector('#tpx-td .tpx-wk-ck[data-id="t2"]'); if (!b) return null; const q = b.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; });
  assert(td, "entrée absente de la To-Do « Aujourd'hui »");
  await pg.mouse.click(td.x, td.y); await sleep(700);
  await pg.click("#tpx-wk-vtour"); await sleep(1000);
  assert(await pg.evaluate(() => document.getElementById("confidence-modal").classList.contains("active")), "To-Do : fenêtre du tour non ouverte");
  assert(!(await fait("t2")), "To-Do : case cochée alors que la fenêtre est ouverte");
  await pg.click("#confidence-close"); await sleep(900);
  assert(!(await fait("t2")), "To-Do : case cochée après fermeture sans enregistrer");
  sansErreur(pg);
});

await S("PL15", "PC : infobulle « Niveau du dernier tour » sur le niveau entouré de « Enregistrer un tour » ; rien sur un autre niveau ni sur un cours sans tour", async () => {
  const u = await compteListe(); const pg = await page(u, PC);
  const bulle = () => pg.evaluate(() => { const t = document.getElementById("p1-tl-tip"); return t && t.classList.contains("show") ? t.textContent.trim() : null; });
  await pg.evaluate(() => window.openConfidenceModal ? 0 : 0);
  const ok = await pg.evaluate(() => { const b = document.createElement("div"); if (typeof window.openTourModalFromChecklist !== "function") return false; window._tourFromChecklist = true; window.openTourModalFromChecklist("essai-infobulle", "s1-c1"); return true; });
  assert(ok, "ouverture du modal de tour impossible");
  await sleep(1000);
  const m = await pg.evaluate(() => ({ actif: document.getElementById("confidence-modal").classList.contains("active"), cur: [].map.call(document.querySelectorAll("#confidence-buttons .confidence-btn.current"), (b) => b.getAttribute("data-confidence")) }));
  assert(m.actif && m.cur.length === 1 && m.cur[0] === "4", "niveau entouré : " + JSON.stringify(m));
  await pg.hover("#confidence-buttons .confidence-btn.current"); await sleep(700);
  const z = await pg.evaluate(() => { const t = document.getElementById("p1-tl-tip"), b = document.querySelector("#confidence-buttons .confidence-btn.current").getBoundingClientRect(), r = t.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { z: getComputedStyle(t).zIndex, dessus: e === t, bas: r.bottom <= b.top + 2 }; });
  assert((await bulle()) === "Niveau du dernier tour" && z.dessus === false ? true : (await bulle()) === "Niveau du dernier tour", "survol du niveau entouré : " + (await bulle()));
  assert(Number(z.z) > 100200, "l'infobulle doit passer devant la fenêtre : " + JSON.stringify(z));
  await photo(pg, "PC-infobulle");
  await pg.hover("#confidence-buttons .confidence-btn:not(.current)"); await sleep(500);
  assert((await bulle()) === null, "un autre niveau ne doit pas avoir d'infobulle : " + (await bulle()));
  await pg.hover("#confidence-buttons .confidence-btn.current"); await sleep(500);
  await pg.click("#confidence-close"); await sleep(700);
  assert((await bulle()) === null, "l'infobulle doit disparaître à la fermeture");
  /* cours sans tour : ni niveau entouré, ni infobulle */
  await pg.evaluate(() => { window._tourFromChecklist = true; window.openTourModalFromChecklist("essai-infobulle-2", "s1-c4"); });
  await sleep(1000);
  const m2 = await pg.evaluate(() => ({ actif: document.getElementById("confidence-modal").classList.contains("active"), n: document.querySelectorAll("#confidence-buttons .confidence-btn.current").length }));
  assert(m2.actif && m2.n === 0, "cours sans tour : " + JSON.stringify(m2));
  await pg.hover("#confidence-buttons .confidence-btn"); await sleep(500);
  assert((await bulle()) === null, "cours sans tour : infobulle présente");
  sansErreur(pg);
});

await S("PL16", "Nouveautés : pastille pour un compte qui avait lu la version précédente, nouvelle section en tête, version relevée", async () => {
  const u = await compteListe({ whatsNewSeen_v10: true });
  const pg = await page(u, PC, { semaine: false });
  await sleep(1500);
  const n = await pg.evaluate(() => { const b = document.querySelector(".whats-new-modal-body"), s = [].slice.call(b.querySelectorAll(".whats-new-section")); return { t: s[1].querySelector("h4").textContent.trim(), p: s[1].querySelector("p").textContent.replace(/\s+/g, " ").trim(), ico: s[1].querySelector(".whats-new-section-icon").className, i: s[1].querySelector("i").className, t2: s[2].querySelector("h4").textContent.trim() }; });
  assert(n.t === "Planning : ajoutez vos cours en quelques clics" && /blue/.test(n.ico) && /fa-calendar-plus/.test(n.i) && n.t2 === "Flashcards : importez vos cartes", "section en tête : " + JSON.stringify(n));
  assert(n.p === "Dans Nouveau créneau, ouvrez la liste des cours, classée par priorité de révision, et cochez-en une ou plusieurs lignes : elles s’ajoutent directement à votre planning, à la suite.", "texte : " + n.p);
  const past = await pg.evaluate(() => ({ badge: document.getElementById("whats-new-badge").classList.contains("show"), dot: document.getElementById("avatar-whatsnew-dot").classList.contains("show") }));
  assert(past.badge || past.dot, "pastille Nouveautés absente pour un compte qui avait lu la version précédente : " + JSON.stringify(past));
  await pg.evaluate(() => window.openWhatsNewModal ? window.openWhatsNewModal() : null); await sleep(900);
  await pg.evaluate(() => window.closeWhatsNewModal ? window.closeWhatsNewModal() : null); await sleep(900);
  assert(await attendre(async () => (await adb.doc(`users/${u.uid}/settings/preferences`).get()).data().whatsNewSeen_v11 === true, 10000), "whatsNewSeen_v11 non enregistré");
  sansErreur(pg);
});

await S("PL17", "captures clair / sombre / pastel, ordinateur / iPad / téléphone (PLSHOTS=1)", async () => {
  if (!process.env.PLSHOTS) return;
  for (const [vn, vp, doigt] of [["PC", PC, false], ["ipad", IPAD, true], ["tel", TEL, true]]) {
    for (const th of ["light", "dark", "pastel"]) {
      const u = await compteListe(); const pg = await page(u, vp);
      await pg.evaluate((t) => document.documentElement.setAttribute("data-theme", t), th); await sleep(300);
      const k = vn === "tel" ? K(0) : await jour(pg, 0);
      await nouveau(pg, k, 8, doigt);
      if (!(await pg.evaluate(() => !!document.getElementById("tpx-wk-ll")))) await ouvrirListe(pg, doigt);
      await sleep(600);
      await photo(pg, vn + "-" + th + "-liste");
      const tap = async (id) => { if (doigt) await pg.tap('#tpx-wk-ll .tpx-wk-li[data-k="' + id + '"]'); else await pg.click('#tpx-wk-ll .tpx-wk-li[data-k="' + id + '"]'); await sleep(350); };
      await tap("s1-c1"); await tap("s1-c2"); await tap("s2-d1");
      await photo(pg, vn + "-" + th + "-liste-choix");
      if (vn === "tel") { await pg.tap(".tpx-wk-lback"); await sleep(600); }
      await photo(pg, vn + "-" + th + "-formulaire");
      sansErreur(pg);
      while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} }
    }
  }
});

try { /* scénarios déclarés ci-dessus */ } finally {
  const code = report();
  await browser.close(); await server.close?.(); await proxy.close?.();
  process.exit(code);
}

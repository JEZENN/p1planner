/* Liste des flashcards (cahier d'erreurs et notes d'un cours) : statuts en cases (« 0 j », « 14 j », « Suspendue »),
   drapeau en case, en-tête de cours sans compteur, bouton Réviser identique au bouton du bandeau, survol sans déplacement,
   bandeau (à réviser / à jour / vide), pause des révisions. Thèmes clair / sombre / pastel, PC et téléphone.
   Vraie page + émulateurs. Lancer : node test/e2e/fc-liste.mjs [préfixes]   (FCSHOTS=1 : captures dans docs/captures-15-10/) */
import fs from "node:fs";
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
const minuit = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const DIR = "docs/captures-15-10";
const NB = " ";

/* cartes de la matière s1 ; nextReview à minuit + N jours + 10 h (pas d'arrondi) */
const carte = (o) => Object.assign({ speId: "s1", verso: "<p>R</p>", itemId: null, interval: 0, lastReview: iso(Date.now() - DAY), createdAt: iso(Date.now() - 9 * DAY), updatedAt: iso(Date.now()), source: "manuel" }, o);
const CINQ = () => {
  const m0 = minuit();
  return {
    k0: carte({ recto: "Carte due avec un intitulé suffisamment long pour être tronqué à droite de la ligne", interval: 3, nextReview: iso(Date.now() - 3600e3), flag: "corriger" }),
    k1: carte({ recto: "Carte pour demain", itemId: "c1", interval: 1, nextReview: iso(m0 + DAY + 10 * 3600e3), flag: "difficile" }),
    k2: carte({ recto: "Carte dans 14 jours", itemId: "c1", interval: 14, nextReview: iso(m0 + 14 * DAY + 10 * 3600e3) }),
    k3: carte({ recto: "Carte acquise", itemId: "c2", interval: 30, nextReview: iso(m0 + 41 * DAY + 10 * 3600e3), flag: "important" }),
    k4: carte({ recto: "Carte suspendue", itemId: "c2", interval: 5, nextReview: iso(m0 + 5 * DAY + 10 * 3600e3), suspended: true }),
  };
};

async function cahier({ vp = PC, cartes = {}, prefs = {} } = {}) {
  const u = await compte({ courses: 3, prefs });
  for (const [id, c] of Object.entries(cartes)) await adb.doc(`users/${u.uid}/flashcards/${id}`).set(c);
  const o = await ouvrir(browser, u, { vp, semaine: false }); OPEN.push(o.ctx);
  const { page } = o;
  await page.evaluate(() => window.openSpeErrModal("s1"));
  assert(await attendre(() => page.evaluate(() => !!document.querySelector("#speFlashView_manage .flash-due-banner-text")), 15000, 200), "liste des flashcards non affichée");
  await sleep(900);
  return { u, page };
}
const theme = async (page, t) => { await page.evaluate((x) => window.p1SetTheme(x, false), t); await sleep(450); };

/* mesures d'une liste (hôte : #speFlashView_manage ou #oicList) */
const mesure = (page, hote = "#speFlashView_manage") => page.evaluate((hote) => {
  const M = document.querySelector(hote), cs = (e) => getComputedStyle(e);
  const rows = [...M.querySelectorAll(".flash-list-row")].map((r) => {
    const s = r.querySelector(".flash-list-status"), f = r.querySelector(".p1fc-row-flag"), rr = r.getBoundingClientRect(), sr = s.getBoundingClientRect(), fr = f ? f.getBoundingClientRect() : null;
    const rec = r.querySelector(".flash-list-recto").getBoundingClientRect();
    return {
      t: r.querySelector(".flash-list-recto").textContent, cls: r.className, st: s.textContent.trim(), ic: (s.querySelector("i") || {}).className || "",
      sh: Math.round(sr.height * 10) / 10, sbg: cs(s).backgroundColor, sfg: cs(s).color, srad: cs(s).borderRadius,
      dyS: Math.round(((sr.top + sr.bottom) / 2 - (rr.top + rr.bottom) / 2) * 10) / 10,
      flag: f ? { cls: f.className, ic: !!f.querySelector("i.fa-flag"), w: Math.round(fr.width), h: Math.round(fr.height), bg: cs(f).backgroundColor, fg: cs(f.querySelector("i") || f).color, rad: cs(f).borderRadius,
        dy: Math.round(((fr.top + fr.bottom) / 2 - (rr.top + rr.bottom) / 2) * 10) / 10 } : null,
      over: sr.right <= rr.right + 0.5 && rec.right <= (fr ? fr.left : sr.left) + 0.5 && rec.width > 20,
    };
  });
  const top = M.querySelector(".flash-due-banner .flash-launch-session-btn");
  const g = [...M.querySelectorAll(".flash-group-header button")];
  const look = (b) => (b ? { bg: cs(b).backgroundImage + "|" + cs(b).backgroundColor, fg: cs(b).color, rad: cs(b).borderRadius, fw: cs(b).fontWeight, ic: !!b.querySelector(".fa-bolt") } : null);
  const bt = M.querySelector(".flash-due-banner-text"), ic = bt && bt.querySelector(".tpx-fcb-ic");
  return {
    rows, counts: M.querySelectorAll(".flash-item-group-count, .flash-group-count").length, top: look(top), groups: g.map(look), gtxt: g.map((b) => b.textContent.trim()),
    gclick: g.map((b) => /_flashStartGroup\(/.test(b.getAttribute("onclick") || "")), garia: g.map((b) => b.getAttribute("aria-label")), gtitle: g.filter((b) => b.hasAttribute("title") || b.hasAttribute("data-tooltip")).length,
    ban: bt ? { txt: bt.innerText.replace(/\s+/g, " ").trim(), t: (bt.querySelector(".tpx-fcb-t") || {}).textContent, s: (bt.querySelector(".tpx-fcb-s") || {}).textContent || "", ic: ic ? ic.className : "", w: ic ? Math.round(ic.getBoundingClientRect().width) : 0, bg: ic ? cs(ic).backgroundColor : "", old: !!bt.querySelector(".flash-uptodate-check") } : null,
    hsc: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  };
}, hote);

async function capture(page, nom, hote = "#speFlashView_manage") {
  if (!process.env.FCSHOTS) return;
  const r = await page.evaluate((h) => { const M = document.querySelector(h); M.scrollTop = 0; const p = M.closest(".notes-info-panel") || M, b = p.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: Math.min(b.height, 760), ok: b.left >= 0 && b.right <= innerWidth + 1 && b.top < innerHeight }; }, hote);
  if (!r.ok || r.w < 50 || r.h < 50) { await page.screenshot({ path: `${DIR}/fc-liste-${nom}.png` }); return; }
  await page.screenshot({ path: `${DIR}/fc-liste-${nom}.png`, clip: { x: Math.max(0, r.x), y: Math.max(0, r.y), width: r.w, height: r.h } });
}
const sansErreur = (page) => assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
const transparent = (c) => /rgba\(0, 0, 0, 0\)|transparent/.test(c);

/* textes, cases, drapeaux, en-têtes : vérifications communes PC / téléphone */
function verifierListe(m, ou) {
  const by = (t) => m.rows.find((r) => r.t === t) || {};
  const due = m.rows.find((r) => /^Carte due/.test(r.t)) || {};
  assert(due.st === "0" + NB + "j" && by("Carte pour demain").st === "1" + NB + "j" && by("Carte dans 14 jours").st === "14" + NB + "j" && by("Carte acquise").st === "41" + NB + "j" && by("Carte suspendue").st === "Suspendue"
    && m.rows.every((r) => !/dans|demain|aujourd|acquise|su \(/i.test(r.st)), ou + " textes des statuts : " + JSON.stringify(m.rows.map((r) => r.st)));
  assert(/fa-bolt/.test(due.ic) && /fa-clock/.test(by("Carte pour demain").ic) && /fa-circle-check/.test(by("Carte acquise").ic) && /fa-pause/.test(by("Carte suspendue").ic), ou + " icônes : " + JSON.stringify(m.rows.map((r) => r.ic)));
  assert(m.rows.every((r) => r.sh === 24 && r.srad === "6px" && !transparent(r.sbg) && Math.abs(r.dyS) <= 1), ou + " cases de statut : " + JSON.stringify(m.rows.map((r) => [r.st, r.sh, r.srad, r.sbg, r.dyS])));
  const fl = m.rows.filter((r) => r.flag).map((r) => r.flag);
  assert(fl.length === 3 && fl.every((f) => f.ic && f.w === 24 && f.h === 24 && f.rad === "6px" && !transparent(f.bg) && Math.abs(f.dy) <= 1) && new Set(fl.map((f) => f.fg)).size === 3, ou + " drapeaux : " + JSON.stringify(fl));
  assert(m.rows.every((r) => r.over), ou + " texte sous le drapeau ou le statut : " + JSON.stringify(m.rows.map((r) => [r.t, r.over])));
  assert(m.counts === 0 && m.groups.length === 3, ou + " compteurs / groupes : " + JSON.stringify({ counts: m.counts, g: m.groups.length }));
  assert(m.top && m.groups.every((g) => g.bg === m.top.bg && g.fg === m.top.fg && g.rad === m.top.rad && g.fw === m.top.fw && g.ic) && m.gtxt.every((t) => t === "Réviser") && m.gclick.every(Boolean) && m.gtitle === 0,
    ou + " boutons des groupes : " + JSON.stringify({ top: m.top, g: m.groups, t: m.gtxt, c: m.gclick, title: m.gtitle }));
  assert(m.garia.includes("Réviser les 2 cartes de ce groupe") && m.garia.includes("Réviser les 1 carte de ce groupe"), ou + " aria-label : " + JSON.stringify(m.garia));
  assert(m.ban && /^1 carte à réviser$/.test(m.ban.txt) && /is-due/.test(m.ban.ic) && m.ban.w === 34 && !m.ban.old, ou + " bandeau : " + JSON.stringify(m.ban));
}

try {
await S("FL1", "PC : « 0 j » / « 1 j » / « 14 j » / « 41 j » / « Suspendue » en cases 24 px, drapeaux en case, en-têtes sans compteur, bouton Réviser du bandeau, survol sans déplacement, 3 thèmes", async () => {
  const { page } = await cahier({ cartes: CINQ() });
  verifierListe(await mesure(page), "PC");
  /* survol : pas de déplacement, contour bleu clair, bordure gauche de statut inchangée */
  for (const cls of ["due", "soon", "known", "suspended"]) {
    const sel = `#speFlashView_manage .flash-list-row.${cls}`;
    const avant = await page.evaluate((s) => { const r = document.querySelector(s); r.scrollIntoView({ block: "center" }); return getComputedStyle(r).borderLeftColor; }, sel);
    await page.hover(sel); await sleep(400);
    const hv = await page.evaluate((s) => { const r = document.querySelector(s), c = getComputedStyle(r); return { tr: c.transform, bl: c.borderLeftColor, bt: c.borderTopColor, hov: r.matches(":hover") }; }, sel);
    assert(hv.hov && hv.tr === "none" && hv.bl === avant && hv.bt === "rgba(59, 130, 246, 0.45)", "survol " + cls + " : " + JSON.stringify({ avant, hv }));
    await page.mouse.move(5, 5); await sleep(250);
  }
  /* couleurs des cases (clair) */
  const m = await mesure(page), c = (t) => (m.rows.find((r) => r.t.startsWith(t)) || {});
  assert(c("Carte due").sbg === "rgb(254, 226, 226)" && c("Carte due").sfg === "rgb(185, 28, 28)" && c("Carte pour demain").sbg === "rgb(254, 243, 199)" && c("Carte acquise").sbg === "rgb(220, 252, 231)" && c("Carte suspendue").sbg === "rgb(241, 245, 249)", "couleurs : " + JSON.stringify(m.rows.map((r) => [r.st, r.sbg, r.sfg])));
  const fg = Object.fromEntries(m.rows.filter((r) => r.flag).map((r) => [r.flag.cls.replace("p1fc-row-flag f-", ""), r.flag.fg]));
  assert(fg.corriger === "rgb(220, 38, 38)" && fg.difficile === "rgb(217, 119, 6)" && fg.important === "rgb(22, 163, 74)", "couleurs des drapeaux : " + JSON.stringify(fg));
  await capture(page, "pc-light");
  for (const t of ["dark", "pastel"]) {
    await theme(page, t);
    const mt = await mesure(page);
    assert(mt.rows.every((r) => !transparent(r.sbg) && r.sh === 24) && mt.rows.filter((r) => r.flag).every((r) => !transparent(r.flag.bg)) && mt.groups.every((g) => g.bg === mt.top.bg && g.fg === mt.top.fg && g.rad === mt.top.rad && g.fw === mt.top.fw),
      t + " : " + JSON.stringify({ r: mt.rows.map((r) => r.sbg), g: mt.groups, top: mt.top }));
    if (t === "dark") assert((mt.rows.find((r) => r.cls.includes("due")) || {}).sbg === "rgba(239, 68, 68, 0.16)", "sombre : case « 0 j » " + JSON.stringify(mt.rows.map((r) => r.sbg)));
    if (t === "pastel") assert((mt.rows.find((r) => r.cls.includes("due")) || {}).sbg === "rgb(246, 227, 227)", "pastel : case « 0 j » " + JSON.stringify(mt.rows.map((r) => r.sbg)));
    await capture(page, "pc-" + t);
  }
  sansErreur(page);
});

await S("FL2", "bouton Réviser d'un cours : lance une session avec les seules cartes de ce cours", async () => {
  const { page } = await cahier({ cartes: CINQ() });
  const b = await page.evaluateHandle(() => [...document.querySelectorAll("#speFlashView_manage .flash-group-header button")].find((x) => x.getAttribute("aria-label") === "Réviser les 2 cartes de ce groupe" && /'c1'/.test(x.getAttribute("onclick"))));
  assert(b.asElement(), "bouton du cours 1 introuvable");
  await page.evaluate((x) => x.scrollIntoView({ block: "center" }), b); await b.asElement().click();
  assert(await attendre(() => page.evaluate(() => { const o = document.getElementById("flashSessionOverlay"); return !!(o && o.classList.contains("active")); }), 6000, 150), "session non lancée");
  await sleep(600);
  const txt = await page.evaluate(() => document.getElementById("flashSessionOverlay").innerText);
  assert(/Carte pour demain|Carte dans 14 jours/.test(txt) && !/Carte acquise|Carte due/.test(txt), "session : " + txt.slice(0, 300));
  sansErreur(page);
});

await S("FL3", "téléphone 390 : pas de défilement horizontal, cases sur la ligne, texte jamais sous le drapeau ou le statut ; clair et sombre", async () => {
  const { page } = await cahier({ vp: TEL, cartes: CINQ() });
  assert(await attendre(() => page.evaluate(() => { const b = document.querySelector("#speFlashView_manage .flash-due-banner"); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 50 && r.left >= 0 && r.right <= innerWidth + 1; }), 10000, 200), "bandeau hors écran");
  await sleep(500);
  const m = await mesure(page);
  assert(!m.hsc, "défilement horizontal");
  verifierListe(m, "téléphone");
  await capture(page, "tel-light"); await theme(page, "dark"); assert(!(await mesure(page)).hsc, "sombre : défilement horizontal"); await capture(page, "tel-dark");
  sansErreur(page);
});

await S("FL4", "bandeau « Vous êtes à jour » + « Prochaine révision demain » (case verte), puis compte vide « Commencez par créer une carte » (case grise)", async () => {
  const m0 = minuit();
  const { page } = await cahier({ cartes: {
    q1: carte({ recto: "Q1", interval: 2, nextReview: iso(m0 + DAY + 10 * 3600e3) }),
    q2: carte({ recto: "Q2", interval: 9, nextReview: iso(m0 + 6 * DAY + 10 * 3600e3) }),
    q3: carte({ recto: "Q3 suspendue, la plus proche", interval: 9, nextReview: iso(Date.now() - 3600e3), suspended: true }) } });
  let m = await mesure(page);
  assert(m.ban && m.ban.t === "Vous êtes à jour" && m.ban.s === "Prochaine révision demain" && /is-ok/.test(m.ban.ic) && m.ban.bg === "rgb(220, 252, 231)" && m.ban.w === 34 && !m.ban.old, "à jour : " + JSON.stringify(m.ban));
  await capture(page, "ajour-light");
  for (const [t, bg] of [["dark", "rgba(34, 197, 94, 0.16)"], ["pastel", "rgb(226, 239, 230)"]]) { await theme(page, t); m = await mesure(page); assert(m.ban.bg === bg, t + " : " + m.ban.bg); await capture(page, "ajour-" + t); }
  sansErreur(page);
  const v = await cahier();
  m = await mesure(v.page);
  assert(m.ban && m.ban.t === "Commencez par créer une carte" && m.ban.s === "" && /is-vide/.test(m.ban.ic) && m.ban.bg === "rgb(241, 245, 249)", "vide : " + JSON.stringify(m.ban));
  await capture(v.page, "vide");
  sansErreur(v.page);
});

await S("FL5", "« dans N jours » / « plus tard aujourd'hui » dans le bandeau", async () => {
  const m0 = minuit();
  const { page } = await cahier({ cartes: { q1: carte({ recto: "Q1", interval: 9, nextReview: iso(m0 + 6 * DAY + 10 * 3600e3) }) } });
  let m = await mesure(page);
  assert(m.ban.s === "Prochaine révision dans 6 jours", "6 jours : " + JSON.stringify(m.ban));
  /* « plus tard aujourd'hui » : daysUntil arrondit à la journée la plus proche (comme la référence), donc seulement
     pour une échéance encore à venir avant midi — vérifiable le matin uniquement */
  const cible = Date.now() + 20 * 60e3;
  if (cible < m0 + 11.5 * 3600e3) {
    const p = await cahier({ cartes: { q1: carte({ recto: "Q1", interval: 9, nextReview: iso(cible) }) } });
    m = await mesure(p.page);
    assert(m.ban.t === "Vous êtes à jour" && m.ban.s === "Prochaine révision plus tard aujourd'hui", "aujourd'hui : " + JSON.stringify(m.ban));
  } else console.log("    (FL5 : « plus tard aujourd'hui » NON vérifié, lancé après 11 h 10)");
  sansErreur(page);
});

await S("FL6", "pause des révisions : une carte échue affiche « En pause » (icône pause) dans une case orange", async () => {
  const { page } = await cahier({ cartes: CINQ(), prefs: { flashSettings: { pauseSince: iso(Date.now() - DAY) } } });
  assert(await page.evaluate(() => window.p1FlashPause && window.p1FlashPause.isPaused()), "pause non active");
  const m = await mesure(page), d = m.rows.find((r) => /^Carte due/.test(r.t));
  assert(d && d.st === "En pause" && /fa-pause/.test(d.ic) && d.sbg === "rgb(254, 243, 199)" && d.sh === 24, "carte en pause : " + JSON.stringify(d));
  sansErreur(page);
});

await S("FL7", "notes d'un cours : mêmes cases, mêmes drapeaux, même bandeau ; vide « Aucune flashcard pour ce cours »", async () => {
  const { u, page } = await cahier({ cartes: CINQ() });
  await page.evaluate(() => window.closeSpeErrModal()); await sleep(900);
  await page.evaluate(() => window.openNotesModal(1, "s1", "c1", "Cours1"));
  assert(await attendre(() => page.evaluate(() => document.querySelectorAll("#oicList .flash-list-row").length === 2), 12000, 200), "liste des notes non affichée");
  await sleep(600);
  const m = await mesure(page, "#oicList");
  assert(m.rows.map((r) => r.st).join("|") === "1" + NB + "j|14" + NB + "j" && m.rows.every((r) => r.sh === 24 && r.srad === "6px" && !transparent(r.sbg) && Math.abs(r.dyS) <= 1 && r.over), "statuts des notes : " + JSON.stringify(m.rows));
  const f = m.rows.find((r) => r.flag);
  assert(f && f.flag.ic && f.flag.w === 24 && f.flag.bg === "rgb(254, 243, 199)", "drapeau des notes : " + JSON.stringify(f));
  assert(m.ban && m.ban.t === "Vous êtes à jour" && m.ban.s === "Prochaine révision demain" && m.ban.w === 34 && !m.ban.old, "bandeau des notes : " + JSON.stringify(m.ban));
  const sel = "#oicList .flash-list-row.soon";
  const avant = await page.evaluate((s) => { const r = document.querySelector(s); r.scrollIntoView({ block: "center" }); return getComputedStyle(r).borderLeftColor; }, sel);
  await page.hover(sel); await sleep(400);
  const hv = await page.evaluate((s) => { const c = getComputedStyle(document.querySelector(s)); return { tr: c.transform, bl: c.borderLeftColor }; }, sel);
  assert(hv.tr === "none" && hv.bl === avant, "survol dans les notes : " + JSON.stringify({ avant, hv }));
  await page.mouse.move(5, 5); await sleep(250);
  await capture(page, "notes-light", "#oicList");
  await theme(page, "dark"); await capture(page, "notes-dark", "#oicList"); await theme(page, "light");
  /* cours sans carte */
  await page.evaluate(() => (0, eval)("closeNotesModal")()); await sleep(900);
  await page.evaluate(() => window.openNotesModal(3, "s1", "c3", "Cours3"));
  assert(await attendre(() => page.evaluate(() => /Aucune flashcard pour ce cours/.test((document.querySelector("#oicList .tpx-fcb-t") || {}).textContent || "")), 12000, 200), "bandeau vide des notes");
  const v = await mesure(page, "#oicList");
  assert(/is-vide/.test(v.ban.ic) && v.ban.w === 34, "bandeau vide : " + JSON.stringify(v.ban));
  sansErreur(page);
  void u;
});

} finally {
  const code = report();
  await browser.close(); await server.close?.(); await proxy.close?.();
  process.exit(code);
}

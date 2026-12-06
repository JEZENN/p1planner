/* Import de flashcards : cahier d'erreurs → panneau Flashcards → « Importer » (vraie page + émulateurs, vrais clics).
   FI1-3 bouton, fenêtre, fichiers (bons, mélangés, refusés), import réel (serveur), panneau rafraîchi
   FI4 doublons            FI5 texte piégé jamais exécuté      FI6 prompt IA, « Copié », en-tête, « Voir le prompt »
   FI9 Anki + Quizlet      FI10 séparateurs, « Autre… », texte collé
   FI11 liste des fichiers, menus du site au clavier, sélection relâchée sur le fond (import, cahier, notes d'un cours)
   FI12 1 005 cartes : 1 000 puis les 5 suivantes, lots comptés     FI13 coupure réseau pendant l'import, mode hors ligne
   FI7 téléphone et thème sombre      FI8 lecture seule      DS en-têtes collants et défilement      FE fenêtre de carte
   Lancer : node test/e2e/fc-import.mjs [préfixes] */
import "./env-e2e.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, scenario, report, assert, adb, proxyMode } from "./lib.mjs";
import { compte, ouvrir, sleep, pc, tel, attendre } from "./semaine-lib.mjs";

const only = process.argv.slice(2);
const want = (id) => only.length === 0 || only.some((p) => id.startsWith(p));
const OPEN = [];
const S = (id, title, fn) => (want(id) ? scenario(`${id} ${title}`, async () => { try { return await fn(); } finally { await proxyMode("up").catch(() => {}); while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} } } }) : null);
const server = await startServer(), proxy = await startProxy(), browser = await launch();
const FIC = path.join(os.tmpdir(), "p1-fci-fichiers"); fs.mkdirSync(FIC, { recursive: true });
const ecrire = (n, c) => fs.writeFileSync(path.join(FIC, n), c);

/* compte (matière s1 « MatiereE2E », cours c1…cN numérotés 1…N), cahier d'erreurs ouvert */
async function cahier({ vp = pc(1366), courses = 12, theme = null, avant = null } = {}) {
  const u = await compte({ courses, prefs: theme ? { theme } : {} });
  if (avant) await avant(u);
  const o = await ouvrir(browser, u, { vp, semaine: false }); OPEN.push(o.ctx);
  const { page } = o;
  page.on("dialog", (d) => { page.__errors.push("dialog : " + d.message()); d.dismiss().catch(() => {}); });
  await page.evaluate(() => window.openSpeErrModal("s1")); await sleep(1500);
  return { u, page };
}
const etat = (page) => page.evaluate(() => window.TpxFcImport.etat());
const serveur = async (uid) => (await adb.collection(`users/${uid}/flashcards`).get()).docs.map((d) => Object.assign({ id: d.id }, d.data()));
const ouverte = (page) => page.evaluate(() => { const o = document.getElementById("tpx-fci"); return !!(o && o.classList.contains("is-on")); });
async function importer(page) {
  await page.evaluate(() => document.querySelector("#speFlashPanel .tpx-fci-open").scrollIntoView({ block: "center" }));
  await page.click("#speFlashPanel .tpx-fci-open");
  assert(await attendre(() => ouverte(page), 5000, 100), "fenêtre d'import non ouverte");
  await sleep(350);
}
async function deposer(page, noms) { const inp = await page.$("#tpx-fci-in"); await inp.uploadFile(...noms.map((n) => path.join(FIC, n))); await sleep(1000); }
async function choisirDd(page, id, v) {
  await page.click("#" + id); await sleep(300);
  const h = await page.evaluateHandle((v) => [...document.querySelectorAll(".tpx-fci-menu .tpx-fci-opt")].find((o) => o.getAttribute("data-v") === v) || null, v);
  const el = h.asElement(); if (!el) throw new Error("option introuvable : " + v);
  await el.click(); await sleep(450);
}
const fini = (page, ms = 30000) => attendre(() => page.evaluate(() => (window.TpxFcImport.etat() || {}).etat === "fini"), ms, 200);
const sansErreur = (page) => assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));

/* ── fichiers de test ── */
ecrire("bon.txt", "﻿COURS: 1\nRECTO: Première question ?\nVERSO: Première réponse\nDRAPEAU: important\n---\n" +
  "cours: Cours 2\nrecto: Deuxième question\nverso: Réponse sur\nplusieurs lignes\n---\n\nCOURS: 03\nRECTO: Troisième\nVERSO: Réponse 3\nDRAPEAU: À corriger\n");
ecrire("mixte.txt", "COURS: 1\nRECTO: Bonne carte du fichier mixte\nVERSO: Oui\n---\nCOURS: 99999\nRECTO: Cours inconnu\nVERSO: x\n---\nCOURS: 1\nRECTO: Sans verso\n---\n" +
  "COURS: 1\nRECTO: Drapeau faux\nVERSO: x\nDRAPEAU: urgent\n---\nUne ligne hors format\nCOURS: 1\nRECTO: q\nVERSO: r\n---\nCOURS: 1\nRECTO: " + "x".repeat(501) + "\nVERSO: trop long\n");
ecrire("cours.pdf", "%PDF-1.4 faux");
ecrire("deguise.txt", "%PDF-1.4\nCOURS: 1\n");
fs.writeFileSync(path.join(FIC, "binaire.txt"), Buffer.from([67, 79, 85, 82, 83, 58, 0, 1, 2, 3]));
fs.writeFileSync(path.join(FIC, "latin1.txt"), Buffer.from("COURS: 1\nRECTO: R\xe9ponse\nVERSO: x\n", "latin1"));
ecrire("vide.txt", "");
ecrire("piege.txt", "COURS: 1\nRECTO: <img src=x onerror=\"window.__fciXSS=1\"> balise\nVERSO: <script>window.__fciXSS=2</script> & < >\n");
const T = "\t";
ecrire("anki-export.txt", "#separator:tab\n#html:true\n#guid column:1\n#notetype column:2\n#deck column:3\n#tags column:6\n" +
  ["g1", "Basic", "Mon paquet", "<b>Recto Anki 1</b>", "Verso<br>sur deux lignes", "cours1 important"].join(T) + "\n" +
  ["g2", "Basic", "Mon paquet", '"Recto ""cité"" 2"', '"Verso avec' + T + 'tab\net saut"', ""].join(T) + "\n" +
  ["g3", "Basic", "Mon paquet", 'Recto 3 <img src="x.jpg">', "Verso&nbsp;3", ""].join(T) + "\n" +
  ["g4", "Basic", "Mon paquet", "Seul recto"].join(T) + "\n");
ecrire("quizlet.txt", "Terme Q1" + T + "Définition Q1\nTerme Q2" + T + "Définition Q2\n");
ecrire("paquet.apkg", "PK\u0003\u0004faux");
ecrire("ankipro.txt", "Quelle est la cause ? Vraiment ?Réponse 1;Question 2?Réponse 2;Carte sans séparateur;\n");
ecrire("liste-a.txt", "A1?R1;A2?R2;");
ecrire("liste-b.txt", "B1 - R1\nB2 - R2\nB3 - R3\n");
{ let t = ""; for (let i = 1; i <= 1005; i++) t += "Question numéro " + i + " ?Réponse " + i + ";"; ecrire("mille.txt", t); }
ecrire("gros.txt", "Q?R;".repeat(270000));
{ let t = ""; for (let i = 1; i <= 30; i++) t += "Coupure " + i + " ?R" + i + ";"; ecrire("coupure.txt", t); }

try {
  await S("FI1-3", "PC : bouton, fenêtre, sections repliables, Échap, fichiers bons / mélangés / refusés, import réel, panneau rafraîchi", async () => {
    const { u, page } = await cahier();
    const btn = await page.evaluate(() => { const b = document.querySelector("#speFlashPanel .spe-flash-panel-header .tpx-fci-open"); if (!b) return null; const r = b.getBoundingClientRect(), ag = b.nextElementSibling; return { txt: b.textContent.trim(), vis: r.width > 0, ico: !!b.querySelector(".fa-file-import"), ag: ag && ag.classList.contains("flash-expand-btn"), autre: !!document.querySelector("#notesInfoPanel .tpx-fci-open") }; });
    assert(btn && btn.vis && btn.txt === "Importer" && btn.ico && btn.ag && !btn.autre, "bouton : " + JSON.stringify(btn));
    await importer(page);
    const t = await page.evaluate(() => ({ st: document.getElementById("tpx-fci-st").textContent, go: document.getElementById("tpx-fci-go").disabled, txtGo: document.getElementById("tpx-fci-go").textContent.trim(), sections: document.querySelectorAll("#tpx-fci .tpx-fci-s").length, plis: [...document.querySelectorAll("#tpx-fci .tpx-fci-tog")].map((b) => b.getAttribute("aria-expanded")).join(","), s4: document.getElementById("tpx-fci-s4").hidden, ou: !!document.querySelector("#tpx-fci .tpx-fci-ou"), ex: document.getElementById("tpx-fci-ex").textContent, annuler: /Annuler/.test(document.getElementById("tpx-fci-f").textContent), ph: document.getElementById("tpx-fci-tx").placeholder, focus: document.activeElement && document.activeElement.className }));
    assert(t.st === "MatiereE2E" && t.sections === 6 && t.plis === "false,false,false" && t.s4 && t.ou && t.go && t.txtGo === "Importer" && !t.annuler, "fenêtre : " + JSON.stringify(t));
    assert(/^COURS: 1\nRECTO: Votre question ici\nVERSO: Votre réponse ici\nDRAPEAU: important\n---\nCOURS: 2\n/.test(t.ex) && t.ph === "question?réponse;question?réponse; ou format P1Planner" && /tpx-fci-m/.test(t.focus), "exemple / texte / focus : " + JSON.stringify(t));
    const tog = '#tpx-fci [aria-controls="tpx-fci-c1"]';
    const h0 = await page.evaluate(() => document.getElementById("tpx-fci-c1").getBoundingClientRect().height);
    await page.click(tog);
    const mi = await page.evaluate(() => { const w = document.getElementById("tpx-fci-c1"); return w.getAnimations().filter((a) => a.transitionProperty === "grid-template-rows" && a.effect.getTiming().duration === 280).length; });
    await sleep(450);
    const p1 = await page.evaluate(() => { const w = document.getElementById("tpx-fci-c1"), a = document.getElementById("tpx-fci-c0"); return { h: w.getBoundingClientRect().height, inert: w.hasAttribute("inert"), exp: document.querySelector('#tpx-fci [aria-controls="tpx-fci-c1"]').getAttribute("aria-expanded"), titre: document.querySelector('#tpx-fci [aria-controls="tpx-fci-c1"]').textContent.trim(), anki: a.getBoundingClientRect().height, ankiInert: a.hasAttribute("inert") }; });
    await page.click(tog);
    await attendre(() => page.evaluate(() => document.getElementById("tpx-fci-c1").getBoundingClientRect().height < 2), 2000, 50);
    const p2 = await page.evaluate(() => { const w = document.getElementById("tpx-fci-c1"); return { h: w.getBoundingClientRect().height, inert: w.hasAttribute("inert") }; });
    assert(h0 < 2 && p1.h > 150 && mi === 1 && !p1.inert && p1.exp === "true" && p1.titre === "1Format des fichiers ?" && p1.anki < 2 && p1.ankiInert && p2.h < 2 && p2.inert, "section 1 : " + JSON.stringify({ h0, mi, p1, p2 }));
    await page.keyboard.press("Escape"); await sleep(400);
    assert(!(await ouverte(page)) && await page.evaluate(() => document.getElementById("speErrOverlay").classList.contains("active")), "Échap : l'import doit se fermer, le cahier rester ouvert");
    assert(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains("tpx-fci-open")), "focus non rendu au bouton « Importer »");
    /* fichiers */
    await importer(page);
    await deposer(page, ["bon.txt", "mixte.txt", "cours.pdf", "deguise.txt", "binaire.txt", "latin1.txt", "vide.txt"]);
    const e2 = await etat(page);
    assert(e2.cartes === 4 && e2.fichiers === 7, "4 cartes / 7 fichiers attendus : " + JSON.stringify(e2));
    const att = [["mixte.txt", /cours 99999 n’existe pas en MatiereE2E/], ["mixte.txt", /VERSO manquant/], ["mixte.txt", /DRAPEAU inconnu/], ["mixte.txt", /ne commence pas par COURS/], ["mixte.txt", /RECTO trop long/],
      ["cours.pdf", /sont acceptés \(PDF/], ["deguise.txt", /PDF renommé/], ["binaire.txt", /binaires/], ["latin1.txt", /UTF-8/], ["vide.txt", /vide/]];
    const manque = att.filter(([f, r]) => !e2.erreurs.some((x) => x.fichier === f && r.test(x.msg)));
    assert(!manque.length && e2.erreurs.length === 10 && e2.erreurs.filter((x) => x.fichier === "mixte.txt").every((x) => x.ligne > 0), "problèmes : " + JSON.stringify({ manque: manque.map((m) => m.join(" ")), e: e2.erreurs }));
    const ap = await page.evaluate(() => ({ txt: document.getElementById("tpx-fci-ap").innerText, go: document.getElementById("tpx-fci-go").textContent.trim(), dis: document.getElementById("tpx-fci-go").disabled }));
    assert(/4 cartes prêtes : cours 1 \(2\), cours 2 \(1\), cours 3 \(1\)/.test(ap.txt) && ap.go === "Importer 4 cartes" && !ap.dis && /7 FICHIERS LUS|7 fichiers lus/i.test(ap.txt), "aperçu : " + JSON.stringify(ap));
    /* import réel */
    const w0 = await page.evaluate(() => window._p1UnconfirmedWrites);
    await page.evaluate(() => { window.__pic = 0; window.__picT = setInterval(() => { window.__pic = Math.max(window.__pic, window._p1UnconfirmedWrites || 0); }, 5); });
    await page.click("#tpx-fci-go");
    assert(await fini(page), "import non terminé");
    const okTxt = await page.evaluate(() => { clearInterval(window.__picT); return document.getElementById("tpx-fci-b").innerText.trim(); });
    assert(okTxt === "4 cartes importées", "message de fin : " + okTxt);
    const pic = await page.evaluate(() => window.__pic), w1 = await page.evaluate(() => window._p1UnconfirmedWrites);
    assert(pic >= w0 + 1 && w1 === w0, "écriture groupée non comptée : " + JSON.stringify({ w0, pic, w1 }));
    const srv = await serveur(u.uid), par = {}; srv.forEach((c) => { par[c.recto] = c; });
    const c1 = par["Première question ?"], c2 = par["Deuxième question"], c3 = par["Troisième"];
    const champs = (c) => Object.keys(c).filter((k) => k !== "id").sort().join(",");
    assert(srv.length === 4 && srv.every((c) => c.speId === "s1" && c.source === "import" && c.interval === 0 && typeof c.nextReview === "string" && c.lastReview === null && typeof c.createdAt === "string" && c.updatedAt && typeof c.updatedAt.toDate === "function"), "serveur : " + JSON.stringify(srv));
    assert(c1.itemId === "c1" && c2.itemId === "c2" && c3.itemId === "c3", "cours : " + JSON.stringify([c1.itemId, c2.itemId, c3.itemId]));
    assert(champs(c2) === "createdAt,interval,itemId,lastReview,nextReview,recto,source,speId,updatedAt,verso" && champs(c1) === "createdAt,flag,interval,itemId,lastReview,nextReview,recto,source,speId,updatedAt,verso", "champs : " + champs(c1) + " / " + champs(c2));
    assert(c1.flag === "important" && c3.flag === "corriger" && c2.verso === "Réponse sur<br>plusieurs lignes", "drapeaux / <br> : " + JSON.stringify({ c1, c2, c3 }));
    await page.click('#tpx-fci .tpx-fci-f [data-a="fermer"]'); await sleep(1500);
    const liste = await page.evaluate(() => (document.querySelector("#speFlashView_manage .flash-manage-title") || {}).textContent || "");
    assert(/\(4\)/.test(liste), "panneau non rafraîchi : " + liste);
    /* FI4 doublons */
    await importer(page); await sleep(800);
    await deposer(page, ["bon.txt"]);
    const e4 = await etat(page);
    assert(e4.cartes === 0 && e4.doublons === 3 && await page.evaluate(() => document.getElementById("tpx-fci-go").disabled && /3 cartes déjà présentes : ignorées/.test(document.getElementById("tpx-fci-ap").innerText)), "FI4 doublons : " + JSON.stringify(e4));
    /* FI5 texte piégé */
    await page.click('#tpx-fci [data-a="retirer"]'); await sleep(450);
    await deposer(page, ["piege.txt"]);
    const ap5 = await page.evaluate(() => ({ img: document.querySelectorAll("#tpx-fci img").length, scr: document.querySelectorAll("#tpx-fci script").length }));
    await page.click("#tpx-fci-go"); await fini(page);
    await page.click('#tpx-fci .tpx-fci-f [data-a="fermer"]'); await sleep(1500);
    const s5 = (await serveur(u.uid)).find((c) => /balise/.test(c.recto));
    await page.evaluate(() => { const b = [...document.querySelectorAll("#speFlashView_manage *")].find((x) => /balise/.test(x.textContent) && x.children.length === 0); if (b) b.click(); }); await sleep(800);
    const x5 = await page.evaluate(() => ({ xss: window.__fciXSS || 0, img: document.querySelectorAll('img[src="x"]').length, scr: [...document.querySelectorAll("script")].filter((s) => /__fciXSS/.test(s.textContent)).length }));
    assert(s5 && /^&lt;img src=x/.test(s5.recto) && /&lt;script&gt;/.test(s5.verso) && x5.xss === 0 && x5.img === 0 && x5.scr === 0 && ap5.img === 0 && ap5.scr === 0, "FI5 : " + JSON.stringify({ s5, x5, ap5 }));
    sansErreur(page);
  });

  await S("FI6", "prompt IA (tous les cours, bloc de code), « Copié » vert / blanc, en-tête et croix du cahier d'erreurs, « Voir le prompt » en douceur, modèle", async () => {
    const { page } = await cahier();
    await importer(page);
    const pr = await page.evaluate(() => { const p = window.TpxFcImport.prompt("s1"); return { p, lignes: p.split("\n").filter((l) => /^\d+ – Cours\d+$/.test(l)).length }; });
    assert(/COURS: <numéro du cours>/.test(pr.p) && /RECTO: <question>/.test(pr.p) && /Cours de MatiereE2E :\n1 – Cours1\n2 – Cours2\n3 – Cours3/.test(pr.p) && pr.lignes === 12 && /UN SEUL bloc de code de type texte \(```text … ```\)/.test(pr.p) && /première année de médecine/.test(pr.p) && !/\bitem/i.test(pr.p), "prompt : " + pr.p.slice(0, 600));
    await page.click('#tpx-fci [aria-controls="tpx-fci-c2"]'); await sleep(450);
    const txt2 = await page.evaluate(() => document.querySelector("#tpx-fci-c2 .tpx-fci-p").textContent);
    assert(txt2 === "Copiez ce prompt dans l’IA de votre choix et ajoutez votre cours à la fin : elle rend des cartes au bon format, avec les numéros de cours de MatiereE2E. Copiez ensuite sa réponse avec le bouton « Copier » de son bloc de code, et collez-la à l’étape 3.", "texte section 2 : " + txt2);
    await page.click('#tpx-fci [data-a="copier-ia"]'); await sleep(250);
    await page.hover('#tpx-fci [data-a="copier-ia"]'); await sleep(200);
    const cp = await page.evaluate(() => { const b = document.querySelector('#tpx-fci [data-a="copier-ia"]'), s = getComputedStyle(b); return { cls: b.className, txt: b.textContent.trim(), col: s.color, ic: getComputedStyle(b.querySelector("i")).color, bg: s.backgroundImage }; });
    assert(/is-ok/.test(cp.cls) && cp.txt === "Copié" && cp.col === "rgb(255, 255, 255)" && cp.ic === "rgb(255, 255, 255)" && /34, 197, 94/.test(cp.bg), "Copié : " + JSON.stringify(cp));
    await sleep(1700);
    assert(await page.evaluate(() => /Copier le prompt/.test(document.querySelector('#tpx-fci [data-a="copier-ia"]').textContent)), "« Copié » ne revient pas à « Copier le prompt »");
    const hd = await page.evaluate(() => {
      const s = (e, p) => e ? getComputedStyle(e)[p] : null, h = document.querySelector("#tpx-fci .notes-modal-header"), x = document.querySelector("#tpx-fci .notes-close-btn"), ref = document.querySelector("#speErrOverlay .notes-modal-header"), rx = document.querySelector("#speErrOverlay .notes-close-btn"), ic = document.getElementById("tpx-fci-ico");
      return { bg: s(h, "backgroundColor"), refBg: s(ref, "backgroundColor"), xbg: s(x, "backgroundColor"), refXbg: s(rx, "backgroundColor"), xw: s(x, "width"), refXw: s(rx, "width"), xc: s(x, "color"), refXc: s(rx, "color"), ic: s(ic, "backgroundColor"), nom: document.getElementById("tpx-fci-t").textContent };
    });
    assert(hd.bg === hd.refBg && hd.xbg === hd.refXbg && hd.xw === hd.refXw && hd.xc === hd.refXc && hd.ic === "rgb(124, 108, 246)" && hd.nom === "Importer des flashcards", "en-tête : " + JSON.stringify(hd));
    await page.click('#tpx-fci [data-a="voir-ia"]');
    const mi = await page.evaluate(() => document.getElementById("tpx-fci-prw").getAnimations().filter((a) => a.transitionProperty === "grid-template-rows").length);
    await sleep(450);
    const v = await page.evaluate(() => { const w = document.getElementById("tpx-fci-prw"), b = document.querySelector('#tpx-fci [data-a="voir-ia"]'); return { on: w.classList.contains("is-ouvert"), inert: w.hasAttribute("inert"), h: w.getBoundingClientRect().height, lib: b.textContent.trim(), exp: b.getAttribute("aria-expanded") }; });
    assert(v.on && !v.inert && v.h > 100 && mi === 1 && v.lib === "Masquer le prompt" && v.exp === "true", "Voir le prompt : " + JSON.stringify({ mi, v }));
    /* modèle téléchargé */
    const cdp = await page.target().createCDPSession(); const dl = path.join(FIC, "dl"); fs.rmSync(dl, { recursive: true, force: true }); fs.mkdirSync(dl);
    /* contexte de navigation isolé (ouvrir) : l'autorisation de téléchargement doit viser ce contexte */
    await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dl, browserContextId: page.browserContext().id });
    await page.click('#tpx-fci [aria-controls="tpx-fci-c1"]'); await sleep(450);
    await page.click('#tpx-fci [data-a="modele"]');
    assert(await attendre(async () => fs.readdirSync(dl).some((f) => /\.txt$/.test(f)), 8000, 200), "modèle non téléchargé : " + fs.readdirSync(dl).join(","));
    const nom = fs.readdirSync(dl).find((f) => /\.txt$/.test(f)), court = await page.evaluate(() => (window.SPECIALTY_SHORT || {}).s1);
    assert(nom === "modele-flashcards-" + String(court).toLowerCase() + ".txt" && /^COURS: 1\nRECTO:/.test(fs.readFileSync(path.join(dl, nom), "utf8")), "modèle : " + nom + " / " + court);
    sansErreur(page);
  });

  await S("FI9", "export Anki (HTML retiré, étiquettes cours / drapeau, guillemets, image signalée) et Quizlet", async () => {
    const { u, page } = await cahier();
    await importer(page);
    const anki = await page.evaluate(() => document.querySelector("#tpx-fci .tpx-fci-pli-anki").textContent);
    assert(/Anki Pro/.test(anki) && /tabulation/.test(anki) && /cours245/.test(anki) && /P1Planner les détecte/.test(anki) && !/TypixClin|item/i.test(anki), "encadré Anki : " + anki);
    await deposer(page, ["anki-export.txt", "quizlet.txt", "paquet.apkg"]);
    const e = await etat(page);
    assert(e.cartes === 5 && e.erreurs.length === 2 && e.erreurs.some((x) => /pas de verso/.test(x.msg)) && e.erreurs.some((x) => /apkg/.test(x.msg)), "Anki : " + JSON.stringify(e));
    const ap = await page.evaluate(() => ({ txt: document.getElementById("tpx-fci-ap").innerText, sel: !!document.getElementById("tpx-fci-anki") }));
    assert(ap.sel && /4 cartes sans cours : ranger dans/.test(ap.txt) && /1 image/.test(ap.txt) && /cours 1 \(1\), 4 sans cours/.test(ap.txt), "aperçu : " + ap.txt);
    await choisirDd(page, "tpx-fci-anki", "c2");
    await page.click("#tpx-fci-go"); await fini(page);
    const srv = await serveur(u.uid), par = {}; srv.forEach((c) => { par[c.recto] = c; });
    const c1 = par["Recto Anki 1"], c2 = par["Recto &quot;cité&quot; 2"], c3 = par["Recto 3"], q1 = par["Terme Q1"];
    assert(c1 && c1.verso === "Verso<br>sur deux lignes" && c1.itemId === "c1" && c1.flag === "important" && c2 && c2.verso === "Verso avec\ttab<br>et saut" && c2.itemId === "c2" && !("flag" in c2) && c3 && c3.verso === "Verso 3", "Anki serveur : " + JSON.stringify({ c1, c2, c3 }));
    assert(q1 && q1.itemId === "c2" && q1.verso === "Définition Q1" && srv.length === 5, "Quizlet : " + JSON.stringify(srv.map((c) => c.recto + " → " + c.itemId)));
    sansErreur(page);
  });

  await S("FI10", "séparateurs détectés, menu forcé, « Autre… » (focus gardé), texte collé", async () => {
    const { u, page } = await cahier();
    await importer(page);
    await deposer(page, ["ankipro.txt"]);
    let e = await etat(page);
    const dec = await page.evaluate(() => { const d = document.querySelector("#tpx-fci .tpx-fci-dec"); return d ? { txt: d.innerText, ex: d.querySelectorAll(".tpx-fci-ech li").length, qr: document.getElementById("tpx-fci-qr").textContent.trim(), cs: document.getElementById("tpx-fci-cs").textContent.trim(), natif: document.querySelectorAll("#tpx-fci select, .tpx-fci-menu select").length } : null; });
    assert(e.cartes === 2 && e.erreurs.length === 1 && /séparateur absent/.test(e.erreurs[0].msg), "détection : " + JSON.stringify(e));
    assert(dec && /« \? »/.test(dec.txt) && /« ; »/.test(dec.txt) && dec.ex === 2 && dec.qr === "Automatique" && dec.cs === "Automatique" && dec.natif === 0, "découpage : " + JSON.stringify(dec));
    await choisirDd(page, "tpx-fci-qr", ":");
    e = await etat(page);
    assert(e.cartes === 0 && e.erreurs.some((x) => /séparateurs/.test(x.msg)), "séparateur forcé : " + JSON.stringify(e));
    await choisirDd(page, "tpx-fci-qr", "autre");
    const vis = await page.evaluate(() => { const i = document.getElementById("tpx-fci-qr-a"); return !!(i && !i.hidden && i.maxLength === 10); });
    await page.focus("#tpx-fci-qr-a"); await page.keyboard.type("?"); await sleep(900);
    e = await etat(page);
    const foc = await page.evaluate(() => document.activeElement && document.activeElement.id);
    assert(vis && e.cartes === 2 && foc === "tpx-fci-qr-a", "Autre… : " + JSON.stringify({ vis, e, foc }));
    await choisirDd(page, "tpx-fci-qr", "auto");
    await page.type("#tpx-fci-tx", "Capitale de la France - Paris\nCapitale du Japon - Tokyo");
    await page.click('[data-a="coller-ok"]'); await sleep(800);
    e = await etat(page);
    const cz = await page.evaluate(() => ({ vide: document.getElementById("tpx-fci-tx").value === "", noms: [...document.querySelectorAll("#tpx-fci .tpx-fci-fn")].map((x) => x.textContent), ic: [...document.querySelectorAll("#tpx-fci .tpx-fci-fic i")].map((i) => i.className.replace("fas ", "")).join(",") }));
    assert(e.cartes === 4 && e.fichiers === 2 && cz.vide && cz.noms.join("|") === "ankipro.txt|Texte collé" && cz.ic === "fa-file-lines,fa-paste", "texte collé : " + JSON.stringify({ e, cz }));
    await page.type("#tpx-fci-tx", "Q9?R9;"); await page.click('[data-a="coller-ok"]'); await sleep(600);
    assert((await page.evaluate(() => [...document.querySelectorAll("#tpx-fci .tpx-fci-fn")].map((x) => x.textContent))).join("|") === "ankipro.txt|Texte collé|Texte collé 2", "« Texte collé 2 » attendu");
    await choisirDd(page, "tpx-fci-anki", "c1");
    await page.click("#tpx-fci-go"); await fini(page);
    const srv = await serveur(u.uid), par = {}; srv.forEach((c) => { par[c.recto] = c; });
    const c1 = par["Quelle est la cause ? Vraiment ?"], c4 = par["Capitale du Japon"];
    assert(srv.length === 5 && c1 && c1.verso === "Réponse 1" && c4 && c4.verso === "Tokyo" && c1.itemId === "c1" && c1.source === "import", "serveur : " + JSON.stringify(srv.map((c) => c.recto + " → " + c.verso + " / " + c.itemId)));
    sansErreur(page);
  });

  await S("FI11", "liste des fichiers (croix, retrait animé), menus du site au clavier avec recherche, zone de texte, sélection relâchée sur le fond", async () => {
    const { page } = await cahier();
    await importer(page);
    await deposer(page, ["liste-a.txt", "liste-b.txt", "cours.pdf"]);
    const l1 = await page.evaluate(() => ({ s4: !document.getElementById("tpx-fci-s4").hidden, lignes: [...document.querySelectorAll("#tpx-fci .tpx-fci-fi")].map((li) => li.querySelector(".tpx-fci-fn").textContent + " | " + li.querySelector(".tpx-fci-fm").textContent + " | " + li.className), tout: !!document.querySelector('#tpx-fci [data-a="vider"]'), titres: [...document.querySelectorAll("#tpx-fci .tpx-fci-fi [title], #tpx-fci .tpx-fci-fi [data-tooltip]")].length }));
    assert(l1.s4 && l1.tout && l1.titres === 0 && l1.lignes.length === 3 && /^liste-a\.txt \| 2 cartes \|/.test(l1.lignes[0]) && /^liste-b\.txt \| 3 cartes \|/.test(l1.lignes[1]) && /^cours\.pdf \| Non lu \| .*is-err/.test(l1.lignes[2]), "liste : " + JSON.stringify(l1));
    const ok3 = await page.evaluate(() => { const z = document.getElementById("tpx-fci-ok3"); return z ? { vis: !z.hidden && z.getBoundingClientRect().height > 0, txt: z.innerText.replace(/\s+/g, " ").trim(), on: z.classList.contains("is-on"), ko: z.classList.contains("is-ko") } : null; });
    assert(ok3 && ok3.vis && ok3.on && !ok3.ko && /2 fichiers importés \(1 refusé\)/.test(ok3.txt) && /Vérifiez-les dans la partie 4, en bas de la fenêtre\./.test(ok3.txt), "confirmation du dépôt : " + JSON.stringify(ok3));
    await page.evaluate(() => document.getElementById("tpx-fci-ok3").scrollIntoView({ block: "center" })); await sleep(300);
    await page.click('#tpx-fci [data-a="voir4"]'); await sleep(800);
    const vu4 = await page.evaluate(() => Math.abs(document.getElementById("tpx-fci-s4").getBoundingClientRect().top - document.getElementById("tpx-fci-b").getBoundingClientRect().top) < 40);
    const top0 = await page.evaluate(() => Math.round(document.getElementById("tpx-fci-s4").getBoundingClientRect().top));
    await sleep(900);
    const apres = await page.evaluate(() => ({ cache: document.getElementById("tpx-fci-ok3").hidden, top: Math.round(document.getElementById("tpx-fci-s4").getBoundingClientRect().top) }));
    assert(vu4 && apres.cache && Math.abs(apres.top - top0) <= 4, "« Voir la partie 4 » : " + JSON.stringify({ vu4, top0, apres }));
    ecrire("liste-c.txt", "C1?R1;C2?R2;");
    await deposer(page, ["liste-c.txt"]);
    const one = await page.evaluate(() => { const z = document.getElementById("tpx-fci-ok3"); return { vis: !z.hidden, txt: z.innerText.replace(/\s+/g, " ").trim() }; });
    assert(one.vis && /^1 fichier importé /.test(one.txt) && /Vérifiez-le dans/.test(one.txt), "un fichier : " + JSON.stringify(one));
    await sleep(6700);
    assert(await page.evaluate(() => document.getElementById("tpx-fci-ok3").hidden), "la confirmation ne s'efface pas d'elle-même");
    await page.click("#tpx-fci .tpx-fci-fi:last-child .tpx-fci-fx"); await sleep(600);
    const fx0 = await page.evaluate(() => { const b = document.querySelector("#tpx-fci .tpx-fci-fx"), s = getComputedStyle(b); return { bg: s.backgroundColor, c: getComputedStyle(b.querySelector("i")).color }; });
    await page.hover("#tpx-fci .tpx-fci-fi:nth-child(1) .tpx-fci-fx"); await sleep(700);
    const fx1 = await page.evaluate(() => { const b = document.querySelector("#tpx-fci .tpx-fci-fx"), s = getComputedStyle(b); return { bg: s.backgroundColor, c: getComputedStyle(b.querySelector("i")).color }; });
    assert(fx0.bg === "rgb(254, 226, 226)" && fx0.c === "rgb(239, 68, 68)" && fx1.bg === "rgb(239, 68, 68)" && fx1.c === "rgb(255, 255, 255)", "croix : " + JSON.stringify({ fx0, fx1 }));
    await page.evaluate(() => { window.__out = 0; new MutationObserver(() => { if (document.querySelector("#tpx-fci .tpx-fci-fi.is-out")) window.__out++; }).observe(document.getElementById("tpx-fci-ap"), { subtree: true, attributes: true, attributeFilter: ["class"] }); });
    await page.click("#tpx-fci .tpx-fci-fi:nth-child(1) .tpx-fci-fx"); await sleep(120);
    const enCours = await page.evaluate(() => document.querySelectorAll("#tpx-fci .tpx-fci-fi").length);
    await sleep(400);
    const e = await etat(page);
    const l2 = await page.evaluate(() => ({ noms: [...document.querySelectorAll("#tpx-fci .tpx-fci-fn")].map((x) => x.textContent), focus: document.activeElement && document.activeElement.className, out: window.__out }));
    assert(e.cartes === 3 && l2.noms.join("|") === "liste-b.txt|cours.pdf" && enCours === 3 && l2.out > 0 && /tpx-fci-fx/.test(l2.focus), "retrait : " + JSON.stringify({ e, l2, enCours }));
    /* menu « ranger dans » : clavier + recherche */
    await page.focus("#tpx-fci-anki"); await page.keyboard.press("Enter"); await sleep(350);
    const m = await page.evaluate(() => { const el = document.querySelector(".tpx-fci-menu"); if (!el) return null; const r = el.getBoundingClientRect(); const opts = [...el.querySelectorAll(".tpx-fci-opt")];
      return { cls: el.className, focus: document.activeElement && document.activeElement.id, n: opts.length, ordre: opts.slice(1, 4).map((o) => o.textContent).join("|"), une: getComputedStyle(opts[1].querySelector(".tpx-fci-on")).whiteSpace, pos: getComputedStyle(el).position, z: +getComputedStyle(el).zIndex, dansEcran: r.top >= 0 && r.bottom <= innerHeight }; });
    assert(m && /custom-select-menu/.test(m.cls) && m.focus === "tpx-fci-mr" && m.n === 13 && m.ordre === "Cours 1Cours1|Cours 2Cours2|Cours 3Cours3" && m.une === "nowrap" && m.pos === "fixed" && m.z > 10800 && m.dansEcran, "menu : " + JSON.stringify(m));
    await page.keyboard.type("1"); await sleep(200);
    const vis = await page.evaluate(() => [...document.querySelectorAll(".tpx-fci-menu .tpx-fci-opt")].filter((x) => !x.hidden).map((x) => x.getAttribute("data-v")));
    await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await sleep(450);
    const ch = await page.evaluate(() => ({ menu: !!document.querySelector(".tpx-fci-menu"), txt: document.getElementById("tpx-fci-anki").textContent.trim(), focus: document.activeElement && document.activeElement.id }));
    assert(vis.join() === "c1,c10,c11,c12" && !ch.menu && ch.txt === "Cours 10Cours10" && ch.focus === "tpx-fci-anki" && await ouverte(page), "recherche « 1 » : " + JSON.stringify({ vis, ch }));
    await page.focus("#tpx-fci-anki"); await page.keyboard.press("Enter"); await sleep(300); await page.keyboard.type("Cours7"); await sleep(200);
    const vis2 = await page.evaluate(() => [...document.querySelectorAll(".tpx-fci-menu .tpx-fci-opt")].filter((x) => !x.hidden).map((x) => x.getAttribute("data-v")));
    await page.keyboard.press("Escape"); await sleep(300);
    assert(vis2.join() === "c7" && !(await page.evaluate(() => !!document.querySelector(".tpx-fci-menu"))) && await ouverte(page), "recherche par nom / Échap : " + JSON.stringify(vis2));
    await page.click("#tpx-fci-qr"); await sleep(400);
    const clic = await page.evaluate(() => ({ menu: !!document.querySelector(".tpx-fci-menu"), focus: document.activeElement && (document.activeElement.getAttribute("data-v") || document.activeElement.id) }));
    await page.keyboard.press("Escape"); await sleep(300);
    await page.focus("#tpx-fci-qr"); await page.keyboard.press("Space"); await sleep(400);
    await page.keyboard.press("End"); await sleep(80);
    const fin = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-v"));
    await page.keyboard.press("Home"); await sleep(80);
    const home = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-v"));
    assert(clic.menu && clic.focus === "auto" && fin === "autre", "clic / Espace / Fin : " + JSON.stringify({ clic, fin }));
    await page.keyboard.press("Tab"); await sleep(300);
    assert(home === "auto" && !(await page.evaluate(() => !!document.querySelector(".tpx-fci-menu"))) && await page.evaluate(() => document.activeElement.id === "tpx-fci-qr") && await ouverte(page), "Début / Tab : " + home);
    /* zone de texte */
    await page.evaluate(() => document.getElementById("tpx-fci-tx").scrollIntoView({ block: "center" }));
    await page.click('[data-a="coller-ok"]'); await sleep(250);
    const er1 = await page.evaluate(() => { const e = document.getElementById("tpx-fci-cze"); return e && e.textContent.trim(); });
    await page.type("#tpx-fci-tx", "Du texte à sélectionner jusqu’au bord de la fenêtre");
    const zt = await page.evaluate(() => { const t = document.getElementById("tpx-fci-tx"), s = getComputedStyle(t); return { err: !!document.getElementById("tpx-fci-cze"), resize: s.resize, h: s.height }; });
    assert(er1 === "Collez d’abord vos cartes dans la zone de texte." && !zt.err && zt.resize === "none" && zt.h === "130px", "zone de texte : " + JSON.stringify({ er1, zt }));
    /* sélection commencée dans la zone de texte, relâchée sur le fond */
    const r = await page.evaluate(() => { const b = document.getElementById("tpx-fci-tx").getBoundingClientRect(); return { x: b.left + 20, y: b.top + 15 }; });
    await page.mouse.move(r.x, r.y); await page.mouse.down(); await page.mouse.move(r.x + 300, r.y, { steps: 5 }); await page.mouse.move(20, r.y, { steps: 5 }); await page.mouse.move(12, 450, { steps: 3 }); await page.mouse.up(); await sleep(400);
    assert(await ouverte(page), "sélection relâchée sur le fond : la fenêtre d'import s'est fermée");
    await page.mouse.click(12, 450); await sleep(500);
    assert(!(await ouverte(page)), "un vrai clic sur le fond doit fermer l'import");
    /* cahier d'erreurs */
    const ed = await page.evaluate(() => { const e = document.getElementById("speNotesEditor"); e.focus(); e.innerHTML = "Une note du cahier d’erreurs assez longue pour la sélectionner"; const b = e.getBoundingClientRect(); return { x: b.left + 30, y: b.top + 12 }; });
    await page.mouse.move(ed.x, ed.y); await page.mouse.down(); await page.mouse.move(ed.x + 200, ed.y, { steps: 5 }); await page.mouse.move(6, 600, { steps: 5 }); await page.mouse.up(); await sleep(400);
    assert(await page.evaluate(() => document.getElementById("speErrOverlay").classList.contains("active")), "cahier d'erreurs fermé par une sélection relâchée sur le fond");
    await page.mouse.click(6, 600); await sleep(900);
    assert(!(await page.evaluate(() => document.getElementById("speErrOverlay").classList.contains("active"))), "cahier d'erreurs : un vrai clic sur le fond doit le fermer");
    /* notes d'un cours */
    await page.evaluate(() => { const sp = window.SPECIALTIES_DATA.find((s) => s.id === "s1"), i = sp.items[0]; window.openNotesModal(i.num, sp.id, i.fc, i.name); }); await sleep(1500);
    const ne = await page.evaluate(() => { const o = document.getElementById("notesModalOverlay"); const e = o && o.querySelector('[contenteditable="true"]'); if (!e) return null; e.focus(); e.innerHTML = "Une note de cours assez longue pour la sélectionner"; const b = e.getBoundingClientRect(); return { x: b.left + 30, y: b.top + 12, act: o.classList.contains("active") }; });
    assert(ne && ne.act, "notes d'un cours non ouvertes : " + JSON.stringify(ne));
    await page.mouse.move(ne.x, ne.y); await page.mouse.down(); await page.mouse.move(ne.x + 200, ne.y, { steps: 5 }); await page.mouse.move(6, 600, { steps: 5 }); await page.mouse.up(); await sleep(400);
    assert(await page.evaluate(() => document.getElementById("notesModalOverlay").classList.contains("active")), "notes d'un cours fermées par une sélection relâchée sur le fond");
    await page.mouse.click(6, 600); await sleep(900);
    assert(!(await page.evaluate(() => document.getElementById("notesModalOverlay").classList.contains("active"))), "notes d'un cours : un vrai clic sur le fond doit les fermer");
    sansErreur(page);
  });

  await S("FI12", "1 005 cartes : 1 000 prêtes + avertissement, fichier > 1 Mo refusé, 3 lots, même fichier redéposé → les 5 suivantes", async () => {
    const { u, page } = await cahier();
    await importer(page);
    await deposer(page, ["mille.txt", "gros.txt"]); await sleep(600);
    let e = await etat(page);
    const ap = await page.evaluate(() => document.getElementById("tpx-fci-ap").innerText);
    assert(e.cartes === 1000 && /Plus de 1000 cartes : seules les 1000 premières seront importées\. Redéposez ensuite le même fichier : les cartes déjà importées seront ignorées\./.test(ap) && e.erreurs.some((x) => x.fichier === "gros.txt" && /trop lourd \(1 Mo maximum\)/.test(x.msg)), "1 005 : " + JSON.stringify({ e, ap: ap.slice(0, 500) }));
    /* chaque commit doit passer par le compteur d'écritures non confirmées (_p1UnconfirmedWrites monte dès l'appel) */
    await page.evaluate(() => { const b = window._flashFirestore, wb = b.writeBatch; window.__lots = 0; window.__comptes = [];
      b.writeBatch = function (d) { window.__lots++; const w = wb.call(b, d), c = w.commit; w.commit = function () { const av = window._p1UnconfirmedWrites, p = c.apply(this, arguments); window.__comptes.push(window._p1UnconfirmedWrites - av); return p; }; return w; }; });
    await page.click("#tpx-fci-go");
    assert(await fini(page, 120000), "import de 1 000 cartes non terminé");
    const n1 = (await serveur(u.uid)).length, lots = await page.evaluate(() => window.__lots), comptes = await page.evaluate(() => window.__comptes);
    assert(n1 === 1000 && lots === 3 && /1000 cartes importées/.test(await page.evaluate(() => document.getElementById("tpx-fci-b").innerText)), "1 000 : " + JSON.stringify({ n1, lots }));
    assert(comptes.length === 3 && comptes.every((x) => x === 1) && await page.evaluate(() => window._p1UnconfirmedWrites) === 0, "lots non comptés : " + JSON.stringify(comptes));
    await page.click('#tpx-fci .tpx-fci-f [data-a="fermer"]'); await sleep(1500);
    await importer(page); await sleep(2500);
    await deposer(page, ["mille.txt"]); await sleep(600);
    e = await etat(page);
    assert(e.cartes === 5 && e.doublons === 1000, "redépôt : " + JSON.stringify(e));
    await page.click("#tpx-fci-go"); await fini(page);
    assert((await serveur(u.uid)).length === 1005, "1 005 attendues sur le serveur");
    sansErreur(page);
  });

  await S("FI13", "coupure réseau pendant l'import : envoyé au retour, sans doublon ; navigateur hors ligne : message, rien d'écrit", async () => {
    const { u, page } = await cahier();
    await importer(page);
    await deposer(page, ["coupure.txt"]);
    await proxyMode("down"); await sleep(500);
    await page.click("#tpx-fci-go"); await sleep(3000);
    const pendant = await page.evaluate(() => ({ etat: window.TpxFcImport.etat().etat, txt: document.getElementById("tpx-fci-go") && document.getElementById("tpx-fci-go").textContent.trim(), att: window._p1UnconfirmedWrites }));
    await page.click('#tpx-fci .notes-close-btn'); await sleep(300);
    const resteOuverte = await ouverte(page);
    assert(pendant.etat === "envoi" && /Import en cours/.test(pendant.txt) && pendant.att >= 1 && resteOuverte, "pendant la coupure : " + JSON.stringify({ pendant, resteOuverte }));
    await proxyMode("up");
    assert(await fini(page, 60000), "import non terminé après le retour du réseau");
    const srv = await serveur(u.uid);
    assert(srv.length === 30 && new Set(srv.map((c) => c.recto)).size === 30, "après la coupure : " + srv.length);
    await page.click('#tpx-fci .tpx-fci-f [data-a="fermer"]'); await sleep(1200);
    /* navigateur hors ligne */
    ecrire("horsligne.txt", "Hors ligne 1 ?R;Hors ligne 2 ?R;");
    await importer(page); await sleep(1500);
    await deposer(page, ["horsligne.txt"]);
    await page.setOfflineMode(true); await sleep(300);
    await page.click("#tpx-fci-go"); await sleep(1500);
    const hl = await page.evaluate(() => ({ etat: window.TpxFcImport.etat().etat, txt: document.getElementById("tpx-fci-ap").innerText }));
    await page.setOfflineMode(false); await sleep(1500);
    assert(hl.etat == null && /Import impossible hors ligne : reconnectez-vous puis réessayez\./.test(hl.txt) && (await serveur(u.uid)).length === 30, "hors ligne : " + JSON.stringify(hl));
  });

  await S("FI7", "téléphone 390 : bouton icône 34 px, feuille pleine largeur collée en bas ; thème sombre", async () => {
    const t = await cahier({ vp: tel() });
    const vis = await t.page.evaluate(() => { const b = document.querySelector("#speFlashPanel .tpx-fci-open"); const r = b && b.getBoundingClientRect(); return b ? { w: Math.round(r.width), h: Math.round(r.height), span: getComputedStyle(b.querySelector("span")).display } : null; });
    assert(vis && vis.w === 34 && vis.h === 34 && vis.span === "none", "bouton téléphone : " + JSON.stringify(vis));
    await importer(t.page); await sleep(300);
    const g = await t.page.evaluate(() => { const m = document.querySelector("#tpx-fci .tpx-fci-m").getBoundingClientRect(); return { l: Math.round(m.left), r: Math.round(m.right), b: Math.round(m.bottom), w: innerWidth, h: innerHeight, sx: document.documentElement.scrollWidth > innerWidth, rad: getComputedStyle(document.querySelector("#tpx-fci .tpx-fci-m")).borderBottomLeftRadius }; });
    assert(g.l === 0 && g.r === g.w && Math.abs(g.b - g.h) <= 1 && !g.sx && g.rad === "0px", "feuille : " + JSON.stringify(g));
    sansErreur(t.page);
    const s = await cahier({ theme: "dark" });
    await s.page.waitForFunction(() => document.documentElement.getAttribute("data-theme") === "dark" || document.body.getAttribute("data-theme") === "dark", { timeout: 15000 });
    await importer(s.page);
    const bg = await s.page.evaluate(() => ({ m: getComputedStyle(document.querySelector("#tpx-fci .tpx-fci-m")).backgroundColor, s: getComputedStyle(document.querySelector("#tpx-fci .tpx-fci-s")).backgroundColor }));
    assert(bg.m === "rgb(30, 41, 59)" && bg.s === "rgb(15, 23, 42)", "sombre : " + JSON.stringify(bg));
    sansErreur(s.page);
  });

  await S("FI8", "compte passé en lecture seule cahier ouvert : la fenêtre d'import ne s'ouvre pas, incitation Premium", async () => {
    /* un compte déjà verrouillé n'ouvre pas le cahier d'erreurs (enrobage Premium) : on bascule côté serveur, cahier ouvert */
    const ts = (j) => new Date(Date.now() + j * 864e5);
    const { u, page } = await cahier();
    await adb.doc(`entitlements/${u.uid}`).set({ status: "expired", trialStartedAt: ts(-40), trialEndsAt: ts(-25), writeAccessUntil: ts(-25), premiumUntil: null, planType: null });
    assert(await attendre(() => page.evaluate(() => window.tpxPremiumLocked === true), 15000, 200), "compte non verrouillé");
    assert(await page.evaluate(() => document.getElementById("speErrOverlay").classList.contains("active") || getComputedStyle(document.getElementById("speErrOverlay")).display !== "none"), "cahier d'erreurs fermé par la bascule");
    await page.evaluate(() => { window.__nudge = 0; const f = window.tpxPremiumNudge; window.tpxPremiumNudge = function () { window.__nudge++; if (f) return f.apply(this, arguments); }; });
    await page.evaluate(() => document.querySelector("#speFlashPanel .tpx-fci-open").scrollIntoView({ block: "center" }));
    await page.click("#speFlashPanel .tpx-fci-open"); await sleep(700);
    assert(!(await ouverte(page)) && await page.evaluate(() => window.__nudge) === 1, "lecture seule : " + JSON.stringify(await page.evaluate(() => ({ nudge: window.__nudge }))));
  });

  await S("DS", "page défilée : cahier puis import ouverts et fermés → en-têtes collants, défilement et compensation de la barre identiques", async () => {
    const { page } = await cahier();
    await page.evaluate(() => window.closeSpeErrModal()); await sleep(900);
    await page.evaluate(() => { const b = document.querySelector('[data-page="items"]'); if (b) b.click(); }); await sleep(1200);
    await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" })); await sleep(600);
    const collants = () => page.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => getComputedStyle(e).position === "sticky" && e.getBoundingClientRect().height > 0)
      .map((e) => (e.id || String(e.className).slice(0, 30)) + "@" + Math.round(e.getBoundingClientRect().top) + "/" + Math.round(e.getBoundingClientRect().left)).join(" ; ") + " | y=" + Math.round(scrollY));
    const comp = () => page.evaluate(() => { const h = document.querySelector(".header"); return { pad: document.body.style.paddingRight, ov: document.body.style.overflow, hp: h ? getComputedStyle(h).paddingRight : null, html: getComputedStyle(document.documentElement).overflowY, cls: document.documentElement.classList.contains("p1-scrollbar-hidden") }; });
    const s0 = await collants();
    await page.evaluate(() => window.openSpeErrModal("s1")); await sleep(1300);
    const s1 = await collants(), c1 = await comp();
    await importer(page); await sleep(500);
    const s2 = await collants(), c2 = await comp();
    await page.keyboard.press("Escape"); await sleep(600);
    const s3 = await collants(), c3 = await comp();
    assert(/sticky|@/.test(s0) && s1 === s2 && s2 === s3, "en-têtes collants : " + JSON.stringify({ s0, s1, s2, s3 }));
    assert(JSON.stringify(c1) === JSON.stringify(c2) && JSON.stringify(c2) === JSON.stringify(c3) && c2.ov === "hidden" && c2.html !== "hidden", "compensation : " + JSON.stringify({ c1, c2, c3 }));
    await page.evaluate(() => window.closeSpeErrModal()); await sleep(900);
    const s4 = await collants(), c4 = await comp();
    assert(s4 === s0 && c4.ov === "" && !c4.cls, "après fermeture : " + JSON.stringify({ s0, s4, c4 }));
    sansErreur(page);
  });

  await S("FE", "fenêtre de création d'une carte : Recto, Verso, Classement, Drapeau ; liste du classement entière à l'écran", async () => {
    const { page } = await cahier();
    await page.evaluate(() => window._flashNewCard()); await sleep(900);
    const o = await page.evaluate(() => [...document.querySelector("#flashEditOverlay .flash-edit-body").children].filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.id || (e.querySelector(".flash-rt-editor") || {}).id || e.className));
    assert(o.join(",") === "flashFormRecto,flashFormVerso,flashItemFieldWrap,p1fcEditFlag" || o.join(",") === "flashFormRecto,flashFormVerso,flashItemFieldWrap,p1fcEditFlag,flashEditError", "ordre : " + o.join(","));
    const tb = await page.evaluate(() => { const t = document.querySelector("#flashEditOverlay .flash-shared-toolbar"), r = document.getElementById("flashFormRecto"); return t && r ? Math.round(r.getBoundingClientRect().top - t.getBoundingClientRect().bottom) : null; });
    await page.click("#flashItemFieldWrap .tpx-picker-btn"); await sleep(400);
    const li = await page.evaluate(() => { const l = document.querySelector("#flashItemFieldWrap .tpx-picker-list"), r = l.getBoundingClientRect(), m = document.querySelector("#flashEditOverlay .flash-edit-modal").getBoundingClientRect(); const pts = [[r.left + 20, r.top + 10], [r.left + 20, r.bottom - 10]]; return { top: Math.round(r.top), bottom: Math.round(r.bottom), mTop: Math.round(m.top), mBottom: Math.round(m.bottom), vh: innerHeight, vus: pts.map(([x, y]) => { const e = document.elementFromPoint(x, y); return !!(e && l.contains(e)); }) }; });
    assert(tb != null && tb < 60, "barre de mise en forme éloignée du recto : " + tb);
    assert(li.vus.every(Boolean) && li.top >= 0 && li.bottom <= li.vh, "liste du classement coupée : " + JSON.stringify(li));
    sansErreur(page);
  });
} finally {
  const code = report();
  await browser.close(); await server.close?.(); await proxy.close?.();
  process.exit(code);
}

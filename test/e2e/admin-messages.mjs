/* Vraies pages : avis piégés dans admin.html, message direct de l'admin à un utilisateur, et son
   affichage dans « Messages reçus » du tableur (ordinateur et téléphone, thèmes clair, sombre, pastel).
   Émulateurs Auth/Firestore : aucune donnée de production. */
import "./env-e2e.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, mkUser, openPage, adb, sleep, waitFor, scenario, report, assert, BASE, PROJECT } from "./lib.mjs";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SHOTS = process.env.SHOTS || "";
const TEL = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const PC = { width: 1280, height: 900 };
const PIEGE = "');window.__pirate=1;('";
const IMG = "<img src=x onerror=\"window.__pirate=2\">";

await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: "127.0.0.1", port: 8280, rules: fs.readFileSync(path.join(RACINE, "firestore.rules"), "utf8") } });
const server = await startServer();
const proxy = await startProxy();
const browser = await launch();

const photo = async (page, nom) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, nom + ".png") }); };
const avis = async () => (await adb.collection("feedbacks").get()).docs.map((d) => ({ _id: d.id, ...d.data() }));
const videAvis = async () => { for (const d of (await adb.collection("feedbacks").get()).docs) await d.ref.delete(); };

const cible = await mkUser();
const autre = await mkUser();
const admin = await mkUser();
await adb.doc(`users/${admin.uid}`).set({ isAdmin: true, createdAt: new Date() }, { merge: true });
for (const u of [cible, autre]) await adb.doc(`users/${u.uid}`).set({ createdAt: new Date() }, { merge: true });

async function pageAdmin(vp = PC) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.__errors = []; page.__alerts = [];
  page.on("pageerror", (e) => page.__errors.push(String(e.message || e)));
  page.on("dialog", async (d) => { page.__alerts.push(d.message()); await d.dismiss(); });
  await page.setViewport(vp);
  await page.goto(`${BASE}/auth.html?redirect=/admin.html`, { waitUntil: "load" });
  await page.waitForSelector("#loginEmail");
  await page.type("#loginEmail", admin.email);
  await page.type("#loginPassword", admin.password);
  await page.click("#btnLogin");
  await page.waitForFunction(() => location.pathname.endsWith("admin.html") && document.getElementById("admin-panel")?.style.display === "flex", { timeout: 30000 });
  return { page, ctx };
}
async function section(page, id) {
  if (page.viewport().width <= 900) { await page.click("#mobile-menu-btn"); await sleep(350); }
  await page.click(`.nav-item[data-section="${id}"]`);
  await sleep(350);
}
const bouton = (uid) => `#users-tbody button[data-message-uid="${uid}"]`;
const etatFenetre = (page) => page.evaluate(() => {
  const d = document.getElementById("msg-dialog");
  return { ouverte: d.open, texte: document.getElementById("msg-text").value, nom: document.getElementById("msg-to-name").textContent, email: document.getElementById("msg-to-email").textContent, erreur: document.getElementById("msg-error").textContent };
});
async function ouvrirFenetre(page, uid) {
  await page.waitForSelector(bouton(uid));
  await page.click(bouton(uid));
  await page.waitForFunction(() => document.getElementById("msg-dialog").open);
}

try {
  await scenario("P1 avis piégés : rien ne s'exécute, la réponse part vers le bon avis", async () => {
    await videAvis();
    const now = Date.now();
    const iso = (k) => new Date(now - k * 1000).toISOString();
    await adb.doc(`feedbacks/temoin`).set({ userId: autre.uid, message: "témoin", createdAt: iso(9) });
    await adb.collection("feedbacks").doc(PIEGE).set({ userId: cible.uid, userEmail: IMG, type: IMG, message: IMG, note: -1, createdAt: iso(1), id: "temoin" });
    const { page, ctx } = await pageAdmin();
    await section(page, "feedbacks");
    await page.waitForFunction(() => document.querySelectorAll("#feedbacks-list .fb-card").length === 2);
    const i = await page.evaluate((p) => [...document.querySelectorAll("#feedbacks-list button[data-id]")].findIndex((b) => b.dataset.id === p), PIEGE);
    assert(i >= 0, "avis piégé introuvable");
    const zones = await page.$$("#feedbacks-list textarea");
    const boutons = await page.$$("#feedbacks-list button[data-id]");
    await zones[i].click(); await page.keyboard.type("Réponse au piège");
    await boutons[i].click();
    assert(await waitFor(async () => (await adb.collection("feedbacks").doc(PIEGE).get()).data().adminReplies?.length === 1), "réponse non écrite sur le bon avis");
    assert(!(await adb.doc("feedbacks/temoin").get()).data().adminReplies, "réponse partie vers un autre avis");
    await sleep(800);
    const etat = await page.evaluate(() => ({ pirate: window.__pirate || null, img: document.querySelectorAll("#feedbacks-list img").length, texte: document.getElementById("feedbacks-list").innerText }));
    assert(etat.pirate === null, "code exécuté : " + etat.pirate);
    assert(etat.img === 0, "balise image injectée");
    assert(etat.texte.includes("<img src=x"), "le message doit s'afficher comme du texte");
    assert(!page.__errors.length && !page.__alerts.length, "erreurs : " + page.__errors.concat(page.__alerts).join(" | "));
    await ctx.close();
  });

  await scenario("P2 champs de mauvais type et notes hors bornes : la liste reste complète, la recherche marche", async () => {
    await videAvis();
    const piege = { toString: 1, valueOf: 1 };
    const cas = [
      { note: -1 }, { note: 9 }, { note: "cinq" }, { note: 2.6 }, { note: Infinity },
      { message: piege }, { message: 42 }, { type: piege }, { userEmail: piege }, { userId: piege },
      { adminReplies: 7 }, { adminReplies: "x" }, { adminReplies: [null, 3, { text: piege, sentAt: piege }] },
      { createdAt: piege }, { createdAt: 12 }, { fromAdmin: "oui" }
    ];
    for (let i = 0; i < cas.length; i++) await adb.doc(`feedbacks/t${i}`).set({ userId: cible.uid, message: "repere" + i, createdAt: new Date(Date.now() - i * 1000).toISOString(), ...cas[i] });
    const { page, ctx } = await pageAdmin();
    await section(page, "feedbacks");
    await page.waitForFunction((n) => document.querySelectorAll("#feedbacks-list .fb-card").length === n, { timeout: 20000 }, cas.length);
    const etoiles = await page.evaluate(() => [...document.querySelectorAll("#feedbacks-list .fb-stars")].map((e) => e.textContent).sort());
    assert(JSON.stringify(etoiles) === JSON.stringify(["★★★★★", "★★★☆☆"]), "étoiles : " + JSON.stringify(etoiles));
    await page.click("#fb-search"); await page.keyboard.type("repere3");
    await page.waitForFunction(() => document.querySelectorAll("#feedbacks-list .fb-card").length === 1);
    assert(!page.__errors.length, "erreurs : " + page.__errors.join(" | "));
    await ctx.close();
  });

  await scenario("P3 sauvegardes : choisir un utilisateur et « Restaurer » par de vrais clics", async () => {
    await adb.doc(`users/${cible.uid}/backups/b1`).set({ createdAt: new Date(), createdBy: "admin", docCount: 3 });
    const { page, ctx } = await pageAdmin();
    await page.waitForSelector(bouton(cible.uid));
    await section(page, "backups");
    await page.click("#backups-user-search"); await page.keyboard.type(cible.email);
    await page.click(`#backups-user-results [data-uid="${cible.uid}"]`);
    await page.waitForSelector("#backups-list-tbody button[data-backup-id='b1']");
    await page.click("#backups-list-tbody button[data-backup-id='b1']");
    const r = await page.evaluate(() => ({ visible: document.getElementById("backups-restore-panel").style.display !== "none", date: document.getElementById("backups-restore-date").textContent }));
    assert(r.visible && r.date.length > 5, "panneau de restauration : " + JSON.stringify(r));
    assert(!page.__errors.length, "erreurs : " + page.__errors.join(" | "));
    await ctx.close();
  });

  await scenario("M1 fenêtre : vide refusé, brouillon gardé puis vidé, trois fermetures, erreur conservée", async () => {
    await videAvis();
    const { page, ctx } = await pageAdmin();
    await section(page, "users");
    await ouvrirFenetre(page, cible.uid);
    let e = await etatFenetre(page);
    assert(e.nom.startsWith("E2E") && e.email === cible.email, "destinataire : " + JSON.stringify(e));
    await page.click("#msg-send");
    await page.keyboard.type("   ");
    await page.click("#msg-send");
    await sleep(600);
    assert((await avis()).length === 0 && (await etatFenetre(page)).erreur.includes("vide"), "message vide envoyé ou sans indication");
    await page.click("#msg-text", { clickCount: 3 }); await page.keyboard.press("Backspace"); await page.keyboard.type("brouillon");
    await photo(page, "admin-fenetre-pc");

    await page.keyboard.press("Escape");
    assert(!(await etatFenetre(page)).ouverte, "Échap ne ferme pas");
    await ouvrirFenetre(page, cible.uid);
    assert((await etatFenetre(page)).texte.includes("brouillon"), "brouillon perdu");
    await page.click("#msg-close");
    assert(!(await etatFenetre(page)).ouverte, "la croix ne ferme pas");
    await ouvrirFenetre(page, autre.uid);
    e = await etatFenetre(page);
    assert(e.texte === "" && e.email === autre.email, "brouillon non vidé : " + JSON.stringify(e));
    await page.mouse.click(8, 8);
    assert(!(await etatFenetre(page)).ouverte, "le clic à côté ne ferme pas");
    await ouvrirFenetre(page, autre.uid);
    await page.click("#msg-cancel");
    assert(!(await etatFenetre(page)).ouverte, "Annuler ne ferme pas");

    // Refus du serveur : le compte perd ses droits pendant que la page est ouverte.
    await ouvrirFenetre(page, autre.uid);
    await page.keyboard.type("texte à garder");
    await adb.doc(`users/${admin.uid}`).set({ isAdmin: false }, { merge: true });
    await page.click("#msg-send");
    await page.waitForFunction(() => /Échec de l'envoi/.test(document.getElementById("msg-error").textContent), { timeout: 20000 });
    await adb.doc(`users/${admin.uid}`).set({ isAdmin: true }, { merge: true });
    e = await etatFenetre(page);
    assert(e.ouverte && e.texte === "texte à garder", "texte perdu après erreur : " + JSON.stringify(e));
    assert(!page.__errors.length, "erreurs : " + page.__errors.join(" | "));
    await ctx.close();
  });

  await scenario("M2 envoi sur deux lignes au double clic : un seul document, marqué « Message envoyé », pas « à traiter »", async () => {
    await videAvis();
    const { page, ctx } = await pageAdmin();
    await section(page, "users");
    await ouvrirFenetre(page, cible.uid);
    await page.keyboard.type("Première ligne"); await page.keyboard.press("Enter"); await page.keyboard.type("Deuxième <b>ligne</b>");
    await page.click("#msg-send", { clickCount: 2 });
    await page.waitForFunction(() => !document.getElementById("msg-dialog").open, { timeout: 20000 });
    await sleep(1500);
    const docs = await avis();
    assert(docs.length === 1, "documents créés : " + docs.length);
    const d = docs[0];
    assert(Object.keys(d).filter((k) => k !== "_id").sort().join() === "adminReplies,createdAt,fromAdmin,userEmail,userId", "champs : " + Object.keys(d));
    assert(d.userId === cible.uid && d.fromAdmin === true && d.userEmail === cible.email, "destinataire");
    assert(typeof d.createdAt === "string" && d.adminReplies[0].sentAt === d.createdAt && d.adminReplies[0].text === "Première ligne\nDeuxième <b>ligne</b>", "contenu : " + JSON.stringify(d));
    await section(page, "feedbacks");
    const vu = await page.evaluate(() => ({ carte: document.querySelector("#feedbacks-list .fb-card").innerText, etoiles: document.querySelectorAll("#feedbacks-list .fb-stars").length, badge: document.getElementById("nav-badge-feedbacks").style.display }));
    assert(vu.carte.includes("Message envoyé") && vu.carte.includes("Première ligne\nDeuxième <b>ligne</b>") && vu.etoiles === 0 && vu.badge === "none", JSON.stringify(vu));
    await photo(page, "admin-liste-pc");
    await verifierViderApresEnvoi(page);
    assert(!page.__errors.length, "erreurs : " + page.__errors.join(" | "));
    await ctx.close();
  });

  await scenario("M3 téléphone : bouton accessible et fenêtre entièrement visible", async () => {
    const { page, ctx } = await pageAdmin(TEL);
    await section(page, "users");
    await page.waitForSelector(bouton(cible.uid));
    await (await page.$(bouton(cible.uid))).evaluate((b) => b.scrollIntoView({ block: "center", inline: "center" }));
    await sleep(300);
    await ouvrirFenetre(page, cible.uid);
    const r = await page.evaluate(() => { const b = document.getElementById("msg-dialog").getBoundingClientRect(); const s = document.getElementById("msg-send").getBoundingClientRect(); return { g: b.left, d: b.right, h: b.top, bas: b.bottom, sbas: s.bottom, w: innerWidth, hw: innerHeight }; });
    assert(r.g >= 0 && r.d <= r.w && r.h >= 0 && r.bas <= r.hw && r.sbas <= r.hw, JSON.stringify(r));
    await photo(page, "admin-fenetre-tel");
    assert(!page.__errors.length, "erreurs : " + page.__errors.join(" | "));
    await ctx.close();
  });

  for (const [nom, vp] of [["ordinateur", PC], ["téléphone", TEL]]) {
    await scenario(`U-${nom} : pastille allumée, message sur deux lignes, pastille éteinte après lecture (clair, sombre, pastel)`, async () => {
      await videAvis();
      const u = await mkUser();
      const now = new Date().toISOString(), avant = new Date(Date.now() - 864e5).toISOString();
      await adb.doc("feedbacks/direct").set({ userId: u.uid, userEmail: u.email, createdAt: now, fromAdmin: true, adminReplies: [{ text: "Première ligne\nDeuxième " + IMG, sentAt: now }] });
      await adb.doc("feedbacks/vrai").set({ userId: u.uid, userEmail: u.email, createdAt: avant, type: IMG, note: 9, message: IMG, adminReplies: [{ text: "Merci " + IMG, sentAt: avant }] });
      // La visite guidée d'un compte neuf recouvrirait le menu : retirée dès son apparition.
      const { page, ctx } = await openPage(browser, u, { init: () => { new MutationObserver(() => document.getElementById("tpx-onb-overlay")?.remove()).observe(document, { childList: true, subtree: true }); } });
      if (vp.isMobile) { await page.setViewport(vp); await page.reload({ waitUntil: "load" }); await page.waitForFunction(() => window._p1GetCoursesById && Object.keys(window._p1GetCoursesById()).length > 0, { timeout: 30000 }); }
      const degager = () => page.evaluate(() => { document.getElementById("tpx-onb-overlay")?.remove(); document.querySelector(".whats-new-modal-overlay.active")?.classList.remove("active"); window.__ednScrollLockOwners?.clear(); document.body.style.overflow = ""; });
      await page.waitForFunction(() => document.getElementById("avatar-notif-dot")?.classList.contains("show"), { timeout: 20000 });
      for (const theme of ["light", "dark", "pastel"]) {
        await degager();
        await page.evaluate((t) => window.p1SetTheme(t), theme);
        const clic = async (sel, ms) => { try { await page.click(sel); } catch (e) { throw new Error(sel + " (" + theme + ") : " + e.message); } await sleep(ms); };
        await clic("#user-avatar", 400);
        await clic("#open-feedback-btn", 600);
        await clic("#fb-main-tab-messages", 600);
        const r = await page.evaluate(() => {
          const cartes = [...document.querySelectorAll("#feedback-messages-list .fb-reply-card")];
          const direct = cartes.find((c) => c.innerText.includes("Message de P1Planner"));
          const vrai = cartes.find((c) => c !== direct);
          const texte = direct.querySelector(".fb-reply-text");
          const b = direct.getBoundingClientRect();
          return {
            n: cartes.length, direct: direct.innerText, vrai: vrai.innerText, blanc: getComputedStyle(texte).whiteSpace,
            clarte: getComputedStyle(texte).color.match(/\d+/g).slice(0, 3).reduce((n, v) => n + Number(v), 0) / 765,
            lignes: texte.getClientRects().length && texte.innerText.split("\n").length,
            img: document.querySelectorAll("#feedback-messages-list img").length, pirate: window.__pirate || null,
            deborde: b.right > innerWidth + 1 || b.left < -1, enveloppe: !!direct.querySelector(".fa-envelope")
          };
        });
        assert(theme === "dark" ? r.clarte > 0.6 : r.clarte < 0.4, "texte peu lisible en " + theme + " : " + r.clarte);
        assert(r.n === 2 && r.enveloppe && r.blanc === "pre-line" && r.lignes >= 2, theme + " : " + JSON.stringify(r));
        assert(!/En réponse à votre feedback|Réponse/.test(r.direct), "message direct présenté comme une réponse : " + r.direct);
        assert(r.vrai.includes("En réponse à votre feedback du") && r.vrai.includes("Réponse") && r.vrai.includes("★★★★★"), "réponse à un avis modifiée : " + r.vrai);
        assert(r.img === 0 && r.pirate === null && r.direct.includes("<img src=x"), "texte interprété : " + JSON.stringify(r));
        assert(!r.deborde, "carte hors écran");
        await photo(page, `tableur-messages-${nom}-${theme}`);
        await clic("#feedback-modal-inner .notes-close-btn", 500);
      }
      assert(await page.evaluate(() => !document.getElementById("avatar-notif-dot").classList.contains("show") && !document.getElementById("feedback-msg-notif-dot").classList.contains("show")), "pastille encore allumée après lecture");
      await sleep(1500);
      await page.reload({ waitUntil: "load" });
      await page.waitForFunction(() => window._p1GetCoursesById && Object.keys(window._p1GetCoursesById()).length > 0, { timeout: 30000 });
      await sleep(2500);
      assert(await page.evaluate(() => !document.getElementById("avatar-notif-dot").classList.contains("show")), "pastille rallumée au rechargement");
      assert(!page.__errors.length, "erreurs : " + page.__errors.join(" | "));
      await ctx.close();
    });
  }
} finally {
  const code = report();
  await browser.close(); server.close(); proxy.close?.();
  process.exit(code);
}

// Après un envoi réussi, la fenêtre rouverte pour la même personne est vide.
async function verifierViderApresEnvoi(page) {
  await section(page, "users");
  await ouvrirFenetre(page, cible.uid);
  assert((await etatFenetre(page)).texte === "", "texte non vidé après envoi");
  await page.click("#msg-close");
}

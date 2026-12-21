/* Vraies pages : libellés Plan / Statut de admin.html (un compte par cas), filtres, compteurs, et
   message « Paiement non abouti » de comptepremium.html. Pages servies par e2e-server.mjs, branchées sur
   les émulateurs Auth/Firestore (projet p1planner-e2e). Aucun accès à la production. */
import "./env-e2e.mjs";
import admin from "firebase-admin";
import { startServer } from "./e2e-server.mjs";
import { startBridge } from "./fn-bridge.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import "../lib/referral-harness.mjs"; // Stripe simulé avant le chargement de functions/index.js par le pont
import { launch, mkUser, adb, sleep, waitFor, scenario, report, assert, BASE } from "./lib.mjs";

const only = process.argv.slice(2);
const want = (id) => only.length === 0 || only.some((p) => id.startsWith(p));
const S = (id, title, fn) => (want(id) ? scenario(`${id} ${title}`, fn) : null);

const server = await startServer();
const bridge = await startBridge(5001);
const proxy = await startProxy();
const browser = await launch();

const TS = (ms) => admin.firestore.Timestamp.fromMillis(ms);
const DAY = 86400000;
const inD = (d) => TS(Date.now() + d * DAY);
const dd = (ms) => new Date(ms).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });

async function newPage(width = 1280, height = 900) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.__errors = [];
  page.on("pageerror", (e) => page.__errors.push(String(e.message || e)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR|ERR_/.test(m.text())) page.__errors.push("console: " + m.text()); });
  await page.setViewport({ width, height });
  return { page, ctx };
}
async function login(page, user, redirect) {
  await page.goto(`${BASE}/auth.html?redirect=${encodeURIComponent(redirect)}`, { waitUntil: "load" });
  await page.waitForSelector("#loginEmail");
  await page.type("#loginEmail", user.email);
  await page.type("#loginPassword", user.password);
  await page.click("#btnLogin");
  await page.waitForFunction((p) => location.pathname.endsWith(p), { timeout: 30000 }, redirect);
}
/* Remplace l'entitlement du compte par `ent` (null = aucun document). */
async function setEnt(user, ent) {
  if (ent === null) await adb.doc(`entitlements/${user.uid}`).delete();
  else await adb.doc(`entitlements/${user.uid}`).set(ent);
}

try {
  /* ───────────── Page premium ───────────── */
  const premiumCase = async (ent, check) => {
    const u = await mkUser();
    await setEnt(u, ent);
    const { page, ctx } = await newPage();
    await login(page, u, "/comptepremium.html");
    await page.waitForFunction(() => (document.getElementById("statusHeroTag") || {}).textContent && document.getElementById("statusHeroTag").textContent.trim() !== "—", { timeout: 30000 });
    await sleep(500);
    const st = await page.evaluate(() => {
      const vis = (id) => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== "none"; };
      return {
        tag: document.getElementById("statusHeroTag").textContent.trim(),
        desc: document.getElementById("statusDesc").textContent.trim(),
        metrics: Array.from(document.querySelectorAll("#statusDates .status-metric")).map((m) => m.textContent.trim()),
        plan: vis("planSection"), manage: vis("manageSection"),
        tip: !!document.querySelector("#statusHeroTag[title],#statusDesc[title],#statusDates [title],#statusDates [data-tip]"),
        monthlyBtn: vis("btnBuyRecurrent") || !!document.getElementById("btnBuyRecurrent")
      };
    });
    check(st);
    assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
    await ctx.close();
  };
  const issueBase = { trialEndsAt: inD(-5), premiumUntil: null, planType: "monthly", paymentIssueGraceUntil: undefined };
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

  await S("P1", "premium : stripeStatus incomplete -> « Paiement non abouti », choix d'offre, pas de « Gérer mon abonnement »", () => premiumCase(
    clean({ ...issueBase, status: "payment_issue", stripeStatus: "incomplete", writeAccessUntil: inD(-5) }),
    (st) => {
      assert(st.tag === "Paiement non abouti", "tag : " + st.tag);
      assert(/rien n'a été prélevé/.test(st.desc) && /Continuer/.test(st.desc), "description : " + st.desc);
      assert(!/prélèvement a échoué/.test(st.desc), "ancien message affiché");
      assert(st.metrics.some((m) => /Statut\s*Paiement non abouti/.test(m)), "métrique : " + st.metrics.join(" | "));
      assert(st.plan, "choix d'offre masqué");
      assert(!st.manage, "« Gérer mon abonnement » ne doit pas apparaître");
      assert(!st.tip, "infobulle sur les nouveaux libellés");
    }));

  await S("P2", "premium : ancien document (payment_issue sans stripeStatus ni délai de grâce) -> « Paiement non abouti »", () => premiumCase(
    clean({ ...issueBase, status: "payment_issue", writeAccessUntil: inD(-5) }),
    (st) => {
      assert(st.tag === "Paiement non abouti", "tag : " + st.tag);
      assert(st.plan && !st.manage, "plan=" + st.plan + " manage=" + st.manage);
    }));

  await S("P3", "premium : past_due (délai de grâce) -> ancien message, « Gérer mon abonnement » affiché, pas de choix d'offre", () => premiumCase(
    { ...issueBase, status: "payment_issue", stripeStatus: "past_due", paymentIssueGraceUntil: inD(2), writeAccessUntil: inD(2) },
    (st) => {
      assert(st.tag === "Problème de paiement", "tag : " + st.tag);
      assert(st.desc === "Ton dernier prélèvement a échoué. Mets à jour ton moyen de paiement pour garder ton accès.", "description : " + st.desc);
      assert(st.metrics.some((m) => /Paiement à régulariser/.test(m)), "métrique : " + st.metrics.join(" | "));
      assert(st.manage && !st.plan, "manage=" + st.manage + " plan=" + st.plan);
    }));

  await S("P4", "premium : unpaid garde aussi l'ancien message", () => premiumCase(
    { ...issueBase, status: "payment_issue", stripeStatus: "unpaid", paymentIssueGraceUntil: inD(1), writeAccessUntil: inD(1) },
    (st) => { assert(st.tag === "Problème de paiement" && st.manage, "tag=" + st.tag + " manage=" + st.manage); }));

  /* ───────────── Page admin ───────────── */
  await S("A1", "admin : Plan et Statut par cas, filtres, compteurs, aucune valeur brute ni « Gratuit »", async () => {
    const adminUser = await mkUser();
    await adb.doc(`users/${adminUser.uid}`).set({ isAdmin: true, createdAt: new Date() }, { merge: true });
    const t = inD(10).toMillis();
    const base = { trialEndsAt: inD(-30), premiumUntil: null, planType: null };
    const cases = [
      { k: "none", ent: null, plan: "Sans accès", stat: "—" },
      { k: "trialLive", ent: { ...base, status: "trial", trialEndsAt: TS(t), writeAccessUntil: TS(t) }, plan: "Essai jusqu’au " + dd(t), stat: "Essai" },
      { k: "trialOver", ent: { ...base, status: "trial", trialEndsAt: inD(-2), writeAccessUntil: inD(-2) }, plan: "Sans accès", stat: "Essai" },
      { k: "monthly", ent: { ...base, status: "active", planType: "monthly", stripeStatus: "active", premiumUntil: inD(20), writeAccessUntil: inD(20) }, plan: "Abonnement mensuel", stat: "Actif" },
      { k: "onetime", ent: { ...base, status: "active", planType: "onetime", premiumUntil: inD(60), writeAccessUntil: inD(60) }, plan: "Paiement unique", stat: "Actif" },
      { k: "onetimeOver", ent: { ...base, status: "active", planType: "onetime", premiumUntil: inD(-1), writeAccessUntil: inD(-1) }, plan: "Sans accès", stat: "Actif" },
      { k: "grace", ent: { ...base, status: "payment_issue", planType: "monthly", stripeStatus: "past_due", paymentIssueGraceUntil: inD(2), writeAccessUntil: inD(2) }, plan: "Incident de paiement", stat: "Prélèvement en échec" },
      { k: "unpaid", ent: { ...base, status: "payment_issue", planType: "monthly", stripeStatus: "unpaid", paymentIssueGraceUntil: inD(-1), writeAccessUntil: inD(-1) }, plan: "Sans accès", stat: "Prélèvement en échec" },
      { k: "incomplete", ent: { ...base, status: "payment_issue", planType: "monthly", stripeStatus: "incomplete", writeAccessUntil: inD(-30) }, plan: "Sans accès", stat: "Paiement inachevé" },
      { k: "incompleteOld", ent: { ...base, status: "payment_issue", planType: "monthly", writeAccessUntil: inD(-30) }, plan: "Sans accès", stat: "Paiement inachevé" },
      { k: "abandoned", ent: { ...base, status: "payment_issue", planType: "monthly", stripeStatus: "incomplete_expired", writeAccessUntil: inD(-30) }, plan: "Sans accès", stat: "Paiement abandonné" },
      { k: "expired", ent: { ...base, status: "expired", planType: "monthly", stripeStatus: "canceled", writeAccessUntil: inD(-4) }, plan: "Sans accès", stat: "Expiré" }
    ];
    for (const c of cases) { c.u = await mkUser(); await adb.doc(`users/${c.u.uid}`).set({ createdAt: new Date() }, { merge: true }); await setEnt(c.u, c.ent); }   // la liste admin est triée sur createdAt

    const { page, ctx } = await newPage();
    await login(page, adminUser, "/admin.html");
    await page.waitForFunction(() => document.querySelectorAll("#users-tbody tr td .cell-name").length > 0, { timeout: 30000 });
    await page.evaluate(() => window.__loadUsers());
    await waitFor(async () => (await page.evaluate(() => document.getElementById("users-subtitle").textContent)).includes("sur"), { timeout: 20000 });
    await sleep(800);

    const readRows = (tbodyId) => page.evaluate((id) => Object.fromEntries(Array.from(document.querySelectorAll("#" + id + " tr")).map((tr) => {
      const tds = tr.querySelectorAll("td");
      const email = (tr.querySelector(".cell-sub") || {}).textContent || "";
      return [email.trim(), Array.from(tds).map((td) => td.textContent.trim())];
    })), tbodyId);

    // Tableau Utilisateurs : colonnes Plan (4e) et Statut (5e).
    let users = await readRows("users-tbody");
    for (const c of cases) {
      const r = users[c.u.email];
      assert(r, `${c.k} : ligne absente`);
      assert(r[3] === c.plan, `${c.k} : Plan « ${r[3]} » au lieu de « ${c.plan} »`);
      assert(r[4] === c.stat, `${c.k} : Statut « ${r[4]} » au lieu de « ${c.stat} »`);
    }
    // Tableau Abonnements : Formule (2e) et Statut (3e), comptes avec entitlement seulement.
    const subs = await readRows("subs-tbody");
    for (const c of cases) {
      if (!c.ent) { assert(!subs[c.u.email], "none : ne doit pas figurer dans Abonnements"); continue; }
      const r = subs[c.u.email];
      assert(r, `${c.k} : absent d'Abonnements`);
      assert(r[1] === c.plan, `${c.k} (abonnements) : Plan « ${r[1]} »`);
      assert(r[2] === c.stat, `${c.k} (abonnements) : Statut « ${r[2]} »`);
    }
    // Aucune valeur brute ni « Gratuit » nulle part dans les deux tableaux.
    const raw = await page.evaluate(() => {
      const txt = document.getElementById("users-tbody").textContent + " " + document.getElementById("subs-tbody").textContent;
      const hits = ["payment_issue", "incomplete", "past_due", "unpaid", "Gratuit", "Essai en cours"].filter((w) => txt.includes(w));
      const cells = Array.from(document.querySelectorAll("#users-tbody tr td:nth-child(5), #subs-tbody tr td:nth-child(3)")).map((td) => td.textContent.trim());
      return { hits, rawStatus: cells.filter((c) => ["active", "trial", "expired"].includes(c)) };
    });
    assert(raw.hits.length === 0, "valeurs brutes / « Gratuit » affichées : " + raw.hits.join(", "));
    assert(raw.rawStatus.length === 0, "statuts bruts : " + raw.rawStatus.join(", "));

    // Filtre Utilisateurs (par vrais clics sur la liste), à partir des comptes de ce test.
    const mine = new Set(cases.map((c) => c.u.email).concat([adminUser.email]));
    const planFilter = async (value) => {
      await page.select("#users-plan-filter", value);
      await sleep(300);
      const rows = await readRows("users-tbody");
      return Object.entries(rows).filter(([e]) => mine.has(e)).map(([e, v]) => [e, v[3]]);
    };
    const labels = (arr) => arr.map(([, p]) => p);
    const expectPlan = (arr, test, what) => {
      const wantN = cases.filter(test).length;
      const got = arr.filter(([e]) => cases.some((c) => c.u.email === e)).length;
      assert(got === wantN, `${what} : ${got} ligne(s) au lieu de ${wantN}`);
    };
    let r = await planFilter("premium"); expectPlan(r, (c) => ["monthly", "onetime"].includes(c.k), "Premium"); assert(labels(r).every((l) => /mensuel|unique/.test(l)), "Premium : " + labels(r));
    r = await planFilter("trial"); assert(labels(r).every((l) => /^Essai jusqu/.test(l)), "Essai : " + labels(r)); expectPlan(r, (c) => c.k === "trialLive", "Essai");
    r = await planFilter("payment_issue"); expectPlan(r, (c) => c.k === "grace", "Incident de paiement");
    r = await planFilter("none"); expectPlan(r, (c) => c.plan === "Sans accès", "Sans accès"); assert(labels(r).every((l) => l === "Sans accès"), "Sans accès : " + labels(r));
    const opts = await page.evaluate(() => Array.from(document.querySelectorAll("#users-plan-filter option")).map((o) => o.textContent.trim()));
    assert(opts.join("|") === "Tous les plans|Premium|Essai|Incident de paiement|Sans accès", "options du filtre : " + opts.join("|"));
    await page.select("#users-plan-filter", "");

    // Filtre Abonnements par statut.
    const caseEmails = new Set(cases.map((c) => c.u.email));
    const subFilter = async (value) => {
      await page.select("#subs-filter", value);
      await sleep(300);
      const rows = await readRows("subs-tbody");
      return { all: Object.values(rows).map((v) => v[2]), mine: Object.entries(rows).filter(([e]) => caseEmails.has(e)).map(([, v]) => v[2]) };
    };
    const labelsByFilter = { active: "Actif", trial: "Essai", expired: "Expiré", incomplete: "Paiement inachevé", incomplete_expired: "Paiement abandonné", payment_failed: "Prélèvement en échec" };
    for (const [v, label] of Object.entries(labelsByFilter)) {
      const got = await subFilter(v);
      const wantN = cases.filter((c) => c.ent && c.stat === label).length;
      assert(got.all.length > 0 && got.all.every((g) => g === label), `filtre ${v} : lignes hors « ${label} » : ${JSON.stringify(got.all)}`);
      assert(got.mine.length === wantN, `filtre ${v} : ${got.mine.length} ligne(s) au lieu de ${wantN}`);
    }
    await page.select("#subs-filter", "");

    // Compteurs : calculés sur l'accès réel, recalculés ici de façon indépendante depuis les documents.
    const ents = await adb.collection("entitlements").get();
    const users2 = await adb.collection("users").get();
    const uids = new Set(users2.docs.filter((d) => d.data().createdAt).map((d) => d.id));   // la liste admin ne contient que les comptes triables sur createdAt
    let premium = 0, trial = 0;
    ents.forEach((d) => {
      if (!uids.has(d.id)) return;
      const e = d.data();
      const live = e.writeAccessUntil && e.writeAccessUntil.toMillis() > Date.now();
      if (!live) return;
      if (e.status === "active") premium++;
      else if (e.status === "trial") trial++;
    });
    const ctr = await page.evaluate(() => ({ premium: document.getElementById("stat-premium-users").textContent.trim(), sub: document.getElementById("stat-trial-sub").textContent.trim() }));
    assert(ctr.premium === String(premium), `compteur Premium ${ctr.premium} au lieu de ${premium}`);
    assert(ctr.sub === `dont ${trial} en essai`, `compteur essai « ${ctr.sub} » au lieu de « dont ${trial} en essai »`);
    assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
    await ctx.close();
  });
} finally {
  await browser.close(); await bridge.close(); proxy.close(); server.close();
}
process.exit(report());

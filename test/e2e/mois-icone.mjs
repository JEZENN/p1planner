/* Planning : le sélecteur « Mois » / « Année » de l'en-tête est masqué (navigation par les flèches, « Aujourd'hui » et
   l'interrupteur Mois | Semaine), en vue Mois comme en vue Semaine, sur ordinateur, iPad et téléphone, dans les trois thèmes.
   Vraie page + émulateurs, bascule par un vrai clic.
   Lancer : node test/e2e/mois-icone.mjs   (PUBLIC_DIR=<copie « avant » pour la contre-épreuve) */
import "./env-e2e.mjs";
import { startServer } from "./e2e-server.mjs";
import { startProxy } from "./flaky-proxy.mjs";
import { launch, scenario, report, assert, sleep } from "./lib.mjs";
import { compte, ouvrir, pc, ipad, tel } from "./semaine-lib.mjs";

const OPEN = [];
const S = (id, title, fn) => scenario(`${id} ${title}`, async () => { try { return await fn(); } finally { while (OPEN.length) { try { await OPEN.pop().close(); } catch (e) {} } } });
const server = await startServer(), proxy = await startProxy(), browser = await launch();
const masque = (page) => page.evaluate(() => {
  const sel = document.querySelector("#page-planning .planning-date-selector"), btns = ["month-dropdown-btn", "year-dropdown-btn"].map((id) => document.getElementById(id));
  return { sel: sel ? getComputedStyle(sel).display : "absent", visibles: btns.filter((b) => b && b.getClientRects().length > 0).map((b) => b.id) };
});

for (const [id, vp, theme] of [["PC-light", pc(1600), "light"], ["PC-dark", pc(1600), "dark"], ["PC-pastel", pc(1600), "pastel"], ["iPad", ipad(1180), "light"], ["tel", { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, "light"]]) {
  await S("MI-" + id, `(${vp.width} px, ${theme}) sélecteur « Mois » / « Année » du planning masqué, en vue Mois puis en vue Semaine (vrai clic sur l'interrupteur)`, async () => {
    const u = await compte({ prefs: theme !== "light" ? { theme } : {} });
    const x = await ouvrir(browser, u, { vp, semaine: false }); OPEN.push(x.ctx);
    const page = x.page;
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('.app-nav-btn[data-page="planning"]'); await sleep(900);
    const mois = await masque(page);
    assert(mois.sel === "none" && mois.visibles.length === 0, "vue Mois : " + JSON.stringify(mois));
    await page.click('.tpx-wk-tbtn[data-vue="semaine"]'); await sleep(700);
    const sem = await masque(page);
    assert(sem.sel === "none" && sem.visibles.length === 0, "vue Semaine : " + JSON.stringify(sem));
    assert(await page.evaluate(() => [].some.call(document.querySelectorAll("#page-planning .planning-today-btn"), (b) => b.getClientRects().length > 0)), "bouton « Aujourd'hui » absent");
    assert(page.__errors.length === 0, "erreurs JS : " + page.__errors.join(" | "));
  });
}

const code = report();
await browser.close(); await server.close?.(); await proxy.close?.();
process.exit(code);

/* Icônes du site à partir du logo P1Planner (tuiles violettes « P1P »), mêmes noms que celles en ligne :
   favicon.svg, favicon-96x96.png, favicon.ico (16/32/48), apple-touch-icon.png (180, fond blanc),
   icon-192.png / icon-512.png (fond blanc, marge de sécurité « maskable »), site.webmanifest.
   Rendu par Chrome (puppeteer-core). Planche de contrôle : PLANCHE=<fichier.png>.
   Lancer : node scripts/gen-icones.mjs   (BROWSER_PATH = chemin de Chrome) */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const LOGO = (id) => '<defs><clipPath id="' + id + '"><rect x="18" y="6" width="40" height="52" rx="7"/></clipPath></defs>' +
  '<g clip-path="url(#' + id + ')"><rect x="18" y="6" width="20" height="22" fill="#8b5cf6"/><rect x="38" y="6" width="20" height="22" fill="#c4b5fd"/><rect x="18" y="28" width="40" height="30" fill="#7c3aed"/>' +
  '<polyline points="36,45 40,45 42.5,38 45.5,52 48.5,40 50.5,45 58,45" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/></g>' +
  '<rect x="5" y="19" width="31" height="31" rx="6" fill="#5b21b6"/>' +
  '<text x="20.5" y="39.5" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="12.5" letter-spacing="-0.5" fill="#ffffff">P1P</text>';
/* recadré sur le dessin (x 5 → 58, y 6 → 58) pour qu'il remplisse l'icône */
const SVG_ONGLET = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="3 4 57 57">' + LOGO("c") + "</svg>\n";

const browser = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
try {
  const page = await browser.newPage();
  const rendre = async (taille, fond, marge) => {
    await page.setViewport({ width: taille, height: taille, deviceScaleFactor: 1 });
    const inner = Math.round(taille * (1 - 2 * marge)), off = Math.round(taille * marge);
    await page.setContent('<html><body style="margin:0;width:' + taille + "px;height:" + taille + "px;background:" + (fond || "transparent") + '">' +
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="3 4 57 57" width="' + inner + '" height="' + inner + '" style="position:absolute;left:' + off + "px;top:" + off + 'px">' + LOGO("c") + "</svg></body></html>");
    return page.screenshot({ type: "png", omitBackground: !fond, clip: { x: 0, y: 0, width: taille, height: taille } });
  };
  const ecrire = (nom, data) => { const f = path.join(PUB, nom); fs.writeFileSync(f + ".tmp", data); fs.renameSync(f + ".tmp", f); };
  ecrire("favicon.svg", SVG_ONGLET);
  ecrire("favicon-96x96.png", await rendre(96, null, 0));
  ecrire("apple-touch-icon.png", await rendre(180, "#ffffff", 0.1));
  ecrire("icon-192.png", await rendre(192, "#ffffff", 0.16));
  ecrire("icon-512.png", await rendre(512, "#ffffff", 0.16));
  /* .ico : en-tête + entrées + images PNG */
  const pngs = [];
  for (const t of [16, 32, 48]) pngs.push({ t, b: await rendre(t, null, 0) });
  const tete = Buffer.alloc(6); tete.writeUInt16LE(0, 0); tete.writeUInt16LE(1, 2); tete.writeUInt16LE(pngs.length, 4);
  let decal = 6 + 16 * pngs.length; const entrees = [];
  for (const { t, b } of pngs) {
    const e = Buffer.alloc(16); e.writeUInt8(t, 0); e.writeUInt8(t, 1); e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(b.length, 8); e.writeUInt32LE(decal, 12);
    decal += b.length; entrees.push(e);
  }
  ecrire("favicon.ico", Buffer.concat([tete, ...entrees, ...pngs.map((x) => x.b)]));
  const man = JSON.parse(fs.readFileSync(path.join(PUB, "site.webmanifest"), "utf8"));
  man.name = "P1Planner"; man.short_name = "P1Planner";
  man.icons = [
    { src: "/favicon-96x96.png", sizes: "96x96", type: "image/png" },
    { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
  ];
  ecrire("site.webmanifest", JSON.stringify(man, null, 2) + "\n");
  if (process.env.PLANCHE) {
    const img = (f, w, fond) => '<div style="text-align:center;font:12px Arial;color:#475569;background:' + fond + ';padding:8px;border-radius:8px"><img src="data:image/png;base64,' +
      fs.readFileSync(path.join(PUB, f)).toString("base64") + '" width="' + w + '" style="display:block;margin:0 auto 6px;image-rendering:pixelated"/>' + f + " (" + w + ")</div>";
    const ico = (t, fond) => '<div style="text-align:center;font:12px Arial;color:#475569;background:' + fond + ';padding:8px;border-radius:8px"><img src="data:image/png;base64,' +
      pngs.find((x) => x.t === t).b.toString("base64") + '" width="' + t + '" style="display:block;margin:0 auto 6px"/>ico ' + t + "</div>";
    await page.setViewport({ width: 980, height: 260, deviceScaleFactor: 2 });
    await page.setContent('<html><body style="margin:16px;display:flex;gap:14px;align-items:flex-end;background:#f1f5f9">' +
      ico(16, "#fff") + ico(32, "#fff") + ico(32, "#1e293b") + ico(48, "#fff") + img("favicon-96x96.png", 96, "#fff") + img("apple-touch-icon.png", 90, "#e2e8f0") +
      img("icon-192.png", 96, "#e2e8f0") + img("icon-512.png", 140, "#e2e8f0") + "</body></html>");
    await page.screenshot({ path: process.env.PLANCHE });
  }
  console.log("icônes :", ["favicon.svg", "favicon-96x96.png", "favicon.ico", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "site.webmanifest"].map((f) => f + " " + fs.statSync(path.join(PUB, f)).size).join(" · "));
} finally {
  await browser.close();
}

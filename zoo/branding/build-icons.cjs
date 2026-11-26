// Zoo Remote icons from the official Zoo Bangladesh mark (zoo/branding/zoo-mark.svg).
// Renders PNGs in headless Chromium (no image tools needed) and packs .ico/.icns with PNG entries.
//
//   node zoo/branding/build-icons.cjs            (from the repository root)
//   PLAYWRIGHT_CORE=/path/to/playwright-core      (default: the copy on the Zoo VPS)
//
// Writes, replacing RustDesk's artwork:
//   res/icon.ico                                   Windows exe icon (16-256)
//   res/tray-icon.ico                              Windows tray icon (16, 32)
//   flutter/windows/runner/resources/app_icon.ico  Flutter runner icon (16-256)
//   flutter/macos/Runner/AppIcon.icns              macOS app icon (16-1024, mark inset as macOS icons are)
//   res/mac-tray-dark-x2.png, res/mac-tray-light-x2.png   macOS menu-bar template images (alpha only)
//   res/icon.png, res/mac-icon.png, res/32x32.png, res/64x64.png, res/128x128.png, res/128x128@2x.png
//   flutter/assets/icon.svg                        in-app logo
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || '/opt/zoo-calendar/scripts/qa/node_modules/playwright-core');

const ROOT = path.resolve(__dirname, '../..');
const MARK = fs.readFileSync(path.join(__dirname, 'zoo-mark.svg'), 'utf8');
// Menu-bar template: a solid rounded square with the Z cut out (macOS uses only the alpha channel).
const TEMPLATE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs><mask id="z"><rect width="64" height="64" fill="#fff"/>
    <path d="M18 18H46L22 46H46" fill="none" stroke="#000" stroke-width="7" stroke-linecap="square"/></mask></defs>
  <rect x="3" y="3" width="58" height="58" rx="15" fill="#000" mask="url(#z)"/></svg>`;

async function render(page, svg, size, inset = 0) {
  const inner = Math.round(size * (1 - 2 * inset));
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">
    <div style="width:${size}px;height:${size}px;display:grid;place-items:center">
    <div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></div></body></html>`);
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

function ico(pngs) {  // [[size, buffer]] -> .ico with PNG-compressed entries (Windows Vista and later)
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(([size, png], i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e); head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt8(0, e + 2); head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(png.length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...pngs.map(([, png]) => png)]);
}

function icns(entries) {  // [[type, buffer]] -> .icns with PNG entries (macOS 10.7 and later)
  const parts = entries.map(([type, png]) => {
    const h = Buffer.alloc(8);
    h.write(type, 0, 'latin1'); h.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([h, png]);
  });
  const total = 8 + parts.reduce((n, p) => n + p.length, 0);
  const h = Buffer.alloc(8);
  h.write('icns', 0, 'latin1'); h.writeUInt32BE(total, 4);
  return Buffer.concat([h, ...parts]);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const full = {};
  for (const s of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) full[s] = await render(page, MARK, s);
  const mac = {};  // macOS icons sit inside the canvas (about 10% margin), like the system's own
  for (const s of [16, 32, 64, 128, 256, 512, 1024]) mac[s] = await render(page, MARK, s, 0.1);
  const write = (rel, data) => { fs.writeFileSync(path.join(ROOT, rel), data); console.log(`wrote ${rel} (${data.length} bytes)`); };

  write('res/icon.ico', ico([16, 24, 32, 48, 64, 128, 256].map(s => [s, full[s]])));
  write('flutter/windows/runner/resources/app_icon.ico', ico([16, 24, 32, 48, 64, 128, 256].map(s => [s, full[s]])));
  write('res/tray-icon.ico', ico([16, 32].map(s => [s, full[s]])));
  write('flutter/macos/Runner/AppIcon.icns', icns([
    ['icp4', mac[16]], ['icp5', mac[32]], ['ic11', mac[32]], ['ic12', mac[64]], ['ic07', mac[128]],
    ['ic13', mac[256]], ['ic08', mac[256]], ['ic14', mac[512]], ['ic09', mac[512]], ['ic10', mac[1024]]]));
  write('res/mac-tray-dark-x2.png', await render(page, TEMPLATE, 60));
  write('res/mac-tray-light-x2.png', await render(page, TEMPLATE, 48));
  write('res/icon.png', full[1024]);
  write('res/mac-icon.png', mac[1024]);
  write('res/32x32.png', full[32]);
  write('res/64x64.png', full[64]);
  write('res/128x128.png', full[128]);
  write('res/128x128@2x.png', full[256]);
  write('flutter/assets/icon.svg', Buffer.from(MARK));
  await browser.close();
})();

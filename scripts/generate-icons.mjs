// Renders the PWA icons from one SVG mark, using the Chromium that Playwright already installs.
// Run `npm run icons` after changing the mark, then commit the PNGs.
import { writeFile } from "node:fs/promises";

import { chromium } from "@playwright/test";

const BRAND = "#c2410c";

/** `scale` shrinks the mark towards the centre; maskable icons need it inside the middle 80%. */
function svg(size, scale) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
    <rect width="100" height="100" fill="${BRAND}"/>
    <g transform="translate(50 50) scale(${scale}) translate(-50 -50)" fill="none" stroke="#fff"
       stroke-width="10" stroke-linecap="round" stroke-linejoin="round">
      <path d="M24 52 L50 24 L76 52"/>
      <path d="M32 76 L50 56 L68 76"/>
    </g>
  </svg>`;
}

const icons = [
  { file: "icon-192.png", size: 192, scale: 1 },
  { file: "icon-512.png", size: 512, scale: 1 },
  { file: "maskable-512.png", size: 512, scale: 0.75 },
  { file: "apple-touch-icon.png", size: 180, scale: 0.9 },
];

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const { file, size, scale } of icons) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>body{margin:0}svg{display:block}</style>${svg(size, scale)}`);
    await writeFile(new URL(`../public/icons/${file}`, import.meta.url), await page.screenshot());
  }
} finally {
  await browser.close();
}

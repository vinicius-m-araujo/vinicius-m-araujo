import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import subsetFont from "subset-font";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fontDir = path.join(__dirname, "..", "node_modules", "@fontsource", "jetbrains-mono", "files");

const fontRegularBuf = fs.readFileSync(path.join(fontDir, "jetbrains-mono-latin-400-normal.woff2"));
const fontBoldBuf = fs.readFileSync(path.join(fontDir, "jetbrains-mono-latin-700-normal.woff2"));

export function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function shortHash(input) {
  return crypto.createHash("sha1").update(String(input)).digest("hex").slice(0, 7);
}

export function seededRand(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export async function buildEmbeddedFontCss(textSamples, weights = [400, 700]) {
  const uniqueChars = [...new Set(`${textSamples} 0123456789`.split(""))].join("");
  const rules = [];

  if (weights.includes(400)) {
    const sub400 = await subsetFont(fontRegularBuf, uniqueChars, { targetFormat: "woff2" });
    rules.push(`
      @font-face {
        font-family: 'JetBrains Mono';
        font-style: normal;
        font-weight: 400;
        src: url("data:font/woff2;base64,${sub400.toString("base64")}") format("woff2");
      }
    `);
  }

  if (weights.includes(700)) {
    const sub700 = await subsetFont(fontBoldBuf, uniqueChars, { targetFormat: "woff2" });
    rules.push(`
      @font-face {
        font-family: 'JetBrains Mono';
        font-style: normal;
        font-weight: 700;
        src: url("data:font/woff2;base64,${sub700.toString("base64")}") format("woff2");
      }
    `);
  }

  return rules.join("\n");
}

export const BASE_ANIMATION_CSS = `
  svg { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
  .pop {
    transform-box: fill-box;
    transform-origin: center;
    animation: sp-pop 10s cubic-bezier(0.22, 1, 0.36, 1) infinite both;
    animation-delay: var(--d, 0s);
  }
  .fade {
    animation: sp-fade 10s ease-out infinite both;
    animation-delay: var(--d, 0s);
  }
  .flip {
    transform-box: fill-box;
    transform-origin: center;
    animation: sp-flip 10s cubic-bezier(0.22, 1, 0.36, 1) infinite both;
    animation-delay: var(--d, 0s);
  }
  .drop {
    transform-box: fill-box;
    transform-origin: center;
    animation: sp-drop 10s cubic-bezier(0.22, 1, 0.36, 1) infinite both;
    animation-delay: var(--d, 0s);
  }
  .sweep {
    animation: sp-sweep 10s ease-in-out infinite both;
    animation-delay: var(--d, 0s);
  }
  .streak-hi {
    transform-box: fill-box;
    transform-origin: center;
    animation: sp-streak 10s ease-out infinite both;
    animation-delay: var(--d, 0s);
  }
  .branch-line {
    animation: sp-line 10s ease-out infinite both;
  }
  .noise-sq {
    animation: sp-noise 10s ease-out infinite both;
    animation-delay: var(--d, 0s);
  }
  .after-bar {
    animation: sp-after-bar 10s ease-out infinite both;
  }

  @keyframes sp-pop {
    0% { opacity: 0; transform: scale(0.25); }
    6% { opacity: 1; transform: scale(1.08); }
    10%, 76% { opacity: 1; transform: scale(1); }
    84%, 100% { opacity: 0; transform: scale(0.25); }
  }
  @keyframes sp-fade {
    0% { opacity: 0; transform: translateY(4px); }
    7%, 76% { opacity: 1; transform: translateY(0); }
    84%, 100% { opacity: 0; transform: translateY(4px); }
  }
  @keyframes sp-flip {
    0% { opacity: 0; transform: scaleX(0.1) scaleY(0.85); }
    7%, 76% { opacity: 1; transform: scaleX(1) scaleY(1); }
    84%, 100% { opacity: 0; transform: scaleX(0.1) scaleY(0.85); }
  }
  @keyframes sp-drop {
    0% { opacity: 0; transform: translateY(-20px) scale(0.85); }
    7%, 76% { opacity: 1; transform: translateY(0) scale(1); }
    84%, 100% { opacity: 0; transform: translateY(-10px) scale(0.85); }
  }
  @keyframes sp-sweep {
    0%, 20% { opacity: 0; }
    28% { opacity: 0.72; }
    38%, 100% { opacity: 0; }
  }
  @keyframes sp-streak {
    0%, 10% { opacity: 0; transform: scale(0.5); }
    16%, 76% { opacity: 1; transform: scale(1); }
    84%, 100% { opacity: 0; transform: scale(0.5); }
  }
  @keyframes sp-line {
    0% { stroke-dashoffset: var(--len, 160); opacity: 0.25; }
    16%, 76% { stroke-dashoffset: 0; opacity: 1; }
    85%, 100% { stroke-dashoffset: var(--len, 160); opacity: 0.25; }
  }
  @keyframes sp-noise {
    0% { opacity: 0.88; }
    9%, 80% { opacity: 0; }
    88%, 100% { opacity: 0.88; }
  }
  @keyframes sp-after-bar {
    0%, 14% { opacity: 0; transform: translateX(-6px); }
    20%, 76% { opacity: 1; transform: translateX(0); }
    84%, 100% { opacity: 0; transform: translateX(-6px); }
  }

  @media (prefers-reduced-motion: reduce) {
    .pop, .fade, .flip, .drop, .branch-line, .after-bar {
      animation: none !important;
      opacity: 1 !important;
      transform: none !important;
      stroke-dashoffset: 0 !important;
    }
    .sweep, .noise-sq {
      animation: none !important;
      opacity: 0 !important;
    }
    .streak-hi {
      animation: none !important;
      opacity: 1 !important;
      transform: none !important;
    }
  }
`;

export function cardHeaderBar({ x = 28, y = 24, width, title, cmd, palette, sampleBadge = false }) {
  const parts = [
    `<rect x="${x}" y="${y}" width="10" height="10" rx="2.5" fill="${palette.accent}"/>`,
    `<text x="${x + 18}" y="${y + 9.5}" font-size="13" font-weight="700" fill="${palette.text}">${escapeXml(title)}</text>`,
  ];
  if (cmd) {
    const cmdX = x + 28 + title.length * 8.2;
    parts.push(
      `<text x="${cmdX}" y="${y + 9.5}" font-size="12" font-weight="400" fill="${palette.secondary}">${escapeXml(cmd)}</text>`
    );
  }
  if (sampleBadge) {
    const badgeW = 92;
    const bx = width - 24 - badgeW;
    parts.push(
      `<rect x="${bx}" y="${y - 4}" width="${badgeW}" height="18" rx="4" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>`,
      `<text x="${bx + badgeW / 2}" y="${y + 8.5}" text-anchor="middle" font-size="10" font-weight="400" fill="${palette.secondary}">Sample data</text>`
    );
  }
  return parts.join("\n");
}

export async function wrapSvg({ width, height, palette, body, textForFont, extraCss = "" }) {
  const fontCss = await buildEmbeddedFontCss(textForFont);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">
  <style>
    ${fontCss}
    ${BASE_ANIMATION_CSS}
    ${extraCss}
  </style>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${palette.card}" stroke="${palette.border}" stroke-width="1"/>
  ${body}
</svg>
`;
}

export function validateSvg(svgContent, filename) {
  if (!svgContent.startsWith("<?xml version=\"1.0\" encoding=\"UTF-8\"?>")) {
    throw new Error(`${filename}: missing XML declaration`);
  }
  if (!svgContent.includes("<svg ") || !svgContent.trimEnd().endsWith("</svg>")) {
    throw new Error(`${filename}: malformed <svg> root element`);
  }
  if (/<script[\s>]/i.test(svgContent) || /\son[a-z]+\s*=/i.test(svgContent)) {
    throw new Error(`${filename}: disallowed script or event handler found`);
  }
  if (/https?:\/\/(?!www\.w3\.org\/2000\/svg)/i.test(svgContent)) {
    throw new Error(`${filename}: external URL found inside SVG`);
  }
  // Check no raw unescaped '&' outside XML entities
  const badAmp = svgContent.match(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/g);
  if (badAmp) {
    throw new Error(`${filename}: unescaped '&' found in SVG`);
  }
  // Verify balanced open/close tags
  const tagStack = [];
  const tagRegex = /<\/?([a-zA-Z0-9:_-]+)(?:\s[^<>]*?)?(\/?)>/g;
  let match;
  const cleaned = svgContent.replace(/<\?[\s\S]*?\?>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  while ((match = tagRegex.exec(cleaned)) !== null) {
    const isClose = match[0].startsWith("</");
    const isSelfClose = match[2] === "/";
    const tag = match[1];
    if (isSelfClose) continue;
    if (isClose) {
      const top = tagStack.pop();
      if (top !== tag) {
        throw new Error(`${filename}: mismatched closing tag </${tag}> (expected </${top}>)`);
      }
    } else {
      tagStack.push(tag);
    }
  }
  if (tagStack.length > 0) {
    throw new Error(`${filename}: unclosed XML tags: ${tagStack.join(", ")}`);
  }
}

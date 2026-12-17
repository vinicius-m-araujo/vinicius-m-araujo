import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { renderIcon } from "./icons.mjs";
import { textToPixelBitmap } from "./pixel-font.mjs";
import {
  cardHeaderBar,
  escapeXml,
  seededRand,
  shortHash,
  validateSvg,
  wrapSvg,
} from "./svg-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const configPath = path.join(__dirname, "config.json");
const dataPath = path.join(__dirname, "data", "github.json");
const cardsDir = path.join(__dirname, "cards");

const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const MODES = ["light", "dark"];

function createSampleGithubData() {
  const rand = seededRand(20261215);
  const weeks = [];
  const start = new Date("2025-12-14T00:00:00Z");

  for (let w = 0; w < 53; w += 1) {
    const days = [];
    for (let d = 0; d < 7; d += 1) {
      const date = new Date(start);
      date.setUTCDate(start.getUTCDate() + w * 7 + d);
      const iso = date.toISOString().slice(0, 10);
      let count = 0;
      if (w >= 26 && w <= 28 && !(w === 28 && d > 2)) {
        count = 3 + Math.floor(rand() * 7);
      } else if (rand() > 0.42) {
        count = 1 + Math.floor(rand() * 8);
      }
      days.push({ date: iso, weekday: d, count });
    }
    weeks.push(days);
  }

  return {
    isSample: true,
    stats: {
      commits: 420,
      pullRequests: 28,
      issues: 14,
      stars: 12,
      repos: 32,
      followers: 8,
    },
    languages: [
      { name: "C#", percent: 54.0 },
      { name: "TypeScript", percent: 22.0 },
      { name: "Go", percent: 12.0 },
      { name: "HTML", percent: 6.0 },
      { name: "SCSS", percent: 4.0 },
      { name: "PowerShell", percent: 2.0 },
    ],
    calendar: {
      totalContributions: 615,
      weeks,
      currentStreak: { count: 4, start: "2026-12-12", end: "2026-12-15" },
      longestStreak: { count: 17, start: "2026-06-14", end: "2026-06-30" },
    },
  };
}

function loadGithubData() {
  if (!fs.existsSync(dataPath)) {
    return createSampleGithubData();
  }
  const parsed = JSON.parse(fs.readFileSync(dataPath, "utf8"));
  return { ...parsed, isSample: false };
}

async function loadAvatarGrid() {
  const avatarFile = path.resolve(rootDir, config.avatar?.path || "profile/avatar.jpg");
  if (!fs.existsSync(avatarFile)) {
    // Graceful fallback silhouette if no avatar file exists yet
    return Array.from({ length: 40 }, (_, r) =>
      Array.from({ length: 40 }, (_, c) => {
        const dx = (c - 19.5) / 14;
        const dy = (r - 17) / 15;
        const head = dx * dx + dy * dy < 0.72;
        const shoulders = r > 28 && Math.abs(c - 19.5) < 14;
        return head || shoulders ? 0.55 : 0.96;
      })
    );
  }

  const image = sharp(avatarFile);
  const meta = await image.metadata();
  const w = meta.width || 400;
  const h = meta.height || 400;

  let pipeline = sharp(avatarFile);
  const crop = config.avatar?.crop;
  if (crop && typeof crop.size === "number") {
    const side = Math.max(40, Math.round(Math.min(w, h) * crop.size));
    const left = Math.max(0, Math.min(w - side, Math.round(w * (crop.left ?? 0.25))));
    const top = Math.max(0, Math.min(h - side, Math.round(h * (crop.top ?? 0.05))));
    pipeline = pipeline.extract({ left, top, width: side, height: side });
  }

  const { data } = await pipeline
    .resize(40, 40, { fit: "cover", position: "attention" })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Measure central face luminance range for strong contrast normalization
  const innerSamples = [];
  for (let r = 6; r < 34; r += 1) {
    for (let c = 6; c < 34; c += 1) {
      innerSamples.push(data[r * 40 + c]);
    }
  }
  innerSamples.sort((a, b) => a - b);
  const p05 = innerSamples[Math.floor(innerSamples.length * 0.05)] ?? 20;
  const p95 = innerSamples[Math.floor(innerSamples.length * 0.95)] ?? 235;
  const span = Math.max(40, p95 - p05);

  // Detect whether corners are mostly bright (plain light background)
  const corners = [
    data[0],
    data[39],
    data[39 * 40],
    data[39 * 40 + 39],
  ];
  const avgCorner = corners.reduce((s, v) => s + v, 0) / corners.length;
  const hasLightBg = avgCorner > 195;

  // Flood-fill plain light exterior background from border pixels so inner whites (shirt/highlights) stay intact
  const bgMask = new Uint8Array(40 * 40);
  if (hasLightBg) {
    const queue = [];
    for (let i = 0; i < 40; i += 1) {
      queue.push(i, 39 * 40 + i, i * 40, i * 40 + 39);
    }
    while (queue.length > 0) {
      const idx = queue.pop();
      if (bgMask[idx] || data[idx] <= 236) continue;
      bgMask[idx] = 1;
      const r = Math.floor(idx / 40);
      const c = idx % 40;
      if (r > 0) queue.push((r - 1) * 40 + c);
      if (r < 39) queue.push((r + 1) * 40 + c);
      if (c > 0) queue.push(r * 40 + (c - 1));
      if (c < 39) queue.push(r * 40 + (c + 1));
    }
  }

  const grid = [];
  for (let r = 0; r < 40; r += 1) {
    const row = [];
    for (let c = 0; c < 40; c += 1) {
      const idx = r * 40 + c;
      const raw = data[idx];
      let norm = Math.max(0, Math.min(1, (raw - p05) / span));
      if (bgMask[idx]) {
        norm = 1.0;
      }
      row.push(norm);
    }
    grid.push(row);
  }
  return grid;
}

function wrapText(text, maxChars) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 2);
}

function formatDateShort(iso) {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

async function renderHeaderCard(mode, palette, avatarGrid) {
  const width = 1280;
  const height = 420;
  const squares = [];

  // Left: 40x40 portrait grid
  const avStartX = 32;
  const avStartY = 32;
  const avStep = 8.9;
  const avSq = 7.4;

  for (let r = 0; r < 40; r += 1) {
    for (let c = 0; c < 40; c += 1) {
      const norm = avatarGrid[r][c];
      const x = (avStartX + c * avStep).toFixed(1);
      const y = (avStartY + r * avStep).toFixed(1);

      let shadeIdx = 0;
      if (norm < 0.96) {
        const level = mode === "light" ? 1 - norm : norm;
        shadeIdx = Math.max(1, Math.min(6, Math.round(level * 5) + 1));
      }

      const fill = shadeIdx === 0 ? palette.squares[0] : palette.avatarShades[shadeIdx];
      const delay = ((c + r) * 0.016).toFixed(3);
      const opacity = shadeIdx === 0 ? "0.45" : "1";
      squares.push(
        `<rect class="pop" style="--d:${delay}s" x="${x}" y="${y}" width="${avSq}" height="${avSq}" rx="1.6" fill="${fill}" fill-opacity="${opacity}"/>`
      );
    }
  }

  // Right: 5x7 Pixel Name on contribution grid (auto-scaled for up to ~8+ characters)
  const bitmap = textToPixelBitmap(config.headerName || "VINI");
  const totalCols = Math.max(bitmap.cols + 4, 29);
  const totalRows = totalCols > 36 ? 13 : 11;
  const padLeft = Math.floor((totalCols - bitmap.cols) / 2);
  const padTop = Math.floor((totalRows - bitmap.rows) / 2);

  const gridStartX = 428;
  const availW = 820;
  const availH = 268;
  const cellW = availW / totalCols;
  const cellH = Math.min(24.4, Math.max(cellW * 1.15, availH / totalRows));
  const sqW = Number((cellW * 0.82).toFixed(1));
  const sqH = Number((cellH * 0.84).toFixed(1));
  const rx = Number(Math.max(2, Math.min(4, sqW * 0.17)).toFixed(1));
  const gridStartY = 34 + Math.max(0, (availH - totalRows * cellH) / 2);

  const rand = seededRand(1337);
  const nameRects = [];

  for (let r = 0; r < totalRows; r += 1) {
    for (let c = 0; c < totalCols; c += 1) {
      const x = (gridStartX + c * cellW).toFixed(1);
      const y = (gridStartY + r * cellH).toFixed(1);
      const br = r - padTop;
      const bc = c - padLeft;
      const isLetter =
        br >= 0 && br < bitmap.rows && bc >= 0 && bc < bitmap.cols && bitmap.grid[br][bc];

      // Base empty contribution square
      nameRects.push(
        `<rect x="${x}" y="${y}" width="${sqW}" height="${sqH}" rx="${rx}" fill="${palette.squares[0]}" fill-opacity="0.65"/>`
      );

      // Random contribution graph flicker that fades out as the name reveals
      if (rand() > 0.56) {
        const noiseShade = palette.squares[1 + Math.floor(rand() * 3)];
        const nd = (rand() * 0.35).toFixed(3);
        nameRects.push(
          `<rect class="noise-sq" style="--d:${nd}s" opacity="0" x="${x}" y="${y}" width="${sqW}" height="${sqH}" rx="${rx}" fill="${noiseShade}"/>`
        );
      }

      if (isLetter) {
        const delay = (0.35 + c * 0.025 + r * 0.012).toFixed(3);
        const sweepDelay = (1.35 + c * 0.022).toFixed(3);
        const letterFill = palette.squares[4];
        const sweepFill = palette.sweep || (mode === "dark" ? "#B8FFD0" : "#58C87B");
        nameRects.push(
          `<rect class="pop" style="--d:${delay}s" x="${x}" y="${y}" width="${sqW}" height="${sqH}" rx="${rx}" fill="${letterFill}"/>`,
          `<rect class="sweep" style="--d:${sweepDelay}s" opacity="0" x="${x}" y="${y}" width="${sqW}" height="${sqH}" rx="${rx}" fill="${sweepFill}"/>`
        );
      }
    }
  }

  const roleText = config.role || "";
  const locText = config.location || "";

  const body = `
    <g>${squares.join("")}</g>
    <g>${nameRects.join("")}</g>
    <text x="430" y="344" font-size="18" font-weight="700" fill="${palette.text}">${escapeXml(roleText)}</text>
    <rect class="pop" style="--d:0.9s" x="430" y="366" width="10" height="10" rx="2.5" fill="${palette.accent}"/>
    <text x="448" y="375.5" font-size="14" font-weight="400" fill="${palette.secondary}">${escapeXml(locText)}</text>
  `;

  return wrapSvg({
    width,
    height,
    palette,
    body,
    textForFont: `${roleText}${locText}`,
  });
}

async function renderAboutCard(mode, palette) {
  const width = 1280;
  const commits = config.about || [];
  const rowGap = 42;
  const startY = 82;
  const height = Math.max(230, startY + commits.length * rowGap + 20);

  const branchX = 44;
  const lastY = startY + (commits.length - 1) * rowGap;

  const rows = [];
  let textPool = "about git log --graph (HEAD -> main)";

  commits.forEach((item, idx) => {
    const y = startY + idx * rowGap;
    const hash = shortHash(`${item.message}|${item.date}|${idx}`);
    const delay = (0.18 + idx * 0.24).toFixed(2);
    const isHead = idx === 0;
    const headLabel = isHead ? "(HEAD -> main) " : "";
    textPool += hash + headLabel + item.message + item.date;

    const msgX = isHead ? 270 : 142;

    rows.push(`
      <circle class="pop" style="--d:${delay}s" cx="${branchX}" cy="${y - 4}" r="5.5" fill="${isHead ? palette.accent : palette.squares[3]}" stroke="${palette.card}" stroke-width="2"/>
      <text class="fade" style="--d:${delay}s" x="66" y="${y}" font-size="13" font-weight="400" fill="${palette.secondary}">${escapeXml(hash)}</text>
      ${
        isHead
          ? `<text class="fade" style="--d:${delay}s" x="138" y="${y}" font-size="13" font-weight="700" fill="${palette.accent}">${escapeXml("(HEAD -> main)")}</text>`
          : ""
      }
      <text class="fade" style="--d:${delay}s" x="${msgX}" y="${y}" font-size="14" font-weight="${isHead ? "700" : "400"}" fill="${palette.text}">${escapeXml(item.message)}</text>
      <text class="fade" style="--d:${delay}s" x="${width - 32}" y="${y}" text-anchor="end" font-size="13" font-weight="400" fill="${palette.secondary}">${escapeXml(item.date)}</text>
    `);
  });

  const lineLen = Math.max(1, lastY - startY);
  const body = `
    ${cardHeaderBar({ width, title: "about", cmd: "git log --graph", palette })}
    <line class="branch-line" style="--len:${lineLen}" stroke-dasharray="${lineLen}" x1="${branchX}" y1="${startY - 4}" x2="${branchX}" y2="${lastY - 4}" stroke="${palette.accent}" stroke-width="2.5" stroke-linecap="round"/>
    ${rows.join("\n")}
  `;

  return wrapSvg({ width, height, palette, body, textForFont: textPool });
}

async function renderStackCard(mode, palette) {
  const width = 1280;
  const tools = (config.stack || []).slice(0, 16);
  const cols = 8;
  const rowsCount = Math.ceil(tools.length / cols);
  const tileW = 138;
  const tileH = 92;
  const gapX = 14;
  const gapY = 16;
  const startX = 39;
  const startY = 66;
  const height = startY + rowsCount * tileH + (rowsCount - 1) * gapY + 28;

  let textPool = `stack ls ~/stack | wc -l ${tools.length}`;
  const tiles = [];

  tools.forEach((tool, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = startX + c * (tileW + gapX);
    const y = startY + r * (tileH + gapY);
    const delay = (0.1 + idx * 0.07).toFixed(2);
    textPool += tool.name;

    tiles.push(`
      <g class="flip" style="--d:${delay}s">
        <rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="10" fill="${palette.squares[0]}" fill-opacity="0.55" stroke="${palette.border}" stroke-width="1"/>
        ${renderIcon(tool.icon, palette.accent, x + tileW / 2 - 16, y + 18, 32)}
        <text x="${x + tileW / 2}" y="${y + 73}" text-anchor="middle" font-size="12" font-weight="400" fill="${palette.text}">${escapeXml(tool.name)}</text>
      </g>
    `);
  });

  const body = `
    ${cardHeaderBar({ width, title: "stack", cmd: `ls ~/stack | wc -l ${tools.length}`, palette })}
    ${tiles.join("\n")}
  `;

  return wrapSvg({ width, height, palette, body, textForFont: textPool });
}

async function renderStatsCard(mode, palette, ghData) {
  const width = 630;
  const height = 290;
  const stats = ghData.stats || {};

  const metrics = [
    { label: "Commits", value: stats.commits || 0, ref: 1500 },
    { label: "PRs", value: stats.pullRequests || 0, ref: 120 },
    { label: "Issues", value: stats.issues || 0, ref: 120 },
    { label: "Stars", value: stats.stars || 0, ref: 150 },
    { label: "Repos", value: stats.repos || 0, ref: 100 },
  ];

  let textPool = "stats github overview Sample data";
  const baseY = 232;
  const blockW = 46;
  const blockH = 11;
  const blockGap = 4;
  const cols = [];

  metrics.forEach((m, idx) => {
    const cx = 75 + idx * 120;
    const valStr = String(m.value);
    textPool += m.label + valStr;

    const blocksCount =
      m.value <= 0
        ? 1
        : Math.max(2, Math.min(9, Math.round((Math.log10(m.value + 1) / Math.log10(m.ref + 1)) * 9)));

    const tower = [];
    for (let b = 0; b < blocksCount; b += 1) {
      const by = baseY - (b + 1) * (blockH + blockGap);
      const shadeIdx = Math.min(4, 1 + Math.floor((b / 8) * 4));
      const delay = (0.12 + idx * 0.14 + b * 0.055).toFixed(3);
      tower.push(
        `<rect class="drop" style="--d:${delay}s" x="${cx - blockW / 2}" y="${by}" width="${blockW}" height="${blockH}" rx="2.5" fill="${palette.squares[shadeIdx]}"/>`
      );
    }

    const topY = baseY - blocksCount * (blockH + blockGap) - 10;
    const labelDelay = (0.18 + idx * 0.14 + blocksCount * 0.055).toFixed(3);
    cols.push(`
      ${tower.join("\n")}
      <text class="fade" style="--d:${labelDelay}s" x="${cx}" y="${topY}" text-anchor="middle" font-size="14" font-weight="700" fill="${palette.text}">${escapeXml(valStr)}</text>
      <text x="${cx}" y="258" text-anchor="middle" font-size="12" font-weight="400" fill="${palette.secondary}">${escapeXml(m.label)}</text>
    `);
  });

  const body = `
    ${cardHeaderBar({
      width,
      title: "stats",
      cmd: "github overview",
      palette,
      sampleBadge: ghData.isSample,
    })}
    ${cols.join("\n")}
  `;

  return wrapSvg({ width, height, palette, body, textForFont: textPool });
}

async function renderLanguagesCard(mode, palette, ghData) {
  const width = 630;
  const height = 290;
  const rawLangs = (ghData.languages || []).slice(0, 5);
  const usedPct = rawLangs.reduce((s, l) => s + l.percent, 0);
  const langs = [...rawLangs];
  if (usedPct < 99.5 && rawLangs.length > 0) {
    const rem = Math.max(0, Math.round((100 - usedPct) * 10) / 10);
    if (rem >= 0.5) {
      langs.push({ name: "Other", percent: rem });
    }
  }

  const langShades = palette.langShades || [
    palette.squares[4],
    palette.squares[3],
    palette.squares[2],
    palette.accent,
    palette.squares[1],
    palette.secondary,
  ];

  // Allocate exact 100 squares
  const counts = langs.map((l) => Math.round(l.percent));
  let totalSq = counts.reduce((s, v) => s + v, 0);
  if (counts.length > 0 && totalSq !== 100) {
    counts[0] = Math.max(1, counts[0] + (100 - totalSq));
  }

  const cellColors = [];
  counts.forEach((cnt, idx) => {
    for (let i = 0; i < cnt; i += 1) {
      if (cellColors.length < 100) {
        cellColors.push(langShades[idx % langShades.length]);
      }
    }
  });
  while (cellColors.length < 100) {
    cellColors.push(palette.squares[0]);
  }

  const gridStartX = 40;
  const gridStartY = 66;
  const step = 19;
  const sqSize = 15.5;
  const squares = [];

  for (let idx = 0; idx < 100; idx += 1) {
    const r = Math.floor(idx / 10);
    const c = idx % 10;
    const x = gridStartX + c * step;
    const y = gridStartY + r * step;
    const delay = (0.08 + idx * 0.014).toFixed(3);
    squares.push(
      `<rect class="pop" style="--d:${delay}s" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="3" fill="${cellColors[idx]}"/>`
    );
  }

  let textPool = "languages top breakdown Sample data %";
  const legendItems = [];
  langs.forEach((lang, idx) => {
    const ly = 84 + idx * 30;
    const color = langShades[idx % langShades.length];
    const pctText = `${lang.percent.toFixed(1)}%`;
    const delay = (0.2 + idx * 0.12).toFixed(2);
    textPool += lang.name + pctText;

    legendItems.push(`
      <g class="fade" style="--d:${delay}s">
        <rect x="272" y="${ly - 10}" width="12" height="12" rx="3" fill="${color}"/>
        <text x="294" y="${ly}" font-size="13" font-weight="700" fill="${palette.text}">${escapeXml(lang.name)}</text>
        <text x="594" y="${ly}" text-anchor="end" font-size="13" font-weight="400" fill="${palette.secondary}">${escapeXml(pctText)}</text>
      </g>
    `);
  });

  const body = `
    ${cardHeaderBar({
      width,
      title: "languages",
      cmd: "top breakdown",
      palette,
      sampleBadge: ghData.isSample,
    })}
    <g>${squares.join("")}</g>
    <g>${legendItems.join("\n")}</g>
  `;

  return wrapSvg({ width, height, palette, body, textForFont: textPool });
}

async function renderStreakCard(mode, palette, ghData) {
  const width = 1280;
  const height = 310;
  const cal = ghData.calendar || {};
  const weeks = (cal.weeks || []).slice(-53);
  const longest = cal.longestStreak || { count: 0, start: null, end: null };
  const current = cal.currentStreak || { count: 0, start: null, end: null };

  const maxCount = Math.max(
    1,
    ...weeks.flat().map((d) => d.count || 0)
  );

  const startX = 36;
  const startY = 86;
  const step = 15;
  const sq = 12;

  const cells = [];
  const monthLabels = [];
  let lastMonth = "";
  let textPool = "streak contributions Sample data Total Contributions Current Streak Longest Streak days Less More Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec";

  // Find longest streak day sequence index for staggered highlight
  let streakIdx = 0;

  weeks.forEach((week, wIdx) => {
    const firstDay = week[0];
    if (firstDay?.date) {
      const m = new Date(`${firstDay.date}T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        timeZone: "UTC",
      });
      if (m !== lastMonth && wIdx < 51) {
        lastMonth = m;
        monthLabels.push(
          `<text x="${startX + wIdx * step}" y="72" font-size="10.5" font-weight="400" fill="${palette.secondary}">${escapeXml(m)}</text>`
        );
      }
    }

    week.forEach((day, dIdx) => {
      const x = startX + wIdx * step;
      const y = startY + (day.weekday ?? dIdx) * step;
      const cnt = day.count || 0;
      let level = 0;
      if (cnt > 0) {
        level = Math.max(1, Math.min(4, Math.ceil((cnt / maxCount) * 4)));
      }
      const delay = (0.05 + wIdx * 0.022 + dIdx * 0.008).toFixed(3);
      cells.push(
        `<rect class="pop" style="--d:${delay}s" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${palette.squares[level]}"/>`
      );

      if (
        longest.start &&
        longest.end &&
        day.date >= longest.start &&
        day.date <= longest.end &&
        cnt > 0
      ) {
        const hiDelay = (1.6 + streakIdx * 0.055).toFixed(3);
        streakIdx += 1;
        const hiColor = palette.streakHi || (mode === "dark" ? "#DFB8FF" : "#4C1D95");
        cells.push(
          `<rect class="streak-hi" style="--d:${hiDelay}s" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${hiColor}" stroke="${palette.card}" stroke-width="1"/>`
        );
      }
    });
  });

  // Less -> More legend under calendar
  const legendY = 216;
  const legendItems = [
    `<text x="${startX}" y="${legendY + 9.5}" font-size="11" fill="${palette.secondary}">Less</text>`,
    ...palette.squares.map(
      (col, idx) =>
        `<rect x="${startX + 36 + idx * 15}" y="${legendY}" width="11.5" height="11.5" rx="2.5" fill="${col}"/>`
    ),
    `<text x="${startX + 36 + 5 * 15 + 6}" y="${legendY + 9.5}" font-size="11" fill="${palette.secondary}">More</text>`,
  ];

  // Right side metric cards
  const metrics = [
    {
      title: "Total Contributions",
      value: `${cal.totalContributions || 0}`,
      sub: "Past 12 months",
    },
    {
      title: "Current Streak",
      value: `${current.count || 0} days`,
      sub: current.start ? `${formatDateShort(current.start)} - ${formatDateShort(current.end)}` : "No active streak",
    },
    {
      title: "Longest Streak",
      value: `${longest.count || 0} days`,
      sub: longest.start ? `${formatDateShort(longest.start)} - ${formatDateShort(longest.end)}` : "No streak yet",
    },
  ];

  const metricBoxes = metrics.map((m, idx) => {
    const bx = 864;
    const by = 68 + idx * 66;
    const bw = 384;
    const bh = 56;
    const delay = (0.4 + idx * 0.18).toFixed(2);
    textPool += m.title + m.value + m.sub;

    return `
      <g class="fade" style="--d:${delay}s">
        <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="8" fill="${palette.squares[0]}" fill-opacity="0.5" stroke="${palette.border}" stroke-width="1"/>
        <text x="${bx + 16}" y="${by + 23}" font-size="12" font-weight="400" fill="${palette.secondary}">${escapeXml(m.title)}</text>
        <text x="${bx + 16}" y="${by + 43}" font-size="12" font-weight="400" fill="${palette.secondary}">${escapeXml(m.sub)}</text>
        <text x="${bx + bw - 16}" y="${by + 36}" text-anchor="end" font-size="20" font-weight="700" fill="${palette.accent}">${escapeXml(m.value)}</text>
      </g>
    `;
  });

  const body = `
    ${cardHeaderBar({
      width,
      title: "streak",
      cmd: "contributions",
      palette,
      sampleBadge: ghData.isSample,
    })}
    <g>${monthLabels.join("")}</g>
    <g>${cells.join("")}</g>
    <g>${legendItems.join("")}</g>
    <g>${metricBoxes.join("")}</g>
  `;

  return wrapSvg({ width, height, palette, body, textForFont: textPool });
}

async function renderProjectsHeaderCard(mode, palette) {
  const width = 1280;
  const height = 64;
  const count = (config.projects || []).length;
  const cmd = `featured repositories (${count})`;

  const body = `
    ${cardHeaderBar({ x: 28, y: 26, width, title: "projects", cmd, palette })}
    <g class="fade" style="--d:0.2s">
      ${[0, 1, 2, 3]
        .map(
          (i) =>
            `<rect x="${width - 84 + i * 15}" y="27" width="10" height="10" rx="2.5" fill="${palette.squares[1 + i]}"/>`
        )
        .join("")}
    </g>
  `;

  return wrapSvg({ width, height, palette, body, textForFont: `projects ${cmd}` });
}

async function renderProjectCard(project, index, mode, palette) {
  const width = 630;
  const height = 195;
  const lines = wrapText(project.description, 56);
  const tags = (project.tags || []).slice(0, 3);

  let textPool = `${project.name}${project.description}${project.language}${tags.join("")}↗`;

  const delayBase = (0.1 + index * 0.14).toFixed(2);
  const accentSquares = [0, 1, 2, 3].map((i) => {
    const d = (0.12 + index * 0.14 + i * 0.06).toFixed(2);
    return `<rect class="pop" style="--d:${d}s" x="${28 + i * 14}" y="26" width="9" height="9" rx="2" fill="${palette.squares[1 + i]}"/>`;
  });

  const descSvg = lines
    .map(
      (line, li) =>
        `<text class="fade" style="--d:${(Number(delayBase) + 0.12 + li * 0.08).toFixed(2)}s" x="28" y="${96 + li * 22}" font-size="13.5" font-weight="400" fill="${palette.secondary}">${escapeXml(line)}</text>`
    )
    .join("\n");

  let tagX = width - 28;
  const tagSvg = [];
  for (let i = tags.length - 1; i >= 0; i -= 1) {
    const tag = tags[i];
    const tw = Math.max(54, tag.length * 7.6 + 18);
    tagX -= tw;
    const d = (Number(delayBase) + 0.22 + i * 0.06).toFixed(2);
    tagSvg.push(`
      <g class="pop" style="--d:${d}s">
        <rect x="${tagX}" y="146" width="${tw}" height="24" rx="5" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
        <text x="${tagX + tw / 2}" y="162" text-anchor="middle" font-size="11" font-weight="400" fill="${palette.text}">${escapeXml(tag)}</text>
      </g>
    `);
    tagX -= 8;
  }

  const body = `
    ${accentSquares.join("")}
    <text x="28" y="64" font-size="20" font-weight="700" fill="${palette.text}">${escapeXml(project.name)}</text>
    <text class="pop" style="--d:${delayBase}s" x="${width - 28}" y="58" text-anchor="end" font-size="16" font-weight="700" fill="${palette.accent}">↗</text>
    ${descSvg}
    <g>
      <rect class="pop" style="--d:${(Number(delayBase) + 0.15).toFixed(2)}s" x="28" y="152" width="11" height="11" rx="3" fill="${palette.accent}"/>
      <text x="46" y="162" font-size="12.5" font-weight="700" fill="${palette.text}">${escapeXml(project.language)}</text>
    </g>
    ${tagSvg.join("")}
  `;

  return wrapSvg({ width, height, palette, body, textForFont: textPool });
}

async function renderLinkCard(link, index, mode, palette) {
  const width = 380;
  const height = 76;
  const delay = (0.1 + index * 0.14).toFixed(2);

  const body = `
    <g class="flip" style="--d:${delay}s">
      <rect x="18" y="18" width="40" height="40" rx="8" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
      ${renderIcon(link.icon, palette.accent, 26, 26, 24)}
      <rect x="${width - 54}" y="33" width="10" height="10" rx="2.5" fill="${palette.squares[2]}"/>
    </g>
    <text x="74" y="44" font-size="16" font-weight="700" fill="${palette.text}">${escapeXml(link.label)}</text>
    <text x="${width - 24}" y="44" text-anchor="end" font-size="15" font-weight="700" fill="${palette.accent}">↗</text>
  `;

  return wrapSvg({
    width,
    height,
    palette,
    body,
    textForFont: `${link.label}↗`,
  });
}

async function renderFooterCard(mode, palette) {
  const width = 1280;
  const height = 114;
  const cmd = "$ git push origin main";
  const status = "Everything up-to-date";

  const barCount = 34;
  const barStartX = 32;
  const barY = 66;
  const barStep = 17;
  const barSq = 13;

  const bars = [];
  for (let i = 0; i < barCount; i += 1) {
    const shade = palette.squares[1 + Math.min(3, Math.floor((i / barCount) * 4))];
    const delay = (0.12 + i * 0.05).toFixed(3);
    bars.push(
      `<rect x="${barStartX + i * barStep}" y="${barY}" width="${barSq}" height="${barSq}" rx="2.5" fill="${palette.squares[0]}"/>`,
      `<rect class="pop" style="--d:${delay}s" x="${barStartX + i * barStep}" y="${barY}" width="${barSq}" height="${barSq}" rx="2.5" fill="${shade}"/>`
    );
  }

  const statusX = barStartX + barCount * barStep + 18;
  const body = `
    <rect x="32" y="26" width="10" height="10" rx="2.5" fill="${palette.accent}"/>
    <text class="fade" style="--d:0.05s" x="50" y="36" font-size="14" font-weight="700" fill="${palette.text}">${escapeXml(cmd)}</text>
    <g>${bars.join("")}</g>
    <g class="after-bar">
      <rect x="${statusX}" y="${barY + 1}" width="11" height="11" rx="2.5" fill="${palette.accent}"/>
      <text x="${statusX + 18}" y="${barY + 11}" font-size="13.5" font-weight="700" fill="${palette.accent}">${escapeXml(status)}</text>
    </g>
  `;

  return wrapSvg({ width, height, palette, body, textForFont: `${cmd}${status}` });
}

function pictureTag(name, alt, widthAttr) {
  return [
    `<picture>`,
    `  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg" />`,
    `  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg" />`,
    `  <img alt="${escapeXml(alt)}" src="profile/cards/${name}-dark.svg" width="${widthAttr}" />`,
    `</picture>`,
  ].join("\n");
}

function buildReadme(projects, links) {
  const projectPairs = [];
  for (let i = 0; i < projects.length; i += 2) {
    const pair = projects.slice(i, i + 2).map((p, offset) => {
      const idx = i + offset + 1;
      return `<a href="${escapeXml(p.url)}">\n${pictureTag(`project-${idx}`, `${p.name}: ${p.description}`, "49%")}\n</a>`;
    });
    projectPairs.push(`<p align="center">\n${pair.join("\n&nbsp;\n")}\n</p>`);
  }

  const linkItems = links.map(
    (l, idx) =>
      `<a href="${escapeXml(l.url)}">\n${pictureTag(`link-${idx + 1}`, `${l.label} link`, "23%")}\n</a>`
  );

  return [
    `<p align="center">`,
    pictureTag("header", `${config.headerName} - GitHub profile header`, "100%"),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag("about", "About me git log", "100%"),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag("stack", "Tech stack tools", "100%"),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag("stats", "GitHub statistics", "49%"),
    `&nbsp;`,
    pictureTag("languages", "Top languages breakdown", "49%"),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag("streak", "GitHub contribution streak", "100%"),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag("projects-header", "Featured projects header", "100%"),
    `</p>`,
    ``,
    ...projectPairs,
    ``,
    `<p align="center">`,
    linkItems.join("\n&nbsp;\n"),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag("footer", "git push origin main footer", "100%"),
    `</p>`,
    ``,
  ].join("\n");
}

function buildPreviewHtml(projects, links) {
  const renderBlock = (theme) => {
    const card = (name, w = "100%") =>
      `<img src="profile/cards/${name}-${theme}.svg" alt="${name}" style="width:${w};display:block;" />`;

    const projectPairs = [];
    for (let i = 0; i < projects.length; i += 2) {
      const pair = projects.slice(i, i + 2).map((p, offset) => {
        const idx = i + offset + 1;
        return `<a href="${escapeXml(p.url)}" target="_blank" style="width:49%;display:block;">${card(`project-${idx}`, "100%")}</a>`;
      });
      projectPairs.push(`<div class="row-2">${pair.join("")}</div>`);
    }

    const linkBtns = links
      .map(
        (l, idx) =>
          `<a href="${escapeXml(l.url)}" target="_blank" style="width:23%;display:block;">${card(`link-${idx + 1}`, "100%")}</a>`
      )
      .join("");

    return `
      <section class="panel ${theme}">
        <h2>${theme.toUpperCase()} MODE (GitHub README width: 890px)</h2>
        <div class="readme-col">
          ${card("header")}
          ${card("about")}
          ${card("stack")}
          <div class="row-2">
            <div style="width:49%;">${card("stats")}</div>
            <div style="width:49%;">${card("languages")}</div>
          </div>
          ${card("streak")}
          ${card("projects-header")}
          ${projectPairs.join("")}
          <div class="row-links">${linkBtns}</div>
          ${card("footer")}
        </div>
      </section>
    `;
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeXml(config.username)} — README Preview</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #101418; color: #e6edf3; }
    .wrap { display: grid; grid-template-columns: 1fr; gap: 32px; padding: 28px; }
    .panel { border-radius: 14px; padding: 24px; border: 1px solid #30363d; }
    .panel.dark { background: #0d1117; color: #f0f6fc; }
    .panel.light { background: #ffffff; color: #1f2328; }
    .panel h2 { margin: 0 0 18px; font-size: 14px; letter-spacing: 0.06em; text-align: center; opacity: 0.8; }
    .readme-col { max-width: 890px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
    .row-2 { display: flex; justify-content: space-between; gap: 2%; }
    .row-links { display: flex; justify-content: center; gap: 16px; }
  </style>
</head>
<body>
  <div class="wrap">
    ${renderBlock("dark")}
    ${renderBlock("light")}
  </div>
</body>
</html>
`;
}

async function main() {
  fs.mkdirSync(cardsDir, { recursive: true });
  const ghData = loadGithubData();
  const avatarGrid = await loadAvatarGrid();
  const projects = (config.projects || []).slice(0, 4);
  const links = config.links || [];

  const outputs = [];

  for (const mode of MODES) {
    const palette = config.theme[mode];
    const cards = [
      ["header", await renderHeaderCard(mode, palette, avatarGrid)],
      ["about", await renderAboutCard(mode, palette)],
      ["stack", await renderStackCard(mode, palette)],
      ["stats", await renderStatsCard(mode, palette, ghData)],
      ["languages", await renderLanguagesCard(mode, palette, ghData)],
      ["streak", await renderStreakCard(mode, palette, ghData)],
      ["projects-header", await renderProjectsHeaderCard(mode, palette)],
      ["footer", await renderFooterCard(mode, palette)],
    ];

    for (let i = 0; i < projects.length; i += 1) {
      cards.push([`project-${i + 1}`, await renderProjectCard(projects[i], i, mode, palette)]);
    }

    for (let i = 0; i < links.length; i += 1) {
      cards.push([`link-${i + 1}`, await renderLinkCard(links[i], i, mode, palette)]);
    }

    for (const [name, svg] of cards) {
      const filename = `${name}-${mode}.svg`;
      validateSvg(svg, filename);
      fs.writeFileSync(path.join(cardsDir, filename), svg, "utf8");
      outputs.push(filename);
    }
  }

  fs.writeFileSync(path.join(rootDir, "README.md"), buildReadme(projects, links), "utf8");
  fs.writeFileSync(path.join(rootDir, "preview.html"), buildPreviewHtml(projects, links), "utf8");

  console.log(`Rendered and validated ${outputs.length} SVG cards (${ghData.isSample ? "sample data" : "live GitHub data"}).`);
  console.log("Updated README.md and preview.html.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

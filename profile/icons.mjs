import * as simpleIcons from "simple-icons";

const BY_SLUG = new Map();
for (const value of Object.values(simpleIcons)) {
  if (value && typeof value === "object" && typeof value.slug === "string" && typeof value.path === "string") {
    BY_SLUG.set(value.slug.toLowerCase(), value.path);
  }
}

// Custom 24x24 SVG markup for icons not present in simple-icons
const CUSTOM_ICONS = {
  csharp: (color) => `
    <path d="M12 2.2 20.5 7.1v9.8L12 21.8 3.5 16.9V7.1L12 2.2Z" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M12.2 8.7a3.6 3.6 0 1 0 0 6.6" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M14.7 10.6h3.6M14.7 13.4h3.6M15.8 9.4v5.2M17.4 9.4v5.2" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round"/>
  `,
  sqlserver: (color) => `
    <ellipse cx="12" cy="6" rx="7" ry="2.6" fill="none" stroke="${color}" stroke-width="1.8"/>
    <path d="M5 6v6c0 1.44 3.13 2.6 7 2.6s7-1.16 7-2.6V6" fill="none" stroke="${color}" stroke-width="1.8"/>
    <path d="M5 12v6c0 1.44 3.13 2.6 7 2.6s7-1.16 7-2.6v-6" fill="none" stroke="${color}" stroke-width="1.8"/>
  `,
  linkedin: (color) => `
    <rect x="3" y="3" width="18" height="18" rx="3.5" fill="none" stroke="${color}" stroke-width="1.8"/>
    <circle cx="8" cy="8.2" r="1.15" fill="${color}"/>
    <path d="M8 11.2v5.8M11.6 17v-5.8M11.6 13.2a2.6 2.6 0 0 1 4.9 1.2V17" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  `,
};

export function renderIcon(slug, color, x, y, size) {
  const key = String(slug || "").toLowerCase();
  const scale = (size / 24).toFixed(4);

  if (CUSTOM_ICONS[key]) {
    return `<g transform="translate(${x}, ${y}) scale(${scale})">${CUSTOM_ICONS[key](color)}</g>`;
  }

  const siPath = BY_SLUG.get(key);
  if (siPath) {
    return `<g transform="translate(${x}, ${y}) scale(${scale})"><path d="${siPath}" fill="${color}"/></g>`;
  }

  // Fallback simple line icon
  return `<g transform="translate(${x}, ${y}) scale(${scale})">
    <rect x="3" y="4" width="18" height="16" rx="2.5" fill="none" stroke="${color}" stroke-width="1.8"/>
    <path d="m8 9 3 3-3 3M13 15h3.5" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`;
}

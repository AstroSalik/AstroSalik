import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const USERNAME = process.env.GH_USERNAME || "AstroSalik";
const TOKEN = process.env.GH_PAT || process.env.GITHUB_TOKEN || "";
const USE_PRIVATE = Boolean(process.env.GH_PAT);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, "..", "assets", "telemetry.svg");

const PALETTE = ["#38bdf8", "#818cf8", "#34d399", "#64748b"];

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

async function ghFetch(url) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": `${USERNAME}-telemetry-updater`,
  };
  if (TOKEN) {
    headers.Authorization = `Bearer ${TOKEN}`;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub API ${res.status} for ${url}: ${body}`);
  }
  return res.json();
}

async function collectLanguageStats() {
  const reposUrl = USE_PRIVATE
    ? "https://api.github.com/user/repos?per_page=100&affiliation=owner"
    : `https://api.github.com/users/${encodeURIComponent(USERNAME)}/repos?per_page=100&type=owner`;

  const allRepos = await ghFetch(reposUrl);
  const ownedRepos = allRepos.filter((r) => !r.fork);

  const totals = new Map();
  for (const repo of ownedRepos) {
    const langs = await ghFetch(repo.languages_url);
    for (const [lang, bytes] of Object.entries(langs)) {
      totals.set(lang, (totals.get(lang) || 0) + bytes);
    }
  }

  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const totalBytes = sorted.reduce((acc, [, b]) => acc + b, 0);

  if (totalBytes === 0) {
    return {
      repoCount: ownedRepos.length,
      scopeLabel: USE_PRIVATE ? "REPOSITORIES" : "PUBLIC REPOS",
      items: [{ name: "TypeScript", pct: 100, color: PALETTE[0] }],
    };
  }

  const topThree = sorted.slice(0, 3).map(([name, bytes], idx) => ({
    name,
    bytes,
    color: PALETTE[idx],
  }));

  const rest = sorted.slice(3);
  if (rest.length > 0) {
    const restBytes = rest.reduce((acc, [, b]) => acc + b, 0);
    const restNames = rest.map(([n]) => n);
    let label = "Other";
    if (restNames.length === 1) {
      label = restNames[0];
    } else if (restNames.every((n) => n === "CSS" || n === "HTML")) {
      label = "CSS & HTML";
    }
    topThree.push({ name: label, bytes: restBytes, color: PALETTE[3] });
  }

  const items = topThree.map((item) => ({
    name: item.name,
    pct: Number(((item.bytes / totalBytes) * 100).toFixed(1)),
    color: item.color,
  }));

  return {
    repoCount: ownedRepos.length,
    scopeLabel: USE_PRIVATE ? `${ownedRepos.length} REPOS` : `${ownedRepos.length} PUBLIC REPOS`,
    items,
  };
}

function buildBarSegments(items) {
  const startX = 28;
  const totalWidth = 398;
  const gap = 1.5;
  const visible = items.filter((item) => item.pct > 0);
  const gapTotal = gap * Math.max(0, visible.length - 1);
  const usable = totalWidth - gapTotal;

  const rawWidths = visible.map((item) => Math.max(3, (item.pct / 100) * usable));
  const widthSum = rawWidths.reduce((a, b) => a + b, 0);
  if (rawWidths.length > 0) {
    rawWidths[0] = Math.max(3, rawWidths[0] + (usable - widthSum));
  }

  let cursor = startX;
  return visible.map((item, idx) => {
    const w = Number(rawWidths[idx].toFixed(1));
    const rect = `<rect x="${cursor.toFixed(1)}" y="78" width="${w}" height="10" fill="${item.color}" />`;
    cursor += w + gap;
    return rect;
  });
}

function buildLegendRows(items) {
  const positions = [
    { dotX: 33, textX: 44, valX: 196, y: 116 },
    { dotX: 242, textX: 253, valX: 426, y: 116 },
    { dotX: 33, textX: 44, valX: 196, y: 144 },
    { dotX: 242, textX: 253, valX: 426, y: 144 },
  ];

  return items.slice(0, 4).map((item, idx) => {
    const pos = positions[idx];
    return [
      `<circle cx="${pos.dotX}" cy="${pos.y - 4}" r="3.5" fill="${item.color}" />`,
      `<text x="${pos.textX}" y="${pos.y}" fill="#cbd5e1">${escapeXml(item.name)}</text>`,
      `<text x="${pos.valX}" y="${pos.y}" text-anchor="end" class="mono" font-size="11" fill="#94a3b8">${item.pct.toFixed(1)}%</text>`,
    ].join("\n    ");
  });
}

function renderSvg({ scopeLabel, items }) {
  const segments = buildBarSegments(items).join("\n    ");
  const legend = buildLegendRows(items).join("\n\n    ");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 192" width="100%" role="img" aria-label="AstroSalik — Codebase Spectrum and Mission Telemetry">
  <defs>
    <linearGradient id="panelBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#050810" />
      <stop offset="100%" stop-color="#09101d" />
    </linearGradient>

    <linearGradient id="shimmerGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0" />
      <stop offset="50%" stop-color="#ffffff" stop-opacity="0.32" />
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
    </linearGradient>

    <clipPath id="barClip">
      <rect x="28" y="78" width="398" height="10" rx="5" />
    </clipPath>

    <style>
      .sans {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
      }
      .mono {
        font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
      }
      .shimmer {
        animation: sweepBar 5.5s ease-in-out infinite;
      }
      .live-dot {
        animation: livePulse 2.6s ease-in-out infinite;
      }
      @keyframes sweepBar {
        0% { transform: translateX(-140px); }
        100% { transform: translateX(460px); }
      }
      @keyframes livePulse {
        0%, 100% { opacity: 0.45; }
        50% { opacity: 1; }
      }
    </style>
  </defs>

  <!-- Card Shell -->
  <rect x="1" y="1" width="898" height="190" rx="12" fill="url(#panelBg)" />

  <!-- Subtle Center Divider -->
  <line x1="450" y1="22" x2="450" y2="170" stroke="#1e293b" stroke-width="1" />

  <!-- LEFT PANEL: CODEBASE SPECTRUM -->
  <text x="28" y="38" class="mono" font-size="10" fill="#38bdf8" letter-spacing="1.6">
    CODEBASE SPECTRUM
  </text>
  <text x="426" y="38" text-anchor="end" class="mono" font-size="9.5" fill="#64748b" letter-spacing="1.1">
    ${escapeXml(scopeLabel)}
  </text>

  <text x="28" y="61" class="sans" font-size="13.5" font-weight="600" fill="#e2e8f0">
    Language Distribution Across GitHub Source
  </text>

  <!-- Segmented Telemetry Bar -->
  <rect x="28" y="78" width="398" height="10" rx="5" fill="#0f172a" />
  <g clip-path="url(#barClip)">
    ${segments}
    <rect x="28" y="78" width="90" height="10" fill="url(#shimmerGrad)" class="shimmer" />
  </g>

  <!-- Legend Grid (2x2) -->
  <g font-size="11.5" class="sans">
    ${legend}
  </g>

  <text x="28" y="170" class="mono" font-size="9" fill="#64748b" letter-spacing="1.1">
    NEXT.JS · TYPESCRIPT · SUPABASE · ELECTRON · PRISMA
  </text>

  <!-- RIGHT PANEL: MISSION TELEMETRY -->
  <text x="474" y="38" class="mono" font-size="10" fill="#38bdf8" letter-spacing="1.6">
    FLIGHT LOG // TELEMETRY
  </text>
  <g transform="translate(872, 34)">
    <circle cx="-55" cy="0" r="3" fill="#34d399" class="live-dot" />
    <text x="0" y="4" text-anchor="end" class="mono" font-size="9.5" fill="#34d399" letter-spacing="1.2">
      NOMINAL
    </text>
  </g>

  <!-- Instrument Key-Value Rows -->
  <g font-size="11.5">
    <text x="474" y="70" class="mono" font-size="10" fill="#64748b" letter-spacing="1.1">STATION</text>
    <text x="872" y="70" text-anchor="end" class="sans" fill="#e2e8f0">Kashmir, India · 34.30° N, 74.47° E</text>
    <line x1="474" y1="82" x2="872" y2="82" stroke="#1e293b" stroke-opacity="0.7" stroke-width="1" />

    <text x="474" y="102" class="mono" font-size="10" fill="#64748b" letter-spacing="1.1">VENTURE</text>
    <text x="872" y="102" text-anchor="end" class="sans" fill="#e2e8f0">Zoonigia Pvt. Ltd. — Founder</text>
    <line x1="474" y1="114" x2="872" y2="114" stroke="#1e293b" stroke-opacity="0.7" stroke-width="1" />

    <text x="474" y="134" class="mono" font-size="10" fill="#64748b" letter-spacing="1.1">SCIENCE</text>
    <text x="872" y="134" text-anchor="end" class="sans" fill="#e2e8f0">IASC Asteroid Search Team Lead</text>
    <line x1="474" y1="146" x2="872" y2="146" stroke="#1e293b" stroke-opacity="0.7" stroke-width="1" />

    <text x="474" y="166" class="mono" font-size="10" fill="#64748b" letter-spacing="1.1">HONORS</text>
    <text x="872" y="166" text-anchor="end" class="sans" fill="#e2e8f0">Top 1% · Youth Ideathon (IIT Delhi)</text>
  </g>

  <!-- Perimeter Frame -->
  <rect x="1" y="1" width="898" height="190" rx="12" fill="none" stroke="#243044" stroke-width="1.2" />
</svg>
`;
}

const stats = await collectLanguageStats();
const svg = renderSvg(stats);
await writeFile(OUT_PATH, svg, "utf8");
console.log(`Updated ${OUT_PATH}:`, stats);

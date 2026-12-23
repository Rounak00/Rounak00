// Redraws the rounak.city skyline in assets/bottom.svg from live GitHub contributions.
// Runs from .github/workflows/update-city.yml. No npm packages needed.
import { readFile, writeFile } from "node:fs/promises";

const SVG = "assets/bottom.svg";
const README = "README.md";
const login = process.env.GITHUB_REPOSITORY_OWNER || "Rounak00";
const token = process.env.GITHUB_TOKEN;
const api = process.env.GITHUB_GRAPHQL_URL || "https://api.github.com/graphql";
if (!token) throw new Error("GITHUB_TOKEN is missing");

// ---------- 1. fetch the same calendar GitHub shows on the profile ----------
const query = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date weekday contributionCount } }
      }
    }
  }
}`;
const res = await fetch(api, {
  method: "POST",
  headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": login },
  body: JSON.stringify({ query, variables: { login } }),
});
if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
const json = await res.json();
const calendar = json.data?.user?.contributionsCollection?.contributionCalendar;
if (!calendar?.weeks?.length) throw new Error(`No calendar returned: ${JSON.stringify(json.errors ?? json)}`);

const total = calendar.totalContributions;
const lastWeek = calendar.weeks.length - 1;
const days = calendar.weeks.flatMap((week, w) =>
  week.contributionDays.map((day) => ({
    week: w - lastWeek, // 0 = this week, -52 = a year ago
    day: day.weekday, // 0 = Sunday
    date: day.date,
    count: day.contributionCount,
  })),
);
const busiest = days.reduce((a, b) => (b.count >= a.count ? b : a));
const max = Math.max(1, busiest.count);

// ---------- 2. draw one building per day ----------
const HW = 9.4; // half tile width
const HH = 4.7; // half tile height
const f = (n) => n.toFixed(1);
const poly = (points, fill, extra = "") =>
  `<polygon points="${points.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="${fill}"${extra}/>`;

function roofColor(count) {
  const r = count / max;
  if (r >= 0.75) return "#e0f2fe";
  if (r >= 0.5) return "#93c5fd";
  if (r >= 0.25) return "#60a5fa";
  return "#3b82f6";
}

function drawDay({ week, day, count }) {
  const cx = 678.2 + (week + day) * HW;
  const cy = 185.6 + (day - week) * HH;
  if (count === 0) {
    return poly([[cx - HW, cy], [cx, cy - HH], [cx + HW, cy], [cx, cy + HH]], "#0f2a55", ' stroke="#13336a" stroke-width=".5"');
  }
  const base = cy + 2;
  const h = 6 + 74 * Math.sqrt(count / max);
  const top = base - h;
  let out =
    poly([[cx - HW, base], [cx, base + HH], [cx, top + HH], [cx - HW, top]], "#0b2a63") +
    poly([[cx, base + HH], [cx + HW, base], [cx + HW, top], [cx, top + HH]], "#123b85") +
    poly([[cx - HW, top], [cx, top - HH], [cx + HW, top], [cx, top + HH]], roofColor(count));
  // lit windows: fixed pattern per plot, so the file only changes when the data does
  const seed = (week + 53) * 7 + day;
  for (let i = 0; i * 9 < h - 12; i++) {
    if ((seed + i) % 3 === 2) continue;
    const x = f(cx + 3);
    const y = f(base - 1.3 - i * 9);
    const blink = (seed * 5 + i * 3) % 7 === 0 ? 'class="win" ' : "";
    const delay = f(((seed * 7 + i * 5) % 30) / 10);
    out += `<rect ${blink}style="animation-delay:-${delay}s" x="${x}" y="${y}" width="2.4" height="3" fill="#fde68a" fill-opacity=".85" transform="skewY(26.6)" transform-origin="${x} ${y}"/>`;
  }
  return out;
}

const city = [...days]
  .sort((a, b) => a.day - a.week - (b.day - b.week) || a.day - b.day) // back to front
  .map(drawDay)
  .join("");

// ---------- 3. put it into the SVG and README ----------
function swap(text, pattern, replacement, label) {
  if (!pattern.test(text)) throw new Error(`Could not find ${label}; was the file edited?`);
  return text.replace(pattern, replacement);
}

let svg = await readFile(SVG, "utf8");
const cityStart = svg.indexOf("<polygon", svg.indexOf('<g clip-path="url(#cityc)">'));
const cityEnd = svg.indexOf('<rect class="sweep"');
if (cityStart < 0 || cityEnd < cityStart) throw new Error(`Could not find the city in ${SVG}`);
svg = svg.slice(0, cityStart) + city + svg.slice(cityEnd);

const totalText = total.toLocaleString("en-US");
const busiestText = new Date(`${busiest.date}T00:00:00Z`).toLocaleDateString("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const skyline = /skyline of [\d,]+ contributions/g;
svg = swap(svg, /(ROUNAK\.CITY<\/text><text[^>]*>)[^<]*/, (_, before) => before + totalText, "the big number");
svg = swap(svg, /busiest day: [^<]*/, `busiest day: ${busiest.count} · ${busiestText}`, "the busiest day");
svg = svg.replace(skyline, `skyline of ${totalText} contributions`);
await writeFile(SVG, svg);

const readme = await readFile(README, "utf8");
await writeFile(README, readme.replace(skyline, `skyline of ${totalText} contributions`));

console.log(`${login}: ${total} contributions, busiest day ${busiest.count} on ${busiest.date}`);

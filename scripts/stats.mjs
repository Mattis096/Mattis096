// Generates the stats cards and the contribution snake shown in the README.
// Usage: STATS_TOKEN=... node scripts/stats.mjs
import { writeFileSync } from 'node:fs';

const LOGIN = 'Mattis096';
const OUT = new URL('../assets/', import.meta.url);
const token = process.env.STATS_TOKEN;
if (!token) throw new Error('STATS_TOKEN is missing');

const THEMES = {
  light: { bg: '#f4eee1', fg: '#0d0c0a', muted: '#5b554a', snake: '#0d0c0a', levels: ['#e6dece', '#f3c9a8', '#eba372', '#e07a3f', '#a94f1d'] },
  dark: { bg: '#12100e', fg: '#f4eee1', muted: '#a89f90', snake: '#f4eee1', levels: ['#26221d', '#5a3118', '#94502a', '#d0713a', '#f5a673'] },
};
const TEXT = {
  en: { locale: 'en-US', total: 'contributions in the last year', active: 'active days', streak: 'days, longest streak', langs: 'Languages, by code size, private repositories included', other: 'Other' },
  fr: { locale: 'fr-FR', total: 'contributions sur un an', active: 'jours actifs', streak: 'jours, plus longue série', langs: 'Langages, selon la taille du code, dépôts privés inclus', other: 'Autres' },
};
// Markup, styling and generated shader code say little about what is actually written.
const IGNORED = new Set(['HTML', 'CSS', 'SCSS', 'Twig', 'ShaderLab', 'HLSL', 'Dockerfile', 'Makefile']);
const COLORS = ['#e07a3f', '#3f7f8c', '#c9a227', '#7a5c99', '#5f8f4e', '#b8475a', '#8d8577'];
const FONT = "font-family=\"ui-monospace,'SFMono-Regular',Menlo,Consolas,monospace\"";

async function graphql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'readme-stats' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(body.errors ?? body.message)}`);
  return body.data.user;
}

async function load() {
  const { contributionsCollection } = await graphql(
    `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{weekday contributionCount contributionLevel}}}}}}`,
    { login: LOGIN });
  const sizes = {};
  let seesPrivate = false;
  for (let cursor = null, more = true; more;) {
    const { repositories: page } = await graphql(
      `query($login:String!,$cursor:String){user(login:$login){repositories(first:100,after:$cursor,ownerAffiliations:OWNER,isFork:false){pageInfo{hasNextPage endCursor} nodes{isPrivate languages(first:20){edges{size node{name}}}}}}}`,
      { login: LOGIN, cursor });
    for (const repo of page.nodes) {
      seesPrivate ||= repo.isPrivate;
      for (const { size, node } of repo.languages.edges) if (!IGNORED.has(node.name)) sizes[node.name] = (sizes[node.name] ?? 0) + size;
    }
    more = page.pageInfo.hasNextPage;
    cursor = page.pageInfo.endCursor;
  }
  // Without private access the cards would silently show wrong figures: keep the previous ones.
  if (!seesPrivate) throw new Error('STATS_TOKEN cannot see private repositories');
  return { calendar: contributionsCollection.contributionCalendar, sizes };
}

function statsCard({ calendar, sizes }, t, c) {
  const days = calendar.weeks.flatMap((w) => w.contributionDays);
  let streak = 0, longest = 0;
  for (const d of days) longest = Math.max(longest, (streak = d.contributionCount ? streak + 1 : 0));
  const figures = [[calendar.totalContributions, t.total], [days.filter((d) => d.contributionCount).length, t.active], [longest, t.streak]];

  const sorted = Object.entries(sizes).sort((a, b) => b[1] - a[1]);
  const all = sorted.reduce((n, [, s]) => n + s, 0);
  const shown = sorted.slice(0, 6);
  shown.push([t.other, all - shown.reduce((n, [, s]) => n + s, 0)]);

  let x = 32;
  const bar = shown.map(([, s], i) => {
    const w = (s / all) * 836;
    const rect = `<rect x="${x.toFixed(1)}" y="146" width="${w.toFixed(1)}" height="14" fill="${COLORS[i]}"/>`;
    x += w;
    return rect;
  }).join('');
  const legend = shown.map(([name, s], i) => {
    const lx = 32 + (i % 4) * 212, ly = 192 + Math.floor(i / 4) * 28;
    const pct = (s / all).toLocaleString(t.locale, { style: 'percent', maximumFractionDigits: 1 });
    return `<circle cx="${lx + 6}" cy="${ly - 5}" r="6" fill="${COLORS[i]}"/><text x="${lx + 20}" y="${ly}" font-size="15" fill="${c.fg}">${name} <tspan fill="${c.muted}">${pct}</tspan></text>`;
  }).join('\n');
  const heads = figures.map(([n, label], i) => {
    const fx = [32, 380, 620][i];
    return `<text x="${fx}" y="62" font-size="38" font-weight="700" fill="${c.fg}">${n.toLocaleString(t.locale)}</text><text x="${fx}" y="88" font-size="14" fill="${c.muted}">${label}</text>`;
  }).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 244" ${FONT} role="img" aria-label="${figures.map((f) => f.join(' ')).join(', ')}">
<rect width="900" height="244" rx="12" fill="${c.bg}"/>
${heads}
<text x="32" y="132" font-size="14" fill="${c.muted}">${t.langs}</text>
<clipPath id="r"><rect x="32" y="146" width="836" height="14" rx="7"/></clipPath><g clip-path="url(#r)">${bar}</g>
${legend}
</svg>
`;
}

function snakeCard({ calendar }, c) {
  const STEP = 16, CELL = 12, SPEED = 0.08, BODY = 5;
  const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
  const weeks = calendar.weeks;
  const width = weeks.length * STEP + 28, height = 7 * STEP + 28;
  const at = (week, day) => [16 + week * STEP, 16 + day * STEP];
  // The snake sweeps the calendar column by column, alternating direction.
  const route = weeks.flatMap((_, w) => [0, 1, 2, 3, 4, 5, 6].map((d) => [w, w % 2 ? 6 - d : d]));
  const steps = route.length + 25; // pause before the loop restarts
  const seconds = (steps * SPEED).toFixed(1);
  const cells = [];
  route.forEach(([w, d], i) => {
    const day = weeks[w].contributionDays.find((x) => x.weekday === d);
    if (!day) return;
    const [x, y] = at(w, d), level = LEVELS.indexOf(day.contributionLevel);
    const eaten = level > 0 ? `<animate attributeName="fill" dur="${seconds}s" repeatCount="indefinite" calcMode="discrete" keyTimes="0;${((i + 0.5) / steps).toFixed(4)}" values="${c.levels[level]};${c.levels[0]}"/>` : '';
    cells.push(`<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="3" fill="${c.levels[level]}"${eaten ? `>${eaten}</rect>` : '/>'}`);
  });
  const points = route.map(([w, d]) => at(w, d).map((v) => v + CELL / 2).join(' '));
  const end = ((route.length - 1) / steps).toFixed(4);
  const body = Array.from({ length: BODY }, (_, i) => {
    const size = CELL + 2 - i * 1.6;
    return `<rect x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" rx="4" fill="${c.snake}" opacity="0"><set attributeName="opacity" to="1" begin="${(i * SPEED).toFixed(2)}s"/><animateMotion dur="${seconds}s" begin="${(i * SPEED).toFixed(2)}s" repeatCount="indefinite" calcMode="linear" keyPoints="0;1;1" keyTimes="0;${end};1" path="M${points.join('L')}"/></rect>`;
  }).reverse();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Contribution calendar eaten by a snake">
<rect width="${width}" height="${height}" rx="12" fill="${c.bg}"/>
${cells.join('\n')}
${body.join('\n')}
</svg>
`;
}

const data = await load();
for (const [theme, colors] of Object.entries(THEMES)) {
  for (const [lang, text] of Object.entries(TEXT)) writeFileSync(new URL(`stats-${lang}-${theme}.svg`, OUT), statsCard(data, text, colors));
  writeFileSync(new URL(`snake-${theme}.svg`, OUT), snakeCard(data, colors));
}

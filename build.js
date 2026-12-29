// Builds a static, clickable prototype from the canvas project files.
// usage: node build.js <project dir> <out dir>
const fs = require('fs'), path = require('path');
const SRC = process.argv[2], OUT = process.argv[3];
const canvas = JSON.parse(fs.readFileSync(path.join(SRC, 'canvas.json'), 'utf8'));

// Screens for the client: the Actual Design page, without the older auth variants
// (New · …) that were moved aside on the canvas.
const onPage = (b) => (b.page || 'page-1') === 'page-1';
const boards = canvas.order.filter((k) => canvas.boards[k] && onPage(canvas.boards[k]) && !/^New(Login|Signup)/.test(k) && k !== 'Sidebar.dc.html');
const notes = Object.values(canvas.notes)
  .filter((n) => onPage(n) && n.kind === 'title1' && !/^(Sign in|Sign up)$/.test((n.text || '').trim()))
  .sort((a, b) => a.y - b.y);
const flowOf = (b) => { let f = null; for (const n of notes) if (n.y < b.y) f = n; return f ? f.text.trim() : 'Other'; };
const PREF = ['Broadcasts', 'Templates', 'Brands', 'Users', 'Audit Logs', 'Sign in · simple', 'Sign up · simple'];
const flowOrder = [...PREF, ...notes.map((n) => n.text.trim()).filter((t) => !PREF.includes(t))];
const pretty = { 'Sign in · simple': 'Sign in', 'Sign up · simple': 'Sign up' };
const nice = (f) => pretty[f] || f;

// Sort screens: by flow (as on the canvas, top to bottom), then left to right.
const screens = boards.map((k) => ({ file: k, name: k.replace(/\.dc\.html$/, ''), title: canvas.boards[k].title || k, flow: flowOf(canvas.boards[k]), x: canvas.boards[k].x }))
  .sort((a, b) => flowOrder.indexOf(a.flow) - flowOrder.indexOf(b.flow) || a.x - b.x);
let shownNames = new Set(screens.map((s) => s.name));
const ALIAS = { Login: 'SimpleLogin', NewSignup2FA: 'SimpleSignup2FA' };
const ENTRY = 'SimpleLogin';

// Components: every .dc.html (screens and the parts they import).
const comps = {};
for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith('.dc.html'))) {
  const src = fs.readFileSync(path.join(SRC, f), 'utf8');
  const helmet = (src.match(/<helmet>([\s\S]*?)<\/helmet>/) || [, ''])[1];
  const style = [...helmet.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  const tpl = src.split(/<\/helmet>/)[1].split(/<\/x-dc>/)[0];
  const sm = src.match(/<script type="text\/x-dc"[^>]*?(?:data-props='([^']*)')?[^>]*>([\s\S]*?)<\/script>/);
  let props = {};
  try { props = sm[1] ? JSON.parse(sm[1]) : {}; } catch (e) { console.warn('props', f, e.message); }
  comps[f.replace(/\.dc\.html$/, '')] = { style, tpl, code: sm[2], props };
}

// Like a real site: only the pages you can reach by clicking from the log in page.
const uses = (name, seen = new Set()) => {
  if (seen.has(name) || !comps[name]) return seen; seen.add(name);
  for (const m of comps[name].tpl.matchAll(/<dc-import name="([^"]+)"/g)) uses(m[1], seen);
  return seen;
};
const linksOf = (name) => {
  const out = new Set();
  for (const c of uses(name)) for (const m of (comps[c].tpl + comps[c].code).matchAll(/([A-Za-z0-9_-]+)\.dc\.html/g)) out.add(ALIAS[m[1]] || m[1]);
  return out;
};
const reach = new Set([ENTRY]), queue = [ENTRY];
while (queue.length) { const n = queue.shift(); for (const l of linksOf(n)) if (shownNames.has(l) && !reach.has(l)) { reach.add(l); queue.push(l); } }
shownNames = reach;
screens.splice(0, screens.length, ...screens.filter((s) => reach.has(s.name)));
const needed = new Set(); for (const n of reach) uses(n, needed);
for (const k of Object.keys(comps)) if (!needed.has(k)) delete comps[k];

const target = (n) => { n = ALIAS[n] || n; return n === ENTRY ? 'index.html' : shownNames.has(n) ? n + '.html' : '#'; };
const linkFix = (t) => t.replace(/href="([A-Za-z0-9_-]+)\.dc\.html"/g, (_, n) => `href="${target(n)}"`).replace(/(['"])([A-Za-z0-9_-]+)\.dc\.html\1/g, (_, q, n) => q + target(n) + q);
for (const c of Object.values(comps)) { c.tpl = linkFix(c.tpl); c.code = linkFix(c.code); }

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });
const cp = (from, to) => { fs.mkdirSync(path.dirname(path.join(OUT, to)), { recursive: true }); fs.copyFileSync(path.join(SRC, from), path.join(OUT, to)); };
for (const f of ['rp.css', 'ds/antdesignsystem_4ffd13/colors_and_type.css', 'ds/antdesignsystem_4ffd13/fig-tokens.css', 'ds/antdesignsystem_4ffd13/fig-typography.css',
  'ds/antdesignsystem_4ffd13/ui_kits/console/antd-kit.css', 'ds/retention/theme.css', 'ds/retention/tokens.css', 'ds/retention/fonts/Inter-LICENSE.txt',
  ...['Bold', 'Light', 'Medium', 'Regular', 'SemiBold'].map((w) => `ds/retention/fonts/Inter-${w}.woff2`)]) cp(f, f);
// The Ant kit's own font (SF Pro) is not shipped: the Retention theme uses Inter.
const tok = fs.readFileSync(path.join(SRC, 'ds/antdesignsystem_4ffd13/tokens.css'), 'utf8').replace(/@font-face\s*\{[^}]*\}/g, '');
fs.writeFileSync(path.join(OUT, 'ds/antdesignsystem_4ffd13/tokens.css'), tok);
for (const f of ['ds/antdesignsystem_4ffd13/fig-tokens.css']) {
  const p = path.join(OUT, f); fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/@font-face\s*\{[^}]*SF ?Pro[^}]*\}/g, ''));
}
fs.copyFileSync(require.resolve('morphdom/dist/morphdom-umd.min.js'), path.join(OUT, 'assets/morphdom.min.js'));
fs.copyFileSync(path.join(__dirname, 'src/runtime.js'), path.join(OUT, 'assets/runtime.js'));
fs.writeFileSync(path.join(OUT, 'assets/components.js'), 'window.DC_COMPONENTS=' + JSON.stringify(comps).replace(/<\/script/gi, '<\\/script') + ';\n');

const CSS = ['ds/antdesignsystem_4ffd13/tokens.css', 'ds/antdesignsystem_4ffd13/colors_and_type.css', 'ds/antdesignsystem_4ffd13/fig-tokens.css',
  'ds/antdesignsystem_4ffd13/fig-typography.css', 'ds/antdesignsystem_4ffd13/ui_kits/console/antd-kit.css', 'rp.css', 'ds/retention/tokens.css', 'ds/retention/theme.css']
  .map((h) => `<link rel="stylesheet" href="${h}">`).join('\n');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const TITLE = 'KZ Broadcast · Prototype';

const navCss = `
#pnav{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483000;display:flex;align-items:center;gap:4px;padding:6px;border-radius:14px;background:rgba(17,17,26,.92);color:#fff;font:500 13px/18px Inter,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.24);-webkit-font-smoothing:antialiased}
#pnav a,#pnav button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:9px;color:#fff;white-space:nowrap}
#pnav a:hover,#pnav button:hover{background:rgba(255,255,255,.12)}
#pnav a.off{opacity:.35;pointer-events:none}
#pnav .t{padding:0 10px;max-width:520px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:rgba(255,255,255,.72)}
#pnav .t b{color:#fff;font-weight:600}
#pnav .sep{width:1px;height:20px;background:rgba(255,255,255,.16)}
#pnav.min{bottom:auto;top:8px;padding:3px;border-radius:10px;background:rgba(17,17,26,.72)}
#pnav.min button{height:24px;padding:0 10px;font-size:12px}
#pnav.min .x-h{display:none}
#pnav:not(.min) .x-s{display:none}
@media print{#pnav{display:none}}`;

screens.forEach((s, i) => {
  const prev = screens[i - 1], next = screens[i + 1];
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=1440">
<title>${esc(s.title)} · ${TITLE}</title>
<meta name="robots" content="noindex,nofollow">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 32 32%27%3E%3Crect width=%2732%27 height=%2732%27 rx=%278%27 fill=%27%230000ff%27/%3E%3Cpath d=%27M24 8 8 15l6 2.5L16.5 24z%27 fill=%27none%27 stroke=%27white%27 stroke-width=%272.4%27 stroke-linejoin=%27round%27/%3E%3C/svg%3E">
${CSS}
<style>body{margin:0}</style>
</head><body>
<div id="dc-root" style="width:100%;min-height:100vh;position:relative"></div>
<script src="assets/morphdom.min.js"></script>
<script src="assets/components.js"></script>
<script src="assets/runtime.js"></script>
<script>DC_start(${JSON.stringify(s.name)}, document.getElementById('dc-root'));</script>
</body></html>`;
  fs.writeFileSync(path.join(OUT, (s.name === ENTRY ? 'index' : s.name) + '.html'), html);
});

fs.writeFileSync(path.join(OUT, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
console.log('pages', screens.length + ':', screens.map((s) => s.name).join(' '));

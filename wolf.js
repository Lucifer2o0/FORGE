// The wolf guide on the home page. The face in the emblem is alive; "Learn more", or a press on the emblem,
// makes the wolf climb out, jump over the tool cards and explain each one in a speech bubble. Then he goes home.
// Nothing else calls him. While the tour runs, a press on a card sends him to it (OPEN still opens its page);
// at any other time the cards work as they do without him.
// He is a set of pictures (img/wolf) on point meshes that WebGL2 bends in every frame. All sizes and times were tuned
// together with the pictures, so change them only as a set. The explanations are in GUIDE; their Arabic is in i18n-ar.js.
(() => {
const GUIDE = [
  {href: '/gear/', title: 'Gear Planner', line: 'Before any fight, start here. I’ll find the best gear your budget can carry.',
    points: ['Type your player name to load your skills', 'Pick your goal, budget and rarities', 'See the best gear, its cost and your net']},
  {href: '/market', title: 'Market', line: 'Watch live prices here, and see what your factories really earn.',
    points: ['The price of every item, with its change', 'The price history of each item', 'The products that earn the most']},
  {href: '/build', title: 'Stats Optimizer', line: 'Don’t waste a single point. Plan your skills here first.',
    points: ['Type your name and choose War, Eco or Looter', 'See where to spend your points', 'For your factories: Company Optimizer, in the Build menu']},
  {href: '/military-units', title: 'Community', line: 'This is the pack: our units and our alliances.',
    points: ['Search for a unit and open its page', 'See its members ranked by damage', 'For countries: Alliances, in the Community menu']},
  {href: '/war', title: 'War', line: 'Follow the live battles and see who deals the most damage.',
    points: ['Press any battle to see its details', 'Follow its damage, hits and contracts', 'Analyze the hits of any battle']},
  {href: '/tracker', title: 'Damage Tracker', line: 'Track your damage and profit, all day or just during your pill.',
    points: ['Type your player name', 'Choose the last 24 hours or your pill', 'See if the pill made or lost you gold']}
];
const HOWL = {title: 'Awoooo!', line: 'The pack answers.', points: ['Press any card and I’ll explain it']};
const PICTURES = ['body', 'arm', 'chest', 'tail', 'claw', 'head', 'blink', 'mouth'];

const hero = document.querySelector('.family-hero'), emblem = document.querySelector('.family-hero-emblem'), grid = document.querySelector('.home-tools-grid');
if (!hero || !emblem || !grid) return;
const cards = GUIDE.map(o => grid.querySelector(`[href="${o.href}"]`));
if (cards.includes(null)) return;
const learn = document.querySelector('.family-hero-actions a[href="#tools"]');
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, root = document.documentElement, rtl = root.dir === 'rtl';
const make = (tag, className, parent) => { const e = document.createElement(tag); if (className) e.className = className; parent?.append(e); return e; };

const cub = make('div', 'wolf'), shad = make('i', '', cub), cv = make('canvas', '', cub), hit = make('button', '', cub), bub = make('div', 'wolf-bubble'), ec = make('canvas', 'wolf-sparks');
const play = make('button', 'wolf-tour');
hit.type = play.type = 'button'; bub.setAttribute('aria-live', 'polite'); ec.setAttribute('aria-hidden', 'true'); cv.setAttribute('aria-hidden', 'true');

let cur = -1, tour = false, follow = true, timer, run = 0, moving = 0, k, GAP, ready = false, wanted = null, still = calm;
const EDGE = 86, OFF = 82;   // how far he stands from the edge of the grid, and the bubble from him
const pos = {x: 0, y: 0, s: 1, sq: 1};
const wait = ms => anim(ms, () => {});
function label() { play.classList.toggle('on', tour); hit.setAttribute('aria-label', t(cur < 0 ? 'Start the tour with the wolf' : 'Make the wolf howl')); }

/* ---- layout ---- */
function size() {
  const h = innerWidth < 640 ? 232 : 290; k = h / 1262; GAP = Math.max(h + 22, tallest() + 16); root.style.setProperty('--wolf-gap', GAP + 'px');
  // The emblem shows him larger than the cards do, so the canvas gets enough pixels for the larger size.
  const w = 1400 * k, H = 1420 * k, d = Math.min((devicePixelRatio || 1) * Math.max(1.4, emblem.offsetWidth / (840 * k)), 4);
  cv.width = w * d; cv.height = H * d; cv.style.cssText = `width:${w}px;height:${H}px;left:${-w / 2}px;top:${-1360 * k}px`;
  hit.style.cssText = `width:${520 * k}px;height:${1262 * k}px;left:${-260 * k}px;top:${-1262 * k}px`;
  shad.style.cssText = `width:${640 * k}px;height:${70 * k}px;left:${-320 * k}px;top:${-35 * k}px`;
  if (ready && !gl) drawStill();
}
// The tallest bubble at this page width: on a narrow phone it can be taller than he is.
function tallest() {
  const c = cards[0].offsetWidth, g = grid.offsetWidth; if (c <= g * .7) return 0;
  const probe = make('div', bub.className, document.body); probe.style.visibility = 'hidden'; probe.style.width = Math.min(330, g - EDGE - OFF) + 'px';
  const h = Math.max(...GUIDE.map((o, i) => { fill(probe, o, i); return probe.offsetHeight; })); probe.remove(); return h;
}
const box = e => { let x = 0, y = 0; const w = e.offsetWidth, h = e.offsetHeight; for (; e; e = e.offsetParent) { x += e.offsetLeft + (e.offsetParent?.clientLeft || 0); y += e.offsetTop + (e.offsetParent?.clientTop || 0); } return {x, y, w, h}; };
// His card and the ones under it move down to make room. `translate` keeps the cards' own `transform` (reveal, hover) free.
function spread(i) { const top = i < 0 ? 1e9 : cards[i].offsetTop; cards.forEach((c, j) => { c.style.translate = c.offsetTop >= top ? `0 ${GAP}px` : ''; c.toggleAttribute('data-wolf', j === i); }); }
function spot(i) {
  if (i < 0) { const p = box(emblem), s = p.w / (840 * k); return {x: p.x + p.w / 2, y: p.y + p.w * .08 + 1262 * k * s, s}; }
  const c = box(cards[i]), g = box(grid), m = EDGE;
  // One column (phone): he stands at the two edges in turn, so the bubble has room beside him.
  const x = c.w > g.w * .7 ? ((i % 2 === 0) !== rtl ? g.x + m : g.x + g.w - m) : c.x + c.w / 2;
  return {x: Math.min(g.x + g.w - m, Math.max(g.x + m, x)), y: c.y + GAP + 4, h: c.h};
}
function put() { cub.style.transform = `translate(${pos.x}px,${pos.y}px) scale(${pos.s * (2 - pos.sq)},${pos.s * pos.sq})`; }

/* ---- movement ---- */
// Resolves false when another movement has started meanwhile.
const anim = (ms, f) => new Promise(ok => { const id = run, t0 = performance.now(); (function q(n) { if (id !== run) return ok(false); const t = Math.min(1, Math.max(0, (n - t0) / ms)); f(t); put(); t < 1 ? requestAnimationFrame(q) : ok(true); })(t0); });
async function jump(to, s0) {
  const a = {...pos}, dx = to.x - a.x, dy = to.y - a.y, h = 70 + Math.abs(dy) * .12; P.turnT = Math.sign(dx) * .9 * (Math.abs(dx) > 20); P.nodT = .5;
  if (!await anim(170, t => { pos.sq = 1 - .1 * t; })) return false;
  P.air = 1; const ms = 720 + Math.min(350, Math.abs(dy) * .35);
  if (!await anim(ms, t => { pos.x = a.x + dx * t; pos.y = a.y + dy * t - h * 4 * t * (1 - t); pos.s = s0 + ((to.s || 1) - s0) * t; pos.sq = .9 + .1 * Math.min(1, t * 6) + .04 * Math.sin(t * Math.PI); P.vx = dx / ms; P.vy = (dy - h * 4 * (1 - 2 * t)) / ms; })) return false;
  P.air = 0; P.vx = P.vy = 0; P.nodT = 0; burst(to.x - scrollX, to.y - scrollY);
  return anim(420, t => { pos.sq = 1 - .13 * Math.sin(t * Math.PI * 2) * (1 - t); });
}
function fill(bubble, o, i) {
  bubble.replaceChildren(); make('strong', '', bubble).textContent = t(o.title); make('p', '', bubble).textContent = t(o.line);
  const list = make('ul', '', bubble); o.points.forEach(point => { make('li', '', list).textContent = t(point); });
  if (o === HOWL) return;
  const button = make('button', '', bubble); button.type = 'button'; button.textContent = t(i < GUIDE.length - 1 ? 'Next' : 'Done');
  button.addEventListener('click', () => { if (moving) return; follow = true; if (i < GUIDE.length - 1) go(i + 1, true); else goHome(); });
}
function say(o) {
  const g = box(grid), room = [pos.x - g.x, g.x + g.w - pos.x], right = room[1] >= room[0], off = OFF, w = Math.min(330, Math.max(...room) - off), focused = bub.contains(document.activeElement);
  fill(bub, o, cur); if (focused) bub.querySelector('button')?.focus({preventScroll: true});
  bub.style.width = w + 'px';
  const h = bub.offsetHeight, y = Math.max(pos.y - GAP + 2, Math.min(pos.y - 12 - h, pos.y - GAP * .56 - h / 2));
  bub.style.transform = `translate(${right ? pos.x + off : pos.x - off - w}px,${y}px)`; bub.classList.add('on');
  P.turnT = right ? .7 : -.7; P.point = right ? 1 : -1; P.talk = performance.now() + Math.min(3000, t(o.line).length * 48);
}
const hush = () => { bub.classList.remove('on'); P.point = P.talk = P.howl = 0; quiet(); };
function show(to) { const top = to.y - GAP - 10, bot = to.y + (to.h || 0) + 10, v = innerHeight; let y = scrollY; if (bot > y + v) y = bot - v; if (top < y) y = top; if (Math.abs(y - scrollY) > 4) scrollTo({top: y, behavior: calm ? 'instant' : 'smooth'}); }
const next = () => { clearTimeout(timer); timer = setTimeout(() => cur < GUIDE.length - 1 ? go(cur + 1, follow) : goHome(), 10000); };
async function go(i, scroll) {
  if (home && P.m) { cur = i; return; }   // still climbing out: he goes to the last chosen card
  const id = ++run; moving = id; clearTimeout(timer); hush(); cur = i; label();
  if (home && !still && seen()) { const p = box(emblem); show({y: p.y + GAP - 70, h: p.h + 80 - GAP}); if (!await emerge()) return; }   // on some screens the emblem starts under the first view
  i = cur; leave(); spread(i); const to = spot(i); if (scroll) show(to);
  if (still) Object.assign(pos, to, {s: 1, sq: 1}); else if (!await jump(to, pos.s)) return;
  if (id !== run) return;
  moving = 0; cub.classList.remove('climb'); Object.assign(pos, spot(i), {s: 1}); put(); say(GUIDE[i]); next();
}

/* ---- the emblem is the wolf's home ---- */
let home = true;
const back = t => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2), seen = () => emblem.getBoundingClientRect().bottom > 60;
const leave = () => { home = false; P.m = P.cl = P.cr = P.shut = P.st = 0; P.gt = P.gb = 1; root.classList.add('wolf-out'); cub.classList.remove('home'); cub.style.visibility = 'visible'; };
function shake() { emblem.classList.remove('wolf-hit'); void emblem.offsetWidth; emblem.classList.add('wolf-hit'); }
/* e = how far out of the hole he is: 0 only the face shows, 1 he sits on the rim */
const rim = () => { const p = box(emblem), q = p.w / 800; return {x: p.x + 398 * q, y: p.y + 384 * q, rx: 241 * q, ry: 234 * q, q}; };
function setE(e) { P.e = e; const H = spot(-1), R = rim(); pos.x = H.x; pos.s = H.s + (1 - H.s) * e; pos.y = H.y + (R.y + R.ry + 2 - H.y) * e; }
const ease = t => t * t * (3 - 2 * t), heave = (to, ms) => { const a = P.e; return anim(ms, t => { setE(a + (to - a) * ease(t)); P.gb = Math.min(1, P.e * 9); }); };
const claws = (n, to, ms, f = back) => { const a = P[n]; return anim(ms, t => { P[n] = a + (to - a) * f(t); }); };
function grit(n, c = 12) { const R = rim(), s = n === 'cl' ? -1 : 1; burst(R.x + s * .72 * R.rx * 1.1 - scrollX, R.y + .69 * R.ry * 1.1 - scrollY, c); }
async function emerge() {
  cub.classList.add('climb'); setE(0); pos.sq = 1; P.m = 1; P.G = 1; P.gb = P.gt = P.cl = P.cr = 0; const now = () => performance.now();
  P.nodT = 1; P.turnT = 0; shake(); if (!await wait(420)) return false;
  /* claws hook over the rim, one paw then the other */
  P.turnT = -.8; if (!await claws('cl', 1, 260)) return false; grit('cl'); if (!await wait(180)) return false;
  P.turnT = .8; if (!await claws('cr', 1, 260)) return false; grit('cr'); if (!await wait(200)) return false;
  /* first try: strains, slips, drops back */
  P.turnT = 0; P.nodT = .6; P.shut = 1; P.st = 1; if (!await heave(.17, 750)) return false;
  P.st = .3; grit('cr', 20); P.shut = 0; P.turnT = .9; if (!(await Promise.all([claws('cr', .12, 200, t => t), heave(.04, 260)]))[1]) return false; shake();
  if (!await wait(260)) return false; if (!await claws('cr', 1, 220)) return false; grit('cr');
  /* howls and heaves */
  P.turnT = 0; P.nodT = 0; P.shut = 1; P.st = .6; P.howl = now() + 1050; if (!await heave(.36, 950)) return false; if (!await wait(160)) return false;
  P.nodT = .7; P.st = 1; if (!await heave(.31, 170) || !await heave(.55, 650)) return false; grit('cl');
  P.turnT = -.5; if (!await heave(.51, 150)) return false; P.howl = now() + 700; P.nodT = 0; P.turnT = 0; if (!await heave(.8, 700)) return false; grit('cr'); if (!await wait(120)) return false;
  /* last pull: haunches clear the rim, claws let go, tail follows */
  P.st = 1; root.classList.add('wolf-out'); const g0 = P.e; if (!await anim(520, t => { setE(g0 + (1 - g0) * ease(t)); P.G = 1 + 1.6 * Math.max(0, t - .35) / .65; P.cl = P.cr = Math.max(0, 1 - Math.max(0, t - .3) * 3); })) return false;
  P.m = P.st = P.shut = 0; P.cl = P.cr = 0; shake(); P.turnT = .7; if (!await anim(420, t => { P.gt = back(t); pos.sq = 1 - .07 * Math.sin(t * Math.PI * 2) * (1 - t); })) return false; P.turnT = -.6; if (!await wait(260)) return false; P.turnT = 0; return wait(140);
}
async function goHome() {
  const id = ++run; moving = id; setTour(false); hush(); cur = -1; spread(-1); label();
  if (still) { rest(); return; }
  cub.classList.add('climb'); const R = rim(); if (!await jump({x: spot(-1).x, y: R.y + R.ry + 2}, pos.s)) return;
  P.nodT = 1; if (!await anim(200, t => { P.gt = 1 - t; })) return; P.m = 1; if (!await anim(260, t => { P.G = 2.6 - 1.6 * t; P.cl = P.cr = t; })) return; P.nodT = .3;
  if (!await heave(.45, 420)) return; P.shut = 1; if (!await wait(260) || !await heave(0, 420)) return; P.shut = 0; shake();
  P.turnT = .7; if (!await claws('cr', 0, 240, t => t * t)) return; P.turnT = -.7; if (!await claws('cl', 0, 240, t => t * t)) return; rest();
}
function rest() {
  home = true; moving = 0; P.e = P.gb = P.gt = P.cl = P.cr = P.m = P.st = P.shut = P.nodT = P.turnT = P.air = P.vx = P.vy = 0; P.G = 1; Object.assign(pos, {sq: 1}, spot(-1)); put();
  root.classList.remove('wolf-out'); cub.classList.remove('climb'); cub.classList.add('home'); cub.style.visibility = gl ? 'visible' : 'hidden';
}
function setTour(v) { tour = v; if (!v) clearTimeout(timer); label(); }
const start = () => { follow = true; setTour(true); go(0, true); };
function howl() {
  if (P.air || cur < 0) { if (home && !P.m) start(); return; }
  if (moving) return;
  clearTimeout(timer); say(HOWL); P.point = 0; P.talk = 0; P.turnT = 0; P.howl = performance.now() + 2150; howlSound(); timer = setTimeout(() => { say(GUIDE[cur]); next(); }, 3000);
}
// Puts him in his place at once, after the page changed size.
function settle() {
  run++; moving = 0; clearTimeout(timer); size(); spread(cur);
  if (cur < 0) { hush(); rest(); return; }
  leave(); cub.classList.remove('climb'); P.air = 0; P.vx = P.vy = 0; Object.assign(pos, spot(cur), {s: 1, sq: 1}); put(); say(GUIDE[cur]); next();
}

/* ---- his voice: a real wolf (see HANDOFF.md). Only a press on him, while he sits on a card, plays it ---- */
let voice = null;
function howlSound() { voice ||= new Audio('/audio/wolf-howl.mp3'); voice.currentTime = 0; voice.play().catch(() => { /* no sound on this device: he howls silently */ }); }
const quiet = () => voice?.pause();

/* ---- sparks of the claws and the landings ---- */
const ex = ec.getContext('2d'); let E = [];
const fit = () => { ec.width = innerWidth; ec.height = innerHeight; };
function burst(x, y, c = 34) { if (!calm) for (let i = 0; i < c; i++) E.push({x: x + (Math.random() - .5) * (c < 34 ? 26 : 90), y, vx: (Math.random() - .5) * 3.2, vy: -Math.random() * 2.6, r: .5 + Math.random() * 1.3, l: 1}); }
function sparks() {
  if (!E.length) return;
  ex.clearRect(0, 0, ec.width, ec.height); ex.fillStyle = '#ff8f4a';
  E = E.filter(p => { p.x += p.vx; p.y += p.vy; p.vy += .05; p.l -= .022; if (p.l <= 0) return false; ex.globalAlpha = p.l; ex.beginPath(); ex.arc(p.x, p.y, p.r, 0, 7); ex.fill(); return true; });
}

/* ---- puppet: textured meshes bent every frame ---- */
const P = {gt: 0, gb: 0, e: 0, m: 0, G: 1, cl: 0, cr: 0, shut: 0, st: 0, sv: 0, look: 0, turn: 0, turnT: 0, nod: 0, nodT: 0, air: 0, vx: 0, vy: 0, lag: 0, fl: 0, point: 0, talk: 0, howl: 0, hw: 0, L: 0, R: 0, ts: 1, Lv: 0, Rv: 0, blink: 0, nb: 2000};
let gl = null, at = {}; const tex = {}, pictures = {};
function initGL() {
  gl = cv.getContext('webgl2', {alpha: true, antialias: true, premultipliedAlpha: true}); if (!gl) return;
  const prog = gl.createProgram(), sh = (type, source) => { const o = gl.createShader(type); gl.shaderSource(o, source); gl.compileShader(o); gl.attachShader(prog, o); };
  sh(gl.VERTEX_SHADER, 'attribute vec4 a;varying vec2 v;void main(){v=a.zw;gl_Position=vec4(a.x/700.-1.,1.-a.y/710.,0.,1.);}');
  // m: 0 no clipping, 1 hides what is under the rim (body), 2 shows only what is outside it (claws). e: the rim's ellipse.
  sh(gl.FRAGMENT_SHADER, 'precision highp float;varying vec2 v;uniform sampler2D t;uniform float o,m;uniform vec4 e;void main(){vec4 c=texture2D(t,v)*o;if(m>.5){vec2 d=(gl_FragCoord.xy-e.xy)/e.zw;float q=length(d);if(m>1.5)c*=smoothstep(.985,1.,q);else if(d.y<0.){c*=1.-smoothstep(.985,1.,q);c.rgb*=mix(1.,mix(.12,1.,smoothstep(0.,.3,1.-q)),smoothstep(0.,.35,-d.y));}}gl_FragColor=c;}');
  gl.bindAttribLocation(prog, 0, 'a'); gl.linkProgram(prog); gl.useProgram(prog); for (const n of ['o', 'm', 'e']) at[n] = gl.getUniformLocation(prog, n);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  for (const n of PICTURES) addTex(n, pictures[n]);
}
function addTex(n, im) { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE); tex[n] = x; }
const mode = m => gl.uniform1f(at.m, m);
function mesh(n, x, y, w, h, nx, ny, f, o = 1) {
  const q = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) q.push([...f(x + w * i / nx, y + h * j / ny), i / nx, j / ny]);
  const d = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; for (const m of [a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1]) d.push(...q[m]); }
  gl.bindTexture(gl.TEXTURE_2D, tex[n]); gl.uniform1f(at.o, o); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.DYNAMIC_DRAW); gl.drawArrays(gl.TRIANGLES, 0, d.length / 4);
}
let last = 0;
function draw(n) {
  const dt = Math.min(50, n - last) / 16.7; last = n; const t = calm ? 0 : n / 1000, ea = r => 1 - Math.pow(1 - r, dt);
  P.turn += (P.turnT - P.turn) * ea(.09); P.nod += (P.nodT - P.nod) * ea(.1); const hw = n < P.howl; P.hw += ((hw ? 1 : 0) - P.hw) * ea(.12);
  P.lag += ((-P.vx * Math.min(3, 1.1 / Math.max(.05, Math.abs(P.vx)))) - P.lag) * ea(.13); P.fl += ((P.air ? Math.max(-.4, P.vy) * 1.1 : 0) - P.fl) * ea(.13);
  const aR = P.air ? .42 : P.point > 0 ? 1.12 + .05 * Math.sin(t * 3) : 0, aL = P.air ? .42 : P.point < 0 ? 1.12 + .05 * Math.sin(t * 3) : 0;
  for (const [s, T0] of [['R', aR], ['L', aL]]) { P[s + 'v'] += ((T0 - P[s]) * .05 - P[s + 'v'] * .24) * dt; P[s] += P[s + 'v'] * dt; }
  gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  const ox = 300, oy = 203, br = Math.sin(t * 1.9);
  P.ts += ((P.point > 0 ? -1 : 1) - P.ts) * ea(.07); const wag = Math.sin(t * (P.hw > .5 || P.point ? 5.2 : 2.1)) * (P.point ? .17 : .1);
  shad.style.opacity = home ? 0 : 1; if (home && !P.m && !calm && n > P.look) { P.look = n + 1800 + Math.random() * 2600; P.turnT = (Math.random() - .5) * 1.1; P.nodT = (Math.random() - .5) * .5; }
  const gb = P.gb; P.sv += (P.st - P.sv) * ea(.2);
  const Rm = rim(), D = cv.width / (1400 * k), U = k * pos.s, cX = x => 700 + (x - pos.x) / U, cY = y => 1360 + (y - pos.y) / U, gA = .80, gx = s => cX(Rm.x + s * Math.sin(gA) * Rm.rx), gy = cY(Rm.y + Math.cos(gA) * Rm.ry);
  if (P.m) {
    gl.uniform4f(at.e, cX(Rm.x) * k * D, cv.height - cY(Rm.y) * k * D, Rm.rx / pos.s * D * P.G, Rm.ry / pos.s * D * P.G);
    const dy = Math.max(60, gy - 817); for (const [n, s] of [['L', -1], ['R', 1]]) { const a = Math.max(-.2, Math.min(1.25, Math.atan2(Math.abs(gx(s) - 700) - 86, dy))); P[n] = a * Math.min(1, (1 - P.e) * 5); P[n + 'v'] = 0; }
  }
  mode(P.m ? 1 : 0);
  if (P.gt > .02) mesh('tail', 0, 0, 460, 640, 14, 20, (x, y) => { const X = x - 40, Y = y - 520, r = Math.hypot(X, Y), a = wag * (r / 330) + Math.sin(t * 2.6 - r * .009) * .07 * (r / 330) + P.lag * .18 * (r / 330) - P.fl * .5 * (r / 330), c = Math.cos(a), s = Math.sin(a); return [ox + 400 + P.ts * (105 + (X * c - Y * s) * .93 * P.gt), oy + 1015 + (X * s + Y * c) * .93 * P.gt]; });
  if (gb > .02) mesh('body', 0, 0, 800, 1180, 14, 20, (x, y) => { const q = Math.max(0, 1 - y / 1100); return [ox + 400 + (x - 400) * (1 + .014 * br * Math.exp(-(((y - 640) / 200) ** 2)) - .05 * P.fl * q) + P.lag * 10 * q, oy + y - br * 3 * q]; }, gb);
  const leg = (sg, ang, vel) => {
    if (gb < .02) return; const N = 26, L = []; let px = 0, py = 0; for (let j = 0; j <= N; j++) { const d = j / N * 640 - 70, h = Math.max(0, Math.min(1, (d - 150) / 200)), a = ang * (.78 + .42 * h) - vel * .9 * h; L.push([px, py, a]); px += Math.sin(a) * 640 / N; py += Math.cos(a) * 640 / N; } const b0 = L[3];
    mesh('arm', 0, 0, 300, 640, 8, N, (x, y) => { const j = Math.min(N, Math.round(y / 640 * N)), l = L[j], w = (x - 150) * 1.17; return [ox + 400 + sg * (86 + (l[0] - b0[0]) + w * Math.cos(l[2])), oy + 614 + br * -1.5 * (1 - y / 640) + (l[1] - b0[1]) - w * Math.sin(l[2])]; }, gb);
  };
  leg(-1, P.L, P.Lv); leg(1, P.R, P.Rv);
  if (gb > .02) mesh('chest', 0, 0, 800, 900, 18, 20, (x, y) => { const q = Math.max(0, (y - 420) / 340), c = (x - 400) / 220; return [ox + 400 + (x - 400) * (1 + .02 * br * Math.exp(-(((y - 560) / 150) ** 2))) + Math.sin(t * 2.2 + x * .03 + y * .01) * 5 * q - P.lag * 16 * q + c * P.fl * 26 * q, oy + y - br * 4 - Math.max(0, P.fl) * 34 * q + Math.cos(t * 1.9 + x * .025) * 3 * q]; }, gb);
  mode(0);
  const tilt = P.turn * .05 + Math.sin(t * 1.1) * .014 + P.sv * (Math.sin(t * 37) * .012 + Math.sin(t * 9) * .045), HS = 1.05, twL = Math.max(0, Math.sin(t * 1.3)) ** 40 * .22, twR = Math.max(0, Math.sin(t * .9 + 2)) ** 40 * .22;
  const head = (X, Y) => {
    let x = X - 400, y = Y - 400; const r = Math.hypot(x / 250, y / 290), f = Math.exp(-(((x / 125) ** 2) + ((Y - 420) / 150) ** 2));
    const e = Math.max(0, (270 - Y) / 200) ** 1.3, side = Math.sign(x); if (e > 0) x += (side < 0 ? -twL : twR) * e * 60 * side * side;
    x *= 1 - .05 * Math.abs(P.turn); x += P.turn * (26 * f + 7 * (1 - Math.min(1, r))); y += (P.nod * 16 - P.hw * 44) * f + br * 1.5;
    const m = Math.max(0, r - .62); x += Math.sin(t * 2.3 + Y * .02) * 9 * m * side - P.lag * 40 * m * (Y > 350); y += Math.cos(t * 2 + X * .02) * 7 * m - Math.max(0, P.fl) * 60 * m * (Y > 400);
    y *= 1 - .05 * P.hw; const c = Math.cos(tilt), s = Math.sin(tilt); y -= 200; return [ox + 400 + HS * (x * c - y * s) + P.lag * 8, oy - 105 + HS * (336 + 200 + x * s + y * c) - br * 3 - P.hw * 26];
  };
  mesh('head', 150, 64, 500, 626, 22, 28, head);
  if (n > P.nb) { P.blink = n + 130; P.nb = n + 2200 + Math.random() * 3200; } if ((n < P.blink && !calm) || P.hw > .5 || P.shut) mesh('blink', 290, 295, 220, 65, 10, 4, head);
  const op = hw ? 1 : n < P.talk ? Math.max(0, Math.sin(n * .021) * .6 + Math.sin(n * .034) * .6) : 0; if (op > .12) mesh('mouth', 320, 440, 160, 120, 8, 8, head, Math.min(1, op * 1.7));
  if (P.m) {
    mode(2); const z = Rm.q / U; for (const [n, s] of [['cl', -1], ['cr', 1]]) {
      const c = P[n]; if (c < .02) continue; const nx = Math.sin(gA) * s, ny = Math.cos(gA), an = Math.atan2(nx, ny) * .75, co = Math.cos(an), si = Math.sin(an), sl = (c - 1) * 200 + P.sv * Math.sin(t * 41 + s) * 2.5;
      mesh('claw', 0, 0, 220, 190, 4, 6, (x, y) => { const X = (x - 110) * 1.32, Y = (y - 46) * 1.32 + sl - Math.abs(x - 110) * .12; return [gx(s) + (X * co + Y * si) * z, gy + (-X * si + Y * co) * z]; });
    } mode(0);
  }
}
// Without WebGL2 he is one still picture, and moves from card to card without the jump.
function drawStill() {
  const c = cv.getContext('2d'), z = cv.width / 1400, p = pictures; c.setTransform(z, 0, 0, z, 0, 0); c.clearRect(0, 0, 1400, 1420);
  c.drawImage(p.tail, 765, 720, 428, 595); c.drawImage(p.body, 300, 203, 800, 1180); c.drawImage(p.arm, 636, 747, 300, 640); c.drawImage(p.arm, 464, 747, 300, 640); c.drawImage(p.chest, 300, 203, 800, 900); c.drawImage(p.head, 437, 98, 525, 657);
}
const onScreen = () => { const r = pos.y - scrollY; return !document.hidden && !hero.hidden && r > -80 && r < innerHeight + 420; };
let frame = 0;
function loop(n) { frame = 0; if (hero.hidden) return; if (onScreen()) draw(n); sparks(); frame = requestAnimationFrame(loop); }
const wake = () => { if (gl && !calm && !frame) frame = requestAnimationFrame(loop); };

/* ---- start: only on the home page, after the page itself has loaded ---- */
learn?.addEventListener('click', event => { if (!loading) return; event.preventDefault(); if (ready) start(); else wanted = start; });
let loading = null;
async function load() {
  const ring = new Image(); ring.className = 'wolf-ring'; ring.alt = ''; ring.src = '/img/wolf/ring.webp';
  await Promise.all([ring.decode(), ...PICTURES.map(n => { const im = pictures[n] = new Image(); im.src = `/img/wolf/${n}.webp`; return im.decode(); })]);
  size(); initGL(); still = calm || !gl;
  emblem.querySelector('img').classList.add('wolf-logo'); emblem.prepend(ring); ring.after(make('span', 'wolf-glow'));
  grid.before(play); document.body.append(cub, bub, ec); fit(); label(); ready = true; root.classList.add('wolf-on');
  if (!gl) drawStill();
  rest(); if (gl) { draw(performance.now()); root.classList.add('wolf-live'); wake(); }

  hit.addEventListener('click', howl); play.addEventListener('click', goHome); play.textContent = t('Stop the tour');
  emblem.addEventListener('click', () => { if (ready && home && !P.m) start(); });
  grid.addEventListener('click', event => {
    const i = cards.indexOf(event.target.closest('.home-tool-card'));
    if (!tour || i < 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.target.closest('b')) return;
    event.preventDefault(); follow = true;
    if (i !== cur || home) go(i, true); else if (!moving) { say(GUIDE[i]); next(); }
  });
  for (const e of ['wheel', 'touchmove']) addEventListener(e, () => { follow = false; }, {passive: true});
  let lw = innerWidth; addEventListener('resize', () => { fit(); if (innerWidth !== lw && !hero.hidden) { lw = innerWidth; settle(); } });
  // The page around him changed (late data, fonts): follow it, unless he is on the move and will look again when he lands.
  new ResizeObserver(() => { if (moving || hero.hidden) return; const to = spot(cur); if (Math.abs(to.x - pos.x) + Math.abs(to.y - pos.y) < 1) return; Object.assign(pos, to); put(); if (cur >= 0) say(GUIDE[cur]); }).observe(document.querySelector('.main'));
  // The emblem is back on the screen: he goes home if the visitor scrolled to it, and not when the tour only passes it.
  let was = true; new IntersectionObserver(e => { const v = e[e.length - 1].intersectionRatio >= .6; if (v && !was && !home && !moving && !follow) goHome(); was = v; }, {threshold: [0, .6]}).observe(emblem);
  // Other pages of the site replace the home page without a reload.
  new MutationObserver(() => { run++; setTour(false); hush(); cur = -1; spread(-1); label(); if (hero.hidden) { cub.style.visibility = 'hidden'; root.classList.remove('wolf-out'); } else { size(); rest(); wake(); } }).observe(hero, {attributes: true, attributeFilter: ['hidden']});
  cv.addEventListener('webglcontextlost', () => { run++; setTour(false); hush(); cur = -1; spread(-1); home = true; cub.remove(); play.remove(); root.classList.remove('wolf-on', 'wolf-live', 'wolf-out'); gl = null; ready = false; loading = null; });
  if (calm && gl) setInterval(() => { if (onScreen()) draw(performance.now()); }, 200);
  if (wanted) wanted();
}
const begin = () => { if (hero.hidden || loading) return; loading = load(); loading.catch(() => { loading = null; if (wanted) location.hash = 'tools'; }); };
const whenHome = () => { begin(); if (!loading) { const mo = new MutationObserver(() => { if (!hero.hidden) { mo.disconnect(); begin(); } }); mo.observe(hero, {attributes: true, attributeFilter: ['hidden']}); } };
if (document.readyState === 'complete') whenHome(); else addEventListener('load', whenHome);
})();

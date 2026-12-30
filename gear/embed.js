(function(){
'use strict';

var { GAME, SLOTS, RARITY, FOOD_NAME, AMMO_NAME, STAT_TEXT, rarityOf, normPlayer, loadMarket, dayPlan, profitOf, evalSel, isKnife, optimize, skillSetup, skillsFor, selOf, objScore, climbSkills, pointsFor, scrapOf } = GearEngine;   // gear/engine.js

/* ============================================================
   2. DATA ADAPTERS — replace with your real data
   ============================================================ */
/* Player: resolve to { username, avatarUrl, level, militaryRank, rankBonus (percent),
   skills: { attack, precision, criticalChance, criticalDamage, armor, dodge, health, hunger, lootChance } }
   skills must be the SKILL values only (without the gear the player is wearing now). */
/* the player's own WarEra API token (optional) is kept in this browser, per player: savedToken and saveToken in autocomplete.js */
var tokenUsed = '';   // the token the loaded companies came with
function fetchProfile(id){
  var tok = savedToken(id), headers = { accept:'application/json' };
  if (tok) headers['x-warera-token'] = tok;
  return fetch('/api/player-profile?companies=1' + (tok ? '&t=1' : '') + '&id=' + encodeURIComponent(id), { headers:headers, cache: tok ? 'no-store' : 'default' });
}
/* the same box as the Company Optimizer (token.js) */
var tokens = tokenBox({ title:'Add your API token to count workers', player:function(){ return PLAYER || {}; }, onLinked:syncToken });
$('tok-f').replaceWith(tokens.node);
/* before a build: save or forget the token typed in the form, and reload the companies with it when it changed */
function syncToken(){
  if (!PLAYER || !PLAYER.id) return Promise.resolve();
  var tok = tokens.token, id = PLAYER.id;
  if (tok === tokenUsed && (!tok || PLAYER.workers)) return Promise.resolve();
  tokenUsed = tok; saveToken(id, tok);
  return fetchProfile(id).then(function(r){ return r.json(); }).then(function(d){
    var n = d && d.profile ? normPlayer(d.profile) : null;
    if (n){ PLAYER.companies = n.companies; PLAYER.workers = n.workers; PLAYER.production = n.production; }
    if (PLAYER.workers === 'rejected' || PLAYER.workers === 'other-player') saveToken(id, '');   // a wrong token is not kept
    showTokenResult(PLAYER.workers);
  }).catch(function(){ showTokenResult('unavailable'); });
}
var LAST = null;
function loadPlayer(name){
  return fetch('/api/player-search?q=' + encodeURIComponent(name), { headers:{ accept:'application/json' } })
    .then(function(r){ if (!r.ok) throw new Error('Player search is temporarily unavailable.'); return r.json(); })
    .then(function(data){
      var matches = Array.isArray(data.results) ? data.results : [];
      var player = matches.find(function(x){ return String(x.username || '').toLowerCase() === name.toLowerCase(); });
      if (!player) throw new Error('Player not found. Check the username and try again.');
      return fetchProfile(player.id)
        .then(function(r){ if (!r.ok) throw new Error('Could not load this player profile.'); return r.json(); })
        .then(function(data){ if (!data.profile) throw new Error('Player profile data is unavailable.'); return normPlayer(data.profile); });
    });
}
/* ============================================================
   4. UI HELPERS
   ============================================================ */
var NS = 'http://www.w3.org/2000/svg';
function $(id){ return document.getElementById(id); }
function h(tag, cls, text){ var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
function ico(name){ var s = document.createElementNS(NS,'svg'); s.setAttribute('class','ic'); s.setAttribute('aria-hidden','true'); var u = document.createElementNS(NS,'use'); u.setAttribute('href','#i-'+name); s.appendChild(u); return s; }
function eur(n){ return '€' + n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
var compact = new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2});
function int(n){ return Math.round(n).toLocaleString('en-US'); }
function f2(n){ return n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function safeUrl(u){ try { var x = new URL(u, location.href); return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : null; } catch(e){ return null; } }
function setErr(id, msg){ var e = $(id); e.hidden = !msg; if (msg) e.textContent = msg; }

/* ============================================================
   5. FLOW
   ============================================================ */
var PLAYER = null;       // kept in memory only, never written to the page

var RARITY_WEAPON = { common:'knife', uncommon:'gun', rare:'rifle', epic:'sniper', legendary:'tank', mythic:'jet' };
function buildGearList(){
  var box = $('gear-list'); box.textContent = '';
  function row(color, label, desc, key, plain, iconName){
    var lab = h('label','gear' + (plain ? ' plain' : '')); if (color) lab.dataset.c = color;
    var gi = h('span','gi'); gi.appendChild(ico(iconName));
    /* the rarity's own weapon from the game; the drawn icon stays when the picture can't load */
    var src = window.WarEraAssets && RARITY_WEAPON[key] ? WarEraAssets.itemSrc(RARITY_WEAPON[key]) : null;
    if (src){ var art = document.createElement('img'); art.alt = ''; art.referrerPolicy = 'no-referrer'; art.onload = function(){ gi.textContent = ''; gi.appendChild(art); }; art.src = src; }
    var gt = h('span','gt'); gt.appendChild(h('b',null,label)); gt.appendChild(h('small',null,desc));
    var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = true; cb.dataset.key = key; cb.id = 'use-' + key;
    lab.appendChild(gi); lab.appendChild(gt); lab.appendChild(cb); box.appendChild(lab);
  }
  RARITY.forEach(function(r){ row(r.color, r.label, 'Any piece, all 6 slots', r.id, false, 'r-' + r.id); });
}

function showTokenResult(st){ if (st === 'ok') tokens.accept(); else if (TOKEN_PROBLEMS[st]) tokens.reject(TOKEN_PROBLEMS[st]); }

function showPlayer(p){
  PLAYER = p;
  tokens.fill(p.id, true); tokenUsed = tokens.token; tokens.node.open = Boolean(tokenUsed); showTokenResult(p.workers);
  $('p-name').textContent = p.username;
  $('p-sub').textContent = 'Skills loaded';
  $('a-level').textContent = p.level || '–';
  $('a-rank').textContent = p.militaryRank != null ? p.militaryRank : '–';
  var rb = $('a-rankb'); rb.textContent = '';
  if (p.rankBonus == null) rb.textContent = 'Bonus unavailable'; else { rb.appendChild(h('em',null,'+' + p.rankBonus + '%')); rb.appendChild(document.createTextNode(' damage bonus')); }
  var ri = $('a-ranki'), rank = window.WarEraAssets && p.militaryRank != null ? WarEraAssets.rankIcon(p.militaryRank, { alt:' ' }) : null; ri.textContent = ''; if (rank) ri.appendChild(rank);
  var av = $('av'); av.textContent = ''; var def = document.createElement('img'); def.alt = ''; def.src = '/img/avatar-default.svg'; av.appendChild(def); /* default avatar until (or instead of) the WarEra picture */
  var url = p.avatarUrl && safeUrl(p.avatarUrl);
  if (url){ var im = document.createElement('img'); im.alt = ''; im.referrerPolicy = 'no-referrer'; im.onload = function(){ av.textContent = ''; av.appendChild(im); }; im.src = url; }
  $('gate').hidden = true; $('ws').hidden = false; $('result').hidden = true;
  document.title = 'Gear Planner — ' + p.username + ' — Sheikhdom';
}
function openPlayer(name){
  var btn = $('gate-btn'); setErr('gate-err',''); btn.disabled = true; btn.textContent = 'Loading…';
  loadPlayer(name).then(function(p){
    savePlayer(p);
    showPlayer(p, false);
  }).catch(function(e){ setErr('gate-err', (e && e.message) || 'Could not load this player.'); })
    .then(function(){ btn.disabled = false; btn.textContent = 'Load player ↗'; });
}

/* the game caps all battle bonuses together at 135% (105% outside a revolt): the player types what applies, up to 135 */
function bonusCap(){ return 135; }

function scaleUi(){
  var sc = $('scale'); if (!sc) return;
  var show = function(){ $('scale-v').textContent = (sc.value > 0 ? '+' : '') + sc.value; $('scale-f').dataset.c = sc.value < 0 ? 'red' : sc.value > 0 ? 'leaf' : 'gold'; var o = document.querySelector('input[name=obj]:checked'); $('scale-f').hidden = !!o && o.value !== 'dmgprofit'; };
  sc.addEventListener('input', show);
  document.querySelectorAll('input[name=obj]').forEach(function(x){ x.addEventListener('change', show); });
  show();
}
function readSetup(){
  var ok = true;
  setErr('country-e',''); setErr('bounty-e',''); setErr('build-err','');
  $('country').removeAttribute('aria-invalid'); $('bounty').removeAttribute('aria-invalid');
  var cv = $('country').value.trim(), country = Number(cv);
  if (cv === '' || !isFinite(country) || country < -100){ setErr('country-e','Enter the war bonus for your side, for example 50 (−100 at the lowest).'); $('country').setAttribute('aria-invalid','true'); ok = false; }
  /* typed per 1M damage; the engine works per 1K */
  var bv = $('bounty').value.trim(), bounty = bv === '' ? 0 : Number(bv) / 1000;
  if (!isFinite(bounty) || bounty < 0){ setErr('bounty-e','Enter the bounty per 1M damage, for example 250, or leave it empty.'); $('bounty').setAttribute('aria-invalid','true'); ok = false; }
  if (!ok){ ($('country').getAttribute('aria-invalid') ? $('country') : $('bounty')).focus(); return null; }
  var rar = {}, anyRarity = false;
  document.querySelectorAll('#gear-list input').forEach(function(i){ if (i.dataset.key !== 'ammo'){ rar[i.dataset.key] = i.checked; if (i.checked) anyRarity = true; } });
  if (!anyRarity){ setErr('build-err','Tick at least one rarity, otherwise there is no gear to build with.'); return null; }
  var use = { weapon:true, helmet:true, chest:true, pants:true, gloves:true, boots:true, ammo: true };   // ammo is not optional: every weapon but the knife needs it
  var pill = $('pill').checked;
  return {
    p: PLAYER.s, rank: (PLAYER.rankBonus || 0) / 100, country: Math.min(bonusCap(), Math.max(-100, country)) / 100, bounty: bounty, pill: pill,
    food: document.querySelector('input[name=food]:checked').value, use: use, rar: rar,
    objective: document.querySelector('input[name=obj]:checked').value,
    limit: Number($('limit').value) || 0,
    limitPill: $('lim-pill').checked, limitAmmo: $('lim-ammo').checked, limitFood: $('lim-food').checked,
    minProfit: NaN,   // replaced by the damage-or-net scale
    scale: Math.max(-10, Math.min(10, Math.round(Number($('scale').value) || 0))),
    maxPerK: Number($('maxPerK').value) || 0, maxSets: Number($('maxSets').value) || 0,
    lambda: NaN   // the λ field was removed with the Best value objective; the Value column uses the default weight
  };
}

function scrollToResult(){
  /* the site page does the scrolling: this frame must first grow to fit the result */
  reportGearHeight();
  parent.postMessage({ type:'sheikhdom-gear-scroll', top:$('result').offsetTop }, location.origin);
}
function build(c){
  var btn = $('build'); btn.disabled = true; btn.textContent = 'Loading market prices…';
  syncToken().then(loadMarket).then(function(m){
    c.market = m;
    c.pill = Boolean(c.pill);
    dayPlan(c);
    /* the scale's floor is on the day's net: fight profit + companies & work */
    var eco = ecoIncome(m); c.ecoNet = eco.engines + eco.work + (eco.workersKnown ? eco.workers : 0);
    btn.textContent = 'Calculating…';
    return new Promise(function(done, reject){ setTimeout(function(){ try { done(optimize(c)); } catch(error) { reject(error); } }, 30); });
  }).then(function(res){
    try { c.skillPlan = skillPlan(c, res); } catch (e) { c.skillPlan = null; console.warn('skill plan failed', e); }
    renderResult(res, c);
    scrollToResult();
  }).catch(function(error){
    setErr('build-err', (error && error.message) || 'Live market data is unavailable. No sample prices are used.');
  }).then(function(){ btn.disabled = false; btn.textContent = 'Build your gear ↗'; });
}

/* ============================================================
   6. RESULT
   ============================================================ */
/* ---- Skill reset idea -------------------------------------------------------
   The fight skills (attack, precision, crits, armor, dodge, health, hunger, loot) are re-spent with the points they
   use now plus any unspent ones; eco skills stay as they are. Damage per hit depends only on the attack group and
   hits only on the survival group (for fixed gear), so each group is solved exactly for every point budget and the
   two are then split the best way. The gear is then searched again for the new skills and the skills once more for
   that gear, so skills and gear fit each other. */
function skillPlan(c, res){
  var setup = skillSetup(PLAYER);
  if (!setup || !res || !res.sel || res.overLimit) return null;
  var now = objScore(res, c), best = null;
  function consider(plan, r2, c2){
    if (!r2 || r2.overLimit || !r2.sel) return;
    var v = objScore(r2, c2);
    /* only worth a reset when it is clearly better: 2% on the objective */
    if (v > now + Math.max(1e-9, Math.abs(now) * 0.02) && (!best || v > best.v)) best = { v:v, pick:plan.pick, p:plan.p, res:r2, c:c2 };
  }
  /* start points: the levels now, and the best damage (or cases) split for this gear. Each is polished by the hill
     climb, then the gear is searched again for those skills and the skills climbed once more for that gear. */
  var curPick = {}; setup.skills.forEach(function(s){ curPick[s.f.key] = s.opts[Math.min(s.cur, s.opts.length - 1)]; });
  var split = skillsFor(setup, c.p, selOf(res), c);
  [curPick].concat(split ? [split.pick] : []).forEach(function(start){
    var gear = res, plan = climbSkills(setup, start, selOf(res), c);
    for (var round = 0; round < 2; round++){
      /* wider damage steps keep the page quick; the plan that wins gets the full search below */
      var c2 = Object.assign({}, c, { p:plan.p, hitStep:0.03 }), s = selOf(gear);
      consider(plan, evalSel(s[0],s[1],s[2],s[3],s[4],s[5],s[6],s[7],c2,true), c2);
      var r2 = optimize(c2); consider(plan, r2, c2);
      if (!r2 || r2.overLimit || !r2.sel) break;
      gear = r2; plan = climbSkills(setup, plan.pick, selOf(r2), c);
    }
  });
  if (best){ var fine = Object.assign({}, best.c, { hitStep:0 }); consider({ pick:best.pick, p:best.p }, optimize(fine), fine); }
  var out = best || {};
  out.setup = setup; out.base = res; out.changed = !!best; out.now = now;
  return out;
}
function renderSkillPlan(plan, r, c){
  var box = h('section','skillplan'); box.appendChild(h('h3',null,'Skill reset idea'));
  if (!plan.changed){ box.appendChild(h('p','note','Your fight skills already fit this build: the planner found no reset that does better for this objective.')); return box; }
  var n = plan.res, loot = c.objective === 'loot';
  var gain = function(a, b){ return b > 0 ? (a >= b ? '+' : '') + Math.round((a / b - 1) * 100) + '%' : ''; };
  var pNow = profitOf(r, c).profit, pNew = profitOf(n, plan.c).profit;
  var dl = h('dl','sp-sum');
  var objName = { damage:'Best value score', maxdmg:'Max damage', profit:'Max profit', loot:'Max loot', dmgprofit:'Max damage for profit' }[c.objective] || 'Objective';
  [[objName, c.objective === 'profit' ? '+' + eur(plan.v - plan.now) + ' more' : gain(plan.v, plan.now) + ' better'], [loot ? 'Cases' : 'Damage', loot ? f2(r.landed * c.p.lootChance / 100) + ' → ' + f2(n.landed * plan.p.lootChance / 100) + ' (' + gain(n.hits * plan.p.lootChance, r.hits * c.p.lootChance) + ')'
                                    : int(r.dmg) + ' → ' + int(n.dmg) + ' (' + gain(n.dmg, r.dmg) + ')'],
   ['Cost', eur(r.cost) + ' → ' + eur(n.cost)],
   ['Profit', (pNow >= 0 ? '+' : '') + eur(pNow) + ' → ' + (pNew >= 0 ? '+' : '') + eur(pNew)]]
    .forEach(function(x){ dl.appendChild(h('dt',null,x[0])); dl.appendChild(h('dd',null,x[1])); });
  box.appendChild(dl);
  var wrap = h('div','tbl'), t = document.createElement('table'), thead = h('thead'), trh = h('tr');
  [['Skill',''],['Now','r'],['After reset','r']].forEach(function(x){ var th = h('th',x[1],x[0]); th.scope = 'col'; trh.appendChild(th); });
  thead.appendChild(trh); t.appendChild(thead);
  var tb = h('tbody'), fmt = function(s, v){ v = Math.round(v * 10) / 10; return (s.f.key === 'precision' || s.f.key === 'criticalChance' || s.f.key === 'criticalDamages' || s.f.key === 'lootChance') ? v + '%' : String(v); };
  plan.setup.skills.forEach(function(s){
    var o = plan.pick[s.f.key], tr = h('tr', o.level === s.cur ? 'same' : 'diff');
    tr.appendChild(h('td',null,s.f.label));
    tr.appendChild(h('td','r','Lv ' + s.cur + ' · ' + fmt(s, c.p[s.f.p])));
    tr.appendChild(h('td','r','Lv ' + o.level + ' · ' + fmt(s, plan.p[s.f.p])));
    tb.appendChild(tr);
  });
  t.appendChild(tb); wrap.appendChild(t); box.appendChild(wrap);
  var moves = [];
  SLOTS.forEach(function(s){ if (s.id === 'ammo') return; var a = r.sel[s.id], b = n.sel[s.id]; if (a !== b) moves.push(s.label + ': ' + (b ? (rarityOf(b.tier) || {label:''}).label + ' (' + STAT_TEXT[s.id](b) + ')' : 'none')); });
  if (r.ammo !== n.ammo) moves.push('Ammo: ' + (n.ammo ? AMMO_NAME[n.ammo] : 'none'));
  if (r.food !== n.food) moves.push('Food: ' + FOOD_NAME[n.food]);
  box.appendChild(h('p','note', (moves.length ? 'With these skills the planner also changes: ' + moves.join(' · ') + '. ' : 'The gear stays the same. ')
    + 'Uses the ' + plan.setup.pool + ' points your fight skills hold now' + (PLAYER.freePoints ? ' (with ' + PLAYER.freePoints + ' unspent)' : '') + '; energy, production, companies and management are not touched. WarEra charges for a reset and allows one every 7 days.'));
  return box;
}

/* ---- Daily statement (Net) --------------------------------------------------
   Fight (costs vs earnings) + companies & work = net for the day; every line always counts. It is shown only: the build is still
   chosen on the fight's own profit, so company income can never make the planner pick a fight that loses money.
   Company engines: an automated engine makes 24 production points a day per level (game config), worth the profit
   per point of the company's good = (price − the inputs it consumes) ÷ production points. Only as many companies as
   your Companies skill allows count, the ones that earn most. Own work: energy regenerates 10%/h, one work action
   costs 10 energy and makes as many production points as your Production skill, valued at your best good. */
function profitPerPoint(code, m, goods){
  var g = goods && goods[code], price = Number(m.prices && m.prices[code]);
  if (!g || !(g.pp > 0) || !(price > 0)) return null;
  var input = 0;
  if (g.needs) for (var k in g.needs){ var ip = Number(m.prices[k]); if (!(ip > 0)) return null; input += ip * Number(g.needs[k]); }
  return (price - input) / g.pp;
}
function ecoIncome(m){
  var P = PLAYER || {}, prod = P.production || {}, goods = prod.goods, daily = prod.engineDaily || {};
  var list = (P.companies || []).map(function(co){
    var ppp = profitPerPoint(co.itemCode, m, goods), pts = Number(daily[co.engineLevel]) || 0;
    /* workers: production points and wages per hour from the game, for 24 hours */
    var wk = co.workers, wv = wk && ppp != null ? wk.ppPerHour * 24 * ppp - wk.wagePerHour * 24 : null;
    return { name:co.name, item:co.itemCode, level:co.engineLevel, full:co.isFull, disabled:co.disabled === true, ppp:ppp, value:ppp == null ? 0 : pts * ppp, known:ppp != null,
             workers:wk || null, workersValue:wv };
  }).sort(function(a, b){ return b.value - a.value; });
  /* the game marks companies over the Companies-skill limit as disabled (seen on their workers); without that the limit is applied here */
  var flagged = list.some(function(x){ return x.workers; });
  var limit = Math.max(0, Math.floor(Number(P.eco && P.eco.companies) || 0));
  var anyDisabled = list.some(function(x){ return x.disabled; });
  list.forEach(function(x, i){ x.active = anyDisabled ? !x.disabled : (!limit || i < limit); });
  var engines = list.reduce(function(a, x){ return a + (x.active ? x.value : 0); }, 0);
  var workersKnown = flagged, workers = list.reduce(function(a, x){ return a + (x.active && x.workersValue != null ? x.workersValue : 0); }, 0);
  var workerCount = list.reduce(function(a, x){ return a + (x.active && x.workers ? x.workers.count : 0); }, 0);
  var best = list.reduce(function(a, x){ return x.ppp != null && x.ppp > a ? x.ppp : a; }, 0);
  var e = Number(P.eco && P.eco.energy) || 0, pr = Number(P.eco && P.eco.production) || 0;
  var actions = e * GAME.regenPerHour * GAME.dayHours / 10, work = best > 0 ? actions * pr * best : 0;
  return { list:list, engines:engines, limit:limit, flagged:flagged, workersKnown:workersKnown, workers:workers, workerCount:workerCount, work:work, actions:actions, perAction:pr, best:best, loaded:!!P.companies };
}
function renderStatement(r, c){
  var m = c.market, pr = profitOf(r, c), eco = ecoIncome(m);
  var spentLines = [
    ['Gear worn out', r.cWeapon + r.cEquip - (r.cScrap || 0), m.scraps ? 'after scraps back' : ''],
    [r.ammo ? AMMO_NAME[r.ammo] : 'Ammo', r.cAmmo], [FOOD_NAME[r.food] || 'Food', r.cFood], ['Pill', r.cPill]
  ].filter(function(l){ return l[1] > 0.005; });
  var earnLines = [['War spoils', pr.spoils], ['Cases', pr.cases], ['Bounty', pr.bounty]].filter(function(l){ return l[1] > 0.005; });
  var incomeLines = [['Company engines', eco.engines], ['Your own work', eco.work]];
  if (eco.workersKnown) incomeLines.push(['Workers', eco.workers]);
  incomeLines = incomeLines.filter(function(l){ return Math.abs(l[1]) > 0.005; });
  var sum = function(ls){ return ls.reduce(function(a, l){ return a + l[1]; }, 0); };
  var spent = sum(spentLines), earned = sum(earnLines), fight = earned - spent, income = sum(incomeLines), net = fight + income;
  var sign = function(v){ return (v >= 0 ? '+' : '−') + eur(Math.abs(v)); }, tone = function(v){ return v >= 0 ? 'pos' : 'neg'; };

  var sec = h('section','stmt'); sec.net = net;   // also shown on top of the result
  var head = h('div','stmt-head'); head.appendChild(h('h3',null,'Your day'));
  head.appendChild(h('p','stmt-verdict', fight >= 0 ? (income > 0 ? 'The fight pays for itself, and your companies add on top.' : 'The fight pays for itself.')
    : net >= 0 ? 'The fight loses money, but your companies cover it.' : 'You lose money today, even with your companies.'));
  sec.appendChild(head);

  /* the sum at a glance: fight + daily income = net */
  var eq = h('div','stmt-eq');
  function tile(icon, label, v, sub, cls){ var t = h('div','stmt-tile ' + (cls || '')), art = h('i','art'); t.dataset.c = v >= 0 ? 'leaf' : 'red'; art.appendChild(ico(icon)); t.appendChild(art); t.appendChild(h('span',null,label)); t.appendChild(h('b', tone(v), sign(v))); if (sub) t.appendChild(h('small',null,sub)); return t; }
  eq.appendChild(tile('n-swords', 'Fight', fight, c.pill ? GAME.pillHours + 'h pill window' : GAME.dayHours + 'h'));
  eq.appendChild(h('i','op','+'));
  eq.appendChild(tile('n-workers', 'Companies & work', income, 'per day'));
  eq.appendChild(h('i','op','='));
  eq.appendChild(tile('coins', 'Net', net, r.dmg > 0 ? sign(net / r.dmg * 1e6) + ' per 1M dmg' : '', 'total ' + (net >= 0 ? 'up' : 'down')));
  sec.appendChild(eq);

  /* where each part comes from */
  var cols = h('div','stmt-cols');
  function group(title, lines, total, minus){
    var g = h('div','stmt-g'); g.dataset.c = minus ? 'red' : 'leaf'; var hd = h('div','stmt-gh'); hd.appendChild(h('span',null,title)); hd.appendChild(h('b', minus ? 'neg' : 'pos', (minus ? '−' : '+') + eur(total))); g.appendChild(hd);
    var ul = h('ul'), most = Math.max.apply(null, lines.map(function(l){ return Math.abs(l[1]); }));
    if (!lines.length) ul.appendChild(h('li','none','Nothing'));
    lines.forEach(function(l){ var li = h('li'); var t = h('span',null,l[0]); if (l[2]){ t.appendChild(document.createTextNode(' ')); t.appendChild(h('small',null,l[2])); } li.appendChild(t); li.appendChild(h('b',null,eur(Math.abs(l[1])))); var bar = h('i','bar'); bar.style.setProperty('--w', (Math.abs(l[1]) / most * 100).toFixed(1) + '%'); li.appendChild(bar); ul.appendChild(li); });
    g.appendChild(ul); return g;
  }
  cols.appendChild(group('Fight costs', spentLines, spent, true));
  cols.appendChild(group('Fight earns', earnLines, earned, false));
  cols.appendChild(group('Companies & work', incomeLines, income, income < 0));
  sec.appendChild(cols);

  if (eco.list.length){
    var d = h('details','stmt-co'); d.appendChild(h('summary', null, 'Your ' + eco.list.length + ' companies'));
    var ul = h('ul');
    eco.list.forEach(function(x){
      var wtxt = x.workers && x.workersValue != null ? ' · workers ' + (x.workersValue >= 0 ? '+' : '−') + eur(Math.abs(x.workersValue)) : '';
      ul.appendChild(h('li', x.active ? '' : 'off', x.item + ' · engine ' + x.level + ' · ' + (x.known ? '+' + eur(x.value) + '/day' : 'no price') + wtxt + (x.active ? '' : (x.disabled ? ' · disabled' : ' · over your limit')) + (x.full ? ' · storage full' : '')));
    });
    d.appendChild(ul); sec.appendChild(d);
  }
  if (!eco.workersKnown && eco.list.length) sec.appendChild(h('p','hint','Add your WarEra API token in the form to count your workers too.'));
  return sec;
}

/* Best value vs strongest build, plus the damage-vs-cost options in between. Picking a row shows that build below. */
function renderPicks(r, c){
  var P = r.picks, loot = c.objective === 'loot', mx = P.max, va = P.value;
  var wrap = h('div','picks');
  var sc = function(x){ return loot ? x.landed : x.dmg; };
  var unit = loot ? 'hits' : 'damage';
  var perK = function(x){ return sc(x) > 0 ? x.cost / (sc(x) / 1000) : 0; };
  var same = mx === va || Math.abs(mx.cost - va.cost) < 1e-9;
  var cmp = h('div','pick-cards three');
  function card(x, label, sub){
    var b = h('button','pick-card' + (x === r ? ' on' : '')); b.type = 'button';
    b.appendChild(h('span','pk-l',label));
    b.appendChild(h('b',null,int(sc(x)) + ' ' + unit));
    b.appendChild(h('span',null,'Pay ' + eur(x.upfront) + ' · ' + eur(perK(x)) + ' per 1K ' + (loot ? 'hits' : 'dmg')));
    b.appendChild(h('small',null,sub));
    b.addEventListener('click', function(){ renderResult(x, c); });
    return b;
  }
  if (same){
    cmp.appendChild(card(va, loot ? 'Max loot = best value' : 'Best value = strongest', 'The strongest build is also the best value for money.'));
  } else {
    var keep = sc(va) / sc(mx) * 100, pay = va.cost / mx.cost * 100;
    var vaCard = card(va, 'Best value', Math.round(keep) + '% of the ' + unit + ' for ' + Math.round(pay) + '% of the cost · pay ' + eur(mx.upfront - va.upfront) + ' less');
    var mxCard = card(mx, loot ? 'Max loot' : 'Strongest', 'Value ' + mx.valueIndex + '/100 · pay ' + eur(mx.upfront - va.upfront) + ' more');
    if (loot){ cmp.appendChild(mxCard); cmp.appendChild(vaCard); } else { cmp.appendChild(vaCard); cmp.appendChild(mxCard); }
  }
  if (P.profit && !loot && P.profit !== va && P.profit !== mx){
    var pp = profitOf(P.profit, c).profit;
    cmp.appendChild(card(P.profit, 'Max profit', 'Earns ' + (pp >= 0 ? '+' : '') + eur(pp) + ' after costs'));
  }
  wrap.appendChild(cmp);
  return wrap;
}
/* the suggested builds, cheapest first, one card each: its gear, what it does and what it costs. Collapsed until asked for;
   it stays open after a build is picked from it. */
var OPTIONS_OPEN = false;
function shortStat(slot, it){ return slot === 'weapon' ? it.attack + '/' + it.crit : it.stat + (slot === 'helmet' || slot === 'gloves' ? '%' : ''); }
/* what a suggested build is best at; `top` = the only one of its kind. The rest are named by their side of the best value. */
function buildName(x, P, c){
  var loot = c.objective === 'loot', F = P.frontier;
  if (x === P.value) return { name:'Best value', top:true };
  if (x === P.max) return { name:loot ? 'Max loot' : 'Strongest', top:true };
  if (x === P.profit) return { name:'Max profit', top:true };
  if (x === F[0]) return { name:'Cheapest', top:true };
  var income = c.ecoNet, safe = F.filter(function(y){ return profitOf(y, c).profit + income >= 0; }).sort(function(a, b){ return b.dmg - a.dmg; })[0];
  if (!loot && x === safe) return { name:'Strongest without a loss', top:true };
  return { name:x.cost < P.value.cost ? 'Low cost' : 'High damage', top:false };
}
/* damage against the gear worn now, with the same food and pill (and ammo, unless the weapon is a knife); null when unknown */
function vsWorn(x, c){
  var g = PLAYER && PLAYER.worn; if (!g) return null;
  var ammo = !g.weapon || isKnife(g.weapon) ? null : x.ammo || 'light';
  var now = evalSel(g.weapon, g.helmet, g.gloves, g.chest, g.pants, g.boots, ammo, x.food, c, true).dmg;
  return now > 0 ? Math.round((x.dmg / now - 1) * 100) : null;
}
function renderOptions(r, c){
  var P = r.picks, m = c.market, loot = c.objective === 'loot';
  var sc = function(x){ return loot ? x.landed : x.dmg; };
  var perK = function(x){ return sc(x) > 0 ? x.cost / (sc(x) / 1000) : 0; };
  var wrap = h('details','adv bo'); wrap.open = OPTIONS_OPEN;
  wrap.addEventListener('toggle', function(){ OPTIONS_OPEN = wrap.open; });
  wrap.appendChild(h('summary',null,'Suggested builds (' + P.frontier.length + ')'));

  /* WarEra picture in its rarity frame; the slot's own icon shows when there is no picture */
  function pic(code, icon, rarity){
    var box = h('span','bo-pic' + (rarity ? ' wa-r-' + rarity : '')); box.appendChild(ico(icon));
    var art = window.WarEraAssets ? WarEraAssets.itemIcon(code, { rarity:rarity, alt:'', title:false }) : null;
    if (art) box.appendChild(art);
    return box;
  }
  function gearTile(x, s){
    var it = x.sel[s.id]; if (!it) return null;
    var rr = rarityOf(it.tier), li = h('li'), n = Math.ceil((s.id === 'weapon' ? x.wearW : x.wearO) - 1e-9);
    li.title = s.label + (rr ? ' · ' + rr.label : '') + ' · ' + STAT_TEXT[s.id](it) + ' · buy ' + n;
    li.appendChild(pic(it.id, s.icon, rr && rr.id));
    li.appendChild(h('b',null,shortStat(s.id, it))); li.appendChild(h('small',null,'×' + int(n)));
    return li;
  }
  function supply(code, icon, name, n){
    var li = h('li'); li.appendChild(pic(code, icon)); li.appendChild(h('span',null,name)); li.appendChild(h('b',null,'×' + int(n))); return li;
  }

  var list = h('ul','bo-list'), income = c.ecoNet;
  var signed = function(v){ return h('b', v >= 0 ? 'pos' : 'neg', (v >= 0 ? '+' : '−') + eur(Math.abs(v))); };
  P.frontier.forEach(function(x){
    var named = buildName(x, P, c);
    var card = h('li','bo-card' + (named.top ? ' tagged' : '') + (x === r ? ' on' : ''));

    var top = h('div','bo-top');
    top.appendChild(h('span','bo-tag', named.name));
    var big = h('p','bo-dmg'); big.appendChild(h('b',null,int(sc(x)))); big.appendChild(h('span',null,loot ? 'hits' : 'damage')); top.appendChild(big);
    var diff = vsWorn(x, c);
    if (diff !== null){
      var vs = h('p','bo-vs'); vs.appendChild(h('b', diff >= 0 ? 'pos' : 'neg', (diff >= 0 ? '+' : '−') + int(Math.abs(diff)) + '%'));
      vs.appendChild(h('span',null,'damage vs the gear you wear now')); top.appendChild(vs);
    }
    card.appendChild(top);

    var gear = h('ul','bo-gear');
    SLOTS.forEach(function(s){ var li = s.id === 'ammo' ? null : gearTile(x, s); if (li) gear.appendChild(li); });
    card.appendChild(gear);
    var sup = h('ul','bo-sup');
    if (x.ammo) sup.appendChild(supply(x.ammo, 'ammo', AMMO_NAME[x.ammo], Math.ceil(x.hits)));
    sup.appendChild(supply(x.food, 'food', FOOD_NAME[x.food], Math.ceil(x.foodN - 1e-9)));
    if (c.pill && Number(m.pill) > 0) sup.appendChild(supply('pill', 'pill', 'Pill', 1));
    card.appendChild(sup);

    /* Net as in Your day: the fight's own sum, plus companies & work. What you pay up front is not part of it, because unused gear stays yours */
    var pr = profitOf(x, c), whole = x.cost >= 1000 || pr.income >= 1000 || pr.bounty > 0;
    var money = function(v){ return whole ? '€' + int(v) : eur(v); };
    var box = h('div','bo-money'), head = h('p','bo-profit');
    head.appendChild(h('span',null,'Net')); head.appendChild(signed(pr.profit + income)); box.appendChild(head);
    var sum = h('ul','bo-sum');
    [pr.spoilsKnown && ['Spoils', '~' + money(pr.spoils)], pr.casesKnown && ['Cases', '~' + money(pr.cases)], pr.bounty > 0 && ['Bounty', money(pr.bounty)], ['Cost', money(x.cost), '−']]
      .filter(Boolean).forEach(function(a, i){
        var li = h('li'), part = h('div'); if (i) li.appendChild(h('i',null, a[2] || '+'));
        part.appendChild(h('span',null,a[0])); part.appendChild(h('b',null,a[1])); li.appendChild(part); sum.appendChild(li);
      });
    box.appendChild(sum);
    var parts = h('ul','bo-parts');
    [['Fight', pr.profit], ['Companies & work', income]].forEach(function(a){ var li = h('li'); li.appendChild(h('span',null,a[0])); li.appendChild(signed(a[1])); parts.appendChild(li); });
    box.appendChild(parts); card.appendChild(box);
    var dl = h('dl','bo-nums');
    [['Pay now', eur(x.upfront)], [loot ? 'Cost per 1K hits' : 'Cost per 1K damage', eur(perK(x))]]
      .forEach(function(a){ var d = h('div'); d.appendChild(h('dt',null,a[0])); d.appendChild(h('dd',null,a[1])); dl.appendChild(d); });
    card.appendChild(dl);

    var b = h('button','btn btn-ghost', x === r ? 'Shown above' : 'Show this build'); b.type = 'button'; b.disabled = x === r;
    b.addEventListener('click', function(){ renderResult(x, c); scrollToResult(); });
    card.appendChild(b); list.appendChild(card);
  });
  wrap.appendChild(list);
  wrap.appendChild(h('p','hint','Pay now = everything you buy. Cost = the part that wears out. ~ = estimate from recent battles and prices.'));
  return wrap;
}

/* gear prices older than a day are the stored copy: say so and show the date */
function priceLabel(at){
  if (!at) return 'Live prices';
  var d = new Date(at), old = Date.now() - d.getTime() > 24 * 3600 * 1000;
  return (old ? 'Saved prices · ' + d.toLocaleDateString([], {day:'numeric',month:'short'}) : 'Live prices') + ' · ' + d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
}
function renderResult(r, c){
  LAST = { r:r, c:c };
  var box = $('result'); box.textContent = ''; box.hidden = false;
  var m = c.market, loot = c.objective === 'loot';

  var P = r.picks, title;
  if (r.overLimit) title = 'Cheapest build';
  else if (P && c.objective === 'dmgprofit' && P.frontier.indexOf(r) < 0) title = 'Max damage for profit build';
  else if (P && r === P.profit) title = 'Max profit build';
  else if (P && r === P.value && (!loot || r !== P.max)) title = 'Best value build';
  else if (P && r === P.max) title = loot ? 'Max loot build' : c.objective === 'maxdmg' ? 'Max damage build' : 'Strongest build';
  else title = P ? buildName(r, P, c).name + ' build' : 'Custom build';
  var head = h('div','res-head');
  head.appendChild(h('h2',null, title));
  head.appendChild(h('span','tag' + (m.source === 'live' ? ' live' : ''), m.source === 'live' ? priceLabel(m.updatedAt) : 'Prices unavailable'));
  box.appendChild(head);

  if (r.filtered) box.appendChild(h('p','note','No build passes your filters, so this is the cheapest one. Loosen a filter to see real options.'));
  else if (r.overLimit) box.appendChild(h('p','note','Nothing fits your money limit, so this is the cheapest build. Raise the limit to see stronger ones.'));

  /* 1. the build itself: what to buy and use. A table for screen readers, drawn as rows in each item's rarity colour. */
  var wrap = h('div','gr-list'); wrap.setAttribute('role','table'); wrap.setAttribute('aria-labelledby','gr-title');
  var cap = h('h3',null,'Gear to use'); cap.id = 'gr-title'; wrap.appendChild(cap);
  function cell(cls, text, role){ var n = h('div', cls, text); n.setAttribute('role', role || 'cell'); return n; }
  var hd = h('div','gr-head'); hd.setAttribute('role','row');
  [['Gear','gr-name'],["What it gives","gr-stats"],['Buy','gr-buy'],['Price','gr-price'],['Cost','gr-cost']].forEach(function(x){ hd.appendChild(cell(x[1], x[0], 'columnheader')); });
  wrap.appendChild(hd);
  var rows = [], upfront = 0;
  /* stats: [value, name] pairs */
  function row(slot, sub, stats, buy, price, cost, code, tier, url, estimated){
    var A = window.WarEraAssets, rr = rarityOf(tier || (A ? A.rarityOf(code) : ''));
    var tr = h('div','gr'); tr.setAttribute('role','row'); if (rr) tr.dataset.c = rr.color;
    var name = cell('gr-name'), art = h('i','art'), words = h('div'); art.appendChild(ico(slot.icon));
    var src = A && A.itemSrc(code);
    if (src){ var im = document.createElement('img'); im.alt = ''; im.referrerPolicy = 'no-referrer'; im.onload = function(){ art.textContent = ''; art.appendChild(im); }; im.src = src; }
    words.appendChild(h('b',null,slot.label)); words.appendChild(h('small',null,sub || (rr ? rr.label : '')));
    name.appendChild(art); name.appendChild(words); tr.appendChild(name);
    var st = cell('gr-stats'); stats.forEach(function(x){ var p = h('span'); p.appendChild(h('b',null,x[0])); p.appendChild(document.createTextNode(' ')); p.appendChild(h('small',null,x[1])); st.appendChild(p); }); tr.appendChild(st);
    tr.appendChild(cell('gr-buy', '×' + int(buy)));
    var tp = cell('gr-price'), u = url && safeUrl(url), pr = h(u ? 'a' : 'span', null, (estimated ? '≈ ' : '') + eur(price) + (u ? ' ↗' : ''));
    if (u){ pr.href = u; pr.target = '_blank'; pr.rel = 'noopener noreferrer'; pr.title = 'Market'; }
    tp.appendChild(pr); tr.appendChild(tp);
    var tc = cell('gr-cost'); tc.appendChild(h('b',null,eur(cost))); var bar = h('i','bar'); tc.appendChild(bar); tr.appendChild(tc);
    rows.push({ cost:cost, bar:bar }); wrap.appendChild(tr);
  }
  SLOTS.forEach(function(s){
    if (!c.use[s.id]) return;
    if (s.id === 'ammo'){
      if (!r.ammo) return;
      var n = Math.ceil(r.hits); upfront += n * m.ammo[r.ammo];
      row(s, AMMO_NAME[r.ammo], [['+' + Math.round(GAME.ammo[r.ammo] * 100) + '%', 'attack']], n, m.ammo[r.ammo], r.cAmmo, r.ammo); return;
    }
    var it = r.sel[s.id]; if (!it) return;
    var uses = s.id === 'weapon' ? r.wearW : r.wearO;
    upfront += Math.ceil(uses) * it.price;
    var stats = STAT_TEXT[s.id](it).split(', ').map(function(x){ return x.split(': ').reverse(); });
    row(s, '', stats, Math.ceil(uses), it.price, (it.price - (m.scraps || 0) * scrapOf(it)) * uses, it.id, it.tier, it.url, it.estimated);
  });
  upfront += Math.ceil(r.foodN) * m.food[r.food];
  row({ label:'Food', icon:'food' }, FOOD_NAME[r.food], [['+' + Math.round(GAME.food[r.food] * 100) + '%', 'HP']], Math.ceil(r.foodN - 1e-9), m.food[r.food], r.cFood, r.food);
  if (c.pill && Number(m.pill) > 0){ upfront += Number(m.pill); row({ label:'Pill', icon:'pill' }, 'For ' + GAME.pillHours + 'h', [['+60%', 'damage']], 1, Number(m.pill), r.cPill, 'pill'); }
  /* each bar is that row's cost against the dearest row */
  var top = Math.max.apply(null, rows.map(function(x){ return x.cost; }));
  rows.forEach(function(x){ x.bar.style.setProperty('--w', (top > 0 ? Math.max(0, x.cost) / top * 100 : 0).toFixed(1) + '%'); });
  var total = h('div','gr-total'); total.setAttribute('role','row');
  [['Pay now', upfront, 'Everything you buy.'], ['Cost', r.cost, 'The part that wears out.']].forEach(function(x){
    var d = cell(''); d.appendChild(h('span',null,x[0])); d.appendChild(h('b',null,eur(x[1]))); d.appendChild(h('small',null,x[2])); total.appendChild(d);
  });
  wrap.appendChild(total);

  /* what it does, right above the gear */
  var sum = h('ul','res-sum');
  var day = renderStatement(r, c);
  [['First burst', int(r.startDmg), 'Usually ' + int(r.startDmg * (1 - r.startSwing)) + ' to ' + int(r.startDmg * (1 + r.startSwing)) + ', depending on crits and dodges.', 'ember', 'r-mythic'],
   ['Damage', int(r.dmg), 'First burst plus ' + c.hours + 'h of regeneration.', 'red', 'strike'], ['Hits', int(r.hits), 'How many times you hit.', 'blue', 'n-target'],
   ['Cost', eur(r.cost), r.cPill > 0 ? 'Gear wear, ammo, food and pill.' : 'Gear wear, ammo and food.', 'gold', 'n-wallet'],
   ['Net today', (day.net >= 0 ? '+' : '−') + eur(Math.abs(day.net)), 'Fight result plus companies and work.', day.net >= 0 ? 'leaf' : 'red', 'coins']]
    .forEach(function(a){ var li = h('li'), art = h('i','art'); li.dataset.c = a[3]; art.appendChild(ico(a[4])); li.appendChild(art); li.appendChild(h('span',null,a[0])); li.appendChild(h('b',null,a[1])); li.appendChild(h('small',null,a[2])); sum.appendChild(li); });
  box.appendChild(sum);
  box.appendChild(wrap);

  /* 2. money for the day */
  box.appendChild(day);

  /* 3. a skill reset, only when it helps */
  if (c.skillPlan && c.skillPlan.base === r && c.skillPlan.changed) box.appendChild(renderSkillPlan(c.skillPlan, r, c));

  /* 4. details for those who want them */
  if (P) box.appendChild(renderOptions(r, c));
  var how = h('details','adv'); how.appendChild(h('summary',null,'How this is calculated'));
  var st = h('ul','stack');
  [['Rank', '×' + (1 + c.rank).toFixed(2)], ['Country', '×' + (1 + c.country).toFixed(2)], ['Ammo', '×' + (1 + r.ammoB).toFixed(2)], ['Pill', '×' + c.pillMult.toFixed(2)], ['Total', '×' + (r.mult).toFixed(2)]]
    .forEach(function(a){ var li = h('li'); li.appendChild(h('span',null,a[0])); li.appendChild(h('b',null,a[1])); st.appendChild(li); });
  how.appendChild(st);
  function stepText(label, pts, eff){
    var from = pointsFor(eff), next = pointsFor(Math.round(eff * GAME.softcapRound + 1) / GAME.softcapRound);
    return label + ' ' + int(pts) + ' pts = ' + Math.round(eff * 100) + '%' + (pts > from ? ' (' + int(pts - from) + ' wasted)' : '') + (Number.isFinite(next) ? ', ' + Math.round(eff * 100 + 1) + '% at ' + int(next) : '');
  }
  var notes = h('ul','notes');
  [ 'Damage: ' + int(r.startDmg) + ' from full health and food at the start, ' + int(r.dmg - r.startDmg) + ' from regeneration (10%/h).',
    r.A != null ? stepText('Armor', r.A, r.effA) + ' · ' + stepText('Dodge', r.D, r.effD) + '. Armor and dodge = points ÷ (points + 40), in whole %.' : null,
    'Each hit wears 1% of the weapon, and 1% of the armor when not dodged. Worn-out gear gives back a third of its craft cost in scraps.',
    'War spoils: every 200K damage in a round and 500K in the battle adds an item for the top damage dealers; your rank is estimated from recent battles, with your own damage added to them, all in one round.',
    'Gear prices are the median of recent sales with the same stats. ≈ marks stats with fewer than 3 recent sales: the price is estimated from the item\'s other sales.'
  ].filter(Boolean).forEach(function(x){ notes.appendChild(h('li',null,x)); });
  how.appendChild(notes);
  box.appendChild(how);
}

/* ============================================================
   7. EVENTS
   ============================================================ */
buildGearList();
scaleUi();
var suggestions = attachAutocomplete($('username'), { source:suggestPlayers, pick:function(player){ openPlayer(player.label); } });
$('gate-form').addEventListener('submit', function(e){ e.preventDefault(); var n = $('username').value.trim(); if (n) openPlayer(n); });
$('change').addEventListener('click', function(){
  PLAYER = null; $('ws').hidden = true; $('gate').hidden = false; $('result').hidden = true;
  document.title = 'Gear Planner — Sheikhdom'; $('username').focus();
});
$('setup').addEventListener('submit', function(e){
  e.preventDefault();
  if (!PLAYER) return;
  var c = readSetup(); if (c) { try { build(c); } catch(error) { setErr('build-err', error.message); } }
});

var q = new URLSearchParams(location.search);
if (q.get('player')){ $('username').value = q.get('player'); openPlayer(q.get('player')); }
else { $('username').value = savedPlayer().username; }
  document.addEventListener('click',function(event){var link=event.target.closest('a[href]');if(!link)return;var target=new URL(link.href,location.href);if(target.origin===location.origin && !target.pathname.startsWith('/api/')){event.preventDefault();parent.postMessage({type:'sheikhdom-gear-navigate',path:target.pathname+target.search+target.hash},location.origin);}});
  function reportGearHeight(){ var nodes=Array.from(document.body.children).concat(suggestions); var bottom=0; nodes.forEach(function(node){if(node.hidden)return;var rect=node.getBoundingClientRect();bottom=Math.max(bottom,rect.bottom+window.scrollY);});var height=Math.max(260,Math.ceil(bottom+4));parent.postMessage({type:'sheikhdom-gear-height',height:height},location.origin); }
  try { var ro=new ResizeObserver(reportGearHeight);ro.observe(document.body);ro.observe(suggestions);Array.from(document.body.children).forEach(function(node){ro.observe(node);});window.addEventListener('load',reportGearHeight);window.addEventListener('resize',reportGearHeight);setTimeout(reportGearHeight,50);setTimeout(reportGearHeight,300); } catch(e) { setTimeout(reportGearHeight,100); }
})();

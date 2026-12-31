/* The gear and fight engine: game rules, market prices, the search for the best build and the skill plans.
   Shared by the Gear planner (planner.js and embed.js) and the Stats Optimizer (/build). Only loadMarket() goes to the network. */
var GearEngine = (function(){
'use strict';

/* ============================================================
   1. GAME RULES — checked 2026-12-14 against the live WarEra game config (ammo, pill, food, health cost,
      armor/dodge soft cap 40, +4 overflow) and player stat breakdowns (attack total = base × ammo × pill × rank).
   ============================================================ */
var GAME = {
  hitHp: 10,            // health lost by one hit with no armor and no dodge
  k: 40,                // effective armor / dodge = total / (total + k)
  wear: 1,              // % durability lost per hit (weapons always; other gear only when the hit is not dodged)
  missMult: 0.5,        // a miss (precision under 100%) deals half damage and cannot crit
  overflow: 4,          // each point of precision above 100 = +4 attack; each crit chance above 100 = +4 crit damage
  ammo: { light: 0.10, ammo: 0.20, heavy: 0.40 },
  food: { bread: 0.10, steak: 0.15, cookedFish: 0.20 },   // share of max health restored per food
  pillBonus: 0.60,
  pillHours: 8,         // the pill buff: +60% damage for 8h…
  malusMult: 0.4,       // …then the pill malus: −60% damage…
  malusHours: 15.5,     // …for 15.5h. With a pill the build covers the 8h pill window only (24h without a pill).
  dayHours: 24,
  regenPerHour: 0.10,   // health and hunger regenerate 10% of max per hour
  softcapRound: 100,
  /* a piece of gear that wears out in a fight is dismantled at once into scraps: craft cost ÷ 3
     (game client: baseScrap 2/6/18/54/162/486 for common…mythic, + bonusScrap × durability left, which is 0 here) */
  scrapBack: { gray:2, green:6, blue:18, purple:54, yellow:162, red:486 },    // armor and dodge % are rounded to 2 decimals (82%), so extra points inside one step do nothing
  hitStep: 0.01,        // weapon + helmet + gloves sets are compared in steps of 1% damage per hit
  frontierRows: 7,
  maxLoss: 0,           // default minimum profit: no build may lose money (every objective except Max damage); the user can change it
  minScoreCost: 1,      // cost floor (coins) in the build score, so N / C never divides by zero
  scoreLambda: 1,       // default financial weight λ in the build score
  scoreMaxR: 1,         // cap on the reward side of N / C: a profit can at most double the λ bonus base, so a
                        // near-free build with a huge profit ratio can't outrank builds with far more damage      // damage-vs-cost options listed under the result
};
var SLOTS = [
  { id:'weapon', label:'Weapon', desc:'Attack and crit chance', icon:'weapon' },
  { id:'ammo',   label:'Ammo',   desc:'Every weapon but the knife uses it', icon:'ammo' },
  { id:'helmet', label:'Helmet', desc:'Crit damage',            icon:'helmet' },
  { id:'chest',  label:'Chest',  desc:'Armor',                  icon:'chest' },
  { id:'pants',  label:'Pants',  desc:'Armor',                  icon:'pants' },
  { id:'gloves', label:'Gloves', desc:'Precision',              icon:'gloves' },
  { id:'boots',  label:'Boots',  desc:'Dodge',                  icon:'boots' }
];
/* item rarity: label shown to the player, color key used by the market data and the CSS */
var RARITY = [
  { id:'common',    color:'gray',   label:'Common',    desc:'Gray' },
  { id:'uncommon',  color:'green',  label:'Uncommon',  desc:'Green' },
  { id:'rare',      color:'blue',   label:'Rare',      desc:'Blue' },
  { id:'epic',      color:'purple', label:'Epic',      desc:'Purple' },
  { id:'legendary', color:'yellow', label:'Legendary', desc:'Gold' },
  { id:'mythic',    color:'red',    label:'Mythic',    desc:'Red' }
];
/* armor / dodge reduction: total / (total + 40), rounded to 2 decimals as the game does */
function softcap(x){ x = Math.max(0, x); return Math.round(x / (x + GAME.k) * GAME.softcapRound) / GAME.softcapRound; }
/* fewest points that give reduction f (two decimals), e.g. 0.82 → 175 */
function pointsFor(f){ var lo = f - 0.5 / GAME.softcapRound; if (lo <= 0) return 0; if (lo >= 1) return Infinity; var p = Math.ceil(GAME.k * lo / (1 - lo) - 1e-9); while (p > 0 && softcap(p - 1) >= f) p--; while (softcap(p) < f) p++; return p; }
function rarityOf(t){
  t = String(t || '').toLowerCase();
  for (var i = 0; i < RARITY.length; i++){ if (RARITY[i].id === t || RARITY[i].color === t) return RARITY[i]; }
  return null;
}
var FOOD_NAME = { bread:'Bread', steak:'Steak', cookedFish:'Cooked fish' };
var AMMO_NAME = { light:'Light ammo', ammo:'Ammo', heavy:'Heavy ammo' };
var STAT_TEXT = {
  weapon: function(i){ return 'attack: ' + i.attack + ', crit chance: ' + i.crit + '%'; },
  helmet: function(i){ return 'crit damage: ' + i.stat + '%'; },
  chest:  function(i){ return 'armor: ' + i.stat; },
  pants:  function(i){ return 'armor: ' + i.stat; },
  gloves: function(i){ return 'precision: ' + i.stat + '%'; },
  boots:  function(i){ return 'dodge: ' + i.stat; }
};

function normPlayer(p){
  var raw = p.skills || {};
  function num(v){ v = Number(v); return Number.isFinite(v) ? v : 0; }
  /* WarEra's skill "total" already includes the gear the player wears now, precision/crit overflow,
     the military-rank bonus and any active ammo or pill. The planner adds gear, rank, ammo and pill itself,
     so it starts from the skill value plus the bonuses that do not come from gear (strategic, prestige). */
  function base(key){
    var s = raw[key] || {};
    if (s.value == null && s.total == null) return 0;
    if (s.value == null) return num(s.total) - num(s.weapon) - num(s.equipment) - num(s.overflow) - num(s.limited);
    return num(s.value) + num(s.strategic) + num(s.prestige);
  }
  function bar(key){ var s = raw[key] || {}; return num(s.total ?? s.value); }
  /* the gear worn now, as items the engine can use (price 0: only its damage is compared) */
  var worn = {}, hasWorn = false;
  (Array.isArray(p.equipment) ? p.equipment : []).forEach(function(it){
    var k = it.skills || {}, stat = { helmet:k.criticalDamages, chest:k.armor, pants:k.armor, gloves:k.precision, boots:k.dodge }[it.slot];
    if (it.slot === 'weapon') worn.weapon = { id:it.code, attack:num(k.attack), crit:num(k.criticalChance), price:0 };
    else if (Number.isFinite(stat)) worn[it.slot] = { id:it.code, stat:stat, price:0 };
    else return;
    hasWorn = true;
  });
  var levels = {};
  Object.keys(raw).forEach(function(k){ var l = Number(raw[k] && raw[k].level); if (Number.isInteger(l) && l >= 0) levels[k] = l; });
  return {
    worn: hasWorn ? worn : null,
    skillLevels: levels, skillConfig: p.skillConfig || null,
    companies: Array.isArray(p.companies) ? p.companies : null, production: p.production || null, workers: p.workers || null,
    eco: { energy:bar('energy'), production:bar('production'), companies:bar('companies') },
    freePoints: Math.max(0, Number(p.leveling && p.leveling.availableSkillPoints) || 0),
    id: typeof p.id === 'string' ? p.id : null,
    username: String(p.username || 'Player'), avatarUrl: p.avatarUrl || null,
    level: Number(p.level) || 0, militaryRank: p.militaryRank != null ? p.militaryRank : null,
    rankBonus: p.rankBonusPercent != null ? Number(p.rankBonusPercent) : null,
    s: { attack:base('attack') || 100, precision:base('precision') || 50, criticalChance:base('criticalChance') || 10,
         criticalDamage:base('criticalDamages') || base('criticalDamage') || 100, armor:base('armor'), dodge:base('dodge'),
         health:bar('health') || 100, hunger:bar('hunger') || 4, lootChance:bar('lootChance') }
  };
}

/* Live market adapter: only prices and equipment records returned by project APIs are used. */
/* what an item of each rarity sells for: the median price of that rarity over every slot */
function tierValues(prices){
  var out = {};
  Object.keys(prices).forEach(function(t){ var a = prices[t].sort(function(x,y){ return x - y; }); out[t] = a[Math.floor((a.length - 1) / 2)]; });
  return out;
}
function loadMarket(){
  return Promise.all([
    fetch('/api/gear-market', { headers:{ accept:'application/json' } }).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||'Live equipment prices are unavailable.');return d;});}),
    fetch('/api/market-history', { headers:{ accept:'application/json' } }).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||'Live consumable prices are unavailable.');return d;});}),
    /* war spoils ladders are optional: without them the profit leaves spoils out and says so */
    fetch('/api/war-overview?view=spoils', { headers:{ accept:'application/json' } }).then(function(r){return r.ok ? r.json() : null;}).catch(function(){ return null; })
  ]).then(function(results){
    var equipment=results[0], general=results[1], prices={};
    (general.items||[]).forEach(function(x){prices[x.code]=Number(x.price);});
    Object.assign(prices,equipment.products);   // median of recent sales, where there is one
    var tierMap={Common:'gray',Uncommon:'green',Rare:'blue',Epic:'purple',Legendary:'yellow',Mythic:'red'};
    var gear={weapon:[],helmet:[],chest:[],pants:[],gloves:[],boots:[]}, tierPrices={};
    (equipment.items||[]).forEach(function(item){
      var price=Number(item.price ?? item.median7d);   // stored copies made before the live-sales change only have median7d
      if (!(price>0) || !item.stats) return;
      var weaponTier={knife:'gray',gun:'green',rifle:'blue',sniper:'purple',tank:'yellow',jet:'red'};
      var stats=item.stats, slot=item.slot, tier=tierMap[item.rarity]||'gray';
      if(!gear[slot])return;
      (tierPrices[tier]=tierPrices[tier]||[]).push(price);
      /* one candidate per stat roll: [stat, price, sales], weapons [attack, crit, price, sales]; no sales = an estimated price.
         Without rolls (old or fallback prices) the item is one candidate with average stats. */
      var key={helmet:'criticalDamages',chest:'armor',pants:'armor',gloves:'precision',boots:'dodge'}[slot];
      var rolls=item.rolls&&item.rolls.length?item.rolls:[(slot==='weapon'?[stats.attack,stats.criticalChance]:[stats[key]]).concat(price,1)];
      rolls.forEach(function(x){
        var o={id:item.code,name:item.name,tier:tier,price:Number(x[x.length-2]),estimated:!x[x.length-1],url:item.url||null};
        if(slot==='weapon'){o.attack=Number(x[0]);o.crit=Number(x[1]);}else o.stat=Number(x[0]);
        if(o.price>0&&(slot==='weapon'?Number.isFinite(o.attack)&&Number.isFinite(o.crit):Number.isFinite(o.stat)))gear[slot].push(o);
      });
    });
    var food={bread:prices.bread,steak:prices.steak,cookedFish:prices.cookedFish};
    var ammo={light:prices.lightAmmo,ammo:prices.ammo,heavy:prices.heavyAmmo};
    if(!gear.weapon.length)throw new Error('WarEra did not return official weapon attack and critical stats; the build cannot be calculated without them.');
    if(!Object.values(food).some(function(v){return Number.isFinite(v)&&v>0;}))throw new Error('Live food prices are unavailable; the optimizer cannot calculate a real build cost.');
    return {source:'live',updatedAt:equipment.updatedAt||general.fetchedAt||null,goldRate:1,goldRateBasis:'WarEra in-game currency (same unit as market prices and bounty)',grain:Number(prices.grain)||null,food:food,ammo:ammo,pill:Number(prices.cocain ?? prices.pill)||null,gear:gear,
      spoils:results[2] && results[2].samples ? results[2] : null, tierValue:tierValues(tierPrices), scraps:Number(prices.scraps)||null, prices:prices, case1:Number(prices.case1)||null, case2:Number(prices.case2)||null};
  });
}

/* ============================================================
   3. ENGINE
   ============================================================ */
var R = { dmg:0, cost:0, hits:0 };   // reused by the search so it allocates nothing

/* With a pill the build fights the 8h pill window only, at ×1.6 (the malus hours after it are not counted);
   without a pill it fights a full 24h day at ×1. Hits = starting bars + 10%/h regeneration in the window. */
function dayPlan(c){
  var day = GAME.dayHours, r = GAME.regenPerHour;
  var segs = c.pill ? [[1 + GAME.pillBonus, GAME.pillHours]] : [[1, day]];
  var hitsF = 0, dmgF = 0;
  segs.forEach(function(sg, i){ var f = (i === 0 ? 1 : 0) + r * sg[1]; hitsF += f; dmgF += f * sg[0]; });
  c.hours = c.pill ? GAME.pillHours : day; c.pillFirst = segs[0][0]; c.pillMult = dmgF / hitsF;
  return c;
}

/* ---- War spoils and profit ------------------------------------------------
   WarEra pays war spoils (checked against finished battles, 2026-12-16): each 200K damage dealt in a round by
   both sides adds one item to that round's spoils, each 500K in the whole battle one to the battle's spoils.
   The top damage dealers (both sides merged) get one item each; the items are rolled like an elite case
   (uncommon 50%, rare 32%, epic 15%, legendary 2.5%, mythic 0.5%) and the best ones go to the top ranks.
   The rank a build reaches is read off the damage ladders of recently finished battles (/api/war-overview?view=spoils).
   Your own damage joins the total too, so it adds items of its own.
   All the damage is assumed to land in one round: 75% of players fight in a single round of a battle (60 battles, 2026-12-27). */
var SPOILS_ODDS = [['red',0.005],['yellow',0.025],['purple',0.15],['blue',0.32],['green',0.5]];   // best first
function atLeast(n, p, r){   /* P(Binomial(n,p) >= r) */
  if (r <= 0) return 1; if (r > n || p <= 0) return 0; if (p >= 1) return 1;
  var pmf = Math.exp(n * Math.log(1 - p)), cdf = 0;
  for (var k = 0; k < r; k++){ cdf += pmf; pmf *= (n - k) / (k + 1) * p / (1 - p); }
  return Math.max(0, Math.min(1, 1 - cdf));
}
function ladderRank(ladder, d){
  if (!ladder.length || !(d > 0)) return Infinity;
  if (d >= ladder[0].damage) return 1;
  var lg = function(x){ return Math.log(Math.max(1, x)); };
  function between(a, b){
    var span = lg(a.damage) - lg(b.damage);
    if (span <= 0) return b.rank;
    var t = (lg(a.damage) - lg(d)) / span;
    return Math.max(1, Math.exp(lg(a.rank) + t * (lg(b.rank) - lg(a.rank))));
  }
  for (var i = 1; i < ladder.length; i++) if (d >= ladder[i].damage) return between(ladder[i-1], ladder[i]);
  var last = ladder[ladder.length - 1];
  return ladder.length < 2 ? last.rank + 1 : Math.max(last.rank, between(ladder[ladder.length - 2], last));
}
/* expected value of the item won at `rank` when `n` items are shared out, and the chance to win one */
function spoilsAt(n, rank, values){
  var r = Math.max(1, Math.round(rank));
  if (!(n >= 1) || r > n) return { value:0, chance:0 };
  var cum = 0, prev = 0, value = 0;
  SPOILS_ODDS.forEach(function(o){ cum += o[1]; var p = atLeast(n, Math.min(1, cum), r); value += (p - prev) * (values[o[0]] || 0); prev = p; });
  return { value:value, chance:1 };
}
function spoilsFor(dmg, c){
  var S = c.market.spoils;
  if (!S || !S.samples || !S.samples.length || !(dmg > 0)) return null;
  var value = 0, items = 0, n = 0;
  S.samples.forEach(function(s){
    var b = spoilsAt(Math.floor((s.battle.total + dmg) / S.battleDamagePerItem), ladderRank(s.battle.ladder, dmg), c.market.tierValue);
    var rv = 0, ri = 0;
    s.rounds.forEach(function(rd){ var x = spoilsAt(Math.floor((rd.total + dmg) / S.roundDamagePerItem), ladderRank(rd.ladder, dmg), c.market.tierValue); rv += x.value; ri += x.chance; });
    if (s.rounds.length){ rv /= s.rounds.length; ri /= s.rounds.length; }
    value += b.value + rv; items += b.chance + ri; n++;
  });
  return { value:value / n, items:items / n, battles:n };
}
/* Build score: maximum damage first, money second.
     N = P − C            net result (P = war spoils + cases + bounty, C = wear cost of gear, ammo, food, pill)
     R = N / max(C, 1)    financial efficiency; C is floored at 1 coin so a free build never divides by zero,
                          and R is capped at +1 (a profit equal to the cost) so damage stays the main goal
     Score = D × max(0, 1 + λ·R)
   λ = 0 ranks by damage alone; a larger λ rewards builds that pay for themselves and penalises losses in
   proportion to their size. A loss bigger than the user's limit (the minimum-profit field) is rejected before
   scoring. Every build is scored over the same window and market prices. */
function scaleOk(pf, c){ return !c.scaleRef || pf >= c.scaleRef.floor - 1e-9; }
function buildScore(D, N, C, lambda){
  var R = Math.min(GAME.scoreMaxR, N / Math.max(C, GAME.minScoreCost));
  return D * Math.max(0, 1 + lambda * R);
}
/* spoils value at log-spaced damage points, so the search can price millions of builds quickly */
function spoilsCurve(c){
  if (!c.market.spoils) return null;
  var pts = [], lo = Math.log(1e3), hi = Math.log(1e9), n = 120;
  for (var i = 0; i < n; i++){ var d = Math.exp(lo + (hi - lo) * i / (n - 1)), sp = spoilsFor(d, c); pts.push([Math.log(d), sp ? sp.value : 0]); }
  return { lo:lo, step:(hi - lo) / (n - 1), pts:pts };
}
/* only hits that land roll for a case: `landed` is the hits minus the misses */
function profitFast(dmg, landed, cost, c){
  var m = c.market, sp = 0, k = c.spoilsCurve;
  if (k && dmg > 0){ var x = (Math.log(dmg) - k.lo) / k.step, i = Math.max(0, Math.min(k.pts.length - 2, Math.floor(x))), t = Math.max(0, Math.min(1, x - i)); sp = k.pts[i][1] + (k.pts[i+1][1] - k.pts[i][1]) * t; }
  var cases = (Number(m.case1) > 0 ? landed * c.p.lootChance / 100 * m.case1 : 0) + (Number(m.case2) > 0 ? landed * c.p.lootChance / 10000 * m.case2 : 0);
  return sp + cases + (c.bounty > 0 ? dmg / 1000 * c.bounty : 0) - cost;
}
/* everything the build brings in during the window, minus what it wears out */
function profitOf(r, c){
  var m = c.market, sp = spoilsFor(r.dmg, c);
  var caseIn = (Number(m.case1) > 0 ? r.landed * c.p.lootChance / 100 * m.case1 : 0) + (Number(m.case2) > 0 ? r.landed * c.p.lootChance / 10000 * m.case2 : 0);
  var bountyIn = c.bounty > 0 ? r.dmg / 1000 * c.bounty : 0;
  var spoils = sp ? sp.value : 0;
  return { spoils:spoils, spoilItems:sp ? sp.items : null, spoilsKnown:!!sp, cases:caseIn, casesKnown:Number(m.case1) > 0, bounty:bountyIn,
           income:spoils + caseIn + bountyIn, profit:spoils + caseIn + bountyIn - r.cost };
}

function landChance(p, gl){ return Math.min(p.precision + (gl ? gl.stat : 0), 100) / 100; }
/* average damage of one hit before the ammo, pill, rank and country multipliers */
function baseHit(p, w, h, gl){
  var prec = p.precision + (gl ? gl.stat : 0);
  var hitP = landChance(p, gl);
  var attack = p.attack + (w ? w.attack : 0) + Math.max(0, prec - 100) * GAME.overflow;
  var cc = p.criticalChance + (w ? w.crit : 0);
  var critP = Math.min(cc,100) / 100;
  var cd = p.criticalDamage + (h ? h.stat : 0) + Math.max(0, cc - 100) * GAME.overflow;
  return attack * (hitP * ((1 - critP) + critP * (1 + cd / 100)) + (1 - hitP) * GAME.missMult);
}
/* How far the damage of the starting bars swings with luck, as a share of it: 9 fights out of 10 end within ± this.
   The bars pay for a fixed number of hits that are not dodged, so dodges add free hits by chance, and each hit can miss or crit. */
function burstSwing(p, w, h, gl, startHits, effD){
  var hitP = landChance(p, gl), cc = p.criticalChance + (w ? w.crit : 0), critP = Math.min(cc, 100) / 100;
  var crit = 1 + (p.criticalDamage + (h ? h.stat : 0) + Math.max(0, cc - 100) * GAME.overflow) / 100;
  var mean = hitP * (1 - critP + critP * crit) + (1 - hitP) * GAME.missMult;
  var square = hitP * (1 - critP + critP * crit * crit) + (1 - hitP) * GAME.missMult * GAME.missMult;
  return 1.645 * Math.sqrt((effD / (1 - effD) + square / (mean * mean) - 1) / startHits);
}
function evalSel(w,h,gl,ch,pa,bo,am,fd,c,full){
  var p = c.p;
  var ammoB = am ? GAME.ammo[am] : 0;
  var mult = (1 + ammoB) * c.pillMult * (1 + c.rank) * (1 + c.country);
  var perHit = mult * baseHit(p, w, h, gl);

  var A = p.armor + (ch ? ch.stat : 0) + (pa ? pa.stat : 0), D = p.dodge + (bo ? bo.stat : 0);
  var effA = softcap(A), effD = softcap(D);
  /* health per hit after armor is floored to 0.1, then a dodged hit costs nothing */
  var hpLoss = Math.max(0.1, Math.floor(GAME.hitHp * (1 - effA) * 10 + 1e-9) / 10) * (1 - effD);
  var heal = GAME.food[fd] * p.health;
  var startPool = p.health + p.hunger * heal;
  /* c.daily: a day like every other, on what 24 hours give back, without a full bar at the start */
  var regen = (c.daily ? 0 : 1) + GAME.regenPerHour * c.hours;
  var startHits = startPool / hpLoss, hits = startHits * regen;
  var dmg = hits * perHit, landed = hits * landChance(p, gl);

  var wearW = hits * GAME.wear / 100, wearO = wearW * (1 - effD);
  var foodN = p.hunger * regen;
  var m = c.market;
  var cWeapon = w ? w.price * wearW : 0;
  var cEquip = (h ? h.price * wearO : 0) + (gl ? gl.price * wearO : 0) + (ch ? ch.price * wearO : 0) + (pa ? pa.price * wearO : 0) + (bo ? bo.price * wearO : 0);
  var cAmmo = am ? m.ammo[am] * hits : 0;
  var cFood = foodN * m.food[fd];
  var pillPriceAvailable = Number.isFinite(Number(m.pill)) && Number(m.pill) > 0;
  var cPill = c.pill && pillPriceAvailable ? Number(m.pill) : 0;
  /* worn-out gear comes back as scraps, which sell on the market */
  var sp = Number(m.scraps) > 0 ? Number(m.scraps) : 0;
  var cScrap = sp ? sp * (scrapOf(w) * wearW + (scrapOf(h) + scrapOf(gl) + scrapOf(ch) + scrapOf(pa) + scrapOf(bo)) * wearO) : 0;
  var cost = cWeapon + cEquip + cAmmo + cFood + cPill - cScrap;
  /* what you pay up front: whole items, rounded up */
  var nW = Math.ceil(wearW - 1e-9), nO = Math.ceil(wearO - 1e-9);
  var upAmmo = am ? m.ammo[am] * Math.ceil(hits) : 0, upFood = Math.ceil(foodN - 1e-9) * m.food[fd];
  var upfront = (w ? w.price * nW : 0) + ((h ? h.price : 0) + (gl ? gl.price : 0) + (ch ? ch.price : 0) + (pa ? pa.price : 0) + (bo ? bo.price : 0)) * nO
    + upAmmo + upFood + cPill;
  /* the part of the up-front price that counts against the money limit (pill, ammo and food can be left out) */
  var upLimit = upfront - (c.limitAmmo === false ? upAmmo : 0) - (c.limitFood === false ? upFood : 0) - (c.limitPill === false ? cPill : 0);

  if (!full){ R.dmg = dmg; R.cost = cost; R.hits = hits; R.landed = landed; R.upfront = upfront; R.upLimit = upLimit; R.wearO = wearO; return R; }
  return { upfront:upfront, upLimit:upLimit, perHit:perHit, hits:hits, landed:landed, startHits:startHits, dmg:dmg, startDmg:startHits*perHit/c.pillMult*c.pillFirst, startSwing:burstSwing(p, w, h, gl, startHits, effD), cost:cost,
           wearW:wearW, wearO:wearO, foodN:foodN, food:fd, ammo:am,
           cWeapon:cWeapon, cEquip:cEquip, cAmmo:cAmmo, cFood:cFood, cPill:cPill, cScrap:cScrap, effA:effA, effD:effD, A:A, D:D,
           mult:mult, ammoB:ammoB, sel:{ weapon:w, helmet:h, gloves:gl, chest:ch, pants:pa, boots:bo } };
}

/* scraps one worn-out item gives back (0 for an empty slot) */
function scrapOf(it){ return it ? GAME.scrapBack[it.tier] || 0 : 0; }
/* the price an item really costs per set worn out: its price minus the scraps it leaves */
var SCRAP_PRICE = 0;
function netPrice(it){ return it ? it.price - SCRAP_PRICE * scrapOf(it) : 0; }

/* keep only listings that are not beaten by a cheaper one with equal or better stats */
function prune(list, statsOf){
  var keep = [];
  list.map(function(it){ return { it:it, net:netPrice(it), stats:statsOf(it) }; })
    .sort(function(a,b){ return a.it.price - b.it.price; }).forEach(function(x){
      /* beaten = a piece at most as dear, both up front and after the scraps it gives back, with stats as good */
      var beaten = keep.some(function(k){ return k.net <= x.net + 1e-9 && k.stats.every(function(v, i){ return v >= x.stats[i]; }); });
      if (!beaten) keep.push(x);
    });
  return keep.map(function(x){ return x.it; });
}

function isKnife(w){ return /knife/i.test(String(w.id || '') + ' ' + String(w.name || '')); }

function optimize(c){
  var gear = c.market.gear, use = c.use, L = {};
  SCRAP_PRICE = Number(c.market.scraps) > 0 ? Number(c.market.scraps) : 0;
  ['weapon','helmet','gloves','chest','pants','boots'].forEach(function(s){
    var allowed = (gear[s] || []).filter(function(it){ var r = rarityOf(it.tier); return !r || c.rar[r.id]; });
    /* a slot always gets gear from the ticked rarities; it is left empty only when the market has none of them */
    L[s] = use[s] && allowed.length ? allowed : [null];
    if (s !== 'weapon' && L[s][0]) L[s] = prune(allowed, function(it){ return [it.stat]; });
  });
  /* A weapon is dropped when a cheaper one hits at least as hard with the weakest and the strongest helmet and gloves:
     damage per hit changes evenly between those ends, so it hits as hard with every set in between too. */
  if (L.weapon[0]){
    var ends = function(list){ var a = list.slice().sort(function(x,y){ return (x ? x.stat : 0) - (y ? y.stat : 0); }); return [a[0], a[a.length - 1]]; };
    var hs = ends(L.helmet), gs = ends(L.gloves);
    var hits = function(w){ return [baseHit(c.p, w, hs[0], gs[0]), baseHit(c.p, w, hs[0], gs[1]), baseHit(c.p, w, hs[1], gs[0]), baseHit(c.p, w, hs[1], gs[1])]; };
    L.weapon = prune(L.weapon.filter(isKnife), hits).concat(prune(L.weapon.filter(function(w){ return !isKnife(w); }), hits));
  }
  /* every weapon except the knife fires ammo, so it always gets some. Ammo is expensive: only light ammo is used,
     except for the Max damage objective, which may pick any kind. */
  /* Armor and dodge come in 1% steps, so only the cheapest gear that reaches each step is worth trying.
     Chest + pants are paired first (their armor adds up) and every pair that costs more than a cheaper pair with the
     same or a higher armor step is dropped; boots the same with dodge. Up-front pay scales with the summed price and
     wear with the summed price minus the scraps given back, so a set is dropped only when another one is cheaper on both
     counts: this never drops a build the search would pick. */
  function stepFrontier(list, effOf, priceOf, netOf){
    var out = [];
    list.slice().sort(function(a,b){ return priceOf(a) - priceOf(b) || effOf(b) - effOf(a); })
      .forEach(function(x){
        var e = effOf(x), p = priceOf(x), n = netOf(x);
        if (!out.some(function(y){ return y.e >= e - 1e-12 && y.p <= p + 1e-9 && y.n <= n + 1e-9; })) out.push({ x:x, e:e, p:p, n:n });
      });
    return out.map(function(o){ return o.x; });
  }
  function slotAll(s){
    if (!use[s]) return [null];
    var all = (gear[s] || []).filter(function(it){ var r = rarityOf(it.tier); return !r || c.rar[r.id]; });
    return all.length ? all : [null];
  }
  var pr = function(it){ return it ? it.price : 0; }, st = function(it){ return it ? it.stat : 0; };
  var pairs = [];
  slotAll('chest').forEach(function(ch){ slotAll('pants').forEach(function(pa){ pairs.push({ ch:ch, pa:pa }); }); });
  var AP = stepFrontier(pairs, function(x){ return softcap(c.p.armor + st(x.ch) + st(x.pa)); }, function(x){ return pr(x.ch) + pr(x.pa); }, function(x){ return netPrice(x.ch) + netPrice(x.pa); });
  L.boots = stepFrontier(slotAll('boots'), function(b){ return softcap(c.p.dodge + st(b)); }, pr, netPrice);
  /* Weapon + helmet + gloves only change the damage per hit and the price. For each 1% step of damage per hit the
     cheapest sets are kept, with none and with the most dodge (dodge spares the helmet and gloves, not the weapon),
     both up front and after scraps; so is the strongest set. Knives are apart: they fire no ammo. Sets that land more of
     their hits are apart too: they bring more cases. */
  var dodgeMax = Math.max.apply(null, L.boots.map(function(b){ return softcap(c.p.dodge + st(b)); })), sets = {}, top = null;
  L.weapon.forEach(function(w){ L.helmet.forEach(function(he){ L.gloves.forEach(function(gl){
    var hit = baseHit(c.p, w, he, gl), land = landChance(c.p, gl), other = pr(he) + pr(gl), otherNet = netPrice(he) + netPrice(gl), wn = netPrice(w), wear = 1 - dodgeMax;
    var costs = [pr(w) + other, pr(w) + wear * other, wn + otherNet, wn + wear * otherNet];
    var key = (w && isKnife(w) ? 'k' : 'w') + Math.floor(Math.log(Math.max(hit, 1e-9)) / (c.hitStep || GAME.hitStep)) + '/' + Math.floor(Math.log(Math.max(land, 1e-9)) / (c.hitStep || GAME.hitStep)), slot = sets[key] || (sets[key] = []);
    for (var i = 0; i < 4; i++) if (!slot[i] || costs[i] < slot[i].costs[i] || (costs[i] === slot[i].costs[i] && hit > slot[i].hit)) slot[i] = { w:w, h:he, gl:gl, hit:hit, land:land, costs:costs };
    if (!top || hit > top.hit || (hit === top.hit && costs[0] < top.costs[0])) top = { w:w, h:he, gl:gl, hit:hit, land:land, costs:costs };
  }); }); });
  var OFF = [];
  Object.keys(sets).reduce(function(all, k){ return all.concat(sets[k]); }, [top]).sort(function(a,b){ return b.hit - a.hit || a.costs[0] - b.costs[0]; })
    .forEach(function(x){
      if (!OFF.some(function(y){ return (isKnife(y.w || {}) || !isKnife(x.w || {})) && y.land >= x.land && y.costs.every(function(v, i){ return v <= x.costs[i] + 1e-9; }); })) OFF.push(x);
    });
  var ammoAll = ['light','ammo','heavy'].filter(function(key){ return Number.isFinite(Number(c.market.ammo[key])) && Number(c.market.ammo[key]) > 0; });
  var ammoKeys = c.objective === 'maxdmg' ? ammoAll : ammoAll.filter(function(key){ return key === 'light'; });
  if (!ammoKeys.length) ammoKeys = ammoAll.length ? ammoAll : [null];
  var foods = (c.food === 'auto' ? ['bread','steak','cookedFish'] : [c.food]).filter(function(key){ return Number.isFinite(Number(c.market.food[key])) && Number(c.market.food[key]) > 0; });
  if (!foods.length) throw new Error('No live price is available for the selected food.');
  var limit = c.limit > 0 ? c.limit : Infinity;
  var loot = c.objective === 'loot';
  c.spoilsCurve = c.spoilsCurve || spoilsCurve(c);   // slow to make, and the same for every search on one market
  var maxPerK = c.maxPerK > 0 ? c.maxPerK : Infinity, maxSets = c.maxSets > 0 ? c.maxSets : Infinity;
  var minProfit = Number.isFinite(c.minProfit) ? c.minProfit : -Infinity;

  function scan(visit){
    for (var oi = 0; oi < OFF.length; oi++){ var w = OFF[oi].w, h = OFF[oi].h, gl = OFF[oi].gl;
    for (var ci = 0; ci < AP.length; ci++){ var ch = AP[ci].ch;
    for (var pi = 0; pi < 1; pi++){ var pa = AP[ci].pa;
    for (var bi = 0; bi < L.boots.length; bi++){ var bo = L.boots[bi];
      var ams = w && !isKnife(w) ? ammoKeys : [null];
      for (var ai = 0; ai < ams.length; ai++){ var am = ams[ai];
      for (var fi = 0; fi < foods.length; fi++){ var fd = foods[fi];
        evalSel(w,h,gl,ch,pa,bo,am,fd,c,false);
        visit(loot ? R.landed : R.dmg, R.cost, [w,h,gl,ch,pa,bo,am,fd], R.upLimit, R);
      }}
    }}}}
  }

  /* One pass over every combination finds:
     - cheapest: the cheapest build overall (fallback when nothing fits the money limit)
     - best: the strongest build (most damage, or most hits for loot) whose cost fits the limit.
       An empty money limit means unlimited: no cost cap at all. Equal strength → the cheaper build wins.
     - value: the best-scored build inside the limit, Score = D × max(0, 1 + λ·N/C) (see buildScore).
       Equal scores → the cheaper build up front wins.
     The money limit is checked against what you pay up front (whole items), not the wear cost.
     - frontier: for each cost band (4% wide), the strongest build, so the damage-vs-cost trade-off can be listed.
     - profit: the build that earns the most (war spoils + cases + bounty − cost).
     Filters drop a build first: cost per 1K damage above the cap, more equipment sets worn out than allowed,
     or a profit below the minimum. */
  var cheapest = null, cheapestCost = Infinity;
  var best = null, bestScore = -1, bestCost = Infinity;
  var lambda = Number.isFinite(c.lambda) && c.lambda >= 0 ? c.lambda : GAME.scoreLambda;
  var value = null, valueScore = -1, valueUp = Infinity;
  var bands = {}, bandStep = Math.log(1.04);
  var most = null, mostProfit = -Infinity, fitLimit = false, mostDmg = 0, bestDmg = 0, bestPf = 0;
  var bestOk = null, okScore = -1, okCost = Infinity;   // strongest build inside the loss limit (Max loot)
  scan(function(score, cost, sel, upfront, X){
    if (upfront < cheapestCost){ cheapestCost = upfront; cheapest = sel.slice(); }
    if (upfront > limit) return;
    fitLimit = true;
    if (X.dmg > 0 && cost / (X.dmg / 1000) > maxPerK) return;
    if (X.wearO > maxSets) return;
    var pf = profitFast(X.dmg, X.landed, cost, c);
    /* the strongest build (Max damage) ignores the loss limit; every other pick respects it */
    var eps = 1e-9 * Math.max(1, score);
    if (score > bestScore + eps || (Math.abs(score - bestScore) <= eps && cost < bestCost)){ bestScore = score; bestCost = cost; best = sel.slice(); bestDmg = X.dmg; bestPf = pf; }
    if (pf < minProfit) return;
    if (score > okScore + eps || (Math.abs(score - okScore) <= eps && cost < okCost)){ okScore = score; okCost = cost; bestOk = sel.slice(); }
    if (pf > mostProfit){ mostProfit = pf; most = sel.slice(); mostDmg = X.dmg; }
    var v = buildScore(X.dmg, pf, cost, lambda), veps = 1e-9 * Math.max(1, v);
    if (v > valueScore + veps || (Math.abs(v - valueScore) <= veps && upfront < valueUp)){ valueScore = v; valueUp = upfront; value = sel.slice(); }
    var key = cost > 0 ? Math.floor(Math.log(cost) / bandStep) : -1e9, b = bands[key];
    if (!b || score > b.score || (score === b.score && cost < b.cost)) bands[key] = { score:score, cost:cost, sel:sel.slice() };
  });
  var overLimit = !best;
  if (overLimit && fitLimit && cheapest){
    /* something fit the money limit but the filters removed every build */
    var none = evalSel(cheapest[0],cheapest[1],cheapest[2],cheapest[3],cheapest[4],cheapest[5],cheapest[6],cheapest[7],c,true); none.overLimit = true; none.filtered = true; return none;
  }
  function full(sel){ return evalSel(sel[0],sel[1],sel[2],sel[3],sel[4],sel[5],sel[6],sel[7],c,true); }
  var needOk = loot || c.objective === 'dmgprofit';
  if (needOk && best && !bestOk){ var cutL = full(cheapest); cutL.overLimit = true; cutL.filtered = true; return cutL; }
  var res = full((loot ? bestOk : best) || cheapest);
  /* Damage-or-net scale, as a floor on the day's net (fight profit + companies & work):
     0 = net at least 0, +10 = the highest net reachable, −10 = no floor (the strongest build). Toward +10 the floor
     moves evenly; toward −10 the allowed loss halves with every step back from −10 (−9 = half the strongest build's loss). The pick is always the most damage above the floor, cheaper on ties, so no build
     ever pays more for the same damage. */
  var scaled = null;
  if (c.objective === 'dmgprofit' && best && most){
    if (!c.scaleRef){
      var zero = Math.min(mostProfit, Math.max(bestPf, -(c.ecoNet || 0))), s10 = c.scale / 10;
      c.scaleRef = { floor: s10 >= 0 ? zero + (mostProfit - zero) * s10 : zero + (bestPf - zero) * Math.pow(2, -(10 + c.scale)) };
      if (c.scale >= 10) c.scaleRef.floor = mostProfit;
      if (c.scale <= -10) c.scaleRef.floor = -Infinity;
    }
    var fl = c.scaleRef.floor - 1e-9, sBest = -1, sCost = Infinity;
    scan(function(score, cost, sel, upfront, X){
      if (upfront > limit) return;
      if (X.dmg > 0 && cost / (X.dmg / 1000) > maxPerK) return;
      if (X.wearO > maxSets) return;
      if (profitFast(X.dmg, X.landed, cost, c) < fl) return;
      var e = 1e-9 * Math.max(1, score);
      if (score > sBest + e || (Math.abs(score - sBest) <= e && cost < sCost)){ sBest = score; sCost = cost; scaled = sel.slice(); }
    });
  }
  var okRes = scaled ? full(scaled) : c.objective === 'dmgprofit' && bestOk ? full(bestOk) : null;
  res.overLimit = overLimit;
  if (overLimit) return res;
  if (!value){
    /* only the strongest build exists: nothing else stays inside the loss limit */
    if (c.objective === 'maxdmg') return res;
    var cut = full(cheapest); cut.overLimit = true; cut.filtered = true; return cut;
  }
  var valueRes = full(value), profitRes = full(most);

  /* damage-vs-cost frontier: drop every band beaten by a cheaper band with as much damage */
  var front = [], top = -1;
  Object.keys(bands).map(function(k){ return bands[k]; }).sort(function(a,b){ return a.cost - b.cost; })
    .forEach(function(b){ if (b.score > top){ top = b.score; front.push(b); } });
  var rows = [];
  var n = Math.min(GAME.frontierRows, front.length);
  for (var i = 0; i < n; i++){ var f = front[Math.round(i * (front.length - 1) / Math.max(1, n - 1))]; if (rows.indexOf(f) < 0) rows.push(f); }
  rows = rows.map(function(f){ return full(f.sel); });
  rows = rows.filter(function(r){ return Math.abs(r.cost - valueRes.cost) > 1e-9 && Math.abs(r.cost - res.cost) > 1e-9; });
  rows = rows.filter(function(r){ return Math.abs(r.cost - profitRes.cost) > 1e-9; });
  rows.push(valueRes); if (res !== valueRes) rows.push(res); if (Math.abs(profitRes.cost - valueRes.cost) > 1e-9 && Math.abs(profitRes.cost - res.cost) > 1e-9) rows.push(profitRes);
  rows.sort(function(a,b){ return a.cost - b.cost; });
  var scoreOf = function(r){ return c.objective === 'loot' ? r.landed : r.dmg; };
  var scoreR = function(r){ return buildScore(r.dmg, profitFast(r.dmg, r.landed, r.cost, c), r.cost, lambda); };
  var maxValue = Math.max.apply(null, rows.concat([valueRes, res, profitRes]).map(scoreR)) || 1;
  rows.concat([valueRes, res, profitRes]).forEach(function(r){ r.valueIndex = Math.round(scoreR(r) / maxValue * 100); });
  res.picks = { max:res, value:valueRes, profit:profitRes, frontier:rows };
  valueRes.picks = res.picks; profitRes.picks = res.picks;
  rows.forEach(function(r){ r.picks = res.picks; });
  /* the damage objective shows the best-value build; the strongest one stays one click away */
  if (okRes){ okRes.picks = res.picks; okRes.valueIndex = Math.round(scoreR(okRes) / maxValue * 100); }
  return okRes || (c.objective === 'loot' || c.objective === 'maxdmg' ? res : c.objective === 'profit' ? profitRes : valueRes);
}

var FIGHT_SKILLS = [
  { key:'attack', p:'attack', label:'Attack', g:'a' }, { key:'precision', p:'precision', label:'Precision', g:'a' },
  { key:'criticalChance', p:'criticalChance', label:'Crit chance', g:'a' }, { key:'criticalDamages', p:'criticalDamage', label:'Crit damage', g:'a' },
  { key:'armor', p:'armor', label:'Armor', g:'s' }, { key:'dodge', p:'dodge', label:'Dodge', g:'s' },
  { key:'health', p:'health', label:'Health', g:'s' }, { key:'hunger', p:'hunger', label:'Hunger', g:'s' },
  { key:'lootChance', p:'lootChance', label:'Loot chance', g:'l' }
];
function skillSetup(player){
  var cfg = player && player.skillConfig, lv = player && player.skillLevels;
  if (!cfg || !lv) return null;
  var pool = player.freePoints || 0, out = [];
  for (var i = 0; i < FIGHT_SKILLS.length; i++){
    var f = FIGHT_SKILLS[i], k = cfg[f.key], cur = lv[f.key];
    if (!k || !Array.isArray(k.value) || !Array.isArray(k.totalCost) || !Number.isInteger(cur) || !Number.isFinite(k.value[cur]) || !Number.isFinite(k.totalCost[cur])) return null;
    pool += k.totalCost[cur];
    var opts = [];
    for (var l = 0; l <= (k.maxLevel || k.value.length - 1); l++){
      if (!Number.isFinite(k.value[l]) || !Number.isFinite(k.totalCost[l])) break;
      if (Number.isFinite(k.unlockAtLevel && k.unlockAtLevel[l]) && player.level && player.level < k.unlockAtLevel[l]) break;
      opts.push({ level:l, cost:k.totalCost[l], value:k.value[l] });
    }
    /* what the skill has beyond its level (strategic resources, prestige) stays after a reset */
    out.push({ f:f, cur:cur, extra:player.s[f.p] - k.value[cur], opts:opts });
  }
  return { skills:out, pool:pool };
}
/* best score for each budget 0..pool for one group of skills, every level combination tried */
function skillTable(group, pool, score){
  var best = new Array(pool + 1).fill(null), pick = {};
  (function walk(i, cost){
    if (i === group.length){ var v = score(pick); if (!best[cost] || v > best[cost].v + 1e-12) best[cost] = { v:v, cost:cost, pick:Object.assign({}, pick) }; return; }
    var g = group[i];
    for (var j = 0; j < g.opts.length; j++){ var o = g.opts[j]; if (cost + o.cost > pool) break; pick[g.f.key] = o; walk(i + 1, cost + o.cost); }
    delete pick[g.f.key];
  })(0, 0);
  for (var c = 1; c <= pool; c++) if (!best[c] || (best[c-1] && best[c-1].v >= best[c].v - 1e-12)) best[c] = best[c-1];
  return best;
}
function skillsFor(setup, base, sel, c){
  var p0 = Object.assign({}, base), pool = setup.pool;
  function withPick(pick){ var pp = Object.assign({}, p0); setup.skills.forEach(function(s){ var o = pick[s.f.key]; if (o) pp[s.f.p] = o.value + s.extra; }); return pp; }
  var w = sel[0], h = sel[1], gl = sel[2], ch = sel[3], pa = sel[4], bo = sel[5], am = sel[6], fd = sel[7];
  function run(pp){ var cc = Object.assign({}, c, { p:pp }); evalSel(w,h,gl,ch,pa,bo,am,fd,cc,false); return R; }
  var A = setup.skills.filter(function(s){ return s.f.g === 'a'; }), S = setup.skills.filter(function(s){ return s.f.g === 's'; }), Lt = setup.skills.filter(function(s){ return s.f.g === 'l'; });
  var zero = function(list){ var o = {}; list.forEach(function(s){ o[s.f.key] = s.opts[0]; }); return o; };
  var tA = skillTable(A, pool, function(pick){ var r = run(withPick(Object.assign(zero(S), pick))); return r.hits > 0 ? r.dmg / r.hits : 0; });
  var tS = skillTable(S, pool, function(pick){ return run(withPick(Object.assign(zero(A), pick))).hits; });
  var tL = skillTable(Lt, pool, function(pick){ return pick.lootChance ? pick.lootChance.value + setup.skills[8].extra : 0; });
  var loot = c.objective === 'loot', best = null;
  /* damage objectives: most damage, spare points to loot; loot objective: most cases (hits × loot), spare points to attack */
  var X = loot ? tL : tA, Y = loot ? tA : tL;
  for (var a = 0; a <= pool; a++){ var x = X[a]; if (!x) continue;
    for (var b = 0; a + b <= pool; b++){ var y = tS[b]; if (!y) continue;
      var v = x.v * y.v, rest = Y[pool - a - b], v2 = rest ? rest.v : 0;
      if (!best || v > best.v * (1 + 1e-9) || (v >= best.v * (1 - 1e-9) && v2 > best.v2 + 1e-12)) best = { v:v, v2:v2, pick:Object.assign({}, rest ? rest.pick : {}, x.pick, y.pick) };
    }
  }
  if (!best) return null;
  return { pick:best.pick, p:withPick(best.pick) };
}
function selOf(r){ return [r.sel.weapon, r.sel.helmet, r.sel.gloves, r.sel.chest, r.sel.pants, r.sel.boots, r.ammo, r.food]; }
/* how good a build is for the chosen objective (the same order the search uses); -Infinity if it breaks a filter */
function objScore(r, c, fast){
  var pf = fast ? profitFast(r.dmg, r.landed, r.cost, c) : profitOf(r, c).profit, limitOk = !(c.limit > 0) || r.upfront <= c.limit;
  if (!limitOk) return -Infinity;
  if (c.objective === 'maxdmg') return r.dmg;
  var minProfit = Number.isFinite(c.minProfit) ? c.minProfit : -Infinity;
  if (pf < minProfit) return -Infinity;
  if (c.objective === 'loot') return r.landed * c.p.lootChance;
  if (c.objective === 'profit') return pf;
  if (c.objective === 'dmgprofit') return scaleOk(pf, c) ? r.dmg : -Infinity;
  var lambda = Number.isFinite(c.lambda) && c.lambda >= 0 ? c.lambda : GAME.scoreLambda;
  return buildScore(r.dmg, pf, r.cost, lambda);
}
/* hill climb on the skill levels for fixed gear, scored by the objective itself: raise one skill, or move a level
   from one skill to another, while it helps (catches value / profit builds the damage split above does not aim at) */
function climbSkills(setup, start, sel, c){
  var pick = Object.assign({}, start), sk = setup.skills;
  function pOf(pk){ var pp = Object.assign({}, c.p); sk.forEach(function(s){ pp[s.f.p] = pk[s.f.key].value + s.extra; }); return pp; }
  function score(pk){ var cc = Object.assign({}, c, { p:pOf(pk) }); return objScore(evalSel(sel[0],sel[1],sel[2],sel[3],sel[4],sel[5],sel[6],sel[7],cc,true), cc, true); }
  function spent(pk){ return sk.reduce(function(a, s){ return a + pk[s.f.key].cost; }, 0); }
  function step(pk, s, d){ var i = pk[s.f.key].level + d; return i >= 0 && i < s.opts.length ? s.opts[i] : null; }
  var cur = score(pick);
  for (var it = 0; it < 80; it++){
    var bestPk = null, bestV = cur;
    for (var a = 0; a < sk.length; a++){
      var up = step(pick, sk[a], 1);
      if (up){ var t = Object.assign({}, pick); t[sk[a].f.key] = up; if (spent(t) <= setup.pool){ var v = score(t); if (v > bestV * (1 + 1e-9) + 1e-12){ bestV = v; bestPk = t; } } }
      var down = step(pick, sk[a], -1); if (!down) continue;
      for (var b = 0; b < sk.length; b++){
        if (b === a) continue; var up2 = step(pick, sk[b], 1); if (!up2) continue;
        var t2 = Object.assign({}, pick); t2[sk[a].f.key] = down; t2[sk[b].f.key] = up2;
        if (spent(t2) > setup.pool) continue;
        var v2 = score(t2); if (v2 > bestV * (1 + 1e-9) + 1e-12){ bestV = v2; bestPk = t2; }
      }
    }
    if (!bestPk) break;
    pick = bestPk; cur = bestV;
  }
  return { pick:pick, p:pOf(pick) };
}

return { GAME:GAME, SLOTS:SLOTS, RARITY:RARITY, FOOD_NAME:FOOD_NAME, AMMO_NAME:AMMO_NAME, STAT_TEXT:STAT_TEXT, rarityOf:rarityOf, normPlayer:normPlayer, loadMarket:loadMarket, dayPlan:dayPlan, profitOf:profitOf, evalSel:evalSel, isKnife:isKnife, optimize:optimize, skillSetup:skillSetup, skillTable:skillTable, skillsFor:skillsFor, selOf:selOf, objScore:objScore, climbSkills:climbSkills, pointsFor:pointsFor, scrapOf:scrapOf };
})();

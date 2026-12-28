/* Official WarEra artwork helpers, shared by the main site and the gear planner.
   Images are linked from WarEra's public media CDN (the same URLs the game client
   builds), never copied into this repository. A missing image removes itself. */
(function(){
  'use strict';
  var MEDIA = 'https://media.warera.io/images';
  var ITEM_VERSION = 'v=4';

  // Tier digit on equipment and tool codes, as in the game config (helmet1 = common).
  var RARITIES = ['common','uncommon','rare','epic','legendary','mythic'];
  // Rarity of codes without a tier digit, from gameConfig.getGameConfig (Dec 2026).
  var FIXED_RARITY = {
    knife:'common', gun:'uncommon', rifle:'rare', sniper:'epic', tank:'legendary', jet:'mythic',
    concrete:'uncommon', steel:'uncommon', bread:'uncommon', steak:'rare', cookedFish:'epic',
    lightAmmo:'uncommon', ammo:'rare', heavyAmmo:'epic', cocain:'epic', oil:'uncommon', paper:'uncommon',
    case1:'legendary', case2:'mythic', woodenCase:'legendary', toolbox:'legendary', scraps:'rare', toolScraps:'rare'
  };
  // Item codes that the game draws with a shared or renamed file.
  var SPECIAL_FILE = { toolScraps:'toolScraps2' };
  // Names used by this site that are a different code in the game.
  var ALIAS = { pill:'cocain', cocaine:'cocain', light:'lightAmmo', heavy:'heavyAmmo', criticalDamage:'helmet' };
  var EQUIPMENT = /^(helmet|chest|pants|gloves|boots)([1-6])?$/;
  var TOOL = /^(sickle|pickaxe|skillet|hammer|flask|caliper)([1-6])$/;

  var LABELS = {
    lightAmmo:'Light ammo', heavyAmmo:'Heavy ammo', cookedFish:'Cooked fish', cocain:'Pill (cocaine)',
    case1:'Basic case', case2:'Advanced case', woodenCase:'Wooden case', toolScraps:'Tool scraps'
  };

  function normalize(code){
    code = String(code == null ? '' : code).trim();
    if (!code) return '';
    if (ALIAS[code]) return ALIAS[code];
    var lower = code.toLowerCase();
    if (ALIAS[lower]) return ALIAS[lower];
    return EQUIPMENT.test(lower) || TOOL.test(lower) ? lower : code;
  }
  function fileFor(code){
    code = normalize(code);
    if (!code || !/^[A-Za-z0-9]+$/.test(code)) return null;
    var eq = code.match(EQUIPMENT); if (eq) return eq[1];
    var tool = code.match(TOOL); if (tool) return 'toolRust' + tool[2];
    return SPECIAL_FILE[code] || code;
  }
  function itemSrc(code){
    var file = fileFor(code);
    return file ? MEDIA + '/itemsv2/' + file + '.webp?' + ITEM_VERSION : null;
  }
  function rarityOf(code, given){
    var known = String(given || '').toLowerCase();
    if (RARITIES.indexOf(known) >= 0) return known;
    code = normalize(code);
    var tier = code.match(/([1-6])$/);
    if (tier && (EQUIPMENT.test(code) || TOOL.test(code))) return RARITIES[Number(tier[1]) - 1];
    return FIXED_RARITY[code] || null;
  }
  function label(code){
    code = normalize(code);
    if (LABELS[code]) return LABELS[code];
    return code.replace(/([A-Z])/g,' $1').replace(/^./, function(c){ return c.toUpperCase(); });
  }
  function rankSrc(rank){
    var n = Math.floor(Number(rank));
    if (!Number.isFinite(n) || n < 0) return null;
    return MEDIA + '/ranks/rank' + Math.max(n, 2) + '.svg';
  }
  function makeImg(src, opts){
    if (!src) return null;
    opts = opts || {};
    var img = document.createElement('img');
    img.className = opts.className || 'wa-icon';
    img.src = src;
    img.alt = opts.alt || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    if (opts.size){ img.width = opts.size; img.height = opts.size; }
    img.addEventListener('error', function(){ img.remove(); }, { once:true });
    return img;
  }
  // An item picture inside a frame coloured by rarity. Returns null for unknown codes.
  function itemIcon(code, opts){
    opts = opts || {};
    var src = itemSrc(code);
    if (!src) return null;
    var frame = document.createElement('span');
    var rarity = rarityOf(code, opts.rarity);
    frame.className = 'wa-item' + (opts.size ? ' wa-item-' + opts.size : '') + (rarity ? ' wa-r-' + rarity : '') + (opts.className ? ' ' + opts.className : '');
    if (opts.title !== false) frame.title = opts.title || label(code) + (rarity ? ' · ' + rarity : '');
    var img = makeImg(src, { alt: opts.alt != null ? opts.alt : label(code), className:'wa-item-img' });
    img.addEventListener('error', function(){ frame.remove(); }, { once:true });
    frame.appendChild(img);
    return frame;
  }
  function rankIcon(rank, opts){
    opts = opts || {};
    var img = makeImg(rankSrc(rank), { alt: opts.alt || 'Military rank ' + rank, className:'wa-rank' + (opts.className ? ' ' + opts.className : '') });
    if (img) img.title = 'Military rank ' + rank;
    return img;
  }
  // Level and military rank under a player's name: the Gear banner's two boxes, smaller. `bonus` is the rank's damage
  // bonus in percent, where the page knows it. `mini` is for rows of a list: the two badges without words.
  function playerRank(level, rank, opts){
    opts = opts || {};
    function el(tag, className, text){ var n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; }
    function box(badge, words){ var n = el('div','pl-box'); n.append(badge, words); return n; }
    var lv = level == null ? '–' : String(level), rk = rank == null ? '–' : String(rank);
    var root = el('div','pl' + (opts.mini ? ' pl-mini' : '')), hex = el('div','pl-hex'), art = el('div','pl-art');
    var icon = rank == null ? null : rankIcon(rank, { alt:' ' });
    hex.append(el('b', '', lv)); if (icon) art.append(icon);
    if (opts.mini){
      root.title = 'Level ' + lv + ' · Military rank ' + rk;
      root.setAttribute('role','img'); root.setAttribute('aria-label', root.title);
      if (icon) icon.title = '';
      root.append(hex, art, el('b','pl-num',rk));
      return root;
    }
    var levelWords = el('div','pl-words'), rankWords = el('div','pl-words'), line = el('div','pl-line');
    levelWords.append(el('small','','Level'));
    line.append(el('b','pl-num',rk));
    if (opts.bonus != null){ var bonus = el('em','','+' + opts.bonus + '%'); bonus.title = 'Damage bonus'; line.append(bonus); }
    rankWords.append(el('small','','Military rank'), line);
    root.append(box(hex, levelWords), box(art, rankWords));
    return root;
  }

  window.WarEraAssets = {
    MEDIA: MEDIA, RARITIES: RARITIES,
    normalize: normalize, itemSrc: itemSrc, rarityOf: rarityOf, label: label,
    rankSrc: rankSrc, itemIcon: itemIcon, rankIcon: rankIcon, playerRank: playerRank
  };
})();

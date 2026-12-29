// The Military Units list (/military-units) and one unit's page (/military-units?id=…). Loaded after country.js and before app.js, and uses the helpers of both.
// A card takes its colour from the tier the game gives the unit for its lifetime damage.

const MU_TIERS=['bronze','silver','gold','platinum','diamond','master'];
const MU_TIER_NAMES={bronze:'Bronze tier',silver:'Silver tier',gold:'Gold tier',platinum:'Platinum tier',diamond:'Diamond tier',master:'Master tier'};
const MU_SYMBOLS=['swords','shield','skull','crown','fire','flag','attack','precision','criticalChance'];
const MU_COLOURS=['fire','rose','gold','leaf','sky','violet'];
const muTier=unit=>MU_TIERS.includes(unit.tier)?unit.tier:'none';

// A unit without a picture gets a crest of its own. It comes from the unit's id, so it never changes.
function muCrest(unit){
  let seed=2166136261;for(const letter of String(unit.id||unit.name))seed=Math.imul(seed^letter.codePointAt(0),16777619)>>>0;
  seed=(seed^seed>>>15)>>>0;
  const crest=ce('span','mu-crest is-'+MU_COLOURS[seed%MU_COLOURS.length]);
  const initials=String(unit.name||'?').split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0,2).map(word=>[...word][0]).join('').toUpperCase();
  crest.append(buildSkillIcon(MU_SYMBOLS[Math.floor(seed/97)%MU_SYMBOLS.length]),ce('b','',initials||'?'));return crest;
}

function muEmblem(unit,card){
  const frame=ce('div','mu-emblem'),inner=ce('div','mu-emblem-inner');
  if(unit.image&&/^https:\/\//i.test(unit.image)){
    const picture=ce('img'),glow=ce('img','mu-glow');
    for(const img of [picture,glow]){img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.src=unit.image;}
    picture.onerror=()=>{glow.remove();picture.replaceWith(muCrest(unit));};
    inner.append(picture);card.append(glow);
  }else inner.append(muCrest(unit));
  frame.append(inner);return frame;
}

function muStat(icon,tone,value,label){
  const stat=ce('div','mu-stat is-'+tone),text=ce('div'),number=ce('strong','',cnNumber(value));number.dir='ltr';if(value)number.title=cfmt(value);
  if(!value)stat.classList.add('is-empty');
  text.append(number,ce('span','',label));stat.append(cnIcon(icon,tone),text);return stat;
}

function muCard(unit){
  const card=ce('a','mu-card tier-'+muTier(unit)),path='/military-units?id='+encodeURIComponent(unit.id);card.href=path;
  card.addEventListener('click',event=>{if(event.metaKey||event.ctrlKey||event.shiftKey||event.button)return;event.preventDefault();cgo(path);});
  const head=ce('div','mu-head'),info=ce('div','mu-info'),name=ce('h3','',unit.name),chips=ce('div','mu-chips');name.dir='auto';name.title=unit.name;
  if(unit.rank)chips.append(muRankChip(unit.rank,unit.tier));
  if(unit.country){const country=ce('span','mu-chip mu-country');country.append(cflagNode(unit.country.code),ce('span','',unit.country.name));chips.append(country);}
  if(unit.recruiting)chips.append(ce('span','mu-chip mu-open','Recruiting'));
  info.append(name,chips);head.append(muEmblem(unit,card),info);
  const stats=ce('div','mu-stats');
  stats.append(muStat('people','leaf',unit.memberCount,'Members'),muStat('swords','fire',unit.damage,'Lifetime damage'),muStat('fire','rose',unit.weeklyDamage,'Weekly damage'));
  card.append(head,stats);return card;
}

// What the colours mean, beside the search field.
function muLegend(title='Card colour is the unit\'s damage tier'){
  const legend=ce('div','mu-legend');legend.append(ce('span','mu-legend-title',title));
  for(const tier of MU_TIERS){const item=ce('span','mu-legend-item tier-'+tier);item.append(ce('i'),ce('span','',MU_TIER_NAMES[tier]));legend.append(item);}
  return legend;
}

// Adds a loaded page to the list. A strong unit that comes again among the newest ones keeps its first place.
function muMerge(items,page){
  const known=new Set(items.map(unit=>unit.id));
  return [...items,...(page.items||[]).filter(unit=>unit?.id&&!known.has(unit.id)&&known.add(unit.id)).map(unit=>({...unit,newest:page.newest}))];
}

// The strongest units first. The rest follow under a line of their own, newest first.
function muCards(units,searching){
  const cards=units.map(muCard),from=searching?-1:units.findIndex(unit=>unit.newest);
  if(from>0)cards.splice(from,0,ce('h2','mu-divider','Newest units'));
  return cards;
}

// ---- One unit's page ----
function muRankChip(rank,tier){
  const chip=ce('span','mu-chip mu-rank'),number=ce('b','','#'+cfmt(rank));number.dir='ltr';
  chip.append(buildSkillIcon('trophy'),number,ce('span','','world'));chip.title=MU_TIER_NAMES[tier]||'';return chip;
}

// The unit's banner, with its leader on the other side.
function muHero(unit){
  const hero=ce('div','mu-hero'),side=ce('div','mu-hero-unit'),info=ce('div','mu-info'),name=ce('h2','',unit.name),chips=ce('div','mu-chips');name.dir='auto';
  if(MU_TIER_NAMES[unit.tier]){const tier=ce('span','mu-chip mu-rank');tier.append(buildSkillIcon('trophy'),ce('span','',MU_TIER_NAMES[unit.tier]));tier.title='The unit\'s damage tier';chips.append(tier);}
  if(unit.country?.id){const country=alLink('/country?id='+encodeURIComponent(unit.country.id),'mu-chip mu-country');country.append(cflagNode(unit.country.code),ce('span','',unit.country.name));chips.append(country);}
  chips.append(ce('span','mu-chip'+(unit.recruiting?' mu-open':''),unit.recruiting?'Recruiting':'Not recruiting'));
  for(const [icon,level,label] of [['shield',unit.headquarters,'Headquarters level '],['development',unit.dormitories,'Dormitories level ']])if(level){const chip=ce('span','mu-chip');chip.append(buildSkillIcon(icon),ce('span','',label+level));chips.append(chip);}
  info.append(name,chips);side.append(muEmblem(unit,hero),info);hero.append(side);
  const owner=unit.owner;
  if(owner?.id){
    const leader=alLink('/player?id='+encodeURIComponent(owner.id),'mu-leader'),face=ce('span','mu-leader-face'),who=ce('div');
    face.append(avatarImg(owner.avatar),buildSkillIcon('crown'));
    who.append(ce('small','','UNIT LEADER'),ce('strong','',owner.username||'Unknown player'),WarEraAssets.playerRank(owner.level,owner.militaryRank,{bonus:owner.rankBonusPercent}));
    leader.append(face,who);hero.append(leader);
  }
  return hero;
}

function muTiles(unit){
  const host=ce('div','mu-tiles');
  for(const [icon,tone,value,label,rank] of [['people','leaf',unit.memberCount,'Members'],['swords','fire',unit.damage,'Lifetime damage',unit.rank],['fire','rose',unit.weeklyDamage,'Weekly damage',unit.weeklyRank]]){
    const tile=ce('article','mu-tile is-'+tone),text=ce('div'),number=ce('strong','',cnNumber(value));number.dir='ltr';if(value)number.title=cfmt(value);
    text.append(number,ce('span','',label));tile.append(cnIcon(icon,tone),text);if(rank)tile.append(muRankChip(rank));host.append(tile);
  }
  return host;
}

// The members table keeps its columns, and each sign in it is a coloured icon.
function muGlyph(icon,tone){const cell=ce('span','community-cell-icon mu-glyph is-'+tone);cell.append(buildSkillIcon(icon));return cell;}
function muPill(active){
  const cell=ce('span','community-cell-icon mu-glyph mu-pill'+(active?' is-active':'')),img=ce('img');
  img.src='https://media.warera.io/images/itemsv2/cocain.webp?v=4';img.alt='';img.referrerPolicy='no-referrer';img.onerror=()=>img.replaceWith(buildSkillIcon('pill'));
  cell.append(img);return cell;
}
// The dictionary knows these headings with the sign they once had in front.
function muHeadCell(text,icon,tone){
  const cell=ce('th'),glyph=ce('span','mu-head-icon is-'+tone);glyph.append(buildSkillIcon(icon));
  cell.append(glyph,t(text).replace(/^\S+\s/,''));return cell;
}

// The cards of the Military Units list (/military-units). Loaded after country.js and before app.js, and uses the helpers of both.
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
  if(unit.rank){const rank=ce('span','mu-chip mu-rank'),number=ce('b','','#'+cfmt(unit.rank));number.dir='ltr';rank.append(buildSkillIcon('trophy'),number,ce('span','','world'));rank.title=MU_TIER_NAMES[unit.tier]||'';chips.append(rank);}
  if(unit.country){const country=ce('span','mu-chip mu-country');country.append(cflagNode(unit.country.code),ce('span','',unit.country.name));chips.append(country);}
  if(unit.recruiting)chips.append(ce('span','mu-chip mu-open','Recruiting'));
  info.append(name,chips);head.append(muEmblem(unit,card),info);
  const stats=ce('div','mu-stats');
  stats.append(muStat('people','leaf',unit.memberCount,'Members'),muStat('swords','fire',unit.damage,'Lifetime damage'),muStat('fire','rose',unit.weeklyDamage,'Weekly damage'));
  card.append(head,stats);return card;
}

// What the colours mean, beside the search field.
function muLegend(){
  const legend=ce('div','mu-legend');legend.append(ce('span','mu-legend-title','Card colour is the unit\'s damage tier'));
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

// Section cards under the main navigation. Shared by index.html and the Gear pages.
// Phones and touch screens never show them: see the media query in nav.css.
(() => {
  const nav = document.querySelector('.top-nav, nav.main');
  if (!nav) return;

  const OPEN_DELAY = 150; // so a mouse that only passes by opens nothing
  const CLOSE_DELAY = 140; // time to move from the name down to its card
  const canShow = window.matchMedia('(min-width:761px) and (hover:hover)');
  const sections = {
    gear: {title: 'Gear Planner', line: 'The best gear for your fight and budget.', points: ['Starts from your real skills', 'Picks gear at today’s prices', 'Shows what a day costs and earns']},
    market: {title: 'Market', line: 'Live prices and factory profit.', points: ['Price of every item, with its change', 'Price history for each item', 'Which product earns the most']},
    build: {title: 'Build Planner', line: 'Where to spend your skill points.', points: ['Starts from your real profile', 'Made for war, loot or economy', 'Shows your result per day']},
    community: {title: 'Community', line: 'Units and alliances.', links: [
      {key: 'units', tab: 'military-units', name: 'Military Units', line: 'Members and their damage.'},
      {key: 'alliances', tab: 'alliances', name: 'Alliances', line: 'Alliances and their countries.'}
    ]},
    war: {title: 'War', line: 'Live battles around the world.', points: ['Who is ahead in every battle', 'Damage, latest hits and contracts', 'An analyzer for any battle']}
  };

  let current = null;
  let timer = 0;
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  function close() {
    clearTimeout(timer);
    if (!current) return;
    current.card.classList.remove('is-open');
    if (current.trigger.matches('button')) current.trigger.setAttribute('aria-expanded', 'false');
    current = null;
  }
  function open(entry) {
    clearTimeout(timer);
    if (current === entry || !canShow.matches) return;
    close();
    current = entry;
    entry.card.classList.add('is-open');
    if (entry.trigger.matches('button')) entry.trigger.setAttribute('aria-expanded', 'true');
    // Centre the card under its name, and keep it inside the window.
    const base = nav.getBoundingClientRect();
    const name = entry.trigger.getBoundingClientRect();
    const width = entry.card.offsetWidth;
    const limit = document.documentElement.clientWidth - width - 12;
    const left = Math.max(12, Math.min(name.left + name.width / 2 - width / 2, limit));
    entry.card.style.left = left - base.left + 'px';
  }
  function later(action, delay) {
    clearTimeout(timer);
    timer = setTimeout(action, delay);
  }

  function pageLink(item, className) {
    const link = el('a', className);
    link.href = '/' + item.tab;
    link.addEventListener('click', event => {
      // Inside the main site, reuse the menu's own link so the page does not reload.
      const own = nav.querySelector('.nav-subitem[data-tab="' + item.tab + '"]');
      if (own && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault();
        own.click();
      }
      close();
    });
    return link;
  }

  function buildCard(key, info, trigger) {
    const card = el('div', 'nav-card');
    const inner = el('div', 'nav-card-in');
    const text = el('div', 'nav-card-text');
    let picture;
    if (info.links) {
      // The drawing is a map: one branch for each page, and each branch opens it.
      // Keyboards and screen readers use the named links below instead.
      picture = el('div', 'nav-card-map');
      picture.setAttribute('aria-hidden', 'true');
      info.links.forEach(item => {
        const branch = pageLink(item, 'nav-card-branch');
        branch.tabIndex = -1;
        branch.title = item.name;
        branch.append(el('span', 'ni ni-' + item.key));
        picture.append(branch);
      });
    } else {
      picture = el('img');
      picture.src = '/img/nav/' + key + '-card.svg';
      picture.alt = '';
    }
    const line = el('p', '', info.line);
    line.id = 'nav-card-' + key;
    trigger.setAttribute('aria-describedby', line.id);
    text.append(el('strong', '', info.title), line);
    if (info.points) {
      const list = el('ul');
      info.points.forEach(point => list.append(el('li', '', point)));
      text.append(list);
      card.addEventListener('click', () => trigger.click());
    }
    (info.links || []).forEach(item => {
      const link = pageLink(item, 'nav-card-link');
      const icon = el('span', 'ni ni-' + item.key);
      icon.setAttribute('aria-hidden', 'true');
      const words = el('span');
      words.append(el('b', '', item.name), el('small', '', item.line));
      link.append(icon, words);
      text.append(link);
    });
    inner.append(picture, text);
    card.append(inner);
    return card;
  }

  Object.entries(sections).forEach(([key, info]) => {
    const trigger = nav.querySelector('.ni-' + key)?.closest('a, button');
    if (!trigger) return;
    const card = buildCard(key, info, trigger);
    trigger.after(card);
    const entry = {trigger, card};
    [trigger, card].forEach(node => {
      node.addEventListener('mouseenter', () => later(() => open(entry), current ? 60 : OPEN_DELAY));
      node.addEventListener('mouseleave', () => later(close, CLOSE_DELAY));
    });
    trigger.addEventListener('focus', () => { if (trigger.matches(':focus-visible')) open(entry); });
    trigger.addEventListener('click', () => { if (trigger.matches('button')) open(entry); else close(); });
  });

  nav.addEventListener('focusout', event => { if (event.relatedTarget && !current?.card.contains(event.relatedTarget)) close(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  document.addEventListener('click', event => { if (!nav.contains(event.target)) close(); });
  canShow.addEventListener('change', close);
})();

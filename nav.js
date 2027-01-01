// Section cards under the main navigation. Shared by index.html and the Gear pages.
// Phones and touch screens never show them: see the media query in nav.css.
(() => {
  const nav = document.querySelector('.top-nav, nav.main');
  if (!nav) return;

  const OPEN_DELAY = 150; // so a mouse that only passes by opens nothing
  const CLOSE_DELAY = 140; // time to move from the name down to its card
  const canShow = window.matchMedia('(min-width:761px) and (hover:hover)');
  const sections = {
    gear: {title: 'Gear', line: 'Plan your fight, then see how it went.', points: ['The best gear for your skills and budget', 'Your damage today or during your pill', 'If the pill made or lost you gold'], links: [
      {key: 'gear', tab: 'gear/', name: 'Gear Planner'},
      {key: 'tracker', tab: 'tracker', name: 'Damage Tracker'}
    ]},
    market: {title: 'Market', line: 'Live prices and factory profit.', points: ['Price of every item, with its change', 'Which product earns the most', 'If crafting gear makes or loses gold'], links: [
      {key: 'prices', tab: 'market', name: 'Market Prices'},
      {key: 'craft', tab: 'craft', name: 'Craft Profit'}
    ]},
    build: {title: 'Build', line: 'Optimizers for your skills and factories.', points: ['Where to spend your skill points', 'What every factory and worker earns', 'Worker moves and products that earn more'], links: [
      {key: 'stats', tab: 'build', name: 'Stats Optimizer'},
      {key: 'company', tab: 'company-optimizer', name: 'Company Optimizer'}
    ]},
    community: {title: 'Community', line: 'Military units and alliances.', points: ['Search for a unit or an alliance', 'Unit members ranked by damage', 'Countries in every alliance'], links: [
      {key: 'units', tab: 'military-units', name: 'Military Units'},
      {key: 'alliances', tab: 'alliances', name: 'Alliances'}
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
      const own = nav.querySelector('.nav-subitem[href="/' + item.tab + '"]');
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
    card.append(inner);
    let picture;
    if (info.links) {
      // One branch for each page. Its name shows under it on hover or focus.
      card.classList.add('has-links');
      picture = el('div', 'nav-card-map nav-card-map-' + key);
      info.links.forEach(item => {
        const branch = pageLink(item, 'nav-card-branch');
        const shape = el('span', 'nav-card-hex');
        shape.append(el('span', 'ni ni-' + item.key));
        branch.append(shape, el('span', 'nav-card-name', item.name));
        picture.append(branch);
      });
    } else {
      picture = el('img');
      picture.src = '/img/nav/' + key + '-card.svg';
      picture.alt = '';
      card.addEventListener('click', () => trigger.click());
    }
    const line = el('p', '', info.line);
    line.id = 'nav-card-' + key;
    trigger.setAttribute('aria-describedby', line.id);
    const list = el('ul');
    info.points.forEach(point => list.append(el('li', '', point)));
    const text = el('div', 'nav-card-text');
    text.append(el('strong', '', info.title), line, list);
    inner.append(picture, text);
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

  // The Gear pages have plain links and no menus of their own, so without a mouse Gear, Build and Community open one here.
  if (nav.matches('nav.main')) {
    const closeMenus = () => nav.querySelectorAll('.nav-touch.is-open').forEach(menu => {
      menu.classList.remove('is-open');
      menu.previousElementSibling.setAttribute('aria-expanded', 'false');
    });
    Object.entries(sections).forEach(([key, info]) => {
      const trigger = nav.querySelector('.ni-' + key)?.closest('a');
      if (!trigger || !info.links) return;
      const menu = el('div', 'nav-touch');
      info.links.forEach(item => {
        const link = pageLink(item);
        link.textContent = item.name;
        menu.append(link);
      });
      trigger.classList.add('has-touch-menu');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.after(menu);
      trigger.addEventListener('click', event => {
        if (canShow.matches) return;
        event.preventDefault();
        const opening = !menu.classList.contains('is-open');
        closeMenus();
        if (!opening) return;
        menu.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');
        menu.style.left = Math.max(0, Math.min(trigger.offsetLeft, nav.clientWidth - menu.offsetWidth)) + 'px';
      });
    });
    document.addEventListener('click', event => { if (!nav.contains(event.target)) closeMenus(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') closeMenus(); });
  }

  nav.addEventListener('focusout', event => { if (event.relatedTarget && !current?.card.contains(event.relatedTarget)) close(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  document.addEventListener('click', event => { if (!nav.contains(event.target)) close(); });
  canShow.addEventListener('change', close);
})();

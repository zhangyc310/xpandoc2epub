// Offline EPUB enhancement. Leave the normal href intact in script-free readers.
(() => {
  'use strict';
  const element = (tag, name, text) => {
    const el = document.createElementNS('http://www.w3.org/1999/xhtml', tag);
    el.className = name;
    if (text) el.textContent = text;
    return el;
  };
  const pop = element('div', 'xp-preview');
  pop.setAttribute('role', 'dialog');
  const head = element('div', 'xp-cap');
  const badge = element('span', 'xp-badge');
  const title = element('span', 'xp-kind');
  const close = element('button', 'xp-close', '×');
  close.setAttribute('aria-label', '关闭预览');
  const copy = element('div', 'xp-copy');
  copy.tabIndex = 0;
  const foot = element('div', 'xp-actions');
  const info = element('span', 'xp-info');
  const original = element('a', 'xp-original', '查看原注 ↘');
  head.append(badge, title, close);
  foot.append(info, original);
  pop.append(head, copy, foot);
  const small = matchMedia('(max-width: 600px)');
  let current, timer, pinned, originX, originY;
  function hide(restore = false) {
    clearTimeout(timer);
    if (!current) return;
    const ref = current;
    current = null;
    pinned = false;
    ref.classList.remove('xp-open');
    ref.setAttribute('aria-expanded', 'false');
    pop.remove();
    if (restore) ref.focus({preventScroll: true});
  }
  function leave() {
    clearTimeout(timer);
    if (!pinned) timer = setTimeout(hide, 280);
  }
  function position(ref) {
    const rect = ref.getBoundingClientRect();
    const center = rect.left + rect.width / 2;
    const left = Math.max(12, Math.min(center - 62, innerWidth - pop.offsetWidth - 12));
    const above = rect.top > innerHeight - rect.bottom && rect.bottom + pop.offsetHeight + 26 > innerHeight;
    pop.classList.toggle('xp-up', above);
    copy.style.maxHeight = Math.min(innerHeight * .32, Math.max(40, (above ? rect.top : innerHeight - rect.bottom)
      - (pop.offsetHeight - copy.offsetHeight) - 32)) + 'px';
    pop.style.left = left + 'px';
    pop.style.top = (above ? rect.top - pop.offsetHeight - 14 : rect.bottom + 14) + 'px';
    pop.style.setProperty('--xp-tip', Math.max(12, Math.min(center - left - 8, pop.offsetWidth - 28)) + 'px');
  }
  function show(ref, note, pin) {
    hide();
    current = ref;
    originX = window.scrollX;
    originY = window.scrollY;
    pinned = pin;
    const kind = ref.dataset.xpKind === 'endnote' ? '尾注' : '脚注';
    badge.textContent = ref.textContent;
    title.textContent = kind;
    pop.setAttribute('aria-label', kind + ref.textContent);
    original.setAttribute('href', ref.getAttribute('href'));
    // A text-only preview avoids cloning ids, links, embedded media or executable content.
    const paragraphs = [...note.querySelectorAll('p, li, td, th')].filter(el => !el.querySelector('p, li, td, th'));
    copy.replaceChildren();
    for (const source of paragraphs.length ? paragraphs : [note]) {
      const data = source.cloneNode(true);
      for (const el of data.querySelectorAll('.xp-note-label, .xp-note-back, script, style, annotation')) el.remove();
      const text = data.textContent.trim();
      if (text) copy.append(element('p', 'xp-text', text));
    }
    if (!copy.childElementCount) copy.append(element('p', 'xp-text', '请查看原注中的图文。'));
    ref.classList.add('xp-open');
    ref.setAttribute('aria-expanded', 'true');
    info.textContent = '第 ' + ref.dataset.xpSection + ' 节';
    document.body.append(pop);
    copy.scrollTop = 0;
    copy.style.maxHeight = '';
    if (!small.matches) position(ref);
    if (copy.scrollHeight > copy.clientHeight + 1) {
      info.textContent = '共 ' + copy.childElementCount + ' 段 · 可滚动阅读';
    }
  }
  for (const ref of document.querySelectorAll('a.xp-note-ref')) {
    // Cross-file targets retain standard EPUB navigation without fetching other chapters.
    const note = document.getElementById(decodeURIComponent(ref.hash.slice(1)));
    if (!note || !note.classList.contains('xp-note')) continue;
    ref.setAttribute('aria-haspopup', 'dialog');
    ref.setAttribute('aria-expanded', 'false');
    ref.addEventListener('pointerenter', e => {
      if (e.pointerType === 'mouse' && !pinned) show(ref, note, false);
    });
    ref.addEventListener('pointerleave', leave);
    ref.addEventListener('click', e => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      show(ref, note, true);
      e.preventDefault();
      if (!e.detail) close.focus({preventScroll: true});
    });
  }
  pop.addEventListener('pointerenter', () => clearTimeout(timer));
  pop.addEventListener('pointerleave', leave);
  close.addEventListener('click', () => hide(true));
  original.addEventListener('click', () => setTimeout(hide, 0));
  document.addEventListener('pointerdown', e => {
    if (current && !current.contains(e.target) && !pop.contains(e.target)) hide();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') hide(true);
  });
  document.addEventListener('focusin', e => {
    if (current && !pop.contains(e.target) && e.target !== current) hide();
  });
  window.addEventListener('resize', () => hide());
  // A pending scroll event from positioning a reference can arrive after pointerenter.
  window.addEventListener('scroll', () => {
    if (current && (window.scrollX !== originX || window.scrollY !== originY)) hide();
  }, {passive:true});
})();

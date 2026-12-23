/* ==========================================================================
   THE CODEX OF THE ERDTREE & LAND OF SHADOW — FRONTEND APPLICATION ENGINE
   Offline, Zero-CORS, Faceted Search & Interactive Lineage SVG
   ========================================================================== */

(function () {
  'use strict';

  // Safe access to pre-compiled offline bundles
  const STORY = window.ER_STORY || { overview: {}, mysteries_resolved: [], eras: [] };
  const CHARACTERS_BUNDLE = window.ER_CHARACTERS || { groups: [], categories: {}, characters: [] };
  const ENDINGS_BUNDLE = window.ER_ENDINGS || { endings: [] };
  const WORLD = window.ER_WORLD || {
    outer_gods_and_divine_forces: [],
    factions_and_orders: [],
    regions: [],
    lineage_graph: { nodes: [], edges: [] },
    places: [],
    npc_names: []
  };
  const ITEMS_BUNDLE = window.ER_ITEMS || { meta: { categories: {} }, items: [], loading_screens: [] };
  const DIALOGUE_BUNDLE = window.ER_DIALOGUE || { meta: {}, speakers: [] };
  const XREF = window.ER_XREF || {
    meta: { counts: {} },
    char_to_speakers: {},
    speaker_to_chars: {},
    char_to_items: {},
    item_to_chars: {},
    char_to_chapters: {},
    char_to_mysteries: {},
    char_to_endings: {}
  };
  const MEDIA = window.ER_MEDIA || { places: {}, characters: {}, items: {} };

  // Fast O(1) Lookup Maps
  const CHAR_BY_ID = new Map();
  const CHAR_BY_NAME_FOLD = new Map();
  const ITEM_BY_ID = new Map();
  const ITEM_BY_NAME_FOLD = new Map();
  const ITEMS_BY_NAME_FOLD = new Map();
  const SPEAKER_BY_ID = new Map();
  const SPEAKER_BY_NAME_FOLD = new Map();
  const GOD_BY_ID = new Map();
  const FACTION_BY_ID = new Map();
  const REGION_BY_ID = new Map();
  const ENDING_BY_ID = new Map();
  const MYSTERY_BY_ID = new Map();

  // Flat Pre-Folded Search Corpus
  const SEARCH_DOCS = [];

  // Application State
  const state = {
    route: 'overview',
    params: [],
    previousNonSearchHash: '#overview',
    storyEraId: null,
    charFilter: { q: '', dlc: 'All', category: 'All', affiliation: 'All', page: 1 },
    charSubtab: 'biography',
    itemFilter: { q: '', dlc: 'All', category: 'All', subcategory: 'All', page: 1 },
    dialogueFilter: { speakerId: null, speakerSearch: '', quoteSearch: '', dlc: 'All', sort: 'lines', page: 1, cut: 'all' },
    worldTab: 'gods',
    worldDlc: 'All',
    worldQuery: '',
    lineageGroup: 'All',
    searchFilter: { q: '', type: 'All', dlc: 'All', subfilter: 'All', page: 1, cut: 'all' },
    unlockChecks: loadSavedChecks()
  };

  const PAGE_SIZE = 48;
  let activeObserver = null;

  // ==========================================================================
  // UTILITIES & TEXT FOLDING
  // ==========================================================================

  function loadSavedChecks() {
    try {
      const raw = window.localStorage && window.localStorage.getItem('er_codex_checks');
      return raw ? JSON.parse(raw) : {};
    } catch (_e) {
      return {};
    }
  }

  function saveChecks() {
    try {
      if (window.localStorage) {
        window.localStorage.setItem('er_codex_checks', JSON.stringify(state.unlockChecks));
      }
    } catch (_e) {
      // Ignore storage restrictions on strict file:/// contexts
    }
  }

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fold(str) {
    return String(str ?? '').normalize('NFKC').toLowerCase().normalize('NFD')
      .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
      .normalize('NFC').replace(/[’‘\x60]/g, "'").replace(/[“”]/g, '"');
  }

  function slugify(str) {
    return fold(str).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  }

  function fmtNum(n) {
    return Number(n || 0).toLocaleString('en-US');
  }

  function dlcBadge(dlc) {
    if (dlc === 'Shadow of the Erdtree') {
      return '<span class="badge badge-sote">Shadow of the Erdtree</span>';
    }
    if (dlc === 'Both') {
      return '<span class="badge badge-both">Base &amp; Shadow of the Erdtree</span>';
    }
    return '<span class="badge badge-base">Base Game</span>';
  }

  function matchesDlcFilter(entryDlc, filterDlc) {
    if (!filterDlc || filterDlc === 'All') return true;
    if (entryDlc === 'Both') return true;
    return entryDlc === filterDlc;
  }

  function escMd(str) {
    if (str === null || str === undefined) return '';
    return esc(str)
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
      .replace(/`([^`\n]+)`/g, '<code class="inline-code">$1</code>');
  }

  function stripMd(str) {
    if (!str) return '';
    return String(str)
      .replace(/\*\*([^*\n]+)\*\*/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/`([^`\n]+)`/g, '$1');
  }

  function renderParagraphs(text) {
    if (!text) return '';
    const blocks = String(text).split(/\n{2,}/).flatMap(block => {
      // Keep quotations and marked-up passages intact when breaking up essays.
      const groups = [];
      let current = '';
      for (const sentence of block.split(/(?<=[.!?])\s+(?=[A-Z])/)) {
        if (current.length >= 390 && !/(?:\bSt|\bMt)\.$/.test(current) &&
            !/[*\x60]/.test(current.replace(/\*[^*]*\*|\x60[^\x60]*\x60/g, '')) &&
            (current.match(/"/g) || []).length % 2 === 0 && (current.match(/[“”]/g) || []).length % 2 === 0) {
          groups.push(current);
          current = '';
        }
        current += (current ? ' ' : '') + sentence;
      }
      return [...groups, current];
    });
    return blocks
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${escMd(p).replace(/\n/g, '<br/>')}</p>`)
      .join('');
  }

  function highlightText(rawText, query) {
    const text = String(rawText || '');
    const q = fold(query).trim().replace(/^"+|"+$/g, '');
    if (!q) return esc(text);
    const terms = [...new Set([q, ...q.split(/\s+/).filter(t => t.length > 1)])];
    const pattern = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    // Translate positions back to the original graphemes, including combining accents.
    const offsets = [];
    let normalized = '';
    for (const part of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
      const chunk = fold(part[0]);
      normalized += chunk;
      for (let n = 0; n < chunk.length; n++) offsets.push(part.index);
    }
    offsets.push(text.length);
    let html = '', pos = 0;
    for (const match of normalized.matchAll(new RegExp(pattern, 'gu'))) {
      const start = offsets[match.index], end = offsets[match.index + match[0].length];
      if (start < pos || end === start) continue;
      html += esc(text.slice(pos, start)) + '<mark>' + esc(text.slice(start, end)) + '</mark>';
      pos = end;
    }
    return html + esc(text.slice(pos));
  }

  function extractSnippet(rawBody, query, maxLen = 240) {
    const body = stripMd(rawBody || '').replace(/\s+/g, ' ').trim();
    if (!body) return '';
    const cleanQ = fold(String(query || '').trim().replace(/^"+|"+$/g, ''));
    if (!cleanQ) {
      return esc(body.length > maxLen ? body.slice(0, maxLen) + '…' : body);
    }
    const bodyFold = fold(body);
    let idx = bodyFold.indexOf(cleanQ);
    if (idx === -1) {
      const toks = cleanQ.match(/[\p{L}\p{N}\p{M}']+/gu) || [];
      for (const t of toks) {
        idx = bodyFold.indexOf(t);
        if (idx !== -1) break;
      }
    }
    let start = 0;
    if (idx > 70) {
      start = body.lastIndexOf(' ', idx - 55);
      if (start === -1) start = idx - 55;
    }
    const slice = body.slice(start, start + maxLen);
    const prefix = start > 0 ? '…' : '';
    const suffix = start + maxLen < body.length ? '…' : '';
    return prefix + highlightText(slice.trim(), query) + suffix;
  }

  function showToast(msg) {
    const el = document.getElementById('codex-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function copyText(txt, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(
        () => showToast(label || 'Copied citation to clipboard'),
        () => fallbackCopy(txt, label)
      );
    } else {
      fallbackCopy(txt, label);
    }
  }

  function fallbackCopy(txt, label) {
    const ta = document.createElement('textarea');
    ta.value = txt;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(label || 'Copied citation to clipboard');
    } catch (_e) {
      showToast('Press Ctrl+C to copy');
    }
    document.body.removeChild(ta);
  }

  function disconnectObserver() {
    if (activeObserver) {
      activeObserver.disconnect();
      activeObserver = null;
    }
  }

  function attachInfiniteScroll(sentinelId, onLoadMore) {
    disconnectObserver();
    const sentinel = document.getElementById(sentinelId);
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    activeObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          onLoadMore();
        }
      },
      { rootMargin: '320px' }
    );
    activeObserver.observe(sentinel);
  }

  // ==========================================================================
  // EDITORIAL CODEX MEDIA HELPERS, NATIVE LIGHTBOX & IN-PLACE SWITCHERS
  // ==========================================================================

  const MEDIA_KIND_LABELS = {
    screenshot: 'In-Game Screenshot',
    official_art: 'Official Artwork',
    icon: 'In-Game Icon',
    emblem: 'Emblematic Relic'
  };

  function getMedia(section, id) {
    if (!section || !id) return [];
    const store = window.ER_MEDIA || MEDIA;
    const bucket = store && store[section];
    if (!bucket || !Object.prototype.hasOwnProperty.call(bucket, id)) return [];
    const list = bucket[id];
    if (!Array.isArray(list)) return [];
    return list.filter((img) => img && typeof img.file === 'string' && img.file.trim().length > 0);
  }

  function getMediaKindLabel(kind) {
    return MEDIA_KIND_LABELS[kind] || 'Archival Image';
  }

  function renderMediaGameBadge(game) {
    const g = String(game || '').trim();
    if (!g) return '';
    const low = g.toLowerCase();
    if (low === 'both' || (low.includes('elden ring') && (low.includes('shadow') || low.includes('sote')))) {
      return '<span class="badge badge-both">Elden Ring &amp; Shadow of the Erdtree</span>';
    }
    if (low.includes('shadow') || low === 'sote' || low === 'dlc') {
      return `<span class="badge badge-sote">${esc(g)}</span>`;
    }
    return `<span class="badge badge-base">${esc(g)}</span>`;
  }

  function safeObjectPosition(pos, fallback = '50% 20%') {
    const s = typeof pos === 'string' ? pos.trim() : '';
    return /^[0-9a-zA-Z%.\s-]+$/.test(s) ? s : fallback;
  }

  function safeExternalUrl(url) {
    const s = typeof url === 'string' ? url.trim() : '';
    return /^https?:\/\//i.test(s) ? s : '';
  }

  function mediaDimsAttrs(img) {
    const w = Number(img && img.width);
    const h = Number(img && img.height);
    return Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0
      ? ` width="${Math.round(w)}" height="${Math.round(h)}"`
      : '';
  }

  function getPortraitCaptionParts(img) {
    const label = (img && img.label ? String(img.label) : '').trim();
    const rawCap = (img && img.caption ? String(img.caption) : '').trim();
    const cap =
      rawCap && rawCap.toLowerCase() !== label.toLowerCase()
        ? rawCap
        : !label
          ? (img && img.alt ? String(img.alt) : '').trim()
          : '';
    return { label, cap };
  }

  function getMediaEntityTitle(section, id) {
    if (section === 'characters') return CHAR_BY_ID.get(id)?.name || '';
    if (section === 'places') return REGION_BY_ID.get(id)?.name || '';
    if (section === 'items') {
      return ITEM_BY_ID.get(id)?.name || loadingById.get(id)?.title || '';
    }
    return '';
  }

  const lightboxState = {
    section: '',
    id: '',
    images: [],
    index: 0,
    opener: null
  };

  let mediaLightboxEl = null;

  function ensureMediaLightbox() {
    let dlg = document.getElementById('media-lightbox');
    if (dlg) {
      mediaLightboxEl = dlg;
      return dlg;
    }
    dlg = document.createElement('dialog');
    dlg.id = 'media-lightbox';
    dlg.className = 'media-lightbox';
    dlg.setAttribute('aria-labelledby', 'media-lightbox-title');
    dlg.innerHTML = `
      <div class="media-lightbox-shell">
        <div class="media-lightbox-header">
          <div class="media-lightbox-heading">
            <h2 id="media-lightbox-title" class="media-lightbox-title"></h2>
            <div id="media-lightbox-badges" class="card-badges"></div>
          </div>
          <button type="button" class="media-lightbox-close" data-lightbox-close aria-label="Close image viewer (Esc)">
            <svg width="18" height="18" aria-hidden="true"><use href="#icon-close"></use></svg>
          </button>
        </div>
        <div id="media-lightbox-stage" class="media-lightbox-stage">
          <button type="button" class="media-lightbox-nav media-lightbox-prev" data-lightbox-prev aria-label="Previous image" hidden>&#8249;</button>
          <figure id="media-lightbox-figure" class="media-lightbox-figure">
            <img id="media-lightbox-img" class="media-lightbox-img" loading="eager" decoding="async" alt="" />
          </figure>
          <button type="button" class="media-lightbox-nav media-lightbox-next" data-lightbox-next aria-label="Next image" hidden>&#8250;</button>
        </div>
        <div class="media-lightbox-footer">
          <p id="media-lightbox-caption" class="media-lightbox-caption"></p>
          <div class="media-lightbox-meta">
            <a id="media-lightbox-source" class="media-lightbox-source" target="_blank" rel="noopener noreferrer" hidden></a>
            <div id="media-lightbox-thumbs" class="media-lightbox-thumbs" role="group" aria-label="Select image" hidden></div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(dlg);

    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) {
        dlg.close();
        return;
      }
      if (!e.target || typeof e.target.closest !== 'function') return;
      if (e.target.closest('[data-lightbox-close]')) {
        dlg.close();
        return;
      }
      if (e.target.closest('[data-lightbox-prev]')) {
        stepMediaLightbox(-1);
        return;
      }
      if (e.target.closest('[data-lightbox-next]')) {
        stepMediaLightbox(1);
        return;
      }
      const jumpBtn = e.target.closest('[data-lightbox-jump]');
      if (jumpBtn) {
        const jumpIdx = Number(jumpBtn.dataset.lightboxJump);
        if (Number.isInteger(jumpIdx)) {
          lightboxState.index = jumpIdx;
          renderMediaLightboxSlide();
        }
      }
    });

    dlg.addEventListener('keydown', (e) => {
      if (lightboxState.images.length > 1) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          stepMediaLightbox(-1);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          stepMediaLightbox(1);
          return;
        }
      }
      if (
        e.key === 'Escape' ||
        e.key === '/' ||
        e.key === 'Tab' ||
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')
      ) {
        e.stopPropagation();
      }
    });

    dlg.addEventListener('close', () => {
      const imgEl = dlg.querySelector('#media-lightbox-img');
      if (imgEl) imgEl.removeAttribute('src');
      const prevOpener = lightboxState.opener;
      lightboxState.opener = null;
      if (prevOpener && prevOpener.isConnected && typeof prevOpener.focus === 'function') {
        prevOpener.focus({ preventScroll: true });
      }
    });

    mediaLightboxEl = dlg;
    return dlg;
  }

  function renderMediaLightboxSlide() {
    const dlg = ensureMediaLightbox();
    const imgs = lightboxState.images;
    if (!imgs.length) return;
    const total = imgs.length;
    const curIdx = ((lightboxState.index % total) + total) % total;
    lightboxState.index = curIdx;
    const img = imgs[curIdx];

    const entityTitle = getMediaEntityTitle(lightboxState.section, lightboxState.id);
    const titleEl = dlg.querySelector('#media-lightbox-title');
    const badgesEl = dlg.querySelector('#media-lightbox-badges');
    const stageEl = dlg.querySelector('#media-lightbox-stage');
    const figEl = dlg.querySelector('#media-lightbox-figure');
    const imgEl = dlg.querySelector('#media-lightbox-img');
    const capEl = dlg.querySelector('#media-lightbox-caption');
    const srcEl = dlg.querySelector('#media-lightbox-source');
    const prevBtn = dlg.querySelector('[data-lightbox-prev]');
    const nextBtn = dlg.querySelector('[data-lightbox-next]');
    const thumbsEl = dlg.querySelector('#media-lightbox-thumbs');

    const titleText = entityTitle
      ? img.label && img.label.toLowerCase() !== entityTitle.toLowerCase()
        ? `${entityTitle} — ${img.label}`
        : entityTitle
      : img.label || img.alt || 'Archival Plate';
    if (titleEl) titleEl.textContent = titleText;

    if (badgesEl) {
      const badgeParts = [];
      if (img.game) badgeParts.push(renderMediaGameBadge(img.game));
      badgeParts.push(`<span class="badge badge-media-kind">${esc(getMediaKindLabel(img.kind))}</span>`);
      if (total > 1) {
        badgeParts.push(`<span class="badge-fmg">${curIdx + 1} / ${total}</span>`);
      }
      badgesEl.innerHTML = badgeParts.join('');
    }

    if (stageEl) stageEl.classList.toggle('is-single', total <= 1);
    const isCompactSpecimen =
      img.kind === 'icon' ||
      (img.kind === 'emblem' &&
        Number(img.width) > 0 &&
        Number(img.height) > 0 &&
        Number(img.width) <= 260 &&
        Number(img.height) <= 260);
    if (figEl) figEl.classList.toggle('is-icon', Boolean(isCompactSpecimen));
    if (imgEl) {
      imgEl.src = img.file;
      imgEl.alt = img.alt || titleText;
      const w = Number(img.width);
      const h = Number(img.height);
      if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
        imgEl.width = Math.round(w);
        imgEl.height = Math.round(h);
      } else {
        imgEl.removeAttribute('width');
        imgEl.removeAttribute('height');
      }
    }

    const capText = (img.caption || img.alt || '').trim();
    if (capEl) {
      capEl.textContent = capText;
      capEl.hidden = !capText;
    }

    const href = safeExternalUrl(img.source_url);
    if (srcEl) {
      if (href) {
        srcEl.href = href;
        srcEl.textContent = `Source: ${img.source_name || 'External Archive'} \u2197`;
        srcEl.hidden = false;
      } else {
        srcEl.removeAttribute('href');
        srcEl.textContent = '';
        srcEl.hidden = true;
      }
    }

    if (prevBtn) prevBtn.hidden = total <= 1;
    if (nextBtn) nextBtn.hidden = total <= 1;

    if (thumbsEl) {
      if (total > 1) {
        thumbsEl.hidden = false;
        thumbsEl.innerHTML = imgs
          .map(
            (im, i) => `
            <button type="button" class="media-lightbox-thumb${i === curIdx ? ' is-active' : ''}" data-lightbox-jump="${i}" aria-pressed="${i === curIdx ? 'true' : 'false'}">${esc(im.label || im.game || `View ${i + 1}`)}</button>
          `
          )
          .join('');
      } else {
        thumbsEl.hidden = true;
        thumbsEl.replaceChildren();
      }
    }
  }

  function stepMediaLightbox(delta) {
    if (lightboxState.images.length <= 1) return;
    lightboxState.index = (lightboxState.index + delta + lightboxState.images.length) % lightboxState.images.length;
    renderMediaLightboxSlide();
  }

  function openMediaLightbox(section, id, startIndex = 0, triggerOpener = document.activeElement) {
    const imgs = getMedia(section, id);
    if (!imgs.length) return;
    const dlg = ensureMediaLightbox();
    lightboxState.section = section;
    lightboxState.id = id;
    lightboxState.images = imgs;
    lightboxState.index = Math.max(0, Math.min(imgs.length - 1, Number(startIndex) || 0));
    lightboxState.opener = triggerOpener || null;
    renderMediaLightboxSlide();
    if (!dlg.open) dlg.showModal();
    dlg.querySelector('[data-lightbox-close]')?.focus({ preventScroll: true });
  }

  function switchMediaInPlace(switcherEl, targetIdx) {
    const section = switcherEl.dataset.mediaSwitcher;
    const id = switcherEl.dataset.entityId;
    const imgs = getMedia(section, id);
    if (!imgs.length || targetIdx < 0 || targetIdx >= imgs.length) return;
    const img = imgs[targetIdx];

    if (section === 'characters') {
      const trigger = switcherEl.querySelector('.dossier-portrait-trigger');
      const imgEl = switcherEl.querySelector('.dossier-portrait-img');
      const emblemPill = switcherEl.querySelector('.media-emblem-pill');
      const labelEl = switcherEl.querySelector('.dossier-portrait-label');
      const capEl = switcherEl.querySelector('.dossier-portrait-captext');
      const entityName = getMediaEntityTitle('characters', id);
      if (imgEl) {
        imgEl.src = img.file;
        imgEl.alt = img.alt || entityName;
        imgEl.style.objectPosition = safeObjectPosition(img.position, '50% 20%');
        const w = Number(img.width);
        const h = Number(img.height);
        if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
          imgEl.width = Math.round(w);
          imgEl.height = Math.round(h);
        } else {
          imgEl.removeAttribute('width');
          imgEl.removeAttribute('height');
        }
      }
      if (trigger) {
        trigger.dataset.lightboxIndex = String(targetIdx);
        trigger.classList.toggle('is-emblem', img.kind === 'emblem');
        trigger.setAttribute('aria-label', `Inspect full image: ${img.alt || entityName}`);
      }
      if (emblemPill) emblemPill.hidden = img.kind !== 'emblem';
      const { label, cap } = getPortraitCaptionParts(img);
      if (labelEl) {
        labelEl.textContent = label;
        labelEl.hidden = !label;
      }
      if (capEl) {
        capEl.textContent = cap;
        capEl.hidden = !cap;
      }
      switcherEl.querySelectorAll('.dossier-thumb-btn').forEach((btn) => {
        const isActive = Number(btn.dataset.switchMediaIndex) === targetIdx;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
      });
    } else if (section === 'places') {
      const trigger = switcherEl.querySelector('.region-vista-trigger');
      const imgEl = switcherEl.querySelector('.region-vista-img');
      const capEl = switcherEl.querySelector('.region-vista-caption');
      const entityName = getMediaEntityTitle('places', id);
      if (imgEl) {
        imgEl.src = img.file;
        imgEl.alt = img.alt || entityName;
        imgEl.style.objectPosition = safeObjectPosition(img.position, '50% 45%');
        const w = Number(img.width);
        const h = Number(img.height);
        if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
          imgEl.width = Math.round(w);
          imgEl.height = Math.round(h);
        } else {
          imgEl.removeAttribute('width');
          imgEl.removeAttribute('height');
        }
      }
      if (trigger) {
        trigger.dataset.lightboxIndex = String(targetIdx);
        trigger.setAttribute('aria-label', `Inspect full vista: ${img.alt || entityName}`);
      }
      if (capEl) {
        capEl.textContent = img.label || img.caption || entityName;
      }
      switcherEl.querySelectorAll('.region-vista-pill').forEach((btn) => {
        const isActive = Number(btn.dataset.switchMediaIndex) === targetIdx;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', String(isActive));
      });
    }
  }

  function renderItemCardHtml(it, opts = {}) {
    const query = opts.query || '';
    const qFold = fold(query.trim());
    const icon = getMedia('items', it.id)[0] || null;
    const footerRight = opts.footerRight || 'Inspect →';
    const headMeta = `
      <div class="card-badges">
        ${dlcBadge(it.dlc)}
        <span class="badge badge-cat">${esc(it.category)}</span>
        <span class="badge-fmg">#${esc(it.fmg_id)}</span>
      </div>
      <h3 class="card-title">${qFold ? highlightText(it.name, query) : esc(it.name)}</h3>
      ${it.info ? `<div class="card-subtitle">${esc(it.info)}</div>` : ''}
    `;
    return `
      <article class="codex-card${icon ? ' has-item-icon' : ''}" data-open-item="${esc(it.id)}">
        ${
          icon
            ? `<div class="item-card-head">
                 <img class="item-card-icon" src="${esc(icon.file)}" alt="${esc(icon.alt || it.name)}" loading="lazy" decoding="async"${mediaDimsAttrs(icon)} />
                 <div class="item-card-head-text">${headMeta}</div>
               </div>`
            : headMeta
        }
        <p class="card-excerpt">${qFold ? extractSnippet(it.caption, query, 210) : esc(it.caption || it.info)}</p>
        <div class="card-footer">
          <span>${esc(it.subcategory || it.category)}</span>
          <span>${footerRight}</span>
        </div>
      </article>
    `;
  }

  // ==========================================================================
  // INDEXING & SEARCH ENGINE INITIALIZATION
  // ==========================================================================

  function buildIndexes() {
    // 1. Characters
    for (const ch of CHARACTERS_BUNDLE.characters || []) {
      CHAR_BY_ID.set(ch.id, ch);
      CHAR_BY_NAME_FOLD.set(fold(ch.name), ch);
      const shortName = ch.name.split(',')[0].trim();
      if (!CHAR_BY_NAME_FOLD.has(fold(shortName))) {
        CHAR_BY_NAME_FOLD.set(fold(shortName), ch);
      }
      for (const al of ch.aliases || []) {
        if (!CHAR_BY_NAME_FOLD.has(fold(al))) {
          CHAR_BY_NAME_FOLD.set(fold(al), ch);
        }
      }

      const bioText = (ch.biography || []).map((b) => `${b.heading}: ${b.body}`).join('\n');
      const quoteText = (ch.iconic_quotes || []).map((q) => `"${q.quote}"`).join(' ');
      const rawBody = [ch.summary, ch.lineage, bioText, ch.quest_or_encounter, quoteText].filter(Boolean).join('\n');
      const sub = [ch.category, ...(ch.aliases || []).slice(0, 3)].filter(Boolean).join(' • ');

      SEARCH_DOCS.push({
        type: 'Characters',
        dlc: ch.dlc || 'Base Game',
        subcat: ch.category || 'Characters',
        speakerId: '',
        fmgStr: '',
        title: ch.name,
        sub,
        rawBody,
        idFold: fold(ch.id),
        titleFold: fold(ch.name),
        aliasFold: fold((ch.aliases || []).join(' • ')),
        subFold: fold(sub + ' ' + (ch.affiliations || []).join(' ')),
        bodyFold: fold(rawBody),
        action: { kind: 'route', hash: `#characters/${ch.id}` }
      });
    }

    // 2. Items & Loading Screens
    for (const it of ITEMS_BUNDLE.items || []) {
      ITEM_BY_ID.set(it.id, it);
      const nf = fold(it.name);
      if (ITEM_BY_NAME_FOLD.has(nf)) duplicateItems.add(nf);
      else ITEM_BY_NAME_FOLD.set(nf, it);
      if (!ITEMS_BY_NAME_FOLD.has(nf)) ITEMS_BY_NAME_FOLD.set(nf, []);
      ITEMS_BY_NAME_FOLD.get(nf).push(it);
      const rawBody = [it.info, it.caption].filter(Boolean).join('\n\n');
      const sub = `${it.category}${it.subcategory && it.subcategory !== it.category ? ' • ' + it.subcategory : ''}`;
      const fmgStr = String(it.fmg_id || '');

      SEARCH_DOCS.push({
        type: 'Items',
        dlc: it.dlc || 'Base Game',
        subcat: it.category || 'Items',
        speakerId: '',
        fmgStr,
        title: it.name,
        sub,
        rawBody,
        idFold: fold(it.id),
        titleFold: nf,
        aliasFold: '',
        subFold: fold(sub),
        bodyFold: fold(rawBody),
        action: { kind: 'item', itemId: it.id }
      });
    }

    for (const ls of ITEMS_BUNDLE.loading_screens || []) {
      SEARCH_DOCS.push({
        type: 'Items',
        dlc: ls.dlc || 'Base Game',
        subcat: 'Loading Screens',
        speakerId: '',
        fmgStr: ls.id,
        title: ls.title,
        sub: 'Loading Screen Lore',
        rawBody: ls.text,
        idFold: fold(ls.id),
        titleFold: fold(ls.title),
        aliasFold: '',
        subFold: 'loading screen lore',
        bodyFold: fold(ls.text),
        action: { kind: 'loading', loadObj: ls }
      });
    }

    // 3. Dialogue Speakers & Text records
    for (const sp of DIALOGUE_BUNDLE.speakers || []) {
      SPEAKER_BY_ID.set(sp.speaker_id, sp);
      SPEAKER_BY_NAME_FOLD.set(fold(sp.name), sp);
      for (const sec of sp.sections || []) {
          for (const ln of sec.lines || []) {
            const fmgStr = String(ln.fmg_id ?? '');
          const title = `${sp.name}`;
          const sub = `${sec.context}${fmgStr ? ' • FMG #' + fmgStr : ''}`;
          SEARCH_DOCS.push({
            type: 'Dialogue', cut: !!ln.cut,
            dlc: sp.dlc || 'Base Game',
            subcat: sp.name,
            speakerId: sp.speaker_id,
            fmgStr,
            title,
            sub,
            rawBody: ln.text,
            idFold: fold(sp.speaker_id),
            titleFold: fold(sp.name),
            aliasFold: fold(sp.title || ''),
            subFold: fold(sec.context + ' ' + sp.region),
            bodyFold: fold(ln.text),
            action: { kind: 'route', hash: `#dialogue/${sp.speaker_id}/${fmgStr}` }
          });
        }
      }
    }

    // 4. Story Eras, Chapters & Mysteries
    for (const era of STORY.eras || []) {
      for (const ch of era.chapters || []) {
        const citeText = (ch.citations || []).map((c) => `${c.source}: ${c.quote}`).join(' ');
        const rawBody = `${ch.content}\n${citeText}`;
        const sub = `${era.era_label}: ${era.title}`;
        SEARCH_DOCS.push({
          type: 'Story',
          dlc: ch.dlc || era.dlc || 'Both',
          subcat: era.era_label,
          speakerId: '',
          fmgStr: '',
          title: ch.title,
          sub,
          rawBody,
          idFold: fold(ch.id),
          titleFold: fold(ch.title),
          aliasFold: fold((ch.key_figures || []).join(' ')),
          subFold: fold(sub),
          bodyFold: fold(rawBody),
          action: { kind: 'route', hash: `#story/${era.id}/${ch.id}` }
        });
      }
    }

    for (const myst of STORY.mysteries_resolved || []) {
      MYSTERY_BY_ID.set(myst.id, myst);
      const rawBody = [myst.answer_short, myst.source_note, myst.reading, myst.content].join('\n');
      SEARCH_DOCS.push({
        type: 'Story',
        dlc: myst.dlc || 'Both',
        subcat: 'Mysteries',
        speakerId: '',
        fmgStr: '',
        title: myst.title,
        sub: myst.evidence,
        rawBody,
        idFold: fold(myst.id),
        titleFold: fold(myst.title),
        aliasFold: fold((myst.key_figures || []).join(' ')),
        subFold: fold(myst.evidence),
        bodyFold: fold(rawBody),
        action: { kind: 'route', hash: `#mysteries/${myst.id}` }
      });
    }

    // 5. Endings
    for (const end of ENDINGS_BUNDLE.endings || []) {
      ENDING_BY_ID.set(end.id, end);
      const trText = (end.verbatim_transcript || []).map((t) => `${t.speaker}: ${t.line}`).join('\n');
      const rawBody = [end.summary, (end.unlock_steps || []).join(' '), trText, end.translation_and_lore_analysis]
        .filter(Boolean)
        .join('\n');
      const sub = `${end.type}${end.patron_or_architect ? ' • ' + end.patron_or_architect : ''}`;
      SEARCH_DOCS.push({
        type: 'Endings',
        dlc: end.dlc || 'Base Game',
        subcat: end.type || 'Endings',
        speakerId: '',
        fmgStr: '',
        title: end.name,
        sub,
        rawBody,
        idFold: fold(end.id),
        titleFold: fold(end.name),
        aliasFold: fold(end.patron_or_architect || ''),
        subFold: fold(sub + ' ' + end.mending_item),
        bodyFold: fold(rawBody),
        action: { kind: 'route', hash: `#endings/${end.id}` }
      });
    }

    // 6. World: Outer Gods, Factions, Regions
    for (const g of WORLD.outer_gods_and_divine_forces || []) {
      GOD_BY_ID.set(g.id, g);
      const rawBody = `${g.domain}\n${g.deep_lore}\n${(g.champions_and_vassals || []).join(', ')}`;
      SEARCH_DOCS.push({
        type: 'World & Factions',
        dlc: g.dlc || 'Both',
        subcat: 'Outer Gods & Divine Forces',
        speakerId: '',
        fmgStr: '',
        title: g.name,
        sub: `Outer God / Cosmic Force • ${g.domain}`,
        rawBody,
        idFold: fold(g.id),
        titleFold: fold(g.name),
        aliasFold: '',
        subFold: fold(g.domain),
        bodyFold: fold(rawBody),
        action: { kind: 'god', godId: g.id }
      });
    }

    for (const f of WORLD.factions_and_orders || []) {
      FACTION_BY_ID.set(f.id, f);
      const rawBody = `${f.ideology}\n\n${f.history}`;
      SEARCH_DOCS.push({
        type: 'World & Factions',
        dlc: f.dlc || 'Base Game',
        subcat: 'Factions & Orders',
        speakerId: '',
        fmgStr: '',
        title: f.name,
        sub: `Faction & Order${f.headquarters ? ' • ' + f.headquarters : ''}`,
        rawBody,
        idFold: fold(f.id),
        titleFold: fold(f.name),
        aliasFold: fold((f.leaders || []).join(' ')),
        subFold: fold(f.headquarters),
        bodyFold: fold(rawBody),
        action: { kind: 'route', hash: `#world/factions/${f.id}` }
      });
    }

    for (const r of WORLD.regions || []) {
      REGION_BY_ID.set(r.id, r);
      const subLore = (r.subregions || []).map((s) => `${s.name}: ${s.lore}`).join('\n');
      const rawBody = `${r.overview}\n${subLore}`;
      SEARCH_DOCS.push({
        type: 'World & Factions',
        dlc: r.dlc || 'Base Game',
        subcat: 'Regions',
        speakerId: '',
        fmgStr: '',
        title: r.name,
        sub: 'Geographic Region',
        rawBody,
        idFold: fold(r.id),
        titleFold: fold(r.name),
        aliasFold: '',
        subFold: fold((r.key_bosses_and_npcs || []).join(' ')),
        bodyFold: fold(rawBody),
        action: { kind: 'route', hash: `#world/regions/${r.id}` }
      });
    }

    // Initialize default Story Era & Dialogue Speaker
    if (STORY.eras && STORY.eras.length > 0) {
      state.storyEraId = STORY.eras[0].id;
    }
    if (DIALOGUE_BUNDLE.speakers && DIALOGUE_BUNDLE.speakers.length > 0) {
      state.dialogueFilter.speakerId = DIALOGUE_BUNDLE.speakers[0].speaker_id;
    }
  }

  function populateSidebarBadges() {
    const c = (XREF.meta && XREF.meta.counts) || {};
    const setBadge = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setBadge('badge-eras', `${(STORY.eras || []).length || 7} Eras`);
    setBadge('badge-mysteries', fmtNum((STORY.mysteries_resolved || []).length));
    setBadge('badge-endings', fmtNum((ENDINGS_BUNDLE.endings || []).length));
    setBadge('badge-characters', fmtNum((CHARACTERS_BUNDLE.characters || []).length));
    setBadge('badge-lineage', fmtNum(((WORLD.lineage_graph || {}).nodes || []).length));
    const worldTotal =
      ((WORLD.outer_gods_and_divine_forces || []).length) +
      ((WORLD.factions_and_orders || []).length) +
      ((WORLD.regions || []).length);
    setBadge('badge-world', fmtNum(worldTotal));
    setBadge('badge-dialogue', fmtNum(c.dialogue_lines || (DIALOGUE_BUNDLE.meta && DIALOGUE_BUNDLE.meta.total_lines) || 0));
    setBadge('badge-items', fmtNum((c.items || (ITEMS_BUNDLE.items || []).length) + ((ITEMS_BUNDLE.loading_screens || []).length)));

    const metaEl = document.getElementById('sidebar-build-meta');
    if (metaEl) {
      metaEl.textContent = `${fmtNum((ITEMS_BUNDLE.items || []).length)} Items • ${fmtNum(
        (DIALOGUE_BUNDLE.meta && DIALOGUE_BUNDLE.meta.total_lines) || 0
      )} Text records`;
    }
  }

  // ==========================================================================
  // SUB-50MS FACETED SEARCH EXECUTION
  // ==========================================================================

  function runGlobalSearch(query, dlcFilter, subfilter) {
    const t0 = performance.now();
    const rawTrimmed = String(query || '').trim();
    const isExactQuoted = rawTrimmed.length >= 3 && rawTrimmed.startsWith('"') && rawTrimmed.endsWith('"');
    const cleanPhrase = fold(rawTrimmed.replace(/^"+|"+$/g, '').trim());
    const tokens = cleanPhrase
      .split(/\s+/)
      .map((t) => t.replace(/^[,.;:!?()[\]]+|[,.;:!?()[\]]+$/g, ''))
      .filter((t) => t.length >= 1);

    const facetCounts = {
      All: 0,
      Story: 0,
      Characters: 0,
      Endings: 0,
      Items: 0,
      Dialogue: 0,
      'World & Factions': 0
    };

    const cleanSlug = cleanPhrase.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const escapedRx = cleanPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wholeWordRx = cleanPhrase ? new RegExp(`(^|[^\\p{L}\\p{N}'])${escapedRx}([^\\p{L}\\p{N}']|$)`, 'u') : null;
    const matches = [];

    for (let i = 0; i < SEARCH_DOCS.length; i++) {
      const doc = SEARCH_DOCS[i];
      if (!matchesDlcFilter(doc.dlc, dlcFilter) || !includeLine(doc, state.searchFilter.cut)) continue;
      if (subfilter && subfilter !== 'All' && doc.subcat !== subfilter && doc.speakerId !== subfilter) continue;

      let score = 0;
      if (!cleanPhrase) {
        score = doc.type === 'Characters' ? 50 : doc.type === 'Story' ? 45 : doc.type === 'Endings' ? 40 : 20;
      } else if (doc.fmgStr && doc.fmgStr === cleanPhrase) {
        score = 3000;
      } else if (doc.type === 'Dialogue') {
        // For individual spoken lines, weight verbatim line text highest; speaker-name-only hits rank below primary dossiers/items
        const bodyHit = doc.bodyFold.indexOf(cleanPhrase) !== -1;
        const speakerHit = doc.titleFold.indexOf(cleanPhrase) !== -1;
        const subHit = doc.subFold.indexOf(cleanPhrase) !== -1;
        const aliasHit = doc.aliasFold && doc.aliasFold.indexOf(cleanPhrase) !== -1;

        if (bodyHit) {
          score += doc.bodyFold === cleanPhrase ? 1900 : 1450;
        }
        if (speakerHit) score += 320;
        if (aliasHit) score += 140;
        if (subHit) score += 110;

        if (!isExactQuoted && score === 0 && tokens.length > 0) {
          let allPresent = true;
          let bodyTokHits = 0;
          for (let k = 0; k < tokens.length; k++) {
            const tk = tokens[k];
            const inB = doc.bodyFold.indexOf(tk) !== -1;
            const inT = !inB && doc.titleFold.indexOf(tk) !== -1;
            const inS = !inB && !inT && doc.subFold.indexOf(tk) !== -1;
            if (!inB && !inT && !inS) {
              allPresent = false;
              break;
            }
            if (inB) bodyTokHits++;
          }
          if (allPresent) score = 60 + bodyTokHits * 35;
        }
      } else {
        // Primary Encyclopedic Entities: Primary title & ID strictly dominate any alias + sub + body sum
        const exactTitle = doc.titleFold === cleanPhrase;
        const exactId = cleanSlug && doc.idFold === cleanSlug;
        const prefixWord =
          doc.titleFold.startsWith(cleanPhrase + ' ') ||
          doc.titleFold.startsWith(cleanPhrase + ',') ||
          doc.titleFold.startsWith(cleanPhrase + ':');
        const prefixAny = doc.titleFold.startsWith(cleanPhrase);
        const titlePhraseHit = doc.titleFold.indexOf(cleanPhrase) !== -1;
        const aliasPhraseHit = doc.aliasFold && doc.aliasFold.indexOf(cleanPhrase) !== -1;
        const subPhraseHit = doc.subFold.indexOf(cleanPhrase) !== -1;
        const bodyPhraseHit = doc.bodyFold.indexOf(cleanPhrase) !== -1;

        if (exactTitle) {
          score += 2600;
        } else if (exactId) {
          score += 2450;
        } else if (prefixWord) {
          score += 2100 + Math.max(0, 50 - doc.titleFold.length);
        } else if (prefixAny) {
          score += 1850 + Math.max(0, 50 - doc.titleFold.length);
        } else if (titlePhraseHit) {
          const isWholeWord = wholeWordRx ? wholeWordRx.test(doc.titleFold) : false;
          score += (isWholeWord ? 1650 : 1350) + Math.max(0, 50 - doc.titleFold.length);
        }

        // Secondary additive bonuses (max sum = 240 + 130 + 100 = 470, strictly < 1350 so aliases never invert primary titles!)
        if (aliasPhraseHit) score += 240;
        if (subPhraseHit) score += 130;
        if (bodyPhraseHit) score += 100;

        if (!isExactQuoted && score === 0 && tokens.length > 0) {
          let allPresent = true;
          let titleTokHits = 0;
          for (let k = 0; k < tokens.length; k++) {
            const tk = tokens[k];
            const inTitle = doc.titleFold.indexOf(tk) !== -1;
            const inAlias = !inTitle && doc.aliasFold && doc.aliasFold.indexOf(tk) !== -1;
            const inSub = !inTitle && !inAlias && doc.subFold.indexOf(tk) !== -1;
            const inBody = !inTitle && !inAlias && !inSub && doc.bodyFold.indexOf(tk) !== -1;
            if (!inTitle && !inAlias && !inSub && !inBody) {
              allPresent = false;
              break;
            }
            if (inTitle) titleTokHits++;
          }
          if (allPresent) {
            score = 80 + titleTokHits * 90;
          }
        }
      }

      if (score > 0) {
        if (doc.type === 'Characters') score += 35;
        else if (doc.type === 'Endings') score += 28;
        else if (doc.type === 'Items') score += 25;
        else if (doc.type === 'Story') score += 22;
        else if (doc.type === 'World & Factions') score += 20;

        facetCounts.All++;
        if (facetCounts[doc.type] !== undefined) facetCounts[doc.type]++;
        matches.push({ doc, score });
      }
    }

    if (cleanPhrase) {
      matches.sort((a, b) => b.score - a.score);
    }

    const elapsedMs = performance.now() - t0;
    return { matches, facetCounts, elapsedMs };
  }

  // ==========================================================================
  // CITATION & ENTITY RESOLUTION + DETAIL DRAWER
  // ==========================================================================

  function resolveCharacterByName(name) {
    if (!name) return null;
    const rawTrim = String(name).trim();
    const noParens = rawTrim.split('(')[0].trim();
    const nf = fold(rawTrim);
    const nfBase = fold(noParens);

    if (CHAR_BY_ID.has(slugify(rawTrim))) return CHAR_BY_ID.get(slugify(rawTrim));
    if (CHAR_BY_ID.has(slugify(noParens))) return CHAR_BY_ID.get(slugify(noParens));
    if (CHAR_BY_NAME_FOLD.has(nf)) return CHAR_BY_NAME_FOLD.get(nf);
    if (nfBase && CHAR_BY_NAME_FOLD.has(nfBase)) return CHAR_BY_NAME_FOLD.get(nfBase);

    for (const ch of CHARACTERS_BUNDLE.characters || []) {
      const cf = fold(ch.name);
      if (cf.includes(nf) || nf.includes(cf) || (nfBase.length >= 4 && (cf.includes(nfBase) || nfBase.includes(cf)))) {
        return ch;
      }
      for (const al of ch.aliases || []) {
        const af = fold(al);
        if (af && af.length >= 4 && (af.includes(nf) || nf.includes(af) || (nfBase.length >= 4 && (af.includes(nfBase) || nfBase.includes(af))))) {
          return ch;
        }
      }
    }
    return null;
  }

  function resolveItemByName(name) {
    const key = fold(name).trim();
    if (!key) return null;
    const result = ITEM_BY_NAME_FOLD.get(key);
    return result && !duplicateItems.has(key) ? result : null;
  }

  const duplicateItems = new Set();
  const loadingById = new Map(ITEMS_BUNDLE.loading_screens.map(ls => [ls.id, ls]));
  let opener, underlay, pendingItem;
  function trapFocus(ev, container) {
    if (ev.key !== 'Tab') return;
    const controls = [...container.querySelectorAll('a[href],button:not([disabled]),input,summary,select,textarea,[tabindex="0"]')]
      .filter(el => el.getClientRects().length && !el.closest('[inert]'));
    if (!controls.length) return;
    const first = controls[0], last = controls[controls.length - 1];
    if (!container.contains(document.activeElement) || document.activeElement === (ev.shiftKey ? first : last)) {
      ev.preventDefault();
      (ev.shiftKey ? last : first).focus();
    }
  }

  function openDrawer(kickerText, innerHtml) {
    const backdrop = document.getElementById('drawer-backdrop');
    const drawer = document.getElementById('detail-drawer');
    const kicker = document.getElementById('drawer-kicker');
    const body = document.getElementById('drawer-body');
    if (!drawer || !body) return;
    if (drawer.classList.contains('hidden')) opener = document.activeElement;
    if (kicker) kicker.textContent = kickerText || 'Primary Source';
    body.innerHTML = innerHtml;
    body.scrollTop = 0;
    backdrop.classList.remove('hidden');
    drawer.classList.remove('hidden');
    updateDrawerFocus();
  }

  function updateDrawerFocus() {
    const drawer = document.getElementById('detail-drawer');
    const visible = !drawer.matches('.hidden,.ar-hidden');
    document.getElementById('codex-shell').inert = visible;
    document.body.classList.toggle('drawer-open', visible);
    if (visible && !drawer.contains(document.activeElement) && !document.querySelector('dialog[open]')) {
      document.getElementById('drawer-close-btn').focus({preventScroll:true});
    }
  }

  function closeDrawer() {
    const drawer = document.getElementById('detail-drawer');
    if (drawer.classList.contains('hidden')) return;
    document.getElementById('drawer-backdrop').classList.add('hidden');
    drawer.classList.add('hidden');
    document.getElementById('drawer-body').replaceChildren();
    document.getElementById('codex-shell').inert = false;
    document.body.classList.remove('drawer-open');
    if (opener?.isConnected) opener.focus({preventScroll:true});
    opener = null;
  }

  function dismissDrawer() {
    if (underlay) {
      history.back();
    } else {
      closeDrawer();
      if (state.route === 'items' && (ITEM_BY_ID.has(state.params[0]) || loadingById.has(state.params[0]))) {
        history.replaceState(null, '', '#items');
        handleRouteChange();
        document.getElementById('codex-main').focus();
      }
    }
  }

  function copyLink(path) {
    return new URL(path, location.href).href;
  }

  function itemLink(id) {
    return `#items/${encodeURIComponent(id)}`;
  }

  function showItem(id, quote = '') {
    const dest = itemLink(id);
    pendingItem = { dest, quote, from: location.hash || '#overview', y: window.scrollY, title: document.title };
    location.hash = dest;
  }

  function openItemDrawer(itemId, highlightQuote) {
    const it = ITEM_BY_ID.get(itemId);
    if (!it) return;
    const siblings = ITEMS_BY_NAME_FOLD.get(fold(it.name)) || [it];
    const linkedChars = (XREF.item_to_chars && XREF.item_to_chars[it.id]) || [];
    const charChips = linkedChars
      .map((cid) => CHAR_BY_ID.get(cid))
      .filter(Boolean)
      .map(
        (ch) =>
          `<button type="button" class="entity-chip" data-nav-hash="#characters/${esc(ch.id)}">${esc(ch.name)}</button>`
      )
      .join('');

    const citationString = `Elden Ring · ${it.name} (${it.category}, ${it.dlc}) [FMG #${it.fmg_id}] ${(it.caption || it.info).replace(/\s+/g, ' ')}\n${copyLink(itemLink(itemId))}`;
    const captionHtml = highlightQuote ? highlightText(it.caption || it.info, highlightQuote) : esc(it.caption || 'No extended lore caption.');

    const primaryItemIcon = getMedia('items', it.id)[0] || null;
    const itemHeaderHtml = `
      <div class="card-badges">
        ${dlcBadge(it.dlc)}
        <span class="badge badge-cat">${esc(it.category)}</span>
        ${it.subcategory && it.subcategory !== it.category ? `<span class="badge badge-cat">${esc(it.subcategory)}</span>` : ''}
        <span class="badge-fmg">FMG #${esc(it.fmg_id)}</span>
      </div>
      <header data-archive-item="${esc(it.id)}"><h2 class="drawer-title" id="drawer-title">${esc(it.name)}</h2></header>
      ${it.info ? `<p class="drawer-info-line">${esc(it.info)}</p>` : ''}
    `;

    let siblingSwitcherHtml = '';
    if (siblings.length > 1) {
      const anySibIcon = siblings.some((sib) => getMedia('items', sib.id).length > 0);
      const sibTag = (sib, idx) => {
        const distinctCat = siblings.some((s) => s.category !== sib.category);
        if (distinctCat) return `#${idx + 1}: ${sib.category}`;
        return `#${idx + 1}: FMG #${sib.fmg_id}`;
      };
      siblingSwitcherHtml = `
        <div class="variant-switcher">
          <div class="variant-switcher-label">Distinct FMG Records Named “${esc(it.name)}” (${siblings.length})</div>
          ${
            anySibIcon
              ? `<div class="variant-sibling-grid">
                   ${siblings
                     .map((sib, i) => {
                       const sibIcon = getMedia('items', sib.id)[0] || null;
                       return `
                         <div class="variant-sibling-card${sib.id === it.id ? ' is-active' : ''}">
                           ${
                             sibIcon
                               ? `<button type="button" class="compare-item-icon" data-lightbox-section="items" data-lightbox-id="${esc(sib.id)}" data-lightbox-index="0" aria-label="Inspect icon for ${esc(sib.name)} (#${i + 1})">
                                    <img src="${esc(sibIcon.file)}" alt="${esc(sibIcon.alt || sib.name)}" loading="lazy" decoding="async"${mediaDimsAttrs(sibIcon)} />
                                    <span class="media-expand-hint" aria-hidden="true">&#10530;</span>
                                  </button>`
                               : ''
                           }
                           <button type="button" class="filter-pill variant-sibling-btn${sib.id === it.id ? ' active' : ''}" data-drawer-sibling-id="${esc(sib.id)}" aria-pressed="${sib.id === it.id ? 'true' : 'false'}">
                             ${esc(sibTag(sib, i))}
                           </button>
                         </div>`;
                     })
                     .join('')}
                 </div>`
              : `<div class="filter-pills">
                   ${siblings
                     .map(
                       (sib, i) => `
                       <button type="button" class="filter-pill${sib.id === it.id ? ' active' : ''}" data-drawer-sibling-id="${esc(sib.id)}" aria-pressed="${sib.id === it.id ? 'true' : 'false'}">
                         ${esc(sibTag(sib, i))}
                       </button>`
                     )
                     .join('')}
                 </div>`
          }
        </div>
      `;
    }

    openDrawer(
      `Verbatim Item Record • ${it.category}`,
      `
        ${
          primaryItemIcon
            ? `<div class="drawer-item-head">
                 <button type="button" class="drawer-item-specimen" data-lightbox-section="items" data-lightbox-id="${esc(it.id)}" data-lightbox-index="0" aria-label="Inspect full icon: ${esc(primaryItemIcon.alt || it.name)}">
                   <img src="${esc(primaryItemIcon.file)}" alt="${esc(primaryItemIcon.alt || it.name)}" loading="eager" decoding="async"${mediaDimsAttrs(primaryItemIcon)} />
                   <span class="media-expand-hint" aria-hidden="true">&#10530;</span>
                 </button>
                 <div class="drawer-item-head-info">
                   ${itemHeaderHtml}
                 </div>
               </div>`
            : itemHeaderHtml
        }
        ${siblingSwitcherHtml}
        <div class="verbatim-caption-box">${captionHtml}</div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:20px;">
          <button type="button" class="btn-outline" id="drawer-copy-citation">
            <svg width="15" height="15"><use href="#icon-copy"></use></svg>
            Copy Formatted Citation
          </button>
        </div>
        ${
          charChips
            ? `<div class="citations-box">
                 <div class="chips-label">Linked Character Dossiers (${linkedChars.length})</div>
                 <div class="chips-row">${charChips}</div>
               </div>`
            : ''
        }
      `
    );

    const copyBtn = document.getElementById('drawer-copy-citation');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => copyText(citationString));
    }
    const bodyEl = document.getElementById('drawer-body');
    if (bodyEl) {
      bodyEl.querySelectorAll('[data-drawer-sibling-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextId = btn.dataset.drawerSiblingId;
          if (!nextId || nextId === it.id) return;
          const nextHash = itemLink(nextId);
          history.replaceState(history.state, '', nextHash);
          if (underlay) underlay.dest = nextHash;
          else if (state.route === 'items') state.params = [nextId];
          const nextItem = ITEM_BY_ID.get(nextId);
          if (nextItem) document.title = nextItem.name + ' — ' + baseTitle;
          openItemDrawer(nextId, highlightQuote);
        });
      });
    }
  }

  function openLoadingScreenDrawer(ls) {
    const ldIcon = getMedia('items', ls.id)[0] || null;
    const ldHeaderHtml = `
      <div class="card-badges">
        ${dlcBadge(ls.dlc)}
        <span class="badge badge-cat">Loading Screen</span>
      </div>
      <header data-archive-item="${esc(ls.id)}"><h2 class="drawer-title" id="drawer-title">${esc(ls.title)}</h2></header>
    `;
    openDrawer(
      'Loading Screen Lore Entry',
      `
        ${
          ldIcon
            ? `<div class="drawer-item-head">
                 <button type="button" class="drawer-item-specimen" data-lightbox-section="items" data-lightbox-id="${esc(ls.id)}" data-lightbox-index="0" aria-label="Inspect full image: ${esc(ldIcon.alt || ls.title)}">
                   <img src="${esc(ldIcon.file)}" alt="${esc(ldIcon.alt || ls.title)}" loading="eager" decoding="async"${mediaDimsAttrs(ldIcon)} />
                   <span class="media-expand-hint" aria-hidden="true">&#10530;</span>
                 </button>
                 <div class="drawer-item-head-info">
                   ${ldHeaderHtml}
                 </div>
               </div>`
            : ldHeaderHtml
        }
        <div class="verbatim-caption-box">${esc(ls.text)}</div>
      `
    );
  }

  function openGodDrawer(godId) {
    const g = GOD_BY_ID.get(godId);
    if (!g) return;
    openDrawer(
      'Outer God / Cosmic Force',
      `
        <div class="card-badges">
          ${dlcBadge(g.dlc)}
          <span class="badge badge-cat">${esc(g.domain)}</span>
        </div>
        <h2 class="drawer-title" id="drawer-title">${esc(g.name)}</h2>
        <div class="prose-body" style="margin:14px 0 18px;">${renderParagraphs(g.deep_lore)}</div>
        ${
          (g.champions_and_vassals || []).length
            ? `<div class="citations-box">
                 <div class="chips-label">Champions, Emissaries &amp; Vassals</div>
                 <div class="chips-row">${g.champions_and_vassals
                   .map((v) => `<button type="button" class="entity-chip" data-entity-name="${esc(v)}">${esc(v)}</button>`)
                   .join('')}</div>
               </div>`
            : ''
        }
        ${renderCitationsBlock(g.citations)}
      `
    );
  }

  function linePath(speaker, line) {
    return `#dialogue/${encodeURIComponent(speaker)}/${line}`;
  }

  function cutBadge(line) {
    return line.cut ? '<span class="badge badge-cut">Unused / draft</span> ' : '';
  }

  function copyLine(sp, sec, ln) {
    const credit = `Elden Ring · ${sp.name} · ${sec.context} · FMG ${ln.fmg_id}${ln.cut ? ' (unused / draft)' : ''}`;
    return esc(`${credit}\n“${ln.text}”\n${copyLink(linePath(sp.speaker_id, ln.fmg_id))}`);
  }

  function openCitationDrawer(btn) {
    const {citeType, citeSource, citeQuote, citeItem, citeSpeaker, citeLines} = btn.dataset;
    if (citeType === 'item') {
      const it = citeItem ? ITEM_BY_ID.get(citeItem) : resolveItemByName(citeSource);
      if (it) return showItem(it.id, citeQuote);
    }
    const speaker = SPEAKER_BY_ID.get(citeSpeaker);
    const ids = (citeLines || '').split(',').filter(Boolean);
    const scene = speaker?.sections.find(s => s.lines.some(l => String(l.fmg_id) === ids[0]));
    if (!scene) {
      openDrawer('Source lookup', `<h2 class="drawer-title" id="drawer-title">${esc(citeSource)}</h2>
        <p>This name has no unique record. Compare the matching entries before citing it.</p>
        <button class="btn-outline" data-search-jump="${esc(citeSource)}">Search this name</button>`);
      return;
    }
    const selected = scene.lines.filter(ln => ids.includes(String(ln.fmg_id)));
    const link = linePath(citeSpeaker, ids[0]);
    openDrawer('Dialogue source', `
      <h2 class="drawer-title" id="drawer-title">${esc(speaker.name)}</h2>
      <p>${esc(scene.context)}</p>
      <div class="dialogue-section-box">
        ${selected.map(ln => `<div class="dialogue-line-row" data-archive-line="${ln.fmg_id}" data-archive-speaker="${esc(citeSpeaker)}">
          <a class="badge-fmg" href="${linePath(citeSpeaker, ln.fmg_id)}">#${ln.fmg_id}</a>
          <div class="dialogue-line-text">${cutBadge(ln)}${esc(ln.text)}</div>
          <button class="copy-mini-btn" data-copy-line="${copyLine(speaker, scene, ln)}">Copy</button>
        </div>`).join('')}
      </div>
      <div class="hero-actions">
        <a class="btn-gold" data-nav-hash="${link}" href="${link}">Read in context</a>
        <button class="btn-outline" data-copy-link="${link}">Copy link</button>
      </div>`);
  }

  function handleEntityChipClick(rawName) {
    const clean = String(rawName || '').split('(')[0].trim();
    const ch = resolveCharacterByName(clean) || resolveCharacterByName(rawName);
    if (ch) {
      closeDrawer();
      window.location.hash = `#characters/${ch.id}`;
      return;
    }
    const it = resolveItemByName(clean) || resolveItemByName(rawName);
    if (it) {
      showItem(it.id);
      return;
    }
    for (const g of WORLD.outer_gods_and_divine_forces || []) {
      if (fold(g.name).includes(fold(clean)) || fold(clean).includes(fold(g.name))) {
        openGodDrawer(g.id);
        return;
      }
    }
    closeDrawer();
    triggerGlobalSearch(clean);
  }

  function chapterWithSources(ch) {
    const paragraphs = ch.content.split(/\n{2,}/);
    const refs = paragraphs.map(() => []);
    for (const cite of ch.citations) {
      const phrase = fold(cite.quote.slice(0,32));
      let index = paragraphs.findIndex(p => fold(p).includes(phrase));
      if (index < 0) index = paragraphs.findIndex(p => fold(p).includes(fold(cite.source)));
      if (index < 0) index = paragraphs.length - 1;
      refs[index].push(cite);
    }
    return paragraphs.map((p,i) =>
      `<div class="prose-body">${renderParagraphs(p)}</div>${renderCitationsBlock(refs[i])}`
    ).join('');
  }

  function renderCitationsBlock(citations, keyFigures) {
    const figs = (keyFigures || []).filter(Boolean);
    const cites = (citations || []).filter((c) => c && c.source);
    if (!figs.length && !cites.length) return '';

    return `
      <div class="citations-box">
        ${
          figs.length
            ? `<div class="chips-row">
                 <span class="chips-label">Key Figures:</span>
                 ${figs
                   .map(
                     (f) => `<button type="button" class="entity-chip" data-entity-name="${esc(f)}">${esc(f)}</button>`
                   )
                   .join('')}
               </div>`
            : ''
        }
        ${
          cites.length
            ? `<div class="chips-row">
                 <span class="chips-label">Primary Citations:</span>
                 ${cites
                   .map(
                     (c) => `
                     <button
                       type="button"
                       class="cite-chip"
                       data-cite-item="${esc(c.item_id)}"
                       data-cite-speaker="${esc(c.speaker_id)}"
                       data-cite-lines="${esc(c.line_ids?.join(','))}"
                       data-cite-type="${esc(c.type || 'item')}"
                       data-cite-source="${esc(c.source)}"
                       data-cite-quote="${esc(c.quote || '')}"
                       title="${esc(c.quote ? c.source + ' — "' + c.quote + '"' : 'Inspect ' + c.source)}"
                     >
                       <span class="cite-chip-type">${esc(c.type || 'src')}</span>
                       <span>${esc(c.source)}${c.cut ? ' · Unused' : ''}</span>
                     </button>`
                   )
                   .join('')}
               </div>`
            : ''
        }
      </div>
    `;
  }

  // ==========================================================================
  // VIEW 1: OVERVIEW DASHBOARD (#overview)
  // ==========================================================================

  function renderOverview() {
    const counts = (XREF.meta && XREF.meta.counts) || {};
    const ov = STORY.overview || {};
    const totalItems = (ITEMS_BUNDLE.items || []).length;
    const totalLoading = (ITEMS_BUNDLE.loading_screens || []).length;
    const totalLines = (DIALOGUE_BUNDLE.meta && DIALOGUE_BUNDLE.meta.total_lines) || counts.dialogue_lines || 0;
    const totalSpeakers = (DIALOGUE_BUNDLE.speakers || []).length;
    const totalChars = (CHARACTERS_BUNDLE.characters || []).length;
    const totalEras = (STORY.eras || []).length;
    const totalChapters = (STORY.eras || []).reduce((acc, e) => acc + (e.chapters || []).length, 0);
    const totalMysteries = (STORY.mysteries_resolved || []).length;
    const totalEndings = (ENDINGS_BUNDLE.endings || []).length;
    const cleanEpigraph = String(ov.epigraph || '')
      .trim()
      .replace(/^[“"']+|[”"']+$/g, '');
    const fullIntro = String(
      ov.introduction ||
        'An exhaustive, 100% offline-capable historical encyclopedia uniting every chronological era, demigod and Tarnished biography, royal lineage bond, ending transcript, verbatim dialogue line, and full item description across Elden Ring and Shadow of the Erdtree.'
    ).trim();
    let heroLead = fullIntro;
    let extendedIntro = '';
    if (fullIntro.length > 420) {
      const cutIdx = fullIntro.indexOf('. ', 280);
      if (cutIdx !== -1 && cutIdx < 520) {
        heroLead = fullIntro.slice(0, cutIdx + 1);
        extendedIntro = fullIntro.slice(cutIdx + 1).trim();
      } else {
        const spaceIdx = fullIntro.lastIndexOf(' ', 410);
        heroLead = fullIntro.slice(0, spaceIdx > 200 ? spaceIdx : 400).trim() + '…';
        extendedIntro = fullIntro;
      }
    }

    const erasPreview = (STORY.eras || [])
      .map(
        (e) => `
        <div class="codex-card" data-nav-hash="#story/${esc(e.id)}">
          <div class="card-badges">
            <span class="badge badge-base">${esc(e.era_label)}</span>
            <span class="badge badge-cat">${(e.chapters || []).length} Chapters</span>
          </div>
          <h3 class="card-title">${esc(e.title)}</h3>
          ${e.subtitle ? `<div class="card-subtitle">${esc(e.subtitle)}</div>` : ''}
          <p class="card-excerpt">${esc(e.summary)}</p>
          <div class="card-footer">
            <span>Read Era Chronicle</span>
            <span>→</span>
          </div>
        </div>
      `
      )
      .join('');

    const mysteriesPreview = (STORY.mysteries_resolved || [])
      .slice(0, 4)
      .map(
        (m) => `
        <div class="codex-card" data-nav-hash="#mysteries/${esc(m.id)}">
          <div class="card-badges">
            ${dlcBadge(m.dlc)}
            <span class="badge badge-cat">${esc(m.evidence)}</span>
          </div>
          <h3 class="card-title">${esc(m.title)}</h3>
          <p class="card-excerpt">${esc(m.summary || m.content)}</p>
          <div class="card-footer">
            <span>${(m.citations || []).length} Primary Citations</span>
            <span>Inspect →</span>
          </div>
        </div>
      `
      )
      .join('');

    return `
      <section class="hero-codex">
        <svg class="hero-watermark" aria-hidden="true"><use href="#icon-elden-ring"></use></svg>
        <div class="hero-kicker">ELDEN RING &amp; SHADOW OF THE ERDTREE</div>
        <h1 class="hero-title" style="max-width:34ch;font-size:clamp(1.55rem,2.4vw,2.15rem);">${esc(ov.title || 'The Codex of the Erdtree & Land of Shadow')}</h1>
        ${
          cleanEpigraph
            ? `<blockquote class="hero-epigraph">“${esc(cleanEpigraph)}”</blockquote>`
            : `<blockquote class="hero-epigraph">“The fallen leaves tell a story. Of how a Tarnished became Elden Lord—and of the veiled land where Queen Marika first set foot.”</blockquote>`
        }
        <p class="hero-intro">${escMd(heroLead)}</p>
        <div class="hero-actions">
          <a href="#story" class="btn-gold">
            <svg width="17" height="17"><use href="#icon-story"></use></svg>
            Begin Chronological Story
          </a>
          <a href="#characters" class="btn-outline">
            <svg width="17" height="17"><use href="#icon-characters"></use></svg>
            Explore ${fmtNum(totalChars)} Character Dossiers
          </a>
          <a href="#lineage" class="btn-outline">
            <svg width="17" height="17"><use href="#icon-lineage"></use></svg>
            Interactive Lineage Graph
          </a>
          <a href="#search" class="btn-outline">
            <svg width="17" height="17"><use href="#icon-search"></use></svg>
            Search Full Corpus (Ctrl+K)
          </a>
        </div>
      </section>

      <section class="metrics-grid" aria-label="Archive Metrics">
        <div class="metric-card" data-nav-hash="#story">
          <div class="metric-value">${fmtNum(totalEras)} Eras</div>
          <div class="metric-label">Chronological History</div>
          <div class="metric-sub">${fmtNum(totalChapters)} Chapters • ${fmtNum(totalMysteries)} Mysteries Solved</div>
        </div>
        <div class="metric-card sote-accent" data-nav-hash="#characters">
          <div class="metric-value">${fmtNum(totalChars)}</div>
          <div class="metric-label">Character Dossiers</div>
          <div class="metric-sub">Gods, Demigods, Tarnished &amp; SotE Cast</div>
        </div>
        <div class="metric-card" data-nav-hash="#items">
          <div class="metric-value">${fmtNum(totalItems + totalLoading)}</div>
          <div class="metric-label">Items &amp; related texts</div>
          <div class="metric-sub">${fmtNum(counts.base_items || 0)} Base • ${fmtNum(counts.dlc_items || 0)} SotE • ${fmtNum(totalLoading)} Load Screens</div>
        </div>
        <div class="metric-card sote-accent" data-nav-hash="#dialogue">
          <div class="metric-value">${fmtNum(totalLines)}</div>
          <div class="metric-label">Dialogue &amp; text records</div>
          <div class="metric-sub">${fmtNum(totalSpeakers)} groups including prompts and unused lines</div>
        </div>
        <div class="metric-card" data-nav-hash="#endings">
          <div class="metric-value">${fmtNum(totalEndings)}</div>
          <div class="metric-label">Endings &amp; epilogues</div>
          <div class="metric-sub">6 endings, 1 variant and 1 expansion finale</div>
        </div>
        <div class="metric-card" data-nav-hash="#lineage">
          <div class="metric-value">${fmtNum(((WORLD.lineage_graph || {}).nodes || []).length)}</div>
          <div class="metric-label">Lineage Nodes Mapped</div>
          <div class="metric-sub">${fmtNum(((WORLD.lineage_graph || {}).edges || []).length)} Royal &amp; Cosmic Bonds</div>
        </div>
      </section>

      ${
        extendedIntro
          ? `<details class="reader-article" style="padding:20px 26px;margin-bottom:22px;">
               <summary style="cursor:pointer;font-family:var(--font-display);color:var(--gold-bright);font-weight:700;font-size:1.02rem;">
                 Read Full Historiographical Introduction &amp; Continuity Essay
               </summary>
               <div class="prose-body" style="margin-top:14px;">${renderParagraphs(fullIntro)}</div>
             </details>`
          : ''
      }

      ${
        ov.dlc_scope_note
          ? `<div class="key-events-strip" style="margin-bottom:32px;">
               <div class="key-events-title">Canonical Scope &amp; Continuity Note</div>
               <div style="font-size:0.9rem;color:var(--text-secondary);line-height:1.65;">${escMd(ov.dlc_scope_note)}</div>
             </div>`
          : ''
      }

      <div class="section-head">
        <div class="section-kicker">NINE INTERCONNECTED ARCHIVES</div>
        <h2 class="section-title">Explore the Codex</h2>
      </div>

      <section class="portals-grid">
        <div class="portal-card" data-nav-hash="#story">
          <div class="portal-card-top">
            <div class="portal-icon-box"><svg width="20" height="20"><use href="#icon-story"></use></svg></div>
            <span class="badge badge-both">${fmtNum(totalEras)} Eras • ${fmtNum(totalChapters)} Chapters</span>
          </div>
          <h3 class="portal-title">The Complete Story</h3>
          <p class="portal-desc">From the One Great, Metyr's starfall, and Shaman Village to the Shattering, Ashen Leyndell, and Enir-Ilim—with clickable verbatim primary citations.</p>
          <span class="portal-cta">Open Master Chronicle →</span>
        </div>

        <div class="portal-card" data-nav-hash="#mysteries">
          <div class="portal-card-top">
            <div class="portal-icon-box"><svg width="20" height="20"><use href="#icon-mysteries"></use></svg></div>
            <span class="badge badge-sote">${fmtNum(totalMysteries)} Deep Dives</span>
          </div>
          <h3 class="portal-title">Central Mysteries</h3>
          <p class="portal-desc">Weigh Marika’s words, Messmer’s kindling and the memories of Miquella against competing readings.</p>
          <span class="portal-cta">Follow the evidence →</span>
        </div>

        <div class="portal-card" data-nav-hash="#characters">
          <div class="portal-card-top">
            <div class="portal-icon-box"><svg width="20" height="20"><use href="#icon-characters"></use></svg></div>
            <span class="badge badge-both">${fmtNum(totalChars)} Dossiers</span>
          </div>
          <h3 class="portal-title">Characters Encyclopedia</h3>
          <p class="portal-desc">Multi-section biographies, quest &amp; boss walkthroughs, linked verbatim dialogue transcripts, and every item mentioning each figure.</p>
          <span class="portal-cta">Browse Dramatis Personae →</span>
        </div>

        <div class="portal-card" data-nav-hash="#lineage">
          <div class="portal-card-top">
            <div class="portal-icon-box"><svg width="20" height="20"><use href="#icon-lineage"></use></svg></div>
            <span class="badge badge-base">Interactive SVG</span>
          </div>
          <h3 class="portal-title">Royal &amp; Cosmic Lineage Graph</h3>
          <p class="portal-desc">Pan, zoom, and trace bloodlines, divine vessels, consorts, and divested selves across the Golden Lineage, Carian Royals, Twin Prodigies, and Outer Gods.</p>
          <span class="portal-cta">Launch Lineage Visualizer →</span>
        </div>

        <div class="portal-card" data-nav-hash="#dialogue">
          <div class="portal-card-top">
            <div class="portal-icon-box"><svg width="20" height="20"><use href="#icon-dialogue"></use></svg></div>
            <span class="badge badge-both">${fmtNum(totalLines)} text records</span>
          </div>
          <h3 class="portal-title">Dialogue archive</h3>
          <p class="portal-desc">Browse spoken lines, subtitles, prompts and unused writing by speaker, scene and game text ID.</p>
          <span class="portal-cta">Browse Speakers &amp; Quotes →</span>
        </div>

        <div class="portal-card" data-nav-hash="#items">
          <div class="portal-card-top">
            <div class="portal-icon-box"><svg width="20" height="20"><use href="#icon-items"></use></svg></div>
            <span class="badge badge-both">${fmtNum(totalItems)} Items</span>
          </div>
          <h3 class="portal-title">Item compendium</h3>
          <p class="portal-desc">Read item descriptions and weapon skills, or browse the separate collection of loading-screen texts.</p>
          <span class="portal-cta">Open Item Compendium →</span>
        </div>
      </section>

      ${
        erasPreview
          ? `<div class="section-head">
               <div class="section-kicker">CHRONOLOGICAL TIMELINE</div>
               <h2 class="section-title">The Seven Historical Eras</h2>
             </div>
             <div class="cards-grid" style="margin-bottom:36px;">${erasPreview}</div>`
          : ''
      }

      ${
        mysteriesPreview
          ? `<div class="section-head">
               <div class="section-kicker">EVIDENCE AND INTERPRETATION</div>
               <h2 class="section-title">Featured Mysteries</h2>
             </div>
             <div class="cards-grid">${mysteriesPreview}</div>`
          : ''
      }
    `;
  }

  // ==========================================================================
  // VIEW 2: COMPLETE STORY CHRONICLE (#story)
  // ==========================================================================

  function renderStoryView(eraIdParam, chapterIdParam) {
    const eras = STORY.eras || [];
    if (!eras.length) {
      return `<div class="empty-panel"><h2>Chronicle Loading</h2><p>No story eras compiled yet.</p></div>`;
    }

    let activeEra = eras.find((e) => e.id === (eraIdParam || state.storyEraId)) || eras[0];
    state.storyEraId = activeEra.id;
    const activeIdx = eras.indexOf(activeEra);
    const prevEra = activeIdx > 0 ? eras[activeIdx - 1] : null;
    const nextEra = activeIdx < eras.length - 1 ? eras[activeIdx + 1] : null;

    const railHtml = eras
      .map(
        (e) => `
        <button
          type="button"
          class="era-tab-btn ${e.id === activeEra.id ? 'active' : ''}"
          data-nav-hash="#story/${esc(e.id)}"
        >
          <span class="era-tab-num">${esc(e.era_label)}</span>
          <span class="era-tab-name">${esc(e.title)}</span>
        </button>
      `
      )
      .join('');

    const keyEventsHtml = (activeEra.key_events || []).length
      ? `
        <div class="key-events-strip">
          <h3 class="key-events-title">Milestone Events of ${esc(activeEra.era_label)}</h3>
          <ul class="key-events-list">
            ${activeEra.key_events
              .map(
                (ke) =>
                  `<li><strong>${escMd(ke.event)}</strong>${ke.detail ? ` — ${escMd(ke.detail)}` : ''}</li>`
              )
              .join('')}
          </ul>
        </div>
      `
      : '';

    const chaptersHtml = (activeEra.chapters || [])
      .map((ch, idx) => {


        return `
          <article class="chapter-block" id="chap-${esc(ch.id)}" data-archive-chapter="${esc(ch.id)}">
            <div class="chapter-num">${esc(activeEra.era_label)} • Chapter ${idx + 1}</div>
            <h3 class="chapter-title">${esc(ch.title)}</h3>
            ${ch.subtitle ? `<p class="era-subtitle" style="font-size:0.96rem;">${esc(ch.subtitle)}</p>` : ''}
            ${chapterWithSources(ch)}
            ${renderCitationsBlock([],ch.key_figures)}
          </article>
        `;
      })
      .join('');

    const tocHtml = (activeEra.chapters || [])
      .map(
        (ch, idx) => `
        <li>
          <a class="toc-link" href="#story/${esc(activeEra.id)}/${esc(ch.id)}">${esc(ch.title)}</a>
        </li>
      `
      )
      .join('');

    setTimeout(() => {
      if (chapterIdParam) {
        const targetEl = document.getElementById(`chap-${chapterIdParam}`);
        if (targetEl) targetEl.scrollIntoView({ behavior: 'instant', block: 'start' });
      }
    }, 30);

    return `
      <div class="section-head">
        <div class="section-kicker">ELDEN RING &amp; SHADOW OF THE ERDTREE</div>
        <h1 class="section-title">Chronicle of the Lands Between</h1>
        <p class="section-desc">Choose an era, then follow the gold source buttons to check the story against the game text.</p>
      </div>

      <details class="era-picker" ${innerWidth > 820 ? 'open' : ''}>
        <summary>Choose an era · ${esc(activeEra.era_label)}</summary>
        <nav class="era-timeline-rail" aria-label="Historical Eras">${railHtml}</nav>
      </details>

      <div class="reader-grid">
        <div class="reader-article">
          <header class="era-banner">
            <div class="section-kicker">${esc(activeEra.era_label)} OF ${eras.length}</div>
            <h2 class="section-title" style="margin-bottom:4px;">${esc(activeEra.title)}</h2>
            ${activeEra.subtitle ? `<div class="era-subtitle">${escMd(activeEra.subtitle)}</div>` : ''}
            ${activeEra.summary ? `<p class="era-summary">${escMd(activeEra.summary)}</p>` : ''}
          </header>

          ${keyEventsHtml}
          ${chaptersHtml}

          <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-top:36px;padding-top:22px;border-top:1px solid var(--gold-border);">
            ${
              prevEra
                ? `<button type="button" class="btn-outline" data-nav-hash="#story/${esc(prevEra.id)}">← ${esc(prevEra.era_label)}: ${esc(prevEra.title)}</button>`
                : '<span></span>'
            }
            ${
              nextEra
                ? `<button type="button" class="btn-gold" data-nav-hash="#story/${esc(nextEra.id)}">${esc(nextEra.era_label)}: ${esc(nextEra.title)} →</button>`
                : `<button type="button" class="btn-gold" data-nav-hash="#endings">Explore Endings and epilogues →</button>`
            }
          </div>
        </div>

        <details class="reader-toc">
          <summary class="toc-heading">Contents · ${esc(activeEra.era_label)}</summary>
          <ul class="toc-list">${tocHtml}</ul>
          <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--border-subtle);">
            <button type="button" class="btn-outline" style="width:100%;justify-content:center;" data-nav-hash="#mysteries">
              Central Mysteries (${fmtNum((STORY.mysteries_resolved || []).length)})
            </button>
          </div>
        </details>
      </div>
    `;
  }

  // ==========================================================================
  // VIEW 3: CENTRAL MYSTERIES RESOLVED (#mysteries)
  // ==========================================================================

  function renderMysteriesView(focusId) {
    const mysteries = STORY.mysteries_resolved || [];
    if (!mysteries.length) {
      return `<div class="empty-panel"><h2>Mysteries</h2><p>No mystery entries compiled yet.</p></div>`;
    }

    const articlesHtml = mysteries
      .map((m, idx) => {
        const bodyHtml =
          m.sections && m.sections.length > 0
            ? m.sections
                .map(
                  (s) =>
                    `${s.heading ? `<h4 class="prose-subheading">${esc(s.heading)}</h4>` : ''}${renderParagraphs(s.body)}`
                )
                .join('')
            : renderParagraphs(m.content);

        return `
          <article class="ending-card" id="myst-${esc(m.id)}" data-archive-mystery="${esc(m.id)}">
            <div class="card-badges" style="margin-bottom:8px;">
              <span class="badge badge-base">Question ${idx + 1}</span>
              ${dlcBadge(m.dlc)}
              ${m.verdict ? `<span class="badge badge-cat">${esc(m.verdict)}</span>` : ''}
            </div>
            <h2 class="chapter-title" style="margin-top:4px;">${esc(m.title)}</h2>
            <p class="era-subtitle short-answer">${esc(m.answer_short)}</p>
            <h3 class="prose-subheading">What the sources say</h3>
            <div class="prose-body">${renderParagraphs(m.source_note)}</div>
            ${renderCitationsBlock(m.citations)}
            <h3 class="prose-subheading">How else could we read it?</h3>
            <div class="prose-body">${renderParagraphs(m.reading)}</div>
            ${renderCitationsBlock([],m.key_figures)}
            ${m.content === m.source_note + '\n\n' + m.reading ? '' : `<details class="long-reading">
              <summary>Read the extended interpretation</summary>
              <div class="prose-body">${bodyHtml}</div>
            </details>`}
          </article>
        `;
      })
      .join('');

    const tocHtml = mysteries
      .map(
        (m, idx) => `
        <li>
          <a class="toc-link" href="#mysteries/${esc(m.id)}">${idx + 1}. ${esc(m.title)}</a>
        </li>
      `
      )
      .join('');

    setTimeout(() => {
      if (focusId) {
        const el = document.getElementById(`myst-${focusId}`);
        if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
      }
    }, 30);

    return `
      <div class="section-head">
        <div class="section-kicker">SCHOLARLY LORE SYNTHESIS &amp; EVIDENCE</div>
        <h1 class="section-title">Central Mysteries</h1>
        <p class="section-desc">Each answer distinguishes the surviving evidence from one possible reading of it.</p>
      </div>

      <div class="reader-grid">
        <div>${articlesHtml}</div>
        <details class="reader-toc">
          <summary class="toc-heading">Contents · Mysteries</summary>
          <ul class="toc-list">${tocHtml}</ul>
        </details>
      </div>
    `;
  }

  // ==========================================================================
  // VIEW 4: CHARACTERS ENCYCLOPEDIA & FULL DOSSIER (#characters)
  // ==========================================================================

  function renderCharactersView(charIdParam, subtabParam) {
    if (charIdParam && CHAR_BY_ID.has(charIdParam)) {
      if (subtabParam) state.charSubtab = subtabParam;
      return renderCharacterDossier(CHAR_BY_ID.get(charIdParam));
    }

    const allChars = CHARACTERS_BUNDLE.characters || [];
    const categories = Object.keys(CHARACTERS_BUNDLE.categories || {}).sort();
    const affSet = new Set();
    for (const c of allChars) {
      for (const af of c.affiliations || []) affSet.add(af);
    }
    const affiliations = Array.from(affSet).sort();

    const qFold = fold(state.charFilter.q.trim());
    const filtered = allChars.filter((c) => {
      if (!matchesDlcFilter(c.dlc, state.charFilter.dlc)) return false;
      if (state.charFilter.category !== 'All' && c.category !== state.charFilter.category) return false;
      if (state.charFilter.affiliation !== 'All' && !(c.affiliations || []).includes(state.charFilter.affiliation)) return false;
      if (qFold) {
        const hay = fold(`${c.name} ${(c.aliases || []).join(' ')} ${c.category} ${c.summary} ${(c.affiliations || []).join(' ')}`);
        if (!hay.includes(qFold)) return false;
      }
      return true;
    });

    const visible = filtered.slice(0, state.charFilter.page * PAGE_SIZE);

    const cardsHtml = visible
      .map((c) => {
        const spIds = (XREF.char_to_speakers && XREF.char_to_speakers[c.id]) || [];
        const itemIds = (XREF.char_to_items && XREF.char_to_items[c.id]) || [];
        return `
          <article class="codex-card" data-nav-hash="#characters/${esc(c.id)}">
            <div class="card-badges">
              ${dlcBadge(c.dlc)}
              <span class="badge badge-cat">${esc(c.category)}</span>
            </div>
            <h3 class="card-title">${esc(c.name)}</h3>
            ${
              (c.aliases || []).length
                ? `<div class="card-subtitle">${esc(c.aliases.slice(0, 2).join(' • '))}</div>`
                : ''
            }
            <p class="card-excerpt">${escMd(c.summary)}</p>
            <div class="card-footer">
              <span>${(c.biography || []).length} Sections • ${itemIds.length} Items</span>
              <span>${spIds.length ? 'Dialogue • ' : ''}Dossier →</span>
            </div>
          </article>
        `;
      })
      .join('');

    setTimeout(() => {
      bindCharacterFilterEvents();
      if (visible.length < filtered.length) {
        attachInfiniteScroll('char-scroll-sentinel', () => {
          state.charFilter.page++;
          rerenderMainOnly();
        });
      }
    }, 0);

    return `
      <div class="section-head">
        <div class="section-kicker">DRAMATIS PERSONAE OF THE LANDS BETWEEN &amp; LAND OF SHADOW</div>
        <h1 class="section-title">Characters Encyclopedia</h1>
        <p class="section-desc">Comprehensive historical biographies, questline walkthroughs, boss analyses, linked verbatim dialogue transcripts, and associated items for ${fmtNum(allChars.length)} figures.</p>
      </div>

      <div class="filter-bar">
        <div class="filter-pills">
          <button type="button" class="filter-pill ${state.charFilter.dlc === 'All' ? 'active' : ''}" data-char-dlc="All">All (${allChars.length})</button>
          <button type="button" class="filter-pill ${state.charFilter.dlc === 'Base Game' ? 'active' : ''}" data-char-dlc="Base Game">Base Game</button>
          <button type="button" class="filter-pill sote-pill ${state.charFilter.dlc === 'Shadow of the Erdtree' ? 'active' : ''}" data-char-dlc="Shadow of the Erdtree">Shadow of the Erdtree</button>
        </div>

        <select class="filter-select" id="char-cat-select" aria-label="Filter by character category">
          <option value="All">All Categories (${categories.length})</option>
          ${categories
            .map(
              (cat) =>
                `<option value="${esc(cat)}" ${state.charFilter.category === cat ? 'selected' : ''}>${esc(cat)} (${CHARACTERS_BUNDLE.categories[cat]})</option>`
            )
            .join('')}
        </select>

        <select class="filter-select" id="char-aff-select" aria-label="Filter by affiliation">
          <option value="All">All Affiliations</option>
          ${affiliations
            .map(
              (af) =>
                `<option value="${esc(af)}" ${state.charFilter.affiliation === af ? 'selected' : ''}>${esc(af)}</option>`
            )
            .join('')}
        </select>

        <input
          type="search"
          class="filter-input"
          id="char-search-input"
          placeholder="Filter characters by name, alias, faction, or lore..."
          value="${esc(state.charFilter.q)}"
          aria-label="Filter characters"
        />

        <span class="filter-count">Showing ${fmtNum(visible.length)} of ${fmtNum(filtered.length)}</span>
      </div>

      ${
        cardsHtml
          ? `<div class="cards-grid">${cardsHtml}</div>`
          : `<div class="empty-panel"><p>No characters match the active filters.</p></div>`
      }

      ${
        visible.length < filtered.length
          ? `<div class="load-more-wrap" id="char-scroll-sentinel">
               <button type="button" class="btn-outline" id="char-load-more-btn">
                 Show More Characters (${fmtNum(filtered.length - visible.length)} remaining)
               </button>
             </div>`
          : ''
      }
    `;
  }

  function bindCharacterFilterEvents() {
    document.querySelectorAll('[data-char-dlc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.charFilter.dlc = btn.getAttribute('data-char-dlc');
        state.charFilter.page = 1;
        rerenderMainOnly();
      });
    });
    const catSel = document.getElementById('char-cat-select');
    if (catSel) {
      catSel.addEventListener('change', () => {
        state.charFilter.category = catSel.value;
        state.charFilter.page = 1;
        rerenderMainOnly();
      });
    }
    const affSel = document.getElementById('char-aff-select');
    if (affSel) {
      affSel.addEventListener('change', () => {
        state.charFilter.affiliation = affSel.value;
        state.charFilter.page = 1;
        rerenderMainOnly();
      });
    }
    const inp = document.getElementById('char-search-input');
    if (inp) {
      inp.addEventListener('input', () => {
        const pos = inp.selectionStart;
        state.charFilter.q = inp.value;
        state.charFilter.page = 1;
        rerenderMainOnly();
        const nextInp = document.getElementById('char-search-input');
        if (nextInp) {
          nextInp.focus();
          try {
            nextInp.setSelectionRange(pos, pos);
          } catch (_e) {}
        }
      });
    }
    const moreBtn = document.getElementById('char-load-more-btn');
    if (moreBtn) {
      moreBtn.addEventListener('click', () => {
        state.charFilter.page++;
        rerenderMainOnly();
      });
    }
  }

  function renderCharacterDossier(ch) {
    const spIds = (XREF.char_to_speakers && XREF.char_to_speakers[ch.id]) || [];
    const linkedSpeakers = spIds.map((id) => SPEAKER_BY_ID.get(id)).filter(Boolean);
    const totalDialogueLines = linkedSpeakers.reduce((sum, s) => sum + (s.line_count || 0), 0);

    const itemIds = (XREF.char_to_items && XREF.char_to_items[ch.id]) || [];
    const linkedItems = itemIds.map((id) => ITEM_BY_ID.get(id)).filter(Boolean);

    const chapters = (XREF.char_to_chapters && XREF.char_to_chapters[ch.id]) || [];
    const mysteries = (XREF.char_to_mysteries && XREF.char_to_mysteries[ch.id]) || [];
    const endings = (XREF.char_to_endings && XREF.char_to_endings[ch.id]) || [];

    const activeTab = ['biography', 'quest', 'dialogue', 'items', 'appearances'].includes(state.charSubtab)
      ? state.charSubtab
      : 'biography';

    let tabBodyHtml = '';

    if (activeTab === 'biography') {
      const bioSections = (ch.biography || [])
        .map(
          (sec, idx) => `
          <section class="chapter-block" id="bio-sec-${idx}">
            <div class="chapter-num">Section ${idx + 1}</div>
            <h3 class="chapter-title">${esc(sec.heading)}</h3>
            <div class="prose-body">${renderParagraphs(sec.body)}</div>
          </section>
        `
        )
        .join('');

      const quotesHtml = (ch.iconic_quotes || []).length
        ? `
          <div style="margin-top:28px;padding-top:22px;border-top:1px solid var(--border-mid);">
            <div class="section-kicker" style="margin-bottom:12px;">ICONIC QUOTATIONS</div>
            ${ch.iconic_quotes
              .map(
                (q) => `
                <div class="quote-placard">
                  <p class="quote-text">“${esc(q.quote)}”</p>
                  <div class="quote-attr">— ${esc(q.speaker || ch.name)}${q.context ? ` (${esc(q.context)})` : ''}</div>
                </div>
              `
              )
              .join('')}
          </div>
        `
        : '';

      const assocChips = (ch.associated_items || []).length
        ? `
          <div class="citations-box">
            <div class="chips-row">
              <span class="chips-label">Signature Relics &amp; Items:</span>
              ${ch.associated_items
                .map(
                  (itName) =>
                    `<button type="button" class="cite-chip" data-cite-type="item" data-cite-source="${esc(itName)}" data-cite-quote="">
                       <span class="cite-chip-type">Item</span>
                       <span>${esc(itName)}</span>
                     </button>`
                )
                .join('')}
            </div>
          </div>
        `
        : '';

      tabBodyHtml = `
        <div class="reader-article">
          ${bioSections || `<div class="prose-body">${renderParagraphs(ch.summary)}</div>`}
          ${quotesHtml}
          ${assocChips}
        </div>
      `;
    } else if (activeTab === 'quest') {
      const qHtml =
        ch.quest_sections && ch.quest_sections.length
          ? ch.quest_sections
              .map(
                (s) =>
                  `<h3 class="prose-subheading">${esc(s.heading)}</h3><div class="prose-body">${renderParagraphs(s.body)}</div>`
              )
              .join('')
          : `<div class="prose-body">${renderParagraphs(ch.quest_or_encounter || 'Historical / lore figure without a direct interactive questline.')}</div>`;

      tabBodyHtml = `
        <div class="reader-article">
          <div class="section-kicker">QUESTLINE PROGRESSION &amp; BOSS ENCOUNTER</div>
          <h3 class="chapter-title" style="margin-bottom:16px;">${esc(ch.name)} — In-Game Arc</h3>
          ${qHtml}
        </div>
      `;
    } else if (activeTab === 'dialogue') {
      if (!linkedSpeakers.length) {
        tabBodyHtml = `
          <div class="empty-panel">
            <h3>No Direct Spoken Dialogue Table</h3>
            <p>${esc(ch.name)} is chronicled through item descriptions, environmental monuments, or silent encounters rather than spoken TalkMsg blocks.</p>
          </div>
        `;
      } else {
        tabBodyHtml = linkedSpeakers
          .map(
            (sp) => `
            <div class="dialogue-transcript-panel" style="margin-bottom:20px;">
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;margin-bottom:18px;">
                <div>
                  <div class="card-badges" style="margin-bottom:6px;">
                    ${dlcBadge(sp.dlc)}
                    <span class="badge badge-cat">${fmtNum(sp.line_count)} Text records</span>
                    ${sp.region ? `<span class="badge badge-cat">${esc(sp.region)}</span>` : ''}
                  </div>
                  <h3 class="chapter-title" style="margin:0;">${esc(sp.name)}</h3>
                  ${sp.title ? `<div style="color:var(--gold-primary);font-size:0.86rem;">${esc(sp.title)}</div>` : ''}
                </div>
                <button type="button" class="btn-outline" data-nav-hash="#dialogue/${esc(sp.speaker_id)}">
                  Open in Dialogue Archive →
                </button>
              </div>
              ${(sp.sections || [])
                .map(
                  (sec) => `
                  <div class="dialogue-section-box">
                    <div class="dialogue-section-head">
                      <span>${esc(sec.context)}</span>
                      <span class="badge-fmg">${sec.lines.length} lines</span>
                    </div>
                    ${sec.lines
                      .map(
                        (ln) => `
                        <div class="dialogue-line-row" data-archive-line="${ln.fmg_id}" data-archive-speaker="${esc(sp.speaker_id)}">
                          <a class="badge-fmg" href="${linePath(sp.speaker_id,ln.fmg_id)}">#${ln.fmg_id}</a>
                          <div class="dialogue-line-text">${cutBadge(ln)}${esc(ln.text)}</div>
                          <button type="button" class="copy-mini-btn" data-copy-line="${copyLine(sp,sec,ln)}">Copy</button>
                        </div>
                      `
                      )
                      .join('')}
                  </div>
                `
                )
                .join('')}
            </div>
          `
          )
          .join('');
      }
    } else if (activeTab === 'items') {
      if (!linkedItems.length) {
        tabBodyHtml = `<div class="empty-panel"><p>No linked items matched in the Item Compendium for ${esc(ch.name)}.</p></div>`;
      } else {
        tabBodyHtml = `
          <div class="cards-grid">
            ${linkedItems
              .map((it) => renderItemCardHtml(it, { footerRight: 'Read Verbatim Caption →' }))
              .join('')}
          </div>
        `;
      }
    } else if (activeTab === 'appearances') {
      tabBodyHtml = `
        <div class="reader-article">
          <h3 class="chapter-title" style="margin-top:0;">Chronicle Chapters Featuring ${esc(ch.name)} (${chapters.length})</h3>
          ${
            chapters.length
              ? `<div class="chips-row" style="margin-bottom:24px;">
                   ${chapters
                     .map(
                       (c) =>
                         `<button type="button" class="cite-chip" data-nav-hash="#story/${esc(c.era_id)}/${esc(c.chapter_id)}">
                            <span class="cite-chip-type">${esc(c.era_label)}</span>
                            <span>${esc(c.title)}</span>
                          </button>`
                     )
                     .join('')}
                 </div>`
              : `<p style="color:var(--text-muted);">No direct chapter cross-references.</p>`
          }

          <h3 class="chapter-title">Central Mysteries (${mysteries.length})</h3>
          ${
            mysteries.length
              ? `<div class="chips-row" style="margin-bottom:24px;">
                   ${mysteries
                     .map(
                       (m) =>
                         `<button type="button" class="cite-chip" data-nav-hash="#mysteries/${esc(m.id)}">
                            <span class="cite-chip-type">Mystery</span>
                            <span>${esc(m.title)}</span>
                          </button>`
                     )
                     .join('')}
                 </div>`
              : `<p style="color:var(--text-muted);">No direct mystery essays linked.</p>`
          }

          <h3 class="chapter-title">Endings &amp; Conclusions (${endings.length})</h3>
          ${
            endings.length
              ? `<div class="chips-row">
                   ${endings
                     .map(
                       (e) =>
                         `<button type="button" class="cite-chip" data-nav-hash="#endings/${esc(e.id)}">
                            <span class="cite-chip-type">Ending</span>
                            <span>${esc(e.name)}</span>
                          </button>`
                     )
                     .join('')}
                 </div>`
              : `<p style="color:var(--text-muted);">Not a direct architect or speaker in an ending cutscene.</p>`
          }
        </div>
      `;
    }

    // Check if character exists in lineage graph
    const inLineage = ((WORLD.lineage_graph || {}).nodes || []).find((n) => n.char_id === ch.id || n.id === ch.id);

    const charMedia = getMedia('characters', ch.id);
    const primaryCharImg = charMedia[0] || null;
    const dossierHeaderInfoHtml = `
      <div class="dossier-title-row">
        <div>
          <div class="card-badges" style="margin-bottom:6px;">
            ${dlcBadge(ch.dlc)}
            <span class="badge badge-cat">${esc(ch.category)}</span>
          </div>
          <h1 class="dossier-name">${esc(ch.name)}</h1>
          ${
            (ch.aliases || []).length
              ? `<div class="dossier-aliases">Also known as: ${esc(ch.aliases.join(' • '))}</div>`
              : ''
          }
        </div>
      </div>
      <p style="color:var(--text-secondary);font-size:0.98rem;line-height:1.68;margin:10px 0 0;max-width:90ch;">${escMd(ch.summary)}</p>
    `;
    let dossierTopHtml = dossierHeaderInfoHtml;
    if (primaryCharImg) {
      const { label: pLabel, cap: pCap } = getPortraitCaptionParts(primaryCharImg);
      dossierTopHtml = `
        <div class="dossier-header-grid">
          <div class="dossier-header-info">
            ${dossierHeaderInfoHtml}
          </div>
          <figure class="dossier-portrait-card" data-media-switcher="characters" data-entity-id="${esc(ch.id)}">
            <button type="button" class="dossier-portrait-trigger${primaryCharImg.kind === 'emblem' ? ' is-emblem' : ''}" data-lightbox-section="characters" data-lightbox-id="${esc(ch.id)}" data-lightbox-index="0" aria-label="Inspect full image: ${esc(primaryCharImg.alt || ch.name)}">
              <img class="dossier-portrait-img" src="${esc(primaryCharImg.file)}" alt="${esc(primaryCharImg.alt || ch.name)}" loading="lazy" decoding="async" style="object-position:${safeObjectPosition(primaryCharImg.position, '50% 20%')}"${mediaDimsAttrs(primaryCharImg)} />
              <span class="media-emblem-pill"${primaryCharImg.kind === 'emblem' ? '' : ' hidden'}>EMBLEMATIC RELIC</span>
              <span class="media-expand-hint" aria-hidden="true">&#10530;</span>
            </button>
            <figcaption class="dossier-portrait-caption">
              <span class="dossier-portrait-label"${pLabel ? '' : ' hidden'}>${esc(pLabel)}</span>
              <span class="dossier-portrait-captext"${pCap ? '' : ' hidden'}>${esc(pCap)}</span>
            </figcaption>
            ${
              charMedia.length > 1
                ? `<div class="dossier-thumb-strip" role="group" aria-label="Switch character portrait">
                     ${charMedia
                       .map(
                         (im, i) => `
                         <button type="button" class="dossier-thumb-btn${i === 0 ? ' is-active' : ''}" data-switch-media-index="${i}" aria-pressed="${i === 0 ? 'true' : 'false'}" title="${esc(im.label || im.game || `View ${i + 1}`)}">
                           <img src="${esc(im.file)}" alt="${esc(im.label || im.alt || `View ${i + 1}`)}" loading="lazy" decoding="async" style="object-position:${safeObjectPosition(im.position, '50% 20%')}" />
                           ${im.label ? `<span class="dossier-thumb-tag">${esc(im.label)}</span>` : ''}
                         </button>`
                       )
                       .join('')}
                   </div>`
                : ''
            }
          </figure>
        </div>
      `;
    }

    return `
      <div style="margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <button type="button" class="btn-outline" data-nav-hash="#characters">← All Characters</button>
        ${
          inLineage
            ? `<button type="button" class="btn-outline" data-nav-hash="#lineage/${esc(inLineage.id)}">
                 <svg width="16" height="16"><use href="#icon-lineage"></use></svg>
                 Locate in Lineage Graph
               </button>`
            : ''
        }
      </div>

      <header class="dossier-header">
        ${dossierTopHtml}

        <div class="dossier-meta-grid">
          ${
            ch.lineage
              ? `<div>
                   <div class="meta-cell-label">Lineage &amp; Nature</div>
                   <div class="meta-cell-val">${escMd(ch.lineage)}</div>
                 </div>`
              : ''
          }
          ${
            (ch.affiliations || []).length
              ? `<div>
                   <div class="meta-cell-label">Affiliations &amp; Orders</div>
                   <div class="meta-cell-val">${esc(ch.affiliations.join(', '))}</div>
                 </div>`
              : ''
          }
          ${
            (ch.locations || []).length
              ? `<div>
                   <div class="meta-cell-label">Key Locations</div>
                   <div class="meta-cell-val">${esc(ch.locations.join(' • '))}</div>
                 </div>`
              : ''
          }
        </div>
      </header>

      <nav class="subtabs-bar" aria-label="Character Dossier Sections">
        <button type="button" class="subtab-btn ${activeTab === 'biography' ? 'active' : ''}" data-nav-hash="#characters/${esc(ch.id)}/biography">
          Lore Biography (${(ch.biography || []).length})
        </button>
        <button type="button" class="subtab-btn ${activeTab === 'quest' ? 'active' : ''}" data-nav-hash="#characters/${esc(ch.id)}/quest">
          Questline &amp; Encounter
        </button>
        <button type="button" class="subtab-btn ${activeTab === 'dialogue' ? 'active' : ''}" data-nav-hash="#characters/${esc(ch.id)}/dialogue">
          Verbatim Dialogue (${fmtNum(totalDialogueLines)})
        </button>
        <button type="button" class="subtab-btn ${activeTab === 'items' ? 'active' : ''}" data-nav-hash="#characters/${esc(ch.id)}/items">
          Linked Items (${fmtNum(linkedItems.length)})
        </button>
        <button type="button" class="subtab-btn ${activeTab === 'appearances' ? 'active' : ''}" data-nav-hash="#characters/${esc(ch.id)}/appearances">
          Story &amp; Endings (${chapters.length + mysteries.length + endings.length})
        </button>
      </nav>

      ${tabBodyHtml}
    `;
  }

  // ==========================================================================
  // VIEW 5: INTERACTIVE ROYAL & COSMIC LINEAGE GRAPH (#lineage)
  // ==========================================================================

  function assignNodeTier(node) {
    const idf = fold(node.id || '');
    const nf = fold(node.name || '');
    const gf = fold(node.group || '');

    // Check explicit Sovereigns & Royal Consorts (Tier 2) first
    if (
      /^(marika|queen_marika|radagon|godfrey|hoarah_loux|rennala)$/.test(idf) ||
      nf.includes('queen marika') ||
      nf.startsWith('radagon') ||
      nf.startsWith('godfrey') ||
      nf.startsWith('hoarah loux') ||
      nf.startsWith('rennala')
    ) {
      return 2;
    }

    // Check explicit Primary Demigods & Royal Step-Siblings (Tier 3)
    if (
      /^(godwyn|morgott|margit|mohg|messmer|melina|ranni|lunar_princess_ranni|radahn|starscourge_radahn|promised_consort_radahn|rykard|malenia|miquella|rellana)$/.test(idf) ||
      nf.includes('ranni') ||
      nf.includes('radahn') ||
      nf.includes('rykard') ||
      nf.includes('malenia') ||
      nf.startsWith('miquella') ||
      nf.includes('messmer') ||
      nf === 'melina' ||
      nf.includes('godwyn') ||
      nf.includes('morgott') ||
      nf.includes('mohg') ||
      nf.includes('rellana')
    ) {
      return 3;
    }

    // Check Divested Selves, Scions, Regents, Shadows & Descendants (Tier 4)
    if (
      nf.includes('st. trina') ||
      nf.includes('trina') ||
      nf.includes('millicent') ||
      nf.includes('godrick') ||
      nf.includes('godefroy') ||
      nf.includes('serosh') ||
      nf.includes('blaidd') ||
      nf.includes('maliketh') ||
      nf.includes('gurranq') ||
      nf.includes('fortissax') ||
      nf.includes('lansseax') ||
      nf.includes('bayle') ||
      nf.includes('midra') ||
      nf.includes('romina') ||
      nf.includes('eiglay')
    ) {
      return 4;
    }

    // Check Cosmic Emissaries & Pre-Erdtree Sovereigns (Tier 1)
    if (
      nf.includes('elden beast') ||
      nf.includes('metyr') ||
      nf.includes('placidusax') ||
      nf.includes('two fingers') ||
      nf.includes('three fingers') ||
      nf.includes('gloam-eyed') ||
      gf.includes('emissar')
    ) {
      return 1;
    }

    // Check Outer Gods & Primordial Cosmic Forces (Tier 0 — match group or node name, NEVER subtitle!)
    if (
      gf.includes('outer god') ||
      gf.includes('cosmic') ||
      gf.includes('divine force') ||
      nf.includes('one great') ||
      nf.includes('greater will') ||
      nf.includes('formless mother') ||
      nf.includes('outer god') ||
      nf === 'frenzied flame' ||
      nf === 'the frenzied flame' ||
      nf.includes('dark moon') ||
      nf.includes('full moon') ||
      nf.includes('fell god') ||
      nf.includes('twinbird') ||
      nf.includes('primeval current') ||
      nf.includes('abyssal serpent') ||
      nf.includes('crucible')
    ) {
      return 0;
    }

    return 3;
  }

  function renderLineageView(focusNodeId) {
    const graph = WORLD.lineage_graph || { nodes: [], edges: [] };
    const allNodes = graph.nodes || [];
    const allEdges = graph.edges || [];
    if (!allNodes.length) {
      return `<div class="empty-panel"><h2>Lineage Graph</h2><p>No lineage nodes compiled yet.</p></div>`;
    }

    const groups = Array.from(new Set(allNodes.map((n) => n.group).filter(Boolean)));
    const activeNodes =
      state.lineageGroup === 'All' ? allNodes : allNodes.filter((n) => n.group === state.lineageGroup);
    const activeIds = new Set(activeNodes.map((n) => n.id));
    const activeEdges = allEdges.filter((e) => activeIds.has(e.from) && activeIds.has(e.to));

    setTimeout(() => mountLineageSvg(activeNodes, activeEdges, focusNodeId), 0);

    return `
      <div class="section-head">
        <div class="section-kicker">GENEALOGY OF GODS, DEMIGODS, CONSORTS &amp; COSMIC FORCES</div>
        <h1 class="section-title">Interactive Royal &amp; Cosmic Lineage Graph</h1>
        <p class="section-desc">Drag to pan or use the zoom buttons. Focus a figure to see its connections and press Enter to read about it. Long dashed lines mark inferred connections.</p>
      </div>

      <div class="filter-bar">
        <div class="filter-pills">
          <button type="button" class="filter-pill ${state.lineageGroup === 'All' ? 'active' : ''}" data-lineage-group="All">
            All Lineages (${allNodes.length})
          </button>
          ${groups
            .map(
              (grp) =>
                `<button type="button" class="filter-pill ${state.lineageGroup === grp ? 'active' : ''}" data-lineage-group="${esc(grp)}">${esc(grp)}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="lineage-inspector" id="lineage-inspector">
        <span>Focus a figure or point to a bond to see its connections.</span>
      </div>

      <div class="lineage-stage-wrap" id="lineage-stage-wrap">
        <div class="lineage-controls">
          <button type="button" class="icon-btn" id="lineage-zoom-in" title="Zoom In">+</button>
          <button type="button" class="icon-btn" id="lineage-zoom-out" title="Zoom Out">−</button>
          <button type="button" class="btn-outline" id="lineage-reset" style="padding:5px 11px;font-size:0.78rem;">Fit Graph</button>
        </div>

        <svg class="lineage-svg" id="lineage-svg" xmlns="http://www.w3.org/2000/svg" role="group" aria-label="Royal and cosmic lineage">
          <defs>
            <marker id="arrow-gold" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#cfa858" />
            </marker>
            <marker id="arrow-violet" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#b99af8" />
            </marker>
            <marker id="arrow-consort" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#7eb5e6" />
            </marker>
          </defs>
          <g id="lineage-camera"></g>
        </svg>

        <div class="lineage-legend">
          <span class="legend-item"><span class="legend-swatch" style="background:#ebd08e;"></span> Dual / Same Being</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#7eb5e6;"></span> Consort / Vow</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#cfa858;"></span> Parent / Bloodline</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#b99af8;"></span> Cosmic / Vessel</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#e07068;"></span> Rivalry / Severance</span>
        </div>
      </div>
    `;
  }

  function mountLineageSvg(nodes, edges, focusNodeId) {
    document.querySelectorAll('[data-lineage-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.lineageGroup = btn.getAttribute('data-lineage-group');
        rerenderMainOnly();
      });
    });

    const svg = document.getElementById('lineage-svg');
    const camera = document.getElementById('lineage-camera');
    const wrap = document.getElementById('lineage-stage-wrap');
    if (!svg || !camera || !wrap) return;

    // Group nodes into semantic tiers 0..4, then split any wide row (>8 nodes) into balanced sub-rows
    const rawTiers = [[], [], [], [], []];
    for (const n of nodes) {
      const t = assignNodeTier(n);
      rawTiers[t].push({ ...n, tier: t, x: 0, y: 0 });
    }

    const MAX_PER_ROW = 8;
    const nonEmptyTiers = [];
    for (const tArr of rawTiers) {
      if (!tArr.length) continue;
      if (tArr.length <= MAX_PER_ROW) {
        nonEmptyTiers.push(tArr);
      } else {
        const numRows = Math.ceil(tArr.length / MAX_PER_ROW);
        const perRow = Math.ceil(tArr.length / numRows);
        for (let i = 0; i < tArr.length; i += perRow) {
          nonEmptyTiers.push(tArr.slice(i, i + perRow));
        }
      }
    }

    const nodeW = 204;
    const nodeH = 60;
    const gapX = 34;
    const gapY = 128;

    const posById = new Map();
    nonEmptyTiers.forEach((tierArr, rowIdx) => {
      const rowWidth = tierArr.length * nodeW + (tierArr.length - 1) * gapX;
      tierArr.forEach((n, colIdx) => {
        n.x = -rowWidth / 2 + colIdx * (nodeW + gapX) + nodeW / 2;
        n.y = rowIdx * (nodeH + gapY) + 60;
        posById.set(n.id, n);
      });
    });

    // 4-pass Barycenter Crossing Reduction
    const neighbors = new Map();
    for (const n of nodes) neighbors.set(n.id, []);
    for (const e of edges) {
      if (neighbors.has(e.from)) neighbors.get(e.from).push(e.to);
      if (neighbors.has(e.to)) neighbors.get(e.to).push(e.from);
    }

    for (let pass = 0; pass < 4; pass++) {
      for (const tierArr of nonEmptyTiers) {
        for (const n of tierArr) {
          const nb = (neighbors.get(n.id) || []).map((id) => posById.get(id)).filter(Boolean);
          n._bary = nb.length ? nb.reduce((s, p) => s + p.x, 0) / nb.length : n.x;
        }
        tierArr.sort((a, b) => a._bary - b._bary);
        const rowWidth = tierArr.length * nodeW + (tierArr.length - 1) * gapX;
        tierArr.forEach((n, colIdx) => {
          n.x = -rowWidth / 2 + colIdx * (nodeW + gapX) + nodeW / 2;
        });
      }
    }

    const edgeColor = (cat) => {
      if (cat === 'identity') return '#ebd08e';
      if (cat === 'consort') return '#7eb5e6';
      if (cat === 'cosmic') return '#b99af8';
      if (cat === 'conflict') return '#e07068';
      return '#cfa858';
    };

    const showLabelsIdle = edges.length <= 12;
    const defaultLabelOpacity = showLabelsIdle ? '0.92' : '0';

    const edgesSvg = edges
      .map((e, idx) => {
        const s = posById.get(e.from);
        const t = posById.get(e.to);
        if (!s || !t) return '';
        const col = edgeColor(e.category);
        const dash = e.evidence ? 'stroke-dasharray="12,7"' : '';
        let pathD = '';
        let midX = (s.x + t.x) / 2;
        let midY = (s.y + t.y) / 2;

        if (Math.abs(s.y - t.y) < 10) {
          const arcOffset = 50 + (idx % 3) * 16;
          const sy = s.y - nodeH / 2;
          pathD = `M ${s.x} ${sy} Q ${midX} ${sy - arcOffset} ${t.x} ${sy}`;
          midY = sy - arcOffset * 0.58;
        } else {
          const sy = s.y < t.y ? s.y + nodeH / 2 : s.y - nodeH / 2;
          const ty = s.y < t.y ? t.y - nodeH / 2 : t.y + nodeH / 2;
          const cy1 = sy + (ty - sy) * 0.45;
          const cy2 = sy + (ty - sy) * 0.55;
          pathD = `M ${s.x} ${sy} C ${s.x} ${cy1}, ${t.x} ${cy2}, ${t.x} ${ty}`;
          midY = sy + (ty - sy) * (0.36 + (idx % 3) * 0.14);
        }

        const marker =
          e.category === 'cosmic' ? 'url(#arrow-violet)' : e.category === 'consort' ? 'url(#arrow-consort)' : 'url(#arrow-gold)';

        return `
          <g class="lineage-edge-wrap" data-from="${esc(e.from)}" data-to="${esc(e.to)}" data-rel="${esc(e.relation)}">
            <path d="${pathD}" stroke="transparent" stroke-width="14" fill="none" />
            <path class="lineage-edge" d="${pathD}" stroke="${col}" stroke-width="1.85" opacity="0.72" ${dash} marker-end="${marker}" />
            <text
              class="lineage-edge-label"
              data-default-opacity="${defaultLabelOpacity}"
              x="${midX}"
              y="${midY - 5}"
              text-anchor="middle"
              fill="${col}"
              font-size="11"
              font-weight="600"
              opacity="${defaultLabelOpacity}"
              style="pointer-events:none;paint-order:stroke;stroke:#0b0c10;stroke-width:4px;transition:opacity 0.16s ease;"
            >
              ${esc(e.relation)}
            </text>
          </g>
        `;
      })
      .join('');

    const nodesSvg = Array.from(posById.values())
      .map((n) => {
        const isCosmic = n.tier <= 1;
        const isHighlighted = focusNodeId && n.id === focusNodeId;
        const stroke = isHighlighted ? '#fff2c6' : isCosmic ? '#b99af8' : '#cfa858';
        const bg = isCosmic ? '#171526' : '#161923';
        const displayName = n.name.length > 25 ? n.name.slice(0, 24) + '…' : n.name;
        const subText = n.title || n.group || '';
        const displaySub = subText.length > 30 ? subText.slice(0, 29) + '…' : subText;

        return `
          <g
            class="lineage-node-group" role="link" tabindex="0" aria-label="${esc(n.name)}"
            transform="translate(${n.x - nodeW / 2}, ${n.y - nodeH / 2})"
            data-node-id="${esc(n.id)}"
            data-char-id="${esc(n.char_id || '')}"
            data-god-id="${esc(n.god_id || '')}"
            data-node-name="${esc(n.name)}"
          >
            <rect
              class="lineage-node-rect"
              width="${nodeW}"
              height="${nodeH}"
              rx="8"
              fill="${bg}"
              stroke="${stroke}"
              stroke-width="${isHighlighted ? '2.6' : '1.4'}"
            />
            <text x="${nodeW / 2}" y="26" text-anchor="middle" fill="#faf6eb" font-family="Cinzel, Georgia, serif" font-size="12.5" font-weight="700">
              ${esc(displayName)}
            </text>
            <text x="${nodeW / 2}" y="45" text-anchor="middle" fill="${isCosmic ? '#cbb4ff' : '#cfa858'}" font-size="10.5">
              ${esc(displaySub)}
            </text>
          </g>
        `;
      })
      .join('');

    camera.innerHTML = `<g id="lineage-edges-layer">${edgesSvg}</g><g id="lineage-nodes-layer">${nodesSvg}</g>`;

    // Compute bounding box & auto-fit camera (leave extra bottom margin for legend bar)
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of posById.values()) {
      minX = Math.min(minX, n.x - nodeW / 2 - 48);
      maxX = Math.max(maxX, n.x + nodeW / 2 + 48);
      minY = Math.min(minY, n.y - nodeH / 2 - 78);
      maxY = Math.max(maxY, n.y + nodeH / 2 + 135);
    }

    const cam = { x: 0, y: 0, scale: 1 };
    function applyCam() {
      camera.setAttribute('transform', `translate(${cam.x}, ${cam.y}) scale(${cam.scale})`);
    }
    function fitGraph() {
      const rect = wrap.getBoundingClientRect();
      const w = rect.width || 1000;
      const h = rect.height || 680;
      const gw = Math.max(maxX - minX, 300);
      const gh = Math.max(maxY - minY, 300);
      cam.scale = Math.min(Math.max(Math.min(w / gw, h / gh) * 0.95, 0.18), 1.35);
      cam.x = w / 2 - ((minX + maxX) / 2) * cam.scale;
      cam.y = h / 2 - ((minY + maxY) / 2) * cam.scale;
      applyCam();
    }
    fitGraph();

    // Pan & Zoom interactions
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let moved = false;

    svg.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('.lineage-node-group')) { moved = false; return; }
      svg.setPointerCapture(ev.pointerId);
      dragging = true;
      moved = false;
      startX = ev.clientX - cam.x;
      startY = ev.clientY - cam.y;
    });
    svg.addEventListener('pointermove', (ev) => {
      if (!dragging) return;
      if (Math.abs(ev.clientX - startX - cam.x) > 4 || Math.abs(ev.clientY - startY - cam.y) > 4) {
        moved = true;
      }
      cam.x = ev.clientX - startX;
      cam.y = ev.clientY - startY;
      applyCam();
    });
    svg.addEventListener('lostpointercapture', () => {
      dragging = false;
    });

    svg.addEventListener(
      'wheel',
      (ev) => {
        ev.preventDefault();
        const factor = ev.deltaY < 0 ? 1.12 : 0.89;
        const nextScale = Math.min(Math.max(cam.scale * factor, 0.25), 2.5);
        const rect = svg.getBoundingClientRect();
        const mx = ev.clientX - rect.left;
        const my = ev.clientY - rect.top;
        cam.x = mx - ((mx - cam.x) / cam.scale) * nextScale;
        cam.y = my - ((my - cam.y) / cam.scale) * nextScale;
        cam.scale = nextScale;
        applyCam();
      },
      { passive: false }
    );

    const zIn = document.getElementById('lineage-zoom-in');
    const zOut = document.getElementById('lineage-zoom-out');
    const zReset = document.getElementById('lineage-reset');
    if (zIn) zIn.addEventListener('click', () => { cam.scale = Math.min(cam.scale * 1.2, 2.5); applyCam(); });
    if (zOut) zOut.addEventListener('click', () => { cam.scale = Math.max(cam.scale * 0.83, 0.25); applyCam(); });
    if (zReset) zReset.addEventListener('click', fitGraph);

    // Hover highlight & Node click -> Character Dossier / God Drawer
    const nodeEls = camera.querySelectorAll('.lineage-node-group');
    const edgeWraps = camera.querySelectorAll('.lineage-edge-wrap');
    const inspector = document.getElementById('lineage-inspector');
    const defaultInspectorHtml =
      '<span>Focus a figure or point to a bond to see its connections.</span>';

    function resetLineageHighlight() {
      edgeWraps.forEach((ew) => {
        ew.style.opacity = '1';
        const lbl = ew.querySelector('.lineage-edge-label');
        if (lbl) lbl.setAttribute('opacity', lbl.getAttribute('data-default-opacity') || '0');
      });
      nodeEls.forEach((other) => (other.style.opacity = '1'));
      if (inspector) inspector.innerHTML = defaultInspectorHtml;
    }

    edgeWraps.forEach((ew) => {
      ew.addEventListener('mouseenter', () => {
        const f = ew.getAttribute('data-from');
        const t = ew.getAttribute('data-to');
        const rel = ew.getAttribute('data-rel') || '';
        const fn = posById.get(f);
        const tn = posById.get(t);
        edgeWraps.forEach((other) => {
          const hit = other === ew;
          other.style.opacity = hit ? '1' : '0.15';
          const lbl = other.querySelector('.lineage-edge-label');
          if (lbl) lbl.setAttribute('opacity', hit ? '1' : '0');
        });
        nodeEls.forEach((nel) => {
          const id = nel.getAttribute('data-node-id');
          nel.style.opacity = id === f || id === t ? '1' : '0.25';
        });
        if (inspector && fn && tn) {
          inspector.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;"><strong style="color:var(--gold-bright);">${esc(fn.name)}</strong> → <strong style="color:var(--gold-bright);">${esc(tn.name)}</strong>: ${esc(rel)}</span>`;
        }
      });
      ew.addEventListener('mouseleave', resetLineageHighlight);
    });

    nodeEls.forEach((nel) => {
      const nid = nel.getAttribute('data-node-id');
      nel.addEventListener('mouseenter', () => {
        const connected = new Set([nid]);
        const relSummaries = [];
        edgeWraps.forEach((ew) => {
          const f = ew.getAttribute('data-from');
          const t = ew.getAttribute('data-to');
          const rel = ew.getAttribute('data-rel') || '';
          const hit = f === nid || t === nid;
          if (hit) {
            connected.add(f);
            connected.add(t);
            const otherNode = posById.get(f === nid ? t : f);
            if (otherNode) relSummaries.push(`${otherNode.name} (${rel})`);
          }
          ew.style.opacity = hit ? '1' : '0.12';
          const lbl = ew.querySelector('.lineage-edge-label');
          if (lbl) lbl.setAttribute('opacity', hit ? '1' : '0');
        });
        nodeEls.forEach((other) => {
          other.style.opacity = connected.has(other.getAttribute('data-node-id')) ? '1' : '0.2';
        });
        const curNode = posById.get(nid);
        if (inspector && curNode) {
          const bondsText = relSummaries.slice(0, 4).join(' • ') + (relSummaries.length > 4 ? ` (+${relSummaries.length - 4} more)` : '');
          inspector.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;"><strong style="color:var(--gold-bright);">${esc(curNode.name)}</strong>${bondsText ? ' — ' + esc(bondsText) : ''}</span>`;
        }
      });
      nel.addEventListener('focus', () => nel.dispatchEvent(new Event('mouseenter')));
      nel.addEventListener('blur', resetLineageHighlight);
      nel.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { moved = false; nel.dispatchEvent(new MouseEvent('click')); }
      });
      nel.addEventListener('mouseleave', resetLineageHighlight);

      nel.addEventListener('click', () => {
        if (moved) return;
        const charId = nel.getAttribute('data-char-id');
        const godId = nel.getAttribute('data-god-id');
        const nodeName = nel.getAttribute('data-node-name');
        if (charId && CHAR_BY_ID.has(charId)) {
          window.location.hash = `#characters/${charId}`;
        } else if (godId && GOD_BY_ID.has(godId)) {
          openGodDrawer(godId);
        } else {
          handleEntityChipClick(nodeName);
        }
      });
    });
  }

  // ==========================================================================
  // VIEW 6: ALL POSSIBLE ENDINGS (#endings)
  // ==========================================================================

  function renderEndingsView(focusId) {
    const endings = ENDINGS_BUNDLE.endings || [];
    if (!endings.length) {
      return `<div class="empty-panel"><h2>Endings</h2><p>No ending entries compiled yet.</p></div>`;
    }

    const matrixRows = endings
      .map(
        (e) => `
        <tr>
          <td><a href="#endings/${esc(e.id)}">${esc(e.name)}</a></td>
          <td>${dlcBadge(e.dlc)}</td>
          <td>${esc(e.patron_or_architect || '—')}</td>
          <td><span style="color:var(--gold-bright);">${esc(e.mending_item || '—')}</span></td>
          <td>${esc(e.type)}</td>
        </tr>
      `
      )
      .join('');

    const cardsHtml = endings
      .map((e) => {
        const stepsHtml = (e.unlock_steps || [])
          .map((st, idx) => {
            const checkKey = `${e.id}_${idx}`;
            const checked = state.unlockChecks[checkKey] ? 'checked' : '';
            return `
              <li>
                <input type="checkbox" data-ending-check="${esc(checkKey)}" id="chk-${esc(checkKey)}" ${checked} />
                <label for="chk-${esc(checkKey)}" style="cursor:pointer;flex:1;">${escMd(st)}</label>
              </li>
            `;
          })
          .join('');

        const transcriptHtml = (e.verbatim_transcript || []).length
          ? `
            <div style="margin:20px 0;">
              <div class="section-kicker" style="margin-bottom:10px;">VERBATIM CINEMATIC TRANSCRIPT</div>
              ${e.verbatim_transcript
                .map(
                  (t) => `
                  <div class="quote-placard">
                    <p class="quote-text">“${esc(t.line)}”</p>
                    <div class="quote-attr">— ${esc(t.speaker)}${t.context ? ` (${esc(t.context)})` : ''}</div>
                    ${t.line_ids?.length ? `<a href="${linePath(t.speaker_id,t.line_ids[0])}">Open transcript</a>` : ''}
                  </div>
                `
                )
                .join('')}
            </div>
          `
          : '';

        const analysisHtml =
          e.analysis_sections && e.analysis_sections.length > 0
            ? e.analysis_sections
                .map(
                  (s) =>
                    `<h4 class="prose-subheading">${esc(s.heading)}</h4><div class="prose-body">${renderParagraphs(s.body)}</div>`
                )
                .join('')
            : `<div class="prose-body">${renderParagraphs(e.translation_and_lore_analysis)}</div>`;

        return `
          <article class="ending-card" id="end-${esc(e.id)}" data-archive-ending="${esc(e.id)}">
            <div class="section-kicker">${e.kind === 'variant' ? 'Epilogue variant' : e.kind === 'expansion' ? 'Expansion finale' : 'Base game ending'}</div>
            <div class="card-badges" style="margin-bottom:8px;">
              ${dlcBadge(e.dlc)}
              <span class="badge badge-cat">${esc(e.type)}</span>
              ${e.mending_item ? `<span class="badge badge-cat">Catalyst: ${esc(e.mending_item)}</span>` : ''}
            </div>
            <h2 class="chapter-title" style="font-size:1.55rem;margin-top:4px;">${esc(e.name)}</h2>
            ${
              e.patron_or_architect
                ? `<div style="color:var(--gold-primary);font-size:0.9rem;margin-bottom:12px;">Architect / Patron: <strong>${esc(e.patron_or_architect)}</strong></div>`
                : ''
            }
            <p style="color:var(--text-secondary);font-size:0.98rem;line-height:1.7;">${escMd(e.summary)}</p>

            ${
              stepsHtml
                ? `<div style="margin:20px 0;">
                     <div class="section-kicker">INTERACTIVE UNLOCK CHECKLIST</div>
                     <ul class="checklist-steps">${stepsHtml}</ul>
                   </div>`
                : ''
            }

            ${
              e.point_of_no_return
                ? `<div class="key-events-strip" style="border-left-color:var(--crimson-accent);margin:16px 0;">
                     <div class="key-events-title" style="color:var(--crimson-accent);">Point of No Return &amp; Lockout Notes</div>
                     <div style="font-size:0.89rem;color:var(--text-secondary);">${escMd(e.point_of_no_return)}</div>
                   </div>`
                : ''
            }

            ${transcriptHtml}

            <div style="margin-top:20px;">
              <div class="section-kicker" style="margin-bottom:10px;">PHILOSOPHICAL &amp; TRANSLATION ANALYSIS</div>
              ${analysisHtml}
            </div>

            ${renderCitationsBlock(e.citations, e.patron_or_architect ? [e.patron_or_architect] : [])}
          </article>
        `;
      })
      .join('');

    setTimeout(() => {
      document.querySelectorAll('[data-ending-check]').forEach((box) => {
        box.addEventListener('change', () => {
          const k = box.getAttribute('data-ending-check');
          state.unlockChecks[k] = box.checked;
          saveChecks();
        });
      });
      if (focusId) {
        const el = document.getElementById(`end-${focusId}`);
        if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
      }
    }, 20);

    return `
      <div class="section-head">
        <div class="section-kicker">FATES OF THE ELDEN RING &amp; GATE OF DIVINITY</div>
        <h1 class="section-title">Endings &amp; epilogues</h1>
        <p class="section-desc">Compare six endings, one variation on the Frenzied Flame epilogue and the Shadow of the Erdtree finale. The expansion does not add a seventh ending to the base game.</p>
      </div>

      <p class="matrix-hint">Scroll the table sideways for patrons, catalysts and classifications.</p>
      <div class="matrix-table-wrap" role="region" aria-label="Ending comparison" tabindex="0">
        <table class="codex-table">
          <thead>
            <tr>
              <th>Ending / Conclusion</th>
              <th>Scope</th>
              <th>Patron / Architect</th>
              <th>Mending Rune / Catalyst</th>
              <th>Classification</th>
            </tr>
          </thead>
          <tbody>${matrixRows}</tbody>
        </table>
      </div>

      <div>${cardsHtml}</div>
    `;
  }

  // ==========================================================================
  // VIEW 7: COMPLETE DIALOGUE ARCHIVE (#dialogue)
  // ==========================================================================

  function renderDialogueView(speakerIdParam, fmgIdParam) {
    const allSpeakers = DIALOGUE_BUNDLE.speakers || [];
    if (!allSpeakers.length) {
      return `<div class="empty-panel"><h2>Dialogue Archive</h2><p>No dialogue lines compiled yet.</p></div>`;
    }

    if (speakerIdParam && SPEAKER_BY_ID.has(speakerIdParam)) state.dialogueFilter.speakerId = speakerIdParam;
    const cut = state.dialogueFilter.cut;
    const spSearchFold = fold(state.dialogueFilter.speakerSearch.trim());
    const visibleSpeakers = cut === 'all' ? allSpeakers : allSpeakers.map(sp => {
      const sections = sp.sections.map(sec => ({...sec, lines:sec.lines.filter(ln => includeLine(ln,cut))}))
        .filter(sec => sec.lines.length);
      return {...sp, sections, line_count:sections.reduce((n,sec) => n + sec.lines.length, 0)};
    }).filter(sp => sp.line_count);
    const filteredSpeakers = visibleSpeakers
      .filter((sp) => {
        if (!matchesDlcFilter(sp.dlc, state.dialogueFilter.dlc)) return false;
        if (spSearchFold) {
          const hay = fold(`${sp.name} ${sp.title} ${sp.region}`);
          if (!hay.includes(spSearchFold)) return false;
        }
        return true;
      })
      .sort((a, b) =>
        state.dialogueFilter.sort === 'az'
          ? a.name.localeCompare(b.name)
          : (b.line_count || 0) - (a.line_count || 0)
      );

    let activeSpeaker =
      filteredSpeakers.find((s) => s.speaker_id === state.dialogueFilter.speakerId) ||
      filteredSpeakers[0];
    state.dialogueFilter.speakerId = activeSpeaker?.speaker_id;
    if (speakerIdParam && speakerIdParam !== activeSpeaker?.speaker_id) state.params = [];
    if (state.dialogueFilter.quoteSearch || cut !== 'all') state.params = state.params.slice(0,1);

    const speakerButtonsHtml = filteredSpeakers
      .map(
        (sp) => `
        <button
          type="button"
          class="speaker-item-btn ${activeSpeaker && sp.speaker_id === activeSpeaker.speaker_id && !state.dialogueFilter.quoteSearch ? 'active' : ''}"
          data-select-speaker="${esc(sp.speaker_id)}"
        >
          <div style="min-width:0;">
            <span class="speaker-item-name">${esc(sp.name)}</span>
            <span class="speaker-item-sub">${esc(sp.dlc === 'Shadow of the Erdtree' ? 'SotE' : 'Base')}${sp.region ? ' • ' + esc(sp.region) : ''}</span>
          </div>
          <span class="nav-badge">${fmtNum(sp.line_count)}</span>
        </button>
      `
      )
      .join('');

    // Determine right pane: Cross-Speaker Quote Search vs Active Speaker Full Transcript
    let rightPaneHtml = '';
    const quoteQ = state.dialogueFilter.quoteSearch.trim();

    if (quoteQ) {
      const qFold = fold(quoteQ);
      const lineHits = [];
      for (const sp of visibleSpeakers) {
        if (!matchesDlcFilter(sp.dlc, state.dialogueFilter.dlc)) continue;
        for (const sec of sp.sections || []) {
          for (const ln of sec.lines || []) {
            if (fold(ln.text).includes(qFold) || String(ln.fmg_id) === qFold) {
              lineHits.push({ sp, sec, ln });
            }
          }
        }
      }
      const shownHits = lineHits.slice(0, state.dialogueFilter.page * PAGE_SIZE);
      rightPaneHtml = `
        <div class="dialogue-transcript-panel">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:18px;">
            <div>
              <div class="section-kicker">CROSS-SPEAKER QUOTE SEARCH</div>
              <h2 class="chapter-title" style="margin:2px 0;">${fmtNum(lineHits.length)} Text records Matching “${esc(quoteQ)}”</h2>
            </div>
            <button type="button" class="btn-outline" id="clear-quote-search-btn">Clear Quote Search</button>
          </div>
          ${
            shownHits.length
              ? shownHits
                  .map(
                    ({ sp, sec, ln }) => `
                    <div class="dialogue-section-box" style="margin-bottom:10px;">
                      <div class="dialogue-section-head">
                        <a href="${linePath(sp.speaker_id, ln.fmg_id)}">${esc(sp.name)} · ${esc(sec.context)}</a>
                        <div>
                          ${dlcBadge(sp.dlc)}
                          <span class="badge-fmg">#${esc(ln.fmg_id)}</span>
                        </div>
                      </div>
                      <div class="dialogue-line-row" data-archive-line="${ln.fmg_id}" data-archive-speaker="${esc(sp.speaker_id)}">
                        <div class="dialogue-line-text">${cutBadge(ln)}${highlightText(ln.text, quoteQ)}</div>
                        <button type="button" class="copy-mini-btn" data-copy-line="${copyLine(sp,sec,ln)}">Copy</button>
                      </div>
                    </div>
                  `
                  )
                  .join('')
              : `<div class="empty-panel"><p>No verbatim dialogue lines contain “${esc(quoteQ)}”.</p></div>`
          }
          ${
            shownHits.length < lineHits.length
              ? `<div class="load-more-wrap">
                   <button type="button" class="btn-outline" id="dialogue-more-hits-btn">
                     Show More Lines (${fmtNum(lineHits.length - shownHits.length)} remaining)
                   </button>
                 </div>`
              : ''
          }
        </div>
      `;
    } else if (activeSpeaker) {
      const linkedChars = (XREF.speaker_to_chars && XREF.speaker_to_chars[activeSpeaker.speaker_id]) || [];
      const linkedCharId = linkedChars[0] || activeSpeaker.character_id || '';
      const spMedia = linkedCharId ? getMedia('characters', linkedCharId) : [];
      let spMediaIdx = 0;
      if (spMedia.length > 1 && activeSpeaker.dlc === 'Shadow of the Erdtree') {
        const soteIdx = spMedia.findIndex((im) => /shadow|sote/i.test(im.game || ''));
        if (soteIdx >= 0) spMediaIdx = soteIdx;
      }
      const spAvatar = spMedia[spMediaIdx] || null;

      const dossierBtns = linkedChars
        .map((cid) => CHAR_BY_ID.get(cid))
        .filter(Boolean)
        .map(
          (c) =>
            `<button type="button" class="btn-outline" data-nav-hash="#characters/${esc(c.id)}">
               View ${esc(c.name)} Dossier →
             </button>`
        )
        .join('');

      rightPaneHtml = `
        <div class="dialogue-transcript-panel">
          <header class="dialogue-transcript-header">
            <div class="dialogue-transcript-identity">
              <div class="card-badges" style="margin-bottom:10px;">
                ${dlcBadge(activeSpeaker.dlc)}
                <span class="badge badge-cat">${fmtNum(activeSpeaker.line_count)} Text records</span>
                <span class="badge badge-cat">${(activeSpeaker.sections || []).length} Sections</span>
              </div>
              ${
                spAvatar
                  ? `<div class="dialogue-speaker-head">
                       <button type="button" class="dialogue-speaker-avatar" data-lightbox-section="characters" data-lightbox-id="${esc(linkedCharId)}" data-lightbox-index="${spMediaIdx}" aria-label="Inspect portrait of ${esc(activeSpeaker.name)}">
                         <img src="${esc(spAvatar.file)}" alt="${esc(spAvatar.alt || activeSpeaker.name)}" loading="lazy" decoding="async" style="object-position:${safeObjectPosition(spAvatar.position, '50% 20%')}"${mediaDimsAttrs(spAvatar)} />
                       </button>
                       <div class="dialogue-speaker-meta">
                         <h2 class="dossier-name" style="margin:0;">${esc(activeSpeaker.name)}</h2>
                         ${activeSpeaker.title ? `<div class="dialogue-speaker-role">${esc(activeSpeaker.title)}</div>` : ''}
                         ${activeSpeaker.region ? `<div class="dialogue-speaker-region">Regions: ${esc(activeSpeaker.region)}</div>` : ''}
                       </div>
                     </div>`
                  : `<h2 class="dossier-name" style="margin:0;">${esc(activeSpeaker.name)}</h2>
                     ${activeSpeaker.title ? `<div class="dialogue-speaker-role">${esc(activeSpeaker.title)}</div>` : ''}
                     ${activeSpeaker.region ? `<div class="dialogue-speaker-region">Regions: ${esc(activeSpeaker.region)}</div>` : ''}`
              }
            </div>
            ${dossierBtns ? `<div class="dialogue-transcript-actions">${dossierBtns}</div>` : ''}
          </header>

          ${(activeSpeaker.sections || [])
            .map(
              (sec) => `
              <div class="dialogue-section-box">
                <div class="dialogue-section-head">
                  <span>${esc(sec.context)}</span>
                  <span class="badge-fmg">${sec.lines.length} lines</span>
                </div>
                ${sec.lines
                  .map(
                    (ln) => `
                    <div class="dialogue-line-row" id="fmg-${esc(ln.fmg_id)}" data-archive-line="${ln.fmg_id}" data-archive-speaker="${esc(activeSpeaker.speaker_id)}" ${
                      String(ln.fmg_id) === String(fmgIdParam)
                        ? 'style="background:rgba(207,168,88,0.16);border-left:3px solid var(--gold-bright);"'
                        : ''
                    }>
                      <a class="badge-fmg" href="${linePath(activeSpeaker.speaker_id, ln.fmg_id)}">#${ln.fmg_id}</a>
                      <div class="dialogue-line-text">${cutBadge(ln)}${esc(ln.text)}${ln.notes && !ln.cut ? ` <span class="line-notes">[${esc(ln.notes)}]</span>` : ''}</div>
                      <button type="button" class="copy-mini-btn" data-copy-line="${copyLine(activeSpeaker,sec,ln)}">Copy</button>
                    </div>
                  `
                  )
                  .join('')}
              </div>
            `
            )
            .join('')}
        </div>
      `;
    } else {
      rightPaneHtml = '<div class="empty-panel">No matching speakers. Try another name or clear the filters.</div>';
    }

    setTimeout(() => {
      bindDialogueEvents();
      if (fmgIdParam) {
        const lineEl = document.getElementById(`fmg-${fmgIdParam}`);
        if (lineEl) lineEl.scrollIntoView({ behavior: 'instant', block: 'center' });
      }
    }, 20);

    return `
      <div class="section-head">
        <div class="section-kicker">ENGLISH GAME TEXT</div>
        <h1 class="section-title">Dialogue archive</h1>
        <p class="section-desc">${fmtNum(DIALOGUE_BUNDLE.meta.total_lines)} records across ${allSpeakers.length} speaker and text groups. Includes conversations, prompts, inscriptions and unused writing. Filters use the archive’s annotations.</p>
      </div>

      <div class="filter-bar">
        <div class="filter-pills">
          <button type="button" class="filter-pill ${state.dialogueFilter.dlc === 'All' ? 'active' : ''}" data-dlg-dlc="All">All</button>
          <button type="button" class="filter-pill ${state.dialogueFilter.dlc === 'Base Game' ? 'active' : ''}" data-dlg-dlc="Base Game">Base Game</button>
          <button type="button" class="filter-pill sote-pill ${state.dialogueFilter.dlc === 'Shadow of the Erdtree' ? 'active' : ''}" data-dlg-dlc="Shadow of the Erdtree">Shadow of the Erdtree</button>
        </div>

        ${cutPicker(cut)}
        <select class="filter-select" id="dlg-sort-select" aria-label="Sort speakers">
          <option value="lines" ${state.dialogueFilter.sort === 'lines' ? 'selected' : ''}>Sort Speakers: Most Lines</option>
          <option value="az" ${state.dialogueFilter.sort === 'az' ? 'selected' : ''}>Sort Speakers: A – Z</option>
        </select>

        <input
          type="search"
          class="filter-input"
          id="dlg-quote-input"
          placeholder="Search exact quotes or FMG IDs across ALL speakers (e.g. 'Curse you, Bayle')..."
          value="${esc(state.dialogueFilter.quoteSearch)}"
          aria-label="Search quotes across all speakers"
        />
      </div>

      <div class="dialogue-layout">
        <aside class="speaker-list-panel" aria-label="Speakers Directory">
          <div style="padding:10px;border-bottom:1px solid var(--border-subtle);">
            <input
              type="search"
              class="filter-input"
              id="dlg-speaker-filter"
              style="width:100%;min-width:0;"
              placeholder="Filter ${filteredSpeakers.length} speakers..."
              value="${esc(state.dialogueFilter.speakerSearch)}"
              aria-label="Filter speaker names"
            />
          </div>
          <div class="speaker-list-scroll">${speakerButtonsHtml}</div>
        </aside>

        <div>${rightPaneHtml}</div>
      </div>
    `;
  }

  function bindDialogueEvents() {
    document.querySelectorAll('[data-dlg-dlc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dialogueFilter.dlc = btn.getAttribute('data-dlg-dlc');
        state.dialogueFilter.page = 1;
        rerenderMainOnly();
      });
    });

    const sortSel = document.getElementById('dlg-sort-select');
    if (sortSel) {
      sortSel.addEventListener('change', () => {
        state.dialogueFilter.sort = sortSel.value;
        rerenderMainOnly();
      });
    }

    const spInp = document.getElementById('dlg-speaker-filter');
    if (spInp) {
      spInp.addEventListener('input', () => {
        const pos = spInp.selectionStart;
        state.dialogueFilter.speakerSearch = spInp.value;
        rerenderMainOnly();
        const next = document.getElementById('dlg-speaker-filter');
        if (next) {
          next.focus();
          try { next.setSelectionRange(pos, pos); } catch (_e) {}
        }
      });
    }

    const qtInp = document.getElementById('dlg-quote-input');
    if (qtInp) {
      qtInp.addEventListener('input', () => {
        const pos = qtInp.selectionStart;
        state.dialogueFilter.quoteSearch = qtInp.value;
        state.dialogueFilter.page = 1;
        rerenderMainOnly();
        const next = document.getElementById('dlg-quote-input');
        if (next) {
          next.focus();
          try { next.setSelectionRange(pos, pos); } catch (_e) {}
        }
      });
    }

    const clearQt = document.getElementById('clear-quote-search-btn');
    if (clearQt) {
      clearQt.addEventListener('click', () => {
        state.dialogueFilter.quoteSearch = '';
        rerenderMainOnly();
      });
    }

    const moreHits = document.getElementById('dialogue-more-hits-btn');
    if (moreHits) {
      moreHits.addEventListener('click', () => {
        state.dialogueFilter.page++;
        rerenderMainOnly();
      });
    }

    document.querySelectorAll('[data-select-speaker]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.getAttribute('data-select-speaker');
        state.dialogueFilter.speakerId = sid;
        state.dialogueFilter.quoteSearch = '';
        state.params = [sid];
        rerenderMainOnly();
        const target = document.querySelector('main .dialogue-transcript-panel');
        if (target) { target.tabIndex = -1; target.focus({preventScroll:true}); target.scrollIntoView({block:'start'}); }
      });
    });
  }

  // ==========================================================================
  // VIEW 8: COMPLETE ITEM COMPENDIUM (#items)
  // ==========================================================================

  function renderItemsView() {
    const allItems = ITEMS_BUNDLE.items || [];
    const loadingScreens = ITEMS_BUNDLE.loading_screens || [];
    const catMap = ITEMS_BUNDLE.meta && ITEMS_BUNDLE.meta.categories ? ITEMS_BUNDLE.meta.categories : {};
    const categoryNames = Object.keys(catMap).sort();


    const isLoadingView = state.itemFilter.category === 'Loading Screens';
    const qFold = fold(state.itemFilter.q.trim());

    // Build available subcategories for the selected category
    const subcatSet = new Set();
    if (!isLoadingView) {
      for (const it of allItems) {
        if (state.itemFilter.category === 'All' || it.category === state.itemFilter.category) {
          if (it.subcategory) subcatSet.add(it.subcategory);
        }
      }
    }
    const subcategories = Array.from(subcatSet).sort();

    let filtered = [];
    if (isLoadingView) {
      filtered = loadingScreens.filter((ls) => {
        if (!matchesDlcFilter(ls.dlc, state.itemFilter.dlc)) return false;
        if (qFold && !fold(`${ls.title} ${ls.text}`).includes(qFold)) return false;
        return true;
      });
    } else {
      filtered = allItems.filter((it) => {
        if (!matchesDlcFilter(it.dlc, state.itemFilter.dlc)) return false;
        if (state.itemFilter.category !== 'All' && it.category !== state.itemFilter.category) return false;
        if (state.itemFilter.subcategory !== 'All' && it.subcategory !== state.itemFilter.subcategory) return false;
        if (qFold) {
          if (
            !fold(it.name).includes(qFold) &&
            !fold(it.info).includes(qFold) &&
            !fold(it.caption).includes(qFold) &&
            String(it.fmg_id) !== qFold
          ) {
            return false;
          }
        }
        return true;
      });
    }

    const visible = filtered.slice(0, state.itemFilter.page * PAGE_SIZE);

    const cardsHtml = isLoadingView
      ? visible
          .map((ls) => {
            const ldIcon = getMedia('items', ls.id)[0] || null;
            const ldHead = `
              <div class="card-badges">
                ${dlcBadge(ls.dlc)}
                <span class="badge badge-cat">Loading Screen</span>
              </div>
              <h3 class="card-title">${qFold ? highlightText(ls.title, state.itemFilter.q) : esc(ls.title)}</h3>
            `;
            return `
            <article class="codex-card${ldIcon ? ' has-item-icon' : ''}" data-open-loading="${esc(ls.id)}">
              ${
                ldIcon
                  ? `<div class="item-card-head">
                       <img class="item-card-icon" src="${esc(ldIcon.file)}" alt="${esc(ldIcon.alt || ls.title)}" loading="lazy" decoding="async"${mediaDimsAttrs(ldIcon)} />
                       <div class="item-card-head-text">${ldHead}</div>
                     </div>`
                  : ldHead
              }
              <p class="card-excerpt">${qFold ? highlightText(ls.text, state.itemFilter.q) : esc(ls.text)}</p>
            </article>
          `;
          })
          .join('')
      : visible
          .map((it) => {
            const linkedCount = ((XREF.item_to_chars && XREF.item_to_chars[it.id]) || []).length;
            return renderItemCardHtml(it, {
              query: state.itemFilter.q,
              footerRight: `${linkedCount ? `${linkedCount} Figures • ` : ''}Inspect →`
            });
          })
          .join('');

    setTimeout(() => {
      bindItemFilterEvents();
      if (visible.length < filtered.length) {
        attachInfiniteScroll('items-scroll-sentinel', () => {
          state.itemFilter.page++;
          rerenderMainOnly();
        });
      }
    }, 0);

    return `
      <div class="section-head">
        <div class="section-kicker">ITEMS &amp; SKILLS</div>
        <h1 class="section-title">Item compendium</h1>
        <p class="section-desc">Browse ${fmtNum(allItems.length)} item records, including skills and gestures. Choose Loading Screens in the category menu for ${loadingScreens.length} additional texts.</p>
      </div>

      <div class="filter-bar">
        <div class="filter-pills">
          <button type="button" class="filter-pill ${state.itemFilter.dlc === 'All' ? 'active' : ''}" data-item-dlc="All">All (${fmtNum(allItems.length)})</button>
          <button type="button" class="filter-pill ${state.itemFilter.dlc === 'Base Game' ? 'active' : ''}" data-item-dlc="Base Game">Base Game (${fmtNum(ITEMS_BUNDLE.meta.base_count || 0)})</button>
          <button type="button" class="filter-pill sote-pill ${state.itemFilter.dlc === 'Shadow of the Erdtree' ? 'active' : ''}" data-item-dlc="Shadow of the Erdtree">Shadow of the Erdtree (${fmtNum(ITEMS_BUNDLE.meta.dlc_count || 0)})</button>
        </div>

        <select class="filter-select" id="item-cat-select" aria-label="Filter by item category">
          <option value="All" ${state.itemFilter.category === 'All' ? 'selected' : ''}>All Item Categories (${fmtNum(allItems.length)})</option>
          ${categoryNames
            .map(
              (c) =>
                `<option value="${esc(c)}" ${state.itemFilter.category === c ? 'selected' : ''}>${esc(c)} (${fmtNum(catMap[c])})</option>`
            )
            .join('')}
          ${
            loadingScreens.length
              ? `<option value="Loading Screens" ${isLoadingView ? 'selected' : ''}>Loading Screens (${fmtNum(loadingScreens.length)})</option>`
              : ''
          }
        </select>

        ${
          !isLoadingView && subcategories.length > 1
            ? `<select class="filter-select" id="item-subcat-select" aria-label="Filter by subcategory">
                 <option value="All">All Subcategories</option>
                 ${subcategories
                   .map(
                     (sc) =>
                       `<option value="${esc(sc)}" ${state.itemFilter.subcategory === sc ? 'selected' : ''}>${esc(sc)}</option>`
                   )
                   .join('')}
               </select>`
            : ''
        }

        <input
          type="search"
          class="filter-input"
          id="item-search-input"
          placeholder="Filter items by name, effect, lore caption, or FMG ID..."
          value="${esc(state.itemFilter.q)}"
          aria-label="Filter items"
        />

        <span class="filter-count">Showing ${fmtNum(visible.length)} of ${fmtNum(filtered.length)}</span>
      </div>

      ${
        cardsHtml
          ? `<div class="cards-grid">${cardsHtml}</div>`
          : `<div class="empty-panel"><p>No items match the active filters.</p></div>`
      }

      ${
        visible.length < filtered.length
          ? `<div class="load-more-wrap" id="items-scroll-sentinel">
               <button type="button" class="btn-outline" id="items-load-more-btn">
                 Load More Items (${fmtNum(filtered.length - visible.length)} remaining)
               </button>
             </div>`
          : ''
      }
    `;
  }

  function bindItemFilterEvents() {
    document.querySelectorAll('[data-item-dlc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.itemFilter.dlc = btn.getAttribute('data-item-dlc');
        state.itemFilter.page = 1;
        rerenderMainOnly();
      });
    });

    const catSel = document.getElementById('item-cat-select');
    if (catSel) {
      catSel.addEventListener('change', () => {
        state.itemFilter.category = catSel.value;
        state.itemFilter.subcategory = 'All';
        state.itemFilter.page = 1;
        rerenderMainOnly();
      });
    }

    const subSel = document.getElementById('item-subcat-select');
    if (subSel) {
      subSel.addEventListener('change', () => {
        state.itemFilter.subcategory = subSel.value;
        state.itemFilter.page = 1;
        rerenderMainOnly();
      });
    }

    const inp = document.getElementById('item-search-input');
    if (inp) {
      inp.addEventListener('input', () => {
        const pos = inp.selectionStart;
        state.itemFilter.q = inp.value;
        state.itemFilter.page = 1;
        rerenderMainOnly();
        const next = document.getElementById('item-search-input');
        if (next) {
          next.focus();
          try { next.setSelectionRange(pos, pos); } catch (_e) {}
        }
      });
    }

    const moreBtn = document.getElementById('items-load-more-btn');
    if (moreBtn) {
      moreBtn.addEventListener('click', () => {
        state.itemFilter.page++;
        rerenderMainOnly();
      });
    }
  }

  // ==========================================================================
  // VIEW 9: WORLD, OUTER GODS, FACTIONS & REGIONS (#world)
  // ==========================================================================

  function renderWorldView(subtabParam, focusId) {
    if (subtabParam && ['gods', 'factions', 'regions'].includes(subtabParam)) {
      state.worldTab = subtabParam;
    }

    const gods = WORLD.outer_gods_and_divine_forces || [];
    const factions = WORLD.factions_and_orders || [];
    const regions = WORLD.regions || [];
    const qFold = fold(state.worldQuery.trim());

    let contentHtml = '';

    if (state.worldTab === 'gods') {
      const list = gods.filter(
        (g) =>
          matchesDlcFilter(g.dlc, state.worldDlc) &&
          (!qFold || fold(`${g.name} ${g.domain} ${g.deep_lore}`).includes(qFold))
      );
      contentHtml = list
        .map(
          (g) => `
          <article class="ending-card" id="world-${esc(g.id)}">
            <div class="card-badges" style="margin-bottom:8px;">
              ${dlcBadge(g.dlc)}
              <span class="badge badge-cat">Domain: ${esc(g.domain)}</span>
            </div>
            <h2 class="chapter-title" style="margin-top:4px;">${esc(g.name)}</h2>
            <div class="prose-body">${renderParagraphs(g.deep_lore)}</div>
            ${
              (g.sacred_relics || []).length
                ? `<div class="citations-box">
                     <div class="chips-row">
                       <span class="chips-label">Sacred Relics:</span>
                       ${g.sacred_relics
                         .map(
                           (r) =>
                             `<button type="button" class="cite-chip" data-cite-type="item" data-cite-source="${esc(r)}" data-cite-quote="">
                                <span class="cite-chip-type">Relic</span><span>${esc(r)}</span>
                              </button>`
                         )
                         .join('')}
                     </div>
                   </div>`
                : ''
            }
            ${renderCitationsBlock(g.citations, g.champions_and_vassals)}
          </article>
        `
        )
        .join('');
    } else if (state.worldTab === 'factions') {
      const list = factions.filter(
        (f) =>
          matchesDlcFilter(f.dlc, state.worldDlc) &&
          (!qFold || fold(`${f.name} ${f.headquarters} ${f.ideology} ${f.history}`).includes(qFold))
      );
      contentHtml = list
        .map(
          (f) => `
          <article class="ending-card" id="world-${esc(f.id)}">
            <div class="card-badges" style="margin-bottom:8px;">
              ${dlcBadge(f.dlc)}
              ${f.era ? `<span class="badge badge-cat">${esc(f.era)}</span>` : ''}
              ${f.headquarters ? `<span class="badge badge-cat">Seat: ${esc(f.headquarters)}</span>` : ''}
            </div>
            <h2 class="chapter-title" style="margin-top:4px;">${esc(f.name)}</h2>
            ${f.ideology ? `<p class="era-subtitle" style="font-size:0.96rem;">Creed: ${escMd(f.ideology)}</p>` : ''}
            <div class="prose-body">${renderParagraphs(f.history)}</div>
            ${renderCitationsBlock(f.citations, f.leaders)}
          </article>
        `
        )
        .join('');
    } else {
      const list = regions.filter(
        (r) =>
          matchesDlcFilter(r.dlc, state.worldDlc) &&
          (!qFold || fold(`${r.name} ${r.overview} ${(r.subregions || []).map((s) => s.name + ' ' + s.lore).join(' ')}`).includes(qFold))
      );
      contentHtml = list
        .map((r) => {
          const regMedia = getMedia('places', r.id);
          const firstVista = regMedia[0] || null;
          const vistaHtml = firstVista
            ? `
            <div class="region-vista-wrap" data-media-switcher="places" data-entity-id="${esc(r.id)}">
              <button type="button" class="region-vista-trigger" data-lightbox-section="places" data-lightbox-id="${esc(r.id)}" data-lightbox-index="0" aria-label="Inspect full vista: ${esc(firstVista.alt || r.name)}">
                <img class="region-vista-img" src="${esc(firstVista.file)}" alt="${esc(firstVista.alt || r.name)}" loading="lazy" decoding="async" style="object-position:${safeObjectPosition(firstVista.position, '50% 45%')}"${mediaDimsAttrs(firstVista)} />
                <span class="region-vista-vignette" aria-hidden="true"></span>
                <span class="region-vista-badge">
                  <span class="region-vista-caption">${esc(firstVista.label || firstVista.caption || r.name)}</span>
                  <span class="region-vista-expand" aria-hidden="true">&#10530;</span>
                </span>
              </button>
              ${
                regMedia.length > 1
                  ? `<div class="region-vista-pills" role="group" aria-label="Switch region vista">
                       ${regMedia
                         .map(
                           (im, i) => `
                           <button type="button" class="region-vista-pill${i === 0 ? ' is-active' : ''}" data-switch-media-index="${i}" aria-pressed="${i === 0 ? 'true' : 'false'}">${esc(im.label || `View ${i + 1}`)}</button>`
                         )
                         .join('')}
                     </div>`
                  : ''
              }
            </div>`
            : '';
          return `
          <article class="ending-card${firstVista ? ' has-vista' : ''}" id="world-${esc(r.id)}">
            ${vistaHtml}
            <div class="card-badges" style="margin-bottom:8px;">
              ${dlcBadge(r.dlc)}
              <span class="badge badge-cat">${(r.subregions || []).length} Subregions</span>
            </div>
            <h2 class="chapter-title" style="margin-top:4px;">${esc(r.name)}</h2>
            <div class="prose-body">${renderParagraphs(r.overview)}</div>
            ${
              (r.subregions || []).length
                ? `<div class="cards-grid" style="margin-top:18px;">
                     ${r.subregions
                       .map(
                         (sr) => `
                         <div style="background:var(--bg-inset);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:14px 16px;">
                           <strong style="color:var(--gold-bright);font-family:var(--font-display);display:block;margin-bottom:5px;">${esc(sr.name)}</strong>
                           <span style="font-size:0.87rem;color:var(--text-secondary);line-height:1.58;">${escMd(sr.lore)}</span>
                         </div>
                       `
                       )
                       .join('')}
                   </div>`
                : ''
            }
            ${renderCitationsBlock(r.citations, r.key_bosses_and_npcs)}
          </article>
        `;
        })
        .join('');
    }

    setTimeout(() => {
      document.querySelectorAll('[data-world-dlc]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.worldDlc = btn.getAttribute('data-world-dlc');
          rerenderMainOnly();
        });
      });
      const inp = document.getElementById('world-filter-input');
      if (inp) {
        inp.addEventListener('input', () => {
          const pos = inp.selectionStart;
          state.worldQuery = inp.value;
          rerenderMainOnly();
          const next = document.getElementById('world-filter-input');
          if (next) {
            next.focus();
            try { next.setSelectionRange(pos, pos); } catch (_e) {}
          }
        });
      }
      if (focusId) {
        const el = document.getElementById(`world-${focusId}`);
        if (el) el.scrollIntoView({ behavior: 'instant', block: 'start' });
      }
    }, 20);

    return `
      <div class="section-head">
        <div class="section-kicker">COSMOLOGY, COVENANTS &amp; GEOGRAPHY</div>
        <h1 class="section-title">World, Outer Gods &amp; Factions</h1>
        <p class="section-desc">Atlas of cosmic forces, divine orders, military hosts, underground dynasties, and regions across the Lands Between and the veiled Land of Shadow.</p>
      </div>

      <nav class="subtabs-bar" aria-label="World Atlas Sections">
        <button type="button" class="subtab-btn ${state.worldTab === 'gods' ? 'active' : ''}" data-nav-hash="#world/gods">
          Outer Gods &amp; Divine Forces (${gods.length})
        </button>
        <button type="button" class="subtab-btn ${state.worldTab === 'factions' ? 'active' : ''}" data-nav-hash="#world/factions">
          Factions &amp; Orders (${factions.length})
        </button>
        <button type="button" class="subtab-btn ${state.worldTab === 'regions' ? 'active' : ''}" data-nav-hash="#world/regions">
          Geographic Regions (${regions.length})
        </button>
      </nav>

      <div class="filter-bar">
        <div class="filter-pills">
          <button type="button" class="filter-pill ${state.worldDlc === 'All' ? 'active' : ''}" data-world-dlc="All">All</button>
          <button type="button" class="filter-pill ${state.worldDlc === 'Base Game' ? 'active' : ''}" data-world-dlc="Base Game">Base Game</button>
          <button type="button" class="filter-pill sote-pill ${state.worldDlc === 'Shadow of the Erdtree' ? 'active' : ''}" data-world-dlc="Shadow of the Erdtree">Shadow of the Erdtree</button>
        </div>
        <input
          type="search"
          class="filter-input"
          id="world-filter-input"
          placeholder="Filter cosmology, orders, or subregions..."
          value="${esc(state.worldQuery)}"
          aria-label="Filter world atlas"
        />
      </div>

      ${contentHtml || `<div class="empty-panel"><p>No entries match the active filters.</p></div>`}
    `;
  }

  // ==========================================================================
  // VIEW 10: GLOBAL FACETED SEARCH ENGINE (#search)
  // ==========================================================================

  function renderSearchView() {
    const q = state.searchFilter.q;
    const { matches, facetCounts, elapsedMs } = runGlobalSearch(
      q,
      state.searchFilter.dlc,
      state.searchFilter.subfilter
    );

    const typedMatches =
      state.searchFilter.type === 'All'
        ? matches
        : matches.filter((m) => m.doc.type === state.searchFilter.type);

    const visible = typedMatches.slice(0, state.searchFilter.page * PAGE_SIZE);

    // Build dynamic Category / Speaker options from matching docs
    const subcatCounts = new Map();
    for (const { doc } of matches) {
      if (state.searchFilter.type !== 'All' && doc.type !== state.searchFilter.type) continue;
      if (doc.subcat) {
        subcatCounts.set(doc.subcat, (subcatCounts.get(doc.subcat) || 0) + 1);
      }
    }
    if (state.searchFilter.subfilter !== 'All' && !subcatCounts.has(state.searchFilter.subfilter)) {
      subcatCounts.set(state.searchFilter.subfilter, 0);
    }
    const sortedSubcats = Array.from(subcatCounts.entries()).sort((a, b) => b[1] - a[1]);
    const types = ['All', 'Story', 'Characters', 'Endings', 'Items', 'Dialogue', 'World & Factions'];
    const typeTabsHtml = types
      .map(
        (t) => `
        <button
          type="button"
          class="filter-pill ${state.searchFilter.type === t ? 'active' : ''}"
          data-search-type="${esc(t)}"
        >
          ${esc(t)} (${fmtNum(facetCounts[t] || 0)})
        </button>
      `
      )
      .join('');

    const suggestedQueries = [
      'Marika',
      'Messmer',
      'Curse you, Bayle',
      'Golden Braid',
      'Law of Regression',
      'Age of the Stars',
      'St. Trina',
      'Metyr',
      'Alexander'
    ];

    const hitsHtml = visible
      .map(({ doc }, idx) => {
        const titleHtml = q ? highlightText(doc.title, q) : esc(doc.title);
        const snippetHtml = extractSnippet(doc.rawBody, q, 260);
        return `
          <a class="search-hit-card" data-search-hit-idx="${idx}" href="${esc(doc.action.hash || (doc.action.kind === 'god' ? '#world/gods/' + doc.action.godId : itemLink(doc.action.itemId || doc.action.loadObj?.id)))}">
            <div class="search-hit-top">
              ${cutBadge(doc)}<span class="badge badge-cat">${esc(doc.type)}</span>
              ${dlcBadge(doc.dlc)}
              ${doc.fmgStr ? `<span class="badge-fmg">FMG #${esc(doc.fmgStr)}</span>` : ''}
              <span style="color:var(--gold-primary);font-size:0.8rem;">${esc(doc.sub)}</span>
            </div>
            <div class="search-hit-title">${titleHtml}</div>
            <p class="search-hit-snippet">${snippetHtml}</p>
          </a>
        `;
      })
      .join('');

    setTimeout(() => {
      bindSearchViewEvents(visible);
      if (visible.length < typedMatches.length) {
        attachInfiniteScroll('search-scroll-sentinel', () => {
          state.searchFilter.page++;
          rerenderMainOnly();
        });
      }
    }, 0);

    return `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:18px;">
        <div class="section-head" style="margin-bottom:0;">
          <div class="section-kicker">ELDEN RING · ${fmtNum(SEARCH_DOCS.length)} RECORDS</div>
          <h1 class="section-title">${q ? `Results for “${esc(q)}”` : 'Global Archive Search'}</h1>
        </div>
        ${
          state.previousNonSearchHash && state.previousNonSearchHash !== '#search'
            ? `<button type="button" class="btn-outline" data-nav-hash="${esc(state.previousNonSearchHash)}">Esc • Return to Reading</button>`
            : ''
        }
      </div>

      <div class="suggested-queries" ${q ? 'hidden' : ''}>
        <span class="chips-label">Suggested searches</span>
        ${suggestedQueries
          .map(
            (sq) =>
              `<button type="button" class="entity-chip" data-quick-query="${esc(sq)}">${esc(sq)}</button>`
          )
          .join('')}
      </div>

      <div class="filter-bar" style="flex-direction:column;align-items:stretch;gap:12px;">
        <div class="filter-pills">${typeTabsHtml}</div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
          <div class="filter-pills">
            <button type="button" class="filter-pill ${state.searchFilter.dlc === 'All' ? 'active' : ''}" data-search-dlc="All">All Expansions</button>
            <button type="button" class="filter-pill ${state.searchFilter.dlc === 'Base Game' ? 'active' : ''}" data-search-dlc="Base Game">Base Game</button>
            <button type="button" class="filter-pill sote-pill ${state.searchFilter.dlc === 'Shadow of the Erdtree' ? 'active' : ''}" data-search-dlc="Shadow of the Erdtree">Shadow of the Erdtree</button>
          </div>
          ${cutPicker(state.searchFilter.cut)}
          <select class="filter-select" id="search-subfilter-select" aria-label="Filter search by category or speaker">
            <option value="All" ${state.searchFilter.subfilter === 'All' ? 'selected' : ''}>All Categories &amp; Speakers (${sortedSubcats.length})</option>
            ${sortedSubcats

              .map(
                ([sc, cnt]) =>
                  `<option value="${esc(sc)}" ${state.searchFilter.subfilter === sc ? 'selected' : ''}>${esc(sc)} (${fmtNum(cnt)})</option>`
              )
              .join('')}
          </select>
          <span class="filter-count">Showing ${fmtNum(visible.length)} of ${fmtNum(typedMatches.length)} matches (${elapsedMs.toFixed(1)} ms)</span>
          <button class="btn-outline" type="button" data-copy-link="#search" id="copy-search-link">Copy search link</button>
        </div>
      </div>

      ${
        hitsHtml
          ? `<div class="search-results-list">${hitsHtml}</div>`
          : `<div class="empty-panel"><h3>No Matches Found</h3><p>Try broadening your expansion/category filter or checking spelling.</p></div>`
      }

      ${
        visible.length < typedMatches.length
          ? `<div class="load-more-wrap" id="search-scroll-sentinel">
               <button type="button" class="btn-outline" id="search-load-more-btn">
                 Load More Results (${fmtNum(typedMatches.length - visible.length)} remaining)
               </button>
             </div>`
          : ''
      }
    `;
  }

  function bindSearchViewEvents(visibleResults) {
    document.querySelectorAll('[data-search-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.searchFilter.type = btn.getAttribute('data-search-type');
        state.searchFilter.subfilter = 'All';
        state.searchFilter.page = 1;
        rerenderMainOnly();
      });
    });

    const subSel = document.getElementById('search-subfilter-select');
    if (subSel) {
      subSel.addEventListener('change', () => {
        state.searchFilter.subfilter = subSel.value;
        state.searchFilter.page = 1;
        rerenderMainOnly();
      });
    }

    document.querySelectorAll('[data-search-dlc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.searchFilter.dlc = btn.getAttribute('data-search-dlc');
        state.searchFilter.page = 1;
        rerenderMainOnly();
      });
    });

    document.querySelectorAll('[data-quick-query]').forEach((btn) => {
      btn.addEventListener('click', () => {
        triggerGlobalSearch(btn.getAttribute('data-quick-query'));
      });
    });

    document.querySelectorAll('[data-search-hit-idx]').forEach((card) => {
      card.addEventListener('click', (ev) => {
        if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
        ev.preventDefault();
        const idx = Number(card.getAttribute('data-search-hit-idx'));
        const entry = visibleResults[idx];
        if (!entry) return;
        const act = entry.doc.action;
        if (act.kind === 'item') {
          showItem(act.itemId, state.searchFilter.q);
        } else if (act.kind === 'loading') {
          showItem(act.loadObj.id);
        } else if (act.kind === 'god') {
          location.hash = '#world/gods/' + act.godId;
        } else if (act.kind === 'route') {
          window.location.hash = act.hash;
        }
      });
    });

    const moreBtn = document.getElementById('search-load-more-btn');
    if (moreBtn) {
      moreBtn.addEventListener('click', () => {
        state.searchFilter.page++;
        rerenderMainOnly();
      });
    }
  }

  // ==========================================================================
  // ROUTER, GLOBAL DELEGATION & KEYBOARD SHORTCUTS
  // ==========================================================================

  const ROUTE_LABELS = {
    overview: 'Overview Dashboard',
    story: 'The Complete Story',
    mysteries: 'Central Mysteries',
    characters: 'Characters Encyclopedia',
    lineage: 'Royal & Cosmic Lineage Graph',
    endings: 'Endings and epilogues',
    dialogue: 'Dialogue archive',
    items: 'Item compendium',
    world: 'World, Outer Gods & Factions',
    search: 'Global Archive Search'
  };

  const queryFields = {
    search: ['searchFilter', {q:'', type:'All', dlc:'All', subfilter:'All', cut:'all', page:1}],
    items: ['itemFilter', {q:'', dlc:'All', category:'All', subcategory:'All', page:1}],
    characters: ['charFilter', {q:'', dlc:'All', category:'All', affiliation:'All', page:1}],
    dialogue: ['dialogueFilter', {speakerSearch:'', quoteSearch:'', dlc:'All', sort:'lines', cut:'all', page:1}],
    world: [null, {worldDlc:'All', worldQuery:''}],
    lineage: [null, {lineageGroup:'All'}]
  };
  const aliases = {worldDlc:'dlc', worldQuery:'q', lineageGroup:'group', speakerSearch:'speaker', quoteSearch:'q'};
  const baseTitle = 'Elden Ring · The Codex of the Erdtree';
  function parseHash() {
    const raw = (location.hash || '#overview').slice(1);
    const path = raw.split('?')[0];
    const segments = path.split('/').filter(Boolean).map(s => {
      try { return decodeURIComponent(s); } catch { return s; }
    });
    const route = Object.hasOwn(ROUTE_LABELS, segments[0]) ? segments[0] : 'overview';
    const params = segments.slice(1);
    const query = new URLSearchParams(raw.slice(path.length + 1));
    if (route === 'items' && !params.length && query.has('id')) params.push(query.get('id'));
    if (route === 'dialogue' && params[0] === 'radahn_consort' && ['21041000','21041100','21041200','21041300'].includes(params[1])) {
      params[0] = 'miquella';
      history.replaceState(history.state, '', linePath(...params));
    }
    return {route, params, query};
  }

  function restoreFilters(route, params, query) {
    if (queryFields[route]) {
      const [name, defaults] = queryFields[route];
      const target = name ? state[name] : state;
      for (const [key, fallback] of Object.entries(defaults)) {
        const raw = query.get(aliases[key] || key);
        target[key] = key === 'page' ? Math.min(500, Math.max(1, parseInt(raw, 10) || 1)) : (raw || fallback);
      }
    }
    if (route === 'story') state.storyEraId = params[0] || STORY.eras[0]?.id;
    if (route === 'world') state.worldTab = params[0] || 'gods';
    if (route === 'characters') state.charSubtab = params[1] || 'biography';
    if (route === 'dialogue') {
      state.dialogueFilter.speakerId = params[0] || 'melina';
      if (params[1]) Object.assign(state.dialogueFilter, {speakerSearch:'', quoteSearch:'', dlc:'All', cut:'all'});
    }
    const q = route === 'search' ? state.searchFilter.q : '';
    const input = document.getElementById('global-search-input');
    if (input.value !== q) input.value = q;
    document.getElementById('global-search-clear').classList.toggle('hidden', !q);
  }

  function syncLocation() {
    const {route,params} = state;
    const query = new URLSearchParams();
    if (queryFields[route]) {
      const [name, defaults] = queryFields[route];
      const filters = name ? state[name] : state;
      for (const [key, fallback] of Object.entries(defaults)) {
        if (filters[key] && filters[key] !== fallback) query.set(aliases[key] || key, filters[key]);
      }
      const path = [route,...params].map(encodeURIComponent).join('/');
      const hash = '#' + path + (query.size ? '?' + query.toString() : '');
      if (location.hash !== hash) history.replaceState(history.state, '', hash);
    }
    const [id, sub] = params;
    const entry = {
      characters: CHAR_BY_ID.get(id)?.name,
      mysteries: MYSTERY_BY_ID.get(id)?.title,
      endings: ENDING_BY_ID.get(id)?.name,
      world: (GOD_BY_ID.get(sub) || FACTION_BY_ID.get(sub) || REGION_BY_ID.get(sub))?.name,
      lineage: WORLD.lineage_graph.nodes.find(n => n.id === id)?.name,
      story: STORY.eras.find(e => e.id === id)?.chapters.find(c => c.id === sub)?.title || STORY.eras.find(e => e.id === id)?.title,
      dialogue: SPEAKER_BY_ID.get(id)?.name,
      items: ITEM_BY_ID.get(id)?.name || loadingById.get(id)?.title
    }[route];
    const suffix = route === 'dialogue' && sub ? ' · FMG ' + sub : '';
    const label = entry || ROUTE_LABELS[route];
    document.title = [query.get('q'), label + suffix, baseTitle].filter(Boolean).join(' — ');
  }

  function includeLine(record, filter) {
    if (filter === 'only') return !!record.cut;
    if (filter === 'hide') return !record.cut;
    return true;
  }

  function cutPicker(value) {
    return `<select class="filter-select" id="cut-filter" aria-label="Unused and draft text">
      ${[['all','Include unused text'],['hide','Hide unused text'],['only','Only unused text']].map(([key,label]) =>
        `<option value="${key}" ${value === key ? 'selected' : ''}>${label}</option>`).join('')}
    </select>`;
  }

  function prepareControls(main) {
    for (const card of main.querySelectorAll('div[data-nav-hash],article[data-nav-hash],article[data-open-item],article[data-open-loading]')) {
      const anchor = document.createElement('a');
      for (const attr of card.attributes) anchor.setAttribute(attr.name, attr.value);
      anchor.href = card.dataset.navHash || itemLink(card.dataset.openItem || card.dataset.openLoading);
      anchor.append(...card.childNodes);
      card.replaceWith(anchor);
    }
    for (const btn of main.querySelectorAll('.filter-pill, .subtab-btn')) {
      btn.setAttribute('aria-pressed', String(btn.classList.contains('active')));
    }
    const cut = main.querySelector('#cut-filter');
    cut?.addEventListener('change', () => {
      const filter = state.route === 'search' ? state.searchFilter : state.dialogueFilter;
      filter.cut = cut.value;
      filter.page = 1;
      rerenderMainOnly();
    });
    for (const el of main.querySelectorAll('.filter-count')) el.setAttribute('role','status');
    for (const el of main.querySelectorAll('.reader-toc')) el.open = innerWidth > 1120;
  }

  function setMenu(open) {
    const menu = document.getElementById('codex-sidebar');
    const button = document.getElementById('mobile-menu-btn');
    const small = matchMedia('(max-width:920px)').matches;
    menu.classList.toggle('open', open && small);
    menu.inert = small && !open;
    document.getElementById('sidebar-backdrop').classList.toggle('open', open && small);
    button.setAttribute('aria-expanded', String(small && open));
    document.querySelector('.codex-workspace').inert = small && open;
    if (open && small) menu.querySelector('a')?.focus();
  }


  function triggerGlobalSearch(queryText) {
    const gInput = document.getElementById('global-search-input');
    const clearBtn = document.getElementById('global-search-clear');
    state.searchFilter.q = queryText;
    state.searchFilter.page = 1;
    if (gInput && gInput.value !== queryText) gInput.value = queryText;
    if (clearBtn) clearBtn.classList.toggle('hidden', !queryText);

    if (state.route !== 'search') {
      state.previousNonSearchHash = window.location.hash || '#overview';
      window.location.hash = '#search' + (queryText ? '?q=' + encodeURIComponent(queryText) : '');
    } else {
      rerenderMainOnly();
    }
  }

  function updateShellChrome() {
    document.querySelectorAll('.nav-link[data-route]').forEach((a) => {
      const active = a.dataset.route === state.route;
      a.classList.toggle('active', active);
      if (active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    const crumbEl = document.getElementById('crumb-current');
    if (crumbEl) {
      let label = ROUTE_LABELS[state.route] || 'Codex';
      if (state.route === 'characters' && state.params[0] && CHAR_BY_ID.has(state.params[0])) {
        label = `Characters / ${CHAR_BY_ID.get(state.params[0]).name}`;
      } else if (state.route === 'story' && state.params[0]) {
        const era = (STORY.eras || []).find((e) => e.id === state.params[0]);
        if (era) label = `Story / ${era.era_label}: ${era.title}`;
      }
      crumbEl.textContent = label;
    }
    setMenu(false);
  }

  function rerenderMainOnly() {
    disconnectObserver();
    const main = document.getElementById('codex-main');
    if (!main) return;
    const focus = document.activeElement;
    const focusId = main.contains(focus) ? focus.id : '';
    const focusPill = main.contains(focus) && focus.classList.contains('filter-pill') ?
      [...focus.attributes].find(a => a.name.startsWith('data-')) : null;
    const p = state.params;
    if (state.route === 'items' && p[0] && !ITEM_BY_ID.has(p[0]) && !loadingById.has(p[0])) {
      if (p[0] === 'loading_screens') state.itemFilter.category = 'Loading Screens';
      else {
        const category = Object.keys(ITEMS_BUNDLE.meta.categories).find(cat => slugify(cat) === p[0]);
        if (category) state.itemFilter.category = category;
      }
      p.length = 0;
    }

    switch (state.route) {
      case 'story':
        main.innerHTML = renderStoryView(p[0], p[1]);
        break;
      case 'mysteries':
        main.innerHTML = renderMysteriesView(p[0]);
        break;
      case 'characters':
        main.innerHTML = renderCharactersView(p[0], p[1]);
        break;
      case 'lineage':
        main.innerHTML = renderLineageView(p[0]);
        break;
      case 'endings':
        main.innerHTML = renderEndingsView(p[0]);
        break;
      case 'dialogue':
        main.innerHTML = renderDialogueView(p[0], p[1]);
        break;
      case 'items':
        main.innerHTML = renderItemsView();
        break;
      case 'world':
        main.innerHTML = renderWorldView(p[0], p[1]);
        break;
      case 'search':
        main.innerHTML = renderSearchView();
        break;
      case 'overview':
      default:
        main.innerHTML = renderOverview();
        break;
    }
    prepareControls(main);
    syncLocation();
    if (focusId) document.getElementById(focusId)?.focus({preventScroll:true});
    if (focusPill) [...main.querySelectorAll('.filter-pill')].find(el => el.getAttribute(focusPill.name) === focusPill.value)?.focus({preventScroll:true});
  }

  function handleRouteChange() {
    if (mediaLightboxEl && mediaLightboxEl.open) {
      lightboxState.opener = null;
      mediaLightboxEl.close();
    }
    const {route, params, query} = parseHash();
    const previous = underlay;
    const current = pendingItem;
    const id = params[0];
    pendingItem = underlay = null;
    closeDrawer();
    if (previous && previous.from === (location.hash || '#overview')) {
      document.title = previous.title;
      window.scrollTo({top:previous.y, behavior:'instant'});
      return;
    }
    const item = route === 'items' && (ITEM_BY_ID.get(id) || loadingById.get(id));
    if (item && current?.dest === location.hash) {
      underlay = current;
      disconnectObserver();
      document.title = (item.name || item.title) + ' — ' + baseTitle;
    } else {
      if (route !== 'search') state.previousNonSearchHash = location.hash || '#overview';
      state.route = route;
      state.params = params;
      restoreFilters(route, params, query);
      updateShellChrome();
      rerenderMainOnly();
      if (document.activeElement?.id !== 'global-search-input' && !item) {
        document.getElementById('codex-main').focus({preventScroll:true});
      }
      window.scrollTo({top:0, behavior:'instant'});
    }
    if (item) {
      if (ITEM_BY_ID.has(id)) openItemDrawer(id, current?.quote || '');
      else openLoadingScreenDrawer(item);
    }
    const saved = history.state?.erReturn;
    if (saved && saved.hash === location.hash) {
      setTimeout(() => {
        if (saved.hash !== location.hash) return;
        window.scrollTo({top:saved.y, behavior:'instant'});
        document.querySelectorAll('main a,main button')[saved.index]?.focus({preventScroll:true});
      }, 70);
    }
  }

  function bindGlobalEvents() {
    window.addEventListener('hashchange', handleRouteChange);
    document.addEventListener('click', ev => {
      if (underlay || ev.defaultPrevented) return;
      const control = ev.target.closest('main a, main button');
      if (!control) return;
      const index = [...document.querySelectorAll('main a, main button')].indexOf(control);
      history.replaceState({...history.state, erReturn:{hash:location.hash, y:scrollY, index}}, '');
    }, true);

    // Topbar instant global search input
    const gInput = document.getElementById('global-search-input');
    const clearBtn = document.getElementById('global-search-clear');
    if (gInput) {
      gInput.addEventListener('input', () => {
        triggerGlobalSearch(gInput.value);
      });
      gInput.addEventListener('focus', () => {
        if (gInput.value.trim() && state.route !== 'search') {
          triggerGlobalSearch(gInput.value);
        }
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (gInput) gInput.value = '';
        clearBtn.classList.add('hidden');
        state.searchFilter.q = '';
        if (state.route === 'search') rerenderMainOnly();
        if (gInput) gInput.focus();
      });
    }

    // Mobile menu toggle
    const menuBtn = document.getElementById('mobile-menu-btn');
    const sb = document.getElementById('codex-sidebar');
    const bd = document.getElementById('sidebar-backdrop');
    if (menuBtn && sb && bd) {
      menuBtn.addEventListener('click', () => setMenu(!sb.classList.contains('open')));
      bd.addEventListener('click', () => { setMenu(false); menuBtn.focus(); });
      sb.addEventListener('click', ev => {
        if (ev.target.closest('a[href]')) setMenu(false);
      });
      document.getElementById('close-sidebar').addEventListener('click', () => { setMenu(false); menuBtn.focus(); });
      matchMedia('(max-width:920px)').addEventListener('change', () => setMenu(false));
    }

    // Drawer close
    const closeBtn = document.getElementById('drawer-close-btn');
    // Spoiler controls can temporarily hide an open source. Keep the reveal controls reachable.
    new MutationObserver(updateDrawerFocus).observe(document.getElementById('detail-drawer'),
      {attributes:true, attributeFilter:['class']});
    const drawerBd = document.getElementById('drawer-backdrop');
    if (closeBtn) closeBtn.addEventListener('click', dismissDrawer);
    if (drawerBd) drawerBd.addEventListener('click', dismissDrawer);

    // Keyboard shortcuts: Ctrl+K, /, Esc
    window.addEventListener('keydown', (ev) => {
      if (ev.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return;
      const drawer = document.getElementById('detail-drawer');
      if (!drawer.matches('.hidden,.ar-hidden')) {
        if (ev.key === 'Escape') { ev.preventDefault(); dismissDrawer(); }
        else trapFocus(ev, drawer);
        return;
      }
      if (sb.classList.contains('open')) {
        if (ev.key === 'Escape') { setMenu(false); menuBtn.focus(); }
        else trapFocus(ev, sb);
        return;
      }
      const tag = (ev.target && ev.target.tagName) || '';
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        if (gInput) {
          gInput.focus();
          gInput.select();
        }
        if (state.route !== 'search') {
          state.previousNonSearchHash = window.location.hash || '#overview';
          window.location.hash = '#search';
        }
        return;
      }

      if (ev.key === '/' && !isInput) {
        ev.preventDefault();
        if (gInput) gInput.focus();
        if (state.route !== 'search') {
          state.previousNonSearchHash = window.location.hash || '#overview';
          window.location.hash = '#search';
        }
        return;
      }

      if (ev.key === 'Escape') {

        if (state.route === 'search' && state.previousNonSearchHash && state.previousNonSearchHash !== '#search') {
          window.location.hash = state.previousNonSearchHash;
        }
      }
    });

    // Delegated click handler for media switchers, lightbox, cards, citations, entity pills, items, copy buttons, and TOC targets
    document.addEventListener('click', (ev) => {
      if (!ev.defaultPrevented && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !ev.altKey && ev.target && typeof ev.target.closest === 'function') {
        const switchMediaBtn = ev.target.closest('[data-switch-media-index]');
        if (switchMediaBtn) {
          const switcher = switchMediaBtn.closest('[data-media-switcher]');
          if (switcher) {
            ev.preventDefault();
            ev.stopPropagation();
            switchMediaInPlace(switcher, Number(switchMediaBtn.dataset.switchMediaIndex));
          }
          return;
        }
        const lbTrigger = ev.target.closest('[data-lightbox-section][data-lightbox-id]');
        if (lbTrigger) {
          ev.preventDefault();
          ev.stopPropagation();
          const section = lbTrigger.dataset.lightboxSection;
          const id = lbTrigger.dataset.lightboxId;
          const index = parseInt(lbTrigger.dataset.lightboxIndex, 10) || 0;
          openMediaLightbox(section, id, index, lbTrigger);
          return;
        }
      }

      const linkCopy = ev.target.closest('[data-copy-link]');
      if (linkCopy) {
        copyText(copyLink(linkCopy.id === 'copy-search-link' ? location.hash : linkCopy.dataset.copyLink), 'Link copied');
        return;
      }
      if (ev.target.closest('a[href]') && (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey)) return;
      const citeBtn = ev.target.closest('[data-cite-source]');
      if (citeBtn) {
        ev.preventDefault();
        openCitationDrawer(citeBtn);
        return;
      }

      const entityBtn = ev.target.closest('[data-entity-name]');
      if (entityBtn) {
        ev.preventDefault();
        handleEntityChipClick(entityBtn.getAttribute('data-entity-name'));
        return;
      }

      const itemCard = ev.target.closest('[data-open-item]');
      if (itemCard) {
        ev.preventDefault();
        showItem(itemCard.getAttribute('data-open-item'));
        return;
      }

      const loadCard = ev.target.closest('[data-open-loading]');
      if (loadCard) {
        ev.preventDefault();
        const lid = loadCard.getAttribute('data-open-loading');
        const ls = (ITEMS_BUNDLE.loading_screens || []).find((x) => x.id === lid);
        if (ls) showItem(ls.id);
        return;
      }

      const copyBtn = ev.target.closest('[data-copy-line]');
      if (copyBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        copyText(copyBtn.getAttribute('data-copy-line'), 'Copied verbatim dialogue citation');
        return;
      }

      const searchJump = ev.target.closest('[data-search-jump]');
      if (searchJump) {
        ev.preventDefault();
        closeDrawer();
        triggerGlobalSearch(searchJump.getAttribute('data-search-jump'));
        return;
      }

      const scrollBtn = ev.target.closest('[data-scroll-target]');
      if (scrollBtn) {
        ev.preventDefault();
        const tid = scrollBtn.getAttribute('data-scroll-target');
        const target = document.getElementById(tid);
        if (target) target.scrollIntoView({ behavior: 'instant', block: 'start' });
        return;
      }

      const navCard = ev.target.closest('[data-nav-hash]');
      if (navCard) {
        ev.preventDefault();
        const dest = navCard.getAttribute('data-nav-hash');
        closeDrawer();
        if (window.location.hash === dest) {
          handleRouteChange();
        } else {
          window.location.hash = dest;
        }
      }
    });
  }

  // ==========================================================================
  // BOOTSTRAP
  // ==========================================================================

  function init() {
    ensureMediaLightbox();
    buildIndexes();
    populateSidebarBadges();
    bindGlobalEvents();
    handleRouteChange();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

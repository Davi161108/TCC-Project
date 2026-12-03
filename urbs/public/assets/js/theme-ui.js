/* URBS — Motor de Tema Eclipse (View Transitions), Spotlight Reativo, Ripple Tátil & Atalho [T] */
(() => {
  'use strict';

  const STORAGE_KEY = 'urbs:theme';
  const THEME_COLORS = {
    dark: '#040d09',
    light: '#e8e5da',
  };

  const reducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function getStoredTheme() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch (_) {}
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  }

  function updateMetaThemeColor(theme) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[theme] || THEME_COLORS.dark);
  }

  function syncButtons(theme) {
    const isLight = theme === 'light';
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(isLight));
      btn.setAttribute(
        'aria-label',
        isLight ? 'Alternar para modo escuro [T]' : 'Alternar para modo claro [T]'
      );
      btn.setAttribute(
        'title',
        isLight ? 'Alternar para modo escuro [T]' : 'Alternar para modo claro [T]'
      );
      const label = btn.querySelector('[data-theme-label]');
      if (label) label.textContent = isLight ? 'NOITE' : 'DIA';
    });
  }

  // Pílula HUD discreta ao alternar tema
  let hudTimer = null;
  function showThemeHud(theme) {
    let pill = document.getElementById('urbs-theme-hud');
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'urbs-theme-hud';
      pill.className = 'urbs-theme-hud';
      pill.setAttribute('role', 'status');
      pill.setAttribute('aria-live', 'polite');
      document.body.appendChild(pill);
    }

    const isLight = theme === 'light';
    pill.innerHTML = `
      <span class="urbs-theme-hud__dot" aria-hidden="true"></span>
      <span>${isLight ? 'MODO DIURNO · CARTOGRAFIA CLARA' : 'MODO NOTURNO · VISOR ESPACIAL'}</span>
      <kbd>T</kbd>
    `;
    pill.classList.remove('is-visible');
    void pill.offsetWidth;
    pill.classList.add('is-visible');

    window.clearTimeout(hudTimer);
    hudTimer = window.setTimeout(() => {
      pill.classList.remove('is-visible');
    }, 1750);
  }

  function commitTheme(theme, persist) {
    const next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    updateMetaThemeColor(next);
    syncButtons(next);

    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch (_) {}
    }

    window.dispatchEvent(new CustomEvent('urbs:themechange', { detail: { theme: next } }));
    return next;
  }

  function applyThemeWithEclipse(theme, { persist = true, originEl = null, announce = false } = {}) {
    const next = theme === 'light' ? 'light' : 'dark';
    const current = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';

    if (next === current && !announce) {
      return commitTheme(next, persist);
    }

    // Calcula o ponto de origem do eclipse (centro do botão clicado ou topo direito)
    let x = window.innerWidth - 64;
    let y = 38;
    const anchor = originEl || document.querySelector('[data-theme-toggle]');
    if (anchor) {
      const rect = anchor.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
      }
    }

    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const canViewTransition =
      typeof document.startViewTransition === 'function' && !reducedMotion();

    if (canViewTransition) {
      document.documentElement.classList.add('urbs-eclipse-active');
      const transition = document.startViewTransition(() => {
        commitTheme(next, persist);
      });

      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${Math.ceil(endRadius)}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 640,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)',
            }
          );
        })
        .catch(() => {});

      transition.finished.finally(() => {
        document.documentElement.classList.remove('urbs-eclipse-active');
        if (announce) showThemeHud(next);
      });
    } else {
      // Fallback suave para navegadores sem View Transitions API
      if (!reducedMotion()) {
        document.documentElement.classList.add('urbs-theme-fading');
        window.setTimeout(() => {
          document.documentElement.classList.remove('urbs-theme-fading');
        }, 420);
      }
      commitTheme(next, persist);
      if (announce) showThemeHud(next);
    }

    return next;
  }

  function toggleTheme(originEl = null) {
    const current = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    return applyThemeWithEclipse(current === 'light' ? 'dark' : 'light', {
      persist: true,
      originEl,
      announce: true,
    });
  }

  // ================= SPOTLIGHT SPECULAR REATIVO AO CURSOR =================
  const SPOTLIGHT_SELECTOR = [
    '.command-island',
    '.island-brand',
    '.header-left',
    '.occ-trigger',
    '.map-controls-dock',
    '.visor-dock__group',
    '.strip-card',
    '.cat-card',
    '.dm-cell',
    '.coord-readout-box',
    '.photo-dropzone',
  ].join(', ');

  function initSpotlight() {
    if (reducedMotion() || window.matchMedia('(pointer: coarse)').matches) return;

    let lastTarget = null;
    document.addEventListener(
      'pointermove',
      (e) => {
        const el = e.target instanceof Element ? e.target.closest(SPOTLIGHT_SELECTOR) : null;
        if (lastTarget && lastTarget !== el) {
          lastTarget.style.removeProperty('--spot-op');
        }
        lastTarget = el;
        if (!el) return;

        const rect = el.getBoundingClientRect();
        el.style.setProperty('--spot-x', `${(e.clientX - rect.left).toFixed(1)}px`);
        el.style.setProperty('--spot-y', `${(e.clientY - rect.top).toFixed(1)}px`);
        el.style.setProperty('--spot-op', '1');
      },
      { passive: true }
    );
  }

  // ================= ONDULAÇÃO TÁTIL (RIPPLE) EM CLIQUES =================
  const RIPPLE_SELECTOR = [
    '.urbs-theme-toggle',
    '.header-cta',
    '.occ-trigger',
    '.ctrl-btn',
    '.dock-btn',
    '.submit-editorial',
    '.receipt-primary',
    '.owner-btn',
    '.gps-inline-btn',
    '.cmd-radar-btn',
    '.visor-return-btn',
  ].join(', ');

  function initTactileRipples() {
    if (reducedMotion()) return;

    document.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const btn = e.target instanceof Element ? e.target.closest(RIPPLE_SELECTOR) : null;
      if (!btn || btn.disabled) return;

      const rect = btn.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 1.45;
      const ripple = document.createElement('span');
      ripple.className = 'urbs-ripple';
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${e.clientY - rect.top - size / 2}px`;

      btn.appendChild(ripple);
      window.setTimeout(() => ripple.remove(), 580);
    });
  }

  // API Global
  window.UrbsTheme = Object.freeze({
    get: () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'),
    set: (theme) => applyThemeWithEclipse(theme, { persist: true, announce: false }),
    toggle: (originEl) => toggleTheme(originEl),
  });

  document.addEventListener('DOMContentLoaded', () => {
    commitTheme(getStoredTheme(), false);

    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => toggleTheme(btn));
    });

    // Atalho de teclado [T] para alternar tema (ignora quando digitando em campos)
    document.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = document.activeElement?.tagName || '';
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || document.activeElement?.isContentEditable) return;
      if (event.key === 't' || event.key === 'T') {
        event.preventDefault();
        toggleTheme(document.querySelector('[data-theme-toggle]'));
      }
    });

    initSpotlight();
    initTactileRipples();
  });

  // Sincronização entre abas
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY && (event.newValue === 'light' || event.newValue === 'dark')) {
      commitTheme(event.newValue, false);
    }
  });
})();
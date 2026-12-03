/* URBS — Visor Espacial Pro: 100% Integrado ao Backend PHP/MySQL (List, Categories, History, Update, Delete & Status) */
(() => {
  'use strict';

  const API_CONFIG = {
    listEndpoint: 'occurrences/list.php',
    categoryEndpoints: ['categories/list.php', 'categories.php'],
    historyEndpoint: (id) => `occurrences/history.php?occurrence_id=${encodeURIComponent(id)}`,
    updateEndpoint: 'occurrences/update.php',
    deleteEndpoint: 'occurrences/delete.php',
    updateStatusEndpoint: 'occurrences/update_status.php',
  };

  const MOC_CENTER = [-16.7248, -43.8631];
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const STATUS_META = {
    pending: { label: 'Pendente', color: '#f4a96e' },
    in_analysis: { label: 'Em análise', color: '#f8df75' },
    in_progress: { label: 'Em andamento', color: '#8dcdf3' },
    resolved: { label: 'Solucionado', color: '#c7f36b' },
    rejected: { label: 'Rejeitada', color: '#fb7185' },
  };

  const PILOT_FALLBACK = [
    {
      id: 101,
      user_id: 0,
      category_id: 1,
      category_name: 'Pavimentação',
      title: 'Desgaste viário em corredor central',
      status: 'in_analysis',
      address: 'Av. Dep. Esteves Rodrigues, Centro',
      latitude: -16.7248,
      longitude: -43.8631,
      description: 'Registro de demonstração (exibido apenas se o servidor PHP/MySQL estiver offline).',
      user_name: 'Demonstração URBS',
      created_at: '2026-11-24 10:15:00',
    },
  ];

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
  }

  function normalizeStatus(raw) {
    const k = normalizeText(raw).replace(/\s+/g, '_');
    if (k === 'resolved' || k.includes('solucion') || k.includes('resolvid')) return 'resolved';
    if (k === 'in_progress' || k.includes('andamento') || k.includes('obra')) return 'in_progress';
    if (k === 'in_analysis' || k.includes('analis')) return 'in_analysis';
    if (k === 'rejected' || k.includes('rejeit')) return 'rejected';
    return 'pending';
  }

  function formatDateTime(iso) {
    if (!iso) return 'Recente';
    const d = new Date(String(iso).replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatShortDate(iso) {
    if (!iso) return '';
    const d = new Date(String(iso).replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) return '';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm} ${hh}:${mi}`;
  }

  function escapeHtml(value) {
    return String(value || '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  function normalizeOccurrence(raw, idx = 0) {
    const id = Number(raw.id ?? idx + 1);
    const lat = Number(raw.latitude ?? raw.lat ?? MOC_CENTER[0]);
    const lng = Number(raw.longitude ?? raw.lng ?? raw.lon ?? MOC_CENTER[1]);
    const status = normalizeStatus(raw.status);

    return {
      id,
      user_id: raw.user_id != null ? Number(raw.user_id) : null,
      category_id: raw.category_id != null ? Number(raw.category_id) : null,
      protocol: raw.protocol || `URB-${String(id).padStart(4, '0')}`,
      title: raw.title || 'Ocorrência urbana',
      description: raw.description || 'Sem descrição complementar informada.',
      category: raw.category_name || raw.category || 'Infraestrutura',
      status,
      address: raw.address || 'Montes Claros · MG',
      lat: Number.isFinite(lat) ? lat : MOC_CENTER[0],
      lng: Number.isFinite(lng) ? lng : MOC_CENTER[1],
      photo: raw.photo_url || raw.image_url || raw.photo || '',
      author: raw.user_name || raw.author_name || 'Cidadão URBS',
      created_at: raw.created_at || '',
      history: null,
    };
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const mapEl = document.getElementById('urbs-map');
    if (!mapEl || !window.L) return;

    try { sessionStorage.removeItem('urbs-arrival-v8'); } catch (_) { }

    const arrivedFromSatellite = Boolean(document.getElementById('urbs-sat-handoff'));

    // Elementos DOM
    const rulerTop = document.getElementById('ruler-top');
    const rulerLeft = document.getElementById('ruler-left');
    const radarStage = document.getElementById('radar-stage');
    const laserSvg = document.getElementById('laser-overlay');
    const laserGlow = document.getElementById('laser-glow');
    const laserCore = document.getElementById('laser-core');
    const laserOrigin = document.getElementById('laser-origin');
    const laserTarget = document.getElementById('laser-target');

    const coordsReadout = document.getElementById('live-coords-readout');
    const searchInput = document.getElementById('map-search');
    const searchClear = document.getElementById('map-search-clear');
    const filterPopoverBtn = document.getElementById('filter-popover-btn');
    const filterBadgeCount = document.getElementById('filter-badge-count');
    const filterPopover = document.getElementById('filter-popover');
    const fpResetBtn = document.getElementById('fp-reset-btn');
    const filterMineBtn = document.getElementById('btn-filter-mine');
    const categorySelects = [...document.querySelectorAll('[data-category-sync]')];
    const statusButtons = [...document.querySelectorAll('[data-status]')];
    const metricButtons = [...document.querySelectorAll('[data-metric-status]')];
    const layerDarkBtn = document.getElementById('layer-dark');
    const layerSatBtn = document.getElementById('layer-sat');
    const radarBtn = document.getElementById('btn-radar-scan');

    const occDrawer = document.getElementById('occ-drawer');
    const occTrigger = document.getElementById('occ-drawer-trigger');
    const occCloseBtn = document.getElementById('occ-drawer-close');
    const triggerCountEl = document.getElementById('trigger-count');
    const activeFiltersBar = document.getElementById('active-filters-bar');
    const activeFiltersText = document.getElementById('active-filters-text');
    const activeFiltersClear = document.getElementById('active-filters-clear');
    const drawerCountLabel = document.getElementById('drawer-count-label');
    const stripEl = document.getElementById('occurrence-strip');
    const resetFiltersBtn = document.getElementById('reset-filters');
    const dataSourceBadge = document.getElementById('data-source-badge');

    const centerMocBtn = document.getElementById('btn-center-moc');
    const quickPinBtn = document.getElementById('btn-quick-pin');
    const pinModeBanner = document.getElementById('pin-mode-banner');
    const cancelPinBtn = document.getElementById('cancel-pin-mode');
    const mapZoomEl = document.getElementById('map-zoom-val');

    const drawer = document.getElementById('dossier-drawer');
    const drawerCloseBtn = document.getElementById('dossier-close');
    const resolverPanel = document.getElementById('resolver-panel');
    const statusUpdateForm = document.getElementById('status-update-form');
    const resolverFeedback = document.getElementById('resolver-feedback');

    const ownerBar = document.getElementById('sheet-owner-bar');
    const editOccBtn = document.getElementById('btn-edit-occ');
    const deleteOccBtn = document.getElementById('btn-delete-occ');
    const ownerLockNote = document.getElementById('owner-lock-note');
    const deleteConfirmBox = document.getElementById('sheet-delete-confirm');
    const deleteCancelBtn = document.getElementById('btn-delete-cancel');
    const deleteConfirmBtn = document.getElementById('btn-delete-confirm');
    const deleteFeedback = document.getElementById('delete-feedback');
    const editForm = document.getElementById('sheet-edit-form');
    const editCancelBtn = document.getElementById('btn-edit-cancel');
    const editCategorySelect = document.getElementById('edit-occ-category');
    const editFeedback = document.getElementById('edit-feedback');
    const editSaveBtn = document.getElementById('btn-edit-save');
    const toastEl = document.getElementById('map-toast');
    const lightboxEl = document.getElementById('photo-lightbox');
    const lightboxImg = document.getElementById('lightbox-img');
    const lightboxCaption = document.getElementById('lightbox-caption');
    const lightboxCloseBtn = document.getElementById('lightbox-close');
    const dossierMediaBox = document.getElementById('dossier-media');

    const closeLightbox = () => {
      if (lightboxEl) lightboxEl.hidden = true;
    };

    dossierMediaBox?.addEventListener('click', () => {
      const occ = allOccurrences.find((o) => o.id === selectedId);
      if (!occ?.photo || !lightboxEl || !lightboxImg) return;
      lightboxImg.src = occ.photo;
      if (lightboxCaption) lightboxCaption.textContent = `#${occ.protocol} · ${occ.title}`;
      lightboxEl.hidden = false;
    });

    lightboxCloseBtn?.addEventListener('click', closeLightbox);
    lightboxEl?.addEventListener('click', (e) => {
      if (e.target === lightboxEl) closeLightbox();
    });

    let allOccurrences = [];
    let filteredOccurrences = [];
    let categoriesList = []; // [{ id, name, description }]
    let isLiveBackend = false;
    let selectedId = null;
    let activeStatus = ''; // '', 'abertas', 'pending', 'in_analysis', 'in_progress', 'resolved', 'rejected'
    let activeCategoryId = ''; // stringified category_id
    const urlRequestedCategory = new URLSearchParams(window.location.search).get('categoria') || '';
    let onlyMine = false;
    let searchTerm = '';
    let pinDropMode = false;
    let occDrawerOpen = false;
    let filterPopoverOpen = false;
    let currentUser = null;
    let currentLayerName = arrivedFromSatellite ? 'satellite' : 'dark';
    let activeLaser = null;
    const markersById = new Map();
    // ================= DROPDOWN EDITORIAL DE CATEGORIAS =================
    const customCategorySelects = [];

    function closeAllCustomSelects(exceptRoot = null) {
      customCategorySelects.forEach(({ root, trigger, menu }) => {
        if (exceptRoot && root === exceptRoot) return;
        root.classList.remove('is-open');
        trigger.setAttribute('aria-expanded', 'false');
        menu.hidden = true;
      });
    }

    function initCustomCategorySelects() {
      categorySelects.forEach((select) => {
        const wrap = select.closest('.select-wrap');
        if (!wrap || wrap.classList.contains('has-custom-select')) return;

        wrap.classList.add('has-custom-select');
        select.classList.add('sr-only');
        select.tabIndex = -1;
        select.setAttribute('aria-hidden', 'true');
        wrap.querySelector('.select-chevron')?.setAttribute('hidden', '');

        const root = document.createElement('div');
        root.className = 'urbs-select';
        root.innerHTML = `
          <button type="button" class="urbs-select__trigger" aria-haspopup="listbox" aria-expanded="false">
            <span class="urbs-select__value">
              <i class="urbs-select__dot" aria-hidden="true"></i>
              <span class="urbs-select__text">Todas as categorias</span>
            </span>
            <svg class="urbs-select__arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          <div class="urbs-select__menu" role="listbox" hidden></div>
        `;

        const trigger = root.querySelector('.urbs-select__trigger');
        const textEl = root.querySelector('.urbs-select__text');
        const menu = root.querySelector('.urbs-select__menu');

        trigger.addEventListener('click', (e) => {
          e.stopPropagation();
          const willOpen = !root.classList.contains('is-open');
          closeAllCustomSelects(root);
          root.classList.toggle('is-open', willOpen);
          trigger.setAttribute('aria-expanded', String(willOpen));
          menu.hidden = !willOpen;
        });

        wrap.append(root);
        customCategorySelects.push({ select, root, trigger, textEl, menu });
      });
    }

    function syncCustomCategoryUI() {
      const options = [
        { value: '', label: 'Todas as categorias', code: 'ALL' },
        ...categoriesList.map((cat, idx) => ({
          value: String(cat.id),
          label: cat.name,
          code: String(idx + 1).padStart(2, '0'),
        })),
      ];

      const activeOpt = options.find((o) => o.value === String(activeCategoryId)) || options[0];

      customCategorySelects.forEach(({ root, textEl, menu }) => {
        textEl.textContent = activeOpt.label;
        root.classList.toggle('has-value', Boolean(activeCategoryId));

        menu.replaceChildren();
        options.forEach((opt, i) => {
          if (i === 1) {
            const div = document.createElement('div');
            div.className = 'urbs-select__divider';
            menu.append(div);
          }

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `urbs-select__option${opt.value === String(activeCategoryId) ? ' is-selected' : ''}`;
          btn.role = 'option';
          btn.setAttribute('aria-selected', String(opt.value === String(activeCategoryId)));
          btn.innerHTML = `
            <span class="urbs-select__option-left">
              <span class="urbs-select__code">${escapeHtml(opt.code)}</span>
              <span class="urbs-select__label">${escapeHtml(opt.label)}</span>
            </span>
            <span class="urbs-select__check" aria-hidden="true">✓</span>
          `;

          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            activeCategoryId = opt.value;
            closeAllCustomSelects();
            applyFilters({ wave: true });
          });

          menu.append(btn);
        });
      });
    }

    initCustomCategorySelects();

    const showToast = (msg) => {
      if (!toastEl) return;
      toastEl.textContent = msg;
      toastEl.hidden = false;
      window.clearTimeout(toastEl._timer);
      toastEl._timer = window.setTimeout(() => { toastEl.hidden = true; }, 3400);
    };

    // ================= REGRAS DE PERMISSÃO (IDÊNTICAS AO PHP) =================
    function getOccurrencePermissions(occ) {
      if (!currentUser || !occ) {
        return { isOwner: false, canEdit: false, canDelete: false, canUpdateStatus: false, lockedOwner: false };
      }
      const isMaster = currentUser.role === 'master';
      const isOwner = occ.user_id != null && Number(occ.user_id) === Number(currentUser.id);
      const isPending = occ.status === 'pending';

      const canEdit = isMaster || (isOwner && isPending);
      const canDelete = isMaster || (isOwner && isPending);
      const lockedOwner = !isMaster && isOwner && !isPending;

      const userCatId = currentUser.category_id != null ? Number(currentUser.category_id) : null;
      const canUpdateStatus =
        isMaster ||
        (currentUser.role === 'resolver' && (userCatId === null || userCatId === Number(occ.category_id)));

      return { isOwner, canEdit, canDelete, canUpdateStatus, lockedOwner };
    }

    function resetOwnerPanels() {
      if (editForm) editForm.hidden = true;
      if (deleteConfirmBox) deleteConfirmBox.hidden = true;
      editOccBtn?.classList.remove('is-active');
      deleteOccBtn?.classList.remove('is-active');
      if (editFeedback) {
        editFeedback.textContent = '';
        editFeedback.classList.remove('is-error');
      }
      if (deleteFeedback) deleteFeedback.textContent = '';
    }

    // ================= CONTROLES DE POPOVER & GAVETA =================
    function setFilterPopoverOpen(open) {
      if (!filterPopover) return;
      filterPopoverOpen = Boolean(open);
      filterPopoverBtn?.classList.toggle('is-open', filterPopoverOpen);
      filterPopoverBtn?.setAttribute('aria-expanded', String(filterPopoverOpen));

      if (filterPopoverOpen) {
        filterPopover.hidden = false;
        requestAnimationFrame(() => {
          requestAnimationFrame(() => filterPopover.classList.add('is-open'));
        });
      } else {
        filterPopover.classList.remove('is-open');
        window.setTimeout(() => {
          if (!filterPopover.classList.contains('is-open')) filterPopover.hidden = true;
        }, reduced ? 0 : 220);
      }
    }

    function setOccDrawerOpen(open) {
      occDrawerOpen = Boolean(open);
      if (occDrawerOpen) {
        setFilterPopoverOpen(false);
        if (window.innerWidth <= 1180) closeDossier();
      }
      occDrawer?.classList.toggle('is-open', occDrawerOpen);
      occDrawer?.setAttribute('aria-hidden', String(!occDrawerOpen));
      occTrigger?.classList.toggle('is-hidden', occDrawerOpen);
      occTrigger?.setAttribute('aria-expanded', String(occDrawerOpen));
      if (!occDrawerOpen) clearLaserTether();
    }

    // ================= LEAFLET SINCRONIZADO 1:1 =================
    const initialZoom = arrivedFromSatellite && !reduced ? 16 : 14;

    const map = L.map('urbs-map', {
      center: MOC_CENTER,
      zoom: initialZoom,
      zoomControl: false,
      preferCanvas: true,
      minZoom: 11,
      maxZoom: 19,
    });

    const layers = {
      dark: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      }),
      satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19,
        attribution: 'Imagery &copy; Esri',
      }),
    };

    const setBaseLayer = (name) => {
      const target = layers[name] ? name : 'dark';
      Object.entries(layers).forEach(([key, layer]) => {
        if (key === target) {
          if (!map.hasLayer(layer)) layer.addTo(map);
        } else if (map.hasLayer(layer)) {
          map.removeLayer(layer);
        }
      });
      currentLayerName = target;
      mapEl.classList.toggle('is-sat-mode', target === 'satellite');
      mapEl.classList.toggle('is-dark-mode', target === 'dark');
      layerDarkBtn?.classList.toggle('is-active', target === 'dark');
      layerSatBtn?.classList.toggle('is-active', target === 'satellite');
    };

    setBaseLayer(currentLayerName);
    const markersLayer = L.layerGroup().addTo(map);

    // ================= RÉGUAS VIVAS =================
    function syncRulers() {
      const origin = map.getPixelOrigin();
      const panePos = map._getMapPanePos ? map._getMapPanePos() : { x: 0, y: 0 };
      const offsetX = Math.round(panePos.x - origin.x);
      const offsetY = Math.round(panePos.y - origin.y);

      if (rulerTop) rulerTop.style.backgroundPosition = `${offsetX}px bottom, ${offsetX}px bottom`;
      if (rulerLeft) rulerLeft.style.backgroundPosition = `left ${offsetY}px, left ${offsetY}px`;
      if (mapZoomEl) mapZoomEl.textContent = `Z${map.getZoom()}`;
      if (activeLaser) drawLaserTether(activeLaser.cardEl, activeLaser.occ);
    }

    map.on('move zoom moveend zoomend', syncRulers);
    window.addEventListener('resize', () => {
      map.invalidateSize();
      syncRulers();
    });
    syncRulers();

    map.on('mousemove', (e) => {
      if (!coordsReadout) return;
      const lat = `${Math.abs(e.latlng.lat).toFixed(4)}° ${e.latlng.lat < 0 ? 'S' : 'N'}`;
      const lon = `${Math.abs(e.latlng.lng).toFixed(4)}° ${e.latlng.lng < 0 ? 'W' : 'E'}`;
      coordsReadout.textContent = `${lat} · ${lon}`;
    });

    // ================= FIO LASER SVG =================
    function drawLaserTether(cardEl, occ) {
      if (!laserSvg || !cardEl || !occ || !occDrawerOpen || window.innerWidth <= 860) return;

      const listRect = stripEl?.getBoundingClientRect();
      const cardRect = cardEl.getBoundingClientRect();
      if (listRect && (cardRect.bottom < listRect.top + 8 || cardRect.top > listRect.bottom - 8)) {
        laserSvg.classList.remove('is-active');
        return;
      }

      const pinPt = map.latLngToContainerPoint([occ.lat, occ.lng]);
      const x1 = cardRect.right;
      const y1 = cardRect.top + cardRect.height * 0.5;
      const pad = 26;
      const x2 = Math.max(pad, Math.min(window.innerWidth - pad, pinPt.x));
      const y2 = Math.max(78, Math.min(window.innerHeight - pad, pinPt.y));

      let d;
      if (x2 > x1 + 24) {
        const elbowX = x1 + Math.min(Math.max((x2 - x1) * 0.34, 28), 115);
        d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${elbowX.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      } else {
        d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      }

      laserGlow.setAttribute('d', d);
      laserCore.setAttribute('d', d);
      laserOrigin.setAttribute('cx', x1.toFixed(1));
      laserOrigin.setAttribute('cy', y1.toFixed(1));
      laserTarget.setAttribute('cx', x2.toFixed(1));
      laserTarget.setAttribute('cy', y2.toFixed(1));
      laserSvg.classList.add('is-active');
    }

    function clearLaserTether() {
      activeLaser = null;
      laserSvg?.classList.remove('is-active');
    }

    // ================= RADAR TERRITORIAL =================
    function triggerRadarScan(originLatLng = map.getCenter()) {
      if (!radarStage || reduced) return;

      const pt = map.latLngToContainerPoint(originLatLng);
      const wave = document.createElement('span');
      wave.className = 'radar-wave';
      wave.style.left = `${pt.x}px`;
      wave.style.top = `${pt.y}px`;
      radarStage.appendChild(wave);
      window.setTimeout(() => wave.remove(), 1700);

      const maxRadiusPx = Math.hypot(window.innerWidth, window.innerHeight) * 0.72;
      filteredOccurrences.forEach((occ) => {
        const pinPt = map.latLngToContainerPoint([occ.lat, occ.lng]);
        const dist = Math.hypot(pinPt.x - pt.x, pinPt.y - pt.y);
        const delayMs = Math.min(1350, Math.round((dist / maxRadiusPx) * 1150));

        window.setTimeout(() => {
          const pinEl = document.querySelector(`[data-pin-id="${occ.id}"]`);
          if (!pinEl) return;
          pinEl.classList.remove('is-radar-hit');
          void pinEl.offsetWidth;
          pinEl.classList.add('is-radar-hit');
        }, delayMs);
      });
    }

    // ================= CHEGADA SINCRONIZADA 1:1 =================
    const activeInitialTiles = layers[currentLayerName];
    let bootCompleted = false;

    const finishMapBoot = () => {
      if (bootCompleted) return;
      bootCompleted = true;

      window.UrbsTransition?.ready();
      document.documentElement.classList.remove('urbs-sat-incoming');

      if (arrivedFromSatellite && !reduced) {
        window.setTimeout(() => {
          map.flyTo(MOC_CENTER, 14, { duration: 1.45, easeLinearity: 0.25 });
        }, 360);
        window.setTimeout(() => {
          document.body.classList.remove('urbs-map-booting');
        }, 520);
        window.setTimeout(() => {
          triggerRadarScan(L.latLng(MOC_CENTER[0], MOC_CENTER[1]));
        }, 1250);
      } else {
        requestAnimationFrame(() => {
          document.body.classList.remove('urbs-map-booting');
        });
      }
    };

    activeInitialTiles.once('load', finishMapBoot);
    window.setTimeout(finishMapBoot, 520);

    // ================= API REAL (PHP / MYSQL) =================
    async function loadSession() {
      if (!window.UrbsAPI) return;
      try {
        const res = await window.UrbsAPI.session();
        if (res?.authenticated && res.user) currentUser = res.user;
      } catch (_) { }
    }

    async function fetchCategories() {
      if (window.UrbsAPI) {
        for (const ep of API_CONFIG.categoryEndpoints) {
          try {
            const res = await window.UrbsAPI.request(ep);
            if (Array.isArray(res?.data) && res.data.length) {
              return res.data.map((c) => ({
                id: Number(c.id),
                name: String(c.name || '').trim(),
                description: c.description || '',
              }));
            }
          } catch (_) { }
        }
      }
      return [];
    }

    async function fetchOccurrences() {
      if (window.UrbsAPI) {
        try {
          const res = await window.UrbsAPI.request(API_CONFIG.listEndpoint);
          if (Array.isArray(res?.data)) {
            return { items: res.data.map(normalizeOccurrence), live: true };
          }
        } catch (err) {
          console.warn('Falha ao listar ocorrências do banco:', err.message);
        }
      }
      return { items: PILOT_FALLBACK.map(normalizeOccurrence), live: false };
    }

    async function fetchOccurrenceHistory(occ, { force = false } = {}) {
      if (!force && Array.isArray(occ.history) && occ.history.length) return occ.history;

      if (window.UrbsAPI && isLiveBackend) {
        try {
          const res = await window.UrbsAPI.request(API_CONFIG.historyEndpoint(occ.id));
          if (Array.isArray(res?.history) && res.history.length) {
            occ.history = res.history.map((h) => ({
              status: normalizeStatus(h.new_status || h.status),
              note: h.comment || 'Atualização registrada no histórico.',
              actor: h.company_name
                ? `${h.changed_by || 'Equipe'} · ${h.company_name}`
                : (h.changed_by || 'Sistema URBS'),
              created_at: h.created_at || '',
            }));
            return occ.history;
          }
        } catch (err) {
          console.warn('Falha ao buscar histórico:', err.message);
        }
      }

      return [
        {
          status: occ.status,
          note: 'Ocorrência registrada no sistema territorial URBS.',
          actor: occ.author,
          created_at: occ.created_at,
        },
      ];
    }

    // ================= POPULAR CATEGORIAS (COM IDS REAIS DO MYSQL) =================
    function populateCategories() {
      // Garante que qualquer categoria presente nas ocorrências também exista na lista
      const mapById = new Map();
      categoriesList.forEach((c) => mapById.set(c.id, c));
      allOccurrences.forEach((o) => {
        if (o.category_id && !mapById.has(o.category_id)) {
          mapById.set(o.category_id, { id: o.category_id, name: o.category, description: '' });
        }
      });

      const sorted = [...mapById.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      categoriesList = sorted;

      categorySelects.forEach((select) => {
        select.replaceChildren();
        const allOpt = document.createElement('option');
        allOpt.value = '';
        allOpt.textContent = 'Todas as categorias';
        select.append(allOpt);

        sorted.forEach((cat) => {
          const opt = document.createElement('option');
          opt.value = String(cat.id);
          opt.textContent = cat.name;
          select.append(opt);
        });
      });

      if (editCategorySelect) {
        editCategorySelect.replaceChildren();
        sorted.forEach((cat) => {
          const opt = document.createElement('option');
          opt.value = String(cat.id);
          opt.textContent = cat.name;
          editCategorySelect.append(opt);
        });
      }

      // Resolve ?categoria=... vindo do index.html ou login.html (aceita ID ou nome parcial)
      if (urlRequestedCategory && !activeCategoryId) {
        const target = normalizeText(urlRequestedCategory);
        const match = sorted.find((c) => {
          const n = normalizeText(c.name);
          return String(c.id) === target || n === target || n.includes(target) || target.includes(n);
        });
        if (match) {
          activeCategoryId = String(match.id);
        }
      }

      categorySelects.forEach((s) => { s.value = activeCategoryId; });
      syncCustomCategoryUI();
    }

    function getCategoryNameById(id) {
      const found = categoriesList.find((c) => String(c.id) === String(id));
      return found ? found.name : '';
    }

    // ================= FILTROS, MÉTRICAS, PINS & LISTA =================
    function syncFilterControlsUI(scopedBase, finalItems) {
      const fmt = (n) => String(n).padStart(2, '0');

      const countPending = scopedBase.filter((o) => o.status === 'pending').length;
      const countAnalysis = scopedBase.filter((o) => o.status === 'in_analysis').length;
      const countProgress = scopedBase.filter((o) => o.status === 'in_progress').length;
      const countResolved = scopedBase.filter((o) => o.status === 'resolved').length;
      const countRejected = scopedBase.filter((o) => o.status === 'rejected').length;

      document.getElementById('stat-total').textContent = fmt(scopedBase.length);
      document.getElementById('stat-open').textContent = fmt(countPending + countAnalysis);
      document.getElementById('stat-progress').textContent = fmt(countProgress);
      document.getElementById('stat-resolved').textContent = fmt(countResolved);
      if (triggerCountEl) triggerCountEl.textContent = fmt(finalItems.length);

      const statusCounts = {
        all: scopedBase.length,
        pending: countPending,
        in_analysis: countAnalysis,
        in_progress: countProgress,
        resolved: countResolved,
        rejected: countRejected,
      };
      document.querySelectorAll('[data-status-count]').forEach((el) => {
        el.textContent = fmt(statusCounts[el.dataset.statusCount] ?? 0);
      });

      statusButtons.forEach((btn) => {
        btn.classList.toggle('is-active', (btn.dataset.status || '') === activeStatus);
      });
      metricButtons.forEach((btn) => {
        btn.classList.toggle('is-active', (btn.dataset.metricStatus || '') === activeStatus);
      });
      categorySelects.forEach((s) => {
        if (s.value !== activeCategoryId) s.value = activeCategoryId;
      });
      syncCustomCategoryUI();
      if (filterMineBtn) {
        filterMineBtn.classList.toggle('is-active', onlyMine);
        filterMineBtn.setAttribute('aria-pressed', String(onlyMine));
      }

      const activeParts = [];
      if (activeStatus) {
        activeParts.push(activeStatus === 'abertas' ? 'Abertas' : (STATUS_META[activeStatus]?.label || activeStatus));
      }
      if (activeCategoryId) {
        activeParts.push(getCategoryNameById(activeCategoryId) || 'Categoria');
      }
      if (onlyMine) activeParts.push('Minhas');

      const badgeNum = activeParts.length;
      filterPopoverBtn?.classList.toggle('has-filters', badgeNum > 0);
      if (filterBadgeCount) {
        filterBadgeCount.hidden = badgeNum === 0;
        filterBadgeCount.textContent = String(badgeNum);
      }

      const hasAnyFilter = Boolean(activeStatus || activeCategoryId || onlyMine || searchTerm);
      if (resetFiltersBtn) resetFiltersBtn.hidden = !hasAnyFilter;
      if (fpResetBtn) fpResetBtn.hidden = !hasAnyFilter;

      if (activeFiltersBar && activeFiltersText) {
        if (hasAnyFilter) {
          const summary = [...activeParts, searchTerm ? `"${searchTerm}"` : ''].filter(Boolean).join(' · ');
          activeFiltersText.textContent = summary;
          activeFiltersBar.hidden = false;
        } else {
          activeFiltersBar.hidden = true;
        }
      }

      if (drawerCountLabel) {
        drawerCountLabel.textContent =
          finalItems.length === allOccurrences.length
            ? `${finalItems.length} ${finalItems.length === 1 ? 'REGISTRO' : 'REGISTROS'} NO TERRITÓRIO`
            : `EXIBINDO ${finalItems.length} DE ${allOccurrences.length}`;
      }
    }

    function renderPins(items, { wave = false } = {}) {
      markersLayer.clearLayers();
      markersById.clear();

      const distances = items.map((o) => Math.hypot(o.lat - MOC_CENTER[0], o.lng - MOC_CENTER[1]));
      const maxDist = Math.max(...distances, 0.001);

      items.forEach((occ, idx) => {
        const meta = STATUS_META[occ.status] || STATUS_META.pending;
        const delayMs = wave && !reduced ? Math.round(110 + (distances[idx] / maxDist) * 460) : 0;
        const isSelected = occ.id === selectedId;

        const icon = L.divIcon({
          className: 'urbs-pin-icon',
          iconSize: [34, 34],
          iconAnchor: [17, 17],
          html: `
            <div class="urbs-pin${wave ? ' is-wave' : ''}${isSelected ? ' is-active' : ''}"
                 style="--pin-color:${meta.color}; --pin-delay:${delayMs}ms"
                 data-pin-id="${occ.id}">
              <span class="urbs-pin__halo"></span>
              <span class="urbs-pin__frame"></span>
              <span class="urbs-pin__core"></span>
              <span class="urbs-pin__tag">#${escapeHtml(occ.protocol)}</span>
            </div>
          `,
        });

        const marker = L.marker([occ.lat, occ.lng], { icon });
        marker.bindTooltip(
          `${escapeHtml(occ.title)}<small>${escapeHtml(occ.category)} · ${escapeHtml(meta.label)}</small>`,
          { direction: 'top', offset: [0, -14], className: 'urbs-tooltip' }
        );

        marker.on('click', () => {
          if (pinDropMode) return;
          openDossier(occ.id, { fly: true });
        });

        marker.addTo(markersLayer);
        markersById.set(occ.id, marker);
      });
    }

    function renderList(items) {
      if (!stripEl) return;
      stripEl.replaceChildren();

      if (!items.length) {
        const isCompletelyEmpty = allOccurrences.length === 0;
        stripEl.innerHTML = isCompletelyEmpty
          ? `
            <div class="strip-empty">
              Nenhuma ocorrência registrada ainda no banco de Montes Claros.<br />
              <a href="registro.html" class="strip-empty-cta">REGISTRAR A PRIMEIRA ↗</a>
            </div>
          `
          : `<div class="strip-empty">Nenhuma ocorrência encontrada neste recorte.<br />Limpe os filtros para visualizar toda Montes Claros.</div>`;
        return;
      }

      items.forEach((occ, idx) => {
        const meta = STATUS_META[occ.status] || STATUS_META.pending;
        const isMine = currentUser && occ.user_id != null && Number(occ.user_id) === Number(currentUser.id);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `strip-card${occ.id === selectedId ? ' is-selected' : ''}`;
        card.style.setProperty('--pin-color', meta.color);
        card.setAttribute('role', 'listitem');
        card.dataset.occId = String(occ.id);

        card.innerHTML = `
          <div class="strip-card__top">
            <span class="strip-card__num">#${escapeHtml(occ.protocol)}${occ.created_at ? ` <time class="strip-card__date">· ${escapeHtml(formatShortDate(occ.created_at))}</time>` : ''}${isMine ? ' <em class="owner-chip-mini">SUA</em>' : ''}</span>
            <span class="strip-card__status"><i></i>${escapeHtml(meta.label)}</span>
          </div>
          <strong>${escapeHtml(occ.title)}</strong>
          <span class="strip-card__loc">${escapeHtml(occ.category)} · ${escapeHtml(occ.address)}</span>
        `;

        card.addEventListener('mouseenter', () => {
          activeLaser = { cardEl: card, occ };
          drawLaserTether(card, occ);
          const pinEl = document.querySelector(`[data-pin-id="${occ.id}"]`);
          pinEl?.classList.add('is-active');
        });

        card.addEventListener('mouseleave', () => {
          clearLaserTether();
          if (occ.id === selectedId) return;
          const pinEl = document.querySelector(`[data-pin-id="${occ.id}"]`);
          pinEl?.classList.remove('is-active');
        });

        card.addEventListener('click', () => {
          clearLaserTether();
          openDossier(occ.id, { fly: true });
        });

        stripEl.append(card);
      });
    }

    function applyFilters({ wave = false } = {}) {
      const q = normalizeText(searchTerm);

      const scopedBase = allOccurrences.filter((occ) => {
        if (activeCategoryId && String(occ.category_id) !== String(activeCategoryId)) return false;
        if (onlyMine && (!currentUser || Number(occ.user_id) !== Number(currentUser.id))) return false;
        if (q) {
          const hay = normalizeText(`${occ.title} ${occ.description} ${occ.category} ${occ.address} ${occ.protocol} ${occ.author}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      filteredOccurrences = scopedBase.filter((occ) => {
        if (!activeStatus) return true;
        if (activeStatus === 'abertas') return occ.status === 'pending' || occ.status === 'in_analysis';
        return occ.status === activeStatus;
      });

      syncFilterControlsUI(scopedBase, filteredOccurrences);
      renderList(filteredOccurrences);
      renderPins(filteredOccurrences, { wave });
    }

    function clearAllFilters() {
      activeStatus = '';
      activeCategoryId = '';
      onlyMine = false;
      searchTerm = '';
      if (searchInput) searchInput.value = '';
      if (searchClear) searchClear.hidden = true;
      categorySelects.forEach((s) => { s.value = ''; });
      applyFilters({ wave: true });
    }

    // ================= PRANCHA EDITORIAL CREME =================
    function flyToWithSheetOffset(lat, lng, targetZoom = 16) {
      const z = Math.max(map.getZoom(), targetZoom);
      if (window.innerWidth > 860) {
        const offsetX = occDrawerOpen && window.innerWidth > 1280 ? 44 : 195;
        const targetPoint = map.project([lat, lng], z);
        const offsetLatLng = map.unproject(targetPoint.add([offsetX, 0]), z);
        map.flyTo(offsetLatLng, z, { duration: reduced ? 0.1 : 0.95, easeLinearity: 0.25 });
      } else {
        const targetPoint = map.project([lat, lng], z);
        const offsetLatLng = map.unproject(targetPoint.add([0, 140]), z);
        map.flyTo(offsetLatLng, z, { duration: reduced ? 0.1 : 0.95, easeLinearity: 0.25 });
      }
    }

    function renderTimeline(entries) {
      const tlEl = document.getElementById('dossier-timeline');
      const countEl = document.getElementById('timeline-count');
      if (!tlEl) return;

      tlEl.replaceChildren();
      if (countEl) countEl.textContent = `${entries.length} ${entries.length === 1 ? 'ETAPA' : 'ETAPAS'}`;

      entries.forEach((step) => {
        const meta = STATUS_META[step.status] || STATUS_META.pending;
        const li = document.createElement('li');
        li.className = 'tl-item';
        li.innerHTML = `
          <span class="tl-node" aria-hidden="true"></span>
          <div class="tl-meta">
            <strong>${escapeHtml(meta.label)}</strong>
            <time>${escapeHtml(formatDateTime(step.created_at))}</time>
          </div>
          <p class="tl-note">${escapeHtml(step.note)}</p>
          <span class="tl-actor">RESPONSÁVEL · ${escapeHtml(step.actor)}</span>
        `;
        tlEl.append(li);
      });
    }

    async function openDossier(id, { fly = false, forceHistory = false } = {}) {
      const occ = allOccurrences.find((o) => o.id === id);
      if (!occ || !drawer) return;

      setFilterPopoverOpen(false);
      if (occDrawerOpen && window.innerWidth <= 1180) setOccDrawerOpen(false);

      selectedId = occ.id;
      const meta = STATUS_META[occ.status] || STATUS_META.pending;
      const perms = getOccurrencePermissions(occ);

      document.querySelectorAll('.strip-card').forEach((el) => {
        el.classList.toggle('is-selected', Number(el.dataset.occId) === occ.id);
      });
      document.querySelectorAll('.urbs-pin').forEach((el) => {
        el.classList.toggle('is-active', Number(el.dataset.pinId) === occ.id);
      });

      if (fly) flyToWithSheetOffset(occ.lat, occ.lng, 16);

      document.getElementById('dossier-protocol').textContent = `#${occ.protocol}`;
      const statusBadge = document.getElementById('dossier-status');
      statusBadge.textContent = meta.label;
      statusBadge.style.setProperty('--st-color', meta.color);

      resetOwnerPanels();
      if (ownerBar) {
        const showBar = perms.canEdit || perms.canDelete || perms.lockedOwner;
        ownerBar.hidden = !showBar;
        if (editOccBtn) editOccBtn.hidden = !perms.canEdit;
        if (deleteOccBtn) deleteOccBtn.hidden = !perms.canDelete;
        if (ownerLockNote) ownerLockNote.hidden = !perms.lockedOwner;
      }

      const mediaBox = document.getElementById('dossier-media');
      const photoEl = document.getElementById('dossier-photo');
      if (occ.photo && mediaBox && photoEl) {
        photoEl.src = occ.photo;
        mediaBox.hidden = false;
      } else if (mediaBox) {
        mediaBox.hidden = true;
      }

      document.getElementById('dossier-category').textContent = occ.category;
      document.getElementById('dossier-title').textContent = occ.title;
      document.getElementById('dossier-desc').textContent = occ.description;
      document.getElementById('dossier-location').textContent = occ.address || 'Montes Claros · MG';
      document.getElementById('dossier-coords').textContent = `${occ.lat.toFixed(5)}, ${occ.lng.toFixed(5)}`;
      document.getElementById('dossier-author').textContent = perms.isOwner ? `${occ.author} (você)` : occ.author;
      document.getElementById('dossier-date').textContent = formatDateTime(occ.created_at);

      if (resolverPanel) {
        resolverPanel.hidden = !perms.canUpdateStatus;
        if (perms.canUpdateStatus) {
          document.getElementById('update-status-select').value = occ.status;
          document.getElementById('update-status-note').value = '';
          if (resolverFeedback) {
            resolverFeedback.textContent = '';
            resolverFeedback.classList.remove('is-error');
          }
        }
      }

      document.body.classList.add('urbs-sheet-open');
      drawer.hidden = false;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => drawer.classList.add('is-open'));
      });

      const history = await fetchOccurrenceHistory(occ, { force: forceHistory });
      if (selectedId === occ.id) renderTimeline(history);
    }

    function closeDossier() {
      if (!drawer || drawer.hidden) return;
      resetOwnerPanels();
      selectedId = null;
      document.body.classList.remove('urbs-sheet-open');
      drawer.classList.remove('is-open');
      document.querySelectorAll('.strip-card.is-selected, .urbs-pin.is-active').forEach((el) => {
        el.classList.remove('is-selected', 'is-active');
      });
      window.setTimeout(() => {
        if (!drawer.classList.contains('is-open')) drawer.hidden = true;
      }, reduced ? 0 : 440);
    }

    // ================= MODO MARCAÇÃO RÁPIDA =================
    function setPinDropMode(active) {
      pinDropMode = active;
      mapEl.classList.toggle('is-pin-mode', active);
      quickPinBtn?.classList.toggle('is-active', active);
      if (pinModeBanner) pinModeBanner.hidden = !active;
      if (active) {
        setFilterPopoverOpen(false);
        closeDossier();
        setOccDrawerOpen(false);
      }
    }

    map.on('click', (e) => {
      if (filterPopoverOpen) setFilterPopoverOpen(false);
      if (!pinDropMode) return;
      const lat = e.latlng.lat.toFixed(6);
      const lng = e.latlng.lng.toFixed(6);
      try { sessionStorage.setItem('urbs:page_transition', String(Date.now())); } catch (_) { }
      window.location.assign(`registro.html?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
    });

    // ================= EVENTOS DE NAVEGAÇÃO & FILTROS =================
    filterPopoverBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      setFilterPopoverOpen(!filterPopoverOpen);
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.urbs-select')) closeAllCustomSelects();
      if (!filterPopoverOpen) return;
      if (!filterPopover?.contains(e.target) && !filterPopoverBtn?.contains(e.target)) {
        setFilterPopoverOpen(false);
      }
    });

    filterMineBtn?.addEventListener('click', () => {
      onlyMine = !onlyMine;
      applyFilters({ wave: true });
    });

    occTrigger?.addEventListener('click', () => setOccDrawerOpen(true));
    occCloseBtn?.addEventListener('click', () => setOccDrawerOpen(false));

    layerDarkBtn?.addEventListener('click', () => setBaseLayer('dark'));
    layerSatBtn?.addEventListener('click', () => setBaseLayer('satellite'));
    radarBtn?.addEventListener('click', () => triggerRadarScan(map.getCenter()));

    centerMocBtn?.addEventListener('click', () => {
      map.flyTo(MOC_CENTER, 14, { duration: reduced ? 0.1 : 1.0 });
      window.setTimeout(() => triggerRadarScan(L.latLng(MOC_CENTER[0], MOC_CENTER[1])), 650);
    });

    document.getElementById('btn-zoom-in')?.addEventListener('click', () => map.zoomIn());
    document.getElementById('btn-zoom-out')?.addEventListener('click', () => map.zoomOut());

    quickPinBtn?.addEventListener('click', () => setPinDropMode(!pinDropMode));
    cancelPinBtn?.addEventListener('click', () => setPinDropMode(false));

    stripEl?.addEventListener('scroll', () => {
      if (activeLaser) drawLaserTether(activeLaser.cardEl, activeLaser.occ);
    }, { passive: true });

    statusButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeStatus = btn.dataset.status || '';
        applyFilters({ wave: true });
      });
    });

    metricButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.metricStatus || '';
        activeStatus = activeStatus === next && next !== '' ? '' : next;
        applyFilters({ wave: true });
      });
    });

    categorySelects.forEach((select) => {
      select.addEventListener('change', () => {
        activeCategoryId = select.value;
        applyFilters({ wave: true });
      });
    });

    searchInput?.addEventListener('input', () => {
      searchTerm = searchInput.value.trim();
      if (searchClear) searchClear.hidden = !searchTerm;
      applyFilters({ wave: false });
    });

    searchClear?.addEventListener('click', () => {
      searchInput.value = '';
      searchTerm = '';
      searchClear.hidden = true;
      applyFilters({ wave: false });
      searchInput.focus();
    });

    resetFiltersBtn?.addEventListener('click', clearAllFilters);
    fpResetBtn?.addEventListener('click', clearAllFilters);
    activeFiltersClear?.addEventListener('click', clearAllFilters);

    drawerCloseBtn?.addEventListener('click', closeDossier);

    document.getElementById('dossier-focus-pin')?.addEventListener('click', () => {
      const occ = allOccurrences.find((o) => o.id === selectedId);
      if (occ) flyToWithSheetOffset(occ.lat, occ.lng, 17);
    });

    document.getElementById('dossier-copy-coords')?.addEventListener('click', async () => {
      const occ = allOccurrences.find((o) => o.id === selectedId);
      if (!occ) return;
      const text = `${occ.lat.toFixed(6)}, ${occ.lng.toFixed(6)}`;
      try {
        await navigator.clipboard.writeText(text);
        showToast(`Coordenadas copiadas: ${text}`);
      } catch (_) {
        showToast(text);
      }
    });

    // ================= ATUALIZAR STATUS (update_status.php) =================
    statusUpdateForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const occ = allOccurrences.find((o) => o.id === selectedId);
      if (!occ) return;

      const newStatus = document.getElementById('update-status-select').value;
      const comment = document.getElementById('update-status-note').value.trim();
      const submitBtn = document.getElementById('resolver-submit');
      if (!comment) return;

      submitBtn.disabled = true;
      resolverFeedback.textContent = 'Carimbando no banco de dados…';
      resolverFeedback.classList.remove('is-error');

      try {
        if (window.UrbsAPI && isLiveBackend) {
          await window.UrbsAPI.request(API_CONFIG.updateStatusEndpoint, {
            method: 'POST',
            body: {
              occurrence_id: occ.id,
              status: newStatus,
              comment,
            },
          });
        }

        occ.status = newStatus;
        occ.history = null; // Força recarga real da linha do tempo gravada no MySQL
        applyFilters({ wave: false });
        await openDossier(occ.id, { fly: false, forceHistory: true });
        resolverFeedback.textContent = 'Status gravado na linha do tempo.';
        showToast(`Status de #${occ.protocol} atualizado para ${STATUS_META[newStatus]?.label || newStatus}.`);
      } catch (err) {
        resolverFeedback.textContent = err.message || 'Erro ao atualizar ocorrência.';
        resolverFeedback.classList.add('is-error');
      } finally {
        submitBtn.disabled = false;
      }
    });

    // ================= EDITAR OCORRÊNCIA (update.php) =================
    editOccBtn?.addEventListener('click', () => {
      const occ = allOccurrences.find((o) => o.id === selectedId);
      if (!occ || !editForm) return;

      const willOpen = editForm.hidden;
      resetOwnerPanels();
      if (!willOpen) return;

      document.getElementById('edit-occ-title').value = occ.title;
      document.getElementById('edit-occ-address').value = occ.address || '';
      document.getElementById('edit-occ-desc').value = occ.description;
      if (editCategorySelect && occ.category_id) {
        editCategorySelect.value = String(occ.category_id);
      }

      editForm.hidden = false;
      editOccBtn.classList.add('is-active');
      document.getElementById('edit-occ-title')?.focus();
    });

    editCancelBtn?.addEventListener('click', resetOwnerPanels);

    editForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const occ = allOccurrences.find((o) => o.id === selectedId);
      if (!occ) return;

      const categoryId = Number(editCategorySelect?.value || occ.category_id || 0);
      const title = document.getElementById('edit-occ-title').value.trim();
      const address = document.getElementById('edit-occ-address').value.trim();
      const description = document.getElementById('edit-occ-desc').value.trim();

      if (!categoryId || !title || !description) {
        editFeedback.textContent = 'Preencha título, categoria e descrição.';
        editFeedback.classList.add('is-error');
        return;
      }

      editSaveBtn.disabled = true;
      editFeedback.classList.remove('is-error');
      editFeedback.textContent = 'Salvando alterações no MySQL…';

      try {
        if (window.UrbsAPI && isLiveBackend) {
          await window.UrbsAPI.request(API_CONFIG.updateEndpoint, {
            method: 'POST',
            body: {
              occurrence_id: occ.id,
              category_id: categoryId,
              title,
              description,
              address,
              latitude: occ.lat,
              longitude: occ.lng,
            },
          });
        }

        occ.category_id = categoryId;
        occ.category = getCategoryNameById(categoryId) || occ.category;
        occ.title = title;
        occ.address = address || 'Montes Claros · MG';
        occ.description = description;

        applyFilters({ wave: false });
        openDossier(occ.id, { fly: false });
        showToast(`Ocorrência #${occ.protocol} atualizada no banco de dados.`);
      } catch (err) {
        editFeedback.textContent = err.message || 'Não foi possível salvar as alterações.';
        editFeedback.classList.add('is-error');
      } finally {
        editSaveBtn.disabled = false;
      }
    });

    // ================= EXCLUIR OCORRÊNCIA (delete.php) =================
    deleteOccBtn?.addEventListener('click', () => {
      if (!deleteConfirmBox) return;
      const willOpen = deleteConfirmBox.hidden;
      resetOwnerPanels();
      if (willOpen) {
        deleteConfirmBox.hidden = false;
        deleteOccBtn.classList.add('is-active');
      }
    });

    deleteCancelBtn?.addEventListener('click', resetOwnerPanels);

    deleteConfirmBtn?.addEventListener('click', async () => {
      const occ = allOccurrences.find((o) => o.id === selectedId);
      if (!occ) return;

      deleteConfirmBtn.disabled = true;
      deleteFeedback.textContent = '';

      try {
        if (window.UrbsAPI && isLiveBackend) {
          await window.UrbsAPI.request(API_CONFIG.deleteEndpoint, {
            method: 'POST',
            body: { occurrence_id: occ.id },
          });
        }

        allOccurrences = allOccurrences.filter((o) => o.id !== occ.id);
        closeDossier();
        applyFilters({ wave: false });
        showToast(`Ocorrência #${occ.protocol} excluída permanentemente.`);
      } catch (err) {
        deleteFeedback.textContent = err.message || 'Não foi possível excluir do banco de dados.';
      } finally {
        deleteConfirmBtn.disabled = false;
      }
    });

    // ================= ATALHOS DE TECLADO =================
    document.addEventListener('keydown', (event) => {
      const inInput = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if (event.key === 'Escape') {
        if (lightboxEl && !lightboxEl.hidden) closeLightbox();
        else if (document.querySelector('.urbs-select.is-open')) closeAllCustomSelects();
        else if (pinDropMode) setPinDropMode(false);
        else if (filterPopoverOpen) setFilterPopoverOpen(false);
        else if (drawer && !drawer.hidden) closeDossier();
        else if (occDrawerOpen) setOccDrawerOpen(false);
        else if (document.activeElement === searchInput) searchInput.blur();
        return;
      }
      if (inInput) return;
      if (event.key === '/') {
        event.preventDefault();
        searchInput?.focus();
      } else if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        setFilterPopoverOpen(!filterPopoverOpen);
      } else if (event.key === 'r' || event.key === 'R') {
        triggerRadarScan(map.getCenter());
      } else if (event.key === 'l' || event.key === 'L') {
        setOccDrawerOpen(!occDrawerOpen);
      }
    });

    // ================= CARGA INICIAL PARALELA =================
    const [, cats, result] = await Promise.all([loadSession(), fetchCategories(), fetchOccurrences()]);
    categoriesList = cats;
    allOccurrences = result.items;
    isLiveBackend = result.live;

    if (dataSourceBadge) {
      dataSourceBadge.textContent = isLiveBackend ? 'BANCO AO VIVO' : 'MODO PILOTO';
      dataSourceBadge.classList.toggle('is-demo', !isLiveBackend);
    }

    populateCategories();

    const requestedOccId = Number(new URLSearchParams(window.location.search).get('ocorrencia') || 0);

    window.setTimeout(() => {
      applyFilters({ wave: true });
      if (requestedOccId && allOccurrences.some((o) => o.id === requestedOccId)) {
        openDossier(requestedOccId, { fly: true });
      }
    }, arrivedFromSatellite && !reduced ? 620 : 80);
  });
})();
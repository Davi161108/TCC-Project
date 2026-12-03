/* URBS — Engine Planetária v10: Zero Nuvens, Terra Fotorrealista Cristalina, Fundo Preto Estrelado & Handoff 1:1 */
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.158.0/build/three.module.js';

(() => {
  'use strict';

  const stage = document.getElementById('app');
  const canvas = document.getElementById('earth-canvas');
  const bootCurtain = document.getElementById('boot-curtain');
  if (!stage || !canvas) return;

  const gsap = window.gsap;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const isDesktop = () => window.innerWidth > 900;
  const isMobileProfile = () => !isDesktop() || isCoarsePointer;

  const loginSide = document.getElementById('login-side');
  const registerSide = document.getElementById('register-side');
  const toastEl = document.getElementById('auth-toast');
  const satStage = document.getElementById('sat-stage');
  const satLayer12 = document.getElementById('sat-layer-12');
  const satLayer14 = document.getElementById('sat-layer-14');
  const satLayer16 = document.getElementById('sat-layer-16');
  const diveVeil = document.getElementById('dive-veil');
  const diveHud = document.getElementById('dive-hud');
  const diveScanline = document.getElementById('dive-scanline');
  const diveBrackets = document.getElementById('dive-brackets');
  const diveReticle = document.getElementById('dive-reticle');
  const reticleLockTag = document.getElementById('reticle-lock-tag');
  const diveTopo = document.getElementById('dive-topo');
  const divePhase = document.getElementById('dive-phase');
  const diveTargetTitle = document.getElementById('dive-target-title');
  const diveZoom = document.getElementById('dive-zoom');
  const diveAlt = document.getElementById('dive-alt');
  const diveCoords = document.getElementById('dive-coords');
  const diveProgressFill = document.getElementById('dive-progress-fill');
  const diveSkipBtn = document.getElementById('dive-skip');
  const hudLat = document.getElementById('hud-lat');
  const hudLon = document.getElementById('hud-lon');
  const focusMocBtn = document.getElementById('hud-focus-moc');
  const srStatus = document.getElementById('sr-status');

  const ROLE_LABELS = { citizen: 'Cidadão', resolver: 'Empresa', master: 'Master' };
  const ALLOWED_NEXT_PAGES = new Set(['mapa.html', 'registro.html', 'painel.html', 'index.html']);

  const MOC_LAT = -16.7248;
  const MOC_LON = -43.8631;
  const EARTH_R = 2.55;
  const ATMOS_THICKNESS = 0.085;

  let mode = 'login';
  let switching = false;
  let diving = false;
  let arriving = true;
  let diveSkipped = false;
  let activeDiveTimeline = null;
  let satTilesBuilt = false;
  let webglReady = false;
  let lastWindowWidth = window.innerWidth;

  // ================= DESTINO SEGURO (?next=) =================
  function parseSafeNext(rawNext) {
    if (!rawNext || typeof rawNext !== 'string') {
      return { url: 'mapa.html', page: 'mapa.html', category: '' };
    }
    const trimmed = rawNext.trim();
    if (/^(?:https?:|\/\/|javascript:|data:|\.\.)/i.test(trimmed)) {
      return { url: 'mapa.html', page: 'mapa.html', category: '' };
    }
    const [rawPage, rawQuery = ''] = trimmed.split('?');
    const cleanPage = rawPage.replace(/^\/+/, '').toLowerCase();
    if (!ALLOWED_NEXT_PAGES.has(cleanPage)) {
      return { url: 'mapa.html', page: 'mapa.html', category: '' };
    }
    const queryParams = new URLSearchParams(rawQuery);
    const category = (queryParams.get('categoria') || '').trim();
    const safeUrl = rawQuery ? `${cleanPage}?${queryParams.toString()}` : cleanPage;
    return { url: safeUrl, page: cleanPage, category };
  }

  const params = new URLSearchParams(window.location.search);
  const nextDestination = parseSafeNext(params.get('next'));

  function renderDestinationWhisper() {
    const badge = document.getElementById('auth-dest-badge');
    const text = document.getElementById('auth-dest-text');
    if (!badge || !text || !params.get('next')) return;

    let label = '';
    if (nextDestination.page === 'registro.html') {
      label = nextDestination.category ? `REGISTRO · ${nextDestination.category.toUpperCase()}` : 'NOVO REGISTRO';
    } else if (nextDestination.page === 'mapa.html') {
      label = nextDestination.category ? `MAPA · ${nextDestination.category.toUpperCase()}` : 'MAPA INTERATIVO';
    } else if (nextDestination.page === 'painel.html') {
      label = 'CENTRAL OPERACIONAL';
    }

    if (label) {
      text.textContent = label;
      badge.hidden = false;
    }
  }

  function buildRestrictedMessage(dest) {
    if (dest.page === 'registro.html') {
      return dest.category
        ? `Entre ou cadastre-se para registrar uma ocorrência em ${dest.category}.`
        : 'Entre ou cadastre-se para registrar uma nova ocorrência em Montes Claros.';
    }
    if (dest.page === 'mapa.html' && dest.category) {
      return `Entre ou cadastre-se para explorar ${dest.category} no mapa.`;
    }
    if (dest.page === 'painel.html') {
      return 'Faça login para acessar a Central Operacional do URBS.';
    }
    return 'Entre na sua conta ou cadastre-se para acessar o mapa e registrar ocorrências.';
  }

  // ================= TILES DE SATÉLITE 5x5 (1:1 COM SESSION-UI.JS) =================
  const satReady = { 12: false, 14: false, 16: false };
  const satPromises = {};

  function latLonToTileFloat(lat, lon, z) {
    const n = Math.pow(2, z);
    const x = ((lon + 180) / 360) * n;
    const rad = (lat * Math.PI) / 180;
    const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
    return { x, y };
  }

  function decodeTileImage(img, timeoutMs = 1200) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(ok);
      };
      const timer = window.setTimeout(() => finish(img.complete && img.naturalWidth > 0), timeoutMs);
      const done = () => {
        if (typeof img.decode === 'function') img.decode().then(() => finish(true)).catch(() => finish(true));
        else finish(true);
      };
      if (img.complete && img.naturalWidth > 0) { done(); return; }
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', () => { img.style.opacity = '0'; finish(false); }, { once: true });
    });
  }

  function buildSatelliteLayer(container, z) {
    if (!container) return Promise.resolve(false);
    container.replaceChildren();

    const { x: xf, y: yf } = latLonToTileFloat(MOC_LAT, MOC_LON, z);
    const cx = Math.floor(xf);
    const cy = Math.floor(yf);
    const fx = xf - cx;
    const fy = yf - cy;

    const half = z === 16 || !isMobileProfile() ? 2 : 1;
    const tileSize = 256;
    const gridPx = (half * 2 + 1) * tileSize;
    const centerPxX = (half + fx) * tileSize;
    const centerPxY = (half + fy) * tileSize;

    const grid = document.createElement('div');
    grid.className = 'sat-tile-grid';
    grid.style.width = `${gridPx}px`;
    grid.style.height = `${gridPx}px`;
    grid.style.left = `calc(50% - ${centerPxX.toFixed(2)}px)`;
    grid.style.top = `calc(50% - ${centerPxY.toFixed(2)}px)`;

    const coords = [];
    for (let dy = -half; dy <= half; dy++) {
      for (let dx = -half; dx <= half; dx++) {
        coords.push({ dx, dy, isCenter: Math.abs(dx) <= 1 && Math.abs(dy) <= 1 });
      }
    }
    coords.sort((a, b) => Number(b.isCenter) - Number(a.isCenter));

    const centralDecodes = [];
    coords.forEach(({ dx, dy, isCenter }) => {
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.loading = 'eager';
      if (isCenter) img.fetchPriority = 'high';
      img.style.left = `${(dx + half) * tileSize}px`;
      img.style.top = `${(dy + half) * tileSize}px`;
      img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${cy + dy}/${cx + dx}`;
      grid.appendChild(img);
      if (isCenter) centralDecodes.push(decodeTileImage(img));
      else img.addEventListener('error', () => { img.style.opacity = '0'; }, { once: true });
    });

    container.appendChild(grid);
    const readyPromise = Promise.all(centralDecodes).then((results) => {
      satReady[z] = results.filter(Boolean).length >= 5;
      return satReady[z];
    });
    satPromises[z] = readyPromise;
    return readyPromise;
  }

  function preloadMontesClarosSatellite() {
    if (satTilesBuilt || reduced || !satStage || nextDestination.page === 'painel.html') return;
    satTilesBuilt = true;
    buildSatelliteLayer(satLayer16, 16);
    window.setTimeout(() => {
      buildSatelliteLayer(satLayer14, 14);
      buildSatelliteLayer(satLayer12, 12);
    }, 120);
  }

  // ================= TOAST, CONTAS RECENTES & FORÇA DA SENHA =================
  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.hidden = false;
    window.clearTimeout(toastEl._timer);
    toastEl._timer = window.setTimeout(() => { toastEl.hidden = true; }, 4200);
  }

  function getSavedAccounts() {
    try { return JSON.parse(localStorage.getItem('urbs:saved_accounts') || '[]'); } catch (_) { return []; }
  }

  function saveAccount(user, emailUsed) {
    if (!user || !user.id) return;
    try {
      const list = getSavedAccounts();
      const entry = {
        id: Number(user.id),
        name: user.name || 'Usuário',
        email: emailUsed || user.email || '',
        role: user.role || 'citizen',
        company_name: user.company_name || null,
      };
      const idx = list.findIndex((i) => i.id === entry.id || (entry.email && i.email === entry.email));
      if (idx >= 0) list[idx] = entry;
      else list.unshift(entry);
      localStorage.setItem('urbs:saved_accounts', JSON.stringify(list.slice(0, 4)));
    } catch (_) { }
  }

  function removeSavedAccount(emailToRemove) {
    try {
      const filtered = getSavedAccounts().filter((a) => a.email !== emailToRemove);
      localStorage.setItem('urbs:saved_accounts', JSON.stringify(filtered));
      renderSavedAccounts();
    } catch (_) { }
  }

  function renderSavedAccounts() {
    const box = document.getElementById('saved-accounts');
    const listEl = document.getElementById('saved-accounts-list');
    if (!box || !listEl) return;

    const accounts = getSavedAccounts();
    if (!accounts.length) { box.hidden = true; return; }

    box.hidden = false;
    listEl.replaceChildren();

    accounts.slice(0, 3).forEach((acc, idx) => {
      const row = document.createElement('div');
      row.className = 'saved-row';

      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'saved-row__pick';
      const first = (acc.name || 'Conta').split(' ')[0];
      const tag = acc.role === 'resolver' && acc.company_name ? acc.company_name : (ROLE_LABELS[acc.role] || acc.role);
      pick.title = acc.email;
      pick.innerHTML = `
        <span class="saved-row__num">${String(idx + 1).padStart(2, '0')}</span>
        <span class="saved-row__name">${first}</span>
        <span class="saved-row__role">${tag}</span>
      `;
      pick.addEventListener('click', () => {
        const emailInput = document.getElementById('login-email');
        const passInput = document.getElementById('login-password');
        if (emailInput) {
          emailInput.value = acc.email || '';
          emailInput.closest('[data-field]')?.classList.add('is-filled');
        }
        if (passInput) {
          passInput.value = '';
          passInput.focus();
        }
        pulsePinHalo(0.75, 1.3);
        preloadMontesClarosSatellite();
        showToast(`Conta ${first} selecionada. Digite sua senha para entrar.`);
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'saved-row__del';
      del.setAttribute('aria-label', `Remover conta recente ${first}`);
      del.textContent = '×';
      del.addEventListener('click', () => removeSavedAccount(acc.email));

      row.append(pick, del);
      listEl.append(row);
    });
  }

  function initPasswordMeter() {
    const passInput = document.getElementById('register-password');
    const confirmInput = document.getElementById('register-confirm');
    const meter = document.getElementById('pass-strength');
    const strengthLabel = document.getElementById('pass-strength-label');
    const matchHint = document.getElementById('pass-match-hint');
    if (!passInput || !meter) return;

    const LEVELS = [
      { text: 'MÍNIMO 8 CARACTERES', level: 1 },
      { text: 'FRACA · USE NÚMEROS OU MAIÚSCULAS', level: 2 },
      { text: 'BOA SENHA', level: 3 },
      { text: 'SENHA FORTE', level: 4 },
    ];

    const evaluate = () => {
      const val = passInput.value;
      const conf = confirmInput ? confirmInput.value : '';
      if (!val && !conf) { meter.hidden = true; return; }
      meter.hidden = false;

      let info = LEVELS[0];
      if (val.length >= 8) {
        let bonus = 0;
        if (/[A-Z]/.test(val) && /[a-z]/.test(val)) bonus += 1;
        if (/[0-9]/.test(val)) bonus += 1;
        if (/[^A-Za-z0-9]/.test(val) || val.length >= 12) bonus += 1;
        info = LEVELS[Math.min(3, Math.max(1, bonus))];
      }

      meter.dataset.level = String(info.level);
      if (strengthLabel) strengthLabel.textContent = info.text;

      if (matchHint) {
        if (!conf) {
          matchHint.textContent = '';
          matchHint.className = '';
        } else if (val === conf) {
          matchHint.textContent = 'CONFERE ✓';
          matchHint.className = 'is-ok';
        } else {
          matchHint.textContent = 'DIFERENTES';
          matchHint.className = 'is-bad';
        }
      }
    };

    passInput.addEventListener('input', evaluate);
    confirmInput?.addEventListener('input', evaluate);
  }

  // ================= ENGINE PLANETÁRIA (ZERO NUVENS · SUPERFÍCIE CRISTALINA) =================
  let scene, camera, renderer;
  let starMat, starPoints;
  let earthGroup, earthMesh, earthMat, atmosMat;
  let mocPinGroup;
  let raycaster, mouseNDC;

  const earthHitSphere = new THREE.Sphere(new THREE.Vector3(), EARTH_R);

  let autoRotate = true;
  let isDragging = false;
  let prevMouse = { x: 0, y: 0 };
  let angularVel = { x: 0, y: 0 };
  let targetParallax = { x: 0, y: 0 };
  let smoothParallax = { x: 0, y: 0 };

  const getRestSun = (currentMode) =>
    currentMode === 'register'
      ? new THREE.Vector3(0.46, 0.24, 0.85).normalize()
      : new THREE.Vector3(-0.46, 0.24, 0.85).normalize();

  const targetSunVec = getRestSun('login');
  const currentSun = new THREE.Vector3(-0.78, 0.16, 0.58).normalize();

  let isHoveringEarth = false;
  let lastHudTick = 0;
  let lockCoordsToMoc = false;

  const rimFeedback = { intensity: 0, color: new THREE.Color(0xc7f36b) };
  const mocRipple = { radius: 0, intensity: 0 };

  const getLayoutMetrics = () => {
    const w = window.innerWidth;
    const h = Math.max(window.innerHeight, 1);
    const aspect = w / h;

    if (!isDesktop()) {
      return {
        x: 0,
        y: aspect < 0.65 ? 2.55 : 2.30,
        z: aspect < 0.6 ? 7.6 : 6.9,
      };
    }

    const z = 5.55;
    const halfH = z * Math.tan(THREE.MathUtils.degToRad(38 * 0.5));
    const halfW = halfH * aspect;
    const x = Math.max(2.38, Math.min(3.05, EARTH_R + halfW * 0.085));
    return { x, y: 0, z };
  };

  function latLonToVec3(lat, lon, radius) {
    const phi = (90 - lat) * (Math.PI / 180);
    const theta = (lon + 180) * (Math.PI / 180);
    return new THREE.Vector3(
      -(radius * Math.sin(phi) * Math.cos(theta)),
      radius * Math.cos(phi),
      radius * Math.sin(phi) * Math.sin(theta)
    );
  }

  function vec3ToLatLon(v) {
    const clampedY = Math.max(-1, Math.min(1, v.y));
    const lat = 90 - Math.acos(clampedY) * (180 / Math.PI);
    let lon = Math.atan2(v.z, -v.x) * (180 / Math.PI) - 180;
    if (lon < -180) lon += 360;
    if (lon > 180) lon -= 360;
    return { lat, lon };
  }

  function formatCoord(value, posHem, negHem) {
    const abs = Math.abs(value);
    const deg = Math.floor(abs);
    const min = Math.floor((abs - deg) * 60);
    return `${String(deg).padStart(2, '0')}°${String(min).padStart(2, '0')}′ ${value >= 0 ? posHem : negHem}`;
  }

  function getRotationForLatLon(lat, lon) {
    const vec = latLonToVec3(lat, lon, 1);
    return {
      x: Math.atan2(vec.y, Math.hypot(vec.x, vec.z)),
      y: -Math.atan2(vec.x, vec.z),
    };
  }

  function shortestTargetY(currentY, targetY) {
    const twoPi = Math.PI * 2;
    let delta = ((targetY - currentY) % twoPi + twoPi) % twoPi;
    if (delta > Math.PI) delta -= twoPi;
    return currentY + delta;
  }

  function triggerAtmosphereFeedback(kind = 'focus', peak = 0.5) {
    if (!atmosMat || !webglReady || reduced || !gsap) return;
    rimFeedback.color.set(kind === 'error' ? 0xfb7185 : 0xc7f36b);
    atmosMat.uniforms.uFeedbackColor.value.copy(rimFeedback.color);
    gsap.killTweensOf(rimFeedback, 'intensity');
    gsap.fromTo(
      rimFeedback,
      { intensity: 0 },
      {
        intensity: peak,
        duration: 0.24,
        ease: 'power2.out',
        onComplete: () => gsap.to(rimFeedback, { intensity: 0, duration: 0.9, ease: 'power2.out' }),
      }
    );
  }

  function pulsePinHalo(strength = 0.85, duration = 1.45) {
    if (!earthMat || !webglReady || reduced || !gsap) return;
    gsap.killTweensOf(mocRipple);
    mocRipple.radius = 0.005;
    mocRipple.intensity = strength;
    gsap.to(mocRipple, { radius: 0.32, duration, ease: 'power2.out' });
    gsap.to(mocRipple, { intensity: 0, duration: duration * 0.85, delay: duration * 0.15, ease: 'power2.in' });
  }

  function createCrispStarfield() {
    const count = isMobileProfile() ? 900 : 2200;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const palette = [
      new THREE.Color(0xd8e8ff),
      new THREE.Color(0xffffff),
      new THREE.Color(0xfff8eb),
      new THREE.Color(0xffe6c4),
    ];

    for (let i = 0; i < count; i++) {
      const r = 28 + Math.random() * 72;
      const theta = 2 * Math.PI * Math.random();
      const phi = Math.acos(2 * Math.random() - 1);

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi) - 10;

      const mag = Math.pow(Math.random(), 4.5);
      sizes[i] = 0.65 + mag * 2.8;
      phases[i] = Math.random() * Math.PI * 2;

      const pick = palette[Math.floor(Math.random() * palette.length)];
      colors[i * 3] = pick.r;
      colors[i * 3 + 1] = pick.g;
      colors[i * 3 + 2] = pick.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

    starMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, isMobileProfile() ? 1.5 : 2.0) },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = 0.72 + 0.28 * sin(uTime * (0.65 + fract(aPhase) * 1.3) + aPhase * 6.2831);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio * (54.0 / max(-mvPos.z, 1.0)), 1.0, 6.2);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float d2 = dot(c, c);
          if (d2 > 0.25) discard;
          float core = exp(-d2 * 48.0);
          float halo = exp(-d2 * 12.0) * 0.22;
          gl_FragColor = vec4(vColor, (core + halo) * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    starPoints = new THREE.Points(geo, starMat);
    scene.add(starPoints);
  }

  function initEarth3D() {
    const mobile = isMobileProfile();
    const layout = getLayoutMetrics();
    let restY = layout.y;
    let idleSpin = 1;

    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch (_) {
      stage.classList.add('is-no-webgl');
      return Promise.resolve(false);
    }

    webglReady = true;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.05, 240);
    camera.position.set(0, 0, layout.z + 1.8);

    const targetDpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2.0);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(targetDpr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;

    raycaster = new THREE.Raycaster();
    mouseNDC = new THREE.Vector2();

    createCrispStarfield();

    earthGroup = new THREE.Group();
    earthGroup.rotation.order = 'XYZ';
    earthGroup.position.set(layout.x + (isDesktop() ? 1.15 : 0), layout.y, 0);
    scene.add(earthGroup);

    let resolveTextures;
    const texturesReady = new Promise((resolve) => { resolveTextures = resolve; });
    const manager = new THREE.LoadingManager(
      () => resolveTextures(true),
      undefined,
      () => resolveTextures(true)
    );
    window.setTimeout(() => resolveTextures(true), 1800);

    const loader = new THREE.TextureLoader(manager);
    const maxAniso = mobile ? 4 : Math.min(renderer.capabilities.getMaxAnisotropy(), 16);
    const loadTex = (path, srgb = false) => {
      const tex = loader.load(path);
      if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = maxAniso;
      return tex;
    };

    const dayTex = loadTex('assets/textures/earth-day.jpg', true);
    const nightTex = loadTex('assets/textures/earth-night-illustrative.jpg', true);
    const reliefTex = loadTex('assets/textures/earth-relief.jpg');
    const oceanMaskTex = loadTex('assets/textures/ocean-mask.png');

    // ========== 1. SUPERFÍCIE TERRESTRE 4K-SHARP (ZERO NUVENS · CORES DE SATÉLITE) ==========
    const segEarth = mobile ? 80 : 128;
    const earthGeo = new THREE.SphereGeometry(EARTH_R, segEarth, segEarth);
    earthMat = new THREE.ShaderMaterial({
      uniforms: {
        uDayMap: { value: dayTex },
        uNightMap: { value: nightTex },
        uReliefMap: { value: reliefTex },
        uOceanMask: { value: oceanMaskTex },
        uSunDir: { value: currentSun.clone() },
        uMocDir: { value: latLonToVec3(MOC_LAT, MOC_LON, 1).normalize() },
        uRippleRadius: { value: 0 },
        uRippleIntensity: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;
        void main() {
          vUv = uv;
          vLocalDir = normalize(position);
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uDayMap;
        uniform sampler2D uNightMap;
        uniform sampler2D uReliefMap;
        uniform sampler2D uOceanMask;
        uniform vec3 uSunDir;
        uniform vec3 uMocDir;
        uniform float uRippleRadius;
        uniform float uRippleIntensity;

        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying vec3 vLocalDir;

        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);

          float oceanRaw = texture2D(uOceanMask, vUv).r;
          float ocean = smoothstep(0.26, 0.74, oceanRaw);
          float coast = smoothstep(0.12, 0.45, oceanRaw) * (1.0 - smoothstep(0.45, 0.86, oceanRaw));

          // Micro-relevo topográfico 4-tap
          vec3 upRef = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
          vec3 T = normalize(cross(upRef, N));
          vec3 B = normalize(cross(N, T));

          float hL = texture2D(uReliefMap, vec2(vUv.x - 0.00065, vUv.y)).r;
          float hR = texture2D(uReliefMap, vec2(vUv.x + 0.00065, vUv.y)).r;
          float hD = texture2D(uReliefMap, vec2(vUv.x, max(vUv.y - 0.0013, 0.001))).r;
          float hU = texture2D(uReliefMap, vec2(vUv.x, min(vUv.y + 0.0013, 0.999))).r;
          vec3 landN = normalize(N + ((hL - hR) * T + (hD - hU) * B) * 3.25 * (1.0 - ocean));

          float rawDot = dot(N, L);
          float litDot = max(dot(landN, L), 0.0);
          float viewDot = max(dot(N, V), 0.0);

          float dayMix = smoothstep(-0.11, 0.19, rawDot);
          float nightMix = 1.0 - smoothstep(-0.22, 0.05, rawDot);
          float twilightWarm = exp(-pow((rawDot + 0.02) * 9.8, 2.0));
          float twilightBlue = exp(-pow((rawDot + 0.12) * 7.2, 2.0));

          // Unsharp mask leve na textura diurna (litorais e biomas muito mais nítidos)
          vec3 texCenter = texture2D(uDayMap, vUv).rgb;
          vec3 texBlur = (
            texture2D(uDayMap, vec2(vUv.x - 0.00055, vUv.y)).rgb +
            texture2D(uDayMap, vec2(vUv.x + 0.00055, vUv.y)).rgb +
            texture2D(uDayMap, vec2(vUv.x, max(vUv.y - 0.0011, 0.001))).rgb +
            texture2D(uDayMap, vec2(vUv.x, min(vUv.y + 0.0011, 0.999))).rgb
          ) * 0.25;
          vec3 sharpDay = clamp(texCenter + (texCenter - texBlur) * 0.85, 0.0, 1.0);

          // Vibrância seletiva (realça florestas e relevos sem estourar brancos)
          float luma = dot(sharpDay, vec3(0.299, 0.587, 0.114));
          float maxC = max(sharpDay.r, max(sharpDay.g, sharpDay.b));
          float minC = min(sharpDay.r, min(sharpDay.g, sharpDay.b));
          float vibrance = 1.24 + 0.34 * (1.0 - (maxC - minC));
          vec3 vividDay = mix(vec3(luma), sharpDay, vibrance);
          vividDay = pow(max(vividDay, vec3(0.0)), vec3(1.10));

          // Oceanos safira profundos + faixa costeira turquesa + continentes naturais ricos
          vec3 deepOcean = mix(vividDay * vec3(0.22, 0.54, 1.28), vec3(0.012, 0.072, 0.215), 0.34);
          deepOcean += vec3(0.015, 0.22, 0.30) * coast * 0.32;
          vec3 richLand = vividDay * vec3(1.06, 1.05, 0.90);
          vec3 albedo = mix(richLand, deepOcean, ocean);

          vec3 sunTint = mix(vec3(1.0, 0.80, 0.60), vec3(1.02, 1.01, 0.98), smoothstep(0.0, 0.34, rawDot));
          vec3 litSurface = albedo * sunTint * (0.025 + pow(litDot, 0.88) * 1.18);

          // Reflexo especular solar refinado sobre o mar
          vec3 H = normalize(L + V);
          float NdotH = max(dot(N, H), 0.0);
          float fresnel = 0.04 + 0.96 * pow(1.0 - viewDot, 4.8);
          float sunGlint = (pow(NdotH, 165.0) * 0.72 + pow(NdotH, 26.0) * 0.11) * fresnel;
          litSurface += vec3(0.95, 0.98, 1.0) * sunGlint * ocean * smoothstep(0.02, 0.24, rawDot);

          // Cidades noturnas em âmbar-dourado quente
          vec3 rawNight = texture2D(uNightMap, vUv).rgb;
          float nLum = max(rawNight.r, max(rawNight.g, rawNight.b));
          vec3 warmCity = mix(vec3(1.0, 0.56, 0.18), vec3(1.0, 0.93, 0.72), smoothstep(0.22, 0.90, nLum));
          vec3 cityLights = warmCity * pow(nLum, 1.06) * 1.65 * nightMix;

          vec3 darkSurface = albedo * vec3(0.008, 0.014, 0.026) + cityLights;
          vec3 color = mix(darkSurface, litSurface, dayMix);

          // Terminador quente + crepúsculo azul real
          color += vec3(0.88, 0.36, 0.10) * twilightWarm * 0.22 * (1.0 - ocean * 0.25);
          color += vec3(0.06, 0.18, 0.48) * twilightBlue * 0.14;

          // Filete azul-celeste limpo colado na curvatura do horizonte
          float limb = pow(1.0 - viewDot, 5.4);
          float sunFacing = smoothstep(-0.20, 0.48, rawDot);
          vec3 horizonBlue = mix(vec3(0.18, 0.56, 1.0), vec3(0.62, 0.88, 1.0), limb);
          color = mix(color, horizonBlue, limb * 0.44 * sunFacing);
          color += horizonBlue * pow(1.0 - viewDot, 6.8) * 0.42 * sunFacing;

          // Pulso delicado em Montes Claros
          if (uRippleIntensity > 0.004) {
            float ang = acos(clamp(dot(normalize(vLocalDir), uMocDir), -1.0, 1.0));
            float ring = exp(-pow((ang - uRippleRadius) * 68.0, 2.0));
            color += vec3(0.78, 0.96, 0.44) * ring * uRippleIntensity * 0.85;
          }

          gl_FragColor = vec4(color, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    earthMesh = new THREE.Mesh(earthGeo, earthMat);
    earthGroup.add(earthMesh);

    // ========== 2. FILETE ATMOSFÉRICO EXTERNO COBALTO-CIANO (ZERO BORDA DURA) ==========
    const atmosR = EARTH_R + ATMOS_THICKNESS;
    const maxBackFacing = Math.sqrt(1 - Math.pow(EARTH_R / atmosR, 2));

    const atmosGeo = new THREE.SphereGeometry(atmosR, mobile ? 56 : 96, mobile ? 56 : 96);
    atmosMat = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: currentSun.clone() },
        uMaxBack: { value: maxBackFacing },
        uFeedbackColor: { value: new THREE.Color(0xc7f36b) },
        uFeedbackIntensity: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldNormal;
        varying vec3 vViewNormal;
        void main() {
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          vViewNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform float uMaxBack;
        uniform vec3 uFeedbackColor;
        uniform float uFeedbackIntensity;
        varying vec3 vWorldNormal;
        varying vec3 vViewNormal;

        void main() {
          float backFacing = clamp(-dot(normalize(vViewNormal), vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
          float normRim = clamp(backFacing / uMaxBack, 0.0, 1.0);
          float falloff = pow(normRim, 3.8);

          float ndl = dot(normalize(vWorldNormal), normalize(uSunDir));
          float dayArc = smoothstep(-0.28, 0.52, ndl);

          vec3 skyBlue = mix(vec3(0.14, 0.48, 1.0), vec3(0.55, 0.86, 1.0), normRim);
          vec3 halo = skyBlue * (0.05 + 0.86 * dayArc) + uFeedbackColor * uFeedbackIntensity * 0.95;

          gl_FragColor = vec4(halo * falloff, 1.0);
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    earthGroup.add(new THREE.Mesh(atmosGeo, atmosMat));

    // ========== 3. MARCADOR DISCRETO DE MONTES CLAROS ==========
    const mocPos = latLonToVec3(MOC_LAT, MOC_LON, EARTH_R + 0.014);
    mocPinGroup = new THREE.Group();
    mocPinGroup.position.copy(mocPos);
    mocPinGroup.lookAt(mocPos.clone().multiplyScalar(2));

    const pinCore = new THREE.Mesh(
      new THREE.CircleGeometry(0.015, 20),
      new THREE.MeshBasicMaterial({ color: 0xf4ffd4, side: THREE.DoubleSide })
    );
    const pinHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.023, 0.030, 32),
      new THREE.MeshBasicMaterial({ color: 0xc7f36b, transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    const pinPulse = new THREE.Mesh(
      new THREE.RingGeometry(0.027, 0.033, 32),
      new THREE.MeshBasicMaterial({ color: 0xc7f36b, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );

    mocPinGroup.add(pinCore, pinHalo, pinPulse);
    mocPinGroup.userData.pulse = pinPulse;
    earthGroup.add(mocPinGroup);

    const mocRot = getRotationForLatLon(MOC_LAT, MOC_LON);
    earthGroup.rotation.set(mocRot.x + 0.08, mocRot.y - 0.62, isDesktop() ? -0.14 : 0);

    bindGlobeInteractions();

    window.addEventListener('resize', () => {
      const widthChanged = Math.abs(window.innerWidth - lastWindowWidth) >= 2;
      if (!isDesktop() && !widthChanged) return;
      lastWindowWidth = window.innerWidth;

      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
      const nextDpr = Math.min(window.devicePixelRatio || 1, isMobileProfile() ? 1.5 : 2.0);
      renderer.setPixelRatio(nextDpr);
      if (starMat) starMat.uniforms.uPixelRatio.value = nextDpr;

      const m = getLayoutMetrics();
      restY = m.y;
      if (!diving && !switching && !arriving) {
        const destX = mode === 'login' ? m.x : -m.x;
        earthGroup.position.set(destX, m.y, 0);
        camera.position.set(0, 0, m.z);
      }
    });

    const invQuat = new THREE.Quaternion();
    const camDir = new THREE.Vector3();
    const clock = new THREE.Clock();

    function animate() {
      requestAnimationFrame(animate);
      if (document.hidden) return;

      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;

      const smooth3 = 1 - Math.exp(-3.0 * dt);
      const smooth4 = 1 - Math.exp(-4.2 * dt);
      const dragDecay = Math.exp(-3.6 * dt);

      currentSun.lerp(targetSunVec, smooth4).normalize();
      earthMat.uniforms.uSunDir.value.copy(currentSun);
      earthMat.uniforms.uRippleRadius.value = mocRipple.radius;
      earthMat.uniforms.uRippleIntensity.value = mocRipple.intensity;
      atmosMat.uniforms.uSunDir.value.copy(currentSun);
      atmosMat.uniforms.uFeedbackIntensity.value = rimFeedback.intensity;
      if (starMat) starMat.uniforms.uTime.value = t;

      if (!arriving && !switching && !diving) {
        if (isDragging) {
          idleSpin = 0;
        } else {
          idleSpin = Math.min(1, idleSpin + dt * 0.55);
          if (autoRotate) {
            earthGroup.rotation.y += 0.025 * idleSpin * dt;
          }
          earthGroup.rotation.y += angularVel.y * dt;
          earthGroup.rotation.x = Math.max(-0.78, Math.min(0.78, earthGroup.rotation.x + angularVel.x * dt));
          angularVel.x *= dragDecay;
          angularVel.y *= dragDecay;
        }

        // Inclinação axial realista + flutuação orbital sutil
        const targetTilt = isDesktop() ? (mode === 'login' ? -0.14 : 0.14) : 0;
        earthGroup.rotation.z += (targetTilt - earthGroup.rotation.z) * smooth3;
        const floatY = restY + Math.sin(t * 0.62) * 0.03;
        earthGroup.position.y += (floatY - earthGroup.position.y) * smooth3;
      }

      if (mocPinGroup?.userData.pulse) {
        const phase = (t * 0.46) % 1;
        const eased = 1 - Math.pow(1 - phase, 2.4);
        mocPinGroup.userData.pulse.scale.setScalar(1 + eased * 2.4);
        mocPinGroup.userData.pulse.material.opacity = (1 - phase) * 0.65;
      }

      smoothParallax.x += (targetParallax.x - smoothParallax.x) * smooth4;
      smoothParallax.y += (targetParallax.y - smoothParallax.y) * smooth4;

      if (starPoints) {
        starPoints.rotation.y -= 0.0022 * dt;
        if (!diving && isDesktop()) {
          starPoints.position.x = smoothParallax.x * 0.45;
          starPoints.position.y = smoothParallax.y * 0.30;
        }
      }

      if (t - lastHudTick > 0.07) {
        lastHudTick = t;
        if (diving && lockCoordsToMoc) {
          if (diveCoords) diveCoords.textContent = '16°43′ S · 43°51′ W';
        } else {
          camDir.copy(camera.position).sub(earthGroup.position).normalize();
          invQuat.copy(earthGroup.quaternion).invert();
          camDir.applyQuaternion(invQuat);
          const { lat, lon } = vec3ToLatLon(camDir);
          const latStr = formatCoord(lat, 'N', 'S');
          const lonStr = formatCoord(lon, 'E', 'W');
          if (!diving && hudLat && hudLon) {
            hudLat.textContent = latStr;
            hudLon.textContent = lonStr;
          }
          if (diving && diveCoords) diveCoords.textContent = `${latStr} · ${lonStr}`;
        }
      }

      renderer.render(scene, camera);
    }

    return texturesReady.then(() => {
      renderer.compile(scene, camera);
      renderer.render(scene, camera);
      animate();
      return true;
    });
  }

  function hitsEarthSphere(clientX, clientY) {
    if (!webglReady || !raycaster || !camera || !earthGroup) return false;
    mouseNDC.x = (clientX / window.innerWidth) * 2 - 1;
    mouseNDC.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouseNDC, camera);
    earthHitSphere.center.copy(earthGroup.position);
    earthHitSphere.radius = EARTH_R * earthGroup.scale.x;
    return raycaster.ray.intersectsSphere(earthHitSphere);
  }

  function bindGlobeInteractions() {
    window.addEventListener('pointermove', (e) => {
      if (!isDesktop()) return;

      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = -(e.clientY / window.innerHeight) * 2 + 1;
      targetParallax.x = nx;
      targetParallax.y = ny;

      if (!diving && !arriving && !reduced) {
        const rest = getRestSun(mode);
        targetSunVec.set(
          rest.x + nx * 0.34,
          rest.y + ny * 0.28,
          rest.z - Math.abs(nx) * 0.08
        ).normalize();
      }

      if (isDragging && earthGroup && !diving && !arriving) {
        const dx = e.clientX - prevMouse.x;
        const dy = e.clientY - prevMouse.y;
        earthGroup.rotation.y += dx * 0.0044;
        earthGroup.rotation.x = Math.max(-0.78, Math.min(0.78, earthGroup.rotation.x + dy * 0.0030));
        angularVel.y = dx * 0.14;
        angularVel.x = dy * 0.10;
        prevMouse = { x: e.clientX, y: e.clientY };
        return;
      }

      if (!diving && !arriving) {
        const hit = hitsEarthSphere(e.clientX, e.clientY);
        if (hit !== isHoveringEarth) {
          isHoveringEarth = hit;
          canvas.style.cursor = hit ? 'grab' : 'default';
        }
      }
    }, { passive: true });

    canvas.addEventListener('pointerdown', (e) => {
      if (!isDesktop() || diving || switching || arriving || e.button !== 0) return;
      if (hitsEarthSphere(e.clientX, e.clientY)) {
        isDragging = true;
        angularVel = { x: 0, y: 0 };
        canvas.style.cursor = 'grabbing';
        prevMouse = { x: e.clientX, y: e.clientY };
      }
    });

    window.addEventListener('pointerup', () => {
      if (isDragging) {
        isDragging = false;
        canvas.style.cursor = isHoveringEarth ? 'grab' : 'default';
      }
    });

    focusMocBtn?.addEventListener('click', () => {
      if (diving || switching || arriving || !earthGroup) return;
      angularVel = { x: 0, y: 0 };
      const moc = getRotationForLatLon(MOC_LAT, MOC_LON);
      const offsetY = isDesktop() ? (mode === 'login' ? -0.34 : 0.34) : 0;
      const targetY = shortestTargetY(earthGroup.rotation.y, moc.y + offsetY);

      triggerAtmosphereFeedback('focus', 0.45);
      pulsePinHalo(0.95, 1.5);

      if (gsap && !reduced) {
        gsap.to(earthGroup.rotation, { x: moc.x, y: targetY, z: 0, duration: 1.2, ease: 'power3.inOut' });
      } else {
        earthGroup.rotation.set(moc.x, moc.y + offsetY, 0);
      }
    });
  }

  // ================= CHEGADA SUAVE (ZERO FLASH) =================
  function getRevealItems(pane) {
    return pane.querySelectorAll('.mode-bar, .dest-whisper:not([hidden]), .pane-title-wrap h1, .pane-lead, .saved-index:not([hidden]), .h-field, .btn-submit, .pane-foot');
  }

  function playInitialArrival(openRegisterDirectly = false) {
    const m = getLayoutMetrics();
    const targetX = openRegisterDirectly ? -m.x : m.x;

    if (openRegisterDirectly) {
      mode = 'register';
      stage.dataset.mode = 'register';
      targetSunVec.copy(getRestSun('register'));
      loginSide.classList.remove('is-active');
      loginSide.inert = true;
      loginSide.setAttribute('aria-hidden', 'true');
      registerSide.classList.add('is-active');
      registerSide.inert = false;
      registerSide.removeAttribute('aria-hidden');
      if (webglReady && isDesktop()) earthGroup.position.x = -m.x - 1.15;
    }

    const activePane = openRegisterDirectly ? registerSide : loginSide;
    const inactivePane = openRegisterDirectly ? loginSide : registerSide;
    const items = getRevealItems(activePane);
    const chrome = ['.auth-header', '.auth-footer'];

    document.body.classList.remove('is-booting');
    preloadMontesClarosSatellite();

    if (!gsap || reduced) {
      arriving = false;
      if (webglReady) {
        camera.position.set(0, 0, m.z);
        earthGroup.position.set(targetX, m.y, 0);
        currentSun.copy(getRestSun(mode));
      }
      inactivePane.style.visibility = 'hidden';
      inactivePane.style.opacity = '0';
      activePane.style.visibility = 'visible';
      activePane.style.opacity = '1';
      bootCurtain?.classList.add('is-done');
      window.setTimeout(() => bootCurtain?.remove(), 650);
      return;
    }

    if (isDesktop()) {
      gsap.set(inactivePane, { autoAlpha: 0 });
      gsap.set(activePane, { autoAlpha: 1 });
    }
    gsap.set(chrome, { autoAlpha: 0 });
    gsap.set(items, { autoAlpha: 0, y: 18 });

    requestAnimationFrame(() => {
      bootCurtain?.classList.add('is-done');
      window.setTimeout(() => bootCurtain?.remove(), 700);

      const tl = gsap.timeline({
        onComplete: () => { arriving = false; },
      });

      if (webglReady) {
        const moc = getRotationForLatLon(MOC_LAT, MOC_LON);
        const sideOffset = isDesktop() ? (openRegisterDirectly ? 0.34 : -0.34) : 0;
        const endY = shortestTargetY(earthGroup.rotation.y, moc.y + sideOffset);

        tl.to(camera.position, { z: m.z, duration: 1.7, ease: 'power3.out' }, 0)
          .to(earthGroup.position, { x: targetX, y: m.y, duration: 1.65, ease: 'power3.out' }, 0)
          .to(earthGroup.rotation, { x: moc.x + 0.03, y: endY, duration: 1.8, ease: 'power3.out' }, 0)
          .add(() => pulsePinHalo(0.75, 1.4), 0.95);
      }

      tl.to(chrome, { autoAlpha: 1, duration: 0.72, ease: 'power2.out' }, 0.18)
        .to(items, { autoAlpha: 1, y: 0, duration: 0.65, stagger: 0.04, ease: 'power3.out' }, 0.34);
    });
  }

  // ================= TROCA FLUIDA (ENTRAR <-> CADASTRAR) =================
  function switchMode(next) {
    if (diving || switching || next === mode) return;
    arriving = false;
    const toRegister = next === 'register';
    const outgoing = toRegister ? loginSide : registerSide;
    const incoming = toRegister ? registerSide : loginSide;

    mode = next;
    stage.dataset.mode = next;
    targetSunVec.copy(getRestSun(next));

    const m = getLayoutMetrics();
    const destX = toRegister ? -m.x : m.x;
    const spinDelta = toRegister ? Math.PI * 0.68 : -Math.PI * 0.68;

    if (!isDesktop() || !gsap || reduced) {
      outgoing.classList.remove('is-active');
      outgoing.inert = true;
      outgoing.setAttribute('aria-hidden', 'true');
      incoming.classList.add('is-active');
      incoming.inert = false;
      incoming.removeAttribute('aria-hidden');

      if (webglReady && gsap && !reduced) {
        gsap.to(earthGroup.rotation, { y: earthGroup.rotation.y + spinDelta * 0.55, duration: 0.85, ease: 'power2.inOut' });
      }
      if (gsap && !reduced) {
        gsap.fromTo(getRevealItems(incoming), { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.38, stagger: 0.025, ease: 'power2.out' });
      } else {
        outgoing.style.visibility = 'hidden';
        outgoing.style.opacity = '0';
        incoming.style.visibility = 'visible';
        incoming.style.opacity = '1';
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    switching = true;
    angularVel = { x: 0, y: 0 };
    outgoing.classList.remove('is-active');
    outgoing.inert = true;
    outgoing.setAttribute('aria-hidden', 'true');
    incoming.classList.add('is-active');
    incoming.inert = false;
    incoming.removeAttribute('aria-hidden');

    const outItems = getRevealItems(outgoing);
    const inItems = getRevealItems(incoming);

    gsap.killTweensOf([outgoing, incoming, outItems, inItems]);
    if (webglReady) gsap.killTweensOf([earthGroup.position, earthGroup.rotation, earthGroup.scale]);

    gsap.set(incoming, { autoAlpha: 1 });
    gsap.set(inItems, { autoAlpha: 0, y: 16 });

    const tl = gsap.timeline({
      onComplete: () => {
        gsap.set(outgoing, { autoAlpha: 0 });
        switching = false;
      },
    });

    tl.to(outItems, { autoAlpha: 0, y: -10, duration: 0.24, stagger: 0.015, ease: 'power2.in' }, 0);

    if (webglReady) {
      tl.to(earthGroup.position, { x: destX, y: m.y, z: 0, duration: 0.96, ease: 'power3.inOut' }, 0.04)
        .to(earthGroup.rotation, { y: earthGroup.rotation.y + spinDelta, duration: 1.0, ease: 'power3.inOut' }, 0.04);
    }

    tl.to(inItems, { autoAlpha: 1, y: 0, duration: 0.52, stagger: 0.028, ease: 'power3.out' }, 0.38);
  }

  // ================= MERGULHO ORBITAL -> HANDOFF SATÉLITE 1:1 =================
  function sweepLaser() {
    if (!diveScanline || !gsap) return;
    gsap.killTweensOf(diveScanline);
    gsap.fromTo(
      diveScanline,
      { y: '8vh', opacity: 0 },
      { y: '92vh', opacity: 0.78, duration: 0.7, ease: 'power1.inOut', onComplete: () => gsap.to(diveScanline, { opacity: 0, duration: 0.18 }) }
    );
  }

  function skipAcquisitionImmediately() {
    if (!diving || diveSkipped) return;
    diveSkipped = true;
    activeDiveTimeline?.kill();
    activeDiveTimeline = null;

    if (diveSkipBtn) {
      diveSkipBtn.classList.remove('is-visible');
      diveSkipBtn.hidden = true;
    }

    try {
      sessionStorage.removeItem('urbs-arrival-v8');
      sessionStorage.removeItem('urbs:sat_handoff');
      sessionStorage.setItem('urbs:page_transition', String(Date.now()));
    } catch (_) { }

    if (gsap && !reduced) gsap.to(diveHud, { autoAlpha: 0, duration: 0.18, ease: 'power2.in' });
    diveVeil.style.opacity = '1';
    window.setTimeout(() => window.location.assign(nextDestination.url), reduced ? 0 : 240);
  }

  diveSkipBtn?.addEventListener('click', skipAcquisitionImmediately);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && diving && !diveSkipped) {
      event.preventDefault();
      skipAcquisitionImmediately();
    }
  });

  function startSatelliteAcquisition() {
    diving = true;
    arriving = false;
    diveSkipped = false;
    autoRotate = false;
    lockCoordsToMoc = false;
    angularVel = { x: 0, y: 0 };

    const goingToPanel = nextDestination.page === 'painel.html';
    if (!goingToPanel) preloadMontesClarosSatellite();

    try {
      const prefetch = document.createElement('link');
      prefetch.rel = 'prefetch';
      prefetch.href = nextDestination.url;
      document.head.appendChild(prefetch);
    } catch (_) { }

    const baseSatScale = Math.max(window.innerWidth / 860, window.innerHeight / 860, 1.05);
    const finalSatScale = Number((baseSatScale * 1.92).toFixed(4));

    const finishNavigation = () => {
      if (diveSkipped) return;
      if (diveSkipBtn) {
        diveSkipBtn.classList.remove('is-visible');
        diveSkipBtn.hidden = true;
      }

      try {
        sessionStorage.removeItem('urbs-arrival-v8');
        sessionStorage.removeItem('urbs:page_transition');

        if (!reduced && !goingToPanel && (satReady[16] || satReady[14])) {
          const useZ = satReady[16] ? 16 : 14;
          const useScale = satReady[16] ? finalSatScale : Number((baseSatScale * 3.84).toFixed(4));
          sessionStorage.setItem(
            'urbs:sat_handoff',
            JSON.stringify({
              ts: Date.now(),
              lat: MOC_LAT,
              lon: MOC_LON,
              z: useZ,
              scale: useScale,
              page: nextDestination.page,
              category: nextDestination.category || '',
            })
          );
        } else if (!reduced) {
          sessionStorage.setItem('urbs:page_transition', String(Date.now()));
        }
      } catch (_) { }

      window.location.assign(nextDestination.url);
    };

    if (!gsap || reduced || !webglReady) {
      diveVeil.style.opacity = '1';
      window.setTimeout(finishNavigation, reduced ? 0 : 260);
      return;
    }

    const uiChrome = ['.auth-header', '.auth-footer', '#login-side', '#register-side'];
    const step1 = { lat: -21.5, lon: -47.6 };
    const step2 = { lat: MOC_LAT, lon: MOC_LON };
    const rot1 = getRotationForLatLon(step1.lat, step1.lon);
    const rot2 = getRotationForLatLon(step2.lat, step2.lon);
    const y1 = shortestTargetY(earthGroup.rotation.y, rot1.y);
    const y2 = shortestTargetY(y1, rot2.y);

    targetSunVec.set(0.28, 0.24, 0.93).normalize();

    const optics = { zoom: 1.0, km: 12400, progress: 0 };
    diveHud.hidden = false;
    if (diveSkipBtn) {
      diveSkipBtn.hidden = false;
      requestAnimationFrame(() => diveSkipBtn.classList.add('is-visible'));
    }

    const formatAlt = (km) => {
      if (km >= 10) return `ALT · ${Math.round(km).toLocaleString('pt-BR')} KM`;
      if (km >= 1) return `ALT · ${km.toFixed(1).replace('.', ',')} KM`;
      return `ALT · ${Math.max(220, Math.round(km * 1000))} M`;
    };

    const syncOptics = () => {
      const zText = optics.zoom >= 100 ? Math.round(optics.zoom).toLocaleString('pt-BR') : optics.zoom.toFixed(1);
      if (diveZoom) diveZoom.textContent = `ÓPTICA · ${zText}×`;
      if (diveAlt) diveAlt.textContent = formatAlt(optics.km);
      if (diveProgressFill) diveProgressFill.style.transform = `scaleX(${optics.progress.toFixed(3)})`;
    };

    const setLockState = (locked, tagText) => {
      diveReticle?.classList.toggle('is-locked', locked);
      if (reticleLockTag && tagText) reticleLockTag.textContent = tagText;
    };

    const tl = gsap.timeline();
    activeDiveTimeline = tl;

    if (goingToPanel) {
      if (divePhase) divePhase.textContent = 'ACESSO CONFIRMADO';
      if (diveTargetTitle) diveTargetTitle.textContent = 'CENTRAL OPERACIONAL · URBS';
      setLockState(true, 'CONECTADO');

      tl.to(uiChrome, { autoAlpha: 0, y: -10, duration: 0.32, ease: 'power2.inOut' }, 0)
        .fromTo(diveHud, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.28 }, 0.08)
        .fromTo(diveReticle, { opacity: 0, scale: 1.2 }, { opacity: 1, scale: 0.85, duration: 0.6, ease: 'power3.out' }, 0.08)
        .to(earthGroup.position, { x: 0, y: 0, z: 0, duration: 0.72, ease: 'power3.inOut' }, 0)
        .to(earthGroup.rotation, { x: rot2.x, y: y2, z: 0, duration: 0.76, ease: 'power3.inOut' }, 0)
        .to(camera.position, { z: 4.5, duration: 0.8, ease: 'power2.inOut' }, 0.05)
        .to(optics, { zoom: 42, km: 280, progress: 1, duration: 0.78, ease: 'power2.inOut', onUpdate: syncOptics }, 0.05)
        .add(() => { diveVeil.style.opacity = '1'; }, 0.82)
        .add(finishNavigation, 1.18);
      return;
    }

    const finalLabel =
      nextDestination.page === 'registro.html' && nextDestination.category
        ? `REGISTRO · ${nextDestination.category.toUpperCase()}`
        : nextDestination.page === 'mapa.html' && nextDestination.category
          ? `CENTRO MOC · ${nextDestination.category.toUpperCase()}`
          : 'CENTRO · AV. DEP. ESTEVES RODRIGUES';

    if (satStage) {
      satStage.hidden = false;
      gsap.set(satStage, { opacity: 0 });
      gsap.set(satLayer12, { opacity: 1, scale: baseSatScale * 0.94, x: -32, y: 26 });
      gsap.set(satLayer14, { opacity: 0, scale: baseSatScale * 0.96, x: 0, y: 0 });
      gsap.set(satLayer16, { opacity: 0, scale: baseSatScale * 0.94, x: 0, y: 0 });
    }

    const revealSat = (layerEl, zLevel, duration) => {
      const show = () => {
        if (diveSkipped || !layerEl) return;
        if (satStage && layerEl !== satStage) gsap.to(satStage, { opacity: 1, duration: 0.3, overwrite: 'auto' });
        gsap.to(layerEl, { opacity: 1, duration, ease: layerEl === satStage ? 'power2.inOut' : 'none' });
      };
      if (satReady[zLevel]) show();
      else satPromises[zLevel]?.then((ok) => { if (ok) show(); });
    };

    tl.add(() => {
      if (divePhase) divePhase.textContent = '01 / VARREDURA CONTINENTAL';
      if (diveTargetTitle) diveTargetTitle.textContent = 'BRASIL · REGIÃO SUDESTE';
      setLockState(false, 'SCAN 01');
      sweepLaser();
    }, 0.04)
      .to(uiChrome, { autoAlpha: 0, y: -10, duration: 0.36, ease: 'power2.inOut' }, 0)
      .fromTo(diveHud, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.32 }, 0.1)
      .fromTo(diveBrackets, { opacity: 0, scale: 1.16 }, { opacity: 1, scale: 0.96, duration: 0.58, ease: 'power3.out' }, 0.12)
      .fromTo(diveReticle, { opacity: 0, scale: 1.38, x: -20, y: 14 }, { opacity: 1, scale: 0.98, x: 0, y: 0, duration: 0.64, ease: 'power3.out' }, 0.12)
      .to(earthGroup.position, { x: 0, y: 0, z: 0, duration: 0.85, ease: 'power3.inOut' }, 0.02)
      .to(earthGroup.rotation, { x: rot1.x, y: y1, z: 0, duration: 0.85, ease: 'power3.inOut' }, 0.02)
      .to(camera.position, { z: 4.9, duration: 0.85, ease: 'power2.inOut' }, 0.06)
      .to(camera, { fov: 28, duration: 0.85, ease: 'power2.inOut', onUpdate: () => camera.updateProjectionMatrix() }, 0.06)
      .to(optics, { zoom: 14.0, km: 2800, progress: 0.25, duration: 0.85, ease: 'power2.inOut', onUpdate: syncOptics }, 0.06)

      .add(() => {
        if (divePhase) divePhase.textContent = '02 / LOCALIZANDO NORTE DE MINAS';
        if (diveTargetTitle) diveTargetTitle.textContent = 'MINAS GERAIS · MONTES CLAROS';
        setLockState(true, 'ALVO · MG');
        pulsePinHalo(1.0, 0.85);
        sweepLaser();
      }, 0.92)
      .to(earthGroup.rotation, { x: rot2.x, y: y2, duration: 0.92, ease: 'power3.inOut' }, 0.94)
      .to(camera.position, { z: 3.25, duration: 0.92, ease: 'power3.inOut' }, 0.94)
      .to(camera, { fov: 13.5, duration: 0.92, ease: 'power3.inOut', onUpdate: () => camera.updateProjectionMatrix() }, 0.94)
      .to(diveReticle, { scale: 0.78, duration: 0.92, ease: 'power3.inOut' }, 0.94)
      .to(diveBrackets, { scale: 0.82, duration: 0.92, ease: 'power3.inOut' }, 0.94)
      .to(optics, { zoom: 110.0, km: 68, progress: 0.54, duration: 0.92, ease: 'power3.inOut', onUpdate: syncOptics }, 0.94)

      .add(() => {
        lockCoordsToMoc = true;
        if (divePhase) divePhase.textContent = '03 / SATÉLITE DE ALTA RESOLUÇÃO';
        if (diveTargetTitle) diveTargetTitle.textContent = 'MONTES CLAROS · PERÍMETRO URBANO';
        setLockState(true, 'LOCK · MOC');
        revealSat(satStage, 12, 0.36);
      }, 1.80)
      .to(satLayer12, { x: 0, y: 0, scale: baseSatScale * 3.85, duration: 1.05, ease: 'power3.inOut' }, 1.88)
      .to(diveReticle, { scale: 0.62, duration: 0.95, ease: 'power3.inOut' }, 1.88)
      .to(diveBrackets, { scale: 0.68, duration: 0.95, ease: 'power3.inOut' }, 1.88)
      .to(optics, { zoom: 420.0, km: 2.8, progress: 0.78, duration: 0.98, ease: 'power3.inOut', onUpdate: syncOptics }, 1.88)
      .add(() => { revealSat(satLayer14, 14, 0.28); }, 2.48)

      .add(() => {
        if (divePhase) divePhase.textContent = '04 / FOCO EM MALHA VIÁRIA';
        if (diveTargetTitle) diveTargetTitle.textContent = finalLabel;
        setLockState(true, 'LOCK · SOLO');
        sweepLaser();
      }, 2.84)
      .to(satLayer14, { scale: baseSatScale * 3.84, duration: 0.72, ease: 'power2.inOut' }, 2.82)
      .to(diveReticle, { scale: 0.48, duration: 0.85, ease: 'power3.inOut' }, 2.84)
      .to(diveBrackets, { scale: 0.56, duration: 0.85, ease: 'power3.inOut' }, 2.84)
      .to(optics, { zoom: 1240.0, km: 0.26, progress: 1, duration: 0.9, ease: 'power3.out', onUpdate: syncOptics }, 2.84)
      .add(() => { revealSat(satLayer16, 16, 0.24); }, 3.24)
      .to(satLayer16, { scale: finalSatScale, duration: 0.74, ease: 'power2.out' }, 3.30)
      .to(diveTopo, { opacity: 0.44, scale: 0.98, duration: 0.34, ease: 'power2.out' }, 3.38)
      .add(() => { diveSkipBtn?.classList.remove('is-visible'); }, 3.72)
      .to(diveHud, { autoAlpha: 0, duration: 0.30, ease: 'power2.inOut' }, 3.74)
      .add(finishNavigation, 4.06);
  }

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      diving = false;
      diveSkipped = false;
      lockCoordsToMoc = false;
      activeDiveTimeline?.kill();
      activeDiveTimeline = null;
      diveVeil.style.opacity = '0';
      if (diveHud) diveHud.hidden = true;
      if (satStage) satStage.hidden = true;
      if (diveSkipBtn) {
        diveSkipBtn.classList.remove('is-visible');
        diveSkipBtn.hidden = true;
      }
    }
  });

  // ================= EVENTOS DE FORMULÁRIO & API =================
  document.querySelectorAll('[data-switch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.switch;
      switchMode(next);
      window.setTimeout(() => {
        if (isDesktop()) {
          document.getElementById(next === 'login' ? 'login-email' : 'register-name')?.focus({ preventScroll: true });
        }
      }, reduced ? 0 : 920);
    });
  });

  document.querySelectorAll('[data-field] input').forEach((input) => {
    const field = input.closest('[data-field]');
    const syncFilled = () => {
      field?.classList.toggle('is-filled', Boolean(input.value.trim()));
      field?.classList.remove('is-error');
    };
    input.addEventListener('input', syncFilled);
    input.addEventListener('focus', () => preloadMontesClarosSatellite());
    syncFilled();
  });

  const leaveToHome = (event, href) => {
    if (reduced) return;
    event.preventDefault();
    try { sessionStorage.setItem('urbs:page_transition', String(Date.now())); } catch (_) { }
    diveVeil.style.opacity = '1';
    window.setTimeout(() => window.location.assign(href), 320);
  };

  document.getElementById('urbs-brand-link')?.addEventListener('click', (event) => {
    if (mode === 'register') {
      event.preventDefault();
      switchMode('login');
      return;
    }
    leaveToHome(event, 'index.html');
  });

  document.querySelector('.header-back')?.addEventListener('click', (event) => leaveToHome(event, 'index.html'));

  document.querySelectorAll('.toggle-pass').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'OCULTAR' : (btn.dataset.target === 'login-password' ? 'MOSTRAR' : 'VER');
    });
  });

  async function handleSubmit(event) {
    event.preventDefault();
    if (diving) return;

    const form = event.currentTarget;
    const isRegister = form.id === 'register-form';
    const errorEl = form.querySelector('.field-error');
    errorEl.textContent = '';
    form.querySelectorAll('[data-field]').forEach((f) => f.classList.remove('is-error'));

    if (!form.checkValidity()) {
      const invalid = form.querySelector(':invalid');
      invalid?.closest('[data-field]')?.classList.add('is-error');
      errorEl.textContent = invalid?.validity.typeMismatch
        ? 'Informe um endereço de e-mail válido.'
        : invalid?.validity.tooShort
          ? 'A senha precisa ter pelo menos 8 caracteres.'
          : 'Preencha todos os campos obrigatórios.';
      triggerAtmosphereFeedback('error', 0.72);
      invalid?.focus();
      return;
    }

    if (isRegister) {
      const pass = document.getElementById('register-password');
      const confirm = document.getElementById('register-confirm');
      if (pass.value !== confirm.value) {
        confirm.closest('[data-field]')?.classList.add('is-error');
        errorEl.textContent = 'As senhas digitadas não coincidem.';
        triggerAtmosphereFeedback('error', 0.72);
        confirm.focus();
        return;
      }
    }

    const submitBtn = form.querySelector('.btn-submit');
    const labelSpan = submitBtn.querySelector('.btn-submit__label');
    const originalText = labelSpan ? labelSpan.textContent : submitBtn.textContent;
    submitBtn.disabled = true;
    if (labelSpan) labelSpan.textContent = isRegister ? 'CRIANDO CADASTRO…' : 'AUTENTICANDO…';

    try {
      if (!window.UrbsAPI) throw new Error('Conexão com o servidor indisponível.');

      const emailVal = document.getElementById(isRegister ? 'register-email' : 'login-email').value.trim();
      const payload = isRegister
        ? {
          name: document.getElementById('register-name').value.trim(),
          email: emailVal,
          password: document.getElementById('register-password').value,
        }
        : {
          email: emailVal,
          password: document.getElementById('login-password').value,
        };

      const result = await window.UrbsAPI.request(
        isRegister ? 'auth/register.php' : 'auth/login.php',
        { method: 'POST', body: payload }
      );

      if (isRegister) {
        form.reset();
        form.querySelectorAll('[data-field]').forEach((f) => f.classList.remove('is-filled'));
        submitBtn.disabled = false;
        if (labelSpan) labelSpan.textContent = originalText;

        if (result.user) saveAccount(result.user, emailVal);
        renderSavedAccounts();

        const loginEmail = document.getElementById('login-email');
        if (loginEmail) {
          loginEmail.value = emailVal;
          loginEmail.closest('[data-field]')?.classList.add('is-filled');
        }

        showToast('Cadastro criado com sucesso! Digite sua senha para entrar.');
        switchMode('login');
        window.setTimeout(() => {
          if (isDesktop()) document.getElementById('login-password')?.focus({ preventScroll: true });
        }, reduced ? 0 : 940);
        return;
      }

      if (result.user) saveAccount(result.user, emailVal);
      if (srStatus) srStatus.textContent = 'Acesso confirmado. Iniciando aproximação orbital para Montes Claros.';
      form.reset();
      startSatelliteAcquisition();
    } catch (apiErr) {
      errorEl.textContent = apiErr.message || 'Não foi possível concluir a operação.';
      triggerAtmosphereFeedback('error', 0.78);
      submitBtn.disabled = false;
      if (labelSpan) labelSpan.textContent = originalText;
    }
  }

  document.getElementById('login-form')?.addEventListener('submit', handleSubmit);
  document.getElementById('register-form')?.addEventListener('submit', handleSubmit);

  // ================= INICIALIZAÇÃO SINCRONIZADA =================
  renderDestinationWhisper();
  initPasswordMeter();
  renderSavedAccounts();

  initEarth3D().then(() => {
    playInitialArrival(params.get('modo') === 'cadastro');

    if (params.get('acesso') === 'restrito') {
      showToast(buildRestrictedMessage(nextDestination));
    } else if (params.get('trocar') === '1') {
      showToast('Selecione uma conta recente ou informe outro e-mail para alternar.');
    }
  });
})();
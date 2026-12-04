/* URBS — Estúdio de Registro v2: Upload + Compressão, Alerta de Duplicidade (60m), Placeholders Inteligentes, Satélite e Ticket */
(() => {
  'use strict';

  const MOC_CENTER = [-16.7248, -43.8631];
  const MOC_BOUNDS = {
    minLat: -17.25,
    maxLat: -16.15,
    minLng: -44.45,
    maxLng: -43.25,
  };
  const DUPLICATE_RADIUS_M = 60;
  const MAX_FILE_BYTES = 5 * 1024 * 1024;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const CATEGORY_EXAMPLES = [
    {
      match: /paviment|asfalto|buraco|via/i,
      title: 'Ex.: Buraco profundo na faixa da direita próximo ao semáforo',
      desc: 'Informe o tamanho aproximado, se há risco de acidentes para motos/carros e em qual sentido da via está.',
    },
    {
      match: /ilumina|poste|luz|lampada/i,
      title: 'Ex.: Dois postes apagados em frente à praça',
      desc: 'Informe se a luminária está totalmente apagada ou piscando e se o trecho tem grande fluxo noturno.',
    },
    {
      match: /drenag|bueiro|alag|agua|esgoto/i,
      title: 'Ex.: Bueiro entupido acumulando água na esquina',
      desc: 'Descreva se há obstrução por lixo/areia, grade quebrada ou alagamento recorrente em dias de chuva.',
    },
    {
      match: /acessibil|calcad|rampa|pedestre/i,
      title: 'Ex.: Rampa de acessibilidade danificada na travessia',
      desc: 'Detalhe se o piso tátil está solto, há degrau acentuado ou obstáculo bloqueando cadeirantes.',
    },
    {
      match: /residu|lixo|descarte|entulho/i,
      title: 'Ex.: Descarte irregular de entulho bloqueando o passeio',
      desc: 'Informe o tipo de material acumulado (entulho, galhos, lixo doméstico) e se há risco sanitário.',
    },
    {
      match: /sinaliz|placa|semaforo|faixa/i,
      title: 'Ex.: Faixa de pedestres apagada em frente à escola',
      desc: 'Informe se a placa está derrubada, encoberta por árvore ou se o semáforo apresenta falha.',
    },
  ];

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
  }

  function isInsideMontesClaros(lat, lng) {
    return (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= MOC_BOUNDS.minLat &&
      lat <= MOC_BOUNDS.maxLat &&
      lng >= MOC_BOUNDS.minLng &&
      lng <= MOC_BOUNDS.maxLng
    );
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
  }

  // Otimiza e redimensiona a foto no navegador (máx. 1600px) para envio ágil no 4G
  // Otimiza, redimensiona (máx. 1600px) e normaliza o formato para JPG/WebP
  function compressImageFile(file) {
    return new Promise((resolve) => {
      if (!file) {
        resolve(file);
        return;
      }

      const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
      const looksLikeImage =
        (file.type && file.type.startsWith('image/')) ||
        !file.type ||
        /\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(file.name || '');

      if (!looksLikeImage) {
        resolve(file);
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const maxSide = 1600;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        const targetMime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
        const ext = targetMime === 'image/webp' ? 'webp' : 'jpg';
        const alreadyValid = allowedMimes.includes(file.type);

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            if (alreadyValid && blob.size >= file.size) {
              resolve(file);
              return;
            }
            const cleanBase = (file.name || 'ocorrencia').replace(/\.[^.]+$/, '');
            resolve(new File([blob], `${cleanBase}.${ext}`, { type: blob.type || targetMime }));
          },
          targetMime,
          0.82
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      };
      img.src = objectUrl;
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const mapEl = document.getElementById('picker-map');
    if (!mapEl || !window.L) return;

    const arrivedFromSatellite = Boolean(document.getElementById('urbs-sat-handoff'));
    const urlParams = new URLSearchParams(window.location.search);

    // Elementos do Visor
    const rulerTop = document.getElementById('ruler-top');
    const rulerLeft = document.getElementById('ruler-left');
    const layerDarkBtn = document.getElementById('reg-layer-dark');
    const layerSatBtn = document.getElementById('reg-layer-sat');
    const zoomValEl = document.getElementById('reg-zoom-val');
    const useLocationBtn = document.getElementById('use-location');
    const useLocationInlineBtn = document.getElementById('use-location-inline');
    const gpsInlineLabel = document.getElementById('gps-inline-label');
    const centerMocBtn = document.getElementById('btn-center-moc');
    const expandBtn = document.getElementById('studio-expand');
    const expandLabel = document.getElementById('expand-label');
    const returnBtn = document.getElementById('visor-return-btn');
    const promptPill = document.getElementById('visor-prompt-pill');
    const promptText = document.getElementById('visor-prompt-text');

    const geoSearchForm = document.getElementById('geo-search-form');
    const geoSearchInput = document.getElementById('geo-search-input');
    const geoSearchBtn = document.getElementById('geo-search-btn');
    const geoSearchResults = document.getElementById('geo-search-results');

    // Elementos do Formulário & Duplicidade
    const sheetIntro = document.getElementById('sheet-intro');
    const sheetTopTag = document.getElementById('sheet-top-tag');
    const form = document.getElementById('report-form');
    const latInput = document.getElementById('latitude');
    const lngInput = document.getElementById('longitude');
    const addressInput = document.getElementById('address');
    const addressBadge = document.getElementById('address-badge');
    const categorySelect = document.getElementById('category');
    const categoryGrid = document.getElementById('category-grid');
    const titleInput = document.getElementById('title');
    const descInput = document.getElementById('description');
    const titleCountEl = document.getElementById('title-count');
    const descCountEl = document.getElementById('description-count');
    const feedbackEl = document.getElementById('form-feedback');
    const submitBtn = document.getElementById('submit-btn');
    const submitLabel = document.getElementById('report-submit-label');

    const coordBox = document.getElementById('coord-readout-box');
    const coordLatDisplay = document.getElementById('coord-lat-display');
    const coordLngDisplay = document.getElementById('coord-lng-display');
    const coordHelper = document.getElementById('coordinates');
    const locStatusPill = document.getElementById('loc-status-pill');
    const catStatusPill = document.getElementById('cat-status-pill');
    const storyStatusPill = document.getElementById('story-status-pill');
    const photoStatusPill = document.getElementById('photo-status-pill');
    const progressLabel = document.getElementById('progress-label');
    const progressFill = document.getElementById('progress-fill');

    const proxAlert = document.getElementById('proximity-alert');
    const proxDist = document.getElementById('prox-dist');
    const proxText = document.getElementById('prox-text');
    const proxMapLink = document.getElementById('prox-map-link');
    const proxDismissBtn = document.getElementById('prox-dismiss');

    // Elementos de Foto
    const photoInput = document.getElementById('photo-input');
    const cameraInput = document.getElementById('camera-input');
    const photoDropzone = document.getElementById('photo-dropzone');
    const pickFileBtn = document.getElementById('btn-pick-file');
    const openCameraBtn = document.getElementById('btn-open-camera');
    const previewCard = document.getElementById('photo-preview-card');
    const previewImg = document.getElementById('photo-preview-img');
    const photoMetaTag = document.getElementById('photo-meta-tag');
    const photoFilename = document.getElementById('photo-filename');
    const replacePhotoBtn = document.getElementById('btn-replace-photo');
    const removePhotoBtn = document.getElementById('btn-remove-photo');

    // Elementos do Ticket de Protocolo
    const receiptEl = document.getElementById('success-receipt');
    const copyProtocolBtn = document.getElementById('btn-copy-protocol');
    const copyProtocolLabel = document.getElementById('copy-protocol-label');
    const sheetScroll = document.getElementById('sheet-scroll');
    const toastEl = document.getElementById('reg-toast');

    let marker = null;
    let accuracyCircle = null;
    let categories = [];
    let activeOccurrences = [];
    let selectedLat = null;
    let selectedLng = null;
    let selectedPhotoFile = null;
    let selectedPhotoPreviewUrl = null;
    let lastCreatedProtocol = '';
    let addressWasAutoFilled = true;
    let reverseGeoController = null;
    let currentLayerName = arrivedFromSatellite ? 'satellite' : 'dark';

    const showToast = (msg) => {
      if (!toastEl) return;
      toastEl.textContent = msg;
      toastEl.hidden = false;
      window.clearTimeout(toastEl._timer);
      toastEl._timer = window.setTimeout(() => { toastEl.hidden = true; }, 3500);
    };

    // ================= LEAFLET VISOR =================
    const map = L.map('picker-map', {
      center: MOC_CENTER,
      zoom: arrivedFromSatellite ? 15 : 14,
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

    // Sincronização do Rack-Focus com session-ui.js
    let bootReady = false;
    const finishBoot = () => {
      if (bootReady) return;
      bootReady = true;
      window.UrbsTransition?.ready();
      document.documentElement.classList.remove('urbs-sat-incoming');
      window.setTimeout(() => {
        document.body.classList.remove('urbs-reg-booting');
      }, arrivedFromSatellite && !reduced ? 220 : 40);
    };
    layers[currentLayerName].once('load', finishBoot);
    window.setTimeout(finishBoot, 480);

    function syncRulers() {
      const origin = map.getPixelOrigin();
      const panePos = map._getMapPanePos ? map._getMapPanePos() : { x: 0, y: 0 };
      const ox = Math.round(panePos.x - origin.x);
      const oy = Math.round(panePos.y - origin.y);
      if (rulerTop) rulerTop.style.backgroundPosition = `${ox}px bottom, ${ox}px bottom`;
      if (rulerLeft) rulerLeft.style.backgroundPosition = `left ${oy}px, left ${oy}px`;
      if (zoomValEl) zoomValEl.textContent = `Z${map.getZoom()}`;
    }

    map.on('move zoom moveend zoomend', syncRulers);
    window.addEventListener('resize', () => {
      map.invalidateSize();
      syncRulers();
    });
    syncRulers();

    // ================= MARCADOR & VERIFICAÇÃO DE PROXIMIDADE (60M) =================
    function buildPinIcon(valid, stampText = '') {
      return L.divIcon({
        className: 'reg-pin-icon',
        iconSize: [44, 44],
        iconAnchor: [22, 22],
        html: `
          <div class="reg-pin${valid ? '' : ' is-out'}">
            <span class="reg-pin__pulse"></span>
            <span class="reg-pin__diamond"></span>
            <span class="reg-pin__core"></span>
            ${stampText ? `<span class="reg-pin__stamp">${stampText}</span>` : ''}
          </div>
        `,
      });
    }

    function checkNearbyDuplicates(lat, lng) {
      if (!proxAlert || !activeOccurrences.length || !isInsideMontesClaros(lat, lng)) {
        if (proxAlert) proxAlert.hidden = true;
        return;
      }

      let nearest = null;
      let nearestDist = Infinity;

      for (const occ of activeOccurrences) {
        if (occ.status === 'resolved' || occ.status === 'rejected') continue;
        const dist = haversineMeters(lat, lng, occ.lat, occ.lng);
        if (dist <= DUPLICATE_RADIUS_M && dist < nearestDist) {
          nearestDist = dist;
          nearest = occ;
        }
      }

      if (!nearest) {
        proxAlert.hidden = true;
        return;
      }

      const meters = Math.max(1, Math.round(nearestDist));
      const proto = `#URB-${String(nearest.id).padStart(4, '0')}`;
      if (proxDist) proxDist.textContent = `A ${meters} M`;
      if (proxText) {
        proxText.textContent = `Já existe um chamado aberto bem próximo daqui: "${nearest.title}" (${proto} · ${nearest.category}).`;
      }
      if (proxMapLink) {
        proxMapLink.href = `mapa.html?ocorrencia=${encodeURIComponent(nearest.id)}`;
      }
      proxAlert.hidden = false;
    }

    proxDismissBtn?.addEventListener('click', () => {
      if (proxAlert) proxAlert.hidden = true;
    });

    async function reverseGeocodeAddress(lat, lng) {
      if (!addressInput || (!addressWasAutoFilled && addressInput.value.trim() !== '')) return;

      if (reverseGeoController) reverseGeoController.abort();
      reverseGeoController = new AbortController();
      if (addressBadge) addressBadge.textContent = 'BUSCANDO RUA…';

      try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
        const res = await fetch(url, {
          signal: reverseGeoController.signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error('reverse_failed');
        const data = await res.json();
        const a = data.address || {};
        const road = a.road || a.pedestrian || a.footway || a.square || a.park || '';
        const number = a.house_number ? `, ${a.house_number}` : '';
        const suburb = a.suburb || a.neighbourhood || a.quarter || '';

        const composed = [road ? `${road}${number}` : '', suburb].filter(Boolean).join(' · ');
        if (composed && (addressWasAutoFilled || addressInput.value.trim() === '')) {
          addressInput.value = composed.slice(0, 180);
          addressWasAutoFilled = true;
          if (addressBadge) addressBadge.textContent = 'SUGERIDO PELO MAPA';
        } else if (addressBadge) {
          addressBadge.textContent = 'OPCIONAL';
        }
      } catch (err) {
        if (err.name !== 'AbortError' && addressBadge) addressBadge.textContent = 'OPCIONAL';
      }
    }

    function setCoordinates(lat, lng, { fly = false, zoom = 17, lookupAddress = true } = {}) {
      const valid = isInsideMontesClaros(lat, lng);
      selectedLat = Number(lat.toFixed(6));
      selectedLng = Number(lng.toFixed(6));

      latInput.value = valid ? String(selectedLat) : '';
      lngInput.value = valid ? String(selectedLng) : '';

      if (!marker) {
        marker = L.marker([selectedLat, selectedLng], {
          draggable: true,
          icon: buildPinIcon(valid),
        }).addTo(map);

        marker.on('dragend', () => {
          const pos = marker.getLatLng();
          setCoordinates(pos.lat, pos.lng, { fly: false, lookupAddress: true });
        });
      } else {
        marker.setLatLng([selectedLat, selectedLng]);
        marker.setIcon(buildPinIcon(valid));
      }

      if (fly) {
        map.flyTo([selectedLat, selectedLng], Math.max(map.getZoom(), zoom), {
          duration: reduced ? 0.1 : 0.85,
        });
      }

      if (coordLatDisplay) coordLatDisplay.textContent = `${selectedLat.toFixed(5)}`;
      if (coordLngDisplay) coordLngDisplay.textContent = `${selectedLng.toFixed(5)}`;

      coordBox?.classList.toggle('is-set', valid);
      coordBox?.classList.toggle('is-out', !valid);

      if (promptPill && promptText) {
        promptPill.classList.toggle('is-locked', valid);
        promptPill.classList.toggle('is-error', !valid);
        promptText.textContent = valid
          ? 'PONTO CRAVADO · ARRASTE O MARCADOR PARA AJUSTE FINO'
          : 'PONTO FORA DE MONTES CLAROS · ARRASTE PARA DENTRO DA CIDADE';
      }

      if (coordHelper) {
        coordHelper.textContent = valid
          ? 'Coordenada validada no perímetro de Montes Claros. Arraste o marcador no mapa se quiser refinar.'
          : 'Este ponto está fora do território de Montes Claros. Mova o marcador para dentro da cidade.';
      }

      if (valid) {
        checkNearbyDuplicates(selectedLat, selectedLng);
        if (lookupAddress) reverseGeocodeAddress(selectedLat, selectedLng);
      } else if (proxAlert) {
        proxAlert.hidden = true;
      }

      updateProgress();
    }

    map.on('click', (e) => {
      if (geoSearchResults) geoSearchResults.hidden = true;
      if (receiptEl && !receiptEl.hidden) return;
      setCoordinates(e.latlng.lat, e.latlng.lng, { fly: false, lookupAddress: true });
    });

    // ================= UPLOAD, CÂMERA HÍBRIDA & COMPRESSÃO DE FOTO =================
    let activeCameraStream = null;
    let cameraModalEl = null;

    const isMobileTouchDevice = () =>
      window.matchMedia('(pointer: coarse)').matches ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    function closeCameraModal() {
      if (activeCameraStream) {
        activeCameraStream.getTracks().forEach((track) => track.stop());
        activeCameraStream = null;
      }
      if (cameraModalEl) {
        const video = cameraModalEl.querySelector('video');
        if (video) video.srcObject = null;
        cameraModalEl.hidden = true;
      }
    }

    function ensureCameraModal() {
      if (cameraModalEl) return cameraModalEl;

      const modal = document.createElement('div');
      modal.className = 'urbs-cam-modal';
      modal.hidden = true;
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Capturar foto pela câmera');
      modal.innerHTML = `
        <div class="urbs-cam-card">
          <div class="urbs-cam-head">
            <span><i aria-hidden="true"></i> CAPTURA DE EVIDÊNCIA</span>
            <button type="button" class="urbs-cam-close" data-cam-close aria-label="Fechar câmera">✕</button>
          </div>
          <div class="urbs-cam-stage">
            <video autoplay playsinline muted></video>
          </div>
          <div class="urbs-cam-actions">
            <button type="button" class="urbs-cam-btn" data-cam-close>CANCELAR</button>
            <button type="button" class="urbs-cam-btn is-primary" data-cam-snap>TIRAR FOTO</button>
          </div>
        </div>
      `;

      modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('[data-cam-close]')) {
          closeCameraModal();
        }
      });

      modal.querySelector('[data-cam-snap]')?.addEventListener('click', () => {
        const video = modal.querySelector('video');
        if (!video || !video.videoWidth || !video.videoHeight) return;

        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            closeCameraModal();
            if (!blob) {
              showToast('Não foi possível capturar a imagem. Tente novamente.');
              return;
            }
            const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            const capturedFile = new File([blob], `camera-urbs-${stamp}.jpg`, { type: 'image/jpeg' });
            handleSelectedPhoto(capturedFile);
          },
          'image/jpeg',
          0.88
        );
      });

      document.body.append(modal);
      cameraModalEl = modal;
      return modal;
    }

    async function openDesktopCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        activeCameraStream = stream;
        const modal = ensureCameraModal();
        const video = modal.querySelector('video');
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }
        modal.hidden = false;
      } catch (err) {
        closeCameraModal();
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          showToast('Permissão de câmera bloqueada. Libere no navegador ou escolha uma foto do dispositivo.');
        } else {
          showToast('Câmera não encontrada neste computador. Abrindo seletor de arquivos…');
          photoInput?.click();
        }
      }
    }

    function clearSelectedPhoto() {
      selectedPhotoFile = null;
      if (selectedPhotoPreviewUrl) {
        URL.revokeObjectURL(selectedPhotoPreviewUrl);
        selectedPhotoPreviewUrl = null;
      }
      if (photoInput) photoInput.value = '';
      if (cameraInput) cameraInput.value = '';
      if (previewCard) previewCard.hidden = true;
      if (photoDropzone) photoDropzone.hidden = false;
      if (photoStatusPill) {
        photoStatusPill.textContent = 'OPCIONAL';
        photoStatusPill.classList.remove('is-done');
      }
    }

    async function handleSelectedPhoto(rawFile) {
      if (!rawFile) return;

      if (photoStatusPill) photoStatusPill.textContent = 'OTIMIZANDO…';

      const optimized = await compressImageFile(rawFile);
      const validTypes = ['image/jpeg', 'image/png', 'image/webp'];

      if (!validTypes.includes(optimized.type)) {
        showToast('Formato não suportado. Envie uma imagem JPG, PNG ou WebP.');
        if (photoStatusPill) photoStatusPill.textContent = 'OPCIONAL';
        return;
      }

      if (optimized.size > MAX_FILE_BYTES) {
        showToast('A imagem ainda excede 5 MB. Tente outra foto.');
        if (photoStatusPill) photoStatusPill.textContent = 'OPCIONAL';
        return;
      }

      if (selectedPhotoPreviewUrl) URL.revokeObjectURL(selectedPhotoPreviewUrl);
      selectedPhotoFile = optimized;
      selectedPhotoPreviewUrl = URL.createObjectURL(optimized);

      if (previewImg) previewImg.src = selectedPhotoPreviewUrl;
      if (photoFilename) photoFilename.textContent = optimized.name || 'imagem.jpg';
      if (photoMetaTag) {
        const savedPct = rawFile.size > optimized.size
          ? ` · -${Math.round((1 - optimized.size / rawFile.size) * 100)}%`
          : '';
        photoMetaTag.textContent = `${formatBytes(optimized.size)}${savedPct}`;
      }

      if (photoDropzone) photoDropzone.hidden = true;
      if (previewCard) previewCard.hidden = false;
      if (photoStatusPill) {
        photoStatusPill.textContent = 'FOTO ANEXADA ✓';
        photoStatusPill.classList.add('is-done');
      }
    }

    pickFileBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (photoInput) {
        photoInput.value = '';
        photoInput.click();
      }
    });

    openCameraBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isMobileTouchDevice() || !window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        if (cameraInput) {
          cameraInput.value = '';
          cameraInput.click();
        }
        return;
      }
      openDesktopCamera();
    });

    replacePhotoBtn?.addEventListener('click', () => {
      if (photoInput) {
        photoInput.value = '';
        photoInput.click();
      }
    });
    removePhotoBtn?.addEventListener('click', clearSelectedPhoto);

    photoDropzone?.addEventListener('click', () => {
      if (photoInput) {
        photoInput.value = '';
        photoInput.click();
      }
    });
    photoDropzone?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (photoInput) {
          photoInput.value = '';
          photoInput.click();
        }
      }
    });

    ['dragenter', 'dragover'].forEach((evName) => {
      photoDropzone?.addEventListener(evName, (e) => {
        e.preventDefault();
        photoDropzone.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach((evName) => {
      photoDropzone?.addEventListener(evName, (e) => {
        e.preventDefault();
        photoDropzone.classList.remove('is-dragover');
      });
    });

    photoDropzone?.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) handleSelectedPhoto(file);
    });

    photoInput?.addEventListener('change', () => {
      const file = photoInput.files?.[0];
      photoInput.value = '';
      if (file) handleSelectedPhoto(file);
    });

    cameraInput?.addEventListener('change', () => {
      const file = cameraInput.files?.[0];
      cameraInput.value = '';
      if (file) handleSelectedPhoto(file);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && cameraModalEl && !cameraModalEl.hidden) {
        closeCameraModal();
      }
    });

    // ================= PROGRESSO & PLACEHOLDERS POR CATEGORIA =================
    function applyCategoryPlaceholders(catName) {
      const rule = CATEGORY_EXAMPLES.find((item) => item.match.test(catName || ''));
      if (titleInput) {
        titleInput.placeholder = rule ? rule.title : 'Ex.: Problema de infraestrutura urbana no trecho';
      }
      if (descInput) {
        descInput.placeholder = rule
          ? rule.desc
          : 'Descreva o risco para pedestres ou veículos, há quanto tempo ocorre e detalhes úteis para a equipe...';
      }
    }

    function updateProgress() {
      const hasLocation = Boolean(latInput.value && lngInput.value && isInsideMontesClaros(selectedLat, selectedLng));
      const outOfBounds = selectedLat !== null && !hasLocation;
      const hasCategory = Boolean(categorySelect.value);
      const hasTitle = titleInput.value.trim().length >= 3;
      const hasDesc = descInput.value.trim().length >= 8;
      const hasStory = hasTitle && hasDesc;

      if (locStatusPill) {
        locStatusPill.textContent = hasLocation ? 'PONTO VALIDADO ✓' : (outOfBounds ? 'FORA DE MOC' : 'AGUARDANDO PONTO');
        locStatusPill.classList.toggle('is-done', hasLocation);
        locStatusPill.classList.toggle('is-error', outOfBounds);
      }

      if (catStatusPill) {
        catStatusPill.textContent = hasCategory ? 'SELECIONADA ✓' : 'OBRIGATÓRIO';
        catStatusPill.classList.toggle('is-done', hasCategory);
      }

      if (storyStatusPill) {
        storyStatusPill.textContent = hasStory ? 'COMPLETO ✓' : 'OBRIGATÓRIO';
        storyStatusPill.classList.toggle('is-done', hasStory);
      }

      const doneCount = Number(hasLocation) + Number(hasCategory) + Number(hasStory);
      if (progressLabel) {
        progressLabel.textContent = doneCount === 3 ? '3 / 3 · PRONTO PARA PUBLICAR' : `${doneCount} / 3 ETAPAS`;
        progressLabel.classList.toggle('is-ready', doneCount === 3);
      }
      if (progressFill) {
        progressFill.style.transform = `scaleX(${Math.max(0.06, doneCount / 3).toFixed(3)})`;
      }
    }

    // ================= CATEGORIAS & OCORRÊNCIAS ATIVAS (PROXIMIDADE) =================
    function selectCategoryById(id) {
      const strId = String(id || '');
      if (categorySelect.value !== strId) categorySelect.value = strId;

      const selectedCat = categories.find((c) => String(c.id) === strId);
      applyCategoryPlaceholders(selectedCat?.name || '');

      categoryGrid?.querySelectorAll('.cat-card').forEach((card) => {
        const active = card.dataset.catId === strId;
        card.classList.toggle('is-selected', active);
        card.setAttribute('aria-checked', String(active));
      });
      updateProgress();
    }

    async function loadInitialData() {
      if (!window.UrbsAPI) return;

      const [catsRes, occRes] = await Promise.allSettled([
        window.UrbsAPI.request('categories/list.php'),
        window.UrbsAPI.request('occurrences/list.php'),
      ]);

      if (occRes.status === 'fulfilled' && Array.isArray(occRes.value?.data)) {
        activeOccurrences = occRes.value.data
          .map((o) => ({
            id: Number(o.id),
            title: o.title || 'Ocorrência',
            status: o.status || 'pending',
            category: o.category_name || 'Infraestrutura',
            lat: Number(o.latitude),
            lng: Number(o.longitude),
          }))
          .filter((o) => Number.isFinite(o.lat) && Number.isFinite(o.lng));
      }

      const rows = catsRes.status === 'fulfilled' && Array.isArray(catsRes.value?.data) ? catsRes.value.data : [];
      categories = rows.map((c) => ({
        id: Number(c.id),
        name: String(c.name || '').trim(),
        description: c.description || '',
      }));

      categorySelect.replaceChildren();
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Selecione uma categoria';
      categorySelect.append(placeholder);

      if (categoryGrid) categoryGrid.replaceChildren();

      if (!categories.length) {
        if (categoryGrid) {
          categoryGrid.innerHTML = `<div class="cat-skeleton">Não foi possível carregar as categorias. Confira se o Apache e o MySQL estão ativos.</div>`;
        }
        return;
      }

      categories.forEach((cat, idx) => {
        const opt = document.createElement('option');
        opt.value = String(cat.id);
        opt.textContent = cat.name;
        categorySelect.append(opt);

        if (categoryGrid) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'cat-card';
          btn.role = 'radio';
          btn.setAttribute('aria-checked', 'false');
          btn.dataset.catId = String(cat.id);
          if (cat.description) btn.title = cat.description;
          btn.innerHTML = `
            <span class="cat-card__num">${String(idx + 1).padStart(2, '0')}</span>
            <span class="cat-card__name">${cat.name}</span>
          `;
          btn.addEventListener('click', () => selectCategoryById(cat.id));
          categoryGrid.append(btn);
        }
      });

      const requestedCat = urlParams.get('categoria');
      if (requestedCat) {
        const target = normalizeText(requestedCat);
        const match = categories.find((c) => {
          const n = normalizeText(c.name);
          return String(c.id) === target || n === target || n.includes(target) || target.includes(n);
        });
        if (match) selectCategoryById(match.id);
      }
    }

    categorySelect?.addEventListener('change', () => selectCategoryById(categorySelect.value));

    // ================= BUSCA DE RUA (NOMINATIM MOC) =================
    geoSearchForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const query = geoSearchInput?.value.trim() || '';
      if (query.length < 3 || !geoSearchResults) return;

      geoSearchBtn.disabled = true;
      geoSearchBtn.textContent = '…';
      geoSearchResults.hidden = true;

      try {
        const viewbox = `${MOC_BOUNDS.minLng},${MOC_BOUNDS.maxLat},${MOC_BOUNDS.maxLng},${MOC_BOUNDS.minLat}`;
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(query + ', Montes Claros, MG')}&limit=5&bounded=1&viewbox=${viewbox}&addressdetails=1`;
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        const results = await res.json();

        geoSearchResults.replaceChildren();
        if (!Array.isArray(results) || !results.length) {
          showToast('Nenhum endereço encontrado em Montes Claros para essa busca.');
          return;
        }

        results.forEach((item) => {
          const lat = Number(item.lat);
          const lng = Number(item.lon);
          const parts = String(item.display_name || '').split(',').map((s) => s.trim());
          const mainLabel = parts.slice(0, 2).join(', ');
          const subLabel = parts.slice(2, 4).join(' · ');

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'geo-result-item';
          btn.role = 'option';
          btn.innerHTML = `<strong>${mainLabel}</strong><small>${subLabel || 'Montes Claros · MG'}</small>`;
          btn.addEventListener('click', () => {
            geoSearchResults.hidden = true;
            setCoordinates(lat, lng, { fly: true, zoom: 17, lookupAddress: false });
            if (addressInput && (addressWasAutoFilled || !addressInput.value.trim())) {
              addressInput.value = mainLabel.slice(0, 180);
              addressWasAutoFilled = true;
              if (addressBadge) addressBadge.textContent = 'SELECIONADO NA BUSCA';
            }
          });
          geoSearchResults.append(btn);
        });

        geoSearchResults.hidden = false;
      } catch (_) {
        showToast('Não foi possível consultar o endereço agora. Marque direto no mapa.');
      } finally {
        geoSearchBtn.disabled = false;
        geoSearchBtn.textContent = 'IR';
      }
    });

    document.addEventListener('click', (e) => {
      if (geoSearchResults && !geoSearchResults.hidden && !e.target.closest('.visor-search-wrap')) {
        geoSearchResults.hidden = true;
      }
    });

    // ================= GPS COMPARTILHADO (VISOR + BOTÃO NA PRANCHA CREME) =================
    function requestCurrentLocation() {
      if (!navigator.geolocation) {
        showToast('Seu navegador não oferece suporte à geolocalização.');
        return;
      }

      if (!window.isSecureContext) {
        showToast('O GPS exige HTTPS ou localhost. Acesse via localhost ou clique direto na rua no mapa.');
        return;
      }

      const setGpsBusy = (busy, label) => {
        if (useLocationBtn) useLocationBtn.disabled = busy;
        if (useLocationInlineBtn) useLocationInlineBtn.disabled = busy;
        if (gpsInlineLabel && label) gpsInlineLabel.textContent = label;
      };

      const onSuccess = (pos) => {
        setGpsBusy(false, 'ATUALIZAR MINHA LOCALIZAÇÃO');

        const { latitude, longitude, accuracy } = pos.coords;
        if (accuracyCircle) map.removeLayer(accuracyCircle);
        accuracyCircle = L.circle([latitude, longitude], {
          radius: Math.min(accuracy || 35, 220),
          color: '#c7f36b',
          weight: 1,
          fillColor: '#c7f36b',
          fillOpacity: 0.12,
        }).addTo(map);

        setCoordinates(latitude, longitude, { fly: true, zoom: 17, lookupAddress: true });

        if (!isInsideMontesClaros(latitude, longitude)) {
          showToast('Sua posição caiu fora de Montes Claros (comum por IP de operadora). Arraste o marcador para sua rua.');
        } else if (Number.isFinite(accuracy) && accuracy > 180) {
          showToast(`Localização aproximada (±${Math.round(accuracy)} m). Arraste o marcador para ajustar na rua exata.`);
        } else {
          showToast('Localização atual aplicada no mapa.');
        }
      };

      const onFinalError = (err) => {
        setGpsBusy(false, 'USAR MINHA LOCALIZAÇÃO ATUAL');
        if (err?.code === 1) {
          showToast('Permissão de localização bloqueada no navegador. Libere no cadeado da URL ou clique no mapa.');
        } else if (err?.code === 3) {
          showToast('Tempo esgotado ao buscar o GPS. Verifique a localização do Windows/celular ou clique no mapa.');
        } else {
          showToast('Posição indisponível neste dispositivo. Busque a rua ou clique direto no mapa.');
        }
      };

      setGpsBusy(true, 'LOCALIZANDO VIA GPS…');
      showToast('Obtendo sua localização atual…');

      // 1ª tentativa: alta precisão (ideal para celular)
      navigator.geolocation.getCurrentPosition(
        onSuccess,
        (err) => {
          // Se falhou por indisponibilidade ou timeout (muito comum no PC), tenta modo padrão
          if (err && (err.code === 2 || err.code === 3)) {
            navigator.geolocation.getCurrentPosition(onSuccess, onFinalError, {
              enableHighAccuracy: false,
              timeout: 12000,
              maximumAge: 300000,
            });
            return;
          }
          onFinalError(err);
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
      );
    }

    useLocationBtn?.addEventListener('click', requestCurrentLocation);
    useLocationInlineBtn?.addEventListener('click', requestCurrentLocation);

    layerDarkBtn?.addEventListener('click', () => setBaseLayer('dark'));
    layerSatBtn?.addEventListener('click', () => setBaseLayer('satellite'));

    centerMocBtn?.addEventListener('click', () => {
      map.flyTo(MOC_CENTER, 14, { duration: reduced ? 0.1 : 0.9 });
    });

    document.getElementById('reg-zoom-in')?.addEventListener('click', () => map.zoomIn());
    document.getElementById('reg-zoom-out')?.addEventListener('click', () => map.zoomOut());

    const setMapExpanded = (expanded) => {
      document.body.classList.toggle('is-map-expanded', expanded);
      expandBtn?.setAttribute('aria-expanded', String(expanded));
      if (expandLabel) expandLabel.textContent = expanded ? 'REDUZIR' : 'AMPLIAR';
      if (returnBtn) returnBtn.hidden = !expanded;
      window.setTimeout(() => map.invalidateSize(), 540);
    };

    expandBtn?.addEventListener('click', () => {
      setMapExpanded(!document.body.classList.contains('is-map-expanded'));
    });
    returnBtn?.addEventListener('click', () => setMapExpanded(false));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.body.classList.contains('is-map-expanded')) {
        setMapExpanded(false);
      }
    });

    // ================= CONTADORES =================
    addressInput?.addEventListener('input', () => {
      addressWasAutoFilled = addressInput.value.trim() === '';
      if (addressBadge) addressBadge.textContent = addressWasAutoFilled ? 'OPCIONAL' : 'MANUAL';
    });

    titleInput?.addEventListener('input', () => {
      if (titleCountEl) titleCountEl.textContent = String(titleInput.value.length);
      titleInput.closest('.cream-field')?.classList.remove('is-error');
      updateProgress();
    });

    descInput?.addEventListener('input', () => {
      if (descCountEl) descCountEl.textContent = String(descInput.value.length);
      descInput.closest('.cream-field')?.classList.remove('is-error');
      updateProgress();
    });

    // ================= SUBMISSÃO MULTIPART PARA api/occurrences/create.php =================
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      feedbackEl.textContent = '';

      const lat = Number(latInput.value);
      const lng = Number(lngInput.value);
      const categoryId = Number(categorySelect.value || 0);
      const title = titleInput.value.trim();
      const description = descInput.value.trim();
      const address = addressInput.value.trim();

      if (!latInput.value || !lngInput.value || !isInsideMontesClaros(lat, lng)) {
        feedbackEl.textContent = 'Selecione um ponto válido dentro de Montes Claros no mapa antes de publicar.';
        coordBox?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }

      if (!categoryId) {
        feedbackEl.textContent = 'Escolha uma categoria urbana para classificar esta ocorrência.';
        categoryGrid?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }

      if (title.length < 3) {
        titleInput.closest('.cream-field')?.classList.add('is-error');
        feedbackEl.textContent = 'Informe um título objetivo com pelo menos 3 caracteres.';
        titleInput.focus();
        return;
      }

      if (description.length < 8) {
        descInput.closest('.cream-field')?.classList.add('is-error');
        feedbackEl.textContent = 'Descreva o problema com um pouco mais de detalhe (mín. 8 caracteres).';
        descInput.focus();
        return;
      }

      submitBtn.disabled = true;
      if (submitLabel) submitLabel.textContent = selectedPhotoFile ? 'ENVIANDO FOTO E REGISTRO…' : 'GRAVANDO NO BANCO…';

      try {
        if (!window.UrbsAPI) throw new Error('Conexão com a API indisponível.');

        const formData = new FormData();
        formData.append('category_id', String(categoryId));
        formData.append('title', title);
        formData.append('description', description);
        formData.append('address', address);
        formData.append('latitude', String(lat));
        formData.append('longitude', String(lng));
        if (selectedPhotoFile) {
          formData.append('photo', selectedPhotoFile, selectedPhotoFile.name || 'ocorrencia.jpg');
        }

        const res = await window.UrbsAPI.request('occurrences/create.php', {
          method: 'POST',
          body: formData,
        });

        const occId = Number(res?.occurrence_id || 0);
        const protocol = occId ? `#URB-${String(occId).padStart(4, '0')}` : '#URB-NOVO';
        lastCreatedProtocol = protocol;
        const catObj = categories.find((c) => c.id === categoryId);
        const nowText = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

        // Carimba o marcador no mapa à esquerda com o protocolo gravado
        if (marker) {
          marker.dragging?.disable();
          marker.setIcon(buildPinIcon(true, `✓ ${protocol} PUBLICADO`));
        }

        document.getElementById('receipt-protocol').textContent = protocol;
        document.getElementById('receipt-time').textContent = `HOJE · ${nowText}`;
        document.getElementById('receipt-title').textContent = title;
        document.getElementById('receipt-summary').textContent =
          'Seu registro já está publicado no mapa territorial de Montes Claros e disponível para acompanhamento em tempo real.';
        document.getElementById('receipt-category').textContent = catObj ? catObj.name : 'Infraestrutura';
        document.getElementById('receipt-coords').textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        document.getElementById('receipt-address').textContent = address || 'Montes Claros · MG';

        const mapLink = document.getElementById('receipt-map-link');
        if (mapLink) {
          mapLink.href = occId ? `mapa.html?ocorrencia=${encodeURIComponent(occId)}` : 'mapa.html';
        }

        const receiptPhotoBox = document.getElementById('receipt-photo-box');
        const receiptPhotoImg = document.getElementById('receipt-photo-img');
        const finalPhotoSrc = res?.photo_url || selectedPhotoPreviewUrl || '';
        if (finalPhotoSrc && receiptPhotoBox && receiptPhotoImg) {
          receiptPhotoImg.src = finalPhotoSrc;
          receiptPhotoBox.hidden = false;
        } else if (receiptPhotoBox) {
          receiptPhotoBox.hidden = true;
        }

        // Adiciona à lista local de proximidade caso o usuário registre outra na sequência
        if (occId) {
          activeOccurrences.unshift({
            id: occId,
            title,
            status: 'pending',
            category: catObj ? catObj.name : 'Infraestrutura',
            lat,
            lng,
          });
        }

        if (sheetTopTag) sheetTopTag.textContent = 'REGISTRO CONFIRMADO';
        if (progressLabel) progressLabel.textContent = 'PUBLICADO ✓';
        if (progressFill) progressFill.style.transform = 'scaleX(1)';
        if (sheetIntro) sheetIntro.hidden = true;
        form.hidden = true;
        if (receiptEl) receiptEl.hidden = false;
        sheetScroll?.scrollTo({ top: 0, behavior: 'smooth' });
        showToast(`Protocolo ${protocol} gravado no banco de dados.`);
      } catch (err) {
        feedbackEl.textContent = err.message || 'Não foi possível registrar a ocorrência no banco de dados.';
      } finally {
        submitBtn.disabled = false;
        if (submitLabel) submitLabel.textContent = 'PUBLICAR NO MAPA';
      }
    });

    // Copiar protocolo em 1 clique
    copyProtocolBtn?.addEventListener('click', async () => {
      if (!lastCreatedProtocol) return;
      try {
        await navigator.clipboard.writeText(lastCreatedProtocol);
        copyProtocolBtn.classList.add('is-copied');
        if (copyProtocolLabel) copyProtocolLabel.textContent = 'COPIADO ✓';
        window.setTimeout(() => {
          copyProtocolBtn.classList.remove('is-copied');
          if (copyProtocolLabel) copyProtocolLabel.textContent = 'COPIAR';
        }, 2200);
      } catch (_) {
        showToast(`Protocolo: ${lastCreatedProtocol}`);
      }
    });

    // Registrar outra ocorrência na sequência
    document.getElementById('receipt-new-btn')?.addEventListener('click', () => {
      form.reset();
      clearSelectedPhoto();
      selectCategoryById('');
      if (titleCountEl) titleCountEl.textContent = '0';
      if (descCountEl) descCountEl.textContent = '0';
      addressWasAutoFilled = true;
      if (addressBadge) addressBadge.textContent = 'OPCIONAL';
      if (gpsInlineLabel) gpsInlineLabel.textContent = 'USAR MINHA LOCALIZAÇÃO ATUAL';

      selectedLat = null;
      selectedLng = null;
      latInput.value = '';
      lngInput.value = '';
      if (marker) {
        map.removeLayer(marker);
        marker = null;
      }
      if (coordLatDisplay) coordLatDisplay.textContent = '—';
      if (coordLngDisplay) coordLngDisplay.textContent = '—';
      coordBox?.classList.remove('is-set', 'is-out');
      if (proxAlert) proxAlert.hidden = true;
      if (promptPill && promptText) {
        promptPill.classList.remove('is-locked', 'is-error');
        promptText.textContent = 'CLIQUE NO MAPA PARA CRAVAR O PONTO EXATO';
      }

      if (sheetTopTag) sheetTopTag.textContent = 'NOVO PROTOCOLO';
      if (sheetIntro) sheetIntro.hidden = false;
      if (receiptEl) receiptEl.hidden = true;
      form.hidden = false;
      updateProgress();
      sheetScroll?.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // ================= INICIALIZAÇÃO =================
    await loadInitialData();

    const qLat = parseFloat(urlParams.get('lat') || '');
    const qLng = parseFloat(urlParams.get('lng') || '');
    if (Number.isFinite(qLat) && Number.isFinite(qLng)) {
      setCoordinates(qLat, qLng, { fly: true, zoom: 17, lookupAddress: true });
    } else {
      updateProgress();
    }
  });
})();
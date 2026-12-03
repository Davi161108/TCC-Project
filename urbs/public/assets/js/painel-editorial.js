/* URBS — Central Operacional v2: Notificações de Credenciamento, Crachá 3D ao Vivo, Recusa Fundamentada & Ledger */
(() => {
  'use strict';

  const STATUS_META = {
    pending: { label: 'Pendente', color: '#f4a96e' },
    in_analysis: { label: 'Em análise', color: '#f8df75' },
    in_progress: { label: 'Em andamento', color: '#8dcdf3' },
    resolved: { label: 'Solucionado', color: '#c7f36b' },
    rejected: { label: 'Rejeitada', color: '#fb7185' },
  };

  const ROLE_META = {
    citizen: { label: 'CIDADÃO VERIFICADO', cls: '' },
    resolver: { label: 'EMPRESA SOLUCIONADORA', cls: 'is-resolver' },
    master: { label: 'ADMINISTRADOR MASTER', cls: 'is-master' },
  };

  const REJECT_PRESETS = [
    'CNPJ divergente ou não localizado para a atividade informada.',
    'Escopo técnico fora da categoria urbana selecionada.',
    'Detalhe melhor a área de cobertura e a capacidade operacional em Montes Claros.',
  ];

  function escapeHtml(value) {
    return String(value || '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
  }

  function formatDateTime(iso) {
    if (!iso) return 'Recente';
    const d = new Date(String(iso).replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatCnpjMask(raw) {
    const d = String(raw || '').replace(/\D/g, '').slice(0, 14);
    if (d.length <= 2) return d;
    if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
    if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
    if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  }

  function formatPhoneMask(raw) {
    const d = String(raw || '').replace(/\D/g, '').slice(0, 11);
    if (d.length <= 2) return d ? `(${d}` : '';
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }

  function isValidCnpj(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;

    const check = (weights, pos) => {
      let sum = 0;
      for (let i = 0; i < pos; i++) sum += Number(digits[i]) * weights[i];
      const rem = sum % 11;
      return rem < 2 ? 0 : 11 - rem;
    };

    const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    return Number(digits[12]) === check(w1, 12) && Number(digits[13]) === check(w2, 13);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const loadingEl = document.getElementById('panel-loading');
    const authGateEl = document.getElementById('auth-gate');
    const workspaceEl = document.getElementById('panel-workspace');
    const toastEl = document.getElementById('panel-toast');

    const tabButtons = [...document.querySelectorAll('.tab-btn')];
    const tabPanels = [...document.querySelectorAll('.tab-panel')];

    const occListEl = document.getElementById('occ-list');
    const exportCsvBtn = document.getElementById('btn-export-csv');
    let lastFilteredOccurrences = [];
    const occSearchInput = document.getElementById('occ-search-input');
    const occCatFilter = document.getElementById('occ-cat-filter');
    const occCatFilterWrap = document.getElementById('occ-cat-filter-wrap');
    const occStatusBtns = [...document.querySelectorAll('[data-occ-status]')];

    const partnerListEl = document.getElementById('partner-requests-list');
    const partnerFilterBtns = [...document.querySelectorAll('[data-partner-filter]')];

    // Notificação de credenciamento
    const partnerNoticeEl = document.getElementById('partner-notice');

    // Estúdio de credenciamento + Crachá ao vivo
    const livePassCard = document.getElementById('live-pass-card');
    const passSeal = document.getElementById('pass-seal');
    const passCompanyPreview = document.getElementById('pass-company-preview');
    const passCnpjPreview = document.getElementById('pass-cnpj-preview');
    const passSectorPreview = document.getElementById('pass-sector-preview');
    const passRegionPreview = document.getElementById('pass-region-preview');
    const passHolderName = document.getElementById('pass-holder-name');
    const accredProgress = document.getElementById('accred-progress');

    const partnerForm = document.getElementById('partner-request-form');
    const partnerCompanyInput = document.getElementById('partner-company');
    const partnerCnpjInput = document.getElementById('partner-cnpj');
    const partnerPhoneInput = document.getElementById('partner-phone');
    const cnpjHint = document.getElementById('cnpj-status-hint');
    const partnerCatSelect = document.getElementById('partner-category');
    const partnerSectorGrid = document.getElementById('partner-sector-grid');
    const partnerCatState = document.getElementById('partner-cat-state');
    const regionChips = [...document.querySelectorAll('#partner-region-chips .r-chip')];
    const partnerJustInput = document.getElementById('partner-justification');
    const justCountEl = document.getElementById('just-count');
    const partnerFeedback = document.getElementById('partner-form-feedback');
    const partnerSubmitBtn = document.getElementById('partner-submit-btn');
    const partnerSubmitLabel = document.getElementById('partner-submit-label');
    const partnerSentBox = document.getElementById('partner-sent-box');

    // Gaveta de Despacho Técnico
    const dispatchBackdrop = document.getElementById('dispatch-backdrop');
    const dispatchSheet = document.getElementById('dispatch-sheet');
    const dispatchCloseBtn = document.getElementById('dispatch-close');
    const dispatchForm = document.getElementById('dispatch-form');
    const dispatchFeedback = document.getElementById('dispatch-feedback');
    const dispatchSubmitBtn = document.getElementById('dispatch-submit');
    const refreshBtn = document.getElementById('btn-refresh-panel');

    let currentUser = null;
    let categories = [];
    let occurrences = [];
    let statsData = null;
    let partnerRequests = [];
    let myPartnerRequest = null;
    let selectedRegion = 'Toda Montes Claros';

    let activeTab = 'occurrences';
    let occStatusFilter = '';
    let occCategoryFilter = '';
    let occSearchTerm = '';
    let partnerStatusFilter = 'pending';
    let activeDispatchOcc = null;

    const showToast = (msg) => {
      if (!toastEl) return;
      toastEl.textContent = msg;
      toastEl.hidden = false;
      window.clearTimeout(toastEl._timer);
      toastEl._timer = window.setTimeout(() => { toastEl.hidden = true; }, 3600);
    };

    const finishBoot = () => {
      window.UrbsTransition?.ready();
      requestAnimationFrame(() => document.body.classList.remove('urbs-panel-booting'));
    };

    // ================= TILT 3D METÁLICO NO CRACHÁ =================
    if (livePassCard && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      livePassCard.addEventListener('pointermove', (e) => {
        const rect = livePassCard.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width;
        const y = (e.clientY - rect.top) / rect.height;
        const rx = (0.5 - y) * 7;
        const ry = (x - 0.5) * 9;
        livePassCard.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
        livePassCard.style.setProperty('--px', `${(x * 100).toFixed(1)}%`);
        livePassCard.style.setProperty('--py', `${(y * 100).toFixed(1)}%`);
      });
      livePassCard.addEventListener('pointerleave', () => {
        livePassCard.style.transform = '';
      });
    }

    // ================= TROCA DE ABAS =================
    function switchTab(tabName) {
      activeTab = tabName;
      tabButtons.forEach((btn) => {
        const active = btn.dataset.tab === tabName;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      tabPanels.forEach((panel) => {
        panel.hidden = panel.id !== `tab-${tabName}`;
      });
      if (tabName === 'analytics') renderAnalytics();
    }

    tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll('[data-kpi-filter]').forEach((el) => {
      el.addEventListener('click', () => {
        occStatusFilter = el.dataset.kpiFilter || '';
        occStatusBtns.forEach((b) => {
          b.classList.toggle('is-active', (b.dataset.occStatus || '') === occStatusFilter);
        });
        switchTab('occurrences');
        renderOccurrences();
      });
    });

    // ================= CARREGAMENTO PARALELO DO BANCO =================
    async function loadDashboardData() {
      if (!window.UrbsAPI || !currentUser) return;

      const isMaster = currentUser.role === 'master';
      const isResolver = currentUser.role === 'resolver';
      const isCitizen = currentUser.role === 'citizen';

      const occEndpoint = isCitizen
        ? 'occurrences/list.php?my_occurrences=1'
        : (isResolver ? 'occurrences/list.php?my_company=1' : 'occurrences/list.php');

      const tasks = [
        window.UrbsAPI.request('categories/list.php'),
        window.UrbsAPI.request(occEndpoint),
        !isCitizen ? window.UrbsAPI.request('occurrences/stats.php') : Promise.resolve(null),
        isMaster ? window.UrbsAPI.request('partners/manage.php') : window.UrbsAPI.request('partners/my_status.php'),
      ];

      const [catsRes, occRes, statsRes, partnerRes] = await Promise.allSettled(tasks);

      if (catsRes.status === 'fulfilled' && Array.isArray(catsRes.value?.data)) {
        categories = catsRes.value.data.map((c) => ({
          id: Number(c.id),
          name: String(c.name || '').trim(),
        }));
      }

      if (occRes.status === 'fulfilled' && Array.isArray(occRes.value?.data)) {
        occurrences = occRes.value.data.map((o) => ({
          id: Number(o.id),
          protocol: `URB-${String(o.id).padStart(4, '0')}`,
          title: o.title || 'Ocorrência urbana',
          description: o.description || '',
          address: o.address || 'Montes Claros · MG',
          status: o.status || 'pending',
          category_id: Number(o.category_id || 0),
          category_name: o.category_name || 'Infraestrutura',
          user_name: o.user_name || 'Cidadão URBS',
          photo_url: o.photo_url || '',
          created_at: o.created_at || '',
        }));
      }

      if (statsRes.status === 'fulfilled' && statsRes.value?.counts) {
        statsData = statsRes.value;
      } else {
        const counts = {
          total: occurrences.length,
          pending: occurrences.filter((o) => o.status === 'pending').length,
          in_analysis: occurrences.filter((o) => o.status === 'in_analysis').length,
          in_progress: occurrences.filter((o) => o.status === 'in_progress').length,
          resolved: occurrences.filter((o) => o.status === 'resolved').length,
          rejected: occurrences.filter((o) => o.status === 'rejected').length,
        };
        statsData = { scope: 'citizen_own', counts, by_category: [] };
      }

      if (isMaster && partnerRes.status === 'fulfilled' && Array.isArray(partnerRes.value?.data)) {
        partnerRequests = partnerRes.value.data.map((p) => ({
          id: Number(p.id),
          company_name: p.company_name || '',
          cnpj: p.cnpj || '',
          justification: p.justification || '',
          status: p.status || 'pending',
          review_note: p.review_note || '',
          created_at: p.created_at || '',
          reviewed_at: p.reviewed_at || '',
          user_name: p.user_name || '',
          user_email: p.user_email || '',
          category_name: p.category_name || '',
        }));
      } else if (!isMaster && partnerRes.status === 'fulfilled') {
        myPartnerRequest = partnerRes.value?.request || null;
      }

      populateCategoryControls();
      renderKPIs();
      renderOccurrences();
      renderPartnerNotification();
      if (isMaster) renderPartnerRequests();
      if (activeTab === 'analytics') renderAnalytics();
    }

    // ================= NOTIFICAÇÃO DE CREDENCIAMENTO (CIDADÃO & RESOLVER) =================
    function renderPartnerNotification() {
      if (!partnerNoticeEl || !currentUser || currentUser.role === 'master') return;

      const req = myPartnerRequest;
      const applyBadge = document.getElementById('tab-apply-badge');

      if (!req) {
        partnerNoticeEl.hidden = true;
        if (applyBadge) applyBadge.hidden = true;
        return;
      }

      const dismissKey = `urbs:notice_dismissed:${req.id}:${req.status}`;
      const wasDismissed = (() => {
        try { return localStorage.getItem(dismissKey) === '1'; } catch (_) { return false; }
      })();

      const badgeEl = document.getElementById('pn-badge');
      const timeEl = document.getElementById('pn-time');
      const titleEl = document.getElementById('pn-title');
      const descEl = document.getElementById('pn-desc');
      const quoteEl = document.getElementById('pn-quote');
      const actionsEl = document.getElementById('pn-actions');

      partnerNoticeEl.className = `partner-notice is-${req.status}`;
      actionsEl.replaceChildren();

      // 1. RECUSADO: Notifica com o motivo do Master + botão para corrigir e reenviar
      if (req.status === 'rejected' && currentUser.role === 'citizen') {
        if (applyBadge) applyBadge.hidden = false;
        badgeEl.innerHTML = '<i aria-hidden="true"></i> SOLICITAÇÃO RECUSADA PELO MASTER';
        timeEl.textContent = req.reviewed_at ? `ANALISADO EM ${formatDateTime(req.reviewed_at)}` : '';
        titleEl.textContent = `O credenciamento de "${req.company_name}" não foi aprovado.`;
        descEl.textContent = 'Confira o parecer do Administrador Master abaixo. Você pode ajustar os dados e reenviar uma nova solicitação.';

        if (req.review_note) {
          quoteEl.textContent = `Parecer do Master: "${req.review_note}"`;
          quoteEl.hidden = false;
        } else {
          quoteEl.hidden = true;
        }

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'pn-btn pn-btn--danger';
        retryBtn.textContent = 'CORRIGIR E REENVIAR ↗';
        retryBtn.addEventListener('click', () => {
          prefillPartnerForm(req);
          switchTab('apply');
          partnerCompanyInput?.focus();
        });
        actionsEl.append(retryBtn);
        partnerNoticeEl.hidden = false;
        return;
      }

      // 2. PENDENTE: Mostra status no banner e trava formulário duplicado
      if (req.status === 'pending' && currentUser.role === 'citizen') {
        if (applyBadge) applyBadge.hidden = true;
        badgeEl.innerHTML = '<i aria-hidden="true"></i> CREDENCIAMENTO EM ANÁLISE';
        timeEl.textContent = `ENVIADO EM ${formatDateTime(req.created_at)}`;
        titleEl.textContent = `"${req.company_name}" aguarda curadoria do Master.`;
        descEl.textContent = `CNPJ ${req.cnpj} · Setor: ${req.category_name}. Assim que houver decisão, você será notificado aqui.`;
        quoteEl.hidden = true;
        partnerNoticeEl.hidden = false;

        // Exibe o estado "em análise" na aba de credenciamento
        if (partnerForm && partnerSentBox) {
          partnerForm.hidden = true;
          document.getElementById('partner-sent-title').textContent = `${req.company_name} está em análise.`;
          document.getElementById('partner-sent-meta').textContent =
            `CNPJ: ${req.cnpj} · SETOR: ${req.category_name} · ENVIADO: ${formatDateTime(req.created_at)}`;
          partnerSentBox.hidden = false;
        }
        return;
      }

      // 3. APROVADO (usuário já promovido a resolver): Boas-vindas dispensáveis
      if (req.status === 'approved' && currentUser.role === 'resolver' && !wasDismissed) {
        badgeEl.innerHTML = '<i aria-hidden="true"></i> CREDENCIAMENTO APROVADO ✓';
        timeEl.textContent = req.reviewed_at ? `APROVADO EM ${formatDateTime(req.reviewed_at)}` : '';
        titleEl.textContent = `Bem-vinda, ${req.company_name}! Sua conta foi promovida.`;
        descEl.textContent = `Você agora tem acesso completo à fila operacional de ${req.category_name} em Montes Claros.`;
        if (req.review_note) {
          quoteEl.textContent = req.review_note;
          quoteEl.hidden = false;
        } else {
          quoteEl.hidden = true;
        }

        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'pn-btn pn-btn--ghost';
        okBtn.textContent = 'ENTENDI ✓';
        okBtn.addEventListener('click', () => {
          try { localStorage.setItem(dismissKey, '1'); } catch (_) {}
          partnerNoticeEl.hidden = true;
        });
        actionsEl.append(okBtn);
        partnerNoticeEl.hidden = false;
        return;
      }

      partnerNoticeEl.hidden = true;
    }

    function prefillPartnerForm(req) {
      if (!partnerForm) return;
      partnerForm.hidden = false;
      if (partnerSentBox) partnerSentBox.hidden = true;
      if (partnerCompanyInput) partnerCompanyInput.value = req.company_name || '';
      if (partnerCnpjInput) {
        partnerCnpjInput.value = formatCnpjMask(req.cnpj || '');
        partnerCnpjInput.dispatchEvent(new Event('input'));
      }
      if (req.category_id) selectPartnerSector(req.category_id);
      if (partnerJustInput) {
        partnerJustInput.value = req.justification || '';
        if (justCountEl) justCountEl.textContent = String(partnerJustInput.value.length);
      }
      syncLivePass();
    }

    // ================= CATEGORIAS & CARDS TÁTEIS DE SETOR =================
    function selectPartnerSector(id) {
      const strId = String(id || '');
      if (partnerCatSelect) partnerCatSelect.value = strId;
      partnerSectorGrid?.querySelectorAll('.sector-card').forEach((card) => {
        const active = card.dataset.catId === strId;
        card.classList.toggle('is-selected', active);
        card.setAttribute('aria-checked', String(active));
      });
      if (partnerCatState) {
        partnerCatState.textContent = strId ? 'SELECIONADO ✓' : 'OBRIGATÓRIO';
        partnerCatState.classList.toggle('is-done', Boolean(strId));
      }
      syncLivePass();
    }

    function populateCategoryControls() {
      const sorted = [...categories].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

      if (occCatFilter) {
        const prev = occCatFilter.value;
        occCatFilter.replaceChildren();
        const optAll = document.createElement('option');
        optAll.value = '';
        optAll.textContent = 'Todas as categorias';
        occCatFilter.append(optAll);
        sorted.forEach((c) => {
          const opt = document.createElement('option');
          opt.value = String(c.id);
          opt.textContent = c.name;
          occCatFilter.append(opt);
        });
        occCatFilter.value = prev;
      }

      if (partnerCatSelect && partnerSectorGrid) {
        const prev = partnerCatSelect.value;
        partnerCatSelect.replaceChildren();
        const optEmpty = document.createElement('option');
        optEmpty.value = '';
        optEmpty.textContent = 'Selecione o setor';
        partnerCatSelect.append(optEmpty);

        partnerSectorGrid.replaceChildren();
        sorted.forEach((c, idx) => {
          const opt = document.createElement('option');
          opt.value = String(c.id);
          opt.textContent = c.name;
          partnerCatSelect.append(opt);

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'sector-card';
          btn.role = 'radio';
          btn.setAttribute('aria-checked', 'false');
          btn.dataset.catId = String(c.id);
          btn.innerHTML = `<span>${String(idx + 1).padStart(2, '0')}</span>${escapeHtml(c.name)}`;
          btn.addEventListener('click', () => selectPartnerSector(c.id));
          partnerSectorGrid.append(btn);
        });

        if (prev) selectPartnerSector(prev);
      }
    }

    // ================= SINCRONIZAÇÃO DO CRACHÁ AO VIVO =================
    function syncLivePass() {
      const company = partnerCompanyInput?.value.trim() || '';
      const cnpj = partnerCnpjInput?.value.trim() || '';
      const validCnpj = isValidCnpj(cnpj);
      const catId = partnerCatSelect?.value || '';
      const catObj = categories.find((c) => String(c.id) === String(catId));
      const just = partnerJustInput?.value.trim() || '';

      if (passCompanyPreview) passCompanyPreview.textContent = company || 'Nome da sua empresa';
      if (passCnpjPreview) passCnpjPreview.textContent = `CNPJ · ${cnpj || '00.000.000/0000-00'}`;
      if (passSectorPreview) passSectorPreview.textContent = catObj ? catObj.name : 'A definir';
      if (passRegionPreview) passRegionPreview.textContent = selectedRegion;
      if (passHolderName && currentUser) passHolderName.textContent = currentUser.name || '—';

      const done = Number(company.length >= 3) + Number(validCnpj) + Number(Boolean(catId)) + Number(just.length >= 10);
      if (accredProgress) {
        accredProgress.textContent = done === 4 ? '4 / 4 · PRONTO PARA PROTOCOLAR' : `${done} / 4 CAMPOS`;
      }

      if (passSeal) {
        passSeal.textContent = done === 4 ? 'PRONTO PARA ENVIO ✓' : (validCnpj ? 'CNPJ VÁLIDO ✓' : 'RASCUNHO');
        passSeal.classList.toggle('is-valid', done === 4 || validCnpj);
      }
      livePassCard?.classList.toggle('is-ready', done === 4);
    }

    regionChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        selectedRegion = chip.dataset.region || 'Toda Montes Claros';
        regionChips.forEach((c) => c.classList.toggle('is-selected', c === chip));
        syncLivePass();
      });
    });

    partnerCompanyInput?.addEventListener('input', syncLivePass);

    partnerCnpjInput?.addEventListener('input', () => {
      partnerCnpjInput.value = formatCnpjMask(partnerCnpjInput.value);
      const digits = partnerCnpjInput.value.replace(/\D/g, '');
      if (cnpjHint) {
        if (digits.length === 0) {
          cnpjHint.textContent = '14 DÍGITOS';
          cnpjHint.classList.remove('is-valid', 'is-invalid');
        } else if (digits.length < 14) {
          cnpjHint.textContent = `${digits.length}/14`;
          cnpjHint.classList.remove('is-valid', 'is-invalid');
        } else if (isValidCnpj(digits)) {
          cnpjHint.textContent = 'VÁLIDO ✓';
          cnpjHint.classList.add('is-valid');
          cnpjHint.classList.remove('is-invalid');
        } else {
          cnpjHint.textContent = 'INVÁLIDO';
          cnpjHint.classList.add('is-invalid');
          cnpjHint.classList.remove('is-valid');
        }
      }
      syncLivePass();
    });

    partnerPhoneInput?.addEventListener('input', () => {
      partnerPhoneInput.value = formatPhoneMask(partnerPhoneInput.value);
    });

    partnerJustInput?.addEventListener('input', () => {
      if (justCountEl) justCountEl.textContent = String(partnerJustInput.value.length);
      syncLivePass();
    });

    partnerForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      partnerFeedback.textContent = '';
      partnerFeedback.classList.remove('is-error');

      const company_name = partnerCompanyInput.value.trim();
      const cnpj = partnerCnpjInput.value.trim();
      const phone = partnerPhoneInput?.value.trim() || '';
      const category_id = Number(partnerCatSelect.value || 0);
      const rawJust = partnerJustInput.value.trim();

      if (company_name.length < 3) {
        partnerFeedback.textContent = 'Informe a razão social ou nome da empresa.';
        partnerFeedback.classList.add('is-error');
        partnerCompanyInput.focus();
        return;
      }

      if (!isValidCnpj(cnpj)) {
        partnerFeedback.textContent = 'Informe um CNPJ/MEI válido (14 dígitos).';
        partnerFeedback.classList.add('is-error');
        partnerCnpjInput.focus();
        return;
      }

      if (!category_id) {
        partnerFeedback.textContent = 'Selecione o setor de atuação da sua empresa.';
        partnerFeedback.classList.add('is-error');
        return;
      }

      if (rawJust.length < 10) {
        partnerFeedback.textContent = 'Descreva brevemente o escopo técnico e a atuação da empresa.';
        partnerFeedback.classList.add('is-error');
        partnerJustInput.focus();
        return;
      }

      // Agrupa cobertura e WhatsApp de forma limpa no dossiê enviado ao backend
      const headerLines = [`Cobertura: ${selectedRegion}`];
      if (phone) headerLines.push(`WhatsApp: ${phone}`);
      const justification = `${headerLines.join(' · ')}\n${rawJust}`.slice(0, 2000);

      partnerSubmitBtn.disabled = true;
      if (partnerSubmitLabel) partnerSubmitLabel.textContent = 'PROTOCOLANDO DOSSIÊ…';

      try {
        await window.UrbsAPI.request('partners/request.php', {
          method: 'POST',
          body: { company_name, cnpj, category_id, justification },
        });
        showToast('Dossiê protocolado e enviado ao Administrador Master!');
        await loadDashboardData();
      } catch (err) {
        partnerFeedback.textContent = err.message || 'Não foi possível protocolar a solicitação.';
        partnerFeedback.classList.add('is-error');
      } finally {
        partnerSubmitBtn.disabled = false;
        if (partnerSubmitLabel) partnerSubmitLabel.textContent = 'PROTOCOLAR CREDENCIAMENTO';
      }
    });

    // ================= KPIS & LEDGER =================
    function renderKPIs() {
      const c = statsData?.counts || { total: 0, pending: 0, in_analysis: 0, in_progress: 0, resolved: 0, rejected: 0 };
      const fmt = (n) => String(n || 0).padStart(2, '0');
      const rate = c.total > 0 ? Math.round((c.resolved / c.total) * 100) : 0;

      document.getElementById('kpi-total').textContent = fmt(c.total);
      document.getElementById('kpi-pending').textContent = fmt(c.pending);
      document.getElementById('kpi-analysis').textContent = fmt(c.in_analysis);
      document.getElementById('kpi-progress').textContent = fmt(c.in_progress);
      document.getElementById('kpi-resolved').textContent = fmt(c.resolved);
      document.getElementById('kpi-rate-pill').textContent = `${rate}% RESOLVIDO`;

      const bar = document.getElementById('kpi-progress-bar');
      if (bar) bar.style.width = `${Math.max(rate, c.total > 0 ? 4 : 0)}%`;

      const occBadge = document.getElementById('tab-occ-badge');
      if (occBadge) occBadge.textContent = String(occurrences.length);
    }

    function canDispatchOccurrence(occ) {
      if (!currentUser) return false;
      if (currentUser.role === 'master') return true;
      if (currentUser.role === 'resolver') {
        return currentUser.category_id !== null && Number(currentUser.category_id) === Number(occ.category_id);
      }
      return false;
    }

    function renderOccurrences() {
      if (!occListEl) return;
      const q = normalizeText(occSearchTerm);

      const filtered = occurrences.filter((o) => {
        if (occStatusFilter && o.status !== occStatusFilter) return false;
        if (occCategoryFilter && String(o.category_id) !== String(occCategoryFilter)) return false;
        if (q) {
          const hay = normalizeText(`${o.protocol} ${o.title} ${o.description} ${o.address} ${o.category_name} ${o.user_name}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      lastFilteredOccurrences = filtered;

      occListEl.replaceChildren();

      if (!filtered.length) {
        const isCitizenEmpty = currentUser?.role === 'citizen' && occurrences.length === 0;
        occListEl.innerHTML = `
          <div class="empty-block">
            <strong>${isCitizenEmpty ? 'Você ainda não registrou ocorrências' : 'Nenhum registro encontrado neste filtro'}</strong>
            <p>${isCitizenEmpty
              ? 'Use "Nova ocorrência" no topo para colaborar com o mapa de Montes Claros.'
              : 'Limpe os filtros ou troque o estágio selecionado para ver outros chamados.'}</p>
          </div>
        `;
        return;
      }

      filtered.forEach((occ) => {
        const meta = STATUS_META[occ.status] || STATUS_META.pending;
        const dispatchable = canDispatchOccurrence(occ);

        const row = document.createElement('article');
        row.className = `occ-row${occ.photo_url ? '' : ' no-thumb'}`;
        row.style.setProperty('--st-color', meta.color);

        row.innerHTML = `
          <div class="or-proto">
            <strong>#${escapeHtml(occ.protocol)}</strong>
            <time>${escapeHtml(formatDateTime(occ.created_at))}</time>
          </div>

          ${occ.photo_url ? `<div class="or-thumb"><img src="${escapeHtml(occ.photo_url)}" alt="${escapeHtml(occ.title)}" loading="lazy" /></div>` : ''}

          <div class="or-main">
            <h3>${escapeHtml(occ.title)}</h3>
            <p>${escapeHtml(occ.address)} — ${escapeHtml(occ.description)}</p>
          </div>

          <div class="or-meta">
            <span class="or-status"><i></i>${escapeHtml(meta.label)}</span>
            <span class="or-cat">${escapeHtml(occ.category_name)}</span>
          </div>

          <div class="or-actions">
            <a href="mapa.html?ocorrencia=${encodeURIComponent(occ.id)}" class="orc-btn">MAPA ↗</a>
            ${dispatchable ? `<button type="button" class="orc-btn is-primary" data-dispatch-id="${occ.id}">DESPACHAR</button>` : ''}
          </div>
        `;

        row.querySelector('[data-dispatch-id]')?.addEventListener('click', () => openDispatchDrawer(occ));
        occListEl.append(row);
      });
    }

    // ================= ANALÍTICA =================
    function renderAnalytics() {
      if (!statsData) return;
      const c = statsData.counts || {};
      const total = Math.max(c.total || 0, 1);
      const rate = c.total > 0 ? Math.round((c.resolved / c.total) * 100) : 0;

      const gaugeCircle = document.getElementById('gauge-circle');
      const gaugePercent = document.getElementById('gauge-percent');
      const circumference = 2 * Math.PI * 50;
      if (gaugePercent) gaugePercent.textContent = `${rate}%`;
      if (gaugeCircle) {
        const offset = circumference - (rate / 100) * circumference;
        requestAnimationFrame(() => { gaugeCircle.style.strokeDashoffset = String(offset.toFixed(2)); });
      }

      const scopeTag = document.getElementById('analytics-scope-tag');
      if (scopeTag) scopeTag.textContent = statsData.scope === 'company_category' ? 'SETOR DA EMPRESA' : 'MONTES CLAROS · GLOBAL';

      const statusBarsEl = document.getElementById('analytics-status-bars');
      if (statusBarsEl) {
        statusBarsEl.replaceChildren();
        Object.entries(STATUS_META).forEach(([key, meta]) => {
          const val = c[key] || 0;
          const pct = c.total > 0 ? Math.round((val / total) * 100) : 0;
          const row = document.createElement('div');
          row.className = 'bar-row';
          row.innerHTML = `
            <div class="bar-row__meta"><span>${escapeHtml(meta.label)}</span><strong>${val} (${pct}%)</strong></div>
            <div class="bar-track"><div class="bar-fill" style="--bar-color:${meta.color}; width:${pct}%"></div></div>
          `;
          statusBarsEl.append(row);
        });
      }

      const catBarsEl = document.getElementById('analytics-category-bars');
      if (catBarsEl) {
        catBarsEl.replaceChildren();
        const rows = Array.isArray(statsData.by_category) ? statsData.by_category : [];
        const maxCat = Math.max(...rows.map((r) => Number(r.total || 0)), 1);
        if (!rows.length) {
          catBarsEl.innerHTML = `<p style="color:var(--muted);font-size:13px;">Sem dados de categoria disponíveis.</p>`;
          return;
        }
        rows.forEach((item) => {
          const val = Number(item.total || 0);
          const pct = Math.round((val / maxCat) * 100);
          const row = document.createElement('div');
          row.className = 'bar-row';
          row.innerHTML = `
            <div class="bar-row__meta"><span>${escapeHtml(item.category_name)}</span><strong>${val} ${val === 1 ? 'chamado' : 'chamados'}</strong></div>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
          `;
          catBarsEl.append(row);
        });
      }
    }

    // ================= MESA DO MASTER COM RECUSA FUNDAMENTADA =================
    function renderPartnerRequests() {
      if (!partnerListEl) return;

      const countPending = partnerRequests.filter((p) => p.status === 'pending').length;
      const countApproved = partnerRequests.filter((p) => p.status === 'approved').length;
      const countRejected = partnerRequests.filter((p) => p.status === 'rejected').length;

      document.getElementById('pcount-pending').textContent = String(countPending);
      document.getElementById('pcount-approved').textContent = String(countApproved);
      document.getElementById('pcount-rejected').textContent = String(countRejected);
      document.getElementById('pcount-all').textContent = String(partnerRequests.length);

      const tabBadge = document.getElementById('tab-partners-badge');
      if (tabBadge) {
        tabBadge.textContent = String(countPending);
        tabBadge.hidden = countPending === 0;
      }

      const list = partnerStatusFilter === 'all'
        ? partnerRequests
        : partnerRequests.filter((p) => p.status === partnerStatusFilter);

      partnerListEl.replaceChildren();

      if (!list.length) {
        partnerListEl.innerHTML = `
          <div class="empty-block">
            <strong>Nenhuma solicitação nesta aba</strong>
            <p>Novos pedidos de credenciamento enviados por empresas aparecerão aqui.</p>
          </div>
        `;
        return;
      }

      const statusLabels = { pending: 'Pendente', approved: 'Aprovada', rejected: 'Recusada' };

      list.forEach((req) => {
        const card = document.createElement('article');
        card.className = `partner-card is-${req.status}`;

        card.innerHTML = `
          <div class="pc-head">
            <span class="pc-cat">${escapeHtml(req.category_name)}</span>
            <span class="pc-status is-${req.status}">${escapeHtml(statusLabels[req.status] || req.status)}</span>
          </div>

          <div class="pc-title">
            <h3>${escapeHtml(req.company_name)}</h3>
            <span class="pc-cnpj">CNPJ/MEI · ${escapeHtml(req.cnpj)}</span>
          </div>

          <blockquote class="pc-quote">${escapeHtml(req.justification || 'Sem justificativa adicional informada.')}</blockquote>

          ${req.review_note ? `
            <div class="pc-review-note is-${req.status}">
              <small>PARECER DO MASTER ${req.reviewed_at ? `· ${escapeHtml(formatDateTime(req.reviewed_at))}` : ''}</small>
              ${escapeHtml(req.review_note)}
            </div>
          ` : ''}

          <div class="pc-applicant">
            <span>SOLICITANTE · ${escapeHtml(req.user_name)} (${escapeHtml(req.user_email)})</span>
            <time>${escapeHtml(formatDateTime(req.created_at))}</time>
          </div>

          ${req.status === 'pending' ? `
            <div class="pc-actions">
              <button type="button" class="pc-btn pc-btn--reject" data-open-reject>RECUSAR COM MOTIVO</button>
              <button type="button" class="pc-btn pc-btn--approve" data-approve>APROVAR &amp; PROMOVER ✓</button>
            </div>
            <div class="pc-reject-box" hidden>
              <label>MOTIVO DA RECUSA (SERÁ EXIBIDO AO SOLICITANTE)</label>
              <div class="reject-presets">
                ${REJECT_PRESETS.map((txt) => `<button type="button" data-preset="${escapeHtml(txt)}">${escapeHtml(txt.slice(0, 34))}…</button>`).join('')}
              </div>
              <textarea rows="2" maxlength="500" placeholder="Explique o motivo da recusa ou o que precisa ser corrigido..."></textarea>
              <div class="pc-reject-actions">
                <button type="button" class="pc-btn pc-btn--reject" data-cancel-reject>CANCELAR</button>
                <button type="button" class="pc-btn pc-btn--reject" data-confirm-reject style="background:#be123c;color:#fff;border-color:#fb7185;">CONFIRMAR RECUSA E NOTIFICAR</button>
              </div>
            </div>
          ` : ''}
        `;

        if (req.status === 'pending') {
          const actionsRow = card.querySelector('.pc-actions');
          const approveBtn = card.querySelector('[data-approve]');
          const openRejectBtn = card.querySelector('[data-open-reject]');
          const rejectBox = card.querySelector('.pc-reject-box');
          const rejectTextarea = rejectBox.querySelector('textarea');
          const cancelRejectBtn = rejectBox.querySelector('[data-cancel-reject]');
          const confirmRejectBtn = rejectBox.querySelector('[data-confirm-reject]');

          approveBtn.addEventListener('click', async () => {
            if (approveBtn.dataset.armed !== '1') {
              approveBtn.dataset.armed = '1';
              approveBtn.textContent = 'CONFIRMAR PROMOÇÃO?';
              window.setTimeout(() => {
                if (approveBtn.dataset.armed === '1' && !approveBtn.disabled) {
                  delete approveBtn.dataset.armed;
                  approveBtn.textContent = 'APROVAR & PROMOVER ✓';
                }
              }, 4000);
              return;
            }
            approveBtn.disabled = true;
            openRejectBtn.disabled = true;
            approveBtn.textContent = 'PROMOVENDO…';
            await submitPartnerDecision(req.id, 'approve', '');
          });

          openRejectBtn.addEventListener('click', () => {
            actionsRow.hidden = true;
            rejectBox.hidden = false;
            rejectTextarea.focus();
          });

          cancelRejectBtn.addEventListener('click', () => {
            rejectBox.hidden = true;
            actionsRow.hidden = false;
          });

          rejectBox.querySelectorAll('[data-preset]').forEach((chip) => {
            chip.addEventListener('click', () => {
              rejectTextarea.value = chip.dataset.preset || '';
              rejectTextarea.focus();
            });
          });

          confirmRejectBtn.addEventListener('click', async () => {
            const note = rejectTextarea.value.trim();
            if (note.length < 5) {
              showToast('Escreva um motivo (mín. 5 caracteres) para notificar o solicitante.');
              rejectTextarea.focus();
              return;
            }
            confirmRejectBtn.disabled = true;
            cancelRejectBtn.disabled = true;
            confirmRejectBtn.textContent = 'ENVIANDO PARECER…';
            await submitPartnerDecision(req.id, 'reject', note);
          });
        }

        partnerListEl.append(card);
      });
    }

    async function submitPartnerDecision(request_id, action, review_note) {
      try {
        const res = await window.UrbsAPI.request('partners/manage.php', {
          method: 'POST',
          body: { request_id, action, review_note },
        });
        showToast(res.message || 'Decisão registrada com sucesso.');
        await loadDashboardData();
      } catch (err) {
        showToast(err.message || 'Erro ao processar solicitação.');
        renderPartnerRequests();
      }
    }

    // ================= GAVETA DE DESPACHO TÉCNICO =================
    async function openDispatchDrawer(occ) {
      activeDispatchOcc = occ;
      const meta = STATUS_META[occ.status] || STATUS_META.pending;

      document.getElementById('dispatch-protocol').textContent = `#${occ.protocol}`;
      const stEl = document.getElementById('dispatch-status');
      stEl.textContent = meta.label;
      stEl.style.setProperty('--st-color', meta.color);

      document.getElementById('dispatch-category').textContent = occ.category_name;
      document.getElementById('dispatch-map-link').href = `mapa.html?ocorrencia=${encodeURIComponent(occ.id)}`;
      document.getElementById('dispatch-title').textContent = occ.title;
      document.getElementById('dispatch-desc').textContent = occ.description;
      document.getElementById('dispatch-address').textContent = occ.address;
      document.getElementById('dispatch-author').textContent = `${occ.user_name} · ${formatDateTime(occ.created_at)}`;

      const mediaBox = document.getElementById('dispatch-media');
      const photoEl = document.getElementById('dispatch-photo');
      if (occ.photo_url && mediaBox && photoEl) {
        photoEl.src = occ.photo_url;
        mediaBox.hidden = false;
      } else if (mediaBox) {
        mediaBox.hidden = true;
      }

      document.getElementById('dispatch-status-select').value = occ.status;
      document.getElementById('dispatch-comment').value = '';
      if (dispatchFeedback) {
        dispatchFeedback.textContent = '';
        dispatchFeedback.classList.remove('is-error');
      }

      dispatchBackdrop.hidden = false;
      dispatchSheet.hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() => dispatchSheet.classList.add('is-open')));
      await loadDispatchHistory(occ.id);
    }

    async function loadDispatchHistory(occId) {
      const tlEl = document.getElementById('dispatch-timeline');
      const countEl = document.getElementById('dispatch-tl-count');
      if (!tlEl) return;
      tlEl.innerHTML = `<li class="dt-item"><p>Carregando histórico…</p></li>`;

      try {
        const res = await window.UrbsAPI.request(`occurrences/history.php?occurrence_id=${encodeURIComponent(occId)}`);
        const items = Array.isArray(res?.history) ? res.history : [];
        tlEl.replaceChildren();
        if (countEl) countEl.textContent = `${items.length} ${items.length === 1 ? 'ETAPA' : 'ETAPAS'}`;

        items.forEach((h) => {
          const meta = STATUS_META[h.new_status] || STATUS_META.pending;
          const actor = h.company_name ? `${h.changed_by} · ${h.company_name}` : (h.changed_by || 'Sistema URBS');
          const li = document.createElement('li');
          li.className = 'dt-item';
          li.innerHTML = `
            <span class="dt-node" aria-hidden="true"></span>
            <div class="dt-meta"><strong>${escapeHtml(meta.label)}</strong><time>${escapeHtml(formatDateTime(h.created_at))}</time></div>
            <p>${escapeHtml(h.comment || 'Atualização registrada.')}</p>
            <span class="dt-actor">${escapeHtml(actor)}</span>
          `;
          tlEl.append(li);
        });
      } catch (_) {
        tlEl.innerHTML = `<li class="dt-item"><p>Não foi possível carregar o histórico.</p></li>`;
      }
    }

    function closeDispatchDrawer() {
      if (!dispatchSheet || dispatchSheet.hidden) return;
      activeDispatchOcc = null;
      dispatchSheet.classList.remove('is-open');
      dispatchBackdrop.hidden = true;
      window.setTimeout(() => { if (!dispatchSheet.classList.contains('is-open')) dispatchSheet.hidden = true; }, 420);
    }

    dispatchCloseBtn?.addEventListener('click', closeDispatchDrawer);
    dispatchBackdrop?.addEventListener('click', closeDispatchDrawer);

    dispatchForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!activeDispatchOcc) return;

      const status = document.getElementById('dispatch-status-select').value;
      const comment = document.getElementById('dispatch-comment').value.trim();
      if (!comment) {
        dispatchFeedback.textContent = 'Informe um parecer para gravar na linha do tempo.';
        dispatchFeedback.classList.add('is-error');
        return;
      }

      dispatchSubmitBtn.disabled = true;
      dispatchFeedback.classList.remove('is-error');
      dispatchFeedback.textContent = 'Gravando no banco de dados…';

      try {
        await window.UrbsAPI.request('occurrences/update_status.php', {
          method: 'POST',
          body: { occurrence_id: activeDispatchOcc.id, status, comment },
        });
        const occId = activeDispatchOcc.id;
        await loadDashboardData();
        const refreshed = occurrences.find((o) => o.id === occId);
        if (refreshed) await openDispatchDrawer(refreshed);
        dispatchFeedback.textContent = 'Despacho carimbado na linha do tempo.';
        showToast(`Ocorrência #${activeDispatchOcc?.protocol || ''} atualizada.`);
      } catch (err) {
        dispatchFeedback.textContent = err.message || 'Erro ao atualizar status.';
        dispatchFeedback.classList.add('is-error');
      } finally {
        dispatchSubmitBtn.disabled = false;
      }
    });

    // ================= FILTROS & ATALHOS =================
    occSearchInput?.addEventListener('input', () => { occSearchTerm = occSearchInput.value.trim(); renderOccurrences(); });
    occCatFilter?.addEventListener('change', () => { occCategoryFilter = occCatFilter.value; renderOccurrences(); });

    occStatusBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        occStatusFilter = btn.dataset.occStatus || '';
        occStatusBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        renderOccurrences();
      });
    });

    partnerFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        partnerStatusFilter = btn.dataset.partnerFilter || 'pending';
        partnerFilterBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        renderPartnerRequests();
      });
    });

    refreshBtn?.addEventListener('click', async () => {
      refreshBtn.classList.add('is-spinning');
      await loadDashboardData();
      window.setTimeout(() => refreshBtn.classList.remove('is-spinning'), 460);
      showToast('Indicadores sincronizados com o banco.');
    });

    exportCsvBtn?.addEventListener('click', () => {
      if (!lastFilteredOccurrences.length) {
        showToast('Nenhuma ocorrência neste filtro para exportar.');
        return;
      }

      const headers = ['Protocolo', 'Status', 'Categoria', 'Titulo', 'Endereco', 'Autor', 'Data'];
      const esc = (v) => `"${String(v || '').replaceAll('"', '""')}"`;
      const rows = lastFilteredOccurrences.map((o) => [
        `#${o.protocol}`,
        STATUS_META[o.status]?.label || o.status,
        o.category_name,
        o.title,
        o.address,
        o.user_name,
        formatDateTime(o.created_at),
      ].map(esc).join(';'));

      const csv = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `urbs-ocorrencias-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`${lastFilteredOccurrences.length} registro(s) exportado(s) em CSV.`);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && dispatchSheet && !dispatchSheet.hidden) closeDispatchDrawer();
    });

    // ================= CONFIGURAÇÃO POR PERFIL =================
    function configureWorkspaceForRole(user) {
      if (exportCsvBtn) exportCsvBtn.hidden = user.role === 'citizen';
      const roleMeta = ROLE_META[user.role] || ROLE_META.citizen;
      const firstName = String(user.name || 'usuário').trim().split(/\s+/)[0];

      const roleBadge = document.getElementById('user-role-badge');
      roleBadge.textContent = roleMeta.label;
      roleBadge.className = `role-badge ${roleMeta.cls}`.trim();

      const scopeBadge = document.getElementById('user-scope-badge');
      const headerScope = document.getElementById('header-scope-label');
      const greetingEl = document.getElementById('hero-greeting');
      const subtitleEl = document.getElementById('hero-subtitle');

      const tabPartnersBtn = document.getElementById('tab-btn-partners');
      const tabAnalyticsBtn = document.getElementById('tab-btn-analytics');
      const tabApplyBtn = document.getElementById('tab-btn-apply');

      if (user.role === 'master') {
        scopeBadge.textContent = 'MONTES CLAROS · VISÃO GLOBAL';
        headerScope.textContent = 'ADMIN MASTER · GESTÃO TERRITORIAL';
        greetingEl.innerHTML = `Central Master, <em>${escapeHtml(firstName)}.</em>`;
        subtitleEl.textContent = 'Aprove ou recuse empresas com parecer fundamentado, monitore Montes Claros e despache ocorrências.';

        tabPartnersBtn.hidden = false;
        tabAnalyticsBtn.hidden = false;
        tabApplyBtn.hidden = true;
        document.getElementById('tab-occ-num').textContent = '02';
        document.getElementById('tab-occ-label').textContent = 'TODAS AS OCORRÊNCIAS';
        document.getElementById('tab-analytics-num').textContent = '03';
        document.getElementById('occ-section-title').innerHTML = 'Gestão global de <em>ocorrências.</em>';
        switchTab('partners');
      } else if (user.role === 'resolver') {
        const companyLabel = user.company_name || 'Empresa Parceira';
        scopeBadge.textContent = companyLabel.toUpperCase();
        headerScope.textContent = `EMPRESA PARCEIRA · ${companyLabel.toUpperCase()}`;
        greetingEl.innerHTML = `Operação <em>${escapeHtml(companyLabel)}.</em>`;
        subtitleEl.textContent = 'Acompanhe os indicadores do seu setor e carimbe vistorias e soluções diretamente na linha do tempo.';

        tabPartnersBtn.hidden = true;
        tabAnalyticsBtn.hidden = false;
        tabApplyBtn.hidden = true;
        document.getElementById('tab-occ-num').textContent = '01';
        document.getElementById('tab-occ-label').textContent = 'FILA DA EMPRESA';
        document.getElementById('tab-analytics-num').textContent = '02';
        document.getElementById('occ-section-title').innerHTML = 'Fila operacional do <em>setor.</em>';
        document.getElementById('kpi-total-foot').textContent = 'Na sua categoria';
        if (occCatFilterWrap) occCatFilterWrap.hidden = true;
        if (user.category_id === null) document.getElementById('resolver-no-cat-banner').hidden = false;
        switchTab('occurrences');
      } else {
        scopeBadge.textContent = 'MEUS REGISTROS · MONTES CLAROS';
        headerScope.textContent = 'PAINEL CIDADÃO · MONTES CLAROS';
        greetingEl.innerHTML = `Olá, <em>${escapeHtml(firstName)}.</em>`;
        subtitleEl.textContent = 'Acompanhe o progresso das suas contribuições ou monte o dossiê da sua empresa para atuar como solucionadora.';

        tabPartnersBtn.hidden = true;
        tabAnalyticsBtn.hidden = true;
        tabApplyBtn.hidden = false;
        document.getElementById('tab-occ-num').textContent = '01';
        document.getElementById('tab-occ-label').textContent = 'MINHAS OCORRÊNCIAS';
        document.getElementById('occ-section-title').innerHTML = 'Suas contribuições no <em>território.</em>';
        document.getElementById('occ-section-sub').textContent = 'Clique em "Mapa ↗" para abrir o dossiê completo, editar (se pendente) ou ver a linha do tempo.';
        document.getElementById('kpi-total-label').textContent = 'MEUS REGISTROS';
        document.getElementById('kpi-total-foot').textContent = 'Enviados por você';

        const urlTab = new URLSearchParams(window.location.search).get('aba');
        switchTab(urlTab === 'parceria' ? 'apply' : 'occurrences');
      }
    }

    // ================= BOOTSTRAP =================
    try {
      if (!window.UrbsAPI) throw new Error('API não carregada.');
      const session = await window.UrbsAPI.session();
      loadingEl.hidden = true;

      if (!session?.authenticated || !session.user) {
        authGateEl.hidden = false;
        finishBoot();
        return;
      }

      currentUser = session.user;
      configureWorkspaceForRole(currentUser);
      workspaceEl.hidden = false;
      await loadDashboardData();
      syncLivePass();
      finishBoot();
    } catch (_) {
      loadingEl.innerHTML = `<p>Não foi possível conectar ao servidor. Confira se o Apache e o MySQL estão ativos no XAMPP.</p>`;
      finishBoot();
    }
  });
})();
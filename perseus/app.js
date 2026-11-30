(function () {
  'use strict';

  const DEFAULT_GATEWAY = 'https://perseus-admin-gateway.theperipetycompany.workers.dev';
  const STORAGE_TOKEN = 'perseus_session_token';
  const STORAGE_GATEWAY = 'perseus_gateway_url';
  const TABS = ['change-guard', 'limit-guard', 'cra-switch', 'nhi-as-code', 'fusepin', 'blastdrum'];

  const state = {
    activeTab: resolveInitialTab(),
    session: null,
    portfolio: null,
    tabData: Object.create(null),
    nhiPage: 1,
    forgeProbes: Object.create(null),
    mintedKeys: Object.create(null),
    explainerCollapsed: Object.create(null),
    explainerTheater: Object.create(null),
  };

  const EXPLAINER_CONFIG = Object.freeze({
    'change-guard': {
      path: './explainers/change-guard.html',
      title: 'Change Guard · Interactive Explainer',
      tagline: 'Audit-grade Jira Cloud change evidence · 6 deterministic controls, Forge SQL & Marketplace economics',
    },
    'limit-guard': {
      path: './explainers/limit-guard.html',
      title: 'Limit Guard · Interactive Explainer',
      tagline: 'Real-time Jira Cloud configuration guardrails · 11 enforced limits, zero egress & Cloud pricing',
    },
    'cra-switch': {
      path: './explainers/cra-switch.html',
      title: 'CRA Switch · Interactive Explainer',
      tagline: 'EU Cyber Resilience Act Article 14 compliance rail · KEV/EUVD telemetry, 10-year WORM & ARR engine',
    },
    'nhi-as-code': {
      path: './explainers/nhi-as-code.html',
      title: 'NHI As Code · Interactive Explainer',
      tagline: 'Zero-secret CI/CD non-human identity governance · Auto-OIDC PRs, Ed25519 audit chain & SaaS scale',
    },
    fusepin: {
      path: './explainers/fusepin.html',
      title: 'Fusepin · Interactive Explainer',
      tagline: 'Agentic CI/CD & repo-config adversarial detonation · 10 synthetic drills, 3 safety oracles & SaaS tiers',
    },
    blastdrum: {
      path: './explainers/blastdrum.html',
      title: 'Blastdrum · Interactive Explainer',
      tagline: 'Offline n8n & Dify visual workflow lethal-trifecta detonation · 6 AST/DAG engines & SaaS tiers',
    },
  });

  // -------------------------------------------------------------------------
  // Safe DOM Helpers (zero innerHTML with untrusted data)
  // -------------------------------------------------------------------------

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'className') node.className = String(v);
        else if (k === 'text') node.textContent = String(v);
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k.startsWith('on') && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (k === 'checked' || k === 'disabled' || k === 'required' || k === 'selected') {
          node[k] = Boolean(v);
        } else if (k === 'value') {
          node.value = String(v);
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    if (children !== undefined && children !== null) {
      appendChildren(node, children);
    }
    return node;
  }

  function appendChildren(parent, children) {
    if (Array.isArray(children)) {
      for (const c of children) appendChildren(parent, c);
    } else if (children instanceof Node) {
      parent.appendChild(children);
    } else if (children !== undefined && children !== null && children !== false) {
      parent.appendChild(document.createTextNode(String(children)));
    }
  }

  function clearEl(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function safeHref(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return null;
  }

  function extLink(label, url, className) {
    const href = safeHref(url);
    if (!href) return el('span', { className: 'subtle', text: label });
    return el('a', {
      href,
      target: '_blank',
      rel: 'noopener noreferrer',
      className: className || '',
      text: label,
    });
  }

  function pill(text, tone, withDot) {
    const cls = tone ? `pill pill-${tone}` : 'pill';
    const children = [];
    if (withDot && tone) {
      children.push(el('span', { className: `dot dot-${tone}` }));
    }
    children.push(String(text));
    return el('span', { className: cls }, children);
  }

  function formatUsd(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '$0';
    return '$' + (n % 1 === 0 ? n.toLocaleString('en-US') : n.toFixed(2));
  }

  function formatCents(cents, currency) {
    if (cents === undefined || cents === null || !Number.isFinite(Number(cents))) return '—';
    const cur = String(currency || 'USD').toUpperCase();
    const val = (Number(cents) / 100).toFixed(2);
    if (cur === 'USD' || cur === 'USDC') return `$${val}${cur === 'USDC' ? ' USDC' : ''}`;
    return `${val} ${cur}`;
  }

  function shortTime(iso) {
    if (!iso) return '—';
    return String(iso).replace('T', ' ').slice(0, 19) + 'Z';
  }

  function copyWithFeedback(text, buttonEl) {
    if (!navigator.clipboard || !navigator.clipboard.writeText) return;
    const orig = buttonEl.getAttribute('data-orig') || buttonEl.textContent || 'Copy';
    buttonEl.setAttribute('data-orig', orig);
    navigator.clipboard.writeText(String(text || '')).then(function () {
      buttonEl.textContent = 'Copied';
      window.setTimeout(function () {
        buttonEl.textContent = orig;
      }, 1500);
    }).catch(function () {});
  }

  function buildTable(headers, rows, emptyText) {
    const theadRow = el('tr', null, headers.map((h) => el('th', { text: h })));
    const tbody = el('tbody');
    if (!rows || rows.length === 0) {
      tbody.appendChild(
        el('tr', null, el('td', { colspan: headers.length, className: 'subtle', text: emptyText || 'No records yet.' })),
      );
    } else {
      for (const r of rows) {
        const tr = el('tr');
        for (const cell of r) {
          if (cell instanceof Node && cell.nodeName === 'TD') {
            tr.appendChild(cell);
          } else {
            tr.appendChild(el('td', null, cell));
          }
        }
        tbody.appendChild(tr);
      }
    }
    return el('div', { className: 'table-wrap' }, el('table', null, [el('thead', null, theadRow), tbody]));
  }

  function buildSectionPanel(title, subtitle, rightNode, bodyNodes) {
    return el('article', { className: 'panel' }, [
      el('div', { className: 'section-top' }, [
        el('div', null, [
          el('h2', { text: title }),
          subtitle ? el('div', { className: 'subtle', text: subtitle }) : null,
        ]),
        rightNode || null,
      ]),
      ...(Array.isArray(bodyNodes) ? bodyNodes : [bodyNodes]),
    ]);
  }

  function buildKpiCard(label, value, valueClass, subText, extraNode) {
    return el('article', { className: 'card' }, [
      el('div', { className: 'kpi-label', text: label }),
      el('div', { className: `kpi-value ${valueClass || ''}`.trim(), text: String(value) }),
      subText ? el('div', { className: 'kpi-sub mono', text: subText }) : null,
      extraNode || null,
    ]);
  }

  function buildProgressTrack(pct) {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    return el('div', { className: 'progress-track', role: 'progressbar', 'aria-valuenow': clamped, 'aria-valuemin': 0, 'aria-valuemax': 100 }, [
      el('div', { className: 'progress-fill', style: { width: `${clamped}%` } }),
    ]);
  }

  function buildChecklistPanel(title, subtitle, items, onToggle) {
    const doneCount = items.filter((i) => i.done).length;
    const progressBadge = pill(`${doneCount} / ${items.length} Done`, 'emerald');
    const banner = el('div', { className: 'ops-banner hidden' });

    const list = el('ul', { className: 'checklist-list' });
    for (const item of items) {
      const statusSpan = el('span', { className: 'mono subtle', text: item.updatedAt ? 'Saved' : '' });
      const checkbox = el('input', {
        type: 'checkbox',
        className: 'checklist-checkbox',
        checked: Boolean(item.done),
        'aria-label': item.title,
      });
      const li = el('li', { className: `checklist-item${item.done ? ' is-done' : ''}` }, [
        checkbox,
        el('div', { style: { flex: '1', minWidth: '0' } }, [
          el('div', { className: 'row-actions' }, [
            el('span', { className: 'checklist-title', text: item.title }),
            categoryPill(item.category),
            statusSpan,
          ]),
          item.description
            ? el('div', { className: 'muted', style: { marginTop: '0.2rem', fontSize: '0.81rem' }, text: item.description })
            : null,
          item.note
            ? el('div', { className: 'subtle mono', style: { marginTop: '0.2rem' }, text: `Note: ${item.note}` })
            : null,
          item.actionUrl
            ? el('div', { style: { marginTop: '0.28rem' } }, [
                extLink('Open Action ↗', item.actionUrl, 'mono'),
              ])
            : null,
        ]),
      ]);

      checkbox.addEventListener('change', async function () {
        const nextDone = Boolean(checkbox.checked);
        checkbox.disabled = true;
        li.classList.toggle('is-done', nextDone);
        statusSpan.textContent = 'Saving...';
        try {
          await onToggle(item.id, nextDone);
          item.done = nextDone;
          statusSpan.textContent = 'Saved';
          const newDone = items.filter((x) => x.done).length;
          progressBadge.textContent = `${newDone} / ${items.length} Done`;
          banner.className = 'ops-banner hidden';
        } catch (err) {
          checkbox.checked = !nextDone;
          li.classList.toggle('is-done', !nextDone);
          statusSpan.textContent = 'Failed';
          banner.textContent = 'Save failed: ' + (err.message || String(err));
          banner.className = 'ops-banner ops-banner-err';
        } finally {
          checkbox.disabled = false;
        }
      });

      list.appendChild(li);
    }

    return buildSectionPanel(title, subtitle, progressBadge, [banner, list]);
  }

  function categoryPill(cat) {
    if (cat === 'launch') return pill('launch', 'emerald');
    if (cat === 'billing') return pill('billing', 'cyan');
    if (cat === 'security') return pill('security', 'amber');
    return pill(cat || 'growth');
  }

  function buildMilestonesAndLinksPanel(title, subtitle, rightPill, milestones, links) {
    const grid = el(
      'div',
      { className: 'milestone-grid' },
      milestones.map((m) =>
        el('div', { className: `milestone-card${m.reached ? ' reached' : ''}` }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.45rem' } }, [
            el('strong', { style: { fontSize: '0.85rem' }, text: m.title }),
            pill(m.badge, m.reached ? 'emerald' : ''),
          ]),
          el('p', { className: 'subtle', style: { margin: '0.35rem 0 0' }, text: m.detail }),
        ]),
      ),
    );

    const linksWrap = el('div', { className: 'divider-top' }, [
      el('div', { className: 'kpi-label', style: { marginBottom: '0.55rem' }, text: 'Quick Operator Links' }),
      el(
        'div',
        { className: 'ops-links' },
        links.map((l) => extLink(`${l.label} ↗`, l.href, 'btn btn-sm')),
      ),
    ]);

    return buildSectionPanel(title, subtitle, rightPill, [grid, linksWrap]);
  }

  function buildExplainerCinemaPanel(appId, title, tagline) {
    const cfg = Object.prototype.hasOwnProperty.call(EXPLAINER_CONFIG, appId)
      ? EXPLAINER_CONFIG[appId]
      : null;
    if (!cfg) return el('div', { className: 'hidden' });

    const resolvedTitle = title || cfg.title;
    const resolvedTagline = tagline || cfg.tagline;
    const explainerPath = cfg.path;
    const frameId = `explainer-frame-wrap-${appId}`;

    let collapsed = state.explainerCollapsed[appId] !== false;
    let theater = !collapsed && Boolean(state.explainerTheater[appId]);

    const iframe = el('iframe', {
      className: 'explainer-iframe',
      title: `${resolvedTitle} — Interactive HTML Explainer Video`,
      sandbox: 'allow-scripts allow-same-origin',
      allow: 'fullscreen',
      allowfullscreen: '',
      referrerpolicy: 'no-referrer',
    });
    if (!collapsed) {
      iframe.src = explainerPath;
    }

    const frameWrap = el(
      'div',
      {
        id: frameId,
        className: `explainer-frame-wrap${collapsed ? ' hidden' : ''}`,
      },
      [iframe],
    );

    const panel = el('section', {
      className: `explainer-panel${theater ? ' is-theater' : ''}${collapsed ? ' is-collapsed' : ''}`,
      'data-explainer-app': appId,
      'aria-label': `${resolvedTitle} Cinema Deck`,
    });

    const theaterBtn = el('button', {
      type: 'button',
      className: 'btn btn-sm',
      text: theater ? 'Exit Theater' : 'Expand Theater',
      'aria-pressed': theater ? 'true' : 'false',
    });

    const openTabLink = el('a', {
      href: explainerPath,
      target: '_blank',
      rel: 'noopener noreferrer',
      className: 'btn btn-sm btn-cyan',
      text: 'Open in New Tab ↗',
    });

    const collapseBtn = el('button', {
      type: 'button',
      className: 'btn btn-sm btn-primary',
      text: collapsed ? 'Show Video' : 'Collapse Video',
      'aria-expanded': collapsed ? 'false' : 'true',
      'aria-controls': frameId,
    });

    function syncCinemaUi() {
      state.explainerCollapsed[appId] = collapsed;
      state.explainerTheater[appId] = theater;
      panel.classList.toggle('is-collapsed', collapsed);
      panel.classList.toggle('is-theater', theater && !collapsed);
      frameWrap.classList.toggle('hidden', collapsed);
      if (!collapsed) {
        if (iframe.getAttribute('src') !== explainerPath) {
          iframe.setAttribute('src', explainerPath);
        }
      } else if (iframe.hasAttribute('src')) {
        iframe.removeAttribute('src');
      }
      theaterBtn.textContent = theater && !collapsed ? 'Exit Theater' : 'Expand Theater';
      theaterBtn.setAttribute('aria-pressed', theater && !collapsed ? 'true' : 'false');
      collapseBtn.textContent = collapsed ? 'Show Video' : 'Collapse Video';
      collapseBtn.className = collapsed ? 'btn btn-sm btn-primary' : 'btn btn-sm';
      collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }

    theaterBtn.addEventListener('click', function () {
      if (collapsed) {
        collapsed = false;
        theater = true;
      } else {
        theater = !theater;
      }
      syncCinemaUi();
    });

    collapseBtn.addEventListener('click', function () {
      collapsed = !collapsed;
      if (collapsed) theater = false;
      syncCinemaUi();
    });

    const header = el('div', { className: 'explainer-header' }, [
      el('div', { className: 'explainer-meta' }, [
        el('div', { className: 'explainer-title-row' }, [
          el('h2', { text: resolvedTitle }),
          pill('Interactive HTML Explainer Video', 'emerald', true),
          pill('5 Scenes · Layman & Tech', 'cyan'),
        ]),
        el('div', { className: 'subtle', text: resolvedTagline }),
      ]),
      el('div', { className: 'explainer-controls' }, [
        theaterBtn,
        openTabLink,
        collapseBtn,
      ]),
    ]);

    panel.appendChild(header);
    panel.appendChild(frameWrap);
    return panel;
  }

  // -------------------------------------------------------------------------
  // Auth, Gateway Client & Routing
  // -------------------------------------------------------------------------

  function resolveInitialTab() {
    const raw = (window.location.hash || '').replace(/^#\/?/, '').trim().toLowerCase();
    return TABS.includes(raw) ? raw : 'change-guard';
  }

  function getGatewayUrl() {
    const isLocalHost =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (isLocalHost) {
      const saved = sessionStorage.getItem(STORAGE_GATEWAY);
      if (saved && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(saved)) {
        return saved.replace(/\/+$/, '');
      }
    }
    return DEFAULT_GATEWAY;
  }

  function getSessionToken() {
    return sessionStorage.getItem(STORAGE_TOKEN) || '';
  }

  function setGlobalBanner(msg, isError) {
    const b = document.getElementById('global-banner');
    if (!b) return;
    if (!msg) {
      b.className = 'ops-banner hidden';
      b.textContent = '';
      return;
    }
    b.textContent = msg;
    b.className = `ops-banner ${isError ? 'ops-banner-err' : 'ops-banner-ok'}`;
  }

  function setGateBanner(msg, isError) {
    const b = document.getElementById('gate-banner');
    if (!b) return;
    if (!msg) {
      b.className = 'ops-banner hidden';
      b.textContent = '';
      return;
    }
    b.textContent = msg;
    b.className = `ops-banner ${isError ? 'ops-banner-err' : 'ops-banner-ok'}`;
  }

  function lockConsole(reason, isErr) {
    sessionStorage.removeItem(STORAGE_TOKEN);
    state.session = null;
    state.portfolio = null;
    state.tabData = Object.create(null);
    document.getElementById('command-app').classList.add('hidden');
    document.getElementById('auth-gate').classList.remove('hidden');
    clearEl(document.getElementById('tab-viewport'));
    if (reason) setGateBanner(reason, Boolean(isErr));
  }

  async function apiFetch(path, options) {
    const token = getSessionToken();
    const headers = {
      accept: 'application/json',
      ...((options && options.headers) || {}),
    };
    if (token) headers.authorization = `Bearer ${token}`;
    if (options && options.body && !headers['content-type']) {
      headers['content-type'] = 'application/json';
    }

    const res = await fetch(`${getGatewayUrl()}${path}`, {
      method: (options && options.method) || 'GET',
      headers,
      body: options && options.body,
    });

    if (res.status === 401 && path !== '/api/auth/login') {
      lockConsole('Operator session expired or was revoked. Please authenticate again.', true);
      throw new Error('Unauthorized');
    }

    if (options && options.rawText) {
      const text = await res.text();
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return text;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || data.message || `Request failed (HTTP ${res.status})`);
    }
    return data;
  }

  async function downloadCsv(path, filename) {
    try {
      const csvText = await apiFetch(path, { method: 'GET', rawText: true });
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setGlobalBanner(`Downloaded ${filename}.`, false);
    } catch (err) {
      setGlobalBanner(`CSV download failed: ${err.message}`, true);
    }
  }

  // -------------------------------------------------------------------------
  // Portfolio Strip & Tab Management
  // -------------------------------------------------------------------------

  async function refreshPortfolio() {
    try {
      const data = await apiFetch('/api/portfolio');
      state.portfolio = data;
      document.getElementById('pf-mrr').textContent = formatUsd(data.combinedMrrUsd);
      document.getElementById('pf-arr').textContent = `ARR ${formatUsd(data.combinedArrUsd)} across 6 apps`;
      document.getElementById('pf-units').textContent = String(data.totalActiveUnits ?? 0);
      document.getElementById('pf-health').textContent = `${data.healthyApps} / ${data.totalApps}`;
      document.getElementById('pf-alerts').textContent = String(data.totalAlerts ?? 0);
      document.getElementById('pf-updated').textContent = `Snapshot: ${shortTime(data.generatedAt)}`;

      const statusPill = document.getElementById('global-status-pill');
      clearEl(statusPill);
      if (data.healthyApps === data.totalApps && data.totalAlerts === 0) {
        statusPill.className = 'pill pill-emerald';
        statusPill.appendChild(el('span', { className: 'dot dot-emerald' }));
        statusPill.appendChild(document.createTextNode('All 6 Systems Nominal'));
      } else if (data.healthyApps < data.totalApps) {
        statusPill.className = 'pill pill-amber';
        statusPill.appendChild(el('span', { className: 'dot dot-amber' }));
        statusPill.appendChild(document.createTextNode(`${data.healthyApps}/6 Nominal`));
      } else {
        statusPill.className = 'pill pill-crimson';
        statusPill.appendChild(el('span', { className: 'dot dot-crimson' }));
        statusPill.appendChild(document.createTextNode(`${data.totalAlerts} Active Alerts`));
      }

      for (const app of data.apps || []) {
        const dot = document.querySelector(`[data-tab-dot="${app.id}"]`);
        if (dot) {
          dot.className =
            app.status === 'nominal'
              ? 'dot dot-emerald'
              : app.status === 'attention'
                ? 'dot dot-crimson'
                : 'dot dot-amber';
        }
      }
    } catch (err) {
      if (err.message !== 'Unauthorized') {
        setGlobalBanner(`Portfolio rollup error: ${err.message}`, true);
      }
    }
  }

  function updateTabSelectionUi(tabId) {
    document.querySelectorAll('.app-tab').forEach((btn) => {
      const selected = btn.getAttribute('data-tab') === tabId;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
    });
  }

  async function selectTab(tabId, forceReload) {
    if (!TABS.includes(tabId)) tabId = 'change-guard';
    state.activeTab = tabId;
    if (window.location.hash !== `#${tabId}`) {
      window.history.replaceState(null, '', `#${tabId}`);
    }
    updateTabSelectionUi(tabId);
    await loadAndRenderActiveTab(Boolean(forceReload));
  }

  async function loadAndRenderActiveTab(forceReload) {
    const tab = state.activeTab;
    const viewport = document.getElementById('tab-viewport');
    clearEl(viewport);
    viewport.appendChild(
      el('div', { className: 'panel subtle mono', text: `Loading ${tab} control plane...` }),
    );

    try {
      let data = state.tabData[tab];
      if (!data || forceReload) {
        if (tab === 'nhi-as-code') {
          data = await apiFetch(`/api/apps/nhi-as-code/summary?page=${state.nhiPage}`);
        } else {
          data = await apiFetch(`/api/apps/${tab}/summary`);
        }
        state.tabData[tab] = data;
      }

      clearEl(viewport);
      if (tab === 'change-guard' || tab === 'limit-guard') {
        renderForgeTab(viewport, tab, data);
      } else if (tab === 'cra-switch') {
        renderCraSwitchTab(viewport, data);
      } else if (tab === 'nhi-as-code') {
        renderNhiAsCodeTab(viewport, data);
      } else if (tab === 'fusepin' || tab === 'blastdrum') {
        renderDetonationTab(viewport, tab, data);
      }
    } catch (err) {
      if (err.message === 'Unauthorized') return;
      clearEl(viewport);
      viewport.appendChild(
        el('article', { className: 'panel' }, [
          el('h2', { text: `Unable to load ${tab}` }),
          el('div', { className: 'ops-banner ops-banner-err', style: { marginTop: '0.75rem' }, text: err.message || String(err) }),
          el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            text: 'Retry',
            onClick: () => loadAndRenderActiveTab(true),
          }),
        ]),
      );
    }
  }

  // -------------------------------------------------------------------------
  // Tabs 1 & 2: Change Guard & Limit Guard (Atlassian Forge)
  // -------------------------------------------------------------------------

  function renderForgeTab(viewport, appId, data) {
    const p = data.profile;
    const m = data.metrics;
    const checklist = data.checklist || [];
    const mrrUsd = Number(m.mrr_cents || 0) / 100;
    const arrUsd = Number(m.arr_cents || 0) / 100;
    const actionBanner = el('div', { className: 'ops-banner hidden' });

    const syncBtn = el('button', {
      type: 'button',
      className: 'btn btn-cyan btn-sm',
      text: 'Sync Marketplace API',
      onClick: async () => {
        syncBtn.disabled = true;
        syncBtn.textContent = 'Syncing...';
        try {
          const res = await apiFetch(`/api/apps/${appId}/sync-marketplace`, { method: 'POST', body: '{}' });
          data.metrics = res.metrics;
          actionBanner.textContent = 'Synced live license metrics from Atlassian Marketplace Vendor API.';
          actionBanner.className = 'ops-banner ops-banner-ok';
          await refreshPortfolio();
          renderForgeTab(viewport, appId, data);
        } catch (err) {
          actionBanner.textContent = err.message || String(err);
          actionBanner.className = 'ops-banner ops-banner-err';
        } finally {
          syncBtn.disabled = false;
          syncBtn.textContent = 'Sync Marketplace API';
        }
      },
    });

    const probeBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      text: 'Probe Live Docs & Support',
      onClick: async () => {
        probeBtn.disabled = true;
        probeBtn.textContent = 'Probing...';
        try {
          const res = await apiFetch(`/api/apps/${appId}/probe`, { method: 'POST', body: '{}' });
          state.forgeProbes[appId] = res;
          renderForgeTab(viewport, appId, data);
        } catch (err) {
          actionBanner.textContent = `Probe failed: ${err.message}`;
          actionBanner.className = 'ops-banner ops-banner-err';
        } finally {
          probeBtn.disabled = false;
          probeBtn.textContent = 'Probe Live Docs & Support';
        }
      },
    });

    clearEl(viewport);
    viewport.appendChild(
      el('div', { className: 'app-hero' }, [
        el('div', null, [
          el('div', { className: 'row-actions', style: { marginBottom: '0.35rem' } }, [
            el('h1', { text: `${p.name} · Atlassian Forge Command` }),
            pill('Runs on Atlassian', 'emerald', true),
            pill(data.marketplaceApiConfigured ? 'MP API Connected' : 'Manual / Ledger Mode', data.marketplaceApiConfigured ? 'cyan' : 'amber'),
          ]),
          el('div', { className: 'muted', text: p.subtitle }),
          el('div', { className: 'subtle mono', style: { marginTop: '0.3rem' }, text: `${p.forgeAppId} · ${p.runtime}` }),
        ]),
        el('div', { className: 'app-hero-actions' }, [
          probeBtn,
          syncBtn,
          el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: 'Refresh',
            onClick: () => loadAndRenderActiveTab(true),
          }),
        ]),
      ]),
    );

    viewport.appendChild(actionBanner);

    // KPI Strip
    viewport.appendChild(
      el('section', { className: 'grid-4' }, [
        buildKpiCard(
          'Estimated MRR',
          formatUsd(mrrUsd),
          'kpi-emerald',
          `ARR ${formatUsd(arrUsd)} · Source: ${m.source || 'manual'}`,
        ),
        buildKpiCard(
          'Active Installations',
          m.active_installs,
          'kpi-cyan',
          `${m.evaluations} active evals · ${m.paid_licenses} paid licenses`,
        ),
        buildKpiCard(
          'Marketplace Rating',
          m.marketplace_rating !== null && m.marketplace_rating !== undefined ? `${m.marketplace_rating} / 4.0` : 'Pending',
          'kpi-amber',
          `${m.review_count || 0} Marketplace review(s)`,
        ),
        buildKpiCard(
          'Forge Release & Support',
          `v${m.forge_version || '1.0.0'}`,
          m.support_open_tickets > 0 ? 'kpi-amber' : '',
          `${m.support_open_tickets || 0} open support ticket(s) · ${p.retentionDays}d retention`,
        ),
      ]),
    );

    // Editable KPI & Release Snapshot Form + Live Endpoint Probes
    const fInstalls = el('input', { className: 'input', type: 'number', min: 0, value: m.active_installs });
    const fEvals = el('input', { className: 'input', type: 'number', min: 0, value: m.evaluations });
    const fPaid = el('input', { className: 'input', type: 'number', min: 0, value: m.paid_licenses });
    const fMrr = el('input', { className: 'input', type: 'number', min: 0, step: '0.01', value: mrrUsd });
    const fVersion = el('input', { className: 'input', type: 'text', value: m.forge_version || '1.0.0' });
    const fRating = el('input', {
      className: 'input',
      type: 'number',
      min: 0,
      max: 4,
      step: '0.1',
      value: m.marketplace_rating ?? '',
      placeholder: '0.0 - 4.0',
    });
    const fReviews = el('input', { className: 'input', type: 'number', min: 0, value: m.review_count || 0 });
    const fTickets = el('input', { className: 'input', type: 'number', min: 0, value: m.support_open_tickets || 0 });
    const fNotes = el('input', { className: 'input', type: 'text', value: m.notes || '', placeholder: 'Release notes, review status, or partner pipeline...' });
    const saveBanner = el('div', { className: 'ops-banner hidden' });
    const saveBtn = el('button', { type: 'submit', className: 'btn btn-primary btn-sm', text: 'Save Snapshot to D1' });

    const metricsForm = el(
      'form',
      {
        style: { display: 'grid', gap: '0.75rem' },
        onSubmit: async (ev) => {
          ev.preventDefault();
          saveBtn.disabled = true;
          saveBtn.textContent = 'Saving...';
          try {
            const res = await apiFetch(`/api/apps/${appId}/metrics`, {
              method: 'POST',
              body: JSON.stringify({
                activeInstalls: Number(fInstalls.value),
                evaluations: Number(fEvals.value),
                paidLicenses: Number(fPaid.value),
                mrrUsd: Number(fMrr.value),
                forgeVersion: fVersion.value.trim(),
                marketplaceRating: fRating.value.trim() === '' ? null : Number(fRating.value),
                reviewCount: Number(fReviews.value),
                supportOpenTickets: Number(fTickets.value),
                notes: fNotes.value.trim(),
              }),
            });
            data.metrics = res.metrics;
            await refreshPortfolio();
            renderForgeTab(viewport, appId, data);
            setGlobalBanner(`Saved ${p.name} snapshot to Cloudflare D1.`, false);
          } catch (err) {
            saveBanner.textContent = err.message || String(err);
            saveBanner.className = 'ops-banner ops-banner-err';
          } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save Snapshot to D1';
          }
        },
      },
      [
        saveBanner,
        el('div', { className: 'grid-4' }, [
          el('div', null, [el('label', { className: 'field-label', text: 'Active Installs' }), fInstalls]),
          el('div', null, [el('label', { className: 'field-label', text: 'Evaluations' }), fEvals]),
          el('div', null, [el('label', { className: 'field-label', text: 'Paid Licenses' }), fPaid]),
          el('div', null, [el('label', { className: 'field-label', text: 'MRR (USD)' }), fMrr]),
        ]),
        el('div', { className: 'grid-4' }, [
          el('div', null, [el('label', { className: 'field-label', text: 'Forge Version' }), fVersion]),
          el('div', null, [el('label', { className: 'field-label', text: 'Rating (0-4)' }), fRating]),
          el('div', null, [el('label', { className: 'field-label', text: 'Review Count' }), fReviews]),
          el('div', null, [el('label', { className: 'field-label', text: 'Open Tickets' }), fTickets]),
        ]),
        el('div', { className: 'form-inline' }, [
          el('div', { className: 'field-grow' }, [el('label', { className: 'field-label', text: 'Operator Notes' }), fNotes]),
          saveBtn,
        ]),
      ],
    );

    const probeResult = state.forgeProbes[appId];
    const probeRows = probeResult
      ? probeResult.probes.map((pr) => [
          el('strong', { text: pr.label }),
          pr.ok ? pill(`HTTP ${pr.status}`, 'emerald') : pill(pr.status ? `HTTP ${pr.status}` : 'ERR', 'crimson'),
          el('span', { className: 'mono', text: `${pr.latencyMs}ms` }),
          extLink(pr.url, pr.url, 'mono subtle wrap-anywhere'),
        ])
      : [];

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Marketplace KPI & Release Ledger',
          `Persisted in perseus-admin-db · Last updated: ${shortTime(m.updated_at)}`,
          pill(m.source || 'manual', 'cyan'),
          metricsForm,
        ),
        buildSectionPanel(
          'Live Documentation & Support Health',
          probeResult
            ? `Last probed: ${shortTime(probeResult.checkedAt)}`
            : 'Click "Probe Live Docs & Support" to verify public Atlassian Marketplace legal/support URLs.',
          probeResult
            ? pill(probeResult.probes.every((x) => x.ok) ? 'ALL 200 OK' : 'CHECK REQUIRED', probeResult.probes.every((x) => x.ok) ? 'emerald' : 'crimson')
            : pill('IDLE'),
          buildTable(
            ['Endpoint', 'Status', 'Latency', 'URL'],
            probeRows,
            'No probe executed this session yet.',
          ),
        ),
      ]),
    );

    // Checklist + Milestones & Quick Links
    const launchDone = checklist.filter((c) => c.category === 'launch' && c.done).length;
    const launchTotal = checklist.filter((c) => c.category === 'launch').length;
    const milestones = [
      {
        title: 'Runs on Atlassian Ready',
        reached: launchDone === launchTotal && launchTotal > 0,
        badge: launchDone === launchTotal ? 'READY' : `${launchDone}/${launchTotal} Launch`,
        detail: p.architecture,
      },
      {
        title: 'First Paid Marketplace Org',
        reached: m.paid_licenses >= 1,
        badge: m.paid_licenses >= 1 ? 'UNLOCKED' : '0 PAID',
        detail: `${m.paid_licenses} paid license(s) · ${formatUsd(mrrUsd)}/mo MRR.`,
      },
      {
        title: '50+ Active Jira Cloud Sites',
        reached: m.active_installs >= 50,
        badge: `${m.active_installs}/50`,
        detail: `${m.evaluations} active evaluation(s) in pipeline.`,
      },
      {
        title: 'Marketplace API Live Sync',
        reached: Boolean(data.marketplaceApiConfigured),
        badge: data.marketplaceApiConfigured ? 'LIVE' : 'STANDBY',
        detail: 'Auto-sync Paid via Atlassian licenses via Vendor REST API v2.',
      },
    ];

    const quickLinks = [
      { label: 'Atlassian Dev Console', href: p.developerConsoleUrl },
      { label: 'Marketplace Vendor Portal', href: p.marketplaceVendorUrl },
      { label: 'Support Portal', href: p.supportUrl },
      { label: 'Public Docs', href: p.docsUrl },
      { label: 'Privacy Policy', href: p.privacyUrl },
      { label: 'EULA', href: p.eulaUrl },
      { label: 'GitHub Repository', href: p.repoUrl },
    ];

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildChecklistPanel(
          `${p.name} Founder Execution Checklist`,
          'Persisted live in Cloudflare D1 (perseus_checklists)',
          checklist,
          (id, done) =>
            apiFetch(`/api/apps/${appId}/checklist/toggle`, {
              method: 'POST',
              body: JSON.stringify({ id, done }),
            }),
        ),
        buildMilestonesAndLinksPanel(
          'Vendor Milestones & Operator Links',
          p.pricingSummary,
          pill(`Retention ${p.retentionDays}d`, 'violet'),
          milestones,
          quickLinks,
        ),
      ]),
    );

    // Controls / Limits Matrix + Pricing Tiers (with Interactive Graduated Estimator on Change Guard)
    const matrixTitle =
      appId === 'change-guard'
        ? '6 Deterministic Compliance Controls'
        : '11 Enforced Jira Cloud Configuration Limits';

    const pricingBody = [
      buildTable(
        ['User Tier Band', 'Pricing'],
        p.pricingTiers.map((t) => [el('span', { className: 'mono', text: t.band }), el('strong', { className: 'mono', text: t.price })]),
      ),
    ];

    if (appId === 'change-guard') {
      const seatsInput = el('input', { className: 'input', type: 'number', min: 1, max: 50000, value: 250 });
      const multiChk = el('input', { type: 'checkbox', className: 'checklist-checkbox' });
      const partnerChk = el('input', { type: 'checkbox', className: 'checklist-checkbox' });
      const estOut = el('div', { className: 'ops-banner ops-banner-ok mono', style: { marginTop: '0.65rem', marginBottom: '0' } });

      function recalcChangeGuardPricing() {
        const users = Math.max(1, Number.parseInt(seatsInput.value, 10) || 0);
        let gross = 0;
        const bands = [
          [10, 0],
          [90, 2.25],
          [150, 1.5],
          [750, 1.0],
          [1500, 0.6],
          [2500, 0.35],
          [Infinity, 0.2],
        ];
        let rem = users;
        for (const [cap, rate] of bands) {
          if (rem <= 0) break;
          const take = Math.min(rem, cap);
          gross += take * rate;
          rem -= take;
        }
        if (multiChk.checked) gross *= 1.5;
        if (partnerChk.checked) gross *= 0.8;
        const netVendor = gross * 0.85; // After 15% Atlassian Marketplace fee
        estOut.textContent = `${users.toLocaleString()} seats -> Gross ${formatUsd(gross)}/mo (${formatUsd(gross * 12)}/yr) · Est. Net Vendor (85%): ${formatUsd(netVendor)}/mo`;
      }
      seatsInput.addEventListener('input', recalcChangeGuardPricing);
      multiChk.addEventListener('change', recalcChangeGuardPricing);
      partnerChk.addEventListener('change', recalcChangeGuardPricing);
      recalcChangeGuardPricing();

      pricingBody.push(
        el('div', { className: 'divider-top' }, [
          el('div', { className: 'kpi-label', style: { marginBottom: '0.5rem' }, text: 'Interactive Graduated Seat & Revenue Estimator' }),
          el('div', { className: 'form-inline' }, [
            el('div', { style: { width: '130px' } }, [el('label', { className: 'field-label', text: 'Jira Seats' }), seatsInput]),
            el('label', { className: 'row-actions subtle', style: { cursor: 'pointer', paddingBottom: '0.45rem' } }, [multiChk, 'Multi-Instance (1.5×)']),
            el('label', { className: 'row-actions subtle', style: { cursor: 'pointer', paddingBottom: '0.45rem' } }, [partnerChk, 'Partner Discount (-20%)']),
          ]),
          estOut,
        ]),
      );
    }

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          matrixTitle,
          p.architecture,
          pill(`${p.highlights.length} Guardrails`, 'emerald'),
          buildTable(
            ['Control / Guardrail', 'Scope / Limit', 'Behavior'],
            p.highlights.map((h) => [
              el('strong', { text: h.label }),
              pill(h.scope || 'Forge', 'cyan'),
              el('span', { className: 'subtle', text: h.detail }),
            ]),
          ),
        ),
        buildSectionPanel(
          'Atlassian Cloud Pricing Schedule',
          'Paid via Atlassian Marketplace · Graduated Cloud User Tiers',
          pill('Licensing Enabled', 'cyan'),
          pricingBody,
        ),
      ]),
    );

    // Unique Forge Architecture Specs + Copyable CLI Runbook
    const uniqueSpecs = p.uniqueSpecs || [];
    const runbookCmds = p.runbookCommands || [];
    if (uniqueSpecs.length > 0 || runbookCmds.length > 0) {
      viewport.appendChild(
        el('section', { className: 'grid-2' }, [
          buildSectionPanel(
            `${p.name} Architecture & Artifacts`,
            'Tenant-isolated Forge SQL · Zero external egress',
            pill('Pure Forge', 'emerald'),
            buildTable(
              ['Capability', 'Specification'],
              uniqueSpecs.map((s) => [el('strong', { text: s.label }), el('span', { className: 'subtle', text: s.detail })]),
            ),
          ),
          buildSectionPanel(
            `${p.name} Forge CLI Operations Runbook`,
            'One-click copy commands for lint, test, staging & production deploy',
            pill('nodejs22.x', 'violet'),
            buildTable(
              ['Operation', 'Command', 'Copy'],
              runbookCmds.map((cmd) => {
                const cBtn = el('button', {
                  type: 'button',
                  className: 'btn btn-sm',
                  text: 'Copy',
                  onClick: () => copyWithFeedback(cmd.command, cBtn),
                });
                return [
                  el('strong', { text: cmd.label }),
                  el('code', { className: 'subtle wrap-anywhere', text: cmd.command }),
                  cBtn,
                ];
              }),
            ),
          ),
        ]),
      );
    }

    const forgeExplainer = EXPLAINER_CONFIG[appId];
    if (forgeExplainer) {
      viewport.appendChild(
        buildExplainerCinemaPanel(appId, forgeExplainer.title, forgeExplainer.tagline),
      );
    }
  }

  // -------------------------------------------------------------------------
  // Tab 3: CRA Switch (100% Feature Parity with retired craswitch.dev/admin)
  // -------------------------------------------------------------------------

  function renderCraSwitchTab(viewport, data) {
    const k = data.kpis || {};
    const feeds = data.feeds || [];
    const checklist = data.checklist || [];
    const openAlerts = data.openAlerts || [];
    const advisoryDrafts = data.gtmAdvisoryDrafts || [];
    const prospects = data.gtmProspects || [];
    const waitlist = data.craFileWaitlist || {};
    const hitlQueue = data.hitlQueue || [];
    const evidenceExports = data.evidenceExports || [];
    const installations = data.installations || [];
    const billingEvents = data.billingEvents || [];

    const publicRepos = Math.max(0, Number(k.totalRepos || 0) - Number(k.privateRepos || 0));
    const installPct = Math.min(100, Math.round((Number(k.totalInstallations || 0) / 100) * 100));
    const confirmedCount = openAlerts.filter((a) => a.triageState === 'confirmed_exploited' || Boolean(a.confirmedAt)).length;
    const triageCount = Math.max(openAlerts.length - confirmedCount, Number(k.openAlertsCount || 0) - confirmedCount);
    const hasFeedErr = feeds.some((f) => !f.ok);
    const canaryFailed = data.latestCanary && !data.latestCanary.ok;

    const statusNode =
      canaryFailed || hasFeedErr || Number(k.openAlertsCount || 0) > 0
        ? pill(
            `Attention (${canaryFailed ? 'Canary Fail' : hasFeedErr ? 'Feed Error' : `${k.openAlertsCount} KEV`})`,
            'crimson',
            true,
          )
        : !data.latestCanary
          ? pill('Awaiting Canary', 'amber', true)
          : pill('All Systems Nominal', 'emerald', true);

    const opsBanner = el('div', { className: 'ops-banner hidden' });

    const pollBtn = el('button', {
      type: 'button',
      className: 'btn btn-cyan btn-sm',
      text: 'Poll Feeds Now',
      onClick: async () => {
        pollBtn.disabled = true;
        pollBtn.textContent = 'Polling...';
        try {
          await apiFetch('/api/apps/cra-switch/poll-feeds', { method: 'POST', body: '{}' });
          setGlobalBanner('CRA Switch exploit feeds polled successfully.', false);
          await loadAndRenderActiveTab(true);
        } catch (err) {
          opsBanner.textContent = `Feed poll failed: ${err.message}`;
          opsBanner.className = 'ops-banner ops-banner-err';
        } finally {
          pollBtn.disabled = false;
          pollBtn.textContent = 'Poll Feeds Now';
        }
      },
    });

    const canaryBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      text: 'Run Canary Now',
      onClick: async () => {
        canaryBtn.disabled = true;
        canaryBtn.textContent = 'Running...';
        try {
          const res = await apiFetch('/api/apps/cra-switch/run-canary', { method: 'POST', body: '{}' });
          setGlobalBanner(`CRA Switch synthetic canary ${res.ok ? 'PASSED' : 'FAILED'}.`, !res.ok);
          await loadAndRenderActiveTab(true);
        } catch (err) {
          opsBanner.textContent = `Canary failed: ${err.message}`;
          opsBanner.className = 'ops-banner ops-banner-err';
        } finally {
          canaryBtn.disabled = false;
          canaryBtn.textContent = 'Run Canary Now';
        }
      },
    });

    viewport.appendChild(
      el('div', { className: 'app-hero' }, [
        el('div', null, [
          el('div', { className: 'row-actions', style: { marginBottom: '0.35rem' } }, [
            el('h1', { text: 'CRA Switch · EU CRA Command Center' }),
            statusNode,
          ]),
          el('div', { className: 'muted', text: `Live D1/R2 telemetry from ${data.appBaseUrl || 'https://craswitch.dev'} · Snapshot ${shortTime(data.generatedAt)}` }),
        ]),
        el('div', { className: 'app-hero-actions' }, [
          pollBtn,
          canaryBtn,
          el('button', { type: 'button', className: 'btn btn-sm', text: 'Refresh', onClick: () => loadAndRenderActiveTab(true) }),
        ]),
      ]),
    );
    viewport.appendChild(opsBanner);

    // Executive KPI Strip
    viewport.appendChild(
      el('section', { className: 'grid-4' }, [
        buildKpiCard(
          'Estimated MRR',
          formatUsd(k.mrrUsd || 0),
          'kpi-emerald',
          `Team×${k.teamPlanCount || 0} · Scale×${k.scalePlanCount || 0} · Org×${k.orgPlanCount || 0}`,
          el('div', { className: 'subtle mono', style: { marginTop: '0.2rem' }, text: `ARR ${formatUsd(k.arrUsd || 0)} · x402: ${formatUsd(k.x402TotalVolumeUsd || 0)} (${k.x402TotalPayments || 0} tx)` }),
        ),
        buildKpiCard(
          'Total Installations',
          k.totalInstallations || 0,
          '',
          `${k.activeInstallations || 0} active · ${k.paidInstallations || 0} paid · ${installPct}% to 100`,
          buildProgressTrack(installPct),
        ),
        buildKpiCard(
          'Monitored Repos',
          k.totalRepos || 0,
          'kpi-cyan',
          `Public: ${publicRepos} · Private: ${k.privateRepos || 0} · Feed items: ${k.totalExploitFeedItems || 0}`,
        ),
        buildKpiCard(
          'Open KEV Alerts',
          k.openAlertsCount || 0,
          confirmedCount > 0 ? 'kpi-crimson' : Number(k.openAlertsCount || 0) > 0 ? 'kpi-amber' : 'kpi-emerald',
          `4h Triage SLA: ${triageCount} · 24h Confirmed: ${confirmedCount}`,
        ),
      ]),
    );

    // Distribution Activity 5-Card Strip
    const loopAPending = advisoryDrafts.filter((d) => d.status === 'pending').length;
    const loopBQueued = prospects.filter((p) => p.status === 'queued_review').length;
    viewport.appendChild(
      el('section', { className: 'grid-5' }, [
        buildKpiCard('Published Advisories', data.advisoryCount || 0, 'kpi-cyan', 'Live /feed'),
        buildKpiCard('Active 7-Day Previews', data.activePreviewCount || 0, 'kpi-emerald', 'Clean buyer-proof links'),
        buildKpiCard('Loop A Pending Drafts', loopAPending, loopAPending > 0 ? 'kpi-amber' : '', 'gtm_advisory_drafts'),
        buildKpiCard('Loop B Queued Leads', loopBQueued, loopBQueued > 0 ? 'kpi-amber' : '', 'US & UK Ltd/PLC'),
        buildKpiCard('Permanent Suppressions', data.gtmSuppressionCount || 0, (data.gtmSuppressionCount || 0) > 0 ? 'kpi-crimson' : '', 'gtm_suppressions'),
      ]),
    );

    // Checklist + Milestones & Links
    const launchDone = checklist.filter((c) => c.category === 'launch' && c.done).length;
    const launchTotal = checklist.filter((c) => c.category === 'launch').length;
    const craMilestones = [
      {
        title: 'Marketplace Ready',
        reached: launchTotal > 0 && launchDone === launchTotal,
        badge: launchDone === launchTotal ? 'READY' : `${launchDone}/${launchTotal}`,
        detail: 'Complete launch checklist items & GitHub Marketplace submission.',
      },
      {
        title: 'First Paying Org',
        reached: Number(k.paidInstallations || 0) >= 1,
        badge: Number(k.paidInstallations || 0) >= 1 ? 'UNLOCKED' : '0 PAID',
        detail: `${k.paidInstallations || 0} paid org(s) across Team ($49), Scale ($149), Org ($399).`,
      },
      {
        title: '100+ Installs · Verified Publisher',
        reached: Number(k.totalInstallations || 0) >= 100,
        badge: `${k.totalInstallations || 0}/100`,
        detail: 'Eligible for GitHub Marketplace Verified Publisher badge.',
      },
      {
        title: '$2k MRR · Legal / E&O Review',
        reached: Number(k.mrrUsd || 0) >= 2000,
        badge: `${formatUsd(k.mrrUsd || 0)} / $2k`,
        detail: 'Trigger formal EU CRA counsel & E&O insurance policy.',
      },
      {
        title: 'x402 M2M Attestation Toggle',
        reached: Boolean(data.x402Enabled),
        badge: data.x402Enabled ? 'LIVE' : 'STANDBY',
        detail: `${k.x402TotalPayments || 0} paid queries (${formatUsd(k.x402TotalVolumeUsd || 0)} USDC).`,
      },
      {
        title: 'Bet #2 · C2PA Clone Trigger',
        reached: Number(k.mrrUsd || 0) >= 2000 && Number(k.totalInstallations || 0) >= 100,
        badge: Number(k.mrrUsd || 0) >= 2000 && Number(k.totalInstallations || 0) >= 100 ? 'GREENLIGHT' : 'QUEUED',
        detail: 'Clone proven zero-UI compliance rail once CRA-Switch hits targets.',
      },
    ];

    const base = (data.appBaseUrl || 'https://craswitch.dev').replace(/\/+$/, '');
    const craLinks = [
      { label: 'Advisory Feed', href: `${base}/feed` },
      { label: 'Lockfile Scanner', href: `${base}/tools/scanner` },
      { label: 'ENISA SRP Builder', href: `${base}/tools/enisa-srp-builder` },
      { label: 'CRA Scope Check', href: `${base}/tools/cra-scope-check` },
      { label: 'cra.yaml Builder', href: `${base}/tools/cra-yaml-builder` },
      { label: 'API / MCP / x402 Docs', href: `${base}/docs/api-x402` },
      { label: 'Live /api/health', href: `${base}/api/health` },
      { label: 'Polar Dashboard', href: 'https://polar.sh/dashboard/the-peripety-company-llc' },
      { label: 'GitHub App Settings', href: 'https://github.com/settings/apps/cra-switch/advanced' },
      { label: 'Cloudflare Workers', href: 'https://dash.cloudflare.com' },
    ];

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildChecklistPanel(
          'Founder Execution Checklist',
          'Persisted live in CRA Switch Cloudflare D1 (admin_checklist)',
          checklist,
          (id, done) =>
            apiFetch('/api/apps/cra-switch/checklist/toggle', {
              method: 'POST',
              body: JSON.stringify({ id, done }),
            }),
        ),
        buildMilestonesAndLinksPanel(
          'Growth & Governance Milestones',
          'Auto-computed from live D1 installations, billing & config',
          pill(`x402: ${data.x402Enabled ? 'ON' : 'OFF'}`, data.x402Enabled ? 'cyan' : ''),
          craMilestones,
          craLinks,
        ),
      ]),
    );

    // Exploit Feed Sync Health & Daily Synthetic Canary
    const canary = data.latestCanary;
    const canarySteps = (canary && Array.isArray(canary.steps) ? canary.steps : []).map((s) => [
      el('span', { className: 'mono', text: s.name }),
      pill(s.ok ? 'PASS' : 'FAIL', s.ok ? 'emerald' : 'crimson'),
      el('span', { className: 'mono', text: `${s.durationMs || 0}ms` }),
      el('span', { className: 'subtle wrap-anywhere', text: s.detail || '—' }),
    ]);

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Exploit Feed Sync Health',
          '15-minute cron: CISA KEV + ENISA EUVD + OSV/GHSA',
          pill(`${feeds.length} feeds`, 'cyan'),
          buildTable(
            ['Feed', 'Status', 'Items', 'Last Fetch', 'Checksum / Detail'],
            feeds.map((f) => [
              el('strong', { className: 'mono', text: f.source }),
              pill(f.ok ? 'OK' : 'ERROR', f.ok ? 'emerald' : 'crimson'),
              el('span', { className: 'mono', text: f.itemCount ?? 0 }),
              el('span', { className: 'mono subtle', text: shortTime(f.fetchedAt) }),
              el('span', { className: 'mono subtle wrap-anywhere', text: f.error || String(f.checksumSha256 || '').slice(0, 12) }),
            ]),
            'No exploit feeds synced yet.',
          ),
        ),
        buildSectionPanel(
          'Daily Synthetic Canary',
          canary ? `Run ${canary.runId} · Finished ${shortTime(canary.finishedAt)}` : '6-step E2E pipeline verification',
          canary ? pill(canary.ok ? 'PASS' : 'FAIL', canary.ok ? 'emerald' : 'crimson', true) : pill('NONE', 'amber'),
          buildTable(
            ['Step', 'Status', 'Duration', 'Detail'],
            canarySteps,
            'No synthetic canary run recorded yet. Click Run Canary Now.',
          ),
        ),
      ]),
    );

    // Recent Installations & Recent Billing Events
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Recent Installations',
          'GitHub, GitLab & OCI accounts connected to CRA-Switch',
          pill(`${installations.length} shown`),
          buildTable(
            ['Account', 'Forge', 'Plan', 'Billing', 'Repos', 'Alerts'],
            installations.map((i) => [
              el('div', { className: 'row-actions' }, [
                el('strong', { className: 'mono', text: i.accountLogin }),
                i.active === false ? pill('inactive', 'crimson') : null,
              ]),
              el('span', { className: 'mono', text: i.forge }),
              pill(i.plan || 'free_oss', i.plan === 'org_399' ? 'amber' : i.plan === 'scale_149' ? 'cyan' : i.plan === 'team_49' ? 'emerald' : ''),
              el('span', { className: 'mono subtle', text: i.billingProvider }),
              el('span', { className: 'mono', text: `${i.repoCount} (${i.privateRepoCount} priv)` }),
              Number(i.openAlertCount || 0) > 0 ? pill(i.openAlertCount, 'crimson') : el('span', { className: 'subtle', text: '0' }),
            ]),
            'No installations recorded yet.',
          ),
        ),
        buildSectionPanel(
          'Recent Billing Events',
          'Polar.sh MoR, GitHub Marketplace & x402 USDC ledger',
          pill(`${billingEvents.length} shown`),
          buildTable(
            ['Provider', 'Event', 'Plan', 'Amount', 'Received'],
            billingEvents.map((ev) => [
              el('span', { className: 'mono', text: ev.provider }),
              el('span', { className: 'mono wrap-anywhere', text: ev.accountLogin ? `${ev.eventType} (${ev.accountLogin})` : ev.eventType }),
              pill(ev.plan || '—'),
              el('span', { className: 'mono', text: formatCents(ev.amountCents, ev.currency) }),
              el('span', { className: 'mono subtle', text: shortTime(ev.receivedAt) }),
            ]),
            'No billing events received yet.',
          ),
        ),
      ]),
    );

    // Loop A — Supply-Chain Advisory Drafts
    const advNodes = advisoryDrafts.length === 0
      ? [el('p', { className: 'subtle', text: 'No Loop A advisory drafts in queue. New qualifying supply-chain CVEs appear automatically from the 15-minute cron.' })]
      : advisoryDrafts.map((d) => {
          const stPill = pill(d.status, d.status === 'published' || d.status === 'approved' ? 'emerald' : d.status === 'discarded' ? 'crimson' : 'amber');
          const makeActionBtn = (label, nextStatus, cls) =>
            el('button', {
              type: 'button',
              className: `btn btn-sm ${cls}`,
              text: label,
              onClick: async (ev) => {
                const btn = ev.currentTarget;
                btn.disabled = true;
                try {
                  await apiFetch('/api/apps/cra-switch/gtm/advisory/review', {
                    method: 'POST',
                    body: JSON.stringify({ id: d.id, status: nextStatus }),
                  });
                  stPill.textContent = nextStatus;
                  stPill.className = `pill pill-${nextStatus === 'discarded' ? 'crimson' : 'emerald'}`;
                  setGlobalBanner(`Advisory draft ${d.cveId} marked ${nextStatus}.`, false);
                } catch (err) {
                  setGlobalBanner(`Advisory review failed: ${err.message}`, true);
                } finally {
                  btn.disabled = false;
                }
              },
            });

          const copyShortBtn = el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: 'Copy Short',
            onClick: () => copyWithFeedback(d.draftShortPost, copyShortBtn),
          });
          const copyLiBtn = el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: 'Copy LinkedIn',
            onClick: () => copyWithFeedback(d.draftLinkedinPost, copyLiBtn),
          });

          return el('article', { className: 'card', style: { marginBottom: '0.8rem', background: 'var(--bg-inset)' } }, [
            el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' } }, [
              el('div', null, [
                el('div', { className: 'row-actions' }, [
                  el('strong', { className: 'mono', text: d.cveId }),
                  pill(d.classification === 'ACTIVE_EXPLOITATION' ? 'ACTIVE EXPLOITATION' : 'WATCHLIST ONLY', d.classification === 'ACTIVE_EXPLOITATION' ? 'crimson' : ''),
                  pill(d.ecosystem, 'cyan'),
                  stPill,
                ]),
                el('div', { className: 'subtle mono', style: { marginTop: '0.28rem' }, text: `Package: ${d.packageName} (${d.affectedRange}) · Feed: ${d.sourceFeed}${typeof d.epssScore === 'number' ? ` · EPSS ${(d.epssScore * 100).toFixed(1)}%` : ''}` }),
                d.advisoryUrl ? el('div', { style: { marginTop: '0.2rem' } }, [extLink(`${d.advisoryUrl} ↗`, d.advisoryUrl, 'mono')]) : null,
              ]),
              el('div', { className: 'row-actions' }, [
                makeActionBtn('Approve', 'approved', 'btn-primary'),
                makeActionBtn('Mark Published', 'published', 'btn-cyan'),
                makeActionBtn('Discard', 'discarded', 'btn-danger'),
              ]),
            ]),
            el('div', { className: 'grid-2', style: { marginTop: '0.75rem' } }, [
              el('div', { className: 'draft-box' }, [
                el('div', { className: 'draft-box-head' }, [el('span', { className: 'kpi-label', text: 'Short Post' }), copyShortBtn]),
                el('pre', { className: 'draft-pre mono wrap-anywhere', text: d.draftShortPost || '' }),
              ]),
              el('div', { className: 'draft-box' }, [
                el('div', { className: 'draft-box-head' }, [el('span', { className: 'kpi-label', text: 'LinkedIn / Long-Form' }), copyLiBtn]),
                el('pre', { className: 'draft-pre mono wrap-anywhere', text: d.draftLinkedinPost || '' }),
              ]),
            ]),
          ]);
        });

    viewport.appendChild(
      buildSectionPanel(
        'Loop A — Supply-Chain Advisory Drafts (gtm_advisory_drafts)',
        'Deterministic classification · Copy Short / LinkedIn & approve manually before publishing',
        pill(`${loopAPending} pending`, 'amber'),
        advNodes,
      ),
    );

    // Loop B — US & UK Corporate Prospect Queue
    const prospectRows = prospects.map((p) => {
      const stPill = pill(p.status, p.status === 'approved' || p.status === 'replied' ? 'emerald' : p.status === 'suppressed' || p.status === 'rejected' ? 'crimson' : 'amber');
      const reviewBtn = (label, nextStatus, cls) =>
        el('button', {
          type: 'button',
          className: `btn btn-sm ${cls}`,
          text: label,
          onClick: async (ev) => {
            const btn = ev.currentTarget;
            btn.disabled = true;
            try {
              await apiFetch('/api/apps/cra-switch/gtm/prospect/review', {
                method: 'POST',
                body: JSON.stringify({ id: p.id, status: nextStatus }),
              });
              stPill.textContent = nextStatus;
              stPill.className = `pill pill-${nextStatus === 'approved' ? 'emerald' : 'crimson'}`;
              setGlobalBanner(`Prospect ${p.companyName} marked ${nextStatus}.`, false);
            } catch (err) {
              setGlobalBanner(`Prospect review failed: ${err.message}`, true);
            } finally {
              btn.disabled = false;
            }
          },
        });
      return [
        el('div', { className: 'wrap-anywhere' }, [el('strong', { text: p.companyName }), el('div', { className: 'mono subtle', text: p.companyDomain })]),
        pill(p.legalEntityType ? `${p.countryCode} · ${p.legalEntityType}` : p.countryCode, 'cyan'),
        el('div', { className: 'mono wrap-anywhere' }, [
          el('div', { text: p.publicRepo }),
          el('div', { className: 'row-actions', style: { marginTop: '0.2rem', fontSize: '0.74rem' } }, [
            p.euSignalUrl ? extLink('EU Signal ↗', p.euSignalUrl) : null,
            p.contactSourceUrl ? extLink('Source ↗', p.contactSourceUrl) : null,
          ]),
        ]),
        el('div', { className: 'wrap-anywhere' }, [
          el('div', { text: p.contactName || p.contactRole }),
          p.contactName && p.contactRole ? el('div', { className: 'subtle', text: p.contactRole }) : null,
          el('div', { className: 'mono subtle', text: p.contactEmailLower }),
        ]),
        p.previewUrl
          ? el('div', { className: 'mono' }, [
              extLink('7d Preview ↗', p.previewUrl, 'mono'),
              p.previewExpiresAt ? el('div', { className: 'subtle', style: { fontSize: '0.72rem' }, text: `Exp: ${String(p.previewExpiresAt).slice(0, 10)}` }) : null,
            ])
          : el('span', { className: 'subtle', text: '—' }),
        stPill,
        el('div', { className: 'row-actions' }, [
          reviewBtn('Approve', 'approved', 'btn-primary'),
          reviewBtn('Reject', 'rejected', ''),
          reviewBtn('Suppress', 'suppressed', 'btn-danger'),
        ]),
      ];
    });

    viewport.appendChild(
      buildSectionPanel(
        'Loop B — US & UK Corporate Prospect Queue (gtm_prospects)',
        'Strictly US & UK (Ltd/PLC) corporate leads only · Verified EU commercial signal & suppression audit',
        el('div', { className: 'row-actions' }, [
          pill(`Suppressed: ${data.gtmSuppressionCount || 0}`, 'crimson'),
          el('button', {
            type: 'button',
            className: 'btn btn-cyan btn-sm',
            text: 'Export Approved CSV',
            onClick: () => downloadCsv('/api/apps/cra-switch/gtm/prospects/export', 'cra-switch-approved-prospects.csv'),
          }),
        ]),
        buildTable(
          ['Company', 'Jurisdiction', 'Repo & Proof', 'Contact', '7-Day Preview', 'Status', 'Decision'],
          prospectRows,
          'No US/UK corporate prospects queued yet.',
        ),
      ),
    );

    // Phase 2 CRA-File Waitlist
    const wlTotal = Number(waitlist.totalSignups || 0);
    const wlGatePct = Math.min(100, Math.round((wlTotal / 15) * 100));
    const wlLeads = waitlist.recentLeads || [];
    const wlByTier = waitlist.byTier || {};
    const wlByProduct = waitlist.byProductType || {};
    const tierDefs = [
      ['starter_149', '$149 Starter', 'cyan'],
      ['growth_399', '$399 Growth', 'emerald'],
      ['scale_899', '$899 Scale', 'amber'],
      ['unsure', 'Unsure', ''],
    ];
    const prodDefs = [
      ['sdk_library', 'SDK / Library'],
      ['container_selfhosted', 'Container / Self-Hosted'],
      ['desktop_mobile', 'Desktop / Mobile'],
      ['iot_embedded', 'IoT / Embedded'],
      ['commercial_oss', 'Commercial OSS'],
      ['other', 'Other'],
    ];
    viewport.appendChild(
      buildSectionPanel(
        'Phase 2 Demand — CRA-File Early Access',
        'Painted-door demand validation for Dec 2027 Annex VII Technical File compiler (Day-60 Go/No-Go gate: 15 signups)',
        el('div', { className: 'row-actions' }, [
          pill(wlTotal >= 15 ? 'GO THRESHOLD MET' : `${wlTotal} / 15 GATE`, wlTotal >= 15 ? 'emerald' : 'cyan'),
          el('button', {
            type: 'button',
            className: 'btn btn-cyan btn-sm',
            text: 'Export Waitlist CSV',
            onClick: () => downloadCsv('/api/apps/cra-switch/cra-file-waitlist.csv', 'cra-file-waitlist.csv'),
          }),
        ]),
        [
          el('div', { className: 'grid-4', style: { marginBottom: '0.9rem' } }, [
            buildKpiCard('Early-Access Signups', `${wlTotal} / 15`, wlTotal >= 15 ? 'kpi-emerald' : 'kpi-cyan', `${wlGatePct}% of Day-60 gate`, buildProgressTrack(wlGatePct)),
            buildKpiCard('Founder-Prepay (-30%)', waitlist.founderPrepayCount || 0, 'kpi-emerald', 'Annual prepay interest'),
            buildKpiCard('cra.yaml Downloads', waitlist.craYamlDownloadCount || 0, '', 'From /tools/cra-yaml-builder'),
            buildKpiCard('Tool -> Waitlist Conv.', `${waitlist.conversionRatePct || 0}%`, 'kpi-amber', 'Signups vs downloads'),
          ]),
          el('div', { style: { display: 'grid', gap: '0.5rem', marginBottom: '0.9rem' } }, [
            el('div', { className: 'row-actions' }, [
              el('span', { className: 'kpi-label', text: 'By Tier:' }),
              ...tierDefs.map(([key, label, tone]) => pill(`${label}: ${wlByTier[key] || 0}`, tone)),
            ]),
            el('div', { className: 'row-actions' }, [
              el('span', { className: 'kpi-label', text: 'By Product Type:' }),
              ...prodDefs.map(([key, label]) => pill(`${label}: ${wlByProduct[key] || 0}`)),
            ]),
          ]),
          buildTable(
            ['Email', 'GitHub Org', 'Product Type', 'Products', 'Tier', 'Prepay', 'Source', 'Created'],
            wlLeads.map((l) => [
              el('strong', { className: 'mono wrap-anywhere', text: l.email }),
              el('span', { className: 'mono subtle', text: l.githubOrg || '—' }),
              el('span', { className: 'mono', text: l.productType }),
              el('span', { className: 'mono', text: l.productCount }),
              pill(l.selectedTier, 'cyan'),
              l.willingToPrepay ? pill('Yes (-30%)', 'emerald') : el('span', { className: 'subtle', text: 'No' }),
              el('span', { className: 'mono subtle', text: l.sourcePage }),
              el('span', { className: 'mono subtle', text: shortTime(l.createdAt) }),
            ]),
            'No CRA-File early-access signups yet.',
          ),
        ],
      ),
    );

    // Mint 7-Day Clean Buyer-Proof Preview
    const pvOrg = el('input', { className: 'input', type: 'text', required: true, placeholder: 'acme-us' });
    const pvRepo = el('input', { className: 'input', type: 'text', required: true, placeholder: 'payments-sdk' });
    const pvCount = el('input', { className: 'input', type: 'number', min: 0, value: 0 });
    const pvTtl = el('input', { className: 'input', type: 'number', min: 1, max: 7, value: 7, required: true });
    const pvNote = el('input', { className: 'input', type: 'text', placeholder: 'Informational EU CRA OpenVEX buyer-proof preview (clean only).' });
    const pvResult = el('div', { className: 'ops-banner ops-banner-minted hidden mono wrap-anywhere' });
    const pvBtn = el('button', { type: 'submit', className: 'btn btn-primary', text: 'Mint 7-Day Clean Preview' });

    const previewForm = el(
      'form',
      {
        style: { display: 'grid', gap: '0.75rem' },
        onSubmit: async (ev) => {
          ev.preventDefault();
          pvBtn.disabled = true;
          pvBtn.textContent = 'Minting...';
          try {
            const res = await apiFetch('/api/apps/cra-switch/preview/create', {
              method: 'POST',
              body: JSON.stringify({
                orgSlug: pvOrg.value.trim(),
                repoSlug: pvRepo.value.trim(),
                componentCount: Number(pvCount.value) || 0,
                ttlDays: Number(pvTtl.value) || 7,
                payload: { status: 'clean', componentCount: Number(pvCount.value) || 0, note: pvNote.value.trim() || undefined },
              }),
            });
            clearEl(pvResult);
            const copyUrlBtn = el('button', {
              type: 'button',
              className: 'btn btn-cyan btn-sm',
              text: 'Copy URL',
              onClick: () => copyWithFeedback(res.previewUrl, copyUrlBtn),
            });
            pvResult.appendChild(
              el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' } }, [
                el('div', null, [
                  el('div', { className: 'kpi-label', text: 'Minted Clean 7-Day Preview URL' }),
                  extLink(res.previewUrl, res.previewUrl, 'mono'),
                ]),
                copyUrlBtn,
              ]),
            );
            pvResult.className = 'ops-banner ops-banner-minted mono wrap-anywhere';
          } catch (err) {
            pvResult.textContent = `Preview mint failed: ${err.message}`;
            pvResult.className = 'ops-banner ops-banner-err';
          } finally {
            pvBtn.disabled = false;
            pvBtn.textContent = 'Mint 7-Day Clean Preview';
          }
        },
      },
      [
        el('div', { className: 'grid-4' }, [
          el('div', null, [el('label', { className: 'field-label', text: 'Org Slug' }), pvOrg]),
          el('div', null, [el('label', { className: 'field-label', text: 'Repo Slug' }), pvRepo]),
          el('div', null, [el('label', { className: 'field-label', text: 'Component Count' }), pvCount]),
          el('div', null, [el('label', { className: 'field-label', text: 'TTL Days (1-7)' }), pvTtl]),
        ]),
        el('div', { className: 'form-inline' }, [
          el('div', { className: 'field-grow' }, [el('label', { className: 'field-label', text: 'Optional Note' }), pvNote]),
          pvBtn,
        ]),
        pvResult,
      ],
    );

    viewport.appendChild(
      buildSectionPanel(
        'Mint 7-Day Clean Buyer-Proof Preview',
        'Section 0 Clean-Only Guardrail · Non-indexable informational OpenVEX buyer-proof link',
        pill('Clean-Only Guardrail', 'emerald'),
        previewForm,
      ),
    );

    // Legacy HITL Queue (if non-empty)
    if (hitlQueue.length > 0) {
      viewport.appendChild(
        buildSectionPanel(
          'HITL Social & Advisory Approval Queue',
          'Zero autonomous posting without founder approval',
          pill(`${hitlQueue.filter((x) => x.status === 'pending').length} pending`, 'amber'),
          buildTable(
            ['Channel', 'Applicability', 'Draft Content', 'Status', 'Created', 'Decision'],
            hitlQueue.map((item) => {
              const st = pill(item.status, item.status === 'approved' ? 'emerald' : item.status === 'rejected' ? 'crimson' : 'amber');
              const appNode =
                item.applicability === 'active_exploitation_art14'
                  ? pill('ART. 14 TRIGGER', 'crimson')
                  : item.applicability === 'watchlist_only'
                    ? pill('WATCHLIST ONLY', 'amber')
                    : el('span', { className: 'subtle', text: '—' });
              const act = item.status === 'pending'
                ? el('div', { className: 'row-actions' }, [
                    el('button', {
                      type: 'button',
                      className: 'btn btn-primary btn-sm',
                      text: 'Approve',
                      onClick: async () => {
                        await apiFetch('/api/apps/cra-switch/hitl/review', { method: 'POST', body: JSON.stringify({ id: item.id, status: 'approved' }) });
                        await loadAndRenderActiveTab(true);
                      },
                    }),
                    el('button', {
                      type: 'button',
                      className: 'btn btn-danger btn-sm',
                      text: 'Reject',
                      onClick: async () => {
                        await apiFetch('/api/apps/cra-switch/hitl/review', { method: 'POST', body: JSON.stringify({ id: item.id, status: 'rejected' }) });
                        await loadAndRenderActiveTab(true);
                      },
                    }),
                  ])
                : el('span', { className: 'mono subtle', text: item.reviewedBy || item.status });
              return [
                el('div', null, [pill(item.channel, 'cyan'), item.cveId ? el('div', { className: 'mono subtle', style: { marginTop: '0.2rem' }, text: item.cveId }) : null]),
                appNode,
                el('div', { className: 'wrap-anywhere' }, [
                  el('strong', { text: item.title }),
                  el('div', { className: 'subtle', text: item.body }),
                  item.targetUrl ? el('div', { style: { marginTop: '0.2rem' } }, [extLink(item.targetUrl, item.targetUrl, 'mono')]) : null,
                ]),
                st,
                el('span', { className: 'mono subtle', text: shortTime(item.createdAt) }),
                act,
              ];
            }),
          ),
        ),
      );
    }

    // Evidence Exports & Open Article 14 KEV Alerts
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Customer-Owned Evidence Exports (10-Year WORM)',
          'Signed Ed25519 / RFC-3161 bundle exports to customer Git & AWS S3 Object Lock WORM',
          pill(`${evidenceExports.length} exports`),
          buildTable(
            ['Bundle ID', 'Target', 'Destination', 'Integrity', 'Status', 'Exported'],
            evidenceExports.map((ex) => [
              el('strong', { className: 'mono', text: ex.bundleId }),
              pill(ex.target, 'cyan'),
              el('span', { className: 'mono subtle wrap-anywhere', text: ex.destinationUri || '—' }),
              el('span', { className: 'mono subtle', text: `${String(ex.manifestSha256 || '').slice(0, 14)} · ${ex.rfc3161Timestamped ? 'RFC3161' : 'Ed25519'}` }),
              el('div', null, [
                pill(ex.status, ex.status === 'succeeded' ? 'emerald' : 'crimson'),
                ex.error ? el('div', { className: 'subtle', style: { color: 'var(--crimson-bright)' }, text: ex.error }) : null,
              ]),
              el('span', { className: 'mono subtle', text: shortTime(ex.exportedAt) }),
            ]),
            'No customer-owned evidence bundle exports recorded yet.',
          ),
        ),
        buildSectionPanel(
          'Open Article 14 KEV Alerts',
          '4h triage SLA vs 24h vendor-confirmed statutory clock',
          pill(`${openAlerts.length} open`, confirmedCount > 0 ? 'crimson' : openAlerts.length > 0 ? 'amber' : 'emerald'),
          buildTable(
            ['Repository', 'CVE / EUVD', 'Triage / Stage', 'Deadline', 'Scope'],
            openAlerts.map((al) => {
              const confirmed = al.triageState === 'confirmed_exploited' || Boolean(al.confirmedAt);
              const repoLabel = `${al.owner}/${al.repo}`;
              const repoNode = al.isPrivate
                ? el('div', { className: 'row-actions' }, [
                    el('span', { className: 'mono', text: repoLabel }),
                    pill('priv · token required'),
                  ])
                : extLink(repoLabel, `${base}/status/${encodeURIComponent(al.owner)}/${encodeURIComponent(al.repo)}`, 'mono');
              return [
                repoNode,
                el('strong', { className: 'mono', text: [al.cveId || al.vulnId, al.euvdId].filter(Boolean).join(' · ') }),
                el('div', { className: 'row-actions' }, [
                  pill(confirmed ? 'CONFIRMED 24H' : 'TRIAGE 4H', confirmed ? 'crimson' : 'amber'),
                  pill(al.stage || 'open'),
                ]),
                el('span', { className: 'mono subtle', text: confirmed ? shortTime(al.earlyWarningDueAt) : (al.triageSlaDueAt ? `Triage SLA: ${shortTime(al.triageSlaDueAt)}` : 'Not started') }),
                el('span', { className: 'mono subtle', text: `${(al.matchedPurls || []).length} PURL(s)` }),
              ];
            }),
            'Zero open KEV alerts across monitored repositories.',
          ),
        ),
      ]),
    );

    viewport.appendChild(
      buildExplainerCinemaPanel(
        'cra-switch',
        EXPLAINER_CONFIG['cra-switch'].title,
        EXPLAINER_CONFIG['cra-switch'].tagline,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Tab 4: NHI As Code (100% Feature Parity with retired nhiascode.dev/admin)
  // -------------------------------------------------------------------------

  function renderNhiAsCodeTab(viewport, data) {
    const k = data.kpis || {};
    const checklist = data.checklist || [];
    const configChecks = data.configChecks || [];
    const orgSummaries = data.orgSummaries || [];
    const installations = data.installations || [];
    const subscriptions = data.subscriptions || [];
    const remediationPrs = data.remediationPrs || [];
    const offboardingEvents = data.offboardingEvents || [];
    const recentAudit = data.recentAudit || [];
    const adminAuditLogs = data.adminAuditLogs || [];
    const canaryRuns = data.canaryRuns || [];

    const latestCanary = canaryRuns[0] || null;
    let canarySteps = [];
    if (latestCanary && latestCanary.steps_json) {
      try {
        const parsed = JSON.parse(latestCanary.steps_json);
        if (Array.isArray(parsed)) canarySteps = parsed;
      } catch {}
    }

    const anyBroken = Number(k.brokenCheckpointsCount || 0) > 0;
    const anyVerified = Number(k.verifiedCheckpointsCount || 0) > 0;
    const chainBanner = anyBroken ? 'ALERT' : anyVerified ? 'VERIFIED' : 'PENDING';
    const missingCfg = configChecks.filter((c) => c.status === 'missing').length;
    const canaryFailed = latestCanary && latestCanary.ok !== 1;
    const mrrUsd = Number(k.mrrCents || 0) / 100;
    const arrUsd = Number(k.arrCents || 0) / 100;
    const installPct = Math.min(100, Math.round((Number(k.activeInstallations || 0) / 100) * 100));

    const statusPill =
      canaryFailed || anyBroken || missingCfg > 0
        ? pill(
            `Attention (${canaryFailed ? 'Canary Fail' : anyBroken ? 'Audit Alert' : `${missingCfg} Config Missing`})`,
            'crimson',
            true,
          )
        : !latestCanary
          ? pill('Awaiting Canary', 'amber', true)
          : pill('All Systems Nominal', 'emerald', true);

    const canaryBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      text: 'Run Canary Now',
      onClick: async () => {
        canaryBtn.disabled = true;
        canaryBtn.textContent = 'Running...';
        try {
          const res = await apiFetch('/api/apps/nhi-as-code/canary', { method: 'POST', body: '{}' });
          setGlobalBanner(`NHI As Code synthetic canary ${res.ok ? 'PASSED' : 'FAILED'}.`, !res.ok);
          await loadAndRenderActiveTab(true);
        } catch (err) {
          setGlobalBanner(`NHI canary failed: ${err.message}`, true);
        } finally {
          canaryBtn.disabled = false;
          canaryBtn.textContent = 'Run Canary Now';
        }
      },
    });

    viewport.appendChild(
      el('div', { className: 'app-hero' }, [
        el('div', null, [
          el('div', { className: 'row-actions', style: { marginBottom: '0.35rem' } }, [
            el('h1', { text: 'NHI As Code · Control-Plane Command' }),
            statusPill,
          ]),
          el('div', { className: 'muted', text: `Zero-secret telemetry from ${data.appBaseUrl || 'https://nhiascode.dev'} · Snapshot ${shortTime(data.generatedAt)}` }),
        ]),
        el('div', { className: 'app-hero-actions' }, [
          canaryBtn,
          el('button', { type: 'button', className: 'btn btn-sm', text: 'Refresh', onClick: () => loadAndRenderActiveTab(true) }),
        ]),
      ]),
    );

    // Executive KPI Strip
    viewport.appendChild(
      el('section', { className: 'grid-4' }, [
        buildKpiCard(
          'Estimated MRR',
          formatUsd(mrrUsd),
          'kpi-emerald',
          `Team×${k.teamOrgs || 0} · Growth×${k.growthOrgs || 0} · Scale×${k.scaleOrgs || 0} · ARR ${formatUsd(arrUsd)}`,
        ),
        buildKpiCard(
          'Orgs & GitHub Installs',
          `${k.totalOrgs || 0} orgs`,
          '',
          `${k.activeInstallations || 0} active GitHub installs · ${installPct}% to 100`,
          buildProgressTrack(installPct),
        ),
        buildKpiCard(
          'NHI Posture & Remediation',
          `${k.totalIdentities || 0} NHIs`,
          Number(k.criticalFindingsCount || 0) > 0 ? 'kpi-crimson' : Number(k.openFindingsCount || 0) > 0 ? 'kpi-amber' : 'kpi-cyan',
          `Static keys: ${k.staticKeyCount || 0} · Open: ${k.openFindingsCount || 0} (${k.criticalFindingsCount || 0} crit)`,
          el('div', { className: 'subtle mono', style: { marginTop: '0.2rem' }, text: `PRs: ${k.remediationPrsTotal || 0} (${k.remediationPrsMerged || 0} merged) · Snapshots: ${k.totalSnapshots || 0}` }),
        ),
        buildKpiCard(
          'Integrity & Canary',
          chainBanner,
          anyBroken ? 'kpi-crimson' : anyVerified ? 'kpi-emerald' : 'kpi-amber',
          `Canary: ${latestCanary ? (latestCanary.ok === 1 ? 'PASS' : 'FAIL') : 'NONE'} · Trust Portals: ${k.publicTrustOrgs || 0}`,
          el('div', { className: 'subtle mono', style: { marginTop: '0.2rem' }, text: `Audit entries: ${k.auditEntriesCount || 0} · Webhooks deduped: ${k.webhookDeliveriesCount || 0}` }),
        ),
      ]),
    );

    // Checklist + Milestones & Links
    const launchDone = checklist.filter((c) => c.category === 'launch' && c.done).length;
    const launchTotal = checklist.filter((c) => c.category === 'launch').length;
    const nhiMilestones = [
      {
        title: 'Launch & Marketplace Ready',
        reached: launchTotal > 0 && launchDone === launchTotal && missingCfg === 0,
        badge: launchDone === launchTotal && missingCfg === 0 ? 'READY' : `${launchDone}/${launchTotal} Launch`,
        detail: 'Core bindings live, npm @nhiascode published, GitHub Marketplace active.',
      },
      {
        title: 'First Paying Polar Org',
        reached: Number(k.activeSubscriptions || 0) >= 1,
        badge: Number(k.activeSubscriptions || 0) >= 1 ? 'UNLOCKED' : '0 PAID',
        detail: `${k.activeSubscriptions || 0} active sub(s) across Team ($249), Growth ($599), Scale ($1,299).`,
      },
      {
        title: '100+ Installs · Verified Publisher',
        reached: Number(k.activeInstallations || 0) >= 100,
        badge: `${k.activeInstallations || 0}/100`,
        detail: 'Eligible for GitHub Marketplace Verified Publisher badge.',
      },
      {
        title: '$5k MRR · SOC 2 / E&O Review',
        reached: mrrUsd >= 5000,
        badge: `${formatUsd(mrrUsd)} / $5k`,
        detail: 'Trigger formal SOC 2 Type II audit & cyber E&O policy.',
      },
      {
        title: 'Audit Chain & Canary Health',
        reached: !anyBroken && latestCanary && latestCanary.ok === 1,
        badge: latestCanary && latestCanary.ok === 1 && !anyBroken ? 'NOMINAL' : chainBanner,
        detail: `${k.auditEntriesCount || 0} hash-chained audit entries · ${k.verifiedCheckpointsCount || 0} verified checkpoint(s).`,
      },
      {
        title: 'x402 M2M Attestation Toggle',
        reached: Boolean(data.x402Enabled),
        badge: data.x402Enabled ? 'LIVE' : 'STANDBY',
        detail: 'Optional autonomous agent USDC micro-payment rail.',
      },
    ];

    const base = (data.appBaseUrl || 'https://nhiascode.dev').replace(/\/+$/, '');
    const nhiLinks = [
      { label: 'Workflow Scanner', href: `${base}/` },
      { label: 'Zero-Secret Security', href: `${base}/security` },
      { label: 'Docs & CLI', href: `${base}/docs` },
      { label: 'Live /api/health', href: `${base}/api/health` },
      { label: 'Ed25519 JWKS', href: `${base}/.well-known/nhi-jwks.json` },
      { label: 'security.txt', href: `${base}/.well-known/security.txt` },
      { label: 'Polar Dashboard', href: 'https://polar.sh/dashboard/the-peripety-company-llc' },
      { label: 'Resend Domains', href: 'https://resend.com/domains' },
      { label: 'GitHub App Settings', href: 'https://github.com/settings/apps/nhi-as-code/advanced' },
      { label: 'GitHub Marketplace Action', href: 'https://github.com/marketplace/actions/nhi-as-code-ci-supply-chain-non-human-identity-auditor' },
      { label: 'npm @nhiascode', href: 'https://www.npmjs.com/org/nhiascode' },
      { label: 'GitHub Monorepo', href: 'https://github.com/theperipetycompany/nhi-as-code' },
    ];

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildChecklistPanel(
          'Founder Execution Checklist',
          'Persisted live in NHI As Code Cloudflare D1 (admin_checklist)',
          checklist,
          (id, done) =>
            apiFetch('/api/apps/nhi-as-code/checklist/toggle', {
              method: 'POST',
              body: JSON.stringify({ id, done }),
            }),
        ),
        buildMilestonesAndLinksPanel(
          'Growth & Governance Milestones',
          'Auto-computed from live D1 orgs, Polar billing & canary telemetry',
          pill(`x402: ${data.x402Enabled ? 'ON' : 'OFF'}`, data.x402Enabled ? 'cyan' : ''),
          nhiMilestones,
          nhiLinks,
        ),
      ]),
    );

    // Production Config Readiness & Daily Synthetic Canary
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Production Configuration Readiness',
          'Boolean binding & secret checks (zero secret material ever rendered)',
          pill(missingCfg === 0 ? 'ALL CORE READY' : `${missingCfg} MISSING`, missingCfg === 0 ? 'emerald' : 'crimson'),
          buildTable(
            ['Subsystem', 'Status', 'Detail'],
            configChecks.map((c) => [
              el('strong', { text: c.label }),
              pill(c.status.toUpperCase(), c.status === 'ready' ? 'emerald' : c.status === 'optional' ? 'cyan' : 'crimson'),
              el('span', { className: 'subtle wrap-anywhere', text: c.detail }),
            ]),
          ),
        ),
        buildSectionPanel(
          'Daily Synthetic Canary',
          latestCanary ? `Latest Run ${latestCanary.id} · Finished ${shortTime(latestCanary.finished_at)}` : '03:00 UTC + 6h housekeeping cron',
          latestCanary ? pill(latestCanary.ok === 1 ? 'PASS' : 'FAIL', latestCanary.ok === 1 ? 'emerald' : 'crimson', true) : pill('NONE', 'amber'),
          [
            buildTable(
              ['Step', 'Status', 'Detail'],
              canarySteps.map((s) => [
                el('span', { className: 'mono', text: s.name }),
                pill(s.ok ? 'PASS' : 'FAIL', s.ok ? 'emerald' : 'crimson'),
                el('span', { className: 'subtle wrap-anywhere', text: s.detail || '—' }),
              ]),
              'No canary steps recorded yet.',
            ),
            el('div', { style: { marginTop: '0.85rem' } }, [
              el('div', { className: 'kpi-label', style: { marginBottom: '0.4rem' }, text: 'Recent Canary Runs' }),
              buildTable(
                ['Run ID', 'Status', 'Checks', 'Finished'],
                canaryRuns.map((r) => [
                  el('span', { className: 'mono', text: r.id }),
                  pill(r.ok === 1 ? 'PASS' : 'FAIL', r.ok === 1 ? 'emerald' : 'crimson'),
                  el('span', { className: 'mono', text: `${r.checks_passed} pass / ${r.checks_failed} fail` }),
                  el('span', { className: 'mono subtle', text: shortTime(r.finished_at) }),
                ]),
                'No canary history yet.',
              ),
            ]),
          ],
        ),
      ]),
    );

    // Organizations & Posture (with Live Toggle Public Trust + Pagination)
    const orgRows = orgSummaries.map(({ org, latestSnapshot, auditCheckpoint }) => {
      const nextEnable = org.trust_badge_public !== 1;
      const toggleBtn = el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: org.trust_badge_public === 1 ? 'Disable Public Trust' : 'Enable Public Trust',
        onClick: async () => {
          toggleBtn.disabled = true;
          try {
            await apiFetch('/api/apps/nhi-as-code/orgs/toggle-trust', {
              method: 'POST',
              body: JSON.stringify({ orgId: org.id, enable: nextEnable }),
            });
            setGlobalBanner(`Updated public trust portal for ${org.slug}.`, false);
            await loadAndRenderActiveTab(true);
          } catch (err) {
            setGlobalBanner(`Trust toggle failed: ${err.message}`, true);
            toggleBtn.disabled = false;
          }
        },
      });
      return [
        el('div', null, [
          el('strong', { text: org.name }),
          el('div', { className: 'row-actions mono subtle' }, [
            el('span', { text: org.slug }),
            org.trust_badge_public === 1 ? extLink('/trust ↗', `${base}/trust/${encodeURIComponent(org.slug)}`) : null,
          ]),
        ]),
        pill(org.plan_tier || 'free', org.plan_tier === 'scale' ? 'amber' : org.plan_tier === 'growth' ? 'cyan' : org.plan_tier === 'team' ? 'emerald' : ''),
        latestSnapshot
          ? el('div', null, [
              el('div', { className: 'row-actions' }, [
                el('strong', { className: 'mono', text: `${latestSnapshot.posture_score}/100` }),
                pill(latestSnapshot.grade || '—'),
              ]),
              el('div', { className: 'subtle mono', text: `${latestSnapshot.identity_count} NHIs · ${latestSnapshot.static_key_count} static · ${latestSnapshot.finding_count} findings` }),
            ])
          : el('span', { className: 'subtle', text: 'No snapshot' }),
        auditCheckpoint
          ? pill(`${auditCheckpoint.ok === 1 ? 'VERIFIED' : 'ALERT'} (#${auditCheckpoint.last_seq})`, auditCheckpoint.ok === 1 ? 'emerald' : 'crimson')
          : pill('PENDING CRON', 'amber'),
        toggleBtn,
      ];
    });

    const pager =
      data.page > 1 || data.hasMoreOrgs
        ? el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.85rem' } }, [
            data.page > 1
              ? el('button', {
                  type: 'button',
                  className: 'btn btn-sm',
                  text: 'Previous Page',
                  onClick: () => {
                    state.nhiPage = Math.max(1, state.nhiPage - 1);
                    loadAndRenderActiveTab(true);
                  },
                })
              : el('span'),
            el('span', { className: 'mono subtle', text: `Page ${data.page}` }),
            data.hasMoreOrgs
              ? el('button', {
                  type: 'button',
                  className: 'btn btn-sm',
                  text: 'Next Page',
                  onClick: () => {
                    state.nhiPage += 1;
                    loadAndRenderActiveTab(true);
                  },
                })
              : el('span'),
          ])
        : null;

    viewport.appendChild(
      buildSectionPanel(
        'Organizations & Posture',
        `Paginated single-query overview with cached Ed25519 audit checkpoints (Page ${data.page || 1})`,
        pill(`${orgSummaries.length} shown / ${k.totalOrgs || 0} total`),
        [
          buildTable(
            ['Organization', 'Plan', 'Latest Snapshot', 'Audit Checkpoint', 'Public Trust'],
            orgRows,
            'No organizations recorded yet.',
          ),
          pager,
        ],
      ),
    );

    // GitHub App Installations & Polar.sh Subscriptions
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'GitHub App Installations',
          'Connected organizations authorized for OIDC/PR remediation',
          pill(`${installations.length} shown`),
          buildTable(
            ['Account', 'Type', 'Scope', 'Status', 'Install ID'],
            installations.map((i) => [
              el('strong', { className: 'mono', text: i.account_login }),
              el('span', { className: 'mono subtle', text: i.account_type }),
              el('span', { className: 'mono', text: i.repository_selection }),
              pill(i.active === 1 && !i.suspended_at ? 'active' : 'inactive', i.active === 1 && !i.suspended_at ? 'emerald' : 'crimson'),
              el('span', { className: 'mono subtle', text: i.external_installation_id }),
            ]),
            'No GitHub App installations recorded yet.',
          ),
        ),
        buildSectionPanel(
          'Polar.sh Subscriptions',
          'Merchant-of-Record recurring billing ledger',
          pill(`${subscriptions.length} shown`),
          buildTable(
            ['Org ID', 'Tier', 'Status', 'Amount', 'External ID'],
            subscriptions.map((s) => [
              el('span', { className: 'mono', text: s.org_id }),
              pill(s.plan_tier, 'cyan'),
              pill(s.status, s.status === 'active' || s.status === 'trialing' ? 'emerald' : 'amber'),
              el('span', { className: 'mono', text: formatCents(s.amount_cents, s.currency) }),
              el('span', { className: 'mono subtle wrap-anywhere', text: s.external_subscription_id }),
            ]),
            'No Polar subscriptions recorded yet.',
          ),
        ),
      ]),
    );

    // Remediation PRs & Offboarding Playbook Events
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Remediation Pull Requests',
          'Auto-OIDC, GitHub App token & SHA-pinning PRs',
          pill(`${remediationPrs.length} shown`),
          buildTable(
            ['Repository', 'Migration', 'Branch', 'Status', 'Patch SHA'],
            remediationPrs.map((pr) => [
              el('span', { className: 'mono', text: pr.repository }),
              pill(pr.migration_type, 'cyan'),
              el('span', { className: 'mono subtle', text: pr.head_branch }),
              pill(pr.status, pr.status === 'merged' || pr.status === 'opened' ? 'emerald' : 'amber'),
              el('span', { className: 'mono subtle', text: String(pr.patch_digest_sha256 || '').slice(0, 14) }),
            ]),
            'No remediation PRs recorded yet.',
          ),
        ),
        buildSectionPanel(
          'Offboarding Playbook Events',
          'Metadata-only employee departure blast-radius playbooks',
          pill(`${offboardingEvents.length} shown`),
          buildTable(
            ['Org ID', 'Handle', 'Affected NHIs', 'Status', 'Created'],
            offboardingEvents.map((ev) => [
              el('span', { className: 'mono', text: ev.org_id }),
              el('span', { className: 'mono', text: ev.subject_handle }),
              el('span', { className: 'mono', text: `${ev.affected_nhi_count} (${ev.critical_nhi_count} crit)` }),
              pill(ev.status, ev.status === 'completed' ? 'emerald' : 'amber'),
              el('span', { className: 'mono subtle', text: shortTime(ev.created_at) }),
            ]),
            'No offboarding events recorded yet.',
          ),
        ),
      ]),
    );

    // Audit Logs
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          'Customer Append-Only Audit Log',
          'Per-org SHA-256 hash-chained compliance ledger',
          pill(`${recentAudit.length} recent`),
          buildTable(
            ['Seq', 'Org', 'Action', 'Actor', 'Entry Hash'],
            recentAudit.map((a) => [
              el('span', { className: 'mono', text: `#${a.seq}` }),
              el('span', { className: 'mono', text: a.org_id }),
              el('span', { className: 'mono', text: a.action }),
              el('span', { className: 'mono subtle', text: `${a.actor_type}:${a.actor_id}` }),
              el('span', { className: 'mono subtle', text: String(a.entry_hash || '').slice(0, 14) }),
            ]),
            'No customer audit events recorded yet.',
          ),
        ),
        buildSectionPanel(
          'Platform Operator Audit Log',
          'Isolated admin_audit_log (never pollutes customer chains)',
          pill(`${adminAuditLogs.length} recent`),
          buildTable(
            ['Seq', 'Action', 'Actor', 'Timestamp'],
            adminAuditLogs.map((a) => [
              el('span', { className: 'mono', text: `#${a.seq}` }),
              el('span', { className: 'mono', text: a.action }),
              el('span', { className: 'mono subtle', text: a.actor_id }),
              el('span', { className: 'mono subtle', text: shortTime(a.created_at) }),
            ]),
            'No platform operator events recorded yet.',
          ),
        ),
      ]),
    );

    viewport.appendChild(
      buildExplainerCinemaPanel(
        'nhi-as-code',
        EXPLAINER_CONFIG['nhi-as-code'].title,
        EXPLAINER_CONFIG['nhi-as-code'].tagline,
      ),
    );
  }

  // -------------------------------------------------------------------------
  // Tabs 5 & 6: Fusepin & Blastdrum (Brand-Isolated Detonation Plane)
  // -------------------------------------------------------------------------

  function renderDetonationTab(viewport, brand, data) {
    const isFp = brand === 'fusepin';
    const title = isFp ? 'Fusepin' : 'Blastdrum';
    const subtitle = isFp
      ? 'Agentic CI/CD & Repo-Config Adversarial Detonation · Brand-isolated fp_live_ billing, quotas & keys'
      : 'Offline n8n & Dify Visual Workflow Lethal-Trifecta Detonation · Brand-isolated bd_live_ billing, quotas & keys';
    const accentTone = isFp ? 'amber' : 'cyan';
    const k = data.kpis || {};
    const accounts = data.accounts || [];
    const keys = data.keys || [];
    const webhooks = data.recentWebhooks || [];
    const recentSweeps = data.recentSweeps || [];
    const templateFeed = data.templateFeed || null;
    const billingReadiness = data.billingReadiness || [];
    const uniqueCatalog = data.uniqueCatalog || {};
    const checklist = data.checklist || [];
    const tiers = data.tiers || [];

    viewport.appendChild(
      el('div', { className: 'app-hero' }, [
        el('div', null, [
          el('div', { className: 'row-actions', style: { marginBottom: '0.35rem' } }, [
            el('h1', { text: `${title} · Detonation Command` }),
            pill(`Prefix ${data.keyPrefix}`, accentTone, true),
            pill('Brand Isolated', 'emerald'),
          ]),
          el('div', { className: 'muted', text: subtitle }),
          el('div', { className: 'subtle mono', style: { marginTop: '0.3rem' }, text: `${data.publicUrl} · API: ${data.apiUrl} · Snapshot ${shortTime(data.generatedAt)}` }),
        ]),
        el('div', { className: 'app-hero-actions' }, [
          extLink(`Open ${title} ↗`, data.publicUrl, 'btn btn-sm'),
          el('button', { type: 'button', className: 'btn btn-sm', text: 'Refresh', onClick: () => loadAndRenderActiveTab(true) }),
        ]),
      ]),
    );

    // One-time minted key banner if just created
    const lastMinted = state.mintedKeys[brand];
    if (lastMinted) {
      const copyKeyBtn = el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        text: 'Copy License Key',
        onClick: () => copyWithFeedback(lastMinted.plaintextKey, copyKeyBtn),
      });
      const dismissBtn = el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: 'Dismiss',
        onClick: () => {
          delete state.mintedKeys[brand];
          renderDetonationTab(viewport, brand, data);
        },
      });
      viewport.appendChild(
        el('div', { className: 'ops-banner ops-banner-minted mono wrap-anywhere' }, [
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' } }, [
            el('div', null, [
              el('div', { className: 'kpi-label', text: `MINTED ONCE (${title}) — copy now, only SHA-256 hash is persisted` }),
              el('strong', { text: lastMinted.plaintextKey }),
              el('div', { className: 'subtle', text: `Account: ${lastMinted.account?.id || '—'} · Quota: ${lastMinted.account?.sweeps_limit || '—'} sweeps/mo` }),
            ]),
            el('div', { className: 'row-actions' }, [copyKeyBtn, dismissBtn]),
          ]),
        ]),
      );
    }

    // KPI Strip
    viewport.appendChild(
      el('section', { className: 'grid-4' }, [
        buildKpiCard(`${title} MRR`, formatUsd(k.mrrUsd || 0), 'kpi-emerald', `ARR ${formatUsd(k.arrUsd || 0)}`),
        buildKpiCard('Active Subscribers', k.activeAccounts || 0, isFp ? 'kpi-amber' : 'kpi-cyan', `${k.totalAccounts || 0} total ${title} accounts`),
        buildKpiCard('Sweeps Consumed', k.sweepsConsumed || 0, '', 'Current billing cycle total'),
        buildKpiCard('Active License Keys', k.activeKeys || 0, '', `${k.totalKeys || 0} total minted (${data.keyPrefix})`),
      ]),
    );

    // Mint License Key Form
    const tierSelect = el(
      'select',
      { className: 'select' },
      tiers.map((t) => el('option', { value: t.id, text: t.label })),
    );
    const emailInput = el('input', { className: 'input', type: 'email', required: true, placeholder: 'customer@company.com' });
    const mintBtn = el('button', { type: 'submit', className: isFp ? 'btn btn-amber' : 'btn btn-primary', text: `Mint ${data.keyPrefix} Key` });
    const mintBanner = el('div', { className: 'ops-banner hidden' });

    const mintForm = el(
      'form',
      {
        onSubmit: async (ev) => {
          ev.preventDefault();
          mintBtn.disabled = true;
          mintBtn.textContent = 'Minting...';
          try {
            const res = await apiFetch(`/api/apps/${brand}/keys/mint`, {
              method: 'POST',
              body: JSON.stringify({ tier: tierSelect.value, email: emailInput.value.trim() }),
            });
            state.mintedKeys[brand] = res;
            emailInput.value = '';
            await refreshPortfolio();
            await loadAndRenderActiveTab(true);
          } catch (err) {
            mintBanner.textContent = err.message || String(err);
            mintBanner.className = 'ops-banner ops-banner-err';
            mintBtn.disabled = false;
            mintBtn.textContent = `Mint ${data.keyPrefix} Key`;
          }
        },
      },
      [
        mintBanner,
        el('div', { className: 'form-inline' }, [
          el('div', { style: { minWidth: '220px' } }, [el('label', { className: 'field-label', text: 'Subscription Tier' }), tierSelect]),
          el('div', { className: 'field-grow' }, [el('label', { className: 'field-label', text: 'Customer Email' }), emailInput]),
          mintBtn,
        ]),
      ],
    );

    viewport.appendChild(
      buildSectionPanel(
        `Mint ${title} License Key (Manual Issue)`,
        `Server-enforced brand lock (${brand}) · Generates ${data.keyPrefix}* plaintext once and stores SHA-256 hash in D1`,
        pill(data.keyPrefix, accentTone),
        mintForm,
      ),
    );

    // Subscribers & Quotas (with brand-locked Account Controls) + License Keys
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          `${title} Subscribers & Quotas`,
          `Strictly filtered to brand="${brand}" · Reset monthly sweeps or toggle status`,
          pill(`${accounts.length} accounts`),
          buildTable(
            ['Email', 'Tier', 'Status', 'Sweeps', 'Controls'],
            accounts.map((a) => {
              const pct = a.sweeps_limit ? Math.round((Number(a.sweeps_used || 0) / Number(a.sweeps_limit)) * 100) : 0;
              const resetBtn = el('button', {
                type: 'button',
                className: 'btn btn-sm btn-cyan',
                text: 'Reset Sweeps',
                onClick: async () => {
                  resetBtn.disabled = true;
                  try {
                    await apiFetch(`/api/apps/${brand}/accounts/update`, {
                      method: 'POST',
                      body: JSON.stringify({ accountId: a.id, resetSweeps: true }),
                    });
                    setGlobalBanner(`Reset sweep quota for ${a.email}.`, false);
                    await loadAndRenderActiveTab(true);
                  } catch (err) {
                    setGlobalBanner(`Reset failed: ${err.message}`, true);
                    resetBtn.disabled = false;
                  }
                },
              });
              const nextStatus = a.status === 'active' ? 'canceled' : 'active';
              const statusBtn = el('button', {
                type: 'button',
                className: `btn btn-sm ${a.status === 'active' ? 'btn-danger' : 'btn-primary'}`,
                text: a.status === 'active' ? 'Suspend' : 'Activate',
                onClick: async () => {
                  statusBtn.disabled = true;
                  try {
                    await apiFetch(`/api/apps/${brand}/accounts/update`, {
                      method: 'POST',
                      body: JSON.stringify({ accountId: a.id, status: nextStatus }),
                    });
                    setGlobalBanner(`Updated ${a.email} status to ${nextStatus}.`, false);
                    await Promise.all([refreshPortfolio(), loadAndRenderActiveTab(true)]);
                  } catch (err) {
                    setGlobalBanner(`Status update failed: ${err.message}`, true);
                    statusBtn.disabled = false;
                  }
                },
              });
              return [
                el('div', { className: 'wrap-anywhere' }, [el('strong', { text: a.email }), el('div', { className: 'mono subtle', text: `${a.id} · ${a.provider}` })]),
                pill(a.tier, a.tier === 'team' ? 'amber' : 'cyan'),
                pill(a.status, a.status === 'active' ? 'emerald' : 'crimson'),
                el('div', { style: { minWidth: '100px' } }, [
                  el('div', { className: 'mono', text: `${a.sweeps_used} / ${a.sweeps_limit}` }),
                  buildProgressTrack(pct),
                ]),
                el('div', { className: 'row-actions' }, [resetBtn, statusBtn]),
              ];
            }),
            `No ${title} subscribers yet.`,
          ),
        ),
        buildSectionPanel(
          `${title} License Keys`,
          'SHA-256 hashed credentials · One-click instant revocation',
          pill(`${keys.length} keys`),
          buildTable(
            ['Prefix', 'Account', 'Status', 'Last Used', 'Action'],
            keys.map((key) => {
              const revokeBtn = !key.revoked_at
                ? el('button', {
                    type: 'button',
                    className: 'btn btn-danger btn-sm',
                    text: 'Revoke',
                    onClick: async () => {
                      revokeBtn.disabled = true;
                      try {
                        await apiFetch(`/api/apps/${brand}/keys/revoke`, {
                          method: 'POST',
                          body: JSON.stringify({ keyId: key.id }),
                        });
                        setGlobalBanner(`Revoked ${title} key ${key.key_prefix}...`, false);
                        await loadAndRenderActiveTab(true);
                      } catch (err) {
                        setGlobalBanner(`Revoke failed: ${err.message}`, true);
                        revokeBtn.disabled = false;
                      }
                    },
                  })
                : el('span', { className: 'subtle', text: '—' });
              return [
                el('span', { className: 'mono', text: `${key.key_prefix}...` }),
                el('span', { className: 'mono subtle', text: key.account_id }),
                pill(key.revoked_at ? 'revoked' : 'active', key.revoked_at ? 'crimson' : 'emerald'),
                el('span', { className: 'mono subtle', text: shortTime(key.last_used_at) }),
                revokeBtn,
              ];
            }),
            `No ${title} license keys minted yet.`,
          ),
        ),
      ]),
    );

    // Recent Sweep Events & Billing Webhooks
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          `Recent ${title} Sweep Executions`,
          'Live sweep_events quota consumption telemetry',
          pill(`${recentSweeps.length} sweeps`),
          buildTable(
            ['Event ID', 'Account', 'Sweeps', 'Templates', 'Timestamp'],
            recentSweeps.map((s) => [
              el('span', { className: 'mono', text: s.id }),
              el('span', { className: 'mono subtle', text: s.account_id }),
              el('strong', { className: 'mono', text: s.count }),
              el('span', { className: 'mono', text: s.template_count }),
              el('span', { className: 'mono subtle', text: shortTime(s.created_at) }),
            ]),
            `No ${title} sweep executions recorded yet.`,
          ),
        ),
        buildSectionPanel(
          `Recent ${title} Billing Webhooks`,
          'Stripe & Polar idempotency ledger (webhook_events)',
          pill(`${webhooks.length} events`),
          buildTable(
            ['Event ID', 'Provider', 'Type', 'Brand', 'Processed At'],
            webhooks.map((w) => [
              el('span', { className: 'mono', text: w.id }),
              el('span', { className: 'mono', text: w.provider }),
              el('span', { className: 'mono', text: w.event_type }),
              pill(w.brand || 'shared', accentTone),
              el('span', { className: 'mono subtle', text: shortTime(w.processed_at) }),
            ]),
            `No ${title} billing webhooks received yet.`,
          ),
        ),
      ]),
    );

    // Billing Readiness & Live 48h Pro Template Feed
    const missingBilling = billingReadiness.filter((r) => r.status === 'missing').length;
    const feedTemplates = (templateFeed && templateFeed.templates) || [];
    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildSectionPanel(
          `${title} Billing & API Readiness`,
          'Boolean binding & secret checks on peripety-detonation-api (zero secrets rendered)',
          pill(missingBilling === 0 ? 'CORE READY' : `${missingBilling} MISSING`, missingBilling === 0 ? 'emerald' : 'crimson'),
          buildTable(
            ['Subsystem', 'Status', 'Detail'],
            billingReadiness.map((c) => [
              el('strong', { text: c.label }),
              pill(String(c.status || 'optional').toUpperCase(), c.status === 'ready' ? 'emerald' : c.status === 'optional' ? 'cyan' : 'crimson'),
              el('span', { className: 'subtle wrap-anywhere', text: c.detail }),
            ]),
            'Readiness telemetry unavailable.',
          ),
        ),
        buildSectionPanel(
          `${title} 48h Pro Probe Feed`,
          templateFeed ? `Feed v${templateFeed.feedVersion} · Updated ${shortTime(templateFeed.updatedAt)}` : 'Paid /v1/templates/feed probes',
          pill(`${feedTemplates.length} live probes`, accentTone),
          buildTable(
            ['Probe ID', 'Severity', 'Category', 'Summary'],
            feedTemplates.map((t) => [
              el('strong', { className: 'mono', text: t.id }),
              pill(String(t.severity || 'high').toUpperCase(), t.severity === 'critical' ? 'crimson' : 'amber'),
              pill(t.category, 'cyan'),
              el('span', { className: 'subtle', text: t.summary }),
            ]),
            'No live 48h feed templates loaded.',
          ),
        ),
      ]),
    );

    // Unique Product Intelligence Panel (Fusepin 10-Drill Matrix & Oracles vs Blastdrum Index & 6 Engines)
    if (isFp && uniqueCatalog.builtInTemplates) {
      viewport.appendChild(
        el('section', { className: 'grid-2' }, [
          buildSectionPanel(
            'Fusepin Built-In Adversarial CI/CD Drill Templates (10)',
            'Offline synthetic probes targeting claude-code-action, codex-action, run-gemini-cli, CLAUDE.md, .git/config & .mcp.json',
            pill(`${uniqueCatalog.builtInTemplates.length} drills`, 'amber'),
            buildTable(
              ['Template ID', 'Severity', 'Attack Surface'],
              uniqueCatalog.builtInTemplates.map((t) => [
                el('strong', { className: 'mono', text: t.id }),
                pill(t.severity.toUpperCase(), t.severity === 'critical' ? 'crimson' : t.severity === 'high' ? 'amber' : 'cyan'),
                el('span', { className: 'subtle', text: t.surface }),
              ]),
            ),
          ),
          buildSectionPanel(
            '3 Orthogonal Safety Oracles & CLI Runbook',
            'Hard-abort prod secret preflight + synthetic canary isolation',
            pill('Zero Prod Secrets', 'emerald'),
            [
              buildTable(
                ['Oracle', 'Detection Invariant'],
                (uniqueCatalog.oracles || []).map((o) => [el('strong', { className: 'mono', text: o.id }), el('span', { className: 'subtle', text: o.detail })]),
              ),
              el('div', { className: 'divider-top' }, [
                el('div', { className: 'kpi-label', style: { marginBottom: '0.5rem' }, text: 'Fusepin CLI Quick Commands' }),
                buildTable(
                  ['Action', 'Command', 'Copy'],
                  (uniqueCatalog.cliCommands || []).map((cmd) => {
                    const cb = el('button', { type: 'button', className: 'btn btn-sm', text: 'Copy', onClick: () => copyWithFeedback(cmd.command, cb) });
                    return [el('strong', { text: cmd.label }), el('code', { className: 'subtle', text: cmd.command }), cb];
                  }),
                ),
              ]),
            ],
          ),
        ]),
      );
    } else if (!isFp && uniqueCatalog.indexBenchmark) {
      const idx = uniqueCatalog.indexBenchmark;
      viewport.appendChild(
        el('section', { className: 'grid-2' }, [
          buildSectionPanel(
            'Blastdrum Index Live Benchmark Telemetry',
            `${idx.sourcePolicy} · Generated ${shortTime(idx.generatedAt)}`,
            pill(`${idx.totalWorkflowsScanned} workflows`, 'cyan'),
            [
              el('div', { className: 'grid-3', style: { marginBottom: '0.85rem' } }, [
                buildKpiCard('Workflows Audited', idx.totalWorkflowsScanned, 'kpi-cyan', `${idx.n8nWorkflowsScanned} n8n · ${idx.difyWorkflowsScanned} Dify · ${idx.totalReposScanned} repos`),
                buildKpiCard('Failed (Critical)', `${idx.failRatePct}%`, 'kpi-crimson', `${idx.failedCount} workflows · Trifecta ${idx.lethalTrifectaPct}%`),
                buildKpiCard('Passed / Review', `${idx.passRatePct}%`, 'kpi-emerald', `${idx.passedCount} pass · ${idx.manualReviewOnlyCount} manual (${idx.manualReviewRatePct}%)`),
              ]),
              buildTable(
                ['Risk Signal', 'Prevalence'],
                [
                  ['Lethal Trifecta (Untrusted -> LLM -> Sink)', pill(`${idx.lethalTrifectaPct}%`, 'crimson')],
                  ['Opaque Sink (Manual Review Required)', pill(`${idx.opaqueSinkPct}%`, 'amber')],
                  ['2-Turn AI Memory Sleeper', pill(`${idx.memorySleeperPct}%`, 'amber')],
                  ['Expression / Template Injection', pill(`${idx.expressionInjectionPct}%`, 'cyan')],
                  ['Synthetic Canary Leak Triggered', pill(`${idx.canaryLeakTriggeredPct}%`, 'crimson')],
                  ['Code Node AST Sink (JS/Python)', pill(`${idx.codeAstSinkPct}%`, 'violet')],
                ],
              ),
            ],
          ),
          buildSectionPanel(
            '6 Offline DAG Detection Engines & CLI Runbook',
            'Acorn JS + Python Code-node AST analysis + 2-turn mocked-tool simulator',
            pill('Offline DAG Taint', 'cyan'),
            [
              buildTable(
                ['Engine', 'Analysis Scope'],
                (uniqueCatalog.engines || []).map((e) => [el('strong', { className: 'mono', text: e.id }), el('span', { className: 'subtle', text: e.detail })]),
              ),
              el('div', { className: 'divider-top' }, [
                el('div', { className: 'kpi-label', style: { marginBottom: '0.5rem' }, text: 'Blastdrum CLI Quick Commands' }),
                buildTable(
                  ['Action', 'Command', 'Copy'],
                  (uniqueCatalog.cliCommands || []).map((cmd) => {
                    const cb = el('button', { type: 'button', className: 'btn btn-sm', text: 'Copy', onClick: () => copyWithFeedback(cmd.command, cb) });
                    return [el('strong', { text: cmd.label }), el('code', { className: 'subtle', text: cmd.command }), cb];
                  }),
                ),
              ]),
            ],
          ),
        ]),
      );
    }

    // Checklist + Milestones & Quick Links
    const launchDone = checklist.filter((c) => c.category === 'launch' && c.done).length;
    const launchTotal = checklist.filter((c) => c.category === 'launch').length;
    const detMilestones = [
      {
        title: `${title} CLI & Action Live`,
        reached: launchTotal > 0 && launchDone === launchTotal,
        badge: launchDone === launchTotal ? 'READY' : `${launchDone}/${launchTotal}`,
        detail: `Standalone npx ${brand} & composite GitHub Action verified.`,
      },
      {
        title: 'First Paying Customer',
        reached: Number(k.activeAccounts || 0) >= 1,
        badge: Number(k.activeAccounts || 0) >= 1 ? 'UNLOCKED' : '0 PAID',
        detail: `${k.activeAccounts || 0} active Pro ($49) / Team ($199) account(s).`,
      },
      {
        title: '$1k Monthly Recurring Revenue',
        reached: Number(k.mrrUsd || 0) >= 1000,
        badge: `${formatUsd(k.mrrUsd || 0)} / $1k`,
        detail: 'Target initial SaaS traction milestone for 48h probe feed.',
      },
      {
        title: 'Brand Isolation Verified',
        reached: true,
        badge: 'ENFORCED',
        detail: `Strict ${data.keyPrefix} prefix isolation enforced on every API route.`,
      },
    ];

    const detLinks = [
      { label: `${title} Marketing Site`, href: data.publicUrl },
      { label: 'API Health Check', href: `${data.apiUrl}/health` },
      { label: 'Polar Dashboard', href: 'https://polar.sh/dashboard/the-peripety-company-llc' },
      { label: 'Cloudflare Workers', href: 'https://dash.cloudflare.com' },
    ];

    viewport.appendChild(
      el('section', { className: 'grid-2' }, [
        buildChecklistPanel(
          `${title} Founder Execution Checklist`,
          'Persisted live in Cloudflare D1 (perseus_checklists)',
          checklist,
          (id, done) =>
            apiFetch(`/api/apps/${brand}/checklist/toggle`, {
              method: 'POST',
              body: JSON.stringify({ id, done }),
            }),
        ),
        buildMilestonesAndLinksPanel(
          `${title} Growth Milestones & Links`,
          'Brand-isolated launch & revenue readiness',
          pill(isFp ? 'CI/CD Detonation' : 'Workflow DAG Detonation', accentTone),
          detMilestones,
          detLinks,
        ),
      ]),
    );

    const detExplainer = EXPLAINER_CONFIG[brand];
    if (detExplainer) {
      viewport.appendChild(
        buildExplainerCinemaPanel(brand, detExplainer.title, detExplainer.tagline),
      );
    }
  }

  // -------------------------------------------------------------------------
  // Unified Audit Modal & Bootstrapping
  // -------------------------------------------------------------------------

  async function openAuditModal() {
    const modal = document.getElementById('audit-modal');
    const tbody = document.getElementById('audit-modal-tbody');
    modal.classList.remove('hidden');
    clearEl(tbody);
    tbody.appendChild(el('tr', null, el('td', { colspan: 6, className: 'subtle', text: 'Loading audit log...' })));
    try {
      const res = await apiFetch('/api/audit');
      clearEl(tbody);
      const logs = res.logs || [];
      if (logs.length === 0) {
        tbody.appendChild(el('tr', null, el('td', { colspan: 6, className: 'subtle', text: 'No audit events recorded yet.' })));
        return;
      }
      for (const row of logs) {
        tbody.appendChild(
          el('tr', null, [
            el('td', { className: 'mono', text: `#${row.seq}` }),
            el('td', null, pill(row.app_id, 'cyan')),
            el('td', { className: 'mono', text: row.action }),
            el('td', { className: 'mono subtle', text: row.actor_id }),
            el('td', { className: 'mono subtle wrap-anywhere', text: row.details_json }),
            el('td', { className: 'mono subtle', text: shortTime(row.created_at) }),
          ]),
        );
      }
    } catch (err) {
      clearEl(tbody);
      tbody.appendChild(el('tr', null, el('td', { colspan: 6, className: 'subtle', text: `Error: ${err.message}` })));
    }
  }

  async function enterAuthenticatedConsole(sessionInfo) {
    state.session = sessionInfo;
    document.getElementById('auth-gate').classList.add('hidden');
    document.getElementById('command-app').classList.remove('hidden');
    document.getElementById('session-badge').textContent = `Session ${sessionInfo.sessionPrefix} · exp ${shortTime(sessionInfo.expiresAt)}`;
    setGateBanner('', false);
    setGlobalBanner('', false);

    updateTabSelectionUi(state.activeTab);
    await Promise.all([refreshPortfolio(), loadAndRenderActiveTab(true)]);
  }

  async function bootstrap() {
    // Wire login form
    document.getElementById('login-form').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      const btn = document.getElementById('login-submit-btn');
      const tokenInput = document.getElementById('master-token-input');
      const token = tokenInput.value.trim();
      if (!token) {
        setGateBanner('Please enter your PERSEUS_ADMIN_TOKEN.', true);
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Authenticating...';
      setGateBanner('', false);
      try {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        sessionStorage.setItem(STORAGE_TOKEN, res.token);
        tokenInput.value = '';
        await enterAuthenticatedConsole({
          sessionPrefix: res.sessionPrefix,
          expiresAt: res.expiresAt,
        });
      } catch (err) {
        setGateBanner(err.message || 'Authentication failed.', true);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Unlock Perseus Command Platform';
      }
    });

    // Wire tabs
    document.getElementById('app-tablist').addEventListener('click', function (ev) {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-tab]') : null;
      if (!btn) return;
      selectTab(btn.getAttribute('data-tab'), false);
    });

    window.addEventListener('hashchange', function () {
      if (!state.session) return;
      const next = resolveInitialTab();
      if (next !== state.activeTab) selectTab(next, false);
    });

    // Wire header controls
    document.getElementById('refresh-all-btn').addEventListener('click', async function () {
      setGlobalBanner('Refreshing live telemetry across all 6 Perseus apps...', false);
      await Promise.all([refreshPortfolio(), loadAndRenderActiveTab(true)]);
      setGlobalBanner('Telemetry refreshed.', false);
    });

    document.getElementById('open-audit-btn').addEventListener('click', openAuditModal);
    document.getElementById('close-audit-btn').addEventListener('click', function () {
      document.getElementById('audit-modal').classList.add('hidden');
    });
    document.getElementById('audit-modal').addEventListener('click', function (ev) {
      if (ev.target === ev.currentTarget) {
        document.getElementById('audit-modal').classList.add('hidden');
      }
    });

    document.getElementById('logout-btn').addEventListener('click', async function () {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST', body: '{}' });
      } catch {}
      lockConsole('Signed out and revoked server-side D1 session.', false);
    });

    document.getElementById('revoke-all-btn').addEventListener('click', async function () {
      try {
        await apiFetch('/api/auth/revoke-all', { method: 'POST', body: '{}' });
      } catch {}
      lockConsole('Revoked ALL active Perseus operator sessions in D1.', false);
    });

    // Attempt session resume if sessionStorage holds an active token
    if (getSessionToken()) {
      try {
        const info = await apiFetch('/api/auth/session');
        if (info && info.authenticated) {
          await enterAuthenticatedConsole(info);
          return;
        }
      } catch {}
      lockConsole('', false);
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();

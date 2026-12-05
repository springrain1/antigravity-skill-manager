import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { resolveLang, createT, translateError } from './i18n.js';

const app = new App({ name: 'Skills Manager', version: '1.1.0' }, {});

const ui = {
  state: null,
  hostLocale: '',
  busy: false,
  view: 'all', // 'all' | 'enabled' | 'disabled' | 'ungrouped' | 'group:<id>'
  source: 'all',
  sort: 'name',
  search: '',
  selected: new Set(),
  lastClickedKey: null,
  toastTimer: null,
};

const els = {
  scopeSelect: document.getElementById('scopeSelect'),
  addProjectBtn: document.getElementById('addProjectBtn'),
  removeProjectBtn: document.getElementById('removeProjectBtn'),
  refreshBtn: document.getElementById('refreshBtn'),
  langBtn: document.getElementById('langBtn'),
  statsPills: document.getElementById('statsPills'),
  scopeHint: document.getElementById('scopeHint'),
  viewNav: document.getElementById('viewNav'),
  groupList: document.getElementById('groupList'),
  newGroupBtn: document.getElementById('newGroupBtn'),
  searchInput: document.getElementById('searchInput'),
  sourceFilter: document.getElementById('sourceFilter'),
  sortSelect: document.getElementById('sortSelect'),
  batchBar: document.getElementById('batchBar'),
  selectAllCheck: document.getElementById('selectAllCheck'),
  selectionText: document.getElementById('selectionText'),
  batchEnableBtn: document.getElementById('batchEnableBtn'),
  batchDisableBtn: document.getElementById('batchDisableBtn'),
  batchAddGroupBtn: document.getElementById('batchAddGroupBtn'),
  batchRemoveGroupBtn: document.getElementById('batchRemoveGroupBtn'),
  clearSelectBtn: document.getElementById('clearSelectBtn'),
  skillsList: document.getElementById('skillsList'),
  modalRoot: document.getElementById('modalRoot'),
  toast: document.getElementById('toast'),
};

function currentLang() {
  return resolveLang(
    ui.state?.localePref,
    ui.hostLocale,
    typeof navigator !== 'undefined' ? navigator.language : 'en',
  );
}

function t(key, vars) {
  return createT(currentLang())(key, vars);
}

function applyStaticI18n() {
  const lang = currentLang();
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = t('appTitle');
  for (const el of document.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  }
  for (const el of document.querySelectorAll('[data-i18n-title]')) {
    el.title = t(el.dataset.i18nTitle);
  }
  for (const el of document.querySelectorAll('[data-i18n-aria]')) {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  }
  els.langBtn.textContent = lang === 'zh' ? 'EN' : '中文';
  els.langBtn.title = t('switchLangTitle');
}

function showToast(msg, isError = false) {
  if (!msg) return;
  els.toast.textContent = msg;
  els.toast.className = isError ? 'toast error' : 'toast';
  els.toast.hidden = false;
  clearTimeout(ui.toastTimer);
  ui.toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, isError ? 4200 : 2400);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTokens(n) {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function activeGroupId() {
  return ui.view.startsWith('group:') ? ui.view.slice('group:'.length) : null;
}

function getFilteredSkills() {
  if (!ui.state) return [];
  const q = ui.search.trim().toLowerCase();
  const gid = activeGroupId();
  let groupSet = null;
  if (gid) {
    const grp = ui.state.groups.find((g) => g.id === gid);
    groupSet = new Set(grp ? grp.skills : []);
  }

  let list = ui.state.skills.filter((s) => {
    if (ui.source !== 'all' && s.source !== ui.source) return false;
    if (ui.view === 'enabled' && !s.effectiveEnabled) return false;
    if (ui.view === 'disabled' && s.effectiveEnabled) return false;
    if (ui.view === 'ungrouped' && s.groups.length > 0) return false;
    if (groupSet && !groupSet.has(s.key)) return false;

    if (q) {
      const hay = [
        s.name,
        s.folder,
        s.description,
        s.pluginName || '',
        ...s.groups.map((g) => g.name),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (ui.sort === 'tokens') {
    list = [...list].sort((a, b) => b.tokenEstimate - a.tokenEstimate || a.name.localeCompare(b.name));
  } else if (ui.sort === 'disabled') {
    list = [...list].sort(
      (a, b) => Number(a.effectiveEnabled) - Number(b.effectiveEnabled) || a.name.localeCompare(b.name),
    );
  } else {
    list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  }

  return list;
}

function applyNewState(nextState, toastMsg) {
  if (!nextState) return;
  ui.state = nextState;

  const validKeys = new Set(nextState.skills.filter((s) => s.excludable).map((s) => s.key));
  for (const k of [...ui.selected]) {
    if (!validKeys.has(k)) ui.selected.delete(k);
  }

  const gid = activeGroupId();
  if (gid && !nextState.groups.some((g) => g.id === gid)) {
    ui.view = 'all';
  }

  render();
  if (toastMsg) showToast(toastMsg);
}

async function callTool(name, args = {}, { toast } = {}) {
  ui.busy = true;
  renderBusy();
  try {
    const res = await app.callServerTool({ name, arguments: args });
    if (res?.isError) {
      const errText = translateError(res?.content?.[0]?.text, currentLang());
      showToast(errText, true);
      return null;
    }
    if (res?.structuredContent) {
      applyNewState(res.structuredContent, toast || '');
    }
    return res;
  } catch (err) {
    showToast(translateError(err instanceof Error ? err.message : String(err), currentLang()), true);
    return null;
  } finally {
    ui.busy = false;
    renderBusy();
  }
}

function renderBusy() {
  els.refreshBtn.disabled = ui.busy;
  els.scopeSelect.disabled = ui.busy;
  els.langBtn.disabled = ui.busy;
}

function scopeDisplayName(s) {
  return s?.isGlobal ? t('globalScopeName') : String(s?.name || '');
}

function renderScopes() {
  const { scopes, activeScopeId, activeScope } = ui.state;
  els.scopeSelect.innerHTML = scopes
    .map((s) => {
      const suffix = s.excludedCount > 0 ? t('scopeDisabledSuffix', { count: s.excludedCount }) : '';
      const prefix = s.isGlobal ? '🌐 ' : s.isCustom ? '📁 ' : '';
      return `<option value="${escapeHtml(s.id)}" ${s.id === activeScopeId ? 'selected' : ''}>${escapeHtml(prefix + scopeDisplayName(s) + suffix)}</option>`;
    })
    .join('');

  els.removeProjectBtn.hidden = !activeScope?.isCustom;

  if (activeScope?.isGlobal) {
    els.scopeHint.textContent = t('globalHint', {
      path: activeScope.manifestPaths?.[0] || '~/.gemini/config/skills.json',
    });
    els.scopeHint.className = 'scope-hint warn';
  } else {
    const mp = activeScope?.manifestPaths?.[0] || '';
    els.scopeHint.textContent = mp
      ? t('projectHintWithPath', { path: mp })
      : t('projectHint');
    els.scopeHint.className = 'scope-hint';
  }
}

function renderStats() {
  const { stats } = ui.state;
  const pct = stats.totalTokens > 0 ? Math.round((stats.enabledTokens / stats.totalTokens) * 100) : 100;
  els.statsPills.innerHTML = `
    <span class="stat-pill">${escapeHtml(t('statEnabled', { enabled: stats.enabledCount, total: stats.excludableCount }))}</span>
    <span class="stat-pill">${escapeHtml(t('statTokens', { enabled: formatTokens(stats.enabledTokens), total: formatTokens(stats.totalTokens) }))}
      <span class="token-bar" title="${escapeHtml(t('statTokensBarTitle', { pct }))}"><span class="token-bar-fill" style="width:${pct}%"></span></span>
    </span>
    ${
      stats.savedTokens > 0
        ? `<span class="stat-pill saved">${escapeHtml(t('statSaved', { saved: formatTokens(stats.savedTokens), count: stats.excludedCount }))}</span>`
        : `<span class="stat-pill">${escapeHtml(t('statNoneExcluded'))}</span>`
    }
  `;
}

function renderSidebar() {
  const { skills, groups } = ui.state;
  const counts = {
    all: skills.length,
    enabled: skills.filter((s) => s.effectiveEnabled).length,
    disabled: skills.filter((s) => !s.effectiveEnabled).length,
    ungrouped: skills.filter((s) => s.groups.length === 0).length,
  };

  const views = [
    { id: 'all', label: t('viewAll'), count: counts.all },
    { id: 'enabled', label: t('viewEnabled'), count: counts.enabled },
    { id: 'disabled', label: t('viewDisabled'), count: counts.disabled },
    { id: 'ungrouped', label: t('viewUngrouped'), count: counts.ungrouped },
  ];

  els.viewNav.innerHTML = views
    .map(
      (v) => `
      <div class="nav-item ${ui.view === v.id ? 'active' : ''}" data-view="${v.id}">
        <span>${escapeHtml(v.label)}</span>
        <span class="nav-count">${v.count}</span>
      </div>`,
    )
    .join('');

  if (groups.length === 0) {
    els.groupList.innerHTML = `<div class="group-empty">${escapeHtml(t('groupEmpty'))}</div>`;
    return;
  }

  els.groupList.innerHTML = groups
    .map((g) => {
      const isAct = ui.view === `group:${g.id}`;
      return `
        <div class="group-card ${isAct ? 'active' : ''}" data-group-id="${escapeHtml(g.id)}">
          <div class="group-head">
            <span class="group-name" title="${escapeHtml(g.name)}">${escapeHtml(g.name)}</span>
            <span class="nav-count">${g.enabledCount}/${g.validCount}</span>
          </div>
          <div class="group-actions">
            <button class="btn btn-xs" data-gact="enable" data-gid="${escapeHtml(g.id)}" title="${escapeHtml(t('groupEnableTitle'))}">${escapeHtml(t('groupEnable'))}</button>
            <button class="btn btn-xs" data-gact="disable" data-gid="${escapeHtml(g.id)}" title="${escapeHtml(t('groupDisableTitle'))}">${escapeHtml(t('groupDisable'))}</button>
            <button class="btn btn-xs" data-gact="only" data-gid="${escapeHtml(g.id)}" title="${escapeHtml(t('groupOnlyTitle'))}">${escapeHtml(t('groupOnly'))}</button>
            <button class="btn btn-xs" data-gact="rename" data-gid="${escapeHtml(g.id)}" title="${escapeHtml(t('groupRenameTitle'))}">✎</button>
            <button class="btn btn-xs btn-danger" data-gact="delete" data-gid="${escapeHtml(g.id)}" title="${escapeHtml(t('groupDeleteTitle'))}">✕</button>
          </div>
        </div>`;
    })
    .join('');
}

function sourceBadgeHtml(s) {
  if (s.source === 'user_global') return `<span class="badge badge-global">${escapeHtml(t('badgeGlobal'))}</span>`;
  if (s.source === 'builtin') return `<span class="badge badge-builtin">${escapeHtml(t('badgeBuiltin'))}</span>`;
  if (s.source === 'plugin') return `<span class="badge badge-plugin">${escapeHtml(t('badgePlugin', { name: s.pluginName || '' }))}</span>`;
  return `<span class="badge badge-workspace">${escapeHtml(t('badgeWorkspace'))}</span>`;
}

function renderList() {
  const filtered = getFilteredSkills();
  const selectable = filtered.filter((s) => s.excludable);
  const selectedInFiltered = selectable.filter((s) => ui.selected.has(s.key)).length;
  const totalSelected = ui.selected.size;

  els.selectAllCheck.disabled = selectable.length === 0;
  els.selectAllCheck.checked = selectable.length > 0 && selectedInFiltered === selectable.length;
  els.selectAllCheck.indeterminate = selectedInFiltered > 0 && selectedInFiltered < selectable.length;

  els.selectionText.textContent =
    totalSelected > 0
      ? t('selectedCount', { count: totalSelected })
      : t('selectAll', { count: selectable.length });
  els.batchBar.className = totalSelected > 0 ? 'batch-bar has-selection' : 'batch-bar';
  els.batchEnableBtn.disabled = totalSelected === 0 || ui.busy;
  els.batchDisableBtn.disabled = totalSelected === 0 || ui.busy;
  els.batchAddGroupBtn.disabled = totalSelected === 0 || ui.busy;
  els.clearSelectBtn.hidden = totalSelected === 0;

  const gid = activeGroupId();
  els.batchRemoveGroupBtn.hidden = !gid;
  els.batchRemoveGroupBtn.disabled = totalSelected === 0 || ui.busy;

  if (filtered.length === 0) {
    els.skillsList.innerHTML = `<div class="empty-state">${escapeHtml(t('emptySkills'))}</div>`;
    return;
  }

  els.skillsList.innerHTML = filtered
    .map((s) => {
      const checked = ui.selected.has(s.key);
      const showFolderBadge = s.folder !== s.name;
      const groupPills = s.groups
        .map(
          (g) =>
            `<span class="badge badge-group"><span>${escapeHtml(g.name)}</span><button type="button" class="badge-group-rm" data-rm-group-id="${escapeHtml(g.id)}" data-rm-skill-key="${escapeHtml(s.key)}" title="${escapeHtml(t('removeGroupBadgeTitle', { name: g.name }))}" aria-label="${escapeHtml(t('removeGroupBadgeAria', { name: g.name }))}">×</button></span>`,
        )
        .join('');
      const globalWarn = s.excludedGlobally
        ? `<span class="badge badge-warn" title="${escapeHtml(t('badgeGlobalOffTitle'))}">${escapeHtml(t('badgeGlobalOff'))}</span>`
        : '';
      const nonExclNote = !s.excludable
        ? s.source === 'plugin'
          ? t('pluginControlledReason', { name: s.pluginName || '' })
          : s.nonExcludableReason || t('switchNonExcludable')
        : '';
      const switchTitle = !s.excludable
        ? nonExclNote
        : s.excludedGlobally
          ? t('switchExcludedGlobal')
          : s.enabled
            ? t('switchClickDisable')
            : t('switchClickEnable');

      return `
        <div class="skill-row ${checked ? 'is-selected' : ''} ${!s.effectiveEnabled ? 'is-disabled' : ''}" data-key="${escapeHtml(s.key)}">
          <input
            type="checkbox"
            class="skill-check"
            data-select-key="${escapeHtml(s.key)}"
            ${checked ? 'checked' : ''}
            ${s.excludable ? '' : 'disabled'}
            title="${escapeHtml(s.excludable ? t('multiSelectTitle') : switchTitle)}"
          />
          <div class="skill-body">
            <div class="skill-head">
              <span class="skill-name">${escapeHtml(s.name)}</span>
              ${showFolderBadge ? `<span class="badge" title="${escapeHtml(t('badgeFolderTitle'))}">${escapeHtml(s.folder)}</span>` : ''}
              ${sourceBadgeHtml(s)}
              ${globalWarn}
              ${groupPills}
              <span class="badge badge-tok" title="${escapeHtml(t('badgeTokenTitle'))}">~${s.tokenEstimate} tok</span>
            </div>
            <div class="skill-desc" title="${escapeHtml(s.description)}">${escapeHtml(s.description || t('noDescription'))}</div>
            ${!s.excludable ? `<div class="skill-meta-note">${escapeHtml(nonExclNote)}</div>` : ''}
          </div>
          <label class="switch" title="${escapeHtml(switchTitle)}">
            <input
              type="checkbox"
              data-toggle-key="${escapeHtml(s.key)}"
              ${s.enabled ? 'checked' : ''}
              ${s.excludable ? '' : 'disabled'}
            />
            <span class="slider"></span>
          </label>
        </div>`;
    })
    .join('');
}

function render() {
  applyStaticI18n();
  if (!ui.state) return;
  renderScopes();
  renderStats();
  renderSidebar();
  renderList();
}

// ---------- Custom Modal Helpers (no alert/confirm/prompt) ----------

function closeModal() {
  els.modalRoot.hidden = true;
  els.modalRoot.innerHTML = '';
}

function openModal(html, onBind) {
  els.modalRoot.innerHTML = `<div class="modal-card">${html}</div>`;
  els.modalRoot.hidden = false;
  onBind(els.modalRoot.querySelector('.modal-card'));
}

function showNewGroupModal(prefillSelected = true) {
  const selCount = ui.selected.size;
  openModal(
    `
      <h3 class="modal-title">${escapeHtml(t('modalNewGroupTitle'))}</h3>
      <label class="field-label">
        ${escapeHtml(t('modalGroupNameLabel'))}
        <input id="mGroupName" class="text-input" placeholder="${escapeHtml(t('modalGroupNamePlaceholder'))}" autofocus />
      </label>
      ${
        selCount > 0
          ? `<label class="modal-check-item">
               <input type="checkbox" id="mIncludeSelected" ${prefillSelected ? 'checked' : ''} />
               <span>${t('modalIncludeSelected', { count: selCount })}</span>
             </label>`
          : ''
      }
      <div class="modal-actions">
        <button class="btn" id="mCancel">${escapeHtml(t('modalCancel'))}</button>
        <button class="btn btn-primary" id="mOk">${escapeHtml(t('modalCreate'))}</button>
      </div>
    `,
    (card) => {
      const input = card.querySelector('#mGroupName');
      const submit = async () => {
        const name = input.value.trim();
        if (!name) {
          showToast(t('toastEnterGroupName'), true);
          return;
        }
        const inc = card.querySelector('#mIncludeSelected')?.checked;
        const skills = inc ? [...ui.selected] : [];
        closeModal();
        const res = await callTool(
          'app_save_group',
          { name, skills, scopeId: ui.state?.activeScopeId },
          { toast: t('toastGroupSaved', { name }) },
        );
        if (res && inc) {
          ui.selected.clear();
          ui.lastClickedKey = null;
          renderList();
        }
      };
      card.querySelector('#mCancel').onclick = closeModal;
      card.querySelector('#mOk').onclick = submit;
      input.onkeydown = (e) => {
        if (e.key === 'Enter') submit();
        if (e.key === 'Escape') closeModal();
      };
      setTimeout(() => input.focus(), 10);
    },
  );
}

function showRenameGroupModal(group) {
  openModal(
    `
      <h3 class="modal-title">${escapeHtml(t('modalRenameGroupTitle'))}</h3>
      <label class="field-label">
        ${escapeHtml(t('modalNewNameLabel'))}
        <input id="mGroupName" class="text-input" value="${escapeHtml(group.name)}" />
      </label>
      <div class="modal-actions">
        <button class="btn" id="mCancel">${escapeHtml(t('modalCancel'))}</button>
        <button class="btn btn-primary" id="mOk">${escapeHtml(t('modalSave'))}</button>
      </div>
    `,
    (card) => {
      const input = card.querySelector('#mGroupName');
      const submit = async () => {
        const name = input.value.trim();
        if (!name) {
          showToast(t('toastNameEmpty'), true);
          return;
        }
        closeModal();
        await callTool(
          'app_save_group',
          { id: group.id, name, scopeId: ui.state?.activeScopeId },
          { toast: t('toastGroupSaved', { name }) },
        );
      };
      card.querySelector('#mCancel').onclick = closeModal;
      card.querySelector('#mOk').onclick = submit;
      input.onkeydown = (e) => {
        if (e.key === 'Enter') submit();
        if (e.key === 'Escape') closeModal();
      };
      setTimeout(() => {
        input.focus();
        input.select();
      }, 10);
    },
  );
}

function showDeleteGroupModal(group) {
  openModal(
    `
      <h3 class="modal-title">${escapeHtml(t('modalDeleteGroupTitle', { name: group.name }))}</h3>
      <div style="font-size:12px;color:var(--fg-2);">${escapeHtml(t('modalDeleteGroupDesc'))}</div>
      <div class="modal-actions">
        <button class="btn" id="mCancel">${escapeHtml(t('modalCancel'))}</button>
        <button class="btn btn-danger" id="mOk">${escapeHtml(t('modalConfirmDelete'))}</button>
      </div>
    `,
    (card) => {
      card.querySelector('#mCancel').onclick = closeModal;
      card.querySelector('#mOk').onclick = async () => {
        closeModal();
        await callTool(
          'app_delete_group',
          { id: group.id, scopeId: ui.state?.activeScopeId },
          { toast: t('toastGroupDeleted') },
        );
      };
    },
  );
}

function showAddToGroupModal() {
  const groups = ui.state?.groups || [];
  if (groups.length === 0) {
    showNewGroupModal(true);
    return;
  }
  const selKeys = [...ui.selected];
  openModal(
    `
      <h3 class="modal-title">${escapeHtml(t('modalAddToGroupTitle', { count: selKeys.length }))}</h3>
      <div class="modal-check-list">
        ${groups
          .map(
            (g) => `
          <label class="modal-check-item">
            <input type="checkbox" value="${escapeHtml(g.id)}" />
            <span>${escapeHtml(g.name)}</span>
            <span class="nav-count" style="margin-left:auto;">${escapeHtml(t('modalGroupMemberCount', { count: g.validCount }))}</span>
          </label>`,
          )
          .join('')}
      </div>
      <div class="modal-actions" style="justify-content:space-between;">
        <button class="btn" id="mCreateNew">${escapeHtml(t('modalCreateNewGroup'))}</button>
        <div style="display:flex;gap:8px;">
          <button class="btn" id="mCancel">${escapeHtml(t('modalCancel'))}</button>
          <button class="btn btn-primary" id="mOk">${escapeHtml(t('modalAdd'))}</button>
        </div>
      </div>
    `,
    (card) => {
      card.querySelector('#mCancel').onclick = closeModal;
      card.querySelector('#mCreateNew').onclick = () => {
        closeModal();
        showNewGroupModal(true);
      };
      card.querySelector('#mOk').onclick = async () => {
        const picked = [...card.querySelectorAll('input[type="checkbox"]:checked')].map((el) => el.value);
        if (picked.length === 0) {
          showToast(t('toastSelectGroup'), true);
          return;
        }
        closeModal();
        for (const groupId of picked) {
          const res = await callTool('app_modify_group_members', {
            groupId,
            keys: selKeys,
            action: 'add',
            scopeId: ui.state?.activeScopeId,
          });
          if (!res) return;
        }
        ui.selected.clear();
        ui.lastClickedKey = null;
        renderList();
        showToast(t('toastAddedToGroups', { count: selKeys.length, groups: picked.length }));
      };
    },
  );
}

function showAddProjectModal() {
  openModal(
    `
      <h3 class="modal-title">${escapeHtml(t('modalAddProjectTitle'))}</h3>
      <label class="field-label">
        ${escapeHtml(t('modalProjectPathLabel'))}
        <input id="mProjPath" class="text-input" placeholder="${escapeHtml(t('modalProjectPathPlaceholder'))}" />
      </label>
      <label class="field-label">
        ${escapeHtml(t('modalProjectNameLabel'))}
        <input id="mProjName" class="text-input" placeholder="${escapeHtml(t('modalProjectNamePlaceholder'))}" />
      </label>
      <div class="modal-actions">
        <button class="btn" id="mCancel">${escapeHtml(t('modalCancel'))}</button>
        <button class="btn btn-primary" id="mOk">${escapeHtml(t('modalAdd'))}</button>
      </div>
    `,
    (card) => {
      const pathInput = card.querySelector('#mProjPath');
      const nameInput = card.querySelector('#mProjName');
      const submit = async () => {
        const p = pathInput.value.trim();
        if (!p) {
          showToast(t('toastEnterProjectPath'), true);
          return;
        }
        closeModal();
        await callTool(
          'app_add_project',
          { path: p, name: nameInput.value.trim() || undefined },
          { toast: t('toastProjectAdded') },
        );
      };
      card.querySelector('#mCancel').onclick = closeModal;
      card.querySelector('#mOk').onclick = submit;
      pathInput.onkeydown = (e) => {
        if (e.key === 'Enter') submit();
        if (e.key === 'Escape') closeModal();
      };
      setTimeout(() => pathInput.focus(), 10);
    },
  );
}

// ---------- Event Listeners ----------

els.modalRoot.addEventListener('click', (e) => {
  if (e.target === els.modalRoot) closeModal();
});

els.scopeSelect.addEventListener('change', () => {
  ui.selected.clear();
  ui.lastClickedKey = null;
  callTool('app_get_state', { scopeId: els.scopeSelect.value });
});

els.refreshBtn.addEventListener('click', () => {
  callTool('app_get_state', { scopeId: ui.state?.activeScopeId }, { toast: t('toastRefreshed') });
});

els.langBtn.addEventListener('click', async () => {
  const nextLocale = currentLang() === 'zh' ? 'en' : 'zh';
  await callTool(
    'app_set_locale',
    { locale: nextLocale, scopeId: ui.state?.activeScopeId },
    { toast: createT(nextLocale)('toastLocaleChanged') },
  );
});

els.addProjectBtn.addEventListener('click', showAddProjectModal);

els.removeProjectBtn.addEventListener('click', () => {
  const scope = ui.state?.activeScope;
  if (!scope?.isCustom) return;
  callTool(
    'app_remove_custom_project',
    { id: scope.id, scopeId: scope.id },
    { toast: t('toastProjectRemoved') },
  );
});

els.newGroupBtn.addEventListener('click', () => showNewGroupModal(true));

els.viewNav.addEventListener('click', (e) => {
  const item = e.target.closest('[data-view]');
  if (!item) return;
  ui.view = item.dataset.view;
  renderSidebar();
  renderList();
});

els.groupList.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-gact]');
  if (btn) {
    e.stopPropagation();
    const act = btn.dataset.gact;
    const gid = btn.dataset.gid;
    const grp = ui.state?.groups.find((g) => g.id === gid);
    if (!grp) return;
    if (act === 'enable' || act === 'disable' || act === 'only') {
      const keyMap = {
        enable: 'toastGroupAppliedEnable',
        disable: 'toastGroupAppliedDisable',
        only: 'toastGroupAppliedOnly',
      };
      callTool(
        'app_apply_group',
        { scopeId: ui.state.activeScopeId, groupId: gid, mode: act },
        { toast: t(keyMap[act], { name: grp.name }) },
      );
    } else if (act === 'rename') {
      showRenameGroupModal(grp);
    } else if (act === 'delete') {
      showDeleteGroupModal(grp);
    }
    return;
  }

  const card = e.target.closest('[data-group-id]');
  if (card) {
    ui.view = `group:${card.dataset.groupId}`;
    renderSidebar();
    renderList();
  }
});

els.searchInput.addEventListener('input', () => {
  ui.search = els.searchInput.value;
  renderList();
});

els.sourceFilter.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-source]');
  if (!btn) return;
  ui.source = btn.dataset.source;
  for (const b of els.sourceFilter.querySelectorAll('.seg-btn')) {
    b.classList.toggle('active', b === btn);
  }
  renderList();
});

els.sortSelect.addEventListener('change', () => {
  ui.sort = els.sortSelect.value;
  renderList();
});

els.selectAllCheck.addEventListener('change', () => {
  const selectable = getFilteredSkills().filter((s) => s.excludable);
  if (els.selectAllCheck.checked) {
    for (const s of selectable) ui.selected.add(s.key);
  } else {
    for (const s of selectable) ui.selected.delete(s.key);
  }
  renderList();
});

els.clearSelectBtn.addEventListener('click', () => {
  ui.selected.clear();
  ui.lastClickedKey = null;
  renderList();
});

els.batchEnableBtn.addEventListener('click', async () => {
  if (ui.selected.size === 0 || !ui.state) return;
  const count = ui.selected.size;
  await callTool(
    'app_set_skills_enabled',
    { scopeId: ui.state.activeScopeId, keys: [...ui.selected], enabled: true },
    { toast: t('toastEnabledSkills', { count }) },
  );
});

els.batchDisableBtn.addEventListener('click', async () => {
  if (ui.selected.size === 0 || !ui.state) return;
  const count = ui.selected.size;
  await callTool(
    'app_set_skills_enabled',
    { scopeId: ui.state.activeScopeId, keys: [...ui.selected], enabled: false },
    { toast: t('toastDisabledSkills', { count }) },
  );
});

els.batchAddGroupBtn.addEventListener('click', showAddToGroupModal);

els.batchRemoveGroupBtn.addEventListener('click', async () => {
  const gid = activeGroupId();
  if (!gid || ui.selected.size === 0 || !ui.state) return;
  const keys = [...ui.selected];
  ui.selected.clear();
  ui.lastClickedKey = null;
  await callTool(
    'app_modify_group_members',
    { groupId: gid, keys, action: 'remove', scopeId: ui.state.activeScopeId },
    { toast: t('toastRemovedFromGroup', { count: keys.length }) },
  );
});

els.skillsList.addEventListener('click', (e) => {
  const rmBtn = e.target.closest('button[data-rm-group-id]');
  if (rmBtn) {
    e.stopPropagation();
    if (ui.busy || !ui.state) return;
    callTool(
      'app_modify_group_members',
      {
        groupId: rmBtn.dataset.rmGroupId,
        keys: [rmBtn.dataset.rmSkillKey],
        action: 'remove',
        scopeId: ui.state.activeScopeId,
      },
      { toast: t('toastRemovedFromGroup', { count: 1 }) },
    );
    return;
  }

  const chk = e.target.closest('input[data-select-key]');
  if (!chk) return;
  const key = chk.dataset.selectKey;
  const filtered = getFilteredSkills().filter((s) => s.excludable);

  if (e.shiftKey && ui.lastClickedKey) {
    const idxA = filtered.findIndex((s) => s.key === ui.lastClickedKey);
    const idxB = filtered.findIndex((s) => s.key === key);
    if (idxA !== -1 && idxB !== -1) {
      const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
      for (let i = start; i <= end; i++) {
        if (chk.checked) ui.selected.add(filtered[i].key);
        else ui.selected.delete(filtered[i].key);
      }
      ui.lastClickedKey = key;
      renderList();
      return;
    }
  }

  if (chk.checked) ui.selected.add(key);
  else ui.selected.delete(key);
  ui.lastClickedKey = key;
  renderList();
});

els.skillsList.addEventListener('change', (e) => {
  const toggle = e.target.closest('input[data-toggle-key]');
  if (!toggle || !ui.state) return;
  const key = toggle.dataset.toggleKey;
  callTool(
    'app_set_skills_enabled',
    { scopeId: ui.state.activeScopeId, keys: [key], enabled: toggle.checked },
    { toast: t(toggle.checked ? 'toastEnabledSkills' : 'toastDisabledSkills', { count: 1 }) },
  );
});

// ---------- MCP App Lifecycle (register handlers BEFORE connect) ----------

function applyHostContext(ctx) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (typeof ctx.locale === 'string' && ctx.locale !== ui.hostLocale) {
    ui.hostLocale = ctx.locale;
    render();
  }
}

app.ontoolinput = () => {
  if (!ui.state) {
    els.skillsList.innerHTML = `<div class="empty-state">${escapeHtml(t('loadingSkills'))}</div>`;
  }
};

app.ontoolresult = (result) => {
  if (result?.structuredContent) {
    applyNewState(result.structuredContent);
  }
};

app.onhostcontextchanged = (ctx) => {
  applyHostContext(ctx);
};

async function boot() {
  applyStaticI18n();
  try {
    await app.connect();
    applyHostContext(app.getHostContext());
    if (!ui.state) {
      await callTool('app_get_state', {});
    }
  } catch (err) {
    els.skillsList.innerHTML = `<div class="empty-state">${escapeHtml(t('initFailed', { msg: err instanceof Error ? err.message : String(err) }))}</div>`;
  }
}

boot();

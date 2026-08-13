'use strict';

/**
 * ConditionUI — визуальный конструктор условий преобразования.
 *
 * Управляет состоянием (массив condition-конфигов) и рендерит карточки условий.
 * Является глобальным объектом — inline-обработчики карточек вызывают его методы.
 *
 * Архитектура:
 *   - Состояние хранится в замыкании (conditions, csvHeaders, onConditionsChange).
 *   - Каждое изменение состояния → notify() → caller получает свежий массив conditions.
 *   - render() полностью перерисовывает список (идемпотентно, не зависит от предыдущего DOM).
 *   - Inline-обработчики используют _prefixedMethods(), публично доступных через return.
 */
const ConditionUI = (() => {

  // ================================================================
  // СОСТОЯНИЕ
  // ================================================================

  let conditions         = [];    // массив condition-конфигов
  let csvHeaders         = [];    // заголовки загруженного CSV
  let onConditionsChange = null;  // callback: fn(conditions[]) → void

  const PROFILES_STORAGE_KEY = 'pscalc.conditionProfiles.v1';
  let currentProfileId = null;

  /**
   * Очищает объект условия от временных служебных полей (начинающихся с "_").
   * @param {Object} cond
   * @returns {Object}
   */
  function sanitizeCondition(cond) {
    if (!cond || typeof cond !== 'object') return cond;
    const clean = Object.assign({}, cond);
    for (const key of Object.keys(clean)) {
      if (key.startsWith('_')) {
        delete clean[key];
      }
    }
    return clean;
  }

  function sanitizeConditions(conds) {
    if (!Array.isArray(conds)) return [];
    return conds.map(sanitizeCondition);
  }

  // ================================================================
  // ПРОФИЛИ УСЛОВИЙ (localStorage)
  // ================================================================

  function getProfiles() {
    try {
      const raw = localStorage.getItem(PROFILES_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error('[ConditionUI] Ошибка чтения профилей из localStorage:', e);
      return [];
    }
  }

  function saveProfilesToStorage(profiles) {
    try {
      localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(profiles));
    } catch (e) {
      console.error('[ConditionUI] Ошибка сохранения профилей в localStorage:', e);
    }
  }

  function saveProfile(name, id = null) {
    const trimmedName = (name || '').trim();
    if (!trimmedName) {
      if (window.showError) window.showError('Название профиля не может быть пустым.');
      return null;
    }

    const profiles = getProfiles();
    const now = new Date().toISOString();
    let targetId = id !== null ? id : currentProfileId;

    const existingIndex = profiles.findIndex(p => p.name.toLowerCase() === trimmedName.toLowerCase());
    if (existingIndex >= 0 && profiles[existingIndex].id !== targetId) {
      const conf = window.confirm(`Профиль с названием «${trimmedName}» уже существует. Перезаписать его?`);
      if (!conf) return null;
      targetId = profiles[existingIndex].id;
    }

    let profileObj = null;
    if (targetId) {
      const idx = profiles.findIndex(p => p.id === targetId);
      if (idx >= 0) {
        profiles[idx].name = trimmedName;
        profiles[idx].updatedAt = now;
        profiles[idx].conditions = sanitizeConditions(JSON.parse(JSON.stringify(conditions)));
        profileObj = profiles[idx];
      }
    }

    if (!profileObj) {
      targetId = 'prof_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
      profileObj = {
        id: targetId,
        name: trimmedName,
        createdAt: now,
        updatedAt: now,
        conditions: sanitizeConditions(JSON.parse(JSON.stringify(conditions)))
      };
      profiles.push(profileObj);
    }

    saveProfilesToStorage(profiles);
    currentProfileId = targetId;
    updateProfileUI();
    return profileObj;
  }

  function loadProfile(id) {
    if (!id) {
      currentProfileId = null;
      updateProfileUI();
      return null;
    }
    const profiles = getProfiles();
    const target = profiles.find(p => p.id === id);
    if (!target) {
      if (window.showError) window.showError('Профиль не найден.');
      currentProfileId = null;
      updateProfileUI();
      return null;
    }

    conditions = sanitizeConditions(JSON.parse(JSON.stringify(target.conditions || [])));
    console.log('[PsCalc profile loaded]', structuredClone(conditions));

    currentProfileId = id;
    render();
    notify();
    updateProfileUI();
    return target;
  }

  function deleteProfile(id = null) {
    const targetId = id !== null ? id : currentProfileId;
    if (!targetId) return false;

    let profiles = getProfiles();
    const target = profiles.find(p => p.id === targetId);
    if (!target) return false;

    profiles = profiles.filter(p => p.id !== targetId);
    saveProfilesToStorage(profiles);

    if (currentProfileId === targetId) {
      currentProfileId = null;
    }
    updateProfileUI();
    return true;
  }

  function updateProfileUI() {
    const selectEl = document.getElementById('profile-select');
    const deleteBtn = document.getElementById('btn-profile-delete');
    if (!selectEl) return;

    const profiles = getProfiles();
    let html = '<option value="">— Новый набор —</option>';
    profiles.forEach(p => {
      const selected = p.id === currentProfileId ? 'selected' : '';
      html += `<option value="${escAttr(p.id)}" ${selected}>${escHtml(p.name)}</option>`;
    });
    selectEl.innerHTML = html;

    if (deleteBtn) {
      deleteBtn.disabled = !currentProfileId;
    }
  }

  function initProfileControls() {
    const selectEl = document.getElementById('profile-select');
    const saveBtn = document.getElementById('btn-profile-save');
    const saveAsBtn = document.getElementById('btn-profile-save-as');
    const deleteBtn = document.getElementById('btn-profile-delete');

    if (selectEl) {
      selectEl.addEventListener('change', () => {
        const val = selectEl.value;
        if (!val) {
          currentProfileId = null;
          updateProfileUI();
        } else {
          loadProfile(val);
        }
      });
    }

    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        if (currentProfileId) {
          const profiles = getProfiles();
          const p = profiles.find(item => item.id === currentProfileId);
          if (p) {
            const conf = window.confirm(`Перезаписать профиль «${p.name}»?`);
            if (conf) {
              saveProfile(p.name, currentProfileId);
              if (window.showStatus) window.showStatus(`Профиль «${p.name}» сохранён`, 'done');
            }
            return;
          }
        }
        const name = window.prompt('Введите название профиля условий:', '');
        if (name !== null && name.trim()) {
          const saved = saveProfile(name);
          if (saved && window.showStatus) {
            window.showStatus(`Профиль «${saved.name}» сохранён`, 'done');
          }
        }
      });
    }

    if (saveAsBtn) {
      saveAsBtn.addEventListener('click', () => {
        let defaultName = '';
        if (currentProfileId) {
          const profiles = getProfiles();
          const p = profiles.find(item => item.id === currentProfileId);
          if (p) defaultName = p.name + ' (копия)';
        }
        const name = window.prompt('Сохранить новый профиль как:', defaultName);
        if (name !== null && name.trim()) {
          const saved = saveProfile(name, null);
          if (saved && window.showStatus) {
            window.showStatus(`Профиль «${saved.name}» сохранён`, 'done');
          }
        }
      });
    }

    if (deleteBtn) {
      deleteBtn.addEventListener('click', () => {
        if (!currentProfileId) return;
        const profiles = getProfiles();
        const p = profiles.find(item => item.id === currentProfileId);
        if (p) {
          const conf = window.confirm(`Удалить профиль «${p.name}»?`);
          if (conf) {
            deleteProfile(currentProfileId);
            if (window.showStatus) window.showStatus(`Профиль «${p.name}» удалён`, 'info');
          }
        }
      });
    }

    updateProfileUI();
  }

  // ================================================================
  // ОПИСАНИЕ ОПЕРАЦИЙ
  // ================================================================

  const OPERATION_DEFS = {
    'split': {
      label: 'Разбить по шаблону',
      /**
       * Дефолтные параметры при создании нового условия с этой операцией.
       * Два стартовых маппинга: элемент [0] и остаток с [1].
       */
      defaultParameters: () => ({
        separator: ' - ',
        outputs: [
          { id: uid(), type: 'index', index: 0, targetField: '' },
          { id: uid(), type: 'rest',  index: 1, targetField: '' },
        ],
      }),
    },
    'compare': {
      label: 'Сравнить',
      defaultParameters: () => ({
        comparisonType: 'equals', // equals, contains, notContains
        pattern: '',
        targetField: '',
        resultValue: ''
      }),
    },
    'deleteRow': {
      label: 'Удалить строку',
      defaultParameters: () => ({
        comparisonType: 'equals', // equals, contains, notContains
        pattern: ''
      }),
    },
  };

  const OUTPUT_TYPE_OPTIONS = [
    { value: 'index', label: 'Элемент массива' },
    { value: 'rest',  label: 'Остаток с индекса' },
  ];

  // ================================================================
  // ПУБЛИЧНОЕ API
  // ================================================================

  /** Инициализация: привязывает кнопку "+ Добавить условие" и рендерит список. */
  function init(onChangeCb) {
    onConditionsChange = onChangeCb || null;
    const addBtn = document.getElementById('btn-add-condition');
    if (addBtn) addBtn.addEventListener('click', addCondition);
    initProfileControls();
    render();
  }

  /**
   * Вызывается после загрузки CSV — передаёт заголовки для select-полей.
   * @param {string[]} headers
   */
  function setHeaders(headers) {
    csvHeaders = Array.isArray(headers) ? headers.slice() : [];
    render(); // обновляем select-поля в существующих карточках
  }

  /** Возвращает текущий массив конфигов условий (для передачи в transformer). */
  function getConditions() {
    return conditions;
  }

  /** Добавляет новое условие с дефолтными параметрами первой операции. */
  function addCondition() {
    const opName = Object.keys(OPERATION_DEFS)[0];
    const opDef  = OPERATION_DEFS[opName];
    const newCondition = {
      id:          uid(),
      enabled:     true,
      sourceField: csvHeaders[0] || '',
      operation:   opName,
      parameters:  opDef.defaultParameters(),
    };
    conditions.push(newCondition);
    console.log('[PsCalc new condition]', structuredClone(newCondition));
    render();
    notify();

    setTimeout(() => {
      const rightContent = document.querySelector('#drawer-right .drawer-content');
      if (rightContent) {
        rightContent.scrollTo({ top: rightContent.scrollHeight, behavior: 'smooth' });
      }
    }, 10);
  }

  /** Удаляет условие по id, перенумеровывает. */
  function removeCondition(id) {
    conditions = conditions.filter(c => c.id !== id);
    render();
    notify();
  }

  /** Перемещает условие вверх (уменьшает индекс). */
  function moveUp(id) {
    const idx = conditions.findIndex(c => c.id === id);
    if (idx > 0) {
      [conditions[idx - 1], conditions[idx]] = [conditions[idx], conditions[idx - 1]];
      render();
      notify();
    }
  }

  /** Перемещает условие вниз (увеличивает индекс). */
  function moveDown(id) {
    const idx = conditions.findIndex(c => c.id === id);
    if (idx >= 0 && idx < conditions.length - 1) {
      [conditions[idx], conditions[idx + 1]] = [conditions[idx + 1], conditions[idx]];
      render();
      notify();
    }
  }

  // ================================================================
  // РЕНДЕР
  // ================================================================

  /** Полная перерисовка списка условий. */
  function render() {
    const container = document.getElementById('conditions-list');
    if (!container) return;

    container.innerHTML = '';

    if (conditions.length === 0) {
      container.innerHTML =
        '<p class="conditions-empty">Условий нет. Нажмите «+ Добавить условие» для создания первого правила.</p>';
      return;
    }

    conditions.forEach((cond, idx) => {
      container.appendChild(buildCard(cond, idx));
    });
  }

  /** Строит DOM-элемент карточки условия. */
  function buildCard(cond, idx) {
    const total = conditions.length;
    const num   = idx + 1;
    const isCollapsed = !!cond.collapsed;
    const isEnabled   = cond.enabled !== false;

    const card = document.createElement('div');
    card.className   = `condition-card ${isCollapsed ? 'collapsed' : ''} ${!isEnabled ? 'is-disabled' : ''}`;
    card.dataset.id  = cond.id;

    const opLabel = OPERATION_DEFS[cond.operation]?.label || cond.operation;
    const disabledText = !isEnabled ? 'Отключено' : '';
    let summaryContent = '';
    if (isCollapsed) {
      const parts = [cond.sourceField || 'без поля', opLabel];
      if (disabledText) parts.push(disabledText);
      summaryContent = `<small class="cond-collapsed-summary">(${escHtml(parts.join(' — '))})</small>`;
    } else if (disabledText) {
      summaryContent = `<small class="cond-collapsed-summary">(${escHtml(disabledText)})</small>`;
    }

    const rawName = (cond.name || cond.customName || '').trim();
    const hasCustomName = !!rawName;
    const displayName = hasCustomName ? rawName : `Условие ${num}`;

    card.innerHTML = `
      <div class="condition-header" onclick="ConditionUI._toggleCollapse('${cond.id}', event)">
        <input type="checkbox" class="cond-enable-checkbox" title="Выполнять это условие"
          ${isEnabled ? 'checked' : ''}
          onclick="ConditionUI._toggleEnable('${cond.id}', event)" />
        <div class="condition-badge">${num}</div>
        <span class="condition-title">
          <span class="cond-name-text ${hasCustomName ? 'cond-custom-name' : ''}">${escHtml(displayName)}</span>
          <button type="button" class="cond-edit-title-btn" title="Изменить имя условия"
            onclick="ConditionUI._startEditTitle('${cond.id}', event)">✎</button>
          ${summaryContent}
        </span>
        <div class="condition-header-btns">
          <button class="cond-toggle-btn" title="${isCollapsed ? 'Развернуть' : 'Свернуть'}"
            onclick="ConditionUI._toggleCollapse('${cond.id}', event)">${isCollapsed ? '▼' : '▲'}</button>
          <button class="cond-move-btn" title="Переместить вверх"
            ${idx === 0 ? 'disabled' : ''}
            onclick="ConditionUI._moveUp('${cond.id}', event)">↑</button>
          <button class="cond-move-btn" title="Переместить вниз"
            ${idx === total - 1 ? 'disabled' : ''}
            onclick="ConditionUI._moveDown('${cond.id}', event)">↓</button>
          <button class="cond-delete-btn"
            onclick="ConditionUI._removeCondition('${cond.id}', event)">✕ Удалить</button>
        </div>
      </div>
      <div class="condition-body" style="${isCollapsed ? 'display:none;' : ''}">${buildBody(cond)}</div>
    `;

    return card;
  }

  /** Строит HTML тела карточки (поля + параметры операции). */
  function buildBody(cond) {
    return `
      <div class="cond-row">
        <label class="cond-label">Берём значение из</label>
        <select class="cond-select cond-select-wide"
          onchange="ConditionUI._setSourceField('${cond.id}', this.value)">
          ${buildSourceOptions(cond.sourceField)}
        </select>
      </div>
      <div class="cond-row">
        <label class="cond-label">Операция</label>
        <select class="cond-select"
          onchange="ConditionUI._setOperation('${cond.id}', this.value)">
          ${buildOperationOptions(cond.operation)}
        </select>
      </div>
      ${buildOperationParams(cond)}
    `;
  }

  /** Строит HTML параметров операции (зависит от типа операции). */
  function buildOperationParams(cond) {
    if (cond.operation === 'split') return buildSplitParams(cond);
    if (cond.operation === 'compare') return buildCompareParams(cond);
    if (cond.operation === 'deleteRow') return buildDeleteRowParams(cond);
    return '<p class="cond-hint">Параметры этой операции будут добавлены позже.</p>';
  }

  /** HTML параметров операции "split". */
  function buildSplitParams(cond) {
    const p       = cond.parameters || {};
    const sep     = escAttr(p.separator !== undefined ? p.separator : ' - ');
    const outputs = p.outputs || [];

    const outputsHtml = outputs.map(o => buildOutputRow(cond.id, o, p.separator || '')).join('');

    return `
      <div class="cond-row">
        <label class="cond-label">Шаблон (разделитель)</label>
        <input class="cond-input" type="text" value="${sep}"
          placeholder='например:  - '
          onchange="ConditionUI._setSeparator('${cond.id}', this.value)">
        <span class="cond-hint-inline">пробелы учитываются</span>
      </div>
      <div class="cond-outputs-section">
        <div class="cond-outputs-header">
          <span class="cond-outputs-title">Результаты разбиения</span>
        </div>
        <div class="cond-outputs-list" id="outputs-${escAttr(cond.id)}">
          ${outputsHtml || '<p class="cond-hint">Нет маппингов. Нажмите «+ Добавить результат».</p>'}
        </div>
        <button class="cond-add-output-btn"
          onclick="ConditionUI._addOutput('${cond.id}')">+ Добавить результат</button>
      </div>
    `;
  }

  /** HTML одной строки маппинга результата split. */
  function buildOutputRow(condId, output, sep) {
    const typeOpts = OUTPUT_TYPE_OPTIONS.map(opt =>
      `<option value="${opt.value}" ${output.type === opt.value ? 'selected' : ''}>${escHtml(opt.label)}</option>`
    ).join('');

    const indexVal  = output.index !== undefined ? output.index : 0;
    const targetOpts = buildTargetOptions(output.targetField);

    // Пример-подсказка под строкой
    const example = output.type === 'index'
      ? `parts[${indexVal}]`
      : `parts.slice(${indexVal}).join("${sep || '...'}")`;

    return `
      <div class="cond-output-row" data-output-id="${output.id}">
        <select class="cond-select-sm"
          onchange="ConditionUI._setOutputType('${condId}', '${output.id}', this.value)">
          ${typeOpts}
        </select>
        <input class="cond-index-input" type="number" min="0" value="${indexVal}"
          title="Индекс (0 — первый элемент)"
          onchange="ConditionUI._setOutputIndex('${condId}', '${output.id}', this.value)">
        <span class="cond-arrow">→ в</span>
        <select class="cond-select-sm cond-select-target"
          onchange="ConditionUI._setOutputTarget('${condId}', '${output.id}', this.value)">
          <option value="">— не сохранять —</option>
          ${targetOpts}
        </select>
        <button class="cond-remove-output-btn" title="Удалить строку"
          onclick="ConditionUI._removeOutput('${condId}', '${output.id}')">✕</button>
      </div>
      <div class="cond-output-hint">${escHtml(example)}</div>
    `;
  }

  /** HTML параметров операции "compare" */
  function buildCompareParams(cond) {
    const p = cond.parameters || {};
    const cType = p.comparisonType || 'equals';
    const pattern = escAttr(p.pattern || '');
    const resultValue = escAttr(p.resultValue || '');
    const targetOpts = buildTargetOptions(p.targetField || '');
    
    let hintHtml = '';
    if (cType === 'equals') {
      hintHtml = '<code>DFD</code> — только полное совпадение.';
    } else if (cType === 'contains') {
      hintHtml = '<code>DFD*</code> (начинается), <code>*DFD</code> (заканчивается), <code>*DFD*</code> (содержит). Без * работает как *значение*.';
    } else if (cType === 'notContains') {
      hintHtml = 'Условие выполняется, если маска не найдена.';
    }

    return `
      <div class="cond-row">
        <label class="cond-label">ТИП СРАВНЕНИЯ</label>
        <select class="cond-select"
          onchange="ConditionUI._setCompareType('${cond.id}', this.value)">
          <option value="equals" ${cType === 'equals' ? 'selected' : ''}>Точно равно</option>
          <option value="contains" ${cType === 'contains' ? 'selected' : ''}>Содержит / соответствует маске</option>
          <option value="notContains" ${cType === 'notContains' ? 'selected' : ''}>Не содержит / не соответствует маске</option>
        </select>
      </div>
      <div class="cond-row">
        <label class="cond-label">ИСКОМОЕ ЗНАЧЕНИЕ ИЛИ МАСКА</label>
        <input class="cond-input" type="text" value="${pattern}"
          placeholder="Например: DFD*"
          onchange="ConditionUI._setComparePattern('${cond.id}', this.value)">
        <span class="cond-hint-inline"><code>*</code> — любое количество любых символов.<br>${hintHtml}</span>
      </div>
      <div class="cond-row">
        <label class="cond-label">РЕЗУЛЬТАТ ЗАПИСАТЬ В</label>
        <select class="cond-select cond-select-target"
          onchange="ConditionUI._setCompareTarget('${cond.id}', this.value)">
          <option value="">— выберите целевую колонку —</option>
          ${targetOpts}
        </select>
      </div>
      <div class="cond-row">
        <label class="cond-label">РЕЗУЛЬТАТ</label>
        <input class="cond-input" type="text" value="${resultValue}"
          placeholder="Например: [v]-DUET"
          onchange="ConditionUI._setCompareResultValue('${cond.id}', this.value)">
        <span class="cond-hint-inline"><code>[v]</code> — вставить исходное значение ячейки (например: <code>[v]-DUET</code>)</span>
      </div>
    `;
  }

  /** HTML параметров операции "deleteRow" */
  function buildDeleteRowParams(cond) {
    const p = cond.parameters || {};
    const cType = p.comparisonType || 'equals';
    const pattern = escAttr(p.pattern || '');
    
    let hintHtml = '';
    if (cType === 'equals') {
      hintHtml = '<code>DFD</code> — только полное совпадение.';
    } else if (cType === 'contains') {
      hintHtml = '<code>DFD*</code> (начинается), <code>*DFD</code> (заканчивается), <code>*DFD*</code> (содержит). Без * работает как *значение*.';
    } else if (cType === 'notContains') {
      hintHtml = 'Условие выполняется (строка удаляется), если совпадение не найдено.';
    }

    return `
      <div class="cond-row">
        <label class="cond-label">ТИП СРАВНЕНИЯ</label>
        <select class="cond-select"
          onchange="ConditionUI._setCompareType('${cond.id}', this.value)">
          <option value="equals" ${cType === 'equals' ? 'selected' : ''}>Точно равно</option>
          <option value="contains" ${cType === 'contains' ? 'selected' : ''}>Содержит / соответствует маске</option>
          <option value="notContains" ${cType === 'notContains' ? 'selected' : ''}>Не содержит / не соответствует маске</option>
        </select>
      </div>
      <div class="cond-row">
        <label class="cond-label">ИСКОМОЕ ЗНАЧЕНИЕ ИЛИ МАСКА</label>
        <input class="cond-input" type="text" value="${pattern}"
          placeholder="Например: DFD*"
          onchange="ConditionUI._setComparePattern('${cond.id}', this.value)">
        <span class="cond-hint-inline"><code>*</code> — любое количество любых символов.<br>${hintHtml}</span>
      </div>
    `;
  }

  // ================================================================
  // ПОСТРОИТЕЛИ OPTION-ЭЛЕМЕНТОВ
  // ================================================================

  function getEffectiveTargetColumns() {
    if (typeof ColumnMappingUI !== 'undefined' && typeof ColumnMappingUI.getAllResultColumns === 'function') {
      return ColumnMappingUI.getAllResultColumns();
    }
    if (typeof ColumnMappingUI !== 'undefined' && typeof ColumnMappingUI.getOutputCols === 'function') {
      return ColumnMappingUI.getOutputCols();
    }
    return typeof OUTPUT_COLUMNS !== 'undefined' ? OUTPUT_COLUMNS : [];
  }

  function buildSourceOptions(selected) {
    let html = '';

    const effectiveCols = getEffectiveTargetColumns();
    const isHeaderPresent = csvHeaders.includes(selected);
    const isOutputPresent = effectiveCols.some(col => col.key === selected && col.key !== 'emptyColumn1' && col.key !== 'emptyColumn2');
    const isMissingField = selected && !isHeaderPresent && !isOutputPresent;

    // Группа 1: исходные поля CSV (динамические)
    html += '<optgroup label="Исходные поля CSV">';
    if (isMissingField) {
      html += `<option value="${escAttr(selected)}" selected style="color:#cf222e;font-weight:bold;">⚠️ ${escHtml(selected)} (не найдено в CSV)</option>`;
    }
    if (csvHeaders.length === 0) {
      if (!isMissingField) {
        html += '<option value="" disabled>— CSV не загружен —</option>';
      }
    } else {
      for (const h of csvHeaders) {
        html += `<option value="${escAttr(h)}" ${h === selected && !isMissingField ? 'selected' : ''}>${escHtml(h)}</option>`;
      }
    }
    html += '</optgroup>';

    // Группа 2: рассчитанные поля (результаты предыдущих условий)
    html += '<optgroup label="Рассчитанные поля (для цепочки)">';
    for (const col of effectiveCols) {
      if (col.key === 'emptyColumn1' || col.key === 'emptyColumn2') continue;
      html += `<option value="${escAttr(col.key)}" ${col.key === selected ? 'selected' : ''}>${escHtml(col.label || col.key)}</option>`;
    }
    html += '</optgroup>';

    return html;
  }

  function buildOperationOptions(selected) {
    return Object.entries(OPERATION_DEFS).map(([key, def]) =>
      `<option value="${escAttr(key)}" ${key === selected ? 'selected' : ''}>${escHtml(def.label)}</option>`
    ).join('');
  }

  function buildTargetOptions(selected) {
    const effectiveCols = getEffectiveTargetColumns();
    return effectiveCols
      .filter(col => col.key !== 'emptyColumn1' && col.key !== 'emptyColumn2')
      .map(col =>
        `<option value="${escAttr(col.key)}" ${col.key === selected ? 'selected' : ''}>${escHtml(col.label || col.key)}</option>`
      ).join('');
  }

  // ================================================================
  // ВНУТРЕННИЕ ОБРАБОТЧИКИ (вызываются из inline onclick в карточках)
  // Публичны, чтобы глобальный ConditionUI их видел.
  // ================================================================

  function toggleCollapse(id) {
    const c = findCond(id);
    if (c) {
      c.collapsed = !c.collapsed;
      render();
    }
  }

  function _toggleCollapse(id, e) {
    if (e) {
      if (e.target.closest('.cond-move-btn') || e.target.closest('.cond-delete-btn') || e.target.closest('.cond-enable-checkbox') || e.target.closest('.cond-title-input') || e.target.closest('.cond-edit-title-btn')) {
        return;
      }
      e.stopPropagation();
    }
    toggleCollapse(id);
  }

  function _toggleEnable(id, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    const c = findCond(id);
    if (c) {
      c.enabled = e.target.checked;
      notify();
      render();
    }
  }

  function getCondNum(condId) {
    const idx = conditions.findIndex(c => c.id === condId);
    return idx >= 0 ? idx + 1 : 1;
  }

  function _startEditTitle(condId, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    const c = findCond(condId);
    if (!c) return;

    const card = document.querySelector(`.condition-card[data-id="${condId}"]`);
    if (!card) return;

    const editBtn = card.querySelector('.cond-edit-title-btn');
    const nameSpan = card.querySelector('.cond-name-text');

    let existingInput = card.querySelector('.cond-title-input');
    if (existingInput) {
      existingInput.focus();
      return;
    }

    const idx = conditions.findIndex(item => item.id === condId);
    const num = idx >= 0 ? idx + 1 : 1;
    const defaultName = `Условие ${num}`;

    const currentName = (c.name || c.customName || '').trim();
    const initialVal = currentName || defaultName;

    if (nameSpan) nameSpan.style.display = 'none';
    if (editBtn) editBtn.style.display = 'none';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'cond-title-input';
    input.value = initialVal;
    input.placeholder = defaultName;

    input.addEventListener('click', ev => ev.stopPropagation());
    input.addEventListener('dblclick', ev => ev.stopPropagation());

    let isFinished = false;

    const doSave = () => {
      if (isFinished) return;
      isFinished = true;
      const val = input.value.trim();
      if (!val || val === defaultName) {
        c.name = '';
        delete c.customName;
      } else {
        c.name = val;
        c.customName = val;
      }
      notify();
      render();
    };

    const doCancel = () => {
      if (isFinished) return;
      isFinished = true;
      render();
    };

    input.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        doSave();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        doCancel();
      }
    });

    input.addEventListener('blur', () => {
      doSave();
    });

    if (nameSpan) {
      nameSpan.insertAdjacentElement('beforebegin', input);
    } else if (editBtn) {
      editBtn.insertAdjacentElement('afterend', input);
    }
    input.focus();
    input.select();
  }

  function _moveUp(id, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    moveUp(id);
  }
  function _moveDown(id, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    moveDown(id);
  }
  function _removeCondition(id, e) {
    if (e && e.stopPropagation) e.stopPropagation();
    removeCondition(id);
  }

  function _setSourceField(condId, value) {
    const c = findCond(condId);
    if (c) { c.sourceField = value; notify(); }
  }

  function _setOperation(condId, opName) {
    const c = findCond(condId);
    if (!c) return;
    const def = OPERATION_DEFS[opName];
    if (!def) return;
    c.operation  = opName;
    c.parameters = def.defaultParameters();
    render();
    notify();
  }

  function _setSeparator(condId, value) {
    const c = findCond(condId);
    if (c && c.parameters) {
      c.parameters.separator = value;
      // Обновляем только hints без полного ре-рендера
      render();
      notify();
    }
  }

  function _addOutput(condId) {
    const c = findCond(condId);
    if (!c || !c.parameters) return;
    c.parameters.outputs = c.parameters.outputs || [];
    c.parameters.outputs.push({ id: uid(), type: 'index', index: 0, targetField: '' });
    render();
    notify();
  }

  function _removeOutput(condId, outId) {
    const c = findCond(condId);
    if (c && c.parameters && c.parameters.outputs) {
      c.parameters.outputs = c.parameters.outputs.filter(o => o.id !== outId);
      notify();
      render();
    }
  }

  function _setCompareType(condId, value) {
    const c = findCond(condId);
    if (c && c.parameters) { c.parameters.comparisonType = value; notify(); render(); }
  }
  function _setComparePattern(condId, value) {
    const c = findCond(condId);
    if (c && c.parameters) { c.parameters.pattern = value; notify(); }
  }
  function _setCompareTarget(condId, value) {
    const c = findCond(condId);
    if (c && c.parameters) { c.parameters.targetField = value; notify(); }
  }
  function _setCompareResultValue(condId, value) {
    const c = findCond(condId);
    if (c && c.parameters) { c.parameters.resultValue = value; notify(); }
  } 

  function _setOutputType(condId, outputId, type) {
    const o = findOutput(condId, outputId);
    if (o) { o.type = type; render(); notify(); }
  }

  function _setOutputIndex(condId, outputId, rawValue) {
    const o = findOutput(condId, outputId);
    if (o) {
      const n = parseInt(rawValue, 10);
      o.index = isNaN(n) || n < 0 ? 0 : n;
      notify();
    }
  }

  function _setOutputTarget(condId, outputId, value) {
    const o = findOutput(condId, outputId);
    if (o) { o.targetField = value; notify(); }
  }

  // ================================================================
  // ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
  // ================================================================

  function findCond(id)          { return conditions.find(c => c.id === id) || null; }
  function findOutput(cid, oid)  {
    const c = findCond(cid);
    if (!c || !c.parameters || !c.parameters.outputs) return null;
    return c.parameters.outputs.find(o => o.id === oid) || null;
  }

  function notify() {
    if (onConditionsChange) onConditionsChange(conditions);
  }

  function uid() {
    return '_' + Math.random().toString(36).slice(2, 10);
  }

  function escAttr(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // ================================================================
  // ЭКСПОРТ
  // ================================================================

  return {
    init, setHeaders, getConditions,
    getProfiles, saveProfile, loadProfile, deleteProfile,
    getCurrentProfileId: () => currentProfileId,
    addCondition, removeCondition, moveUp, moveDown, toggleCollapse, render,
    // Handlers for inline onclick
    _toggleCollapse, _toggleEnable, _startEditTitle, _moveUp, _moveDown, _removeCondition,
    _setSourceField, _setOperation, _setSeparator,
    _addOutput, _removeOutput,
    _setOutputType, _setOutputIndex, _setOutputTarget,
    _setCompareType, _setComparePattern, _setCompareTarget, _setCompareResultValue
  };
})();

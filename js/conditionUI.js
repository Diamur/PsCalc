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
    // Будущие операции:
    // 'assign':    { label: 'Присвоить значение',   defaultParameters: () => ({...}) },
    // 'concat':    { label: 'Объединить поля',       defaultParameters: () => ({...}) },
    // 'condition': { label: 'Условие IF / ELSE',     defaultParameters: () => ({...}) },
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
    conditions.push({
      id:          uid(),
      sourceField: csvHeaders[0] || '',
      operation:   opName,
      parameters:  opDef.defaultParameters(),
    });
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

    const card = document.createElement('div');
    card.className   = 'condition-card';
    card.dataset.id  = cond.id;

    card.innerHTML = `
      <div class="condition-header">
        <div class="condition-badge">${num}</div>
        <span class="condition-title">Условие ${num}</span>
        <div class="condition-header-btns">
          <button class="cond-move-btn" title="Переместить вверх"
            ${idx === 0 ? 'disabled' : ''}
            onclick="ConditionUI._moveUp('${cond.id}')">↑</button>
          <button class="cond-move-btn" title="Переместить вниз"
            ${idx === total - 1 ? 'disabled' : ''}
            onclick="ConditionUI._moveDown('${cond.id}')">↓</button>
          <button class="cond-delete-btn"
            onclick="ConditionUI._removeCondition('${cond.id}')">✕ Удалить</button>
        </div>
      </div>
      <div class="condition-body">${buildBody(cond)}</div>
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
          placeholder="Значение для записи"
          onchange="ConditionUI._setCompareResultValue('${cond.id}', this.value)">
      </div>
    `;
  }

  // ================================================================
  // ПОСТРОИТЕЛИ OPTION-ЭЛЕМЕНТОВ
  // ================================================================

  function buildSourceOptions(selected) {
    let html = '';

    // Группа 1: исходные поля CSV (динамические)
    html += '<optgroup label="Исходные поля CSV">';
    if (csvHeaders.length === 0) {
      html += '<option value="" disabled>— CSV не загружен —</option>';
    } else {
      for (const h of csvHeaders) {
        html += `<option value="${escAttr(h)}" ${h === selected ? 'selected' : ''}>${escHtml(h)}</option>`;
      }
    }
    html += '</optgroup>';

    // Группа 2: рассчитанные поля (результаты предыдущих условий)
    html += '<optgroup label="Рассчитанные поля (для цепочки)">';
    for (const col of OUTPUT_COLUMNS) {
      if (col.key === 'emptyColumn1' || col.key === 'emptyColumn2') continue;
      html += `<option value="${escAttr(col.key)}" ${col.key === selected ? 'selected' : ''}>${escHtml(col.label)}</option>`;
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
    return OUTPUT_COLUMNS
      .filter(col => col.key !== 'emptyColumn1' && col.key !== 'emptyColumn2')
      .map(col =>
        `<option value="${escAttr(col.key)}" ${col.key === selected ? 'selected' : ''}>${escHtml(col.label)}</option>`
      ).join('');
  }

  // ================================================================
  // ВНУТРЕННИЕ ОБРАБОТЧИКИ (вызываются из inline onclick в карточках)
  // Публичны, чтобы глобальный ConditionUI их видел.
  // ================================================================

  function _moveUp(id)          { moveUp(id); }
  function _moveDown(id)        { moveDown(id); }
  function _removeCondition(id) { removeCondition(id); }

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
    addCondition, removeCondition, moveUp, moveDown, render,
    // Handlers for inline onclick
    _moveUp, _moveDown, _removeCondition,
    _setSourceField, _setOperation, _setSeparator,
    _addOutput, _removeOutput,
    _setOutputType, _setOutputIndex, _setOutputTarget,
    _setCompareType, _setComparePattern, _setCompareTarget, _setCompareResultValue
  };
})();

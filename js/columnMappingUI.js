'use strict';

/**
 * ColumnMappingUI — панель визуальной настройки соответствия колонок CSV, колонок результата и экспорта в Excel.
 *
 * Управляет:
 *   - соответствием «Исходная колонка CSV -> Колонка результата»
 *   - кастомными заголовками результирующих полей
 *   - флагами включения/отключения выгрузки каждой колонки в Excel
 *   - добавлением и удалением пользовательских пустых колонок
 * Хранение: localStorage ('pscalc.columnMappings.v1')
 */
const ColumnMappingUI = (() => {
  const STORAGE_KEY = 'pscalc.columnMappings.v1';
  let csvHeaders = [];
  let currentMappings = {};
  let currentLabels = {};
  let currentExportFlags = {};
  let customColumns = [];

  const SPECIAL_OPTIONS = [
    { value: '__none__',   label: '— не связано —' },
    { value: '__system__', label: 'Рассчитывается системой' },
    { value: '__cond__',   label: 'Заполняется условиями' },
    { value: '__empty__',  label: 'Пустое значение' },
  ];

  const DEFAULT_CONFIG = {
    date:         { source: 'Дата',                 label: 'Дата' },
    weekNum:      { source: '__system__',           label: 'номер недели' },
    warehouse:    { source: '__cond__',           label: 'Склад' },
    client:       { source: 'Клиент',               label: 'Клиент' },
    stockType:    { source: '__cond__',             label: 'тип стока' },
    article:      { source: '__cond__',             label: 'Артикул' },
    description:  { source: '__cond__',             label: 'Описание' },
    productGroup: { source: '__cond__',             label: 'группа товара' },
    qty:          { source: 'Количество',           label: 'Количество' },
    price:        { source: 'Цена',                 label: 'Цена' },
    sum:          { source: '__system__',           label: 'Сумма' },
    emptyColumn1: { source: '__empty__',            label: 'Пустая Колонка' },
    emptyColumn2: { source: '__empty__',            label: 'Пустая Колонка' },
    artAndDesc:   { source: '__system__',           label: 'Арт + Описание' },
    cell:         { source: 'Ячейка',               label: 'Ячейка' },
    sscc:         { source: 'Номер SSCC',           label: 'Номер SSCC' },
    availableQty: { source: 'Доступное количество',  label: 'Доступное количество' },
    rejectReason: { source: 'Причина отбраковки',   label: 'Причина отбраковки' },
    blockReason:  { source: 'Причины блокировки',  label: 'Причины блокировки' }
  };

  const AUTO_MATCH_PATTERNS = {
    date:         ['stc_entrydate', 'date', 'дата', 'created_at', 'dt', 'datetime'],
    warehouse:    ['warehouse', 'склад', 'sklad', 'wh'],
    client:       ['client', 'клиент', 'depositor', 'депозитор', 'partner'],
    stockType:    ['stocktype', 'тип стока', 'тип_стока', 'stock_type'],
    article:      ['article', 'артикул', 'art', 'item', 'товар'],
    description:  ['description', 'описание', 'name', 'наименование', 'desc'],
    productGroup: ['productgroup', 'группа товара', 'группа_товара', 'group', 'category'],
    qty:          ['qty', 'количество', 'кол-во', 'stc_qty', 'quantity', 'count'],
    price:        ['price', 'цена', 'price_rub', 'cost'],
    cell:         ['cell', 'ячейка', 'location', 'place'],
    sscc:         ['sscc', 'номер sscc', 'номер_sscc', 'barcode'],
    availableQty: ['availableqty', 'доступное количество', 'доступное_количество', 'free_qty'],
    rejectReason: ['rejectreason', 'причина отбраковки', 'причина_отбраковки'],
    blockReason:  ['blockreason', 'причины блокировки', 'причины_блокировки', 'block_reason']
  };

  function safeStr(val, fallback) {
    if (val === null || val === undefined) return fallback !== undefined ? fallback : '';
    return String(val);
  }

  function getDefaultMappings() {
    const res = {};
    for (const k in DEFAULT_CONFIG) res[k] = DEFAULT_CONFIG[k].source;
    return res;
  }

  function getDefaultLabels() {
    const res = {};
    for (const k in DEFAULT_CONFIG) res[k] = DEFAULT_CONFIG[k].label;
    return res;
  }

  function getDefaultExcelFlags() {
    const res = {};
    for (const k in DEFAULT_CONFIG) res[k] = true;
    return res;
  }

  function getStatusClass(mappedVal) {
    const val = safeStr(mappedVal, '');
    if (!val.startsWith('__')) return 'col-map-status-active';
    if (val === '__system__') return 'col-map-status-system';
    if (val === '__cond__') return 'col-map-status-cond';
    if (val === '__empty__') return 'col-map-status-empty';
    return 'col-map-status-none';
  }

  function updateSelectStatusClass(selectEl) {
    if (!selectEl) return;
    selectEl.classList.remove('col-map-status-active', 'col-map-status-system', 'col-map-status-cond', 'col-map-status-empty', 'col-map-status-none');
    selectEl.classList.add(getStatusClass(selectEl.value));
  }

  function loadFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        currentMappings = Object.assign(getDefaultMappings(), (parsed && typeof parsed.mappings === 'object') ? parsed.mappings : {});
        currentLabels = Object.assign(getDefaultLabels(), (parsed && typeof parsed.labels === 'object') ? parsed.labels : {});
        currentExportFlags = Object.assign(getDefaultExcelFlags(), (parsed && typeof parsed.excelFlags === 'object') ? parsed.excelFlags : {});
        customColumns = (parsed && Array.isArray(parsed.customColumns)) ? parsed.customColumns : [];
      } else {
        currentMappings = getDefaultMappings();
        currentLabels = getDefaultLabels();
        currentExportFlags = getDefaultExcelFlags();
        customColumns = [];
      }
    } catch (e) {
      console.error('[ColumnMappingUI] Ошибка чтения localStorage:', e);
      currentMappings = getDefaultMappings();
      currentLabels = getDefaultLabels();
      currentExportFlags = getDefaultExcelFlags();
      customColumns = [];
    }
    // Миграция устаревшего маппинга 'Склад' -> '__cond__'
    if (currentMappings.warehouse === 'Склад') {
      currentMappings.warehouse = '__cond__';
    }

    applyLabelsToOutputColumns();
  }

  function saveToStorage() {
    try {
      const data = {
        mappings: currentMappings,
        labels: currentLabels,
        excelFlags: currentExportFlags,
        customColumns: customColumns
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      console.error('[ColumnMappingUI] Ошибка сохранения в localStorage:', e);
    }
  }

  function getBaseOutputCols() {
    if (typeof OUTPUT_COLUMNS !== 'undefined' && Array.isArray(OUTPUT_COLUMNS) && OUTPUT_COLUMNS.length > 0) {
      return OUTPUT_COLUMNS.map(c => ({ key: c.key, label: c.label }));
    }
    return Object.keys(DEFAULT_CONFIG).map(k => ({ key: k, label: DEFAULT_CONFIG[k].label }));
  }

  function getOutputCols() {
    const base = getBaseOutputCols();
    const customs = (customColumns || []).map(c => ({
      key: c.key,
      label: currentLabels[c.key] || c.label,
      isCustom: true
    }));
    const all = base.concat(customs);
    all.forEach(col => {
      if (currentLabels[col.key]) {
        col.label = currentLabels[col.key];
      }
    });
    return all;
  }

  function getCustomColumns() {
    return (customColumns || []).slice();
  }

  function getNextCustomKey() {
    let max = 0;
    (customColumns || []).forEach(c => {
      const m = safeStr(c.key, '').match(/^customEmpty_(\d+)$/);
      if (m) {
        const num = parseInt(m[1], 10);
        if (num > max) max = num;
      }
    });
    return `customEmpty_${max + 1}`;
  }

  function getNextCustomLabel() {
    const base = 'Новая колонка';
    const existingLabels = getOutputCols().map(c => c.label);
    if (!existingLabels.includes(base)) return base;
    let i = 2;
    while (existingLabels.includes(`${base} ${i}`)) {
      i++;
    }
    return `${base} ${i}`;
  }

  function triggerTableResultRender() {
    if (window.TableController) {
      if (typeof window.TableController.renderResult === 'function') {
        window.TableController.renderResult();
      } else if (typeof window.TableController.render === 'function') {
        window.TableController.render();
      } else if (typeof window.TableController.renderAll === 'function') {
        window.TableController.renderAll();
      }
    }
  }

  function addCustomColumn() {
    syncFlagsFromDOM();
    const key = getNextCustomKey();
    const label = getNextCustomLabel();

    const newCol = { key: key, label: label, isCustom: true };
    customColumns.push(newCol);

    currentMappings[key] = '__empty__';
    currentLabels[key] = label;
    currentExportFlags[key] = true;

    saveToStorage();
    clearColumnsCache();
    applyLabelsToOutputColumns();

    if (window.AppState && Array.isArray(window.AppState.resultRows)) {
      window.AppState.resultRows.forEach(row => {
        if (row && typeof row === 'object') {
          row[key] = '';
        }
      });
    }

    console.log('[PsCalc CustomColumn] created', newCol);
    console.log('[PsCalc CustomColumn] all columns after create',
      getAllResultColumns().map(c => c.key));

    render();

    if (window.AppState && window.AppState.resultReady && typeof window.switchTab === 'function') {
      window.switchTab('result');
    }
    triggerTableResultRender();
    if (window.TableController && typeof window.TableController.scrollToRight === 'function') {
      setTimeout(() => window.TableController.scrollToRight('result'), 50);
    }
    if (window.ConditionUI && typeof window.ConditionUI.render === 'function') {
      window.ConditionUI.render();
    }
    showHint(`Добавлена колонка "${label}".`);
  }

  function deleteCustomColumn(key) {
    const col = customColumns.find(c => c.key === key);
    const label = col ? (currentLabels[key] || col.label) : key;

    if (!window.confirm(`Удалить пользовательскую колонку "${label}"?`)) {
      return;
    }

    customColumns = customColumns.filter(c => c.key !== key);
    delete currentMappings[key];
    delete currentLabels[key];
    delete currentExportFlags[key];

    if (window.AppState && Array.isArray(window.AppState.resultRows)) {
      window.AppState.resultRows.forEach(row => {
        if (row && typeof row === 'object') {
          delete row[key];
        }
      });
    }

    saveToStorage();
    applyLabelsToOutputColumns();
    render();

    triggerTableResultRender();
    if (window.ConditionUI && typeof window.ConditionUI.render === 'function') {
      window.ConditionUI.render();
    }
    showHint(`Колонка "${label}" удалена.`);
  }

  function syncFlagsFromDOM() {
    const tableEl = document.getElementById('column-mapping-table');
    if (!tableEl) return;
    const checkboxes = tableEl.querySelectorAll('.col-map-excel-checkbox');
    checkboxes.forEach(chk => {
      const key = chk.getAttribute('data-key');
      if (key) {
        currentExportFlags[key] = chk.checked;
      }
    });
    const inputs = tableEl.querySelectorAll('.col-map-target-input');
    inputs.forEach(inp => {
      const key = inp.getAttribute('data-key');
      if (key && inp.value.trim()) {
        currentLabels[key] = inp.value.trim();
      }
    });
    applyLabelsToOutputColumns();
  }

  function getExportColumns() {
    syncFlagsFromDOM();
    const outputCols = getOutputCols();
    return outputCols
      .filter(col => currentExportFlags[col.key] !== false)
      .map(col => ({
        key: col.key,
        label: col.label || (DEFAULT_CONFIG[col.key] ? DEFAULT_CONFIG[col.key].label : col.key)
      }));
  }

  function applyLabelsToOutputColumns() {
    const outputCols = getOutputCols();
    outputCols.forEach(col => {
      if (currentLabels[col.key]) {
        col.label = currentLabels[col.key];
      }
    });
  }

  function init() {
    loadFromStorage();
    render();
  }

  function autoMatchHeaders(headers) {
    if (!Array.isArray(headers) || headers.length === 0) return;

    Object.keys(DEFAULT_CONFIG).forEach(key => {
      // 1. Ищем по шаблонам автопоиска в первую очередь (например stc_entrydate для даты)
      if (AUTO_MATCH_PATTERNS[key]) {
        const patterns = AUTO_MATCH_PATTERNS[key];
        const matched = headers.find(h => h && patterns.includes(String(h).trim().toLowerCase()));
        if (matched) {
          currentMappings[key] = matched;
          return;
        }
      }

      const current = currentMappings[key];
      // 2. Проверяем текущее сопоставление (без регистрозависимости)
      if (current && !current.startsWith('__')) {
        const found = headers.find(h => h === current) ||
                      headers.find(h => h && String(h).trim().toLowerCase() === String(current).trim().toLowerCase());
        if (found) {
          currentMappings[key] = found;
          return;
        }
      }

      // 3. Поиск по названию метки
      const label = currentLabels[key] || (DEFAULT_CONFIG[key] ? DEFAULT_CONFIG[key].label : key);
      if (label) {
        const matchedByLabel = headers.find(h => h && String(h).trim().toLowerCase() === String(label).trim().toLowerCase());
        if (matchedByLabel) {
          currentMappings[key] = matchedByLabel;
          return;
        }
      }

      // 4. Если источник по умолчанию — спецвариант (__cond__ или __system__), возвращаем его при отсутствии в CSV
      if (DEFAULT_CONFIG[key] && DEFAULT_CONFIG[key].source.startsWith('__')) {
        currentMappings[key] = DEFAULT_CONFIG[key].source;
      }
    });
  }

  function autoAddUnmappedCsvColumns(headers) {
    if (!Array.isArray(headers) || headers.length === 0) return;

    const mappedSources = new Set();
    Object.keys(currentMappings).forEach(k => {
      const src = currentMappings[k];
      if (src && !src.startsWith('__')) {
        mappedSources.add(String(src).trim().toLowerCase());
      }
    });

    headers.forEach(rawH => {
      const h = safeStr(rawH, '').trim();
      if (!h) return;
      if (mappedSources.has(h.toLowerCase())) return;

      const safeKeyPart = h.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
      let customKey = 'csv_col_' + safeKeyPart;
      let count = 1;
      while (currentMappings[customKey] !== undefined || customColumns.some(c => c.key === customKey)) {
        customKey = 'csv_col_' + safeKeyPart + '_' + count;
        count++;
      }

      const newCol = { key: customKey, label: h, isCustom: true };
      customColumns.push(newCol);
      currentMappings[customKey] = h;
      currentLabels[customKey] = h;
      currentExportFlags[customKey] = true;
      mappedSources.add(h.toLowerCase());
    });
  }

  function setHeaders(headers) {
    clearColumnsCache();
    csvHeaders = Array.isArray(headers) ? [...headers] : [];
    console.log('[PsCalc Columns] setHeaders', csvHeaders);
    autoMatchHeaders(csvHeaders);
    autoAddUnmappedCsvColumns(csvHeaders);
    saveToStorage();
    render();
  }

  function saveFromUI() {
    const tableEl = document.getElementById('column-mapping-table');
    if (!tableEl) return;

    const selects = tableEl.querySelectorAll('.col-map-source-select');
    selects.forEach(sel => {
      const key = sel.getAttribute('data-key');
      if (key) {
        currentMappings[key] = sel.value;
      }
    });

    const inputs = tableEl.querySelectorAll('.col-map-target-input');
    inputs.forEach(inp => {
      const key = inp.getAttribute('data-key');
      if (key) {
        const trimmed = inp.value.trim();
        currentLabels[key] = trimmed || (DEFAULT_CONFIG[key] ? DEFAULT_CONFIG[key].label : key);
      }
    });

    const checkboxes = tableEl.querySelectorAll('.col-map-excel-checkbox');
    checkboxes.forEach(chk => {
      const key = chk.getAttribute('data-key');
      if (key) {
        currentExportFlags[key] = chk.checked;
      }
    });

    saveToStorage();
    applyLabelsToOutputColumns();
    updateMasterCheckbox();
    triggerTableResultRender();
    if (window.ConditionUI && typeof window.ConditionUI.render === 'function') {
      window.ConditionUI.render();
    }
  }

  function updateMasterCheckbox() {
    const master = document.getElementById('col-map-excel-master');
    const tableEl = document.getElementById('column-mapping-table');
    if (!master || !tableEl) return;

    const checkboxes = Array.from(tableEl.querySelectorAll('.col-map-excel-checkbox'));
    if (checkboxes.length === 0) return;

    const checkedCount = checkboxes.filter(c => c.checked).length;
    if (checkedCount === checkboxes.length) {
      master.checked = true;
      master.indeterminate = false;
    } else if (checkedCount === 0) {
      master.checked = false;
      master.indeterminate = false;
    } else {
      master.checked = false;
      master.indeterminate = true;
    }
  }

  function render() {
    const container = document.getElementById('column-mapping-container');
    if (!container) return;

    console.log('[PsCalc Columns] render', {
      csvHeaders,
      mappings: currentMappings
    });

    try {
      if ((!csvHeaders || csvHeaders.length === 0) && window.AppState && Array.isArray(window.AppState.csvHeaders) && window.AppState.csvHeaders.length > 0) {
        csvHeaders = window.AppState.csvHeaders.slice();
        autoMatchHeaders(csvHeaders);
      }

      const outputCols = getOutputCols();

      applyLabelsToOutputColumns();

      const isCsvLoaded = Array.isArray(csvHeaders) && csvHeaders.length > 0;

      let html = `
        <div class="column-mapping-bar">
          <button id="btn-columns-save" class="btn btn-primary btn-sm" type="button">💾 Сохранить</button>
          <button id="btn-columns-reset" class="btn btn-secondary btn-sm" type="button">Сбросить по умолчанию</button>
        </div>
        <div class="columns-hint-bar" id="columns-hint-bar" style="display:none;"></div>
        <div class="col-map-table-wrap">
          <table class="column-mapping-table" id="column-mapping-table">
            <thead>
              <tr>
                <th class="col-map-th-origfile">ИСХОДНЫЙ ФАЙЛ</th>
                <th>Исходная колонка CSV</th>
                <th>Колонка результата</th>
                <th class="col-map-th-excel" title="Выгружать эту колонку в Excel">
                  <label class="col-map-excel-header-label" title="Выгружать в Excel (Выбрать все / снять все)">
                    <input type="checkbox" id="col-map-excel-master" title="Выгружать в Excel (Выбрать все / снять все)">
                    <span>Excel</span>
                  </label>
                </th>
              </tr>
            </thead>
            <tbody>
      `;

      outputCols.forEach(col => {
        const key = safeStr(col.key, '');
        if (!key) return;

        const rawMapped = (currentMappings[key] !== undefined && currentMappings[key] !== null)
          ? currentMappings[key]
          : (DEFAULT_CONFIG[key] ? DEFAULT_CONFIG[key].source : '__none__');
        const mappedVal = safeStr(rawMapped, '__none__');

        const rawLabel = col.label || (DEFAULT_CONFIG[key] ? DEFAULT_CONFIG[key].label : key);
        const currentLabel = safeStr(rawLabel, key);

        const isExcelChecked = currentExportFlags[key] !== false;

        let selectOptionsHtml = '';

        // Спецварианты
        SPECIAL_OPTIONS.forEach(opt => {
          const sel = mappedVal === opt.value ? 'selected' : '';
          selectOptionsHtml += `<option value="${opt.value}" ${sel}>${escHtml(opt.label)}</option>`;
        });

        if (!isCsvLoaded) {
          if (!mappedVal.startsWith('__')) {
            selectOptionsHtml += `<optgroup label="Исходные поля CSV">`;
            selectOptionsHtml += `<option value="${escAttr(mappedVal)}" selected>${escHtml(mappedVal)}</option>`;
            selectOptionsHtml += `</optgroup>`;
          }
        } else {
          selectOptionsHtml += `<optgroup label="Исходные поля CSV">`;
          let foundInCsv = false;
          let matchedRealHeader = null;

          csvHeaders.forEach(rawH => {
            const h = safeStr(rawH, '');
            if (!h) return;
            const isSel = mappedVal && !mappedVal.startsWith('__') &&
              (mappedVal === h || mappedVal.trim().toLowerCase() === h.trim().toLowerCase());
            if (isSel) {
              foundInCsv = true;
              matchedRealHeader = h;
            }
            selectOptionsHtml += `<option value="${escAttr(h)}" ${isSel ? 'selected' : ''}>${escHtml(h)}</option>`;
          });

          if (!matchedRealHeader && AUTO_MATCH_PATTERNS[key]) {
            const patterns = AUTO_MATCH_PATTERNS[key];
            matchedRealHeader = csvHeaders.find(h => patterns.includes(h.trim().toLowerCase()));
            if (matchedRealHeader) {
              foundInCsv = true;
              currentMappings[key] = matchedRealHeader;
            }
          }

          if (!mappedVal.startsWith('__') && !foundInCsv && !matchedRealHeader) {
            selectOptionsHtml += `<option value="${escAttr(mappedVal)}" selected style="color:#cf222e;font-weight:bold;">⚠️ ${escHtml(mappedVal)} (не найдено в CSV)</option>`;
          }
          selectOptionsHtml += `</optgroup>`;
        }

        let origFileColHtml = '';
        if (!isCsvLoaded) {
          origFileColHtml = `<span class="col-map-orig-empty" style="color:var(--text-muted);font-style:italic;">Файл не загружен</span>`;
        } else if (mappedVal.startsWith('__')) {
          origFileColHtml = `<span class="col-map-orig-empty">—</span>`;
        } else {
          const match = csvHeaders.find(h => h && String(h).trim().toLowerCase() === mappedVal.trim().toLowerCase());
          if (match) {
            origFileColHtml = `<span class="col-map-orig-tag" title="Точное имя колонки в загруженном CSV-файле: ${escAttr(match)}">${escHtml(match)}</span>`;
          } else {
            origFileColHtml = `<span class="col-map-orig-missing" title="Не найдено в текущем CSV">⚠️ ${escHtml(mappedVal)}</span>`;
          }
        }

        const disabledAttr = !isCsvLoaded ? 'disabled' : '';
        const statusCls = getStatusClass(mappedVal);

        const deleteBtnHtml = col.isCustom
          ? `<button type="button" class="btn-delete-custom-col" data-key="${key}" title="Удалить пользовательскую колонку">× Удалить</button>`
          : '';

        html += `
          <tr>
            <td class="col-map-td-origfile">
              ${origFileColHtml}
            </td>
            <td>
              <select class="cond-select col-map-source-select ${statusCls}" data-key="${key}" ${disabledAttr}>
                ${selectOptionsHtml}
              </select>
            </td>
            <td>
              <div class="col-map-target-wrap">
                <input type="text" class="cond-input col-map-target-input" data-key="${key}" value="${escAttr(currentLabel)}">
                <span class="col-map-key-tag" title="Внутренний ключ: ${key}">${key}</span>
                ${deleteBtnHtml}
              </div>
            </td>
            <td class="col-map-td-excel">
              <input type="checkbox" class="col-map-excel-checkbox" data-key="${key}" ${isExcelChecked ? 'checked' : ''} title="Выгружать эту колонку в Excel">
            </td>
          </tr>
        `;
      });

      html += `
            </tbody>
          </table>
        </div>
        <div class="col-map-add-bar">
          <button id="btn-add-custom-column" class="btn btn-secondary btn-sm" type="button">＋ Добавить пустую колонку</button>
        </div>
      `;

      container.innerHTML = html;

      // Event bindings
      const saveBtn = container.querySelector('#btn-columns-save');
      const resetBtn = container.querySelector('#btn-columns-reset');
      const addColBtn = container.querySelector('#btn-add-custom-column');
      const masterCheckbox = container.querySelector('#col-map-excel-master');

      if (saveBtn) {
        saveBtn.addEventListener('click', () => {
          saveFromUI();
          showHint('Настройки колонок сохранены. Будут применены при следующем расчёте.');
        });
      }

      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          if (window.confirm('Сбросить все настройки колонок по умолчанию?')) {
            customColumns = [];
            currentMappings = getDefaultMappings();
            currentLabels = getDefaultLabels();
            currentExportFlags = getDefaultExcelFlags();
            autoMatchHeaders(csvHeaders);
            saveToStorage();
            applyLabelsToOutputColumns();
            render();
            triggerTableResultRender();
            if (window.ConditionUI && typeof window.ConditionUI.render === 'function') {
              window.ConditionUI.render();
            }
            showHint('Настройки сброшены к значениям по умолчанию.');
          }
        });
      }

      if (addColBtn) {
        addColBtn.addEventListener('click', () => {
          addCustomColumn();
        });
      }

      if (masterCheckbox) {
        masterCheckbox.addEventListener('change', () => {
          const checked = masterCheckbox.checked;
          const rowCheckboxes = container.querySelectorAll('.col-map-excel-checkbox');
          rowCheckboxes.forEach(chk => {
            chk.checked = checked;
            const k = chk.getAttribute('data-key');
            if (k) currentExportFlags[k] = checked;
          });
          saveFromUI();
        });
      }

      const inputs = container.querySelectorAll('.col-map-target-input');
      inputs.forEach(inp => {
        inp.addEventListener('input', () => {
          const k = inp.getAttribute('data-key');
          if (k && inp.value.trim()) {
            currentLabels[k] = inp.value.trim();
            applyLabelsToOutputColumns();
            triggerTableResultRender();
            if (window.ConditionUI) window.ConditionUI.render();
          }
        });
        inp.addEventListener('change', () => {
          saveFromUI();
          showHint('Настройки колонок сохранены. Будут применены при следующем расчёте.');
        });
      });

      const selects = container.querySelectorAll('.col-map-source-select');
      selects.forEach(sel => {
        sel.addEventListener('change', () => {
          updateSelectStatusClass(sel);
          saveFromUI();
          showHint('Настройки колонок сохранены. Будут применены при следующем расчёте.');
        });
      });

      const rowCheckboxes = container.querySelectorAll('.col-map-excel-checkbox');
      rowCheckboxes.forEach(chk => {
        chk.addEventListener('change', () => {
          const k = chk.getAttribute('data-key');
          if (k) currentExportFlags[k] = chk.checked;
          saveFromUI();
        });
      });

      const deleteBtns = container.querySelectorAll('.btn-delete-custom-col');
      deleteBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const k = btn.getAttribute('data-key');
          if (k) deleteCustomColumn(k);
        });
      });

      updateMasterCheckbox();
    } catch (err) {
      console.error('[PsCalc ColumnMapping] Ошибка рендера:', err);
      container.innerHTML = `<div style="padding:16px;color:#cf222e;font-size:13px;">Ошибка отображения колонок: ${escHtml(err.message)}</div>`;
    }
  }

  function showHint(text) {
    const hintEl = document.getElementById('columns-hint-bar');
    if (hintEl) {
      hintEl.textContent = text;
      hintEl.style.display = 'block';
      setTimeout(() => {
        hintEl.style.display = 'none';
      }, 4000);
    }
  }

  function escAttr(str) {
    return safeStr(str, '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escHtml(str) {
    return safeStr(str, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // Авто-инициализация при полной готовности DOM
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(init, 0);
  } else {
    document.addEventListener('DOMContentLoaded', init);
  }

  let cachedColsList = null;

  function clearColumnsCache() {
    cachedColsList = null;
  }

  function getAllResultColumns() {
    if (!cachedColsList) {
      cachedColsList = getOutputCols();
    }
    return cachedColsList;
  }

  const api = {
    init,
    setHeaders,
    getMappings: () => currentMappings,
    getLabels: () => currentLabels,
    getExportFlags: () => currentExportFlags,
    getExportColumns,
    getOutputCols,
    getAllResultColumns,
    clearColumnsCache,
    getCustomColumns,
    addCustomColumn,
    deleteCustomColumn,
    render
  };

  if (typeof window !== 'undefined') {
    window.ColumnMappingUI = api;
  }

  return api;
})();

if (typeof window !== 'undefined') {
  window.ColumnMappingUI = ColumnMappingUI;
}

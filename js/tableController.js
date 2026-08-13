'use strict';

/**
 * TableController — модуль управления отображением таблиц.
 *
 * Архитектура виртуализации:
 * - Обычный режим (лимит): standard <table> в scrollable div.
 * - Режим «Вывести все»: separate header div (overflow:hidden) + scrollable body.
 *   Горизонтальный скролл синхронизируется JS-ом.
 *   Spacer растягивает scroll-height. В DOM только видимые строки ± буфер.
 *
 * Фильтры:
 * - Состояния хранятся раздельно для original / result вкладок.
 * - Уникальные значения вычисляются лениво при открытии панели.
 * - Применяются по AND между колонками.
 * - При поиске в панели: Apply фильтрует только по visible-и-checked значениям
 *   (+ сохраняет ранее выбранные значения вне поискового запроса).
 */
const TableController = (() => {

  let ROW_HEIGHT         = 28;   // Начальное значение, авто-адаптируется
  const FILTER_ROW_H     = 20;   // высота строки в панели фильтра
  const BUFFER           = 8;    // строки сверх видимых (с каждой стороны)

  // ================================================================
  // STATE
  // ================================================================

  let state = {
    originalFilters: {},  // { colKey: Set<string> }  — null = нет фильтра
    resultFilters:   {},
    originalFilterQueries: {}, // { colKey: string }
    resultFilterQueries:   {},
    activePanel: null,    // открытая DOM-панель
    originalSearch: '',
    resultSearch: '',
    originalSearchIndex: null,
    resultSearchIndex: null,
    originalCountsQuery: null,
    resultCountsQuery: null,
    originalMatchedColumnCounts: new Map(),
    resultMatchedColumnCounts: new Map(),
    originalUnselectedColumns: new Set(),
    resultUnselectedColumns: new Set(),
    originalReplacedCells: new Set(), // Set<"rowIdx-colKey">
    resultReplacedCells:   new Set(),
    originalReplace: '',
    resultReplace: ''
  };

  if (typeof document !== 'undefined' && !document.getElementById('pscalc-replace-style')) {
    const style = document.createElement('style');
    style.id = 'pscalc-replace-style';
    style.textContent = `
      td.replacement-cell-match {
        background-color: #FFE4E6 !important;
        border: 1px solid #F43F5E !important;
        color: #9F1239 !important;
      }
    `;
    document.head.appendChild(style);
  }

  let gsInput, gsClear, gsSubmit;
  let gsReplaceInput, gsReplaceBtn, gsReplaceWholeCell;
  let modalReplace, modalReplaceText, btnReplaceCancel, btnReplaceConfirm;
  let searchDebounce = null;

  // ================================================================
  // HELPERS
  // ================================================================

  function escHtml(v) {
    if (v === null || v === undefined) return '';
    return String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  function escAttr(v) {
    if (v === null || v === undefined) return '';
    return String(v).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  function formatNum(v) {
    if (v === null || v === undefined || v === '') return '';
    const n = Number(v);
    return isNaN(n) ? String(v) : n.toLocaleString('ru-RU');
  }
  const NUMERIC_KEYS = new Set(['qty','price','sum','availableQty','weekNum']);
  function colKey(h, isOrig)   { return isOrig ? h : h.key; }
  function colLabel(h, isOrig) { return isOrig ? h : h.label; }
  function getFilters(tab)     { return tab === 'original' ? state.originalFilters : state.resultFilters; }

  function getContainer(tab) {
    if (typeof els !== 'undefined' && els) {
      if (tab === 'original' && els.originalContainer) return els.originalContainer;
      if (tab === 'result' && els.resultContainer) return els.resultContainer;
    }
    return document.getElementById(tab === 'original' ? 'original-preview-container' : 'result-preview-container');
  }

  // Нормализация значения ячейки для фильтра
  function cellVal(raw) {
    return (raw === undefined || raw === null || raw === '') ? '(Пустые)' : String(raw);
  }

  // ================================================================
  // ЗАКРЫТИЕ ПАНЕЛИ
  // ================================================================

  function closePanel() {
    if (state.activePanel && state.activePanel.parentNode) {
      state.activePanel.parentNode.removeChild(state.activePanel);
    }
    state.activePanel = null;
  }

  document.addEventListener('click', e => {
    if (!state.activePanel) return;
    if (state.activePanel.contains(e.target)) return;
    if (e.target.closest && e.target.closest('.col-filter-btn')) return;
    closePanel();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePanel(); });

  // ================================================================
  // ФИЛЬТРАЦИЯ
  // ================================================================

  function applyFilters(rows, filtersObj) {
    const keys = Object.keys(filtersObj);
    if (keys.length === 0) {
      const idx = new Array(rows.length);
      for (let i = 0; i < rows.length; i++) idx[i] = i;
      return idx;
    }
    const result = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      let ok = true;
      for (let k = 0; k < keys.length; k++) {
        const ck = keys[k];
        const allowed = filtersObj[ck];
        if (!allowed || allowed.size === 0) continue;
        if (!allowed.has(cellVal(row[ck]))) { ok = false; break; }
      }
      if (ok) result.push(i);
    }
    return result;
  }

  // Уникальные значения колонки с учётом остальных активных фильтров (Excel-стиль)
  function getUniqueValuesInfo(rows, ck, filtersObj) {
    const tmp = {};
    for (const k in filtersObj) { if (k !== ck) tmp[k] = filtersObj[k]; }
    const idxs = applyFilters(rows, tmp);
    const counts = new Map();
    for (let i = 0; i < idxs.length; i++) {
      const v = cellVal(rows[idxs[i]][ck]);
      counts.set(v, (counts.get(v) || 0) + 1);
    }
    const uniqueVals = Array.from(counts.keys()).sort((a, b) => {
      if (a === '(Пустые)') return -1;
      if (b === '(Пустые)') return 1;
      return a.localeCompare(b, 'ru');
    });
    return { uniqueVals, counts };
  }

  // ================================================================
  // СЧЁТЧИКИ
  // ================================================================

  function updateCounter(tab, total, filtered, shown) {
    const el = tab === 'original' ? els.tabCountOriginal : els.tabCountResult;
    if (!el) return;

    const hasGlobalSearch = (tab === 'original' ? state.originalSearch : state.resultSearch) !== '';
    const hasF = (CONFIG.filtersEnabled && Object.keys(getFilters(tab)).length > 0) || hasGlobalSearch;
    
    let text = '';
    if (total === 0) {
      text = '';
    } else if (hasF) {
      if (filtered === 0) {
        text = ` (Найдено: 0 из ${total.toLocaleString('ru-RU')})`;
      } else {
        text = shown === filtered
          ? ` (Найдено и показано: ${filtered.toLocaleString('ru-RU')} из ${total.toLocaleString('ru-RU')})`
          : ` (Найдено: ${filtered.toLocaleString('ru-RU')} из ${total.toLocaleString('ru-RU')}. Показано: ${shown.toLocaleString('ru-RU')})`;
      }
    } else {
      text = shown === total
        ? ` (${total.toLocaleString('ru-RU')} строк)`
        : ` (Показано: ${shown.toLocaleString('ru-RU')} из ${total.toLocaleString('ru-RU')})`;
    }
    el.textContent = text;
    updateResetBtn();
  }

  function updateResetBtn() {
    const bar = document.getElementById('filters-bar');
    if (!bar) return;
    if (!CONFIG.filtersEnabled) { bar.style.display = 'none'; return; }
    const has = Object.keys(state.originalFilters).length > 0
             || Object.keys(state.resultFilters).length > 0;
    bar.style.display = has ? 'flex' : 'none';
  }

  // ================================================================
  // РЕНДЕР — СТРОКА ЗАГОЛОВКА
  // ================================================================

  function theadHtml(headers, isOrig, filtersObj) {
    const counts = isOrig ? state.originalMatchedColumnCounts : state.resultMatchedColumnCounts;
    const unselected = isOrig ? state.originalUnselectedColumns : state.resultUnselectedColumns;
    return headers.map(h => {
      const key   = colKey(h, isOrig);
      const label = colLabel(h, isOrig);
      let filterBtn = '';
      if (CONFIG.filtersEnabled) {
        const active = filtersObj[key] !== undefined;
        filterBtn = `<button class="col-filter-btn${active ? ' filter-active' : ''}" data-col="${escAttr(key)}" type="button" title="Фильтр: ${escAttr(label)}">▼</button>`;
      }
      const matchClass = (counts.has(key) && !unselected.has(key)) ? ' class="global-search-match"' : '';
      return `<th${matchClass}><div class="th-content"><span title="${escAttr(label)}">${escHtml(label)}</span>${filterBtn}</div></th>`;
    }).join('');
  }

  // ================================================================
  // РЕНДЕР — СТРОКА ДАННЫХ
  // ================================================================

  function rowHtml(rowData, headers, isOrig, searchQuery, rowIdx) {
    const q = searchQuery ? searchQuery.trim().toLowerCase() : '';
    const replacedSet = isOrig ? state.originalReplacedCells : state.resultReplacedCells;

    return '<tr>' + headers.map(h => {
      const k = colKey(h, isOrig);
      const raw = rowData[k];
      let valStr = '';
      if (raw !== null && raw !== undefined) valStr = String(raw);
      
      let isMatch = false;
      let isReplaced = replacedSet && replacedSet.has(rowIdx + '-' + k);

      if (q && valStr.toLowerCase().includes(q)) {
        const unselected = isOrig ? state.originalUnselectedColumns : state.resultUnselectedColumns;
        if (!unselected.has(k)) {
          isMatch = true;
        }
      }
      
      let classes = [];
      if (isMatch) classes.push('global-search-cell-match');
      if (isReplaced) classes.push('replacement-cell-match');

      const matchClass = classes.length > 0 ? ` class="${classes.join(' ')}"` : '';
      const disp = (!isOrig && NUMERIC_KEYS.has(k)) ? formatNum(raw) : escHtml(valStr);
      return `<td${matchClass} title="${escAttr(disp)}">${disp}</td>`;
    }).join('') + '</tr>';
  }

  // ================================================================
  // СТАНДАРТНЫЙ РЕНДЕР (лимит строк)
  // ================================================================

  function renderStatic(container, tab, rows, headers, isOrig, displayIdx, filtersObj) {
    const wrapper = document.createElement('div');
    wrapper.className = 'table-scroll-wrapper';
    wrapper.style.cssText = 'height:100%;min-height:0;flex:1;overflow:auto;border:1px solid var(--border);border-radius:6px;';
    const searchQuery = tab === 'original' ? state.originalSearch : state.resultSearch;
    const tbody = displayIdx.map(i => rowHtml(rows[i], headers, isOrig, searchQuery, i)).join('');
    wrapper.innerHTML = `
      <table class="preview-table">
        <thead><tr>${theadHtml(headers, isOrig, filtersObj)}</tr></thead>
        <tbody>${tbody}</tbody>
      </table>`;
    container.appendChild(wrapper);
    bindFilterBtns(wrapper, tab, rows);
  }

  // ================================================================
  // ВИРТУАЛИЗИРОВАННЫЙ РЕНДЕР (режим «Вывести все»)
  // ================================================================

  const activeResizeObservers = new Map();

  function renderVirtual(container, tab, rows, headers, isOrig, displayIdx, filtersObj) {
    const wrap = document.createElement('div');
    wrap.className = 'table-scroll-wrapper';
    wrap.style.cssText = 'position:relative;height:100%;min-height:0;flex:1;overflow:auto;border:1px solid var(--border);border-radius:6px;';

    const table = document.createElement('table');
    table.className = 'preview-table';
    table.innerHTML = `<thead><tr>${theadHtml(headers, isOrig, filtersObj)}</tr></thead><tbody></tbody>`;
    wrap.appendChild(table);
    container.appendChild(wrap);

    const tbody = table.querySelector('tbody');

    let renderScheduled = false;
    let lastMeasuredH = 0;

    function drawChunk() {
      renderScheduled = false;
      const scrollTop = wrap.scrollTop;
      const h         = wrap.clientHeight || 600;
      lastMeasuredH   = h;
      const total     = displayIdx.length;
      const searchQuery = tab === 'original' ? state.originalSearch : state.resultSearch;
      
      const start     = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - BUFFER);
      const end       = Math.min(total, start + Math.ceil(h / ROW_HEIGHT) + BUFFER * 2);

      const topH      = start * ROW_HEIGHT;
      const bottomH   = Math.max(0, (total - end) * ROW_HEIGHT);

      const bodyRows = [];
      if (topH > 0) {
        bodyRows.push(`<tr style="height:${topH}px;padding:0;border:0;"><td colspan="${headers.length}" style="padding:0;border:0;"></td></tr>`);
      }

      for (let i = start; i < end; i++) {
        bodyRows.push(rowHtml(rows[displayIdx[i]], headers, isOrig, searchQuery, displayIdx[i]));
      }

      if (bottomH > 0) {
        bodyRows.push(`<tr style="height:${bottomH}px;padding:0;border:0;"><td colspan="${headers.length}" style="padding:0;border:0;"></td></tr>`);
      }

      tbody.innerHTML = bodyRows.join('');

      // Авто-адаптация расчётной высоты строки под фактический рендер
      if (tbody.children.length > 0) {
        const tr = tbody.querySelector('tr:not([style*="height"])');
        if (tr && tr.offsetHeight > 0) {
          const actualH = tr.offsetHeight;
          if (Math.abs(actualH - ROW_HEIGHT) > 1) {
            ROW_HEIGHT = actualH;
            scheduleDraw();
          }
        }
      }
    }

    function scheduleDraw() {
      if (!renderScheduled) {
        renderScheduled = true;
        requestAnimationFrame(drawChunk);
      }
    }

    wrap.addEventListener('scroll', scheduleDraw, { passive: true });

    // Immediate draw + frame update after DOM insertion
    drawChunk();
    scheduleDraw();

    // Clean up previous observer for this tab
    if (activeResizeObservers.has(tab)) {
      try {
        activeResizeObservers.get(tab).disconnect();
      } catch (e) {}
      activeResizeObservers.delete(tab);
    }

    // Attach ResizeObserver to wrap
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(entries => {
        for (let entry of entries) {
          const newH = entry.contentRect ? entry.contentRect.height : wrap.clientHeight;
          if (Math.abs(newH - lastMeasuredH) > 2) {
            scheduleDraw();
          }
        }
      });
      ro.observe(wrap);
      activeResizeObservers.set(tab, ro);
    }

    bindFilterBtns(table, tab, rows);
  }

  // ================================================================
  // БИНДИНГ КНОПОК ФИЛЬТРОВ
  // ================================================================

  function bindFilterBtns(scope, tab, rows) {
    if (!CONFIG.filtersEnabled) return;
    scope.querySelectorAll('.col-filter-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        openFilterPanel(tab, btn.getAttribute('data-col'), btn, rows);
      });
    });
  }

  // ================================================================
  // ================================================================
  // ГЛОБАЛЬНЫЙ ПОИСК
  // ================================================================

  function buildSearchIndex(tab, rows, isOrig, headers) {
    if (!rows || rows.length === 0) return [];
    const index = new Array(rows.length);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      let str = '';
      for (let j = 0; j < headers.length; j++) {
        const k = colKey(headers[j], isOrig);
        let val = row[k];
        if (val === null || val === undefined) val = '';
        str += String(val).toLowerCase() + '\u241F';
      }
      index[i] = str;
    }
    return index;
  }

  function applyGlobalSearch(idxs, tab, query, rows, isOrig, headers) {
    const countsMap = new Map();
    if (tab === 'original') state.originalMatchedColumnCounts = countsMap;
    else state.resultMatchedColumnCounts = countsMap;

    if (!query) return idxs;
    const q = query.trim().toLowerCase();
    if (!q) return idxs;

    const lastQ = tab === 'original' ? state.originalCountsQuery : state.resultCountsQuery;
    if (lastQ !== q) {
      if (tab === 'original') {
        state.originalUnselectedColumns.clear();
        state.originalCountsQuery = q;
      } else {
        state.resultUnselectedColumns.clear();
        state.resultCountsQuery = q;
      }
    }

    let index = tab === 'original' ? state.originalSearchIndex : state.resultSearchIndex;
    if (!index) {
      index = buildSearchIndex(tab, rows, isOrig, headers);
      if (tab === 'original') state.originalSearchIndex = index;
      else state.resultSearchIndex = index;
    }

    const res = [];
    const hLen = headers.length;
    const unselectedSet = tab === 'original' ? state.originalUnselectedColumns : state.resultUnselectedColumns;

    for (let i = 0; i < idxs.length; i++) {
      const rowIdx = idxs[i];
      if (index[rowIdx].includes(q)) {
        const row = rows[rowIdx];
        let rowMatchesAnySelected = false;
        
        for (let j = 0; j < hLen; j++) {
          const k = colKey(headers[j], isOrig);
          let val = row[k];
          if (val === null || val === undefined) val = '';
          if (String(val).toLowerCase().includes(q)) {
            countsMap.set(k, (countsMap.get(k) || 0) + 1);
            if (!unselectedSet.has(k)) {
              rowMatchesAnySelected = true;
            }
          }
        }
        
        if (rowMatchesAnySelected) {
          res.push(rowIdx);
        }
      }
    }
    return res;
  }

  function activeTabName() {
    const btn = document.querySelector('.tab-btn-active');
    return (btn && btn.id === 'tab-btn-original') ? 'original' : 'result';
  }

  function doGlobalSearch(force = false, isFromReplace = false) {
    const val = gsInput.value;
    const tab = activeTabName();
    if (tab === 'original') state.originalSearch = val;
    else state.resultSearch = val;
    
    if (!isFromReplace) {
      if (tab === 'original') state.originalReplacedCells.clear();
      else state.resultReplacedCells.clear();
    }
    
    gsClear.style.display = val ? 'block' : 'none';

    if (searchDebounce) clearTimeout(searchDebounce);
    if (force) {
      renderTable(tab, getContainer(tab));
    } else {
      searchDebounce = setTimeout(() => renderTable(tab, getContainer(tab)), 300);
    }
  }

  function updateSearchUI(tab) {
    if (!gsInput) return;
    const val = tab === 'original' ? state.originalSearch : state.resultSearch;
    gsInput.value = val;
    gsClear.style.display = val ? 'block' : 'none';

    if (gsReplaceInput) {
      gsReplaceInput.value = tab === 'original' ? (state.originalReplace || '') : (state.resultReplace || '');
    }
  }

  function updateReplaceUI(tab, hasMatchedRows) {
    if (!gsReplaceInput || !gsReplaceBtn) return;
    
    const query = tab === 'original' ? state.originalSearch : state.resultSearch;
    const counts = tab === 'original' ? state.originalMatchedColumnCounts : state.resultMatchedColumnCounts;
    const unselected = tab === 'original' ? state.originalUnselectedColumns : state.resultUnselectedColumns;
    
    let canReplace = false;
    if (query && hasMatchedRows && counts.size > 0) {
      if (unselected.size < counts.size) {
         canReplace = true;
      }
    }
    
    gsReplaceInput.disabled = !canReplace;
    gsReplaceBtn.disabled = !canReplace;
    if (gsReplaceWholeCell) {
      gsReplaceWholeCell.disabled = !canReplace;
    }
  }

  function renderColumnsPanel(tab, headers, isOrig) {
    const container = document.getElementById('global-search-columns');
    if (!container) return;

    const query = tab === 'original' ? state.originalSearch : state.resultSearch;
    if (!query) {
      container.innerHTML = '';
      return;
    }

    const counts = tab === 'original' ? state.originalMatchedColumnCounts : state.resultMatchedColumnCounts;
    if (counts.size === 0) {
      container.innerHTML = '';
      return;
    }

    const unselected = tab === 'original' ? state.originalUnselectedColumns : state.resultUnselectedColumns;
    let html = '';
    
    if (counts.size > 1) {
      const allSelected = unselected.size === 0;
      const someSelected = unselected.size > 0 && unselected.size < counts.size;
      html += `
        <label class="gs-column-chip">
          <input type="checkbox" class="gs-col-checkbox-all" ${allSelected ? 'checked' : ''} data-indeterminate="${someSelected}">
          <span>Все</span>
        </label>
      `;
    }

    for (let h of headers) {
      const k = colKey(h, isOrig);
      if (counts.has(k)) {
        const count = counts.get(k);
        const label = colLabel(h, isOrig);
        const isChecked = !unselected.has(k);
        html += `
          <label class="gs-column-chip">
            <input type="checkbox" class="gs-col-checkbox" data-col="${escAttr(k)}" ${isChecked ? 'checked' : ''}>
            <span title="${escAttr(label)}">${escHtml(label)} (${count})</span>
          </label>
        `;
      }
    }

    container.innerHTML = html;

    const allCb = container.querySelector('.gs-col-checkbox-all');
    if (allCb && allCb.dataset.indeterminate === 'true') {
      allCb.indeterminate = true;
    }
  }

  // ================================================================
  // ГЛАВНЫЙ РЕНДЕР ТАБЛИЦЫ
  // ================================================================

  function renderTable(tab, container) {
    if (!container) {
      container = getContainer(tab);
    }
    if (!container) {
      container = document.getElementById(tab === 'original' ? 'original-table-container' : 'result-table-container');
    }
    if (!container) return;

    container.innerHTML = '';
    closePanel();

    function getResultHeaders() {
      if (window.ColumnMappingUI && typeof window.ColumnMappingUI.getAllResultColumns === 'function') {
        return window.ColumnMappingUI.getAllResultColumns();
      }
      if (window.ColumnMappingUI && typeof window.ColumnMappingUI.getOutputCols === 'function') {
        return window.ColumnMappingUI.getOutputCols();
      }
      return OUTPUT_COLUMNS;
    }

    const isOrig  = tab === 'original';
    const rows    = isOrig ? AppState.parsedRows : AppState.resultRows;
    const headers = isOrig ? AppState.csvHeaders : getResultHeaders();

    console.log('[PsCalc Table] rendering tab:', tab, 'headers count:', headers.length,
      'header keys:', headers.map(h => typeof h === 'object' ? h.key : h));

    if (!rows || rows.length === 0) {
      renderColumnsPanel(tab, headers, isOrig);
      container.innerHTML = '<p class="empty-state">Нет данных для отображения.</p>';
      return;
    }

    const filtersObj = getFilters(tab);
    let filteredIdx;
    if (CONFIG.filtersEnabled && Object.keys(filtersObj).length > 0) {
      filteredIdx = applyFilters(rows, filtersObj);
    } else {
      filteredIdx = new Array(rows.length);
      for (let i = 0; i < rows.length; i++) filteredIdx[i] = i;
    }

    const searchQ = tab === 'original' ? state.originalSearch : state.resultSearch;
    filteredIdx = applyGlobalSearch(filteredIdx, tab, searchQ, rows, isOrig, headers);

    renderColumnsPanel(tab, headers, isOrig);

    const totalFiltered = filteredIdx.length;
    const displayIdx = CONFIG.showAll ? filteredIdx : filteredIdx.slice(0, CONFIG.limit);
    const shown = displayIdx.length;

    updateCounter(tab, rows.length, totalFiltered, shown);

    if (shown === 0) {
      const counts = tab === 'original' ? state.originalMatchedColumnCounts : state.resultMatchedColumnCounts;
      const unselected = tab === 'original' ? state.originalUnselectedColumns : state.resultUnselectedColumns;
      if (searchQ && counts.size > 0 && counts.size === unselected.size) {
        container.innerHTML = '<p class="empty-state">Не выбрана ни одна колонка поиска.</p>';
      } else {
        container.innerHTML = '<p class="empty-state">По вашему запросу ничего не найдено.</p>';
      }
      updateReplaceUI(tab, false);
      return;
    }

    const mode = CONFIG.showAll ? 'virtual' : 'static';

    if (CONFIG.showAll) {
      renderVirtual(container, tab, rows, headers, isOrig, displayIdx, filtersObj);
    } else {
      renderStatic(container, tab, rows, headers, isOrig, displayIdx, filtersObj);
    }
    updateReplaceUI(tab, shown > 0);

    const wrapEl = container.querySelector('.table-scroll-wrapper');
    const measuredHeight = wrapEl ? wrapEl.clientHeight : 0;
    console.log(`[PsCalc Table] showAll=${CONFIG.showAll}, mode=${mode}, height=${measuredHeight}`);
  }

  // ================================================================
  // ПАНЕЛЬ ФИЛЬТРА
  // ================================================================

  function openFilterPanel(tab, ck, btnEl, rows) {
    closePanel();

    const filtersObj = getFilters(tab);
    const queriesObj = tab === 'original' ? state.originalFilterQueries : state.resultFilterQueries;
    const savedQuery = queriesObj[ck] || '';
    const { uniqueVals, counts } = getUniqueValuesInfo(rows, ck, filtersObj);  // лениво, с учётом других фильтров

    // Начальный набор выбранных значений для данной колонки
    // Если фильтра нет — считаем все выбранными (localSel = all)
    const hadFilter  = filtersObj[ck] !== undefined;
    let   localSel   = hadFilter ? new Set(filtersObj[ck]) : new Set(uniqueVals);

    // Панель
    const panel = document.createElement('div');
    panel.className = 'filter-panel';

    // Поиск
    const searchBox   = document.createElement('div');
    searchBox.className = 'filter-search-box';
    const searchInput = document.createElement('input');
    searchInput.type  = 'text';
    searchInput.className = 'filter-search-input';
    searchInput.placeholder = 'Поиск по значениям…';
    searchInput.value = savedQuery;
    searchBox.appendChild(searchInput);

    // Список (виртуализированный)
    const listCont = document.createElement('div');
    listCont.className = 'filter-list-container';

    const spacer   = document.createElement('div');
    const itemsWrap = document.createElement('div');
    itemsWrap.className = 'filter-list-items';
    listCont.appendChild(spacer);
    listCont.appendChild(itemsWrap);

    // Кнопки
    const actions  = document.createElement('div');
    actions.className = 'filter-actions';
    const btnReset = document.createElement('button');
    btnReset.className = 'btn btn-secondary';
    btnReset.textContent = 'Сбросить';
    const btnApply = document.createElement('button');
    btnApply.className = 'btn btn-primary';
    btnApply.textContent = 'Применить';
    actions.appendChild(btnReset);
    actions.appendChild(btnApply);

    panel.appendChild(searchBox);
    panel.appendChild(listCont);
    panel.appendChild(actions);
    document.body.appendChild(panel);
    state.activePanel = panel;

    // Позиционирование: избегаем выхода за правый и нижний края
    const rect = btnEl.getBoundingClientRect();
    let   left = rect.left;
    const top  = Math.min(rect.bottom + 4, window.innerHeight - 340);
    if (left + 272 > window.innerWidth) left = Math.max(4, window.innerWidth - 276);
    panel.style.top  = top + 'px';
    panel.style.left = left + 'px';

    // ---------------------------------------------------------------
    // Виртуализированный список значений в панели
    // ---------------------------------------------------------------
    function filterUniqueVals(rawQuery) {
      const sq = rawQuery.trim().toLowerCase();
      if (!sq) return [...uniqueVals];

      let countOp = null;
      let countTarget = null;
      let textQuery = sq;

      const match = sq.match(/^([!<>]?)\[(\d+)\]\s*(.*)$/);
      if (match) {
        countOp = match[1] || '=';
        countTarget = parseInt(match[2], 10);
        textQuery = match[3];
      }

      return uniqueVals.filter(v => {
        const cnt = counts.get(v) || 0;
        
        if (countTarget !== null) {
          if (countOp === '=' && cnt !== countTarget) return false;
          if (countOp === '!' && cnt === countTarget) return false;
          if (countOp === '>' && cnt <= countTarget) return false;
          if (countOp === '<' && cnt >= countTarget) return false;
        }
        
        if (textQuery) {
          const formatted = `[${cnt}] ${v}`.toLowerCase();
          if (!formatted.includes(textQuery)) return false;
        }
        
        return true;
      });
    }

    let searchQuery = savedQuery.trim().toLowerCase();
    let visibleList = filterUniqueVals(savedQuery);   // текущий список (по поиску)

    function renderList() {
      const scrollTop  = listCont.scrollTop;
      const listH      = listCont.clientHeight || 250;
      const total      = visibleList.length + 1;  // +1 для "Выбрать все"

      spacer.style.height = (total * FILTER_ROW_H) + 'px';

      const startI = Math.max(0, Math.floor(scrollTop / FILTER_ROW_H) - 3);
      const endI   = Math.min(total, startI + Math.ceil(listH / FILTER_ROW_H) + 6);

      let html = '';
      for (let i = startI; i < endI; i++) {
        const topPx = i * FILTER_ROW_H;
        if (i === 0) {
          const allCh = visibleList.length > 0 && visibleList.every(v => localSel.has(v));
          html += `<label class="filter-item" style="top:${topPx}px">` +
                  `<input type="checkbox" class="fp-cb-all" ${allCh ? 'checked' : ''}><span><b>(Выбрать все видимые)</b></span></label>`;
        } else {
          const val = visibleList[i - 1];
          const ch  = localSel.has(val) ? 'checked' : '';
          const cnt = counts.get(val) || 0;
          html += `<label class="filter-item" style="top:${topPx}px" title="${escAttr(val)}">` +
                  `<input type="checkbox" data-vi="${i - 1}" class="fp-cb-item" ${ch}><span>[${cnt}] ${escHtml(val)}</span></label>`;
        }
      }
      itemsWrap.innerHTML = html;

      // Биндинг: "Выбрать все"
      const cbAll = itemsWrap.querySelector('.fp-cb-all');
      if (cbAll) {
        cbAll.addEventListener('change', () => {
          if (cbAll.checked) visibleList.forEach(v => localSel.add(v));
          else               visibleList.forEach(v => localSel.delete(v));
          renderList();
        });
      }

      // Биндинг: отдельные значения
      itemsWrap.querySelectorAll('.fp-cb-item').forEach(cb => {
        cb.addEventListener('change', () => {
          const vi  = parseInt(cb.getAttribute('data-vi'), 10);
          const val = visibleList[vi];
          if (val === undefined) return;
          if (cb.checked) localSel.add(val);
          else            localSel.delete(val);
          renderList();
        });
      });
    }

    listCont.addEventListener('scroll', () => requestAnimationFrame(renderList));

    searchInput.addEventListener('input', () => {
      const rawVal = searchInput.value;
      searchQuery = rawVal.trim().toLowerCase();
      visibleList = filterUniqueVals(rawVal);
      listCont.scrollTop = 0;
      renderList();
    });

    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        btnApply.click();
      }
    });

    // ---------------------------------------------------------------
    // Сбросить: удалить фильтр колонки и сохранённый текст
    // ---------------------------------------------------------------
    btnReset.addEventListener('click', () => {
      delete filtersObj[ck];
      delete queriesObj[ck];
      closePanel();
      scrollToTop(tab);
      renderTable(tab, getContainer(tab));
    });

    // ---------------------------------------------------------------
    // Применить
    // ---------------------------------------------------------------
    btnApply.addEventListener('click', () => {
      const currentQuery = searchInput.value;
      if (currentQuery.trim()) {
        queriesObj[ck] = currentQuery;
      } else {
        delete queriesObj[ck];
      }

      let effectiveSel;

      if (!searchQuery) {
        effectiveSel = localSel;
      } else {
        effectiveSel = new Set();
        if (!hadFilter) {
          // Если фильтра не было и мы ищем, значит мы хотим отфильтровать 
          // ТОЛЬКО по отмеченным видимым элементам (скрытые отбрасываем)
          for (const v of visibleList) {
            if (localSel.has(v)) effectiveSel.add(v);
          }
        } else {
          // Если фильтр БЫЛ, сохраняем состояние скрытых элементов
          const visSet = new Set(visibleList);
          for (const v of localSel) {
            if (!visSet.has(v)) effectiveSel.add(v);  
          }
          for (const v of visibleList) {
            if (localSel.has(v)) effectiveSel.add(v);
          }
        }
      }

      // Если выбраны все уникальные — убираем фильтр (оптимизация)
      const allSelected = effectiveSel.size >= uniqueVals.length &&
                          uniqueVals.every(v => effectiveSel.has(v));

      if (allSelected || effectiveSel.size === 0) {
        // effectiveSel.size === 0 → ничего не выбрано → технически тоже "нет фильтра"
        // (нет строк = не имеет смысла как фильтр, лучше убрать)
        delete filtersObj[ck];
      } else {
        filtersObj[ck] = effectiveSel;
      }

      closePanel();
      scrollToTop(tab);
      renderTable(tab, getContainer(tab));
    });

    setTimeout(() => searchInput.focus(), 50);
    renderList();
  }

  // ================================================================
  // УТИЛИТЫ
  // ================================================================

  function scrollToTop(tab) {
    const c = getContainer(tab);
    if (!c) return;
    const w = c.querySelector('.vt-body-wrap') || c.querySelector('.table-scroll-wrapper');
    if (w) w.scrollTop = 0;
  }

  // ================================================================
  // PUBLIC API
  // ================================================================

  function renderAll() {
    state.originalSearchIndex = null;
    state.resultSearchIndex = null;
    renderTable('original', els.originalContainer);
    if (AppState.resultReady || (AppState.resultRows && AppState.resultRows.length > 0)) {
      renderTable('result', els.resultContainer);
    }
  }

  /**
   * Вызывается после нового расчёта.
   * Сбрасывает фильтры результата, НЕ трогает фильтры оригинала.
   */
  function resetResultFilters() {
    state.resultFilters = {};
    state.resultFilterQueries = {};
    state.resultSearch = '';
    state.resultSearchIndex = null;
    state.resultCountsQuery = null;
    state.resultMatchedColumnCounts.clear();
    state.resultUnselectedColumns.clear();
    state.resultReplacedCells.clear();
    if (activeTabName() === 'result') updateSearchUI('result');
    if (els.resultContainer) els.resultContainer.innerHTML = '';
    if (els.tabCountResult)  els.tabCountResult.textContent = '';
    updateResetBtn();
  }

  /**
   * Сбросить все фильтры обеих вкладок и перерисовать.
   */
  function resetAllFilters() {
    state.originalFilters = {};
    state.resultFilters   = {};
    state.originalFilterQueries = {};
    state.resultFilterQueries   = {};
    closePanel();
    renderAll();
  }

  /**
   * При загрузке нового CSV: очистить всё.
   */
  function clearAll() {
    state.originalFilters = {};
    state.resultFilters   = {};
    state.originalFilterQueries = {};
    state.resultFilterQueries   = {};
    state.originalSearch = '';
    state.resultSearch = '';
    state.originalSearchIndex = null;
    state.resultSearchIndex = null;
    state.originalCountsQuery = null;
    state.resultCountsQuery = null;
    state.originalMatchedColumnCounts.clear();
    state.resultMatchedColumnCounts.clear();
    state.originalUnselectedColumns.clear();
    state.resultUnselectedColumns.clear();
    state.originalReplacedCells.clear();
    state.resultReplacedCells.clear();
    updateSearchUI(activeTabName());
    closePanel();
    if (els.originalContainer) els.originalContainer.innerHTML = '';
    if (els.resultContainer)   els.resultContainer.innerHTML   = '';
    if (els.tabCountOriginal)  els.tabCountOriginal.textContent = '';
    if (els.tabCountResult)    els.tabCountResult.textContent   = '';
    updateResetBtn();
  }

  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('btn-reset-filters');
    if (btn) btn.addEventListener('click', resetAllFilters);

    gsInput = document.getElementById('global-search-input');
    gsClear = document.getElementById('global-search-clear');
    gsSubmit = document.getElementById('global-search-btn');

    if (gsInput) {
      gsInput.addEventListener('input', () => doGlobalSearch(false));
      gsInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          doGlobalSearch(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          gsInput.value = '';
          doGlobalSearch(true);
        }
      });
    }
    if (gsClear) {
      gsClear.addEventListener('click', () => {
        gsInput.value = '';
        doGlobalSearch(true);
      });
    }
    if (gsSubmit) {
      gsSubmit.addEventListener('click', () => doGlobalSearch(true));
    }

    gsReplaceInput = document.getElementById('global-replace-input');
    gsReplaceBtn = document.getElementById('btn-global-replace');
    gsReplaceWholeCell = document.getElementById('global-replace-whole-cell');

    console.log('[PsCalc Replace] Stage 1 Init:', {
      buttonFound: !!gsReplaceBtn,
      buttonId: gsReplaceBtn ? gsReplaceBtn.id : null,
      inputFound: !!gsReplaceInput,
      wholeCellFound: !!gsReplaceWholeCell
    });

    if (gsReplaceInput) {
      gsReplaceInput.addEventListener('input', () => {
        const tab = activeTabName();
        if (tab === 'original') state.originalReplace = gsReplaceInput.value;
        else state.resultReplace = gsReplaceInput.value;
      });
      gsReplaceInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          console.log('[PsCalc Replace] Enter key pressed in replace input');
          replaceInActiveTable();
        }
      });
    }

    if (gsReplaceBtn) {
      gsReplaceBtn.addEventListener('click', (e) => {
        e.preventDefault();
        console.log('[PsCalc Replace] Stage 2: click received on #btn-global-replace');
        replaceInActiveTable();
      });
      console.log('[PsCalc Replace] Stage 1: Click listener attached to #btn-global-replace');
    } else {
      console.warn('[PsCalc Replace] stop: Button #btn-global-replace not found in DOM');
    }

    const gsColsPanel = document.getElementById('global-search-columns');
    if (gsColsPanel) {
      gsColsPanel.addEventListener('change', (e) => {
        const tab = activeTabName();
        const unselected = tab === 'original' ? state.originalUnselectedColumns : state.resultUnselectedColumns;
        const counts = tab === 'original' ? state.originalMatchedColumnCounts : state.resultMatchedColumnCounts;

        if (e.target.classList.contains('gs-col-checkbox-all')) {
          const checked = e.target.checked;
          unselected.clear();
          if (!checked) {
            for (let k of counts.keys()) {
              unselected.add(k);
            }
          }
          renderTable(tab, getContainer(tab));
        } else if (e.target.classList.contains('gs-col-checkbox')) {
          const k = e.target.getAttribute('data-col');
          if (e.target.checked) {
            unselected.delete(k);
          } else {
            unselected.add(k);
          }
          renderTable(tab, getContainer(tab));
        }
      });
    }
  });

  function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function replaceInActiveTable() {
    const isWholeCell = gsReplaceWholeCell ? gsReplaceWholeCell.checked : false;
    console.log('[PsCalc Replace] wholeCell=' + isWholeCell);
    console.log('[PsCalc Replace] Stage 2: click received');

    const tab = activeTabName();
    const isOrig = tab === 'original';
    const rows = isOrig ? AppState.parsedRows : AppState.resultRows;
    const headers = isOrig ? AppState.csvHeaders : (window.ColumnMappingUI && typeof window.ColumnMappingUI.getAllResultColumns === 'function' ? window.ColumnMappingUI.getAllResultColumns() : (window.ColumnMappingUI && typeof window.ColumnMappingUI.getOutputCols === 'function' ? window.ColumnMappingUI.getOutputCols() : OUTPUT_COLUMNS));
    
    const searchQ = (tab === 'original' ? state.originalSearch : state.resultSearch) || (gsInput ? gsInput.value : '');
    const replaceText = (gsReplaceInput ? gsReplaceInput.value : '') || '';

    console.log('[PsCalc Replace] Stage 2 details:', {
      activeTab: tab,
      searchQuery: searchQ,
      replaceText: replaceText,
      wholeCell: isWholeCell
    });

    if (!rows || rows.length === 0) {
      const reason = 'Нет данных в таблице для замены';
      console.warn('[PsCalc Replace] stop:', reason);
      if (window.showError) window.showError(reason);
      return;
    }

    if (!searchQ || !searchQ.trim()) {
      const reason = 'Поисковый запрос пуст';
      console.warn('[PsCalc Replace] stop:', reason);
      if (window.showError) window.showError(reason);
      return;
    }

    // Stage 3: Preparation
    const filtersObj = getFilters(tab);
    let filteredIdx;
    if (CONFIG.filtersEnabled && Object.keys(filtersObj).length > 0) {
      filteredIdx = applyFilters(rows, filtersObj);
    } else {
      filteredIdx = new Array(rows.length);
      for (let i = 0; i < rows.length; i++) filteredIdx[i] = i;
    }
    const countAfterFilters = filteredIdx.length;

    // Apply global search to calculate matching rows and column counts
    filteredIdx = applyGlobalSearch(filteredIdx, tab, searchQ, rows, isOrig, headers);

    const counts = isOrig ? state.originalMatchedColumnCounts : state.resultMatchedColumnCounts;
    const unselected = isOrig ? state.originalUnselectedColumns : state.resultUnselectedColumns;

    const selectedCols = [];
    for (let h of headers) {
      const k = colKey(h, isOrig);
      if (counts.has(k) && !unselected.has(k)) {
        selectedCols.push(k);
      }
    }

    const cleanSearch = searchQ.trim();
    const searchRegex = new RegExp(escapeRegExp(cleanSearch), 'gi');

    console.log('[PsCalc Replace] Stage 3 Preparation:', {
      totalSourceRows: rows.length,
      rowsAfterFilters: countAfterFilters,
      rowsAfterGlobalSearch: filteredIdx.length,
      selectedChipColumns: selectedCols,
      selectedChipColumnsCount: selectedCols.length,
      regex: searchRegex.toString(),
      wholeCell: isWholeCell
    });

    if (selectedCols.length === 0) {
      const reason = 'Не выбрана ни одна chip-колонка поиска (все сняты)';
      console.warn('[PsCalc Replace] stop:', reason);
      if (window.showError) window.showError(reason);
      return;
    }

    if (filteredIdx.length === 0) {
      const reason = 'Нет совпадений для текущего поискового запроса';
      console.warn('[PsCalc Replace] stop:', reason);
      if (window.showError) window.showError(reason);
      return;
    }

    // Stage 4: Execution
    let foundCellsCount = 0;
    let changedCellsCount = 0;
    let totalOccurrencesCount = 0;
    const sampleReplacements = [];
    const replacedSet = isOrig ? state.originalReplacedCells : state.resultReplacedCells;
    replacedSet.clear();

    for (let i = 0; i < filteredIdx.length; i++) {
      const rowIdx = filteredIdx[i];
      const row = rows[rowIdx];

      for (let k of selectedCols) {
        let val = row[k];
        if (val === null || val === undefined) val = '';
        val = String(val);

        const matches = val.match(searchRegex);
        if (matches && matches.length > 0) {
          foundCellsCount++;
          totalOccurrencesCount += matches.length;
          
          let newVal;
          if (isWholeCell) {
            newVal = replaceText;
          } else {
            newVal = val.replace(searchRegex, () => replaceText);
          }
          
          if (sampleReplacements.length < 3) {
            sampleReplacements.push({
              rowIdx: rowIdx,
              column: k,
              was: val,
              became: newVal
            });
          }

          row[k] = newVal;
          changedCellsCount++;
          replacedSet.add(rowIdx + '-' + k);
        }
      }
    }

    console.log('[PsCalc Replace] Stage 4 Execution:', {
      foundMatchingCells: foundCellsCount,
      changedCells: changedCellsCount,
      totalOccurrencesReplaced: totalOccurrencesCount,
      first3Replacements: sampleReplacements.map(s => `строка ${s.rowIdx + 1}, колонка ${s.column}: "${s.was}" → "${s.became}"`)
    });

    if (changedCellsCount === 0) {
      const reason = 'В выбранных ячейках подстрока для замены не найдена';
      console.warn('[PsCalc Replace] stop:', reason);
      if (window.showError) window.showError(reason);
      return;
    }

    // Stage 5: Completion
    if (isOrig) {
      state.originalSearchIndex = null;
      AppState.resultRows = [];
      AppState.resultReady = false;
      state.resultReplacedCells.clear();

      const tabBtnResult = document.getElementById('tab-btn-result');
      if (tabBtnResult) {
        tabBtnResult.disabled = true;
        const cnt = tabBtnResult.querySelector('.tab-count');
        if (cnt) cnt.textContent = '';
      }

      const downloadBar = document.getElementById('download-bar');
      if (downloadBar) downloadBar.style.display = 'none';

      if (window.showError) {
        window.showError('Исходные данные изменены. Выполните расчёт повторно.');
      }
    } else {
      state.resultSearchIndex = null;
    }

    if (gsInput) {
      gsInput.value = replaceText;
    }

    if (isOrig) {
      state.originalSearch = replaceText;
      state.originalCountsQuery = replaceText ? replaceText.trim().toLowerCase() : '';
      state.originalReplace = '';
    } else {
      state.resultSearch = replaceText;
      state.resultCountsQuery = replaceText ? replaceText.trim().toLowerCase() : '';
      state.resultReplace = '';
    }

    if (gsReplaceInput) {
      gsReplaceInput.value = '';
    }

    doGlobalSearch(true, true);

    const statusMsg = `Замена выполнена: изменено ячеек: ${changedCellsCount}`;
    if (window.showStatus) {
      window.showStatus(statusMsg, 'done');
    }

    console.log('[PsCalc Replace] Stage 5 Completion:', {
      searchIndexCleared: true,
      newSearchQuery: replaceText,
      reSearchTriggered: true,
      result: 'success',
      statusMsg: statusMsg
    });
  }

  function renderResult() {
    state.resultSearchIndex = null;
    const cont = getContainer('result');
    renderTable('result', cont);
  }

  function renderOriginal() {
    state.originalSearchIndex = null;
    const cont = getContainer('original');
    renderTable('original', cont);
  }

  function scrollToRight(tab) {
    const c = getContainer(tab);
    if (!c) return;
    const w = c.querySelector('.vt-body-wrap') || c.querySelector('.table-scroll-wrapper');
    if (w) w.scrollLeft = w.scrollWidth;
  }

  return {
    render:           renderResult,
    renderResult:     renderResult,
    renderOriginal:   renderOriginal,
    renderAll,
    resetResultFilters,
    resetAllFilters,
    clearAll,
    scrollToTop,
    scrollToRight,
    onTabSwitch:      updateSearchUI
  };

})();

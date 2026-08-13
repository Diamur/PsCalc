'use strict';

/**
 * App — UI-оркестратор PsCalc.
 *
 * Управляет:
 *   - параметрами расчёта (CONFIG)
 *   - загрузкой CSV (drag&drop / click)
 *   - конструктором условий (ConditionUI)
 *   - вкладками предпросмотра (Оригинальная / Результат)
 *   - запуском расчёта (чанковая обработка)
 *   - скачиванием Excel
 */

// ================================================================
// СОСТОЯНИЕ ПРИЛОЖЕНИЯ
// ================================================================

const AppState = {
  parsedRows:  [],      // Исходные строки CSV (неизменны)
  csvHeaders:  [],      // Заголовки CSV в исходном порядке
  resultRows:  [],      // Итоговые строки после расчёта
  fileName:    '',
  parseErrors: 0,
  activeTab:   'original',   // 'original' | 'result'
  resultReady: false,        // true после выполнения расчёта
};

// ================================================================
// DOM-ЭЛЕМЕНТЫ
// ================================================================

let els = {};

function cacheEls() {
  els = {
    // Drop zone
    dropZone:   document.getElementById('drop-zone'),
    fileInput:  document.getElementById('file-input'),

    // Status / error
    statusBar:  document.getElementById('status-bar'),
    statusText: document.getElementById('status-text'),
    errorMsg:   document.getElementById('error-message'),
    errorText:  document.getElementById('error-text'),

    // File info section
    fileInfoSection:   document.getElementById('file-info'),
    infoFileName:      document.getElementById('info-file-name'),
    infoTotalRows:     document.getElementById('info-total-rows'),
    infoParseErrors:   document.getElementById('info-parse-errors'),
    infoProcessed:     document.getElementById('info-processed-rows'),
    btnCalculate:      document.getElementById('btn-calculate'),

    // Conditions section
    conditionsSection: document.getElementById('conditions-section'),

    // Preview section (tabs)
    previewSection:   document.getElementById('preview-section'),
    tabBtnOriginal:   document.getElementById('tab-btn-original'),
    tabBtnResult:     document.getElementById('tab-btn-result'),
    tabCountOriginal: document.getElementById('tab-count-original'),
    tabCountResult:   document.getElementById('tab-count-result'),
    tabPanelOriginal: document.getElementById('tab-panel-original'),
    tabPanelResult:   document.getElementById('tab-panel-result'),
    originalContainer: document.getElementById('original-preview-container'),
    resultContainer:   document.getElementById('result-preview-container'),

    // Download
    btnDownload: document.getElementById('btn-download'),
    downloadBar: document.getElementById('download-bar'),
  };
}

// ================================================================
// ПАРАМЕТРЫ РАСЧЁТА
// ================================================================

function initParams() {
  const warehouseInput = document.getElementById('param-warehouse');
  const clientSelect   = document.getElementById('param-client-source');
  const manualGroup    = document.getElementById('param-client-manual-group');
  const manualInput    = document.getElementById('param-client-manual');

  if (warehouseInput) {
    warehouseInput.value = CONFIG.warehouseName;
    warehouseInput.addEventListener('input', () => {
      CONFIG.warehouseName = warehouseInput.value.trim();
    });
  }

  if (clientSelect) {
    clientSelect.value = CONFIG.clientSource;
    clientSelect.addEventListener('change', () => {
      CONFIG.clientSource = clientSelect.value;
      if (manualGroup) {
        manualGroup.classList.toggle('hidden', CONFIG.clientSource !== 'manual');
      }
    });
  }

  if (manualInput) {
    manualInput.value = CONFIG.clientManualValue;
    manualInput.addEventListener('input', () => {
      CONFIG.clientManualValue = manualInput.value.trim();
    });
  }

  const limitInput = document.getElementById('param-limit');
  const showAllCheck = document.getElementById('param-show-all');
  const filtersCheck = document.getElementById('param-filters-enabled');

  if (limitInput) {
    limitInput.value = CONFIG.limit;
    limitInput.disabled = CONFIG.showAll;
    limitInput.addEventListener('change', () => {
      let val = parseInt(limitInput.value, 10);
      if (isNaN(val) || val < 1) val = 200;
      limitInput.value = val;
      CONFIG.limit = val;
      if (!CONFIG.showAll && AppState.parsedRows.length > 0) {
        TableController.renderAll();
      }
    });
  }

  if (showAllCheck) {
    showAllCheck.checked = CONFIG.showAll;
    const labelSpan = showAllCheck.nextElementSibling || (showAllCheck.parentElement && showAllCheck.parentElement.querySelector('span'));
    if (labelSpan) {
      labelSpan.textContent = 'Все строки (быстрая прокрутка)';
    }
    showAllCheck.addEventListener('change', () => {
      CONFIG.showAll = showAllCheck.checked;
      if (limitInput) limitInput.disabled = CONFIG.showAll;
      if (AppState.parsedRows.length > 0) {
        TableController.renderAll();
      }
    });
  }

  if (filtersCheck) {
    filtersCheck.checked = CONFIG.filtersEnabled;
    filtersCheck.addEventListener('change', () => {
      CONFIG.filtersEnabled = filtersCheck.checked;
      if (!CONFIG.filtersEnabled) {
        TableController.resetAllFilters();
      } else {
        if (AppState.parsedRows.length > 0) {
          TableController.renderAll();
        }
      }
    });
  }
}

// ================================================================
// ВКЛАДКИ
// ================================================================

function switchTab(tabName) {
  AppState.activeTab = tabName;

  const isOriginal = tabName === 'original';

  els.tabPanelOriginal.style.display = isOriginal ? '' : 'none';
  els.tabPanelResult.style.display   = isOriginal ? 'none' : '';

  els.tabBtnOriginal.classList.toggle('tab-btn-active', isOriginal);
  els.tabBtnResult.classList.toggle('tab-btn-active', !isOriginal);

  if (window.TableController && typeof TableController.onTabSwitch === 'function') {
    TableController.onTabSwitch(tabName);
  }

  if (AppState.parsedRows.length > 0) {
    if (isOriginal) {
      if (window.TableController && typeof TableController.renderOriginal === 'function') {
        TableController.renderOriginal();
      }
    } else if (AppState.resultReady) {
      if (window.TableController && typeof TableController.renderResult === 'function') {
        TableController.renderResult();
      } else if (window.TableController && typeof TableController.render === 'function') {
        TableController.render();
      }
    }
  }
}

window.switchTab = switchTab;

function initTabs() {
  els.tabBtnOriginal.addEventListener('click', () => switchTab('original'));
  els.tabBtnResult.addEventListener('click', () => {
    if (AppState.resultReady) {
      switchTab('result');
    }
  });
}

// ================================================================
// STATUS / ERROR
// ================================================================

function showStatus(text, type) {
  els.statusBar.className = 'status-bar status-' + (type || 'idle');
  els.statusBar.style.display = 'flex';
  els.statusText.textContent = text;
}

function hideStatus() {
  els.statusBar.style.display = 'none';
}

function showError(text) {
  els.errorMsg.style.display = 'flex';
  els.errorText.textContent = text;
}

function hideError() {
  els.errorMsg.style.display = 'none';
}

// ================================================================
// DRAG & DROP / ЗАГРУЗКА ФАЙЛА
// ================================================================

function initDropZone() {
  const dz = els.dropZone;
  const fi = els.fileInput;

  dz.addEventListener('click', () => fi.click());

  dz.addEventListener('dragover', (e) => {
    e.preventDefault();
    dz.classList.add('drop-zone-over');
  });

  dz.addEventListener('dragleave', () => dz.classList.remove('drop-zone-over'));

  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('drop-zone-over');
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  fi.addEventListener('change', () => {
    if (fi.files[0]) handleFile(fi.files[0]);
    fi.value = '';
  });
}

function handleFile(file) {
  hideError();
  resetResultState();

  AppState.fileName = file.name;

  showStatus('Чтение файла...', 'parsing');

  CsvParser.parseFile(file, {
    onProgress: (processed, total) => {
      showStatus(`Парсинг: обработано ${processed.toLocaleString('ru-RU')} из ${total.toLocaleString('ru-RU')} строк…`, 'parsing');
    }
  })
  .then(result => {
    onParseDone(result);
  })
  .catch(err => {
    showError('Ошибка парсинга CSV: ' + err.message);
    hideStatus();
  });
}

function onParseDone(result) {
  let emptyCounter = 0;
  const processedHeaders = (result.headers || []).map(h => {
    const str = String(h || '').trim();
    if (str !== '') return str;
    emptyCounter++;
    return emptyCounter === 1 ? '(без названия)' : `(без названия) ${emptyCounter}`;
  });

  AppState.parsedRows  = result.rows;
  AppState.csvHeaders  = processedHeaders;
  AppState.parseErrors = result.errors;

  console.log('[PsCalc CSV]', AppState.csvHeaders);

  if (typeof ColumnMappingUI !== 'undefined') {
    ColumnMappingUI.setHeaders(AppState.csvHeaders);
    ColumnMappingUI.render();
  } else {
    console.error('[PsCalc Columns] ColumnMappingUI is unavailable');
  }

  // Обновляем блок информации о файле
  els.infoFileName.textContent    = AppState.fileName;
  els.infoTotalRows.textContent   = result.rows.length.toLocaleString('ru-RU');
  els.infoParseErrors.textContent = result.errors;
  els.infoProcessed.textContent   = '—';

  // Показываем секции
  els.fileInfoSection.style.display   = '';
  els.conditionsSection.style.display = '';
  els.previewSection.style.display    = '';

  // Передаём заголовки в конструктор условий
  ConditionUI.setHeaders(processedHeaders);

  // Сбрасываем фильтры при загрузке нового файла
  TableController.clearAll();

  // Рендерим оригинальную таблицу и переключаем на неё
  TableController.renderOriginal();

  // Переключаем на вкладку "Оригинальная"
  switchTab('original');

  showStatus(
    `Файл загружен: ${result.rows.length.toLocaleString('ru-RU')} строк. ` +
    `Настройте условия и нажмите «Выполнить расчёт».`,
    'ready'
  );
}

function resetResultState() {
  AppState.resultRows  = [];
  AppState.resultReady = false;

  // Сбрасываем вкладку результата
  els.tabBtnResult.disabled = true;
  els.tabBtnResult.classList.remove('tab-btn-active');
  if (els.downloadBar) els.downloadBar.style.display = 'none';
  TableController.resetResultFilters();
}

// ================================================================
// РАСЧЁТ
// ================================================================

function handleCalculate() {
  if (!AppState.parsedRows.length) {
    showError('Сначала загрузите CSV-файл.');
    return;
  }

  hideError();
  hideStatus();

  if (window.ColumnMappingUI && typeof window.ColumnMappingUI.clearColumnsCache === 'function') {
    window.ColumnMappingUI.clearColumnsCache();
  }

  // Снимок параметров и условий на момент запуска расчёта
  const params     = {
    warehouseName:     CONFIG.warehouseName,
    clientSource:      CONFIG.clientSource,
    clientManualValue: CONFIG.clientManualValue,
  };
  const conditions = ConditionUI.getConditions(); // текущий порядок и настройки
  if (window.ConditionEngine && typeof window.ConditionEngine.resetStats === 'function') {
    window.ConditionEngine.resetStats(conditions);
  } else {
    conditions.forEach(c => { c._deletedCount = 0; });
  }

  const totalRows  = AppState.parsedRows.length;
  const chunkSize  = CONFIG.chunkSize;
  const result     = [];
  let processed    = 0;

  els.infoProcessed.textContent = '0';
  showStatus('Выполняется расчёт…', 'processing');
  els.btnCalculate.disabled = true;

  function processChunk() {
    try {
      const end = Math.min(processed + chunkSize, totalRows);

      for (let i = processed; i < end; i++) {
        const row = transformRow(AppState.parsedRows[i], params, conditions);
        if (row !== null && row !== undefined) {
          result.push(row);
        }
      }
      processed = end;
      els.infoProcessed.textContent = processed.toLocaleString('ru-RU');

      if (processed < totalRows) {
        showStatus(
          `Расчёт: ${processed.toLocaleString('ru-RU')} / ${totalRows.toLocaleString('ru-RU')} строк…`,
          'processing'
        );
        setTimeout(processChunk, 0);
      } else {
        onCalculateDone(result);
      }
    } catch (err) {
      console.error('[PsCalc] Ошибка во время расчёта:', err);
      showError('Ошибка расчёта: ' + err.message);
      hideStatus();
      els.btnCalculate.disabled = false;
    }
  }

  setTimeout(processChunk, 0);
}

function onCalculateDone(result) {
  AppState.resultRows  = result;
  AppState.resultReady = true;

  // Сбрасываем фильтры результата при новом расчете
  TableController.resetResultFilters();

  // Рендерим результат
  TableController.render();

  // Включаем вкладку результата и переключаем
  els.tabBtnResult.disabled = false;
  switchTab('result');

  // Автоматически сворачиваем блоки в левой панели
  if (window.CollapsibleController) {
    window.CollapsibleController.collapse('upload');
    window.CollapsibleController.collapse('fileinfo');
  }

  // Закрываем правую панель
  if (window.DrawerController) {
    window.DrawerController.close('right');
  }

  // Показываем кнопку скачивания
  if (els.downloadBar) els.downloadBar.style.display = '';

  els.btnCalculate.disabled = false;

  const conditions = ConditionUI.getConditions();
  const deleteReports = [];
  conditions.forEach((cond, idx) => {
    if (cond.enabled !== false && (cond.operation === 'deleteRow' || (cond._deletedCount && cond._deletedCount > 0))) {
      const count = cond._deletedCount || 0;
      const msg = `Условие ${idx + 1}: удалено ${count} строк`;
      deleteReports.push(msg);
      console.log(`[PsCalc] ${msg}`);
    }
  });

  let statusMsg = `Расчёт завершён. Итоговых строк: ${result.length.toLocaleString('ru-RU')}.`;
  if (deleteReports.length > 0) {
    statusMsg += ` (${deleteReports.join('; ')})`;
  }

  showStatus(statusMsg, 'done');
}

// ================================================================
// ЭКСПОРТ В EXCEL
// ================================================================

function handleDownload(event) {
  if (event && event.preventDefault) {
    event.preventDefault();
  }

  if (!AppState.resultRows || !AppState.resultRows.length) {
    showError('Сначала выполните расчёт.');
    return;
  }

  const exportColumns = ColumnMappingUI.getExportColumns();

  console.table(exportColumns);
  console.log('[PsCalc Export] enabled columns:', exportColumns.length);

  if (!exportColumns || !exportColumns.length) {
    showError('Выберите хотя бы одну колонку для выгрузки Excel');
    return;
  }

  try {
    hideError();
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    const fileName = `PsCalc_Результат_${yyyy}-${mm}-${dd}_${hh}-${min}.xlsx`;

    Exporter.exportToXlsx(AppState.resultRows, fileName, exportColumns);
    showStatus(`Файл "${fileName}" скачан.`, 'done');
  } catch (err) {
    showError('Ошибка при создании Excel: ' + err.message);
  }
}

// ================================================================
// ИНИЦИАЛИЗАЦИЯ
// ================================================================

function init() {
  cacheEls();
  initParams();
  initDropZone();
  initTabs();

  // Панель сопоставления колонок
  if (window.ColumnMappingUI) ColumnMappingUI.init();

  // Конструктор условий
  ConditionUI.init(() => {
    if (AppState.resultReady) {
      AppState.resultReady = false;
      showStatus('Условия изменены — нажмите «Выполнить расчёт».', 'ready');
    }
  });

  // Кнопки
  els.btnCalculate.addEventListener('click', handleCalculate);
  if (els.btnDownload) {
    els.btnDownload.addEventListener('click', handleDownload);
  }
}

document.addEventListener('DOMContentLoaded', init);

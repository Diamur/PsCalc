'use strict';

/**
 * Preview — модуль предпросмотра данных.
 *
 * Два режима:
 *   render(rows, container)                    — итоговая таблица (фиксированные OUTPUT_COLUMNS)
 *   renderOriginal(rows, headers, container)   — исходная таблица CSV (динамические колонки)
 *
 * Оба режима показывают не более CONFIG.previewRowCount строк.
 * Полный массив данных хранится в AppState — в DOM только предпросмотр.
 */
const Preview = (() => {

  // ——— Вспомогательная функция ———

  function escHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function formatNum(val) {
    if (val === null || val === undefined || val === '') return '';
    const n = Number(val);
    return isNaN(n) ? String(val) : n.toLocaleString('ru-RU');
  }

  // Числовые поля итоговой таблицы
  const NUMERIC_KEYS = new Set(['qty', 'price', 'sum', 'availableQty', 'weekNum']);

  // ——— Строка счётчика ———

  function buildCountInfo(shown, total) {
    const p = document.createElement('p');
    p.className = 'preview-info';
    if (total > shown) {
      p.innerHTML =
        `Предпросмотр: <strong>${shown.toLocaleString('ru-RU')}</strong> из ` +
        `<strong>${total.toLocaleString('ru-RU')}</strong> строк ` +
        `<span class="preview-note">(в Excel будут все ${total.toLocaleString('ru-RU')})</span>`;
    } else {
      p.innerHTML = `Предпросмотр: <strong>${shown.toLocaleString('ru-RU')}</strong> строк`;
    }
    return p;
  }

  // ================================================================
  // ИТОГОВАЯ ТАБЛИЦА (OUTPUT_COLUMNS, фиксированная структура)
  // ================================================================

  /**
   * Рендерит предпросмотр итоговой таблицы расчёта.
   *
   * @param {Object[]} rows      — полный массив итоговых строк
   * @param {Element}  container — DOM-элемент для вставки
   */
  function render(rows, container) {
    container.innerHTML = '';

    if (!rows || rows.length === 0) {
      container.innerHTML = '<p class="empty-state">Нет данных для отображения.</p>';
      return;
    }

    const previewRows = rows.slice(0, CONFIG.previewRowCount);
    container.appendChild(buildCountInfo(previewRows.length, rows.length));

    const cols = (typeof ColumnMappingUI !== 'undefined' && typeof ColumnMappingUI.getAllResultColumns === 'function')
      ? ColumnMappingUI.getAllResultColumns()
      : ((typeof ColumnMappingUI !== 'undefined' && typeof ColumnMappingUI.getOutputCols === 'function')
        ? ColumnMappingUI.getOutputCols()
        : OUTPUT_COLUMNS);

    // Заголовки из getOutputCols
    const theadCells = cols.map(col =>
      `<th>${escHtml(col.label)}</th>`
    ).join('');

    // Строки
    const tbodyRows = previewRows.map(row => {
      const cells = cols.map(col => {
        const val = row[col.key];
        const display = NUMERIC_KEYS.has(col.key) ? formatNum(val) : escHtml(val);
        return `<td>${display}</td>`;
      }).join('');
      return `<tr>${cells}</tr>`;
    }).join('');

    const wrapper = document.createElement('div');
    wrapper.className = 'table-scroll-wrapper';
    wrapper.innerHTML = `
      <table class="preview-table">
        <thead><tr>${theadCells}</tr></thead>
        <tbody>${tbodyRows}</tbody>
      </table>`;
    container.appendChild(wrapper);
  }

  // ================================================================
  // ОРИГИНАЛЬНАЯ ТАБЛИЦА (динамические заголовки из CSV)
  // ================================================================

  /**
   * Рендерит предпросмотр исходных данных CSV без каких-либо преобразований.
   * Колонки берутся из заголовков CSV — порядок сохраняется.
   *
   * @param {Object[]} rows      — полный массив исходных строк (из csvParser)
   * @param {string[]} headers   — заголовки CSV в исходном порядке
   * @param {Element}  container — DOM-элемент для вставки
   */
  function renderOriginal(rows, headers, container) {
    container.innerHTML = '';

    if (!rows || rows.length === 0 || !headers || headers.length === 0) {
      container.innerHTML = '<p class="empty-state">Нет данных для отображения.</p>';
      return;
    }

    const previewRows = rows.slice(0, CONFIG.previewRowCount);
    container.appendChild(buildCountInfo(previewRows.length, rows.length));

    const theadCells = headers.map(h => `<th>${escHtml(h)}</th>`).join('');

    const tbodyRows = previewRows.map(row => {
      const cells = headers.map(h => {
        const val = row[h];
        return `<td>${escHtml(val !== undefined ? String(val) : '')}</td>`;
      }).join('');
      return `<tr>${cells}</tr>`;
    }).join('');

    const wrapper = document.createElement('div');
    wrapper.className = 'table-scroll-wrapper';
    wrapper.innerHTML = `
      <table class="preview-table">
        <thead><tr>${theadCells}</tr></thead>
        <tbody>${tbodyRows}</tbody>
      </table>`;
    container.appendChild(wrapper);
  }

  return { render, renderOriginal };
})();

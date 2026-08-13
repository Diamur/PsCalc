'use strict';

/**
 * Exporter — генерация и скачивание .xlsx файла через SheetJS.
 *
 * Особенности:
 *   - Использует aoa_to_sheet (Array of Arrays) — быстрее JSON-подхода
 *   - Текстовый формат (@) для: Артикул, Ячейка, Номер SSCC
 *   - Числовой формат для: Количество, Доступное количество, Цена, Сумма
 *   - Строгий порядок колонок по OUTPUT_COLUMNS
 *   - SSCC гарантированно остаётся строкой (не экспонента)
 */
const Exporter = (() => {

  /** Ключи колонок, которые должны иметь текстовый формат в Excel */
  const TEXT_KEYS = new Set(['article', 'cell', 'sscc']);

  /** Ключи колонок, которые должны иметь числовой формат в Excel */
  const NUMBER_KEYS = new Set(['qty', 'price', 'sum', 'availableQty']);

  /**
   * Экспортирует массив итоговых строк в .xlsx и инициирует скачивание.
   *
   * @param {Array<Object>} rows          — полный массив итоговых строк
   * @param {string}        filename      — имя входного CSV
   * @param {Array<Object>} exportColumns — массив выбранных колонок для экспорта
   */
  function exportToXlsx(rows, filename, exportColumns) {
    if (!rows || rows.length === 0) {
      alert('Нет данных для экспорта. Выполните расчёт.');
      return;
    }

    const headers = exportColumns.map(col => col.label);
    const data = rows.map(row => exportColumns.map(col => row[col.key] ?? ''));

    console.log('[PsCalc Export] headers:', headers);

    const aoa = [headers, ...data];
    const ws = XLSX.utils.aoa_to_sheet(aoa);

    // ——— Применяем форматы к каждой ячейке данных ———
    exportColumns.forEach((col, colIdx) => {
      const colLetter = indexToColLetter(colIdx);

      if (TEXT_KEYS.has(col.key)) {
        // Текстовый формат: SheetJS тип 's', формат '@'
        for (let rowIdx = 1; rowIdx <= rows.length; rowIdx++) {
          const cellRef = `${colLetter}${rowIdx + 1}`;
          if (!ws[cellRef]) {
            // Создаём ячейку если её нет (пустая строка)
            ws[cellRef] = { t: 's', v: '', z: '@' };
          } else {
            ws[cellRef].t = 's';
            ws[cellRef].z = '@';
          }
        }
      } else if (NUMBER_KEYS.has(col.key)) {
        // Числовой формат
        for (let rowIdx = 1; rowIdx <= rows.length; rowIdx++) {
          const cellRef = `${colLetter}${rowIdx + 1}`;
          if (ws[cellRef]) {
            ws[cellRef].t = 'n';
          }
        }
      }
    });

    // ——— Ширина колонок ———
    ws['!cols'] = exportColumns.map(col => ({
      wch: Math.max((col.label || '').length + 2, 14),
    }));

    // ——— Создаём книгу и скачиваем ———
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Результат');

    const safeFilename = normalizeFilename(filename);
    XLSX.writeFile(wb, safeFilename);
  }

  function normalizeFilename(filename) {
    const fallback = 'PsCalc_result.xlsx';

    if (typeof filename !== 'string' || !filename.trim()) {
      return fallback;
    }

    let safeName = filename
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');

    if (!safeName.toLowerCase().endsWith('.xlsx')) {
      safeName += '.xlsx';
    }

    return safeName;
  }

  /**
   * Преобразует 0-based индекс колонки в буквенное обозначение Excel.
   * 0→A, 1→B, ..., 25→Z, 26→AA, ...
   *
   * @param {number} idx
   * @returns {string}
   */
  function indexToColLetter(idx) {
    let letter = '';
    let n = idx;
    do {
      letter = String.fromCharCode(65 + (n % 26)) + letter;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return letter;
  }

  return { exportToXlsx };
})();

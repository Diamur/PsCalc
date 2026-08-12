'use strict';

/**
 * Normalizer — нормализация входных данных CSV.
 *
 * Отвечает за:
 *   - снятие UTF-8 BOM
 *   - определение разделителя CSV
 *   - нормализацию числовых значений (запятая/точка)
 *   - нормализацию заголовков колонок
 */
const Normalizer = (() => {

  /**
   * Снимает UTF-8 BOM (Byte Order Mark) если присутствует.
   * BOM = U+FEFF, часто добавляется Excel при экспорте в CSV.
   *
   * @param {string} str
   * @returns {string}
   */
  function stripBOM(str) {
    return str.charCodeAt(0) === 0xFEFF ? str.slice(1) : str;
  }

  /**
   * Определяет разделитель CSV по первой строке файла.
   * Возвращает ';' или ','.
   * При равном количестве предпочитает ';' (типично для русской локали Excel).
   *
   * @param {string} firstLine — первая строка CSV (строка заголовков)
   * @returns {';'|','}
   */
  function detectDelimiter(firstLine) {
    const semicolonCount = (firstLine.match(/;/g) || []).length;
    const commaCount     = (firstLine.match(/,/g) || []).length;
    return semicolonCount >= commaCount ? ';' : ',';
  }

  /**
   * Парсит числовое значение из строки.
   * Поддерживает форматы:
   *   '1234.56'   — точка как десятичный разделитель
   *   '1234,56'   — запятая как десятичный разделитель
   *   '1.234,56'  — точка разделитель тысяч, запятая десятичная
   *   '1 234,56'  — пробел разделитель тысяч
   *
   * @param {*} value
   * @returns {number} — NaN если не удалось распознать
   */
  function parseNumber(value) {
    if (value === null || value === undefined) return NaN;
    const str = String(value).trim();
    if (str === '' || str === '-') return NaN;

    // Убираем пробелы как разделители тысяч
    const cleaned = str.replace(/\s/g, '');

    // Оба символа присутствуют — определяем роль каждого
    if (cleaned.includes(',') && cleaned.includes('.')) {
      const lastComma = cleaned.lastIndexOf(',');
      const lastDot   = cleaned.lastIndexOf('.');
      if (lastComma > lastDot) {
        // Формат: 1.234,56 → точка = тысячи, запятая = десятичный
        return parseFloat(cleaned.replace(/\./g, '').replace(',', '.'));
      } else {
        // Формат: 1,234.56 → запятая = тысячи, точка = десятичный
        return parseFloat(cleaned.replace(/,/g, ''));
      }
    }

    // Только запятая — десятичный разделитель
    if (cleaned.includes(',')) {
      return parseFloat(cleaned.replace(',', '.'));
    }

    // Только точка или целое число
    return parseFloat(cleaned);
  }

  /**
   * Нормализует заголовок колонки для маппинга.
   * Снимает пробелы с обоих концов.
   *
   * @param {string} header
   * @returns {string}
   */
  function normalizeHeader(header) {
    return String(header).trim();
  }

  return { stripBOM, detectDelimiter, parseNumber, normalizeHeader };
})();

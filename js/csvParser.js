'use strict';

/**
 * CsvParser — загрузка и парсинг CSV-файла.
 *
 * Возможности:
 *   - Снятие UTF-8 BOM
 *   - Автоопределение разделителя (';' или ',')
 *   - Поддержка кавычек (quoted fields, включая вложенные кавычки "")
 *   - Чанковая обработка — UI не блокируется
 *   - Проверка наличия обязательных колонок с понятным сообщением об ошибке
 *   - Коллбэк прогресса для обновления индикатора
 */
const CsvParser = (() => {

  /**
   * Список обязательных входных колонок.
   * Если хотя бы одна отсутствует — parseFile() отклоняет промис с описанием.
   */
  const REQUIRED_COLUMNS = [
    'Дата',
    'Товар',
    'Ячейка',
    'Номер SSCC',
    'Количество',
    'Доступное количество',
    'Цена',
  ];

  /**
   * Разбирает одну строку CSV с учётом кавычек.
   * Поддерживает экранирование "" (двойная кавычка внутри поля).
   *
   * @param {string} line      — строка CSV
   * @param {string} delimiter — разделитель (';' или ',')
   * @returns {string[]}       — массив значений полей
   */
  function parseLine(line, delimiter) {
    const result = [];
    let current  = '';
    let inQuotes = false;
    const len = line.length;

    for (let i = 0; i < len; i++) {
      const ch = line[i];

      if (ch === '"') {
        if (inQuotes && i + 1 < len && line[i + 1] === '"') {
          // Экранированная кавычка внутри поля
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        result.push(current);
        current = '';
      } else {
        current += ch;
      }
    }

    result.push(current);
    return result;
  }

  /**
   * Парсит CSV-файл в массив объектов.
   *
   * @param {File}   file               — объект File из input[type=file]
   * @param {Object} [options]
   * @param {Function} [options.onProgress] — (processed: number, total: number) => void
   * @returns {Promise<{rows: Object[], errors: number, headers: string[], delimiter: string}>}
   */
  function parseFile(file, options = {}) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onerror = () => reject(new Error('Ошибка чтения файла. Проверьте доступность файла.'));

      reader.onload = (e) => {
        let text;
        try {
          text = e.target.result;
          text = Normalizer.stripBOM(text);
        } catch (err) {
          reject(new Error('Не удалось прочитать содержимое файла: ' + err.message));
          return;
        }

        // Разбиваем на строки (поддержка \r\n и \n)
        const lines = text.split(/\r?\n/);

        if (lines.length < 1 || lines[0].trim() === '') {
          reject(new Error('CSV файл пуст.'));
          return;
        }

        // Автоопределение разделителя
        const delimiter = Normalizer.detectDelimiter(lines[0]);

        // Парсим заголовки
        const rawHeaders = parseLine(lines[0], delimiter);
        let emptyHeaderCounter = 0;
        const headers = rawHeaders.map(rawH => {
          const norm = Normalizer.normalizeHeader(rawH);
          if (norm !== '') return norm;
          emptyHeaderCounter++;
          return emptyHeaderCounter === 1 ? '(без названия)' : `(без названия) ${emptyHeaderCounter}`;
        });

        if (headers.length === 0 || (headers.length === 1 && headers[0] === '')) {
          reject(new Error('Не удалось прочитать заголовки CSV. Проверьте формат файла.'));
          return;
        }

        // Проверяем обязательные колонки
        const missingColumns = REQUIRED_COLUMNS.filter(col => !headers.includes(col));
        if (missingColumns.length > 0) {
          reject(new Error(
            `CSV не содержит обязательные колонки:\n  • ${missingColumns.join('\n  • ')}\n\n` +
            `Найденные колонки в файле:\n  ${headers.join(', ')}`
          ));
          return;
        }

        // Фильтруем пустые строки данных
        const dataLines = [];
        for (let i = 1; i < lines.length; i++) {
          if (lines[i].trim() !== '') dataLines.push(lines[i]);
        }

        const total     = dataLines.length;
        const chunkSize = CONFIG.chunkSize;
        const rows      = [];
        let   errors    = 0;

        if (total === 0) {
          resolve({ rows: [], errors: 0, headers, delimiter });
          return;
        }

        // Чанковая обработка через setTimeout — освобождаем UI-поток между батчами
        function processChunk(startIdx) {
          const endIdx = Math.min(startIdx + chunkSize, total);

          for (let i = startIdx; i < endIdx; i++) {
            try {
              const fields = parseLine(dataLines[i], delimiter);
              const rowObj = {};
              for (let h = 0; h < headers.length; h++) {
                rowObj[headers[h]] = fields[h] !== undefined ? fields[h] : '';
              }
              rows.push(rowObj);
            } catch (err) {
              errors++;
            }
          }

          if (options.onProgress) {
            options.onProgress(endIdx, total);
          }

          if (endIdx < total) {
            setTimeout(() => processChunk(endIdx), 0);
          } else {
            resolve({ rows, errors, headers, delimiter });
          }
        }

        processChunk(0);
      };

      // Читаем файл как UTF-8 текст
      reader.readAsText(file, 'UTF-8');
    });
  }

  return { parseFile, REQUIRED_COLUMNS };
})();

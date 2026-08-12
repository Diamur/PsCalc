'use strict';

/**
 * ConditionEngine — универсальный движок выполнения условий преобразования.
 *
 * Принцип работы:
 *   1. Создаёт workingRow = копия sourceRow (sourceRow НЕ мутируется никогда).
 *   2. Инициализирует поля итоговой таблицы (OUTPUT_COLUMNS.key) — только те,
 *      которых ещё нет в workingRow, чтобы не перезаписать исходные CSV-поля.
 *   3. Применяет условия СТРОГО по порядку массива.
 *      Каждое условие мутирует workingRow — следующие условия видят его изменения.
 *   4. Возвращает итоговый workingRow.
 *
 * Расширение: добавляйте новые операции через registerOperation(name, fn).
 */
const ConditionEngine = (() => {

  // ================================================================
  // РЕЕСТР ОПЕРАЦИЙ
  // Сигнатура: fn(workingRow, condition) → void
  // ================================================================

  const OPERATIONS = {

    /**
     * 'split' — разбить значение поля по разделителю.
     *
     * condition.parameters:
     *   separator {string}  — разделитель (например " - ")
     *   outputs   {Array}   — массив маппингов:
     *     [{ id, type: 'index'|'rest', index: number, targetField: string }]
     *
     * Логика:
     *   parts = sourceValue.split(separator)
     *
     *   type='index': workingRow[targetField] = parts[index].trim()
     *   type='rest':  workingRow[targetField] = parts.slice(index).join(separator).trim()
     */
    'split': function splitOp(workingRow, condition) {
      const sep     = (condition.parameters && condition.parameters.separator) || '';
      const outputs = (condition.parameters && condition.parameters.outputs)  || [];

      // Читаем исходное значение из workingRow
      // (позволяет условию N+1 использовать результат условия N)
      const raw = workingRow[condition.sourceField];
      const sourceValue = raw !== undefined && raw !== null ? String(raw) : '';

      // Разбиваем. Если разделитель пуст — весь текст в [0]
      const parts = sep.length > 0 ? sourceValue.split(sep) : [sourceValue];

      for (const output of outputs) {
        if (!output.targetField) continue;

        let value = '';

        if (output.type === 'index') {
          // Конкретный элемент по индексу
          const elem = parts[output.index];
          value = elem !== undefined ? String(elem).trim() : '';

        } else if (output.type === 'rest') {
          // Оставшиеся элементы начиная с индекса, объединённые исходным разделителем
          value = parts.slice(output.index).join(sep).trim();
        }

        workingRow[output.targetField] = value;
      }
    },

    // ——— Место для будущих операций ———
    // 'assign':    function(workingRow, cond) { ... },
    // 'concat':    function(workingRow, cond) { ... },
    // 'replace':   function(workingRow, cond) { ... },
    // 'condition': function(workingRow, cond) { ... },  // IF/ELSE
  };

  // ================================================================
  // ПУБЛИЧНОЕ API
  // ================================================================

  /**
   * Регистрирует новую операцию без изменения движка.
   *
   * @param {string}   name — идентификатор операции (например 'assign')
   * @param {Function} fn   — function(workingRow, condition) → void
   */
  function registerOperation(name, fn) {
    OPERATIONS[name] = fn;
  }

  /**
   * Выполняет цепочку условий для одной исходной строки CSV.
   *
   * @param {Object} sourceRow  — исходная строка (НЕ мутируется)
   * @param {Array}  conditions — массив конфигов условий
   * @returns {Object}          — workingRow с результатами
   */
  function execute(sourceRow, conditions) {
    // ——— Создаём рабочую копию. sourceRow остаётся неизменным. ———
    const workingRow = Object.assign({}, sourceRow);

    // Инициализируем целевые поля (OUTPUT_COLUMNS.key).
    // Используем проверку `in`, чтобы не затереть одноимённые CSV-поля.
    // (OUTPUT_COLUMNS ключи — camelCase английские; CSV-поля — русские.
    //  Коллизий нет, но проверка добавляет защиту.)
    for (const col of OUTPUT_COLUMNS) {
      if (!(col.key in workingRow)) {
        workingRow[col.key] = '';
      }
    }

    if (!Array.isArray(conditions)) return workingRow;

    // Применяем условия строго по порядку
    for (const cond of conditions) {
      if (!cond || !cond.operation) continue;

      const op = OPERATIONS[cond.operation];
      if (!op) {
        console.warn(`ConditionEngine: неизвестная операция "${cond.operation}"`);
        continue;
      }

      try {
        op(workingRow, cond);
      } catch (err) {
        // Не ломаем всю строку из-за ошибки в одном условии
        console.error(`ConditionEngine: ошибка в условии "${cond.id}" (${cond.operation}):`, err);
      }
    }

    return workingRow;
  }

  /**
   * Список зарегистрированных операций.
   * @returns {string[]}
   */
  function getOperationNames() {
    return Object.keys(OPERATIONS);
  }

  return { execute, registerOperation, getOperationNames };
})();

// ================================================================
// ВСТРОЕННЫЕ ДОПОЛНИТЕЛЬНЫЕ ОПЕРАЦИИ
// ================================================================

ConditionEngine.registerOperation('compare', function(workingRow, cond) {
  const p = cond.parameters || {};
  if (!p.targetField) return;

  const sourceVal = String(workingRow[cond.sourceField] ?? '').trim();
  const patternVal = String(p.pattern ?? '').trim();
  const cType = p.comparisonType || 'equals';
  const resultVal = p.resultValue !== undefined ? String(p.resultValue) : '';

  let match = false;

  if (cType === 'equals') {
    match = (sourceVal === patternVal);
  } else if (cType === 'contains' || cType === 'notContains') {
    if (patternVal === '') {
      match = (cType === 'contains');
    } else {
      const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      let isRegex = patternVal.includes('*');
      let regexStr = '';
      if (isRegex) {
        regexStr = patternVal.split('*').map(escapeRegex).join('.*');
      } else {
        regexStr = '.*' + escapeRegex(patternVal) + '.*';
      }
      
      try {
        const regex = new RegExp('^' + regexStr + '$');
        match = regex.test(sourceVal);
      } catch(e) {
        // Fallback for invalid regex if something slips through
        match = false; 
      }
      
      if (cType === 'notContains') {
        match = !match;
      }
    }
  }

  if (match) {
    workingRow[p.targetField] = resultVal;
  }
});

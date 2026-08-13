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

  let cachedFieldMap = null;
  let cachedColsRef = null;

  function getFieldMap() {
    const cols = (typeof ColumnMappingUI !== 'undefined' && typeof ColumnMappingUI.getAllResultColumns === 'function')
      ? ColumnMappingUI.getAllResultColumns()
      : (typeof OUTPUT_COLUMNS !== 'undefined' ? OUTPUT_COLUMNS : []);
    
    if (cachedFieldMap && cachedColsRef === cols) {
      return cachedFieldMap;
    }

    cachedColsRef = cols;
    const map = new Map();
    cols.forEach(c => {
      const k = c.key ? String(c.key).trim().toLowerCase() : '';
      const l = c.label ? String(c.label).trim().toLowerCase() : '';
      const related = [];
      if (c.key) related.push(c.key);
      if (c.label && c.label !== c.key) related.push(c.label);
      if (k) map.set(k, related);
      if (l) map.set(l, related);
    });
    cachedFieldMap = map;
    return map;
  }

  function getAllFieldCandidates(workingRow, fieldName) {
    if (!fieldName) return [''];
    const fnStr = String(fieldName).trim();
    const fnLower = fnStr.toLowerCase();

    const candidates = [];
    const addCand = (val) => {
      if (val !== undefined && val !== null) {
        const s = String(val).trim();
        if (!candidates.includes(s)) candidates.push(s);
      }
    };

    addCand(workingRow[fnStr]);

    const fMap = getFieldMap();
    const relatedKeys = fMap.get(fnLower);
    if (relatedKeys) {
      for (let i = 0; i < relatedKeys.length; i++) {
        const rKey = relatedKeys[i];
        addCand(workingRow[rKey]);
        if (workingRow._initial) addCand(workingRow._initial[rKey]);
      }
    }

    if (workingRow._initial) {
      addCand(workingRow._initial[fnStr]);
    }

    if (candidates.length === 0) candidates.push('');

    return candidates;
  }

  function getFieldValue(workingRow, fieldName, preferInitial = false) {
    const cands = getAllFieldCandidates(workingRow, fieldName);
    return cands.length > 0 ? cands[0] : '';
  }

  function setFieldValue(workingRow, fieldName, value) {
    if (!fieldName) return;
    const fnStr = String(fieldName).trim();
    const fnLower = fnStr.toLowerCase();
    workingRow[fnStr] = value;

    const fMap = getFieldMap();
    const relatedKeys = fMap.get(fnLower);
    if (relatedKeys) {
      for (let i = 0; i < relatedKeys.length; i++) {
        workingRow[relatedKeys[i]] = value;
      }
    }
  }

  function evalConditionMatch(workingRow, cond) {
    const p = cond.parameters || {};
    const patternVal = String(p.pattern ?? '').trim();
    const cType = p.comparisonType || 'equals';

    const isRegexInvalid = cond._compiledRegex && !(cond._compiledRegex instanceof RegExp);

    if (cond._cachedPattern !== patternVal || cond._cachedCType !== cType || isRegexInvalid) {
      cond._cachedPattern = patternVal;
      cond._cachedCType = cType;
      cond._compiledRegex = null;

      const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      let regexStr = '';
      if (cType === 'equals') {
        if (patternVal.includes('*')) {
          regexStr = '^' + patternVal.split('*').map(escapeRegex).join('[\\s\\S]*') + '$';
        }
      } else {
        if (patternVal === '') {
          regexStr = '';
        } else if (patternVal.includes('*')) {
          regexStr = '^' + patternVal.split('*').map(escapeRegex).join('[\\s\\S]*') + '$';
        } else {
          regexStr = escapeRegex(patternVal);
        }
      }
      if (regexStr) {
        try {
          cond._compiledRegex = new RegExp(regexStr, 'i');
        } catch(e) {
          cond._compiledRegex = null;
        }
      }
    }

    const candidates = getAllFieldCandidates(workingRow, cond.sourceField);
    let match = false;
    let matchedVal = '';
    const pLower = patternVal.toLowerCase();

    for (let i = 0; i < candidates.length; i++) {
      const srcVal = (candidates[i] !== undefined && candidates[i] !== null) ? String(candidates[i]) : '';
      const sLower = srcVal.toLowerCase();

      if (cType === 'equals') {
        if (cond._compiledRegex) {
          if (cond._compiledRegex.test(srcVal)) { match = true; matchedVal = srcVal; break; }
        } else {
          if (sLower === pLower) { match = true; matchedVal = srcVal; break; }
          if (sLower.startsWith(pLower) && (sLower.length === pLower.length || sLower[pLower.length] === ' ' || sLower[pLower.length] === 'T')) {
            match = true;
            matchedVal = srcVal;
            break;
          }
        }
      } else if (cType === 'contains') {
        if (patternVal === '') { match = true; matchedVal = srcVal; break; }
        if (cond._compiledRegex && cond._compiledRegex.test(srcVal)) { match = true; matchedVal = srcVal; break; }
      } else if (cType === 'notContains') {
        if (patternVal === '') { match = false; break; }
        if (cond._compiledRegex) {
          if (!cond._compiledRegex.test(srcVal)) { match = true; matchedVal = srcVal; break; }
        }
      }
    }

    return { match, matchedVal };
  }

  const OPERATIONS = {

    /**
     * 'split' — разбить значение поля по разделителю.
     */
    'split': function(workingRow, cond) {
      const p = cond.parameters || {};
      const sep = p.separator !== undefined ? p.separator : ' - ';
      const srcVal = getFieldValue(workingRow, cond.sourceField);

      if (!srcVal) return;

      const parts = srcVal.split(sep);
      const outputs = p.outputs || [];

      for (let i = 0; i < outputs.length; i++) {
        const output = outputs[i];
        if (!output.targetField) continue;

        let value = '';
        if (output.type === 'index') {
          value = parts[output.index] !== undefined ? parts[output.index].trim() : '';
        } else if (output.type === 'rest') {
          value = parts.slice(output.index).join(sep).trim();
        }

        setFieldValue(workingRow, output.targetField, value);
      }
    },
    /**
     * 'compare' — подстановка значения по совпадению шаблона.
     */
    'compare': function(workingRow, cond) {
      const p = cond.parameters || {};
      if (!p.targetField) return;

      const { match, matchedVal } = evalConditionMatch(workingRow, cond);

      if (match) {
        let finalVal = p.resultValue !== undefined ? String(p.resultValue) : '';
        if (finalVal.includes('[v]') || finalVal.includes('[V]')) {
          const valToUse = (matchedVal !== undefined && matchedVal !== null) ? matchedVal : getFieldValue(workingRow, cond.sourceField);
          finalVal = finalVal.replace(/\[v\]/gi, () => valToUse);
        }
        setFieldValue(workingRow, p.targetField, finalVal);
      }
    },

    /**
     * 'deleteRow' — удаление строки по совпадению шаблона.
     */
    'deleteRow': function(workingRow, cond) {
      const { match } = evalConditionMatch(workingRow, cond);
      if (match) {
        workingRow._deleted = true;
      }
    },
  };

  function registerOperation(name, fn) {
    OPERATIONS[name] = fn;
  }

  function resetStats(conditions) {
    if (Array.isArray(conditions)) {
      conditions.forEach(cond => {
        cond._deletedCount = 0;
      });
    }
  }

  function execute(sourceRow, conditions) {
    const workingRow = Object.assign({}, sourceRow);
    workingRow._initial = Object.assign({}, sourceRow);

    for (let i = 0; i < OUTPUT_COLUMNS.length; i++) {
      const col = OUTPUT_COLUMNS[i];
      if (!(col.key in workingRow)) {
        workingRow[col.key] = '';
      }
    }

    if (!Array.isArray(conditions)) return workingRow;

    for (let i = 0; i < conditions.length; i++) {
      const cond = conditions[i];
      if (!cond || !cond.operation) continue;
      if (cond.enabled === false) continue;

      const op = OPERATIONS[cond.operation];
      if (!op) continue;

      try {
        op(workingRow, cond);
        if (workingRow._deleted) {
          cond._deletedCount = (cond._deletedCount || 0) + 1;
          return null;
        }
      } catch (err) {
        console.error(`ConditionEngine: ошибка в условии "${cond.id}" (${cond.operation}):`, err);
      }
    }

    return workingRow;
  }

  function getOperationNames() {
    return Object.keys(OPERATIONS);
  }

  return { execute, registerOperation, getOperationNames, getFieldValue, setFieldValue, getAllFieldCandidates, evalConditionMatch, resetStats };
})();

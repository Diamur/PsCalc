'use strict';

/**
 * Rules — оставшиеся автоматические правила (не управляемые через UI-конструктор).
 *
 * Бизнес-логика для полей article, description, stockType, productGroup
 * перенесена в визуальный конструктор условий (conditionEngine.js + conditionUI.js).
 * Здесь остаются только правила, которые не зависят от настройки пользователем.
 */
const Rules = (() => {

  /**
   * Склад
   * Берётся из параметра CONFIG.warehouseName (задаётся пользователем в UI).
   */
  function getWarehouse(row, params) {
    return params.warehouseName || '';
  }

  /**
   * Клиент
   * Источник определяется параметром params.clientSource:
   *   'depositor' — из исходного поля "depositor"
   *   'manual'    — из параметра params.clientManualValue
   */
  function getClient(row, params, clientHeaderName) {
    if (params.clientSource === 'manual') {
      return params.clientManualValue || '';
    }
    const h = clientHeaderName || 'depositor';
    return row[h] !== undefined ? row[h] : (row['depositor'] || row['Клиент'] || '');
  }

  return { getWarehouse, getClient };
})();

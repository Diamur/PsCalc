'use strict';

/**
 * OUTPUT_COLUMNS — жёсткий порядок и метаданные колонок итоговой таблицы.
 *
 * key   — внутренний идентификатор (ключ в объекте результата и в workingRow)
 * label — отображаемое название (заголовок в Excel и предпросмотре)
 *
 * Колонки emptyColumn1/emptyColumn2 имеют одинаковый label 'ПустаяКолонка'
 * но разные key — так гарантируется правильный порядок.
 */
const OUTPUT_COLUMNS = [
  { key: 'date',         label: 'Дата'                  },
  { key: 'weekNum',      label: 'номер недели'           },
  { key: 'warehouse',    label: 'Склад'                  },
  { key: 'client',       label: 'Клиент'                 },
  { key: 'stockType',    label: 'тип стока'              },
  { key: 'article',      label: 'Артикул'                },
  { key: 'description',  label: 'Описание'               },
  { key: 'productGroup', label: 'группа товара'          },
  { key: 'qty',          label: 'Количество'             },
  { key: 'price',        label: 'Цена'                   },
  { key: 'sum',          label: 'Сумма'                  },
  { key: 'emptyColumn1', label: 'Пустая Колонка'          },
  { key: 'emptyColumn2', label: 'Пустая Колонка'          },
  { key: 'artAndDesc',   label: 'Арт + Описание'         },
  { key: 'cell',         label: 'Ячейка'                 },
  { key: 'sscc',         label: 'Номер SSCC'             },
  { key: 'availableQty', label: 'Доступное количество'   },
  { key: 'rejectReason', label: 'Причина отбраковки'     },
  { key: 'blockReason',  label: 'Причины блокировки'     },
];

// ——— Вспомогательные функции даты ———

/**
 * Парсит строку с датой в объект Date.
 * Поддерживает форматы: DD.MM.YYYY, YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY.
 * Не использует Date.parse() во избежание timezone-смещений.
 *
 * @param {string} value
 * @returns {Date|null}
 */
function parseDate(value) {
  if (!value) return null;
  const str = String(value).trim();

  // DD.MM.YYYY или DD.MM.YY
  let m = str.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})(?:\s|T|$)/);
  if (m) {
    let y = parseInt(m[3], 10);
    if (y < 100) y += 2000;
    const d = new Date(y, parseInt(m[2], 10) - 1, parseInt(m[1], 10));
    return isNaN(d.getTime()) ? null : d;
  }

  // YYYY-MM-DD
  m = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s|T|$)/);
  if (m) {
    const d = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    return isNaN(d.getTime()) ? null : d;
  }

  // DD/MM/YYYY
  m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s|T|$)/);
  if (m) {
    let y = parseInt(m[3], 10);
    if (y < 100) y += 2000;
    const d = new Date(y, parseInt(m[2], 10) - 1, parseInt(m[1], 10));
    return isNaN(d.getTime()) ? null : d;
  }

  // DD-MM-YYYY
  m = str.match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})(?:\s|T|$)/);
  if (m) {
    let y = parseInt(m[3], 10);
    if (y < 100) y += 2000;
    const d = new Date(y, parseInt(m[2], 10) - 1, parseInt(m[1], 10));
    return isNaN(d.getTime()) ? null : d;
  }

  return null;
}

/**
 * Форматирует объект Date в строку DD.MM.YYYY.
 * @param {Date} date
 * @returns {string}
 */
function formatDate(date) {
  if (!date || isNaN(date.getTime())) return '';
  const day   = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year  = date.getFullYear();
  return `${day}.${month}.${year}`;
}

/**
 * Вычисляет ISO 8601 номер недели из объекта Date.
 * Правила ISO 8601:
 *   - Понедельник — первый день недели.
 *   - Неделя 1 — та, которая содержит первый четверг года.
 *
 * @param {Date} date
 * @returns {number|string} — номер недели (1–53) или '' при невалидной дате
 */
function getISOWeek(date) {
  if (!date || isNaN(date.getTime())) return '';

  // Работаем в UTC чтобы избежать DST-смещений
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayOfWeek = d.getUTCDay() || 7; // пн=1 ... вс=7
  // Смещаем к ближайшему четвергу (ISO: неделя определяется по четвергу)
  d.setUTCDate(d.getUTCDate() + 4 - dayOfWeek);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

// ——— Главная функция преобразования ———

function transformRow(sourceRow, params, conditions) {
  // ——— 0. Получаем текущее сопоставление колонок ———
  const mapping = (typeof ColumnMappingUI !== 'undefined') ? ColumnMappingUI.getMappings() : {};

  function getSrcHeader(key, defaultHeader) {
    const src = mapping[key];
    if (!src || src.startsWith('__')) return defaultHeader;
    return src;
  }

  const dateHeader   = getSrcHeader('date', 'Дата');
  const qtyHeader    = getSrcHeader('qty', 'Количество');
  const priceHeader  = getSrcHeader('price', 'Цена');
  const availHeader  = getSrcHeader('availableQty', 'Доступное количество');
  const cellHeader   = getSrcHeader('cell', 'Ячейка');
  const ssccHeader   = getSrcHeader('sscc', 'Номер SSCC');
  const rejHeader    = getSrcHeader('rejectReason', 'Причина отбраковки');
  const blockHeader  = getSrcHeader('blockReason', 'Причины блокировки');
  const clientHeader = getSrcHeader('client', 'depositor');

  // ——— 1. Базовые вычисления (дата, неделя, числа) ———
  const qty          = Normalizer.parseNumber(sourceRow[qtyHeader]);
  const price        = Normalizer.parseNumber(sourceRow[priceHeader]);
  const availableQty = Normalizer.parseNumber(sourceRow[availHeader]);

  const safeQty   = isNaN(qty)          ? 0 : qty;
  const safePrice = isNaN(price)        ? 0 : price;
  const safeAvail = isNaN(availableQty) ? 0 : availableQty;

  const dateRaw = sourceRow[dateHeader] !== undefined ? sourceRow[dateHeader] : (sourceRow['stc_EntryDate'] || sourceRow['Дата'] || '');
  const dateObj = parseDate(dateRaw);
  const formattedDate = dateObj ? formatDate(dateObj) : dateRaw;
  const weekNum = dateObj ? getISOWeek(dateObj) : '';

  // ——— 2. Создаём базовую строку со всеми дефолтными значениями ———
  const baseRow = Object.assign({}, sourceRow);
  baseRow['date']          = formattedDate || dateRaw;
  baseRow['Дата']          = formattedDate || dateRaw;
  if (sourceRow['stc_EntryDate'] !== undefined) baseRow['stc_EntryDate'] = sourceRow['stc_EntryDate'];
  baseRow['weekNum']       = weekNum;
  baseRow['warehouse']     = Rules.getWarehouse(sourceRow, params);
  baseRow['client']        = Rules.getClient(sourceRow, params, clientHeader);
  baseRow['qty']           = safeQty;
  baseRow['price']         = safePrice;
  baseRow['sum']           = parseFloat((safeQty * safePrice).toFixed(10));
  baseRow['availableQty']  = safeAvail;
  baseRow['cell']          = String(sourceRow[cellHeader] !== undefined ? sourceRow[cellHeader] : (sourceRow['Ячейка'] || ''));
  baseRow['sscc']          = String(sourceRow[ssccHeader] !== undefined ? sourceRow[ssccHeader] : (sourceRow['Номер SSCC'] || ''));
  baseRow['rejectReason']  = String(sourceRow[rejHeader] !== undefined ? sourceRow[rejHeader] : (sourceRow['Причина отбраковки'] || ''));
  baseRow['blockReason']   = String(sourceRow[blockHeader] !== undefined ? sourceRow[blockHeader] : (sourceRow['Причины блокировки'] || ''));

  // ——— 3. Пайплайн пользовательских условий ———
  const workingRow = ConditionEngine.execute(baseRow, conditions || []);
  if (!workingRow || workingRow._deleted) {
    return null;
  }

  // ——— 4. Сборка итоговой строки ———
  const article     = String(workingRow['article']      || '');
  const description = String(workingRow['description']  || '');

  const artAndDesc = workingRow['artAndDesc']
    ? String(workingRow['artAndDesc'])
    : [article, description].filter(Boolean).join(' ');

  const res = {
    date:         workingRow['date'],
    weekNum:      workingRow['weekNum'],
    warehouse:    workingRow['warehouse'],
    client:       workingRow['client'],
    stockType:    String(workingRow['stockType'] || ''),
    article:      article,
    description:  description,
    productGroup: String(workingRow['productGroup'] || ''),
    qty:          workingRow['qty'],
    price:        workingRow['price'],
    sum:          workingRow['sum'],
    emptyColumn1: workingRow['emptyColumn1'] !== undefined ? workingRow['emptyColumn1'] : '',
    emptyColumn2: workingRow['emptyColumn2'] !== undefined ? workingRow['emptyColumn2'] : '',
    artAndDesc:   artAndDesc,
    cell:         workingRow['cell'],
    sscc:         workingRow['sscc'],
    availableQty: workingRow['availableQty'],
    rejectReason: workingRow['rejectReason'],
    blockReason:  workingRow['blockReason'],
  };

  const allResultCols = (typeof ColumnMappingUI !== 'undefined' && typeof ColumnMappingUI.getAllResultColumns === 'function')
    ? ColumnMappingUI.getAllResultColumns()
    : OUTPUT_COLUMNS;

  allResultCols.forEach(col => {
    const k = col.key;
    if (!k) return;
    const lbl = col.label || k;

    if (workingRow[k] !== undefined && workingRow[k] !== '') {
      res[k] = workingRow[k];
    } else if (workingRow[lbl] !== undefined && workingRow[lbl] !== '') {
      res[k] = workingRow[lbl];
    } else if ((res[k] === undefined || res[k] === '') && mapping[k] && !mapping[k].startsWith('__') && sourceRow[mapping[k]] !== undefined) {
      res[k] = sourceRow[mapping[k]];
    }
  });

  return res;
}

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
  // ——— 1. Базовые вычисления (дата, неделя, числа) ———
  const qty          = Normalizer.parseNumber(sourceRow['Количество']);
  const price        = Normalizer.parseNumber(sourceRow['Цена']);
  const availableQty = Normalizer.parseNumber(sourceRow['Доступное количество']);

  const safeQty   = isNaN(qty)          ? 0 : qty;
  const safePrice = isNaN(price)        ? 0 : price;
  const safeAvail = isNaN(availableQty) ? 0 : availableQty;

  const dateRaw = sourceRow['Дата'] || '';
  const dateObj = parseDate(dateRaw);
  const weekNum = dateObj ? getISOWeek(dateObj) : '';

  // ——— 2. Создаём базовую строку со всеми дефолтными значениями ———
  // Это позволит условиям читать уже готовые поля (например, Клиент), 
  // а также перезаписывать их.
  const baseRow = Object.assign({}, sourceRow);
  baseRow['date']         = dateRaw;
  baseRow['weekNum']      = weekNum;
  baseRow['warehouse']    = Rules.getWarehouse(sourceRow, params);
  baseRow['client']       = Rules.getClient(sourceRow, params);
  baseRow['qty']          = safeQty;
  baseRow['price']        = safePrice;
  baseRow['sum']          = parseFloat((safeQty * safePrice).toFixed(10));
  baseRow['availableQty'] = safeAvail;
  baseRow['cell']         = String(sourceRow['Ячейка'] || '');
  baseRow['sscc']         = String(sourceRow['Номер SSCC'] || '');
  baseRow['rejectReason'] = String(sourceRow['Причина отбраковки'] || '');
  baseRow['blockReason']  = String(sourceRow['Причины блокировки'] || '');

  // ——— 3. Пайплайн пользовательских условий ———
  const workingRow = ConditionEngine.execute(baseRow, conditions || []);

  // ——— 4. Сборка итоговой строки ———
  const article     = String(workingRow['article']      || '');
  const description = String(workingRow['description']  || '');

  const artAndDesc = workingRow['artAndDesc']
    ? String(workingRow['artAndDesc'])
    : [article, description].filter(Boolean).join(' ');

  return {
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
    emptyColumn1: '',
    emptyColumn2: '',
    artAndDesc:   artAndDesc,
    cell:         workingRow['cell'],
    sscc:         workingRow['sscc'],
    availableQty: workingRow['availableQty'],
    rejectReason: workingRow['rejectReason'],
    blockReason:  workingRow['blockReason'],
  };
}

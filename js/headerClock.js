'use strict';

/**
 * HeaderClock — Информационный блок времени и секундомера в шапке приложения.
 * Отображает: Дата | Текущее время | Время работы страницы (performance.now)
 */
(function () {
  const startTime = performance.now();

  function pad(num) {
    return String(num).padStart(2, '0');
  }

  const MONTHS_RU = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
  ];

  function formatDate(d) {
    const day = d.getDate();
    const monthStr = MONTHS_RU[d.getMonth()];
    const year = d.getFullYear();
    return `${day} ${monthStr} ${year} г.`;
  }

  function formatTime(d) {
    const h = pad(d.getHours());
    const m = pad(d.getMinutes());
    const s = pad(d.getSeconds());
    return `${h}:${m}:${s}`;
  }

  function formatUptime(elapsedMs) {
    const totalSec = Math.floor(elapsedMs / 1000);
    const h = pad(Math.floor(totalSec / 3600));
    const m = pad(Math.floor((totalSec % 3600) / 60));
    const s = pad(totalSec % 60);
    return `${h}:${m}:${s}`;
  }

  function updateClock() {
    const dateEl = document.getElementById('clock-date');
    const timeEl = document.getElementById('clock-time');
    const uptimeEl = document.getElementById('clock-uptime');

    const now = new Date();
    const elapsed = performance.now() - startTime;

    if (dateEl) dateEl.textContent = formatDate(now);
    if (timeEl) timeEl.textContent = formatTime(now);
    if (uptimeEl) uptimeEl.textContent = formatUptime(elapsed);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      updateClock();
      setInterval(updateClock, 1000);
    });
  } else {
    updateClock();
    setInterval(updateClock, 1000);
  }
})();

'use strict';

const storageKey = 'counter.daily.v2';
const legacyKey = 'ai-counter.daily.v1';
const centralDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const shortDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
});
const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

const countText = document.querySelector('#count');
const undoButton = document.querySelector('#undo');
const storageNote = document.querySelector('#storage-note');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const days = document.querySelector('#days');

let records;
let unsaved = false;
let midnightTimer;
let weeksBack = 0;
let today;
let selected;
const picker = document.querySelector('#date');
const goToday = document.querySelector('#today');

function selectDay(day) {
  if (!day || day < '0001-01-01' || day > today) {
    picker.value = selected;
    return;
  }
  selected = day;
  weeksBack = Math.floor((Date.parse(today) - Date.parse(day)) / 604800000);
  render();
}

picker.addEventListener('change', () => selectDay(picker.value));
goToday.addEventListener('click', () => selectDay(today));

function centralDay(time) {
  const parts = Object.fromEntries(centralDate.formatToParts(time).map(p => [p.type, p.value]));
  return [parts.year, parts.month, parts.day].join('-');
}

// Use UTC for calendar arithmetic on Central date labels, independent of DST.
function shiftDay(day, offset) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(records));
    unsaved = false;
    storageNote.hidden = true;
  } catch {
    unsaved = true;
    storageNote.hidden = false;
  }
}

function load() {
  if (unsaved) return;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.start && saved.counts && typeof saved.counts === 'object') {
      records = saved;
      storageNote.hidden = true;
      return;
    }
    // The previous version retained only the last day the user changed.
    records = { start: today, counts: {} };
    const legacy = JSON.parse(localStorage.getItem(legacyKey));
    if (legacy && Number.isSafeInteger(legacy.count) && legacy.count >= 0) {
      const day = String(legacy.day).replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, '$3-$1-$2');
      if (/^\d{4}-\d\d-\d\d$/.test(day) && day <= today) {
        records.start = day;
        records.counts[day] = String(legacy.count);
      }
    }
    save();
  } catch (error) {
    records ??= { start: today, counts: {} };
    storageNote.hidden = error.name === 'SyntaxError';
  }
}

function total(day) {
  const value = records.counts[day];
  return /^\d+$/.test(value) ? BigInt(value) : 0n;
}

function drawWeek() {
  const end = shiftDay(today, -7 * weeksBack);
  const week = Array.from({ length: 7 }, (_, i) => shiftDay(end, i - 6));
  const peak = week.reduce((max, day) => total(day) > max ? total(day) : max, 1n);
  previous.disabled = week[0] <= '0001-01-07';
  next.disabled = weeksBack === 0;
  document.querySelector('#range').textContent =
    shortDate.formatRange?.(new Date(week[0]), new Date(end)) ??
    [week[0], end].map(day => shortDate.format(new Date(day))).join(' – ');

  const points = [];
  let startX;
  const labels = week.map((day, i) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('aria-pressed', String(day === selected));
    item.addEventListener('click', () => {
      selectDay(day);
      days.children[i].focus({ preventScroll: true });
    });
    const date = new Date(day);
    item.textContent = day === today ? 'Today' : weekday.format(date);
    if (day === today) item.setAttribute('aria-current', 'date');
    const tracked = day >= records.start;
    const count = total(day);
    const label = document.createElement(tracked ? 'strong' : 'span');
    if (tracked) {
      const height = Number(count * 8000n / peak) / 100;
      const x = 50 + i * 100;
      startX ??= x;
      points.push(`${x},${80 - height}`);
      label.style.setProperty('--height', height + 'px');
      label.textContent = count < 10000n ? String(count) : compact.format(count);
    } else {
      label.className = 'unknown';
      label.textContent = '–';
    }
    item.title = shortDate.format(date) + ', ' + (tracked ? count : 'No data');
    item.setAttribute('aria-label', item.title);
    item.append(label);
    return item;
  });
  days.replaceChildren(...labels);
  document.querySelector('#line').setAttribute('points', points.join(' '));
  document.querySelector('#area').setAttribute('points',
    points.length > 1 ? `${startX},80 ${points.join(' ')} 650,80` : '');
}

function render() {
  picker.min = '0001-01-01';
  picker.max = today;
  picker.value = selected;
  goToday.hidden = selected === today && weeksBack === 0;
  document.querySelector('#selected-date').textContent = selected === today
    ? 'Today' : weekday.format(new Date(selected)) + ', ' + shortDate.format(new Date(selected));
  const count = total(selected);
  countText.textContent = String(count);
  countText.classList.toggle('long', countText.textContent.length > 5);
  undoButton.disabled = count === 0n;
  drawWeek();
}

function nextMidnight(now, day) {
  // Search for the first instant on the next Central date, including 23- and 25-hour days.
  let before = now;
  let after = now + 26 * 60 * 60 * 1000;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (centralDay(middle) === day) {
      before = middle;
    } else {
      after = middle;
    }
  }
  return after;
}

function syncDay() {
  const now = Date.now();
  const day = centralDay(now);
  if (day !== today) {
    selected = day;
    weeksBack = 0;
  }
  today = day;
  load();
  render();
  clearTimeout(midnightTimer);
  midnightTimer = setTimeout(syncDay, nextMidnight(now, day) - Date.now() + 25);
}

function changeCount(delta) {
  if (centralDay(Date.now()) !== today) syncDay();
  load();
  const count = total(selected) + delta;
  if (selected < records.start) records.start = selected;
  records.counts[selected] = String(count < 0n ? 0n : count);
  save();
  selectDay(selected);
}

previous.addEventListener('click', () => { weeksBack++; render(); });
next.addEventListener('click', () => { weeksBack--; render(); });
document.querySelector('#log').addEventListener('click', () => changeCount(1n));
undoButton.addEventListener('click', () => changeCount(-1n));
window.addEventListener('pageshow', syncDay);
window.addEventListener('focus', syncDay);
window.addEventListener('storage', (event) => {
  if (event.key === storageKey || event.key === null) syncDay();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') syncDay();
});

syncDay();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((error) => {
    console.warn('Counter offline setup failed.', error);
  });
}

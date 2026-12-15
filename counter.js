'use strict';

const dailyLimit = 5;
const storageKey = 'ai-counter.daily.v1';
const centralDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const main = document.querySelector('main');
const countText = document.querySelector('#count');
const statusText = document.querySelector('#status');
const segments = document.querySelectorAll('.meter span');
const undoButton = document.querySelector('#undo');
const storageNote = document.querySelector('#storage-note');

let unsavedRecord;
let midnightTimer;

function currentCount(day) {
  if (unsavedRecord?.day === day) return unsavedRecord.count;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    storageNote.hidden = true;
    if (saved?.day === day && Number.isSafeInteger(saved.count) && saved.count >= 0) {
      return saved.count;
    }
  } catch (error) {
    if (error.name !== 'SyntaxError') {
      storageNote.hidden = false;
    }
  }
  return 0;
}

function render(count) {
  const remaining = dailyLimit - count;
  const displayedCount = String(count);
  let status = 'Daily limit reached';
  if (remaining > 0) {
    status = `${remaining} ${remaining === 1 ? 'message' : 'messages'} left today`;
  } else if (remaining < 0) {
    status = `${-remaining} over the daily limit`;
  }

  if (countText.textContent !== displayedCount) countText.textContent = displayedCount;
  if (statusText.textContent !== status) statusText.textContent = status;
  main.toggleAttribute('data-over-limit', remaining < 0);
  undoButton.disabled = count === 0;
  segments.forEach((segment, index) => segment.classList.toggle('filled', index < count));
}

function nextMidnight(now, day) {
  // Search for the first instant on the next Central date, including 23- and 25-hour days.
  let before = now;
  let after = now + 26 * 60 * 60 * 1000;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (centralDate.format(middle) === day) {
      before = middle;
    } else {
      after = middle;
    }
  }
  return after;
}

function syncDay() {
  const now = Date.now();
  const day = centralDate.format(now);
  render(currentCount(day));
  clearTimeout(midnightTimer);
  midnightTimer = setTimeout(syncDay, nextMidnight(now, day) - Date.now() + 25);
}

function changeCount(delta) {
  const day = centralDate.format(Date.now());
  const count = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, currentCount(day) + delta));
  const record = { day, count };
  try {
    localStorage.setItem(storageKey, JSON.stringify(record));
    unsavedRecord = undefined;
    storageNote.hidden = true;
  } catch {
    unsavedRecord = record;
    storageNote.hidden = false;
  }
  render(count);
}

document.querySelector('#log').addEventListener('click', () => changeCount(1));
undoButton.addEventListener('click', () => changeCount(-1));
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
    console.warn('AI Counter offline setup failed.', error);
  });
}

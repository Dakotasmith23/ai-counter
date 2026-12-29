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
  goToday.hidden = !trackerVisible || (selected === today && weeksBack === 0);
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
  if (count < 0n) return;
  records.counts[selected] = String(count);
  if (records.cloud) {
    const cloud = records.cloud;
    cloud.ops.push({day: selected, seq: ++cloud.seq, delta: Number(delta)});
    statusLine('Saving…');
    scheduleSync(120);
  }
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
  if (event.key === storageKey || event.key === null) {
    const oldToken = records.cloud?.token;
    syncDay();
    if (oldToken !== records.cloud?.token) showScreen(!!records.cloud?.token);
    if (records.cloud?.token) scheduleSync(250);
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') syncDay();
});

// A link fragment is never part of the HTTP request to the static host.
const endpoint = 'https://counter-sync-7hd3k.dakotasmith23.chatgpt.site/api/sync';
const auth = document.querySelector('#auth');
const errorText = document.querySelector('#auth-error');
const username = document.querySelector('#username');
const password = document.querySelector('#password');
const submit = document.querySelector('#submit-auth');
const localOnly = document.querySelector('#local-only');
const tracker = document.querySelector('#tracker');
const accountButton = document.querySelector('#account-action');
const syncStatus = document.querySelector('#sync-status');
let trackerVisible = false;
let pendingTimer;
let syncing = false;
let signingOut = false;
let invitation = '';

function statusLine(text, warning = false) {
  syncStatus.textContent = text;
  syncStatus.classList.toggle('warning', warning);
}
function showError(text) {
  errorText.textContent = text;
  errorText.hidden = !text;
}
function showScreen(visible) {
  trackerVisible = visible;
  tracker.hidden = !visible;
  auth.hidden = visible;
  const connected = !!records.cloud?.token;
  accountButton.textContent = connected ? 'Sign out' : 'Sign in';
  localOnly.hidden = !!records.cloud;
  goToday.hidden = !visible || (selected === today && weeksBack === 0);
  showError('');
  if (visible) {
    statusLine(connected ? 'Syncing…' : 'On this device');
    if (connected) scheduleSync(0);
  } else {
    const setup = !!invitation;
    document.querySelector('#auth-title').textContent = setup ? 'Choose your password' : 'Sign in';
    document.querySelector('#auth-info').textContent = setup
      ? 'Set up sync once. Use this password wherever you open Counter.'
      : 'Sign in to sync your daily totals and include any counts saved here.';
    document.querySelector('#pass-label').textContent = setup ? 'New password (8+ characters)' : 'Password';
    submit.textContent = setup ? 'Set password and sync' : 'Sign in';
    password.autocomplete = setup ? 'new-password' : 'current-password';
    password.minLength = setup ? 8 : 1;
    password.value = '';
    if (setup) username.value = 'Dakota';
  }
}
function readInvite() {
  const value = new URLSearchParams(location.hash.slice(1)).get('setup');
  if (!value || !/^[a-f0-9]{48}$/.test(value)) return;
  invitation = value;
  history.replaceState(null, '', location.pathname);
  if (!records.cloud?.token) showScreen(false);
}
async function request(data) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(endpoint, {
      method: 'POST', body: JSON.stringify(data), cache: 'no-store',
      credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: controller.signal
    });
    if (!response.ok) throw Object.assign(new Error('Request failed'), {status:response.status});
    return await response.json();
  } finally { clearTimeout(timer); }
}

async function deriveProof(value) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey('raw',bytes.encode(value),'PBKDF2',false,['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name:'PBKDF2',hash:'SHA-256',iterations:600000,
    salt:bytes.encode('counter-7hd3k-3127fc0cdc4c4f22a39ba7dbeb36c9d8')
  },key,256);
  return Array.from(new Uint8Array(bits), b => b.toString(16).padStart(2,'0')).join('');
}
auth.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = localOnly.disabled = true;
  const label = submit.textContent;
  submit.textContent = 'Connecting…';
  showError('');
  try {
    const proof = await deriveProof(password.value);
    const name = username.value.trim();
    const result = await request({action:invitation ? 'register' : 'login', name, proof, invite:invitation});
    if (!/^[0-9a-f]{64}$/.test(result.token)) throw Error('Missing session');
    load();
    // Keep the first local snapshot immutable until its upload is acknowledged.
    records.cloud ??= {
      device:crypto.randomUUID(), seq:0, ops:[], revision:-1,
      seed:{start:records.start,counts:{...records.counts}}
    };
    records.cloud.token = result.token;
    password.value = '';
    invitation = '';
    save();
    showScreen(true);
    syncDay();
  } catch (error) {
    if (error.status===409) {
      invitation='';
      showScreen(false);
      showError('Your password is already set. Sign in with it below.');
    } else if (error.status===401) {
      showError(invitation ? 'Check the username or reopen your original setup link.' : 'Check your username and password. For first use, open your setup link.');
    } else if (error.status===429) {
      showError('Too many attempts. Try again in five minutes.');
    } else {
      showError('Couldn’t connect. Check your connection and try again.');
    }
  } finally {
    submit.disabled = localOnly.disabled = false;
    if (submit.textContent==='Connecting…') submit.textContent = label;
  }
});

function scheduleSync(delay) {
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(syncCloud,delay);
}
async function syncCloud() {
  if (syncing || signingOut || !records.cloud?.token) return;
  syncing = true;
  const {device,token,seed,ops} = records.cloud;
  try {
    const result = await request({action:'sync',token,device,seed,ops:ops.slice(0,1000)});
    // Include any taps made locally or in another tab while the request was in flight.
    load();
    const cloud = records.cloud;
    if (cloud?.token !== token || result.revision < cloud.revision) return;
    if (!Number.isSafeInteger(result.ack) || !result.counts || !result.start) throw Error('Invalid sync');
    const changed = cloud.revision !== result.revision || cloud.seed || cloud.ops.length;
    if (changed) {
      delete cloud.seed;
      cloud.revision = result.revision;
      cloud.ops = cloud.ops.filter(op => op.seq > result.ack);
      records.start = result.start;
      records.counts = result.counts;
      for (const op of cloud.ops) {
        if (op.day < records.start) records.start = op.day;
        const value = total(op.day) + BigInt(op.delta);
        records.counts[op.day] = String(value < 0n ? 0n : value);
      }
      save();
      render();
    }
    statusLine(cloud.ops.length ? 'Saving…' : 'Synced');
    if (cloud.ops.length) scheduleSync(0);
  } catch (error) {
    load();
    if (records.cloud?.token !== token) return;
    if (error.status === 401) {
      delete records.cloud.token;
      save();
      showScreen(false);
      showError('Sign in again to sync. Your changes are still here.');
    } else {
      statusLine(records.cloud.ops.length || records.cloud.seed ? 'Waiting to sync' : 'Offline',true);
    }
  } finally { syncing=false; }
}
localOnly.addEventListener('click', () => {
  password.value = '';
  showScreen(true);
});
accountButton.addEventListener('click', async () => {
  if (!records.cloud?.token) return showScreen(false);
  if (records.cloud.ops.length || records.cloud.seed) {
    statusLine('Sync changes before signing out',true);
    scheduleSync(0);
    return;
  }
  if (!confirm('Sign out on this device? Your synced counts will stay in your account.')) return;
  signingOut = true;
  tracker.inert = true;
  const token = records.cloud.token;
  try {
    await request({action:'logout',token});
    load();
    if (records.cloud?.token!==token) return;
    if (records.cloud.ops.length) delete records.cloud.token;
    else records={start:today,counts:{}};
    save();
    render();
    showScreen(false);
  } catch {
    statusLine('Connect to sign out',true);
  } finally {
    tracker.inert = false;
    signingOut = false;
  }
});
window.addEventListener('hashchange',readInvite);
window.addEventListener('online', () => scheduleSync(0));
window.addEventListener('focus', () => scheduleSync(0));
window.addEventListener('pageshow', () => scheduleSync(0));
document.addEventListener('visibilitychange', () => {
  if(document.visibilityState==='visible') scheduleSync(0);
  else if(records.cloud?.ops.length) syncCloud();
});
setInterval(() => {
  if (document.visibilityState==='visible' && records.cloud?.token) syncCloud();
}, 12000);
syncDay();
readInvite();
showScreen(!!records.cloud?.token);
if (!invitation && !records.cloud?.token) {
  request({action:'status'}).then(result => {
    if(!trackerVisible && !invitation && result.ready===false)
      document.querySelector('#auth-info').textContent='Open your private setup link to choose a password first. Then sign in here on any device.';
  }).catch(() => {
    if (!trackerVisible && !invitation) showError('Can’t reach sync right now. Please try again soon.');
  });
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((error) => {
    console.warn('Counter offline setup failed.', error);
  });
}

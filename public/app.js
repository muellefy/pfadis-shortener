const KEY_STORAGE = 'pfadis_api_key';

const els = {
  authGate: document.getElementById('authGate'),
  googleSignIn: document.getElementById('googleSignIn'),
  keyForm: document.getElementById('keyForm'),
  keyInput: document.getElementById('keyInput'),
  keyError: document.getElementById('keyError'),
  sessionBar: document.getElementById('sessionBar'),
  sessionEmail: document.getElementById('sessionEmail'),
  signOutBtn: document.getElementById('signOutBtn'),
  createForm: document.getElementById('createForm'),
  urlInput: document.getElementById('urlInput'),
  codeInput: document.getElementById('codeInput'),
  createError: document.getElementById('createError'),
  list: document.getElementById('list'),
  empty: document.getElementById('empty'),
  count: document.getElementById('count'),
  template: document.getElementById('itemTemplate'),
  qrDialog: document.getElementById('qrDialog'),
  qrLarge: document.getElementById('qrLarge'),
  qrTitle: document.getElementById('qrTitle'),
};

function getKey() {
  return localStorage.getItem(KEY_STORAGE) || '';
}

function authHeaders() {
  const key = getKey();
  return key ? { Authorization: `Bearer ${key}` } : {};
}

async function checkSession() {
  const res = await fetch('/api/session', { headers: authHeaders() });
  const session = await res.json();

  if (session.authenticated) {
    els.authGate.classList.add('hidden');
    if (session.method === 'google' || session.method === 'key') {
      els.sessionBar.classList.remove('hidden');
      els.sessionEmail.textContent =
        session.method === 'google' ? `Signed in as ${session.email}` : 'Unlocked with an access key';
    }
    await loadLinks();
    return;
  }

  // A saved key that no longer works (changed on the server) is useless; drop it.
  localStorage.removeItem(KEY_STORAGE);
  els.sessionBar.classList.add('hidden');

  // Not authenticated: show Google button, key form, or both, matching what's configured server-side.
  els.authGate.classList.remove('hidden');
  els.googleSignIn.classList.toggle('hidden', !session.googleEnabled);
  els.keyForm.classList.toggle('hidden', !session.apiKeyEnabled);
}

els.signOutBtn.addEventListener('click', async () => {
  localStorage.removeItem(KEY_STORAGE);
  await fetch('/auth/logout', { method: 'POST' });
  location.reload();
});

els.keyForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  localStorage.setItem(KEY_STORAGE, els.keyInput.value.trim());
  const res = await fetch('/api/links', { headers: authHeaders() });
  if (res.status === 401) {
    localStorage.removeItem(KEY_STORAGE);
    els.keyError.textContent = 'That key doesn’t match. Check it and try again.';
    els.keyError.classList.remove('hidden');
    return;
  }
  els.keyInput.value = '';
  els.keyError.classList.add('hidden');
  await checkSession();
});

els.createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.createError.classList.add('hidden');

  const url = els.urlInput.value.trim();
  const code = els.codeInput.value.trim();

  try {
    const res = await fetch('/api/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ url, code: code || undefined }),
    });

    if (res.status === 401) return checkSession();

    const data = await res.json();
    if (!res.ok) {
      els.createError.textContent = data.error || 'That didn’t work. Try again.';
      els.createError.classList.remove('hidden');
      return;
    }

    els.createForm.reset();
    await loadLinks(data.code);
  } catch (err) {
    els.createError.textContent = 'The server didn’t answer. Check your connection and try again.';
    els.createError.classList.remove('hidden');
  }
});

async function loadLinks(newCode) {
  const res = await fetch('/api/links', { headers: authHeaders() });
  if (res.status === 401) {
    await checkSession();
    return false;
  }
  const rows = await res.json();
  render(rows, newCode);
  return true;
}

function render(rows, newCode) {
  els.list.innerHTML = '';
  els.count.textContent = rows.length ? String(rows.length) : '';
  els.empty.classList.toggle('hidden', rows.length > 0);

  for (const row of rows) {
    const node = els.template.content.cloneNode(true);
    const li = node.querySelector('.row');
    const qr = node.querySelector('.row__qr img');
    const short = node.querySelector('.row__short');
    const dest = node.querySelector('.row__dest');
    const meta = node.querySelector('.row__meta');

    dest.title = row.url;
    if (row.code === newCode) {
      // Highlight the new row, then let it fade back so it reads as "this one".
      li.classList.add('is-new');
      requestAnimationFrame(() => setTimeout(() => li.classList.remove('is-new'), 900));
    }

    qr.src = `/api/links/${row.code}/qr?format=png`;
    short.href = row.shortUrl;
    short.textContent = row.shortUrl.replace(/^https?:\/\//, '');
    dest.textContent = row.url;
    const made = new Date(row.created_at + 'Z').toLocaleDateString(undefined, {
      day: 'numeric', month: 'short', year: 'numeric',
    });
    meta.textContent = `${row.clicks} visit${row.clicks === 1 ? '' : 's'}, made ${made}`;

    li.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => handleAction(btn.dataset.action, row, btn));
    });

    els.list.appendChild(node);
  }
}

// Briefly swap a button's label to confirm what happened.
function flash(btn, text) {
  const original = btn.dataset.label || btn.textContent;
  btn.dataset.label = original;
  btn.textContent = text;
  btn.classList.add('is-done');
  clearTimeout(btn.flashTimer);
  btn.flashTimer = setTimeout(() => {
    btn.textContent = original;
    btn.classList.remove('is-done');
  }, 1500);
}

async function handleAction(action, row, btn) {
  if (action === 'copy') {
    try {
      await navigator.clipboard.writeText(row.shortUrl);
      flash(btn, 'Copied');
    } catch {
      flash(btn, 'Copy failed');
    }
    return;
  }
  if (action === 'qr') {
    // Grow the large code out of the small one that was tapped.
    const from = btn.getBoundingClientRect();
    els.qrLarge.src = `/api/links/${row.code}/qr?format=svg`;
    els.qrTitle.textContent = row.shortUrl.replace(/^https?:\/\//, '');
    els.qrDialog.showModal();
    const to = els.qrDialog.getBoundingClientRect();
    els.qrDialog.style.transformOrigin =
      `${from.left + from.width / 2 - to.left}px ${from.top + from.height / 2 - to.top}px`;
    return;
  }
  if (action === 'png' || action === 'svg') {
    const res = await fetch(`/api/links/${row.code}/qr?format=${action}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${row.code}-qr.${action}`;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }
  if (action === 'delete') {
    if (!confirm(`Delete ${row.shortUrl}? This can't be undone.`)) return;
    const res = await fetch(`/api/links/${row.code}`, { method: 'DELETE', headers: authHeaders() });
    if (res.status === 401) return checkSession();
    await loadLinks();
  }
}

checkSession();

// Tapping the dimmed area around the large QR code closes it.
els.qrDialog.addEventListener('click', (e) => {
  if (e.target === els.qrDialog) els.qrDialog.close();
});

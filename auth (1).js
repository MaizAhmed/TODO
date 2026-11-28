(() => {
  'use strict';

  const USERS = 'fh_users';
  const SESSION = 'fh_session';
  const MAX_TRIES = 5;
  const LOCK_MS = 30000;
  const { randomSalt, hashPassword, newRecoveryCode, normalizeCode } = window.FH;

  if (localStorage.getItem(SESSION)) location.replace('index.html');

  const $ = id => document.getElementById(id);
  const errorBox = $('authError');
  let pendingEmail = null;

  // ---------- storage ----------
  const getUsers = () => {
    try { return JSON.parse(localStorage.getItem(USERS)) || {}; } catch { return {}; }
  };
  const saveUsers = u => localStorage.setItem(USERS, JSON.stringify(u));

  // ---------- helpers ----------
  const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

  function pwError(pw) {
    if (pw.length < 8) return 'Password must be at least 8 characters.';
    if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password needs at least one letter and one number.';
    return '';
  }

  function showError(msg) { errorBox.textContent = msg; errorBox.hidden = false; }
  function clearError() { errorBox.hidden = true; }

  // Attempt limiter (shared by login and reset)
  function lockLeft(key) {
    try {
      const l = JSON.parse(localStorage.getItem(key));
      return l && l.until > Date.now() ? Math.ceil((l.until - Date.now()) / 1000) : 0;
    } catch { return 0; }
  }
  function registerFail(key) {
    let l = { tries: 0, until: 0 };
    try { l = JSON.parse(localStorage.getItem(key)) || l; } catch { /* ignore */ }
    l.tries += 1;
    if (l.tries >= MAX_TRIES) l = { tries: 0, until: Date.now() + LOCK_MS };
    localStorage.setItem(key, JSON.stringify(l));
  }

  function startSession(email) {
    localStorage.setItem(SESSION, email);
    location.replace('index.html');
  }

  // ---------- views ----------
  const PANELS = { login: 'loginForm', signup: 'signupForm', reset: 'resetForm', recovery: 'recoveryPanel' };
  function show(view) {
    Object.entries(PANELS).forEach(([v, id]) => ($(id).hidden = v !== view));
    $('tabs').hidden = view === 'reset' || view === 'recovery';
    const signup = view === 'signup';
    $('tabLogin').classList.toggle('active', !signup);
    $('tabSignup').classList.toggle('active', signup);
    $('tabLogin').setAttribute('aria-selected', String(!signup));
    $('tabSignup').setAttribute('aria-selected', String(signup));
    document.title = ({ login: 'Log in', signup: 'Sign up', reset: 'Reset password', recovery: 'Recovery code' }[view]) + ' · VitalTrack';
    clearError();
  }

  $('tabLogin').addEventListener('click', () => show('login'));
  $('tabSignup').addEventListener('click', () => show('signup'));
  $('toReset').addEventListener('click', () => show('reset'));
  $('backToLogin').addEventListener('click', () => show('login'));

  document.querySelectorAll('.pw-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = $(btn.dataset.target);
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      btn.textContent = reveal ? 'Hide' : 'Show';
    });
  });

  // ---------- recovery code panel ----------
  function showRecovery(email, code, title, text) {
    pendingEmail = email;
    $('recoveryCode').textContent = code;
    $('recoveryTitle').textContent = title;
    $('recoveryText').textContent = text;
    $('savedCheck').checked = false;
    $('continueBtn').disabled = true;
    show('recovery');
  }

  $('savedCheck').addEventListener('change', e => { $('continueBtn').disabled = !e.target.checked; });
  $('continueBtn').addEventListener('click', () => { if (pendingEmail) startSession(pendingEmail); });
  $('copyCode').addEventListener('click', async () => {
    const code = $('recoveryCode').textContent;
    try {
      await navigator.clipboard.writeText(code);
      $('copyCode').textContent = 'Copied';
    } catch {
      const r = document.createRange();
      r.selectNodeContents($('recoveryCode'));
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      $('copyCode').textContent = 'Press Ctrl+C';
    }
    setTimeout(() => ($('copyCode').textContent = 'Copy'), 2000);
  });

  async function makeRecovery() {
    const code = newRecoveryCode();
    const recSalt = randomSalt();
    return { code, recSalt, recHash: await hashPassword(normalizeCode(code), recSalt) };
  }

  // ---------- sign up ----------
  $('signupForm').addEventListener('submit', async e => {
    e.preventDefault();
    clearError();
    const name = $('signupName').value.trim();
    const email = $('signupEmail').value.trim().toLowerCase();
    const pw = $('signupPassword').value;
    const confirm = $('signupConfirm').value;

    if (!name) return showError('Enter your name.');
    if (!emailOk(email)) return showError('Enter a valid email address.');
    const pe = pwError(pw);
    if (pe) return showError(pe);
    if (pw !== confirm) return showError('Passwords do not match.');

    const users = getUsers();
    if (users[email]) return showError('An account with this email already exists. Log in instead.');

    const salt = randomSalt();
    const rec = await makeRecovery();
    users[email] = {
      name, salt, hash: await hashPassword(pw, salt),
      recSalt: rec.recSalt, recHash: rec.recHash,
      createdAt: Date.now()
    };
    saveUsers(users);
    showRecovery(email, rec.code,
      'Save your recovery code',
      'If you forget your password, this code is the only way to reset it. It is shown once. Write it down or store it in a password manager.');
  });

  // ---------- log in ----------
  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    clearError();
    const email = $('loginEmail').value.trim().toLowerCase();
    const pw = $('loginPassword').value;

    if (!emailOk(email)) return showError('Enter a valid email address.');
    if (!pw) return showError('Enter your password.');

    const lockKey = 'fh_lock_' + email;
    const left = lockLeft(lockKey);
    if (left) return showError(`Too many attempts. Try again in ${left}s.`);

    const user = getUsers()[email];
    const ok = user && (await hashPassword(pw, user.salt)) === user.hash;
    if (!ok) { registerFail(lockKey); return showError('Wrong email or password.'); }

    localStorage.removeItem(lockKey);
    startSession(email);
  });

  // ---------- reset password with recovery code ----------
  $('resetForm').addEventListener('submit', async e => {
    e.preventDefault();
    clearError();
    const email = $('resetEmail').value.trim().toLowerCase();
    const code = normalizeCode($('resetCode').value);
    const pw = $('resetPassword').value;
    const confirm = $('resetConfirm').value;

    if (!emailOk(email)) return showError('Enter a valid email address.');
    if (code.length !== 16) return showError('The recovery code has 16 letters and numbers.');
    const pe = pwError(pw);
    if (pe) return showError(pe);
    if (pw !== confirm) return showError('Passwords do not match.');

    const lockKey = 'fh_lock_reset_' + email;
    const left = lockLeft(lockKey);
    if (left) return showError(`Too many attempts. Try again in ${left}s.`);

    const users = getUsers();
    const user = users[email];
    const ok = user && user.recHash && (await hashPassword(code, user.recSalt)) === user.recHash;
    if (!ok) {
      registerFail(lockKey);
      return showError('Email or recovery code is incorrect. Accounts created before recovery codes existed have none.');
    }

    localStorage.removeItem(lockKey);
    localStorage.removeItem('fh_lock_' + email);

    // The old code is single-use: set the new password and issue a fresh code
    const salt = randomSalt();
    const rec = await makeRecovery();
    users[email] = { ...user, salt, hash: await hashPassword(pw, salt), recSalt: rec.recSalt, recHash: rec.recHash };
    saveUsers(users);

    showRecovery(email, rec.code,
      'Password changed',
      'Your old recovery code no longer works. Save this new one before you continue.');
  });
})();

(() => {
  'use strict';

  const USERS = 'fh_users';
  const SESSION = 'fh_session';

  // ---------- auth guard ----------
  const email = localStorage.getItem(SESSION);
  const users = (() => { try { return JSON.parse(localStorage.getItem(USERS)) || {}; } catch { return {}; } })();
  if (!email || !users[email]) {
    localStorage.removeItem(SESSION);
    location.replace('login.html');
    return;
  }

  // ---------- helpers ----------
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (v === '' || v == null ? NaN : Number(v));
  const fmt = n => Number(n).toLocaleString();

  const dateStr = d => {
    const x = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return x.toISOString().slice(0, 10);
  };
  const today = () => dateStr(new Date());
  const lastDays = n => Array.from({ length: n }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (n - 1 - i));
    return dateStr(d);
  });
  const shortDay = s => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short' });
  const niceDate = s => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2200);
  }

  // ---------- data ----------
  const KEY = 'fh_data_' + email;
  const defaults = () => ({
    profile: { height: '', goalWeight: '', goals: { steps: 8000, water: 2500, sleep: 8, calories: 2200 } },
    logs: {},
    workouts: [],
    meals: []
  });

  function load() {
    const base = defaults();
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (d) {
        base.profile = { ...base.profile, ...d.profile, goals: { ...base.profile.goals, ...(d.profile && d.profile.goals) } };
        base.logs = d.logs || {};
        base.workouts = Array.isArray(d.workouts) ? d.workouts : [];
        base.meals = Array.isArray(d.meals) ? d.meals : [];
      }
    } catch { /* start fresh */ }
    return base;
  }

  let data = load();
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch { toast('Could not save: browser storage is full or blocked.'); }
  };

  const getLog = d => ({ steps: 0, water: 0, sleep: 0, calories: 0, weight: null, mood: null, hr: null, ...(data.logs[d] || {}) });
  const setLog = (d, patch) => { data.logs[d] = { ...getLog(d), ...patch }; };

  const METRICS = {
    steps:    { label: 'Steps',  unit: '',      color: 'var(--steps)',    goal: 'steps' },
    water:    { label: 'Water',  unit: ' ml',   color: 'var(--water)',    goal: 'water' },
    sleep:    { label: 'Sleep',  unit: ' h',    color: 'var(--sleep)',    goal: 'sleep' },
    calories: { label: 'Food',   unit: ' kcal', color: 'var(--calories)', goal: 'calories' },
    mood:     { label: 'Mood',   unit: ' / 5',  color: 'var(--weight)',   goal: null },
    hr:       { label: 'Heart rate', unit: ' bpm', color: 'var(--calories)', goal: null }
  };

  // ---------- header / sidebar ----------
  function renderUser() {
    const name = data.profile.name || users[email].name;
    $('userName').textContent = name;
    $('userEmail').textContent = email;
    $('avatar').textContent = name.trim().charAt(0).toUpperCase() || '?';
    $('accEmail').textContent = email;
    const h = new Date().getHours();
    const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    $('greeting').textContent = `${part}, ${name.split(' ')[0]}`;
    $('todayLabel').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  // ---------- overview ----------
  function computeStreak() {
    let streak = 0;
    const d = new Date();
    // If nothing logged today yet, start counting from yesterday
    const hasLog = s => {
      const l = data.logs[s];
      return l && (l.steps > 0 || l.water > 0 || l.sleep > 0 || l.calories > 0 || l.weight) ||
             data.workouts.some(w => w.date === s);
    };
    if (!hasLog(dateStr(d))) d.setDate(d.getDate() - 1);
    while (hasLog(dateStr(d))) { streak++; d.setDate(d.getDate() - 1); }
    return streak;
  }

  function renderGoals() {
    const log = getLog(today());
    const g = data.profile.goals;
    $('goalGrid').innerHTML = Object.entries(METRICS).filter(([, m]) => m.goal).map(([k, m]) => {
      const val = log[k];
      const goal = g[m.goal];
      const pct = Math.min(100, Math.round((val / goal) * 100)) || 0;
      const shown = k === 'sleep' ? Math.round(val * 10) / 10 : fmt(val);
      return `<div class="goal" style="--c:${m.color}">
        <div class="label">${m.label}</div>
        <div class="val">${shown}<small>${m.unit} / ${fmt(goal)}</small></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        <div class="pct">${pct}% of daily goal</div>
      </div>`;
    }).join('');
    const s = computeStreak();
    $('streak').textContent = `${s} day streak`;
  }

  let metric = 'steps';
  function renderWeekChart() {
    const days = lastDays(7);
    const m = METRICS[metric];
    const goal = m.goal ? data.profile.goals[m.goal] : null;
    const vals = days.map(d => getLog(d)[metric] || 0);
    const max = Math.max(goal || 0, ...vals) * 1.15 || 1;

    const W = 560, H = 230, padL = 6, padB = 28, padT = 20;
    const innerH = H - padB - padT;
    const slot = (W - padL) / days.length;
    const bw = Math.min(46, slot * 0.58);
    const y = v => padT + innerH - (v / max) * innerH;

    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${m.label} over the last 7 days">`;
    svg += `<line class="grid" x1="0" x2="${W}" y1="${padT + innerH}" y2="${padT + innerH}"/>`;
    if (goal) {
      svg += `<line class="goal-line" x1="0" x2="${W}" y1="${y(goal)}" y2="${y(goal)}"/>`;
      svg += `<text x="${W}" y="${y(goal) - 5}" text-anchor="end">Goal</text>`;
    }
    days.forEach((d, i) => {
      const cx = padL + slot * i + slot / 2;
      const v = vals[i];
      const top = y(v);
      const h = padT + innerH - top;
      if (v > 0) {
        svg += `<rect x="${cx - bw / 2}" y="${top}" width="${bw}" height="${Math.max(h, 2)}" rx="8" fill="${m.color}"/>`;
        svg += `<text class="val-label" x="${cx}" y="${top - 6}" text-anchor="middle">${metric === 'sleep' ? Math.round(v * 10) / 10 : fmt(v)}</text>`;
      } else {
        svg += `<rect x="${cx - bw / 2}" y="${padT + innerH - 3}" width="${bw}" height="3" rx="1.5" fill="var(--line)"/>`;
      }
      svg += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${d === today() ? 'Today' : shortDay(d)}</text>`;
    });
    svg += '</svg>';
    $('weekChart').innerHTML = svg;

    const logged = vals.filter(v => v > 0);
    const avg = logged.length ? logged.reduce((a, b) => a + b, 0) / logged.length : 0;
    const hit = goal ? vals.filter(v => v >= goal).length : 0;
    $('weekSummary').textContent = logged.length
      ? `Average on logged days: ${metric === 'sleep' || metric === 'mood' ? avg.toFixed(1) : fmt(Math.round(avg))}${m.unit}.` + (goal ? ` Goal reached on ${hit} of 7 days.` : '')
      : `No ${m.label.toLowerCase()} logged in the last 7 days.`;
  }

  // ---------- workouts ----------
  function renderWorkouts() {
    const list = [...data.workouts].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    $('workoutList').innerHTML = list.map(w => `
      <li>
        <div class="dot">${esc(w.type.charAt(0))}</div>
        <div class="info">
          <strong>${esc(w.type)} · ${w.minutes} min</strong>
          <span>${niceDate(w.date)}${w.calories ? ' · ' + fmt(w.calories) + ' kcal burned' : ''}</span>
        </div>
        <button class="x" data-del="${esc(w.id)}" aria-label="Delete ${esc(w.type)} workout">&times;</button>
      </li>`).join('');
    $('workoutEmpty').hidden = list.length > 0;

    const week = new Set(lastDays(7));
    const wk = data.workouts.filter(w => week.has(w.date));
    const mins = wk.reduce((a, w) => a + w.minutes, 0);
    const kcal = wk.reduce((a, w) => a + (w.calories || 0), 0);
    $('workoutSummary').textContent = `This week: ${wk.length} ${wk.length === 1 ? 'workout' : 'workouts'}, ${fmt(mins)} min, ${fmt(kcal)} kcal burned`;
  }

  // ---------- body ----------
  function latestWeight() {
    const dates = Object.keys(data.logs).filter(d => data.logs[d].weight).sort();
    return dates.length ? { date: dates[dates.length - 1], kg: data.logs[dates[dates.length - 1]].weight } : null;
  }

  function bmiInfo(kg, cm) {
    const bmi = kg / Math.pow(cm / 100, 2);
    const cat = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy range' : bmi < 30 ? 'Overweight' : 'Obesity range';
    return { bmi, cat };
  }

  function renderBody() {
    const lw = latestWeight();
    const h = num(data.profile.height);
    const gw = num(data.profile.goalWeight);
    const stats = [];

    stats.push(`<div class="stat"><div class="label">Current weight</div>
      <div class="big">${lw ? lw.kg + ' kg' : '—'}</div>
      <div class="note">${lw ? 'Logged ' + niceDate(lw.date) : 'Log your weight on the dashboard'}</div></div>`);

    if (lw && h) {
      const b = bmiInfo(lw.kg, h);
      stats.push(`<div class="stat"><div class="label">BMI</div>
        <div class="big">${b.bmi.toFixed(1)}</div>
        <div class="note">${b.cat}. A rough guide only; it ignores muscle and body shape.</div></div>`);
    } else {
      stats.push(`<div class="stat"><div class="label">BMI</div><div class="big">—</div>
        <div class="note">Add your height in Profile and log a weight.</div></div>`);
    }

    if (lw && gw) {
      const diff = lw.kg - gw;
      stats.push(`<div class="stat"><div class="label">Goal weight</div>
        <div class="big">${gw} kg</div>
        <div class="note">${Math.abs(diff) < 0.05 ? 'You are at your goal.' : Math.abs(diff).toFixed(1) + ' kg ' + (diff > 0 ? 'to lose' : 'to gain')}</div></div>`);
    } else {
      stats.push(`<div class="stat"><div class="label">Goal weight</div><div class="big">${gw ? gw + ' kg' : '—'}</div>
        <div class="note">${gw ? 'Log a weight to see progress' : 'Set one in Profile'}</div></div>`);
    }
    const hrDates = Object.keys(data.logs).filter(d => data.logs[d].hr).sort();
    const lastHr = hrDates.length ? data.logs[hrDates[hrDates.length - 1]] : null;
    stats.push(`<div class="stat"><div class="label">Resting heart rate</div>
      <div class="big">${lastHr ? lastHr.hr + ' bpm' : '—'}</div>
      <div class="note">${lastHr ? 'Logged ' + niceDate(hrDates[hrDates.length - 1]) : 'Log it on the dashboard'}</div></div>`);
    const moods = lastDays(7).map(d => getLog(d).mood).filter(Boolean);
    const moodAvg = moods.length ? moods.reduce((a, b) => a + b, 0) / moods.length : 0;
    stats.push(`<div class="stat"><div class="label">Mood, 7-day average</div>
      <div class="big">${moods.length ? moodAvg.toFixed(1) + ' / 5' : '—'}</div>
      <div class="note">${moods.length ? moods.length + ' of 7 days logged' : 'Log your mood on the dashboard'}</div></div>`);
    $('bodyStats').innerHTML = stats.join('');

    // weight line chart (last 30 entries)
    const pts = Object.keys(data.logs).filter(d => data.logs[d].weight).sort().slice(-30)
      .map(d => ({ d, v: data.logs[d].weight }));
    if (pts.length < 2) {
      $('weightChart').innerHTML = '<p class="empty">Log your weight on at least two different days to see a trend.</p>';
      return;
    }
    const W = 640, H = 250, padL = 40, padR = 14, padT = 16, padB = 30;
    const vs = pts.map(p => p.v);
    let lo = Math.min(...vs, gw || Infinity), hi = Math.max(...vs, gw || -Infinity);
    if (hi - lo < 2) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
    const x = i => padL + (i / (pts.length - 1)) * (W - padL - padR);
    const y = v => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);

    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight trend">`;
    for (let i = 0; i <= 3; i++) {
      const v = lo + ((hi - lo) * i) / 3;
      svg += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/>`;
      svg += `<text x="${padL - 8}" y="${y(v) + 4}" text-anchor="end">${v.toFixed(1)}</text>`;
    }
    if (gw) {
      svg += `<line class="goal-line" x1="${padL}" x2="${W - padR}" y1="${y(gw)}" y2="${y(gw)}"/>`;
      svg += `<text x="${W - padR}" y="${y(gw) - 5}" text-anchor="end">Goal ${gw}</text>`;
    }
    svg += `<polyline fill="none" stroke="var(--weight)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" points="${pts.map((p, i) => x(i) + ',' + y(p.v)).join(' ')}"/>`;
    pts.forEach((p, i) => { svg += `<circle cx="${x(i)}" cy="${y(p.v)}" r="4.5" fill="var(--card)" stroke="var(--weight)" stroke-width="3"><title>${niceDate(p.d)}: ${p.v} kg</title></circle>`; });
    const labelIdx = [0, Math.floor((pts.length - 1) / 2), pts.length - 1];
    [...new Set(labelIdx)].forEach(i => {
      const anchor = i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle';
      svg += `<text x="${x(i)}" y="${H - 8}" text-anchor="${anchor}">${new Date(pts[i].d + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</text>`;
    });
    svg += '</svg>';
    $('weightChart').innerHTML = svg;
  }

  // ---------- profile ----------
  function fillProfile() {
    const p = data.profile;
    $('pName').value = p.name || users[email].name;
    $('pHeight').value = p.height;
    $('pGoalWeight').value = p.goalWeight;
    $('gSteps').value = p.goals.steps;
    $('gWater').value = p.goals.water;
    $('gSleep').value = p.goals.sleep;
    $('gCalories').value = p.goals.calories;
  }

  // ---------- views ----------
  const VIEWS = ['overview', 'workouts', 'meals', 'body', 'profile'];
  function showView(v) {
    if (!VIEWS.includes(v)) v = 'overview';
    VIEWS.forEach(n => ($('view-' + n).hidden = n !== v));
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
    if (v === 'overview') { renderGoals(); renderWeekChart(); }
    if (v === 'workouts') renderWorkouts();
    if (v === 'meals') renderMeals();
    if (v === 'body') renderBody();
    if (v === 'profile') fillProfile();
    window.scrollTo(0, 0);
  }

  $('nav').addEventListener('click', e => {
    const b = e.target.closest('button[data-view]');
    if (!b) return;
    location.hash = b.dataset.view;
  });
  window.addEventListener('hashchange', () => showView(location.hash.slice(1)));

  // ---------- events: log ----------
  $('logForm').addEventListener('submit', e => {
    e.preventDefault();
    const t = today();
    const cur = getLog(t);
    const steps = num($('fSteps').value), water = num($('fWater').value), cal = num($('fCalories').value);
    const sleep = num($('fSleep').value), weight = num($('fWeight').value);
    const mood = num($('fMood').value), hr = num($('fHr').value);
    const patch = {};
    let changed = false;

    const bad = (v, min, max) => !isNaN(v) && (v < min || v > max);
    if (bad(steps, 0, 200000) || bad(water, 0, 10000) || bad(cal, 0, 10000) || bad(sleep, 0, 24) || bad(weight, 20, 400) || bad(hr, 30, 220)) {
      return toast('One of the values is out of range. Please check it.');
    }
    if (!isNaN(steps)) { patch.steps = cur.steps + Math.round(steps); changed = true; }
    if (!isNaN(water)) { patch.water = cur.water + Math.round(water); changed = true; }
    if (!isNaN(cal))   { patch.calories = cur.calories + Math.round(cal); changed = true; }
    if (!isNaN(sleep)) { patch.sleep = Math.round(sleep * 10) / 10; changed = true; }
    if (!isNaN(weight)) { patch.weight = Math.round(weight * 10) / 10; changed = true; }
    if (!isNaN(mood)) { patch.mood = mood; changed = true; }
    if (!isNaN(hr)) { patch.hr = Math.round(hr); changed = true; }

    if (!changed) return toast('Enter at least one value.');
    setLog(t, patch);
    save();
    e.target.reset();
    renderGoals(); renderWeekChart();
    toast('Saved');
  });

  document.querySelectorAll('[data-water]').forEach(b => b.addEventListener('click', () => {
    const t = today();
    setLog(t, { water: getLog(t).water + Number(b.dataset.water) });
    save(); renderGoals(); renderWeekChart();
    toast(`Added ${b.dataset.water} ml of water`);
  }));

  $('resetToday').addEventListener('click', () => {
    if (!confirm("Reset today's log? Steps, water, food, sleep and weight for today will be cleared.")) return;
    delete data.logs[today()];
    data.meals = data.meals.filter(m => m.date !== today());
    save(); renderGoals(); renderWeekChart();
    toast("Today's log was reset");
  });

  $('metricTabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-metric]');
    if (!b) return;
    metric = b.dataset.metric;
    document.querySelectorAll('#metricTabs button').forEach(x => x.classList.toggle('active', x === b));
    renderWeekChart();
  });

  // ---------- events: workouts ----------
  $('wDate').value = today();
  $('wDate').max = today();

  $('workoutForm').addEventListener('submit', e => {
    e.preventDefault();
    const minutes = Math.round(num($('wMinutes').value));
    const cal = num($('wCalories').value);
    const date = $('wDate').value;
    if (!date || date > today()) return toast('Pick a valid date (not in the future).');
    if (!(minutes >= 1 && minutes <= 600)) return toast('Duration must be between 1 and 600 minutes.');
    data.workouts.push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      type: $('wType').value,
      date,
      minutes,
      calories: isNaN(cal) ? 0 : Math.round(cal)
    });
    save();
    e.target.reset();
    $('wDate').value = today();
    renderWorkouts();
    toast('Workout added');
  });

  $('workoutList').addEventListener('click', e => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    data.workouts = data.workouts.filter(w => w.id !== b.dataset.del);
    save(); renderWorkouts();
  });

  // ---------- events: profile ----------
  $('profileForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('pName').value.trim();
    if (!name) return toast('Name cannot be empty.');
    const h = num($('pHeight').value), gw = num($('pGoalWeight').value);
    if (!isNaN(h) && (h < 80 || h > 250)) return toast('Height must be between 80 and 250 cm.');
    if (!isNaN(gw) && (gw < 20 || gw > 400)) return toast('Goal weight must be between 20 and 400 kg.');

    const goals = {
      steps: num($('gSteps').value), water: num($('gWater').value),
      sleep: num($('gSleep').value), calories: num($('gCalories').value)
    };
    if (Object.values(goals).some(v => isNaN(v) || v <= 0)) return toast('Fill in all daily goals with positive numbers.');

    data.profile = { name, height: isNaN(h) ? '' : h, goalWeight: isNaN(gw) ? '' : gw, goals };
    save();
    renderUser();
    toast('Profile saved');
  });

  // ---------- account ----------
  function logout() {
    localStorage.removeItem(SESSION);
    location.replace('login.html');
  }
  $('logoutBtn').addEventListener('click', logout);
  $('logoutBtn2').addEventListener('click', logout);

  $('exportBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ email, ...data }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'vitaltrack-data.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('deleteBtn').addEventListener('click', () => {
    if (!confirm('Delete your account and all health data from this browser? This cannot be undone.')) return;
    const u = { ...users };
    delete u[email];
    localStorage.setItem(USERS, JSON.stringify(u));
    localStorage.removeItem(KEY);
    localStorage.removeItem('fh_lock_' + email);
    logout();
  });

  // Keep tabs in sync / log out everywhere
  window.addEventListener('storage', e => {
    if (e.key === SESSION && !e.newValue) location.replace('login.html');
  });

  // ---------- meals ----------
  $('mDate').value = today();
  $('mDate').max = today();

  function renderMeals() {
    const date = $('mDate').value || today();
    const list = data.meals.filter(m => m.date === date);
    const total = list.reduce((a, m) => a + m.kcal, 0);
    const goal = data.profile.goals.calories;

    $('mealList').innerHTML = list.map(m => `
      <li>
        <div class="dot">${esc(m.type.charAt(0))}</div>
        <div class="info">
          <strong>${esc(m.name)}</strong>
          <span>${esc(m.type)} · ${fmt(m.kcal)} kcal</span>
        </div>
        <button class="x" data-del="${esc(m.id)}" aria-label="Delete ${esc(m.name)}">&times;</button>
      </li>`).join('');
    $('mealEmpty').hidden = list.length > 0;
    $('mealListTitle').textContent = date === today() ? 'Today' : niceDate(date);
    $('mealSummary').textContent = `${fmt(total)} kcal from meals of ${fmt(goal)} kcal goal` +
      (getLog(date).calories > total ? ` (${fmt(getLog(date).calories)} kcal including quick-logged food)` : '');
  }

  $('mDate').addEventListener('change', renderMeals);

  $('mealForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('mName').value.trim();
    const kcal = Math.round(num($('mKcal').value));
    const date = $('mDate').value;
    if (!name) return toast('Enter what you ate.');
    if (!(kcal >= 0 && kcal <= 5000)) return toast('Calories must be between 0 and 5000.');
    if (!date || date > today()) return toast('Pick a valid date (not in the future).');

    data.meals.push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      type: $('mType').value, name, kcal, date
    });
    setLog(date, { calories: getLog(date).calories + kcal });
    save();
    $('mName').value = '';
    $('mKcal').value = '';
    $('mName').focus();
    renderMeals();
    toast('Meal added');
  });

  $('mealList').addEventListener('click', e => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    const meal = data.meals.find(m => m.id === b.dataset.del);
    if (!meal) return;
    data.meals = data.meals.filter(m => m.id !== meal.id);
    setLog(meal.date, { calories: Math.max(0, getLog(meal.date).calories - meal.kcal) });
    save(); renderMeals();
  });

  // ---------- CSV export ----------
  // Text cells starting with = + - @ are prefixed so spreadsheets never run them as formulas.
  function csvCell(v) {
    if (v == null) return '';
    let t = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  function downloadCsv(name, header, rows) {
    const csv = [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  document.querySelectorAll('[data-csv]').forEach(btn => btn.addEventListener('click', () => {
    const kind = btn.dataset.csv;
    if (kind === 'daily') {
      const rows = Object.keys(data.logs).sort().map(d => {
        const l = getLog(d);
        return [d, l.steps, l.water, l.sleep, l.calories, l.weight, l.mood, l.hr];
      });
      downloadCsv('vitaltrack-daily-log.csv', ['date', 'steps', 'water_ml', 'sleep_hours', 'food_kcal', 'weight_kg', 'mood_1_to_5', 'resting_hr_bpm'], rows);
    } else if (kind === 'meals') {
      const rows = [...data.meals].sort((a, b) => a.date.localeCompare(b.date))
        .map(m => [m.date, m.type, m.name, m.kcal]);
      downloadCsv('vitaltrack-meals.csv', ['date', 'meal', 'name', 'kcal'], rows);
    } else {
      const rows = [...data.workouts].sort((a, b) => a.date.localeCompare(b.date))
        .map(w => [w.date, w.type, w.minutes, w.calories]);
      downloadCsv('vitaltrack-workouts.csv', ['date', 'type', 'minutes', 'kcal_burned'], rows);
    }
    toast('CSV downloaded');
  }));

  // ---------- security: change password and recovery code ----------
  const { randomSalt, hashPassword, newRecoveryCode, normalizeCode } = window.FH;
  const saveUsers = () => localStorage.setItem(USERS, JSON.stringify(users));
  const passwordOk = async pw => (await hashPassword(pw, users[email].salt)) === users[email].hash;

  $('pwForm').addEventListener('submit', async e => {
    e.preventDefault();
    const cur = $('spCurrent').value, nw = $('spNew').value, cf = $('spConfirm').value;
    if (!(await passwordOk(cur))) return toast('Current password is wrong.');
    if (nw.length < 8 || !/[A-Za-z]/.test(nw) || !/\d/.test(nw)) return toast('New password needs 8+ characters with a letter and a number.');
    if (nw !== cf) return toast('New passwords do not match.');
    const salt = randomSalt();
    users[email] = { ...users[email], salt, hash: await hashPassword(nw, salt) };
    saveUsers();
    e.target.reset();
    toast('Password changed');
  });

  $('rcForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!(await passwordOk($('rcPassword').value))) return toast('Current password is wrong.');
    const code = newRecoveryCode();
    const recSalt = randomSalt();
    users[email] = { ...users[email], recSalt, recHash: await hashPassword(normalizeCode(code), recSalt) };
    saveUsers();
    e.target.reset();
    $('rcCode').textContent = code;
    $('rcResult').hidden = false;
    toast('New recovery code created. Save it now.');
  });

  $('rcCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('rcCode').textContent); toast('Copied'); }
    catch { toast('Select the code and copy it manually.'); }
  });

  // ---------- init ----------
  renderUser();
  showView(location.hash.slice(1));
})();

(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COMPANY = 'Roshani Technologies Pvt. Ltd.';
  const BODY_FONT = "'DM Sans', system-ui, sans-serif";
  const DISPLAY_FONT = "'Space Grotesk', system-ui, sans-serif";
  const MONO_FONT = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  const view = $('#view');
  let COURSES = [], QUALS = [], CATS = [];
  let homeCat = 'pdm', homeQuery = '', welcomed = false;
  const logoMarkImg = new Image();
  logoMarkImg.src = '/logo-mark.png';

  /* ---------------------------------------------------------------- theme */
  (function initTheme() {
    const KEY = 'rtpl_theme';
    const btn = $('#theme-toggle');
    const apply = mode => {
      const light = mode === 'light';
      document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
      if (btn) {
        btn.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
        const icon = $('.theme-icon', btn), label = $('.theme-label', btn);
        if (icon) icon.textContent = light ? '🌙' : '☀️';
        if (label) label.textContent = light ? 'Dark' : 'Light';
      }
    };
    let saved = 'dark';
    try { saved = localStorage.getItem(KEY) || 'dark'; } catch { }
    apply(saved);
    if (btn) {
      btn.addEventListener('click', () => {
        const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
        apply(next);
        try { localStorage.setItem(KEY, next); } catch { }
      });
    }
  })();

  const SVG = {
    pdm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.79 1 1.51 1H21a2 2 0 0 1 0 4h-.09c-.72 0-1.25.4-1.51 1z"/></svg>',
    aec: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 9v12"/><path d="M15 9v12"/><path d="M9 13h6"/><path d="M9 17h6"/></svg>',
    pro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5"/></svg>',
    course: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    dl: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  };
  const catIconHtml = (c, cat) => {
    if (c && c.logo) return `<img src="${esc(c.logo)}" alt="${esc(c.title)} logo" loading="lazy">`;
    if (c && c.icon) return esc(c.icon);
    return SVG[(cat && cat.id) || (c && c.category)] || SVG.course;
  };

  /* ---------------------------------------------------------------- helpers */
  async function api(path, body) {
    let res;
    try {
      res = await fetch(path, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw { message: 'Network problem. Please check your connection and try again.' };
    }
    let data = {};
    try { data = await res.json(); } catch { }
    if (!res.ok) throw { ...data, status: res.status, message: data.error || 'Something went wrong. Please try again.' };
    return data;
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 4200);
  }

  const normPhone = v => {
    let d = String(v || '').replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    return d;
  };

  $('#year').textContent = new Date().getFullYear();

  /* ---------------------------------------------------------------- confetti */
  const confetti = (() => {
    const c = $('#confetti'), ctx = c.getContext('2d');
    let parts = [], raf = 0, dpr = 1;
    const colors = ['#ffc857', '#ff9f43', '#22d3c5', '#ff6b6b', '#ffffff', '#7aa2ff'];
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      c.width = innerWidth * dpr; c.height = innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    addEventListener('resize', resize); resize();
    function burst(x, y, n = 150) {
      if (reduceMotion) return;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = 5 + Math.random() * 11;
        parts.push({
          x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 6,
          rot: Math.random() * 6, vr: (Math.random() - .5) * .4,
          w: 6 + Math.random() * 8, h: 4 + Math.random() * 6,
          color: colors[(Math.random() * colors.length) | 0],
          circle: Math.random() < .25, life: 0, max: 110 + Math.random() * 70,
        });
      }
      if (!raf) raf = requestAnimationFrame(loop);
    }
    function loop() {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      parts = parts.filter(p => p.life < p.max && p.y < innerHeight + 40);
      for (const p of parts) {
        p.life++; p.vy += .32; p.vx *= .985; p.vy *= .985;
        p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
        ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color;
        if (p.circle) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2.2, 0, 7); ctx.fill(); }
        else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      raf = parts.length ? requestAnimationFrame(loop) : 0;
      if (!raf) ctx.clearRect(0, 0, innerWidth, innerHeight);
    }
    return { burst };
  })();

  /* ---------------------------------------------------------------- home page */
  const catOf = id => CATS.find(c => c.id === id) || {};

  function drawGrid() {
    const q = homeQuery.trim().toLowerCase();
    const list = q ? COURSES.filter(c => c.title.toLowerCase().includes(q))
      : COURSES.filter(c => c.category === homeCat);
    const grid = $('#grid');
    grid.innerHTML = list.length ? list.map(c => {
      const cat = catOf(c.category);
      return `
    <a class="card" href="#/course/${esc(c.id)}">
      <div class="card-top"><div class="icon">${catIconHtml(c, cat)}</div><span class="ctag">${esc(cat.short || '')}</span></div>
      <h3>${esc(c.title)}</h3>
      ${c.short ? `<p>${esc(c.short)}</p>` : ''}
      <span class="cta">Select &amp; scratch <b>→</b></span>
    </a>`;
    }).join('') : `<p class="empty">No course matches “${esc(homeQuery)}”. Try a different keyword.</p>`;
    document.querySelectorAll('.cat').forEach(t => {
      const on = !q && t.dataset.cat === homeCat;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function renderHome(catId) {
    if (catId && CATS.some(c => c.id === catId)) homeCat = catId;
    homeQuery = '';
    view.innerHTML = `
  <div class="page-in">
    <section class="hero">
      <span class="eyebrow">${esc(COMPANY)}</span>
      <h1 class="display">Pick a course, register &amp; scratch your offer.</h1>
      <p class="sub">Choose from our PDM, AEC or Professional training programs, enter your details, and scratch your coupon to reveal an instant fee discount.</p>
    </section>
    <div class="cats" role="tablist" aria-label="Course categories">
      ${CATS.map(c => `
        <button class="cat" role="tab" type="button" data-cat="${esc(c.id)}">
          <span class="ci">${SVG[c.id] || esc(c.icon || '')}</span>
          <span class="ct"><b>${esc(c.title)}</b><small>${esc(c.blurb || '')}</small></span>
          <span class="count">${COURSES.filter(x => x.category === c.id).length}<small>courses</small></span>
        </button>`).join('')}
    </div>
    <div class="searchbar">
      <input id="q" type="search" placeholder="Search all ${COURSES.length} courses (e.g. AutoCAD, Revit, SolidWorks, BIM)…" autocomplete="off" aria-label="Search courses">
    </div>
    <section class="grid" id="grid" aria-live="polite"></section>
    <p class="fine">Limited to one coupon per person across all courses.</p>
    <section class="leadership-sec" aria-label="Our Leadership">
      <div class="leadership-head">
        <span class="eyebrow">Our Leadership</span>
        <h2>Meet Our Team</h2>
      </div>
      <div class="team-grid">
        <article class="team-card">
          <div class="team-photo"><img src="/team/dipak-shah.jpg" alt="Dipak O Shah" loading="lazy"></div>
          <h3>Dipak O Shah</h3>
          <span>Director</span>
        </article>
        <article class="team-card">
          <div class="team-photo"><img src="/team/jagruti-mam.jpg" alt="Jagruti D Shah" loading="lazy"></div>
          <h3>Jagruti D Shah</h3>
          <span>Director</span>
        </article>
        <article class="team-card">
          <div class="team-photo"><img src="/team/roshani-mam.jpg" alt="Roshani Mam" loading="lazy"></div>
          <h3>Roshani Mam</h3>
          <span>Leadership</span>
        </article>
        <article class="team-card">
          <div class="team-photo"><img src="/team/ujala-shah.jpg" alt="Ujala D Shah" loading="lazy"></div>
          <h3>Ujala D Shah</h3>
          <span>Technical Director</span>
        </article>
        <article class="team-card">
          <div class="team-photo"><img src="/team/nachiket-shah.jpg" alt="Nachiket D Shah" loading="lazy"></div>
          <h3>Nachiket D Shah</h3>
          <span>CEO</span>
        </article>
      </div>
    </section>
  </div>`;

    drawGrid();
    document.querySelectorAll('.cat').forEach(t => t.addEventListener('click', () => {
      homeCat = t.dataset.cat; homeQuery = ''; $('#q').value = '';
      history.replaceState(null, '', '#/cat/' + homeCat);
      drawGrid();
    }));
    $('#q').addEventListener('input', e => { homeQuery = e.target.value; drawGrid(); });
  }

  /* ---------------------------------------------------------------- course page */
  function renderCourse(c) {
    const cat = catOf(c.category), icon = catIconHtml(c, cat);
    const desc = c.description || `${c.title} is part of our ${cat.title || 'course'} programme at ${COMPANY}${COMPANY.endsWith('.') ? '' : '.'}`;
    const chips = [c.duration, c.mode, c.fee, cat.short].filter(Boolean);
    view.innerHTML = `
  <div class="wrap page-in">
    <a class="back" href="#/cat/${esc(c.category)}">← Back to ${esc(cat.short || 'all')} courses</a>

    <section class="course-head">
      <div class="icon-lg">${icon}</div>
      <div><p class="kicker">${esc(cat.title || COMPANY)}</p><h1>${esc(c.title)}</h1></div>
    </section>

    <section class="panel">
      <p class="lead">${esc(desc)}</p>
      <div class="chips">${chips.map(x => `<span>${esc(x)}</span>`).join('')}</div>
      ${(c.highlights || []).length ? `<h3>What you get</h3>
      <ul class="ticks">${c.highlights.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
    </section>

    <div class="step"><span class="step-n">1</span><h2>Your details</h2></div>
    <form class="panel" id="form" novalidate>
      <div class="fields">
        <div class="field full"><label>Selected course</label><div class="readonly">${icon} <span>${esc(c.title)}</span></div></div>
        <div class="field"><label for="f-name">Full name <em>*</em></label>
          <input id="f-name" name="name" autocomplete="name" maxlength="80" required><span class="err" data-for="name"></span></div>
        <div class="field"><label for="f-email">Email <em>*</em></label>
          <input id="f-email" name="email" type="email" autocomplete="email" maxlength="120" required><span class="err" data-for="email"></span></div>
        <div class="field"><label for="f-phone">Mobile number <em>*</em></label>
          <div class="phone"><span>+91</span><input id="f-phone" name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="14" required></div>
          <span class="err" data-for="phone"></span></div>
        <div class="field"><label for="f-city">City <em>*</em></label>
          <input id="f-city" name="city" autocomplete="address-level2" maxlength="60" required><span class="err" data-for="city"></span></div>
        <div class="field full"><label for="f-qual">Qualification <em>*</em></label>
          <select id="f-qual" name="qualification" required>
            <option value="">Select…</option>${QUALS.map(q => `<option>${esc(q)}</option>`).join('')}
          </select><span class="err" data-for="qualification"></span></div>
        <div class="field full"><label for="f-msg">Any question about this course? (optional)</label>
          <textarea id="f-msg" name="message" maxlength="500"></textarea></div>
        <div class="field full">
          <label class="check"><input type="checkbox" name="consent">
            <span>I agree to be contacted by ${esc(COMPANY)} about this course and my coupon. <em style="color:var(--red)">*</em></span></label>
          <span class="err" data-for="consent"></span></div>
        <div class="full banner" id="banner" role="alert"></div>
        <div class="full"><button class="btn" id="submit" type="submit">Unlock my coupon</button></div>
      </div>
    </form>

    <div class="step"><span class="step-n">2</span><h2>Scratch your coupon</h2></div>
    <div class="ticket-wrap" id="ticket-wrap">
      <div class="ticket" id="ticket">
        <div class="ticket-head">
          <span class="logo sm"><img src="/logo-mark.png" alt="Roshani Technologies"></span>
          <div><b>ROSHANI TECHNOLOGIES PVT. LTD.</b><small>COURSE OFFER COUPON</small></div>
        </div>
        <div class="ticket-body">
          <div class="scratch" id="scratch">
            <div class="reveal" id="reveal"><span class="loading">Revealing your prize…</span></div>
            <canvas class="foil" id="foil" aria-label="Scratch area"></canvas>
            <div class="glint"></div>
            <canvas class="sparks" id="sparks"></canvas>
            <div class="lock">
              <svg viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <g class="shackle"><path d="M7 11V7a5 5 0 0 1 10 0v4"/></g><rect x="4" y="11" width="16" height="10" rx="2.5" fill="#f59e0b22"/>
              </svg>
              <span>Submit your details above to unlock this coupon</span>
            </div>
          </div>
          <div class="ticket-holder" id="ticket-holder" hidden><span>Issued to</span><strong id="holder-name"></strong></div>
          <p class="ticket-foot">ONE COUPON PER PERSON · ${esc(c.title.toUpperCase())}</p>
          <p class="ticket-tnc"><a class="foot-link" href="#/terms">* Terms and Conditions Apply</a></p>
        </div>
      </div>
    </div>
    <p class="status" id="status" aria-live="polite"></p>
    <div class="ticket-actions" id="ticket-actions" hidden>
      <button class="btn download-btn" id="download" type="button">${SVG.dl} Download Coupon</button>
    </div>
    <button class="linkbtn" id="auto" type="button" hidden>Can't scratch? Reveal my prize</button>
  </div>`;

    const coupon = initCoupon(c);
    initForm(c, coupon);
  }

  /* ---------------------------------------------------------------- form */
  function initForm(course, coupon) {
    const form = $('#form'), submit = $('#submit'), banner = $('#banner');
    const rules = {
      name: v => v.trim().length >= 2 || 'Please enter your full name.',
      email: v => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) || 'Please enter a valid email address.',
      phone: v => /^[6-9]\d{9}$/.test(normPhone(v)) || 'Please enter a valid 10-digit mobile number.',
      city: v => v.trim().length >= 2 || 'Please enter your city.',
      qualification: v => !!v || 'Please choose your qualification.',
    };
    const setErr = (field, msg) => {
      const el = form.querySelector(`.err[data-for="${field}"]`);
      const input = form.elements[field];
      if (el) el.textContent = msg || '';
      if (input && input.type !== 'checkbox') input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    };
    const showBanner = (kind, msg) => {
      banner.className = 'full banner show ' + kind;
      banner.textContent = msg;
    };
    Object.keys(rules).forEach(f => form.elements[f].addEventListener('input', () => setErr(f, '')));

    form.addEventListener('submit', async e => {
      e.preventDefault();
      banner.className = 'full banner';
      let firstBad = null;
      for (const [f, rule] of Object.entries(rules)) {
        const r = rule(form.elements[f].value);
        setErr(f, r === true ? '' : r);
        if (r !== true && !firstBad) firstBad = form.elements[f];
      }
      const consent = form.elements.consent.checked;
      setErr('consent', consent ? '' : 'Please tick the consent box to continue.');
      if (!consent && !firstBad) firstBad = form.elements.consent;
      if (firstBad) { firstBad.focus(); return; }

      submit.disabled = true;
      submit.innerHTML = '<span class="spin"></span> Saving…';
      try {
        const res = await api('/api/register', {
          courseId: course.id,
          name: form.elements.name.value, email: form.elements.email.value,
          phone: form.elements.phone.value, city: form.elements.city.value,
          qualification: form.elements.qualification.value,
          message: form.elements.message.value, consent,
        });
        [...form.elements].forEach(el => { if (el !== submit) el.disabled = true; });
        submit.disabled = true;
        submit.classList.add('ok');
        submit.textContent = '✓ Details received';
        showBanner('good', 'Your coupon is unlocked. Scratch it below to reveal your prize!');
        coupon.unlock(res.token, form.elements.name.value.trim());
      } catch (err) {
        submit.disabled = false;
        submit.textContent = 'Unlock my coupon';
        if (err.field && err.status === 400) {
          setErr(err.field, err.message);
          const el = form.elements[err.field]; if (el) el.focus();
        } else {
          if (Array.isArray(err.fields)) {
            err.fields.forEach(f => setErr(f, f === 'email' ? 'Use a unique email ID.' : f === 'phone' ? 'Use a unique mobile number.' : err.message));
            const el = form.elements[err.fields[0]]; if (el) el.focus();
          }
          showBanner('bad', err.message);
        }
      }
    });
  }

  /* ---------------------------------------------------------------- scratch coupon */
  function initCoupon(course) {
    const ticket = $('#ticket'), wrap = $('#ticket-wrap'), scratchEl = $('#scratch');
    const foil = $('#foil'), spark = $('#sparks'), reveal = $('#reveal');
    const status = $('#status'), autoBtn = $('#auto');
    const holder = $('#ticket-holder'), holderName = $('#holder-name');
    const actions = $('#ticket-actions'), dlBtn = $('#download');
    const fctx = foil.getContext('2d', { willReadFrequently: true });
    const sctx = spark.getContext('2d');
    const st = { unlocked: false, token: null, claim: null, result: null, done: false, drawing: false, touched: false, last: null };
    let W = 0, H = 0, dpr = 1;

    function size() {
      const r = scratchEl.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.round(r.width); H = Math.round(r.height);
      for (const cv of [foil, spark]) { cv.width = W * dpr; cv.height = H * dpr; }
      fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintFoil();
    }

    function paintFoil() {
      const c = fctx;
      c.save();
      c.globalCompositeOperation = 'source-over';
      c.clearRect(0, 0, W, H);
      const g = c.createLinearGradient(0, 0, W, H);
      [[0, '#b9c4d2'], [.2, '#f5f8fc'], [.42, '#a6b3c4'], [.62, '#eef2f7'], [.82, '#aebbcb'], [1, '#dfe6ee']]
        .forEach(([o, col]) => g.addColorStop(o, col));
      c.fillStyle = g; c.fillRect(0, 0, W, H);

      // brushed-metal noise
      for (let i = 0; i < (W * H) / 9; i++) {
        const v = (Math.random() * 255) | 0;
        c.fillStyle = `rgba(${v},${v},${v},.07)`;
        c.fillRect(Math.random() * W, Math.random() * H, 1.4, 1.4);
      }

      // diagonal repeating company name
      c.save();
      c.translate(W / 2, H / 2); c.rotate(-0.38);
      c.font = `800 11px ${BODY_FONT}`; c.fillStyle = 'rgba(46,66,92,.24)';
      const t = 'ROSHANI TECHNOLOGIES PVT. LTD.   ✦   ';
      const tw = c.measureText(t).width;
      for (let y = -H, row = 0; y <= H; y += 25, row++) {
        for (let x = -W - tw; x <= W + tw; x += tw) c.fillText(t, x + (row % 2 ? tw / 2 : 0), y);
      }
      c.restore();

      // centre plate with the coupon name
      const name = 'ROSHANI TECHNOLOGIES PVT. LTD.';
      let fs = 21;
      c.font = `700 ${fs}px ${DISPLAY_FONT}`;
      while (c.measureText(name).width > W * 0.78 && fs > 10) { fs--; c.font = `700 ${fs}px ${DISPLAY_FONT}`; }
      const nw = c.measureText(name).width, pw = nw + 44, ph = 82, px = (W - pw) / 2, py = (H - ph) / 2;
      c.fillStyle = '#0f2942';
      c.beginPath(); c.roundRect ? c.roundRect(px, py, pw, ph, 12) : c.rect(px, py, pw, ph); c.fill();
      c.strokeStyle = 'rgba(245,158,11,.85)'; c.lineWidth = 1.5; c.stroke();
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = '#fde68a'; c.fillText(name, W / 2, py + 31);
      c.font = `700 11.5px ${BODY_FONT}`; c.fillStyle = '#ffffff';
      c.fillText('SCRATCH HERE TO REVEAL YOUR OFFER', W / 2, py + 58);

      // bevel
      c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 3; c.strokeRect(1.5, 1.5, W - 3, H - 3);
      c.restore();
    }

    /* ---- sparkle particles while scratching */
    let sp = [], spRaf = 0;
    function emit(p) {
      if (reduceMotion) return;
      for (let i = 0; i < 2; i++) {
        sp.push({
          x: p.x, y: p.y, vx: (Math.random() - .5) * 3, vy: -Math.random() * 2.4 - .4,
          life: 0, max: 26 + Math.random() * 16, s: 1.5 + Math.random() * 2.5,
          c: ['#fff', '#ffc857', '#fff2c4', '#22d3c5'][(Math.random() * 4) | 0]
        });
      }
      if (!spRaf) spRaf = requestAnimationFrame(sparkLoop);
    }
    function sparkLoop() {
      sctx.clearRect(0, 0, W, H);
      sp = sp.filter(p => p.life < p.max);
      for (const p of sp) {
        p.life++; p.x += p.vx; p.y += p.vy; p.vy += .08;
        sctx.globalAlpha = 1 - p.life / p.max; sctx.fillStyle = p.c;
        sctx.beginPath(); sctx.arc(p.x, p.y, p.s, 0, 7); sctx.fill();
      }
      sctx.globalAlpha = 1;
      spRaf = sp.length ? requestAnimationFrame(sparkLoop) : 0;
    }

    /* ---- scratching */
    const pt = e => {
      const r = foil.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
    };
    function stroke(a, b) {
      fctx.save();
      fctx.globalCompositeOperation = 'destination-out';
      fctx.lineCap = 'round'; fctx.lineJoin = 'round';
      fctx.lineWidth = Math.max(34, W * 0.085);
      fctx.beginPath(); fctx.moveTo(a.x, a.y); fctx.lineTo(b.x + .01, b.y); fctx.stroke();
      fctx.restore();
    }
    function coverage() {
      const w = foil.width, h = foil.height;
      const data = fctx.getImageData(0, 0, w, h).data;
      let cleared = 0, total = 0;
      for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 8) { total++; if (data[(y * w + x) * 4 + 3] < 128) cleared++; }
      return cleared / total;
    }
    let timer = 0;
    function scheduleCheck() {
      if (timer) return;
      timer = setTimeout(async () => {
        timer = 0;
        if (st.done || !st.claim || coverage() < 0.30) return;
        try { await st.claim; } catch { return; }
        finish();
      }, 120);
    }

    foil.addEventListener('pointerdown', e => {
      if (!st.unlocked || st.done) return;
      foil.setPointerCapture(e.pointerId);
      st.drawing = true; st.last = pt(e);
      if (!st.touched) { st.touched = true; ticket.classList.add('touched'); autoBtn.hidden = false; }
      startClaim().catch(() => { });
      stroke(st.last, st.last); emit(st.last);
      e.preventDefault();
    });
    foil.addEventListener('pointermove', e => {
      if (!st.drawing) return;
      const p = pt(e);
      stroke(st.last, p); emit(p); st.last = p; scheduleCheck();
    });
    ['pointerup', 'pointercancel'].forEach(ev => foil.addEventListener(ev, () => { st.drawing = false; scheduleCheck(); }));

    /* ---- claim = the moment the coupon is scratched; the server stores everything */
    function startClaim() {
      if (st.claim) return st.claim;
      st.claim = api('/api/scratch', { token: st.token }).then(res => {
        st.result = res; renderResult(res); return res;
      }).catch(err => {
        st.claim = null; st.touched = false; ticket.classList.remove('touched'); autoBtn.hidden = true;
        size();                                    // put the foil back: nothing was saved
        if (err.status === 410) { toast(err.message); setTimeout(() => location.reload(), 2200); }
        else toast(err.message);
        throw err;
      });
      return st.claim;
    }

    function renderResult(res) {
      const p = res.prize, fullName = String(res.name || '').trim();
      if (fullName) { holderName.textContent = fullName; holder.hidden = false; }
      reveal.innerHTML = `
      <div class="rays"></div>
      <div class="reveal-in">
        <span class="tag">${p.win ? 'Congratulations, ' : 'Thank you, '}${esc(fullName)}${p.win ? '!' : '.'}</span>
        <div class="prize ${p.win ? '' : 'small'}">${esc(p.label)}${p.win ? '*' : ''}</div>
        <p class="pdetail">${esc(p.detail)}</p>
        <div class="code"><span>${esc(res.code)}</span><button class="copy" type="button" aria-label="Copy coupon code">Copy</button></div>
      </div>`;
      $('.copy', reveal).addEventListener('click', async e => {
        try { await navigator.clipboard.writeText(res.code); e.target.textContent = 'Copied ✓'; }
        catch { toast('Select the code and copy it manually.'); }
      });
    }

    function finish() {
      if (st.done) return;
      st.done = true;
      st.drawing = false;
      foil.classList.add('gone');
      autoBtn.hidden = true;
      actions.hidden = false;
      const p = st.result.prize;
      ticket.classList.add('revealed', p.win ? 'won' : 'lost');
      wrap.classList.add(p.win ? 'won' : 'lost');
      status.textContent = p.win
        ? `Saved! Coupon code: ${st.result.code}`
        : `Entry saved. Coupon code: ${st.result.code}`;
      status.parentElement.classList.toggle('lost', !p.win);
      if (p.win) {
        const r = scratchEl.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        confetti.burst(x, y, 170);
        setTimeout(() => confetti.burst(x - 120, y, 70), 260);
        setTimeout(() => confetti.burst(x + 120, y, 70), 420);
      }
    }

    function fitText(ctx, text, fontFn, startSize, minSize, maxWidth) {
      let fs = startSize;
      ctx.font = fontFn(fs);
      while (ctx.measureText(text).width > maxWidth && fs > minSize) {
        fs--;
        ctx.font = fontFn(fs);
      }
      return fs;
    }

    function roundPath(ctx, x, y, w, h, r) {
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
      else ctx.rect(x, y, w, h);
    }

    function buildCouponCanvas(res) {
      const light = document.documentElement.getAttribute('data-theme') === 'light';
      const theme = light ? {
        bg: '#f6f7fb',
        grid: 'rgba(15,23,42,0.045)',
        ticket: '#ffffff',
        ticketBorder: 'rgba(217,119,6,0.4)',
        panelStart: '#ffffff',
        panelEnd: '#f4f6fb',
        panelBorder: '#cbd5e1',
        watermark: 'rgba(19,24,36,0.12)',
        tag: '#0d9488',
        prizeWin: '#d97706',
        prizeLose: '#131824',
        detail: '#4b5565',
        codeBg: '#eef1f7',
        codeBorder: 'rgba(217,119,6,0.6)',
        codeText: '#131824',
        stripBg: '#f8fafc',
        stripBorder: 'rgba(217,119,6,0.4)',
        stripLabel: '#d97706',
        stripValue: '#131824',
        footer: '#64748b',
        shadow: 'rgba(15,23,42,0.16)',
      } : {
        bg: '#13161b',
        grid: 'rgba(255,255,255,0.03)',
        ticket: '#1b2028',
        ticketBorder: 'rgba(242,169,59,0.45)',
        panelStart: '#222934',
        panelEnd: '#111419',
        panelBorder: '#384150',
        watermark: 'rgba(244,241,234,0.065)',
        tag: '#2fb89a',
        prizeWin: '#f2a93b',
        prizeLose: '#f4f1ea',
        detail: '#a1a8b5',
        codeBg: 'rgba(255,255,255,0.05)',
        codeBorder: 'rgba(242,169,59,0.6)',
        codeText: '#f4f1ea',
        stripBg: '#12161c',
        stripBorder: 'rgba(242,169,59,0.4)',
        stripLabel: '#f2a93b',
        stripValue: '#f4f1ea',
        footer: '#7c8494',
        shadow: 'rgba(0,0,0,0.5)',
      };

      const W = 920, H = 640, scale = 2;
      const cv = document.createElement('canvas');
      cv.width = W * scale; cv.height = H * scale;
      const ctx = cv.getContext('2d');
      ctx.scale(scale, scale);

      // backdrop with subtle architectural grid
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = theme.grid;
      ctx.lineWidth = 1;
      for (let x = 0; x <= W; x += 36) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y <= H; y += 36) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

      // draw notched ticket pass on offscreen canvas
      const tx = 44, ty = 36, tw = W - 88, th = H - 72, notchY = 114, notchR = 18;
      const tk = document.createElement('canvas');
      tk.width = tw * scale; tk.height = th * scale;
      const tc = tk.getContext('2d');
      tc.scale(scale, scale);

      // ticket body
      tc.fillStyle = theme.ticket;
      roundPath(tc, 0, 0, tw, th, 22);
      tc.fill();

      // brushed amber-brass header band
      tc.save();
      roundPath(tc, 0, 0, tw, th, 22);
      tc.clip();
      const hg = tc.createLinearGradient(0, 0, tw, notchY);
      hg.addColorStop(0, '#f2a93b');
      hg.addColorStop(1, '#d98a1e');
      tc.fillStyle = hg;
      tc.fillRect(0, 0, tw, notchY);
      tc.restore();

      // outer voucher border
      tc.strokeStyle = theme.ticketBorder;
      tc.lineWidth = 2;
      roundPath(tc, 1, 1, tw - 2, th - 2, 22);
      tc.stroke();

      // header logo + company
      tc.fillStyle = '#ffffff';
      roundPath(tc, 30, 29, 56, 56, 12);
      tc.fill();
      if (logoMarkImg.complete && logoMarkImg.naturalWidth > 0) {
        const mh = 44, mw = Math.round(mh * (logoMarkImg.naturalWidth / logoMarkImg.naturalHeight));
        tc.drawImage(logoMarkImg, 30 + (56 - mw) / 2, 29 + (56 - mh) / 2, mw, mh);
      } else {
        tc.fillStyle = '#13161b';
        tc.font = `700 30px ${DISPLAY_FONT}`;
        tc.textAlign = 'center'; tc.textBaseline = 'middle';
        tc.fillText('R', 58, 57);
      }

      tc.textAlign = 'left';
      tc.fillStyle = '#13161b';
      tc.font = `700 21px ${DISPLAY_FONT}`;
      tc.fillText('ROSHANI TECHNOLOGIES PVT. LTD.', 102, 46);
      tc.fillStyle = 'rgba(19,22,27,0.75)';
      tc.font = `700 12.5px ${BODY_FONT}`;
      tc.fillText('COURSE OFFER COUPON', 102, 72);

      // dashed perforation line
      tc.save();
      tc.strokeStyle = 'rgba(19,22,27,0.35)';
      tc.lineWidth = 2;
      tc.setLineDash([7, 7]);
      tc.beginPath(); tc.moveTo(22, notchY); tc.lineTo(tw - 22, notchY); tc.stroke();
      tc.restore();

      // inner prize panel
      const px = 28, py = notchY + 22, pw = tw - 56, ph = 308;
      tc.save();
      roundPath(tc, px, py, pw, ph, 16);
      tc.clip();
      const pg = tc.createRadialGradient(pw / 2 + px, py + ph * 0.35, 10, pw / 2 + px, py + ph * 0.5, pw * 0.65);
      pg.addColorStop(0, theme.panelStart);
      pg.addColorStop(1, theme.panelEnd);
      tc.fillStyle = pg;
      tc.fillRect(px, py, pw, ph);

      // subtle diagonal repeating watermark inside revealed prize panel
      tc.save();
      tc.translate(px + pw / 2, py + ph / 2);
      tc.rotate(-0.38);
      tc.font = `800 13px ${BODY_FONT}`;
      tc.fillStyle = theme.watermark;
      tc.textAlign = 'left';
      tc.textBaseline = 'middle';
      const wmText = 'ROSHANI TECHNOLOGY PVT LTD   ✦   ';
      const wmW = tc.measureText(wmText).width;
      for (let y = -ph, row = 0; y <= ph; y += 34, row++) {
        for (let x = -pw - wmW; x <= pw + wmW; x += wmW) {
          tc.fillText(wmText, x + (row % 2 ? wmW / 2 : 0), y);
        }
      }
      tc.restore();
      tc.restore();

      tc.strokeStyle = theme.panelBorder;
      tc.lineWidth = 2;
      roundPath(tc, px, py, pw, ph, 16);
      tc.stroke();

      // prize content inside panel
      const fullName = String(res.name || '').trim();
      const cx = px + pw / 2;
      tc.textAlign = 'center'; tc.textBaseline = 'middle';

      const tagText = `${res.prize.win ? 'Congratulations, ' : 'Thank you, '}${fullName}${res.prize.win ? '!' : '.'}`;
      fitText(tc, tagText, s => `700 ${s}px ${BODY_FONT}`, 17, 12, pw - 48);
      tc.fillStyle = theme.tag;
      tc.fillText(tagText, cx, py + 52);

      const prizeLabel = String(res.prize.label || '') + (res.prize.win ? '*' : '');
      const pSize = fitText(tc, prizeLabel, s => `700 ${s}px ${DISPLAY_FONT}`, res.prize.win ? 70 : 40, 24, pw - 56);
      tc.fillStyle = res.prize.win ? theme.prizeWin : theme.prizeLose;
      tc.font = `700 ${pSize}px ${DISPLAY_FONT}`;
      tc.fillText(prizeLabel, cx, py + 126);

      const detail = String(res.prize.detail || '');
      fitText(tc, detail, s => `500 ${s}px ${BODY_FONT}`, 17, 12, pw - 64);
      tc.fillStyle = theme.detail;
      tc.fillText(detail, cx, py + 186);

      // coupon code box
      const codeText = String(res.code || '');
      const cw = 320, ch = 52, boxX = cx - cw / 2, boxY = py + 222;
      tc.fillStyle = theme.codeBg;
      roundPath(tc, boxX, boxY, cw, ch, 12);
      tc.fill();
      tc.save();
      tc.strokeStyle = theme.codeBorder;
      tc.lineWidth = 1.5;
      tc.setLineDash([5, 5]);
      roundPath(tc, boxX, boxY, cw, ch, 12);
      tc.stroke();
      tc.restore();
      tc.fillStyle = theme.codeText;
      tc.font = `700 22px ${MONO_FONT}`;
      tc.fillText(codeText, cx, boxY + ch / 2 + 1);

      // holder strip
      const stripY = py + ph + 16;
      tc.fillStyle = theme.stripBg;
      roundPath(tc, 28, stripY, tw - 56, 48, 10);
      tc.fill();
      tc.strokeStyle = theme.stripBorder;
      tc.lineWidth = 1.5;
      roundPath(tc, 28, stripY, tw - 56, 48, 10);
      tc.stroke();

      tc.textAlign = 'left';
      tc.fillStyle = theme.stripLabel;
      tc.font = `700 12px ${BODY_FONT}`;
      tc.fillText('ISSUED TO', 46, stripY + 24);

      tc.textAlign = 'right';
      tc.fillStyle = theme.stripValue;
      fitText(tc, fullName || 'Participant', s => `700 ${s}px ${BODY_FONT}`, 17, 13, tw - 190);
      tc.fillText(fullName || 'Participant', tw - 46, stripY + 24);

      // footer line
      tc.textAlign = 'center';
      tc.fillStyle = theme.footer;
      const footText = `ONE COUPON PER PERSON · ${String(res.course || course.title).toUpperCase()} · ${res.scratchedAt || ''} IST`;
      fitText(tc, footText, s => `700 ${s}px ${BODY_FONT}`, 12, 9.5, tw - 64);
      tc.fillText(footText, tw / 2, th - 33);
      tc.font = `500 10.5px ${BODY_FONT}`;
      tc.fillText('* Terms and Conditions Apply', tw / 2, th - 15);

      // cut semicircular notches
      tc.globalCompositeOperation = 'destination-out';
      tc.beginPath(); tc.arc(0, notchY, notchR, 0, Math.PI * 2); tc.fill();
      tc.beginPath(); tc.arc(tw, notchY, notchR, 0, Math.PI * 2); tc.fill();

      // composite ticket onto main canvas with soft shadow
      ctx.save();
      ctx.shadowColor = theme.shadow;
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 14;
      ctx.drawImage(tk, tx, ty, tw, th);
      ctx.restore();
      return cv;
    }

    async function downloadCoupon(res) {
      try {
        if (document.fonts && document.fonts.ready) await document.fonts.ready;
        const cv = buildCouponCanvas(res);
        const filename = `${res.code || 'roshani-coupon'}-coupon.png`;
        const trigger = url => {
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
        };
        if (cv.toBlob) {
          cv.toBlob(blob => {
            if (!blob) { trigger(cv.toDataURL('image/png')); toast('Coupon downloaded!'); return; }
            const url = URL.createObjectURL(blob);
            trigger(url);
            setTimeout(() => URL.revokeObjectURL(url), 4000);
            toast('Coupon downloaded!');
          }, 'image/png');
        } else {
          trigger(cv.toDataURL('image/png'));
          toast('Coupon downloaded!');
        }
      } catch {
        toast('Could not generate the coupon image. Please try again.');
      }
    }

    dlBtn.addEventListener('click', () => { if (st.result) downloadCoupon(st.result); });

    autoBtn.addEventListener('click', async () => {
      try { await startClaim(); finish(); } catch { }
    });

    /* ---- unlock after the form is saved */
    function unlock(token, name) {
      st.token = token; st.unlocked = true;
      if (name) { holderName.textContent = name; holder.hidden = false; }
      ticket.classList.add('unlocked');
      wrap.classList.add('live');
      setTimeout(() => ticket.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' }), 350);
    }

    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(size);
    let rz;
    addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (!st.touched && !st.done) size(); }, 200); });

    return { unlock };
  }

  /* ---------------------------------------------------------------- welcome modal */
  const welcomeModal = $('#welcome-modal');
  function closeWelcome() {
    if (!welcomeModal || welcomeModal.hidden || welcomeModal.classList.contains('closing')) return;
    welcomed = true;
    document.body.classList.remove('modal-open');
    if (reduceMotion) { welcomeModal.hidden = true; return; }
    welcomeModal.classList.add('closing');
    setTimeout(() => {
      welcomeModal.hidden = true;
      welcomeModal.classList.remove('closing');
    }, 220);
  }
  function showWelcome() {
    if (welcomed || !welcomeModal) return;
    welcomed = true;
    welcomeModal.hidden = false;
    document.body.classList.add('modal-open');
    const cta = $('#welcome-cta');
    if (cta) setTimeout(() => cta.focus(), 80);
  }
  if (welcomeModal) {
    $('#welcome-close').addEventListener('click', closeWelcome);
    $('#welcome-cta').addEventListener('click', closeWelcome);
    welcomeModal.addEventListener('click', e => { if (e.target === welcomeModal) closeWelcome(); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && !welcomeModal.hidden) closeWelcome(); });
  }

  /* ---------------------------------------------------------------- terms & conditions */
  function renderTerms() {
    const terms = [
      {
        title: 'Software Arrangement for Marked Courses (*)',
        body: 'For courses marked with an asterisk (*), students are responsible for arranging the required software on their own. The software will not be provided by Roshani Technologies Pvt. Ltd.',
      },
      {
        title: 'One Coupon Per Person',
        body: 'Each participant is eligible for only one scratch coupon across all courses, matched using a unique email address and 10-digit mobile number. Duplicate entries will not be honoured.',
      },
      {
        title: 'Discount Applicability',
        body: 'Coupon discounts apply only to the standard fee of the course selected during registration and cannot be combined with any other ongoing offer, scholarship, or promotional scheme.',
      },
      {
        title: 'Non-Transferable & No Cash Value',
        body: 'Every coupon code is unique, non-transferable, and cannot be exchanged, redeemed, or substituted for cash or any other benefit.',
      },
      {
        title: 'Coupon Verification at Admission',
        body: 'A valid coupon code generated by the official Roshani Technologies Pvt. Ltd. Scratch & Win system—along with the matching registered name, email ID, or mobile number—must be presented at the time of admission.',
      },
      {
        title: 'Right to Modify or Withdraw',
        body: 'Roshani Technologies Pvt. Ltd. reserves the right to verify eligibility, invalidate coupons obtained through false or duplicate information, and modify, suspend, or withdraw this offer or these terms at any time without prior notice.',
      },
    ];
    view.innerHTML = `
    <div class="wrap terms-wrap">
      <a class="back" href="#/">← Back to courses</a>
      <section class="card terms-card">
        <span class="kicker">Offer Guidelines</span>
        <h1 class="terms-title">Terms &amp; Conditions</h1>
        <p class="terms-intro">Please review the following terms carefully before registering for a course or redeeming your Scratch &amp; Win coupon from ${esc(COMPANY)}.</p>
        <ol class="terms-list">
          ${terms.map((t, i) => `
            <li class="terms-item${t.highlight ? ' is-highlight' : ''}">
              <span class="terms-num">${i + 1}</span>
              <div class="terms-copy">
                <h2>${t.title}</h2>
                <p>${t.body}</p>
              </div>
            </li>`).join('')}
        </ol>
        <div class="terms-foot">
          <a class="btn" href="#/">Explore Courses &amp; Scratch <span>&rarr;</span></a>
        </div>
      </section>
    </div>`;
  }

  /* ---------------------------------------------------------------- router */
  async function route() {
    window.scrollTo({ top: 0 });
    const hash = location.hash.replace(/^#/, '');
    if (hash === '/terms') {
      closeWelcome();
      renderTerms();
      return;
    }
    if (!COURSES.length) {
      try {
        const d = await api('/api/courses');
        COURSES = d.courses; QUALS = d.qualifications; CATS = d.categories || [];
      } catch (e) {
        view.innerHTML = `<div class="wrap"><p class="banner show bad">${esc(e.message)}</p></div>`;
        return;
      }
    }
    const m = hash.match(/^\/course\/([\w-]+)$/), k = hash.match(/^\/cat\/([\w-]+)$/);
    const course = m && COURSES.find(c => c.id === m[1]);
    if (course) {
      closeWelcome();
      renderCourse(course);
    } else {
      renderHome(k && k[1]);
      showWelcome();
    }
  }
  addEventListener('hashchange', route);
  route();
})();

/**
 * ISHEMA GUARD — Live Ambient Motion Engine (Snowfall / Spiders / Off)
 * Runs smoothly on a fixed pointer-events:none canvas without blocking clicks.
 */
(function (window) {
  'use strict';

  const STORAGE_KEY = 'iwacu_fx_mode_v1';
  const MODES = ['snow', 'spiders', 'off'];

  let canvas, ctx;
  let width = 0, height = 0, dpr = 1;
  let rafId = null;
  let mode = 'snow';
  let flakes = [];
  let spiders = [];
  let mouse = { x: -9999, y: -9999 };
  let lastTime = 0;

  function isLight() {
    return document.documentElement.getAttribute('data-theme') === 'light';
  }

  function resize() {
    if (!canvas) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---------- Star-Snowfall Mode ----------
  function initSnow() {
    const count = Math.min(82, Math.max(38, Math.floor((width * height) / 20000)));
    flakes = Array.from({ length: count }, (_, i) => {
      const layer = i % 3; // 0 far, 1 mid, 2 near
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        r: layer === 0 ? 3 + Math.random() * 2.2 : layer === 1 ? 5 + Math.random() * 3.2 : 7.5 + Math.random() * 4.5,
        vy: layer === 0 ? 18 + Math.random() * 14 : layer === 1 ? 28 + Math.random() * 20 : 42 + Math.random() * 24,
        vx: (Math.random() - 0.5) * 14,
        swayAmp: 10 + Math.random() * 18,
        swaySpeed: 0.55 + Math.random() * 1.0,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * (layer === 2 ? 1.1 : 0.75),
        twinkleSpeed: 1.5 + Math.random() * 2.4,
        twinklePhase: Math.random() * Math.PI * 2,
        alpha: layer === 0 ? 0.42 + Math.random() * 0.25 : layer === 1 ? 0.62 + Math.random() * 0.24 : 0.78 + Math.random() * 0.2,
        kind: layer === 2 ? 'crystal' : (i % 2 === 0 ? 'star4' : 'star6'),
        tint: i % 6 === 0 ? 'purple' : i % 9 === 0 ? 'cyan' : 'white'
      };
    });
  }

  function drawStar4(r) {
    const inner = r * 0.28;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rad = i % 2 === 0 ? r : inner;
      const ang = (i * Math.PI) / 4;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  function drawStar6(r) {
    ctx.lineWidth = Math.max(0.9, r * 0.16);
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(0.9, r * 0.2), 0, Math.PI * 2);
    ctx.fill();
  }

  function drawSnowCrystal(r) {
    ctx.lineWidth = Math.max(1, r * 0.13);
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3;
      const ex = Math.cos(ang) * r;
      const ey = Math.sin(ang) * r;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      // Side crystal V-branches
      const bx = Math.cos(ang) * (r * 0.62);
      const by = Math.sin(ang) * (r * 0.62);
      const branchLen = r * 0.34;
      for (const delta of [-0.58, 0.58]) {
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(ang + delta) * branchLen, by + Math.sin(ang + delta) * branchLen);
        ctx.stroke();
      }
    }
    // Bright star core
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1.1, r * 0.18), 0, Math.PI * 2);
    ctx.fill();
  }

  function updateAndDrawSnow(dt, timeSec) {
    const light = isLight();
    ctx.clearRect(0, 0, width, height);

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.vy * dt;
      f.x += (f.vx + Math.sin(timeSec * f.swaySpeed + f.phase) * f.swayAmp) * dt;
      f.rot += f.rotSpeed * dt;

      if (f.y > height + 18) {
        f.y = -18;
        f.x = Math.random() * width;
      }
      if (f.x < -18) f.x = width + 18;
      if (f.x > width + 18) f.x = -18;

      const twinkle = 0.68 + 0.32 * Math.sin(timeSec * f.twinkleSpeed + f.twinklePhase);
      const a = Math.min(1, f.alpha * twinkle);

      let color, glow;
      if (f.tint === 'purple') {
        color = light ? `rgba(123, 31, 162, ${a * 0.72})` : `rgba(232, 175, 255, ${a})`;
        glow = light ? 'rgba(123, 31, 162, 0.18)' : 'rgba(206, 147, 216, 0.48)';
      } else if (f.tint === 'cyan') {
        color = light ? `rgba(2, 132, 199, ${a * 0.7})` : `rgba(165, 243, 252, ${a})`;
        glow = light ? 'rgba(2, 132, 199, 0.18)' : 'rgba(56, 189, 248, 0.45)';
      } else {
        color = light ? `rgba(100, 116, 139, ${a * 0.58})` : `rgba(255, 255, 255, ${a})`;
        glow = light ? 'rgba(123, 31, 162, 0.12)' : 'rgba(255, 255, 255, 0.4)';
      }

      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot);
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      if (!light) {
        ctx.shadowColor = glow;
        ctx.shadowBlur = f.r > 6 ? 10 : 6;
      }

      if (f.kind === 'crystal') drawSnowCrystal(f.r);
      else if (f.kind === 'star6') drawStar6(f.r);
      else drawStar4(f.r);

      ctx.restore();
    }
  }

  // ---------- Spider Fall Mode ----------
  function makeSpider(index, total) {
    const lane = (index + 0.5) / total;
    const x = width * (0.06 + lane * 0.88) + (Math.random() - 0.5) * 40;
    const minY = 58;
    const maxY = Math.min(height * 0.72, 200 + Math.random() * 340);
    return {
      x: Math.max(24, Math.min(width - 24, x)),
      y: minY + Math.random() * (maxY - minY),
      targetY: minY + 40 + Math.random() * (maxY - minY),
      minY,
      maxY,
      speed: 24 + Math.random() * 34,
      pauseTimer: Math.random() * 1.6,
      size: 6.5 + Math.random() * 5,
      phase: Math.random() * Math.PI * 2,
      legSpeed: 6 + Math.random() * 4,
      accent: index % 2 === 0
    };
  }

  function initSpiders() {
    const count = width < 640 ? 6 : width < 1100 ? 10 : 14;
    spiders = Array.from({ length: count }, (_, i) => makeSpider(i, count));
  }

  function drawCornerWeb(originX, originY, dirX, light) {
    const stroke = light ? 'rgba(123, 31, 162, 0.14)' : 'rgba(206, 147, 216, 0.15)';
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    const rays = 5;
    const maxR = 135;
    for (let r = 0; r < rays; r++) {
      const ang = (Math.PI * 0.5) * (r / (rays - 1));
      ctx.beginPath();
      ctx.moveTo(originX, originY);
      ctx.lineTo(originX + Math.cos(ang) * maxR * dirX, originY + Math.sin(ang) * maxR);
      ctx.stroke();
    }
    [42, 76, 112].forEach((rad) => {
      ctx.beginPath();
      for (let r = 0; r < rays; r++) {
        const ang = (Math.PI * 0.5) * (r / (rays - 1));
        const px = originX + Math.cos(ang) * rad * dirX;
        const py = originY + Math.sin(ang) * rad;
        if (r === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    });
  }

  function updateAndDrawSpiders(dt, timeSec) {
    const light = isLight();
    ctx.clearRect(0, 0, width, height);

    drawCornerWeb(0, 0, 1, light);
    drawCornerWeb(width, 0, -1, light);

    const threadColor = light ? 'rgba(82, 93, 116, 0.28)' : 'rgba(226, 232, 240, 0.28)';
    const bodyFill = light ? '#1f2433' : '#0f121b';
    const bodyStroke = light ? '#7b1fa2' : '#ce93d8';

    for (let i = 0; i < spiders.length; i++) {
      const s = spiders[i];

      // Subtle dodge if cursor approaches
      const dx = mouse.x - s.x;
      const dy = mouse.y - s.y;
      if (Math.hypot(dx, dy) < 90) {
        s.targetY = Math.max(s.minY, s.y - 120);
        s.pauseTimer = 0;
        s.speed = 95;
      }

      if (s.pauseTimer > 0) {
        s.pauseTimer -= dt;
      } else {
        const diff = s.targetY - s.y;
        if (Math.abs(diff) < 4) {
          s.pauseTimer = 0.8 + Math.random() * 2.2;
          s.speed = 24 + Math.random() * 34;
          s.targetY = s.minY + Math.random() * (s.maxY - s.minY);
        } else {
          s.y += Math.sign(diff) * Math.min(Math.abs(diff), s.speed * dt);
        }
      }

      const swayX = s.x + Math.sin(timeSec * 0.9 + s.phase) * 5;
      const wiggle = Math.sin(timeSec * s.legSpeed + s.phase) * 2.2;

      // Silk thread from top
      ctx.beginPath();
      ctx.moveTo(s.x, 0);
      ctx.quadraticCurveTo((s.x + swayX) * 0.5, s.y * 0.5, swayX, s.y);
      ctx.strokeStyle = threadColor;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Draw spider legs (4 pairs)
      ctx.save();
      ctx.translate(swayX, s.y);
      ctx.strokeStyle = s.accent ? bodyStroke : (light ? '#334155' : '#94a3b8');
      ctx.lineWidth = 1.25;
      ctx.lineCap = 'round';
      for (let side = -1; side <= 1; side += 2) {
        for (let leg = 0; leg < 4; leg++) {
          const lift = (leg % 2 === 0 ? wiggle : -wiggle);
          const rootY = -s.size * 0.15 + leg * (s.size * 0.24);
          const kneeX = side * (s.size * (1.25 + (leg === 1 || leg === 2 ? 0.25 : 0)));
          const kneeY = rootY - s.size * 0.55 + lift * 0.5;
          const tipX = side * (s.size * (1.9 + (leg === 0 || leg === 3 ? 0.2 : 0)));
          const tipY = rootY + s.size * (leg < 2 ? -0.95 : 0.75) + lift;
          ctx.beginPath();
          ctx.moveTo(side * s.size * 0.35, rootY);
          ctx.lineTo(kneeX, kneeY);
          ctx.lineTo(tipX, tipY);
          ctx.stroke();
        }
      }

      // Abdomen
      ctx.beginPath();
      ctx.ellipse(0, -s.size * 0.1, s.size * 0.68, s.size * 0.85, 0, 0, Math.PI * 2);
      ctx.fillStyle = bodyFill;
      ctx.fill();
      ctx.strokeStyle = bodyStroke;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Head
      ctx.beginPath();
      ctx.arc(0, s.size * 0.75, s.size * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = bodyFill;
      ctx.fill();
      ctx.stroke();

      // Tiny glowing eyes
      const eyeColor = s.accent ? '#22d3ee' : '#e879f9';
      ctx.fillStyle = eyeColor;
      ctx.beginPath();
      ctx.arc(-s.size * 0.15, s.size * 0.88, Math.max(1, s.size * 0.11), 0, Math.PI * 2);
      ctx.arc(s.size * 0.15, s.size * 0.88, Math.max(1, s.size * 0.11), 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  // ---------- Loop & Controls ----------
  function frame(ts) {
    if (mode === 'off') {
      rafId = null;
      return;
    }
    if (!lastTime) lastTime = ts;
    const dt = Math.min(0.05, (ts - lastTime) / 1000);
    lastTime = ts;
    const timeSec = ts / 1000;

    if (mode === 'snow') updateAndDrawSnow(dt, timeSec);
    else if (mode === 'spiders') updateAndDrawSpiders(dt, timeSec);

    rafId = requestAnimationFrame(frame);
  }

  function updateButton() {
    const btn = document.getElementById('fxToggleBtn');
    const icon = document.getElementById('fxIcon');
    const label = document.getElementById('fxLabel');
    if (!btn) return;
    if (mode === 'snow') {
      if (icon) icon.className = 'fa-solid fa-snowflake';
      if (label) label.textContent = 'Snow';
      btn.title = 'Live FX: Snowfall (click to switch to Spiders)';
      btn.classList.add('fx-active');
    } else if (mode === 'spiders') {
      if (icon) icon.className = 'fa-solid fa-spider';
      if (label) label.textContent = 'Spiders';
      btn.title = 'Live FX: Spiders (click to turn Off)';
      btn.classList.add('fx-active');
    } else {
      if (icon) icon.className = 'fa-solid fa-wand-sparkles';
      if (label) label.textContent = 'FX Off';
      btn.title = 'Live FX: Off (click to enable Snowfall)';
      btn.classList.remove('fx-active');
    }
  }

  function setMode(nextMode, persist) {
    if (!MODES.includes(nextMode)) nextMode = 'snow';
    mode = nextMode;
    if (persist) localStorage.setItem(STORAGE_KEY, mode);
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    lastTime = 0;

    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);

    if (mode === 'snow') {
      initSnow();
      rafId = requestAnimationFrame(frame);
    } else if (mode === 'spiders') {
      initSpiders();
      rafId = requestAnimationFrame(frame);
    }
    updateButton();
  }

  function cycleMode() {
    const idx = MODES.indexOf(mode);
    const next = MODES[(idx + 1) % MODES.length];
    setMode(next, true);
  }

  function init() {
    canvas = document.getElementById('ambientCanvas');
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    resize();

    window.addEventListener('resize', () => {
      resize();
      if (mode === 'snow') initSnow();
      else if (mode === 'spiders') initSpiders();
    });

    window.addEventListener('mousemove', (e) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    }, { passive: true });
    window.addEventListener('mouseleave', () => {
      mouse.x = -9999;
      mouse.y = -9999;
    });

    const btn = document.getElementById('fxToggleBtn');
    if (btn) btn.addEventListener('click', cycleMode);

    const saved = localStorage.getItem(STORAGE_KEY);
    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const initial = saved && MODES.includes(saved) ? saved : (prefersReduced ? 'off' : 'snow');
    setMode(initial, false);
  }

  window.IWACU_FX = { setMode, cycleMode };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);

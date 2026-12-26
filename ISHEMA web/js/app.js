/**
 * Main Portal UI Controller
 * Public UI hides all internal backend paths, package names, and repository identifiers.
 * Shows ONLY the single Android build matching the user's architecture + the Windows version,
 * and renames downloaded files to: ISHEMA GUARD [version].[ext]
 */
(function (window) {
  'use strict';

  const C = window.IWACU_CONFIG;
  const ARCH = window.IWACU_ARCH;
  const API = window.IWACU_API;

  const state = {
    device: null,
    presetId: 'auto',
    androidMeta: Object.assign({}, C.FALLBACK_ANDROID),
    windowsMeta: Object.assign({}, C.FALLBACK_WINDOWS),
    releases: [],
    configGen: null,
    stats: Object.assign({}, API.DEFAULT_STATS),
    statsLive: false,
    reviews: [],
    reviewsLive: false,
    protocolFilter: 'all',
    reviewFilter: 'all',
    reviewSort: 'newest',
    selectedRating: 5
  };

  function $(id) { return document.getElementById(id); }

  function toast(message, type) {
    const container = $('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type || ''}`;
    const icon = type === 'success' ? 'fa-circle-check'
      : type === 'error' ? 'fa-circle-exclamation'
      : type === 'warning' ? 'fa-triangle-exclamation'
      : 'fa-circle-info';
    const color = type === 'success' ? 'var(--emerald)'
      : type === 'error' ? 'var(--rose)'
      : type === 'warning' ? 'var(--amber)'
      : 'var(--brand-bright)';
    el.innerHTML = `<i class="fa-solid ${icon}" style="color:${color};margin-top:2px;"></i><div>${C.escapeHtml(message)}</div>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = '0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 3800);
  }

  // ---------- Theme ----------
  function initTheme() {
    const saved = localStorage.getItem('iwacu_theme') || 'dark';
    applyTheme(saved);
    const btn = $('themeToggle');
    if (btn) {
      btn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') || 'dark';
        applyTheme(current === 'dark' ? 'light' : 'dark');
      });
    }
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('iwacu_theme', theme);
    const icon = $('themeIcon');
    if (icon) icon.className = theme === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
  }

  // ---------- Device Architecture Analyzer ----------
  async function initAnalyzer() {
    const sel = $('manualPresetSelect');
    if (sel) {
      sel.innerHTML = ARCH.MANUAL_PRESETS.map((p) =>
        `<option value="${C.escapeHtml(p.id)}">${C.escapeHtml(p.label)}</option>`
      ).join('');
      sel.addEventListener('change', () => {
        state.presetId = sel.value;
        renderAnalyzer();
        renderDownloads();
      });
    }

    state.device = await ARCH.detectDevice();
    // Pre-select matching review platform
    const revPlatform = $('revPlatform');
    if (revPlatform && state.device.osKey === 'windows') {
      revPlatform.value = 'Windows';
    }
    renderAnalyzer();
  }

  function renderAnalyzer() {
    if (!state.device) return;
    const rec = ARCH.resolveBestBuild(state.device, state.androidMeta, state.windowsMeta, state.presetId);

    $('detOs').textContent = state.device.osName;
    $('detArch').textContent = state.device.archLabel;
    const specs = [];
    if (state.device.model) specs.push(state.device.model);
    if (state.device.cores) specs.push(`${state.device.cores} cores`);
    if (state.device.memory) specs.push(`${state.device.memory} GB RAM`);
    $('detSpecs').textContent = specs.length ? specs.join(' • ') : 'Standard browser profile';
    $('detBestBuild').textContent = rec.label;
    $('analyzerConfidence').textContent = state.presetId !== 'auto' ? 'Manual Override' : state.device.confidence;
    $('detReason').textContent = rec.reason;

    const chainEl = $('abiChain');
    if (chainEl) {
      chainEl.innerHTML = rec.priority.map((abi, idx) => {
        const matched = abi === rec.abi;
        const arrow = idx < rec.priority.length - 1 ? '<span class="abi-arrow"><i class="fa-solid fa-chevron-right"></i></span>' : '';
        return `<span class="abi-step ${matched ? 'matched' : ''}">${C.escapeHtml(abi)}${matched ? ' ✓' : ''}</span>${arrow}`;
      }).join('');
    }

    const btn = $('recommendedDownloadBtn');
    const lbl = $('recommendedDownloadLabel');
    if (lbl) lbl.textContent = `Download ${rec.fileName}`;
    if (btn) {
      btn.onclick = () => triggerDownload(rec.url, rec.statKey, rec.fileName);
    }

    const verMeta = $('detVersionMeta');
    if (verMeta) {
      verMeta.textContent = `Android v${state.androidMeta.latest_version} • Windows v${state.windowsMeta.latest_version}`;
    }
    const forceEl = $('detForceFlag');
    if (forceEl) {
      const forced = rec.platform === 'windows' ? state.windowsMeta.force_update : state.androidMeta.force_update;
      forceEl.innerHTML = forced ? '<span style="color:var(--amber);font-weight:700;">● Required update</span>' : '';
    }
  }

  // ---------- Download Action (Renames file to ISHEMA GUARD [version].[ext]) & Counter ----------
  async function triggerDownload(url, statKey, fileName) {
    if (!url) {
      toast('Download package is not published yet. Please check back soon.', 'warning');
      return;
    }

    const safeFileName = fileName || C.formatDownloadFilename(
      statKey && statKey.startsWith('windows') ? state.windowsMeta.latest_version : state.androidMeta.latest_version,
      statKey === 'windows_portable' ? 'zip' : statKey === 'windows_installer' ? 'exe' : 'apk'
    );

    const isDirectBinary = /\.(apk|exe|msi|zip)(\?|$)/i.test(url);

    // Count the download right away
    API.incrementDownload(statKey).then((res) => {
      state.stats = res.stats;
      state.statsLive = res.live;
      renderStats();
      renderDownloads();
      if (window.IWACU_ADMIN && typeof window.IWACU_ADMIN.refreshAnalytics === 'function') {
        window.IWACU_ADMIN.refreshAnalytics();
      }
    });

    if (isDirectBinary) {
      toast(`Preparing ${safeFileName}…`, 'info');
      try {
        // Attempt CORS blob fetch so the browser strictly honors the renamed filename even cross-origin
        const resp = await fetch(url, { mode: 'cors' });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const blob = await resp.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = safeFileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        toast(`Downloading ${safeFileName}`, 'success');
        return;
      } catch (_) {
        // Remote host blocked CORS or stream failed — fall back to direct download link
      }
    }

    try {
      const a = document.createElement('a');
      a.href = url;
      a.download = safeFileName;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (_) {
      window.open(url, '_blank', 'noopener');
    }
    toast(`Starting download: ${safeFileName}`, 'success');
  }

  function copyText(text, label) {
    if (!text) return;
    navigator.clipboard.writeText(text)
      .then(() => toast(`${label || 'Copied'} to clipboard!`, 'success'))
      .catch(() => toast('Could not copy automatically.', 'warning'));
  }

  // ---------- Render ONLY Matched Android Architecture Build + Windows Version ----------
  function renderDownloads() {
    const rec = state.device
      ? ARCH.resolveBestBuild(state.device, state.androidMeta, state.windowsMeta, state.presetId)
      : { abi: 'arm64-v8a', platform: 'android' };

    const andMeta = state.androidMeta;
    const winMeta = state.windowsMeta;

    // Header & hero version pills
    $('heroAndroidBadge').innerHTML = `<i class="fa-brands fa-android"></i> Android v${C.escapeHtml(andMeta.latest_version)}`;
    $('heroWindowsBadge').innerHTML = `<i class="fa-brands fa-windows"></i> Windows v${C.escapeHtml(winMeta.latest_version)}`;
    $('androidVersionTag').textContent = `Android v${andMeta.latest_version}`;
    $('windowsVersionTag').textContent = `Windows v${winMeta.latest_version}`;
    $('matrixAndroidVer').textContent = `v${andMeta.latest_version}`;
    $('matrixWindowsVer').textContent = `v${winMeta.latest_version}`;

    const winFileName = C.formatDownloadFilename(winMeta.latest_version, 'exe');
    const winPortableFileName = C.formatDownloadFilename(winMeta.latest_version, 'zip');
    const verifyCmd = $('winVerifyCmd');
    if (verifyCmd) {
      verifyCmd.textContent = `Get-FileHash ".\\${winFileName}" -Algorithm SHA256`;
    }

    $('androidForceBadge').classList.toggle('hidden', !andMeta.force_update);
    $('windowsForceBadge').classList.toggle('hidden', !winMeta.force_update);

    // Pick ONLY the SINGLE matched Android ABI (others are hidden from the list!)
    const androidMetaMap = {
      'arm64-v8a': {
        title: 'arm64-v8a',
        sub: '64-bit ARM • Matched Android Build',
        desc: 'Optimized 64-bit Android APK tailored for modern phones for faster speed and smaller size.',
        statKey: 'android_arm64',
        icon: 'fa-mobile-screen-button'
      },
      'armeabi-v7a': {
        title: 'armeabi-v7a',
        sub: '32-bit ARM • Matched Android Build',
        desc: 'Compatibility-focused 32-bit Android APK suited for older or lower-RAM devices.',
        statKey: 'android_armv7',
        icon: 'fa-mobile-retro'
      },
      'x86_64': {
        title: 'x86_64',
        sub: 'Intel / AMD • Matched Android Build',
        desc: 'Built for x86_64 Android runtimes, emulators, and Chromebooks.',
        statKey: 'android_x86_64',
        icon: 'fa-laptop-code'
      },
      'x86': {
        title: 'x86',
        sub: '32-bit Intel • Matched Android Build',
        desc: 'Built for 32-bit x86 Android environments.',
        statKey: 'android_x86_64',
        icon: 'fa-laptop-code'
      },
      'universal': {
        title: 'Universal APK',
        sub: 'All Architectures • Fallback Build',
        desc: 'Compatible with almost any Android device when a specific CPU ABI is unavailable.',
        statKey: 'android_universal',
        icon: 'fa-cube'
      }
    };

    let matchedAbiKey = 'arm64-v8a';
    if (rec.platform === 'android' && rec.abi) {
      matchedAbiKey = rec.abi;
    } else if (state.device && Array.isArray(state.device.supportedAbis)) {
      const firstAnd = state.device.supportedAbis.find((a) => !a.startsWith('windows') && androidMetaMap[a]);
      if (firstAnd) matchedAbiKey = firstAnd;
    }

    const andCard = androidMetaMap[matchedAbiKey] || androidMetaMap['arm64-v8a'];
    const andDirectUrl = C.getBuildDownloadUrl(andMeta, matchedAbiKey) || C.getBuildDownloadUrl(andMeta, 'universal');
    const andFinalUrl = andDirectUrl || andMeta.manual_url || '';
    const andFileName = C.formatDownloadFilename(andMeta.latest_version, 'apk');
    const andCount = Number(state.stats[andCard.statKey] || 0);
    const andIsTopRec = rec.platform === 'android';

    const matchedAbiPill = $('matchedAbiPill');
    if (matchedAbiPill) matchedAbiPill.textContent = `Matched: ${andCard.title}`;

    // Windows build card for the paired spotlight (installer or portable if manually chosen)
    const winKey = rec.platform === 'windows' && rec.abi === 'windows-portable' ? 'windows-portable' : 'windows-x64';
    const winIsPortable = winKey === 'windows-portable';
    const winDisplayFileName = winIsPortable ? winPortableFileName : winFileName;
    const winStatKey = winIsPortable ? 'windows_portable' : 'windows_installer';
    const winDirectUrl = C.getBuildDownloadUrl(winMeta, winKey) || C.getBuildDownloadUrl(winMeta, 'windows-x64');
    const winFinalUrl = winDirectUrl || winMeta.manual_url || '';
    const winCount = Number(state.stats[winStatKey] || 0);
    const winIsTopRec = rec.platform === 'windows';

    const matchedGrid = $('matchedBuildsGrid');
    if (matchedGrid) {
      matchedGrid.innerHTML = `
        <article class="build-card ${andIsTopRec ? 'recommended' : ''}">
          <div class="build-card-top">
            <div>
              <div class="build-abi"><i class="fa-brands fa-android" style="color:var(--emerald);margin-right:6px;"></i>Android • ${C.escapeHtml(andCard.title)}</div>
              <div class="build-subtitle">${C.escapeHtml(andCard.sub)}</div>
            </div>
            <span class="badge badge-emerald"><i class="fa-solid fa-check"></i> ${andIsTopRec ? 'Best Match' : 'Your Android Build'}</span>
          </div>
          <p class="build-desc">${C.escapeHtml(andCard.desc)}</p>
          <div class="sha-box" style="padding:7px 10px;">
            <i class="fa-solid fa-file-arrow-down" style="color:var(--brand-bright);"></i>
            <span>${C.escapeHtml(andFileName)}</span>
          </div>
          <div class="build-metrics">
            <span><i class="fa-solid fa-download"></i> <strong>${C.formatNumber(andCount)}</strong> downloads</span>
            <span class="mono">v${C.escapeHtml(andMeta.latest_version)}</span>
          </div>
          <div class="build-actions">
            <button type="button" class="btn ${andIsTopRec ? 'btn-emerald' : 'btn-primary'} btn-sm" style="flex:1;"
              data-dl-url="${C.escapeHtml(andFinalUrl)}" data-dl-key="${andCard.statKey}" data-dl-name="${C.escapeHtml(andFileName)}">
              <i class="fa-solid fa-download"></i> Download ${C.escapeHtml(andFileName)}
            </button>
          </div>
        </article>

        <article class="build-card ${winIsTopRec ? 'recommended' : ''}">
          <div class="build-card-top">
            <div>
              <div class="build-abi"><i class="fa-brands fa-windows" style="color:var(--cyan);margin-right:6px;"></i>Windows • ${winIsPortable ? 'Portable (.zip)' : '64-bit Installer'}</div>
              <div class="build-subtitle">Windows 10 / 11 • Desktop Edition</div>
            </div>
            <span class="badge ${winIsTopRec ? 'badge-emerald' : 'badge-cyan'}">${winIsTopRec ? 'Best Match' : 'Desktop Version'}</span>
          </div>
          <p class="build-desc">Native Windows client with whole-device encrypted TUN routing, SlowDNS, UDP/Hysteria, and V2Ray support.</p>
          <div class="sha-box" style="padding:7px 10px;">
            <i class="fa-solid fa-file-arrow-down" style="color:var(--cyan);"></i>
            <span>${C.escapeHtml(winDisplayFileName)}</span>
          </div>
          <div class="build-metrics">
            <span><i class="fa-solid fa-download"></i> <strong>${C.formatNumber(winCount)}</strong> downloads</span>
            <span class="mono">v${C.escapeHtml(winMeta.latest_version)}</span>
          </div>
          <div class="build-actions">
            <button type="button" class="btn ${winIsTopRec ? 'btn-emerald' : 'btn-primary'} btn-sm" style="flex:1;"
              data-dl-url="${C.escapeHtml(winFinalUrl)}" data-dl-key="${winStatKey}" data-dl-name="${C.escapeHtml(winDisplayFileName)}">
              <i class="fa-solid fa-download"></i> Download ${C.escapeHtml(winDisplayFileName)}
            </button>
          </div>
        </article>
      `;
    }

    // Android Release Notes
    const andNotes = $('androidReleaseNotes');
    if (andNotes) {
      const list = Array.isArray(andMeta.release_notes) && andMeta.release_notes.length
        ? andMeta.release_notes
        : C.FALLBACK_ANDROID.release_notes;
      andNotes.innerHTML = list.map((n) => `<li>${C.escapeHtml(n)}</li>`).join('');
    }

    // Windows Cards in Windows Detail Section (Installer + Portable)
    const winCards = [
      {
        key: 'windows-x64',
        title: 'Windows Installer (.exe)',
        sub: 'Recommended • Windows 10/11 64-bit',
        desc: 'Standard setup installer with whole-device TUN routing and built-in SlowDNS.',
        statKey: 'windows_installer',
        fileName: winFileName,
        icon: 'fa-windows'
      },
      {
        key: 'windows-portable',
        title: 'Portable Archive (.zip)',
        sub: 'No Installer • Extract & Run',
        desc: 'Self-contained folder archive for quick testing or running without system installation.',
        statKey: 'windows_portable',
        fileName: winPortableFileName,
        icon: 'fa-file-zipper'
      }
    ];

    const winGrid = $('windowsBuildsGrid');
    if (winGrid) {
      winGrid.innerHTML = winCards.map((c) => {
        const directUrl = C.getBuildDownloadUrl(winMeta, c.key);
        const finalUrl = directUrl || winMeta.manual_url || '';
        const isRec = rec.platform === 'windows' && rec.abi === c.key;
        const count = Number(state.stats[c.statKey] || 0);
        const isBrand = c.icon === 'fa-windows';
        return `
          <article class="build-card ${isRec ? 'recommended' : ''}">
            <div class="build-card-top">
              <div>
                <div class="build-abi"><i class="${isBrand ? 'fa-brands' : 'fa-solid'} ${c.icon}" style="color:var(--cyan);margin-right:6px;"></i>${C.escapeHtml(c.title)}</div>
                <div class="build-subtitle">${C.escapeHtml(c.sub)}</div>
              </div>
              ${isRec ? '<span class="badge badge-emerald">Best Match</span>' : `<span class="badge badge-cyan">x64</span>`}
            </div>
            <p class="build-desc">${C.escapeHtml(c.desc)}</p>
            <div class="build-metrics">
              <span><i class="fa-solid fa-download"></i> <strong>${C.formatNumber(count)}</strong> downloads</span>
              <span class="mono">${C.escapeHtml(c.fileName)}</span>
            </div>
            <div class="build-actions">
              <button type="button" class="btn ${isRec ? 'btn-emerald' : 'btn-primary'} btn-sm" style="flex:1;"
                data-dl-url="${C.escapeHtml(finalUrl)}" data-dl-key="${c.statKey}" data-dl-name="${C.escapeHtml(c.fileName)}">
                <i class="fa-solid fa-download"></i> Download
              </button>
            </div>
          </article>
        `;
      }).join('');
    }

    // Windows SHA-256 & Notes
    const shaEl = $('windowsShaText');
    if (shaEl) {
      shaEl.textContent = winMeta.sha256 || 'Verified checksum will appear here once published.';
    }
    const copyShaBtn = $('copyWinShaBtn');
    if (copyShaBtn) {
      copyShaBtn.onclick = () => {
        if (winMeta.sha256) copyText(winMeta.sha256, 'SHA-256 checksum');
        else toast('No checksum published yet.', 'info');
      };
    }

    const winNotes = $('windowsReleaseNotes');
    if (winNotes) {
      const list = Array.isArray(winMeta.release_notes) && winMeta.release_notes.length
        ? winMeta.release_notes
        : C.FALLBACK_WINDOWS.release_notes;
      winNotes.innerHTML = list.map((n) => `<li>${C.escapeHtml(n)}</li>`).join('');
    }

    // Bind dynamic download buttons
    document.querySelectorAll('[data-dl-url]').forEach((btn) => {
      btn.onclick = () => triggerDownload(btn.dataset.dlUrl, btn.dataset.dlKey, btn.dataset.dlName);
    });
  }

  // ---------- Protocols Section ----------
  function renderProtocols() {
    const grid = $('protocolsGrid');
    if (!grid) return;

    const list = C.PROTOCOLS.filter((p) => {
      if (state.protocolFilter === 'windows') return p.windows === 'supported';
      if (state.protocolFilter === 'android') return p.android;
      return true;
    });

    grid.innerHTML = list.map((p) => {
      const winBadge = p.windows === 'supported'
        ? '<span class="badge badge-cyan"><i class="fa-brands fa-windows"></i> Windows</span>'
        : '<span class="badge badge-amber"><i class="fa-brands fa-windows"></i> Planned</span>';
      return `
        <article class="proto-card" data-proto="${p.id}" tabindex="0">
          <div class="proto-head">
            <div class="proto-icon"><i class="fa-solid ${p.icon}"></i></div>
            <span class="badge badge-muted mono">${C.escapeHtml(p.badge)}</span>
          </div>
          <h3>${C.escapeHtml(p.name)}</h3>
          <p>${C.escapeHtml(p.summary)}</p>
          <div class="proto-platforms">
            <span class="badge badge-emerald"><i class="fa-brands fa-android"></i> Android</span>
            ${winBadge}
          </div>
          <div class="proto-specs">
            <div><div class="proto-spec-k">Default Port</div><div class="proto-spec-v">${C.escapeHtml(p.defaultPort)}</div></div>
            <div><div class="proto-spec-k">Transport</div><div class="proto-spec-v">${C.escapeHtml(p.layer)}</div></div>
          </div>
          <div class="proto-flow">
            <div style="color:var(--brand-bright);font-weight:700;margin-bottom:4px;">Packet Flow:</div>
            <div>${C.escapeHtml(p.flow)}</div>
            <div style="color:var(--text-dim);margin-top:6px;">Tip: ${C.escapeHtml(p.tip)}</div>
          </div>
          <div style="font-size:0.72rem;color:var(--text-dim);text-align:right;">
            <i class="fa-solid fa-diagram-next"></i> Click to view packet flow
          </div>
        </article>
      `;
    }).join('');

    grid.querySelectorAll('.proto-card').forEach((card) => {
      card.addEventListener('click', () => card.classList.toggle('expanded'));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          card.classList.toggle('expanded');
        }
      });
    });
  }

  // ---------- Stats, Ratings & Comments ----------
  function renderStats() {
    $('heroTotalDownloads').textContent = C.formatNumber(state.stats.total_downloads || 0);
  }

  function renderReviews() {
    const all = state.reviews || [];

    // Average + distribution (exclude official Admin announcements from user rating average)
    const rated = all.filter((r) => !r.isAdmin);
    const total = rated.length;
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let sum = 0;
    rated.forEach((r) => {
      const k = Math.min(5, Math.max(1, Math.round(Number(r.rating || 5))));
      counts[k]++;
      sum += k;
    });
    const avg = total ? (sum / total) : 0;
    $('heroAvgRating').textContent = total ? avg.toFixed(1) : '—';
    $('heroReviewCount').textContent = C.formatNumber(total);
    $('avgRatingBig').textContent = total ? avg.toFixed(1) : '—';
    $('totalReviewsCount').textContent = C.formatNumber(total);

    const rounded = Math.round(avg);
    $('avgStarsDisplay').textContent = total ? ('★'.repeat(rounded) + '☆'.repeat(5 - rounded)) : '☆☆☆☆☆';

    const barsEl = $('ratingBars');
    if (barsEl) {
      barsEl.innerHTML = [5, 4, 3, 2, 1].map((s) => {
        const pct = total ? Math.round((counts[s] / total) * 100) : 0;
        return `
          <div class="bar-row">
            <span>${s} <i class="fa-solid fa-star" style="color:#fbbf24;font-size:0.7rem;"></i></span>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
            <span style="text-align:right;">${counts[s]}</span>
          </div>
        `;
      }).join('');
    }

    const badge = $('reviewsSyncBadge');
    if (badge) {
      badge.className = `badge ${state.reviewsLive ? 'badge-emerald' : 'badge-amber'}`;
      badge.textContent = state.reviewsLive ? '● Live' : '● Offline Cache';
    }

    // Filter + sort list
    let list = all.filter((r) => state.reviewFilter === 'all' || r.platform === state.reviewFilter);
    if (state.reviewSort === 'highest') list.sort((a, b) => (b.rating - a.rating) || (b.createdAt - a.createdAt));
    else if (state.reviewSort === 'lowest') list.sort((a, b) => (a.rating - b.rating) || (b.createdAt - a.createdAt));
    else if (state.reviewSort === 'helpful') list.sort((a, b) => ((b.likes || 0) - (a.likes || 0)) || (b.createdAt - a.createdAt));
    else list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const likedSet = new Set(API.getLikedIds());
    const adminSession = API.getAuthSession();
    const isAdmin = Boolean(adminSession);

    // Toggle Admin Banner & Post-as-Admin checkbox inside Ratings & Comments section
    const admBanner = $('reviewsAdminBanner');
    if (admBanner) admBanner.classList.toggle('hidden', !isAdmin);
    if (isAdmin && $('reviewsAdminEmail')) {
      $('reviewsAdminEmail').textContent = `Signed in as ${adminSession.email} — your comments & replies display with the Verified Admin badge & official banner.`;
    }
    const postAsAdminWrap = $('adminPostToggleWrap');
    if (postAsAdminWrap) postAsAdminWrap.classList.toggle('hidden', !isAdmin);

    const listEl = $('reviewsList');
    if (!listEl) return;

    if (!list.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          <i class="fa-regular fa-comments" style="font-size:1.8rem;color:var(--brand-bright);margin-bottom:8px;"></i>
          <div style="font-weight:700;color:var(--text);margin-bottom:4px;">No reviews yet for this filter</div>
          <div style="font-size:0.84rem;">Be the first to rate ISHEMA GUARD and share how it works on your device!</div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = list.map((r) => {
      const initial = (r.name || 'U').trim().charAt(0).toUpperCase();
      const stars = '★'.repeat(Math.min(5, Math.max(1, r.rating || 5))) + '☆'.repeat(Math.max(0, 5 - (r.rating || 5)));
      const isLiked = likedSet.has(r.id);
      const isAdmPost = Boolean(r.isAdmin);
      const platBadge = r.platform === 'Windows'
        ? '<span class="badge badge-cyan"><i class="fa-brands fa-windows"></i> Windows</span>'
        : '<span class="badge badge-emerald"><i class="fa-brands fa-android"></i> Android</span>';
      const replies = Array.isArray(r.replies) ? r.replies : [];

      const repliesHtml = replies.length ? `
        <div class="replies-thread">
          ${replies.map((rp) => `
            <div class="admin-reply-card">
              <div class="reply-admin-banner">
                <span><i class="fa-solid fa-shield-halved"></i> Official Admin Response</span>
                ${isAdmin ? `<button type="button" class="btn btn-ghost btn-sm" style="padding:2px 7px;font-size:0.68rem;color:#fff;border-color:rgba(255,255,255,0.3);" data-del-reply-rev="${C.escapeHtml(r.id)}" data-del-reply-id="${C.escapeHtml(rp.id)}" title="Delete reply"><i class="fa-solid fa-trash"></i></button>` : ''}
              </div>
              <div class="reply-body-wrap">
                <div class="reply-head">
                  <div class="reply-author">
                    <div class="avatar admin-avatar" style="width:26px;height:26px;"><img src="assets/icon.png" alt="Admin" /></div>
                    <strong style="font-size:0.84rem;">${C.escapeHtml(rp.name || 'ISHEMA GUARD Team')}</strong>
                    <span class="verified-admin-badge"><i class="fa-solid fa-circle-check"></i> Verified Admin</span>
                    <span style="font-size:0.72rem;color:var(--text-dim);">${C.escapeHtml(C.formatDate(rp.createdAt))}</span>
                  </div>
                </div>
                <p class="reply-text">${C.escapeHtml(rp.comment)}</p>
              </div>
            </div>
          `).join('')}
        </div>
      ` : '';

      return `
        <article class="review-card ${isAdmPost ? 'is-admin' : ''}">
          ${isAdmPost ? `
            <div class="review-admin-strip">
              <span><i class="fa-solid fa-shield-halved"></i> ISHEMA GUARD • Official Admin Comment</span>
              <span class="verified-admin-badge" style="box-shadow:none;background:rgba(255,255,255,0.18);"><i class="fa-solid fa-circle-check"></i> Verified</span>
            </div>
          ` : ''}
          <div class="review-top">
            <div class="review-author">
              <div class="avatar ${isAdmPost ? 'admin-avatar' : ''}">
                ${isAdmPost ? '<img src="assets/icon.png" alt="ISHEMA GUARD Admin" />' : C.escapeHtml(initial)}
              </div>
              <div>
                <div class="review-name" style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                  <span>${C.escapeHtml(r.name)}</span>
                  ${isAdmPost ? '<span class="verified-admin-badge"><i class="fa-solid fa-circle-check"></i> Verified Admin</span>' : ''}
                </div>
                <div class="review-meta">
                  ${platBadge}
                  ${r.version ? `<span class="mono">v${C.escapeHtml(r.version)}</span>` : ''}
                  <span>${C.escapeHtml(C.formatDate(r.createdAt))}</span>
                </div>
              </div>
            </div>
            ${isAdmPost ? '' : `<div class="stars-display" style="font-size:0.9rem;">${stars}</div>`}
          </div>
          <p class="review-body">${C.escapeHtml(r.comment)}</p>
          <div class="review-foot" style="flex-wrap:wrap;">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn ${isLiked ? 'btn-secondary' : 'btn-ghost'} btn-sm" data-like-id="${C.escapeHtml(r.id)}">
                <i class="fa-${isLiked ? 'solid' : 'regular'} fa-thumbs-up"></i>
                <span>Helpful (${Number(r.likes || 0)})</span>
              </button>
              ${isAdmin ? `
                <button type="button" class="btn btn-secondary btn-sm" data-reply-toggle="${C.escapeHtml(r.id)}">
                  <i class="fa-solid fa-reply"></i> Reply as Admin
                </button>
              ` : ''}
            </div>
            ${isAdmin ? `
              <button type="button" class="btn btn-danger btn-sm" data-inline-del="${C.escapeHtml(r.id)}" title="Delete comment">
                <i class="fa-solid fa-trash"></i>
              </button>
            ` : ''}
          </div>
          ${repliesHtml}
          ${isAdmin ? `
            <div class="inline-reply-box hidden" id="replyBox_${C.escapeHtml(r.id)}">
              <div style="display:flex;align-items:center;gap:8px;font-size:0.78rem;color:var(--text-muted);">
                <span class="verified-admin-badge"><i class="fa-solid fa-circle-check"></i> Verified Admin</span>
                <span>Replying to <strong>${C.escapeHtml(r.name)}</strong></span>
              </div>
              <input type="text" class="input" id="replyAuthor_${C.escapeHtml(r.id)}" value="ISHEMA GUARD Official" maxlength="48" placeholder="Admin display name" />
              <textarea class="textarea" id="replyText_${C.escapeHtml(r.id)}" placeholder="Write your official admin response…" maxlength="800"></textarea>
              <div class="inline-reply-actions">
                <button type="button" class="btn btn-ghost btn-sm" data-reply-cancel="${C.escapeHtml(r.id)}">Cancel</button>
                <button type="button" class="btn btn-primary btn-sm" data-reply-send="${C.escapeHtml(r.id)}">
                  <i class="fa-solid fa-paper-plane"></i> Send Official Reply
                </button>
              </div>
            </div>
          ` : ''}
        </article>
      `;
    }).join('');

    listEl.querySelectorAll('[data-like-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await API.toggleLikeReview(btn.dataset.likeId);
        state.reviews = res.items;
        renderReviews();
      });
    });

    // Admin inline reply toggle / cancel / send
    listEl.querySelectorAll('[data-reply-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const box = $(`replyBox_${btn.dataset.replyToggle}`);
        if (box) {
          box.classList.toggle('hidden');
          const ta = $(`replyText_${btn.dataset.replyToggle}`);
          if (!box.classList.contains('hidden') && ta) ta.focus();
        }
      });
    });
    listEl.querySelectorAll('[data-reply-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const box = $(`replyBox_${btn.dataset.replyCancel}`);
        if (box) box.classList.add('hidden');
      });
    });
    listEl.querySelectorAll('[data-reply-send]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const revId = btn.dataset.replySend;
        const msg = ($(`replyText_${revId}`) || {}).value || '';
        const author = ($(`replyAuthor_${revId}`) || {}).value || 'ISHEMA GUARD Official';
        if (!msg.trim()) {
          toast('Please write a reply message.', 'warning');
          return;
        }
        btn.disabled = true;
        try {
          const res = await API.replyToReview(revId, msg, author);
          state.reviews = res.items;
          renderReviews();
          toast('Official Admin reply posted!', 'success');
          if (window.IWACU_ADMIN && typeof window.IWACU_ADMIN.refreshModeration === 'function') {
            window.IWACU_ADMIN.refreshModeration();
          }
        } catch (err) {
          toast(err.message || 'Reply failed.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    // Admin inline delete comment
    listEl.querySelectorAll('[data-inline-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const updated = await API.deleteReview(btn.dataset.inlineDel);
          state.reviews = updated;
          renderReviews();
          toast('Comment deleted.', 'success');
          if (window.IWACU_ADMIN && typeof window.IWACU_ADMIN.refreshModeration === 'function') {
            window.IWACU_ADMIN.refreshModeration();
          }
        } catch (err) {
          toast('Delete failed: ' + err.message, 'error');
        }
      });
    });

    // Admin inline delete reply
    listEl.querySelectorAll('[data-del-reply-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const updated = await API.deleteReply(btn.dataset.delReplyRev, btn.dataset.delReplyId);
          state.reviews = updated;
          renderReviews();
          toast('Admin reply removed.', 'success');
        } catch (err) {
          toast('Delete reply failed: ' + err.message, 'error');
        }
      });
    });
  }

  function initReviewControls() {
    // Star picker
    const stars = document.querySelectorAll('#starPicker .star-btn');
    const paintStars = (val) => {
      stars.forEach((b) => {
        const n = Number(b.dataset.star);
        b.classList.toggle('active', n <= val);
      });
    };
    stars.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedRating = Number(btn.dataset.star);
        paintStars(state.selectedRating);
      });
    });

    // Filters
    document.querySelectorAll('#reviewFilterTabs .seg-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('#reviewFilterTabs .seg-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        state.reviewFilter = tab.dataset.rfilter;
        renderReviews();
      });
    });

    const sortSel = $('reviewSortSelect');
    if (sortSel) {
      sortSel.addEventListener('change', () => {
        state.reviewSort = sortSel.value;
        renderReviews();
      });
    }

    // Submit form
    const form = $('reviewForm');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = $('revName').value.trim();
        const comment = $('revComment').value.trim();
        if (!name || !comment) {
          toast('Please enter your name and comment.', 'warning');
          return;
        }
        const btn = $('submitReviewBtn');
        btn.disabled = true;
        const orig = btn.innerHTML;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Posting…';

        try {
          const postAsAdmin = API.isAdminSignedIn() && $('revPostAsAdmin') && $('revPostAsAdmin').checked;
          const payload = {
            name,
            platform: $('revPlatform').value,
            version: $('revVersion').value.trim(),
            rating: state.selectedRating,
            comment
          };
          const res = postAsAdmin
            ? await API.postAdminComment(payload)
            : await API.postReview(payload);
          state.reviews = res.items;
          state.reviewsLive = res.live;
          renderReviews();
          form.reset();
          if ($('revPostAsAdmin')) $('revPostAsAdmin').checked = true;
          state.selectedRating = 5;
          paintStars(5);
          toast(
            postAsAdmin
              ? 'Official Admin comment posted with Verified badge!'
              : (res.live ? 'Thanks! Your rating & comment are live.' : 'Saved locally (offline right now).'),
            res.live ? 'success' : 'warning'
          );
          if (window.IWACU_ADMIN && typeof window.IWACU_ADMIN.refreshModeration === 'function') {
            window.IWACU_ADMIN.refreshModeration();
          }
        } catch (err) {
          toast(err.message || 'Could not post comment.', 'error');
        } finally {
          btn.disabled = false;
          btn.innerHTML = orig;
        }
      });
    }

    // Admin banner quick buttons
    const openStudioFromReviews = $('reviewsOpenStudioBtn');
    if (openStudioFromReviews) {
      openStudioFromReviews.addEventListener('click', () => {
        if (window.IWACU_ADMIN) window.IWACU_ADMIN.openModal();
      });
    }
    const signOutFromReviews = $('reviewsAdminSignOutBtn');
    if (signOutFromReviews) {
      signOutFromReviews.addEventListener('click', () => {
        API.signOutAdmin();
        renderReviews();
        toast('Signed out of Admin mode.', 'info');
      });
    }
  }

  // ---------- Live Sync All 3 Sources ----------
  async function syncAll(silent) {
    const pill = $('globalSyncPill');
    const pillTxt = $('globalSyncText');
    if (pill) { pill.classList.add('syncing'); pill.classList.remove('live', 'error'); }
    if (pillTxt) pillTxt.textContent = 'Syncing…';

    $('syncFsDetail').textContent = 'Checking…';
    $('syncGhDetail').textContent = 'Checking…';
    $('syncGenDetail').textContent = 'Checking…';

    const [andRes, winRes, ghRes, genRes, statsRes, revRes] = await Promise.allSettled([
      API.fetchAndroidUpdate(),
      API.fetchWindowsUpdate(),
      API.fetchGitHubReleases(),
      API.fetchConfigGenStatus(),
      API.fetchStats(),
      API.fetchReviews()
    ]);

    if (andRes.status === 'fulfilled') state.androidMeta = andRes.value;
    if (winRes.status === 'fulfilled') state.windowsMeta = winRes.value;
    if (ghRes.status === 'fulfilled') state.releases = ghRes.value || [];
    if (genRes.status === 'fulfilled') state.configGen = genRes.value;
    if (statsRes.status === 'fulfilled') {
      state.stats = statsRes.value.stats;
      state.statsLive = statsRes.value.live;
    }
    if (revRes.status === 'fulfilled') {
      state.reviews = revRes.value.items;
      state.reviewsLive = revRes.value.live;
    }

    // If primary metadata had no direct asset URL yet, seamlessly enrich from latest release
    if (state.releases.length) {
      const latest = state.releases[0];
      if (!C.getBuildDownloadUrl(state.androidMeta, 'arm64-v8a') && latest.android.arm64) {
        state.androidMeta.inbuilt_url_arm64_v8a = latest.android.arm64;
      }
      if (!C.getBuildDownloadUrl(state.androidMeta, 'armeabi-v7a') && latest.android.armv7) {
        state.androidMeta.inbuilt_url_armeabi_v7a = latest.android.armv7;
      }
      if (!C.getBuildDownloadUrl(state.androidMeta, 'universal') && latest.android.universal) {
        state.androidMeta.inbuilt_url = latest.android.universal;
      }
      if (!C.getBuildDownloadUrl(state.windowsMeta, 'windows-x64') && latest.windows.installer) {
        state.windowsMeta.inbuilt_url_windows_x64 = latest.windows.installer;
        state.windowsMeta.inbuilt_url = latest.windows.installer;
      }
      if (!state.windowsMeta.portable_url && latest.windows.portable) {
        state.windowsMeta.portable_url = latest.windows.portable;
      }
    }

    // Public-safe Sync Strip badges (no project IDs, collection names, or repo paths exposed)
    const fsOk = state.androidMeta.source === 'firestore' || state.windowsMeta.source === 'firestore';
    setSourceBadge('syncFsBadge', fsOk ? 'Online' : 'Cached', fsOk ? 'badge-emerald' : 'badge-amber');
    $('syncFsDetail').textContent = `Android v${state.androidMeta.latest_version} • Win v${state.windowsMeta.latest_version}`;

    const ghOk = ghRes.status === 'fulfilled' && state.releases.length > 0;
    setSourceBadge('syncGhBadge', ghOk ? 'Ready' : (ghRes.status === 'fulfilled' ? 'Standby' : 'Offline'), ghOk ? 'badge-emerald' : 'badge-amber');
    $('syncGhDetail').textContent = ghOk
      ? `Latest package ready (${state.releases[0].tag})`
      : (ghRes.status === 'fulfilled' ? 'No extra packages yet' : 'Temporarily unavailable');

    const gen = state.configGen;
    const genOk = gen && (gen.github.ok || gen.firestore.ok);
    setSourceBadge('syncGenBadge', genOk ? 'Active' : 'Offline', genOk ? 'badge-emerald' : 'badge-amber');
    if (genOk) {
      const bestVer = gen.winner === 'github' ? gen.github.version : gen.firestore.version;
      $('syncGenDetail').textContent = bestVer ? `Config v${bestVer} online` : 'Cloud config active';
      if (bestVer) {
        $('heroConfigBadge').innerHTML = `<i class="fa-solid fa-bolt"></i> Config v${C.escapeHtml(bestVer)}`;
      }
    } else {
      $('syncGenDetail').textContent = 'Checking again soon';
    }

    if (pill) {
      pill.classList.remove('syncing');
      pill.classList.add(fsOk || ghOk || genOk ? 'live' : 'error');
    }
    if (pillTxt) pillTxt.textContent = fsOk ? 'Online' : (ghOk || genOk ? 'Synced' : 'Offline');

    renderAnalyzer();
    renderDownloads();
    renderStats();
    renderReviews();

    if (window.IWACU_ADMIN && typeof window.IWACU_ADMIN.onPortalSynced === 'function') {
      window.IWACU_ADMIN.onPortalSynced();
    }
    if (!silent) toast('All releases and configurations are up to date!', 'success');
  }

  function setSourceBadge(id, text, cls) {
    const el = $(id);
    if (!el) return;
    el.className = `badge ${cls}`;
    el.textContent = text;
  }

  // ---------- Init ----------
  function initUI() {
    initTheme();

    // Mobile nav toggle
    const mob = $('mobileMenuBtn');
    const nav = $('navLinks');
    if (mob && nav) {
      mob.addEventListener('click', () => nav.classList.toggle('open'));
      nav.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => nav.classList.remove('open')));
    }

    // Protocol filter tabs
    document.querySelectorAll('#protocolFilterTabs .seg-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('#protocolFilterTabs .seg-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        state.protocolFilter = tab.dataset.filter;
        renderProtocols();
      });
    });

    // Global & section re-sync buttons
    const globalSync = $('globalSyncPill');
    if (globalSync) globalSync.addEventListener('click', () => syncAll(false));
    const resyncBtn = $('resyncBtn');
    if (resyncBtn) resyncBtn.addEventListener('click', () => syncAll(false));

    renderProtocols();
    initReviewControls();
    initAnalyzer().then(() => syncAll(true));
  }

  window.IWACU_APP = {
    state,
    toast,
    copyText,
    syncAll,
    renderDownloads,
    renderReviews,
    renderStats
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUI);
  } else {
    initUI();
  }
})(window);

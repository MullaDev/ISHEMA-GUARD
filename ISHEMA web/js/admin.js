/**
 * Admin Studio Controller
 *  - Auto-detects GitHub Releases (MullaDev/iwacu_vpn) & fills Android/Windows forms
 *  - Uploads .apk / .exe / .zip directly to GitHub Releases (with user-supplied PAT)
 *  - Computes local SHA-256 checksums inside the browser (zero upload needed)
 *  - Publishes exact IwacuConfigGen schemas to:
 *      updates/app_update          (Android)
 *      updates/windows_app_update  (Windows)
 *  - Compares IwacuConfigGen GitHub Raw (MullaDev/ivUpdat/configv1.json) vs Firestore (configs/configv1)
 *  - Optional periodic auto-watcher that alerts when a new release or config version appears
 *  - Download breakdown analytics + review moderation
 *  - Optional client-side convenience passcode gate (SHA-256)
 */
(function (window) {
  'use strict';

  const C = window.IWACU_CONFIG;
  const ARCH = window.IWACU_ARCH;
  const API = window.IWACU_API;
  const APP = window.IWACU_APP;

  const TOKEN_KEY = 'iwacu_admin_gh_pat_v1';
  let watcherTimer = null;
  let pendingWinFile = null;
  let lastSeenGhTag = '';
  let lastSeenGenVer = 0;

  function $(id) { return document.getElementById(id); }

  function getSavedToken() {
    return (localStorage.getItem(TOKEN_KEY) || '').trim();
  }
  function saveToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token.trim());
    else localStorage.removeItem(TOKEN_KEY);
  }

  // ---------- Modal Open / Close / Firebase Auth Gate ----------
  function openModal() {
    const modal = $('adminModal');
    if (!modal) return;
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';

    const session = API.getAuthSession();
    const errEl = $('adminLoginError');
    if (errEl) { errEl.classList.add('hidden'); errEl.textContent = ''; }

    if (!session) {
      $('adminLockScreen').classList.remove('hidden');
      $('adminWorkspace').classList.add('hidden');
      $('adminSignOutBtn').classList.add('hidden');
      $('adminUserBadge').classList.add('hidden');
      const s = C.loadSettings();
      if ($('adminApiKeyInput') && s.firebaseWebApiKey) {
        $('adminApiKeyInput').value = s.firebaseWebApiKey;
      }
    } else {
      $('adminLockScreen').classList.add('hidden');
      $('adminWorkspace').classList.remove('hidden');
      $('adminSignOutBtn').classList.remove('hidden');
      $('adminUserBadge').textContent = session.email || 'Admin';
      $('adminUserBadge').classList.remove('hidden');
      populateReleasePicker();
      loadAndroidFormFromState();
      loadWindowsFormFromState();
      renderConfigGenWatcher();
      refreshAnalytics();
      refreshModeration();
      loadSettingsForm();
    }
  }

  function closeModal() {
    const modal = $('adminModal');
    if (modal) modal.classList.remove('open');
    document.body.style.overflow = '';
    if (location.hash === '#admin') history.replaceState(null, '', location.pathname + location.search);
  }

  // ---------- Tabs ----------
  function initTabs() {
    const map = {
      android: 'adminTabAndroid',
      windows: 'adminTabWindows',
      configgen: 'adminTabConfigGen',
      analytics: 'adminTabAnalytics',
      settings: 'adminTabSettings'
    };
    document.querySelectorAll('.admin-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.admin-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const target = btn.dataset.atab;
        Object.keys(map).forEach((k) => {
          const el = $(map[k]);
          if (el) el.classList.toggle('hidden', k !== target);
        });
        if (target === 'analytics') { refreshAnalytics(); refreshModeration(); }
        if (target === 'configgen') { renderConfigGenWatcher(); }
      });
    });
  }

  // ---------- GitHub Release Picker & Auto-Fill ----------
  function populateReleasePicker() {
    const sel = $('admReleasePicker');
    if (!sel) return;
    const rels = APP.state.releases || [];
    if (!rels.length) {
      sel.innerHTML = '<option value="">No GitHub releases found</option>';
      return;
    }
    sel.innerHTML = rels.map((r, i) =>
      `<option value="${i}">${C.escapeHtml(r.tag || r.name)} (${r.rawAssets.length} assets)</option>`
    ).join('');
  }

  function getSelectedRelease() {
    const rels = APP.state.releases || [];
    const sel = $('admReleasePicker');
    const idx = sel && sel.value !== '' ? Number(sel.value) : 0;
    return rels[idx] || rels[0] || null;
  }

  function autoFillAndroidFromGitHub() {
    const rel = getSelectedRelease();
    if (!rel) {
      APP.toast('No GitHub releases detected yet. Click Check Updates first.', 'warning');
      return;
    }
    $('admAndVersion').value = rel.version || $('admAndVersion').value;
    $('admAndArm64').value = rel.android.arm64 || $('admAndArm64').value;
    $('admAndArmv7').value = rel.android.armv7 || $('admAndArmv7').value;
    $('admAndX86_64').value = rel.android.x86_64 || $('admAndX86_64').value;
    $('admAndUniversal').value = rel.android.universal || $('admAndUniversal').value;
    $('admAndManual').value = rel.html_url || $('admAndManual').value;
    if (rel.notes && rel.notes.length) {
      $('admAndNotes').value = rel.notes.join('\n');
    }
    updateAndroidPreview();

    const fsVer = APP.state.androidMeta.latest_version || '0';
    const cmp = C.compareVersions(rel.version, fsVer);
    const statusText = cmp > 0
      ? `Newer release ${rel.tag} detected (live Firestore is v${fsVer}) — ready to publish!`
      : `Loaded ${rel.tag} (${rel.rawAssets.length} assets) — live Firestore is v${fsVer}.`;
    $('admAndroidDetectStatus').textContent = statusText;
    APP.toast(`Auto-filled Android fields from ${rel.tag}!`, 'success');
  }

  function autoFillWindowsFromGitHub() {
    const rel = getSelectedRelease();
    if (!rel) {
      APP.toast('No GitHub releases detected yet.', 'warning');
      return;
    }
    // Try finding a release containing windows assets if selected one has none
    const target = (rel.windows.installer || rel.windows.portable)
      ? rel
      : (APP.state.releases || []).find((r) => r.windows.installer || r.windows.portable) || rel;

    $('admWinVersion').value = target.version || $('admWinVersion').value;
    $('admWinInstaller').value = target.windows.installer || $('admWinInstaller').value;
    $('admWinPortable').value = target.windows.portable || $('admWinPortable').value;
    $('admWinManual').value = target.html_url || $('admWinManual').value;
    if (target.notes && target.notes.length) {
      $('admWinNotes').value = target.notes.join('\n');
    }
    updateWindowsPreview();
    $('admWinDetectStatus').textContent = (target.windows.installer || target.windows.portable)
      ? `Loaded Windows assets from ${target.tag}.`
      : `Release ${target.tag} has no .exe/.zip assets yet — paste URL or upload below.`;
    APP.toast(`Checked GitHub release ${target.tag} for Windows assets.`, 'success');
  }

  // ---------- Load Forms & Live JSON Previews ----------
  function buildAndroidPayload() {
    const arm64 = $('admAndArm64').value.trim();
    const armv7 = $('admAndArmv7').value.trim();
    const x86_64 = $('admAndX86_64').value.trim();
    const universal = $('admAndUniversal').value.trim();
    const notes = $('admAndNotes').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return {
      latest_version: $('admAndVersion').value.trim(),
      inbuilt_url: universal,
      inbuilt_url_arm64_v8a: arm64,
      inbuilt_url_armeabi_v7a: armv7,
      inbuilt_url_x86_64: x86_64,
      inbuilt_url_x86: '',
      inbuilt_urls: {
        'arm64-v8a': arm64,
        'armeabi-v7a': armv7,
        'x86_64': x86_64
      },
      manual_url: $('admAndManual').value.trim(),
      force_update: $('admAndForce').checked,
      release_notes: notes
    };
  }

  function buildWindowsPayload() {
    const installer = $('admWinInstaller').value.trim();
    const notes = $('admWinNotes').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return {
      platform: 'windows',
      latest_version: $('admWinVersion').value.trim(),
      inbuilt_url: installer,
      inbuilt_url_windows_x64: installer,
      inbuilt_urls: { 'windows-x64': installer },
      portable_url: $('admWinPortable').value.trim(),
      sha256: $('admWinSha256').value.trim().toLowerCase(),
      manual_url: $('admWinManual').value.trim(),
      force_update: $('admWinForce').checked,
      release_notes: notes
    };
  }

  function updateAndroidPreview() {
    const el = $('admAndroidJsonPreview');
    if (el) el.textContent = JSON.stringify(buildAndroidPayload(), null, 2);
  }

  function updateWindowsPreview() {
    const el = $('admWinJsonPreview');
    if (el) el.textContent = JSON.stringify(buildWindowsPayload(), null, 2);
  }

  function loadAndroidFormFromState() {
    const m = APP.state.androidMeta;
    $('admAndVersion').value = m.latest_version || '';
    $('admAndArm64').value = C.getBuildDownloadUrl(m, 'arm64-v8a');
    $('admAndArmv7').value = C.getBuildDownloadUrl(m, 'armeabi-v7a');
    $('admAndX86_64').value = C.getBuildDownloadUrl(m, 'x86_64');
    $('admAndUniversal').value = C.getBuildDownloadUrl(m, 'universal');
    $('admAndManual').value = m.manual_url || '';
    $('admAndForce').checked = Boolean(m.force_update);
    $('admAndNotes').value = Array.isArray(m.release_notes) ? m.release_notes.join('\n') : '';
    updateAndroidPreview();
  }

  function loadWindowsFormFromState() {
    const m = APP.state.windowsMeta;
    $('admWinVersion').value = m.latest_version || '';
    $('admWinInstaller').value = C.getBuildDownloadUrl(m, 'windows-x64');
    $('admWinPortable').value = C.getBuildDownloadUrl(m, 'windows-portable');
    $('admWinSha256').value = m.sha256 || '';
    $('admWinManual').value = m.manual_url || '';
    $('admWinForce').checked = Boolean(m.force_update);
    $('admWinNotes').value = Array.isArray(m.release_notes) ? m.release_notes.join('\n') : '';
    updateWindowsPreview();
  }

  // ---------- Direct GitHub Release Uploads & Local SHA-256 ----------
  async function handleAndroidFiles(files) {
    const list = Array.from(files || []).filter((f) => /\.apk$/i.test(f.name));
    if (!list.length) {
      APP.toast('Please select one or more .apk files.', 'warning');
      return;
    }
    const token = getSavedToken();
    if (!token) {
      APP.toast('Add a GitHub Fine-Grained PAT in "Repo & Security" to upload APKs directly to GitHub Releases.', 'warning');
      return;
    }
    const version = $('admAndVersion').value.trim();
    if (!version) {
      APP.toast('Enter the Android Latest Version first (used as the release tag, e.g. v' + '2.5).', 'warning');
      return;
    }
    const tag = version.startsWith('v') ? version : 'v' + version;
    try {
      APP.toast(`Preparing GitHub release ${tag}…`, 'info');
      const release = await API.fetchOrCreateGitHubRelease(token, tag, `ISHEMA GUARD ${tag}`, $('admAndNotes').value.trim());
      for (const file of list) {
        APP.toast(`Uploading ${file.name} (${C.formatBytes(file.size)})…`, 'info');
        const uploaded = await API.uploadAssetToGitHubRelease(token, release, file);
        const url = uploaded.browser_download_url || '';
        const low = file.name.toLowerCase();
        if (/arm64|aarch64|v8a/.test(low)) $('admAndArm64').value = url;
        else if (/armeabi|armv7|v7a/.test(low)) $('admAndArmv7').value = url;
        else if (/x86_64|amd64/.test(low)) $('admAndX86_64').value = url;
        else $('admAndUniversal').value = url;
      }
      if (release.html_url) $('admAndManual').value = release.html_url;
      updateAndroidPreview();
      APP.toast(`Uploaded ${list.length} APK(s) to ${tag}! Ready to publish to Firestore.`, 'success');
    } catch (err) {
      APP.toast(err.message, 'error');
    }
  }

  async function handleWindowsFile(file) {
    if (!file) return;
    pendingWinFile = file;
    $('admUploadWinAssetBtn').classList.remove('hidden');
    try {
      APP.toast(`Computing SHA-256 of ${file.name} locally…`, 'info');
      const hash = await ARCH.computeSha256(file);
      $('admWinSha256').value = hash;
      updateWindowsPreview();
      APP.toast(`SHA-256 computed for ${file.name}!`, 'success');
    } catch (err) {
      APP.toast('SHA-256 calculation failed: ' + err.message, 'error');
    }
  }

  async function uploadPendingWindowsFile() {
    if (!pendingWinFile) return;
    const token = getSavedToken();
    if (!token) {
      APP.toast('Add a GitHub PAT in "Repo & Security" to upload files directly.', 'warning');
      return;
    }
    const version = $('admWinVersion').value.trim();
    if (!version) {
      APP.toast('Enter the Windows Latest Version first (e.g. 1.0.1).', 'warning');
      return;
    }
    const tag = version.startsWith('v') ? version : `win-v${version}`;
    try {
      const btn = $('admUploadWinAssetBtn');
      btn.disabled = true;
      APP.toast(`Uploading ${pendingWinFile.name} to GitHub release ${tag}…`, 'info');
      const release = await API.fetchOrCreateGitHubRelease(token, tag, `ISHEMA GUARD Windows ${version}`, $('admWinNotes').value.trim());
      const uploaded = await API.uploadAssetToGitHubRelease(token, release, pendingWinFile);
      const url = uploaded.browser_download_url || '';
      if (/\.zip$/i.test(pendingWinFile.name)) $('admWinPortable').value = url;
      else $('admWinInstaller').value = url;
      if (release.html_url && !$('admWinManual').value.trim()) $('admWinManual').value = release.html_url;
      updateWindowsPreview();
      APP.toast(`Uploaded ${pendingWinFile.name} successfully!`, 'success');
    } catch (err) {
      APP.toast(err.message, 'error');
    } finally {
      $('admUploadWinAssetBtn').disabled = false;
    }
  }

  // ---------- Config Gen Watcher ----------
  function renderConfigGenWatcher() {
    const container = $('admConfigGenCards');
    if (!container) return;
    const gen = APP.state.configGen;
    if (!gen) {
      container.innerHTML = '<div class="empty-state">Checking IwacuConfigGen sources…</div>';
      return;
    }

    const card = (title, icon, src, isWinner) => `
      <div class="build-card ${isWinner ? 'recommended' : ''}">
        <div class="build-card-top">
          <div>
            <div class="build-abi"><i class="${icon}" style="color:var(--brand-bright);margin-right:6px;"></i>${C.escapeHtml(title)}</div>
            <div class="build-subtitle">${src.ok ? 'Reachable & parsed' : 'Unreachable / empty'}</div>
          </div>
          ${isWinner ? '<span class="badge badge-emerald">Active Winner</span>' : (src.ok ? '<span class="badge badge-muted">Synced</span>' : '<span class="badge badge-amber">Offline</span>')}
        </div>
        <div class="device-summary" style="margin:0;">
          <div class="device-row"><span class="k">Config Version</span><span class="v mono">${src.version ?? '—'}</span></div>
          <div class="device-row"><span class="k">Servers</span><span class="v mono">${src.servers}</span></div>
          <div class="device-row"><span class="k">Payloads / Tweaks</span><span class="v mono">${src.payloads || src.networks}</span></div>
          <div class="device-row"><span class="k">Show Network List</span><span class="v">${src.showNetworkList === null ? '—' : (src.showNetworkList ? 'ON' : 'OFF')}</span></div>
          <div class="device-row"><span class="k">World Map BG</span><span class="v">${src.showWorldMap === null ? '—' : (src.showWorldMap ? 'ON' : 'OFF')}</span></div>
        </div>
        ${src.releaseNotes ? `<div style="font-size:0.78rem;color:var(--text-muted);"><strong>Notes:</strong> ${C.escapeHtml(src.releaseNotes)}</div>` : ''}
      </div>
    `;

    container.innerHTML =
      card('Firestore (configs/configv1)', 'fa-solid fa-database', gen.firestore, gen.winner === 'firestore') +
      card('GitHub (MullaDev/ivUpdat)', 'fa-brands fa-github', gen.github, gen.winner === 'github');
  }

  function applyAutoWatcher() {
    if (watcherTimer) { clearInterval(watcherTimer); watcherTimer = null; }
    const s = C.loadSettings();
    const mins = Number(s.autoWatchMinutes || 0);
    const sel = $('admAutoWatchSelect');
    if (sel) sel.value = String(mins);
    const info = $('admWatcherInfo');
    if (mins <= 0) {
      if (info) info.textContent = 'Manual refresh only. Select an interval to auto-detect new releases.';
      return;
    }
    if (info) info.textContent = `Watching GitHub Releases & IwacuConfigGen every ${mins} min.`;
    watcherTimer = setInterval(async () => {
      await APP.syncAll(true);
      const latest = (APP.state.releases || [])[0];
      if (latest && latest.tag && lastSeenGhTag && latest.tag !== lastSeenGhTag) {
        APP.toast(`New GitHub release detected: ${latest.tag}! Open Admin Studio to publish.`, 'success');
      }
      if (latest && latest.tag) lastSeenGhTag = latest.tag;

      const gen = APP.state.configGen;
      const gVer = gen && gen.github.ok ? Number(gen.github.version || 0) : 0;
      if (gVer && lastSeenGenVer && gVer > lastSeenGenVer) {
        APP.toast(`New IwacuConfigGen config v${gVer} detected in repository!`, 'success');
      }
      if (gVer) lastSeenGenVer = gVer;
    }, mins * 60 * 1000);
  }

  // ---------- Analytics & Moderation ----------
  function refreshAnalytics() {
    const st = APP.state.stats || API.DEFAULT_STATS;
    const total = Number(st.total_downloads || 0);
    const badge = $('admTotalDlBadge');
    if (badge) badge.textContent = `${C.formatNumber(total)} total downloads`;

    const rows = [
      ['Android arm64-v8a', Number(st.android_arm64 || 0)],
      ['Android armeabi-v7a', Number(st.android_armv7 || 0)],
      ['Android x86_64', Number(st.android_x86_64 || 0)],
      ['Android Universal', Number(st.android_universal || 0)],
      ['Windows Installer', Number(st.windows_installer || 0)],
      ['Windows Portable', Number(st.windows_portable || 0)]
    ];
    const maxVal = Math.max(1, ...rows.map((r) => r[1]));
    const container = $('admDownloadBars');
    if (!container) return;
    container.innerHTML = rows.map(([label, val]) => {
      const pct = Math.round((val / maxVal) * 100);
      return `
        <div class="a-bar-row">
          <span>${C.escapeHtml(label)}</span>
          <div class="a-bar-track"><div class="a-bar-fill" style="width:${pct}%"></div></div>
          <span class="mono" style="text-align:right;font-weight:700;">${C.formatNumber(val)}</span>
        </div>
      `;
    }).join('');
  }

  function refreshModeration() {
    const el = $('admModerationList');
    if (!el) return;
    const list = APP.state.reviews || [];
    if (!list.length) {
      el.innerHTML = '<div class="empty-state">No user comments yet.</div>';
      return;
    }
    el.innerHTML = list.map((r) => `
      <div class="review-card" style="padding:14px 16px;">
        <div class="review-top" style="margin-bottom:6px;">
          <div>
            <strong>${C.escapeHtml(r.name)}</strong>
            <span class="badge ${r.platform === 'Windows' ? 'badge-cyan' : 'badge-emerald'}" style="margin-left:6px;">${C.escapeHtml(r.platform)}</span>
            <span style="color:#fbbf24;margin-left:6px;font-size:0.8rem;">${'★'.repeat(r.rating || 5)}</span>
            <span style="color:var(--text-dim);font-size:0.74rem;margin-left:6px;">${C.escapeHtml(C.formatDate(r.createdAt))}</span>
          </div>
          <button type="button" class="btn btn-danger btn-sm" data-del-rev="${C.escapeHtml(r.id)}">
            <i class="fa-solid fa-trash"></i> Delete
          </button>
        </div>
        <div style="font-size:0.84rem;color:var(--text-muted);">${C.escapeHtml(r.comment)}</div>
      </div>
    `).join('');

    el.querySelectorAll('[data-del-rev]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const updated = await API.deleteReview(btn.dataset.delRev);
          APP.state.reviews = updated;
          APP.renderReviews();
          refreshModeration();
          APP.toast('Comment removed from Firestore.', 'success');
        } catch (err) {
          APP.toast('Delete failed: ' + err.message, 'error');
        }
      });
    });
  }

  // ---------- Settings Form ----------
  function loadSettingsForm() {
    const s = C.loadSettings();
    $('setFsProject').value = s.firebaseProjectId;
    $('setGhOwner').value = s.githubOwner;
    $('setGhRepo').value = s.githubReleasesRepo;
    $('setGenRepo').value = s.configGenRepo;
    $('setGenPath').value = s.configGenPath;
    if ($('setProxyUrl')) $('setProxyUrl').value = s.downloadProxyUrl || '';
    $('setGhToken').value = getSavedToken();
    if ($('setWebApiKey')) $('setWebApiKey').value = s.firebaseWebApiKey || '';
  }

  // ---------- Hook Events ----------
  function bindDropzone(zoneId, inputId, handler) {
    const zone = $(zoneId);
    const input = $(inputId);
    if (!zone || !input) return;
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dragover'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('dragover');
      handler(e.dataTransfer.files);
    });
    input.addEventListener('change', () => handler(input.files));
  }

  function init() {
    initTabs();

    $('openAdminBtn').addEventListener('click', openModal);
    $('closeAdminBtn').addEventListener('click', closeModal);
    $('adminModal').addEventListener('click', (e) => {
      if (e.target === $('adminModal')) closeModal();
    });

    // Firebase Email/Password Login & Sign Out
    $('adminLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('adminEmailInput').value.trim();
      const password = $('adminPassInput').value;
      const apiKey = $('adminApiKeyInput').value.trim();
      const remember = $('adminRememberCheck').checked;
      const errEl = $('adminLoginError');
      const btn = $('adminUnlockBtn');

      errEl.classList.add('hidden');
      btn.disabled = true;
      const orig = btn.innerHTML;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Signing in…';

      try {
        const session = await API.signInAdmin(email, password, apiKey, remember);
        $('adminPassInput').value = '';
        $('openAdminBtn').classList.remove('hidden');
        openModal();
        APP.renderReviews();
        APP.toast(`Signed in as ${session.email} — Verified Admin replies unlocked!`, 'success');
      } catch (err) {
        errEl.textContent = err.message || 'Sign-in failed.';
        errEl.classList.remove('hidden');
      } finally {
        btn.disabled = false;
        btn.innerHTML = orig;
      }
    });

    $('adminSignOutBtn').addEventListener('click', () => {
      API.signOutAdmin();
      openModal();
      APP.renderReviews();
      APP.toast('Signed out of Admin Studio.', 'info');
    });

    // Live previews
    ['admAndVersion', 'admAndArm64', 'admAndArmv7', 'admAndX86_64', 'admAndUniversal', 'admAndManual', 'admAndNotes', 'admAndForce']
      .forEach((id) => $(id).addEventListener('input', updateAndroidPreview));
    ['admWinVersion', 'admWinInstaller', 'admWinPortable', 'admWinSha256', 'admWinManual', 'admWinNotes', 'admWinForce']
      .forEach((id) => $(id).addEventListener('input', updateWindowsPreview));

    // Auto-fill / Load live buttons
    $('admDetectAndroidBtn').addEventListener('click', autoFillAndroidFromGitHub);
    $('admLoadCurrentAndroidBtn').addEventListener('click', async () => {
      const fresh = await API.fetchAndroidUpdate();
      APP.state.androidMeta = fresh;
      loadAndroidFormFromState();
      APP.toast('Loaded live updates/app_update from Firestore.', 'success');
    });

    $('admDetectWinBtn').addEventListener('click', autoFillWindowsFromGitHub);
    $('admLoadCurrentWinBtn').addEventListener('click', async () => {
      const fresh = await API.fetchWindowsUpdate();
      APP.state.windowsMeta = fresh;
      loadWindowsFormFromState();
      APP.toast('Loaded live updates/windows_app_update from Firestore.', 'success');
    });

    // Copy JSON
    $('admCopyAndroidJsonBtn').addEventListener('click', () =>
      APP.copyText(JSON.stringify(buildAndroidPayload(), null, 2), 'Android JSON'));
    $('admCopyWinJsonBtn').addEventListener('click', () =>
      APP.copyText(JSON.stringify(buildWindowsPayload(), null, 2), 'Windows JSON'));

    // Publish to Firestore
    $('admPublishAndroidBtn').addEventListener('click', async () => {
      const payload = buildAndroidPayload();
      if (!payload.latest_version) {
        APP.toast('Please enter an Android latest_version.', 'warning');
        return;
      }
      const btn = $('admPublishAndroidBtn');
      btn.disabled = true;
      try {
        const saved = await API.publishAndroidUpdate(payload);
        APP.state.androidMeta = Object.assign({}, saved, { source: 'firestore' });
        APP.renderDownloads();
        APP.toast(`Published Android v${saved.latest_version} to Firestore updates/app_update!`, 'success');
      } catch (err) {
        APP.toast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    $('admPublishWinBtn').addEventListener('click', async () => {
      const payload = buildWindowsPayload();
      if (!payload.latest_version) {
        APP.toast('Please enter a Windows latest_version.', 'warning');
        return;
      }
      const btn = $('admPublishWinBtn');
      btn.disabled = true;
      try {
        const saved = await API.publishWindowsUpdate(payload);
        APP.state.windowsMeta = Object.assign({}, saved, { source: 'firestore' });
        APP.renderDownloads();
        APP.toast(`Published Windows v${saved.latest_version} to Firestore updates/windows_app_update!`, 'success');
      } catch (err) {
        APP.toast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // Dropzones
    bindDropzone('admAndroidDropzone', 'admAndroidFileInput', handleAndroidFiles);
    bindDropzone('admWinShaDropzone', 'admWinFileInput', (files) => handleWindowsFile(files[0]));
    $('admUploadWinAssetBtn').addEventListener('click', uploadPendingWindowsFile);

    // Config Gen Watcher
    $('admRefreshGenBtn').addEventListener('click', async () => {
      APP.state.configGen = await API.fetchConfigGenStatus();
      renderConfigGenWatcher();
      APP.toast('Config Gen sources refreshed.', 'success');
    });
    $('admAutoWatchSelect').addEventListener('change', () => {
      C.saveSettings({ autoWatchMinutes: Number($('admAutoWatchSelect').value) });
      applyAutoWatcher();
    });

    // Settings
    $('setSaveBtn').addEventListener('click', async () => {
      const updates = {
        firebaseProjectId: $('setFsProject').value.trim() || C.DEFAULT_SETTINGS.firebaseProjectId,
        githubOwner: $('setGhOwner').value.trim() || C.DEFAULT_SETTINGS.githubOwner,
        githubReleasesRepo: $('setGhRepo').value.trim() || C.DEFAULT_SETTINGS.githubReleasesRepo,
        configGenRepo: $('setGenRepo').value.trim() || C.DEFAULT_SETTINGS.configGenRepo,
        configGenPath: $('setGenPath').value.trim() || C.DEFAULT_SETTINGS.configGenPath,
        downloadProxyUrl: $('setProxyUrl') ? $('setProxyUrl').value.trim() : '',
        firebaseWebApiKey: $('setWebApiKey') ? $('setWebApiKey').value.trim() : ''
      };
      C.saveSettings(updates);
      saveToken($('setGhToken').value);
      APP.toast('Settings saved! Re-syncing live sources…', 'success');
      await APP.syncAll(true);
    });

    $('setResetBtn').addEventListener('click', () => {
      C.resetSettings();
      saveToken('');
      loadSettingsForm();
      applyAutoWatcher();
      APP.toast('Restored default repository & Firebase settings.', 'info');
    });

    // Keyboard escape + Secret Owner Shortcut (Ctrl+Shift+A)
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && $('adminModal').classList.contains('open')) closeModal();
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        $('openAdminBtn').classList.remove('hidden');
        openModal();
      }
    });

    // Secret 5-tap gesture on the brand logo (works on mobile & PC!)
    const brandLogo = document.querySelector('.brand');
    if (brandLogo) {
      let taps = 0;
      let tapTimer = null;
      brandLogo.addEventListener('click', (e) => {
        taps++;
        clearTimeout(tapTimer);
        if (taps >= 5) {
          e.preventDefault();
          taps = 0;
          $('openAdminBtn').classList.remove('hidden');
          openModal();
        } else {
          tapTimer = setTimeout(() => { taps = 0; }, 1600);
        }
      });
    }

    applyAutoWatcher();
    // Open automatically only via #admin hash or ?admin=1
    const params = new URLSearchParams(location.search);
    if (location.hash === '#admin' || params.get('admin') === '1') {
      $('openAdminBtn').classList.remove('hidden');
      openModal();
    }
  }

  function onPortalSynced() {
    populateReleasePicker();
    renderConfigGenWatcher();
    refreshAnalytics();
    refreshModeration();
    const latest = (APP.state.releases || [])[0];
    if (latest && latest.tag && !lastSeenGhTag) lastSeenGhTag = latest.tag;
    if (APP.state.configGen && APP.state.configGen.github.ok && !lastSeenGenVer) {
      lastSeenGenVer = Number(APP.state.configGen.github.version || 0);
    }
  }

  window.IWACU_ADMIN = {
    openModal,
    closeModal,
    onPortalSynced,
    refreshAnalytics,
    refreshModeration
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);

/**
 * Live Backend & Repository Sync API
 *  - Firestore REST API (iwacu-vpnapp):
 *      updates/app_update          (Android update metadata — exact IwacuConfigGen schema)
 *      updates/windows_app_update  (Windows update metadata — exact IwacuConfigGen schema)
 *      configs/configv1            (Live network config version from IwacuConfigGen)
 *      updates/portal_stats        (Atomic download counters)
 *      updates/portal_feedback     (User ratings & comments)
 *  - GitHub Releases API (MullaDev/iwacu_vpn)
 *  - IwacuConfigGen Raw GitHub Config (MullaDev/ivUpdat/configv1.json)
 *
 * Includes graceful localStorage fallback when offline so the UI always stays responsive.
 */
(function (window) {
  'use strict';

  const C = window.IWACU_CONFIG;
  const CACHE_KEYS = {
    stats: 'iwacu_portal_stats_cache_v1',
    reviews: 'iwacu_portal_reviews_cache_v1',
    liked: 'iwacu_portal_liked_ids_v1',
    android: 'iwacu_portal_android_cache_v1',
    windows: 'iwacu_portal_windows_cache_v1',
    auth: 'iwacu_admin_auth_session_v1'
  };

  // ---------- Firebase Auth (Email/Password REST API — no hardcoded keys!) ----------
  function getAuthSession() {
    try {
      const raw = JSON.parse(sessionStorage.getItem(CACHE_KEYS.auth) || localStorage.getItem(CACHE_KEYS.auth) || 'null');
      return raw && raw.idToken ? raw : null;
    } catch (_) {
      return null;
    }
  }

  function saveAuthSession(session, remember) {
    sessionStorage.removeItem(CACHE_KEYS.auth);
    localStorage.removeItem(CACHE_KEYS.auth);
    if (!session) return;
    const str = JSON.stringify(session);
    if (remember) localStorage.setItem(CACHE_KEYS.auth, str);
    else sessionStorage.setItem(CACHE_KEYS.auth, str);
  }

  function isAdminSignedIn() {
    return Boolean(getAuthSession());
  }

  async function signInAdmin(email, password, apiKey, remember) {
    const key = String(apiKey || C.loadSettings().firebaseWebApiKey || '').trim();
    if (!key) {
      throw new Error('Enter your Firebase Web API Key (Project Settings -> General -> Web API Key).');
    }
    const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(key)}`;
    const res = await fetchJsonWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: String(email || '').trim(),
        password: String(password || ''),
        returnSecureToken: true
      })
    }, 12000);

    if (!res.ok) {
      const code = (res.data && res.data.error && res.data.error.message) || `HTTP ${res.status}`;
      const friendly = {
        EMAIL_NOT_FOUND: 'No admin account found for that email.',
        INVALID_PASSWORD: 'Incorrect password.',
        INVALID_LOGIN_CREDENTIALS: 'Invalid email or password.',
        USER_DISABLED: 'This account has been disabled.',
        TOO_MANY_ATTEMPTS_TRY_LATER: 'Too many failed attempts. Please wait and try again.',
        API_KEY_INVALID: 'Invalid Firebase Web API Key.'
      };
      throw new Error(friendly[code] || `Sign-in failed: ${code}`);
    }

    // Remember API key in local settings on this browser only
    C.saveSettings({ firebaseWebApiKey: key });

    const expiresInSec = Number(res.data.expiresIn || 3600);
    const session = {
      email: res.data.email || String(email).trim(),
      uid: res.data.localId || '',
      idToken: res.data.idToken,
      refreshToken: res.data.refreshToken,
      expiresAt: Date.now() + (expiresInSec - 60) * 1000
    };
    saveAuthSession(session, Boolean(remember));
    return session;
  }

  function signOutAdmin() {
    saveAuthSession(null, false);
  }

  async function getValidIdToken() {
    const s = getAuthSession();
    if (!s) return null;
    if (Date.now() < Number(s.expiresAt || 0)) return s.idToken;

    const apiKey = String(C.loadSettings().firebaseWebApiKey || '').trim();
    if (!apiKey || !s.refreshToken) return s.idToken;

    try {
      const url = `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`;
      const res = await fetchJsonWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(s.refreshToken)}`
      }, 10000);
      if (res.ok && res.data && res.data.id_token) {
        const refreshed = Object.assign({}, s, {
          idToken: res.data.id_token,
          refreshToken: res.data.refresh_token || s.refreshToken,
          expiresAt: Date.now() + (Number(res.data.expires_in || 3600) - 60) * 1000
        });
        const remembered = Boolean(localStorage.getItem(CACHE_KEYS.auth));
        saveAuthSession(refreshed, remembered);
        return refreshed.idToken;
      }
    } catch (_) {}
    signOutAdmin();
    return null;
  }

  function firestoreBase() {
    const s = C.loadSettings();
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(s.firebaseProjectId)}/databases/(default)/documents`;
  }

  function firestoreCommitUrl() {
    const s = C.loadSettings();
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(s.firebaseProjectId)}/databases/(default)/documents:commit`;
  }

  // ---------- Firestore REST value codec ----------
  function fromFsValue(v) {
    if (!v || typeof v !== 'object') return null;
    if ('stringValue' in v) return v.stringValue;
    if ('booleanValue' in v) return Boolean(v.booleanValue);
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('timestampValue' in v) return v.timestampValue;
    if ('nullValue' in v) return null;
    if ('arrayValue' in v) return ((v.arrayValue && v.arrayValue.values) || []).map(fromFsValue);
    if ('mapValue' in v) {
      const out = {};
      const fields = (v.mapValue && v.mapValue.fields) || {};
      Object.keys(fields).forEach((k) => { out[k] = fromFsValue(fields[k]); });
      return out;
    }
    return null;
  }

  function fromFsDoc(doc) {
    if (!doc || !doc.fields) return null;
    const out = {};
    Object.keys(doc.fields).forEach((k) => { out[k] = fromFsValue(doc.fields[k]); });
    return out;
  }

  function toFsValue(val) {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') {
      return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
    }
    if (typeof val === 'string') return { stringValue: val };
    if (Array.isArray(val)) {
      return { arrayValue: { values: val.map(toFsValue) } };
    }
    if (val && val.__serverTimestamp) {
      return { timestampValue: new Date().toISOString() };
    }
    if (typeof val === 'object') {
      const fields = {};
      Object.keys(val).forEach((k) => {
        if (val[k] !== undefined) fields[k] = toFsValue(val[k]);
      });
      return { mapValue: { fields } };
    }
    return { stringValue: String(val) };
  }

  function toFsFields(obj) {
    const fields = {};
    Object.keys(obj).forEach((k) => {
      if (obj[k] !== undefined) fields[k] = toFsValue(obj[k]);
    });
    return { fields };
  }

  async function fetchJsonWithTimeout(url, options, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 12000);
    try {
      const res = await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
      return { ok: res.ok, status: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  async function fsGetDoc(path) {
    const res = await fetchJsonWithTimeout(`${firestoreBase()}/${path}`, { cache: 'no-store' }, 10000);
    if (!res.ok) {
      if (res.status === 404) return null;
      throw new Error(`Firestore GET ${path} failed (HTTP ${res.status})`);
    }
    return fromFsDoc(res.data);
  }

  async function fsSetDoc(path, obj, useAuth) {
    const body = JSON.stringify(toFsFields(obj));
    const headers = { 'Content-Type': 'application/json' };
    if (useAuth) {
      const token = await getValidIdToken();
      if (!token) throw new Error('Admin session expired. Please sign in again.');
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetchJsonWithTimeout(`${firestoreBase()}/${path}`, {
      method: 'PATCH',
      headers,
      body
    }, 12000);
    if (!res.ok) {
      const msg = (res.data && res.data.error && res.data.error.message) || `HTTP ${res.status}`;
      throw new Error(`Firestore write failed: ${msg}`);
    }
    return fromFsDoc(res.data);
  }

  // ---------- Android & Windows Update Metadata ----------
  async function fetchAndroidUpdate() {
    try {
      const doc = await fsGetDoc('updates/app_update');
      if (doc && doc.latest_version) {
        const merged = Object.assign({}, C.FALLBACK_ANDROID, doc, { source: 'firestore' });
        localStorage.setItem(CACHE_KEYS.android, JSON.stringify(merged));
        return merged;
      }
    } catch (err) {
      console.warn('Android Firestore fetch failed:', err.message);
    }
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEYS.android) || 'null');
      if (cached) return Object.assign({}, cached, { source: 'cache' });
    } catch (_) {}
    return Object.assign({}, C.FALLBACK_ANDROID);
  }

  async function fetchWindowsUpdate() {
    try {
      const doc = await fsGetDoc('updates/windows_app_update');
      if (doc && doc.latest_version) {
        const merged = Object.assign({}, C.FALLBACK_WINDOWS, doc, { source: 'firestore' });
        localStorage.setItem(CACHE_KEYS.windows, JSON.stringify(merged));
        return merged;
      }
    } catch (err) {
      console.warn('Windows Firestore fetch failed:', err.message);
    }
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEYS.windows) || 'null');
      if (cached) return Object.assign({}, cached, { source: 'cache' });
    } catch (_) {}
    return Object.assign({}, C.FALLBACK_WINDOWS);
  }

  async function publishAndroidUpdate(payload) {
    const clean = {
      latest_version: String(payload.latest_version || '').trim(),
      inbuilt_url: String(payload.inbuilt_url || '').trim(),
      inbuilt_url_arm64_v8a: String(payload.inbuilt_url_arm64_v8a || '').trim(),
      inbuilt_url_armeabi_v7a: String(payload.inbuilt_url_armeabi_v7a || '').trim(),
      inbuilt_url_x86_64: String(payload.inbuilt_url_x86_64 || '').trim(),
      inbuilt_url_x86: String(payload.inbuilt_url_x86 || '').trim(),
      inbuilt_urls: {
        'arm64-v8a': String(payload.inbuilt_url_arm64_v8a || '').trim(),
        'armeabi-v7a': String(payload.inbuilt_url_armeabi_v7a || '').trim(),
        'x86_64': String(payload.inbuilt_url_x86_64 || '').trim(),
        'x86': String(payload.inbuilt_url_x86 || '').trim()
      },
      manual_url: String(payload.manual_url || '').trim(),
      force_update: Boolean(payload.force_update),
      release_notes: Array.isArray(payload.release_notes) ? payload.release_notes : []
    };
    await fsSetDoc('updates/app_update', clean, true);
    localStorage.setItem(CACHE_KEYS.android, JSON.stringify(Object.assign({}, clean, { source: 'firestore' })));
    return clean;
  }

  async function publishWindowsUpdate(payload) {
    const installer = String(payload.inbuilt_url_windows_x64 || payload.inbuilt_url || '').trim();
    const clean = {
      platform: 'windows',
      latest_version: String(payload.latest_version || '').trim(),
      inbuilt_url: installer,
      inbuilt_url_windows_x64: installer,
      inbuilt_urls: {
        'windows-x64': installer
      },
      portable_url: String(payload.portable_url || '').trim(),
      sha256: String(payload.sha256 || '').trim().toLowerCase(),
      manual_url: String(payload.manual_url || '').trim(),
      force_update: Boolean(payload.force_update),
      release_notes: Array.isArray(payload.release_notes) ? payload.release_notes : [],
      updated_at: { __serverTimestamp: true }
    };
    await fsSetDoc('updates/windows_app_update', clean, true);
    localStorage.setItem(CACHE_KEYS.windows, JSON.stringify(Object.assign({}, clean, { source: 'firestore' })));
    return clean;
  }

  // ---------- GitHub Releases Auto-Detector & Asset Parser ----------
  function parseReleaseAssets(release) {
    const out = {
      tag: release ? (release.tag_name || '') : '',
      version: release ? String(release.tag_name || '').replace(/^v/i, '').trim() : '',
      name: release ? (release.name || release.tag_name || '') : '',
      published_at: release ? (release.published_at || '') : '',
      html_url: release ? (release.html_url || '') : '',
      notes: [],
      android: {
        arm64: '',
        armv7: '',
        x86_64: '',
        x86: '',
        universal: '',
        sizes: {}
      },
      windows: {
        installer: '',
        portable: '',
        sha256Url: '',
        sizes: {}
      },
      rawAssets: (release && Array.isArray(release.assets)) ? release.assets : []
    };

    if (release && release.body) {
      out.notes = release.body
        .split(/\r?\n/)
        .map((l) => l.replace(/^[-*•#>\s]+/, '').trim())
        .filter((l) => l.length > 2)
        .slice(0, 12);
    }

    for (const asset of out.rawAssets) {
      const n = String(asset.name || '').toLowerCase();
      const url = asset.browser_download_url || '';
      const size = asset.size || 0;
      if (n.endsWith('.apk')) {
        if (/arm64|aarch64|v8a/.test(n)) { out.android.arm64 = url; out.android.sizes['arm64-v8a'] = size; }
        else if (/armeabi|armv7|v7a/.test(n)) { out.android.armv7 = url; out.android.sizes['armeabi-v7a'] = size; }
        else if (/x86_64|amd64/.test(n)) { out.android.x86_64 = url; out.android.sizes['x86_64'] = size; }
        else if (/x86/.test(n)) { out.android.x86 = url; out.android.sizes['x86'] = size; }
        else { out.android.universal = url; out.android.sizes['universal'] = size; }
      } else if (n.endsWith('.exe') || n.endsWith('.msi')) {
        out.windows.installer = url;
        out.windows.sizes['windows-x64'] = size;
      } else if (n.endsWith('.zip') && /win|windows|x64|portable|iwacu|ishema/.test(n)) {
        out.windows.portable = url;
        out.windows.sizes['windows-portable'] = size;
      } else if (/sha256|\.sha256/.test(n)) {
        out.windows.sha256Url = url;
      }
    }
    return out;
  }

  async function fetchGitHubReleases() {
    const s = C.loadSettings();
    const url = `https://api.github.com/repos/${encodeURIComponent(s.githubOwner)}/${encodeURIComponent(s.githubReleasesRepo)}/releases?per_page=10`;
    const res = await fetchJsonWithTimeout(url, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store'
    }, 10000);
    if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
    if (!Array.isArray(res.data)) return [];
    return res.data.map(parseReleaseAssets);
  }

  async function fetchOrCreateGitHubRelease(token, tagName, title, notes) {
    const s = C.loadSettings();
    const base = `https://api.github.com/repos/${encodeURIComponent(s.githubOwner)}/${encodeURIComponent(s.githubReleasesRepo)}`;
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    };
    const existing = await fetchJsonWithTimeout(`${base}/releases/tags/${encodeURIComponent(tagName)}`, { headers }, 12000);
    if (existing.ok && existing.data && existing.data.id) return existing.data;

    const created = await fetchJsonWithTimeout(`${base}/releases`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        tag_name: tagName,
        name: title || tagName,
        body: notes || '',
        draft: false,
        prerelease: false
      })
    }, 15000);
    if (!created.ok) {
      const msg = (created.data && created.data.message) || `HTTP ${created.status}`;
      throw new Error(`Could not create GitHub release: ${msg}`);
    }
    return created.data;
  }

  async function uploadAssetToGitHubRelease(token, release, file) {
    const uploadBase = String(release.upload_url || '').replace(/\{\?.*\}$/, '');
    if (!uploadBase) throw new Error('Release missing upload_url.');
    const targetUrl = `${uploadBase}?name=${encodeURIComponent(file.name)}`;
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': file.type || 'application/octet-stream'
      },
      body: file
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`Upload failed (${file.name}): ${json.message || 'HTTP ' + res.status}`);
    }
    return json;
  }

  // ---------- IwacuConfigGen Repo & Firestore Config Comparison ----------
  async function fetchConfigGenStatus() {
    const s = C.loadSettings();
    const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(s.configGenOwner)}/${encodeURIComponent(s.configGenRepo)}/refs/heads/${encodeURIComponent(s.configGenBranch)}/${s.configGenPath}?t=${Date.now()}`;

    const result = {
      github: { ok: false, version: null, servers: 0, payloads: 0, networks: 0, showNetworkList: null, showWorldMap: null, releaseNotes: '', rawUrl },
      firestore: { ok: false, version: null, servers: 0, payloads: 0, networks: 0, showNetworkList: null, showWorldMap: null, releaseNotes: '', updatedAt: null },
      winner: 'none'
    };

    const parseConfigSummary = (obj) => {
      if (!obj) return null;
      if (typeof obj === 'string') {
        try { obj = JSON.parse(obj); } catch (_) { return null; }
      }
      if (obj.config_data && typeof obj.config_data === 'string') {
        try {
          const inner = JSON.parse(obj.config_data);
          return {
            version: Number(obj.version || inner.Version || inner.version || 0) || null,
            servers: Array.isArray(inner.Servers || inner.servers) ? (inner.Servers || inner.servers).length : 0,
            payloads: Array.isArray(inner.Payloads || inner.payloads) ? (inner.Payloads || inner.payloads).length : 0,
            networks: Array.isArray(inner.Networks || inner.networks) ? (inner.Networks || inner.networks).length : 0,
            showNetworkList: obj.show_network_list ?? inner.show_network_list ?? inner.show_servers_and_tweaks ?? null,
            showWorldMap: obj.show_world_map ?? inner.show_world_map ?? null,
            releaseNotes: obj.release_notes || inner.ReleaseNotes || inner.release_notes || '',
            updatedAt: obj.updated_at || null
          };
        } catch (_) {}
      }
      return {
        version: Number(obj.Version || obj.version || 0) || null,
        servers: Array.isArray(obj.Servers || obj.servers) ? (obj.Servers || obj.servers).length : 0,
        payloads: Array.isArray(obj.Payloads || obj.payloads) ? (obj.Payloads || obj.payloads).length : 0,
        networks: Array.isArray(obj.Networks || obj.networks) ? (obj.Networks || obj.networks).length : 0,
        showNetworkList: obj.show_network_list ?? obj.show_servers_and_tweaks ?? null,
        showWorldMap: obj.show_world_map ?? null,
        releaseNotes: obj.ReleaseNotes || obj.release_notes || '',
        updatedAt: obj.updated_at || null
      };
    };

    const [ghRes, fsRes] = await Promise.allSettled([
      fetchJsonWithTimeout(rawUrl, { cache: 'no-store' }, 9000),
      fsGetDoc('configs/configv1')
    ]);

    if (ghRes.status === 'fulfilled' && ghRes.value.ok) {
      const parsed = parseConfigSummary(ghRes.value.data);
      if (parsed) Object.assign(result.github, parsed, { ok: true });
    }
    if (fsRes.status === 'fulfilled' && fsRes.value) {
      const parsed = parseConfigSummary(fsRes.value);
      if (parsed) Object.assign(result.firestore, parsed, { ok: true });
    }

    if (result.github.ok && result.firestore.ok) {
      // Mirrors NetworkConfigManager.java: higher version wins; Firestore wins ties!
      result.winner = (result.github.version || 0) > (result.firestore.version || 0) ? 'github' : 'firestore';
    } else if (result.firestore.ok) {
      result.winner = 'firestore';
    } else if (result.github.ok) {
      result.winner = 'github';
    }

    return result;
  }

  // ---------- Download Counter (Atomic Firestore :commit increment) ----------
  const DEFAULT_STATS = {
    total_downloads: 0,
    android_arm64: 0,
    android_armv7: 0,
    android_x86_64: 0,
    android_universal: 0,
    windows_installer: 0,
    windows_portable: 0
  };

  async function fetchStats() {
    try {
      const doc = await fsGetDoc('updates/portal_stats');
      if (doc) {
        const clean = Object.assign({}, DEFAULT_STATS);
        Object.keys(DEFAULT_STATS).forEach((k) => { clean[k] = Number(doc[k] || 0); });
        localStorage.setItem(CACHE_KEYS.stats, JSON.stringify(clean));
        return { stats: clean, live: true };
      }
      return { stats: Object.assign({}, DEFAULT_STATS), live: true };
    } catch (_) {
      try {
        const cached = JSON.parse(localStorage.getItem(CACHE_KEYS.stats) || 'null');
        if (cached) return { stats: Object.assign({}, DEFAULT_STATS, cached), live: false };
      } catch (__) {}
      return { stats: Object.assign({}, DEFAULT_STATS), live: false };
    }
  }

  async function incrementDownload(statKey) {
    const s = C.loadSettings();
    const safeKey = Object.prototype.hasOwnProperty.call(DEFAULT_STATS, statKey) ? statKey : 'android_universal';

    // Update local cache optimistically first
    let local = Object.assign({}, DEFAULT_STATS);
    try {
      local = Object.assign(local, JSON.parse(localStorage.getItem(CACHE_KEYS.stats) || '{}'));
    } catch (_) {}
    local.total_downloads = Number(local.total_downloads || 0) + 1;
    local[safeKey] = Number(local[safeKey] || 0) + 1;
    localStorage.setItem(CACHE_KEYS.stats, JSON.stringify(local));

    // Attempt atomic Firestore fieldTransform increment
    try {
      const docName = `projects/${s.firebaseProjectId}/databases/(default)/documents/updates/portal_stats`;
      const body = {
        writes: [{
          transform: {
            document: docName,
            fieldTransforms: [
              { fieldPath: 'total_downloads', increment: { integerValue: '1' } },
              { fieldPath: safeKey, increment: { integerValue: '1' } },
              { fieldPath: 'updated_at', setToServerValue: 'REQUEST_TIME' }
            ]
          }
        }]
      };
      const res = await fetchJsonWithTimeout(firestoreCommitUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }, 8000);
      if (!res.ok) throw new Error('commit failed');
      return { stats: local, live: true };
    } catch (_) {
      return { stats: local, live: false };
    }
  }

  // ---------- Reviews, Ratings & Comments (Firestore updates/portal_feedback) ----------
  function getLikedIds() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEYS.liked) || '[]'); } catch (_) { return []; }
  }
  function saveLikedIds(ids) {
    localStorage.setItem(CACHE_KEYS.liked, JSON.stringify(ids));
  }

  async function fetchReviews() {
    try {
      const doc = await fsGetDoc('updates/portal_feedback');
      const items = doc && Array.isArray(doc.items) ? doc.items : [];
      localStorage.setItem(CACHE_KEYS.reviews, JSON.stringify(items));
      return { items, live: true };
    } catch (_) {
      try {
        const cached = JSON.parse(localStorage.getItem(CACHE_KEYS.reviews) || '[]');
        return { items: Array.isArray(cached) ? cached : [], live: false };
      } catch (__) {
        return { items: [], live: false };
      }
    }
  }

  async function postReview(review) {
    const newItem = {
      id: 'rev_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      name: String(review.name || 'Anonymous').trim().slice(0, 48),
      platform: review.platform === 'Windows' ? 'Windows' : 'Android',
      version: String(review.version || '').trim().slice(0, 20),
      rating: Math.min(5, Math.max(1, Math.round(Number(review.rating || 5)))),
      comment: String(review.comment || '').trim().slice(0, 800),
      likes: 0,
      isAdmin: false, // Public comments can never claim admin status
      replies: [],
      createdAt: Date.now()
    };

    const current = await fetchReviews();
    const updated = [newItem].concat(current.items).slice(0, 150);
    localStorage.setItem(CACHE_KEYS.reviews, JSON.stringify(updated));

    try {
      await fsSetDoc('updates/portal_feedback', {
        items: updated,
        count: updated.length,
        updated_at: { __serverTimestamp: true }
      });
      return { items: updated, item: newItem, live: true };
    } catch (err) {
      return { items: updated, item: newItem, live: false, error: err.message };
    }
  }

  async function postAdminComment(review) {
    const session = getAuthSession();
    if (!session) throw new Error('Please sign in as Admin first.');
    const newItem = {
      id: 'adm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      name: String(review.name || 'ISHEMA GUARD Official').trim().slice(0, 48),
      platform: review.platform === 'Windows' ? 'Windows' : 'Android',
      version: String(review.version || '').trim().slice(0, 20),
      rating: Math.min(5, Math.max(1, Math.round(Number(review.rating || 5)))),
      comment: String(review.comment || '').trim().slice(0, 1000),
      likes: 0,
      isAdmin: true,
      adminEmail: session.email || '',
      replies: [],
      createdAt: Date.now()
    };

    const current = await fetchReviews();
    const updated = [newItem].concat(current.items).slice(0, 150);
    localStorage.setItem(CACHE_KEYS.reviews, JSON.stringify(updated));
    await fsSetDoc('updates/portal_feedback', {
      items: updated,
      count: updated.length,
      updated_at: { __serverTimestamp: true }
    }, true);
    return { items: updated, item: newItem, live: true };
  }

  async function replyToReview(reviewId, message, authorName) {
    const session = getAuthSession();
    if (!session) throw new Error('Please sign in as Admin first.');
    const cleanMsg = String(message || '').trim().slice(0, 800);
    if (!cleanMsg) throw new Error('Reply message cannot be empty.');

    const reply = {
      id: 'rep_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      name: String(authorName || 'ISHEMA GUARD Team').trim().slice(0, 48),
      comment: cleanMsg,
      isAdmin: true,
      adminEmail: session.email || '',
      createdAt: Date.now()
    };

    const current = await fetchReviews();
    const updated = current.items.map((it) => {
      if (it.id !== reviewId) return it;
      const existing = Array.isArray(it.replies) ? it.replies : [];
      return Object.assign({}, it, { replies: existing.concat([reply]) });
    });

    localStorage.setItem(CACHE_KEYS.reviews, JSON.stringify(updated));
    await fsSetDoc('updates/portal_feedback', {
      items: updated,
      count: updated.length,
      updated_at: { __serverTimestamp: true }
    }, true);
    return { items: updated, reply, live: true };
  }

  async function deleteReply(reviewId, replyId) {
    const current = await fetchReviews();
    const updated = current.items.map((it) => {
      if (it.id !== reviewId) return it;
      const existing = Array.isArray(it.replies) ? it.replies : [];
      return Object.assign({}, it, { replies: existing.filter((rp) => rp.id !== replyId) });
    });
    localStorage.setItem(CACHE_KEYS.reviews, JSON.stringify(updated));
    await fsSetDoc('updates/portal_feedback', {
      items: updated,
      count: updated.length,
      updated_at: { __serverTimestamp: true }
    }, true);
    return updated;
  }

  async function toggleLikeReview(reviewId) {
    const liked = new Set(getLikedIds());
    const isLiking = !liked.has(reviewId);
    if (isLiking) liked.add(reviewId); else liked.delete(reviewId);
    saveLikedIds(Array.from(liked));

    const current = await fetchReviews();
    const updated = current.items.map((it) => {
      if (it.id !== reviewId) return it;
      return Object.assign({}, it, { likes: Math.max(0, Number(it.likes || 0) + (isLiking ? 1 : -1)) });
    });
    localStorage.setItem(CACHE_KEYS.reviews, JSON.stringify(updated));
    try {
      await fsSetDoc('updates/portal_feedback', {
        items: updated,
        count: updated.length,
        updated_at: { __serverTimestamp: true }
      });
      return { items: updated, liked: isLiking, live: true };
    } catch (_) {
      return { items: updated, liked: isLiking, live: false };
    }
  }

  async function deleteReview(reviewId) {
    const current = await fetchReviews();
    const updated = current.items.filter((it) => it.id !== reviewId);
    localStorage.setItem(CACHE_KEYS.reviews, JSON.stringify(updated));
    await fsSetDoc('updates/portal_feedback', {
      items: updated,
      count: updated.length,
      updated_at: { __serverTimestamp: true }
    }, true);
    return updated;
  }

  window.IWACU_API = {
    getAuthSession,
    isAdminSignedIn,
    signInAdmin,
    signOutAdmin,
    fetchAndroidUpdate,
    fetchWindowsUpdate,
    publishAndroidUpdate,
    publishWindowsUpdate,
    fetchGitHubReleases,
    fetchOrCreateGitHubRelease,
    uploadAssetToGitHubRelease,
    fetchConfigGenStatus,
    fetchStats,
    incrementDownload,
    fetchReviews,
    postReview,
    postAdminComment,
    replyToReview,
    deleteReply,
    toggleLikeReview,
    deleteReview,
    getLikedIds,
    DEFAULT_STATS
  };
})(window);

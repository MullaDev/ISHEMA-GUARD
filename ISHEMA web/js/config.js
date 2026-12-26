/**
 * ISHEMA GUARD — Portal Configuration
 * Internal backend endpoints & repository identifiers are only surfaced inside Admin Studio.
 */
(function (window) {
  'use strict';

  const STORAGE_KEY_SETTINGS = 'iwacu_portal_settings_v1';

  const DEFAULT_SETTINGS = {
    firebaseProjectId: 'iwacu-vpnapp',
    firebaseWebApiKey: '', // Entered once on Admin Login screen (stored only in your browser)
    appPackage: 'com.iwacu.app',
    githubOwner: 'MullaDev',
    githubReleasesRepo: 'iwacu_vpn',
    configGenOwner: 'MullaDev',
    configGenRepo: 'ivUpdat',
    configGenBranch: 'main',
    configGenPath: 'configv1.json',
    downloadProxyUrl: '', // Optional Cloudflare Worker URL that forces Content-Disposition filename: "ISHEMA GUARD [version].[ext]"
    autoWatchMinutes: 0
  };

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_SETTINGS) || '{}');
      return Object.assign({}, DEFAULT_SETTINGS, saved);
    } catch (_) {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  function saveSettings(partial) {
    const merged = Object.assign(loadSettings(), partial || {});
    localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(merged));
    return merged;
  }

  function resetSettings() {
    localStorage.removeItem(STORAGE_KEY_SETTINGS);
    return Object.assign({}, DEFAULT_SETTINGS);
  }

  const FALLBACK_ANDROID = {
    latest_version: '2.4',
    version_code: 30,
    inbuilt_url: '',
    inbuilt_url_arm64_v8a: '',
    inbuilt_url_armeabi_v7a: '',
    inbuilt_url_x86_64: '',
    inbuilt_url_x86: '',
    inbuilt_urls: {},
    manual_url: '',
    force_update: false,
    release_notes: [
      'Optimized architecture-specific APK matching for faster, lighter installs.',
      'Automatic cloud config synchronization that preserves your selected profile when unchanged.',
      'Full multi-protocol tunneling: SSH Direct, HTTP Inject, SSL/SNI, WebSocket, SlowDNS, UDP/Hysteria, and V2Ray.',
      'Multi-layer tamper protection and verified digital signing for safe upgrades.'
    ],
    source: 'baseline'
  };

  const FALLBACK_WINDOWS = {
    platform: 'windows',
    latest_version: '1.0.0',
    inbuilt_url: '',
    inbuilt_url_windows_x64: '',
    inbuilt_urls: {},
    portable_url: '',
    sha256: '',
    manual_url: '',
    force_update: false,
    release_notes: [
      'Whole-device Windows TUN routing for seamless encrypted browsing.',
      'Built-in SlowDNS (DNSTT) tunneling client for restricted networks.',
      'Supports SSH Direct, SSH over HTTP CONNECT, SlowDNS, Hysteria v1/UDP, and VMess/VLESS/Trojan.',
      'Credentials are kept in Windows Secure Storage and temporary session files are wiped on disconnect.'
    ],
    source: 'baseline'
  };

  // Public-safe protocol catalog (no internal Java constants or source paths exposed)
  const PROTOCOLS = [
    {
      id: 'ssh-direct',
      name: 'SSH Direct',
      icon: 'fa-terminal',
      badge: 'SSH-2',
      android: true,
      windows: 'supported',
      defaultPort: '22',
      layer: 'TCP / SSH-2',
      summary: 'Establishes a direct encrypted SSH-2 tunnel to the remote server and routes device traffic securely.',
      flow: 'Device TUN -> Local Encrypted Relay -> SSH-2 Server (:22) -> Internet',
      tip: 'Best for fast, low-overhead networks without strict HTTP or SNI filtering.'
    },
    {
      id: 'http-inject',
      name: 'HTTP Inject / Proxy',
      icon: 'fa-syringe',
      badge: 'HTTP CONNECT',
      android: true,
      windows: 'supported',
      defaultPort: '80 / 8080',
      layer: 'HTTP Proxy + SSH',
      summary: 'Sends a custom HTTP payload or CONNECT handshake through a proxy before wrapping the session inside SSH-2.',
      flow: 'Device TUN -> Remote Proxy (HTTP Handshake) -> SSH-2 Server -> Internet',
      tip: 'On Windows, SSH through HTTP CONNECT uses a clean empty payload.'
    },
    {
      id: 'ssl-sni',
      name: 'CloudFront / SSL (SNI)',
      icon: 'fa-lock',
      badge: 'TLS + SNI',
      android: true,
      windows: 'planned',
      defaultPort: '443',
      layer: 'TLS + SNI / SSH',
      summary: 'Wraps your encrypted tunnel inside a TLS handshake using a custom Server Name Indication (SNI) host for CDN routing.',
      flow: 'Device TUN -> TLS Handshake (Custom SNI :443) -> CDN Edge -> SSH-2 -> Internet',
      tip: 'Ideal for networks that favor encrypted HTTPS traffic on port 443.'
    },
    {
      id: 'ssl-payload',
      name: 'SSL + Payload (WebSocket)',
      icon: 'fa-globe',
      badge: 'WebSocket + TLS',
      android: true,
      windows: 'planned',
      defaultPort: '443 / 80',
      layer: 'TLS + WS Upgrade',
      summary: 'Combines TLS encryption with a WebSocket Upgrade handshake for clean, resilient transport across restrictive firewalls.',
      flow: 'Device TUN -> TLS (:443) -> WebSocket Upgrade -> Tunnel Backend -> Internet',
      tip: 'Great balance of stability and compatibility behind modern proxy layers.'
    },
    {
      id: 'slowdns',
      name: 'SlowDNS (DNSTT)',
      icon: 'fa-satellite-dish',
      badge: 'DNSTT',
      android: true,
      windows: 'supported',
      defaultPort: '53 (UDP)',
      layer: 'DNS Encapsulation',
      summary: 'Encodes tunnel packets inside encrypted DNS queries to a resolver using a server DNS key and nameserver domain.',
      flow: 'Device TUN -> DNSTT Client -> DNS Resolver (:53) -> Auth NS -> Secure Relay',
      tip: 'Works even when standard TCP/UDP ports are heavily restricted.'
    },
    {
      id: 'udp-hysteria',
      name: 'UDP / Hysteria v1',
      icon: 'fa-bolt',
      badge: 'Hysteria UDP',
      android: true,
      windows: 'supported',
      defaultPort: 'Port Range / UDP',
      layer: 'UDP / QUIC-like',
      summary: 'High-throughput UDP tunneling with port hopping, authentication, obfuscation, and configurable speed limits.',
      flow: 'Device TUN -> Obfuscated UDP Tunnel -> Bandwidth Control -> Internet',
      tip: 'Great choice for unstable mobile connections and high-speed streaming.'
    },
    {
      id: 'v2ray',
      name: 'V2Ray / Xray',
      icon: 'fa-diagram-project',
      badge: 'VMess / VLESS',
      android: true,
      windows: 'supported',
      defaultPort: '443 / Custom',
      layer: 'VMess / VLESS / Trojan',
      summary: 'Modern multi-protocol core supporting direct, address, SNI, and host routing modes across Android and Windows.',
      flow: 'Device TUN -> Multi-Protocol Core (VMess/VLESS/Trojan) -> Outbound -> Internet',
      tip: 'Windows supports VMess, VLESS, and Trojan share links plus compatible JSON profiles.'
    }
  ];

  // Utility helpers
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function compareVersions(a, b) {
    const clean = (v) => String(v || '').replace(/[^0-9.]/g, '').split('.').filter(Boolean).map(Number);
    const pa = clean(a);
    const pb = clean(b);
    const max = Math.max(pa.length, pb.length);
    for (let i = 0; i < max; i++) {
      const av = pa[i] || 0;
      const bv = pb[i] || 0;
      if (av > bv) return 1;
      if (av < bv) return -1;
    }
    return 0;
  }

  function formatNumber(n) {
    const num = Number(n || 0);
    if (!Number.isFinite(num)) return '0';
    return num.toLocaleString();
  }

  function formatBytes(bytes) {
    const b = Number(bytes || 0);
    if (!b) return '—';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let val = b;
    while (val >= 1024 && i < units.length - 1) { val /= 1024; i++; }
    return val.toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
  }

  function formatDate(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function normalizeAbi(abi) {
    const n = String(abi || '').trim().toLowerCase();
    if (n === 'arm64_v8a' || n === 'arm64' || n === 'aarch64') return 'arm64-v8a';
    if (n === 'armeabi_v7a' || n === 'armv7' || n === 'armv7l' || n === 'arm') return 'armeabi-v7a';
    if (n === 'x86-64' || n === 'amd64' || n === 'x64') return 'x86_64';
    if (n === 'x86' || n === 'i386' || n === 'i686' || n === 'ia32') return 'x86';
    return n;
  }

  function getBuildDownloadUrl(meta, key) {
    if (!meta) return '';
    const map = meta.inbuilt_urls || {};
    if (key === 'arm64-v8a') return (meta.inbuilt_url_arm64_v8a || map['arm64-v8a'] || '').trim();
    if (key === 'armeabi-v7a') return (meta.inbuilt_url_armeabi_v7a || map['armeabi-v7a'] || '').trim();
    if (key === 'x86_64') return (meta.inbuilt_url_x86_64 || map['x86_64'] || map['x86-64'] || '').trim();
    if (key === 'x86') return (meta.inbuilt_url_x86 || map['x86'] || '').trim();
    if (key === 'universal') return (meta.inbuilt_url || map['universal'] || '').trim();
    if (key === 'windows-x64') return (meta.inbuilt_url_windows_x64 || map['windows-x64'] || meta.inbuilt_url || '').trim();
    if (key === 'windows-portable') return (meta.portable_url || '').trim();
    return '';
  }

  function formatDownloadFilename(version, ext) {
    const cleanVer = String(version || '').replace(/[^a-zA-Z0-9._-]/g, '').trim() || 'latest';
    const cleanExt = String(ext || 'apk').replace(/^\.+/, '').toLowerCase();
    return `ISHEMA GUARD ${cleanVer}.${cleanExt}`;
  }

  window.IWACU_CONFIG = {
    DEFAULT_SETTINGS,
    loadSettings,
    saveSettings,
    resetSettings,
    FALLBACK_ANDROID,
    FALLBACK_WINDOWS,
    PROTOCOLS,
    escapeHtml,
    compareVersions,
    formatNumber,
    formatBytes,
    formatDate,
    normalizeAbi,
    getBuildDownloadUrl,
    formatDownloadFilename,
    TELEGRAM_URL: 'https://t.me/DemonTunnel',
    DEV_URL: 'https://t.me/MullaRDevZ'
  };
})(window);

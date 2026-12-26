/**
 * Smart Mobile & Desktop Architecture Analyzer
 * Automatically selects the single best-suited build for the visitor's device.
 */
(function (window) {
  'use strict';

  const C = window.IWACU_CONFIG;

  const MANUAL_PRESETS = [
    { id: 'auto', label: 'Auto-Detect (This Device)' },
    { id: 'android-arm64', label: 'Modern Android Phone (64-bit • arm64-v8a)' },
    { id: 'android-armv7', label: 'Older / Budget Android (32-bit • armeabi-v7a)' },
    { id: 'android-x86_64', label: 'Android Emulator / Chromebook (x86_64)' },
    { id: 'android-universal', label: 'Not Sure / Any Android (Universal APK)' },
    { id: 'windows-x64', label: 'Windows 10 / 11 PC (64-bit Installer .exe)' },
    { id: 'windows-portable', label: 'Windows 10 / 11 PC (Portable .zip)' }
  ];

  async function detectDevice() {
    const ua = navigator.userAgent || '';
    const platform = navigator.platform || '';
    const cores = navigator.hardwareConcurrency || null;
    const memory = navigator.deviceMemory || null;

    let hints = null;
    if (navigator.userAgentData && typeof navigator.userAgentData.getHighEntropyValues === 'function') {
      try {
        hints = await navigator.userAgentData.getHighEntropyValues([
          'architecture', 'bitness', 'platform', 'platformVersion', 'model', 'mobile'
        ]);
      } catch (_) {
        hints = null;
      }
    }

    const hintPlatform = (hints && hints.platform) || (navigator.userAgentData && navigator.userAgentData.platform) || '';
    const hintArch = ((hints && hints.architecture) || '').toLowerCase();
    const hintBitness = ((hints && hints.bitness) || '').toString();
    const model = (hints && hints.model) || extractAndroidModel(ua) || '';

    const isAndroid = /android/i.test(ua) || /android/i.test(hintPlatform);
    const isWindows = /windows|win32|win64/i.test(ua) || /windows/i.test(hintPlatform) || /win/i.test(platform);
    const isIOS = /iphone|ipad|ipod/i.test(ua) && !isWindows;
    const isMac = /macintosh|mac os x/i.test(ua) && !isIOS;
    const isLinux = /linux/i.test(ua) && !isAndroid;

    let osName = 'Unknown OS';
    let osKey = 'other';
    let archLabel = 'Unknown';
    let supportedAbis = ['arm64-v8a', 'armeabi-v7a', 'universal'];
    let confidence = 'Estimated';
    let reason = '';

    if (isAndroid) {
      osKey = 'android';
      const verMatch = ua.match(/Android\s+([\d.]+)/i);
      const androidVer = (hints && hints.platformVersion ? hints.platformVersion.split('.')[0] : null) || (verMatch ? verMatch[1] : '');
      osName = androidVer ? `Android ${androidVer}` : 'Android';

      // Determine CPU ABI priority using Client Hints first, then UA tokens, then hardware clues
      if (hintArch === 'x86' || /x86_64|amd64/i.test(ua)) {
        if (hintBitness === '64' || /x86_64|amd64/i.test(ua)) {
          supportedAbis = ['x86_64', 'x86', 'arm64-v8a', 'armeabi-v7a', 'universal'];
          archLabel = 'x86_64 (64-bit Intel/AMD)';
          confidence = hints && hints.architecture ? 'High (Client Hints)' : 'Medium (UA)';
          reason = 'Detected an x86_64 Android runtime (emulator, desktop container, or ChromeOS).';
        } else {
          supportedAbis = ['x86', 'armeabi-v7a', 'universal'];
          archLabel = 'x86 (32-bit Intel)';
          confidence = 'Medium';
          reason = 'Detected a 32-bit x86 Android runtime.';
        }
      } else if (hintArch === 'arm' || /arm64|aarch64/i.test(ua)) {
        if (hintBitness === '64' || /arm64|aarch64/i.test(ua) || (parseInt(androidVer, 10) >= 12) || (cores && cores >= 8) || (memory && memory >= 4)) {
          supportedAbis = ['arm64-v8a', 'armeabi-v7a', 'universal'];
          archLabel = 'arm64-v8a (64-bit ARM)';
          confidence = (hintArch === 'arm' && hintBitness === '64') ? 'High (Client Hints)' : 'High (Heuristic)';
          reason = 'Your Android device is 64-bit ARM — arm64-v8a is smaller, faster, and gives the best performance on your phone.';
        } else {
          supportedAbis = ['armeabi-v7a', 'universal'];
          archLabel = 'armeabi-v7a (32-bit ARM)';
          confidence = hintBitness === '32' ? 'High (Client Hints)' : 'Medium (Heuristic)';
          reason = 'Detected a 32-bit ARM environment — armeabi-v7a gives maximum compatibility on older or lower-RAM devices.';
        }
      } else if (/armv7|armeabi/i.test(ua) || (parseInt(androidVer, 10) > 0 && parseInt(androidVer, 10) <= 8 && (!memory || memory <= 2))) {
        supportedAbis = ['armeabi-v7a', 'universal'];
        archLabel = 'armeabi-v7a (32-bit ARM)';
        confidence = 'Medium';
        reason = 'Detected an older or 32-bit Android profile — armeabi-v7a is recommended (with Universal APK fallback).';
      } else {
        supportedAbis = ['arm64-v8a', 'armeabi-v7a', 'universal'];
        archLabel = 'arm64-v8a (Recommended Default)';
        confidence = 'Medium';
        reason = 'Modern Android phones overwhelmingly run arm64-v8a. If installation fails, pick armeabi-v7a or Universal APK.';
      }
    } else if (isWindows) {
      osKey = 'windows';
      osName = 'Windows Desktop';
      const is64 = /win64|wow64|x64|amd64/i.test(ua) || hintBitness === '64';
      archLabel = is64 ? 'windows-x64 (64-bit)' : 'windows-x86 (32-bit)';
      supportedAbis = ['windows-x64', 'windows-portable'];
      confidence = hints && hints.platform ? 'High (Client Hints)' : 'High';
      reason = 'Windows desktop detected — get the native ISHEMA GUARD Windows client with whole-device encrypted routing.';
    } else if (isIOS) {
      osKey = 'ios';
      osName = 'iOS / iPadOS';
      archLabel = 'ARM64 (Not supported yet)';
      supportedAbis = ['arm64-v8a', 'universal'];
      confidence = 'High';
      reason = 'Native iOS client is not published yet. Showing Android APK & Windows builds below if you are downloading for another device.';
    } else if (isMac) {
      osKey = 'mac';
      osName = 'macOS';
      archLabel = hintArch === 'arm' ? 'Apple Silicon' : 'Intel / Mac';
      supportedAbis = ['windows-x64', 'arm64-v8a', 'universal'];
      confidence = 'Medium';
      reason = 'ISHEMA GUARD currently ships for Android and Windows. Use the picker below to download the right build for your phone or PC.';
    } else if (isLinux) {
      osKey = 'linux';
      osName = 'Linux Desktop';
      archLabel = /x86_64|amd64/i.test(ua) ? 'x86_64' : 'Linux';
      supportedAbis = ['arm64-v8a', 'armeabi-v7a', 'universal'];
      confidence = 'Medium';
      reason = 'Linux desktop detected. Pick the matching Android APK or Windows client below.';
    }

    return {
      osKey,
      osName,
      archLabel,
      model,
      cores,
      memory,
      supportedAbis,
      confidence,
      reason,
      ua
    };
  }

  function extractAndroidModel(ua) {
    const m = ua.match(/Android\s+[\d.]+;\s*([^;)]+)/i);
    if (!m) return '';
    const raw = m[1].trim();
    if (!raw || /^k$/i.test(raw) || /build\//i.test(raw)) return '';
    return raw.replace(/\s+Build\/.*/i, '').trim();
  }

  /**
   * Resolves the single best downloadable build for the detected or selected device.
   */
  function resolveBestBuild(device, androidMeta, windowsMeta, presetId) {
    const effective = presetId && presetId !== 'auto' ? presetId : null;

    if (effective === 'windows-x64' || effective === 'windows-portable' || (!effective && device.osKey === 'windows')) {
      const key = effective === 'windows-portable' ? 'windows-portable' : 'windows-x64';
      const url = C.getBuildDownloadUrl(windowsMeta, key) || C.getBuildDownloadUrl(windowsMeta, 'windows-x64') || windowsMeta.manual_url || '';
      const resolvedKey = C.getBuildDownloadUrl(windowsMeta, key) ? key : (C.getBuildDownloadUrl(windowsMeta, 'windows-x64') ? 'windows-x64' : 'manual');
      const winVer = windowsMeta.latest_version || '1.0.0';
      const ext = resolvedKey === 'windows-portable' ? 'zip' : 'exe';
      return {
        platform: 'windows',
        label: resolvedKey === 'windows-portable' ? 'Windows x64 Portable (.zip)' : 'Windows x64 Installer (.exe)',
        abi: resolvedKey,
        statKey: resolvedKey === 'windows-portable' ? 'windows_portable' : 'windows_installer',
        version: winVer,
        fileName: C.formatDownloadFilename(winVer, ext),
        url,
        isDirect: resolvedKey !== 'manual' && !!url,
        priority: ['windows-x64', 'windows-portable'],
        reason: device.osKey === 'windows' && !effective
          ? device.reason
          : 'Windows x64 desktop build selected.'
      };
    }

    // Android architecture priority matching
    let priority = device.supportedAbis.filter((a) => !a.startsWith('windows'));
    if (effective === 'android-arm64') priority = ['arm64-v8a', 'armeabi-v7a', 'universal'];
    else if (effective === 'android-armv7') priority = ['armeabi-v7a', 'universal'];
    else if (effective === 'android-x86_64') priority = ['x86_64', 'x86', 'arm64-v8a', 'universal'];
    else if (effective === 'android-universal') priority = ['universal', 'arm64-v8a', 'armeabi-v7a'];

    if (!priority.includes('universal')) priority = priority.concat(['universal']);

    let matchedAbi = '';
    let matchedUrl = '';
    for (const abi of priority) {
      const u = C.getBuildDownloadUrl(androidMeta, abi);
      if (u) {
        matchedAbi = abi;
        matchedUrl = u;
        break;
      }
    }

    if (!matchedUrl) {
      matchedAbi = priority[0] || 'universal';
      matchedUrl = androidMeta.manual_url || '';
    }

    const abiNice = {
      'arm64-v8a': 'Android APK (arm64-v8a • 64-bit)',
      'armeabi-v7a': 'Android APK (armeabi-v7a • 32-bit)',
      'x86_64': 'Android APK (x86_64)',
      'x86': 'Android APK (x86)',
      'universal': 'Android Universal APK'
    };

    const statKeyMap = {
      'arm64-v8a': 'android_arm64',
      'armeabi-v7a': 'android_armv7',
      'x86_64': 'android_x86_64',
      'x86': 'android_x86_64',
      'universal': 'android_universal'
    };

    const andVer = androidMeta.latest_version || '2.4';

    return {
      platform: 'android',
      label: abiNice[matchedAbi] || `Android APK (${matchedAbi})`,
      abi: matchedAbi,
      statKey: statKeyMap[matchedAbi] || 'android_universal',
      version: andVer,
      fileName: C.formatDownloadFilename(andVer, 'apk'),
      url: matchedUrl,
      isDirect: /\.apk(\?|$)/i.test(matchedUrl),
      priority,
      reason: effective
        ? `Manually matched to the ${matchedAbi} build for maximum compatibility.`
        : device.reason
    };
  }

  /**
   * Computes SHA-256 checksum of any local File (e.g., .exe or .apk) inside the browser.
   */
  async function computeSha256(file) {
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const bytes = new Uint8Array(hashBuffer);
    return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  window.IWACU_ARCH = {
    MANUAL_PRESETS,
    detectDevice,
    resolveBestBuild,
    computeSha256
  };
})(window);

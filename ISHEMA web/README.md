# ISHEMA GUARD (IWACU VPN) — Official Release Portal

A zero-build, static web portal for **ISHEMA GUARD / IWACU VPN** (`com.iwacu.app`) built directly from your Android app, `IwacuConfigGen`, and Windows desktop client sources.

## Features

- **Smart Mobile & Desktop Architecture Analyzer**
  - Uses Chromium Client Hints (`userAgentData.getHighEntropyValues`), user-agent hints, CPU cores, and memory to detect the visitor's platform and CPU ABI.
  - Mirrors `UpdateInfo.java`'s exact priority order: `arm64-v8a` → `armeabi-v7a` → `x86_64` → `x86` → `universal` → `manual_url`.
  - Includes a manual device preset picker when downloading for another phone or PC.
- **Android & Windows Downloads Hub**
  - **Android (`com.iwacu.app`)**: `arm64-v8a`, `armeabi-v7a`, `x86_64`, and Universal APK cards, live synced with Firestore `updates/app_update` and GitHub Releases (`MullaDev/iwacu_vpn`).
  - **Windows Desktop (`windows-x64`)**: Installer (`.exe`) and Portable (`.zip`) cards, SHA-256 checksum copy & PowerShell verification command, live synced with Firestore `updates/windows_app_update`.
- **Automatic Repository Detection (`IwacuConfigGen` + GitHub Releases)**
  - Live syncs all 3 sources simultaneously:
    1. Firebase Firestore (`iwacu-vpnapp`): `updates/app_update`, `updates/windows_app_update`, `configs/configv1`
    2. GitHub Releases (`MullaDev/iwacu_vpn`): automatically extracts ABI APKs, `.exe`, `.zip`, and release notes
    3. `IwacuConfigGen` GitHub repo (`MullaDev/ivUpdat/configv1.json`): compares `Version` against Firestore using the exact same winner rule as `NetworkConfigManager.java` (higher version wins; Firestore wins ties).
- **Admin Studio (Update Uploader & Publisher)**
  - Click **Admin Studio** (or visit `#admin`).
  - **Auto-Fill from GitHub** pulls release tags, APK URLs by ABI, Windows installers, and release notes straight into the form.
  - **Direct GitHub Release Uploader** (optional fine-grained GitHub PAT stored only in your browser) uploads `.apk`, `.exe`, or `.zip` directly to GitHub Releases.
  - **In-Browser SHA-256 Hasher** computes the exact checksum of local `.exe` / `.zip` installers instantaneously without uploading anything.
  - One-click **Publish to Firestore** writes the exact schemas read by `UpdateManager.java` and `IwacuConfigGen`.
  - Includes an optional **Auto-Sync Watcher** interval (5 / 15 / 30 min) and **Comment Moderation**.
- **Download Counter, User Ratings & Comments**
  - Atomic download counter increments stored in Firestore `updates/portal_stats` (per-architecture and total).
  - 1–5 star ratings, star distribution bars, platform filters (`Android` / `Windows`), sorting, helpful likes, and comments stored in Firestore `updates/portal_feedback`.
  - Gracefully caches locally in `localStorage` when offline.
- **Protocols & Architecture Documentation**
  - Interactive filterable protocol cards (`SSH Direct`, `HTTP Inject / Proxy`, `CloudFront / SSL`, `SSL + Payload / WebSocket`, `SlowDNS / DNSTT`, `UDP / Hysteria v1`, `V2Ray / Xray`) with packet routing flow diagrams and Android vs Windows support badges.
  - Clear explanation of `IwacuConfigGen` dual sync, `UpdateManager`, `AppProtector`, and multi-mode profiles.

## File Structure

```text
iwacu-portal/
├── index.html          # Main page + Admin Studio modal
├── assets/
│   └── icon.png        # Official ISHEMA GUARD lightning-shield icon
├── css/
│   └── styles.css      # Responsive dark/light design system
├── js/
│   ├── config.js       # Firebase/GitHub defaults, protocol catalog & helpers
│   ├── arch.js         # Smart ABI architecture analyzer & SHA-256 hasher
│   ├── api.js          # Firestore REST, GitHub Releases & ConfigGen clients
│   ├── app.js          # Public portal rendering, downloads & reviews
│   └── admin.js        # Admin Studio uploader, auto-detector & moderation
└── README.md
```

## Quick Deployment

Because there is no build step, you can deploy this folder directly to any static host:

- **GitHub Pages**: Push this folder to a repo (e.g. `MullaDev/iwacu-portal`), open **Settings → Pages**, and deploy from `main` / `/ (root)`.
- **Cloudflare Pages**: Connect the repo or drag-and-drop this folder in **Pages → Upload assets**.
- **Firebase Hosting**: Run `firebase init hosting` (choose public directory `.`), then `firebase deploy`.
- **Local Preview**: Open `index.html` with any local HTTP server (e.g., VS Code Live Server, or `npx serve .`).

## Security Notes (Important for Production)

1. **Admin Studio passcode** is a client-side convenience lock only. Anyone can inspect static JS.
2. Right now your existing `firestore.rules` allows public `read, write: if true;` on `updates/{document}` (which is why this portal works out-of-the-box with zero backend changes for `updates/app_update`, `updates/windows_app_update`, `updates/portal_stats`, and `updates/portal_feedback`).
3. **Recommended hardening** when you are ready for public launch:
   - Enable **Firebase Authentication** (Email/Password for your admin account).
   - Restrict writes on `updates/app_update` and `updates/windows_app_update` to your admin UID only:
     ```javascript
     match /updates/{docId} {
       allow read: if true;
       allow write: if docId in ['portal_stats', 'portal_feedback']
                    || (request.auth != null && request.auth.token.email == 'your-admin@email.com');
     }
     ```
   - Never commit a GitHub Personal Access Token (`github_pat_...`) into any source file. Only paste a fine-grained token scoped to `MullaDev/iwacu_vpn` (**Contents: Read and write**) inside your browser's Admin Studio settings when uploading releases.

'use strict';

// Studio on your phone: when Studio listens on the local network (STUDIO_HOST=0.0.0.0), requests from other
// devices must first enter an access code; the device then stays signed in with a cookie. Requests from this
// Mac itself (Studio in its browser, n8n, the video jobs) never need it.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', '.studio-access.json');
const COOKIE = 'studio_access';
const MAX_AGE = 365 * 24 * 3600; // seconds: a phone enters the code once and stays signed in for a year
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I, easy to type on a phone

/** The access code and the secret behind the cookie, created once and kept in a private file. */
function settings(file = FILE) {
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved.code && saved.secret) return saved;
  } catch { /* first run */ }
  const code = Array.from(crypto.randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join('');
  const saved = {code, secret: crypto.randomBytes(32).toString('hex')};
  fs.writeFileSync(file, JSON.stringify(saved, null, 2), {mode: 0o600});
  return saved;
}

const token = (s) => crypto.createHmac('sha256', s.secret).update(`studio:${s.code}`).digest('hex');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function cookieValue(req) {
  const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`));
  return m ? m[1] : '';
}

/** Whether this request comes from a device that has entered the code. */
function signedIn(req, {file = FILE} = {}) {
  const value = cookieValue(req);
  return Boolean(value) && same(value, token(settings(file)));
}

const attempts = new Map();
/** Checks a code (at most 10 tries per 10 minutes per device) and returns the cookie to set, or null. */
function signIn(code, ip, {file = FILE, now = Date.now()} = {}) {
  const recent = (attempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 10) return {error: 'Too many tries. Wait ten minutes and try again.'};
  recent.push(now);
  attempts.set(ip, recent);
  const s = settings(file);
  const typed = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!same(typed, s.code)) return {error: 'That code is not right.'};
  attempts.delete(ip);
  // Lax, not Strict: Safari leaves Strict cookies out when Studio is opened from a link or a Home Screen
  // icon, which looked like being signed out. Actions stay safe: they also must come from Studio's own page.
  return {cookie: `${COOKIE}=${token(s)}; Max-Age=${MAX_AGE}; Path=/; HttpOnly; SameSite=Lax`};
}

function loginPage(message = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Studio: enter access code</title><style>
body{margin:0;min-height:100dvh;display:grid;place-items:center;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f5f2eb;color:#171715}
form{display:grid;gap:12px;width:min(88vw,340px);padding:28px;border-radius:16px;background:#fff;border:1px solid #dfd9cc}
h1{margin:0;font-size:20px}p{margin:0;color:#5c5b55;font-size:14px;line-height:1.5}
input{font:600 22px ui-monospace,Menlo,monospace;letter-spacing:.2em;text-transform:uppercase;padding:12px;border:1px solid #dfd9cc;border-radius:10px;text-align:center}
button{font:600 16px -apple-system,sans-serif;padding:12px;border:0;border-radius:10px;background:#171715;color:#fff}
.err{color:#b42318}</style></head><body>
<form method="post" action="/login"><h1>Content Studio</h1><p>Enter the access code shown in Studio on your Mac (the phone button at the top).</p>
<input name="code" autocomplete="one-time-code" autocapitalize="characters" maxlength="12" required autofocus>
<button type="submit">Open Studio</button>${message ? `<p class="err">${message}</p>` : ''}</form></body></html>`;
}

// An iPhone Personal Hotspot always hands out 172.20.10.1–14 (the iPhone itself is .1).
const HOTSPOT = /^(?:::ffff:)?172\.20\.10\.(?:[1-9]|1[0-4])$/;

/**
 * True when both this Mac and the device asking are on an iPhone Personal Hotspot: only devices with the
 * hotspot's password can be there, so no code is asked. Any other network still needs the code.
 * `macAddresses` are this Mac's own IPv4 addresses.
 */
function onHotspot(remoteAddress, macAddresses) {
  return HOTSPOT.test(String(remoteAddress || '')) && macAddresses.some((a) => HOTSPOT.test(a));
}

const bare = (address) => String(address || '').replace(/^::ffff:/, '').replace(/%.*$/, '');

/**
 * True when a connection arrived through this Mac's iPhone-hotspot network connection (by IPv4 or IPv6,
 * e.g. when the phone opens the Mac by name). `interfaces` is os.networkInterfaces().
 */
function arrivedViaHotspot(localAddress, interfaces) {
  const local = bare(localAddress);
  return Object.values(interfaces).some((list) => (list || []).some((n) => n.family === 'IPv4' && HOTSPOT.test(n.address))
    && (list || []).some((n) => bare(n.address) === local));
}

module.exports = {COOKIE, settings, signedIn, signIn, loginPage, onHotspot, arrivedViaHotspot};

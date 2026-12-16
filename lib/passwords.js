const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

// Store passwords, remembered until the user removes them in Settings. On Windows the file is
// encrypted for the signed-in Windows user. Elsewhere passwords are kept in memory only.
const DATA = process.env.SNAPPDF_DATA || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA, 'passwords.dat');
const saved = new Map();

/** Encrypts or decrypts base64 text. It goes through stdin, so it never shows up in a command line. */
function protect(action, base64) {
  return new Promise((resolve, reject) => {
    const script = `$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${action}($b,$null,'CurrentUser')))`;
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 20000 });
    let out = '';
    ps.stdout.on('data', d => { out += d; });
    ps.stderr.resume();
    ps.stdin.on('error', () => {});
    ps.on('error', reject);
    ps.on('close', code => (code === 0 && out ? resolve(out.trim()) : reject(new Error(`${action} failed`))));
    ps.stdin.end(base64);
  });
}

async function load() {
  if (process.platform !== 'win32' || !fs.existsSync(FILE)) return;
  try {
    const text = Buffer.from(await protect('Unprotect', fs.readFileSync(FILE, 'utf8')), 'base64').toString('utf8');
    for (const [host, password] of Object.entries(JSON.parse(text))) saved.set(host, password);
  } catch (e) { console.warn('[SnapPDF] Saved store passwords could not be read. They will be asked for again.'); }
}
const ready = load();

let writing = ready;
function persist() {
  writing = writing.then(async () => {
    if (process.platform !== 'win32') return;
    if (!saved.size) return fs.rmSync(FILE, { force: true });
    const data = await protect('Protect', Buffer.from(JSON.stringify(Object.fromEntries(saved))).toString('base64'));
    fs.writeFileSync(FILE + '.tmp', data);
    fs.renameSync(FILE + '.tmp', FILE);
  }).catch(() => console.warn('[SnapPDF] The store password could not be saved. It works until SnapPDF closes.'));
  return writing;
}

module.exports = {
  get: async host => { await ready; return saved.get(host); },
  hosts: async () => { await ready; return [...saved.keys()].sort(); },
  set: async (host, password) => { await ready; if (saved.get(host) !== password) { saved.set(host, password); await persist(); } },
  forget: async host => { await ready; if (saved.delete(host)) await persist(); }
};

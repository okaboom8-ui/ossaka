// api/users.js — User management with hardcoded base users
// Hardcoded: admin/admin123ok + ossaka/password1 (always work)
// Additional users stored in /tmp + USERS_SEED env var for persistence

const fs = require('fs');
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const FILE = '/tmp/cmh2_users_v2.json';
// These users ALWAYS exist — even after redeploy, even if /tmp wiped
const HARDCODED = { admin: 'admin1230ok', ossaka: 'password1', firdaouss: 'reda7542', fatimael: 'fatima@6542', ahmed: 'king', aymane123: '123123', fadoua: 'fadoua7040', ahmedlamdaghri: 'hamzi123', medamnz: 'mohamed', benalilou: '123456789'};

function readUsers() {
  // Start with hardcoded base
  let data = { ...HARDCODED };
  // Layer 1: env var USERS_SEED (set in Vercel dashboard for persistence)
  try {
    const seed = process.env.USERS_SEED;
    if (seed) Object.assign(data, JSON.parse(seed));
  } catch {}
  // Layer 2: /tmp runtime changes (adds/changes from admin panel)
  try {
    if (fs.existsSync(FILE)) {
      const tmp = JSON.parse(fs.readFileSync(FILE, 'utf8'));
      Object.assign(data, tmp);
    }
  } catch {}
  return data;
}

function writeUsers(d) {
  // Never write hardcoded users to /tmp (they come from HARDCODED constant)
  const toSave = { ...d };
  delete toSave.admin;
  delete toSave.ossaka;
  delete toSave.ayman;
  try { fs.writeFileSync(FILE, JSON.stringify(toSave)); } catch {}
}

const GMASS_PREFIX = '/tmp/cmh2_gmass_v2_';

function readGmass(u) {
  const envKey = 'GMASS_' + u.toUpperCase().replace(/[^A-Z0-9]/g, '_');
  const envSeed = process.env[envKey];
  const filePath = GMASS_PREFIX + u + '.json';
  if (!fs.existsSync(filePath) && envSeed) {
    try { fs.writeFileSync(filePath, envSeed); } catch {}
  }
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
  catch { return []; }
}

function writeGmass(u, data) {
  try { fs.writeFileSync(GMASS_PREFIX + u + '.json', JSON.stringify(data)); } catch {}
}

module.exports = async (req, res) => {
  Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v));
  if (req.method === 'OPTIONS') return res.status(200).end();
  res.setHeader('Cache-Control', 'no-store');

  const { action, u, p } = req.query;

  if (action === 'get') {
    return res.json({ users: readUsers() });
  }

  if (action === 'add') {
    if (!u || !p) return res.status(400).json({ error: 'missing u/p' });
    const d = readUsers();
    d[u.toLowerCase()] = p;
    writeUsers(d);
    return res.json({ ok: true, users: d });
  }

  if (action === 'del') {
    if (!u) return res.status(400).json({ error: 'missing u' });
    const uLow = u.toLowerCase();
    // Protect hardcoded users from deletion
    if (HARDCODED[uLow] !== undefined) {
      return res.status(403).json({ error: 'Cannot delete protected user' });
    }
    const d = readUsers();
    delete d[uLow];
    writeUsers(d);
    try { fs.unlinkSync(GMASS_PREFIX + uLow + '.json'); } catch {}
    return res.json({ ok: true, users: d });
  }

  if (action === 'setadmin') {
    if (!p) return res.status(400).json({ error: 'missing p' });
    const d = readUsers();
    d['admin'] = p;
    writeUsers(d);
    return res.json({ ok: true });
  }

  if (action === 'gmass_get') {
    if (!u) return res.status(400).json({ error: 'missing u' });
    return res.json({ accounts: readGmass(u) });
  }

  if (action === 'gmass_set') {
    if (!u) return res.status(400).json({ error: 'missing u' });
    let body = '';
    await new Promise(r => { req.on('data', c => body += c); req.on('end', r); });
    try {
      writeGmass(u, JSON.parse(body));
      return res.json({ ok: true });
    } catch {
      return res.status(400).json({ error: 'invalid JSON' });
    }
  }

  if (action === 'export_seed') {
    const current = readUsers();
    return res.json({
      seed: JSON.stringify(current),
      hint: 'Set USERS_SEED env var in Vercel dashboard to persist users across redeploys'
    });
  }

  return res.status(400).json({ error: 'unknown action' });
};

// api/live.js — Real-time live visitor counter for CMH2 Tools
// Uses /tmp to store active tab heartbeats
// Each browser tab pings every 20s with unique tabId
// Tabs not seen for 2.5min are considered gone
//
// GET /api/live?action=ping&id=TAB_ID  → register/refresh tab, returns {count}
// GET /api/live?action=bye&id=TAB_ID   → remove tab, returns {count}
// GET /api/live?action=count           → get current live count

const fs   = require('fs');
const FILE = '/tmp/cmh2_live.json';
const TTL  = 2.5 * 60 * 1000; // 2.5 minutes

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function read() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); }
  catch { return {}; }
}

function write(tabs) {
  try { fs.writeFileSync(FILE, JSON.stringify(tabs)); } catch {}
}

function clean(tabs) {
  const now = Date.now();
  const out = {};
  for (const [id, ts] of Object.entries(tabs)) {
    if (now - ts < TTL) out[id] = ts;
  }
  return out;
}

module.exports = (req, res) => {
  Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v));
  if (req.method === 'OPTIONS') return res.status(200).end();
  res.setHeader('Cache-Control', 'no-store');

  const { action, id } = req.query;
  let tabs = clean(read());

  if (action === 'ping' && id) {
    tabs[id] = Date.now();
    write(tabs);
    return res.json({ count: Object.keys(tabs).length });
  }

  if (action === 'bye' && id) {
    delete tabs[id];
    write(tabs);
    return res.json({ count: Math.max(0, Object.keys(tabs).length) });
  }

  if (action === 'count') {
    write(tabs); // persist cleaned version
    return res.json({ count: Math.max(0, Object.keys(tabs).length) });
  }

  return res.status(400).json({ error: 'use action=ping&id=, bye&id=, or count' });
};

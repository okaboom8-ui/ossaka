// api/counter.js — CMH2 Tools visitor counter
// Uses /tmp for persistent-ish storage on Vercel (survives between requests, resets on deploy)
// For true persistence: the live count is managed with tab timestamps

const fs = require('fs');
const path = require('path');
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const DB_FILE = '/tmp/cmh2_counter.json';
const LIVE_TTL = 3 * 60 * 1000; // 3 minutes

function readDB() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return { visits: 0, tabs: {} };
  }
}

function writeDB(db) {
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch {}
}

function cleanTabs(tabs) {
  const now = Date.now();
  const clean = {};
  for (const [id, ts] of Object.entries(tabs)) {
    if (now - ts < LIVE_TTL) clean[id] = ts;
  }
  return clean;
}

module.exports = async (req, res) => {
  Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v));
  if (req.method === 'OPTIONS') return res.status(200).end();
  res.setHeader('Cache-Control', 'no-store');

  const { action, id } = req.query;
  const db = readDB();

  if (action === 'hit') {
    db.visits++;
    writeDB(db);
    return res.status(200).json({ value: db.visits });
  }

  if (action === 'get') {
    return res.status(200).json({ value: db.visits });
  }

  // Live: tab sends heartbeat with its unique ID every 20s
  if (action === 'live_ping' && id) {
    db.tabs = cleanTabs(db.tabs);
    db.tabs[id] = Date.now();
    writeDB(db);
    const count = Object.keys(db.tabs).length;
    return res.status(200).json({ value: count });
  }

  // Live: tab closed
  if (action === 'live_bye' && id) {
    db.tabs = cleanTabs(db.tabs);
    delete db.tabs[id];
    writeDB(db);
    const count = Object.keys(db.tabs).length;
    return res.status(200).json({ value: count });
  }

  // Live: just get count
  if (action === 'live_get') {
    db.tabs = cleanTabs(db.tabs);
    writeDB(db);
    return res.status(200).json({ value: Math.max(0, Object.keys(db.tabs).length) });
  }

  return res.status(400).json({ error: 'unknown action' });
};

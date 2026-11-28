const Imap = require('imap');
const { simpleParser } = require('mailparser');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function extractRealEmails(text) {
  const found = (text.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g) || []);
  return [...new Set(found.filter(e => {
    const [local, domain] = e.split('@');
    if (local.includes('=')) return false;
    if (local.length > 60) return false;
    if (/^[a-f0-9\-]{20,}$/.test(local)) return false;
    if (/\.(png|jpg|gif|jpeg|svg|webp)$/i.test(domain)) return false;
    return true;
  }).map(e => e.toLowerCase()))];
}

function extractLinks(text) {
  const found = (text.match(/https?:\/\/[^\s"'<>\]\)\}]+/g) || []);
  return [...new Set(found.map(u => u.replace(/[.,;:!?)\]]+$/, '')))];
}

function extractHeaders(parsed) {
  const keys = ['from','to','cc','bcc','subject','date','reply-to','return-path','message-id'];
  return keys.map(h => {
    const v = parsed.headers.get(h);
    return v ? `${h.charAt(0).toUpperCase()+h.slice(1)}: ${v}` : null;
  }).filter(Boolean).join('\n');
}

function stripHtml(html) {
  return (html || '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function safeDestroy(imap) {
  if (!imap) return;
  try { imap.end(); } catch(e) {}
  try { imap.destroy(); } catch(e) {}
}

function connectImap(email, password, attempt = 1) {
  return new Promise((resolve, reject) => {
    const imap = new Imap({
      user: email, password,
      host: 'imap.gmail.com', port: 993, tls: true,
      tlsOptions: { rejectUnauthorized: false },
      authTimeout: 10000,
      connTimeout: 12000,
    });

    let settled = false;

    imap.once('ready', () => { settled = true; resolve(imap); });

    imap.once('error', async (err) => {
      if (settled) return;
      settled = true;
      safeDestroy(imap);
      const msg = err.message || '';
      const isTooMany = msg.includes('Too many') || msg.includes('simultaneous') || msg.includes('LIMIT');
      if (isTooMany && attempt < 3) {
        await new Promise(r => setTimeout(r, 3000 * attempt));
        try { resolve(await connectImap(email, password, attempt + 1)); }
        catch(e2) { reject(e2); }
      } else {
        reject(new Error('Connection error: ' + msg));
      }
    });

    imap.connect();
  });
}

function fetchMessages(imap, folder, limit, mode) {
  return new Promise((resolve, reject) => {
    imap.openBox(folder, true, (err) => {
      if (err) return reject(new Error('Cannot open folder: ' + err.message));
      imap.search(['ALL'], async (err, uids) => {
        if (err) return reject(err);
        if (!uids || uids.length === 0) return resolve({ results: [], summary: null });

        const selected = uids.slice(-limit).reverse();
        const fetch = imap.fetch(selected, { bodies: '' });
        const results = [];
        const promises = [];

        fetch.on('message', (msg) => {
          const p = new Promise((res) => {
            let rawBuf = '';
            msg.on('body', stream => { stream.on('data', c => rawBuf += c.toString('utf8')); });
            msg.once('end', async () => {
              try {
                const parsed = await simpleParser(rawBuf);
                const subject = parsed.subject || '(no subject)';
                const from = parsed.from ? parsed.from.text : '';
                const date = parsed.date ? parsed.date.toUTCString() : '';
                let extracted;
                if (mode === 'text_only') extracted = parsed.text || stripHtml(parsed.html) || '';
                else if (mode === 'headers_only') extracted = extractHeaders(parsed);
                else if (mode === 'links_only') extracted = extractLinks(rawBuf);
                else extracted = extractRealEmails(rawBuf);
                results.push({ subject, from, date, extracted, raw_source: rawBuf });
              } catch(e) {
                results.push({ subject: '(parse error)', from:'', date:'', extracted: [], raw_source: '' });
              }
              res();
            });
          });
          promises.push(p);
        });

        fetch.once('error', reject);
        fetch.once('end', async () => {
          await Promise.all(promises);
          let summary = null;
          if (mode === 'pure_emails') {
            const all = new Set();
            results.forEach(r => (Array.isArray(r.extracted) ? r.extracted : []).forEach(e => all.add(e)));
            summary = [...all].sort();
          } else if (mode === 'links_only') {
            const all = new Set();
            results.forEach(r => (r.extracted||[]).forEach(l => all.add(l)));
            summary = [...all].sort();
          }
          resolve({ results, summary });
        });
      });
    });
  });
}

module.exports = async (req, res) => {
  Object.entries(CORS).forEach(([k,v]) => res.setHeader(k,v));
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { email, app_password, mode='pure_emails', folder='INBOX', limit=20, test_only=false } = req.body || {};

  if (!email || !app_password) return res.status(400).json({ error: 'Email and app_password required' });
  if (!email.endsWith('@gmail.com')) return res.status(400).json({ error: 'Only Gmail supported (@gmail.com)' });

  let imap;
  try {
    imap = await connectImap(email, app_password);
    if (test_only) { safeDestroy(imap); return res.status(200).json({ success: true }); }
    const { results, summary } = await fetchMessages(imap, folder, Math.min(limit, 3000), mode);
    safeDestroy(imap);
    return res.status(200).json({ success: true, mode, count: results.length, results, summary });
  } catch(err) {
    safeDestroy(imap);
    const msg = err.message || '';
    if (msg.includes('Invalid credentials') || msg.includes('AUTHENTICATIONFAILED') || msg.includes('LOGIN')) {
      return res.status(401).json({ error: 'Login failed — check email & App Password' });
    }
    if (msg.includes('Too many') || msg.includes('simultaneous')) {
      return res.status(503).json({ error: 'Gmail busy — stop GMASS Monitor first, then retry in 10s' });
    }
    return res.status(500).json({ error: msg });
  }
};

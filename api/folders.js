const Imap = require('imap');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

module.exports = async (req, res) => {
  Object.entries(CORS).forEach(([k,v]) => res.setHeader(k,v));
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { email, app_password } = req.body || {};
  if (!email || !app_password) return res.status(400).json({ error: 'Missing credentials' });

  const imap = new Imap({
    user: email, password: app_password,
    host: 'imap.gmail.com', port: 993, tls: true,
    tlsOptions: { rejectUnauthorized: false },
    authTimeout: 10000, connTimeout: 12000,
  });

  try {
    await new Promise((resolve, reject) => {
      imap.once('ready', resolve);
      imap.once('error', reject);
      imap.connect();
    });

    const folders = await new Promise((resolve, reject) => {
      imap.getBoxes((err, boxes) => {
        if (err) return reject(err);
        const list = [];
        function walk(obj, prefix='') {
          for (const [name, box] of Object.entries(obj)) {
            const full = prefix ? prefix + (box.delimiter||'/') + name : name;
            list.push(full);
            if (box.children) walk(box.children, full);
          }
        }
        walk(boxes);
        resolve(list);
      });
    });

    imap.end();
    return res.status(200).json({ folders });
  } catch(err) {
    try { imap.end(); } catch(e) {}
    return res.status(500).json({ error: err.message });
  }
};

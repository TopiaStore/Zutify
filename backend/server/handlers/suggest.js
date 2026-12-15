const https = require('https');

module.exports = async (req, res) => {
    if (req.method === 'OPTIONS') { res.status(200).end(); return; }
    if (req.method !== 'GET') { res.status(405).json({ status: false, message: 'Method not allowed' }); return; }
    const query = (req.query.q || req.query.query || '').trim();
    if (!query) { res.status(400).json({ status: false, message: 'Parameter q wajib diisi' }); return; }

    try {
        const data = await new Promise((resolve, reject) => {
            const upstream = https.get({
                hostname: 'suggestqueries.google.com',
                path: '/complete/search?client=youtube&ds=yt&q=' + encodeURIComponent(query),
                headers: { 'User-Agent': 'Mozilla/5.0 Chrome/120.0.0.0' },
                timeout: 12000
            }, response => {
                let d = '';
                response.on('data', chunk => { d += chunk; if (d.length > 256 * 1024) upstream.destroy(new Error('Response too large')); });
                response.on('end', () => resolve(d));
            });
            upstream.on('timeout', () => upstream.destroy(new Error('Upstream timed out')));
            upstream.on('error', reject);
        });
        const json = JSON.parse(data.replace(/^window\.google\.ac\.h\(/, '').replace(/\)$/, ''));
        const suggestions = (Array.isArray(json) && Array.isArray(json[1])) ? json[1].filter(i => Array.isArray(i) && i[0]).map(i => i[0]) : [];
        res.status(200).json(suggestions);
    } catch(e) { res.status(500).json({ status: false, message: 'Gagal: '+e.message }); }
};
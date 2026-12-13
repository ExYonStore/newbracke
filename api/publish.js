'use strict';

const { sendJson, isSameOrigin, hasAdminSession } = require('../lib/admin-auth');

function config() {
  const required = ['GITHUB_TOKEN', 'GITHUB_OWNER', 'GITHUB_REPO'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) return `Environment Variable belum lengkap: ${missing.join(', ')}.`;
  const branch = process.env.GITHUB_BRANCH || 'main';
  const filePath = process.env.GITHUB_FILE_PATH || 'publication.json';
  if (filePath.startsWith('/') || filePath.split('/').some((part) => !part || part === '.' || part === '..')) {
    return 'GITHUB_FILE_PATH tidak valid. Gunakan contoh: publication.json';
  }
  return { branch, filePath };
}

function validatePublication(body) {
  const source = body && typeof body === 'object' ? body : {};
  const raw = source.publication && typeof source.publication === 'object' ? source.publication : source;
  const data = raw.data && typeof raw.data === 'object' ? raw.data : raw;
  if (!Array.isArray(data.teams) || data.teams.length < 8 || data.teams.length > 32) {
    return { error: 'Data tim tidak valid. Jumlah tim harus 8 sampai 32.' };
  }
  if (!data.scores || typeof data.scores !== 'object' || Array.isArray(data.scores)) {
    return { error: 'Data skor tidak valid.' };
  }
  const teams = data.teams.map((team) => String(team ?? '').trim().slice(0, 80));
  if (teams.some((team) => !team)) return { error: 'Nama tim tidak boleh kosong.' };
  const cleanData = {
    ...data,
    teams,
    size: teams.length,
    title: String(data.title || 'Tournament').trim().slice(0, 120),
    announcement: String(data.announcement || '').slice(0, 2000),
    game: ['both', 'ff', 'ml'].includes(data.game) ? data.game : 'both',
    status: String(data.status || 'Registration').slice(0, 40),
  };
  const publication = { published_at: new Date().toISOString(), data: cleanData };
  const text = JSON.stringify(publication, null, 2);
  if (Buffer.byteLength(text, 'utf8') > 700_000) return { error: 'Ukuran data publikasi terlalu besar.' };
  return { publication, text };
}

async function githubRequest(url, options) {
  return fetch(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Tournament-Center-Vercel-Publisher',
      ...(options && options.headers ? options.headers : {}),
    },
  });
}

module.exports = async function publish(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method tidak diizinkan.' }, { Allow: 'POST' });
  if (!isSameOrigin(req)) return sendJson(res, 403, { error: 'Permintaan ditolak karena origin tidak cocok.' });
  if (!hasAdminSession(req)) return sendJson(res, 401, { error: 'Sesi Admin berakhir. Silakan login kembali.' });

  const settings = config();
  if (typeof settings === 'string') return sendJson(res, 503, { error: settings });
  const normalized = validatePublication(req.body);
  if (normalized.error) return sendJson(res, 400, { error: normalized.error });

  const owner = encodeURIComponent(process.env.GITHUB_OWNER);
  const repo = encodeURIComponent(process.env.GITHUB_REPO);
  const path = settings.filePath.split('/').map(encodeURIComponent).join('/');
  const baseUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

  try {
    const existing = await githubRequest(`${baseUrl}?ref=${encodeURIComponent(settings.branch)}`, { method: 'GET' });
    let sha;
    if (existing.ok) {
      const file = await existing.json();
      sha = file.sha;
    } else if (existing.status !== 404) {
      const detail = await existing.text();
      return sendJson(res, 502, { error: `GitHub gagal membaca file publikasi (${existing.status}). ${detail.slice(0, 300)}` });
    }

    const payload = {
      message: `Publish Tournament Center bracket (${new Date().toISOString()})`,
      content: Buffer.from(normalized.text, 'utf8').toString('base64'),
      branch: settings.branch,
    };
    if (sha) payload.sha = sha;

    const updated = await githubRequest(baseUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await updated.json().catch(() => ({}));
    if (!updated.ok) {
      const explanation = updated.status === 409 || updated.status === 422
        ? 'Terjadi konflik pembaruan. Muat ulang website dan coba Publikasikan sekali lagi.'
        : (result.message || 'Tidak dapat memperbarui publication.json di GitHub.');
      return sendJson(res, 502, { error: `GitHub menolak publikasi (${updated.status}): ${explanation}` });
    }

    return sendJson(res, 200, {
      ok: true,
      publication: normalized.publication,
      commit: result.commit && result.commit.sha ? result.commit.sha : null,
      message: 'publication.json berhasil diperbarui di GitHub. Vercel sedang menyiapkan deployment terbaru.',
    });
  } catch (error) {
    console.error('Tournament Center publish failed:', error && error.message ? error.message : error);
    return sendJson(res, 500, { error: 'Tidak dapat menghubungi GitHub. Periksa koneksi atau coba kembali.' });
  }
};

// api/proxy.js — Vercel Serverless Function untuk Alat Motion Control.
//
// Dipakai halaman index.html dengan dua cara:
//  1) Health check: GET /api/proxy?health=1
//     -> { ok: true, blobEnabled: true/false }
//     Halaman memakai ini untuk tahu apakah backend + Vercel Blob aktif.
//     blobEnabled = true hanya kalau env BLOB_READ_WRITE_TOKEN terpasang
//     (otomatis terpasang saat Blob store dihubungkan ke project ini).
//  2) Proxy API: POST /api/proxy  body JSON { url, method, apiKey, body }
//     -> meneruskan request ke Emix / Kie dari server, supaya browser
//     tidak kena CORS dan API key tidak perlu dipanggil langsung.
//     HANYA host api.emix.ai dan api.kie.ai yang diizinkan — ini bukan
//     proxy terbuka, supaya tidak disalahgunakan pihak lain.
//
// Deploy: file ini harus ikut ter-deploy sebagai function (bukan Drop
// file statis saja). Lihat README.md di folder ini.

const ALLOWED_HOSTS = new Set(["api.emix.ai", "api.kie.ai"]);

module.exports = async (req, res) => {
  // Health check dari halaman (detectVercelBackend).
  if (req.method === "GET" && req.query && req.query.health !== undefined) {
    return res.status(200).json({
      ok: true,
      blobEnabled: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method tidak diizinkan." });
  }

  const { url, method = "GET", apiKey = "", body = null } = req.body || {};
  if (!url || typeof url !== "string") {
    return res.status(400).json({ ok: false, error: "url wajib diisi." });
  }

  let target;
  try {
    target = new URL(url);
  } catch {
    return res.status(400).json({ ok: false, error: "url tidak valid." });
  }
  if (target.protocol !== "https:" || !ALLOWED_HOSTS.has(target.hostname)) {
    return res.status(403).json({ ok: false, error: "Host tidak diizinkan." });
  }

  try {
    const headers = {};
    if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
    if (body !== null) headers["Content-Type"] = "application/json";

    const upstream = await fetch(target.toString(), {
      method: String(method).toUpperCase(),
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });

    const text = await upstream.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return res.status(upstream.status).json(data);
  } catch (e) {
    return res.status(502).json({ ok: false, error: "Gagal menghubungi provider: " + e.message });
  }
};

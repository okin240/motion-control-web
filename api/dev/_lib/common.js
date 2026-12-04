// api/dev/_lib/common.js — dipakai semua endpoint gateway /api/dev/v1/*.
// BUKAN endpoint (folder _lib tidak di-routing Vercel).
//
// Gateway ini milik web ini (project-0uknz.vercel.app), sebagai penyambung
// untuk bot / developer lain — seperti SML & MetMotion bagi bot lain —
// tapi generate-nya langsung ke Emix / Kie (N Direct), TANPA SML dan
// TANPA MetMotion. Berdiri sendiri — tidak ada impor dari project lain.
const crypto = require("crypto");

const MODELS = {
  kling26npro: {
    id: "kling26npro",
    nama: "N Kling 2.6 Pro 1080p",
    credit: 4,
    resolution: "1080p",
    engine: "Kling 2.6",
    emixModel: "kling/v2-6-motion-control",
    kieModel: "kling-2.6/motion-control",
  },
  kling30npro: {
    id: "kling30npro",
    nama: "N Kling 3.0 Pro 1080p",
    credit: 5,
    resolution: "1080p",
    engine: "Kling 3.0",
    emixModel: "kling-3.0/motion-control",
    kieModel: "kling-3.0/motion-control",
    kieBackgroundSource: "input_image",
  },
};

function listModels() {
  return Object.values(MODELS).map((m) => ({
    id: m.id,
    nama: m.nama,
    credit: m.credit,
    resolution: m.resolution,
    provider: "n-direct",
    engine: m.engine,
  }));
}

function hashKey(plain) {
  return crypto.createHash("sha256").update(String(plain)).digest("hex");
}

function buatApiKey() {
  return "acs_" + crypto.randomBytes(24).toString("hex");
}

function ambilBearer(req) {
  const auth = String((req.headers && req.headers.authorization) || "");
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (m) return m[1].trim();
  if (req.query && req.query.api_key) return String(req.query.api_key);
  return null;
}

function kirimError(res, status, alasan, pesan, extra) {
  return res.status(status).json({ ok: false, alasan, pesan, ...(extra || {}) });
}

// Dipakai di catch: error yang dilempar dengan .status/.alasan diteruskan,
// sisanya jadi 500 server_error.
function kirimErrDariException(res, e) {
  const status = (e && e.status) || 500;
  return kirimError(res, status, (e && e.alasan) || "server_error", (e && e.message) || "Terjadi kesalahan.", {
    ...(e && e.butuh !== undefined ? { butuh: e.butuh, sisa: e.sisa } : {}),
  });
}

function buatError(status, alasan, pesan, extra) {
  const e = new Error(pesan);
  e.status = status;
  e.alasan = alasan;
  Object.assign(e, extra || {});
  return e;
}

function isAuthAtauKuotaError(e) {
  return e && (e.status === 401 || e.status === 402 || e.status === 403);
}

module.exports = {
  MODELS,
  listModels,
  hashKey,
  buatApiKey,
  ambilBearer,
  kirimError,
  kirimErrDariException,
  buatError,
  isAuthAtauKuotaError,
};

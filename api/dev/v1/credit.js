// GET /api/dev/v1/credit — sisa credit API key developer.
// Auth: header Authorization: Bearer <API_KEY_DEV acs_...>
const { ambilBearer, hashKey, buatError, kirimErrDariException } = require("../_lib/common");
const store = require("../_lib/store");

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ ok: false, alasan: "method_tidak_diizinkan" });
  try {
    const keys = await store.muatDevKeys();
    const rec = Object.values(keys).find((k) => k.keyHash === hashKey(ambilBearer(req) || ""));
    if (!rec || !rec.active) throw buatError(401, "api_key_tidak_valid", "API key tidak valid atau sudah dicabut.");
    return res.json({ ok: true, nama: rec.nama, credit: Number(rec.credit) || 0, totalUsed: Number(rec.totalUsed) || 0, active: !!rec.active });
  } catch (e) {
    return kirimErrDariException(res, e);
  }
};

// GET /api/dev/v1/models — daftar model gateway (publik, tanpa auth).
const { listModels } = require("../_lib/common");

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ ok: false, alasan: "method_tidak_diizinkan" });
  return res.json({ ok: true, models: listModels() });
};

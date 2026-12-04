// POST /api/dev/v1/motion-control — buat task Motion Control lewat gateway.
// Auth: header Authorization: Bearer <API_KEY_DEV acs_...>
// Body: { model: "kling26npro" | "kling30npro", imageUrl, videoUrl, prompt? }
// Balasan: 202 { ok, taskId, model, status: "processing", provider }
// Lalu polling GET /api/dev/v1/tasks/:taskId sampai success/failed.
//
// Alur: verifikasi key dev -> potong credit (4/5) -> submit langsung ke
// Emix/Kie (rotasi, tanpa SML/MetMotion) -> simpan task -> 202.
// Kalau submit gagal, credit di-refund otomatis.
const crypto = require("crypto");
const { MODELS, ambilBearer, hashKey, buatError, kirimErrDariException } = require("../_lib/common");
const store = require("../_lib/store");
const providers = require("../_lib/providers");

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ ok: false, alasan: "method_tidak_diizinkan" });
  try {
    const keys = await store.muatDevKeys();
    const key = Object.values(keys).find((k) => k.keyHash === hashKey(ambilBearer(req) || ""));
    if (!key || !key.active) throw buatError(401, "api_key_tidak_valid", "API key tidak valid atau sudah dicabut.");

    const b = req.body || {};
    const model = MODELS[b.model];
    if (!model) throw buatError(400, "model_tidak_dikenal", "Model tidak dikenal. Model gateway: kling26npro, kling30npro.");
    if (!/^https?:\/\//i.test(String(b.imageUrl || "")) || !/^https?:\/\//i.test(String(b.videoUrl || ""))) {
      throw buatError(400, "url_tidak_valid", "imageUrl dan videoUrl wajib berupa URL https publik.");
    }
    if ((Number(key.credit) || 0) < model.credit) {
      throw buatError(402, "credit_tidak_cukup", `Credit API tidak cukup (butuh ${model.credit} credit untuk ${model.id}).`, {
        butuh: model.credit,
        sisa: Number(key.credit) || 0,
      });
    }

    // Potong credit dulu.
    key.credit = Math.round(((Number(key.credit) || 0) - model.credit) * 100) / 100;
    key.totalUsed = (Number(key.totalUsed) || 0) + model.credit;
    keys[key.id] = key;
    await store.simpanDevKeys(keys);

    const pool = await store.muatPool();
    let hasil;
    try {
      hasil = await providers.submitDenganRotasi(pool, model.id, {
        imageUrl: String(b.imageUrl),
        videoUrl: String(b.videoUrl),
        prompt: String(b.prompt || "The character performs the movement smoothly, natural motion, high quality").slice(0, 2500),
      });
    } catch (e) {
      // Refund: submit gagal, credit kembali.
      const keys2 = await store.muatDevKeys();
      if (keys2[key.id]) {
        keys2[key.id].credit = Math.round(((Number(keys2[key.id].credit) || 0) + model.credit) * 100) / 100;
        keys2[key.id].totalUsed = Math.max(0, (Number(keys2[key.id].totalUsed) || 0) - model.credit);
        await store.simpanDevKeys(keys2);
      }
      throw e;
    }
    await store.simpanPool(pool);

    const taskId = "dev_" + crypto.randomBytes(10).toString("hex");
    const tasks = await store.muatTasks();
    tasks[taskId] = {
      taskId,
      keyId: key.id,
      model: model.id,
      provider: hasil.provider,
      providerTaskId: hasil.providerTaskId,
      // Key provider yang dipakai submit (terenkripsi) supaya polling nanti
      // bisa cek status ke provider yang sama.
      providerKeyEnc: hasil.keyEnc || null,
      status: "processing",
      videoUrl: null,
      error: null,
      creditUsed: model.credit,
      createdAt: new Date().toISOString(),
      finishedAt: null,
    };
    await store.simpanTasks(tasks);

    return res.status(202).json({ ok: true, taskId, model: model.id, status: "processing", provider: hasil.provider });
  } catch (e) {
    return kirimErrDariException(res, e);
  }
};

// POST /api/dev/v1/motion-control — buat task Motion Control lewat gateway.
// Auth: header Authorization: Bearer <API_KEY_DEV acs_...>
// Body: { model: "kling26npro" | "kling30npro", imageUrl, videoUrl, prompt?,
//   provider?: "emix" | "kie", providerKey?: "<key Emix/Kie milik developer>" }
// Balasan: 202 { ok, taskId, model, status: "processing", provider, byok }
// Lalu polling GET /api/dev/v1/tasks/:taskId sampai success/failed.
//
// Dua mode:
// 1. Pool (tanpa provider/providerKey): pakai key Emix/Kie milik admin yang
//    didaftarkan lewat endpoint admin — credit dev dipotong (4/5),
//    di-refund kalau submit gagal, key dirotasi Emix<->Kie.
// 2. BYOK (isi provider + providerKey): bot/developer lain memakai key
//    Emix/Kie MILIK MEREKA SENDIRI. Gateway hanya meneruskan — TIDAK ada
//    potongan credit gateway (biaya provider ditanggung key mereka sendiri),
//    key tidak masuk pool dan tidak dirotasi. Key dev (acs_...) tetap wajib
//    sebagai identitas/akses ke gateway.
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

    // Mode BYOK: provider + providerKey harus sepasang.
    const byok = !!(b.provider || b.providerKey);
    let providerByok = null;
    let providerKeyByok = null;
    if (byok) {
      providerByok = String(b.provider || "").toLowerCase();
      providerKeyByok = String(b.providerKey || "").trim();
      if ((providerByok !== "emix" && providerByok !== "kie") || !providerKeyByok) {
        throw buatError(400, "byok_tidak_lengkap", "Mode BYOK butuh provider ('emix'/'kie') DAN providerKey milik developer.");
      }
    }

    const input = {
      imageUrl: String(b.imageUrl),
      videoUrl: String(b.videoUrl),
      prompt: String(b.prompt || "The character performs the movement smoothly, natural motion, high quality").slice(0, 2500),
    };

    let hasil;
    let creditUsed = 0;
    if (byok) {
      // BYOK: tanpa potongan credit — biaya provider ditanggung key mereka.
      hasil = await providers.submitDenganKeySendiri(providerByok, providerKeyByok, model.id, input);
    } else {
      // Mode pool: cek + potong credit dulu.
      if ((Number(key.credit) || 0) < model.credit) {
        throw buatError(402, "credit_tidak_cukup", `Credit API tidak cukup (butuh ${model.credit} credit untuk ${model.id}).`, {
          butuh: model.credit,
          sisa: Number(key.credit) || 0,
        });
      }
      key.credit = Math.round(((Number(key.credit) || 0) - model.credit) * 100) / 100;
      key.totalUsed = (Number(key.totalUsed) || 0) + model.credit;
      keys[key.id] = key;
      await store.simpanDevKeys(keys);
      creditUsed = model.credit;

      const pool = await store.muatPool();
      try {
        hasil = await providers.submitDenganRotasi(pool, model.id, input);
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
    }

    const taskId = "dev_" + crypto.randomBytes(10).toString("hex");
    const tasks = await store.muatTasks();
    tasks[taskId] = {
      taskId,
      keyId: key.id,
      model: model.id,
      provider: hasil.provider,
      providerTaskId: hasil.providerTaskId,
      // Key provider yang dipakai submit (terenkripsi) supaya polling nanti
      // bisa cek status ke provider yang sama. Untuk BYOK ini key milik
      // developer itu sendiri; untuk pool ini key milik admin.
      providerKeyEnc: hasil.keyEnc || null,
      status: "processing",
      videoUrl: null,
      error: null,
      byok,
      creditUsed,
      createdAt: new Date().toISOString(),
      finishedAt: null,
    };
    await store.simpanTasks(tasks);

    return res.status(202).json({ ok: true, taskId, model: model.id, status: "processing", provider: hasil.provider, byok });
  } catch (e) {
    return kirimErrDariException(res, e);
  }
};

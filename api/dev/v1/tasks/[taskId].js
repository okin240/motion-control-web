// GET /api/dev/v1/tasks/:taskId — cek status task gateway (polling).
// Auth: header Authorization: Bearer <API_KEY_DEV acs_...> (harus key
// yang sama dengan yang membuat task).
// Balasan: { ok, taskId, model, status: processing|success|failed,
//   provider, videoUrl, downloadUrl, progress, error }
const { ambilBearer, hashKey, buatError, kirimErrDariException } = require("../../_lib/common");
const store = require("../../_lib/store");
const providers = require("../../_lib/providers");

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ ok: false, alasan: "method_tidak_diizinkan" });
  try {
    const keys = await store.muatDevKeys();
    const key = Object.values(keys).find((k) => k.keyHash === hashKey(ambilBearer(req) || ""));
    if (!key || !key.active) throw buatError(401, "api_key_tidak_valid", "API key tidak valid atau sudah dicabut.");

    const taskId = String((req.query && req.query.taskId) || "");
    const tasks = await store.muatTasks();
    const job = tasks[taskId];
    if (!job || job.keyId !== key.id) throw buatError(404, "task_tidak_ditemukan", "Task tidak ditemukan.");
    if (!job.providerKeyEnc) throw buatError(500, "server_error", "Task ini tidak menyimpan key provider untuk polling.");

    // Kalau sudah selesai, langsung kembalikan hasil tersimpan.
    if (job.status === "success" || job.status === "failed") {
      return res.json({
        ok: true,
        taskId: job.taskId,
        model: job.model,
        status: job.status,
        provider: job.provider,
        videoUrl: job.videoUrl || null,
        downloadUrl: job.videoUrl || null,
        progress: job.status === "success" ? 100 : 0,
        error: job.error || null,
        createdAt: job.createdAt,
        finishedAt: job.finishedAt || null,
      });
    }

    const apiKey = store.dekripsiKey(job.providerKeyEnc);
    const hasil = await providers.cekStatusProvider(job.provider, job.providerTaskId, apiKey);
    job.status = hasil.status;
    if (hasil.status === "success") {
      job.videoUrl = hasil.videoUrl;
      job.finishedAt = new Date().toISOString();
    } else if (hasil.status === "failed") {
      job.error = hasil.error;
      job.finishedAt = new Date().toISOString();
    }
    tasks[taskId] = job;
    await store.simpanTasks(tasks);

    return res.json({
      ok: true,
      taskId: job.taskId,
      model: job.model,
      status: job.status,
      provider: job.provider,
      videoUrl: job.videoUrl || null,
      downloadUrl: job.videoUrl || null,
      progress: hasil.progress || 0,
      error: job.error || null,
      createdAt: job.createdAt,
      finishedAt: job.finishedAt || null,
    });
  } catch (e) {
    return kirimErrDariException(res, e);
  }
};

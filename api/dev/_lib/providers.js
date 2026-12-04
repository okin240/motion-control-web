// api/dev/_lib/providers.js — client langsung Emix / Kie + rotasi pool.
// BUKAN endpoint (folder _lib tidak di-routing Vercel).
//
// Payload dan endpoint SAMA dengan lib/emix.js / lib/kie.js di project
// lama (api.emix.ai/api/v1/client/tasks, api.kie.ai/api/v1/jobs/*).
// Jalur ini TIDAK memakai SML / MetMotion sama sekali.
//
// Rotasi (mirip lib/ndirect.js):
// - Provider digilir Emix <-> Kie (lastUsedProvider di pool.json).
// - Di dalam pool, dipakai key yang paling lama tidak dipakai.
// - Key Emix sekali pakai: begitu submit berhasil, key ditandai used.
//   Key Kie bisa dipakai berulang (berbasis saldo).
// - Kalau submit gagal karena key/saldo (401/402/403), dicoba 1x ke
//   provider satunya lagi.
const { buatError, isAuthAtauKuotaError, MODELS } = require("./common");
const store = require("./store");

const EMIX_BASE = "https://api.emix.ai/api/v1/client";
const KIE_BASE = "https://api.kie.ai/api/v1/jobs";

async function panggil(url, { method = "GET", apiKey = "", body = null } = {}) {
  const headers = {};
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  if (body !== null) headers["Content-Type"] = "application/json";
  const res = await fetch(url, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status >= 400 || (data && data.code && data.code !== 200)) {
    const msg =
      (data && (data.msg || data.message || data.error)) || `HTTP ${res.status}`;
    const e = buatError(res.status, "provider_error", String(msg).slice(0, 300));
    e.responseData = data;
    throw e;
  }
  return data;
}

// ---- Submit ----
async function submitEmix({ apiKey, model, imageUrl, videoUrl, prompt }) {
  const data = await panggil(`${EMIX_BASE}/tasks`, {
    method: "POST",
    apiKey,
    body: {
      model: model.emixModel,
      input: {
        prompt: prompt || "The character performs the movement smoothly, natural motion, high quality",
        input_urls: [imageUrl],
        video_urls: [videoUrl],
        mode: "1080p",
        character_orientation: "video",
      },
    },
  });
  const taskId = data && data.data && data.data.taskId;
  if (!taskId) throw new Error("Respons Emix tidak memuat taskId.");
  return taskId;
}

async function submitKie({ apiKey, model, imageUrl, videoUrl, prompt }) {
  const input = {
    prompt: prompt || "The character performs the movement smoothly, natural motion, high quality",
    input_urls: [imageUrl],
    video_urls: [videoUrl],
    mode: "1080p",
    character_orientation: "video",
  };
  if (model.kieBackgroundSource) input.background_source = model.kieBackgroundSource;
  const data = await panggil(`${KIE_BASE}/createTask`, {
    method: "POST",
    apiKey,
    body: { model: model.kieModel, input },
  });
  const taskId =
    (data && data.data && (data.data.taskId || data.data.task_id || data.data.id)) ||
    (data && (data.taskId || data.task_id || data.id));
  if (!taskId) throw new Error("Respons Kie tidak memuat taskId.");
  return taskId;
}

// ---- Status ----
async function statusEmix(taskId, apiKey) {
  const data = await panggil(`${EMIX_BASE}/tasks?taskId=${encodeURIComponent(taskId)}`, { apiKey });
  return data && data.data ? data.data : data;
}

async function statusKie(taskId, apiKey) {
  const data = await panggil(`${KIE_BASE}/recordInfo?taskId=${encodeURIComponent(taskId)}`, { apiKey });
  return data && data.data ? data.data : data;
}

function ekstrakVideoUrl(data) {
  if (!data) return null;
  let parsed = data.resultJson;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = null;
    }
  }
  if (parsed) {
    if (Array.isArray(parsed.resultUrls) && parsed.resultUrls[0]) return parsed.resultUrls[0];
    if (parsed.video_url) return parsed.video_url;
    if (parsed.output) return parsed.output;
  }
  if (Array.isArray(data.resultUrls) && data.resultUrls[0]) return data.resultUrls[0];
  if (data.video_url) return data.video_url;
  if (data.output) return data.output;
  return null;
}

const SUKSES = ["success", "succeeded", "completed", "done", "first_success"];
const GAGAL = ["fail", "failed", "error", "cancelled", "canceled", "create_task_failed"];

function petakanStatus(provider, data) {
  const state = String((data && (data.state || data.status)) || "").toLowerCase();
  const progress = Number((data && data.progress) || 0);
  if (SUKSES.includes(state)) {
    return { status: "success", progress: 100, videoUrl: ekstrakVideoUrl(data), error: null };
  }
  if (GAGAL.includes(state)) {
    return {
      status: "failed",
      progress,
      videoUrl: null,
      error: String((data && (data.failMsg || data.error || data.msg)) || "Render gagal di provider.").slice(0, 300),
    };
  }
  return { status: "processing", progress, videoUrl: null, error: null };
}

// ---- Rotasi pool ----
function pilihDariPool(pool, provider) {
  const list = (pool[provider] || []).filter((k) => (provider === "emix" ? !k.used : true));
  if (!list.length) return null;
  list.sort((a, b) => (Number(a.lastUsedAt) || 0) - (Number(b.lastUsedAt) || 0));
  return list[0];
}

function ambilKeyBerikutnya(pool) {
  const pertama = pool.lastUsedProvider === "emix" ? "kie" : "emix";
  const kedua = pertama === "emix" ? "kie" : "emix";
  const k1 = pilihDariPool(pool, pertama);
  if (k1) return { provider: pertama, rec: k1 };
  const k2 = pilihDariPool(pool, kedua);
  if (k2) return { provider: kedua, rec: k2 };
  return null;
}

// Submit 1 model ke provider (dengan fallback 1x ke provider lain bila
// gagal karena key/saldo). Mengembalikan { provider, providerTaskId }.
// Pool disimpan kembali oleh pemanggil (tandai used / lastUsedAt).
async function submitDenganRotasi(pool, modelId, { imageUrl, videoUrl, prompt }) {
  const model = MODELS[modelId];
  const picked = ambilKeyBerikutnya(pool);
  if (!picked) {
    throw buatError(503, "pool_kosong", "Pool API Key Emix dan Kie kosong/habis. Tambah key lewat endpoint admin.");
  }
  const submitFn = picked.provider === "emix" ? submitEmix : submitKie;
  const apiKey = store.dekripsiKey(picked.rec.keyEnc);
  try {
    const providerTaskId = await submitFn({ apiKey, model, imageUrl, videoUrl, prompt });
    pool.lastUsedProvider = picked.provider;
    picked.rec.lastUsedAt = Date.now();
    if (picked.provider === "emix") picked.rec.used = true;
    return { provider: picked.provider, providerTaskId, keyEnc: picked.rec.keyEnc };
  } catch (err) {
    if (!isAuthAtauKuotaError(err)) throw err;
    const lain = picked.provider === "emix" ? "kie" : "emix";
    const recLain = pilihDariPool(pool, lain);
    if (!recLain) throw err;
    const submitLain = lain === "emix" ? submitEmix : submitKie;
    const providerTaskId = await submitLain({ apiKey: store.dekripsiKey(recLain.keyEnc), model, imageUrl, videoUrl, prompt });
    pool.lastUsedProvider = lain;
    recLain.lastUsedAt = Date.now();
    if (lain === "emix") recLain.used = true;
    return { provider: lain, providerTaskId, keyEnc: recLain.keyEnc };
  }
}

async function cekStatusProvider(provider, providerTaskId, apiKey) {
  const data = provider === "emix" ? await statusEmix(providerTaskId, apiKey) : await statusKie(providerTaskId, apiKey);
  return petakanStatus(provider, data);
}

// ---- BYOK: pakai key provider milik developer sendiri ----
// Developer menyertakan provider ("emix"|"kie") + providerKey di body
// request. Gateway hanya meneruskan — key TIDAK masuk pool, TIDAK
// ditandai used, TIDAK dirotasi, dan TIDAK ada fallback ke provider lain.
// Key disimpan terenkripsi di record task (seperti key pool) supaya
// polling status tetap bisa jalan; key mentahnya tidak pernah dikembalikan.
// Mengembalikan { provider, providerTaskId, keyEnc } seperti rotasi pool.
async function submitDenganKeySendiri(provider, providerKey, modelId, { imageUrl, videoUrl, prompt }) {
  const model = MODELS[modelId];
  if (provider !== "emix" && provider !== "kie") {
    throw buatError(400, "provider_tidak_dikenal", "provider harus 'emix' atau 'kie'.");
  }
  if (!providerKey || typeof providerKey !== "string") {
    throw buatError(400, "key_kosong", "providerKey wajib diisi untuk mode BYOK.");
  }
  const submitFn = provider === "emix" ? submitEmix : submitKie;
  const providerTaskId = await submitFn({ apiKey: String(providerKey).trim(), model, imageUrl, videoUrl, prompt });
  return { provider, providerTaskId, keyEnc: store.enkripsiKey(String(providerKey).trim()) };
}

module.exports = {
  submitDenganRotasi,
  submitDenganKeySendiri,
  cekStatusProvider,
  ekstrakVideoUrl,
};

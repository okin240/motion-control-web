// api/dev/_lib/store.js — penyimpanan state gateway di Vercel Blob.
// BUKAN endpoint (folder _lib tidak di-routing Vercel).
//
// Serverless itu stateless: tidak ada database lokal dan tidak ada memori
// yang bertahan antar request. Jadi state gateway disimpan sebagai file
// JSON di Blob store milik project ini:
//   gateway/devkeys.json — API key developer (hanya hash sha256, TIDAK
//                          pernah menyimpan key polos)
//   gateway/pool.json    — pool key Emix/Kie + lastUsedProvider (rotasi)
//   gateway/tasks.json   — task gateway (taskId -> provider + taskId provider)
//
// Key provider (Emix/Kie) TIDAK PERNAH disimpan polos: dienkripsi AES-256-GCM
// dengan secret dari env GATEWAY_SECRET sebelum ditulis ke Blob, dan hanya
// server (yang memegang secret itu) yang bisa mendekripsinya. File Blob
// memang bisa diakses lewat URL publik, jadi enkripsi ini wajib — jangan
// pernah menyimpan key provider polos di Blob.
//
// Syarat: Blob store sudah dihubungkan ke project (env BLOB_READ_WRITE_TOKEN
// terpasang otomatis). Tanpa itu semua endpoint gateway menolak dengan
// pesan yang jelas.
const crypto = require("crypto");
const { put, list } = require("@vercel/blob");

const PREFIX = "gateway/";
const FILE_DEVKEYS = PREFIX + "devkeys.json";
const FILE_POOL = PREFIX + "pool.json";
const FILE_TASKS = PREFIX + "tasks.json";

function butuhBlobToken() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    const e = new Error("Blob store belum dihubungkan ke project ini (BLOB_READ_WRITE_TOKEN kosong).");
    e.status = 500;
    e.alasan = "blob_belum_aktif";
    throw e;
  }
}

async function bacaJson(pathname, fallback) {
  butuhBlobToken();
  const { blobs } = await list({ prefix: pathname, limit: 1 });
  const hit = blobs.find((b) => b.pathname === pathname);
  if (!hit) return fallback;
  const res = await fetch(hit.url + (hit.url.includes("?") ? "&" : "?") + "v=" + Date.now());
  if (!res.ok) return fallback;
  try {
    return await res.json();
  } catch {
    return fallback;
  }
}

async function tulisJson(pathname, obj) {
  butuhBlobToken();
  await put(pathname, JSON.stringify(obj), {
    access: "public",
    addRandomSuffix: false,
    cacheControlMaxAge: 0,
  });
}

// ---- Enkripsi key provider (AES-256-GCM, secret dari env GATEWAY_SECRET) ----
function kunciEnkripsi() {
  const secret = process.env.GATEWAY_SECRET;
  if (!secret) {
    const e = new Error("Env GATEWAY_SECRET belum diisi (dibutuhkan untuk menyimpan key provider).");
    e.status = 500;
    e.alasan = "gateway_secret_belum_diisi";
    throw e;
  }
  return crypto.scryptSync(String(secret), "gateway-salt-v1", 32);
}

function enkripsiKey(plain) {
  const key = kunciEnkripsi();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

function dekripsiKey(data) {
  const key = kunciEnkripsi();
  const buf = Buffer.from(String(data), "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

// ---- Dev keys ----
async function muatDevKeys() {
  const o = await bacaJson(FILE_DEVKEYS, {});
  return o && typeof o === "object" && !Array.isArray(o) ? o : {};
}
async function simpanDevKeys(o) {
  await tulisJson(FILE_DEVKEYS, o);
}

// ---- Pool key provider ----
function poolKosong() {
  return { lastUsedProvider: "kie", emix: [], kie: [] };
}
async function muatPool() {
  const o = await bacaJson(FILE_POOL, null);
  if (!o || !Array.isArray(o.emix) || !Array.isArray(o.kie)) return poolKosong();
  return o;
}
async function simpanPool(o) {
  await tulisJson(FILE_POOL, o);
}

// ---- Tasks ----
async function muatTasks() {
  const o = await bacaJson(FILE_TASKS, {});
  return o && typeof o === "object" && !Array.isArray(o) ? o : {};
}
async function simpanTasks(o) {
  await tulisJson(FILE_TASKS, o);
}

module.exports = {
  butuhBlobToken,
  enkripsiKey,
  dekripsiKey,
  muatDevKeys,
  simpanDevKeys,
  muatPool,
  simpanPool,
  muatTasks,
  simpanTasks,
};

// POST /api/dev/v1/admin/keys — kelola gateway (hanya admin web ini).
// Auth: header x-admin-key: <ADMIN_KEY> (env ADMIN_KEY di Vercel —
// JANGAN samakan dengan API key developer atau key Emix/Kie).
// Body: { action, ... }
//   create_dev_key { nama, credit? } -> { apiKey (plain, HANYA sekali!), ... }
//   list_dev_keys {}                 -> daftar key (hash tidak ditampilkan)
//   revoke_dev_key { id }            -> cabut key developer
//   topup_dev_key { id, jumlah }     -> tambah credit key developer
//   add_provider_key { provider: "emix"|"kie", key } -> simpan key provider
//     (dienkripsi sebelum ditulis ke Blob; tidak pernah dikembalikan)
//   list_provider_keys {}            -> jumlah key per provider (tanpa nilai)
const crypto = require("crypto");
const { hashKey, buatApiKey, buatError, kirimErrDariException } = require("../../_lib/common");
const store = require("../../_lib/store");

function cekAdmin(req) {
  const adminKey = process.env.ADMIN_KEY;
  if (!adminKey) throw buatError(500, "admin_key_belum_diisi", "Env ADMIN_KEY belum diisi di Vercel (Settings → Environment Variables).");
  if (String(req.headers["x-admin-key"] || "") !== String(adminKey)) {
    throw buatError(401, "admin_tidak_valid", "x-admin-key tidak valid.");
  }
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ ok: false, alasan: "method_tidak_diizinkan" });
  try {
    cekAdmin(req);
    const b = req.body || {};
    const action = String(b.action || "");

    if (action === "create_dev_key") {
      const keys = await store.muatDevKeys();
      const plain = buatApiKey();
      const id = "dev_" + crypto.randomBytes(6).toString("hex");
      const rec = {
        id,
        nama: String(b.nama || "Developer").slice(0, 80),
        keyHash: hashKey(plain),
        prefix: plain.slice(0, 12) + "...",
        credit: Math.max(0, Number(b.credit) || 0),
        active: true,
        totalUsed: 0,
        createdAt: new Date().toISOString(),
      };
      keys[id] = rec;
      await store.simpanDevKeys(keys);
      // Plain key HANYA dikembalikan sekali di sini — simpan baik-baik.
      return res.json({ ok: true, key: { ...rec, apiKey: plain } });
    }

    if (action === "list_dev_keys") {
      const keys = await store.muatDevKeys();
      return res.json({
        ok: true,
        keys: Object.values(keys).map((k) => ({
          id: k.id,
          nama: k.nama,
          prefix: k.prefix,
          credit: k.credit,
          active: !!k.active,
          totalUsed: k.totalUsed || 0,
          createdAt: k.createdAt,
        })),
      });
    }

    if (action === "revoke_dev_key") {
      const keys = await store.muatDevKeys();
      if (!keys[b.id]) throw buatError(404, "tidak_ditemukan", "Key developer tidak ditemukan.");
      keys[b.id].active = false;
      await store.simpanDevKeys(keys);
      return res.json({ ok: true });
    }

    if (action === "topup_dev_key") {
      const keys = await store.muatDevKeys();
      if (!keys[b.id]) throw buatError(404, "tidak_ditemukan", "Key developer tidak ditemukan.");
      keys[b.id].credit = Math.max(0, (Number(keys[b.id].credit) || 0) + (Number(b.jumlah) || 0));
      await store.simpanDevKeys(keys);
      return res.json({ ok: true, credit: keys[b.id].credit });
    }

    if (action === "add_provider_key") {
      const provider = String(b.provider || "");
      if (provider !== "emix" && provider !== "kie") throw buatError(400, "provider_tidak_dikenal", "provider harus 'emix' atau 'kie'.");
      if (!b.key || typeof b.key !== "string") throw buatError(400, "key_kosong", "key provider wajib diisi.");
      const pool = await store.muatPool();
      pool[provider].push({ keyEnc: store.enkripsiKey(String(b.key).trim()), used: false, lastUsedAt: 0 });
      await store.simpanPool(pool);
      return res.json({ ok: true, provider, jumlah: pool[provider].length });
    }

    if (action === "list_provider_keys") {
      const pool = await store.muatPool();
      return res.json({
        ok: true,
        emix: { total: pool.emix.length, tersedia: pool.emix.filter((k) => !k.used).length },
        kie: { total: pool.kie.length, tersedia: pool.kie.length },
        lastUsedProvider: pool.lastUsedProvider,
      });
    }

    throw buatError(400, "action_tidak_dikenal", "action tidak dikenal.");
  } catch (e) {
    return kirimErrDariException(res, e);
  }
};

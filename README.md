# Backend Vercel — Alat Motion Control

Folder ini adalah project Vercel lengkap untuk halaman alat (`index.html`)
+ 2 serverless function. Deploy folder ini, bukan file HTML-nya saja.

## Isi folder

| File | Fungsi |
|---|---|
| `index.html` | Halaman alat (upload file lokal pakai backend Vercel Blob, section API Gateway) |
| `api/proxy.js` | `GET /api/proxy?health=1` (cek backend + Blob) dan `POST /api/proxy` (teruskan request ke Emix/Kie, supaya tidak kena CORS). Hanya host `api.emix.ai` dan `api.kie.ai` yang diizinkan. |
| `api/blob-upload.js` | `POST /api/blob-upload` — token upload Vercel Blob untuk file lokal (maks. 100 MB). |
| `package.json` | Dependensi `@vercel/blob` 0.27.3 (sama dengan versi client di halaman). |

## Upload file lokal — pakai backend Vercel (proxy + Blob)

File lokal (gambar karakter, video referensi, audio, gambar edit) diunggah
lewat **Vercel Blob** — file tersimpan di storage Vercel sendiri, bukan
host pihak ketiga. Alurnya di `index.html`:

1. Vercel Blob aktif → file diunggah ke Blob, URL publiknya dikirim ke
   Emix / Kie (maks. 100 MB).
2. Provider **Kie** tanpa Blob → upload langsung ke Kie seperti biasa.
3. Provider **Emix** tanpa Blob → generate ditolak dengan peringatan
   "aktifkan Vercel Blob", karena Emix hanya menerima URL publik.

Jadi **Blob wajib diaktifkan** (lihat bawah) supaya upload lokal ke Emix
jalan. uguu.se tidak lagi dipakai di halaman ini.

## Cara deploy (penting: JANGAN pakai Vercel Drop)

Vercel Drop (drag-and-drop file) hanya deploy file statis — function
`api/` tidak akan jalan. Pakai salah satu cara ini:

### A. Vercel CLI (paling cepat)
```bash
npm i -g vercel
cd folder-ini
vercel
```
Ikuti prompt (pilih project `project-0uknz` yang sudah ada, atau buat baru).
Setelah deploy, buka `https://project-0uknz.vercel.app/api/proxy?health=1`
— harus mengembalikan `{"ok":true,"blobEnabled":false}` (false wajar
kalau Blob belum dihubungkan).

### B. Import Git
Push folder ini ke repo Git, lalu di dashboard Vercel: Add New → Project →
import repo tersebut. Root directory = folder ini.

## Mengaktifkan Vercel Blob (wajib)

Supaya upload file lokal ke Emix jalan:

1. Dashboard Vercel → Storage → Create Database → Blob.
2. Pilih project ini saat diminta (atau di project → Settings → Storage →
   Connect Store).
3. Env `BLOB_READ_WRITE_TOKEN` terpasang otomatis → **Redeploy** project.
4. Cek lagi `/api/proxy?health=1` — `blobEnabled` harus jadi `true`.


## API Gateway — web ini sebagai penyambung

Web ini juga menyediakan API gateway sendiri di `https://project-0uknz.vercel.app/api/dev/v1/`
untuk bot / developer lain — seperti SML & MetMotion bagi bot lain — tapi
generate-nya langsung ke Emix / Kie (N Direct, key dirotasi sendiri),
**tanpa SML dan tanpa MetMotion**. Dokumentasi + contoh kodenya ada di
section "API Gateway" di `index.html`.

| Endpoint | Fungsi |
|---|---|
| `GET /api/dev/v1/models` | Daftar model (publik): `kling26npro` 4 credit, `kling30npro` 5 credit |
| `GET /api/dev/v1/credit` | Sisa credit API key (header `Authorization: Bearer <key>`) |
| `POST /api/dev/v1/motion-control` | Buat task — body `{ model, imageUrl, videoUrl, prompt? }`, balasan `202 { taskId, status: "processing", provider, byok }`. **BYOK (opsional):** tambah `provider: "emix"\|"kie"` + `providerKey` (key Emix/Kie milik developer sendiri) — gateway hanya meneruskan, **tanpa potongan credit gateway** (biaya provider ditanggung key mereka); key tidak masuk pool dan tidak dirotasi. Tanpa BYOK = mode pool: credit dipotong 4/5, di-refund kalau submit gagal. |
| `GET /api/dev/v1/tasks/:taskId` | Polling status — `processing / success / failed` + `downloadUrl` |
| `POST /api/dev/v1/admin/keys` | Kelola gateway (hanya admin, header `x-admin-key: <ADMIN_KEY>`) |

State gateway (key developer, pool key Emix/Kie, task) disimpan sebagai
file JSON di Blob store — karena serverless itu stateless. Key provider
disimpan **terenkripsi AES-256-GCM** (secret dari env `GATEWAY_SECRET`),
key developer hanya disimpan hash-nya. File-file itu ada di
`api/dev/_lib/` (bukan endpoint).

### Setup gateway (setelah deploy)

1. Hubungkan **Blob store** ke project (lihat atas) — `BLOB_READ_WRITE_TOKEN`
   terpasang otomatis.
2. Di Vercel → Settings → Environment Variables, isi:
   - `GATEWAY_SECRET` — kalimat rahasia panjang (untuk enkripsi key provider).
   - `ADMIN_KEY` — kalimat rahasia panjang (untuk endpoint admin).
   Lalu **Redeploy**.
3. Daftarkan key provider Emix/Kie (ganti `ADMIN_KEY_KAMU`) — **opsional**,
   hanya untuk mode pool. Kalau semua developer memakai key mereka sendiri
   (BYOK), langkah ini boleh dilewati:
   ```bash
   curl -X POST https://project-0uknz.vercel.app/api/dev/v1/admin/keys \
     -H "x-admin-key: ADMIN_KEY_KAMU" -H "Content-Type: application/json" \
     -d '{"action":"add_provider_key","provider":"emix","key":"KEY_EMIX"}'
   curl -X POST https://project-0uknz.vercel.app/api/dev/v1/admin/keys \
     -H "x-admin-key: ADMIN_KEY_KAMU" -H "Content-Type: application/json" \
     -d '{"action":"add_provider_key","provider":"kie","key":"KEY_KIE"}'
   ```
4. Terbitkan API key untuk developer/bot lain:
   ```bash
   curl -X POST https://project-0uknz.vercel.app/api/dev/v1/admin/keys \
     -H "x-admin-key: ADMIN_KEY_KAMU" -H "Content-Type: application/json" \
     -d '{"action":"create_dev_key","nama":"Bot X","credit":10}'
   ```
   Key `acs_...` yang dikembalikan hanya tampil sekali — berikan ke developer
   tersebut. Tanpa key gateway yang aktif + credit cukup, request ditolak,
   jadi bot lain tidak bisa menghabiskan pool key kamu.

### Tes gateway

```bash
curl https://project-0uknz.vercel.app/api/dev/v1/models
curl https://project-0uknz.vercel.app/api/dev/v1/credit \
  -H "Authorization: Bearer acs_..."
```

## Tes setelah deploy

1. Buka web-nya, pilih provider **Emix AI**, unggah gambar + video lokal,
   klik Generate.
2. Teks loading harus menunjukkan "Mengunggah ... ke Vercel Blob..." —
   peringatan oranye soal Blob tidak boleh muncul lagi.
3. Kalau generate gagal, cek pesan error yang tampil — biasanya API key
   atau URL file yang bermasalah, bukan upload-nya.

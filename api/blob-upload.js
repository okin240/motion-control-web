// api/blob-upload.js — Vercel Serverless Function untuk upload file lokal
// ke Vercel Blob (dipakai halaman index.html lewat @vercel/blob client).
//
// Alur di halaman (uploadFileSmart):
//   file lokal -> POST /api/blob-upload (minta token upload)
//            -> upload langsung dari browser ke Blob (public)
//            -> dapat URL publik -> URL itu dikirim ke Emix / Kie.
// Tanpa endpoint ini, upload file lokal ke Emix tidak bisa jalan dan
// halaman menampilkan peringatan "aktifkan Vercel Blob".
//
// Syarat: di dashboard Vercel, buat Blob store lalu hubungkan ke project
// ini — env BLOB_READ_WRITE_TOKEN akan terpasang otomatis. Tanpa token
// itu, handleUpload akan gagal dan halaman kembali menampilkan peringatan.
// Batas: file maks. 100 MB (sesuai batas client di halaman), tipe yang
// diizinkan hanya gambar / video / audio.
//
// Deploy: file ini harus ikut ter-deploy sebagai function (bukan Drop
// file statis saja). Lihat README.md di folder ini.

const { handleUpload } = require("@vercel/blob/client");

const ALLOWED_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/x-wav",
];

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method tidak diizinkan." });
  }

  try {
    const jsonResponse = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname) => ({
        allowedContentTypes: ALLOWED_CONTENT_TYPES,
        maximumSizeInBytes: 100 * 1024 * 1024, // 100 MB
        tokenPayload: JSON.stringify({ pathname }),
      }),
      onUploadCompleted: async () => {
        // Tidak ada yang perlu dilakukan setelah upload selesai.
      },
    });

    return res.status(200).json(jsonResponse);
  } catch (e) {
    return res.status(400).json({ error: e.message || "Upload ke Vercel Blob gagal." });
  }
};

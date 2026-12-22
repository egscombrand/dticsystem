import { randomUUID } from "node:crypto";
import { UPLOAD_LIMITS } from "@/lib/config/app";
import { checkFileBasics, formatFileSize, getExtension, sanitizeFileName } from "@/lib/files";
import { AppError } from "@/lib/server/errors";
import { assertSameOrigin, errorResponse, json } from "@/lib/server/http";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { buildStagingPath, storage, StorageNotConfiguredError } from "@/lib/server/storage";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Langkah 1 pengajuan berlampiran: siapkan URL unggah langsung ke penyimpanan (browser → Supabase), sehingga dokumen
 * tidak melewati Vercel Function (batas body 4,5 MB). Path ditentukan server di bawah staging/<submissionKey>/ dan
 * diverifikasi ulang (ukuran, magic bytes) saat order dikirim. `mode: "inline"` = driver tidak mendukung unggah langsung
 * (mis. penyimpanan lokal saat pengembangan): klien mengirim berkas bersama formulir seperti sebelumnya.
 */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const limit = rateLimit(`submit-upload:${clientIp(request)}`, 20, 10 * 60 * 1000);
    if (!limit.ok) {
      return json({ error: `Terlalu banyak percobaan unggah. Coba lagi dalam ${Math.ceil(limit.retryAfterSeconds / 60)} menit.` }, 429, {
        "Retry-After": String(limit.retryAfterSeconds),
      });
    }

    let body: { submissionKey?: unknown; files?: unknown };
    try {
      body = await request.json();
    } catch {
      throw new AppError("Format permintaan tidak valid.", 400);
    }
    const key = typeof body.submissionKey === "string" && UUID_RE.test(body.submissionKey) ? body.submissionKey.toLowerCase() : null;
    if (!key) throw new AppError("Sesi formulir tidak valid. Muat ulang halaman.", 422);
    const files = Array.isArray(body.files) ? body.files : [];
    if (files.length === 0) throw new AppError("Tidak ada dokumen untuk diunggah.", 422);
    if (files.length > UPLOAD_LIMITS.maxFiles)
      throw new AppError(`Maksimal ${UPLOAD_LIMITS.maxFiles} dokumen.`, 422, { attachments: `Maksimal ${UPLOAD_LIMITS.maxFiles} dokumen.` });

    const metas = files.map((f) => {
      const name = typeof f?.name === "string" ? sanitizeFileName(f.name) : "";
      const size = typeof f?.size === "number" && Number.isFinite(f.size) ? f.size : -1;
      const problem = !name || size < 0 ? "Data dokumen tidak valid." : checkFileBasics({ name, size });
      if (problem) throw new AppError(problem, 422, { attachments: problem });
      return { ext: getExtension(name), size };
    });
    if (metas.reduce((s, m) => s + m.size, 0) > UPLOAD_LIMITS.maxTotalBytes) {
      const msg = `Total ukuran dokumen maksimal ${formatFileSize(UPLOAD_LIMITS.maxTotalBytes)}.`;
      throw new AppError(msg, 422, { attachments: msg });
    }

    let direct;
    try {
      direct = storage().direct;
    } catch (error) {
      if (!(error instanceof StorageNotConfiguredError)) throw error;
      console.error("[uploads] storage tidak terkonfigurasi:", error.message);
      throw new AppError(
        "Penyimpanan dokumen di server sedang bermasalah. Hubungi tim DTIC, atau kirim tanpa dokumen dan cantumkan tautan Google Drive.",
        503,
      );
    }
    if (!direct) return json({ mode: "inline" });

    const uploads = await Promise.all(
      metas.map(async (m) => {
        const path = buildStagingPath(key, randomUUID(), m.ext);
        return { path, url: await direct.createUploadUrl(path) };
      }),
    );
    return json({ mode: "direct", uploads });
  } catch (error) {
    return errorResponse(error, "POST /api/public/orders/uploads");
  }
}

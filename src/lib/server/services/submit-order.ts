import type { OrderStatus } from "@/lib/status";
import "server-only";
import { randomUUID } from "node:crypto";
import { UPLOAD_LIMITS } from "@/lib/config/app";
import { ALLOWED_FILE_TYPES, checkFileBasics, contentMatchesExtension, formatFileSize, getExtension, sanitizeFileName } from "@/lib/files";
import { AppError, pgConstraint, pgErrorCode } from "@/lib/server/errors";
import { findOrderBySubmissionKey, insertOrder, type NewAttachment } from "@/lib/server/repositories/orders";
import { buildStagingPath, buildStoragePath, storage, StorageNotConfiguredError, type FileStorage } from "@/lib/server/storage";
import { str, toFieldErrors } from "@/lib/validation/common";
import { orderSubmissionSchema } from "@/lib/validation/order";

/** Field yang diterima dari form publik — field lain diabaikan (tidak ada mass assignment). */
const FORM_FIELDS = [
  "submissionKey",
  "requesterName",
  "requesterWhatsapp",
  "brandId",
  "department",
  "designTypeId",
  "designTypeOther",
  "sizePreset",
  "customWidth",
  "customHeight",
  "title",
  "briefDoc",
  "driveUrl",
  "deadline",
  "deadlineTime",
  "priority",
  "teamId",
] as const;

type PreparedFile = { fileName: string; ext: string; mimeType: string; bytes: Uint8Array };

async function prepareFiles(entries: FormDataEntryValue[]): Promise<PreparedFile[]> {
  const files = entries.filter((e): e is File => typeof e !== "string" && e.size > 0);
  if (files.length > UPLOAD_LIMITS.maxFiles)
    throw new AppError(`Maksimal ${UPLOAD_LIMITS.maxFiles} dokumen.`, 422, { attachments: `Maksimal ${UPLOAD_LIMITS.maxFiles} dokumen.` });
  const total = files.reduce((s, f) => s + f.size, 0);
  if (total > UPLOAD_LIMITS.maxTotalBytes) {
    const msg = `Total ukuran dokumen maksimal ${formatFileSize(UPLOAD_LIMITS.maxTotalBytes)}.`;
    throw new AppError(msg, 422, { attachments: msg });
  }
  const out: PreparedFile[] = [];
  for (const file of files) {
    const fileName = sanitizeFileName(file.name);
    const basic = checkFileBasics({ name: fileName, size: file.size });
    if (basic) throw new AppError(basic, 422, { attachments: basic });
    const ext = getExtension(fileName);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!contentMatchesExtension(ext, bytes.subarray(0, 16))) {
      const msg = `Isi file "${fileName}" tidak sesuai dengan formatnya.`;
      throw new AppError(msg, 422, { attachments: msg });
    }
    out.push({ fileName, ext, mimeType: ALLOWED_FILE_TYPES[ext], bytes });
  }
  return out;
}

type StagedFile = { fileName: string; ext: string; mimeType: string; stagingPath: string; size: number };

const STAGED_RE = /^staging\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.([a-z0-9]+)$/;

/**
 * Lampiran yang sudah diunggah langsung oleh browser (lihat /api/public/orders/uploads). Field `uploads` berisi JSON
 * [{ path, name }]. Path WAJIB berada di staging/<submissionKey>/ milik pengajuan ini dan berekstensi sama dengan
 * namanya; ukuran & magic bytes dibaca dari penyimpanan — data dari klien tidak dipercaya.
 */
async function prepareStaged(raw: FormDataEntryValue | null, submissionKey: string, store: FileStorage): Promise<StagedFile[]> {
  let list: unknown;
  try {
    list = JSON.parse(typeof raw === "string" ? raw : "");
  } catch {
    throw new AppError("Data dokumen tidak valid.", 422);
  }
  if (!Array.isArray(list)) throw new AppError("Data dokumen tidak valid.", 422);
  if (list.length > UPLOAD_LIMITS.maxFiles)
    throw new AppError(`Maksimal ${UPLOAD_LIMITS.maxFiles} dokumen.`, 422, { attachments: `Maksimal ${UPLOAD_LIMITS.maxFiles} dokumen.` });
  const direct = store.direct;
  if (!direct) throw new AppError("Unggah langsung tidak tersedia. Muat ulang halaman lalu coba lagi.", 422);

  const seen = new Set<string>();
  const out: StagedFile[] = [];
  for (const item of list) {
    const path = typeof item?.path === "string" ? item.path : "";
    const fileName = sanitizeFileName(typeof item?.name === "string" ? item.name : "");
    const m = STAGED_RE.exec(path);
    const ext = getExtension(fileName);
    if (!m || m[1] !== submissionKey.toLowerCase() || m[3] !== ext || !ALLOWED_FILE_TYPES[ext] || seen.has(path) || path !== buildStagingPath(m[1], m[2], m[3]))
      throw new AppError("Data dokumen tidak valid.", 422);
    seen.add(path);
    const info = await direct.inspect(path, 16);
    if (!info) {
      const msg = `Dokumen "${fileName}" belum terunggah. Silakan kirim ulang.`;
      throw new AppError(msg, 422, { attachments: msg });
    }
    const basic = checkFileBasics({ name: fileName, size: info.size });
    if (basic || info.size === 0) {
      const msg = basic ?? `Dokumen "${fileName}" kosong.`;
      throw new AppError(msg, 422, { attachments: msg });
    }
    if (!contentMatchesExtension(ext, info.head)) {
      const msg = `Isi file "${fileName}" tidak sesuai dengan formatnya.`;
      throw new AppError(msg, 422, { attachments: msg });
    }
    out.push({ fileName, ext, mimeType: ALLOWED_FILE_TYPES[ext], stagingPath: path, size: info.size });
  }
  if (out.reduce((s, f) => s + f.size, 0) > UPLOAD_LIMITS.maxTotalBytes) {
    const msg = `Total ukuran dokumen maksimal ${formatFileSize(UPLOAD_LIMITS.maxTotalBytes)}.`;
    throw new AppError(msg, 422, { attachments: msg });
  }
  return out;
}

export type SubmitResult = {
  id: string;
  orderNumber: string;
  title: string;
  status: OrderStatus;
  /** Timestamp pengajuan (dibuat server/database). */
  createdAt: string;
  deadlineAt: string;
  brandName: string;
  designType: string;
  duplicate: boolean;
  attachmentCount: number;
};

export async function submitOrder(form: FormData, opts: { isTest?: boolean } = {}): Promise<SubmitResult> {
  const raw: Record<string, string | string[]> = {};
  for (const key of FORM_FIELDS) {
    const v = str(form.get(key));
    if (v !== "") raw[key] = v;
  }
  // PIC pilihan pemohon (boleh lebih dari satu). Field lain seperti picId/assigneeIds diabaikan.
  // Keanggotaan tim, status aktif, dan duplikasi divalidasi skema + server.
  const picIds = form.getAll("picIds").filter((v): v is string => typeof v === "string");
  if (picIds.length > 0) raw.picIds = picIds;
  const parsed = orderSubmissionSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError("Periksa kembali isian formulir.", 422, toFieldErrors(parsed.error));
  }
  const input = parsed.data;

  // Pengiriman ganda (klik berulang / retry jaringan) → kembalikan order yang sama. Tidak membuat order baru.
  const existing = await findOrderBySubmissionKey(input.submissionKey);
  if (existing) return { ...existing, duplicate: true };

  const files = await prepareFiles(form.getAll("attachments"));
  const hasStaged = form.has("uploads");
  if (hasStaged && files.length > 0) throw new AppError("Data dokumen tidak valid.", 422);

  const orderId = randomUUID();
  let store: FileStorage | null = null;
  if (files.length > 0 || hasStaged) {
    try {
      store = storage();
    } catch (error) {
      if (!(error instanceof StorageNotConfiguredError)) throw error;
      // Kesalahan konfigurasi server, bukan kesalahan pemohon. Belum ada data yang disimpan.
      console.error("[submitOrder] storage tidak terkonfigurasi:", error.message);
      throw new AppError(
        "Penyimpanan dokumen di server sedang bermasalah, jadi pengajuan belum tersimpan. Hubungi tim DTIC, atau kirim tanpa dokumen dan cantumkan tautan Google Drive.",
        503,
      );
    }
  }
  const staged = hasStaged ? await prepareStaged(form.get("uploads"), input.submissionKey, store!) : [];

  const uploaded: NewAttachment[] = [];
  const cleanup = async () => {
    if (store && uploaded.length > 0) {
      await store.remove(uploaded.map((u) => u.storagePath)).catch((e) => console.error("[submitOrder] cleanup", e));
    }
  };

  try {
    for (const f of files) {
      const storagePath = buildStoragePath(orderId, randomUUID(), f.ext);
      await store!.put(storagePath, f.bytes, f.mimeType);
      uploaded.push({ fileName: f.fileName, storagePath, mimeType: f.mimeType, fileSize: f.bytes.byteLength });
    }
    for (const f of staged) {
      const storagePath = buildStoragePath(orderId, randomUUID(), f.ext);
      await store!.direct!.move(f.stagingPath, storagePath);
      uploaded.push({ fileName: f.fileName, storagePath, mimeType: f.mimeType, fileSize: f.size });
    }
  } catch (error) {
    console.error("[submitOrder] storage", error);
    await cleanup();
    throw new AppError("Dokumen gagal diunggah. Order belum tersimpan, silakan coba lagi.", 502);
  }

  try {
    const created = await insertOrder(orderId, input, uploaded, { isTest: opts.isTest === true });
    return { ...created, duplicate: false, attachmentCount: uploaded.length };
  } catch (error) {
    // Jangan tinggalkan berkas yatim bila penyimpanan database gagal.
    await cleanup();
    if (pgErrorCode(error) === "23505" && pgConstraint(error) === "orders_submission_key_key") {
      const again = await findOrderBySubmissionKey(input.submissionKey);
      if (again) return { ...again, duplicate: true };
    }
    if (pgErrorCode(error) === "23503") {
      throw new AppError("Brand tidak ditemukan.", 422, { brandId: "Brand tidak ditemukan. Pilih brand lain." });
    }
    throw error;
  }
}

import "server-only";
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { DriveApiError, driveClient, ensureResultCategoryFolder, moveResultFileToFolder, uploadResultToDrive } from "@/lib/server/drive";
import { driveResultFileName, type DriveSyncStatus, type ResultCategory } from "@/lib/drive";
import { sql } from "@/lib/server/db";
import { AppError, NotFoundError, pgErrorCode } from "@/lib/server/errors";
import { isDriveActiveForUploads } from "@/lib/server/repositories/drive-settings";
import { primaryAssigneeName } from "@/lib/server/repositories/orders";
import { getExtension } from "@/lib/files";
import { buildStoragePath, storage } from "@/lib/server/storage";

export type ResultFile = {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
  uploaderName: string | null;
  uploadedBy: string | null;
  /** null = tersimpan di storage lokal/Supabase (perilaku lama, tidak berubah). */
  driveSyncStatus: DriveSyncStatus | null;
  driveSyncError: string | null;
  /** Hasil rekonsiliasi PERIODIK (lihat doSync di drive-sync.ts) — beda dari driveSyncStatus (hasil UNGGAHAN). null = belum pernah direkonsiliasi, atau cocok (tidak ada masalah). */
  reconcileStatus: "missing" | "moved_out" | null;
  /** Folder Drive TERKINI file ini (drive_folder_id) — dipakai tautan "Buka folder Drive". null bila bukan file berbasis Drive. */
  driveFolderId: string | null;
  /** Salinan isi file tersimpan di penyimpanan sistem (storage_path) — tetap bisa diunduh walau Drive gagal/terhapus. */
  systemCopy: boolean;
};

export async function listResultFiles(orderId: string): Promise<ResultFile[]> {
  const rows = await sql()<{
    id: string; file_name: string; mime_type: string; file_size: number; created_at: Date; full_name: string | null; uploaded_by: string | null;
    sync_status: DriveSyncStatus | null; sync_error: string | null; reconcile_status: "missing" | "moved_out" | null; drive_folder_id: string | null; system_copy: boolean;
  }[]>`
    select a.id, a.file_name, a.mime_type, a.file_size, a.created_at, u.full_name, a.uploaded_by, a.sync_status, a.sync_error, a.reconcile_status, a.drive_folder_id,
           (a.storage_path is not null) as system_copy
    from order_attachments a left join app_users u on u.id = a.uploaded_by
    where a.order_id = ${orderId} and a.kind = 'result'
    order by a.created_at desc, a.file_name`;
  return rows.map((r) => ({
    id: r.id, fileName: r.file_name, mimeType: r.mime_type, fileSize: Number(r.file_size), uploadedAt: r.created_at.toISOString(),
    uploaderName: r.full_name, uploadedBy: r.uploaded_by, driveSyncStatus: r.sync_status, driveSyncError: r.sync_error,
    reconcileStatus: r.reconcile_status, driveFolderId: r.drive_folder_id, systemCopy: r.system_copy,
  }));
}

const toFile = (r: { id: string; file_name: string; mime_type: string; file_size: number }) => ({ id: r.id, fileName: r.file_name, mimeType: r.mime_type, fileSize: Number(r.file_size) });
type SavedFile = ReturnType<typeof toFile> & { driveSyncStatus: DriveSyncStatus | null };

/** Sewa klaim sinkronisasi Drive (pola sama dengan LEASE_SECONDS worker Telegram): proses yang macet lebih dari ini boleh diklaim ulang. */
const SYNC_LEASE_SECONDS = 120;

type ClaimedRow = {
  id: string;
  order_id: string;
  order_number: string;
  requester_name: string;
  design_type: string;
  title: string;
  created_at: Date;
  file_name: string;
  mime_type: string;
  upload_key: string;
};

const ORDER_CONTEXT_COLUMNS = "o.id as order_id, o.order_number, o.requester_name, o.design_type, o.title, o.created_at";

/**
 * Waktu pengajuan QC PERTAMA kali untuk order ini, atau null bila belum pernah diajukan — acuan tanggal
 * folder arsip Drive (lihat driveResultFolderPath di src/lib/drive.ts). Didefinisikan di sini (bukan impor
 * dari src/lib/server/repositories/qc.ts) karena qc.ts sendiri mengimpor dari modul ini (moveResultFilesToCategory,
 * assertResultFiles/Links) — menghindari impor sirkular antar dua modul.
 */
async function firstQcSubmittedAt(orderId: string): Promise<Date | null> {
  const [r] = await sql()<{ created_at: Date }[]>`
    select created_at from order_workflow_events where order_id = ${orderId} and kind in ('qc_submitted', 'delivery_recorded') order by created_at asc limit 1`;
  return r?.created_at ?? null;
}

/**
 * Klaim baris `id` untuk (coba) disinkronkan ke Drive, atau null bila proses lain yang sedang mengklaim
 * (lihat SYNC_LEASE_SECONDS). 'failed' = percobaan sebelumnya sudah PASTI selesai (gagal) — boleh diklaim
 * ulang kapan saja, retry manual tidak perlu menunggu. 'pending' MUNGKIN masih aktif diproses proses lain
 * (klik ganda, retry bersamaan): sewa singkat (pola sama dengan claimOutboxById untuk Telegram) mencegah
 * dua proses memanggil Drive untuk file yang sama; baris yang benar-benar terputus (proses mati) tetap
 * bisa diklaim ulang setelah sewa habis.
 */
async function claimRowForSync(db: ReturnType<typeof sql>, id: string): Promise<ClaimedRow | null> {
  const claimed = await db<ClaimedRow[]>`
    update order_attachments oa set sync_status = 'pending', sync_error = null, sync_locked_at = now()
    from orders o
    where oa.id = ${id} and o.id = oa.order_id
      and (oa.sync_status = 'failed' or (oa.sync_status = 'pending' and (oa.sync_locked_at is null or oa.sync_locked_at < now() - make_interval(secs => ${SYNC_LEASE_SECONDS}))))
    returning oa.id, ${db.unsafe(ORDER_CONTEXT_COLUMNS)}, oa.file_name, oa.mime_type, oa.upload_key`;
  return claimed[0] ?? null;
}

/**
 * Jalankan upload ke Drive untuk satu baris `order_attachments` yang sudah ada (dibuat dengan
 * sync_status='pending' SEBELUM baris ini dipanggil — lihat saveResultFile). Tidak menahan transaksi
 * database selama memanggil Drive (pola yang sama dengan worker notifikasi Telegram: klaim singkat, proses
 * di luar transaksi, lalu simpan hasil). Idempoten: uploadKey dipakai sebagai kunci idempotensi di Drive,
 * jadi dipanggil ulang untuk baris 'pending'/'failed' yang sama tidak pernah menggandakan file di Drive.
 *
 * File BARU selalu masuk kategori "proses_pengerjaan" (draf) — baru dipindahkan ke Hasil Awal/Revisi/Final
 * saat benar-benar dirujuk oleh aksi alur QC yang sudah ada (lihat moveResultFilesToCategory, dipanggil
 * dari src/lib/server/repositories/qc.ts), karena pada saat unggah sistem belum tahu file ini akan dipakai
 * untuk apa — itu baru diketahui saat PIC menekan "Ajukan QC".
 */
/** Folder draf (02_Proses_Pengerjaan) dan nama file Drive untuk satu baris hasil — dipakai unggah lewat server maupun langsung. */
async function draftDriveTarget(row: Pick<ClaimedRow, "order_id" | "order_number" | "requester_name" | "design_type" | "title" | "file_name">): Promise<{ folderId: string; driveFileName: string }> {
  const priorCount = (await sql()<{ c: number }[]>`select count(*)::int as c from order_attachments where order_id = ${row.order_id} and kind = 'result'`)[0]?.c ?? 0;
  const version = Math.max(1, priorCount);
  const picName = await primaryAssigneeName(row.order_id);
  const submittedAt = (await firstQcSubmittedAt(row.order_id)) ?? new Date();
  const folderId = await ensureResultCategoryFolder({ picName, submittedAt, requesterName: row.requester_name, orderNumber: row.order_number, orderTitle: row.title, category: "proses_pengerjaan" });
  const driveFileName = driveResultFileName({
    orderNumber: row.order_number,
    requesterName: row.requester_name,
    picName,
    designType: row.design_type,
    category: "proses_pengerjaan",
    version,
    uploadedAt: new Date(),
    ext: getExtension(row.file_name) || "bin",
  });
  return { folderId, driveFileName };
}

async function syncRowToDrive(row: ClaimedRow, bytes: Uint8Array, opts: { throwOnFail?: boolean } = {}): Promise<SavedFile> {
  try {
    const { folderId, driveFileName } = await draftDriveTarget(row);
    const { file } = await uploadResultToDrive({ folderId, fileName: driveFileName, mimeType: row.mime_type, bytes, idempotencyKey: row.upload_key });
    const [updated] = await sql()<{ id: string; file_name: string; mime_type: string; file_size: number }[]>`
      update order_attachments
      set drive_file_id = ${file.id}, drive_folder_id = ${folderId}, drive_web_view_link = ${file.webViewLink}, file_size = ${bytes.byteLength},
          sync_status = 'synced', sync_error = null, synced_at = now()
      where id = ${row.id}
      returning id, file_name, mime_type, file_size`;
    return { ...toFile(updated), driveSyncStatus: "synced" };
  } catch (error) {
    const message = error instanceof DriveApiError ? error.message : "Tidak dapat menghubungi Google Drive.";
    console.error("[results] sinkronisasi Drive gagal:", error instanceof Error ? error.message : "error");
    await sql()`update order_attachments set sync_status = 'failed', sync_error = ${message}, sync_locked_at = null where id = ${row.id}`;
    // File sudah aman di penyimpanan sistem → unggahan TIDAK gagal; hanya salinan Drive yang perlu dicoba lagi.
    if (opts.throwOnFail === false) {
      const [cur] = await sql()<{ id: string; file_name: string; mime_type: string; file_size: number }[]>`select id, file_name, mime_type, file_size from order_attachments where id = ${row.id}`;
      return { ...toFile(cur), driveSyncStatus: "failed" };
    }
    throw new AppError(`File belum tersimpan di Google Drive: ${message} Coba lagi.`, 503);
  }
}

/**
 * Pindahkan file hasil yang sudah tersinkron ke kategori folder lain saat statusnya berubah lewat aksi alur
 * QC yang SUDAH ADA — dipanggil dari src/lib/server/repositories/qc.ts setelah submit_qc/approve_qc/complete
 * berhasil tersimpan. Kegagalan di sini TIDAK membatalkan aksi QC yang sudah tersimpan (Drive adalah sistem
 * kedua yang terpisah dari database — lihat catatan "tidak ada transaksi atomik lintas layanan" di bawah):
 * file tetap bisa diakses di folder lama, hanya belum terorganisasi ulang; dicatat ke log untuk investigasi.
 */
export async function moveResultFilesToCategory(orderId: string, fileIds: string[], category: ResultCategory, revisionNumber?: number): Promise<void> {
  if (fileIds.length === 0) return;
  if (!(await isDriveActiveForUploads())) return;
  const db = sql();
  const rows = await db<{ id: string; drive_file_id: string | null; drive_folder_id: string | null; file_name: string; mime_type: string; version: number }[]>`
    select id, drive_file_id, drive_folder_id, file_name, mime_type,
           row_number() over (order by created_at) as version
    from order_attachments
    where order_id = ${orderId} and kind = 'result' and sync_status in ('synced', 'pending', 'failed')`;
  const driveRows = rows.filter((r): r is typeof r & { drive_file_id: string; drive_folder_id: string } => fileIds.includes(r.id) && Boolean(r.drive_file_id && r.drive_folder_id));
  if (driveRows.length === 0) return;
  try {
    const [order] = await db<{ order_number: string; requester_name: string; design_type: string; title: string }[]>`
      select order_number, requester_name, design_type, title from orders where id = ${orderId}`;
    if (!order) return;
    const picName = await primaryAssigneeName(orderId);
    // Pada titik ini pengajuan QC yang memicu pemindahan ini sudah tercatat di transaksi yang sama
    // (applyWorkflowAction menyimpan peristiwa qc_submitted sebelum memanggil fungsi ini), jadi
    // firstQcSubmittedAt selalu mengembalikan nilai — tidak pernah null di jalur ini.
    const submittedAt = (await firstQcSubmittedAt(orderId)) ?? new Date();
    const toFolderId = await ensureResultCategoryFolder({ picName, submittedAt, requesterName: order.requester_name, orderNumber: order.order_number, orderTitle: order.title, category });
    const now = new Date();
    for (const r of driveRows) {
      const newName = driveResultFileName({
        orderNumber: order.order_number,
        requesterName: order.requester_name,
        picName,
        designType: order.design_type,
        category,
        revisionNumber,
        version: r.version,
        uploadedAt: now,
        ext: getExtension(r.file_name) || "bin",
      });
      if (r.drive_folder_id === toFolderId) continue;
      await moveResultFileToFolder(r.drive_file_id, r.drive_folder_id, toFolderId, newName);
      await db`update order_attachments set drive_folder_id = ${toFolderId} where id = ${r.id}`;
    }
  } catch (error) {
    console.error("[results] pindah folder kategori Drive gagal:", error instanceof Error ? error.message : "error");
  }
}

/**
 * Simpan satu file hasil. uploadKey dari klien (per file) membuat upload ulang setelah timeout tidak
 * menggandakan file: bila kunci sudah tersimpan DAN sudah selesai (local/Supabase, atau Drive berstatus
 * 'synced'), baris yang ada dikembalikan dan berkas baru tidak ditulis. Bila kunci sudah ada tapi Drive
 * masih 'pending'/'failed' (percobaan sebelumnya terputus/timeout/gagal), baris yang sama dicoba ulang
 * alih-alih membuat baris baru — dan karena Drive sendiri dicari dulu lewat idempotencyKey sebelum
 * mengunggah, percobaan ulang ini tidak pernah menggandakan file walau Drive ternyata SUDAH menerima file
 * pada percobaan sebelumnya (kegagalan hanya terjadi saat menyimpan metadata).
 */
export async function saveResultFile(
  orderId: string,
  file: { uploadKey: string; fileName: string; ext: string; mimeType: string; bytes: Uint8Array },
  actorUserId: string,
): Promise<{ file: SavedFile; duplicate: boolean }> {
  const db = sql();
  const find = async () =>
    (await db<{ id: string; file_name: string; mime_type: string; file_size: number; sync_status: DriveSyncStatus | null; order_number: string | null; upload_key: string; storage_path: string | null }[]>`
      select oa.id, oa.file_name, oa.mime_type, oa.file_size, oa.sync_status, o.order_number, oa.upload_key, oa.storage_path
      from order_attachments oa join orders o on o.id = oa.order_id
      where oa.order_id = ${orderId} and oa.upload_key = ${file.uploadKey}`)[0];
  const existing = await find();
  // Sudah tersimpan: di storage saja (tanpa Drive), sudah tersinkron, ATAU punya salinan sistem (Drive menyusul lewat retry).
  if (existing && (existing.sync_status === null || existing.sync_status === "synced" || existing.storage_path)) {
    return { file: { ...toFile(existing), driveSyncStatus: existing.sync_status }, duplicate: true };
  }

  // Pembagian penyimpanan menurut ukuran (keputusan pengguna): file yang lewat server (kecil, sampai batas sistem)
  // disimpan HANYA di penyimpanan sistem (Supabase) — tidak disalin ke Google Drive. File besar diunggah langsung
  // ke Google Drive (lihat startDirectDriveUpload). Keduanya tetap tercatat lengkap di database.
  const storagePath = buildStoragePath(orderId, randomUUID(), file.ext);
  await storage().put(storagePath, file.bytes, file.mimeType);
  try {
    const [row] = await db<{ id: string; file_name: string; mime_type: string; file_size: number }[]>`
      insert into order_attachments (order_id, file_name, storage_path, mime_type, file_size, kind, uploaded_by, upload_key)
      values (${orderId}, ${file.fileName}, ${storagePath}, ${file.mimeType}, ${file.bytes.byteLength}, 'result', ${actorUserId}, ${file.uploadKey})
      returning id, file_name, mime_type, file_size`;
    return { file: { ...toFile(row), driveSyncStatus: null }, duplicate: false };
  } catch (error) {
    await storage().remove([storagePath]).catch(() => {});
    if (pgErrorCode(error) === "23505") {
      const again = await find();
      if (again) return { file: { ...toFile(again), driveSyncStatus: again.sync_status }, duplicate: true };
    }
    throw error;
  }
}

/**
 * Coba lagi sinkronisasi Drive untuk file yang gagal/terputus sebelumnya. Byte file TIDAK disimpan di
 * server antar-permintaan (percobaan pertama yang gagal tidak meninggalkan apa pun untuk dipakai ulang),
 * sehingga retry dari daftar "File hasil" (bukan dari dialog unggah yang masih punya berkasnya di memori
 * peramban) perlu pengguna memilih berkas itu lagi — tombol Coba Lagi di UI meminta ini secara eksplisit.
 * Idempoten lewat kunci upload_key BARIS INI (bukan kunci baru), sama seperti alur unggah pertama.
 */
export async function retryResultSync(orderId: string, fileId: string, bytes?: Uint8Array): Promise<{ file: SavedFile; duplicate: boolean }> {
  if (!(await isDriveActiveForUploads())) throw new AppError("Integrasi Google Drive sedang nonaktif.", 503);
  const db = sql();
  const [current] = await db<{ sync_status: DriveSyncStatus | null; uploaded_by: string | null; storage_path: string | null }[]>`
    select sync_status, uploaded_by, storage_path from order_attachments where id = ${fileId} and order_id = ${orderId} and kind = 'result'`;
  if (!current) throw new NotFoundError("File hasil tidak ditemukan.");
  if (current.sync_status === "synced") return { file: { ...(await listOneForRetry(orderId, fileId)), driveSyncStatus: "synced" }, duplicate: true };
  if (current.sync_status === null) throw new AppError("File ini tidak memakai Google Drive.", 422);

  // Tanpa berkas dari pengguna: pakai salinan sistem (tidak perlu memilih file lagi).
  let data = bytes;
  if (!data) {
    if (!current.storage_path) throw new AppError("Pilih file yang sama lagi untuk mengunggah ulang ke Google Drive.", 422, { file: "Pilih file hasil." });
    const body = await storage().get(current.storage_path);
    if (!body) throw new AppError("Salinan sistem file ini tidak ditemukan. Pilih file yang sama lagi.", 422, { file: "Pilih file hasil." });
    data = new Uint8Array(await new Response(body as BodyInit).arrayBuffer());
  }
  const claimed = await claimRowForSync(db, fileId);
  if (!claimed) {
    const again = await listOneForRetry(orderId, fileId);
    return { file: { ...again, driveSyncStatus: "pending" }, duplicate: true };
  }
  return { file: await syncRowToDrive(claimed, data), duplicate: false };
}

async function listOneForRetry(orderId: string, fileId: string) {
  const [row] = await sql()<{ id: string; file_name: string; mime_type: string; file_size: number }[]>`
    select id, file_name, mime_type, file_size from order_attachments where id = ${fileId} and order_id = ${orderId}`;
  return toFile(row);
}

/** Hapus file hasil yang masih draf (belum dirujuk pengajuan/pengiriman/penyelesaian). Riwayat lain tidak disentuh. */
export async function deleteDraftResult(orderId: string, fileId: string, actor: { userId: string; isSuperAdmin: boolean }) {
  const path = await sql().begin(async (tx) => {
    const [f] = await tx<{ storage_path: string | null; uploaded_by: string | null }[]>`
      select storage_path, uploaded_by from order_attachments where id = ${fileId} and order_id = ${orderId} and kind = 'result' for update`;
    if (!f) throw new NotFoundError("File hasil tidak ditemukan.");
    if (!actor.isSuperAdmin && f.uploaded_by !== actor.userId) throw new AppError("Hanya pengunggah yang dapat menghapus file draf ini.", 403);
    const used = await tx`select 1 from order_workflow_events where order_id = ${orderId} and detail->'resultFileIds' ? ${fileId} limit 1`;
    if (used.length > 0) throw new AppError("File ini sudah diserahkan dan tercatat di riwayat, sehingga tidak dapat dihapus.", 409);
    await tx`delete from order_attachments where id = ${fileId}`;
    return f.storage_path;
  });
  // Baris berbasis Drive (storage_path null) sengaja TIDAK dihapus dari Drive: file hasil adalah dokumen
  // kerja, bukan sesuatu yang aman dihapus otomatis hanya karena baris draf di DB dihapus.
  if (path) await storage().remove([path]).catch((e) => console.error("[results] hapus berkas", e instanceof Error ? e.message : "error"));
}

export type ResultLink = { id: string; url: string; title: string; description: string | null; createdByName: string | null; createdBy: string | null; createdAt: string };

export async function listResultLinks(orderId: string): Promise<ResultLink[]> {
  const rows = await sql()<{ id: string; url: string; title: string; description: string | null; created_by: string | null; full_name: string | null; created_at: Date }[]>`
    select l.id, l.url, l.title, l.description, l.created_by, u.full_name, l.created_at
    from order_result_links l left join app_users u on u.id = l.created_by
    where l.order_id = ${orderId}
    order by l.created_at desc`;
  return rows.map((r) => ({ id: r.id, url: r.url, title: r.title, description: r.description, createdBy: r.created_by, createdByName: r.full_name, createdAt: r.created_at.toISOString() }));
}

export async function addResultLink(orderId: string, input: { url: string; title: string; description: string | null }, actorUserId: string): Promise<ResultLink> {
  const [row] = await sql()<{ id: string; url: string; title: string; description: string | null; created_at: Date }[]>`
    insert into order_result_links (order_id, url, title, description, created_by)
    values (${orderId}, ${input.url}, ${input.title}, ${input.description}, ${actorUserId})
    returning id, url, title, description, created_at`;
  const [actor] = await sql()<{ full_name: string }[]>`select full_name from app_users where id = ${actorUserId}`;
  return { id: row.id, url: row.url, title: row.title, description: row.description, createdBy: actorUserId, createdByName: actor?.full_name ?? null, createdAt: row.created_at.toISOString() };
}

/** Hapus link hasil — hanya pembuatnya atau Super Admin, dan hanya selama belum dirujuk oleh riwayat pengajuan (sama seperti file draf). */
export async function deleteResultLink(orderId: string, linkId: string, actor: { userId: string; isSuperAdmin: boolean }): Promise<void> {
  const [l] = await sql()<{ created_by: string | null }[]>`select created_by from order_result_links where id = ${linkId} and order_id = ${orderId}`;
  if (!l) throw new NotFoundError("Link hasil tidak ditemukan.");
  if (!actor.isSuperAdmin && l.created_by !== actor.userId) throw new AppError("Hanya yang menambahkan link ini yang dapat menghapusnya.", 403);
  const used = await sql()`select 1 from order_workflow_events where order_id = ${orderId} and detail->'resultLinkIds' ? ${linkId} limit 1`;
  if (used.length > 0) throw new AppError("Link ini sudah diserahkan dan tercatat di riwayat, sehingga tidak dapat dihapus.", 409);
  await sql()`delete from order_result_links where id = ${linkId}`;
}

/** Pastikan semua ID adalah link hasil milik order ini (dipakai di dalam transaksi aksi, sama seperti assertResultFiles). */
export async function assertResultLinks(tx: postgres.TransactionSql, orderId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const unique = [...new Set(ids)];
  const rows = await tx<{ id: string }[]>`select id from order_result_links where order_id = ${orderId} and id in ${tx(unique)}`;
  if (rows.length !== unique.length) throw new AppError("Sebagian link hasil tidak ditemukan pada pekerjaan ini. Muat ulang halaman lalu coba lagi.", 422, { resultLinkIds: "Link hasil tidak valid." });
}

/** Pastikan semua ID adalah file hasil milik order ini (dipakai di dalam transaksi aksi). */
export async function assertResultFiles(tx: postgres.TransactionSql, orderId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const unique = [...new Set(ids)];
  // reconcile_status = 'missing' = terbukti hilang dari Drive saat rekonsiliasi (lihat doSync di
  // drive-sync.ts) — tidak boleh dipakai KECUALI masih punya salinan sistem. Pesan TETAP yang sudah ada
  // (operasional, bukan istilah Drive/rekonsiliasi).
  const rows = await tx<{ id: string }[]>`
    select id from order_attachments
    where order_id = ${orderId} and kind = 'result' and id in ${tx(unique)}
      -- Isi file harus benar-benar ada: salinan sistem, ATAU file Drive yang tidak terbukti hilang. Unggahan
      -- langsung yang belum selesai (tanpa keduanya) tidak bisa dipakai.
      and (storage_path is not null or (drive_file_id is not null and reconcile_status is distinct from 'missing'))`;
  if (rows.length !== unique.length) throw new AppError("Sebagian file hasil tidak ditemukan pada pekerjaan ini. Muat ulang halaman lalu coba lagi.", 422, { resultFileIds: "File hasil tidak valid." });
}

// ---------------------------------------------------------------------------------------------------------
// Unggah LANGSUNG ke Google Drive (file besar). Isi file tidak melewati server aplikasi: server hanya membuka
// sesi resumable di folder draf pekerjaan, lalu memverifikasi hasilnya (kepemilikan lewat appProperties,
// ukuran, dan format dari byte awal) sebelum mencatatnya. Tidak ada salinan sistem untuk jalur ini.
// ---------------------------------------------------------------------------------------------------------

export async function startDirectDriveUpload(
  orderId: string,
  input: { uploadKey: string; fileName: string; mimeType: string; size: number; origin: string },
  actorUserId: string,
): Promise<{ fileId: string; sessionUrl: string }> {
  if (!(await isDriveActiveForUploads())) throw new AppError("Unggah file besar langsung ke Google Drive memerlukan integrasi Drive yang aktif. Gunakan \"Link hasil\" untuk file besar.", 409);
  const db = sql();
  const [order] = await db<{ order_number: string; requester_name: string; design_type: string; title: string; created_at: Date }[]>`
    select order_number, requester_name, design_type, title, created_at from orders where id = ${orderId}`;
  if (!order) throw new NotFoundError("Order tidak ditemukan.");
  const [existing] = await db<{ id: string; drive_file_id: string | null; storage_path: string | null }[]>`
    select id, drive_file_id, storage_path from order_attachments where order_id = ${orderId} and upload_key = ${input.uploadKey}`;
  if (existing && (existing.drive_file_id || existing.storage_path)) throw new AppError("File ini sudah tersimpan.", 409);
  let rowId = existing?.id;
  if (!rowId) {
    try {
      const [row] = await db<{ id: string }[]>`
        insert into order_attachments (order_id, file_name, mime_type, file_size, kind, uploaded_by, upload_key, sync_status)
        values (${orderId}, ${input.fileName}, ${input.mimeType}, ${input.size}, 'result', ${actorUserId}, ${input.uploadKey}, 'pending')
        returning id`;
      rowId = row.id;
    } catch (error) {
      if (pgErrorCode(error) === "23505") return startDirectDriveUpload(orderId, input, actorUserId);
      throw error;
    }
  }
  try {
    const { folderId, driveFileName } = await draftDriveTarget({ order_id: orderId, order_number: order.order_number, requester_name: order.requester_name, design_type: order.design_type, title: order.title, file_name: input.fileName });
    const client = await driveClient();
    const sessionUrl = await client.createResumableSession({ folderId, fileName: driveFileName, mimeType: input.mimeType, size: input.size, idempotencyKey: input.uploadKey, origin: input.origin });
    await db`update order_attachments set drive_folder_id = ${folderId}, sync_error = null where id = ${rowId}`;
    return { fileId: rowId, sessionUrl };
  } catch (error) {
    const message = error instanceof DriveApiError ? error.message : "Tidak dapat menghubungi Google Drive.";
    await db`update order_attachments set sync_status = 'failed', sync_error = ${message} where id = ${rowId}`;
    throw new AppError(`Belum bisa mengunggah ke Google Drive: ${message}`, 503);
  }
}

export async function completeDirectDriveUpload(
  orderId: string,
  fileId: string,
  driveFileId: string,
  check: { maxBytes: number; contentMatches: (ext: string, head: Uint8Array) => boolean },
): Promise<SavedFile> {
  const db = sql();
  const [row] = await db<{ id: string; file_name: string; upload_key: string; drive_file_id: string | null; storage_path: string | null; drive_folder_id: string | null }[]>`
    select id, file_name, upload_key, drive_file_id, storage_path, drive_folder_id from order_attachments
    where id = ${fileId} and order_id = ${orderId} and kind = 'result'`;
  if (!row || row.storage_path) throw new NotFoundError("File hasil tidak ditemukan.");
  if (row.drive_file_id === driveFileId) {
    const [cur] = await db<{ id: string; file_name: string; mime_type: string; file_size: number }[]>`select id, file_name, mime_type, file_size from order_attachments where id = ${fileId}`;
    return { ...toFile(cur), driveSyncStatus: "synced" };
  }
  const client = await driveClient();
  const meta = await client.getUploadedFile(driveFileId);
  // Kepemilikan: file harus membawa kunci unggah baris INI (diset server saat membuka sesi) — mencegah klien
  // "mengklaim" file Drive lain yang kebetulan diketahui ID-nya.
  if (!meta || meta.appProperties.idempotencyKey !== row.upload_key) throw new AppError("File di Google Drive tidak cocok dengan unggahan ini.", 422);
  const reject = async (msg: string) => {
    await client.deleteFile(driveFileId).catch(() => {});
    await db`delete from order_attachments where id = ${fileId}`;
    throw new AppError(msg, 422, { file: msg });
  };
  if (meta.size <= 0) await reject(`File "${row.file_name}" kosong.`);
  if (meta.size > check.maxBytes) await reject(`File "${row.file_name}" melebihi batas unggah langsung ke Google Drive.`);
  const head = await client.readFileHead(driveFileId, 1024);
  if (!check.contentMatches(getExtension(row.file_name), head)) await reject(`Isi file "${row.file_name}" tidak sesuai dengan formatnya.`);
  const [updated] = await db<{ id: string; file_name: string; mime_type: string; file_size: number }[]>`
    update order_attachments
    set drive_file_id = ${meta.id}, drive_folder_id = ${meta.parents[0] ?? row.drive_folder_id}, drive_web_view_link = ${meta.webViewLink}, file_size = ${meta.size},
        sync_status = 'synced', sync_error = null, synced_at = now()
    where id = ${fileId}
    returning id, file_name, mime_type, file_size`;
  return { ...toFile(updated), driveSyncStatus: "synced" };
}

const PROBE_TIMEOUT_MS = 15_000;

/** Baca beberapa byte awal satu file hasil dari penyimpanannya. true = isinya benar-benar bisa dibuka. */
async function probeResultFile(r: { storage_path: string | null; drive_file_id: string | null }): Promise<boolean> {
  if (r.storage_path) {
    const stream = await storage().get(r.storage_path).catch(() => null);
    if (stream) {
      const reader = stream.getReader();
      try {
        // Aliran bisa diawali potongan KOSONG (fetch di dalam Next.js) — baca sampai ada isi atau aliran berakhir.
        for (;;) {
          const { value, done } = await reader.read();
          if (value && value.byteLength > 0) return true;
          if (done) break;
        }
      } finally {
        // TIDAK ditunggu: membatalkan body fetch di dalam Next.js bisa menggantung sampai batas waktu — temuan uji
        // langsung (file sehat di Supabase dianggap "tidak bisa dibuka" karena menunggu cancel). Cukup lepaskan.
        void reader.cancel().catch(() => {});
      }
    }
  }
  if (r.drive_file_id) {
    const head = await (await driveClient()).readFileHead(r.drive_file_id, 16);
    return head.byteLength > 0;
  }
  return false;
}

/**
 * Pastikan SETIAP file yang akan diserahkan benar-benar bisa dibuka dari penyimpanannya — bukan sekadar tercatat
 * di database (kasus nyata DTIC-2026-00036: file tercatat tetapi isinya tidak pernah tersimpan, pemohon menerima
 * tautan kosong). Dijalankan SEBELUM pengiriman/pengajuan dicatat dan sebelum WhatsApp dibuka. Id yang bukan milik
 * order ini dibiarkan untuk ditolak assertResultFiles di dalam transaksi.
 */
export async function verifyResultFilesReadable(orderId: string, ids: string[]): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  const rows = await sql()<{ id: string; file_name: string; storage_path: string | null; drive_file_id: string | null }[]>`
    select id, file_name, storage_path, drive_file_id from order_attachments
    where order_id = ${orderId} and kind = 'result' and id in ${sql()(unique)}`;
  const failed: string[] = [];
  await Promise.all(
    rows.map(async (r) => {
      const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), PROBE_TIMEOUT_MS));
      const ok = await Promise.race([probeResultFile(r).catch(() => false), timeout]);
      if (!ok) failed.push(r.file_name);
    }),
  );
  if (failed.length > 0) {
    throw new AppError(
      `File berikut tidak bisa dibuka dari penyimpanan: ${failed.join(", ")}. Hapus lalu unggah ulang sebelum mengirim — pemohon tidak akan bisa membukanya.`,
      422,
      { resultFileIds: "Sebagian file tidak bisa dibuka." },
    );
  }
}

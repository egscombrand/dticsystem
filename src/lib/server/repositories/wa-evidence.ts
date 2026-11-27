import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "@/lib/server/db";
import { pgErrorCode } from "@/lib/server/errors";
import { buildStoragePath, storage } from "@/lib/server/storage";

/** Screenshot balasan WhatsApp pemohon (Alur Koreksi via WA). Tersimpan di penyimpanan sistem saja. */
export type WaEvidence = { id: string; fileName: string; mimeType: string; fileSize: number; createdAt: string };

export const WA_EVIDENCE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
export const WA_EVIDENCE_MAX_BYTES = 4 * 1024 * 1024;

/** Simpan satu screenshot. Idempoten lewat uploadKey (klik ganda / retry tidak menggandakan). */
export async function saveWaEvidence(orderId: string, file: { uploadKey: string; fileName: string; ext: string; mimeType: string; bytes: Uint8Array }, actorUserId: string): Promise<{ file: WaEvidence; duplicate: boolean }> {
  const db = sql();
  const find = async () =>
    (await db<{ id: string; file_name: string; mime_type: string; file_size: number; created_at: Date }[]>`
      select id, file_name, mime_type, file_size, created_at from order_attachments
      where order_id = ${orderId} and upload_key = ${file.uploadKey} and kind = 'wa_evidence'`)[0];
  const map = (r: { id: string; file_name: string; mime_type: string; file_size: number; created_at: Date }): WaEvidence => ({ id: r.id, fileName: r.file_name, mimeType: r.mime_type, fileSize: Number(r.file_size), createdAt: r.created_at.toISOString() });
  const existing = await find();
  if (existing) return { file: map(existing), duplicate: true };
  const path = buildStoragePath(orderId, randomUUID(), file.ext);
  await storage().put(path, file.bytes, file.mimeType);
  try {
    const [row] = await db<{ id: string; file_name: string; mime_type: string; file_size: number; created_at: Date }[]>`
      insert into order_attachments (order_id, file_name, storage_path, mime_type, file_size, kind, uploaded_by, upload_key)
      values (${orderId}, ${file.fileName}, ${path}, ${file.mimeType}, ${file.bytes.byteLength}, 'wa_evidence', ${actorUserId}, ${file.uploadKey})
      returning id, file_name, mime_type, file_size, created_at`;
    return { file: map(row), duplicate: false };
  } catch (error) {
    await storage().remove([path]).catch(() => {});
    if (pgErrorCode(error) === "23505") {
      const again = await find();
      if (again) return { file: map(again), duplicate: true };
    }
    throw error;
  }
}

export async function listWaEvidence(orderId: string): Promise<WaEvidence[]> {
  const rows = await sql()<{ id: string; file_name: string; mime_type: string; file_size: number; created_at: Date }[]>`
    select id, file_name, mime_type, file_size, created_at from order_attachments
    where order_id = ${orderId} and kind = 'wa_evidence' order by created_at asc`;
  return rows.map((r) => ({ id: r.id, fileName: r.file_name, mimeType: r.mime_type, fileSize: Number(r.file_size), createdAt: r.created_at.toISOString() }));
}

import { authorize, canAccessOrder } from "@/lib/server/auth";
import { getExtension, resultContentMatches, sanitizeFileName } from "@/lib/files";
import { sql } from "@/lib/server/db";
import { AppError, NotFoundError } from "@/lib/server/errors";
import { assertSameOrigin, assertUuid, errorResponse, json, UUID_RE } from "@/lib/server/http";
import { saveWaEvidence, WA_EVIDENCE_MAX_BYTES, WA_EVIDENCE_TYPES } from "@/lib/server/repositories/wa-evidence";
import { StorageNotConfiguredError } from "@/lib/server/storage";
import { isFinishedStatus, type OrderStatus } from "@/lib/status";

/**
 * Unggah SATU screenshot balasan WhatsApp pemohon (multipart: file, uploadKey) sebagai bukti saat PIC mencatat
 * balasan. Hanya PIC pekerjaan ini atau Super Admin, selama pekerjaan belum selesai. Hanya gambar (PNG/JPG/WEBP,
 * maks. 4 MB) dan isinya diperiksa. Screenshot baru terhubung ke catatan balasan saat PIC menyimpannya.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/internal/orders/[id]/wa-evidence">) {
  const auth = await authorize(request, "orders.workflow");
  if (!auth.ok) return auth.response;
  try {
    assertSameOrigin(request, { requireCustomHeader: true });
    const { id } = await ctx.params;
    assertUuid(id, "Order");
    const s = auth.session;
    if (!(await canAccessOrder(s, id))) throw new NotFoundError("Order tidak ditemukan.");
    const [o] = await sql()<{ status: OrderStatus; is_pic: boolean }[]>`
      select o.status, exists(select 1 from order_assignments a where a.order_id = o.id and a.member_id = ${s.memberId ?? null}) as is_pic
      from orders o where o.id = ${id}`;
    if (!o) throw new NotFoundError("Order tidak ditemukan.");
    if (!(s.role === "super_admin" || (s.role === "staff" && o.is_pic))) throw new AppError("Hanya PIC pekerjaan ini yang dapat mencatat balasan pemohon.", 403);
    if (isFinishedStatus(o.status)) throw new AppError("Pekerjaan sudah selesai atau dibatalkan.", 409);

    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > WA_EVIDENCE_MAX_BYTES + 64 * 1024) throw new AppError("Screenshot melebihi batas 4 MB.", 413, { file: "File terlalu besar." });
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new AppError("Unggahan tidak terbaca. Coba lagi.", 400);
    }
    const uploadKey = form.get("uploadKey");
    const file = form.get("file");
    if (typeof uploadKey !== "string" || !UUID_RE.test(uploadKey)) throw new AppError("Kunci unggahan tidak valid.", 422);
    if (!file || typeof file === "string") throw new AppError("Pilih screenshot.", 422, { file: "Pilih screenshot." });
    const fileName = sanitizeFileName(file.name);
    const ext = getExtension(fileName);
    const mimeType = WA_EVIDENCE_TYPES[ext];
    if (!mimeType) throw new AppError(`"${fileName}" bukan gambar. Gunakan screenshot PNG, JPG, atau WEBP.`, 422, { file: "Format tidak didukung." });
    if (file.size <= 0) throw new AppError(`File "${fileName}" kosong.`, 422, { file: "File kosong." });
    if (file.size > WA_EVIDENCE_MAX_BYTES) throw new AppError("Screenshot melebihi batas 4 MB.", 413, { file: "File terlalu besar." });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!resultContentMatches(ext, bytes.subarray(0, 1024))) throw new AppError(`Isi file "${fileName}" tidak sesuai dengan formatnya.`, 422, { file: "Isi file tidak sesuai format." });
    const result = await saveWaEvidence(id, { uploadKey, fileName, ext, mimeType, bytes }, s.userId);
    return json({ ok: true, ...result }, result.duplicate ? 200 : 201);
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      console.error("[wa-evidence] storage tidak terkonfigurasi:", error.message);
      return json({ error: "Penyimpanan file belum dikonfigurasi. Hubungi Super Admin." }, 503);
    }
    return errorResponse(error, "POST order wa-evidence");
  }
}

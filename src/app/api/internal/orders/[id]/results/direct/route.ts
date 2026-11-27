import { authorize, canAccessOrder } from "@/lib/server/auth";
import { getExtension, RESULT_FILE_TYPES, sanitizeFileName } from "@/lib/files";
import { resultDriveMaxBytes } from "@/lib/server/config";
import { sql } from "@/lib/server/db";
import { DriveNotConfiguredError } from "@/lib/server/drive";
import { AppError, NotFoundError } from "@/lib/server/errors";
import { assertSameOrigin, assertUuid, errorResponse, json, UUID_RE } from "@/lib/server/http";
import { startDirectDriveUpload } from "@/lib/server/repositories/results";
import { isFinishedStatus, type OrderStatus } from "@/lib/status";

/**
 * Buka sesi unggah LANGSUNG ke Google Drive untuk satu file hasil besar (JSON: uploadKey, fileName, size).
 * Isi file tidak dikirim ke sini — browser mengirimnya langsung ke URL sesi yang dikembalikan, lalu memanggil
 * .../[fileId]/direct-complete. Hak akses sama dengan unggah biasa: PIC order ini atau Super Admin.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/internal/orders/[id]/results/direct">) {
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
    if (!(s.role === "super_admin" || (s.role === "staff" && o.is_pic))) throw new AppError("Hanya PIC pekerjaan ini yang dapat mengunggah hasil.", 403);
    if (isFinishedStatus(o.status)) throw new AppError("Pekerjaan sudah selesai atau dibatalkan.", 409);

    const body = (await request.json().catch(() => null)) as { uploadKey?: unknown; fileName?: unknown; size?: unknown } | null;
    if (!body || typeof body.uploadKey !== "string" || !UUID_RE.test(body.uploadKey)) throw new AppError("Kunci unggahan tidak valid.", 422);
    if (typeof body.fileName !== "string" || !body.fileName.trim()) throw new AppError("Nama file wajib.", 422, { file: "Pilih file hasil." });
    const size = Number(body.size);
    const fileName = sanitizeFileName(body.fileName);
    const ext = getExtension(fileName);
    const mimeType = RESULT_FILE_TYPES[ext];
    if (!mimeType) throw new AppError(`Format "${fileName}" tidak didukung.`, 422, { file: "Format tidak didukung." });
    if (!Number.isFinite(size) || size <= 0) throw new AppError(`File "${fileName}" kosong.`, 422, { file: "File kosong." });
    const max = resultDriveMaxBytes();
    if (size > max) throw new AppError(`File melebihi batas ${Math.round(max / 1024 / 1024)} MB untuk unggah langsung ke Google Drive.`, 413, { file: "File terlalu besar." });
    const origin = request.headers.get("origin") ?? new URL(request.url).origin;

    const result = await startDirectDriveUpload(id, { uploadKey: body.uploadKey, fileName, mimeType, size, origin }, s.userId);
    return json({ ok: true, ...result }, 201);
  } catch (error) {
    if (error instanceof DriveNotConfiguredError) return json({ error: "Integrasi Google Drive belum dikonfigurasi. Hubungi Super Admin." }, 503);
    return errorResponse(error, "POST order result direct upload");
  }
}

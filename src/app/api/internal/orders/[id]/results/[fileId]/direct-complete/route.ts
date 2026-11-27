import { authorize, canAccessOrder } from "@/lib/server/auth";
import { resultContentMatches } from "@/lib/files";
import { resultDriveMaxBytes } from "@/lib/server/config";
import { sql } from "@/lib/server/db";
import { DriveNotConfiguredError } from "@/lib/server/drive";
import { AppError, NotFoundError } from "@/lib/server/errors";
import { assertSameOrigin, assertUuid, errorResponse, json } from "@/lib/server/http";
import { completeDirectDriveUpload } from "@/lib/server/repositories/results";

/**
 * Selesaikan unggah langsung: server memeriksa file di Google Drive (kepemilikan lewat kunci unggah, ukuran,
 * dan format dari byte awal) lalu baru mencatatnya. File yang tidak lolos dihapus dari Drive dan dari daftar.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/internal/orders/[id]/results/[fileId]/direct-complete">) {
  const auth = await authorize(request, "orders.workflow");
  if (!auth.ok) return auth.response;
  try {
    assertSameOrigin(request, { requireCustomHeader: true });
    const { id, fileId } = await ctx.params;
    assertUuid(id, "Order");
    assertUuid(fileId, "File");
    const s = auth.session;
    if (!(await canAccessOrder(s, id))) throw new NotFoundError("Order tidak ditemukan.");
    const [o] = await sql()<{ is_pic: boolean }[]>`
      select exists(select 1 from order_assignments a where a.order_id = ${id} and a.member_id = ${s.memberId ?? null}) as is_pic`;
    if (!(s.role === "super_admin" || (s.role === "staff" && o?.is_pic))) throw new AppError("Hanya PIC pekerjaan ini yang dapat mengunggah hasil.", 403);
    const body = (await request.json().catch(() => null)) as { driveFileId?: unknown } | null;
    const driveFileId = typeof body?.driveFileId === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(body.driveFileId) ? body.driveFileId : null;
    if (!driveFileId) throw new AppError("ID file Google Drive tidak valid.", 422);
    const file = await completeDirectDriveUpload(id, fileId, driveFileId, { maxBytes: resultDriveMaxBytes(), contentMatches: resultContentMatches });
    return json({ ok: true, file }, 201);
  } catch (error) {
    if (error instanceof DriveNotConfiguredError) return json({ error: "Integrasi Google Drive belum dikonfigurasi. Hubungi Super Admin." }, 503);
    return errorResponse(error, "POST order result direct complete");
  }
}

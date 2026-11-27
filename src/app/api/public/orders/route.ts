import { UPLOAD_LIMITS } from "@/lib/config/app";
import { AppError } from "@/lib/server/errors";
import { assertSameOrigin, errorResponse, json } from "@/lib/server/http";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { deliverNewOrder } from "@/lib/server/services/telegram";
import { submitOrder } from "@/lib/server/services/submit-order";
import { timingSafeEqual } from "node:crypto";

/**
 * Mode DATA UJI: hanya aktif bila form membawa `testKey` yang sama persis dengan DTIC_TEST_SUBMIT_KEY (minimal 24 karakter)
 * di environment server. Tanpa variabel itu, mode uji mati sepenuhnya. Pengajuan uji ditandai is_test: notifikasinya ke grup
 * Telegram Tim IT (bukan grup asli), hanya memakai PIC uji, dan tidak tampil di layar display.
 */
function isTestSubmission(form: FormData): boolean {
  const expected = process.env.DTIC_TEST_SUBMIT_KEY ?? "";
  const given = form.get("testKey");
  if (expected.length < 24 || typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const RATE_LIMIT = Number(process.env.SUBMIT_RATE_LIMIT_MAX ?? 5);
const RATE_WINDOW_MS = Number(process.env.SUBMIT_RATE_LIMIT_WINDOW_SECONDS ?? 600) * 1000;
const MAX_BODY = UPLOAD_LIMITS.maxTotalBytes + 1024 * 1024;

/** Endpoint PUBLIK satu-satunya: membuat order baru. Tidak bisa membaca/mengubah order lain. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);

    const limit = rateLimit(`submit:${clientIp(request)}`, RATE_LIMIT, RATE_WINDOW_MS);
    if (!limit.ok) {
      return json(
        { error: `Terlalu banyak pengajuan. Coba lagi dalam ${Math.ceil(limit.retryAfterSeconds / 60)} menit.` },
        429,
        { "Retry-After": String(limit.retryAfterSeconds) },
      );
    }

    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > MAX_BODY) throw new AppError("Ukuran kiriman terlalu besar.", 413);
    if (!request.headers.get("content-type")?.includes("multipart/form-data"))
      throw new AppError("Format permintaan tidak valid.", 415);

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new AppError("Data formulir tidak dapat dibaca.", 400);
    }

    // Penyimpanan dan notifikasi dipisah. Setelah transaksi commit, pengajuan SELALU dibalas sebagai tersimpan.
    // Kegagalan Telegram hanya memengaruhi field `notification`; detailnya dicatat di log server, tidak ke pemohon.
    const result = await submitOrder(form, { isTest: isTestSubmission(form) });
    const delivery = await deliverNewOrder(result.id).catch(() => ({ state: "pending" as const, detail: "" }));
    return json(
      {
        orderNumber: result.orderNumber,
        title: result.title,
        status: result.status,
        createdAt: result.createdAt,
        deadlineAt: result.deadlineAt,
        brandName: result.brandName,
        designType: result.designType,
        duplicate: result.duplicate,
        attachmentCount: result.attachmentCount,
        notification: { state: delivery.state },
      },
      result.duplicate ? 200 : 201,
    );
  } catch (error) {
    return errorResponse(error, "POST /api/public/orders");
  }
}

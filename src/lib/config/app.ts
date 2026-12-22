/** Zona waktu operasional DTIC. Semua tampilan tanggal & pengelompokan kalender memakai zona ini. */
export const APP_TIMEZONE = "Asia/Jakarta";
export const APP_LOCALE = "id-ID";

export const ORDERS_PAGE_SIZE = 15;

export const UPLOAD_LIMITS = {
  maxFiles: 5,
  maxFileSizeBytes: 10 * 1024 * 1024,
  maxTotalBytes: 25 * 1024 * 1024,
} as const;

/**
 * Batas aman satu kiriman LEWAT SERVER (multipart ke route API): Vercel Functions menolak body > 4,5 MB dengan HTTP 413
 * sebelum kode aplikasi berjalan. Lampiran pengajuan order yang lebih besar diunggah langsung ke penyimpanan.
 */
export const INLINE_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;

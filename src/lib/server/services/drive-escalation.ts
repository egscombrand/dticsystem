import "server-only";

/**
 * Jumlah percobaan sinkronisasi GAGAL/SEBAGIAN berturut-turut sebelum arsip satu pekerjaan ditandai perlu
 * diperiksa (escalated_at). Penanda ini hanya terlihat oleh Super Admin di halaman detail pekerjaan →
 * Hasil pekerjaan dan di log server.
 *
 * Keputusan pengguna: pesan galat/peringatan sistem TIDAK dikirim ke grup Telegram (grup itu khusus
 * notifikasi pekerjaan). Pengiriman peringatan arsip ke Telegram yang dulu ada di sini sudah dihapus.
 */
export const ESCALATION_THRESHOLD = 3;

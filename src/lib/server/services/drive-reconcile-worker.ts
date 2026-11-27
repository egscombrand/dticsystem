import "server-only";
import { isDriveEnabled, testDriveConnection } from "@/lib/server/drive";
import { recordAutomaticDriveTest } from "@/lib/server/repositories/drive-settings";
import { reconcileAllOrdersDriveMetadata } from "@/lib/server/repositories/drive-sync";
import { updateDriveReconcileWorkerState } from "@/lib/server/services/drive-reconcile-worker-state";

/**
 * Worker rekonsiliasi arsip Drive MENYELURUH, berjalan di dalam proses server (dimulai dari
 * instrumentation.ts) — pola yang sama dengan src/lib/server/services/telegram-worker.ts. Pemeriksaan per
 * order (saat halaman detail dibuka) tetap berjalan terpisah; worker ini menambahkan pemeriksaan harian
 * yang mencakup SELURUH order, termasuk yang halamannya tidak pernah dibuka lagi.
 * Nonaktifkan dengan DRIVE_RECONCILE_WORKER=off.
 */
const GLOBAL_KEY = "__dticDriveReconcileWorker";
const DEFAULT_INTERVAL_MS = 24 * 60 * 60 * 1000;

export function startDriveReconcileWorker(env: Record<string, string | undefined> = process.env): void {
  if (env.DRIVE_RECONCILE_WORKER === "off") {
    console.info("[drive-reconcile-worker] nonaktif (DRIVE_RECONCILE_WORKER=off)");
    return;
  }
  const g = globalThis as unknown as Record<string, unknown>;
  if (g[GLOBAL_KEY]) return; // hot reload / register dipanggil ulang
  const intervalMs = Math.max(60_000, Number(env.DRIVE_RECONCILE_INTERVAL_MS ?? DEFAULT_INTERVAL_MS) || DEFAULT_INTERVAL_MS);
  let running = false;
  const timer = setInterval(async () => {
    if (running) return; // satu siklus berjalan dalam satu waktu di proses ini
    running = true;
    try {
      const result = await reconcileAllOrdersDriveMetadata();
      updateDriveReconcileWorkerState({ lastTickAt: new Date().toISOString(), lastResult: result, lastError: null });
      if (result.failed > 0 || result.partial > 0) {
        console.warn(`[drive-reconcile-worker] ${result.failed} gagal, ${result.partial} sebagian berhasil dari ${result.ordersChecked} order diperiksa`);
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : "unknown";
      updateDriveReconcileWorkerState({ lastTickAt: new Date().toISOString(), lastError: name });
      console.error("[drive-reconcile-worker] siklus gagal", name);
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref?.();
  g[GLOBAL_KEY] = timer;

  // Pemeriksaan KONEKSI otomatis (bukan rekonsiliasi): memastikan akses Google Drive tetap hidup tanpa menunggu
  // ada yang menekan "Uji Koneksi". Hasilnya tampil di Pengaturan → Integrasi Google Drive. Tidak mengirim
  // pesan ke Telegram (keputusan pengguna); kegagalan hanya dicatat di sistem dan log server.
  const healthMs = Math.max(60_000, Number(env.DRIVE_HEALTH_INTERVAL_MS ?? 6 * 60 * 60 * 1000) || 6 * 60 * 60 * 1000);
  const checkConnection = async () => {
    if (env.DRIVE_HEALTH_CHECK === "off" || !isDriveEnabled(env)) return;
    try {
      const r = await testDriveConnection();
      await recordAutomaticDriveTest(r.ok, r.ok ? `Pemeriksaan otomatis: folder "${r.folderName}" dapat diakses.` : `Pemeriksaan otomatis gagal: ${r.message}`);
      if (!r.ok) console.warn(`[drive-health] koneksi Google Drive bermasalah: ${r.message}`);
    } catch (error) {
      console.error("[drive-health] pemeriksaan gagal", error instanceof Error ? error.name : "unknown");
    }
  };
  const first = setTimeout(() => void checkConnection(), 60_000);
  first.unref?.();
  const health = setInterval(() => void checkConnection(), healthMs);
  health.unref?.();
  updateDriveReconcileWorkerState({ enabled: true, startedAt: new Date().toISOString() });
  console.info(`[drive-reconcile-worker] berjalan setiap ${intervalMs} ms`);
}

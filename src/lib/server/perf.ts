import "server-only";

/**
 * Pencatat waktu per tahap untuk satu permintaan. Ditulis ke log server HANYA bila total melewati ambang atau
 * PERF_LOG=1 — supaya penyebab halaman lambat terlihat dari data nyata (Vercel Logs), bukan tebakan.
 */
export function startTimer(label: string, thresholdMs = 1500) {
  const t0 = Date.now();
  const marks: string[] = [];
  return {
    mark(name: string) {
      marks.push(`${name}=${Date.now() - t0}ms`);
    },
    flush() {
      const total = Date.now() - t0;
      if (total > thresholdMs || process.env.PERF_LOG === "1") console.info(`[perf] ${label} total=${total}ms ${marks.join(" ")}`);
    },
  };
}

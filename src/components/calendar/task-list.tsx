import { CalendarClock } from "lucide-react";
import Link from "next/link";
import { cn } from "@/components/ui/cn";
import { CAL_OVERDUE_STYLE, CAL_STATUS_STYLE } from "@/lib/calendar-colors";
import { avatarColor, initialsOf } from "@/lib/calendar-roster";
import { describeDeadline, formatDeadline, formatLongDate } from "@/lib/dates";
import { isFinishedStatus, isOverdue } from "@/lib/status";
import type { OrderListItem } from "@/lib/types";

const MAX_SHOWN = 60;

/**
 * Daftar tugas lengkap untuk periode yang sedang dilihat: judul utuh (tidak terpotong), nama PIC, pemohon, tanggal
 * deadline lengkap beserta jam (WIB), sisa waktu, dan status. Dikelompokkan per tanggal supaya terbaca seperti agenda.
 * Melengkapi kalender (bukan menggantikannya).
 */
export function TaskList({ orders, title, subtitle, now }: { orders: OrderListItem[]; title: string; subtitle?: string; now: Date }) {
  const shown = orders.slice(0, MAX_SHOWN);
  const groups: { key: string; label: string; items: OrderListItem[] }[] = [];
  for (const o of shown) {
    const key = new Date(o.deadlineAt).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(o);
    else groups.push({ key, label: formatLongDate(o.deadlineAt), items: [o] });
  }
  return (
    <section aria-labelledby="task-list-title" data-testid="task-list" className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <header className="border-b border-line px-5 py-4">
        <h2 id="task-list-title" className="text-[15px] font-semibold text-ink">{title}</h2>
        <p className="mt-0.5 text-[13px] text-ink-3">{subtitle ?? `${orders.length} pekerjaan`}</p>
      </header>
      {orders.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-ink-3" data-testid="task-list-empty">Tidak ada pekerjaan pada periode ini.</p>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {groups.map((g) => (
            <div key={g.key}>
              <h3 className="sticky top-0 z-10 flex items-center gap-1.5 bg-subtle/95 px-5 py-1.5 text-[12px] font-semibold text-ink-2 backdrop-blur"><CalendarClock className="size-3.5" aria-hidden="true" />{g.label}</h3>
              <ul className="divide-y divide-line/70">
                {g.items.map((o) => {
                  const late = isOverdue(o.deadlineAt, o.status, now);
                  const finished = isFinishedStatus(o.status);
                  const pics = o.assignees;
                  return (
                    <li key={o.id}>
                      <Link href={`/dtic/orders/${o.id}`} data-testid="task-item" className="block px-5 py-3 hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none">
                        <p className={cn("text-sm leading-snug font-semibold text-ink", finished && !late && "text-ink-3 line-through decoration-1")}>{o.title}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-ink-3">{o.orderNumber} · {o.requesterName}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-medium ring-1 ring-inset", late ? CAL_OVERDUE_STYLE : CAL_STATUS_STYLE[o.status].chip)}>
                            <span className={cn("size-1.5 rounded-full", late ? "bg-[#f04438]" : CAL_STATUS_STYLE[o.status].dot)} aria-hidden="true" />
                            {late ? "Terlambat" : CAL_STATUS_STYLE[o.status].label}
                          </span>
                          <span className="text-[12px] text-ink-2">{formatDeadline(o.deadlineAt)}{!finished && <span className={cn("ml-1", late ? "font-semibold text-[#b42318]" : "text-ink-3")}>· {describeDeadline(o.deadlineAt, now)}</span>}</span>
                        </div>
                        <div className="mt-2 flex items-center gap-1.5">
                          {pics.length === 0 ? (
                            <span className="text-[12px] text-ink-3">Belum ada PIC</span>
                          ) : (
                            <>
                              <span className="flex -space-x-1.5" aria-hidden="true">
                                {pics.slice(0, 3).map((p) => (
                                  <span key={p.id} className="grid size-6 place-items-center rounded-full text-[10px] font-semibold text-white ring-2 ring-surface" style={{ backgroundColor: avatarColor(p.name) }}>{initialsOf(p.name)}</span>
                                ))}
                              </span>
                              <span className="min-w-0 truncate text-[12px] text-ink-2">PIC: {pics.map((p) => p.name).join(", ")}</span>
                            </>
                          )}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {orders.length > shown.length && <p className="px-5 py-3 text-center text-[12px] text-ink-3">Menampilkan {shown.length} dari {orders.length}. Persempit dengan filter atau pilih tampilan Minggu/Hari.</p>}
        </div>
      )}
    </section>
  );
}

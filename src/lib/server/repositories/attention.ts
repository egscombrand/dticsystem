import "server-only";
import { sql } from "@/lib/server/db";
import { FILE_PROBLEM_MARKER, NO_RESPONSE_ATTENTION_WORKING_DAYS, workingDaysElapsed } from "@/lib/wa-correction";

export type AttentionReason = "no_files" | "failed_upload" | "requester_report" | "no_response";

export type AttentionItem = {
  orderId: string;
  orderNumber: string;
  title: string;
  picNames: string[];
  reason: AttentionReason;
  /** Sejak kapan masalah ini ada (waktu kiriman/unggahan/laporan). */
  since: string;
  isTest: boolean;
};

/**
 * "Perlu perhatian" untuk Manager/Super Admin: pekerjaan aktif yang berisiko membuat pemohon bingung — tampil di
 * dashboard saja (TIDAK dikirim ke Telegram). Murni dari data yang tercatat:
 *  - no_files         : menunggu pemohon, tetapi kiriman terakhir tanpa file/link sama sekali;
 *  - failed_upload    : ada file hasil yang isinya tidak pernah tersimpan (sistem maupun Drive);
 *  - requester_report : pemohon menekan "File tidak bisa dibuka?" setelah kiriman terakhir;
 *  - no_response      : pemohon belum menanggapi ≥ NO_RESPONSE_ATTENTION_WORKING_DAYS hari kerja.
 */
export async function listAttentionItems(now = new Date()): Promise<AttentionItem[]> {
  const db = sql();
  const rows = await db<{
    id: string; order_number: string; title: string | null; status: string; is_test: boolean;
    last_delivery_at: Date | null; last_delivery_empty: boolean | null; last_feedback_at: Date | null;
    failed_upload_at: Date | null; report_at: Date | null; pic_names: string[] | null;
  }[]>`
    with d as (
      select distinct on (e.order_id) e.order_id, e.created_at,
             (coalesce(jsonb_array_length(e.detail->'resultFileIds'), 0) = 0 and coalesce(jsonb_array_length(e.detail->'resultLinkIds'), 0) = 0 and e.link is null) as empty
      from order_workflow_events e where e.kind = 'delivery_recorded'
      order by e.order_id, e.created_at desc, e.id desc
    ),
    f as (select order_id, max(created_at) as at from order_workflow_events where kind = 'feedback_recorded' group by order_id),
    u as (
      select order_id, min(created_at) as at from order_attachments
      where kind = 'result' and storage_path is null and drive_file_id is null
        and (sync_status = 'failed' or created_at < now() - interval '1 hour')
      group by order_id
    ),
    r as (
      select order_id, max(created_at) as at from order_messages
      where sender_kind = 'requester' and body like ${FILE_PROBLEM_MARKER + "%"}
      group by order_id
    )
    select o.id, o.order_number, o.title, o.status, o.is_test,
           d.created_at as last_delivery_at, d.empty as last_delivery_empty, f.at as last_feedback_at,
           u.at as failed_upload_at, r.at as report_at,
           (select array_agg(m.full_name order by m.full_name) from order_assignments a join dtic_members m on m.id = a.member_id where a.order_id = o.id) as pic_names
    from orders o
    left join d on d.order_id = o.id
    left join f on f.order_id = o.id
    left join u on u.order_id = o.id
    left join r on r.order_id = o.id
    where o.status not in ('completed', 'cancelled')
      and (u.at is not null or r.at is not null or (o.status = 'awaiting_requester' and d.created_at is not null))`;

  const out: AttentionItem[] = [];
  for (const o of rows) {
    const base = { orderId: o.id, orderNumber: o.order_number, title: o.title ?? "(tanpa judul)", picNames: o.pic_names ?? [], isTest: o.is_test };
    const awaitingSince = o.status === "awaiting_requester" && o.last_delivery_at && (!o.last_feedback_at || o.last_feedback_at < o.last_delivery_at) ? o.last_delivery_at : null;
    if (o.report_at && (!o.last_delivery_at || o.report_at > o.last_delivery_at)) out.push({ ...base, reason: "requester_report", since: o.report_at.toISOString() });
    if (o.failed_upload_at) out.push({ ...base, reason: "failed_upload", since: o.failed_upload_at.toISOString() });
    if (awaitingSince && o.last_delivery_empty) out.push({ ...base, reason: "no_files", since: awaitingSince.toISOString() });
    else if (awaitingSince && workingDaysElapsed(awaitingSince, now) >= NO_RESPONSE_ATTENTION_WORKING_DAYS) out.push({ ...base, reason: "no_response", since: awaitingSince.toISOString() });
  }
  const rank: Record<AttentionReason, number> = { requester_report: 0, failed_upload: 1, no_files: 2, no_response: 3 };
  return out.sort((a, b) => rank[a.reason] - rank[b.reason] || (a.since < b.since ? -1 : 1));
}

/** Laporan pemohon "file tidak bisa dibuka" yang masuk SETELAH kiriman terakhir (belum ditindaklanjuti kiriman baru). */
export async function openFileReport(orderId: string): Promise<{ at: string } | null> {
  const [r] = await sql()<{ at: Date }[]>`
    select m.created_at as at from order_messages m
    where m.order_id = ${orderId} and m.sender_kind = 'requester' and m.body like ${FILE_PROBLEM_MARKER + "%"}
      and m.created_at > coalesce((select max(e.created_at) from order_workflow_events e where e.order_id = ${orderId} and e.kind = 'delivery_recorded'), '-infinity'::timestamptz)
    order by m.created_at desc limit 1`;
  return r ? { at: r.at.toISOString() } : null;
}

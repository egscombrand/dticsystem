-- =============================================================================
-- Alur Koreksi via WhatsApp
-- -----------------------------------------------------------------------------
-- NON-DESTRUKTIF. Menambah jenis lampiran 'wa_evidence': screenshot balasan WhatsApp pemohon yang dilampirkan
-- PIC saat mencatat balasan (bukti persetujuan/koreksi via WA). Lampiran ini TIDAK PERNAH tampil sebagai file
-- hasil maupun referensi (semua query lain memfilter kind = 'result' / 'reference').
-- Pertanyaan PIC, sumber balasan (whatsapp/portal), dan id bukti disimpan di order_workflow_events.detail (jsonb),
-- tanpa kolom baru di tabel order. Akun pengguna mendapat kolom whatsapp (lihat bawah).
-- =============================================================================

alter table public.order_attachments drop constraint if exists order_attachments_kind_check;
alter table public.order_attachments add constraint order_attachments_kind_check
  check (kind in ('reference', 'result', 'wa_evidence'));

-- Nomor WhatsApp akun (terutama Manager, yang tidak tertaut ke data anggota) untuk tombol "Kabari Manager via WA"
-- saat PIC mengajukan QC. Opsional; bentuk tersimpan 628xxxxxxxxx (lihat src/lib/whatsapp.ts).
alter table public.app_users add column if not exists whatsapp text;
alter table public.app_users drop constraint if exists app_users_whatsapp_check;
alter table public.app_users add constraint app_users_whatsapp_check check (whatsapp is null or whatsapp ~ '^628[0-9]{7,11}$');

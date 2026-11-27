-- Penanda DATA UJI (aditif). Data uji hidup berdampingan dengan data asli di database yang sama:
--  - orders.is_test       : pengajuan uji — notifikasinya hanya ke grup Telegram Tim IT, tidak tampil di layar display.
--  - dtic_members.is_test : PIC uji — hanya bisa dipilih untuk pengajuan uji; tidak muncul di pilihan PIC data asli.
-- Nilai bawaan false: seluruh data yang sudah ada tetap dianggap data asli.
alter table public.orders add column if not exists is_test boolean not null default false;
alter table public.dtic_members add column if not exists is_test boolean not null default false;

create index if not exists orders_is_test_idx on public.orders (is_test) where is_test;
create index if not exists dtic_members_is_test_idx on public.dtic_members (is_test) where is_test;

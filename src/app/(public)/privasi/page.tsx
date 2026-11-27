import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Kebijakan Privasi" };

const LAST_UPDATED = "27 November 2026";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold tracking-tight text-navy">{title}</h2>
      <div className="flex flex-col gap-2 text-[15px] leading-relaxed text-ink-2">{children}</div>
    </section>
  );
}

/**
 * Kebijakan Privasi DTIC Connect / DTIC Nexus — halaman publik yang ditautkan di layar izin Google (OAuth consent).
 * Isi menjelaskan data apa yang dikumpulkan, untuk apa, di mana disimpan, dan bagaimana akses Google Drive dipakai.
 */
export default function PrivasiPage() {
  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-8" data-testid="privacy-policy">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-navy sm:text-[28px]">Kebijakan Privasi</h1>
        <p className="mt-2 text-sm text-ink-3">DTIC Connect &amp; DTIC Nexus · Terakhir diperbarui {LAST_UPDATED}</p>
      </header>

      <Section title="1. Tentang layanan ini">
        <p>
          DTIC Connect adalah portal pengajuan pekerjaan desain dan IT kepada Departemen Creative IT (DTIC). DTIC Nexus adalah sistem internal
          tim DTIC untuk mengelola, mengerjakan, dan menyerahkan hasil pekerjaan tersebut.
        </p>
      </Section>

      <Section title="2. Data yang kami kumpulkan">
        <p>Saat Anda mengajukan permintaan, kami menyimpan data yang Anda isi sendiri:</p>
        <ul className="list-disc pl-5">
          <li>Nama, nomor WhatsApp, departemen/brand, dan email bila diisi.</li>
          <li>Isi permintaan (judul, deskripsi, spesifikasi, tenggat) serta berkas referensi yang Anda unggah.</li>
          <li>Pesan diskusi dengan PIC, tanggapan atas hasil, dan riwayat status pekerjaan.</li>
        </ul>
        <p>Untuk akun internal tim DTIC, kami menyimpan nama, email, peran, dan catatan aktivitas di dalam sistem.</p>
      </Section>

      <Section title="3. Untuk apa data digunakan">
        <ul className="list-disc pl-5">
          <li>Memproses dan mengerjakan permintaan Anda, serta menghubungi Anda terkait permintaan tersebut.</li>
          <li>Menyerahkan hasil pekerjaan dan mendokumentasikannya.</li>
          <li>Mengirim pemberitahuan pekerjaan kepada tim DTIC (misalnya melalui grup Telegram internal tim).</li>
        </ul>
        <p>Kami tidak menjual data Anda dan tidak memakainya untuk iklan.</p>
      </Section>

      <Section title="4. Penggunaan Google Drive">
        <p>
          DTIC Nexus terhubung ke Google Drive milik tim DTIC (bukan milik pemohon) untuk menyimpan dan merapikan arsip file hasil pekerjaan
          berukuran besar ke dalam folder per pekerjaan. Akses ini dipakai <strong>hanya</strong> untuk: membuat dan mencari folder arsip,
          mengunggah file hasil, memindahkan file antar folder tahap (draf, hasil awal, revisi, final), dan membaca file tersebut agar dapat
          diunduh oleh pihak yang berhak di dalam aplikasi.
        </p>
        <p>
          Data dari Google Drive tidak dibagikan kepada pihak ketiga, tidak dipakai untuk iklan, dan tidak dipakai untuk melatih model
          kecerdasan buatan. Penggunaan informasi yang diterima dari Google API mematuhi{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" className="font-medium text-teal hover:underline">
            Google API Services User Data Policy
          </a>
          , termasuk ketentuan Limited Use.
        </p>
      </Section>

      <Section title="5. Tempat penyimpanan dan keamanan">
        <ul className="list-disc pl-5">
          <li>Data pengajuan dan file berukuran kecil disimpan di database dan penyimpanan Supabase.</li>
          <li>File hasil berukuran besar disimpan di folder Google Drive milik tim DTIC.</li>
          <li>Akses ke data internal dibatasi menurut peran (Super Admin, Manager, PIC). Riwayat perubahan dicatat.</li>
        </ul>
      </Section>

      <Section title="6. Hak Anda">
        <p>
          Anda dapat meminta informasi, perbaikan, atau penghapusan data yang terkait dengan permintaan Anda. Sampaikan melalui{" "}
          <Link href="/bantuan" className="font-medium text-teal hover:underline">halaman Bantuan &amp; Masukan</Link> dengan menyebutkan nomor order Anda.
        </p>
      </Section>

      <Section title="7. Perubahan kebijakan">
        <p>Kebijakan ini dapat diperbarui sewaktu-waktu. Tanggal pembaruan terakhir tercantum di bagian atas halaman ini.</p>
      </Section>
    </article>
  );
}

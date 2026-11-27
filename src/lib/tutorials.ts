/**
 * Registry panduan interaktif (product tour). Murni data — tidak ada logika progres atau render di sini,
 * supaya role lain bisa ditambahkan tanpa membangun ulang mesin tour (lihat src/components/tutorial/).
 * Role yang sudah diisi: "pemohon" (pengunjung publik, tanpa akun — progres per-browser), "manager", dan
 * "staff" (akun internal — progres per-akun, lihat namespace di tutorial-context.tsx / tutorial-progress.ts).
 * "staff" adalah peran PIC (Person In Charge) di database/sesi — istilah "PIC" dipakai di seluruh teks
 * panduan ini karena itu sebutan bisnis yang dipakai di aplikasi, tapi kunci role tetap "staff" (lihat
 * src/lib/auth/permissions.ts) supaya konsisten dengan pemeriksaan akses sungguhan.
 * Role Super Admin BELUM diisi — lihat pembatasan di src/app/dtic/(panel)/panduan/page.tsx.
 */

export type TutorialRole = "pemohon" | "manager" | "staff";

/** Ikon diresolusi di layer komponen (lucide-react) — modul ini tetap murni data, tanpa import React. */
export type TutorialIcon = "LayoutDashboard" | "FilePlus2" | "Search" | "CheckCircle2" | "MessageCircleQuestion" | "ListChecks" | "ShieldCheck" | "Users";

export type TutorialStepTarget = {
  /** Halaman tempat elemen ini berada (pathname persis). Di luar halaman ini, target tidak dicari. */
  page: string;
  /** CSS selector elemen asli di aplikasi (atribut data-tour=, bukan kelas styling yang bisa berubah). */
  selector: string;
  /**
   * Untuk formulir pengajuan bertahap (lihat submission-form.tsx): langkah wizard (0=Kategori, 1=Detail
   * pekerjaan, 2=Tim & deadline, 3=Tinjau) tempat elemen ini SEBENARNYA terlihat. Tanpa ini, tour bisa
   * menjelaskan elemen yang masih disembunyikan `hidden` karena wizard belum dipindah ke langkah itu —
   * tour men-sinkronkan wizard ke langkah ini sebelum mencari targetnya (hanya saat mode simulasi aktif).
   */
  wizardStep?: number;
};

/**
 * Demonstrasi LANGSUNG pada field formulir ASLI (lihat submission-form.tsx useFormDemo) — bukan kotak
 * simulasi terpisah. `selector` menunjuk elemen asli (id input sungguhan); animasi mengetik dijalankan
 * dengan memanipulasi DOM elemen itu secara langsung (field-field ini TIDAK controlled oleh React, nilainya
 * dibaca lewat FormData saat pengajuan — lihat collect() — sehingga aman dimanipulasi dan 100% dikembalikan
 * kosong saat tour berakhir, lihat resetFormDemo()). `pulseSelector` untuk kontrol non-teks (kartu
 * kategori/dropdown) — sorotan berkedip pada elemen SUNGGUHAN, bukan mengubah pilihan pengguna. `richText`
 * khusus editor deskripsi (Tiptap, lihat rich-text-editor.tsx demoText). `file` khusus area unggah asli.
 */
export type FormDemoField = { selector: string; text: string };
export type FormDemo = {
  fields?: FormDemoField[];
  richText?: { selector: string; text: string };
  pulseSelector?: string;
  file?: { fileName: string; fileSize: string };
};

export type TutorialStep = {
  title: string;
  body: string;
  /** Tanpa target = langkah penjelasan biasa (tanpa sorotan) — dipakai saat elemen tidak selalu terlihat. */
  target?: TutorialStepTarget;
  /** Tombol opsional yang membawa pengguna ke halaman lain agar tour bisa dilanjutkan di sana. */
  navigateTo?: string;
  /**
   * Untuk langkah yang menjelaskan "klik baris ini" pada target yang SUDAH tersorot di halaman saat ini
   * (misalnya baris daftar pekerjaan): menekan "Berikutnya" otomatis mengklik tautan sungguhan di dalam
   * elemen target (bukan sekadar menyuruh pengguna mengklik sendiri) sebelum pindah ke langkah berikutnya —
   * pengguna sering tidak sadar overlay tour bisa ditembus klik (pointer-events-none di wadah luar, lihat
   * product-tour.tsx), sehingga langkah oportunistik berikutnya (target di halaman lain) terlihat macet.
   * Aman untuk akun tanpa data sama sekali: bila elemen/tautan tidak ditemukan, klik dilewati tanpa error.
   */
  clickTargetOnAdvance?: boolean;
  /** Demonstrasi pengisian pada field ASLI — lihat FormDemo. Data simulasi, tidak pernah dikirim/disimpan. */
  formDemo?: FormDemo;
};

/**
 * Perilaku tombol di langkah terakhir (lihat ProductTour):
 * - "start_request": tutorial INI SENDIRI adalah pengantar pengajuan → satu tombol "Selesai dan Mulai
 *   Pengajuan" yang menutup tour dan membuka formulir pengajuan dalam kondisi NORMAL (bukan simulasi).
 * - "generic" (atau tidak diisi): tahap penutup umum → dua pilihan, "Kembali ke Awal" (hubPath, default
 *   "/panduan" — hub publik pemohon) dan tombol kedua (secondaryAction, default "Mulai Pengajuan" → "/").
 *   Tutorial Manager mengisi hubPath="/dtic/panduan" dan secondaryAction sesuai konteksnya (lihat TUTORIALS
 *   di bawah) supaya tidak mengarahkan Manager ke hub/form publik pemohon.
 */
export type TutorialCompletion = { kind: "start_request" } | { kind: "generic"; hubPath?: string; secondaryAction?: { label: string; href: string } };

export type Tutorial = {
  id: string;
  role: TutorialRole;
  title: string;
  description: string;
  icon: TutorialIcon;
  estimatedMinutes: number;
  /** Halaman awal yang dibuka saat tutorial ini dimulai dari halaman lain. */
  startPage: string;
  steps: TutorialStep[];
  completion?: TutorialCompletion;
};

export const TUTORIALS: Tutorial[] = [
  {
    id: "mengenal-dashboard",
    role: "pemohon",
    title: "Mengenal Dashboard",
    description: "Kenali tiga area utama DTIC Nexus: ajukan request, pantau riwayat, dan bantuan.",
    icon: "LayoutDashboard",
    estimatedMinutes: 2,
    startPage: "/",
    steps: [
      {
        title: "Selamat datang di DTIC Nexus",
        body: "Ini portal untuk mengajukan dan memantau request kepada tim Creative & IT DTIC. Tidak perlu akun atau login — cukup nomor order yang Anda terima setelah mengajukan.",
      },
      {
        title: "Ajukan Request",
        body: "Menu ini membuka formulir pengajuan — tempat Anda memilih kategori pekerjaan dan mengisi detail permintaan.",
        target: { page: "/", selector: '[data-tour="nav-ajukan"]' },
      },
      {
        title: "Riwayat Request",
        body: "Gunakan menu ini untuk melacak status request yang sudah pernah Anda ajukan, memeriksa hasil pekerjaan, dan memberi keputusan.",
        target: { page: "/", selector: '[data-tour="nav-riwayat"]' },
      },
      {
        title: "Pusat Bantuan",
        body: "Jika ada kendala, saran, atau pertanyaan di luar request yang sedang berjalan, klik tombol bantuan mengambang ini — tersedia di pojok kanan bawah pada semua halaman.",
        target: { page: "/", selector: '[data-tour="help-button"]' },
      },
    ],
  },
  {
    id: "mengajukan-request",
    role: "pemohon",
    title: "Mengajukan Request",
    description: "Pelajari langkah memilih kategori, mengisi detail, melampirkan dokumen, dan mengirim pengajuan.",
    icon: "FilePlus2",
    estimatedMinutes: 4,
    startPage: "/",
    completion: { kind: "start_request" },
    steps: [
      {
        title: "Memulai pengajuan",
        body: "Formulir pengajuan terdiri dari beberapa langkah: kategori, detail pekerjaan, tim & deadline, lalu tinjau sebelum kirim. Anda bisa mengisinya sambil mengikuti panduan ini.",
      },
      {
        title: "Memilih kategori",
        body: "Kategori menentukan tim yang akan menerima dan mengerjakan request Anda. Perhatikan kartu 'Graphic Design' yang berkedip sebagai contoh — Anda tetap bebas memilih kategori lain sesuai kebutuhan sungguhan.",
        target: { page: "/", selector: '[data-tour="form-kategori"]', wizardStep: 0 },
        formDemo: { pulseSelector: '[data-team-slug="graphic-design"]' },
      },
      {
        title: "Mengisi rincian pekerjaan",
        body: "Perhatikan field 'Nama', 'Departemen', 'Nomor WhatsApp', 'Judul Pekerjaan', dan 'Deskripsi Pekerjaan' — contoh pengisian lengkap akan diketik langsung pada field aslinya. Data contoh ini otomatis dikosongkan lagi setelah panduan ditutup.",
        target: { page: "/", selector: '[data-tour="form-detail"]', wizardStep: 1 },
        formDemo: {
          fields: [
            { selector: "#requesterName", text: "Ani Lestari" },
            { selector: "#department", text: "Marketing" },
            { selector: "#requesterWhatsapp", text: "0812-3456-7890" },
            { selector: "#title", text: "Desain Poster Seminar Lingkungan 2026" },
          ],
          richText: {
            selector: "#brief",
            text: "Kami membutuhkan desain poster untuk Seminar Lingkungan 2026 yang akan diselenggarakan pada akhir tahun. Poster perlu menonjolkan tema keberlanjutan dengan warna hijau dominan, mencantumkan logo instansi, tanggal dan lokasi acara, serta judul pembicara utama. Target ukuran cetak A3 untuk dipasang di area kampus.",
          },
        },
      },
      {
        title: "Melampirkan dokumen",
        body: "Anda dapat melampirkan file referensi (gambar, dokumen) untuk membantu tim memahami hasil yang diinginkan — bersifat opsional. Lampiran ini tersimpan di sistem DTIC Nexus sendiri (bukan diunggah ke Google Drive); jika Anda punya folder referensi besar di Google Drive, tempelkan tautannya di field 'URL Google Drive' terpisah dengan izin berbagi yang sudah dibuka.",
        target: { page: "/", selector: '[data-tour="form-lampiran"]', wizardStep: 1 },
        formDemo: { file: { fileName: "referensi-desain.png", fileSize: "2.4 MB" } },
      },
      {
        title: "Tinjau Pengajuan Anda",
        body: "Tahap Tinjau digunakan untuk memeriksa kembali informasi pekerjaan, kategori, detail permintaan, dan dokumen pendukung sebelum pengajuan dikirim. Daftar 'Kelengkapan isian' di samping menunjukkan kelompok mana yang sudah dan belum terisi — bila ada yang belum lengkap atau keliru, gunakan tombol 'Kembali untuk Mengedit' untuk memperbaikinya sebelum mengirim.",
        target: { page: "/", selector: '[data-tour="form-tinjau-ringkasan"]', wizardStep: 3 },
      },
      {
        title: "Memeriksa dan mengirim",
        body: "Pada langkah terakhir, periksa kembali seluruh data sebelum mengirim. Setelah dikirim, Anda akan menerima nomor order untuk melacak request ini. Tombol ini hanya didemonstrasikan di sini — pengajuan sungguhan baru dikirim setelah Anda mengisi data Anda sendiri.",
        target: { page: "/", selector: '[data-tour="form-kirim"]', wizardStep: 3 },
      },
    ],
  },
  {
    id: "memantau-request",
    role: "pemohon",
    title: "Memantau Request",
    description: "Cara membuka riwayat, membaca status, dan melihat perkembangan pekerjaan Anda.",
    icon: "Search",
    estimatedMinutes: 2,
    startPage: "/riwayat",
    steps: [
      {
        title: "Membuka riwayat request",
        body: "Masukkan nomor order yang Anda terima saat pengajuan untuk melihat status request Anda.",
        target: { page: "/riwayat", selector: '[data-tour="riwayat-cari"]' },
      },
      {
        title: "Membaca status request",
        body: "Status request ditampilkan di bagian ini, mulai dari diterima, dikerjakan, hingga selesai — diperbarui langsung oleh tim DTIC.",
        target: { page: "/riwayat", selector: '[data-tour="riwayat-status"]' },
      },
      {
        title: "Melihat detail perkembangan",
        body: "Lini masa di bawah status menampilkan riwayat setiap perubahan, lengkap dengan waktunya, sehingga Anda tahu sejauh mana pekerjaan berjalan.",
        target: { page: "/riwayat", selector: '[data-tour="riwayat-timeline"]' },
      },
    ],
  },
  {
    id: "memeriksa-hasil",
    role: "pemohon",
    title: "Memeriksa Hasil Pekerjaan",
    description: "Cara melihat file hasil, menyetujuinya, atau meminta revisi jika diperlukan.",
    icon: "CheckCircle2",
    estimatedMinutes: 3,
    startPage: "/riwayat",
    steps: [
      {
        title: "File hasil yang diajukan",
        body: "Saat tim DTIC mengajukan hasil pekerjaan, file akan muncul di halaman riwayat request Anda (cari dulu nomor order Anda). Anda dapat melihat pratinjau atau mengunduhnya.",
        target: { page: "/riwayat", selector: '[data-tour="riwayat-hasil"]' },
      },
      {
        title: "Menyetujui hasil",
        body: "Jika hasil sudah sesuai, gunakan tombol 'Setujui Hasil'. Tim DTIC akan menutup pekerjaan setelah persetujuan Anda.",
        target: { page: "/riwayat", selector: '[data-tour="riwayat-setujui"]' },
      },
      {
        title: "Meminta revisi",
        body: "Jika hasil belum sesuai, gunakan tombol 'Minta Revisi' dan jelaskan bagian yang perlu diperbaiki. Tim DTIC akan menindaklanjuti catatan Anda.",
        target: { page: "/riwayat", selector: '[data-tour="riwayat-revisi"]' },
      },
    ],
  },
  {
    id: "bantuan-masukan",
    role: "pemohon",
    title: "Bantuan dan Masukan",
    description: "Cara melaporkan kendala, mengirim saran, dan memantau laporan Anda.",
    icon: "MessageCircleQuestion",
    estimatedMinutes: 2,
    startPage: "/bantuan",
    steps: [
      {
        title: "Jenis laporan",
        body: "Pilih jenis laporan yang sesuai: Bug/Kendala, Saran Perbaikan, Permintaan Fitur, atau Pertanyaan/Bantuan.",
        target: { page: "/bantuan", selector: '[data-tour="bantuan-jenis"]' },
      },
      {
        title: "Mengisi laporan",
        body: "Tulis judul dan detail laporan Anda selengkap mungkin. Untuk laporan Bug/Kendala, sertakan tingkat dampaknya.",
        target: { page: "/bantuan", selector: '[data-tour="bantuan-detail"]' },
      },
      {
        title: "Mengirim laporan",
        body: "Setelah dikirim, Anda akan menerima nomor tiket (format FB-2026-00001) untuk memantau laporan ini.",
        target: { page: "/bantuan", selector: '[data-tour="bantuan-kirim"]' },
      },
      {
        title: "Memantau laporan",
        body: "Gunakan nomor tiket Anda di halaman 'Masukan Saya' untuk melihat status laporan dan membalas jika tim DTIC meminta informasi tambahan.",
        target: { page: "/bantuan/riwayat", selector: '[data-tour="bantuan-lacak"]' },
        navigateTo: "/bantuan/riwayat",
      },
    ],
  },
  {
    id: "manager-dashboard",
    role: "manager",
    title: "Mengenal Dashboard Manager",
    description: "Kenali ringkasan operasional, indikator antrean QC, dan menu utama area Manager.",
    icon: "LayoutDashboard",
    estimatedMinutes: 2,
    startPage: "/dtic/dashboard",
    completion: { kind: "generic", hubPath: "/dtic/panduan", secondaryAction: { label: "Buka Pengelolaan Pekerjaan", href: "/dtic/orders" } },
    steps: [
      {
        title: "Selamat Datang, Manager",
        body: "Sebagai Manager, Anda memeriksa hasil pekerjaan (QC), mengatur PIC, dan memantau beban kerja tim. Dashboard ini ringkasan operasional pertama yang Anda lihat setiap masuk.",
      },
      {
        title: "Menunggu QC Manager",
        body: "Kartu ini menghitung pekerjaan yang hasilnya sudah diserahkan dan menunggu keputusan Anda (setujui atau minta revisi). Klik untuk melihat daftarnya.",
        target: { page: "/dtic/dashboard", selector: '[data-tour="dash-qc-queue"]' },
      },
      {
        title: "Menunggu Tindakan",
        body: "Gabungan pekerjaan yang belum mulai dikerjakan, menunggu QC, atau perlu revisi — ringkasan cepat semua yang butuh perhatian, lintas status.",
        target: { page: "/dtic/dashboard", selector: '[data-tour="dash-action-needed"]' },
      },
      {
        title: "Pekerjaan terbaru",
        body: "Daftar pengajuan paling baru masuk dari Pemohon. Klik salah satu untuk membuka detailnya langsung dari sini.",
        target: { page: "/dtic/dashboard", selector: '[data-tour="dash-pekerjaan-terbaru"]' },
      },
      {
        title: "Menu Pengelolaan Pekerjaan",
        body: "Menu ini membuka daftar lengkap semua pekerjaan dengan filter dan tab — tempat Anda memeriksa request secara rinci. Mari lanjutkan ke panduan berikutnya.",
        target: { page: "/dtic/dashboard", selector: '[data-tour="nav-orders"]' },
      },
    ],
  },
  {
    id: "manager-memeriksa-request",
    role: "manager",
    title: "Memeriksa Request",
    description: "Cara membuka daftar pekerjaan, menyaring tab yang relevan, dan membaca detail pengajuan.",
    icon: "ListChecks",
    estimatedMinutes: 3,
    startPage: "/dtic/orders",
    completion: { kind: "generic", hubPath: "/dtic/panduan", secondaryAction: { label: "Lanjut ke Keputusan QC", href: "/dtic/orders?view=qc" } },
    steps: [
      {
        title: "Pengelolaan Pekerjaan",
        body: "Halaman ini memuat seluruh pekerjaan yang diajukan Pemohon, dengan filter brand, kategori, prioritas, PIC, deadline, dan status QC. Sebagai Manager, Anda melihat semua pekerjaan (tidak dibatasi per PIC seperti Staff).",
      },
      {
        title: "Tab Perlu Tindakan",
        body: "Menyaring pekerjaan yang belum mulai dikerjakan, menunggu QC, atau perlu revisi — subset dari 'Semua Aktif' yang paling sering perlu diperiksa.",
        target: { page: "/dtic/orders", selector: '[data-tour="orders-tab-action"]' },
      },
      {
        title: "Tab Antrean QC",
        body: "Tab ini khusus menyaring pekerjaan yang hasilnya menunggu keputusan Anda — hanya terlihat untuk Manager dan Super Admin.",
        target: { page: "/dtic/orders", selector: '[data-tour="orders-tab-qc"]' },
      },
      {
        title: "Membuka detail pekerjaan",
        body: "Baris ini membuka detail lengkap sebuah pekerjaan — deskripsi dari Pemohon, spesifikasi, bahan referensi, dan riwayat aktivitas. Tekan \"Berikutnya\" untuk membukanya sekarang.",
        target: { page: "/dtic/orders", selector: '[data-tour="orders-row"]' },
        clickTargetOnAdvance: true,
      },
      {
        title: "Deskripsi dari Pemohon",
        body: "Bagian ini menampilkan kebutuhan Pemohon apa adanya: judul, deskripsi, dan spesifikasi pekerjaan. Periksa kelengkapannya sebelum menilai hasil. (Belum ada pekerjaan terbuka? Kembali ke daftar dan buka salah satu pekerjaan untuk melihat sorotan ini.)",
        target: { page: "/dtic/orders/*", selector: '[data-testid="brief"]' },
      },
      {
        title: "Langkah Berikutnya",
        body: "Masih di halaman detail pekerjaan yang sama: panel ini selalu menunjukkan apa yang sedang ditunggu untuk pekerjaan ini — misalnya menunggu PIC mengerjakan, menunggu keputusan Anda, atau menunggu konfirmasi Pemohon.",
        target: { page: "/dtic/orders/*", selector: '[data-testid="next-step"]' },
      },
    ],
  },
  {
    id: "manager-keputusan-qc",
    role: "manager",
    title: "Memutuskan Hasil QC",
    description: "Memahami Setujui Hasil, Minta Revisi, dan Minta File/Akses — serta dampaknya pada status pekerjaan.",
    icon: "ShieldCheck",
    estimatedMinutes: 3,
    startPage: "/dtic/orders?view=qc",
    completion: { kind: "generic", hubPath: "/dtic/panduan", secondaryAction: { label: "Lihat Pengelolaan PIC", href: "/dtic/distribusi" } },
    steps: [
      {
        title: "Keputusan QC adalah kewenangan Manager",
        body: "Saat PIC mengajukan hasil ke Anda, status pekerjaan berubah menjadi 'Menunggu QC Manager'. Hanya Manager dan Super Admin yang dapat menyetujui atau meminta revisi — PIC tidak dapat memeriksa hasilnya sendiri.",
      },
      {
        title: "Antrean QC",
        body: "Tab ini mengumpulkan seluruh pekerjaan yang benar-benar menunggu keputusan Anda. Buka salah satu untuk memutuskan.",
        target: { page: "/dtic/orders", selector: '[data-tour="orders-tab-qc"]' },
      },
      {
        title: "Status QC pekerjaan",
        body: "Badge ini menunjukkan status pemeriksaan hasil untuk pekerjaan yang sedang Anda buka — terpisah dari status pekerjaan secara umum.",
        target: { page: "/dtic/orders/*", selector: '[data-testid="qc-status"]' },
      },
      {
        title: "Setujui Hasil, Minta Revisi, atau Minta File/Akses",
        body: "Tombol keputusan muncul di panel 'Langkah berikutnya' ini saat hasil sedang menunggu pemeriksaan. 'Setujui Hasil' meneruskan pekerjaan ke Pemohon untuk konfirmasi. 'Minta Revisi' mengembalikannya ke PIC sebagai 'Perlu Revisi Internal' (instruksi revisi wajib diisi). 'Minta File/Akses' mengembalikan ke 'Sedang Dikerjakan' tanpa keputusan kualitas, jika hasil belum dapat diperiksa (misalnya file/akses belum lengkap).",
        target: { page: "/dtic/orders/*", selector: '[data-testid="next-step"]' },
      },
    ],
  },
  {
    id: "manager-pic-monitoring",
    role: "manager",
    title: "Mengelola PIC dan Memantau Beban Kerja",
    description: "Cara melihat dan mengubah penanggung jawab pekerjaan, serta memantau beban kerja tim.",
    icon: "Users",
    estimatedMinutes: 3,
    startPage: "/dtic/distribusi",
    completion: { kind: "generic", hubPath: "/dtic/panduan", secondaryAction: { label: "Lihat Riwayat QC", href: "/dtic/qc-history" } },
    steps: [
      {
        title: "Penanggung jawab pekerjaan",
        body: "PIC awal dipilih oleh Pemohon saat mengajukan. Sebagai Manager, Anda dapat memeriksa dan mengganti PIC bila diperlukan — perubahan selalu memerlukan alasan dan tercatat di audit trail.",
      },
      {
        title: "Menu Distribusi Pekerjaan",
        body: "Halaman ini dirancang khusus untuk meninjau dan mengatur ulang PIC lintas pekerjaan, lengkap dengan rekomendasi beban kerja.",
        target: { page: "/dtic/distribusi", selector: '[data-tour="nav-distribusi"]' },
      },
      {
        title: "Baris pekerjaan & rekomendasi",
        body: "Setiap baris menunjukkan PIC saat ini dan beban kerjanya. Rekomendasi anggota dengan beban lebih ringan hanya bersifat informasi — sistem tidak pernah memindahkan PIC secara otomatis. Tekan \"Berikutnya\" untuk membuka salah satu pekerjaan.",
        target: { page: "/dtic/distribusi", selector: '[data-testid="distribusi-row"]' },
        clickTargetOnAdvance: true,
      },
      {
        title: "Kelola PIC pada detail pekerjaan",
        body: "Penggantian PIC juga dapat dilakukan langsung dari detail pekerjaan lewat panel ini — tambah, hapus, atau ganti anggota tim yang sesuai kategori, dengan alasan wajib diisi. (Belum ada pekerjaan terbuka? Kembali ke Distribusi Pekerjaan dan buka salah satu pekerjaan untuk melihat sorotan ini.)",
        target: { page: "/dtic/orders/*", selector: '[data-testid="pic-panel"]' },
      },
      {
        title: "Menu Beban Kerja Tim",
        body: "Untuk melihat beban kerja seluruh anggota tanpa perlu membuka satu per satu pekerjaan, gunakan menu ini.",
        target: { page: "/dtic/workload", selector: '[data-tour="nav-workload"]' },
        navigateTo: "/dtic/workload",
      },
      {
        title: "Beban kerja per anggota",
        body: "Setiap anggota menunjukkan jumlah pekerjaan aktif dan indikator beban relatif (dibanding anggota lain, bukan ambang kapasitas tetap — lihat catatan di bawah daftar).",
        target: { page: "/dtic/workload", selector: '[data-testid="workload-member"]' },
      },
    ],
  },
  {
    id: "manager-fitur-pendukung",
    role: "manager",
    title: "Riwayat QC dan Fitur Pendukung",
    description: "Riwayat keputusan QC, kalender deadline, daftar anggota DTIC, dan cara membuka kembali panduan ini.",
    icon: "CheckCircle2",
    estimatedMinutes: 2,
    startPage: "/dtic/qc-history",
    completion: { kind: "generic", hubPath: "/dtic/panduan", secondaryAction: { label: "Buka Dashboard", href: "/dtic/dashboard" } },
    steps: [
      {
        title: "Riwayat QC",
        body: "Halaman ini mencatat seluruh keputusan QC yang pernah Anda buat lintas pekerjaan — disetujui, revisi diminta, atau terkendala file/akses — berguna untuk menelusuri kembali keputusan sebelumnya.",
        target: { page: "/dtic/qc-history", selector: '[data-tour="nav-qc_history"]' },
      },
      {
        title: "Kalender",
        body: "Menampilkan deadline pekerjaan dalam tampilan kalender, membantu Anda melihat sebaran tenggat waktu tim secara keseluruhan.",
        target: { page: "/dtic/calendar", selector: '[data-tour="nav-calendar"]' },
        navigateTo: "/dtic/calendar",
      },
      {
        title: "Anggota DTIC",
        body: "Daftar anggota tim DTIC (nama, divisi, tim) yang dapat Anda lihat sewaktu-waktu — hanya untuk referensi, pengelolaan akun tetap kewenangan Super Admin.",
        target: { page: "/dtic/settings/members", selector: '[data-tour="nav-members"]' },
        navigateTo: "/dtic/settings/members",
      },
      {
        title: "Alur kerja Manager, dari awal sampai akhir",
        body: "Ringkasnya: pantau Dashboard → periksa request di Pengelolaan Pekerjaan → putuskan hasil QC → atur PIC dan pantau beban kerja tim → tinjau Riwayat QC bila perlu. Anda dapat membuka kembali panduan ini kapan saja lewat menu 'Panduan Penggunaan'.",
      },
    ],
  },
  {
    id: "staff-dashboard",
    role: "staff",
    title: "Mengenal Dashboard PIC",
    description: "Kenali ringkasan pekerjaan Anda sendiri, cara menemukan tugas yang perlu ditindaklanjuti, dan menu utama.",
    icon: "LayoutDashboard",
    estimatedMinutes: 2,
    startPage: "/dtic/dashboard",
    completion: { kind: "generic", hubPath: "/dtic/panduan", secondaryAction: { label: "Buka Pengelolaan Pekerjaan", href: "/dtic/orders" } },
    steps: [
      {
        title: "Selamat Datang, PIC",
        body: "Sebagai PIC (penanggung jawab pekerjaan), Anda mengerjakan request yang ditugaskan kepada Anda — dari membaca kebutuhan Pemohon sampai mengajukan hasil untuk diperiksa Manager. Dashboard ini HANYA menampilkan pekerjaan yang ditugaskan kepada Anda, bukan seluruh pekerjaan tim.",
      },
      {
        title: "Menunggu Tindakan",
        body: "Kartu ini menghitung pekerjaan Anda yang belum mulai dikerjakan atau perlu revisi — ringkasan cepat semua yang butuh perhatian Anda sekarang.",
        target: { page: "/dtic/dashboard", selector: '[data-tour="dash-action-needed"]' },
      },
      {
        title: "Pekerjaan terbaru",
        body: "Daftar pekerjaan Anda yang paling baru ditugaskan. Klik salah satu untuk membuka detailnya langsung dari sini.",
        target: { page: "/dtic/dashboard", selector: '[data-tour="dash-pekerjaan-terbaru"]' },
      },
      {
        title: "Catatan tentang notifikasi",
        body: "DTIC Nexus belum memiliki pusat notifikasi di dalam aplikasi untuk PIC — tidak ada lonceng atau daftar pesan yang menandai tugas baru secara otomatis. Cara paling andal mengetahui ada pekerjaan baru adalah membuka Dashboard atau Pengelolaan Pekerjaan secara berkala; tim Anda mungkin juga menerima notifikasi Telegram di grup tim (bukan pesan pribadi per PIC).",
      },
      {
        title: "Menu Pengelolaan Pekerjaan",
        body: "Menu ini membuka daftar lengkap pekerjaan Anda dengan filter dan tab — tempat Anda memeriksa tugas secara rinci. Mari lanjutkan ke panduan berikutnya.",
        target: { page: "/dtic/dashboard", selector: '[data-tour="nav-orders"]' },
      },
    ],
  },
  {
    id: "staff-tugas-baru",
    role: "staff",
    title: "Memahami Tugas Baru",
    description: "Cara membaca daftar pekerjaan Anda, membuka detail, dan memahami kebutuhan Pemohon sebelum mulai bekerja.",
    icon: "Search",
    estimatedMinutes: 3,
    startPage: "/dtic/orders",
    completion: { kind: "generic", hubPath: "/dtic/panduan", secondaryAction: { label: "Lihat Kalender Deadline", href: "/dtic/calendar" } },
    steps: [
      {
        title: "Pengelolaan Pekerjaan",
        body: "Halaman ini memuat SELURUH pekerjaan yang ditugaskan kepada Anda — berbeda dari Manager/Super Admin yang melihat pekerjaan semua orang. Pekerjaan yang bukan tanggung jawab Anda tidak akan muncul di sini.",
      },
      {
        title: "Tab Perlu Tindakan",
        body: "Menyaring pekerjaan Anda yang belum mulai dikerjakan atau perlu revisi — subset dari 'Semua Aktif' yang paling sering perlu diperiksa lebih dulu.",
        target: { page: "/dtic/orders", selector: '[data-tour="orders-tab-action"]' },
      },
      {
        title: "Membuka detail pekerjaan",
        body: "Baris ini membuka detail lengkap sebuah pekerjaan — deskripsi dari Pemohon, bahan referensi, tenggat waktu, dan riwayat aktivitas. Tekan \"Berikutnya\" untuk membukanya sekarang.",
        target: { page: "/dtic/orders", selector: '[data-tour="orders-row"]' },
        clickTargetOnAdvance: true,
      },
      {
        title: "Deskripsi dari Pemohon",
        body: "Bagian ini menampilkan kebutuhan Pemohon apa adanya: judul, deskripsi, dan spesifikasi pekerjaan. Baca sampai benar-benar jelas sebelum mulai mengerjakan. (Belum ada pekerjaan terbuka? Kembali ke daftar dan buka salah satu pekerjaan untuk melihat sorotan ini.)",
        target: { page: "/dtic/orders/*", selector: '[data-testid="brief"]' },
      },
      {
        title: "Bahan referensi",
        body: "Masih di halaman detail yang sama: bagian ini berisi dokumen/file yang dilampirkan Pemohon (dan tautan Google Drive bila ada). Ini BUKAN tempat mengunggah hasil pekerjaan Anda — bahan referensi dan hasil pekerjaan sengaja dipisah.",
        target: { page: "/dtic/orders/*", selector: '[data-testid="materials"]' },
      },
      {
        title: "Tenggat waktu dan prioritas",
        body: "Lihat bagian atas halaman detail untuk tenggat waktu dan prioritas pekerjaan — gunakan ini untuk mengatur urutan pengerjaan bila Anda memegang beberapa tugas sekaligus.",
      },
      {
        title: "Jika informasi belum lengkap atau tugas tidak sesuai",
        body: "Bila deskripsi, bahan, atau tenggat waktu terasa belum lengkap, hubungi Pemohon lewat tombol WhatsApp di panel 'Pemohon' (dijelaskan di panduan 'Berkomunikasi dengan Pemohon'). Bila Anda merasa pekerjaan ini salah penempatan atau di luar kewenangan Anda, sampaikan ke Manager — penggantian PIC adalah kewenangan Manager, bukan PIC sendiri.",
      },
    ],
  },
  {
    id: "staff-komunikasi",
    role: "staff",
    title: "Berkomunikasi dengan Pemohon",
    description: "Cara menghubungi Pemohon lewat WhatsApp langsung dari detail pekerjaan — satu-satunya jalur komunikasi langsung yang tersedia saat ini.",
    icon: "MessageCircleQuestion",
    estimatedMinutes: 2,
    startPage: "/dtic/orders",
    completion: { kind: "generic", hubPath: "/dtic/panduan", secondaryAction: { label: "Buka Pengelolaan Pekerjaan", href: "/dtic/orders" } },
    steps: [
      {
        title: "Jalur komunikasi dengan Pemohon",
        body: "DTIC Nexus belum memiliki fitur percakapan/chat di dalam aplikasi. Jalur komunikasi langsung yang tersedia adalah tombol WhatsApp pada detail pekerjaan, yang menyusun pesan otomatis dari data pekerjaan (Anda tetap bisa mengedit sebelum mengirim). Tekan \"Berikutnya\" untuk membuka salah satu pekerjaan Anda.",
        target: { page: "/dtic/orders", selector: '[data-tour="orders-row"]' },
        clickTargetOnAdvance: true,
      },
      {
        title: "Tombol Hubungi via WhatsApp",
        body: "Panel 'Pemohon' ini memuat kontak Pemohon dan tombol WhatsApp — gunakan untuk bertanya, meminta dokumen tambahan, mengonfirmasi ruang lingkup, atau menyampaikan kendala. Membuka WhatsApp hanya menyiapkan pesan; Anda sendiri yang menekan kirim. (Belum ada pekerjaan terbuka? Kembali ke daftar dan buka salah satu pekerjaan untuk melihat sorotan ini.)",
        target: { page: "/dtic/orders/*", selector: '[data-testid="requester"]' },
      },
      {
        title: "Catatan internal (tidak terlihat Pemohon)",
        body: "Terpisah dari komunikasi ke Pemohon, ada juga 'Catatan internal DTIC' pada halaman detail — hanya untuk tim internal (Manager, Staff, Super Admin), TIDAK pernah terlihat oleh Pemohon. Gunakan untuk mendokumentasikan perkembangan atau kendala secara internal.",
      },
      {
        title: "Menjaga komunikasi tetap profesional dan terdokumentasi",
        body: "Praktik baik: sampaikan kendala sedini mungkin, jangan menjanjikan sesuatu di luar kewenangan Anda, dan catat poin penting dari percakapan WhatsApp ke catatan internal supaya rekan tim lain juga mengetahuinya.",
      },
    ],
  },
  {
    id: "staff-mengerjakan",
    role: "staff",
    title: "Mengerjakan dan Memperbarui Status",
    description: "Cara memulai pekerjaan, memperbarui status sesuai progres sebenarnya, dan membaca tahapan pekerjaan.",
    icon: "ListChecks",
    estimatedMinutes: 3,
    startPage: "/dtic/orders",
    completion: { kind: "generic", hubPath: "/dtic/panduan", secondaryAction: { label: "Buka Workboard", href: "/dtic/workboard" } },
    steps: [
      {
        title: "Status mencerminkan kondisi sebenarnya",
        body: "Status pekerjaan dibaca oleh Pemohon dan Manager — perbarui hanya ketika progresnya benar-benar berubah. Jangan mengubah status hanya agar terlihat lebih cepat dari kenyataan. Tekan \"Berikutnya\" untuk membuka salah satu pekerjaan Anda.",
        target: { page: "/dtic/orders", selector: '[data-tour="orders-row"]' },
        clickTargetOnAdvance: true,
      },
      {
        title: "Tahapan pekerjaan",
        body: "Panel ini menampilkan posisi pekerjaan secara visual: siap dikerjakan → sedang dikerjakan → menunggu QC → (bila ada revisi) → disetujui → selesai. (Belum ada pekerjaan terbuka? Kembali ke daftar dan buka salah satu pekerjaan untuk melihat sorotan ini.)",
        target: { page: "/dtic/orders/*", selector: '[data-testid="work-stepper"]' },
      },
      {
        title: "Mengubah status",
        body: "Masih di halaman detail yang sama: tombol-tombol di sini mengubah status sesuai tahap pekerjaan saat ini — misalnya 'Mulai Kerjakan' saat Anda benar-benar mulai mengerjakan. Pilihan yang muncul selalu dihitung ulang oleh server sesuai status saat ini; Anda tidak bisa melompat ke status yang tidak sesuai alur.",
        target: { page: "/dtic/orders/*", selector: '[data-testid="status-changer"]' },
      },
      {
        title: "Langkah Berikutnya",
        body: "Panel ini (di atas tombol status) selalu menunjukkan apa yang sedang ditunggu untuk pekerjaan ini saat ini — gunakan sebagai pengingat cepat tanpa harus membaca seluruh riwayat.",
        target: { page: "/dtic/orders/*", selector: '[data-testid="next-step"]' },
      },
      {
        title: "Menangani hambatan",
        body: "Bila ada hambatan (dokumen Pemohon belum lengkap, menunggu jawaban, kendala teknis), jangan biarkan pekerjaan diam tanpa catatan — sampaikan ke Pemohon lewat WhatsApp dan catat di 'Catatan internal DTIC' supaya tim lain tahu pekerjaan ini sedang menunggu pihak lain, bukan terbengkalai.",
      },
    ],
  },
  {
    id: "staff-submit-qc",
    role: "staff",
    title: "Mengunggah Hasil dan Mengajukan QC",
    description: "Cara mengunggah dokumen hasil pekerjaan dan mengajukannya untuk diperiksa Manager.",
    icon: "FilePlus2",
    estimatedMinutes: 3,
    startPage: "/dtic/orders",
    completion: { kind: "generic", hubPath: "/dtic/panduan", secondaryAction: { label: "Lihat Riwayat Pekerjaan", href: "/dtic/workboard" } },
    steps: [
      {
        title: "Sebelum mengajukan QC",
        body: "Periksa sebelum mengajukan: (1) file hasil sudah diunggah dan benar-benar versi terbaru, (2) file dapat dibuka, (3) nama file jelas, (4) informasi pekerjaan yang dirujuk sudah sesuai. QC adalah pemeriksaan kualitas oleh Manager sebelum hasil diteruskan ke Pemohon — bukan langkah formalitas. Tekan \"Berikutnya\" untuk membuka salah satu pekerjaan Anda.",
        target: { page: "/dtic/orders", selector: '[data-tour="orders-row"]' },
        clickTargetOnAdvance: true,
      },
      {
        title: "Hasil pekerjaan",
        body: "Bagian ini TERPISAH dari bahan referensi Pemohon: di sinilah file output yang Anda hasilkan ditampilkan, dengan riwayat setiap kali Anda mengunggah. (Belum ada pekerjaan terbuka? Kembali ke daftar dan buka salah satu pekerjaan untuk melihat sorotan ini.)",
        target: { page: "/dtic/orders/*", selector: '[data-testid="results"]' },
      },
      {
        title: "Mengunggah dan menyerahkan hasil",
        body: "Masih di halaman detail yang sama, di panel 'Langkah berikutnya': setelah pekerjaan mulai dikerjakan, tombol 'Upload & Serahkan Hasil' muncul di sini. Tombol ini membuka dialog untuk mengunggah file hasil (atau memilih yang sudah ada), lalu memilih tujuan: ke Manager untuk QC (opsional — status menjadi 'Menunggu QC Manager') atau langsung ke Pemohon lewat WhatsApp sebagai draf minta koreksi atau hasil final. Keputusan dan balasannya tercatat di status, Alur koreksi, dan riwayat aktivitas pekerjaan ini.",
        target: { page: "/dtic/orders/*", selector: '[data-testid="next-step"]' },
      },
      {
        title: "Jika unggahan gagal",
        body: "Bila unggah gagal (ukuran file terlalu besar atau jenis file tidak didukung), aplikasi menampilkan pesan error yang menjelaskan sebabnya — perbaiki file sesuai pesan tersebut lalu coba lagi. Pengajuan QC tidak akan berhasil sebelum file hasil benar-benar tersimpan.",
      },
    ],
  },
  {
    id: "staff-revisi-selesai",
    role: "staff",
    title: "Revisi dan Penyelesaian Pekerjaan",
    description: "Cara menindaklanjuti permintaan revisi dari Manager dan menyelesaikan pekerjaan setelah hasil disetujui.",
    icon: "CheckCircle2",
    estimatedMinutes: 3,
    startPage: "/dtic/orders",
    completion: { kind: "generic", hubPath: "/dtic/panduan", secondaryAction: { label: "Kembali ke Dashboard", href: "/dtic/dashboard" } },
    steps: [
      {
        title: "Jika Manager meminta revisi",
        body: "Status 'Perlu Revisi Internal' berarti Manager menilai hasil belum siap diteruskan ke Pemohon. Catatan revisi tercatat di riwayat aktivitas pekerjaan — baca catatannya untuk tahu persis bagian mana yang perlu diperbaiki. Tekan \"Berikutnya\" untuk membuka salah satu pekerjaan Anda.",
        target: { page: "/dtic/orders", selector: '[data-tour="orders-row"]' },
        clickTargetOnAdvance: true,
      },
      {
        title: "Status QC",
        body: "Badge ini menunjukkan status pemeriksaan hasil terkini, terpisah dari status pekerjaan secara umum. (Belum ada pekerjaan terbuka? Kembali ke daftar dan buka salah satu pekerjaan untuk melihat sorotan ini.)",
        target: { page: "/dtic/orders/*", selector: '[data-testid="qc-status"]' },
      },
      {
        title: "Mengajukan ulang setelah revisi",
        body: "Setelah memperbaiki dan mengunggah versi baru di bagian 'Hasil pekerjaan', ajukan ulang untuk QC lewat tombol yang sama seperti pengajuan pertama kali. Versi sebelumnya tetap tersimpan di riwayat — tidak ditimpa — supaya Manager dapat membandingkan bila perlu.",
        target: { page: "/dtic/orders/*", selector: '[data-testid="next-step"]' },
      },
      {
        title: "Setelah hasil disetujui",
        body: "Ketika Manager menyetujui hasil, pekerjaan belum otomatis 'Selesai' — Anda masih perlu memastikan hasil benar-benar diserahkan ke Pemohon dan menekan 'Selesaikan Pekerjaan' setelah seluruh tanggung jawab Anda untuk pekerjaan ini tuntas (ada checklist konfirmasi sebelum tombol ini aktif).",
      },
      {
        title: "Praktik terbaik PIC",
        body: "Ringkasnya: baca instruksi sampai benar-benar jelas sebelum mulai, perbarui status sesuai kondisi nyata, jaga nama dan versi file tetap konsisten, sampaikan kendala sedini mungkin, dan jangan menganggap pekerjaan selesai hanya karena file sudah diunggah — tunggu hasil QC dan konfirmasi Pemohon. Anda dapat membuka kembali panduan ini kapan saja lewat menu 'Panduan Penggunaan'.",
      },
    ],
  },
];

export function tutorialsForRole(role: TutorialRole): Tutorial[] {
  return TUTORIALS.filter((t) => t.role === role);
}

export function getTutorial(id: string): Tutorial | undefined {
  return TUTORIALS.find((t) => t.id === id);
}

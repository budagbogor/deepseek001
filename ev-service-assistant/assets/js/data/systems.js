/* =========================================================
   Data panduan sistem mobil listrik (dibaca oleh app.js).

   Prinsip penyusunan:
   - Prosedur bersifat umum dan selaras dengan standar publik yang disebut di `refs`.
   - Nilai spesifik (torsi, nilai DTC, interval, jenis fluida, nilai resistansi) TIDAK
     ditulis di sini karena bergantung model dan tahun produksi. Ambil dari repair
     manual resmi model terkait melalui field `verify`.
   ========================================================= */
window.EV_SYSTEMS = [
  {
    id: 'hv-battery',
    icon: '🔋',
    title: 'Baterai Tegangan Tinggi (HV Battery Pack)',
    function: 'Menyimpan energi listrik untuk motor traksi dan sistem pendukung.',
    components: [
      'Modul sel Li-ion (umumnya NMC atau LFP)',
      'Battery Management System (BMS)',
      'Kontaktor HV (main positif, negatif, dan pre-charge)',
      'Service disconnect / service plug',
      'Pendingin baterai (liquid atau air)'
    ],
    steps: [
      'Pastikan kendaraan OFF, kunci di luar area kerja, dan parking brake aktif.',
      'Lepaskan service disconnect sesuai lokasi di manual model.',
      'Tunggu waktu discharge yang ditentukan manual (praktik umum minimal 10 menit).',
      'Ukur tegangan di konektor HV dengan multimeter yang sesuai rating HV (CAT III atau lebih).',
      'Pasang tag LOTO dan tutup konektor HV yang terbuka dengan penutup isolasi.'
    ],
    cautions: [
      'Jangan membuka casing baterai tanpa pelatihan dan prosedur resmi.',
      'Baterai yang rusak, bengkok, atau basah harus ditangani sesuai prosedur penanganan baterai rusak.'
    ],
    verify: ['Lokasi service disconnect', 'Waktu discharge pasti', 'Prosedur pembukaan dan pemasangan kembali pack'],
    refs: ['ISO 6469-3', 'SAE J2344', 'Repair manual resmi model']
  },
  {
    id: 'traction-motor',
    icon: '⚙️',
    title: 'Motor Traksi & Inverter',
    function: 'Mengubah energi listrik dari baterai menjadi gerak mekanik, dan sebaliknya saat regenerasi.',
    components: [
      'Motor sinkron magnet permanen (PMSM) atau induksi',
      'Inverter (DC ke AC)',
      'Sensor posisi rotor (resolver atau encoder)',
      'Reducer (transmisi satu kecepatan umumnya)',
      'Sirkuit pendingin motor dan inverter'
    ],
    steps: [
      'Lakukan LOTO HV terlebih dahulu sebelum menyentuh konektor fase motor.',
      'Periksa kebocoran cairan pendingin di sekitar motor dan inverter.',
      'Dengarkan suara abnormal saat kendaraan READY (bantalan, gigi reducer).',
      'Baca data live via scan tool: suhu motor, kecepatan rotor, dan arus fase.',
      'Ukur resistansi isolasi fase ke ground hanya dengan megger dan prosedur yang diizinkan manual.'
    ],
    cautions: [
      'Motor dapat menghasilkan tegangan saat berputar. Jangan memutar roda dalam kondisi HV terhubung.',
      'Pengukuran isolasi dengan megger harus dilakukan saat sistem HV terisolasi penuh.'
    ],
    verify: ['Nilai resistansi isolasi acuan', 'Spesifikasi cairan pendingin', 'Kode DTC inverter'],
    refs: ['ISO 6469-3', 'SAE J2344', 'Repair manual resmi model']
  },
  {
    id: 'obc',
    icon: '🔌',
    title: 'On-Board Charger (OBC)',
    function: 'Mengubah AC dari stasiun pengisian atau colokan rumah menjadi DC untuk mengisi baterai HV.',
    components: [
      'Penyearah (rectifier) dan koreksi faktor daya (PFC)',
      'Konverter DC internal',
      'Kontrol pilot (CP/PP) dan komunikasi dengan EVSE',
      'Konektor charging dan kabel'
    ],
    steps: [
      'Baca kode error OBC via scan tool dan catat kode persis beserta data freeze frame.',
      'Ukur tegangan input AC pada titik yang ditentukan manual, dengan kendaraan dalam kondisi aman.',
      'Periksa konektor charging dari korosi, panas berlebih, dan kerusakan fisik.',
      'Verifikasi sinyal pilot dengan alat uji EVSE yang sesuai.',
      'Uji pengisian pada beberapa level arus dan catat suhu konektor.'
    ],
    cautions: [
      'Jangan melepas konektor charging saat pengisian berlangsung.',
      'Gunakan alat uji EVSE yang sesuai standar IEC 61851 atau SAE J1772.'
    ],
    verify: ['Tegangan input dan arus maksimum per model', 'Daftar kode DTC OBC'],
    refs: ['IEC 61851', 'SAE J1772', 'Repair manual resmi model']
  },
  {
    id: 'dcdc',
    icon: '🔄',
    title: 'DC-DC Converter',
    function: 'Menurunkan tegangan HV menjadi tegangan 12V untuk sistem kelistrikan bodi dan pengisian aki 12V.',
    components: [
      'Konverter DC-DC (HV ke 12V)',
      'Fuse dan relay sisi 12V',
      'Aki 12V (auxiliary battery)',
      'Konektor sinyal dan kontrol'
    ],
    steps: [
      'Dengan kendaraan READY, ukur tegangan keluaran DC-DC pada terminal 12V dan bandingkan dengan nilai acuan manual.',
      'Periksa fuse 12V yang terkait DC-DC.',
      'Baca DTC terkait DC-DC via scan tool.',
      'Jika keluaran 0V, periksa tegangan masukan HV (setelah prosedur keselamatan) dan konektor.',
      'Periksa kondisi aki 12V, karena aki lemah dapat membuat kendaraan sulit READY.'
    ],
    cautions: [
      'Pengukuran sisi HV hanya boleh dilakukan oleh teknisi yang sudah terlatih dengan APD lengkap.'
    ],
    verify: ['Nilai tegangan keluaran acuan', 'Kapasitas dan tipe aki 12V'],
    refs: ['ISO 6469-3', 'Repair manual resmi model']
  },
  {
    id: 'bms',
    icon: '📊',
    title: 'Battery Management System (BMS)',
    function: 'Memantau dan melindungi baterai: tegangan sel, suhu, SOC, SOH, balancing, dan kontrol kontaktor.',
    components: [
      'Sensor tegangan sel dan modul',
      'Sensor suhu baterai',
      'Unit kontrol BMS dan jalur komunikasi (CAN)',
      'Kontrol kontaktor HV'
    ],
    steps: [
      'Baca data via scan tool: tegangan tiap sel atau modul, suhu min dan maks, SOC, dan SOH.',
      'Bandingkan selisih tegangan antar sel dengan ambang batas di manual model. Selisih besar menandakan imbalance.',
      'Periksa konektor BMS dan harness dari kerusakan dan korosi.',
      'Hapus DTC hanya setelah akar masalah diperbaiki, lalu lakukan prosedur kalibrasi atau learning bila diperlukan.'
    ],
    cautions: [
      'Penggantian sel eceran pada baterai tua umumnya tidak efektif. Pertimbangkan penggantian modul atau pack.'
    ],
    verify: ['Ambang batas selisih tegangan sel', 'Prosedur learning atau kalibrasi per model', 'Daftar DTC BMS'],
    refs: ['SAE J2344', 'Repair manual resmi model']
  },
  {
    id: 'pdu',
    icon: '🔀',
    title: 'Power Distribution Unit (PDU)',
    function: 'Mendistribusikan daya HV dari baterai ke motor, OBC, DC-DC, kompresor A/C, dan heater.',
    components: [
      'Busbar HV',
      'Fuse HV',
      'Kontaktor dan relay',
      'Konektor HV'
    ],
    steps: [
      'Setelah LOTO HV, periksa kontinuitas fuse HV sesuai petunjuk manual.',
      'Periksa konektor dari korosi, pelunakan isolasi, atau bekas panas berlebih.',
      'Baca DTC terkait PDU via scan tool.'
    ],
    cautions: [
      'Jangan mengganti fuse HV dengan rating berbeda dari spesifikasi.'
    ],
    verify: ['Rating fuse HV', 'Nilai torsi baut busbar'],
    refs: ['ISO 6469-3', 'Repair manual resmi model']
  },
  {
    id: 'thermal',
    icon: '🌡️',
    title: 'Sistem Thermal Management',
    function: 'Menjaga suhu optimal baterai, motor, inverter, dan OBC.',
    components: [
      'Pompa coolant (elektrik)',
      'Radiator dan chiller',
      'Heater PTC',
      'Katup ekspansi dan katup pengatur aliran',
      'Kompresor A/C (juga untuk pendinginan baterai)'
    ],
    steps: [
      'Periksa level dan kondisi coolant (warna, endapan, bau). Gunakan jenis coolant sesuai manual.',
      'Pastikan pompa coolant berjalan saat kendaraan READY.',
      'Baca data suhu baterai, motor, dan inverter via scan tool saat operasi.',
      'Periksa jalur coolant dari kebocoran dan sambungan selang.'
    ],
    cautions: [
      'Buka tutup reservoir hanya saat sistem dingin.',
      'Coolant bersifat toksik. Tampung dan buang sesuai aturan lingkungan.'
    ],
    verify: ['Jenis dan spesifikasi coolant', 'Kapasitas sistem', 'Suhu kerja normal per komponen'],
    refs: ['Repair manual resmi model']
  },
  {
    id: 'brake-regen',
    icon: '🛑',
    title: 'Sistem Rem & Regenerative Braking',
    function: 'Rem hidrolik konvensional dan regenerative braking (motor berfungsi sebagai generator saat deselerasi).',
    components: [
      'Rem hidrolik (piringan, kampas, kaliper)',
      'Booster rem (umumnya elektrik atau vakum)',
      'Modul kontrol regen',
      'Sensor pedal rem dan pedal gas'
    ],
    steps: [
      'Periksa ketebalan kampas rem dan kondisi piringan.',
      'Uji fungsi regenerative braking saat pedal gas dilepas, dengan memperhatikan mode regen yang aktif.',
      'Baca DTC sistem rem dan regen via scan tool.',
      'Periksa level dan kondisi minyak rem. Jenis minyak rem harus sesuai spesifikasi manual.'
    ],
    cautions: [
      'Pada kendaraan dengan booster elektrik, jangan lakukan pemompaan pedal rem tanpa kendaraan siap sesuai prosedur manual.'
    ],
    verify: ['Jenis minyak rem', 'Prosedur bleeding dan kalibrasi regen per model'],
    refs: ['Repair manual resmi model']
  }
];

// Dipasang sebelum halaman digambar agar mode terang tidak berkedip gelap dulu.
// Berkas terpisah karena CSP produksi melarang skrip inline. Kunci & warna sama dengan src/ui/theme.ts.
try {
  if (localStorage.getItem('team-kpi-theme') === 'light') {
    document.documentElement.dataset.theme = 'light'
    document.querySelector('meta[name="theme-color"]').content = '#f4f4f4'
  }
} catch {
  // Penyimpanan diblokir: tetap mode gelap.
}

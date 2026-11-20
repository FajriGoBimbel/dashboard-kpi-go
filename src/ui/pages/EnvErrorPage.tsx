/** Halaman error konfigurasi ENV (PRD 3.1). Tidak pernah menampilkan nilai variabel. */
export function EnvErrorPage({ issues }: { issues: { variable: string; message: string }[] }) {
  return (
    <main className="mx-auto max-w-2xl p-6">
      <div className="card p-6">
        <h1 className="text-xl font-semibold text-bad">Konfigurasi belum lengkap</h1>
        <p className="mt-2 text-sm text-muted">
          Variabel berikut di <code>.env.local</code> kurang atau salah. Perbaiki lalu restart dev server (<code>bun run dev</code>) atau build ulang.
        </p>
        <table className="table mt-4">
          <thead>
            <tr>
              <th>Variabel</th>
              <th>Masalah</th>
            </tr>
          </thead>
          <tbody>
            {issues.map((i) => (
              <tr key={i.variable + i.message}>
                <td>
                  <code>{i.variable}</code>
                </td>
                <td>{i.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-xs text-muted">
          Lihat <code>.env.example</code>. Ingat: semua variabel <code>VITE_*</code> tertanam di bundle; jangan publikasikan aplikasi ini.
        </p>
      </div>
    </main>
  )
}

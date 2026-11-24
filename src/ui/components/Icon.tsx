/** Ikon garis 24x24, mengikuti warna teks. Hanya hiasan: label teks selalu ada di sebelahnya. */
const PATHS = {
  overview: ['M4 4h7v9H4z', 'M15 4h5v5h-5z', 'M15 13h5v7h-5z', 'M4 17h7v3H4z'],
  members: ['M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M2.5 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1', 'M16 4.3a3.5 3.5 0 0 1 0 6.4', 'M18.5 14.4a5 5 0 0 1 3 4.6v1'],
  standup: ['M9 4h6v3H9z', 'M9 5H5v16h14V5h-4', 'M8.5 14l2.5 2.5 4.5-5'],
  report: ['M4 6h16v15H4z', 'M4 10.5h16', 'M8 3v5', 'M16 3v5', 'M8 18v-2', 'M12 18v-4', 'M16 18v-3'],
  incomplete: ['M12 3.5L2.5 20h19z', 'M12 10v4.5', 'M12 17.2v.1'],
  sync: ['M20 11a8 8 0 0 0-14.3-4L3.5 9.5', 'M3.5 4v5.5H9', 'M4 13a8 8 0 0 0 14.3 4l2.2-2.5', 'M20.5 20v-5.5H15'],
  settings: ['M3 7h9', 'M18 7h3', 'M15 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M3 17h3', 'M12 17h9', 'M9 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  moon: ['M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z'],
  sun: ['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 2.5v2', 'M12 19.5v2', 'M2.5 12h2', 'M19.5 12h2', 'M5.3 5.3l1.4 1.4', 'M17.3 17.3l1.4 1.4', 'M5.3 18.7l1.4-1.4', 'M17.3 6.7l1.4-1.4'],
  left: ['M14.5 6l-6 6 6 6'],
  right: ['M9.5 6l6 6-6 6'],
  filter: ['M4 6h16', 'M7 12h10', 'M10 18h4'],
  search: ['M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z', 'M15.5 15.5L20 20'],
  print: ['M7 8V3h10v5', 'M7 17H4V8h16v9h-3', 'M7 14h10v7H7z'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, className = 'h-[18px] w-[18px]' }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}

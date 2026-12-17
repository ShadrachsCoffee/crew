// Store list and hours from docs/stores.md (shared by the seed scripts).
import { readFileSync } from 'node:fs'

const hm = (s: string) => {
  const m = /(\d+):(\d+)\s*(AM|PM)/i.exec(s)!
  return ((Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(m[2])
}

export function storesFromDoc() {
  return readFileSync(new URL('../docs/stores.md', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => /^\| \d+ \|/.test(l))
    .map((l) => l.split('|').slice(1, -1).map((x) => x.trim()))
    .map(([num, name, address, phone, wk, sat]) => {
      const [wo, wc] = wk.split('–').map((x) => hm(x))
      const [so, sc] = sat.split('–').map((x) => hm(x))
      return { id: Number(num), name, address, phone: phone === '—' ? null : phone, weekdayOpen: wo, weekdayClose: wc, saturdayOpen: so, saturdayClose: sc }
    })
}

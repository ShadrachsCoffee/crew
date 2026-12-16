import { MONTH_NAMES } from '../../../shared/birthdays'
import { useEffect, useState } from 'react'
import { api, useAction, useApi, type Birthday } from '../lib/api'
import { Button, ErrorNote, Icon, Panel, Select, toast } from '../ui/kit'

/** Birthdays (shared/birthdays.ts): month and day only, no year. */

const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const pad = (n: number) => String(n).padStart(2, '0')

/** Month and day pickers for the person form. Value is 'MM-DD' or ''. */
export function BirthdayField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const month = value ? Number(value.slice(0, 2)) : 0
  const day = value ? Number(value.slice(3)) : 0
  const set = (m: number, d: number) => onChange(m ? `${pad(m)}-${pad(Math.min(d || 1, DAYS[m - 1]))}` : '')
  return (
    <div className="flex gap-2">
      <Select aria-label="Birthday month" value={month} onChange={(e) => set(Number(e.target.value), day)} className="flex-1">
        <option value={0}>Not set</option>
        {MONTH_NAMES.map((m, i) => (
          <option key={m} value={i + 1}>
            {m}
          </option>
        ))}
      </Select>
      <Select aria-label="Birthday day" value={day} disabled={!month} onChange={(e) => set(month, Number(e.target.value))} className="w-20">
        {!month && <option value={0}>Day</option>}
        {Array.from({ length: month ? DAYS[month - 1] : 0 }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </Select>
    </div>
  )
}

/** A day's birthday line on My schedule, for everyone at the shop. */
export function BirthdayNote({ b }: { b: Birthday }) {
  return (
    <div className="mt-1.5 flex items-center gap-1.5 text-[12.5px]">
      <Icon name="cake" className="h-4 w-4 shrink-0 text-accent" />
      <span>{b.mine ? <span className="font-medium">Happy birthday from your crew!</span> : <>It's <span className="font-medium">{b.name}</span>'s birthday. Wish them a happy one!</>}</span>
    </div>
  )
}

/** Schedule builder day header: whose birthday it is. */
export function BirthdayHeaderBadge({ birthdays }: { birthdays: Birthday[] }) {
  if (!birthdays.length) return null
  const names = birthdays.map((b) => b.name).join(', ')
  return (
    <div className="mt-1 flex items-center gap-1 truncate text-[11px] font-normal text-muted" title={`Birthday: ${names}`}>
      <Icon name="cake" className="h-3.5 w-3.5 shrink-0 text-accent" />
      <span className="truncate">{names}</span>
    </div>
  )
}

/** Me → Availability: set your own birthday (or leave it blank so it isn't shown). */
export function MyBirthdayPanel() {
  const q = useApi<{ birthday: string | null }>('/me/birthday')
  const [value, setValue] = useState('')
  useEffect(() => setValue(q.data?.birthday ?? ''), [q.data?.birthday])
  const save = useAction(() => api<{ birthday: string | null }>('/me/birthday', { method: 'PUT', body: { birthday: value || null } }))
  if (!q.data) return null
  const changed = value !== (q.data.birthday ?? '')
  return (
    <Panel title="Your birthday" actions={<span className="text-[12px] text-muted">Optional</span>}>
      <p className="mb-3 text-[13px] text-muted">Month and day only. On your birthday your shop sees it on the schedule so they can celebrate with you. Leave it blank if you'd rather not.</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[15rem] flex-1">
          <BirthdayField value={value} onChange={setValue} />
        </div>
        <Button variant="primary" disabled={!changed} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: (r) => toast(r.birthday ? 'Birthday saved.' : 'Birthday removed.') })}>
          Save
        </Button>
      </div>
      <ErrorNote error={save.error} />
    </Panel>
  )
}

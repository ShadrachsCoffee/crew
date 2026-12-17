import { useState } from 'react'
import { ROLE_LABEL, type Role } from '../../../shared/constants'
import { fmtMoney } from '../../../shared/dates'
import { api, useAction, useApi } from '../lib/api'
import { Button, ErrorNote, Field, Textarea, toast } from '../ui/kit'

/**
 * Promote Trainee → Barista or Barista → Animal directly (shared/promotions.ts): no regional approval. The wage rises to
 * the starting wage admins set for the new role; anything higher is still a recommendation to the regional.
 */
interface Preview {
  toRole: Role | null
  fromWageCents?: number | null
  toWageCents?: number | null
  startingCents?: number | null
}

export function PromoteNow({ personId, firstName, onDone }: { personId: number; firstName: string; onDone: () => void }) {
  const q = useApi<Preview>(`/team/${personId}/promote`)
  const [reason, setReason] = useState('')
  const promote = useAction(() => api(`/team/${personId}/promote`, { body: { reason } }))
  const p = q.data
  if (!p?.toRole) return null
  const role = ROLE_LABEL[p.toRole]
  const wageLine =
    p.fromWageCents == null && p.toWageCents == null
      ? null
      : p.startingCents == null
        ? `Wage stays ${fmtMoney(p.fromWageCents ?? null)} (no starting wage set for ${role}).`
        : p.toWageCents !== p.fromWageCents
          ? `Wage goes from ${fmtMoney(p.fromWageCents ?? null)} to ${fmtMoney(p.toWageCents ?? null)}, the ${role} starting wage.`
          : `Wage stays ${fmtMoney(p.fromWageCents ?? null)} (already at or above the ${role} starting wage of ${fmtMoney(p.startingCents)}).`
  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-line p-3">
      <div className="text-[13.5px] font-medium">Promote {firstName} to {role}</div>
      <p className="text-[12.5px] text-muted">
        You can do this yourself; it doesn't need your regional manager. {wageLine} For more than the starting wage, send a recommendation instead.
      </p>
      <Field label="Why are they ready? (required)">
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <ErrorNote error={promote.error} />
      <div>
        <Button variant="primary" disabled={!reason.trim()} loading={promote.isPending} onClick={() => promote.mutate(undefined, { onSuccess: () => (toast(`${firstName} is now a ${role}.`), onDone()) })}>
          Promote to {role}
        </Button>
      </div>
    </div>
  )
}

/** The wage per role admins set (Settings → Rules). Empty until loaded; null = not set. */
export function useRoleWages(): Partial<Record<Role, number | null>> {
  return useApi<Partial<Record<Role, number | null>>>('/team/role-wages').data ?? {}
}

/** The wage to start a form from when a role is picked: the role's wage, but never below what they make now. */
export function wageForRole(role: Role | '' | null, currentCents: number | null, roleWages: Partial<Record<Role, number | null>>): number | null {
  const w = role ? (roleWages[role] ?? null) : null
  if (w == null) return currentCents
  return currentCents == null ? w : Math.max(currentCents, w)
}

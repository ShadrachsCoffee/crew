import { and, eq, isNotNull } from 'drizzle-orm'
import * as schema from '../db/schema'
import type { DB } from './core'
import { birthdaysOn } from '../../../shared/birthdays'

export interface BirthdayOut {
  date: string
  userId: number
  name: string // first name and last initial
  mine: boolean
}

/** Active people at a store whose birthday is celebrated on one of `days`. */
export async function storeBirthdays(db: DB, storeId: number, days: string[], viewerId: number): Promise<BirthdayOut[]> {
  const people = await db
    .select({ id: schema.users.id, firstName: schema.users.firstName, lastName: schema.users.lastName, birthday: schema.users.birthday })
    .from(schema.users)
    .where(and(eq(schema.users.storeId, storeId), eq(schema.users.active, true), isNotNull(schema.users.birthday)))
  return birthdaysOn(people, days).map(({ date, person: p }) => ({ date, userId: p.id, name: `${p.firstName} ${p.lastName.charAt(0)}.`, mine: p.id === viewerId }))
}

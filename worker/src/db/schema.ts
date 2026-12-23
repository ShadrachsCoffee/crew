import { sqliteTable, text, integer, real, index, uniqueIndex, primaryKey } from 'drizzle-orm/sqlite-core'

// Conventions: timestamps are UTC epoch milliseconds; money is integer cents; durations are minutes.
// Calendar dates (business days, hire dates) are 'YYYY-MM-DD' strings in the store's local time zone.

export const stores = sqliteTable('stores', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  phone: text('phone'),
  timezone: text('timezone').notNull().default('America/Chicago'),
  // Customer opening hours as minutes from local midnight.
  weekdayOpen: integer('weekday_open').notNull(),
  weekdayClose: integer('weekday_close').notNull(),
  saturdayOpen: integer('saturday_open').notNull(),
  saturdayClose: integer('saturday_close').notNull(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  // 'hq' is Headquarters: no schedule, tablet or regional; its people clock in from their own devices.
  kind: text('kind', { enum: ['store', 'hq'] }).notNull().default('store'),
  // Shop layout (one or two drive-thru lanes, which other positions are used). Null = default. shared/shopLayout.ts
  layout: text('layout', { mode: 'json' }).$type<import('../../../shared/shopLayout').ShopLayout>(),
  // The shop's own email (e.g. caraway@…): the warehouse's replies to a pick list go here (docs/orders.md).
  email: text('email'),
  // Touchpoint service ID (e.g. sc003) in the shared "touchpoint" database the insights sync fills. Null = no automatic feed.
  touchpointServiceId: text('touchpoint_service_id'),
})

export const users = sqliteTable(
  'users',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    phone: text('phone').notNull(), // E.164, e.g. +18705551234
    access: text('access', { enum: ['owner', 'admin', 'regional', 'manager', 'crew'] }).notNull().default('crew'),
    role: text('role', {
      enum: ['trainee', 'barista', 'animal', 'shift_leader', 'assistant_manager', 'manager'],
    }),
    storeId: integer('store_id').references(() => stores.id),
    wageCents: integer('wage_cents'),
    hireDate: text('hire_date'),
    lastReviewDate: text('last_review_date'),
    lastRaiseDate: text('last_raise_date'),
    // The day they started at their current role and wage (hire, last raise or last promotion): raise checks count from it.
    gradeSince: text('grade_since'),
    pinHash: text('pin_hash'),
    // Warehouse orders: null = by role (Store Managers and Assistant Managers can order); true/false = set by the
    // store manager in Team (Dustin, Dec 15, 2026). Store Managers can always order.
    canOrder: integer('can_order', { mode: 'boolean' }),
    // Name as Touchpoint writes it ("First Last"), when it differs from the Crew name. Used to match timecards.
    touchpointName: text('touchpoint_name'),
    // Touchpoint employee ID (e.g. sc003~…) from the automatic feed, remembered once matched.
    touchpointEmployeeId: text('touchpoint_employee_id'),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    // When someone is deactivated: their last day and why (turnover reporting, shared/managerStats.ts).
    leftDate: text('left_date'),
    leftReason: text('left_reason', { enum: ['quit', 'let_go', 'no_show', 'moved', 'school', 'other'] }),
    leftNote: text('left_note'),
    lastSignInAt: integer('last_sign_in_at'), // new-hire checklist (docs/team-records.md)
    // Leadership bench (docs/team-records.md §7): ready for the next role, waiting for a spot. Only counts while role = benchRole.
    benchRole: text('bench_role'),
    benchSince: text('bench_since'),
    benchNote: text('bench_note'),
    // Birthday, month and day only ('MM-DD', no year): shown on the shop's schedules that day (shared/birthdays.ts).
    birthday: text('birthday'),
    // Profile (Dustin, Dec 21, 2026; docs/profiles.md): a short bio in their own words, and when the photo last changed
    // (null = no photo; the photo itself is in user_photos). Seen by the person and the leaders who can open their page.
    bio: text('bio'),
    photoAt: integer('photo_at'),
    // Hides the daily Bible verse on their own screens (shared/verses.ts).
    hideVerse: integer('hide_verse', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('users_phone_unique').on(t.phone),
    uniqueIndex('users_store_pin_unique').on(t.storeId, t.pinHash),
    index('users_store_idx').on(t.storeId),
  ],
)

export const regionalStores = sqliteTable(
  'regional_stores',
  {
    userId: integer('user_id').notNull().references(() => users.id),
    storeId: integer('store_id').notNull().references(() => stores.id),
  },
  (t) => [primaryKey({ columns: [t.userId, t.storeId] })],
)

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(), // SHA-256 of the cookie token
  userId: integer('user_id').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
})

// Only used when AUTH_MODE=demo (Twilio Verify stores its own codes).
export const loginCodes = sqliteTable('login_codes', {
  phone: text('phone').primaryKey(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: integer('expires_at').notNull(),
})

export const devices = sqliteTable('devices', {
  id: text('id').primaryKey(), // SHA-256 of the device cookie token
  storeId: integer('store_id').notNull().references(() => stores.id),
  name: text('name').notNull(),
  registeredBy: integer('registered_by').notNull().references(() => users.id),
  createdAt: integer('created_at').notNull(),
  revokedAt: integer('revoked_at'),
})

export const weeks = sqliteTable(
  'weeks',
  {
    storeId: integer('store_id').notNull().references(() => stores.id),
    weekStart: text('week_start').notNull(), // Monday, YYYY-MM-DD
    status: text('status', { enum: ['draft', 'published'] }).notNull().default('draft'),
    publishedAt: integer('published_at'),
    editedSincePublish: integer('edited_since_publish', { mode: 'boolean' }).notNull().default(false),
    // Publishing deadline tracking (docs/schedule-deadlines.md). Re-publishing doesn't change the first publish.
    firstPublishedAt: integer('first_published_at'),
    firstPublishedBy: integer('first_published_by').references(() => users.id),
    publishCount: integer('publish_count').notNull().default(0),
    editCount: integer('edit_count').notNull().default(0),
    buildMinutes: integer('build_minutes').notNull().default(0), // active editing time; gaps over 10 min don't count
    lastEditAt: integer('last_edit_at'),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.weekStart] })],
)

export const shifts = sqliteTable(
  'shifts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id').notNull().references(() => stores.id),
    userId: integer('user_id').notNull().references(() => users.id),
    date: text('date').notNull(), // local business date
    startsAt: integer('starts_at').notNull(), // UTC ms
    endsAt: integer('ends_at').notNull(), // UTC ms
    // Ordered list of { position, minutes }. One entry = a regular shift; more = hybrid.
    segments: text('segments', { mode: 'json' }).$type<{ position: string; minutes: number }[]>().notNull(),
    note: text('note'),
    // 'auto' when the auto-scheduler made it (shared/autoSchedule.ts); editing it by hand makes it 'manual'.
    source: text('source', { enum: ['manual', 'auto'] }).notNull().default('manual'),
    // Locked by the manager: Generate (fill or replace, week or day) never removes or moves it.
    locked: integer('locked', { mode: 'boolean' }).notNull().default(false),
    // A Trainee's training shift (docs/training.md): who trains them. Null = a regular shift.
    trainerId: integer('trainer_id'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('shifts_store_date_idx').on(t.storeId, t.date), index('shifts_user_date_idx').on(t.userId, t.date)],
)

/** Auto-schedule switch and rules per store (docs/auto-schedule.md §4). Rules are JSON, filled from defaults (shared/autoSchedule.ts autoRules). */
export const autoScheduleSettings = sqliteTable('auto_schedule_settings', {
  storeId: integer('store_id').primaryKey().references(() => stores.id),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  rules: text('rules', { mode: 'json' }).$type<Record<string, unknown>>(),
  // A draft of the next week due is generated before its deadline (only if that week is still empty).
  autoDraft: integer('auto_draft', { mode: 'boolean' }).notNull().default(false),
  updatedBy: integer('updated_by').references(() => users.id),
  updatedAt: integer('updated_at'),
})

/** Written reviews (docs/team-records.md). Saving one sets users.last_review_date. Never deleted. */
export const reviews = sqliteTable(
  'reviews',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull().references(() => users.id),
    storeId: integer('store_id').references(() => stores.id),
    date: text('date').notNull(),
    ratings: text('ratings', { mode: 'json' }).$type<Record<string, number>>().notNull(), // area -> 1..4
    strengths: text('strengths').notNull(),
    workOn: text('work_on').notNull(),
    goals: text('goals'),
    note: text('note'),
    createdBy: integer('created_by').notNull().references(() => users.id),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at'),
  },
  (t) => [index('reviews_user_date').on(t.userId, t.date)],
)

/** Coaching talks and warnings (docs/team-records.md). Managers, regionals and admins only. Never deleted. */
/** Got it on a team suggestion (docs/team-insights.md §4): hidden for that shop until `until`. */
/** An Assistant Manager covering for the store manager (docs/covering.md). */
export const covers = sqliteTable(
  'covers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id').notNull().references(() => stores.id),
    userId: integer('user_id').notNull().references(() => users.id),
    fromDate: text('from_date').notNull(),
    toDate: text('to_date').notNull(),
    createdBy: integer('created_by').notNull().references(() => users.id),
    createdAt: integer('created_at').notNull(),
    endedAt: integer('ended_at'),
    endedBy: integer('ended_by').references(() => users.id),
  },
  (t) => [index('covers_user_idx').on(t.userId, t.toDate), index('covers_store_idx').on(t.storeId, t.toDate)],
)

export const suggestionDismissals = sqliteTable(
  'suggestion_dismissals',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id').notNull().references(() => stores.id),
    key: text('key').notNull(),
    until: text('until').notNull(),
    by: integer('by').notNull().references(() => users.id),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('suggestion_dismissals_store_idx').on(t.storeId, t.key)],
)

export const coachingNotes = sqliteTable(
  'coaching_notes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull().references(() => users.id),
    storeId: integer('store_id').references(() => stores.id),
    kind: text('kind', { enum: ['coaching', 'verbal_warning', 'written_warning'] }).notNull(),
    date: text('date').notNull(),
    what: text('what').notNull(),
    agreed: text('agreed').notNull(),
    followUpId: integer('follow_up_id').references(() => followUps.id), // the "Check in on" follow-up, if any
    createdBy: integer('created_by').notNull().references(() => users.id),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at'),
  },
  (t) => [index('coaching_notes_user_date').on(t.userId, t.date)],
)

/** Shift swaps (docs/shift-swaps.md): a shift given away or traded, waiting for a teammate and then the store manager. */
export const shiftRequests = sqliteTable(
  'shift_requests',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id').notNull().references(() => stores.id),
    kind: text('kind', { enum: ['give', 'trade'] }).notNull(),
    shiftId: integer('shift_id').notNull(), // not a foreign key: the shift may be deleted later and the request stays (cancelled)
    fromUserId: integer('from_user_id').notNull().references(() => users.id),
    targetShiftId: integer('target_shift_id'), // trade: the teammate's shift
    toUserId: integer('to_user_id').references(() => users.id), // give: who picked it up; trade: the teammate
    status: text('status', { enum: ['offered', 'asked', 'waiting', 'approved', 'denied', 'declined', 'cancelled', 'expired'] }).notNull(),
    note: text('note'),
    startsAt: integer('starts_at').notNull(), // the earliest shift start: the request expires then
    claimedAt: integer('claimed_at'),
    decidedBy: integer('decided_by').references(() => users.id),
    decidedAt: integer('decided_at'),
    decisionNote: text('decision_note'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('shift_requests_store_status_idx').on(t.storeId, t.status), index('shift_requests_shift_idx').on(t.shiftId)],
)

/** A shop's usual shifts, one tap in the shift window (e.g. "Opener" 5:30a–1:30p Window). */
export const shiftTemplates = sqliteTable(
  'shift_templates',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id').notNull().references(() => stores.id),
    name: text('name').notNull(),
    startMin: integer('start_min').notNull(),
    endMin: integer('end_min').notNull(),
    position: text('position').notNull(),
    createdBy: integer('created_by').notNull().references(() => users.id),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('shift_templates_store_idx').on(t.storeId)],
)

/** Each Generate: what it removed and made, so it can be undone, and its Draft ready summary. */
export const autoScheduleRuns = sqliteTable(
  'auto_schedule_runs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id').notNull().references(() => stores.id),
    weekStart: text('week_start').notNull(),
    mode: text('mode', { enum: ['replace', 'fill'] }).notNull(),
    rules: text('rules', { mode: 'json' }).notNull(),
    removed: text('removed', { mode: 'json' }).notNull().$type<unknown[]>(), // full shift rows replaced
    createdIds: text('created_ids', { mode: 'json' }).notNull().$type<number[]>(),
    summary: text('summary', { mode: 'json' }).notNull(),
    createdBy: integer('created_by').notNull().references(() => users.id),
    createdAt: integer('created_at').notNull(),
    undoneAt: integer('undone_at'),
    undoneBy: integer('undone_by').references(() => users.id),
  },
  (t) => [index('auto_runs_store_week_idx').on(t.storeId, t.weekStart)],
)

export const timeOff = sqliteTable(
  'time_off',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull().references(() => users.id),
    storeId: integer('store_id').notNull().references(() => stores.id),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    type: text('type', { enum: ['paid', 'unpaid'] }).notNull(),
    note: text('note'),
    status: text('status', { enum: ['pending', 'approved', 'denied', 'cancelled'] }).notNull().default('pending'),
    createdBy: integer('created_by').notNull().references(() => users.id),
    createdAt: integer('created_at').notNull(),
    decidedBy: integer('decided_by').references(() => users.id),
    decidedAt: integer('decided_at'),
    decisionNote: text('decision_note'),
  },
  (t) => [index('time_off_store_idx').on(t.storeId, t.status)],
)

export const punches = sqliteTable(
  'punches',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull().references(() => users.id),
    storeId: integer('store_id').notNull().references(() => stores.id),
    type: text('type', { enum: ['clock_in', 'break_start', 'break_end', 'clock_out'] }).notNull(),
    at: integer('at').notNull(), // UTC ms
    breakPaid: integer('break_paid', { mode: 'boolean' }), // only on break_start
    // kiosk: store tablet. manager: a manager's fix. web: HQ person clocking in live. self_entry: HQ person adding time afterwards.
    // touchpoint: imported from a Touchpoint Timecard Audit Log (externalId = Touchpoint shift ID).
    source: text('source', { enum: ['kiosk', 'manager', 'web', 'self_entry', 'touchpoint'] }).notNull(),
    externalId: text('external_id'),
    deviceId: text('device_id'),
    // Approximate location of a live web punch (rounded to ~100 m), when the browser shared it.
    lat: real('lat'),
    lon: real('lon'),
    deletedAt: integer('deleted_at'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('punches_user_at_idx').on(t.userId, t.at), index('punches_store_at_idx').on(t.storeId, t.at)],
)

/** One free-text note per person per day (HQ day notes). */
export const dayNotes = sqliteTable(
  'day_notes',
  {
    userId: integer('user_id').notNull().references(() => users.id),
    date: text('date').notNull(),
    note: text('note').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] })],
)

export const timesheetApprovals = sqliteTable(
  'timesheet_approvals',
  {
    userId: integer('user_id').notNull().references(() => users.id),
    storeId: integer('store_id').notNull().references(() => stores.id),
    weekStart: text('week_start').notNull(),
    approvedBy: integer('approved_by').notNull().references(() => users.id),
    approvedAt: integer('approved_at').notNull(),
    workedMinutes: integer('worked_minutes').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.storeId, t.weekStart] })],
)

export const followUps = sqliteTable('follow_ups', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id),
  storeId: integer('store_id').notNull().references(() => stores.id),
  // manual, or created automatically: new_hire_2w, new_hire_1m, trainee_checkin, role_checkin, late, raise_check (shared/followups.ts)
  kind: text('kind', { enum: ['manual', 'new_hire_2w', 'new_hire_1m', 'trainee_checkin', 'role_checkin', 'late', 'raise_check', 'shop_eval'] }).notNull().default('manual'),
  // Who acts on it: the store manager, or the regional manager (raise checks for a store manager).
  audience: text('audience', { enum: ['manager', 'regional'] }).notNull().default('manager'),
  // Raise checks: how it was closed. wait = look again later (a new raise check is created); recommended = a raise
  // request was sent; raised = a regional or admin changed the wage or role directly.
  decision: text('decision', { enum: ['wait', 'recommended', 'raised', 'ready'] }),
  raiseRequestId: integer('raise_request_id').references(() => raiseRequests.id),
  note: text('note').notNull(),
  dueDate: text('due_date').notNull(),
  triggerDate: text('trigger_date'), // late: the date of the late clock-in that triggered it
  doneAt: integer('done_at'),
  doneBy: integer('done_by').references(() => users.id),
  outcome: text('outcome'), // what the manager noted when finishing it
  createdBy: integer('created_by').references(() => users.id), // null = created automatically
  createdAt: integer('created_at').notNull(),
})

export const raiseRequests = sqliteTable('raise_requests', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id),
  storeId: integer('store_id').notNull().references(() => stores.id),
  requestedBy: integer('requested_by').notNull().references(() => users.id),
  fromRole: text('from_role'),
  toRole: text('to_role'),
  fromWageCents: integer('from_wage_cents'),
  toWageCents: integer('to_wage_cents'),
  note: text('note').notNull(),
  // pending -> approved/denied by regional. 'awaiting_admin' when a regional's own change needs an admin.
  status: text('status', { enum: ['pending', 'awaiting_admin', 'approved', 'denied'] }).notNull().default('pending'),
  decidedBy: integer('decided_by').references(() => users.id),
  decidedAt: integer('decided_at'),
  decisionNote: text('decision_note'),
  createdAt: integer('created_at').notNull(),
})

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
})

export const auditLog = sqliteTable(
  'audit_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    actorId: integer('actor_id').references(() => users.id),
    storeId: integer('store_id'),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    before: text('before', { mode: 'json' }),
    after: text('after', { mode: 'json' }),
    reason: text('reason'),
    at: integer('at').notNull(),
  },
  (t) => [index('audit_at_idx').on(t.at), index('audit_entity_idx').on(t.entity, t.entityId)],
)

export const notifications = sqliteTable('notifications', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id),
  kind: text('kind').notNull(),
  body: text('body').notNull(),
  status: text('status', { enum: ['sent', 'logged', 'failed'] }).notNull(),
  error: text('error'),
  createdAt: integer('created_at').notNull(),
})

/** Pay-period reminders and late notices already sent, so the hourly job sends each once. Late rows are the log of missed deadlines. */
export const payPeriodNotices = sqliteTable(
  'pay_period_notices',
  {
    payday: text('payday').notNull(),
    storeId: integer('store_id').notNull().references(() => stores.id),
    kind: text('kind', { enum: ['reminder_1', 'reminder_2', 'late'] }).notNull(),
    detail: text('detail'), // JSON: counts at the time
    at: integer('at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.payday, t.storeId, t.kind] })],
)

/** Reminder and late notices for the schedule publishing deadline, so each is recorded (and sent) once per store and week. */
export const scheduleNotices = sqliteTable(
  'schedule_notices',
  {
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    weekStart: text('week_start').notNull(),
    kind: text('kind', { enum: ['reminder', 'late'] }).notNull(),
    at: integer('at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.weekStart, t.kind] })],
)

/** Each person's weekly availability (Mon–Sat). Set once by the employee; later changes go through availabilityRequests. */
export const availability = sqliteTable('availability', {
  userId: integer('user_id')
    .primaryKey()
    .references(() => users.id),
  days: text('days', { mode: 'json' }).notNull().$type<import('../../../shared/availability').AvailabilityDay[]>(), // 6 entries, Mon–Sat
  weekMinutes: integer('week_minutes').notNull(), // hours they'd like per week
  setAt: text('set_at').notNull(), // date it was set or last approved
  updatedAt: integer('updated_at').notNull(),
})

export const availabilityRequests = sqliteTable(
  'availability_requests',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    days: text('days', { mode: 'json' }).notNull().$type<import('../../../shared/availability').AvailabilityDay[]>(),
    weekMinutes: integer('week_minutes').notNull(),
    note: text('note').notNull(),
    status: text('status', { enum: ['pending', 'approved', 'denied', 'withdrawn'] }).notNull(),
    createdAt: integer('created_at').notNull(),
    decidedBy: integer('decided_by').references(() => users.id),
    decidedAt: integer('decided_at'),
    decisionNote: text('decision_note'),
  },
  (t) => [index('availability_requests_store_idx').on(t.storeId, t.status), index('availability_requests_user_idx').on(t.userId)],
)

/** Position and shift-time preferences. Anyone can change their own any time; managers can too. Not guarantees. */
export const preferences = sqliteTable('preferences', {
  userId: integer('user_id')
    .primaryKey()
    .references(() => users.id),
  positions: text('positions', { mode: 'json' }).notNull().$type<Record<string, import('../../../shared/availability').PositionPref>>(),
  time: text('time', { enum: ['am', 'pm', 'any'] }).notNull(),
  updatedAt: integer('updated_at').notNull(),
  updatedBy: integer('updated_by').references(() => users.id),
})

// ---- Store calendar: regular hours, holidays / special hours, regional alerts ----

/** Regular customer hours per weekday (0 = Monday … 5 = Saturday). Replaces stores.weekday_* / saturday_*. */
export const storeHours = sqliteTable(
  'store_hours',
  {
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    weekday: integer('weekday').notNull(),
    isOpen: integer('is_open', { mode: 'boolean' }).notNull().default(true),
    openMin: integer('open_min').notNull(),
    closeMin: integer('close_min').notNull(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.weekday] })],
)

/** A holiday, day off or special-hours entry covering one or more stores. Removed entries keep deletedAt. */
export const storeExceptions = sqliteTable(
  'store_exceptions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    type: text('type', { enum: ['closed', 'special'] }).notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    openMin: integer('open_min'),
    closeMin: integer('close_min'),
    note: text('note'),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: integer('created_at').notNull(),
    deletedBy: integer('deleted_by').references(() => users.id),
    deletedAt: integer('deleted_at'),
  },
  (t) => [index('store_exceptions_dates').on(t.endDate, t.startDate)],
)

export const storeExceptionStores = sqliteTable(
  'store_exception_stores',
  {
    exceptionId: integer('exception_id')
      .notNull()
      .references(() => storeExceptions.id),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
  },
  (t) => [primaryKey({ columns: [t.exceptionId, t.storeId] }), index('store_exception_stores_store').on(t.storeId)],
)

/** Messages from a regional manager to a store's managers: hours, closures, special hours, promos. */
export const storeAlerts = sqliteTable(
  'store_alerts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    kind: text('kind', { enum: ['hours', 'closed', 'special', 'promo', 'removed', 'delivery'] }).notNull(),
    text: text('text').notNull(),
    relatedDate: text('related_date'),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: integer('created_at').notNull(),
    acknowledgedBy: integer('acknowledged_by').references(() => users.id),
    acknowledgedAt: integer('acknowledged_at'),
    // The promo a 'promo' alert is about, so the Promos list can show which stores have seen it. Older alerts have none.
    promoId: integer('promo_id'),
  },
  (t) => [index('store_alerts_store').on(t.storeId, t.acknowledgedAt), index('store_alerts_promo').on(t.promoId)],
)

/** Promo days (docs/promos.md). Removed promos keep deletedAt; past promos are kept for later sales comparisons. */
export const promos = sqliteTable(
  'promos',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    details: text('details').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    rushStartMin: integer('rush_start_min'),
    rushEndMin: integer('rush_end_min'),
    extraStaff: integer('extra_staff'),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: integer('created_at').notNull(),
    updatedBy: integer('updated_by').references(() => users.id),
    updatedAt: integer('updated_at'),
    deletedBy: integer('deleted_by').references(() => users.id),
    deletedAt: integer('deleted_at'),
  },
  (t) => [index('promos_dates').on(t.endDate, t.startDate)],
)

export const promoStores = sqliteTable(
  'promo_stores',
  {
    promoId: integer('promo_id')
      .notNull()
      .references(() => promos.id),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
  },
  (t) => [primaryKey({ columns: [t.promoId, t.storeId] }), index('promo_stores_store').on(t.storeId)],
)

// ---- Touchpoint timecard import and late clock-ins ----

export const touchpointImports = sqliteTable('touchpoint_imports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  storeId: integer('store_id')
    .notNull()
    .references(() => stores.id),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id),
  kind: text('kind', { enum: ['timecards', 'gross', 'options', 'feed'] }).notNull(), // feed: the automatic Touchpoint feed
  fromDate: text('from_date').notNull(),
  toDate: text('to_date').notNull(),
  shifts: integer('shifts').notNull(), // timecards: shifts; other reports: 0
  unmatched: integer('unmatched').notNull(),
  rows: integer('rows').notNull().default(0), // rows saved (hours with sales, drink-mix pulls, shifts)
  fileName: text('file_name'),
  hourFrom: integer('hour_from'), // All Options for a time window (whole hours, hourTo exclusive)
  hourTo: integer('hour_to'),
  createdAt: integer('created_at').notNull(),
})

/** Gross Revenue (by hour): sales per store, business date and hour, Monday–Saturday. Re-importing a week replaces it. */
export const touchpointHourlySales = sqliteTable(
  'touchpoint_hourly_sales',
  {
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    businessDate: text('business_date').notNull(),
    hour: integer('hour').notNull(), // 0–23, store local time
    salesCents: integer('sales_cents').notNull(),
    importId: integer('import_id')
      .notNull()
      .references(() => touchpointImports.id),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.businessDate, t.hour] })],
)

/** All Options (drink mix) pulls: drinks by station, plus counts per drink type (shared/touchpointReports.ts). */
export const touchpointDrinkMix = sqliteTable(
  'touchpoint_drink_mix',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    importId: integer('import_id')
      .notNull()
      .references(() => touchpointImports.id),
    fromDate: text('from_date').notNull(),
    toDate: text('to_date').notNull(),
    hourFrom: integer('hour_from'), // null = whole day
    hourTo: integer('hour_to'),
    hotBar: integer('hot_bar').notNull(),
    middle: integer('middle').notNull(),
    both: integer('both').notNull(),
    total: integer('total').notNull(),
    detail: text('detail', { mode: 'json' }).notNull().$type<Record<string, unknown>>(), // { counts, shots, toppings, size32, oldMenuDrinks }
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('touchpoint_drink_mix_store').on(t.storeId, t.fromDate)],
)

/** Station workload model: a store's seconds per drink for each step, where it differs from the defaults (shared/workload.ts). */
export const stationTiming = sqliteTable(
  'station_timing',
  {
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    step: text('step').notNull(),
    seconds: integer('seconds').notNull(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.step] })],
)

/** Minutes of drink work one person keeps up with per hour, where a store differs from the default 45. */
export const storeCapacity = sqliteTable('store_capacity', {
  storeId: integer('store_id')
    .primaryKey()
    .references(() => stores.id),
  minutesPerHour: integer('minutes_per_hour').notNull(),
})

/** Timecard problems from the last import covering a date: missed clock-outs, after-the-fact entries, edits. */
export const touchpointFlags = sqliteTable(
  'touchpoint_flags',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    importId: integer('import_id')
      .notNull()
      .references(() => touchpointImports.id),
    userId: integer('user_id').references(() => users.id),
    date: text('date').notNull(),
    kind: text('kind', { enum: ['missed_out', 'retro', 'edit'] }).notNull(),
    text: text('text').notNull(),
  },
  (t) => [index('touchpoint_flags_store_date').on(t.storeId, t.date)],
)

/**
 * Late clock-ins and no clock-ins against published shifts (docs/attendance.md). Each person, day and shift
 * start is flagged once. Managers log them to the attendance record or disregard them with a reason.
 */
export const attendanceFlags = sqliteTable(
  'attendance_flags',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    shiftId: integer('shift_id'), // not a foreign key: the shift may be deleted later and the flag stays
    date: text('date').notNull(),
    kind: text('kind', { enum: ['late', 'no_show'] }).notNull(),
    scheduledAt: integer('scheduled_at').notNull(),
    clockInAt: integer('clock_in_at'), // null for a no clock-in
    minutesLate: integer('minutes_late').notNull(),
    // open until reviewed on the Attendance page; disregarded ones don't count anywhere
    status: text('status', { enum: ['open', 'logged', 'disregarded'] }).notNull().default('open'),
    disregardReason: text('disregard_reason', { enum: ['approved_later', 'swap', 'clock_problem', 'verified', 'other'] }),
    disregardNote: text('disregard_note'),
    decidedBy: integer('decided_by').references(() => users.id),
    decidedAt: integer('decided_at'),
    createdAt: integer('created_at').notNull(), // when it was first found (kept when re-imports re-check the day)
  },
  (t) => [uniqueIndex('attendance_flags_unique').on(t.userId, t.date, t.scheduledAt), index('attendance_flags_user').on(t.userId, t.date), index('attendance_flags_store_status').on(t.storeId, t.status)],
)

/** The attendance record: logged flags and managers' own notes. Kept for good; the page shows 90 days. */
export const attendanceLog = sqliteTable(
  'attendance_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    date: text('date').notNull(),
    kind: text('kind', { enum: ['late', 'no_show', 'note'] }).notNull(),
    text: text('text').notNull(),
    comment: text('comment'),
    flagId: integer('flag_id').references(() => attendanceFlags.id),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('attendance_log_user').on(t.userId, t.date), index('attendance_log_store').on(t.storeId, t.date)],
)

// ---- Manager admin time (docs/manager-admin-time.md) ----

/** Paid work a store manager does away from the shop, clocked in Crew. In-shop time comes from Touchpoint. */
export const adminTime = sqliteTable(
  'admin_time',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    date: text('date').notNull(), // business date (store time zone) the entry started
    inAt: integer('in_at').notNull(),
    outAt: integer('out_at'), // null while still clocked in
    note: text('note').notNull(),
    live: integer('live', { mode: 'boolean' }).notNull(), // clocked in live (true) or added afterwards
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (t) => [index('admin_time_user_date').on(t.userId, t.date), index('admin_time_store_date').on(t.storeId, t.date)],
)

/** A regional manager's approval of one manager's admin time for a week (Monday). Removed when the week changes. */
export const adminTimeWeeks = sqliteTable(
  'admin_time_weeks',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    weekStart: text('week_start').notNull(),
    approvedBy: integer('approved_by')
      .notNull()
      .references(() => users.id),
    approvedAt: integer('approved_at').notNull(),
    minutes: integer('minutes').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.weekStart] })],
)

// ---- History for the manager report (trainee time, turnover) ----

/** Every job-title change, with the date it took effect. */
export const roleChanges = sqliteTable(
  'role_changes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    storeId: integer('store_id').references(() => stores.id),
    fromRole: text('from_role'),
    toRole: text('to_role'),
    date: text('date').notNull(),
    createdBy: integer('created_by').references(() => users.id),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('role_changes_user').on(t.userId), index('role_changes_store_date').on(t.storeId, t.date)],
)

/** Who was Store Manager of each store, and when. endDate null = still the manager. */
export const storeManagers = sqliteTable(
  'store_managers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    startDate: text('start_date').notNull(),
    endDate: text('end_date'),
  },
  (t) => [index('store_managers_store').on(t.storeId)],
)

// ---------------------------------------------------------------------------
// Warehouse orders (docs/orders.md). Admins keep the product list; store managers and assistant managers
// (regionals and admins too) order for Tuesday and Friday deliveries. Cost is optional until Dustin adds prices.
// ---------------------------------------------------------------------------

export const products = sqliteTable('products', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  unit: text('unit').notNull(), // case, bag, sleeve, each, …
  category: text('category'),
  costCents: integer('cost_cents'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at'),
})

export const orders = sqliteTable(
  'orders',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id').notNull().references(() => stores.id),
    deliveryDate: text('delivery_date').notNull(),
    status: text('status', { enum: ['draft', 'sent', 'delivered'] }).notNull().default('draft'),
    note: text('note'),
    createdBy: integer('created_by').notNull().references(() => users.id),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at'),
    sentBy: integer('sent_by').references(() => users.id),
    sentAt: integer('sent_at'),
    deadlineAt: integer('deadline_at'), // the deadline for its delivery, kept with the order
    late: integer('late', { mode: 'boolean' }),
    emailTo: text('email_to'),
    emailStatus: text('email_status', { enum: ['sent', 'not_configured', 'failed'] }),
    // Why the last pick-list email failed, and when the last one went (Warehouse page: resend).
    emailError: text('email_error'),
    emailSentAt: integer('email_sent_at'),
    deliveredBy: integer('delivered_by').references(() => users.id),
    deliveredAt: integer('delivered_at'),
    changedAt: integer('changed_at'), // last change after sending (allowed until the deadline)
    changedBy: integer('changed_by').references(() => users.id),
  },
  (t) => [index('orders_store_delivery_idx').on(t.storeId, t.deliveryDate), index('orders_store_status_idx').on(t.storeId, t.status)],
)

/** Lines keep the product's name and unit as they were when sent, so later edits to the list don't change old orders. */
export const orderItems = sqliteTable(
  'order_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    orderId: integer('order_id').notNull().references(() => orders.id),
    productId: integer('product_id').notNull().references(() => products.id),
    quantity: integer('quantity').notNull(),
    name: text('name').notNull(),
    unit: text('unit').notNull(),
    category: text('category'),
    costCents: integer('cost_cents'),
  },
  (t) => [index('order_items_order_idx').on(t.orderId)],
)

/**
 * Warehouse delivery days moved, cancelled or added by an Admin (docs/orders.md). fromDate = a regular delivery day
 * that no longer happens (null when a day is added); toDate = the day it happens instead (null when cancelled).
 */
export const deliveryChanges = sqliteTable(
  'delivery_changes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fromDate: text('from_date'),
    toDate: text('to_date'),
    note: text('note'),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('delivery_changes_from').on(t.fromDate), index('delivery_changes_to').on(t.toDate)],
)

/**
 * Product one shop gave another (docs/orders.md §3; built Dec 15, 2026). The sending shop records it; the receiving
 * shop confirms it arrived or marks it doesn't match (what arrived + a note), which goes to the Regional Manager to
 * sort out. Lines keep their own copy of the product (and cost, once costs exist) like order lines.
 */
export const transfers = sqliteTable(
  'transfers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    fromStoreId: integer('from_store_id')
      .notNull()
      .references(() => stores.id),
    toStoreId: integer('to_store_id')
      .notNull()
      .references(() => stores.id),
    // sent → confirmed, or sent → mismatch → resolved; cancelled by the sender before it's confirmed.
    status: text('status', { enum: ['sent', 'confirmed', 'mismatch', 'resolved', 'cancelled'] }).notNull().default('sent'),
    transferDate: text('transfer_date').notNull(), // the day it went (store date)
    note: text('note'),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
    answeredBy: integer('answered_by').references(() => users.id), // receiving shop: confirmed or doesn't match
    answeredAt: integer('answered_at'),
    mismatchNote: text('mismatch_note'),
    resolvedBy: integer('resolved_by').references(() => users.id), // Regional Manager or Admin
    resolvedAt: integer('resolved_at'),
    resolveNote: text('resolve_note'),
    cancelledAt: integer('cancelled_at'),
    // Priced: every line has a unit cost. Set when it's recorded if all its products have costs; otherwise an Admin
    // prices it and pushes it through (Dustin, Dec 15, 2026). pricedBy is empty when the product costs priced it.
    pricedAt: integer('priced_at'),
    pricedBy: integer('priced_by').references(() => users.id),
  },
  (t) => [index('transfers_from_idx').on(t.fromStoreId, t.status), index('transfers_to_idx').on(t.toStoreId, t.status)],
)

export const transferItems = sqliteTable(
  'transfer_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    transferId: integer('transfer_id')
      .notNull()
      .references(() => transfers.id),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id),
    quantity: integer('quantity').notNull(), // what the sending shop says it sent
    receivedQuantity: integer('received_quantity'), // what arrived, when the receiving shop says it doesn't match
    name: text('name').notNull(),
    unit: text('unit').notNull(),
    category: text('category'),
    costCents: integer('cost_cents'),
  },
  (t) => [index('transfer_items_transfer_idx').on(t.transferId)],
)

// ---- Automatic Touchpoint feed (read from the shared insights database; shared/touchpointFeed.ts) ----

/** Each day read from the feed: hashes so a day is only rewritten when it changed, and whether its sales were complete. */
export const touchpointFeedDays = sqliteTable(
  'touchpoint_feed_days',
  {
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    date: text('date').notNull(),
    timecardsHash: text('timecards_hash'),
    salesHash: text('sales_hash'),
    salesComplete: integer('sales_complete', { mode: 'boolean' }).notNull().default(false),
    timecards: integer('timecards').notNull().default(0),
    salesCents: integer('sales_cents').notNull().default(0),
    drinks: integer('drinks').notNull().default(0),
    cashiersHash: text('cashiers_hash'), // null = cashier totals not read yet (backfills days already done)
    // Comps: unpaid orders, valued at their menu price; discounts on paid orders (shop grades, Dec 17, 2026).
    compOrders: integer('comp_orders').notNull().default(0),
    compCents: integer('comp_cents').notNull().default(0),
    discountCents: integer('discount_cents').notNull().default(0),
    syncedAt: integer('synced_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.date] })],
)

/** Orders rung per cashier per day, from the shared database's orders (docs/store-data.md §1). */
export const touchpointCashierDays = sqliteTable(
  'touchpoint_cashier_days',
  {
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    date: text('date').notNull(),
    employeeId: text('employee_id').notNull(), // Touchpoint employee (cashier) ID
    userId: integer('user_id').references(() => users.id), // matched Crew person, if any
    orders: integer('orders').notNull(), // traffic: paid orders with sale items
    salesCents: integer('sales_cents').notNull(),
    items: integer('items').notNull(),
    drinks: integer('drinks').notNull(),
    addonDrinks: integer('addon_drinks').notNull(), // drinks with a paid add-on
    foodOrders: integer('food_orders').notNull(),
    ringOrders: integer('ring_orders').notNull(), // orders timed (5 s – 10 min)
    ringSecs: integer('ring_secs').notNull(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.date, t.employeeId] }), index('touchpoint_cashier_days_user').on(t.userId, t.date)],
)

/** The last feed run per store, shown on the Touchpoint data page. */
/** Someone's Touchpoint employee ID at a shop other than the one on their Crew profile (helping out there, or before or
 *  after a move), so their hours there count. users.touchpointEmployeeId stays the first one matched. */
export const touchpointLinks = sqliteTable(
  'touchpoint_links',
  {
    storeId: integer('store_id').notNull().references(() => stores.id),
    employeeId: text('employee_id').notNull(),
    userId: integer('user_id').notNull().references(() => users.id),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.employeeId] })],
)

export const touchpointFeedState = sqliteTable('touchpoint_feed_state', {
  storeId: integer('store_id')
    .primaryKey()
    .references(() => stores.id),
  lastRunAt: integer('last_run_at').notNull(),
  lastChangedAt: integer('last_changed_at'),
  lastError: text('last_error'),
  sourceSyncedAt: integer('source_synced_at'), // insights' sync_state.last_synced_ts, ms
  sourceFullDay: text('source_full_day'),
})

/** Verse of the day chosen by an admin (shared/verses.ts). Same for every shop; days without one use the starter list. */
export const dailyVerses = sqliteTable('daily_verses', {
  date: text('date').primaryKey(),
  reference: text('reference').notNull(),
  text: text('text').notNull(),
  updatedBy: integer('updated_by')
    .notNull()
    .references(() => users.id),
  updatedAt: integer('updated_at').notNull(),
})

/** Training tracker (docs/training.md, shared/training.ts): a Trainee's logged training shifts, test results and phase decisions. Never the content. */
export const trainingEntries = sqliteTable(
  'training_entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    storeId: integer('store_id').references(() => stores.id),
    kind: text('kind', { enum: ['shift', 'test', 'phase1', 'phase2'] }).notNull(),
    item: text('item').notNull(),
    result: text('result', { enum: ['done', 'passed', 'retake', 'not_yet', 'ready', 'not_fit'] }).notNull(),
    date: text('date').notNull(),
    trainerId: integer('trainer_id').references(() => users.id),
    note: text('note'),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('training_entries_user').on(t.userId, t.date)],
)

/** Monthly shop evaluations (docs/shop-evaluations.md, Dec 21, 2026): a regional manager or admin walks the shop with
 *  the printed sheet and enters the scores. Item scores, stars and notes are kept as entered; the grade is worked out
 *  from them (shared/evaluations.ts) and stored so history doesn't change if the items do. Never deleted. */
export const shopEvaluations = sqliteTable(
  'shop_evaluations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    visitDate: text('visit_date').notNull(),
    visitMin: integer('visit_min'), // minutes after midnight, store time
    announced: integer('announced', { mode: 'boolean' }).notNull().default(false),
    evaluatorId: integer('evaluator_id')
      .notNull()
      .references(() => users.id),
    managerOnDutyId: integer('manager_on_duty_id').references(() => users.id),
    managerOnDuty: text('manager_on_duty'), // free text when the person isn't in Crew
    carsInLine: integer('cars_in_line'),
    carSeconds: text('car_seconds', { mode: 'json' }).$type<number[]>().notNull(),
    scores: text('scores', { mode: 'json' }).$type<Record<string, number | null>>().notNull(),
    stars: text('stars', { mode: 'json' }).$type<string[]>().notNull(),
    itemNotes: text('item_notes', { mode: 'json' }).$type<Record<string, string>>().notNull(),
    fines: text('fines', { mode: 'json' }).$type<{ kind: string; count: number }[]>().notNull(),
    doingWell: text('doing_well'),
    mustImprove: text('must_improve'),
    improveBy: text('improve_by'),
    notes: text('notes'),
    average: real('average'),
    letter: text('letter'),
    categories: text('categories', { mode: 'json' }).$type<{ key: string; average: number | null; grade: number | null }[]>().notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at'),
  },
  (t) => [index('shop_evaluations_store_date').on(t.storeId, t.visitDate)],
)

// Shop bonus (docs/shop-bonus.md, Dec 21, 2026): fines and customer complaints logged between evaluations. A phone or
// dress code fine counts in its month; a complaint is a fine only when it isn't followed up and won back by its due
// date (shared/bonus.ts complaintFined). Fines seen on an evaluation stay on the evaluation. Audit-logged.
export const shopFines = sqliteTable(
  'shop_fines',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    date: text('date').notNull(), // store date it happened
    kind: text('kind', { enum: ['phone', 'dress', 'complaint'] }).notNull(),
    note: text('note').notNull(),
    // Complaints only: follow up by dueDate; outcome open → won_back / not_won_back.
    dueDate: text('due_date'),
    outcome: text('outcome', { enum: ['open', 'won_back', 'not_won_back'] }),
    outcomeNote: text('outcome_note'),
    outcomeBy: integer('outcome_by').references(() => users.id),
    outcomeAt: integer('outcome_at'),
    createdBy: integer('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
    removedAt: integer('removed_at'), // removed by mistake: kept, never counted
    removedBy: integer('removed_by').references(() => users.id),
    removedReason: text('removed_reason'),
  },
  (t) => [index('shop_fines_store_date').on(t.storeId, t.date)],
)

// A labor rate grade set by a regional or admin for a shop's month, when timecards or sales are missing or wrong.
// Replaces the grade worked out from Touchpoint; a note is required; audit-logged.
export const shopBonusGrades = sqliteTable(
  'shop_bonus_grades',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    storeId: integer('store_id')
      .notNull()
      .references(() => stores.id),
    month: text('month').notNull(), // YYYY-MM
    category: text('category', { enum: ['labor'] }).notNull(),
    grade: integer('grade').notNull(),
    note: text('note').notNull(),
    setBy: integer('set_by')
      .notNull()
      .references(() => users.id),
    setAt: integer('set_at').notNull(),
  },
  (t) => [uniqueIndex('shop_bonus_grades_unique').on(t.storeId, t.month, t.category)],
)

// Profile photos (docs/profiles.md): one small square JPEG per person, resized in the browser (about 400 px, under
// 200 KB), kept as base64 in D1 so no file bucket is needed. Served only to the person and the leaders over them.
export const userPhotos = sqliteTable('user_photos', {
  userId: integer('user_id')
    .primaryKey()
    .references(() => users.id),
  data: text('data').notNull(),
  updatedAt: integer('updated_at').notNull(),
  updatedBy: integer('updated_by').references(() => users.id),
})

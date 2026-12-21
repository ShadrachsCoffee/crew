import { DEFAULT_SHOP_GRADES, type ShopGradeSettings } from './shopGrades'
import { DEFAULT_EVAL_SETTINGS, type EvalSettings } from './evaluations'
import { DEFAULT_BONUS_SETTINGS, type BonusSettings } from './bonus'
import { DEFAULT_FOLLOW_UP_RULES, type FollowUpRules } from './followups'
import { DEFAULT_INSIGHTS, type InsightSettings } from './insightSettings'
import { DEFAULT_COVERING, type CoveringSettings } from './covering'
import { DEFAULT_SHOP_REPORT, type ShopReportSettings } from './shopReport'
import { DEFAULT_ADMIN_TIME, type AdminTimeSettings } from './adminTime'
import { DEFAULT_OLD_MENU_GROUPS, type DrinkType } from './touchpointReports'
/**
 * Base positions: what people have preferences for and what colors are keyed on.
 * Shops with two drive-thru lanes split Window and Hot Bar into Left and Right (see shared/shopLayout.ts).
 */
export const POSITIONS = ['window', 'hot_bar', 'middle', 'line_buster', 'floater'] as const
export type Position = (typeof POSITIONS)[number]
/** Every position a shift can be scheduled at. */
export const SHIFT_POSITIONS = ['window', 'window_left', 'window_right', 'hot_bar', 'hot_bar_left', 'hot_bar_right', 'middle', 'line_buster', 'floater'] as const
export type ShiftPosition = (typeof SHIFT_POSITIONS)[number]
/** The base position behind a Left/Right one (for colors and preferences). */
export const POSITION_BASE: Record<ShiftPosition, Position> = {
  window: 'window',
  window_left: 'window',
  window_right: 'window',
  hot_bar: 'hot_bar',
  hot_bar_left: 'hot_bar',
  hot_bar_right: 'hot_bar',
  middle: 'middle',
  line_buster: 'line_buster',
  floater: 'floater',
}
export const POSITION_LABEL: Record<ShiftPosition, string> = {
  window: 'Window',
  window_left: 'Left Window',
  window_right: 'Right Window',
  hot_bar: 'Hot Bar',
  hot_bar_left: 'Left Hot Bar',
  hot_bar_right: 'Right Hot Bar',
  middle: 'Middle',
  line_buster: 'Line Buster',
  floater: 'Floater',
}
export const POSITION_SHORT: Record<ShiftPosition, string> = {
  window: 'WIN',
  window_left: 'L WIN',
  window_right: 'R WIN',
  hot_bar: 'HOT',
  hot_bar_left: 'L HOT',
  hot_bar_right: 'R HOT',
  middle: 'MID',
  line_buster: 'LB',
  floater: 'FLT',
}

// In order of seniority.
/** Why someone left (asked when they're deactivated). */
export const LEFT_REASONS = ['quit', 'let_go', 'no_show', 'moved', 'school', 'other'] as const
export type LeftReason = (typeof LEFT_REASONS)[number]
export const LEFT_REASON_LABEL: Record<LeftReason, string> = {
  quit: 'Quit',
  let_go: 'Let go',
  no_show: 'Stopped showing up',
  moved: 'Moved away',
  school: 'Left for school',
  other: 'Other',
}

export const ROLES = ['trainee', 'barista', 'animal', 'shift_leader', 'assistant_manager', 'manager'] as const
export type Role = (typeof ROLES)[number]
export const ROLE_LABEL: Record<Role, string> = {
  trainee: 'Trainee',
  barista: 'Barista',
  animal: 'Animal',
  shift_leader: 'Shift Leader',
  assistant_manager: 'Assistant Manager',
  manager: 'Manager',
}

// Owner (Dustin, Dec 21, 2026; docs/owner.md): one person, set by an admin. Sees every shop like an admin but changes
// nothing except shop evaluations, the bonus rules and the weekly verse; never sees schedules, time off or timesheets.
export const ACCESS = ['owner', 'admin', 'regional', 'manager', 'crew'] as const
export type Access = (typeof ACCESS)[number]
export const ACCESS_LABEL: Record<Access, string> = {
  owner: 'Owner',
  admin: 'Admin',
  regional: 'Regional Manager',
  manager: 'Store Manager',
  crew: 'Crew',
}

export const PUNCH_TYPES = ['clock_in', 'break_start', 'break_end', 'clock_out'] as const
export type PunchType = (typeof PUNCH_TYPES)[number]
export const PUNCH_LABEL: Record<PunchType, string> = {
  clock_in: 'Clocked in',
  break_start: 'Started break',
  break_end: 'Ended break',
  clock_out: 'Clocked out',
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

// Configurable rules. Values are placeholders from CLAUDE.md; open questions noted inline.
export interface Settings {
  reviews: {
    traineeReviewDays: number
    reviewDays: number
    dueSoonDays: number
    areas: string[] // rated 1–4 on each review (docs/team-records.md; Dustin's default, confirm with Robby)
  }
  scheduling: {
    weeksAhead: number
    maxShiftMinutes: number
    weeklyOvertimeMinutes: number // Open question 4
    minutesBeforeOpen: number | null // Decided Dec 10, 2026: 60. Beyond this is a warning, not a block. Null = no limit
    minutesAfterClose: number | null
    publishDaysBefore: number // Decided Dec 10, 2026: each week is due the Saturday 9 days before it starts (docs/schedule-deadlines.md)
    publishDeadlineMinutes: number // … at 7:00 PM store time
  }
  breaks: {
    defaultPaid: boolean // Open question 1
  }
  timeclock: {
    missedPunchAfterMinutes: number // an open punch older than this is flagged as missed
  }
  approvals: {
    regionalChangesNeedAdmin: boolean // Open question 7
    // Wage per role, in cents, set by admins (decided by Dustin, Dec 16, 2026). Direct promotions move up to it
    // (shared/promotions.ts); new hires and recommendations start from it. Null = not set.
    startingWageCents: Record<Role, number | null>
  }
  permissions: {
    crewSeeReportCards: boolean
    crewSeeReviews: boolean // employees see their own reviews (off in v1, docs/team-records.md)
  }
  followUps: FollowUpRules
  insights: InsightSettings // docs/team-insights.md
  covering: CoveringSettings // docs/covering.md
  shopReport: ShopReportSettings // docs/shop-report.md thresholds (placeholders from the spec)
  shopGrades: ShopGradeSettings // docs/shop-grades.md weights and targets (weights decided by Dustin, Dec 17, 2026)
  /** Most people at each position at once: per window and per hot bar, the others per shop (shared/shopLayout.ts). */
  stationCaps: Record<Position, number>
  evaluations: EvalSettings // docs/shop-evaluations.md (placeholders for the owner)
  bonus: BonusSettings // docs/shop-bonus.md: the owner's Shop Bonus Program (saved through /bonus/settings, not /admin/settings)
  adminTime: AdminTimeSettings // docs/manager-admin-time.md
  touchpoint: {
    oldMenuGroups: Record<string, DrinkType> // All Options before August 2026: size group → drink type (docs/touchpoint-import.md)
  }
  hq: {
    timesheetApproverId: number | null // the accountant who approves Headquarters timesheets (Corey)
  }
  payroll: {
    anchorPayday: string // any real payday (a Friday); paydays repeat every periodDays from it
    periodDays: number // 14: paid every two weeks
    periodEndsDaysBeforePayday: number // 5: Dec 11 payday pays work through Sunday, Dec 6
    deadlineDaysBeforePayday: number // 3: timesheets finalized by Tuesday...
    deadlineMinutes: number // ...at 12:00 PM store time
    reminderMinutes: number // reminders go out Monday and Tuesday at this time (8:00 AM)
  }
}

export const DEFAULT_SETTINGS: Settings = {
  followUps: DEFAULT_FOLLOW_UP_RULES,
  insights: DEFAULT_INSIGHTS,
  covering: DEFAULT_COVERING,
  shopReport: DEFAULT_SHOP_REPORT,
  shopGrades: DEFAULT_SHOP_GRADES,
  stationCaps: { window: 1, hot_bar: 2, middle: 4, line_buster: 4, floater: 1 }, // decided by Dustin, Dec 17, 2026
  evaluations: DEFAULT_EVAL_SETTINGS,
  bonus: DEFAULT_BONUS_SETTINGS,
  reviews: { traineeReviewDays: 90, reviewDays: 180, dueSoonDays: 14, areas: ['Speed', 'Quality', 'Teamwork', 'Reliability'] },
  scheduling: {
    weeksAhead: 13,
    maxShiftMinutes: 12 * 60,
    weeklyOvertimeMinutes: 40 * 60,
    minutesBeforeOpen: 60,
    minutesAfterClose: 60,
    publishDaysBefore: 9,
    publishDeadlineMinutes: 19 * 60,
  },
  breaks: { defaultPaid: false },
  timeclock: { missedPunchAfterMinutes: 14 * 60 },
  approvals: { regionalChangesNeedAdmin: false, startingWageCents: { trainee: null, barista: null, animal: null, shift_leader: null, assistant_manager: null, manager: null } },
  permissions: { crewSeeReportCards: false, crewSeeReviews: false },
  adminTime: DEFAULT_ADMIN_TIME,
  touchpoint: { oldMenuGroups: DEFAULT_OLD_MENU_GROUPS },
  hq: { timesheetApproverId: null },
  payroll: { anchorPayday: '2026-12-11', periodDays: 14, periodEndsDaysBeforePayday: 5, deadlineDaysBeforePayday: 3, deadlineMinutes: 12 * 60, reminderMinutes: 8 * 60 },
}

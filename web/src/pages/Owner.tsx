// The owner's pages (requested by Dustin, Dec 21, 2026; docs/owner.md). One person, set by an admin. He sees every
// shop, its people and its leaders, read-only, built from the same numbers the regionals see: shop grades, monthly
// evaluations, the Shop Bonus Program and the leadership bench. No schedules, time off or timesheets (the server
// keeps him off those too: worker/src/lib/owner.ts). He can do shop evaluations, change the bonus rules and choose
// the weekly verse, and every page prints.
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useApp } from "../App";
import { useApi, type Person } from "../lib/api";
import { fmtDate } from "../../../shared/dates";
import { ROLE_LABEL } from "../../../shared/constants";
import { localToday } from "../lib/util";
import {
  Button,
  cx,
  Empty,
  Eyebrow,
  Icon,
  Input,
  Loading,
  PageHeader,
  Panel,
  Pill,
  type Status,
} from "../ui/kit";
import { VerseCard, WeeklyVersesPanel } from "./Verses";
import {
  GradeBreakdown,
  LetterBadge,
  Trend,
  type GradesReport,
} from "./ShopGrades";
import { BenchPanel } from "./Regional";
import { Standings, fmtMonth, type Standing } from "./Bonus";
import {
  GradeDot,
  type EvalSummary,
  type ListData as EvalList,
} from "./Evaluations";
import { DatesButton, DatesPanel, useReportDates } from "./ReportDates";
import { ManagerReportPage } from "./ManagerReport";
import type { BonusScore } from "../../../shared/bonus";
import { AREA_LABEL } from "../../../shared/shopGrades";

interface BonusList {
  month: string;
  months: {
    month: string;
    standings: Standing[];
    shops: {
      storeId: number;
      store: string;
      team: string | null;
      score: BonusScore;
      openComplaints: number;
    }[];
  }[];
}

const DAY = 86_400_000;
const daysSince = (date: string) =>
  Math.round((Date.parse(localToday()) - Date.parse(date)) / DAY);

/** Print button: the page as shown (light theme, no menu), logged like the other printouts. */
function PrintButton({ what }: { what: string }) {
  return (
    <Button
      icon="print"
      onClick={() => {
        fetch("/api/reports/printed", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ report: `owner-${what}`, storeIds: [] }),
        }).catch(() => undefined);
        window.print();
      }}
    >
      Print
    </Button>
  );
}

/** Find anyone at the shops by name and open their page (scorecard, reviews, coaching notes, wages, history). */
export function PersonSearch() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [, navigate] = useLocation();
  const box = useRef<HTMLDivElement>(null);
  const res = useApi<
    {
      id: number;
      name: string;
      role: string | null;
      storeName: string | null;
      active: boolean;
    }[]
  >(
    q.trim().length >= 2
      ? `/people/search?q=${encodeURIComponent(q.trim())}`
      : null,
  );
  useEffect(() => {
    const close = (e: MouseEvent) =>
      box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const rows = res.data ?? [];
  return (
    <div ref={box} className="relative w-full sm:w-72 print:hidden">
      <Input
        type="search"
        placeholder="Find a person…"
        aria-label="Find a person"
        value={q}
        onChange={(e) => (setQ(e.target.value), setOpen(true))}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) =>
          e.key === "Enter" && rows[0] && navigate(`/team/${rows[0].id}`)
        }
      />
      {open && q.trim().length >= 2 && (
        <div className="absolute right-0 z-30 mt-1 w-full overflow-hidden rounded-xl border border-line bg-surface shadow-lg">
          {res.isLoading ? (
            <div className="px-3 py-2 text-[13px] text-muted">Looking…</div>
          ) : rows.length ? (
            rows.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => navigate(`/team/${r.id}`)}
                className="flex w-full cursor-pointer flex-col items-start border-b border-line px-3 py-2 text-left last:border-0 hover:bg-hover"
              >
                <span className="text-[13.5px] font-medium">
                  {r.name}
                  {!r.active && (
                    <span className="ml-1.5 text-[12px] font-normal text-muted">
                      (left)
                    </span>
                  )}
                </span>
                <span className="text-[12px] text-muted">
                  {[r.role, r.storeName].filter(Boolean).join(" · ")}
                </span>
              </button>
            ))
          ) : (
            <div className="px-3 py-2 text-[13px] text-muted">
              Nobody by that name.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Shops with their grade, this month's bonus score and last evaluation; shared by Overview and Shops. */
function useShopRows(gradesQuery = "") {
  const grades = useApi<GradesReport>(
    `/reports/grades${gradesQuery ? `?${gradesQuery}` : ""}`,
  );
  const bonus = useApi<BonusList>("/bonus");
  const evals = useApi<EvalList>("/evaluations");
  const month = bonus.data?.months[0];
  const rows = (grades.data?.shops ?? []).map((g) => {
    const b = month?.shops.find((s) => s.storeId === g.storeId);
    const due = evals.data?.due.find((d) => d.storeId === g.storeId);
    return {
      storeId: g.storeId,
      store: g.store,
      grade: g,
      bonus: b ?? null,
      lastEval: due?.last ?? null,
    };
  });
  return {
    rows,
    grades,
    bonus,
    evals,
    loading: grades.isLoading || bonus.isLoading || evals.isLoading,
  };
}
type ShopRow = ReturnType<typeof useShopRows>["rows"][number];

/** Rules, not opinions (like the Owner report): what's worth a look, always with its number. Up to 5. */
function worthALook(
  rows: ShopRow[],
  evals: EvalSummary[],
): { text: string; status: Status; href: string }[] {
  const out: { text: string; status: Status; href: string; w: number }[] = [];
  for (const r of rows) {
    const g = r.grade;
    if (!g.isNew && (g.letter === "D" || g.letter === "F"))
      out.push({
        text: `${r.store} is graded ${g.letter} (${Math.round(g.score ?? 0)} of 100)`,
        status: "accent",
        href: `/owner/shops/${r.storeId}`,
        w: 5,
      });
    else if (
      !g.isNew &&
      g.trend === "down" &&
      g.score != null &&
      g.prevScore != null &&
      g.prevScore - g.score >= 5
    )
      out.push({
        text: `${r.store}'s grade fell ${Math.round(g.prevScore - g.score)} points (${Math.round(g.prevScore)} → ${Math.round(g.score)})`,
        status: "warning",
        href: `/owner/shops/${r.storeId}`,
        w: 4,
      });
    if (!r.lastEval)
      out.push({
        text: `${r.store} has no shop evaluation yet`,
        status: "warning",
        href: `/owner/shops/${r.storeId}`,
        w: 2,
      });
    else if (daysSince(r.lastEval.date) > 45)
      out.push({
        text: `${r.store} last evaluated ${daysSince(r.lastEval.date)} days ago`,
        status: "warning",
        href: `/owner/shops/${r.storeId}`,
        w: 3,
      });
    if (r.bonus && r.bonus.openComplaints > 0)
      out.push({
        text: `${r.store}: ${r.bonus.openComplaints} customer complaint${r.bonus.openComplaints === 1 ? "" : "s"} not won back yet`,
        status: "warning",
        href: `/bonus/${r.storeId}`,
        w: 3,
      });
  }
  const lowEvals = evals.filter(
    (e) => daysSince(e.visitDate) <= 31 && e.ones > 0,
  );
  for (const e of lowEvals)
    out.push({
      text: `${e.store}: ${e.ones} item${e.ones === 1 ? "" : "s"} scored 1 on the ${fmtDate(e.visitDate, true)} evaluation`,
      status: "accent",
      href: `/evaluations/${e.id}`,
      w: 4,
    });
  return out.sort((a, b) => b.w - a.w).slice(0, 5);
}

// ---------------------------------------------------------------------------

export function OwnerOverviewPage() {
  const { me } = useApp();
  const { rows, bonus, evals, loading } = useShopRows();
  const bench = useApi<unknown[]>("/people/bench");
  const month = bonus.data?.months[0];
  const graded = rows.filter((r) => r.grade.score != null && !r.grade.isNew);
  const avg = graded.length
    ? graded.reduce((t, r) => t + (r.grade.score ?? 0), 0) / graded.length
    : null;
  const evaluated = evals.data?.due.filter((d) => d.doneThisMonth).length ?? 0;
  const look = worthALook(rows, evals.data?.evals ?? []);
  return (
    <div className="animate-fade-in print-report">
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 17 ? "afternoon" : "evening"}, ${me.user.firstName}`}
        subtitle={`Every shop · ${fmtDate(localToday())}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PersonSearch />
            <PrintButton what="overview" />
          </div>
        }
      />
      <VerseCard />
      {loading ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile
              label="Shops"
              value={String(rows.length)}
              sub={
                avg != null
                  ? `average grade ${Math.round(avg)} of 100`
                  : "no grades yet"
              }
              href="/owner/shops"
            />
            <Tile
              label="Evaluated this month"
              value={`${evaluated} of ${evals.data?.due.length ?? 0}`}
              sub="monthly shop evaluations"
              href="/evaluations"
            />
            <Tile
              label="Leadership bench"
              value={String(bench.data?.length ?? "…")}
              sub="ready for the next role"
              href="/owner/leaders"
            />
            <Tile
              label="Shop bonus"
              value={month ? fmtMonth(month.month, true) : "—"}
              sub={
                month?.standings
                  .map((t) => `${t.name} ${t.average ?? t.soFar ?? "—"}`)
                  .join(" · ") || "no teams"
              }
              href="/bonus"
            />
          </div>
          <Panel
            title="Worth a look"
            actions={
              <span className="text-[12px] text-muted">
                From the numbers, never a judgment
              </span>
            }
          >
            {look.length ? (
              <div className="flex flex-col gap-2">
                {look.map((x) => (
                  <Link
                    key={x.text}
                    href={x.href}
                    className="flex items-center gap-2 text-[13.5px] hover:underline"
                  >
                    <Pill status={x.status}>
                      {x.status === "accent" ? "Low" : "Watch"}
                    </Pill>
                    {x.text}
                    <Icon name="chevronRight" className="h-4 w-4 text-faint" />
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-[13.5px] text-muted">
                Nothing stands out. Every shop is graded C or better, evaluated
                in the last 45 days, with no complaints open.
              </p>
            )}
          </Panel>
          {month && (
            <section>
              <div className="mb-2 flex items-center justify-between">
                <Eyebrow>Shop bonus · {fmtMonth(month.month)}</Eyebrow>
                <Link href="/bonus" className="text-[12.5px] text-accent">
                  Score cards →
                </Link>
              </div>
              <Standings
                standings={month.standings}
                month={month.month}
                current
              />
            </section>
          )}
          <ShopsTable rows={rows} />
        </div>
      )}
    </div>
  );
}

function Tile({
  label,
  value,
  sub,
  href,
}: {
  label: string;
  value: string;
  sub: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="rounded-xl border border-line bg-surface p-4 transition-colors hover:bg-hover"
    >
      <div className="text-[12px] font-medium uppercase tracking-wide text-faint">
        {label}
      </div>
      <div className="mt-1 text-[24px] font-semibold tabular-nums leading-tight">
        {value}
      </div>
      <div className="mt-1 truncate text-[12.5px] text-muted">{sub}</div>
    </Link>
  );
}

function ShopsTable({ rows }: { rows: ShopRow[] }) {
  const [, navigate] = useLocation();
  if (!rows.length) return <Empty title="No shops yet" icon="store" />;
  return (
    <Panel
      title="Shops"
      pad={false}
      actions={
        <span className="text-[12px] text-muted">
          Best grade first · open a shop for more
        </span>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[11px] font-medium uppercase tracking-wide text-faint">
              <th className="px-3 py-2.5">Shop</th>
              <th className="px-2 py-2.5 text-center">Grade</th>
              <th className="px-2 py-2.5 text-right">Bonus this month</th>
              <th className="px-2 py-2.5">Last evaluation</th>
              <th className="px-3 py-2.5">Weakest area</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const weakest = [...r.grade.areas]
                .filter((a) => a.score != null)
                .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0];
              return (
                <tr
                  key={r.storeId}
                  onClick={() => navigate(`/owner/shops/${r.storeId}`)}
                  className="cursor-pointer border-b border-line transition-colors last:border-0 hover:bg-hover"
                >
                  <td className="px-3 py-2.5 text-[14px] font-medium">
                    {r.store}
                  </td>
                  <td className="px-2 py-2.5 text-center">
                    {r.grade.isNew ? (
                      <span className="text-[12px] text-muted">New</span>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1"
                        title={
                          r.grade.score != null
                            ? `${Math.round(r.grade.score)} of 100`
                            : undefined
                        }
                      >
                        <LetterBadge letter={r.grade.letter} />
                        <Trend t={r.grade.trend} />
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-right text-[13.5px] tabular-nums">
                    {r.bonus ? (
                      r.bonus.score.complete ? (
                        `${Math.round(r.bonus.score.final)} / 100`
                      ) : (
                        <span className="text-muted">
                          {Math.round(r.bonus.score.final)} so far
                        </span>
                      )
                    ) : (
                      <span className="text-faint">not on a team</span>
                    )}
                  </td>
                  <td className="px-2 py-2.5 text-[13.5px]">
                    {r.lastEval ? (
                      <span>
                        {fmtDate(r.lastEval.date, true)}{" "}
                        {r.lastEval.letter && (
                          <b className="ml-1">{r.lastEval.letter}</b>
                        )}
                      </span>
                    ) : (
                      <span className="text-faint">none yet</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-[13px] text-muted">
                    {weakest
                      ? `${AREA_LABEL[weakest.area]} (${Math.round(weakest.score ?? 0)})`
                      : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------------------

/** Shops: the table for any period (grades follow the dates; the bonus and evaluations are this month's). */
export function OwnerShopsPage() {
  const dates = useReportDates();
  const [choosing, setChoosing] = useState(false);
  const { rows, loading } = useShopRows(dates.value.query);
  return (
    <div className="animate-fade-in print-report">
      <PageHeader
        title="Shops"
        subtitle={`Grades for ${dates.value.names.now}, compared with ${dates.value.names.before}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PersonSearch />
            <DatesButton
              choice={dates.choice}
              open={choosing}
              onToggle={() => setChoosing(!choosing)}
            />
            <PrintButton what="shops" />
          </div>
        }
      />
      {choosing && (
        <DatesPanel choice={dates.choice} onChange={dates.setChoice} />
      )}
      {loading ? <Loading /> : <ShopsTable rows={rows} />}
      <p className="mt-3 text-[12.5px] text-muted print:hidden">
        For every number behind the grades, see{" "}
        <Link href="/reports/shops" className="text-accent">
          Reports → Shops
        </Link>
        ; for a printable summary for any period,{" "}
        <Link href="/reports/owner" className="text-accent">
          Reports → Owner report
        </Link>
        .
      </p>
    </div>
  );
}

/** One shop: its grade and why, its evaluations, its bonus card, its people, and Store data. */
export function OwnerShopPage({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  const { me, setStoreId } = useApp();
  const [, navigate] = useLocation();
  const dates = useReportDates();
  const grades = useApi<GradesReport>(`/reports/grades?${dates.value.query}`);
  const evals = useApi<EvalList>("/evaluations");
  const team = useApi<Person[]>(`/team?storeId=${id}`);
  const shop = me.managedStores.find((s) => s.id === id);
  const grade = grades.data?.shops.find((s) => s.storeId === id);
  const mine = (evals.data?.evals ?? []).filter((e) => e.storeId === id);
  const people = (team.data ?? []).filter((p) => p.active);
  if (!shop) return <Empty title="Shop not found" icon="store" />;
  return (
    <div className="animate-fade-in print-report">
      <Link
        href="/owner/shops"
        className="mb-2 inline-block text-[13px] text-muted print:hidden"
      >
        ← Shops
      </Link>
      <PageHeader
        title={shop.name}
        subtitle={`${people.length} people · grade for ${dates.value.names.now}`}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button onClick={() => navigate(`/evaluations/new?store=${id}`)}>
              Evaluate this shop
            </Button>
            <Button onClick={() => navigate(`/bonus/${id}`)}>Bonus card</Button>
            <Button onClick={() => (setStoreId(id), navigate("/store-data"))}>
              Store data
            </Button>
            <PrintButton what="shop" />
          </div>
        }
      />
      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Panel
          title={
            grade?.letter
              ? `Grade ${grade.letter}${grade.score != null ? ` · ${Math.round(grade.score)} of 100` : ""}`
              : "Grade"
          }
        >
          {grades.isLoading ? (
            <Loading />
          ) : grade && !grade.isNew ? (
            <GradeBreakdown shop={grade} />
          ) : (
            <p className="text-[13px] text-muted">
              New shops are graded after their first 4 weeks on Crew.
            </p>
          )}
        </Panel>
        <div className="flex flex-col gap-5">
          <Panel title="Evaluations" pad={false}>
            {mine.length ? (
              mine.slice(0, 8).map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => navigate(`/evaluations/${e.id}`)}
                  className="flex w-full cursor-pointer items-center gap-3 border-b border-line px-4 py-2.5 text-left last:border-0 hover:bg-hover"
                >
                  <span className="w-20 text-[13.5px]">
                    {fmtDate(e.visitDate, true)}
                  </span>
                  <LetterBadge letter={e.letter} />
                  <span className="flex gap-1">
                    {e.categories
                      .filter((c) => c.key !== "outside")
                      .map((c) => (
                        <GradeDot key={c.key} grade={c.grade} />
                      ))}
                  </span>
                  <span className="ml-auto truncate text-[12px] text-muted">
                    {e.evaluator}
                  </span>
                </button>
              ))
            ) : (
              <p className="px-4 py-3 text-[13px] text-muted">
                No evaluations yet.
              </p>
            )}
          </Panel>
          <Panel
            title="People"
            pad={false}
            actions={
              <span className="text-[12px] text-muted">Most senior first</span>
            }
          >
            {team.isLoading ? (
              <Loading />
            ) : (
              <div className="max-h-[420px] overflow-y-auto">
                {people.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => navigate(`/team/${p.id}`)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 border-b border-line px-4 py-2 text-left last:border-0 hover:bg-hover"
                  >
                    <span className="text-[13.5px] font-medium">{p.name}</span>
                    <span className="text-[12px] text-muted">
                      {p.role ? ROLE_LABEL[p.role] : ""}
                      {p.hireDate
                        ? ` · since ${fmtDate(p.hireDate, true)}`
                        : ""}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

/** Leaders: regional managers, store managers (the Manager report) and the leadership bench. */
export function OwnerLeadersPage() {
  const dates = useReportDates();
  const [choosing, setChoosing] = useState(false);
  const hq = useApi<Person[]>("/team?storeId=admins");
  const grades = useApi<GradesReport>(`/reports/grades?${dates.value.query}`);
  const evals = useApi<EvalList>("/evaluations");
  const raises =
    useApi<{ storeId: number; status: string; createdAt: number }[]>(
      "/raises?status=",
    );
  const regionals = (hq.data ?? []).filter(
    (p) => p.access === "regional" && p.active,
  );
  const month = localToday().slice(0, 7);
  return (
    <div className="animate-fade-in print-report">
      <PageHeader
        title="Leaders"
        subtitle={`Regional managers, store managers and the leadership bench · ${dates.value.names.now}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PersonSearch />
            <DatesButton
              choice={dates.choice}
              open={choosing}
              onToggle={() => setChoosing(!choosing)}
            />
            <PrintButton what="leaders" />
          </div>
        }
      />
      {choosing && (
        <DatesPanel choice={dates.choice} onChange={dates.setChoice} />
      )}
      <div className="flex flex-col gap-5">
        <Panel title="Regional managers" pad={false}>
          {hq.isLoading || grades.isLoading ? (
            <Loading />
          ) : !regionals.length ? (
            <p className="px-4 py-3 text-[13px] text-muted">
              No regional managers yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-line text-[11px] font-medium uppercase tracking-wide text-faint">
                    <th className="px-3 py-2.5">Regional manager</th>
                    <th className="px-2 py-2.5 text-right">Shops</th>
                    <th
                      className="px-2 py-2.5 text-right"
                      title="The average of their shops' grades for the period"
                    >
                      Average grade
                    </th>
                    <th
                      className="px-2 py-2.5 text-right"
                      title="Their shops evaluated this calendar month"
                    >
                      Evaluated this month
                    </th>
                    <th
                      className="px-3 py-2.5 text-right"
                      title="Raise and promotion requests from their store managers still waiting, and the oldest"
                    >
                      Raises waiting
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {regionals.map((r) => {
                    const ids = r.regionalStoreIds;
                    const g = (grades.data?.shops ?? []).filter(
                      (s) =>
                        ids.includes(s.storeId) && s.score != null && !s.isNew,
                    );
                    const avg = g.length
                      ? g.reduce((t, s) => t + (s.score ?? 0), 0) / g.length
                      : null;
                    const done = (evals.data?.due ?? []).filter(
                      (d) => ids.includes(d.storeId) && d.doneThisMonth,
                    ).length;
                    const due = (evals.data?.due ?? []).filter((d) =>
                      ids.includes(d.storeId),
                    ).length;
                    const waiting = (raises.data ?? []).filter(
                      (x) => ids.includes(x.storeId) && x.status === "pending",
                    );
                    const oldest = waiting.length
                      ? Math.max(
                          ...waiting.map((x) =>
                            Math.floor((Date.now() - x.createdAt) / DAY),
                          ),
                        )
                      : null;
                    return (
                      <tr
                        key={r.id}
                        className="border-b border-line last:border-0"
                      >
                        <td className="px-3 py-2.5 text-[14px] font-medium">
                          {r.name}
                        </td>
                        <td className="px-2 py-2.5 text-right text-[13.5px] tabular-nums">
                          {ids.length}
                        </td>
                        <td className="px-2 py-2.5 text-right text-[13.5px] tabular-nums">
                          {avg != null ? Math.round(avg) : "—"}
                        </td>
                        <td
                          className={cx(
                            "px-2 py-2.5 text-right text-[13.5px] tabular-nums",
                            due > 0 &&
                              done < due &&
                              month === localToday().slice(0, 7) &&
                              "text-muted",
                          )}
                        >
                          {done} of {due}
                        </td>
                        <td className="px-3 py-2.5 text-right text-[13.5px] tabular-nums">
                          {waiting.length}
                          {oldest != null && (
                            <span className="ml-1 text-[12px] text-muted">
                              (oldest {oldest} days)
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <section>
          <Eyebrow className="mb-2">Store managers</Eyebrow>
          <ManagerReportPage dates={dates.value} />
        </section>
        <BenchPanel />
      </div>
    </div>
  );
}

/** The weekly Bible verse (CLAUDE.md): the owner chooses verses ahead. */
export function OwnerVersePage() {
  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Weekly verse"
        subtitle="One King James Version verse each week, the same at every shop"
      />
      <WeeklyVersesPanel />
    </div>
  );
}

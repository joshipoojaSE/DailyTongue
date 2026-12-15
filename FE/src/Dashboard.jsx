// The practice dashboard: how long the learner practised (Free Talk and scenes) each day.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getActivity } from "./api.js";
import { BackButton } from "./common.jsx";
import { byMonth, formatDuration } from "./progress.js";
import Tongue from "./Tongue.jsx";

// The date ranges on offer: days ending today, or everything since the first practice.
const RANGES = [7, 30, 90, "all"];

// Days arrive as IST calendar dates ("2026-09-15"). Formatting them at UTC midnight
// keeps that calendar date whatever the browser's time zone.
const toDate = (day) => new Date(`${day}T00:00:00Z`);
const utc = (options) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
const longDay = utc({ weekday: "short", day: "numeric", month: "short" });
const shortDay = utc({ day: "numeric", month: "short" });
const fullDay = utc({ day: "numeric", month: "short", year: "numeric" });
const weekday = utc({ weekday: "short" });
const longMonth = utc({ month: "long", year: "numeric" });
const shortMonth = utc({ month: "short" });
const shortMonthYear = utc({ month: "short", year: "2-digit" });

const plural = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;

// "Today", "Yesterday" or "Mon 14 Sept".
function dayName(date, today) {
  const ago = (toDate(today) - toDate(date)) / 86_400_000;
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  return longDay.format(toDate(date));
}

const PLOT_HEIGHT = 200;
const AXIS_BAND = 30;
const MARGIN = { top: 22, right: 8, left: 44 };
const MAX_BAR_WIDTH = 24;

// Evenly spaced y-axis ticks in minutes, from 0 to at least `max`, at most five of them.
function ticksFor(max) {
  const step = [15, 30, 60, 120, 180, 240, 360, 480, 600, 720, 1200].find((s) => max / s <= 4) ?? 1440;
  const count = Math.max(1, Math.ceil(max / step));
  return { step, ticks: Array.from({ length: count + 1 }, (_, i) => i * step) };
}

// A column rounded at the top and square at the baseline.
function barPath(x, top, width, bottom) {
  const r = Math.min(4, width / 2, bottom - top);
  return (
    `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}` +
    `H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${bottom}Z`
  );
}

// Practice time as columns, one per day or month, pink where `met` and muted on the rest,
// with the goal, if given, as a reference line. Hover a bar, or focus the chart and use the
// arrow keys, to read its time. Each bar is { key, minutes, met, tick, name, note }: `tick`
// is its x-axis label, `name` and `note` its tooltip text.
function BarChart({ bars, goal, label }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(0);
  // Index of the bar shown in the tooltip, if any.
  const [active, setActive] = useState(null);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    setWidth(wrap.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);

  const n = bars.length;
  const { step, ticks } = ticksFor(Math.max(goal ?? 0, ...bars.map((b) => b.minutes)));
  const top = ticks[ticks.length - 1];
  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const band = plotWidth / n;
  // A 2px gap between bars, narrowed when they are packed so tightly the bars would vanish.
  const barWidth = Math.max(1, Math.min(MAX_BAR_WIDTH, band - Math.min(2, band / 4)));
  const y = (minutes) => MARGIN.top + PLOT_HEIGHT * (1 - minutes / top);
  const baseline = y(0);
  const center = (i) => MARGIN.left + (i + 0.5) * band;
  // Label about one bar per 64px, counting back from the latest so it is always labelled.
  const labelEvery = Math.ceil(n / Math.max(1, Math.floor(plotWidth / 64)));
  const tickLabel = (t) => (t === 0 ? "0" : step % 60 === 0 ? `${t / 60}h` : `${t} min`);

  function handleKeyDown(e) {
    const move = { ArrowLeft: -1, ArrowRight: 1, Home: -n, End: n }[e.key];
    if (!move) return;
    e.preventDefault();
    setActive((i) => Math.min(n - 1, Math.max(0, (i ?? n - 1) + move)));
  }

  const activeBar = active === null ? null : bars[active];

  return (
    <div
      className="chart"
      ref={wrapRef}
      tabIndex={0}
      aria-label={label}
      onKeyDown={handleKeyDown}
      onFocus={() => setActive((i) => i ?? n - 1)}
      onBlur={() => setActive(null)}
      onPointerLeave={() => setActive(null)}
    >
      {width > 0 && (
        <svg width={width} height={MARGIN.top + PLOT_HEIGHT + AXIS_BAND} aria-hidden="true">
          {ticks.map((t) => (
            <g key={t}>
              <line
                className="chart-grid"
                x1={MARGIN.left}
                x2={width - MARGIN.right}
                y1={Math.round(y(t)) + 0.5}
                y2={Math.round(y(t)) + 0.5}
              />
              <text className="chart-tick" x={MARGIN.left - 10} y={y(t)} dy="0.35em" textAnchor="end">
                {tickLabel(t)}
              </text>
            </g>
          ))}

          {bars.map(
            (b, i) =>
              b.minutes > 0 && (
                <path
                  key={b.key}
                  className={`chart-bar ${b.met ? "met" : ""} ${i === active ? "active" : ""}`}
                  d={barPath(center(i) - barWidth / 2, y(b.minutes), barWidth, baseline)}
                />
              )
          )}

          {goal !== undefined && (
            <>
              <line
                className="chart-goal"
                x1={MARGIN.left}
                x2={width - MARGIN.right}
                y1={Math.round(y(goal)) + 0.5}
                y2={Math.round(y(goal)) + 0.5}
              />
              <text
                className="chart-goal-label"
                x={width - MARGIN.right}
                y={y(goal) - 7}
                textAnchor="end"
              >
                Goal · {goal} min
              </text>
            </>
          )}

          {bars.map((b, i) => {
            if ((n - 1 - i) % labelEvery !== 0) return null;
            // The last label would run off the edge when bars are narrow, so it ends there instead.
            const atEdge = i === n - 1 && band < 56;
            return (
              <text
                key={b.key}
                className={`chart-tick ${i === active ? "active" : ""}`}
                x={atEdge ? width - MARGIN.right : center(i)}
                y={baseline + 20}
                textAnchor={atEdge ? "end" : "middle"}
              >
                {b.tick}
              </text>
            );
          })}

          {bars.map((b, i) => (
            <rect
              key={b.key}
              fill="transparent"
              x={MARGIN.left + i * band}
              y={MARGIN.top}
              width={band}
              height={PLOT_HEIGHT}
              onPointerEnter={() => setActive(i)}
            />
          ))}
        </svg>
      )}

      {activeBar && (
        <div
          className="chart-tip"
          style={{
            left: Math.min(Math.max(center(active), 64), width - 64),
            top: y(activeBar.minutes),
          }}
        >
          <strong>{activeBar.minutes ? formatDuration(activeBar.minutes) : "No practice"}</strong>
          <span>{activeBar.name}</span>
          {activeBar.minutes > 0 && <span>{activeBar.note}</span>}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, detail }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      <span className="stat-detail">{detail}</span>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M5 12.5l4.5 4.5L19 7.5"
      />
    </svg>
  );
}

// Days and their times, newest first.
function DayList({ days, goal, today }) {
  return (
    <ul className="day-list">
      {days
        .map((d) => (
          <li key={d.date} className={d.minutes ? "" : "none"}>
            <span className="day-list-name">{dayName(d.date, today)}</span>
            <span className="day-list-time">
              {d.minutes ? formatDuration(d.minutes) : "No practice"}
            </span>
            <span className="day-list-goal">
              {d.minutes >= goal && (
                <>
                  <CheckIcon />
                  Goal met
                </>
              )}
            </span>
          </li>
        ))
        .reverse()}
    </ul>
  );
}

// Months and their totals, newest first. A month opens to show its days; the current one
// starts open.
function MonthList({ months, goal, today }) {
  return months
    .map((m, i) => {
      const name = <span className="day-list-name">{longMonth.format(toDate(m.days[0].date))}</span>;
      if (!m.minutes) {
        return (
          <div key={m.month} className="month none">
            <div className="month-row">
              {name}
              <span className="day-list-time">No practice</span>
            </div>
          </div>
        );
      }
      return (
        <details key={m.month} className="month" open={i === months.length - 1}>
          <summary className="month-row">
            <svg className="month-arrow" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 5l7 7-7 7"
              />
            </svg>
            {name}
            <span className="day-list-time">{formatDuration(m.minutes)}</span>
            <span className="day-list-goal">
              {m.goalDays > 0 && (
                <>
                  <CheckIcon />
                  {plural(m.goalDays, "goal day")}
                </>
              )}
            </span>
          </summary>
          <DayList days={m.days} goal={goal} today={today} />
        </details>
      );
    })
    .reverse();
}

// All practice so far and today's, whichever range is picked. `today` is the practice
// timer's live count, or null if it hasn't loaded.
function LifetimeBanner({ progress, today }) {
  const { lifetime, days, goal_minutes: goal } = progress;
  const todayMinutes = today ? Math.floor(today.seconds / 60) : days[days.length - 1].minutes;
  return (
    <section className="lifetime" aria-label="All practice so far">
      {lifetime.first_day ? (
        <>
          <p>
            <strong>{formatDuration(lifetime.minutes)}</strong>
            practised since {fullDay.format(toDate(lifetime.first_day))}
          </p>
          <p>
            {plural(lifetime.days_practised, "day")} practised · Today: {todayMinutes} of {goal} min
          </p>
        </>
      ) : (
        <p>Your total starts with your first minute of practice.</p>
      )}
    </section>
  );
}

// The report on one range: 7, 30 or 90 days by day, or "all" by month.
function Report({ range, progress }) {
  const { days, goal_minutes: goal } = progress;
  const all = range === "all";
  const n = days.length;
  const today = days[n - 1].date;
  const total = days.reduce((sum, d) => sum + d.minutes, 0);
  const goalDays = days.filter((d) => d.minutes >= goal).length;
  const most = (items) => items.reduce((a, b) => (b.minutes > a.minutes ? b : a));
  const best = most(days);
  const months = all ? byMonth(days, goal) : [];
  const bestMonth = all && most(months);

  const bars = all
    ? months.map((m) => {
        const date = toDate(m.days[0].date);
        return {
          key: m.month,
          minutes: m.minutes,
          met: true,
          tick: (months.length <= 12 ? shortMonth : shortMonthYear).format(date),
          name: longMonth.format(date),
          note: `Goal met on ${plural(m.goalDays, "day")}`,
        };
      })
    : days.map((d) => ({
        key: d.date,
        minutes: d.minutes,
        met: d.minutes >= goal,
        tick: (n <= 7 ? weekday : shortDay).format(toDate(d.date)),
        name: dayName(d.date, today),
        note: d.minutes >= goal ? "Goal met" : `${goal - d.minutes} min short of goal`,
      }));

  return (
    <>
      <div className="stats">
        {all ? (
          // The banner already has the total.
          <Stat
            label="Best month"
            value={bestMonth.minutes ? formatDuration(bestMonth.minutes) : "—"}
            detail={
              bestMonth.minutes
                ? longMonth.format(toDate(bestMonth.days[0].date))
                : "No practice yet"
            }
          />
        ) : (
          <Stat label="Total practice" value={formatDuration(total)} detail={`in the last ${n} days`} />
        )}
        <Stat
          label="Daily average"
          value={formatDuration(Math.round(total / n))}
          detail={all ? "since you started" : "per day"}
        />
        <Stat
          label="Goal met"
          value={plural(goalDays, "day")}
          detail={`of ${n}, at ${goal} min a day`}
        />
        <Stat
          label="Best day"
          value={best.minutes ? formatDuration(best.minutes) : "—"}
          detail={
            best.minutes ? (all ? fullDay : longDay).format(toDate(best.date)) : "No practice yet"
          }
        />
      </div>

      <section className="card">
        <div className="card-head">
          <h3>{all ? "Practice per month" : "Minutes per day"}</h3>
          {!all && (
            <ul className="legend">
              <li>
                <span className="legend-swatch met" />
                Goal met
              </li>
              <li>
                <span className="legend-swatch" />
                Below goal
              </li>
            </ul>
          )}
        </div>
        <BarChart
          key={range}
          bars={bars}
          goal={all ? undefined : goal}
          label={
            all
              ? "Time practised per month. Use the left and right arrow keys to read each month."
              : "Minutes practised per day. Use the left and right arrow keys to read each day."
          }
        />
      </section>

      <section className="card">
        <h3>{all ? "Month by month" : "Day by day"}</h3>
        {all ? (
          <MonthList months={months} goal={goal} today={today} />
        ) : (
          <DayList days={days} goal={goal} today={today} />
        )}
      </section>
    </>
  );
}

export default function Dashboard({ today, onBack }) {
  const [range, setRange] = useState(RANGES[0]);
  // "loading" | "done" | "error". The last report stays on screen while another loads.
  const [status, setStatus] = useState("loading");
  // { range, progress }: while another range loads, this is still the last one's.
  const [report, setReport] = useState(null);
  // Bumped to retry after an error.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let ignore = false;
    setStatus("loading");
    getActivity(range)
      .then((data) => {
        if (ignore) return;
        setReport({ range, progress: data });
        setStatus("done");
      })
      .catch(() => {
        if (!ignore) setStatus("error");
      });
    return () => {
      ignore = true;
    };
  }, [range, attempt]);

  let body;
  if (!report) {
    body =
      status === "error" ? (
        <div className="empty">
          <Tongue size={96} mood="oops" />
          <p>Couldn't load your practice.</p>
          <button type="button" className="retry" onClick={() => setAttempt((a) => a + 1)}>
            Try again
          </button>
        </div>
      ) : (
        <div className="empty">
          <Tongue size={96} mood="thinking" />
          <p>Loading your practice…</p>
        </div>
      );
  } else {
    body = (
      <>
        <LifetimeBanner progress={report.progress} today={today} />
        {status === "error" && (
          <div className="error">
            <Tongue size={28} mood="oops" />
            Couldn't load {range === "all" ? "all your practice" : `the last ${range} days`}.
            <button type="button" className="retry" onClick={() => setAttempt((a) => a + 1)}>
              Try again
            </button>
          </div>
        )}
        <div className={`report ${status === "loading" ? "refreshing" : ""}`}>
          <Report range={report.range} progress={report.progress} />
        </div>
      </>
    );
  }

  return (
    <main className="dashboard">
      <div className="container dashboard-inner">
        <BackButton onClick={onBack}>Back to chat</BackButton>

        <div className="dashboard-heading">
          <h2>Your practice</h2>
          <div className="range" role="group" aria-label="Date range">
            {RANGES.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={range === days}
                onClick={() => setRange(days)}
              >
                {days === "all" ? "All time" : `${days} days`}
              </button>
            ))}
          </div>
        </div>

        {body}
      </div>
    </main>
  );
}

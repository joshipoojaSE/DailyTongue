// Pure helpers for the practice dashboard.

// "42 min", "1h", "1h 9m".
export function formatDuration(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

/**
 * Groups consecutive days ({ date: "YYYY-MM-DD", minutes }, oldest first) by calendar month:
 * [{ month: "YYYY-MM", minutes, goalDays, days }], oldest first. goalDays counts the days
 * that reached `goal` minutes.
 */
export function byMonth(days, goal) {
  const months = [];
  for (const day of days) {
    const month = day.date.slice(0, 7);
    if (months[months.length - 1]?.month !== month) {
      months.push({ month, minutes: 0, goalDays: 0, days: [] });
    }
    const current = months[months.length - 1];
    current.minutes += day.minutes;
    current.goalDays += day.minutes >= goal ? 1 : 0;
    current.days.push(day);
  }
  return months;
}

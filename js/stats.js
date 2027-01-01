const FRIDAY = 5;
let loaded = false;

// Midnight one year before the given day
const yearBefore = (d) => new Date(d.getFullYear() - 1, d.getMonth(), d.getDate());

// Shifts must cover the last 12 months. A shift belongs to the day it started, as in the calendar.
function getStats(shifts, now) {
  const y = now.getFullYear(), m = now.getMonth();
  const monday = new Date(y, m, now.getDate() - ((now.getDay() + 6) % 7));

  const workedSince = (from) => shifts
    .filter((s) => new Date(s.started_at) >= from)
    .reduce((sum, s) => sum + (new Date(s.ended_at) - new Date(s.started_at)), 0);

  // Several punches on one day count as one day
  const days = new Map();
  for (const s of shifts) {
    const start = new Date(s.started_at);
    const key = start.toDateString();
    const day = days.get(key) || { weekday: start.getDay(), ms: 0 };
    day.ms += new Date(s.ended_at) - start;
    days.set(key, day);
  }

  const average = (list) =>
    list.length ? list.reduce((sum, day) => sum + day.ms, 0) / list.length : null;
  const all = [...days.values()];

  return {
    week: workedSince(monday),
    month: workedSince(new Date(y, m, 1)),
    year: workedSince(new Date(y, 0, 1)),
    perday: average(all),
    fridays: average(all.filter((day) => day.weekday === FRIDAY)),
  };
}

async function drawStats() {
  const now = new Date();
  try {
    const stats = getStats(await fetchShifts([yearBefore(now), now]), now);
    for (const [id, ms] of Object.entries(stats)) {
      $(id).textContent = ms === null ? "–" : fmtDuration(ms);
    }
    $("page").hidden = false;
  } catch (error) {
    say(error.message);
  }
}

db.auth.onAuthStateChange((event, session) => {
  setTimeout(() => {
    if (!session) return location.replace("login.html");
    if (loaded) return;
    loaded = true;
    drawStats();
  });
});

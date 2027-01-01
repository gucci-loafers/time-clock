// Shared by all pages

const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
const say = (text) => ($("message").textContent = text);
const note = (box, text) => (box.querySelector(".note").textContent = text);

const SHIFT_COLUMNS = "id, started_at, ended_at, original_started_at, original_ended_at";

const fmtDate = (d) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const fmtTime = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const fmtMonth = (d) => d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });

function fmtDuration(ms) {
  const mins = Math.floor(ms / 60000);
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

// "Fri 1 Jan, 08:00 – 16:00". The end date is only shown when it differs.
function fmtSpan(startedAt, endedAt) {
  const a = new Date(startedAt);
  const from = `${fmtDate(a)}, ${fmtTime(a)}`;
  if (!endedAt) return `${from} – now`;
  const b = new Date(endedAt);
  const sameDay = a.toDateString() === b.toDateString();
  return `${from} – ${sameDay ? "" : fmtDate(b) + ", "}${fmtTime(b)}`;
}

const isEdited = (s) => !!(s.original_started_at || s.original_ended_at);

// The times as first recorded
const originalStart = (s) => s.original_started_at || s.started_at;
const originalEnd = (s) => s.original_ended_at || s.ended_at;

const fmtChange = (s) =>
  `Changed from ${fmtSpan(originalStart(s), originalEnd(s))} to ${fmtSpan(s.started_at, s.ended_at)}`;

// All finished shifts that started in the period, oldest first.
// The database returns at most 1000 rows at a time.
async function fetchShifts([from, end]) {
  const all = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db.from("shifts")
      .select(SHIFT_COLUMNS)
      .not("ended_at", "is", null)
      .gte("started_at", from.toISOString())
      .lt("started_at", end.toISOString())
      .order("started_at")
      .range(i, i + 999);
    if (error) throw error;
    all.push(...data);
    if (data.length < 1000) return all;
  }
}

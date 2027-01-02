let shown = new Date();
shown.setDate(1);

let ticker;
let latest = 0;
let monthShifts = []; // the punches in the calendar right now, oldest first

function setTimer(startedAt) {
  clearInterval(ticker);
  $("in").hidden = !!startedAt;
  $("timer").hidden = !startedAt;
  if (!startedAt) return;

  const tick = () => {
    const s = Math.max(0, Math.floor((Date.now() - new Date(startedAt)) / 1000));
    $("timer").textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
  };
  tick();
  ticker = setInterval(tick, 1000);
}

async function draw() {
  const call = ++latest;
  const year = shown.getFullYear();
  const month = shown.getMonth();
  const open = await db.from("shifts").select(SHIFT_COLUMNS).is("ended_at", null).maybeSingle();
  const done = await db.from("shifts").select(SHIFT_COLUMNS)
    .not("ended_at", "is", null)
    .gte("started_at", new Date(year, month, 1).toISOString())
    .lt("started_at", new Date(year, month + 1, 1).toISOString())
    .order("started_at");
  if (call !== latest) return; // a newer draw has started meanwhile
  if (open.error || done.error) return say((open.error || done.error).message);

  $("status").textContent = open.data
    ? "Checked in since " + new Date(open.data.started_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "Checked out";
  $("in").disabled = !!open.data;
  $("out").disabled = !open.data;
  setTimer(open.data?.started_at);

  const inMonth = (s) => {
    const d = new Date(s.started_at);
    return d.getFullYear() === year && d.getMonth() === month;
  };
  monthShifts = [...done.data, ...[open.data].filter((s) => s && inMonth(s))];

  drawCalendar(year, month);
  if ($("daybox").open) drawDay(); // opened before the punches were loaded
}

// Draws the month with the punches in monthShifts
function drawCalendar(year, month) {
  $("month").textContent = fmtMonth(new Date(year, month, 1));

  const totals = {};
  const states = {}; // the color of each day: active, edited or done
  for (const s of monthShifts) {
    const start = new Date(s.started_at);
    if (s.ended_at) totals[start.getDate()] = (totals[start.getDate()] || 0) + (new Date(s.ended_at) - start);
    const day = start.getDate();
    if (!s.ended_at) states[day] = "active";
    else if (states[day] !== "active") states[day] = isEdited(s) ? "edited" : states[day] || "done";
  }

  const blanks = (new Date(year, month, 1).getDay() + 6) % 7;
  const length = new Date(year, month + 1, 0).getDate();
  let html = "<tr>" + "<td></td>".repeat(blanks);
  for (let day = 1; day <= length; day++) {
    const total = day in totals ? fmtDuration(totals[day]) : "";
    html += `<td class="${states[day] || ""}"><button type="button" class="day" data-date="${year}-${month + 1}-${day}">${day}<strong>${total}</strong></button></td>`;
    if ((blanks + day) % 7 === 0) html += "</tr><tr>";
  }
  $("days").innerHTML = html + "</tr>";
}

// Slides the old month out and the new one in. Step is 1 for the next month, -1 for the previous.
function changeMonth(step) {
  const table = $("calendar").querySelector("table");
  $("calendar").querySelector(".old")?.remove(); // still sliding from the last time
  const old = table.cloneNode(true);

  // Show the dates right away. The hours appear when draw() has loaded them.
  shown.setMonth(shown.getMonth() + step);
  monthShifts = [];
  drawCalendar(shown.getFullYear(), shown.getMonth());
  draw();

  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  old.className = "old";
  old.inert = true;
  old.querySelector("#days").removeAttribute("id");
  table.after(old);

  const timing = { duration: 280, easing: "ease-out" };
  const away = (side) => `translateX(calc(${side * 100}% + ${side * 16}px))`;
  table.getAnimations().forEach((animation) => animation.cancel());
  table.animate({ transform: [away(step), "none"] }, timing);
  old.animate({ transform: ["none", away(-step)] }, timing).onfinish = () => old.remove();
}

$("days").onclick = (e) => {
  const button = e.target.closest(".day");
  if (!button) return;
  const [y, m, d] = button.dataset.date.split("-").map(Number);
  showDay(new Date(y, m - 1, d));
};

$("logout").onclick = async () => {
  const { error } = await db.auth.signOut({ scope: "local" });
  if (error) say(error.message);
};

for (const [id, fn] of [["in", "check_in"], ["out", "check_out"]]) {
  $(id).onclick = async () => {
    const { error } = await db.rpc(fn);
    say(error ? error.message : "");
    draw();
  };
}

$("prev").onclick = () => changeMonth(-1);
$("next").onclick = () => changeMonth(1);

/* Swipe the calendar on a phone: left for the next month, right for the previous */
let swipe = null; // where the finger started

$("calendar").addEventListener("touchstart", (e) => {
  const t = e.touches[0];
  swipe = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null; // two fingers is a zoom
}, { passive: true });

$("calendar").addEventListener("touchcancel", () => (swipe = null));

$("calendar").addEventListener("touchend", (e) => {
  if (!swipe) return;
  const x = e.changedTouches[0].clientX - swipe.x;
  const y = e.changedTouches[0].clientY - swipe.y;
  swipe = null;
  if (Math.abs(x) < 50 || Math.abs(x) < Math.abs(y) * 1.5) return; // a tap or a scroll
  e.preventDefault(); // do not open the day under the finger
  changeMonth(x < 0 ? 1 : -1);
});

/* User menu */
$("profilebtn").onclick = () => (location.href = "profile.html");
$("statsbtn").onclick = () => (location.href = "stats.html");

document.addEventListener("pointerdown", (e) => {
  if (!$("user").contains(e.target)) $("user").open = false;
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("user").open = false;
});

// A message left by the login page
say(sessionStorage.getItem("message") || "");
sessionStorage.removeItem("message");

db.auth.onAuthStateChange((event, session) => {
  setTimeout(() => {
    if (!session) return location.replace("login.html");
    $("clock").hidden = false;
    draw();
  });
});

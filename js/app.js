const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
let shown = new Date();
shown.setDate(1);
let pendingEmail = "";
let resetting = false;
let codeAccepted = false;

const say = (text) => ($("message").textContent = text);

function show(view) {
  for (const id of ["auth", "verify", "recover", "clock"]) $(id).hidden = id !== view;
}

let ticker;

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
  const year = shown.getFullYear();
  const month = shown.getMonth();
  const open = await db.from("shifts").select("started_at").is("ended_at", null).maybeSingle();
  const done = await db.from("shifts").select("started_at, ended_at")
    .not("ended_at", "is", null)
    .gte("started_at", new Date(year, month, 1).toISOString())
    .lt("started_at", new Date(year, month + 1, 1).toISOString());
  if (open.error || done.error) return say((open.error || done.error).message);

  $("status").textContent = open.data
    ? "Checked in since " + new Date(open.data.started_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "Checked out";
  $("in").disabled = !!open.data;
  $("out").disabled = !open.data;
  setTimer(open.data?.started_at);
  $("month").textContent = shown.toLocaleDateString("en-GB", { month: "long", year: "numeric" });

  const totals = {};
  for (const s of done.data) {
    const start = new Date(s.started_at);
    totals[start.getDate()] = (totals[start.getDate()] || 0) + (new Date(s.ended_at) - start);
  }

  const blanks = (shown.getDay() + 6) % 7;
  const length = new Date(year, month + 1, 0).getDate();
  let html = "<tr>" + "<td></td>".repeat(blanks);
  for (let day = 1; day <= length; day++) {
    const mins = Math.floor((totals[day] || 0) / 60000);
    const total = day in totals ? `${Math.floor(mins / 60)}h ${mins % 60}m` : "";
    html += `<td>${day}<br><strong>${total}</strong></td>`;
    if ((blanks + day) % 7 === 0) html += "</tr><tr>";
  }
  $("days").innerHTML = html + "</tr>";
}

$("login").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const { error } = await db.auth.signInWithPassword({ email: f.email.value, password: f.password.value });
  say(error ? error.message : "");
};

$("register").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  pendingEmail = f.email.value;
  const { error } = await db.auth.signUp({
    email: pendingEmail,
    password: f.password.value,
    options: { data: { first_name: f.first.value, last_name: f.last.value } },
  });
  if (error) return say(error.message);
  say("Check your email for a code. No email? You may already have an account.");
  show("verify");
};

$("verify").onsubmit = async (e) => {
  e.preventDefault();
  const token = e.target.elements.code.value.trim();
  const { error } = await db.auth.verifyOtp({ email: pendingEmail, token, type: "email" });
  say(error ? error.message : "");
};

$("google").onclick = () =>
  db.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.origin + location.pathname },
  });

$("logout").onclick = async () => {
  const { error } = await db.auth.signOut({ scope: "local" });
  if (error) say(error.message);
};

$("forgot").onclick = () => {
  resetting = true;
  codeAccepted = false;
  $("recover").reset();
  say("");
  show("recover");
};

$("sendcode").onclick = async () => {
  const email = $("recover").elements.email;
  if (!email.reportValidity()) return;
  const { error } = await db.auth.resetPasswordForEmail(email.value);
  say(error ? error.message : "If that account exists, a code is on its way.");
};

$("recover").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  if (!codeAccepted) {
    const { error } = await db.auth.verifyOtp({
      email: f.email.value, token: f.code.value.trim(), type: "recovery",
    });
    if (error) return say(error.message);
    codeAccepted = true;
  }
  const { error } = await db.auth.updateUser({ password: f.password.value });
  if (error) return say(error.message);
  resetting = false;
  say("Password changed.");
  show("clock");
  draw();
};

$("cancel").onclick = async () => {
  await db.auth.signOut();
  resetting = false;
  say("");
  show("auth");
};

for (const [id, fn] of [["in", "check_in"], ["out", "check_out"]]) {
  $(id).onclick = async () => {
    const { error } = await db.rpc(fn);
    say(error ? error.message : "");
    draw();
  };
}

$("prev").onclick = () => { shown.setMonth(shown.getMonth() - 1); draw(); };
$("next").onclick = () => { shown.setMonth(shown.getMonth() + 1); draw(); };

db.auth.onAuthStateChange((event, session) => {
  setTimeout(() => {
    if (resetting) return;
    show(session ? "clock" : "auth");
    if (session) draw();
  });
});
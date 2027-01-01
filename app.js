const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
let shown = new Date();
shown.setDate(1);
let pendingEmail = "";

const say = (text) => ($("message").textContent = text);

function show(view) {
  for (const id of ["auth", "verify", "clock"]) $(id).hidden = id !== view;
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

$("logout").onclick = () => db.auth.signOut();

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
    show(session ? "clock" : "auth");
    if (session) draw();
  });
});
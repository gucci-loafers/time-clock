const shown = new Date();
shown.setDate(1);
let email = "";
let loaded = false;
let latest = 0;

/* ---------- Name and password ---------- */

async function loadUser() {
  const { data, error } = await db.auth.getUser();
  if (error) return say(error.message);

  const info = data.user.user_metadata;
  const [first, ...rest] = (info.full_name || "").split(" "); // Google users
  const f = $("nameform").elements;
  f.first.value = info.first_name || first;
  f.last.value = info.last_name || rest.join(" ");

  email = data.user.email;
  $("myemail").textContent = email;
  $("passform").hidden = !(data.user.app_metadata.providers || []).includes("email");
  $("page").hidden = false;
}

$("nameform").onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  const f = form.elements;
  const { error } = await db.auth.updateUser({
    data: { first_name: f.first.value.trim(), last_name: f.last.value.trim() },
  });
  note(form, error ? error.message : "Name saved.");
};

$("passform").onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  const f = form.elements;
  note(form, "");

  // Logging in again proves that the current password is right
  const check = await db.auth.signInWithPassword({ email, password: f.current.value });
  if (check.error) {
    const wrong = check.error.code === "invalid_credentials";
    return note(form, wrong ? "Current password is wrong." : check.error.message);
  }

  const { error } = await db.auth.updateUser({ password: f.password.value });
  if (error) return note(form, error.message);
  form.reset();
  note(form, "Password changed.");
};

/* ---------- Punches ---------- */

// The value a datetime-local input expects, in local time
function inputValue(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Inputs have no seconds, so reuse a known exact time when it shows the same minute
function exactTime(value, ...known) {
  return known.find((iso) => iso && inputValue(iso) === value) || new Date(value).toISOString();
}

// Shows the delete dialog. Resolves to true if the user chose Delete.
function confirmDelete(text) {
  const box = $("deletebox");
  $("deletetext").textContent = text;
  box.returnValue = ""; // Escape leaves this as it is, so clear the last answer
  box.showModal();
  return new Promise((resolve) => {
    box.onclose = () => resolve(box.returnValue === "delete");
  });
}

// Clicking outside the dialog cancels
$("deletebox").onclick = (e) => {
  if (e.target === $("deletebox")) $("deletebox").close();
};

function punchItem(s) {
  const li = $("punch").content.firstElementChild.cloneNode(true);
  const find = (selector) => li.querySelector(selector);
  const form = find("form");
  const { start, end } = form.elements;

  find(".span").textContent = fmtSpan(s.started_at, s.ended_at);
  find(".duration").textContent = s.ended_at
    ? fmtDuration(new Date(s.ended_at) - new Date(s.started_at))
    : "Checked in now";
  if (isEdited(s)) {
    li.classList.add("edited");
    find(".change").textContent = fmtChange(s);
    find(".change").hidden = false;
  }

  // A running entry has no check-out time to edit yet
  end.disabled = !s.ended_at;
  end.parentElement.hidden = !s.ended_at;

  find(".edit").onclick = () => {
    form.hidden = !form.hidden;
    find(".edit").textContent = form.hidden ? "Edit" : "Cancel";
    start.value = inputValue(s.started_at);
    end.value = s.ended_at ? inputValue(s.ended_at) : "";
    note(li, "");
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await db.rpc("edit_shift", {
      p_id: String(s.id),
      p_start: exactTime(start.value, s.started_at, s.original_started_at),
      p_end: s.ended_at ? exactTime(end.value, s.ended_at, s.original_ended_at) : null,
    });
    if (error) return note(li, error.message);
    drawPunches();
  };

  find(".delete").onclick = async () => {
    if (!(await confirmDelete(fmtSpan(s.started_at, s.ended_at)))) return;
    const { error } = await db.rpc("delete_shift", { p_id: String(s.id) });
    if (error) return note(li, error.message);
    drawPunches();
  };

  return li;
}

async function drawPunches() {
  const call = ++latest;
  const year = shown.getFullYear();
  const month = shown.getMonth();
  $("month").textContent = fmtMonth(shown);

  const { data, error } = await db.from("shifts").select(SHIFT_COLUMNS)
    .gte("started_at", new Date(year, month, 1).toISOString())
    .lt("started_at", new Date(year, month + 1, 1).toISOString())
    .order("started_at", { ascending: false });
  if (call !== latest) return; // a newer month was asked for meanwhile
  say(error ? error.message : "");
  if (error) return $("punches").replaceChildren();

  $("punches").replaceChildren(...data.map(punchItem));
  if (!data.length) $("punches").textContent = "No punches this month.";
}

$("prev").onclick = () => { shown.setMonth(shown.getMonth() - 1); drawPunches(); };
$("next").onclick = () => { shown.setMonth(shown.getMonth() + 1); drawPunches(); };

/* ---------- Start ---------- */

db.auth.onAuthStateChange((event, session) => {
  setTimeout(() => {
    if (!session) return location.replace("login.html");
    if (loaded) return;
    loaded = true;
    loadUser();
    drawPunches();
  });
});

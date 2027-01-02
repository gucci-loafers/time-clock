// The dialog that opens from the calendar: shows, edits and deletes the punches of one day

let openDay = null;

function drawDay() {
  const items = monthShifts
    .filter((s) => new Date(s.started_at).toDateString() === openDay.toDateString())
    .map(punchItem);
  $("punches").replaceChildren(...items);
  if (!items.length) $("punches").textContent = "No punches on this day.";
}

function showDay(date) {
  openDay = date;
  $("daytitle").textContent = fmtDate(date);
  drawDay();
  $("daybox").showModal();
}

// After a change: update the calendar first, then the list in the dialog
async function refreshDay() {
  await draw();
  drawDay();
}

$("closeday").onclick = () => $("daybox").close();

// Pressing outside the dialog closes it
$("daybox").onmousedown = (e) => {
  if (e.target === $("daybox")) $("daybox").close();
};

/* ---------- One punch ---------- */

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
    refreshDay();
  };

  find(".delete").onclick = async () => {
    if (!(await confirmDelete(fmtSpan(s.started_at, s.ended_at)))) return;
    const { error } = await db.rpc("delete_shift", { p_id: String(s.id) });
    if (error) return note(li, error.message);
    refreshDay();
  };

  return li;
}

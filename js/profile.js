let email = "";
let loaded = false;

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

/* ---------- Start ---------- */

db.auth.onAuthStateChange((event, session) => {
  setTimeout(() => {
    if (!session) return location.replace("login.html");
    if (loaded) return;
    loaded = true;
    loadUser();
    loadAutoExport();
  });
});

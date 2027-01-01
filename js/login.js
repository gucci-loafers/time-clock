let pendingEmail = "";
let resetting = false;
let codeAccepted = false;

function show(view) {
  for (const id of ["auth", "verify", "recover"]) $(id).hidden = id !== view;
  $("registerbtn").hidden = view !== "auth";
}

/* ---------- Log in ---------- */

$("login").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const { error } = await db.auth.signInWithPassword({ email: f.email.value, password: f.password.value });
  say(error ? error.message : "");
};

// Google sends the user back to the clock page, which must be
// an allowed redirect URL in Supabase
$("google").onclick = () =>
  db.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: new URL("./", location.href).href },
  });

/* ---------- Create account ---------- */

const registerBox = $("registerbox");

$("registerbtn").onclick = () => registerBox.showModal();
$("closeregister").onclick = () => registerBox.close();

// Pressing outside the dialog closes it. What was typed is kept.
registerBox.onmousedown = (e) => {
  if (e.target === registerBox) registerBox.close();
};

$("register").onsubmit = async (e) => {
  e.preventDefault();
  const form = e.target;
  const f = form.elements;
  note(form, "");
  pendingEmail = f.email.value;
  const { error } = await db.auth.signUp({
    email: pendingEmail,
    password: f.password.value,
    options: { data: { first_name: f.first.value.trim(), last_name: f.last.value.trim() } },
  });
  if (error) return note(form, error.message);
  registerBox.close();
  say("Check your email for a code. No email? You may already have an account.");
  show("verify");
};

$("verify").onsubmit = async (e) => {
  e.preventDefault();
  const token = e.target.elements.code.value.trim();
  const { error } = await db.auth.verifyOtp({ email: pendingEmail, token, type: "email" });
  say(error ? error.message : "");
};

/* ---------- Forgot password ---------- */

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
  sessionStorage.setItem("message", "Password changed."); // shown by the clock page
  location.replace("./");
};

$("cancel").onclick = async () => {
  await db.auth.signOut();
  resetting = false;
  say("");
  show("auth");
};

/* ---------- Start ---------- */

db.auth.onAuthStateChange((event, session) => {
  setTimeout(() => {
    if (resetting) return; // the reset code logs the user in before the password is changed
    if (session) location.replace("./");
    else show("auth");
  });
});

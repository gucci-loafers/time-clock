// Checks every new password field and shows a green checkmark once the password is valid.
// Fields for an existing password are left alone.
const PASSWORD_HELP =
  "Use at least 8 characters, with letters, numbers and symbols like ! # %. Letters such as \u00e6, \u00f8 and \u00e5 are not allowed.";

const isValidPassword = (text) =>
  text.length >= 8 &&
  /^[ -~]+$/.test(text) && // only ASCII, from space to ~
  /[A-Za-z]/.test(text) &&
  /[0-9]/.test(text) &&
  /[^A-Za-z0-9 ]/.test(text); // a symbol

for (const input of document.querySelectorAll('input[autocomplete="new-password"]')) {
  const box = document.createElement("span");
  box.className = "password";
  input.before(box);
  box.append(input);
  box.insertAdjacentHTML("beforeend",
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l5 5L19 7"/></svg>');

  const update = () => {
    const valid = isValidPassword(input.value);
    box.classList.toggle("valid", valid);
    // Stops the form from being sent and tells the user why
    input.setCustomValidity(valid || !input.value ? "" : PASSWORD_HELP);
  };
  input.addEventListener("input", update);
  input.addEventListener("change", update); // some password managers only send this
  input.form.addEventListener("reset", () => setTimeout(update)); // once the field is empty
  update();
}

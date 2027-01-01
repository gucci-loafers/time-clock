function closeProfile() {
  $("profile").hidden = true;
  $("user").open = false;
}

$("profilebtn").onclick = async () => {
  $("user").open = false;
  const { data, error } = await db.auth.getUser();
  if (error) return say(error.message);
  const info = data.user.user_metadata;
  const [first, ...rest] = (info.full_name || "").split(" "); // Google users
  const f = $("profile").elements;
  f.first.value = info.first_name || first;
  f.last.value = info.last_name || rest.join(" ");
  $("myemail").textContent = data.user.email;
  $("profile").hidden = false;
};

$("profile").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const { error } = await db.auth.updateUser({
    data: { first_name: f.first.value.trim(), last_name: f.last.value.trim() },
  });
  if (error) return say(error.message);
  closeProfile();
  say("Profile saved.");
};

$("closeprofile").onclick = closeProfile;
$("logout").addEventListener("click", closeProfile);

document.addEventListener("pointerdown", (e) => {
  if (!$("user").contains(e.target)) $("user").open = false;
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("user").open = false;
});
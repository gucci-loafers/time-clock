// The switch on the profile page for getting last month's punches by email.
// The emails are sent by supabase/functions/monthly-export.

const autoBox = $("autoexport");
let autoSaved = { enabled: false, format: "xlsx" };

const autoFormat = () => document.querySelector('input[name="autoformat"]:checked').value;

function drawAutoExport() {
  $("autoswitch").checked = autoSaved.enabled;
  document.querySelector(`input[name="autoformat"][value="${autoSaved.format}"]`).checked = true;
}

function lockAutoExport(locked) {
  $("autoswitch").disabled = locked;
  $("autoformat").disabled = locked;
}

async function loadAutoExport() {
  const { data, error } = await db.from("auto_exports").select("enabled, format").maybeSingle();
  if (error) return note(autoBox, error.message); // stays locked
  if (data) autoSaved = data;
  drawAutoExport();
  lockAutoExport(false);
}

// Saves as soon as something is changed
autoBox.onchange = async () => {
  const wanted = { enabled: $("autoswitch").checked, format: autoFormat() };
  lockAutoExport(true);
  const { error } = await db.rpc("save_auto_export", {
    p_enabled: wanted.enabled,
    p_format: wanted.format,
    p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  if (!error) autoSaved = wanted;
  drawAutoExport(); // goes back to the saved choice if it failed
  lockAutoExport(false);
  note(autoBox, error ? error.message : wanted.enabled ? "Saved. Monthly emails are on." : "Saved. Monthly emails are off.");
};

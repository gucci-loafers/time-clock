// Emails last month's punches as Excel or CSV. Started by the job in sql/auto-export.sql.
//
// Secrets to set in Supabase (Edge Functions > Secrets):
//   SMTP_HOST      for example smtp.gmail.com
//   SMTP_USER      the address or user name to log in with
//   SMTP_PASSWORD  for Gmail: an app password, not the normal password
//   SMTP_FROM      optional, the sender address if it differs from SMTP_USER
//   SMTP_PORT      optional, 465 if not set (Supabase blocks 25 and 587)
//
// "Verify JWT" must be off for this function. It checks its own secret instead.

import { Buffer } from "node:buffer";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import nodemailer from "npm:nodemailer@9";
import XLSX from "npm:xlsx-js-style@1.2.0";

type Shift = {
  started_at: string;
  ended_at: string;
  original_started_at: string | null;
  original_ended_at: string | null;
};

type Export = {
  user_id: string;
  email: string;
  format: "xlsx" | "csv";
  time_zone: string;
  shifts: Shift[];
};

const env = (name: string) => Deno.env.get(name) ?? "";

/* ---------- The file. Keep it the same as in js/export.js ---------- */

function buildRows(shifts: Shift[], timeZone: string) {
  const day = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone }); // YYYY-MM-DD
  const time = (d: Date) => d.toLocaleTimeString("nb-NO", { timeZone, hour: "2-digit", minute: "2-digit" });
  const span = (a: Date, b: Date) =>
    `${day(a)} ${time(a)}–${day(a) === day(b) ? "" : day(b) + " "}${time(b)}`;

  const rows: (string | number)[][] = [["Date", "Check in", "Check out", "Hours", "Changed"]];
  const editedRows: number[] = [];
  let total = 0;

  for (const s of shifts) {
    const a = new Date(s.started_at), b = new Date(s.ended_at);
    const hours = (b.getTime() - a.getTime()) / 3600000;
    total += hours;
    let change = "";
    if (s.original_started_at || s.original_ended_at) {
      const from = span(new Date(s.original_started_at ?? a), new Date(s.original_ended_at ?? b));
      change = `From ${from} to ${span(a, b)}`;
      editedRows.push(rows.length);
    }
    rows.push([day(a), time(a), time(b), Math.round(hours * 100) / 100, change]);
  }

  total = Math.round(total * 100) / 100;
  rows.push(["Total", "", "", total, ""]);
  return { rows, editedRows, total };
}

function toXlsx(rows: (string | number)[][], editedRows: number[]) {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = [{ wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 62 }];
  for (const r of editedRows) {
    for (let c = 0; c < rows[r].length; c++) {
      sheet[XLSX.utils.encode_cell({ r, c })].s = { fill: { patternType: "solid", fgColor: { rgb: "FFE699" } } };
    }
  }
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "Hours");
  return new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }));
}

// Semicolons and decimal commas suit Norwegian Excel
function toCsv(rows: (string | number)[][]) {
  const text = rows.map((r) =>
    r.map((v) => (typeof v === "number" ? String(v).replace(".", ",") : v)).join(";")
  ).join("\r\n");
  return new TextEncoder().encode("\uFEFF" + text);
}

/* ---------- The email ---------- */

function buildEmail(user: Export, month: string) {
  const { rows, editedRows, total } = buildRows(user.shifts, user.time_zone);
  const title = new Date(month + "T00:00:00Z")
    .toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const excel = user.format === "xlsx";

  return {
    from: { name: "PUNCH MONKEY", address: env("SMTP_FROM") || env("SMTP_USER") },
    to: user.email,
    subject: `Your hours for ${title}`,
    text: `Hi!\n\nYour punches for ${title} are attached. Total: ${total} hours.\n\n` +
      `You get this because Monthly email is turned on in your PUNCH MONKEY profile. You can turn it off there.\n`,
    attachments: [{
      filename: `hours_${month.slice(0, 7)}.${user.format}`,
      content: Buffer.from(excel ? toXlsx(rows, editedRows) : toCsv(rows)),
      contentType: excel
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "text/csv; charset=utf-8",
    }],
  };
}

/* ---------- The request ---------- */

Deno.serve(async (req) => {
  const secret = req.headers.get("x-export-secret") ?? "";
  const { month } = await req.json().catch(() => ({}));
  if (!/^\d{4}-\d{2}-01$/.test(month ?? "")) {
    return Response.json({ error: "month must look like 2027-01-01" }, { status: 400 });
  }

  const keys = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}");
  const db = createClient(env("SUPABASE_URL"), keys.default ?? env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });

  // Also checks the secret
  const { data, error } = await db.rpc("get_auto_exports", { p_secret: secret, p_month: month });
  if (error) {
    console.error("Could not get the punches:", error.message);
    return Response.json({ error: error.message }, { status: 400 });
  }

  const port = Number(env("SMTP_PORT") || 465);
  const mailer = nodemailer.createTransport({
    host: env("SMTP_HOST"),
    port,
    secure: port === 465,
    requireTLS: true,
    auth: { user: env("SMTP_USER"), pass: env("SMTP_PASSWORD") },
  });

  let sent = 0, failed = 0;
  for (const user of data as Export[]) {
    try {
      await mailer.sendMail(buildEmail(user, month));
      sent++;
    } catch (e) {
      failed++; // tried again an hour later
      console.error(`Could not email user ${user.user_id}:`, (e as Error).message);
      continue;
    }
    const mark = await db.rpc("mark_auto_export", { p_secret: secret, p_user_id: user.user_id, p_month: month });
    if (mark.error) console.error(`Could not mark user ${user.user_id} as sent:`, mark.error.message);
  }

  console.log(`${month}: ${sent} sent, ${failed} failed`);
  return Response.json({ sent, failed }, { status: failed ? 500 : 200 });
});

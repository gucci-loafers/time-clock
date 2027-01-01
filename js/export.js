function period() {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  const monday = now.getDate() - ((now.getDay() + 6) % 7);
  switch ($("range").value) {
    case "week": return [new Date(y, m, monday - 7), new Date(y, m, monday)];
    case "month": return [new Date(y, m - 1, 1), new Date(y, m, 1)];
    case "year": return [new Date(y - 1, 0, 1), new Date(y, 0, 1)];
    default: {
      if (!$("from").value || !$("to").value) return null;
      const from = new Date($("from").value + "T00:00");
      const end = new Date($("to").value + "T00:00");
      end.setDate(end.getDate() + 1); // include the "To" day
      return from < end ? [from, end] : null;
    }
  }
}

$("range").onchange = () => ($("custom").hidden = $("range").value !== "custom");

$("download").onclick = async () => {
  const dates = period();
  if (!dates) return note($("export"), "Choose a valid From and To date.");
  try {
    const shifts = await fetchShifts(dates);
    if (!shifts.length) return note($("export"), "No completed shifts in that period.");

    const day = (d) => d.toLocaleDateString("sv-SE"); // YYYY-MM-DD
    const time = (d) => d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });
    const span = (a, b) => `${day(a)} ${time(a)}–${day(a) === day(b) ? "" : day(b) + " "}${time(b)}`;
    const rows = [["Date", "Check in", "Check out", "Hours", "Changed"]];
    const editedRows = [];
    let total = 0;
    for (const s of shifts) {
      const a = new Date(s.started_at), b = new Date(s.ended_at);
      const hours = (b - a) / 3600000;
      total += hours;
      let change = "";
      if (isEdited(s)) {
        change = `From ${span(new Date(originalStart(s)), new Date(originalEnd(s)))} to ${span(a, b)}`;
        editedRows.push(rows.length);
      }
      rows.push([day(a), time(a), time(b), Math.round(hours * 100) / 100, change]);
    }
    rows.push(["Total", "", "", Math.round(total * 100) / 100, ""]);

    const last = new Date(dates[1]);
    last.setDate(last.getDate() - 1);
    const name = `hours_${day(dates[0])}_${day(last)}`;

    if ($("format").value === "xlsx") {
      const book = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet(rows);
      sheet["!cols"] = [{ wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 8 }, { wch: 62 }];
      for (const r of editedRows) {
        for (let c = 0; c < rows[r].length; c++) {
          sheet[XLSX.utils.encode_cell({ r, c })].s = { fill: { patternType: "solid", fgColor: { rgb: "FFE699" } } };
        }
      }
      XLSX.utils.book_append_sheet(book, sheet, "Hours");
      XLSX.writeFile(book, name + ".xlsx");
    } else {
      // Semicolons and decimal commas suit Norwegian Excel
      const csv = rows.map((r) =>
        r.map((v) => (typeof v === "number" ? String(v).replace(".", ",") : v)).join(";")
      ).join("\r\n");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv" }));
      link.download = name + ".csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    note($("export"), "");
  } catch (error) {
    note($("export"), error.message);
  }
};

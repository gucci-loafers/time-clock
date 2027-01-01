for (const select of document.querySelectorAll("#export select")) {
  const box = document.createElement("details");
  box.className = "dd";
  const current = document.createElement("summary");
  current.textContent = select.selectedOptions[0].text;
  box.append(current);

  for (const option of select.options) {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = option.text;
    item.setAttribute("aria-pressed", option.selected);
    item.onclick = () => {
      select.value = option.value;
      select.dispatchEvent(new Event("change"));
      current.textContent = option.text;
      for (const other of box.querySelectorAll("button")) {
        other.setAttribute("aria-pressed", other === item);
      }
      box.open = false;
    };
    box.append(item);
  }

  select.hidden = true;
  select.after(box);
}
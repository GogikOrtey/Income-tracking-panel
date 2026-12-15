// Управляет фильтрами, итогами, диаграммой, прокруткой и подсказками. Для file:// получает снимок данных через страницу сервиса на HTTPS.
const site = "https://truebot.pro/workspace/income/";
const storageKey = "income-filters";
const personColors = new Map([
  ["алексей", "#6ed293"],
  ["георгий", "#5aa7fc"],
  ["иван", "#fdb358"],
]);
const scroll = document.querySelector(".scroll"),
  tableFrame = scroll.parentElement,
  table = scroll.querySelector("table");
let selected = {},
  snapshot,
  metric = "m",
  busy = false,
  attempt = 0,
  failure = "",
  tableFilter = "",
  tableSwipe,
  missingAnchor,
  missingTooltip;
try {
  selected = JSON.parse(localStorage.getItem(storageKey)) || {};
} catch {}
if (typeof selected !== "object") selected = {};
// Находит элемент шаблона.
function get(id) {
  return document.getElementById(id);
}
// Создаёт узел без интерпретации данных как HTML.
function element(tag, text = "", cls = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = cls;
  return node;
}
// Форматирует числа с пробелами между тысячами и русским десятичным разделителем.
function formatNumber(value, maximumFractionDigits) {
  return value.toLocaleString("ru-RU", {
    useGrouping: "always",
    maximumFractionDigits,
  });
}
// Форматирует часы и деньги с единицами в обеих вкладках.
function format(value, key) {
  if (value === null) return "—";
  return (
    formatNumber(key === "m" ? value / 100 : value, key === "m" ? 2 : 5) +
    (key === "m" ? " ₽" : " ч")
  );
}
// Связывает счётчик пропусков в карточке или таблице с общей подсказкой по этому полю.
function linkMissingNote(note, key, miss) {
  if (miss) {
    note.tabIndex = 0;
    note.setAttribute("aria-describedby", "missing-" + key);
  } else {
    note.removeAttribute("tabindex");
    note.removeAttribute("aria-describedby");
  }
}
// Создаёт подпись с подсказкой для недостающих значений в таблице.
function missingNote(key, miss, cls, prefix = "пропусков ") {
  const note = element("span", prefix + formatNumber(miss, 0), cls);
  linkMissingNote(note, key, miss);
  return note;
}
// Закрывает подсказку перед сменой данных или при уходе с её счётчика.
function hideMissingTooltip() {
  if (!missingTooltip) return;
  missingTooltip.hidden = true;
  missingAnchor = missingTooltip = null;
}
// Показывает пояснение рядом со счётчиком поверх карточек и прокрутки таблицы.
function showMissingTooltip(event) {
  const anchor = event.target.closest('[aria-describedby^="missing-"]');
  if (!anchor || missingAnchor === anchor) return;
  hideMissingTooltip();
  missingAnchor = anchor;
  missingTooltip = get(anchor.getAttribute("aria-describedby"));
  missingTooltip.hidden = false;
  const bounds = anchor.getBoundingClientRect();
  const width = missingTooltip.offsetWidth;
  const height = missingTooltip.offsetHeight;
  const left = Math.min(innerWidth - width - 8, Math.max(8, (bounds.left + bounds.right - width) / 2));
  const below = bounds.bottom + 6;
  const top = below + height <= innerHeight - 8 ? below : Math.max(8, bounds.top - height - 6);
  missingTooltip.style.left = left + "px";
  missingTooltip.style.top = top + "px";
}
// Позволяет перевести курсор со счётчика на пояснение и закрыть его после ухода.
function leaveMissingTooltip(event) {
  if (!missingAnchor ||
      (!missingAnchor.contains(event.target) && !missingTooltip.contains(event.target))) return;
  const next = event.relatedTarget;
  if (missingAnchor.contains(next) || missingTooltip.contains(next)) return;
  if (event.type === "pointerout" && missingAnchor.matches(":focus-visible")) return;
  hideMissingTooltip();
}
// Оформляет имя сотрудника в таблице округлой меткой с цветом меню или диаграммы.
function markPerson(cell, name, color = personColors.get(name.toLowerCase())) {
  const badge = element("span", name, "person-badge");
  if (color) badge.style.setProperty("--person-color", color);
  cell.replaceChildren(badge);
}
// Добавляет строку в указанную часть таблицы и возвращает её для оформления.
function line(values, cls = "", part = table.tBodies[0]) {
  const tr = element("tr", "", cls);
  for (const v of values)
    tr.append(element(part === table.tHead ? "th" : "td", v ?? "—"));
  part.append(tr);
  return tr;
}
// Подписывает месяцы с указанием года.
function period(v, long = false) {
  const [year, month] = v.split("-");
  return new Date(+year, +month - 1, 1)
    .toLocaleDateString("ru-RU", {
      month: long ? "long" : "short",
      year: "numeric",
    })
    .replace(" г.", "");
}
// Добавляет к вкладке месяца число задач и фактический доход выбранного сотрудника.
function monthPreview(rows) {
  const preview = element("span", "", "month-preview");
  const income = rows.length ? total(rows, "m").value : 0;
  for (const [label, value, isZero] of [
    ["Задач:", formatNumber(rows.length, 0), rows.length === 0],
    ["Доход:", format(income, "m"), income === 0],
  ]) {
    const entry = element("span");
    entry.append(
      element("span", label, "month-label"),
      " ",
      element("span", value, isZero ? "month-value month-zero" : "month-value"),
    );
    preview.append(entry);
  }
  return preview;
}
// Обновляет фильтры, добавляет сводки или группировку месяцев и возвращает фокус активной кнопке.
function choices(id, values, key, grouped = false, monthRows) {
  const box = get(id),
    focus = box.contains(document.activeElement);
  box.replaceChildren();
  let previous = "",
    buttons = box;
  for (const value of values) {
    if (key === "month" && previous.slice(0, 4) !== value.slice(0, 4)) {
      if (grouped) {
        buttons = element("div", "", "month-year");
        box.append(buttons);
      } else if (previous) box.append(element("span", "", "year"));
    }
    previous = value;
    const active = selected[key] === value;
    const b = element(
      "button",
      key === "month" ? period(value) : value || "Все сотрудники",
      active ? "active" : "",
    );
    const color = key === "person" && personColors.get(value.toLowerCase());
    if (color) {
      const dot = element("span", "", "person-dot");
      dot.style.setProperty("--person-color", color);
      b.prepend(dot);
    }
    if (monthRows) b.append(monthPreview(monthRows.get(value) ?? []));
    b.setAttribute("aria-pressed", active);
    b.onclick = () => {
      selected[key] = value;
      render();
    };
    buttons.append(b);
    if (key === "person" && !value && values.length > 1) {
      const divider = element("hr");
      divider.setAttribute("aria-hidden", "true");
      box.append(divider);
    }
  }
  const b = box.querySelector(".active");
  if (focus) b.focus({ preventScroll: true });
  showChoice(box, b, grouped);
}
// Подводит выбранную кнопку к видимой части фильтра или центрирует её в календаре.
function showChoice(box, button, center) {
  const active = button.getBoundingClientRect(),
    track = box.getBoundingClientRect();
  if (center)
    box.scrollLeft +=
      active.left - track.left - (box.clientWidth - active.width) / 2;
  else if (active.left < track.left || active.right > track.right)
    box.scrollLeft += active.left - track.left - 10;
}
// Возвращает выбранный месяц в центр календаря после изменения ширины окна.
function resizeMonths() {
  const box = get("months");
  const active = box.querySelector(".month-year .active");
  if (active) showChoice(box, active, true);
}
// Выводит часы и доход с отдельной подписью о пропусках в строке статистики.
function statisticsLine(name, rows, percent, footer = false) {
  const row = line(
    [name, "", "", percent],
    footer ? "sum" : "",
    footer ? table.tFoot : undefined,
  );
  for (const [i, key] of ["h", "m"].entries()) {
    const cell = row.cells[i + 1];
    const { value, miss } = total(rows, key);
    cell.textContent = format(value, key);
    if (miss)
      cell.append(missingNote(key, miss, "stat-missing"));
  }
  return row;
}
// Заполняет диаграмму, легенду и закреплённый итог статистики в порядке выбранного показателя.
function statistics(groups, list) {
  line(["Сотрудник", "Часы", "Доход", "Доля"], "", table.tHead);
  const sum = total(list, metric).value;
  const ranked = groups.map((group) => ({
    group,
    value: total(group, metric).value,
  }));
  ranked.sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
  const valid = sum > 0 && ranked.every(({ value }) => value >= 0);
  const labels = get("ring-labels"),
    legend = get("legend");
  labels.replaceChildren();
  legend.replaceChildren();
  let start = 0,
    stops = [];
  for (const [i, { group, value }] of ranked.entries()) {
    const share = valid && value !== null ? (100 * value) / sum : null;
    const percent = share === null ? "—" : formatNumber(share, 0) + "%";
    const name = group[0].person;
    const color =
      personColors.get(name.toLowerCase()) ??
      "hsl(" + ((215 + i * 137.5) % 360) + " 72% 54%)";
    const tr = statisticsLine(name, group, percent);
    const dot = element("span", "", "person-dot");
    dot.style.setProperty("--person-color", color);
    tr.firstChild.prepend(dot);
    if (i < 4) {
      const item = element("li");
      item.style.setProperty("--person-color", color);
      item.append(
        element("strong", name),
        element("span", format(value, metric), "legend-amount"),
        element(
          "span",
          share === null ? "" : "(" + percent + ")",
          "legend-share",
        ),
      );
      legend.append(item);
    }
    if (share > 0) {
      const end = Math.min(100, start + share);
      stops.push(color + " " + start + "% " + end + "%");
      if (share >= 6) {
        const angle = (2 * Math.PI * (start + share / 2)) / 100;
        const label = element("span", percent);
        label.style.left = 50 + 38.5 * Math.sin(angle) + "%";
        label.style.top = 50 - 38.5 * Math.cos(angle) + "%";
        labels.append(label);
      }
      start += share;
    }
  }
  statisticsLine("Итого", list, valid ? "100%" : "—", true);
  get("ring").style.background = valid
    ? "conic-gradient(" + stops.join(",") + ")"
    : "";
  get("ring-total").textContent = format(sum, metric);
  get("ring-caption").textContent =
    metric === "m" ? "общий доход" : "всего часов";
  get("chart-title").textContent =
    metric === "m"
      ? "Распределение дохода по сотрудникам"
      : "Распределение часов по сотрудникам";
  get("legend-more").textContent =
    ranked.length > 4
      ? "Остальные в таблице: " + formatNumber(ranked.length - 4, 0)
      : "";
  get("note").textContent = valid
    ? ""
    : "Доли недоступны для значений за этот месяц";
  get("byM").setAttribute("aria-pressed", metric === "m");
  get("byH").setAttribute("aria-pressed", metric === "h");
}
// Показывает доступные месяцы со сводками сотрудника и связывает стрелки с ближайшими периодами.
function renderMonths(months, stats, rows, person) {
  let monthRows;
  if (person) {
    monthRows = new Map();
    for (const row of rows) {
      if (row.person !== person) continue;
      if (!monthRows.has(row.month)) monthRows.set(row.month, []);
      monthRows.get(row.month).push(row);
    }
  }
  choices("months", months, "month", stats, monthRows);
  const index = months.indexOf(selected.month);
  for (const [id, delta] of [
    ["previous-month", -1],
    ["next-month", 1],
  ]) {
    const button = get(id),
      month = months[index + delta];
    button.disabled = !month;
    button.onclick = () => {
      selected.month = month;
      render();
    };
  }
}
// Выводит суммы по колонкам и среднюю ставку по заполненным строкам.
function detailTotals(list, part, team = false) {
  const actual = total(list, "m");
  const amounts = amountFields.map(([key, kind]) => {
    if (key === "m") return format(actual.value, kind);
    const { value, miss } = total(list, key);
    if (key === "rate")
      return format(value === null ? null : value / (list.length - miss), kind);
    return key === "h" && value === null ? "" : format(value, kind);
  });
  const label = team ? "Итого общий" : "Итого";
  const row = line(
    [label, "", "", "", "", ...amounts, ""],
    team ? "sum team-total" : "sum",
    part,
  );
  if (actual.miss)
    row.cells[10].append(missingNote("m", actual.miss, "", " · пропусков "));
}
// Выводит начисления и промежуточные итоги сотрудников, затем закрепляет общий итог выборки.
function details(groups, list) {
  line(
    fields.map((field, i) => (i === 8 ? "Ставка в час" : field)),
    "",
    table.tHead,
  );
  for (const group of groups) {
    if (!selected.person)
      line([group[0].person], "group").firstChild.colSpan = fields.length;
    for (const row of group) {
      const values = row.cells.map((value) => value || null);
      for (const [i, [key, kind]] of amountFields.entries()) {
        const value = row[key];
        if (Number.isFinite(value))
          values[5 + i] =
            kind === "m" ? format(value, kind) : formatNumber(value, 20);
      }
      const { cells } = line(values);
      markPerson(cells[3], row.person);
      const contract = values[4];
      if (contract === "0" || contract === "1") {
        const mark = element("span", "", "contract-mark");
        mark.setAttribute("role", "img");
        mark.setAttribute("aria-label", contract === "1" ? "Договор отмечен" : "Договор не отмечен");
        if (contract === "1") mark.classList.add("checked");
        cells[4].replaceChildren(mark);
      }
    }
    if (groups.length > 1) detailTotals(group);
  }
  detailTotals(list, table.tFoot, !selected.person);
}
// Включает размытие рядом с закреплёнными строками, если за видимым краем есть данные.
function scrollEdges() {
  const headHeight = table.tHead.offsetHeight;
  const footHeight = table.tFoot.offsetHeight;
  const beyondTop = scroll.scrollTop > 1;
  const beyondBottom =
    scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop > 1;
  tableFrame.style.setProperty("--head-height", headHeight + "px");
  tableFrame.style.setProperty(
    "--foot-offset",
    scroll.offsetHeight - scroll.clientHeight + footHeight + "px",
  );
  tableFrame.style.setProperty(
    "--rows-height",
    Math.max(0, scroll.clientHeight - headHeight - footHeight) + "px",
  );
  tableFrame.style.setProperty("--scroll-width", scroll.clientWidth + "px");
  tableFrame.classList.toggle("more-above", beyondTop);
  tableFrame.classList.toggle("more-below", beyondBottom);
}
// Направляет вертикальное колесо над панелью в таблицу, сохраняя нативные жесты внутри неё.
function scrollRows(event) {
  if (
    event.ctrlKey ||
    event.shiftKey ||
    event.defaultPrevented ||
    Math.abs(event.deltaY) <= Math.abs(event.deltaX) ||
    scroll.contains(event.target) ||
    scroll.scrollHeight <= scroll.clientHeight
  )
    return;
  const unit =
    event.deltaMode === 1
      ? 16
      : event.deltaMode === 2
        ? scroll.clientHeight
        : 1;
  event.preventDefault();
  scroll.scrollTop += event.deltaY * unit;
}
// Запоминает начало одиночного жеста за пределами таблицы.
function startSwipe(event) {
  tableSwipe = undefined;
  if (event.touches.length !== 1 || scroll.contains(event.target)) return;
  const { clientX: x, clientY: y } = event.touches[0];
  tableSwipe = { x, y, axis: "" };
}
// Прокручивает строки вертикальным жестом, оставляя горизонтальные жесты фильтрам.
function swipeRows(event) {
  if (!tableSwipe || event.touches.length !== 1 || !event.cancelable) return;
  if (scroll.scrollHeight <= scroll.clientHeight) return;
  const { clientX, clientY } = event.touches[0];
  const dx = Math.abs(clientX - tableSwipe.x);
  const dy = tableSwipe.y - clientY;
  if (!tableSwipe.axis && Math.max(dx, Math.abs(dy)) >= 8)
    tableSwipe.axis = dx < Math.abs(dy) ? "y" : "x";
  if (tableSwipe.axis !== "y") return;
  event.preventDefault();
  scroll.scrollTop += dy;
  tableSwipe.y = clientY;
}
// Применяет фильтры к последнему снимку и синхронизирует оба экрана.
function render() {
  hideMissingTooltip();
  const stats = location.hash === "#stats";
  document.querySelector("main").className = stats ? "stats" : "";
  for (const a of document.querySelectorAll("nav a")) {
    const active = (a.hash === "#stats") === stats;
    a.classList.toggle("active", active);
    if (active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  get("hours-label").textContent = stats ? "Всего часов" : "Отработано часов";
  if (!snapshot) return;
  const { rows, bad, excluded } = snapshot;
  const now = new Date(),
    current =
      now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
  const people = [...new Set(rows.map((r) => r.person))].sort((a, b) =>
    a.localeCompare(b, "ru"),
  );
  const months = [...new Set([current, ...rows.map((r) => r.month)])].sort();
  if (!people.includes(selected.person)) selected.person = "";
  if (!months.includes(selected.month)) selected.month = current;
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ month: selected.month, person: selected.person }),
    );
  } catch {}
  choices("people", ["", ...people], "person");
  const name = stats ? "" : selected.person;
  renderMonths(months, stats, rows, name);
  get("income-label").textContent = stats
    ? "Общий доход сотрудников команды"
    : name
      ? "Итоговый доход"
      : "Итоговый доход всей команды";
  const list = rows.filter(
    (r) => r.month === selected.month && (!name || name === r.person),
  );
  const groups = people
    .map((p) => list.filter((r) => r.person === p))
    .filter((g) => g.length);
  const title = get("title"),
    monthTitle = period(selected.month, true);
  if (name) {
    const person = element("span", name, "title-person");
    const color = personColors.get(name.toLowerCase());
    if (color) person.style.setProperty("--person-color", color);
    title.replaceChildren(person, " — " + monthTitle);
  } else {
    title.textContent =
      (stats ? "Общая статистика за " : "Все сотрудники — ") + monthTitle;
  }
  get("staff-count").textContent = formatNumber(groups.length, 0);
  for (const key of ["h", "m"]) {
    const { value, miss } = total(list, key);
    get(key === "h" ? "hours" : "income").textContent =
      value === null && key === "h" && list.length
        ? "Часы не заполнены"
        : format(value, key);
    const note = get(key + "n");
    note.textContent = miss
      ? (stats ? "Пропусков " : "Пропущено значений — ") + formatNumber(miss, 0)
      : "";
    linkMissingNote(note, key, miss);
  }
  get("warning").textContent =
    (excluded.length
      ? "Итоги могут быть неполными. Исключены строки " +
        excluded.join(", ") +
        ". "
      : "") +
    (bad.length ? "Проверьте значения в строках " + bad.join(", ") : "");
  get("warning").title = get("warning").textContent;
  get("empty").textContent = list.length ? "" : "Нет записей за месяц";
  for (const part of table.children) part.replaceChildren();
  tableFrame.hidden = !list.length;
  scroll.setAttribute(
    "aria-label",
    stats ? "Таблица статистики" : "Таблица начислений",
  );
  get("chart").hidden = !stats || !list.length;
  if (list.length) (stats ? statistics : details)(groups, list);
  const filter = JSON.stringify([stats, selected.month, name]);
  if (filter !== tableFilter) {
    scroll.scrollTo(0, 0);
    tableFilter = filter;
  }
  scrollEdges();
}
// Получает снимок с домена панели без кеширования браузером.
async function download() {
  const response = await fetch("./data.json", {
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error("Сервер вернул HTTP " + response.status);
  return response.json();
}
// Передаёт данные локальному файлу через одноразовый iframe с проверкой отправителя.
function localDownload() {
  return new Promise((resolve, reject) => {
    const frame = element("iframe");
    frame.hidden = true;
    // Освобождает обработчики после ответа или тайм-аута.
    function finish(payload) {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      frame.remove();
      if (payload?.csv) resolve(payload);
      else reject(Error("Нет связи с truebot.pro"));
    }
    // Принимает только ответ созданной HTTPS-страницы.
    function receive(e) {
      if (e.source === frame.contentWindow && e.origin === new URL(site).origin)
        finish(e.data);
    }
    const timer = setTimeout(finish, 15000);
    window.addEventListener("message", receive);
    frame.src = site + "#source";
    document.body.append(frame);
  });
}
// Показывает состояние снимка и время обновления в подсказке под статусом.
function statusView() {
  const stale = snapshot && Date.now() - snapshot.time > 150000;
  const status = get("status"), updated = get("updated");
  status.className = snapshot && !failure && !stale ? "ok" : "";
  status.textContent =
    failure || stale
      ? snapshot
        ? "Данные устарели"
        : "Ошибка загрузки"
      : snapshot
        ? "Данные актуальны"
        : "Загрузка…";
  get("error").textContent =
    failure ||
    (stale
      ? "Источник давно не обновлялся. Показаны последние доступные данные."
      : "");
  if (snapshot) {
    status.tabIndex = 0;
    updated.textContent =
      "Последнее обновление " + new Date(snapshot.time).toLocaleString("ru-RU");
    updated.hidden = false;
  }
}
// Обновляет состояние атомарно и сохраняет последний успешный ответ при ошибках.
async function refresh() {
  if (busy) return;
  busy = true;
  attempt = Date.now();
  get("refresh").disabled = true;
  try {
    const data = await (location.protocol === "file:"
      ? localDownload()
      : download());
    if (!Number.isFinite(data.time) || typeof data.csv !== "string")
      throw Error("Неожиданный ответ сервера");
    const next = decode(data.csv);
    snapshot = { ...next, time: data.time };
    failure = "";
    render();
  } catch (e) {
    failure =
      "Не удалось обновить данные. " +
      (e instanceof TypeError
        ? "Проверьте подключение к интернету."
        : e.message);
    if (!snapshot)
      get("empty").textContent = "Повторите загрузку кнопкой «Обновить»";
  } finally {
    busy = false;
    get("refresh").disabled = false;
    statusView();
  }
}
if (location.hash === "#source" && parent !== window) {
  download()
    .then((data) => parent.postMessage(data, "*"))
    .catch(() => parent.postMessage(null, "*"));
} else {
  scroll.addEventListener("scroll", scrollEdges);
  document.addEventListener("pointerover", showMissingTooltip);
  document.addEventListener("pointerout", leaveMissingTooltip);
  document.addEventListener("focusin", showMissingTooltip);
  document.addEventListener("focusout", leaveMissingTooltip);
  document.addEventListener("scroll", hideMissingTooltip, true);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideMissingTooltip();
  });
  window.addEventListener("resize", hideMissingTooltip);
  document.addEventListener("wheel", scrollRows, { passive: false });
  document.addEventListener("touchstart", startSwipe, { passive: true });
  document.addEventListener("touchmove", swipeRows, { passive: false });
  window.addEventListener("resize", resizeMonths);
  const tableSize = new ResizeObserver(scrollEdges);
  for (const target of [scroll, table, table.tHead, table.tFoot])
    tableSize.observe(target);
  get("refresh").onclick = refresh;
  get("byH").onclick = () => {
    metric = "h";
    render();
  };
  get("byM").onclick = () => {
    metric = "m";
    render();
  };
  window.onhashchange = render;
  document.onvisibilitychange = () => {
    if (!document.hidden && Date.now() - attempt >= 60000) refresh();
  };
  window.ononline = refresh;
  setInterval(refresh, 60000);
  render();
  refresh();
}

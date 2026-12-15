// Управляет фильтрами, метками сотрудников, форматом чисел, итогами и прокруткой. Для file:// получает данные через страницу сервиса на HTTPS.
const site = "https://truebot.pro/workspace/income/";
const storageKey = "income-filters";
const personColors = new Map([
  ["алексей", "#20824e"],
  ["георгий", "#2875dc"],
  ["иван", "#c48d09"],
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
  tableSwipe;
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
// Добавляет отметку о пропусках к итогам фактических часов и дохода.
function summary(list, key) {
  const { value, miss } = total(list, key);
  return (
    format(value, key) + (miss ? " · пропусков " + formatNumber(miss, 0) : "")
  );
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
// Обновляет список кнопок, сохраняя фокус и прокрутку при обновлении данных.
function choices(id, values, key) {
  const box = get(id),
    focus = box.contains(document.activeElement);
  box.replaceChildren();
  let previous = "";
  for (const value of values) {
    if (
      key === "month" &&
      previous &&
      previous.slice(0, 4) !== value.slice(0, 4)
    )
      box.append(element("span", "", "year"));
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
    b.setAttribute("aria-pressed", active);
    b.onclick = () => {
      selected[key] = value;
      render();
    };
    box.append(b);
    if (key === "person" && !value && values.length > 1) {
      const divider = element("hr");
      divider.setAttribute("aria-hidden", "true");
      box.append(divider);
    }
  }
  const b = box.querySelector(".active");
  if (focus) b.focus({ preventScroll: true });
  if (
    b.offsetLeft - box.offsetLeft < box.scrollLeft ||
    b.offsetLeft - box.offsetLeft + b.offsetWidth >
      box.scrollLeft + box.clientWidth
  )
    box.scrollLeft = b.offsetLeft - box.offsetLeft - 10;
}
// Показывает сводку и диаграмму для выбранного показателя.
function statistics(groups, list) {
  line(["Сотрудник", "Часы", "Доход", "Доля"], "", table.tHead);
  const sum = total(list, metric).value;
  const valid = sum > 0 && groups.every((g) => total(g, metric).value >= 0);
  let start = 0,
    stops = [];
  for (const [i, group] of groups.entries()) {
    const value = total(group, metric).value;
    const share = valid && value !== null ? (100 * value) / sum : null;
    const name = group[0].person;
    const color =
      personColors.get(name.toLowerCase()) ??
      "hsl(" + ((215 + i * 137.5) % 360) + " 72% 54%)";
    const tr = line([
      name,
      summary(group, "h"),
      summary(group, "m"),
      share === null ? "—" : formatNumber(share, 1) + "%",
    ]);
    markPerson(tr.firstChild, name, color);
    if (share) {
      stops.push(color + " " + start + "% " + (start + share) + "%");
      start += share;
    }
  }
  line(
    ["Итого", summary(list, "h"), summary(list, "m"), valid ? "100%" : "—"],
    "sum",
    table.tFoot,
  );
  get("ring").hidden = !valid;
  get("ring").style.background = valid
    ? "conic-gradient(" + stops.join(",") + ")"
    : "";
  get("note").textContent = valid ? "" : "Для этого показателя доли недоступны";
  get("byM").className = metric === "m" ? "active" : "";
  get("byH").className = metric === "h" ? "active" : "";
}
// Выводит суммы в соответствующих числовых колонках группы или всей таблицы.
function detailTotals(list, part) {
  const amounts = amountFields.map(([key, kind]) => {
    if (key === "m") return summary(list, key);
    const { value } = total(list, key);
    return key === "h" && value === null ? "" : format(value, kind);
  });
  line(["Итого", "", "", "", "", ...amounts, ""], "sum", part);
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
      markPerson(line(values).cells[3], row.person);
    }
    if (groups.length > 1) detailTotals(group);
  }
  detailTotals(list, table.tFoot);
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
  const stats = location.hash === "#stats";
  document.querySelector("main").className = stats ? "stats" : "";
  for (const a of document.links)
    a.className = (a.hash === "#stats") === stats ? "active" : "";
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
  choices("months", months, "month");
  const name = stats ? "" : selected.person;
  get("income-label").textContent = name
    ? "Итоговый доход"
    : "Итоговый доход всей команды";
  const list = rows.filter(
    (r) => r.month === selected.month && (!name || name === r.person),
  );
  const groups = people
    .map((p) => list.filter((r) => r.person === p))
    .filter((g) => g.length);
  get("title").textContent =
    (stats ? "Статистика команды" : name || "Все сотрудники") +
    " — " +
    period(selected.month, true);
  for (const key of ["h", "m"]) {
    const { value, miss } = total(list, key);
    get(key === "h" ? "hours" : "income").textContent =
      value === null && key === "h" && list.length
        ? "Часы не заполнены"
        : format(value, key);
    get(key + "n").textContent = miss
      ? "Пропущено значений — " + formatNumber(miss, 0)
      : "";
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
// Отмечает сбой сервера даже при успешной загрузке устаревшего снимка.
function statusView() {
  const stale = snapshot && Date.now() - snapshot.time > 150000;
  get("status").className = snapshot && !failure && !stale ? "ok" : "";
  get("status").textContent =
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
  if (snapshot)
    get("updated").textContent =
      "Последнее обновление " + new Date(snapshot.time).toLocaleString("ru-RU");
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
  document.addEventListener("wheel", scrollRows, { passive: false });
  document.addEventListener("touchstart", startSwipe, { passive: true });
  document.addEventListener("touchmove", swipeRows, { passive: false });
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

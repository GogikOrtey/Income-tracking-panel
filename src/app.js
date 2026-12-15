// Управляет фильтрами, статистикой и обновлениями. Для file:// использует скрытую страницу того же сервиса на HTTPS.
const site = "https://truebot.pro/workspace/income/";
const storageKey = "income-filters";
let selected = {},
  snapshot,
  metric = "m",
  busy = false,
  attempt = 0,
  failure = "";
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
// Форматирует числа и единицы в обеих вкладках.
function format(value, key) {
  if (value === null) return "—";
  return (
    (key === "m" ? value / 100 : value).toLocaleString("ru-RU", {
      maximumFractionDigits: key === "m" ? 2 : 5,
    }) + (key === "m" ? " ₽" : " ч")
  );
}
// Добавляет отметку о пропусках в итоги групп.
function summary(list, key) {
  const { value, miss } = total(list, key);
  return format(value, key) + (miss ? " · пропусков " + miss : "");
}
// Добавляет строку таблицы и возвращает её для оформления.
function line(values, cls = "", tag = "td") {
  const tr = element("tr", "", cls);
  for (const v of values) tr.append(element(tag, v || "—"));
  document.querySelector("table").append(tr);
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
    b.setAttribute("aria-pressed", active);
    b.onclick = () => {
      selected[key] = value;
      render();
    };
    box.append(b);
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
  line(["Сотрудник", "Часы", "Доход", "Доля"], "", "th");
  const sum = total(list, metric).value;
  const valid = sum > 0 && groups.every((g) => total(g, metric).value >= 0);
  let start = 0,
    stops = [];
  for (const [i, group] of groups.entries()) {
    const value = total(group, metric).value;
    const share = valid && value !== null ? (100 * value) / sum : null;
    const color = "hsl(" + ((215 + i * 137.5) % 360) + " 72% 54%)";
    const tr = line([
      group[0].person,
      summary(group, "h"),
      summary(group, "m"),
      share === null
        ? "—"
        : share.toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + "%",
    ]);
    const dot = element("i");
    dot.style.background = color;
    tr.firstChild.prepend(dot);
    if (share) {
      stops.push(color + " " + start + "% " + (start + share) + "%");
      start += share;
    }
  }
  line(
    ["Итого", summary(list, "h"), summary(list, "m"), valid ? "100%" : "—"],
    "sum",
  );
  get("ring").hidden = !valid;
  get("ring").style.background = valid
    ? "conic-gradient(" + stops.join(",") + ")"
    : "";
  get("note").textContent = valid ? "" : "Для этого показателя доли недоступны";
  get("byM").className = metric === "m" ? "active" : "";
  get("byH").className = metric === "h" ? "active" : "";
}
// Выводит все исходные колонки и итоги после каждого сотрудника.
function details(groups) {
  line(fields, "", "th");
  for (const group of groups) {
    if (!selected.person)
      line([group[0].person], "group").firstChild.colSpan = fields.length;
    for (const row of group) {
      const values = row.cells.slice();
      if (Number.isFinite(row.m)) values[10] = format(row.m, "m");
      line(values);
    }
    const tr = line(
      ["Итого", summary(group, "h"), "", "", summary(group, "m"), ""],
      "sum",
    );
    tr.firstChild.colSpan = 7;
  }
}
// Применяет фильтры к последнему снимку и синхронизирует оба экрана.
function render() {
  const stats = location.hash === "#stats";
  document.querySelector("aside").hidden = stats;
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
    get(key + "n").textContent = miss ? "Пропущено значений — " + miss : "";
  }
  get("warning").textContent =
    (excluded.length
      ? "Итоги могут быть неполными. Исключены строки " +
        excluded.join(", ") +
        ". "
      : "") +
    (bad.length ? "Проверьте значения в строках " + bad.join(", ") : "");
  get("empty").textContent = list.length ? "" : "Нет записей за месяц";
  document.querySelector("table").replaceChildren();
  get("chart").hidden = !stats || !list.length;
  if (list.length) (stats ? statistics : details)(groups, list);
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

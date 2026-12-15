// Управляет фильтрами, итогами, диаграммой, прокруткой, подсказками и настройками масштаба и анимаций. Для file:// получает снимок данных через страницу сервиса на HTTPS.
// После перерисовки Web Animations API запускает текущие или прежние переходы по настройке браузера. Кнопка в углу запускает canvas-confetti с учётом системного уменьшения движения.
const site = "https://truebot.pro/workspace/income/";
const storageKey = "income-filters";
const animationKey = "income-animations";
const scaleKey = "income-page-scale";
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
  missingTooltip,
  view;
const motion = matchMedia("(prefers-reduced-motion: no-preference)");
const root = document.documentElement;
const fireConfetti = window.confetti.create(null, { resize: true });
const cardValues = [...document.querySelectorAll(".cards strong")];
let classicMotion = false, scrollTransition = 0, manualRefresh, pageScale = 0.9;
const easeOut = "cubic-bezier(.22, 1, .36, 1)",
  spring = "cubic-bezier(.34, 1.45, .64, 1)";
try {
  selected = JSON.parse(localStorage.getItem(storageKey)) || {};
} catch {}
try {
  classicMotion = localStorage.getItem(animationKey) === "off";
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
// Скрывает полосы до окончания анимаций, включая переходы CSS и быстрые повторные переключения.
function hideHorizontalScrollbars() {
  if (!motion.matches) return;
  root.classList.add("hide-horizontal-scrollbars");
  const transition = ++scrollTransition;
  requestAnimationFrame(async () => {
    while (transition === scrollTransition) {
      const active = document.getAnimations().filter(
        (animation) =>
          (animation.pending || animation.playState === "running") &&
          Number.isFinite(animation.effect.getComputedTiming().endTime),
      );
      if (!active.length && !manualRefresh) {
        root.classList.remove("hide-horizontal-scrollbars");
        scrollEdges();
        return;
      }
      await Promise.allSettled([...active.map((animation) => animation.finished), manualRefresh]);
    }
  });
}
// Запускает анимацию узла, если пользователь не просил уменьшить движение. Используется всеми эффектами ниже.
function play(node, keyframes, options, id = "income-modern") {
  if (!motion.matches || !node?.animate) return;
  const animation = node.animate(keyframes, {
    duration: 460,
    easing: easeOut,
    fill: "backwards",
    ...options,
  });
  animation.id = id;
  return animation;
}
// Проявляет узел из заданного начального состояния в его обычный вид.
function appear(node, from, options) {
  return play(node, [{ ...from, offset: 0 }], options);
}
// Показывает группу узлов по очереди с нарастающей задержкой. Используется для строк, кнопок, карточек и легенды.
function stagger(nodes, from, { delay = 0, step = 35, limit = 24, ...options } = {}) {
  [...nodes]
    .slice(0, limit)
    .forEach((node, i) => appear(node, from, { delay: delay + i * step, ...options }));
}
// Меняет число в карточке или центре кольца и проявляет новое значение из размытия.
function setValue(node, text) {
  if (node.textContent === text) return;
  node.textContent = text;
  if (classicMotion) return;
  appear(
    node,
    { opacity: 0, transform: "translateY(.4em)", filter: "blur(4px)" },
    { duration: 520 },
  );
}
// Переводит подложку вкладок или переключателя «Доход / Часы» под активную кнопку.
function glide(box, active, instant = false) {
  let glider = box.querySelector(":scope > .glider");
  if (!glider) {
    glider = element("span", "", "glider");
    glider.setAttribute("aria-hidden", "true");
    box.append(glider);
    instant = true;
  }
  glider.hidden = !active?.offsetWidth;
  if (glider.hidden) return;
  glider.classList.toggle("instant", instant || classicMotion);
  glider.style.width = active.offsetWidth + "px";
  glider.style.height = active.offsetHeight + "px";
  glider.style.transform =
    "translate(" + active.offsetLeft + "px, " + active.offsetTop + "px)";
}
// Ставит подложки на место без анимации после изменения размеров окна.
function resizeGliders() {
  glide(document.querySelector("nav"), document.querySelector("nav a.active"), true);
  glide(get("byM").parentElement, document.querySelector('.chart-switch [aria-pressed="true"]'), true);
}
// Запоминает вертикальные положения строк статистики и пунктов легенды по ключу перед перерисовкой.
function positions(nodes) {
  return new Map(
    [...nodes]
      .filter((node) => node.dataset.key)
      .map((node) => [node.dataset.key, node.getBoundingClientRect().top]),
  );
}
// Плавно переводит перерисованные строки со старых мест на новые при смене порядка.
function flip(nodes, from) {
  for (const node of nodes) {
    const top = from.get(node.dataset.key);
    if (top === undefined) continue;
    const dy = (top - node.getBoundingClientRect().top) / pageScale;
    if (Math.abs(dy) >= 1)
      play(node, [{ transform: "translateY(" + dy + "px)" }, { transform: "none" }], {
        duration: 620,
        easing: "cubic-bezier(.2, .9, .25, 1.08)",
        fill: "none",
      });
  }
}
// Прорисовывает кольцо диаграммы по кругу, затем показывает итог в центре и подписи долей.
function sweepRing(delay) {
  play(
    get("ring"),
    [
      { "--sweep": "0deg", transform: "rotate(-120deg) scale(.86)" },
      { "--sweep": "360deg", transform: "none" },
    ],
    { delay, duration: 1000, easing: "cubic-bezier(.65, 0, .35, 1)" },
  );
  appear(document.querySelector(".ring-center"), { opacity: 0, transform: "scale(.85)" }, {
    delay: delay + 250,
    duration: 650,
  });
  stagger(get("ring-labels").children, { opacity: 0, transform: "scale(.4)" }, {
    delay: delay + 650,
    step: 80,
    easing: spring,
  });
}
// Оживляет смену экрана после render: появление при загрузке и смене вкладки, сдвиг по направлению месяца, перестановку строк и кольцо.
function animateView(change, direction, from) {
  if (!motion.matches) return;
  const rows = [...table.tBodies[0].rows];
  const chart = !get("chart").hidden;
  if (from) flip([...rows, ...get("legend").children], from);
  if (change === "metric" && chart) sweepRing(0);
  if (!change || change === "metric") return;
  const entrance = change === "intro" || change === "tab";
  const base = entrance ? 160 : 0;
  if (entrance) {
    if (!document.querySelector("main").classList.contains("stats"))
      stagger(get("people").children, { opacity: 0, transform: "translateX(-14px)" }, { step: 30 });
    stagger(get("months").children, { opacity: 0, transform: "translateY(-8px)" }, {
      step: 25,
      limit: 16,
    });
    stagger(document.querySelectorAll(".cards > div"), {
      opacity: 0,
      transform: "translateY(16px) scale(.97)",
    }, { delay: 60, step: 70, duration: 560 });
    stagger(document.querySelectorAll(".insights > :not([hidden])"), {
      opacity: 0,
      transform: "translateY(18px)",
    }, { delay: 120, step: 90, duration: 640 });
  }
  appear(get("title"), {
    opacity: 0,
    transform: "translate(" + direction * 16 + "px, " + (direction ? 0 : 6) + "px)",
  });
  stagger(rows, {
    opacity: 0,
    transform: "translate(" + direction * 22 + "px, " + (direction ? 0 : 8) + "px)",
  }, { delay: base, step: 22 });
  stagger(table.tFoot.rows, { opacity: 0 }, { delay: base + 160 });
  if (chart) {
    sweepRing(base + 80);
    stagger(get("legend").children, { opacity: 0, transform: "translateX(12px)" }, {
      delay: base + 220,
      step: 60,
    });
  }
  const active = { person: "#people .active", month: "#months .active" }[change];
  if (active)
    play(
      document.querySelector(active),
      [{ transform: "scale(.92)" }, { transform: "scale(1.04)" }, { transform: "none" }],
      { duration: 380, fill: "none" },
    );
}
// Запускает короткий переход из ветки add и отменяет прошлый переход этого узла.
function playClassic(node, keyframes, duration, delay = 0) {
  if (!motion.matches || document.hidden || !node) return;
  for (const animation of node.getAnimations())
    if (animation.id === "income-update") animation.cancel();
  play(node, keyframes, { duration, delay, easing: "cubic-bezier(.2, .75, .25, 1)" }, "income-update");
}
// Воспроизводит переходы из add для вкладок, фильтров, изменившихся итогов и диаграммы.
function animateClassic(change, previousValues, ringChanged) {
  if (!motion.matches || document.hidden) return;
  const screenChanged = change === "intro" || change === "tab";
  const filterChanged = screenChanged || change === "month" || change === "person";
  const indicatorChanged = change === "metric";
  if (filterChanged) {
    playClassic(get("title"), { opacity: [0.55, 1] }, 230);
    if (screenChanged) {
      for (const [index, value] of cardValues.entries()) {
        if (index === 2 && !view.stats) continue;
        const card = value.parentElement;
        playClassic(card, { opacity: [0.35, 1] }, 300, index * 45);
        if (view.stats) playClassic(card.querySelector(".stat-icon"),
          { transform: ["translateY(4px) scale(.9)", "none"] }, 330, index * 45);
      }
      if (!view.stats) playClassic(get("staff"), { opacity: [0.35, 1] }, 280);
    } else {
      const filter = change === "month" ? "months" : "people";
      playClassic(get(filter).querySelector(".active"), {
        boxShadow: ["inset 0 0 0 2px #4f9bff99", "inset 0 0 0 2px #4f9bff00"],
      }, 360);
    }
  }
  if (!screenChanged) {
    for (const [index, value] of cardValues.entries()) {
      if ((index < 2 || view.stats) && value.textContent !== previousValues[index])
        playClassic(value, { opacity: [0.45, 1], transform: ["translateY(3px)", "none"] }, 250);
    }
  }
  if (filterChanged || indicatorChanged) {
    if (tableFrame.hidden) playClassic(get("empty"), { opacity: [0.35, 1] }, 250);
    else playClassic(table.tBodies[0], { opacity: [0.4, 1] }, 280);
  }
  if (!get("chart").hidden && (filterChanged || indicatorChanged || ringChanged)) {
    const ring = get("ring");
    playClassic(ring, ring.style.background
      ? { "--sweep": ["0deg", "360deg"] }
      : { opacity: [0.3, 1] }, 560);
    playClassic(get("ring-labels"), { opacity: [0, 1] }, 210, 250);
    playClassic(get("ring-total"), { opacity: [0.4, 1], transform: ["scale(.94)", "none"] }, 320);
    for (const [index, item] of [...get("legend").children].entries())
      playClassic(item, { opacity: [0.3, 1], transform: ["translateX(-4px)", "none"] }, 250, index * 45);
  }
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
  const width = missingTooltip.offsetWidth * pageScale;
  const height = missingTooltip.offsetHeight * pageScale;
  const left = Math.min(innerWidth - width - 8, Math.max(8, (bounds.left + bounds.right - width) / 2));
  const below = bounds.bottom + 6;
  const top = below + height <= innerHeight - 8 ? below : Math.max(8, bounds.top - height - 6);
  missingTooltip.style.left = left / pageScale + "px";
  missingTooltip.style.top = top / pageScale + "px";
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
  showChoice(box, b, grouped, true);
}
// Подводит выбранную кнопку к видимой части фильтра или центрирует её в календаре, при смене выбора плавно.
function showChoice(box, button, center, smooth = false) {
  const active = button.getBoundingClientRect(),
    track = box.getBoundingClientRect();
  let left = 0;
  if (center) left = active.left - track.left - (box.clientWidth * pageScale - active.width) / 2;
  else if (active.left < track.left || active.right > track.right)
    left = active.left - track.left - 10;
  if (Math.abs(left) >= 1)
    box.scrollBy({ left: left / pageScale, behavior: smooth && motion.matches && !classicMotion ? "smooth" : "instant" });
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
    tr.dataset.key = name;
    const dot = element("span", "", "person-dot");
    dot.style.setProperty("--person-color", color);
    tr.firstChild.prepend(dot);
    if (i < 4) {
      const item = element("li");
      item.dataset.key = "legend:" + name;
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
  setValue(get("ring-total"), format(sum, metric));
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
  glide(get("byM").parentElement, get(metric === "m" ? "byM" : "byH"));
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
        : 1 / pageScale;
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
  scroll.scrollTop += dy / pageScale;
  tableSwipe.y = clientY;
}
// Применяет фильтры к последнему снимку и скрывает полосы прокрутки на время анимаций.
function render() {
  hideHorizontalScrollbars();
  hideMissingTooltip();
  const stats = location.hash === "#stats";
  document.querySelector("main").className = stats ? "stats" : "";
  for (const a of document.querySelectorAll("nav a")) {
    const active = (a.hash === "#stats") === stats;
    a.classList.toggle("active", active);
    if (active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  glide(document.querySelector("nav"), document.querySelector("nav a.active"));
  get("hours-label").textContent = stats ? "Всего часов" : "Отработано часов";
  if (!snapshot) return;
  const previousValues = classicMotion ? cardValues.map((value) => value.textContent) : null;
  const previousRing = get("ring").style.background;
  get("empty").classList.remove("loading");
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
  const name = stats ? "" : selected.person;
  const change = !view
    ? "intro"
    : view.stats !== stats
      ? "tab"
      : view.month !== selected.month
        ? "month"
        : view.name !== name
          ? "person"
          : stats && view.metric !== metric
            ? "metric"
            : "";
  const direction =
    change === "month"
      ? Math.sign(months.indexOf(selected.month) - months.indexOf(view.month))
      : 0;
  view = { stats, month: selected.month, name, metric };
  choices("people", ["", ...people], "person");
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
  setValue(get("staff-count"), formatNumber(groups.length, 0));
  for (const key of ["h", "m"]) {
    const { value, miss } = total(list, key);
    if (key === "h") {
      get("hours").textContent =
        value === null && list.length ? "Часы не заполнены" : format(value, key);
    } else {
      setValue(get("income"), format(value, key));
    }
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
  const from =
    !classicMotion && stats && (change === "metric" || !change)
      ? positions([...table.tBodies[0].rows, ...get("legend").children])
      : null;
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
  if (classicMotion) animateClassic(change, previousValues, previousRing !== get("ring").style.background);
  else animateView(change, direction, from);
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
// Завершает переходы Web Animations обоих режимов при смене настройки движения.
function cancelViewAnimations() {
  for (const animation of document.getAnimations())
    if (animation.id === "income-modern" || animation.id === "income-update") animation.cancel();
}
// Одновременно запускает конфетти из нижних углов в сторону центра. Библиотека рисует частицы на общем холсте и удаляет его после падения.
function celebrate(event) {
  if (!motion.matches) return;
  const { x, y, width, height } = event.currentTarget.getBoundingClientRect();
  const rightX = (x + width / 2) / root.clientWidth;
  const originY = (y + height / 2) / root.clientHeight;
  const angle = root.clientWidth < 600 ? 108 : 125;
  const options = {
    spread: 60,
    startVelocity: Math.min(95, Math.max(50, root.clientHeight / 10)),
    particleCount: 200,
    gravity: 1.15,
    ticks: 150,
    zIndex: 21,
  };
  fireConfetti({ ...options, origin: { x: rightX, y: originY }, angle });
  fireConfetti({ ...options, origin: { x: 1 - rightX, y: originY }, angle: 180 - angle });
}
// Применяет выбранный набор к стилям, индикатору обновления и кнопке конфетти.
function applyMotionMode() {
  root.classList.toggle("classic-motion", classicMotion);
  root.classList.toggle("modern-motion", !classicMotion);
  get("refresh").classList.toggle("spinning", busy && !classicMotion && motion.matches);
  get("celebrate").disabled = !motion.matches;
}
// Восстанавливает масштаб, связывает кнопки с localStorage и обновляет геометрию обеих вкладок.
function bindPageScale() {
  const buttons = document.querySelectorAll(".page-scale button");
  // Применяет сохранённый или выбранный режим и обновляет элементы, зависящие от размеров окна.
  function applyScale(value) {
    const scale = value === "100" ? "100" : "90";
    pageScale = Number(scale) / 100;
    root.dataset.pageScale = scale;
    for (const button of buttons)
      button.setAttribute("aria-pressed", String(button.dataset.scale === scale));
    hideMissingTooltip();
    resizeMonths();
    resizeGliders();
    scrollEdges();
  }
  let savedScale;
  try {
    savedScale = localStorage.getItem(scaleKey);
  } catch {}
  applyScale(savedScale);
  for (const button of buttons) {
    // Сохраняет выбор и применяет его даже при недоступном хранилище.
    button.onclick = () => {
      applyScale(button.dataset.scale);
      try {
        localStorage.setItem(scaleKey, button.dataset.scale);
      } catch {}
    };
  }
  // Подхватывает смену масштаба в другом окне или вкладке того же сайта.
  window.addEventListener("storage", (event) => {
    if (event.storageArea === localStorage && (event.key === scaleKey || event.key === null))
      applyScale(event.newValue);
  });
}
// Связывает настройки с режимом анимаций и закрывает меню повторным нажатием, кликом снаружи или Escape.
function bindSettings() {
  const toggle = get("settings-toggle");
  const panel = get("settings-panel");
  const animations = get("animations-enabled");
  animations.checked = !classicMotion;
  applyMotionMode();
  // Сохраняет выбор в браузере и применяет его сразу, без перерисовки данных.
  animations.onchange = () => {
    classicMotion = !animations.checked;
    try {
      localStorage.setItem(animationKey, classicMotion ? "off" : "on");
    } catch {}
    cancelViewAnimations();
    applyMotionMode();
  };
  // Синхронизирует видимость панели с состоянием кнопки для экранного диктора.
  function setOpen(open) {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  }
  toggle.onclick = () => setOpen(panel.hidden);
  document.addEventListener("click", (event) => {
    if (!panel.hidden && !toggle.parentElement.contains(event.target)) setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || panel.hidden) return;
    setOpen(false);
    toggle.focus();
  });
}
// Обновляет состояние атомарно и сохраняет последний успешный ответ при ошибках.
async function refresh(manual = false) {
  if (busy) return;
  busy = true;
  attempt = Date.now();
  get("refresh").disabled = true;
  if (motion.matches && !classicMotion) get("refresh").classList.add("spinning");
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
    if (!snapshot) {
      get("empty").textContent = "Повторите загрузку кнопкой «Обновить»";
      get("empty").classList.remove("loading");
    }
  } finally {
    busy = false;
    get("refresh").disabled = false;
    statusView();
    if (manual && classicMotion && !failure)
      playClassic(get("status"), { opacity: [0.45, 1] }, 320);
  }
}
if (location.hash === "#source" && parent !== window) {
  download()
    .then((data) => parent.postMessage(data, "*"))
    .catch(() => parent.postMessage(null, "*"));
} else {
  bindPageScale();
  bindSettings();
  get("celebrate").addEventListener("click", celebrate);
  // Учитывает системное уменьшение движения, в том числе при смене настройки в открытой вкладке.
  motion.addEventListener("change", () => {
    if (!motion.matches) {
      cancelViewAnimations();
      fireConfetti.reset();
    }
    applyMotionMode();
  });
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
  window.addEventListener("resize", resizeGliders);
  get("refresh").addEventListener("animationiteration", () => {
    if (!busy) get("refresh").classList.remove("spinning");
  });
  const tableSize = new ResizeObserver(scrollEdges);
  for (const target of [scroll, table, table.tHead, table.tFoot])
    tableSize.observe(target);
  // Скрывает полосы от клика до загрузки и окончания вращения кнопки.
  get("refresh").onclick = () => {
    const loading = refresh(true);
    const spin = get("refresh").getAnimations({ subtree: true })
      .find((animation) => ["spin", "refresh-spin"].includes(animation.animationName));
    const updating = Promise.allSettled([loading, spin?.finished]);
    manualRefresh = updating;
    updating.then(() => {
      if (manualRefresh === updating) manualRefresh = undefined;
    });
    hideHorizontalScrollbars();
  };
  // Скрывает полосы и открывает вкладку сотрудников без якоря в адресе.
  document.querySelector("nav").addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    hideHorizontalScrollbars();
    if (!link.getAttribute("href") && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) {
      event.preventDefault();
      if (location.hash) {
        history.pushState(null, "", location.pathname + location.search);
        render();
      }
    }
  });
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
  window.ononline = () => refresh();
  setInterval(refresh, 60000);
  render();
  refresh();
}

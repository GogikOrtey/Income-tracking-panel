// Проверяет начисления, сводки месяцев, интерактивную статистику, масштаб, анимации, конфетти, загрузку и прокрутку в Chromium и Firefox. Перед замерами геометрии ждёт окончания анимаций.
global.Papa = require("papaparse");
const assert = require("node:assert/strict"),
  pw = require("playwright"),
  { decode, total, numeric } = require("./src/data.js");
const { pathToFileURL } = require("node:url");
const site = "https://truebot.pro/workspace/income/";
const file = pathToFileURL(process.cwd() + "/index.html").href;
const header = [
  "Месяц",
  "Клиент",
  "Вид работ",
  "Сотрудник",
  "Договор",
  "Чел.час по договору",
  "План",
  "Факт",
  "Ставка, ч.час",
  "Итого план, руб",
  "Итого факт, руб",
  "Комментарий",
];
// Создаёт начисление с планом, ставкой и многострочным комментарием.
function row(person, h, m, month = "2026-12", rate = "1,200", contract = "") {
  return [
    month,
    "",
    "",
    person,
    contract,
    "2,5",
    "3",
    h,
    rate,
    "2 500,50",
    m,
    'тест, "строка"\nещё',
  ];
}
const csv = Papa.unparse([
  header,
  row("Алексей", "1,5", "1 200,50", "2026-12", "1,200", "1"),
  row("Алексей", "2", "800", "2026-12", "1,201", "0"),
  row("Георгий", "1", "500", "2026-12", "", "20"),
  row("Иван", "", "", "2027-01", ""),
  row("Георгий", "10", "0", "2027-01", "0"),
]);
// Дожидается окончания конечных анимаций, чтобы геометрия измерялась в покое. Бесконечные эффекты вроде пульса статуса пропускаются.
function settle(p) {
  return p.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) =>
          a.playState !== "running" ||
          a.effect.getComputedTiming().iterations === Infinity,
      ),
  );
}
// Проверяет анимации, скрытие горизонтальных полос и режим уменьшенного движения.
async function checkMotion(p) {
  await settle(p);
  // Считает анимации, которые app.js запустил после действия, без CSS-эффектов.
  const count = () =>
    p.evaluate(
      () =>
        document
          .getAnimations()
          .filter((a) => !(a instanceof CSSAnimation || a instanceof CSSTransition))
          .length,
    );
  await p.click("#byH");
  assert.ok((await count()) > 0);
  await p.click("#byM");
  assert.deepEqual(await p.locator("#people, #months, .scroll").evaluateAll((nodes) =>
    nodes.map((node) => getComputedStyle(node).overflowX)
  ), ["hidden", "hidden", "hidden"]);
  await p.waitForFunction(() => getComputedStyle(document.querySelector(".scroll")).overflowX === "auto");
  const viewport = p.viewportSize();
  await p.setViewportSize({ width: 360, height: 720 });
  // Проверяет скрытие полос непосредственно после клика по вкладке.
  const onClick = await p.locator('a[href=""]').evaluate((link) => {
    link.click();
    return getComputedStyle(document.querySelector(".scroll")).overflowX;
  });
  assert.equal(onClick, "hidden");
  await p.waitForSelector('a[href=""][aria-current="page"]');
  await p.waitForFunction(() => {
    const table = document.querySelector(".scroll");
    return getComputedStyle(table).overflowX === "auto" && table.scrollWidth > table.clientWidth;
  });
  await p.setViewportSize(viewport);
  await p.click('a[href="#stats"]');
  await p.waitForSelector("main.stats");
  await p.waitForFunction(() => getComputedStyle(document.querySelector(".scroll")).overflowX === "auto");
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.click("#next-month");
  assert.equal(await count(), 0);
  assert.equal(await p.locator(".scroll").evaluate((node) => getComputedStyle(node).overflowX), "auto");
  await p.click("#previous-month");
  await p.emulateMedia({ reducedMotion: null });
  await settle(p);

  const settings = p.getByRole("button", { name: "Настройки" });
  const animations = p.getByRole("switch", { name: "Анимации включены" });
  await settings.click();
  assert.ok(await animations.isChecked());
  await animations.uncheck();
  assert.equal(await p.evaluate(() => localStorage.getItem("income-animations")), "off");
  await p.keyboard.press("Escape");
  const classic = await p.locator("#byH").evaluate((button) => {
    button.click();
    const ring = document.querySelector("#ring").getAnimations()
      .find((animation) => animation.id === "income-update");
    const body = document.querySelector("tbody").getAnimations()
      .find((animation) => animation.id === "income-update");
    return [ring?.effect.getTiming().duration, body?.effect.getTiming().duration,
      getComputedStyle(document.querySelector("header")).animationName];
  });
  assert.deepEqual(classic, [560, 280, "none"]);

  await p.reload();
  await p.waitForSelector("#status.ok");
  await settings.click();
  assert.equal(await animations.isChecked(), false);
  await p.keyboard.press("Escape");
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.click("#byH");
  assert.equal(await count(), 0);
  await p.click("#byM");
  await p.emulateMedia({ reducedMotion: null });
  await settings.click();
  await animations.check();
  await p.keyboard.press("Escape");
  assert.equal(await p.evaluate(() => localStorage.getItem("income-animations")), "on");
  await p.click("#byH");
  assert.equal(await p.locator("#ring").evaluate((ring) => ring.getAnimations()
    .find((animation) => animation.id === "income-modern")?.effect.getTiming().duration), 1000);
  await p.click("#byM");
  await settle(p);
}
// Проверяет одновременный запуск конфетти из двух углов, уборку холста и неизменность раскладки.
async function checkConfetti(p) {
  await settle(p);
  const button = p.getByRole("button", { name: "Запустить конфетти" });
  const canvas = p.locator("body > canvas");
  const viewport = p.viewportSize();
  const box = await button.boundingBox();
  assert.ok(viewport.width - box.x - box.width <= 16);
  assert.ok(viewport.height - box.y - box.height <= 16);

  // Снимает геометрию шапки и основного содержимого до и после запуска эффекта.
  const [before, after] = await button.evaluate((node) => {
    const layout = () => [...document.querySelectorAll("header, main, article, .scroll")]
      .map((item) => item.getBoundingClientRect().toJSON());
    const before = layout();
    node.click();
    return [before, layout()];
  });
  assert.deepEqual(after, before);
  assert.equal(await canvas.evaluate((node) => getComputedStyle(node).pointerEvents), "none");
  const firstFrame = await p.waitForFunction(() => {
    const canvas = document.querySelector("body > canvas");
    if (!canvas) return false;
    const context = canvas.getContext("2d");
    const strip = Math.floor(canvas.width / 4);
    const painted = [0, canvas.width - strip].map((x) =>
      context.getImageData(x, 0, strip, canvas.height).data.some(
        (channel, index) => index % 4 === 3 && channel > 0,
      ),
    );
    return painted.includes(true) && painted;
  });
  assert.deepEqual(await firstFrame.jsonValue(), [true, true]);
  await canvas.waitFor({ state: "detached" });

  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.locator("#celebrate:disabled").waitFor();
  await button.evaluate((node) => node.click());
  assert.equal(await canvas.count(), 0);
  await p.emulateMedia({ reducedMotion: null });
  await p.locator("#celebrate:enabled").waitFor();
}
// Проверяет итоги, цветовые метки, размеры таблицы, общий заголовок и подсказку статуса.
async function checkDetails(p) {
  await settle(p);
  assert.equal(
    await p.innerText("#income-label"),
    "Итоговый доход всей команды",
  );
  assert.equal(await p.locator("#people button:first-child + hr").count(), 1);
  const expectedColors = new Map([
    ["Алексей", "#6ed293"],
    ["Георгий", "#5aa7fc"],
    ["Иван", "#fdb358"],
  ]);
  for (const [name, color] of expectedColors) {
    const dot = p
      .getByRole("button", { name, exact: true })
      .locator(".person-dot");
    assert.equal(
      await dot.evaluate((span) =>
        span.style.getPropertyValue("--person-color"),
      ),
      color,
    );
  }
  const badge = p.locator("tbody td:nth-child(4) .person-badge").first();
  assert.equal(await badge.innerText(), "Алексей");
  assert.ok(
    await badge.evaluate((span) =>
      Math.abs(
        span.getBoundingClientRect().height / 2 -
          parseFloat(getComputedStyle(span).borderTopLeftRadius) -
          3,
      ) < 1,
    ),
  );
  assert.equal(
    await badge.evaluate((span) => {
      const text = document.createRange();
      text.selectNodeContents(span);
      return text.getClientRects().length;
    }),
    1,
  );
  assert.equal(
    await badge.evaluate((span) =>
      span.style.getPropertyValue("--person-color"),
    ),
    expectedColors.get("Алексей"),
  );
  const layout = await p.locator(".scroll").evaluate((scroller) => {
    const table = scroller.querySelector("table");
    const heading = table.tHead.rows[0].cells;
    scroller.scrollTop = scroller.scrollHeight;
    const word = document.createRange();
    word.selectNodeContents(heading[5]);
    word.setStart(heading[5].firstChild, heading[5].textContent.lastIndexOf(" ") + 1);
    return {
      columns: [1, 2, 4, 5, 6, 7, 8, 9].map((i) => heading[i].getBoundingClientRect().width),
      rightSpace:
        scroller.clientWidth - Math.round(table.getBoundingClientRect().width),
      horizontalOverflow: scroller.scrollWidth - scroller.clientWidth,
      contractHeaderWordLines: word.getClientRects().length,
      blur: getComputedStyle(table.tFoot).backdropFilter,
      background: getComputedStyle(table.tFoot.rows[0].cells[0])
        .backgroundColor,
      corners: [0, -1].map((index) =>
        getComputedStyle([...table.tFoot.rows[0].cells].at(index)).borderRadius,
      ),
      subtotalGap: Math.round(
        table.tFoot.getBoundingClientRect().top -
          table.tBodies[0].lastElementChild.getBoundingClientRect().bottom,
      ),
    };
  });
  assert.deepEqual(layout, {
    columns: [125, 115, 75, 84, 56, 66, 78, 78],
    rightSpace: 0,
    horizontalOverflow: 0,
    contractHeaderWordLines: 1,
    blur: "blur(2px)",
    background: "rgba(177, 231, 194, 0.4)",
    corners: ["6px 0px 0px 6px", "0px 6px 6px 0px"],
    subtotalGap: 6,
  });
  assert.equal(await p.getByRole("img", { name: "Договор отмечен", exact: true }).count(), 1);
  assert.equal(await p.getByRole("img", { name: "Договор не отмечен", exact: true }).count(), 1);
  assert.equal(await p.locator(".contract-mark.checked").evaluate((mark) => getComputedStyle(mark).borderWidth), "0px");
  assert.deepEqual(
    await p.locator(".contract-mark:not(.checked)").evaluate((mark) =>
      ["::before", "::after"].map((arm) => getComputedStyle(mark, arm).backgroundColor),
    ),
    ["rgb(120, 134, 154)", "rgb(120, 134, 154)"],
  );
  assert.equal(await p.locator("tbody tr:not(.group, .sum) td:nth-child(5)").last().innerText(), "20");
  assert.equal(await p.locator("tfoot td").first().innerText(), "Итого общий");
  assert.equal(await p.locator("tbody .sum td").first().innerText(), "Итого");
  assert.equal(
    await p.locator("thead th:nth-child(9)").innerText(),
    "Ставка в час",
  );
  assert.match(
    await p.locator("tbody td:nth-child(9)").first().innerText(),
    /^1\s200 ₽$/,
  );
  assert.match(
    await p.locator("tbody td:nth-child(10)").first().innerText(),
    /^2\s500,5 ₽$/,
  );
  assert.equal(await p.locator(".header-actions #refresh").count(), 1);
  assert.equal(await p.locator("aside #updated").count(), 0);
  assert.ok(
    await p.evaluate(() => {
      const url = document.querySelector('link[rel="icon"]').href;
      const icon = new DOMParser().parseFromString(
        decodeURIComponent(url.slice(url.indexOf(",") + 1)),
        "image/svg+xml",
      ).documentElement;
      return (
        url.startsWith("data:image/svg+xml,") &&
        icon.querySelector("g").isEqualNode(document.querySelector("h1 svg g"))
      );
    }),
  );
  const status = p.locator("#status"),
    tooltip = p.locator("#updated");
  assert.equal(await status.getAttribute("title"), null);
  assert.equal(await tooltip.isVisible(), false);
  await status.hover();
  await tooltip.waitFor();
  assert.match(await tooltip.innerText(), /^Последнее обновление \d/);
  const statusBounds = await status.boundingBox();
  assert.ok((await tooltip.boundingBox()).y >= statusBounds.y + statusBounds.height - 1);
  await p.locator("h1").hover();
  await tooltip.waitFor({ state: "hidden" });
  await status.focus();
  await tooltip.waitFor();
  const totals = (await p.locator("tfoot td").allTextContents()).slice(5, 11);
  assert.deepEqual(
    totals.map((text) => text.replace(/\s/g, "")),
    ["7,5ч", "9ч", "4,5ч", "1200,5₽", "7501,5₽", "2500,5₽"],
  );
  assert.equal(
    await p.locator("tbody .sum td:nth-child(8)").first().innerText(),
    "3,5 ч",
  );
  assert.match(
    await p.locator("tbody .sum td:nth-child(9)").first().innerText(),
    /^1\s200,5 ₽$/,
  );
  await p
    .locator("#months button")
    .filter({ hasText: /янв.*2027/i })
    .click();
  assert.equal(await p.locator("tfoot td:nth-child(8)").innerText(), "10 ч");
  assert.equal(await p.locator("tfoot td:nth-child(9)").innerText(), "0 ₽");
  await p.getByRole("button", { name: "Иван", exact: true }).click();
  assert.equal(await p.locator("#hn").evaluate((note) => getComputedStyle(note).cursor), "default");
  await checkMissingTooltip(p, "#hn", "missing-h", /«Факт»/);
  await checkMissingTooltip(p, "#mn", "missing-m", /«Итого факт, руб»/);
  await checkMissingTooltip(p, "tfoot td:nth-child(11) span", "missing-m", /«Итого факт, руб»/);
  await p.locator("#hn").focus();
  await p.locator("#missing-h").waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#missing-h").waitFor({ state: "hidden" });
  assert.equal(await p.locator("tfoot td:nth-child(8)").innerText(), "");
  assert.equal(await p.locator("tfoot td:nth-child(9)").innerText(), "—");
  await p.getByRole("button", { name: "Все сотрудники", exact: true }).click();
  await p
    .locator("#months button")
    .filter({ hasText: /дек.*2026/i })
    .click();
}
assert.equal(numeric("12,345", true), 1234500);
assert.equal(total(decode(csv).rows, "h").miss, 1);
assert.throws(() => decode("<html>"));
// Проверяет браузерную геометрию и содержимое кастомной подсказки у счётчика.
async function checkMissingTooltip(p, selector, id, label) {
  const anchor = p.locator(selector);
  const tooltip = p.locator("#" + id);
  assert.equal(await anchor.getAttribute("title"), null);
  assert.equal(await anchor.getAttribute("aria-describedby"), id);
  await anchor.hover();
  await tooltip.waitFor();
  assert.match(await tooltip.innerText(), label);
  const bounds = await tooltip.boundingBox();
  const viewport = p.viewportSize();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width);
  assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= viewport.height);
  await tooltip.hover();
  assert.ok(await tooltip.isVisible());
  await p.locator("h1").hover();
  await tooltip.waitFor({ state: "hidden" });
}
// Проверяет раскрытие сводок, цвет нулей и подложку имени без сдвига панели.
async function checkMonthPreviews(p) {
  const december = p.locator("#months button").filter({ hasText: /дек.*2026/i });
  const january = p.locator("#months button").filter({ hasText: /янв.*2027/i });
  const preview = december.locator(".month-preview");
  const article = p.locator("article");
  const person = p.locator("#title .title-person");
  // Дожидается окончания анимации подложки при перемещении курсора.
  const personOpacity = (opacity) =>
    p.waitForFunction(
      (opacity) =>
        getComputedStyle(document.querySelector(".title-person"), "::before")
          .opacity === opacity,
      opacity,
    );
  await preview.waitFor({ state: "hidden" });
  await settle(p);
  const before = await article.boundingBox();
  assert.equal(await december.evaluate((node) => getComputedStyle(node).paddingBottom), "7px");
  await p.evaluate(() => {
    const selectors = ["header", "article", "#title", ".cards", ".table-frame"];
    const panels = selectors.map((selector) => document.querySelector(selector));
    const positions = panels.map((panel) => panel.getBoundingClientRect().top);
    window.monthLayout = { maxShift: 0, frames: 0 };
    // Измеряет положение панели на каждом кадре раскрытия и сворачивания.
    function measure() {
      if (!window.monthLayout) return;
      window.monthLayout.frames++;
      for (const [i, panel] of panels.entries())
        window.monthLayout.maxShift = Math.max(
          window.monthLayout.maxShift,
          Math.abs(panel.getBoundingClientRect().top - positions[i]),
        );
      requestAnimationFrame(measure);
    }
    requestAnimationFrame(measure);
  });
  await december.hover();
  await personOpacity("1");
  await p.waitForFunction(() =>
    [...document.querySelectorAll(".month-preview")].every(
      (preview) => preview.offsetHeight === 37 &&
        getComputedStyle(preview.firstElementChild).paddingTop === "1px" &&
        getComputedStyle(preview.closest("button")).paddingBottom === "7px",
    ),
  );
  assert.deepEqual(await article.boundingBox(), before);
  assert.deepEqual(
    (await preview.locator(":scope > span").allTextContents()).map((value) =>
      value.replace(/\s/g, " "),
    ),
    ["Задач: 2", "Доход: 2 000,5 ₽"],
  );
  await january.locator(".month-preview").hover();
  assert.deepEqual(await january.locator(".month-preview > span").allTextContents(), [
    "Задач: 0",
    "Доход: 0 ₽",
  ]);
  const [label, positive, zero] = await Promise.all([
    preview.locator(".month-label"),
    preview.locator(".month-value"),
    january.locator(".month-zero"),
  ].map((text) => text.first().evaluate((span) => {
    const { color, fontWeight } = getComputedStyle(span);
    return { color, fontWeight };
  })));
  assert.equal(new Set([label.color, positive.color, zero.color]).size, 3);
  assert.equal(positive.color, "rgb(0, 0, 0)");
  assert.equal(await december.evaluate((button) => getComputedStyle(button).color), "rgb(24, 94, 201)");
  assert.ok(Number(positive.fontWeight) > Number(zero.fontWeight));
  assert.equal(await preview.isVisible(), true);
  await personOpacity("1");
  await p.locator("h1").hover();
  await preview.waitFor({ state: "hidden" });
  await personOpacity("0");
  await person.hover();
  assert.equal(await person.evaluate((node) => getComputedStyle(node, "::before").opacity), "0");
  assert.deepEqual(await article.boundingBox(), before);
  const motion = await p.evaluate(() => {
    const result = window.monthLayout;
    delete window.monthLayout;
    return result;
  });
  assert.ok(motion.frames > 3 && motion.maxShift < 0.1, JSON.stringify(motion));
}
// Проверяет карточки, диаграмму, навигацию по месяцам и связь легенды со сводной таблицей.
async function checkStatistics(p) {
  assert.equal(await p.locator(".month-preview").count(), 0);
  assert.equal(await p.innerText("#income-label"), "Общий доход сотрудников команды");
  assert.equal(await p.locator(".cards .stats-only > span").innerText(), "Сотрудников за месяц");
  assert.equal(await p.innerText("#staff-count"), "2");
  assert.match(
    await p.innerText("#title"),
    /^Общая статистика за декабрь 2026/,
  );
  assert.equal(await p.locator(".header-actions #refresh").count(), 1);
  assert.equal(await p.locator("#ring-labels span").count(), 2);
  const shares = ["80%", "20%"];
  assert.deepEqual(await p.locator("#ring-labels span").allTextContents(), shares);
  assert.deepEqual(
    await p.locator("#legend .legend-share").allTextContents(),
    shares.map((share) => "(" + share + ")"),
  );
  assert.deepEqual(await p.locator("tbody td:last-child").allTextContents(), shares);
  const firstColor = await p
    .locator("tbody .person-dot")
    .first()
    .evaluate((dot) => dot.style.getPropertyValue("--person-color"));
  assert.equal(
    await p
      .locator("#legend li")
      .first()
      .evaluate((item) => item.style.getPropertyValue("--person-color")),
    firstColor,
  );
  await p.click("#byH");
  assert.equal(await p.innerText("#ring-total"), "4,5 ч");
  assert.deepEqual(await p.locator("#ring-labels span").allTextContents(), [
    "78%",
    "22%",
  ]);
  assert.match(await p.innerText("#chart-title"), /Распределение часов/);
  await p.click("#byM");
  await p.click("#next-month");
  assert.match(await p.innerText("#title"), /январь 2027/);
  assert.equal(await p.locator("#donut").isVisible(), true);
  assert.equal(await p.locator("#ring-labels span").count(), 0);
  assert.equal(await p.innerText("#ring-total"), "0 ₽");
  await checkMissingTooltip(p, "tfoot td:nth-child(2) .stat-missing", "missing-h", /«Факт»/);
  await checkMissingTooltip(p, "tfoot td:nth-child(3) .stat-missing", "missing-m", /«Итого факт, руб»/);
  assert.match(await p.innerText("#note"), /Доли недоступны/);
  assert.equal(await p.locator("#next-month").isDisabled(), true);
  await p.click("#previous-month");
  assert.match(await p.innerText("#title"), /декабрь 2026/);
  assert.equal(await p.locator("#donut").isVisible(), true);
}
const fullCsv = Papa.unparse([
  header,
  ...Array.from({ length: 60 }, (_, i) =>
    row("Сотрудник " + (i + 1), "1", "100"),
  ),
]);
// Проверяет, что при 90% шапка меньше и в обоих представлениях помещается больше строк.
async function checkScaleLayout(p) {
  const scale = p.getByRole("group", { name: "Масштаб страницы" });
  for (const width of [1280, 360]) {
    await p.setViewportSize({ width, height: width === 1280 ? 1000 : 720 });
    for (const hash of ["", "#stats"]) {
      await p.click('a[href="' + hash + '"]');
      await p.waitForSelector('a[href="' + hash + '"][aria-current="page"]');
      await settle(p);
      const measurements = [];
      for (const value of ["100%", "90%"]) {
        await scale.getByRole("button", { name: value, exact: true }).click();
        measurements.push(await p.evaluate(() => {
          const box = document.querySelector(".scroll");
          box.scrollTop = 0;
          const table = box.querySelector("table");
          const top = table.tHead.getBoundingClientRect().bottom;
          const bottom = table.tFoot.getBoundingClientRect().top;
          return {
            headerHeight: document.querySelector("header").getBoundingClientRect().height,
            bodyHeight: document.body.getBoundingClientRect().height,
            viewportHeight: innerHeight,
            fits: document.documentElement.scrollWidth <= innerWidth,
            rows: [...table.tBodies[0].rows].filter((row) => {
              const rect = row.getBoundingClientRect();
              return rect.top >= top - 1 && rect.bottom <= bottom + 1;
            }).length,
          };
        }));
      }
      const [normal, compact] = measurements;
      assert.ok(compact.headerHeight < normal.headerHeight);
      assert.ok(compact.rows > normal.rows, JSON.stringify({ width, hash, normal, compact }));
      assert.ok(Math.abs(compact.bodyHeight - compact.viewportHeight) <= 1);
      assert.ok(compact.fits);
    }
  }
  await scale.getByRole("button", { name: "100%", exact: true }).click();
}
// Сверяет типографику вкладок, прокрутку и доступность мобильной навигации с подсказкой.
async function checkLayout(p) {
  const frame = p.locator(".table-frame");
  const typography = new Map();
  for (const hash of ["", "#stats"]) {
    await p.setViewportSize({ width: 1280, height: 1000 });
    await p.click('a[href="' + hash + '"]');
    await p.waitForSelector('a[href="' + hash + '"][aria-current="page"]');
    assert.equal(await p.evaluate(() => location.hash), hash);
    await p.waitForFunction(
      () => document.querySelectorAll("tbody tr").length >= 60,
    );
    assert.match(await p.locator("tfoot").innerText(), /6\s000/);
    for (const width of [1280, 360]) {
      await p.setViewportSize({ width, height: width === 1280 ? 1000 : 720 });
      await settle(p);
      const sharedSelectors = ["h1", "nav a", "#months button"];
      if (width === 1280) sharedSelectors.push("#title", "#income-label", "#income");
      const fontStyles = await p.evaluate(
        (selectors) =>
          selectors.map((selector) => {
            const { fontSize, fontFamily, lineHeight } = getComputedStyle(
              document.querySelector(selector),
            );
            return [fontSize, fontFamily, lineHeight];
          }),
        sharedSelectors,
      );
      if (hash === "") typography.set(width, fontStyles);
      else assert.deepEqual(fontStyles, typography.get(width));
      const tableSize = await p.locator("table").evaluate(
        (node) => getComputedStyle(node).fontSize,
      );
      assert.equal(
        tableSize,
        hash === "#stats" && width === 1280 ? "15px" : "13px",
      );
      if (hash === "#stats" && width === 360) {
        assert.ok(
          await p.locator(".scroll").evaluate((node) => {
            const { tHead, tFoot } = node.querySelector("table");
            return (
              node.clientHeight - tHead.offsetHeight - tFoot.offsetHeight >= 32
            );
          }),
        );
      }
      await frame.evaluate(
        (node) => (node.querySelector(".scroll").scrollTop = 0),
      );
      await p.waitForSelector(".table-frame.more-below:not(.more-above)");
      const bounds = await p.evaluate(() => {
        const scroll = document.querySelector(".scroll");
        const foot = document.querySelector("tfoot").getBoundingClientRect();
        return {
          viewport: innerHeight,
          page: document.documentElement.scrollHeight,
          refresh: document.querySelector("#refresh").getBoundingClientRect()
            .bottom,
          tableBottom: scroll.getBoundingClientRect().top + scroll.clientHeight,
          foot: foot.bottom,
        };
      });
      assert.equal(bounds.page, bounds.viewport);
      assert.ok(bounds.refresh <= bounds.viewport);
      assert.ok(Math.abs(bounds.foot - bounds.tableBottom) <= 1);
      await p.locator("h1").hover();
      await p.mouse.wheel(0, 180);
      await p.waitForSelector(".table-frame.more-above.more-below");
      await p.locator("#refresh").hover();
      await p.mouse.wheel(0, 100000);
      await p.waitForSelector(".table-frame.more-above:not(.more-below)");
      assert.ok(
        await p
          .locator("tfoot")
          .evaluate(
            (foot) => foot.getBoundingClientRect().bottom <= innerHeight,
          ),
      );
    }
  }
  await p.locator("#status").hover();
  const tooltip = p.locator("#updated");
  await tooltip.waitFor();
  const navBounds = await p.locator("nav").boundingBox();
  assert.ok((await tooltip.boundingBox()).y >= navBounds.y + navBounds.height);
  const detailsTab = p.locator('a[href=""]');
  await detailsTab.click();
  await p.waitForSelector('a[href=""][aria-current="page"]');
  assert.equal(await p.evaluate(() => location.hash), "");
}
// Проверяет браузер на локальном файле и в режиме HTTPS.
async function check(engine, live) {
  const browser = await pw[engine].launch();
  try {
    for (const url of [site, file]) {
      const p = await browser.newPage();
      p.setDefaultTimeout(10000);
      p.on("pageerror", (e) => console.error(e.message));
      let count = 0,
        broken = false,
        full = false;
      if (!live) {
        await p.clock.install();
        await p.route(site, (route) =>
          route.fulfill({ path: "index.html", contentType: "text/html" }),
        );
        await p.route(site + "data.json", (route) => {
          count++;
          return route.fulfill({
            json: {
              time: Date.now(),
              csv: broken
                ? "bad"
                : full
                  ? fullCsv
                  : csv.replace("800", String(799 + count)),
            },
          });
        });
      }
      await p.goto(url);
      await p.waitForSelector("#status.ok");
      if (live) {
        const expected = decode(
          await (
            await fetch(
              "https://docs.google.com/spreadsheets/d/1cwuR6dy3TwBOPsdONhb8I2EwhK4N2FSp5ZsvOa0PqQk/export?format=csv&gid=0",
            )
          ).text(),
        );
        assert.deepEqual(
          await p.evaluate(() => snapshot.rows.map((r) => r.cells)),
          expected.rows.map((r) => r.cells),
        );
        console.log(engine, url, expected.rows.length, "совпало");
      } else {
        const scale = p.getByRole("group", { name: "Масштаб страницы" });
        const compact = scale.getByRole("button", { name: "90%", exact: true });
        const normal = scale.getByRole("button", { name: "100%", exact: true });
        assert.equal(await compact.getAttribute("aria-pressed"), "true");
        assert.equal(await p.locator("body").evaluate((body) => getComputedStyle(body).zoom), "0.9");
        await normal.click();
        assert.equal(await p.evaluate(() => localStorage.getItem("income-page-scale")), "100");
        assert.equal(await normal.getAttribute("aria-pressed"), "true");
        assert.equal(await p.locator("body").evaluate((body) => getComputedStyle(body).zoom), "1");
        await p
          .locator("#months button")
          .filter({ hasText: /дек.*2026/i })
          .click();
        assert.equal(
          await p.evaluate(() => total(snapshot.rows, "m").value),
          250050,
        );
        await checkDetails(p);
        assert.equal(await p.locator(".month-preview").count(), 0);
        await p.getByRole("button", { name: "Алексей", exact: true }).click();
        assert.equal(await p.innerText("#income-label"), "Итоговый доход");
        assert.match(await p.innerText("#hours"), /3,5/);
        assert.match(await p.innerText("#income"), /2.000,5/);
        await checkMonthPreviews(p);
        await p.reload();
        await p.waitForSelector("#status.ok");
        assert.equal(await normal.getAttribute("aria-pressed"), "true");
        assert.equal(await p.locator("body").evaluate((body) => getComputedStyle(body).zoom), "1");
        assert.match(await p.innerText("#title"), /^Алексей — декабрь 2026/);
        const before = count;
        await p.clock.fastForward(61000);
        await p.waitForFunction(() => !busy);
        assert.equal(count, before + 1);
        broken = true;
        await p.click("#refresh");
        await p.waitForSelector("#error:not(:empty)");
        assert.match(await p.innerText("#hours"), /3,5/);
        broken = false;
        await p.click("#refresh");
        await p.waitForSelector("#status.ok");
      }
      await p.click('a[href="#stats"]');
      await p.waitForSelector("main.stats");
      if (!live) {
        await checkStatistics(p);
        await checkMotion(p);
        if (url === site) await checkConfetti(p);
      }
      await p.setViewportSize({ width: 360, height: 720 });
      await p.waitForFunction(
        () => document.documentElement.scrollWidth <= innerWidth,
      );
      if (!live && url === file) await checkConfetti(p);
      if (!live && url === site) {
        await p.setViewportSize({ width: 1280, height: 1000 });
        await p.waitForSelector(
          ".table-frame:not(.more-above):not(.more-below)",
        );
        full = true;
        await p.click("#refresh");
        await p.waitForSelector("tbody tr:nth-child(60)");
        await checkScaleLayout(p);
        await checkLayout(p);
      }
      await p.close();
      console.log(engine, url, "OK");
    }
  } finally {
    await browser.close();
  }
}
// Последовательно запускает два браузера.
async function run() {
  for (const engine of ["chromium", "firefox"])
    await check(engine, process.argv.includes("--live"));
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

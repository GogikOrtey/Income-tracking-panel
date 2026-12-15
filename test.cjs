// Проверяет расчёты, загрузку данных и прокрутку собранной панели в Chromium и Firefox.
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
// Создаёт строку с кавычками и переносом в комментарии.
function row(person, h, m, month = "2026-12") {
  return [
    month,
    "",
    "",
    person,
    "",
    "",
    "",
    h,
    "",
    "",
    m,
    'тест, "строка"\nещё',
  ];
}
const csv = Papa.unparse([
  header,
  row("А", "1,5", "1 200,50"),
  row("А", "2", "800"),
  row("Б", "1", "500"),
  row("В", "", "0", "2027-01"),
]);
assert.equal(numeric("12,345", true), 1234500);
assert.equal(total(decode(csv).rows, "h").miss, 1);
assert.throws(() => decode("<html>"));
const fullCsv = Papa.unparse([
  header,
  ...Array.from({ length: 60 }, (_, i) =>
    row("Сотрудник " + (i + 1), "1", "100"),
  ),
]);
// Проверяет прокрутку снаружи таблицы, закреплённые итоги и края на обеих вкладках.
async function checkLayout(p) {
  const frame = p.locator(".table-frame");
  for (const hash of ["#details", "#stats"]) {
    await p.setViewportSize({ width: 1280, height: 1000 });
    await p.click('a[href="' + hash + '"]');
    await p.waitForFunction(
      () => document.querySelectorAll("tbody tr").length >= 60,
    );
    assert.match(await p.locator("tfoot").innerText(), /6\s000/);
    for (const width of [1280, 360]) {
      await p.setViewportSize({ width, height: width === 1280 ? 1000 : 720 });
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
        await p
          .locator("#months button")
          .filter({ hasText: /дек.*2026/i })
          .click();
        assert.equal(
          await p.evaluate(() => total(snapshot.rows, "m").value),
          250050,
        );
        await p.locator("#people button").nth(1).click();
        assert.match(await p.innerText("#hours"), /3,5/);
        assert.match(await p.innerText("#income"), /2.000,5/);
        await p.reload();
        await p.waitForSelector("#status.ok");
        assert.match(await p.innerText("#title"), /^А — декабрь 2026/);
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
      await p.setViewportSize({ width: 360, height: 720 });
      await p.waitForFunction(
        () => document.documentElement.scrollWidth <= innerWidth,
      );
      if (!live && url === site) {
        await p.setViewportSize({ width: 1280, height: 1000 });
        await p.waitForSelector(
          ".table-frame:not(.more-above):not(.more-below)",
        );
        full = true;
        await p.click("#refresh");
        await p.waitForSelector("tbody tr:nth-child(60)");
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

// Таймер systemd запускает этот загрузчик одного листа. Публикует только проверенный снимок через атомарную замену.
global.Papa = require("papaparse");
const { decode } = require("./src/data.js"),
  fs = require("node:fs");
const url =
  "https://docs.google.com/spreadsheets/d/1cwuR6dy3TwBOPsdONhb8I2EwhK4N2FSp5ZsvOa0PqQk/export?format=csv&gid=0";
const target = "/var/www/pages/truebot.pro/workspace/income/data.json";
// Соблюдает Retry-After и проверяет ответ до замены последнего снимка.
async function sync() {
  if (
    fs.existsSync(".retry") &&
    Number(fs.readFileSync(".retry", "utf8")) > Date.now()
  )
    return;
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) {
    const wait = response.headers.get("retry-after");
    if (wait)
      fs.writeFileSync(
        ".retry",
        String(
          /^\d+$/.test(wait)
            ? Date.now() + 1000 * Number(wait)
            : Date.parse(wait),
        ),
      );
    throw Error("HTTP " + response.status);
  }
  const csv = await response.text();
  const { rows, bad, excluded } = decode(csv);
  console.log(rows.length, "строк, замечаний", bad.length + excluded.length);
  if (process.argv.includes("--check")) return;
  const tmp = target + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ time: Date.now(), csv }), {
    mode: 0o640,
  });
  fs.renameSync(tmp, target);
}
sync().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

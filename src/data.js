// Проверяет CSV для браузера и загрузчика, разбирает числовые колонки начислений и считает итоги. Papa Parse подключается при сборке.
const fields = [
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
const amountFields = [
  ["contractHours", "h"],
  ["plannedHours", "h"],
  ["h", "h"],
  ["rate", "m"],
  ["plannedIncome", "m"],
  ["m", "m"],
];
// Читает числа Google и русские десятичные записи, возвращает деньги в копейках.
function numeric(value, money = false) {
  let s = value.replace(/[\s₽]/g, "");
  if (!s) return null;
  if (money && /^-?\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s))
    s = s.replaceAll(",", "");
  s = s.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(s) || !Number.isFinite(+s)) return NaN;
  if (!money) return +s;
  let [whole, frac = ""] = s.split(".");
  const cents = Number(whole + frac.padEnd(2, "0"));
  return frac.length <= 2 && Number.isSafeInteger(cents) ? cents : NaN;
}
// Проверяет схему целиком и помечает неполные строки до фильтрации.
function decode(csv) {
  const parsed = Papa.parse(csv.trim(), {
    delimiter: ",",
    skipEmptyLines: false,
  });
  const [head, ...lines] = parsed.data;
  if (
    parsed.errors.length ||
    !head ||
    fields.some((f) => head.filter((h) => h.trim() === f).length !== 1)
  )
    throw Error("Повреждён CSV или изменились колонки");
  const positions = fields.map((f) => head.findIndex((h) => h.trim() === f));
  let rows = [],
    bad = [],
    excluded = [];
  for (const [i, line] of lines.entries()) {
    if (line.every((v) => !v.trim())) continue;
    if (line.length !== head.length)
      throw Error("Неверное число колонок в строке " + (i + 2));
    const cells = positions.map((j) => line[j].trim());
    const [month, , , person] = cells;
    if (
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
      !person ||
      person.startsWith("#") ||
      cells.slice(0, 4).some((v) => /^(итого|всего)(\s|$|:)/i.test(v))
    ) {
      excluded.push(i + 2);
      continue;
    }
    const amounts = Object.fromEntries(
      amountFields.map(([key, kind], i) => [
        key,
        numeric(cells[5 + i], kind === "m"),
      ]),
    );
    if (
      Object.values(amounts).some(Number.isNaN) ||
      cells.some((v) =>
        /^#(REF!|N\/A|VALUE!|DIV\/0!|ССЫЛКА!|ЗНАЧ!|Н\/Д|ДЕЛ\/0!|ERROR!)/i.test(
          v,
        ),
      )
    )
      bad.push(i + 2);
    rows.push({ cells, month, person, ...amounts });
  }
  if (!rows.length && excluded.length)
    throw Error("Нет корректных строк в выгрузке");
  return { rows, bad, excluded };
}
// Считает доступные значения, отделяя нули от пропусков.
function total(rows, key) {
  let sum = 0,
    miss = 0;
  for (const row of rows)
    if (Number.isFinite(row[key])) sum += row[key];
    else miss++;
  return { value: miss === rows.length ? null : sum, miss };
}
if (typeof module !== "undefined") module.exports = { decode, total, numeric };

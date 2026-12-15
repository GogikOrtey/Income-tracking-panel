// Собирает локальный и серверный варианты из одного шаблона без внешних зависимостей браузера.
const fs = require("node:fs");
// Читает исходники сборки как UTF-8.
function read(file) {
  return fs.readFileSync(file, "utf8");
}
const code = [
  "node_modules/papaparse/papaparse.min.js",
  "src/data.js",
  "src/app.js",
]
  .map(read)
  .join(";\n");
fs.writeFileSync(
  "index.html",
  read("src/page.html")
    .replace("/*STYLE*/", () => read("src/style.css"))
    .replace("/*CODE*/", () => code),
);

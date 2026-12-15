// Собирает автономный HTML из шаблона, стилей, скриптов с библиотеками и общей иконки шапки и фавиконки.
const fs = require("node:fs");
// Читает исходники сборки как UTF-8.
function read(file) {
  return fs.readFileSync(file, "utf8");
}
const code = [
  "node_modules/papaparse/papaparse.min.js",
  "node_modules/canvas-confetti/dist/confetti.browser.js",
  "src/data.js",
  "src/app.js",
]
  .map(read)
  .join(";\n");
const confettiLicense = read("node_modules/canvas-confetti/LICENSE").trim();
const brand = read("src/brand.svg");
fs.writeFileSync(
  "index.html",
  read("src/page.html")
    .replace("<!--BRAND-->", () => brand)
    .replace("<!--FAVICON-->", () =>
      `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(brand)}">`,
    )
    .replace("/*STYLE*/", () => read("src/style.css"))
    .replace("/*CODE*/", () => `/*\n${confettiLicense}\n*/\n${code}`),
);

// Rebuilds images/manifest.json from the files in /images.
// Run from the project folder after adding, renaming or removing photos:
//   node make-manifest.js
const fs = require("fs");
const path = require("path");

const dir = path.join(__dirname, "images");
const photos = [];
for (const file of fs.readdirSync(dir).sort()) {
  if (!/\.(jpe?g|png|webp)$/i.test(file)) continue;
  const name = path.parse(file).name.toLowerCase();
  // "_nohuman" first, because "nohuman" also contains "human"
  if (name.endsWith("_nohuman")) photos.push({ file, answer: "nohuman" });
  else if (name.endsWith("_human")) photos.push({ file, answer: "human" });
  else console.warn(`Skipped (name must end with _human or _nohuman): ${file}`);
}
fs.writeFileSync(
  path.join(dir, "manifest.json"),
  JSON.stringify(photos, null, 2) + "\n",
);
const humans = photos.filter((p) => p.answer === "human").length;
console.log(`${photos.length} photos: ${humans} human, ${photos.length - humans} no human`);

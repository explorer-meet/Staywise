const path = require("node:path");
const esbuild = require("esbuild");

esbuild.buildSync({
  entryPoints: [path.join(__dirname, "lucide-icons.jsx")],
  outfile: path.join(__dirname, "..", "lucide-icons.js"),
  bundle: true,
  minify: true,
  format: "iife",
  globalName: "StaywiseLucide",
  platform: "browser",
  target: ["es2020"]
});

console.log("Built Lucide React icon bundle.");

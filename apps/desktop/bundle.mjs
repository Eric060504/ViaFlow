import { readFileSync, writeFileSync } from "node:fs";
const load = (path) => readFileSync("dist/" + path, "utf8");
const html = load("index.html")
  .replace(
    /<script[^>]*src="\/([^"]+)"[^>]*><\/script>/,
    (_, js) =>
      '<script type="module">' +
      load(js).replaceAll("</script", "<\\/script") +
      "</script>",
  )
  .replace(
    /<link[^>]*href="\/([^"]+\.css)"[^>]*>/,
    (_, css) => "<style>" + load(css) + "</style>",
  );
const notices = [
  "react",
  "react-dom",
  "scheduler",
  "lucide-react",
  "fflate",
  "idb-keyval",
]
  .map((name) => {
    const path = "node_modules/" + name + "/";
    const { version } = JSON.parse(readFileSync(path + "package.json", "utf8"));
    const file = name === "idb-keyval" ? "LICENCE" : "LICENSE";
    return (
      name + " " + version + "\n" + readFileSync(path + file, "utf8").trim()
    );
  })
  .join("\n\n");
writeFileSync(
  "ViaFlow.html",
  html +
    "\n<!-- Third-party notices\n" +
    notices.replaceAll("--", "- -") +
    "\n-->\n",
);

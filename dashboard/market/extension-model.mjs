// Writes extension/model.js from public/desk/quick-model.js, so the browser extension runs the same
// short-horizon model as the dashboard's «Одоо». Extensions may not load code from the web, hence the copy.
// Run from the dashboard folder after changing the model: node market/extension-model.mjs
import {readFileSync, writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const src = readFileSync(root + "public/desk/quick-model.js", "utf8").replace(/\r\n/g, "\n");
const names = [...src.matchAll(/^export (?:const|function) (\w+)/gm)].map(m => m[1]);
const body = src.replace(/^export /gm, "").trimEnd().split("\n").map(l => l ? " " + l : l).join("\n");
writeFileSync(root + "extension/model.js", `// Copy of public/desk/quick-model.js for the extension (extensions may not load code from the web).
// Regenerate it from that file after changing the model: node market/extension-model.mjs
(()=>{
 if(globalThis.TalbarModel)return;
${body}
 globalThis.TalbarModel={${names.join(",")}};
})();
`);
console.log("extension/model.js:", names.join(", "));

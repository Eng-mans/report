import {mkdir, readFile, readdir, writeFile} from "node:fs/promises";

const paths = await readdir(new URL("./web/", import.meta.url));
const assets = Object.fromEntries(await Promise.all(paths.sort().map(async name => [
  "/" + name, await readFile(new URL("./web/" + name, import.meta.url), "utf8"),
])));
const worker = await readFile(new URL("./worker/index.js", import.meta.url), "utf8");
const destination = new URL("./dist/server/", import.meta.url);
await mkdir(destination,{recursive:true});
await writeFile(new URL("index.js",destination),"const assets = " + JSON.stringify(assets) + ";\n" + worker);

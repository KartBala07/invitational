/** Builds tv/ into <out>/tv.html, with its script and style as separate hashed files for the strict content policy. */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const source = fileURLToPath(new URL("../tv/", import.meta.url));

export async function buildTv(out: string): Promise<{ html: string; js: string; css: string }> {
  const result = await build({
    entryPoints: [join(source, "tv.ts"), join(source, "tv.css")],
    outdir: out, write: false, bundle: true, minify: true, target: "chrome53", format: "iife", charset: "ascii", legalComments: "none",
  });
  await mkdir(join(out, "assets"), { recursive: true });
  const emit = async (type: "js" | "css") => {
    const text = result.outputFiles.find((file) => file.path.endsWith(`.${type}`))!.text;
    const name = `assets/tv-${createHash("sha256").update(text).digest("hex").slice(0, 10)}.${type}`;
    await writeFile(join(out, name), text);
    return { name, text };
  };
  const js = await emit("js"), css = await emit("css");
  const html = (await readFile(join(source, "tv.html"), "utf8")).replace("%CSS%", `/${css.name}`).replace("%JS%", `/${js.name}`);
  await writeFile(join(out, "tv.html"), html);
  return { html, js: js.text, css: css.text };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { html, js, css } = await buildTv(fileURLToPath(new URL("../dist/", import.meta.url)));
  console.log(`Built the TV page: ${((html.length + js.length + css.length) / 1000).toFixed(1)} kB`);
}

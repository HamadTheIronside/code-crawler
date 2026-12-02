import { readFile } from "node:fs/promises";

/** Print the file's line count. Failed reads must signal failure to shell callers. */
async function main(file: string) {
  try {
    const content = await readFile(file, "utf8");
    const lines = content.split("\n");
    if (lines.at(-1) === "") lines.pop();
    console.log(lines.length);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

await main(process.argv[2]);

import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { buildLimits, type BuildNeed } from "@venom/contracts";

const skipped = new Set(["node_modules", ".git", "dist", "build", "out", "target", "bin", "obj", ".venv", "venv", "__pycache__", ".gradle", ".next", ".idea", ".vs", ".pytest_cache", "coverage", ".turbo"]);
const own = new Set([".env", "VENOM plan.md", "VENOM remarks.md"]);
const mostFiles = 4000;
const largestMarked = 32 * 1024 * 1024;
const hidden = "***";
const largestText = 4 * 1024 * 1024;
const shortestKey = 4;
const shortestOther = 12;

export class FolderRefusal extends Error {}

export interface FolderKeys {
  readonly ready: ReadonlySet<string>;
  readonly secrets: readonly string[];
}

export function projectsPlace(placeOf: (name: "home") => string): string {
  return join(placeOf("home"), "VENOM Projects");
}

function secretFile(path: string): boolean {
  return basename(path).toLowerCase().replace(/[. ]+$/u, "") === ".env";
}

function within(root: string, path: string): boolean {
  const way = relative(root, path);
  return way !== "" && way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way);
}

async function nearest(path: string): Promise<string> {
  for (let at = path; ; at = dirname(at)) {
    const real = await realpath(at).catch(() => null);
    if (real !== null) {
      return real;
    }
    if (dirname(at) === at) {
      return at;
    }
  }
}

function lines(text: string): string[] {
  return text.replace(/\r\n?/gu, "\n").split("\n");
}

function keyLine(line: string): { readonly key: string; readonly value: string } | null {
  const found = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/u.exec(line);
  if (found === null) {
    return null;
  }
  const written = (found[2] ?? "").trim();
  const quoted = /^(["'])(.*)\1$/u.exec(written);
  return { key: found[1] ?? "", value: quoted === null ? written.replace(/\s+#.*$/u, "") : (quoted[2] ?? "") };
}

export class WorkshopFolder {
  readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  get env(): string {
    return join(this.root, ".env");
  }

  async prepare(): Promise<void> {
    await mkdir(this.root, { recursive: true });
    const ignore = join(this.root, ".gitignore");
    const said = await readFile(ignore, "utf8").catch(() => "");
    if (!lines(said).some((line) => line.trim() === ".env")) {
      await writeFile(ignore, `${said}${said === "" || said.endsWith("\n") ? "" : "\n"}.env\n`, "utf8");
    }
  }

  async place(path: string): Promise<string> {
    const target = resolve(this.root, path);
    if (isAbsolute(path) || path.includes(":") || !within(this.root, target)) {
      throw new FolderRefusal(`${path} is outside the project folder.`);
    }
    if (secretFile(target)) {
      throw new FolderRefusal("Only the user reads and fills .env. Put the names in .env.example, or use need to ask for a key.");
    }
    const real = await nearest(target);
    const root = await realpath(this.root);
    if (real !== root && !within(root, real)) {
      throw new FolderRefusal(`${path} leads outside the project folder.`);
    }
    if (secretFile(real)) {
      throw new FolderRefusal("Only the user reads and fills .env.");
    }
    return target;
  }

  async write(path: string, content: string): Promise<string> {
    const target = await this.place(path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, "utf8");
    return `Wrote ${path}, ${lines(content).length} lines.`;
  }

  async edit(path: string, find: string, replace: string): Promise<string> {
    const target = await this.place(path);
    const original = await this.#text(target, path);
    const windows = original.includes("\r\n");
    const text = lines(original).join("\n");
    const wanted = lines(find).join("\n");
    const count = text.split(wanted).length - 1;
    if (count !== 1) {
      throw new FolderRefusal(count === 0 ? `The text to find is not in ${path}. Read the file again.` : `The text to find is in ${path} ${count} times. Give a longer piece that appears once.`);
    }
    const next = text.split(wanted).join(lines(replace).join("\n"));
    await writeFile(target, windows ? next.replaceAll("\n", "\r\n") : next, "utf8");
    return `Changed ${path}.`;
  }

  async read(path: string, from: number, room: number): Promise<string> {
    const all = lines(await this.#text(await this.place(path), path));
    const start = Math.min(from, all.length);
    const shown: string[] = [];
    let used = 0;
    for (const line of all.slice(start - 1)) {
      used += line.length + 1;
      if (used > room - 120 && shown.length > 0) {
        break;
      }
      shown.push(line.slice(0, Math.max(200, room - 120)));
    }
    const end = start + shown.length - 1;
    return `${path}, lines ${start} to ${end} of ${all.length}${end < all.length ? `; read from line ${end + 1} for more` : ""}:\n${shown.join("\n")}`;
  }

  async tree(room: number = buildLimits.tree): Promise<string> {
    const found = await this.#files();
    const told: string[] = [];
    let used = 60;
    for (const { path, size } of found.sort((left, right) => left.path.split("/").length - right.path.split("/").length || left.path.localeCompare(right.path))) {
      const line = `${path} (${size} bytes)`;
      used += line.length + 1;
      if (used > room) {
        return [...told.sort(), `and ${found.length - told.length} more files`].join("\n");
      }
      told.push(line);
    }
    return told.sort().join("\n");
  }

  async marks(): Promise<Record<string, string>> {
    const marks: Record<string, string> = {};
    for (const { path, size, at } of await this.#files()) {
      if (!own.has(path)) {
        const data = size > largestMarked ? null : await readFile(join(this.root, path)).catch(() => null);
        marks[path] = data === null ? `${size}:${at}` : createHash("sha1").update(data).digest("hex");
      }
    }
    return marks;
  }

  async keys(asked: ReadonlySet<string> = new Set()): Promise<FolderKeys> {
    const filled = lines(await readFile(this.env, "utf8").catch(() => ""))
      .map(keyLine)
      .filter((line) => line !== null && line.value !== "");
    return {
      ready: new Set(filled.flatMap((line) => (line === null ? [] : [line.key]))),
      secrets: filled.flatMap((line) => (line !== null && line.value.length >= (asked.has(line.key) ? shortestKey : shortestOther) ? [line.value] : [])).sort((left, right) => right.length - left.length),
    };
  }

  async makePlace(need: BuildNeed): Promise<void> {
    const said = await readFile(this.env, "utf8").catch(() => "");
    if (lines(said).some((line) => keyLine(line)?.key === need.key)) {
      return;
    }
    const before = said === "" || said.endsWith("\n") ? said : `${said}\n`;
    await writeFile(this.env, `${before}${before === "" ? "" : "\n"}# ${need.name.replace(/\s+/gu, " ")}: paste it right after the = sign, then save\n${need.key}=\n`, "utf8");
  }

  async #files(): Promise<{ readonly path: string; readonly size: number; readonly at: number }[]> {
    const found: { readonly path: string; readonly size: number; readonly at: number }[] = [];
    const walk = async (folder: string, depth: number): Promise<void> => {
      const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
      for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
        const path = join(folder, entry.name);
        if (entry.isDirectory() && !skipped.has(entry.name) && depth < 12 && found.length < mostFiles) {
          await walk(path, depth + 1);
        } else if (entry.isFile()) {
          const known = await stat(path).catch(() => null);
          found.push({ path: relative(this.root, path).split(sep).join("/"), size: known?.size ?? 0, at: known?.mtimeMs ?? 0 });
        }
      }
    };
    await walk(this.root, 0);
    return found;
  }

  async #text(target: string, path: string): Promise<string> {
    const found = await stat(target).catch(() => null);
    if (found?.isFile() !== true) {
      throw new FolderRefusal(`There is no file ${path}.`);
    }
    if (found.size > largestText) {
      throw new FolderRefusal(`${path} is too big to read this way.`);
    }
    const data = await readFile(target);
    if (data.subarray(0, 8000).includes(0)) {
      throw new FolderRefusal(`${path} is not a text file.`);
    }
    return data.toString("utf8");
  }
}

export function withoutSecrets<T>(value: T, secrets: readonly string[]): T {
  if (typeof value === "string") {
    return secrets.reduce<string>((clean, secret) => clean.replaceAll(secret, hidden), value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => withoutSecrets(item, secrets)) as T;
  }
  return value !== null && typeof value === "object" ? (Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutSecrets(item as unknown, secrets)])) as T) : value;
}

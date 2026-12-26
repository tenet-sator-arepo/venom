import type { Job } from "../shared/bridge.ts";
import type { FileRead, JobSource } from "./files.ts";
import { linkSource, readSource, youtubeLinks, type ReadingTools } from "./job-reading.ts";
import type { GatheredSources } from "./workshop.ts";
import type { FullSource } from "./workshop-papers.ts";

export interface GatherTools {
  readonly reading: ReadingTools;
  readonly file: (path: string) => Promise<JobSource | null>;
  readonly page: (address: string) => Promise<FileRead>;
}

export async function gatherSources(job: Job, tools: GatherTools): Promise<GatheredSources> {
  const texts: FullSource[] = [];
  const unread: string[] = [];
  const add = (name: string, text: string | null, why: string): void => {
    if (text === null || text.trim() === "") {
      unread.push(`${name}: ${why}`);
      return;
    }
    const taken = new Set(texts.map((source) => source.name));
    let own = name;
    for (let number = 2; taken.has(own); number += 1) {
      own = `${name} (${number})`;
    }
    texts.push({ name: own, text });
  };

  const watch = async (source: JobSource): Promise<string | null> => (await readSource(source, 0, tools.reading).catch(() => null))?.file.text ?? null;

  for (const { name, path } of job.files) {
    const source = await tools.file(path);
    if (source === null) {
      add(name, null, "VENOM could not find or open it");
    } else if (source.kind === "video") {
      add(name, await watch(source), "a video VENOM could not watch whole");
    } else {
      add(name, source.text, source.kind === "image" ? "a picture, known only by what VENOM saw in it" : "it has no text VENOM can read");
      if (source.scans.length > 0 && source.text.trim() !== "") {
        unread.push(`${name}: ${source.scans.length} scanned pages without text`);
      }
    }
  }
  const videos = new Set([...job.links.flatMap((link) => youtubeLinks(link.ref)), ...youtubeLinks([job.description, ...job.notes].join("\n"))]);
  for (const link of videos) {
    add(job.links.find((known) => youtubeLinks(known.ref).includes(link))?.name ?? link, await watch(linkSource(link)), "a video VENOM could not watch");
  }
  for (const { name, ref } of job.links.filter((link) => youtubeLinks(link.ref).length === 0)) {
    const page = await tools.page(ref).catch(() => null);
    add(name, page?.kind === "read" ? page.reading.text : null, "a page VENOM could not read");
  }
  return { texts, unread };
}

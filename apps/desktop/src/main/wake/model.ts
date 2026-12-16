import { createHash } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { InferenceSession, Tensor, env } from "onnxruntime-web/wasm";
import type { Embed } from "./ear.ts";
import { picture } from "./picture.ts";

export const wakeModel = {
  address: "https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/embedding_model.onnx",
  seal: "70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f",
} as const;

export type Fetch = (address: string) => Promise<Response>;

function sealed(bytes: Uint8Array): boolean {
  return createHash("sha256").update(bytes).digest("hex") === wakeModel.seal;
}

export async function modelBytes(file: string, fetched: Fetch): Promise<Uint8Array> {
  const kept = await readFile(file).catch(() => null);
  if (kept !== null && sealed(kept)) {
    return new Uint8Array(kept);
  }
  const response = await fetched(wakeModel.address);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!response.ok || !sealed(bytes)) {
    throw new Error("The listening model did not arrive whole.");
  }
  await writeFile(`${file}.part`, bytes);
  await rename(`${file}.part`, file);
  return bytes;
}

export async function loadEmbed(file: string, fetched: Fetch): Promise<Embed> {
  env.wasm.numThreads = 1;
  const session = await InferenceSession.create(await modelBytes(file, fetched));
  return async (rows) => {
    const answer = await session.run({ input_1: new Tensor("float32", rows, [1, picture.tall, picture.bands, 1]) });
    return Object.values(answer)[0]?.data as Float32Array;
  };
}

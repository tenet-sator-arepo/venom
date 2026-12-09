const makers: Readonly<Record<string, string>> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  deepseek: "DeepSeek",
  mistralai: "Mistral",
  "meta-llama": "Meta",
  "x-ai": "xAI",
  qwen: "Qwen",
};

const words: Readonly<Record<string, string>> = {
  gpt: "GPT",
  deepseek: "DeepSeek",
  ai: "AI",
};

function capital(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export interface ModelFace {
  readonly name: string;
  readonly maker: string;
}

export function modelFace(model: string): ModelFace {
  const [vendor = "", slug = model] = model.includes("/") ? model.split("/", 2) : ["", model];
  const parts = slug.split("-").filter((part) => part.length > 0).map((part) => words[part] ?? capital(part));
  const name = parts.reduce((joined, part, index) => (index === 0 ? part : parts[index - 1] === "GPT" && /^\d/.test(part) ? `${joined}-${part}` : `${joined} ${part}`), "");
  return { name, maker: makers[vendor] ?? capital(vendor) };
}

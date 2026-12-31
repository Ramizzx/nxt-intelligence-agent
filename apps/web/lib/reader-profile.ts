export const professions = [
  { value: "", label: "No preference" },
  { value: "engineering", label: "Engineering and data" },
  { value: "research", label: "Research and education" },
  { value: "product", label: "Product and design" },
  { value: "business", label: "Business and operations" },
  { value: "student", label: "Student or independent learner" },
] as const;

export type Profession = (typeof professions)[number]["value"];

export const companies = [
  "Anthropic",
  "Apple",
  "Google",
  "Hugging Face",
  "Meta",
  "Microsoft",
  "OpenAI",
  "Qwen Team",
] as const;

export function normalizeTopic(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function includesTopic(value: string, topic: string) {
  const normalized = normalizeTopic(topic);
  return !!normalized && ` ${normalizeTopic(value)} `.includes(` ${normalized} `);
}

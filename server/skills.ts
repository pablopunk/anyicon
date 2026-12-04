/** Skills: markdown files with a name and description, listed in the prompt and read on demand with `read_skill`. */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SKILLS_DIR = fileURLToPath(new URL("../skills", import.meta.url));

type Skill = { name: string; description: string; body: string };

function parse(file: string, text: string): Skill {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  const meta = Object.fromEntries(
    (match?.[1] ?? "").split("\n").flatMap((line) => {
      const at = line.indexOf(":");
      return at < 0 ? [] : [[line.slice(0, at).trim(), line.slice(at + 1).trim()]];
    }),
  );
  return { name: meta.name ?? file.replace(/\.md$/, ""), description: meta.description ?? "", body: (match?.[2] ?? text).trim() };
}

export async function listSkills(): Promise<Skill[]> {
  const files = (await readdir(SKILLS_DIR)).filter((f) => f.endsWith(".md")).sort();
  return Promise.all(files.map(async (f) => parse(f, await readFile(join(SKILLS_DIR, f), "utf8"))));
}

export async function skillsPrompt(): Promise<string> {
  const skills = await listSkills();
  return `Read a skill with read_skill before the work it covers.\n${skills.map((s) => `- ${s.name}: ${s.description}`).join("\n")}`;
}

export async function readSkill(name: string): Promise<string> {
  const skills = await listSkills();
  const skill = skills.find((s) => s.name === name);
  if (!skill) throw new Error(`No skill "${name}". Skills: ${skills.map((s) => s.name).join(", ")}.`);
  return skill.body;
}

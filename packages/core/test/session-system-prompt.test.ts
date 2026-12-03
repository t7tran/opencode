import { expect, test } from "bun:test"
import { SessionSystemPrompt } from "@opencode/core/session/system-prompt"

test("renders the default system prompt instructions", () => {
  const prompt = SessionSystemPrompt.make(["edit", "read", "shell"])
  expect(prompt).not.toContain("${OPENCODE_TOOL_GUIDANCE}")
  expect(prompt).toContain("Use the edit tool for targeted changes to existing text files")
})

// fork_change start - renamed product
test("names the fork rather than upstream in every built-in system prompt", async () => {
  // Every per-model override, so one upstream adds later is covered without editing this list.
  const overrides = await Array.fromAsync(
    new Bun.Glob("*.txt").scan({ cwd: new URL("../src/plugin/system-prompt", import.meta.url).pathname }),
  )
  const templates = await Promise.all(
    ["runner/prompt/system.txt", ...overrides.map((file) => `../plugin/system-prompt/${file}`)].map((file) =>
      Bun.file(new URL(`../src/session/${file}`, import.meta.url)).text(),
    ),
  )
  expect(templates.length).toBeGreaterThan(3)
  templates.forEach((template) => {
    const prompt = SessionSystemPrompt.render(template, ["edit", "shell"])
    // Some prompts name no product at all; those that name upstream must name the fork instead.
    if (/opencode/i.test(template)) expect(prompt).toMatch(/genixcode/i)
    expect(prompt).not.toMatch(/opencode/i)
  })
})
// fork_change end

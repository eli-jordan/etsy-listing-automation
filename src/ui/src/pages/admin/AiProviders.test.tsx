import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AiProviders } from "./AiProviders";

const CODEX = { name: "codex", enabled: true, model: "gpt-6.2-sol" };
const CLAUDE = { name: "claudeAgent", enabled: true, model: "claude-opus-5-5" };
const GROK = { name: "cursor", enabled: false, model: "grok-4.7" };

it("numbers enabled rows, guards the last toggle, and reorders by keyboard", () => {
  const save = vi.fn();
  render(
    <AiProviders
      initial={[CLAUDE, { ...CODEX, enabled: false }, GROK]}
      onSave={save}
      locked={false}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Claude is step 1. Turn it off" }));
  expect(screen.getByText("At least one provider stays on")).toBeInTheDocument();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Codex is off. Turn it on" }));
  expect(screen.getByRole("button", { name: "Codex is step 2. Turn it off" })).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole("button", { name: /Move Codex/ }), { key: "ArrowUp" });
  expect(save.mock.lastCall?.[0].map((p: { name: string }) => p.name)).toEqual([
    "codex",
    "claudeAgent",
    "cursor",
  ]);
  expect(screen.getByRole("button", { name: "Codex is step 1. Turn it off" })).toBeInTheDocument();
});

it("saves a model and reasoning on blur once, as the provider's effort option", () => {
  const save = vi.fn();
  render(<AiProviders initial={[CODEX, CLAUDE]} onSave={save} locked={false} />);
  const model = screen.getByRole("combobox", { name: "Claude model" });
  fireEvent.change(model, { target: { value: "claude-sonnet-5-5" } });
  expect(save).not.toHaveBeenCalled();
  fireEvent.blur(model);
  fireEvent.blur(model);
  expect(save).toHaveBeenCalledTimes(1);
  const reasoning = screen.getByRole("combobox", { name: "Claude reasoning" });
  expect(reasoning).toHaveValue("");
  fireEvent.change(reasoning, { target: { value: "high" } });
  fireEvent.blur(reasoning);
  expect(save.mock.lastCall?.[0][1]).toEqual({
    name: "claudeAgent",
    enabled: true,
    model: "claude-sonnet-5-5",
    options: { effort: "high" },
  });
  fireEvent.change(reasoning, { target: { value: "" } });
  fireEvent.blur(reasoning);
  expect(save.mock.lastCall?.[0][1]).toEqual({
    name: "claudeAgent",
    enabled: true,
    model: "claude-sonnet-5-5",
  });
});

it("keeps an unlisted model and effort selectable and says the run still passes it", () => {
  render(
    <AiProviders
      initial={[{ ...CODEX, model: "retired", options: { reasoningEffort: "extreme" } }]}
      onSave={vi.fn()}
      locked={false}
    />,
  );
  expect(screen.getByRole("combobox", { name: "Codex model" })).toHaveValue("retired");
  expect(screen.getByRole("combobox", { name: "Codex reasoning" })).toHaveValue("extreme");
  expect(screen.getByText(/retired isn't in this list/)).toBeInTheDocument();
});

it("only drags from the handle, keeps disabled choices, and avoids no-op reorder saves", () => {
  const save = vi.fn();
  const grok = { ...GROK, model: "grok-4.6" };
  render(<AiProviders initial={[CODEX, grok]} onSave={save} locked={false} />);
  const handle = screen.getByRole("button", { name: /Move Grok/ });
  const target = screen.getByRole("button", { name: /Move Codex/ }).closest("li");
  if (!target) throw new Error("Codex row is missing");
  expect(target).not.toHaveAttribute("draggable");
  fireEvent.keyDown(screen.getByRole("button", { name: /Move Codex/ }), { key: "ArrowUp" });
  expect(save).not.toHaveBeenCalled();
  fireEvent.dragStart(handle, { dataTransfer: { setData: vi.fn() } });
  fireEvent.drop(target);
  expect(save.mock.lastCall?.[0][0]).toEqual(grok);
  fireEvent.click(screen.getByRole("button", { name: "Grok is off. Turn it on" }));
  expect(screen.getByRole("combobox", { name: "Grok model" })).toHaveValue("grok-4.6");
  expect(screen.queryByRole("combobox", { name: "Grok reasoning" })).not.toBeInTheDocument();
});

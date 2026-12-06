// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import App from "./App";

afterEach(cleanup);

describe("battlefield interface", () => {
  it("shows only the information available to the player at the start", () => {
    render(<App />);

    expect(screen.getByText("停止中")).toBeTruthy();
    expect(screen.getByRole("img", { name: "情報制限付き戦場マップ" })).toBeTruthy();
    expect(screen.queryByLabelText(/視認中の敵 \(/)).toBeNull();
    expect(screen.queryByText("敵先鋒")).toBeNull();
  });

  it("opens and cancels the command flow", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    expect(screen.getByRole("dialog", { name: "新規軍令" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "斥候を派遣" }));
    expect(screen.getByRole("status").textContent).toContain("斥候の行き先を選択");
    await user.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each([
    [/新規軍令/, "新規軍令"],
    [/斥候報告/, "斥候報告"],
  ])("traps focus and closes %s with Escape", async (buttonName, title) => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: buttonName }));
    const dialog = screen.getByRole("dialog", { name: title });
    const buttons = within(dialog).getAllByRole("button");
    expect(document.activeElement).toBe(buttons[0]);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(buttons.at(-1));
    await user.tab();
    expect(document.activeElement).toBe(buttons[0]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: title })).toBeNull();
  });

  it("rejects impassable terrain and accepts a valid scouting destination", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: /新規軍令/ }));
    await user.click(screen.getByRole("button", { name: "斥候を派遣" }));
    await user.click(screen.getByLabelText("11,1 河川"));
    expect(screen.getByRole("alert").textContent).toContain("河川は通行できません");
    await user.click(screen.getByLabelText("6,7 街道"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText(/本陣から斥候を地点 \(6, 7\) へ派遣しました/)).toBeTruthy();
  });

  it("starts a different battle with reset time and controls", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "4x" }));
    await user.click(screen.getByRole("button", { name: "新しい軍議" }));
    const dialog = screen.getByRole("dialog", { name: "新しい軍議" });
    await user.click(within(dialog).getByRole("button", { name: /田字路の戦いを開始/ }));

    expect(screen.getByRole("heading", { name: /田字路の戦い/ })).toBeTruthy();
    expect(within(screen.getByRole("banner")).getByText("06:00:00")).toBeTruthy();
    expect(screen.getByRole("button", { name: "1x" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("停止中")).toBeTruthy();
  });
});

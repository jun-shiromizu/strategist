// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import App from "./App";

afterEach(cleanup);

function openFormation(name: RegExp) {
  render(<App />);
  fireEvent.click(within(screen.getByRole("dialog", { name: "新しい軍議" })).getByRole("button", { name }));
  return screen.getByRole("dialog", { name: /編成/ });
}

describe("編成画面 (#95)", () => {
  it("#95-1 「均等配分に戻す」は現在の軍団数のまま配分だけを均等にする", () => {
    const dialog = openFormation(/河畔の戦いの編成を決める/);
    for (let i = 0; i < 3; i += 1) fireEvent.click(within(dialog).getByRole("button", { name: "軍団を増やす" }));
    expect(within(dialog).getByText("6軍団")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "夏侯明の兵力を100増やす" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "均等配分に戻す" }));
    expect(within(dialog).getByText("6軍団")).toBeTruthy();
    expect(within(dialog).getByText(/割り振り済み 1500 \/ 総兵力 1500/)).toBeTruthy();
    expect(within(dialog).getByRole<HTMLInputElement>("spinbutton", { name: "夏侯明の兵力" }).value).toBe("300");
  });

  it("#95-1 開いたときに編成ダイアログ内へフォーカスが移り、兵力入力では移動しない", () => {
    const dialog = openFormation(/河畔の戦いの編成を決める/);
    expect(dialog.contains(document.activeElement)).toBe(true);
    const increase = within(dialog).getByRole("button", { name: "軍団を増やす" });
    increase.focus();
    fireEvent.click(increase);
    expect(document.activeElement).toBe(increase);
  });

  it("#95-1 軍団数を2〜最大の範囲で変更でき、総兵力と割り振りの残りが分かる", () => {
    const dialog = openFormation(/河畔の戦いの編成を決める/);
    expect(within(dialog).getByText(/総兵力は1500兵で固定/)).toBeTruthy();
    expect(within(dialog).getByText("3軍団")).toBeTruthy();
    for (let i = 0; i < 5; i += 1) {
      const increase = within(dialog).getByRole<HTMLButtonElement>("button", { name: "軍団を増やす" });
      if (!increase.disabled) fireEvent.click(increase);
    }
    expect(within(dialog).getByText("6軍団")).toBeTruthy();
    expect((within(dialog).getByRole<HTMLButtonElement>("button", { name: "軍団を増やす" })).disabled).toBe(true);
    for (let i = 0; i < 6; i += 1) {
      const decrease = within(dialog).getByRole<HTMLButtonElement>("button", { name: "軍団を減らす" });
      if (!decrease.disabled) fireEvent.click(decrease);
    }
    expect(within(dialog).getByText("2軍団")).toBeTruthy();
    expect(within(dialog).getByText(/割り振り済み 1500 \/ 総兵力 1500（残り 0）/)).toBeTruthy();
  });

  it("#95-1 合計や最小兵力に反していると開戦前軍令へ進めない", () => {
    const dialog = openFormation(/河畔の戦いの編成を決める/);
    fireEvent.click(within(dialog).getByRole("button", { name: "夏侯明の兵力を100増やす" }));
    expect(within(dialog).getByRole("alert")).toBeTruthy();
    const confirm = within(dialog).getByRole<HTMLButtonElement>("button", { name: "この編成で開戦前軍令へ" });
    expect(confirm.disabled).toBe(true);
  });

  it("#95-2 武将ごとに能力値付きで兵力を割り振り、軍団を増やすと能力の低い武将が加わる", () => {
    const dialog = openFormation(/双橋の戦いの編成を決める/);
    const inputs = () => within(dialog).getAllByRole("spinbutton");
    expect(inputs()).toHaveLength(5);
    expect(within(dialog).getAllByText(/能力値 \d+/).length).toBe(5);
    fireEvent.click(within(dialog).getByRole<HTMLButtonElement>("button", { name: "軍団を増やす" }));
    expect(inputs()).toHaveLength(6);
    fireEvent.change(inputs()[0], { target: { value: "600" } });
    expect((inputs()[0] as HTMLInputElement).value).toBe("600");
    expect(within(dialog).getByRole("alert")).toBeTruthy();
  });

  it("#95-3 #95-4 編成画面と開戦前の画面に敵の軍団数・配分・武将が出ない", () => {
    const dialog = openFormation(/田字路の戦いの編成を決める/);
    expect(dialog.textContent).not.toMatch(/敵.{0,6}(軍団|兵力|配分)|集中型|分散型|均等型|混合型|韓烈|曹湛|秦越/);
    fireEvent.click(within(dialog).getByRole("button", { name: /おまかせ/ }));
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/集中型|分散型|均等型|混合型|韓烈|曹湛|秦越/);
  });

  it("#95-6 おまかせ（均等配分）で従来どおりそのまま開戦前軍令へ進める", () => {
    const dialog = openFormation(/河畔の戦いの編成を決める/);
    fireEvent.click(within(dialog).getByRole("button", { name: /おまかせ/ }));
    expect(screen.queryByRole("dialog", { name: /編成/ })).toBeNull();
    expect(screen.getByRole("heading", { name: /河畔の戦い/ })).toBeTruthy();
  });
});

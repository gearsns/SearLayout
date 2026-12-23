import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const seats = (page: Page) => page.locator("main g[data-seat]");
const menu = async (page: Page, top: string, item: string | RegExp) => {
  await page.getByRole("button", { name: `${top} ▾` }).click();
  await page.getByRole("button", { name: item }).first().click();
};
/** 3行6列を並べて番号を振る */
const arrange = async (page: Page) => {
  await page.getByRole("button", { name: "並べる" }).click();
  await menu(page, "ツール", "座席番号をまとめて振る…");
  await page.getByRole("button", { name: /座席に振る/ }).click();
};

test.beforeEach(({ page }) => page.goto("/"));

test("マニュアルを開閉できる。表示中はキー操作が図に効かない", async ({ page }) => {
  await page.getByRole("button", { name: "座席", exact: true }).click();
  await menu(page, "ヘルプ", "使い方マニュアル");
  const dialog = page.getByRole("dialog", { name: "使い方マニュアル" });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.locator("img").evaluateAll((l) => l.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length)).toBe(6);
  await page.keyboard.press("Delete");
  await expect(seats(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("座席を並べて番号を振り、元に戻せる", async ({ page }) => {
  await arrange(page);
  await expect(seats(page)).toHaveCount(18);
  await expect(seats(page).first()).toHaveAttribute("data-seat", "A-01");
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(seats(page).first()).toHaveAttribute("data-seat", "");
});

test("名簿CSVを読み込んで検索できる", async ({ page }) => {
  await arrange(page);
  await page.locator('input[accept=".csv"]').setInputFiles({ name: "m.csv", mimeType: "text/csv", buffer: Buffer.from("A-02,山田,開発;リーダー\n") });
  await expect(page.locator('g[data-seat="A-02"]')).toHaveAttribute("data-name", "山田");
  await page.getByRole("textbox", { name: "検索" }).fill("リーダー");
  await expect(page.locator("main g.dim")).toHaveCount(17);
});

test("重複した座席番号を検出する", async ({ page }) => {
  await arrange(page);
  await page.keyboard.press("Escape"); // 全席の選択を解除
  await page.locator('g[data-seat="A-02"]').click();
  await page.getByRole("textbox", { name: "座席番号" }).fill("A-01");
  await page.keyboard.press("Tab");
  await menu(page, "ツール", "重複チェック");
  await expect(page.getByRole("button", { name: "座席番号「A-01」が2件" })).toBeVisible();
});

test("SVGで保存して開き直せる。再読み込みしても残る", async ({ page }) => {
  await arrange(page);
  const [file] = await Promise.all([page.waitForEvent("download"), menu(page, "ファイル", /^SVGで保存/)]);
  const buffer = await readFile(await file.path());
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await expect(seats(page)).toHaveCount(0);
  await page.locator('input[accept=".svg"]').setInputFiles({ name: "layout.svg", mimeType: "image/svg+xml", buffer });
  await expect(seats(page)).toHaveCount(18);
  await page.reload();
  await expect(seats(page)).toHaveCount(18);
});

test("複数選択した座席をまとめて回転・拡大し、元に戻せる", async ({ page }) => {
  await arrange(page);
  const first = seats(page).first();
  const before = (await first.getAttribute("transform"))!;
  const dragTo = async (handle: string, to: (b: { x: number; y: number; width: number; height: number }) => [number, number]) => {
    const h = (await page.locator(`[data-handle="${handle}"]`).boundingBox())!;
    const g = (await page.locator("[data-group] > rect").first().boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(...to(g), { steps: 5 });
    await page.mouse.up();
  };
  await dragTo("rotate", (g) => [g.x + g.width + 60, g.y + g.height / 2]); // 右へ = 90°
  await expect(first.locator(":scope > g")).toHaveAttribute("transform", "rotate(90)");
  await page.getByRole("button", { name: "元に戻す" }).click();
  await expect(first).toHaveAttribute("transform", before);

  await page.keyboard.press("ControlOrMeta+a");
  await dragTo("resize", (g) => [g.x + g.width * 1.5, g.y + g.height * 1.5]);
  await expect(first).not.toHaveAttribute("transform", before);
});

test("座席の表示を切り替えられる", async ({ page }) => {
  await arrange(page);
  await page.locator('input[accept=".csv"]').setInputFiles({ name: "m.csv", mimeType: "text/csv", buffer: Buffer.from("A-01,山田\n") });
  const seat = page.locator('g[data-seat="A-01"]');
  const view = page.getByRole("combobox", { name: "座席の表示" });
  await expect(seat.locator(".seat-user")).toBeHidden();
  await view.selectOption("name");
  await expect(seat.locator(".seat-label")).toBeHidden();
  await expect(seat.locator(".seat-user")).toHaveText("山田");
});

test("保存したSVGの各席に、座席番号と名前の書き込み先がある", async ({ page }) => {
  await arrange(page);
  const [file] = await Promise.all([page.waitForEvent("download"), menu(page, "ファイル", /^SVGで保存/)]);
  const svg = await readFile(await file.path(), "utf8");
  expect(svg.match(/data-seat="A-\d\d"/g)).toHaveLength(18);
  expect(svg.match(/class="seat-user"/g)).toHaveLength(18);
});

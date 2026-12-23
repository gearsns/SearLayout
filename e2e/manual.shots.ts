// マニュアルと README の画像を撮り直す: pnpm shots
import { test, type Page } from "@playwright/test";

const make = (kind: string, x: number, y: number, w: number, h: number, more = {}) =>
  ({ id: `${kind}${x}-${y}`, kind, x, y, w, h, rot: 0, label: "", name: "", tags: [], ...more });
const names = ["山田", "佐藤", "鈴木", "", "高橋", "田中"];
const doc = {
  width: 620, height: 480, bg: "", bgOpacity: 0.4, ordered: true,
  items: [
    make("area", 480, 200, 200, 240, { label: "会議室" }),
    make("wall", 310, 70, 540, 10), make("wall", 40, 265, 390, 10, { rot: 90 }),
    make("door", 130, 40, 60, 60, { label: "入口" }),
    make("round", 480, 260, 80, 80),
    make("desk", 200, 220, 200, 60),
    ...names.map((name, n) => make("seat", 140 + (n % 3) * 60, n < 3 ? 155 : 285, 40, 40, { label: `A-0${n + 1}`, name })),
  ],
};

test.use({ viewport: { width: 1100, height: 760 }, locale: "ja-JP" });
test.beforeEach(async ({ page }) => {
  await page.addInitScript((d) => localStorage.setItem("seat-layout", d), JSON.stringify(doc));
  await page.goto("/");
});

const save = (page: Page, name: string, selector?: string) => {
  const path = `public/manual/${name}.png`;
  return selector ? page.locator(selector).screenshot({ path }) : page.screenshot({ path });
};

test("画面の見方", async ({ page }) => {
  await page.evaluate(() => {
    for (const [text, left, top] of [["① ツールバー", 420, 10], ["② 部品を追加", 90, 48], ["③ 図を編集", 480, 500], ["④ 設定", 790, 330], ["⑤ 表示の切替", 430, 630]] as const) {
      const tag = document.body.appendChild(document.createElement("div"));
      tag.textContent = text;
      tag.style.cssText = `position:fixed;left:${left}px;top:${top}px;padding:4px 12px;background:#c2255c;color:#fff;font:bold 18px sans-serif;border-radius:6px`;
    }
  });
  await save(page, "overview");
});

test("配置する", async ({ page }) => save(page, "add", "nav"));

test("回転とサイズ変更", async ({ page }) => {
  await page.locator("#item-area480-200").click({ position: { x: 20, y: 20 } });
  await save(page, "handles", "main");
});

test("番号と名前", async ({ page }) => {
  await page.getByText("座席番号をまとめて振る", { exact: true }).click();
  await save(page, "numbering", "aside");
});

test("検索", async ({ page }) => {
  await page.getByRole("combobox", { name: "座席の表示" }).selectOption("name");
  await page.getByRole("textbox", { name: "検索" }).fill("山田");
  await save(page, "search");
});

test("保存と書き出し", async ({ page }) => {
  await page.getByRole("button", { name: "ファイル ▾" }).click();
  await save(page, "file-menu", ".menu.drop");
});

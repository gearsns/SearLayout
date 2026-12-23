import { describe, expect, it } from "vitest";
import { Item, Kind, ends, insert, makeItem, normalize, numberSeats, reorder, bounds, rotateAround, scaleFrom, fitName } from "./model";

const item = (id: string, kind: Kind, x = 0, y = 0): Item => ({ ...makeItem(kind, x, y), id });
const ids = (list: Item[]) => list.map((i) => i.id);

describe("numberSeats", () => {
  // 2行2列。a の高さは少しずれている
  const seats = [item("d", "seat", 100, 100), item("b", "seat", 100, 0), item("c", "seat", 0, 100), item("a", "seat", 0, 15)];
  const order = (o: "row" | "column" | "snake") => [...numberSeats(seats, o, "A-", 1, 2).keys()];

  it("横方向: 高さの差が20px以内なら同じ行", () => expect(order("row")).toEqual(["a", "b", "c", "d"]));
  it("縦方向", () => expect(order("column")).toEqual(["a", "c", "b", "d"]));
  it("蛇行: 偶数行は逆順", () => expect(order("snake")).toEqual(["a", "b", "d", "c"]));
  it("接頭辞・開始番号・桁数", () => expect(numberSeats(seats, "row", "B", 8, 3).get("a")).toBe("B008"));
});

it("ends: 回転した壁の両端", () => {
  const [p, q] = ends({ ...item("w", "wall", 100, 100), rot: 90 });
  expect([p.x, p.y, q.x, q.y].map(Math.round)).toEqual([100, 0, 100, 200]);
});

describe("描画順", () => {
  it("部屋は座席より背面に追加する", () =>
    expect(ids(insert([item("s", "seat")], item("r", "area")))).toEqual(["r", "s"]));

  it("古いデータは種類順に並べる", () => {
    const d = { width: 1, height: 1, bg: "", bgOpacity: 1, items: [item("s", "seat"), item("w", "wall"), item("r", "area")] };
    expect(ids(normalize(d).items)).toEqual(["r", "w", "s"]);
  });

  const list = [item("a", "seat"), item("far", "seat", 500, 500), item("b", "seat", 10, 0)];
  it("前面へ: 重なっている次の要素を越える", () => expect(ids(reorder(list, ["a"], "forward"))).toEqual(["far", "b", "a"]));
  it("背面へ", () => expect(ids(reorder(list, ["b"], "backward"))).toEqual(["b", "a", "far"]));
  it("最前面へ・最背面へ", () => {
    expect(ids(reorder(list, ["a"], "front"))).toEqual(["far", "b", "a"]);
    expect(ids(reorder(list, ["b"], "back"))).toEqual(["b", "a", "far"]);
  });
});

describe("まとめて変形", () => {
  const list = [item("a", "seat", 0, 0), item("b", "seat", 100, 0)];
  it("全体を囲む矩形", () => expect(bounds(list)).toEqual({ x: 50, y: 0, w: 140, h: 40 }));
  it("中心のまわりに回す", () => expect(rotateAround(list[0], { x: 50, y: 0 }, 90)).toEqual({ x: 50, y: -50, rot: 90 }));
  it("向きは0以上360未満", () => expect(rotateAround(list[0], { x: 0, y: 0 }, -15).rot).toBe(345));
  it("位置と大きさを同じ比率で変える", () => expect(scaleFrom(list[1], { x: 0, y: 0 }, 2)).toEqual({ x: 200, y: 0, w: 80, h: 80 }));
  it("壁の厚みは変えない", () => expect(scaleFrom(item("w", "wall"), { x: 0, y: 0 }, 2)).toMatchObject({ w: 400, h: 10 }));
});

it("fitName: 長い名前は縮小・省略し、姓だけにする", () => {
  expect(fitName("佐々木")).toEqual({ text: "佐々木", size: 11 });
  expect(fitName("長谷川原")).toEqual({ text: "長谷川原", size: 9 });
  expect(fitName("勅使河原太郎")).toEqual({ text: "勅使河…", size: 9 });
  expect(fitName("田中 太郎").text).toBe("田中");
});

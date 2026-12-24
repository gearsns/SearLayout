export type Kind = "seat" | "desk" | "area" | "text" | "round" | "wall" | "door";
export interface Item { id: string; kind: Kind; x: number; y: number; w: number; h: number; rot: number; label: string; name: string; tags: string[]; flipX?: boolean; flipY?: boolean; color?: string }
export interface Doc { width: number; height: number; bg: string; bgOpacity: number; items: Item[]; ordered?: boolean }
export type Order = "row" | "column" | "snake";

export const emptyDoc = (): Doc => ({ width: 1200, height: 800, bg: "", bgOpacity: 0.4, items: [], ordered: true });
export const uid = () => Math.random().toString(36).slice(2, 10);
const SIZE: Record<Kind, [number, number]> = { seat: [40, 40], desk: [120, 60], area: [240, 160], text: [120, 30], round: [80, 80], wall: [200, 10], door: [60, 60] };
export const makeItem = (kind: Kind, x: number, y: number): Item => ({
  id: uid(), kind, x, y, w: SIZE[kind][0], h: SIZE[kind][1], rot: 0,
  label: kind === "area" ? "会議室" : kind === "text" ? "テキスト" : kind === "door" ? "入口" : "", name: "", tags: [],
});

/** 座標順に番号を振る。高さの差が20px以内の席は同じ列とみなす */
export function numberSeats(seats: Item[], order: Order, prefix: string, start: number, digits: number) {
  const [main, sub] = order === "column" ? (["x", "y"] as const) : (["y", "x"] as const);
  const lines: Item[][] = [];
  for (const s of [...seats].sort((a, b) => a[main] - b[main])) {
    const line = lines[lines.length - 1];
    if (line && s[main] - line[0][main] <= 20) line.push(s);
    else lines.push([s]);
  }
  const sorted = lines.flatMap((l, i) => {
    l.sort((a, b) => a[sub] - b[sub]);
    return order === "snake" && i % 2 ? l.reverse() : l;
  });
  return new Map(sorted.map((s, i) => [s.id, prefix + String(start + i).padStart(digits, "0")]));
}

/** 壁の中心線の両端 */
export function ends(i: Item) {
  const r = (i.rot * Math.PI) / 180, dx = (Math.cos(r) * i.w) / 2, dy = (Math.sin(r) * i.w) / 2;
  return [{ x: i.x - dx, y: i.y - dy }, { x: i.x + dx, y: i.y + dy }];
}

/* ---- 描画順: items の並びがそのまま描画順(後ろほど手前) ---- */
const rank = (i: Item) => ({ area: 0, wall: 1, door: 2 } as Partial<Record<Kind, number>>)[i.kind] ?? 3;

/** 机・部屋・丸机は90°単位の回転を「回転なし」にする(90°と270°は幅と高さを入れ替える) */
export function settle(i: Pick<Item, "kind" | "w" | "h" | "rot">) {
  const { kind, w, h, rot } = i;
  if (!["desk", "area", "round"].includes(kind) || rot % 90 !== 0) return { w, h, rot };
  return rot % 180 ? { w: h, h: w, rot: 0 } : { w, h, rot: 0 };
}

/** 描画順を保存していない以前のデータは、種類順(従来の見た目)に並べる */
const settleAll = (d: Doc): Doc => d.items.every((i) => settle(i).rot === i.rot) ? d : { ...d, items: d.items.map((i) => ({ ...i, ...settle(i) })) };
export const normalize = (d: Doc): Doc => settleAll(d.ordered ? d : { ...d, ordered: true, items: [...d.items].sort((a, b) => rank(a) - rank(b)) });

/** 追加するときは種類に合った位置へ(部屋が座席を覆わないように) */
export function insert(list: Item[], item: Item) {
  const at = list.findIndex((i) => rank(i) > rank(item));
  return at < 0 ? [...list, item] : [...list.slice(0, at), item, ...list.slice(at)];
}

export type Move = "front" | "forward" | "backward" | "back";

/** 回転を考慮した外接矩形どうしが重なるか */
function overlaps(a: Item, b: Item) {
  const half = (i: Item) => {
    const r = (i.rot * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
    return [(i.w * c + i.h * s) / 2, (i.w * s + i.h * c) / 2];
  };
  const [aw, ah] = half(a), [bw, bh] = half(b);
  return Math.abs(a.x - b.x) < aw + bw && Math.abs(a.y - b.y) < ah + bh;
}

/** forward / backward は、重なっている次の1つを越える(複数選択の前後関係は保つ) */
export function reorder(list: Item[], ids: string[], move: Move): Item[] {
  const picked = (i: Item) => ids.includes(i.id);
  if (move === "front") return [...list.filter((i) => !picked(i)), ...list.filter(picked)];
  if (move === "back") return [...list.filter(picked), ...list.filter((i) => !picked(i))];
  const out = move === "forward" ? [...list] : [...list].reverse();
  for (let n = out.length - 1; n >= 0; n--) {
    const item = out[n];
    if (!picked(item)) continue;
    const to = out.findIndex((o, k) => k > n && !picked(o) && overlaps(item, o));
    if (to < 0) continue;
    out.splice(n, 1);
    out.splice(to, 0, item);
  }
  return move === "forward" ? out : out.reverse();
}

/** 左上から(行ごとに左→右)の順。重なっているものどうしの前後は変えないので、見た目は同じ */
export function readingOrder(list: Item[]): Item[] {
  const no = numberSeats(list, "row", "", 0, 6);
  // 枠からはみ出す文字や壁の端も、重なりの判定に含める
  const area = (i: Item): Item => {
    const lines = i.label.split("\n");
    if (i.kind === "wall") return { ...i, w: i.w + i.h, h: i.h + 4 };
    return { ...i, w: Math.max(i.w, ...lines.map((l) => l.length * 14)) + 4, h: Math.max(i.h, lines.length * 17) + 4 };
  };
  const boxes = list.map(area);
  const rest = list.map((item, n) => ({ item, box: boxes[n] }));
  const out: Item[] = [];
  while (rest.length) {
    let best = 0; // 先頭は、いつでも次に置ける
    for (let n = 1; n < rest.length; n++) {
      if (no.get(rest[n].item.id)! < no.get(rest[best].item.id)! && !rest.slice(0, n).some((r) => overlaps(r.box, rest[n].box))) best = n;
    }
    out.push(rest.splice(best, 1)[0].item);
  }
  return out;
}

/* ---- まとめて変形 ---- */
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** 回転を考慮して、全部を囲む矩形(x, y は中心) */
export function bounds(list: Item[]) {
  const corners = list.flatMap((i) => {
    const a = (i.rot * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    const w = (i.w * c + i.h * s) / 2, h = (i.w * s + i.h * c) / 2;
    return [{ x: i.x - w, y: i.y - h }, { x: i.x + w, y: i.y + h }];
  });
  const xs = corners.map((p) => p.x), ys = corners.map((p) => p.y);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  return { x: (left + right) / 2, y: (top + bottom) / 2, w: right - left, h: bottom - top };
}

/** 点 c を中心に deg 度回したときの位置と向き */
export function rotateAround(i: Item, c: { x: number; y: number }, deg: number) {
  const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), dx = i.x - c.x, dy = i.y - c.y;
  return { x: round3(c.x + dx * cos - dy * sin), y: round3(c.y + dx * sin + dy * cos), rot: (((i.rot + deg) % 360) + 360) % 360 };
}

/** 点 o を基準に縦横同じ比率で拡大縮小する。壁の厚みは変えない */
export function scaleFrom(i: Item, o: { x: number; y: number }, s: number) {
  const size = (v: number) => Math.max(10, Math.round(v * s));
  return { x: round3(o.x + (i.x - o.x) * s), y: round3(o.y + (i.y - o.y) * s), w: size(i.w), h: i.kind === "wall" ? i.h : size(i.h) };
}

/** 席の中に収まる名前にする。姓と名が空白区切りなら姓だけ。max は入る全角文字数 */
export function fitName(name: string, max = 4) {
  const chars = [...(name.trim().split(/\s+/)[0] ?? "")];
  const width = (c: string) => (c.charCodeAt(0) < 128 ? 0.5 : 1);
  const total = chars.reduce((n, c) => n + width(c), 0);
  if (total <= max) return { text: chars.join(""), size: total <= max - 1 ? 11 : 9 };
  let text = "", used = 0;
  for (const c of chars) {
    if ((used += width(c)) > max - 1) break;
    text += c;
  }
  return { text: text + "…", size: 9 };
}

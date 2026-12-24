import { For, Show, onMount, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { createStore, reconcile, unwrap } from "solid-js/store";
import { Doc, Item, Kind, Order, emptyDoc, makeItem, ends, numberSeats, uid, Move, insert, normalize, reorder, bounds, rotateAround, scaleFrom, fitName, settle } from "./model";
import Shape from "./Shape";
import Manual from "./Manual";
import { exportSvg, exportImage, importSvg } from "./svg";

const KEY = "seat-layout";
const load = (): Doc => { try { const d = JSON.parse(localStorage.getItem(KEY)!); return d ? normalize(d) : emptyDoc(); } catch { return emptyDoc(); } };
const COLORS = [["", "標準"], ["#cfe9e4", "緑"], ["#d6e4f5", "青"], ["#f6e7c1", "黄"], ["#f3d9d6", "赤"], ["#e5dcf0", "紫"]];
const MAC = /Mac|iP(hone|ad)/.test(navigator.platform);
const MOD = MAC ? "⌘" : "Ctrl+";
/** 左ボタン以外(Macの Ctrl+クリックを含む)はドラッグを始めない */
const secondary = (e: PointerEvent) => e.button !== 0 || (MAC && e.ctrlKey);
const NAMES: Record<Kind, string> = { seat: "座席", desk: "机", round: "丸机", wall: "壁", door: "ドア", area: "部屋・エリア", text: "テキスト" };
const readFile = (e: Event, as: "text" | "url", done: (s: string) => void) => {
  const input = e.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const r = new FileReader();
  r.onload = () => done(r.result as string);
  as === "text" ? r.readAsText(file) : r.readAsDataURL(file);
  input.value = "";
};

export default function App() {
  const [doc, setDoc] = createStore<Doc>(load());
  const [sel, setSel] = createSignal<string[]>([]);
  const [query, setQuery] = createSignal("");
  const [zoom, setZoom] = createSignal(1);
  const [panel, setPanel] = createSignal((() => { try { return localStorage.getItem(KEY + ":panel") !== "closed"; } catch { return true; } })());
  const togglePanel = () => {
    setPanel(!panel());
    try { localStorage.setItem(KEY + ":panel", panel() ? "open" : "closed"); } catch { /* 保存できなくても開閉はできる */ }
  };
  const [grid, setGrid] = createStore({ rows: 3, cols: 6 });
  const [num, setNum] = createStore({ prefix: "A-", start: 1, digits: 2, order: "row" as Order });
  let svg!: SVGSVGElement;
  const [mode, setMode] = createSignal<"select" | "move">("select");
  type View = "number" | "name";
  const [show_, setShow] = createSignal<View>((() => { try { return localStorage.getItem(KEY + ":view") === "name" ? "name" : "number"; } catch { return "number"; } })());
  const changeView = (v: View) => { setShow(v); try { localStorage.setItem(KEY + ":view", v); } catch { /* 保存できなくても切り替えはできる */ } };
  const nameOnly = (i: Item) => i.kind === "seat" && show_() === "name";
  const [showGrid, setShowGrid] = createSignal(true);
  const [snapOn, setSnapOn] = createSignal(true);
  const snap = (v: number) => snapOn() ? Math.round(v / 10) * 10 : Math.round(v);
  const [cursor, setCursor] = createSignal({ x: 0, y: 0 });
  const zoomBy = (f: number) => setZoom(Math.min(3, Math.max(0.25, zoom() * f)));
  const history: string[] = [];
  const future: string[] = [];
  const [steps, setSteps] = createSignal({ undo: 0, redo: 0 });
  const count = () => setSteps({ undo: history.length, redo: future.length });

  createEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(doc)); } catch { /* 下絵が大きいと保存できない */ } });

  const commit = () => { history.push(JSON.stringify(doc)); if (history.length > 50) history.shift(); future.length = 0; count(); };
  const step = (from: string[], to: string[]) => {
    const s = from.pop();
    if (!s) return;
    to.push(JSON.stringify(doc));
    setDoc(reconcile(JSON.parse(s))); setSel([]); count();
  };
  const undo = () => step(history, future);
  const redo = () => step(future, history);
  const paint = (color?: string) => { commit(); sel().forEach((id) => patch(id, { color })); };
  const selected = createMemo(() => doc.items.filter((i) => sel().includes(i.id)));
  const one = () => (selected().length === 1 ? selected()[0] : undefined);
  const patch = (id: string, p: Partial<Item>) => setDoc("items", (i) => i.id === id, p);

  const add = (items: Item[]) => { setMode("select"); commit(); setDoc("items", (l) => items.reduce(insert, l)); setSel(items.map((i) => i.id)); reveal(items); };
  /** w×h のものを、見えている範囲の中央に置くときの中心座標(用紙からはみ出さないように) */
  const place = (w: number, h: number) => {
    const M = 40; // 用紙の端との余白
    const v = view.getBoundingClientRect(), o = svg.getBoundingClientRect();
    // 画面に見えている用紙の中央。端には余白を残し、入らない大きさなら用紙の中央寄り
    const fit = (from: number, to: number, size: number, max: number) => {
      const c = (Math.max(0, from) + Math.min(max, to)) / 2;
      const pad = Math.min(M, Math.max(0, (max - size) / 2));
      return snap(Math.max(size / 2 + pad, Math.min(c, max - size / 2 - pad)));
    };
    return {
      x: fit((v.left - o.left) / zoom(), (v.right - o.left) / zoom(), w, doc.width),
      y: fit((v.top - o.top) / zoom(), (v.bottom - 80 - o.top) / zoom(), h, doc.height), // 80は下のバーの分
    };
  };
  /** 追加したものが画面外なら、余白を残して見える位置までスクロールする */
  const reveal = (items: Item[]) => {
    const v = view.getBoundingClientRect(), o = svg.getBoundingClientRect();
    const shift = (lo: number, hi: number, from: number, to: number) =>
      lo < from ? lo - from : hi > to ? Math.min(hi - to, lo - from) : 0;
    const range = (pos: "x" | "y", size: "w" | "h") => [
      Math.min(...items.map((i) => i[pos] - i[size] / 2)) * zoom(),
      Math.max(...items.map((i) => i[pos] + i[size] / 2)) * zoom(),
    ];
    const [l, r] = range("x", "w"), [t, b] = range("y", "h");
    view.scrollLeft += shift(o.left + l, o.left + r, v.left + 40, v.right - 40);
    view.scrollTop += shift(o.top + t, o.top + b, v.top + 40, v.bottom - 80);
  };
  const addOne = (kind: Kind) => {
    const m = makeItem(kind, 0, 0);
    let { x, y } = place(m.w, m.h);
    // 同じ場所に重ねて追加したときは少しずらす
    while (doc.items.some((i) => i.kind === kind && i.x === x && i.y === y) && x + m.w / 2 + 20 <= doc.width && y + m.h / 2 + 20 <= doc.height) { x += 20; y += 20; }
    add([{ ...m, x, y }]);
  };
  const addGrid = () => {
    const w = (grid.cols - 1) * 60 + 40, h = (grid.rows - 1) * 70 + 40, c = place(w, h);
    // 用紙より大きい場合は左上から並べる
    const left = snap(Math.max(0, c.x - w / 2)) + 20, top = snap(Math.max(0, c.y - h / 2)) + 20;
    add(Array.from({ length: grid.rows * grid.cols }, (_, n) =>
      makeItem("seat", left + (n % grid.cols) * 60, top + Math.floor(n / grid.cols) * 70)));
  };
  const remove = () => { if (!sel().length) return; commit(); setDoc("items", (l) => l.filter((i) => !sel().includes(i.id))); setSel([]); };
  const duplicate = () => add(selected().map((i) => ({ ...i, id: uid(), x: i.x + 20, y: i.y + 20, label: i.kind === "seat" ? "" : i.label, name: "", tags: [...i.tags] })));
  // 回転の中心。続けて回すあいだは同じ点を使う(毎回計算し直すと少しずつずれる)
  let pivot = { key: "", x: 0, y: 0 };
  const keyOf = () => JSON.stringify(selected().map((i) => [i.id, i.x, i.y]));
  /** 選択全体の中心を軸に45°回す(1つだけならその場で回る) */
  const rotate = () => {
    const list = selected();
    if (!list.length) return;
    if (pivot.key !== keyOf()) {
      const c = bounds(list);
      pivot = { key: "", x: c.x, y: c.y };
    }
    commit();
    const k = Math.SQRT1_2, round = (v: number) => Math.round(v * 1000) / 1000;
    list.forEach((i) => {
      const dx = i.x - pivot.x, dy = i.y - pivot.y;
      patch(i.id, { x: round(pivot.x + (dx - dy) * k), y: round(pivot.y + (dx + dy) * k), ...settle({ kind: i.kind, w: i.w, h: i.h, rot: (i.rot + 45) % 360 }) });
    });
    pivot.key = keyOf();
  };
  const renumber = () => {
    const target = (selected().length ? selected() : doc.items).filter((i) => i.kind === "seat");
    const map = numberSeats(target, num.order, num.prefix, num.start, num.digits);
    commit();
    map.forEach((label, id) => patch(id, { label }));
  };
  const arrange = (move: Move) => {
    const next = reorder(doc.items, sel(), move);
    if (next.every((i, n) => i === doc.items[n])) return;
    commit();
    setDoc("items", next);
  };
  // CSV: 座席番号,名前,タグ1;タグ2
  const importCsv = (text: string) => {
    commit();
    for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
      const [no, name = "", tags = ""] = line.split(",").map((s) => s.trim());
      if (no) setDoc("items", (i) => i.kind === "seat" && i.label === no, { name, tags: tags.split(";").filter(Boolean) });
    }
  };

  const point = (e: PointerEvent) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  const track = (move: (e: PointerEvent) => void, end?: () => void) => {
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); end?.(); };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  };
  const [box, setBox] = createSignal<{ x: number; y: number; w: number; h: number }>();
  const marquee = (e: PointerEvent) => {
    if (secondary(e)) return;
    (document.activeElement as HTMLElement | null)?.blur();
    const from = point(e), base = e.shiftKey ? sel() : [];
    setSel(base);
    track((ev) => {
      const p = point(ev);
      const b = { x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), w: Math.abs(p.x - from.x), h: Math.abs(p.y - from.y) };
      setBox(b);
      const hit = doc.items.filter((i) => i.x >= b.x && i.x <= b.x + b.w && i.y >= b.y && i.y <= b.y + b.h).map((i) => i.id);
      setSel([...new Set([...base, ...hit])]);
    }, () => setBox(undefined));
  };
  const transform = (e: PointerEvent, item: Item, mode: "resize" | "rotate", sx = 1, sy = 1) => {
    e.stopPropagation();
    if (secondary(e)) return;
    const { id, x, y, w, h, rot, kind, flipX, flipY } = item;
    const start = ends(item)[sx > 0 ? 0 : 1]; // 壁:固定する側の端
    const rad = (rot * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    let saved = false;
    track((ev) => {
      if (!saved) { commit(); saved = true; }
      const p = point(ev), dx = p.x - x, dy = p.y - y;
      if (mode === "rotate") {
        const step = ev.shiftKey ? 1 : 15;
        const deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
        return patch(id, settle({ kind, w, h, rot: (Math.round(deg / step) * step + 360) % 360 }));
      }
      if (kind === "wall") {
        // 反対側の端を固定して長さだけ変える
        const q = stick(p, [id]);
        const len = Math.max(10, Math.round(sx * ((q.x - start.x) * cos + (q.y - start.y) * sin)));
        return patch(id, { w: len, x: start.x + (sx * len * cos) / 2, y: start.y + (sx * len * sin) / 2 });
      }
      // 対角の角を固定してサイズ変更。ドアは反対側へ引くと反転
      const size = (v: number) => kind === "door" ? (v < 0 ? -1 : 1) * Math.max(10, Math.abs(snap(v))) : Math.max(10, snap(v));
      const rw = sx * (dx * cos + dy * sin) + w / 2, rh = sy * (-dx * sin + dy * cos) + h / 2;
      let nw = size(rw), nh = size(rh);
      if (ev.shiftKey) {
        // 縦横比を固定。大きく引いた方の倍率に合わせる
        nw = size(w * Math.max(Math.abs(rw) / w, Math.abs(rh) / h) * (rw < 0 ? -1 : 1));
        nh = Math.max(10, Math.round((Math.abs(nw) * h) / w)) * (kind === "door" && rh < 0 ? -1 : 1);
      }
      const mx = (sx * (nw - w)) / 2, my = (sy * (nh - h)) / 2;
      patch(id, { w: Math.abs(nw), h: Math.abs(nh), flipX: !!flipX !== nw < 0, flipY: !!flipY !== nh < 0, x: x + mx * cos - my * sin, y: y + mx * sin + my * cos });
    });
  };
  /** 回している間の枠。離すまでは枠ごと回して見せる */
  const [turning, setTurning] = createSignal<{ x: number; y: number; w: number; h: number; deg: number }>();
  const group = createMemo(() => turning() ?? (selected().length > 1 ? { ...bounds(selected()), deg: 0 } : undefined));
  /** 複数選択の全体を回転・拡大縮小する */
  const transformGroup = (e: PointerEvent, mode: "resize" | "rotate", sx = 1, sy = 1) => {
    e.stopPropagation();
    if (secondary(e)) return;
    const origin = selected().map((i) => ({ ...unwrap(i) }));
    const b = bounds(origin), corner = { x: b.x - (sx * b.w) / 2, y: b.y - (sy * b.h) / 2 }; // 固定する対角
    let saved = false;
    track((ev) => {
      if (!saved) { commit(); saved = true; }
      const p = point(ev);
      if (mode === "rotate") {
        const unit = ev.shiftKey ? 1 : 15;
        const deg = Math.round(((Math.atan2(p.y - b.y, p.x - b.x) * 180) / Math.PI + 90) / unit) * unit;
        setTurning({ ...b, deg });
        return origin.forEach((o) => { const r = rotateAround(o, b, deg); patch(o.id, { ...r, ...settle({ ...o, rot: r.rot }) }); });
      }
      // 対角を固定し、対角線の方向に引いた分だけ拡大縮小する
      const raw = ((p.x - corner.x) * sx * b.w + (p.y - corner.y) * sy * b.h) / (b.w * b.w + b.h * b.h);
      const s = Math.max(0.1, snap(b.w * raw) / b.w);
      origin.forEach((o) => patch(o.id, scaleFrom(o, corner, s)));
    }, () => setTurning(undefined));
  };
  const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  type P = { x: number; y: number };
  /** 近くの壁の端があればそこへ、なければ10px単位の位置へ */
  const stick = (p: P, skip: string[]) =>
    doc.items.filter((i) => snapOn() && i.kind === "wall" && !skip.includes(i.id)).flatMap(ends)
      .find((q) => Math.hypot(q.x - p.x, q.y - p.y) <= 15) ?? { x: snap(p.x), y: snap(p.y) };
  /** 移動中の壁を合わせるための補正量。端どうしの吸着を優先 */
  const fit = (walls: Item[], dx: number, dy: number, skip: string[]) => {
    const moved = walls.flatMap(ends).map((p) => ({ x: p.x + dx, y: p.y + dy }));
    const others = doc.items.filter((i) => snapOn() && i.kind === "wall" && !skip.includes(i.id)).flatMap(ends);
    for (const p of moved) {
      const q = others.find((q) => Math.hypot(q.x - p.x, q.y - p.y) <= 15);
      if (q) return { x: q.x - p.x, y: q.y - p.y };
    }
    const p = moved[0];
    return p ? { x: snap(p.x) - p.x, y: snap(p.y) - p.y } : { x: 0, y: 0 };
  };

  const drag = (e: PointerEvent, item: Item) => {
    e.stopPropagation();
    if (secondary(e)) return;
    if (e.shiftKey) return setSel((s) => s.includes(item.id) ? s.filter((x) => x !== item.id) : [...s, item.id]);
    if (!sel().includes(item.id)) setSel([item.id]);
    const from = point(e);
    const origin = selected().map((i) => ({ ...unwrap(i) }));
    let moved = false;
    const move = (ev: PointerEvent) => {
      const p = point(ev), dx = snap(p.x - from.x), dy = snap(p.y - from.y);
      if (!moved && !dx && !dy) return;
      if (!moved) { commit(); moved = true; }
      const c = fit(origin.filter((o) => o.kind === "wall"), dx, dy, origin.map((o) => o.id));
      origin.forEach((o) => patch(o.id, { x: o.x + dx + c.x, y: o.y + dy + c.y }));
    };
    track(move);
  };

  const [editing, setEditing] = createSignal<{ id: string; key: "label" | "name" }>();
  const dblEdit = (id: string, key: "label" | "name") => { if (mode() !== "move" && !space()) setEditing({ id, key }); };
  const finish = (target: { id: string; key: "label" | "name" }, value?: string) => {
    if (editing() !== target) return;
    setEditing(undefined);
    const i = doc.items.find((i) => i.id === target.id);
    if (i && value !== undefined && i[target.key] !== value) { commit(); patch(target.id, { [target.key]: value }); }
  };

  const wheel = (main: HTMLElement) => main.addEventListener("wheel", (e) => {
    if (e.shiftKey) return; // Shift+ホイールは横スクロール
    e.preventDefault();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
    const next = Math.min(3, Math.max(0.25, zoom() * Math.exp(-e.deltaY * 0.0015)));
    setZoom(next);
    const r = svg.getBoundingClientRect();
    main.scrollLeft += r.left + p.x * next - e.clientX;
    main.scrollTop += r.top + p.y * next - e.clientY;
  }, { passive: false });

  // Space+ドラッグ、または中ボタンドラッグで画面を移動
  const [space, setSpace] = createSignal(false);
  let view!: HTMLElement;
  const pan = (e: PointerEvent) => {
    if (e.button !== 1 && !((space() || mode() === "move") && e.button === 0)) return;
    e.preventDefault();
    e.stopPropagation(); // 選択や要素の移動はしない
    const x = e.clientX + view.scrollLeft, y = e.clientY + view.scrollTop;
    track((ev) => { view.scrollLeft = x - ev.clientX; view.scrollTop = y - ev.clientY; });
  };
  const release = (e?: Event) => { if (!e || !(e instanceof KeyboardEvent) || e.code === "Space") setSpace(false); };
  addEventListener("keyup", release);
  addEventListener("blur", release);
  onCleanup(() => { removeEventListener("keyup", release); removeEventListener("blur", release); });

  let clip: Item[] = [], cut = false, pasted = 0;
  const copy = (isCut = false) => {
    if (!sel().length) return;
    clip = selected().map((i) => ({ ...unwrap(i), tags: [...i.tags] }));
    cut = isCut; pasted = 0;
    if (isCut) remove();
  };
  const paste = () => {
    if (!clip.length) return;
    const d = 20 * (cut ? pasted : pasted + 1);
    // 切り取りの1回目は番号と名前を残し、コピーは重複しないように空にする
    add(clip.map((i) => ({ ...i, id: uid(), x: i.x + d, y: i.y + d, tags: cut && !pasted ? [...i.tags] : [],
      label: i.kind === "seat" && !(cut && !pasted) ? "" : i.label, name: cut && !pasted ? i.name : "" })));
    pasted++;
  };
  const selectAll = () => { setMode("select"); setSel(doc.items.map((i) => i.id)); };
  const editText = (key: "label" | "name" = "label") => { const i = one(); if (i) setEditing({ id: i.id, key }); };

  const [menu, setMenu] = createSignal<{ x: number; y: number }>();
  const openMenu = (e: MouseEvent) => {
    e.preventDefault();
    const id = (e.target as Element).closest("g[id^=item-]")?.id.slice(5);
    const onHandle = !!(e.target as Element).closest("[data-ui]");
    if (id && !sel().includes(id)) setSel([id]);
    else if (!id && !onHandle) setSel([]);
    setMenu({ x: e.clientX, y: e.clientY });
  };
  const closeOutside = (e: Event) => { if (!(e.target as Element).closest?.(".menu")) setMenu(undefined); };
  const closeMenu = () => setMenu(undefined);
  addEventListener("pointerdown", closeOutside, true);
  addEventListener("wheel", closeOutside, true);
  addEventListener("blur", closeMenu);
  onCleanup(() => { removeEventListener("pointerdown", closeOutside, true); removeEventListener("wheel", closeOutside, true); removeEventListener("blur", closeMenu); });

  const commitOutside = (e: Event) => {
    const a = document.activeElement as HTMLElement | null;
    if (a?.matches(".inline,aside input,aside textarea") && e.target !== a) a.blur();
  };
  addEventListener("pointerdown", commitOutside, true);
  onCleanup(() => removeEventListener("pointerdown", commitOutside, true));

  const [top, setTop] = createSignal<"file" | "tool" | "help">();
  const [manual, setManual] = createSignal(false);
  const [checking, setChecking] = createSignal(false);
  let openInput!: HTMLInputElement, csvInput!: HTMLInputElement, bgInput!: HTMLInputElement, numbering!: HTMLDetailsElement;
  const openSvg = (e: Event) => readFile(e, "text", (text) => {
    try { const d = normalize(importSvg(text)); commit(); setDoc(reconcile(d)); setSel([]); } catch (err) { alert((err as Error).message); }
  });
  const saveImage = (type: "png" | "jpg" | "pdf") => exportImage(svg, doc, type).catch((err: Error) => alert(`書き出せませんでした: ${err.message}`));
  /** 番号・名前の重複と、重なっている座席 */
  const problems = createMemo(() => {
    const list = doc.items.filter((i) => i.kind === "seat"), out: { text: string; ids: string[] }[] = [];
    for (const [key, title] of [["label", "座席番号"], ["name", "名前"]] as const) {
      const groups = new Map<string, string[]>();
      list.forEach((i) => { const v = i[key].trim(); if (v) groups.set(v, [...(groups.get(v) ?? []), i.id]); });
      groups.forEach((ids, v) => { if (ids.length > 1) out.push({ text: `${title}「${v}」が${ids.length}件`, ids }); });
    }
    list.forEach((a, n) => list.slice(n + 1).forEach((b) => {
      if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 2)
        out.push({ text: `座席が重なっています ${a.label || b.label}`, ids: [a.id, b.id] });
    }));
    return out;
  });
  const show = (ids: string[]) => { setMode("select"); setSel(ids); reveal(doc.items.filter((i) => ids.includes(i.id))); };
  const closeTop = (e: Event) => { if (!(e.target as Element).closest?.(".top")) setTop(undefined); };
  addEventListener("pointerdown", closeTop, true);
  onCleanup(() => removeEventListener("pointerdown", closeTop, true));

  const onKey = (e: KeyboardEvent) => {
    if (manual()) return; // マニュアル表示中は図を操作しない
    // 図の上にマウスがあるときだけ。ボタンのキーボード操作は妨げない
    if (e.code === "Space" && (space() || view.matches(":hover")) && !(e.target as HTMLElement).matches("input:not([type=range]):not([type=file]),select,textarea")) {
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur();
      return setSpace(true);
    }
    if ((e.target as HTMLElement).matches("input:not([type=checkbox]),select,textarea")) return;
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (e.key === "Escape" && top()) return setTop(undefined);
    if (e.key === "Escape") return menu() ? closeMenu() : setSel([]);
    closeMenu();
    const actions: Record<string, () => void> = { a: selectAll, c: () => copy(), x: () => copy(true), v: paste };
    if (mod && !e.shiftKey && actions[key]) { e.preventDefault(); return actions[key](); }
    const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (arrow && !mod && sel().length) {
      e.preventDefault();
      const d = e.shiftKey ? 10 : 1;
      if (!e.repeat) commit();
      return selected().forEach((i) => patch(i.id, { x: i.x + arrow[0] * d, y: i.y + arrow[1] * d }));
    }
    if (!mod && !e.altKey && key === "r") return rotate();
    if (e.key === "Enter" && one() && !(e.target as HTMLElement).matches("button,summary")) { e.preventDefault(); return editText(); }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && ["v", "h"].includes(e.key.toLowerCase())) return setMode(e.key.toLowerCase() === "v" ? "select" : "move");
    if (e.key === "Delete" || e.key === "Backspace") remove();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === "d") { e.preventDefault(); duplicate(); }
    else if ((e.ctrlKey || e.metaKey) && ["]", "}"].includes(e.key)) { e.preventDefault(); arrange(e.shiftKey ? "front" : "forward"); }
    else if ((e.ctrlKey || e.metaKey) && ["[", "{"].includes(e.key)) { e.preventDefault(); arrange(e.shiftKey ? "back" : "backward"); }
  };
  addEventListener("keydown", onKey);
  onCleanup(() => removeEventListener("keydown", onKey));

  const dim = (i: Item) => !!query() && !(i.kind === "seat" && [i.label, i.name, ...i.tags].join(" ").toLowerCase().includes(query().toLowerCase()));
  const Num = (p: { label: string; value: number; set: (v: number) => void }) => (
    <label>{p.label}<input type="number" min="0" value={p.value} onChange={(e) => p.set(Math.max(0, Math.floor(+e.currentTarget.value)))} /></label>
  );

  onMount(() => { const st = view.firstElementChild as HTMLElement; view.scrollLeft = st.offsetLeft - 24; view.scrollTop = st.offsetTop - 24; });
  const seats = () => doc.items.filter((i) => i.kind === "seat");
  const loadBg = (e: Event) => readFile(e, "url", (v) => { commit(); setDoc("bg", v); });
  return (
    <div class="app" classList={{ closed: !panel() }}>
      <header>
        <b class="logo"><img src={`${import.meta.env.BASE_URL}favicon.png`} alt="" width="24" height="24" />座席レイアウト</b>
        <div class="group">
          <For each={[["file", "ファイル"], ["tool", "ツール"], ["help", "ヘルプ"]] as const}>{([id, title]) => {
            const Btn = (p: { label: string; hint?: string; run: () => void }) =>
              <button onClick={() => { setTop(undefined); p.run(); }}>{p.label}<small>{p.hint}</small></button>;
            return <div class="top">
              <button aria-expanded={top() === id} onClick={() => setTop(top() === id ? undefined : id)}>{title} ▾</button>
              <Show when={top() === id}>
                <div class="menu drop">
                  <Show when={id !== "help"} fallback={<Btn label="使い方マニュアル" run={() => setManual(true)} />}>
                  <Show when={id === "file"} fallback={<>
                    <Btn label="重複チェック" run={() => setChecking(true)} />
                    <Btn label="座席番号をまとめて振る…" run={() => { if (!panel()) togglePanel(); numbering.open = true; numbering.scrollIntoView(); }} />
                  </>}>
                    <Btn label="開く(SVG)…" run={() => openInput.click()} />
                    <Btn label="名簿CSVを読み込む…" hint="番号,名前,タグ;タグ" run={() => csvInput.click()} />
                    <Btn label="下絵の画像を選ぶ…" run={() => bgInput.click()} />
                    <hr />
                    <Btn label="SVGで保存" hint="再編集できます" run={() => exportSvg(svg, doc, "full")} />
                    <Btn label="配布用SVG" hint="下絵なし・再編集不可" run={() => exportSvg(svg, doc, "share")} />
                    <Btn label="座席情報だけのSVG" run={() => exportSvg(svg, doc, "seats")} />
                    <Btn label="PNGで書き出す" run={() => saveImage("png")} />
                    <Btn label="JPGで書き出す" run={() => saveImage("jpg")} />
                    <Btn label="PDFで書き出す" run={() => saveImage("pdf")} />
                  </Show>
                  </Show>
                </div>
              </Show>
            </div>;
          }}</For>
          <input hidden ref={openInput} type="file" accept=".svg" onChange={openSvg} />
          <input hidden ref={csvInput} type="file" accept=".csv" onChange={(e) => readFile(e, "text", importCsv)} />
          <input hidden ref={bgInput} type="file" accept="image/*" onChange={loadBg} />
        </div>
        <div class="group"><button aria-label="元に戻す" title="元に戻す (Ctrl/⌘+Z)" disabled={!steps().undo} onClick={undo}><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" /></svg></button>
<button aria-label="やり直す" title="やり直す (Ctrl/⌘+Shift+Z)" disabled={!steps().redo} onClick={redo}><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" /></svg></button></div>
        <div class="group end">
          <span class="search">
            <input type="text" placeholder="番号・名前・タグで検索" aria-label="検索" value={query()} onInput={(e) => setQuery(e.currentTarget.value)}
              onKeyDown={(e) => { if (e.key === "Escape" && !e.isComposing) setQuery(""); }} />
            <Show when={query()}><button aria-label="検索を解除" title="検索を解除 (Esc)" onClick={() => setQuery("")}>×</button></Show>
          </span>
          <a class="repo" href="https://github.com/gearsns/SearLayout" target="_blank" rel="noopener noreferrer" title="ソースコード(GitHub)を新しいタブで開く">GitHub</a>
          <button aria-label="プロパティ欄の表示切替" title={panel() ? "プロパティ欄を閉じる" : "プロパティ欄を開く"} aria-expanded={panel()} onClick={togglePanel}><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM15 4v16" /></svg></button>
        </div>
      </header>

      <nav>
        <For each={[["座席まわり", ["seat", "desk", "round"]], ["間取り", ["wall", "door", "area"]], ["その他", ["text"]]] as [string, Kind[]][]}>
          {([title, kinds]) => <>
            <h2>{title}</h2>
            <div class="cards">
              <For each={kinds}>{(k) => {
                const m = makeItem(k, 0, 0), size = Math.max(m.w, m.h) * 1.3;
                return <button onClick={() => addOne(k)}>
                  <svg viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} aria-hidden="true">
                    <Show when={k !== "text"} fallback={<text text-anchor="middle" dominant-baseline="middle" font-size="70">Aa</text>}><Shape item={m} /></Show>
                  </svg>
                  {NAMES[k]}
                </button>;
              }}</For>
            </div>
          </>}
        </For>
        <h2>座席をまとめて配置</h2>
        <div class="pair">
          <Num label="行" value={grid.rows} set={(v) => setGrid("rows", v)} />
          <Num label="列" value={grid.cols} set={(v) => setGrid("cols", v)} />
        </div>
        <button class="primary" onClick={addGrid}>並べる</button>
      </nav>

      <div class="center">
      <main ref={(el) => { view = el; wheel(el); el.addEventListener("pointerdown", pan, true); el.addEventListener("contextmenu", openMenu); }} classList={{ pan: space() || mode() === "move" }}
        onPointerMove={(e) => { const p = point(e); setCursor({ x: Math.round(p.x), y: Math.round(p.y) }); }}>
        <div class="stage">
        <svg ref={svg} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${doc.width} ${doc.height}`}
          width={doc.width * zoom()} height={doc.height * zoom()} font-family="sans-serif" onPointerDown={marquee}>
          <rect data-base="" width={doc.width} height={doc.height} fill="#fff" />
          <Show when={doc.bg}><image data-base="" href={doc.bg} width={doc.width} height={doc.height} opacity={doc.bgOpacity} /></Show>
          <Show when={showGrid()}>
            <defs data-ui=""><pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#dde5e8" /></pattern></defs>
            <rect data-ui="" width={doc.width} height={doc.height} fill="url(#grid)" pointer-events="none" />
          </Show>
          <For each={doc.items}>{(i) => (
            <g id={`item-${i.id}`} class={dim(i) ? "dim" : ""} transform={`translate(${i.x} ${i.y})`}
              data-base={i.kind === "seat" ? undefined : ""} data-seat={i.kind === "seat" ? i.label : undefined}
              data-name={i.name || undefined} data-tags={i.tags.join(" ") || undefined}
              onPointerDown={(e) => drag(e, i)} onDblClick={() => dblEdit(i.id, nameOnly(i) ? "name" : "label")}>
              <g transform={`rotate(${i.rot})`}><Shape item={i} /></g>
              <text text-anchor="middle" dominant-baseline="middle" transform={i.kind === "text" ? `rotate(${i.rot})` : undefined} font-size={i.kind === "seat" ? "11" : "14"} fill="#14213d" class="seat-label" visibility={nameOnly(i) ? "hidden" : undefined}>
                <For each={i.label.split("\n")}>{(line, n) => <tspan x="0" dy={n() ? "1.2em" : `${-0.6 * (i.label.split("\n").length - 1)}em`}>{line || "\u00a0"}</tspan>}</For>
              </text>
              <Show when={i.kind === "seat"}>
                <text class="seat-user" y="4" text-anchor="middle" visibility={show_() === "number" ? "hidden" : undefined} data-max={Math.max(2, Math.floor(i.w / 10))} font-size={String(fitName(i.name, Math.max(2, Math.floor(i.w / 10))).size)} font-weight="700" fill="#14213d" onDblClick={(e) => { e.stopPropagation(); dblEdit(i.id, "name"); }}>{fitName(i.name, Math.max(2, Math.floor(i.w / 10))).text}</text>
                <Show when={i.name}><title>{`${i.label} ${i.name}`}</title></Show>
              </Show>
            </g>
          )}</For>
          <For each={selected()}>{(i) => (
            <g data-ui="" transform={`translate(${i.x} ${i.y}) rotate(${i.rot})`} stroke="#0f9d8a" stroke-width="2">
              <rect x={-i.w / 2 - 4} y={-i.h / 2 - 4} width={i.w + 8} height={i.h + 8} fill="none" stroke-dasharray="5 3" pointer-events="none" />
              <Show when={sel().length === 1}>
                <line y1={-i.h / 2 - 4} y2={-i.h / 2 - 24} pointer-events="none" />
                <circle cy={-i.h / 2 - 24} r="7" fill="#fff" style={{ cursor: "grab" }} onPointerDown={(e) => transform(e, i, "rotate")} />
                <For each={i.kind === "wall" ? [[-1, 0], [1, 0]] : CORNERS}>{([sx, sy]) =>
                  <rect data-corner={`${sx},${sy}`} x={sx * (i.w / 2 + 3) - 6} y={sy * (i.h / 2 + 3) - 6} width="12" height="12" fill="#fff"
                    style={{ cursor: !sy ? "ew-resize" : sx * sy > 0 ? "nwse-resize" : "nesw-resize" }}
                    onPointerDown={(e) => transform(e, i, "resize", sx, sy || 1)} />
                }</For>
              </Show>
            </g>
          )}</For>
          <Show when={group()}>{(g) => (
            <g data-ui="" data-group="" transform={`translate(${g().x} ${g().y}) rotate(${g().deg})`} stroke="#0f9d8a" stroke-width="2">
              <rect x={-g().w / 2 - 8} y={-g().h / 2 - 8} width={g().w + 16} height={g().h + 16} fill="none" pointer-events="none" />
              <line y1={-g().h / 2 - 8} y2={-g().h / 2 - 28} pointer-events="none" />
              <circle data-handle="rotate" cy={-g().h / 2 - 28} r="7" fill="#fff" style={{ cursor: "grab" }} onPointerDown={(e) => transformGroup(e, "rotate")} />
              <For each={CORNERS}>{([sx, sy]) =>
                <rect data-handle={sx > 0 && sy > 0 ? "resize" : `resize${sx},${sy}`} x={sx * (g().w / 2 + 8) - 6} y={sy * (g().h / 2 + 8) - 6} width="12" height="12" fill="#fff"
                  style={{ cursor: sx * sy > 0 ? "nwse-resize" : "nesw-resize" }} onPointerDown={(e) => transformGroup(e, "resize", sx, sy)} />
              }</For>
            </g>
          )}</Show>
          <Show when={box()}>{(b) => <rect data-ui="" x={b().x} y={b().y} width={b().w} height={b().h} fill="rgba(15,157,138,.12)" stroke="#0f9d8a" />}</Show>
        </svg>
        <Show when={editing()} keyed>{(t) => {
          const i = doc.items.find((i) => i.id === t.id)!;
          const multi = t.key === "label" && i.kind !== "seat";
          return <textarea class="inline" rows={i[t.key].split("\n").length} style={{ left: `${i.x * zoom()}px`, top: `${(i.y + 0) * zoom()}px` }}
            value={i[t.key]}
            ref={(el) => queueMicrotask(() => { el.focus(); el.select(); })}
            onBlur={(e) => finish(t, e.currentTarget.value)}
            onInput={(e) => { e.currentTarget.rows = e.currentTarget.value.split("\n").length; }}
            onKeyDown={(e) => {
              if (e.isComposing) return; // 日本語変換の確定Enterは無視
              if (e.key === "Enter" && !(multi && e.shiftKey)) { e.preventDefault(); finish(t, e.currentTarget.value); }
              if (e.key === "Escape") finish(t);
            }} />;
        }}</Show>
        </div>
      </main>

      <Show when={checking()}>
        <div class="check" role="dialog" aria-label="重複チェック">
          <div><b>重複チェック: {problems().length ? `${problems().length}件` : "問題ありません"}</b><button aria-label="閉じる" onClick={() => setChecking(false)}>×</button></div>
          <For each={problems()}>{(p) => <button onClick={() => show(p.ids)}>{p.text}</button>}</For>
        </div>
      </Show>
      <div class="toolbar" role="toolbar" aria-label="表示と操作">
        <button aria-pressed={mode() === "select"} title="選択 (V)" onClick={() => setMode("select")}>選択</button>
        <button aria-pressed={mode() === "move"} title="画面を移動 (H / Space+ドラッグ)" onClick={() => setMode("move")}>移動</button>
        <select aria-label="座席の表示" value={show_()} onChange={(e) => { changeView(e.currentTarget.value as View); e.currentTarget.blur(); }}>
          <option value="number">番号だけ</option><option value="name">名前だけ</option>
        </select>
        <label class="file">背景<input type="file" accept="image/*" onChange={loadBg} /></label>
        <label><input type="checkbox" checked={showGrid()} onChange={(e) => setShowGrid(e.currentTarget.checked)} />グリッド</label>
        <label><input type="checkbox" checked={snapOn()} onChange={(e) => setSnapOn(e.currentTarget.checked)} />スナップ</label>
        <button aria-label="縮小" onClick={() => zoomBy(0.8)}>−</button>
        <button title="100%に戻す" onClick={() => setZoom(1)}>{Math.round(zoom() * 100)}%</button>
        <button aria-label="拡大" onClick={() => zoomBy(1.25)}>＋</button>
      </div>
      </div>

      <Show when={menu()} keyed>{(m) => {
        const Btn = (p: { label: string; hint?: string; run: () => void; off?: boolean }) =>
          <button disabled={p.off} onClick={() => { closeMenu(); p.run(); }}>{p.label}<small>{p.hint}</small></button>;
        return <div class="menu" style={{ left: `${m.x}px`, top: `${m.y}px` }} onContextMenu={(e) => e.preventDefault()}
          ref={(el) => queueMicrotask(() => {
            el.style.left = `${Math.max(4, Math.min(m.x, innerWidth - el.offsetWidth - 4))}px`;
            el.style.top = `${Math.max(4, Math.min(m.y, innerHeight - el.offsetHeight - 4))}px`;
          })}>
          <Show when={one()}>
            <Btn label={one()!.kind === "seat" ? "座席番号を編集" : "文字を編集"} hint="Enter" run={() => editText()} />
            <Show when={one()!.kind === "seat"}><Btn label="名前を編集" run={() => editText("name")} /></Show>
            <hr />
          </Show>
          <Show when={selected().length}>
            <Btn label="コピー" hint={`${MOD}C`} run={() => copy()} />
            <Btn label="切り取り" hint={`${MOD}X`} run={() => copy(true)} />
            <Btn label="複製" hint={`${MOD}D`} run={duplicate} />
          </Show>
          <Btn label="貼り付け" hint={`${MOD}V`} run={paste} off={!clip.length} />
          <Btn label="すべて選択" hint={`${MOD}A`} run={selectAll} />
          <Show when={selected().length}>
            <Btn label="45°回転" hint="R" run={rotate} />
            <hr />
            <Btn label="最前面へ" hint={`${MOD}Shift+]`} run={() => arrange("front")} />
            <Btn label="前面へ" hint={`${MOD}]`} run={() => arrange("forward")} />
            <Btn label="背面へ" hint={`${MOD}[`} run={() => arrange("backward")} />
            <Btn label="最背面へ" hint={`${MOD}Shift+[`} run={() => arrange("back")} />
            <hr />
            <div class="swatches">
              <For each={COLORS}>{([c, t]) => <button title={t} aria-label={t} style={{ background: c || "#eef2f3" }} onClick={() => { closeMenu(); paint(c || undefined); }}>{c ? "" : "標"}</button>}</For>
            </div>
            <hr />
            <Btn label="削除" hint="Delete" run={remove} />
          </Show>
        </div>;
      }}</Show>

      <Show when={manual()}><Manual mod={MOD} close={() => setManual(false)} /></Show>

      <aside>
        <header>
          <small>プロパティ</small>
          <h1>{one() ? NAMES[one()!.kind] : selected().length ? `${selected().length}件を選択中` : "用紙全体"}</h1>
          <p>{selected().length ? "選んだものを編集します。" : "クリックしたものの設定を表示します。"}</p>
        </header>

        <Show when={one()?.id} keyed>{(id) => {
          const item = () => doc.items.find((i) => i.id === id)!;
          const edit = (p: Partial<Item>) => { commit(); patch(id, p); };
          return <Show when={item()}>
            <details open>
              <summary>内容</summary>
              <Show when={item().kind === "seat"} fallback={
                <label>表示する文字<textarea rows="3" value={item().label} onChange={(e) => edit({ label: e.currentTarget.value })} /></label>
              }>
                <label>座席番号<input value={item().label} onChange={(e) => edit({ label: e.currentTarget.value })} /></label>
              </Show>
              <Show when={item().kind === "seat"}>
                <label>座る人<input value={item().name} onChange={(e) => edit({ name: e.currentTarget.value })} /></label>
                <label>タグ(空白区切り)<input value={item().tags.join(" ")} onChange={(e) => edit({ tags: e.currentTarget.value.split(/\s+/).filter(Boolean) })} /></label>
              </Show>
            </details>
            <details open>
              <summary>サイズ</summary>
              <div class="pair">
                <Num label={item().kind === "wall" ? "長さ" : "幅"} value={item().w} set={(w) => edit({ w })} />
                <Num label={item().kind === "wall" ? "厚み" : "高さ"} value={item().h} set={(h) => edit({ h })} />
              </div>
              <Show when={item().kind !== "wall"}>
                <button disabled={item().w === item().h} onClick={() => { const s = Math.max(item().w, item().h); edit({ w: s, h: s }); }}>縦横を同じにする</button>
              </Show>
            </details>
          </Show>;
        }}</Show>

        <Show when={selected().length}>
          <details open>
            <summary>操作</summary>
            <div class="row"><button onClick={duplicate}>複製</button><button onClick={rotate}>45°回転</button><button class="danger" onClick={remove}>削除</button></div>
          </details>
          <details open>
            <summary>色</summary>
            <div class="swatches">
              <For each={COLORS}>
                {([c, t]) => <button title={t} aria-label={t} style={{ background: c || "#eef2f3" }} onClick={() => paint(c || undefined)}>{c ? "" : "標"}</button>}
              </For>
            </div>
          </details>
          <details>
            <summary>重なり順</summary>
            <div class="pair">
              <button onClick={() => arrange("front")}>最前面へ</button><button onClick={() => arrange("forward")}>前面へ</button>
              <button onClick={() => arrange("backward")}>背面へ</button><button onClick={() => arrange("back")}>最背面へ</button>
            </div>
          </details>
        </Show>

        <Show when={!selected().length}>
          <details open>
            <summary>用紙サイズ</summary>
            <div class="pair">
              <Num label="幅" value={doc.width} set={(v) => setDoc("width", v)} />
              <Num label="高さ" value={doc.height} set={(v) => setDoc("height", v)} />
            </div>
          </details>
          <details>
            <summary>下絵</summary>
            <label class="file">画像を選ぶ<input type="file" accept="image/*" onChange={loadBg} /></label>
            <label>濃さ<input type="range" min="0" max="1" step="0.05" value={doc.bgOpacity} onInput={(e) => setDoc("bgOpacity", +e.currentTarget.value)} /></label>
          </details>
        </Show>

        <details ref={numbering}>
          <summary>座席番号をまとめて振る</summary>
        <label>接頭辞<input value={num.prefix} onInput={(e) => setNum("prefix", e.currentTarget.value)} /></label>
        <Num label="開始番号" value={num.start} set={(v) => setNum("start", v)} />
        <Num label="桁数" value={num.digits} set={(v) => setNum("digits", v)} />
        <label>順番<select onChange={(e) => setNum("order", e.currentTarget.value as Order)}>
          <option value="row">横方向(左から右)</option><option value="column">縦方向(上から下)</option><option value="snake">蛇行(折り返し)</option>
        </select></label>
        <button onClick={renumber}>{selected().length ? "選択中の座席に振る" : "全座席に振る"}</button>
        </details>
      </aside>

      <footer>
        <span>{mode() === "move" ? "移動モード" : "選択モード"}</span>
        <span>{selected().length}件選択中</span>
        <span>全{seats().length}席(割り当て済み {seats().filter((i) => i.name).length})</span>
        <span>X {cursor().x} / Y {cursor().y}</span>
        <span class="hint">{mode() === "move" ? "ドラッグで画面を移動。V で選択に戻る" : "ドラッグで範囲選択、Shift+クリックで複数選択"}</span>
      </footer>
    </div>
  );
}

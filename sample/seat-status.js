// 座席表SVG(layout.svg)に「誰がどの席にいるか」を流し込む。依存なしの ES モジュール

/** layout.svg を読み込んでページに埋め込む */
export async function loadSeatMap(container, url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`座席表を取得できませんでした (${res.status})`);
  return showSeatMap(container, await res.text());
}

export function showSeatMap(container, text) {
  const svg = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  if (svg.localName !== "svg") throw new Error("SVGを読み込めませんでした");
  // スクリプトとして動く部分と、保存時の名簿データは埋め込まない
  svg.querySelectorAll("script,foreignObject,a,animate,set,metadata").forEach((n) => n.remove());
  for (const el of [svg, ...svg.querySelectorAll("*")])
    for (const a of [...el.attributes])
      if (/^on/i.test(a.name) || (a.localName === "href" && !a.value.startsWith("data:image/"))) el.removeAttributeNode(a);
  svg.style.maxWidth = "100%";
  svg.style.height = "auto";
  const node = document.importNode(svg, true);
  container.replaceChildren(node);
  return node;
}

/** rows: [{ seat_id, emp_id, name }]。座席が見つからなかった行を返す */
export function applySeats(root, rows) {
  // 1. 全席を一旦リセット
  root.querySelectorAll("[data-seat]").forEach((el) => {
    el.classList.remove("occupied");
    delete el.dataset.empId;
    const label = el.querySelector(".seat-user");
    if (label) label.textContent = "";
    el.querySelector(".seat-label")?.removeAttribute("visibility"); // 空席は番号を出す
    el.querySelector("title")?.remove();
  });
  const names = shortNames(rows);
  // 2. JSONを流し込む
  return rows.filter((row) => {
    const seat = root.querySelector(`[data-seat="${CSS.escape(row.seat_id)}"]`);
    if (!seat) return true;
    seat.classList.add("occupied");
    seat.dataset.empId = row.emp_id ?? "";
    const label = seat.querySelector(".seat-user");
    if (label) {
      const { text, size } = fitName(names.get(row), Number(label.dataset.max) || 4);
      label.textContent = text;
      label.setAttribute("font-size", size);
    }
    const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
    title.textContent = `${row.seat_id} ${row.name}`;
    seat.append(title);
    return false;
  });
}

/** display_name があれば優先。なければ姓。同じ姓がいれば名の1文字を足す */
function shortNames(rows) {
  const parts = (r) => r.name.trim().split(/\s+/);
  return new Map(rows.map((r) => {
    const [family, given] = parts(r);
    const same = rows.some((o) => o !== r && o.name !== r.name && parts(o)[0] === family);
    return [r, r.display_name || family + (same && given ? [...given][0] : "")];
  }));
}

/** 席の中に収まる名前にする。姓と名が空白区切りなら姓だけ。max は入る全角文字数 */
function fitName(name, max = 4) {
  const chars = [...(name.trim().split(/\s+/)[0] ?? "")];
  const width = (c) => (c.charCodeAt(0) < 128 ? 0.5 : 1);
  const total = chars.reduce((n, c) => n + width(c), 0);
  if (total <= max) return { text: chars.join(""), size: total <= max - 1 ? 11 : 9 };
  let text = "", used = 0;
  for (const c of chars) {
    if ((used += width(c)) > max - 1) break;
    text += c;
  }
  return { text: text + "…", size: 9 };
}

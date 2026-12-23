import type { Doc } from "./model";

function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** 選択枠やグリッドを除いた図を文字列にする */
function serialize(el: SVGSVGElement, doc: Doc, overlay = false) {
  const svg = el.cloneNode(true) as SVGSVGElement;
  svg.querySelectorAll(overlay ? "[data-ui],[data-base]" : "[data-ui]").forEach((n) => n.remove());
  svg.querySelectorAll("[class]").forEach((n) => n.classList.remove("dim"));
  svg.setAttribute("width", String(doc.width));
  svg.setAttribute("height", String(doc.height));
  if (!overlay) {
    const meta = document.createElementNS("http://www.w3.org/2000/svg", "metadata");
    meta.textContent = JSON.stringify(doc);
    svg.prepend(meta);
    // 在籍ツールで class="occupied" を付けた席の色
    const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent = ".occupied .seat-face{fill:#ffd8a8}.occupied .seat-label{visibility:hidden}.occupied .seat-user{visibility:visible}";
    svg.prepend(style);
  }
  return new XMLSerializer().serializeToString(svg);
}

/** overlay=true なら番号・名前だけの透過SVG(同じ座標系で重ねられる) */
export const exportSvg = (el: SVGSVGElement, doc: Doc, overlay: boolean) =>
  download(overlay ? "seats-overlay.svg" : "layout.svg", serialize(el, doc, overlay), "image/svg+xml");

/** JPEG1枚を1ページに貼ったPDFを作る(用紙の1pxを0.75ptにする) */
function pdf(jpeg: Uint8Array, pw: number, ph: number, w: number, h: number) {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], offsets: number[] = [];
  let length = 0;
  const push = (v: string | Uint8Array) => { const b = typeof v === "string" ? enc.encode(v) : v; parts.push(b); length += b.length; };
  const obj = (body: string, stream?: Uint8Array) => {
    offsets.push(length);
    push(`${offsets.length} 0 obj\n${body}\n`);
    if (stream) { push("stream\n"); push(stream); push("\nendstream\n"); }
    push("endobj\n");
  };
  const draw = enc.encode(`q ${w} 0 0 ${h} 0 0 cm /I Do Q`);
  push("%PDF-1.4\n");
  obj("<< /Type /Catalog /Pages 2 0 R >>");
  obj("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`);
  obj(`<< /Type /XObject /Subtype /Image /Width ${pw} /Height ${ph} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  obj(`<< /Length ${draw.length} >>`, draw);
  const xref = length;
  push(`xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts as BlobPart[]);
}

export async function exportImage(el: SVGSVGElement, doc: Doc, type: "png" | "jpg" | "pdf") {
  const url = URL.createObjectURL(new Blob([serialize(el, doc)], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(2, 8000 / Math.max(doc.width, doc.height));
    const c = document.createElement("canvas");
    c.width = Math.round(doc.width * scale);
    c.height = Math.round(doc.height * scale);
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const mime = type === "png" ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob>((ok, ng) => c.toBlob((b) => (b ? ok(b) : ng(new Error("画像を作れませんでした"))), mime, 0.92));
    if (type !== "pdf") return download(`layout.${type}`, blob, mime);
    const jpeg = new Uint8Array(await blob.arrayBuffer());
    download("layout.pdf", pdf(jpeg, c.width, c.height, doc.width * 0.75, doc.height * 0.75), "application/pdf");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function importSvg(text: string): Doc {
  const meta = new DOMParser().parseFromString(text, "image/svg+xml").querySelector("metadata");
  const doc = JSON.parse(meta?.textContent ?? "null");
  if (!Array.isArray(doc?.items)) throw new Error("このアプリで書き出した layout.svg を選んでください");
  return doc;
}

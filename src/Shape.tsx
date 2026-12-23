import type { Item } from "./model";

export default function Shape(p: { item: Item }) {
  const i = p.item; // ストアのプロキシなので変更は反映される
  const x = () => -i.w / 2, y = () => -i.h / 2;
  const line = "#93a7ae";
  if (i.kind === "round")
    return <ellipse rx={i.w / 2} ry={i.h / 2} fill={i.color || "#eef2f3"} stroke={line} stroke-width="1.2" />;
  if (i.kind === "seat")
    return <g stroke={line} stroke-width="1.2">
      {/* 背もたれ + 座面 */}
      <rect x={x() + i.w * 0.08} y={y()} width={i.w * 0.84} height={i.h * 0.2} rx={i.h * 0.09} fill="#b7c7cc" />
      <rect class="seat-face" x={x()} y={y() + i.h * 0.24} width={i.w} height={i.h * 0.76} rx={Math.min(i.w, i.h) * 0.22} fill={i.color || (i.name ? "#cfe9e4" : "#eef2f3")} />
    </g>;
  if (i.kind === "door")
    return <g transform={`scale(${i.flipX ? -1 : 1} ${i.flipY ? -1 : 1})`}>
      <rect x={x()} y={y()} width={i.w} height={i.h} fill="transparent" />
      {/* 下辺を壁の中心に合わせると開口になる */}
      <rect x={x()} y={i.h / 2 - 6} width={i.w} height="12" fill="#fff" />
      <path d={`M ${x()} ${i.h / 2} V ${y()} A ${i.w} ${i.h} 0 0 1 ${i.w / 2} ${i.h / 2}`} fill="none" stroke="#6f868e" stroke-width="1.5" />
    </g>;
  if (i.kind === "wall")
    return <rect x={x() - i.h / 2} y={y()} width={i.w + i.h} height={i.h} fill={i.color || "#667b83"} />;
  return <rect x={x()} y={y()} width={i.w} height={i.h} rx={i.kind === "desk" ? 4 : 2}
    fill={i.kind === "text" ? "transparent" : i.color || (i.kind === "desk" ? "#eef2f3" : "transparent")}
    stroke={i.kind === "text" ? "none" : line} stroke-width={i.kind === "area" ? 2 : 1.2} />;
}

import { For, onMount } from "solid-js";

type Section = { title: string; steps?: boolean; image?: [file: string, alt: string]; items: string[] };

// 1文ごとに改行する(\n は画面でも改行になる)
const sections = (mod: string): Section[] => [
  { title: "基本の流れ", steps: true, image: ["overview", "画面の見方。上がツールバー、左が部品の追加、中央が図、右が設定、下が表示の切替"], items: [
    "用紙サイズを決めます。\n何も選んでいないときに、右の欄で設定できます。",
    "間取り図があれば、下のバーの「背景」で読み込みます。\n濃さは右の欄の「下絵」で調整します。",
    "左の欄から、壁・ドア・部屋・机・座席を置きます。",
    "座席番号を振ります。\n名前は手で入力するか、名簿CSVで読み込みます。",
    "「ツール」の「重複チェック」で確認します。",
    "「ファイル」の「SVGで保存」で保存します。",
  ] },
  { title: "配置する", image: ["add", "部品を追加する左の欄"], items: [
    "左の欄のボタンを押すと、画面の中央に追加されます。",
    "座席をまとめて置くには、「行」と「列」を入力して「並べる」を押します。",
    "「スナップ」がオンなら、壁の端は近くの壁の端に吸い付きます。",
    "ドアは、下の辺を壁の中心に合わせて置きます。\n四角いハンドルを反対側へ引くと反転します。",
  ] },
  { title: "選択・移動・変形", image: ["handles", "選択した部屋。上の丸で回転、右下の四角でサイズ変更"], items: [
    "クリックで選択し、ドラッグで移動します。\nShift+クリックで複数選択できます。",
    "何もない所からドラッグすると、範囲選択になります。\n中心が枠内にあるものが選ばれます。",
    "1つだけ選んだときは、丸いハンドルで回転します。\n15°ずつ、Shiftを押すと1°ずつ回ります。",
    "四角いハンドルでサイズを変えます。\n壁は長さだけが変わります。",
    "複数選択すると、全体を囲む枠にハンドルが出ます。\n丸で全体を回転します。\n四角で全体を拡大・縮小します。縦横の比率と壁の厚みは変わりません。",
    "色・重なり順・複製・削除は、右の欄か右クリックで操作します。",
    "複製や貼り付けをした座席は、番号・名前・タグが空になります。\nただし、切り取った後の最初の貼り付けでは残ります。",
  ] },
  { title: "番号と名前", image: ["numbering", "座席番号をまとめて振る欄"], items: [
    "座席をダブルクリックすると、番号を編集できます。",
    "名前は、右の欄の「座る人」で編集します。\n名前だけの表示なら、座席のダブルクリックでも編集できます。",
    "文字の編集は、Enterで確定、Escで取り消します。",
    "番号をまとめて振るには、「ツール」の「座席番号をまとめて振る…」を使います。",
    "座席を選んでいれば、その席だけに振ります。\n選んでいなければ、全席に振ります。",
    "順番は、横方向・縦方向・蛇行から選べます。",
  ] },
  { title: "名簿CSV", items: [
    "1行に1席ずつ、次の形式で書きます。\nA-01,山田,開発;リーダー\n左から、座席番号・名前・タグです。",
    "タグは ; で区切ります。",
    "文字コードはUTF-8です。\n値の中にカンマは使えません。",
    "座席番号が同じ席に反映されるので、先に番号を振ってください。",
    "名前やタグが空の行は、その席の内容も空にします。",
  ] },
  { title: "検索と表示", image: ["search", "「山田」で検索し、ほかが薄く表示された画面"], items: [
    "右上の欄で、番号・名前・タグを検索できます。\n一致しないものは薄く表示されます。\n「×」かEscで解除します。",
    "ホイールで拡大・縮小します。\nShift+ホイールは横スクロールです。",
    "下のバーの%を押すと、100%に戻ります。",
    "画面を動かすには、Space+ドラッグか中ボタンドラッグを使います。\n下のバーの「移動」でも動かせます。",
    "「グリッド」は画面上の目安です。\n書き出したファイルには含まれません。",
    "「スナップ」がオンだと、10単位で位置がそろいます。",
    "右の欄は、右上の四角いアイコンで開閉します。",
    "下のバーで、座席の表示を選べます。\n番号だけか、名前だけを表示します。\n名字と名前を空白で区切ると、名字だけが出ます。\n長い名前は省略され、マウスを乗せると全体が出ます。\n画像の書き出しにも反映されます。",
  ] },
  { title: "保存と書き出し", image: ["file-menu", "ファイルメニュー"], items: [
    "作業内容は、このブラウザに自動保存されます。",
    "下絵が大きいと、自動保存できないことがあります。\n大事な内容は「SVGで保存」してください。",
    "後で編集できるのは、「SVGで保存」したファイルだけです。\n「ファイル」の「開く(SVG)…」で読み込みます。",
    "「座席情報だけのSVG」は、番号と名前を重ねて使う透過ファイルです。\n開き直すことはできません。",
    "PNG・JPG・PDFは、閲覧や印刷に使います。",
  ] },
  { title: "キー操作", items: [
    `元に戻す: ${mod}Z\nやり直す: ${mod}Shift+Z または Ctrl+Y`,
    `コピー: ${mod}C\n切り取り: ${mod}X\n貼り付け: ${mod}V\n複製: ${mod}D`,
    `すべて選択: ${mod}A\n選択解除: Esc\n削除: Delete または Backspace`,
    "移動: 矢印キー。Shiftを押すと10ずつ\n45°回転: R\n文字を編集: Enter",
    "選択モード: V\n移動モード: H",
    `前面へ: ${mod}]\n背面へ: ${mod}[\nShiftを足すと最前面・最背面`,
  ] },
];

export default function Manual(p: { mod: string; close: () => void }) {
  let dialog!: HTMLDialogElement;
  const heads: HTMLElement[] = [];
  const list = sections(p.mod);
  onMount(() => dialog.showModal());
  return (
    <dialog ref={dialog} class="manual" aria-labelledby="manual-title" onClose={() => p.close()}>
      <div class="manual-head">
        <h2 id="manual-title">使い方マニュアル</h2>
        <button aria-label="閉じる" title="閉じる (Esc)" onClick={() => dialog.close()}>×</button>
      </div>
      <div class="manual-main">
        <div class="manual-toc">
          <For each={list}>{(s, n) => <button onClick={() => heads[n()].scrollIntoView({ block: "start" })}>{s.title}</button>}</For>
        </div>
        <div class="manual-body">
          <For each={list}>{(s, n) => {
            const items = <For each={s.items}>{(t) => <li>{t}</li>}</For>;
            return <section ref={(el) => (heads[n()] = el)}>
              <h3>{s.title}</h3>
              {s.image && <img src={`${import.meta.env.BASE_URL}manual/${s.image[0]}.png`} alt={s.image[1]} />}
              {s.steps ? <ol>{items}</ol> : <ul>{items}</ul>}
            </section>;
          }}</For>
        </div>
      </div>
    </dialog>
  );
}

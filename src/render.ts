// Text with $inline$, $$display$$ maths, ```code``` blocks and **bold** -> safe HTML.
import katex from "katex";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Seg = { kind: "text" | "math" | "display" | "code"; body: string };

export function segments(src: string): Seg[] {
  const out: Seg[] = [];
  const re = /```[a-zA-Z0-9]*\n?([\s\S]*?)```|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|(?<!\\)\$((?:\\\$|[^$])+?)\$|\\\(([\s\S]+?)\\\)/g;
  let last = 0;
  for (const m of src.matchAll(re)) {
    if (m.index! > last) out.push({ kind: "text", body: src.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ kind: "code", body: m[1] });
    else if (m[2] !== undefined || m[3] !== undefined) out.push({ kind: "display", body: (m[2] ?? m[3])! });
    else out.push({ kind: "math", body: (m[4] ?? m[5])! });
    last = m.index! + m[0].length;
  }
  if (last < src.length) out.push({ kind: "text", body: src.slice(last) });
  return out;
}

function text(s: string) {
  return esc(s.replace(/\\\$/g, "$"))
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\n/g, "<br/>");
}

export function renderRich(src: string): string {
  return segments(src)
    .map((s) => {
      if (s.kind === "text") return text(s.body);
      if (s.kind === "code") return `<pre><code>${esc(s.body.replace(/\n$/, ""))}</code></pre>`;
      return katex.renderToString(s.body, { displayMode: s.kind === "display", throwOnError: false, trust: false });
    })
    .join("");
}

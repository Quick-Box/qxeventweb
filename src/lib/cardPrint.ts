import type { CardLine, CardReadout } from "~/lib/card";
import { escapeHtml } from "~/lib/resultsPrint";

export type CardPrint = {
  title: string;
  className?: string;
  siid: number;
  readout: CardReadout;
  /** Text in the bottom line, e.g. when it was printed. */
  footer?: string;
};

// Laid out for an 80mm receipt printer, 70mm wide with the margins. The page size is left to the printer,
// CSS cannot set the width alone and a fixed height would cut the roll wrong.
const STYLE = `
  @page { margin: 3mm 4mm; }
  * { box-sizing: border-box; }
  body { margin: 0; max-width: 62mm; font-family: system-ui, sans-serif; font-size: 9pt; color: #000; }
  h1 { font-size: 12pt; overflow-wrap: anywhere; margin: 0 0 2mm; }
  .info { display: flex; flex-wrap: wrap; gap: 0.5mm 4mm; margin-bottom: 2mm; }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th, td { padding: 0.4mm 0 0.4mm 1mm; text-align: right; white-space: nowrap; }
  th:first-child, td:first-child { text-align: left; padding-left: 0; }
  th.pos { width: 5mm; }
  th.code { width: 9mm; }
  th { border-bottom: 0.75pt solid #000; font-size: 9pt; }
  tr { break-inside: avoid; }
  tr.finish td { border-top: 0.75pt solid #000; font-weight: bold; }
  tr.missing td { font-weight: bold; }
  tr.extra td { font-style: italic; }
  footer { margin-top: 3mm; font-size: 8pt; }
`;

function lineRow(line: CardLine): string {
  const cls = line.finish ? "finish" : line.missing && !line.outOfOrder ? "missing" : line.extra ? "extra" : "";
  // The finish has no code, its label spans the column so it doesn't widen the narrow one of the numbers.
  const label = line.finish
    ? `<td colspan="2">${escapeHtml(line.label)}</td>`
    : `<td>${escapeHtml(line.label)}</td><td>${line.code ?? ""}</td>`;
  const cells = [line.outOfOrder ? "not working" : line.missing ? "missing" : line.time ?? "—", line.elapsed ?? "", line.split ?? ""];
  return `
      <tr${cls ? ` class="${cls}"` : ""}>${label}${cells.map(cell => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`;
}

/** Standalone HTML document of the card readout for printing. */
export function cardPrintHtml(print: CardPrint): string {
  const { readout } = print;
  const info: [string, string | undefined][] = [
    ["Class", print.className],
    ["SI", String(print.siid)],
    ["Check", readout.check ?? "—"],
    ["Start", readout.start ?? "—"],
    ["Status", readout.courseOk === undefined ? undefined : readout.courseOk ? "OK" : "MP"],
  ];
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(print.title)}</title>
  <style>${STYLE}</style>
</head>
<body>
  <h1>${escapeHtml(print.title)}</h1>
  <div class="info">${info.filter(([, value]) => value).map(([label, value]) => `<span>${label} <b>${escapeHtml(value ?? "")}</b></span>`).join("")}</div>
  <table>
    <thead><tr><th class="pos">#</th><th class="code">Code</th><th>Time</th><th>Elapsed</th><th>Split</th></tr></thead>
    <tbody>${readout.lines.map(lineRow).join("")}
    </tbody>
  </table>
  ${print.footer ? `<footer>${escapeHtml(print.footer)}</footer>` : ""}
</body>
</html>`;
}

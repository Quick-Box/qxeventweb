import { describe, expect, it } from "vitest";
import { cardPrintHtml } from "./cardPrint";

describe("cardPrintHtml", () => {
  const html = cardPrintHtml({
    title: "Card – <Novák> Jan",
    className: "H21",
    siid: 123,
    readout: {
      start: "10:00:00",
      courseOk: false,
      lines: [
        { label: "1", code: 31, time: "10:01:00", elapsed: "1:00", split: "1:00" },
        { label: "2", code: 32, missing: true },
        { label: "3", code: 33, missing: true, outOfOrder: true },
        { label: "", code: 99, time: "10:03:00", elapsed: "3:00", extra: true },
        { label: "Finish", time: "10:05:00", elapsed: "5:00", split: "4:00", finish: true },
      ],
    },
  });

  it("prints the escaped title and the card info", () => {
    expect(html).toContain("<h1>Card – &lt;Novák&gt; Jan</h1>");
    for (const item of ["Class <b>H21</b>", "SI <b>123</b>", "Check <b>—</b>", "Start <b>10:00:00</b>", "Status <b>MP</b>"]) {
      expect(html).toContain(item);
    }
  });

  it("prints the punches with the missing and extra ones marked", () => {
    expect(html).toContain("<tr><td>1</td><td>31</td><td>10:01:00</td><td>1:00</td><td>1:00</td></tr>");
    expect(html).toContain(`<tr class="missing"><td>2</td><td>32</td><td>missing</td><td></td><td></td></tr>`);
    expect(html).toContain("<tr><td>3</td><td>33</td><td>not working</td>");
    expect(html).toContain(`<tr class="extra"><td></td><td>99</td>`);
    expect(html).toContain(`<tr class="finish"><td colspan="2">Finish</td><td>10:05:00</td>`);
  });

  it("leaves out the status of an unchecked card", () => {
    expect(cardPrintHtml({ title: "Card", siid: 1, readout: { lines: [] } })).not.toContain("Status");
  });
});

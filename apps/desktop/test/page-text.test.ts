import { screenLimits } from "@venom/contracts";
import { describe, expect, it } from "vitest";
import { pageAddress, pageRead, privateHost, unreadPage } from "../src/main/page-text.ts";

const page = (text: string, links: { words: string; address: string }[] = []) => pageRead("https://shop.example/contact", { title: " Contact  us ", text, links }, 2000);

describe("reading a web page", () => {
  it("knows an address from the name of a file", () => {
    expect(["https://rdb.rw/contact", "www.rdb.rw", "report.pdf", "rdb.rw", "file:///c:/secret.txt", "javascript:alert(1)"].map(pageAddress)).toEqual(["https://rdb.rw/contact", "https://www.rdb.rw/", null, null, null, null]);
  });

  it("never reads this computer itself", () => {
    expect(["http://localhost:4100/", "http://127.0.0.1/", "http://[::1]:4200/", "http://0.0.0.0/", "http://2130706433/", "http://169.254.169.254/"].every(privateHost)).toBe(true);
    expect(["https://rdb.rw/", "http://10.0.0.5/", "data:text/plain,hi"].some(privateHost)).toBe(false);
  });

  it("gives the words first, then each link once with where it really goes", () => {
    const read = page("Open  Monday \n\n\n\n to Friday", [
      { words: "Hours\n here", address: "https://duckduckgo.com/l/?uddg=https%3A%2F%2Frdb.rw%2Fhours" },
      { words: "Again", address: "https://rdb.rw/hours" },
      { words: "", address: "https://rdb.rw/empty" },
      { words: "Mail", address: "mailto:info@rdb.rw" },
    ]);
    expect(read).toMatchObject({ kind: "read", summary: 'Read the web page "Contact us" at https://shop.example/contact.', reading: { cut: false, text: "Contact us\n\nOpen Monday\n\nto Friday\n\nLinks on this page:\n- Hours here: https://rdb.rw/hours" } });
  });

  it("cuts a long page and says so, but keeps its links", () => {
    const read = page("word ".repeat(2000), [{ words: "Next", address: "https://shop.example/2" }]);
    expect(read.kind === "read" && [read.reading.cut, read.reading.text.length <= 2000, read.reading.text.endsWith("- Next: https://shop.example/2")]).toEqual([true, true, true]);
  });

  it("says why it could not read and what to do instead", () => {
    const told = unreadPage(`https://rdb.rw/${"x".repeat(900)}`, "it showed no text");
    expect(told.kind === "unread" && told.detail.length <= screenLimits.detail).toBe(true);
    expect(unreadPage("https://rdb.rw/", "it showed no text")).toEqual({ kind: "unread", detail: "I could not read https://rdb.rw/ directly: it showed no text. Open it in the browser on the screen instead." });
  });
});

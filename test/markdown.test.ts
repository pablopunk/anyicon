import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "../web/markdown";

const html = (text: string, streaming = false) => renderToStaticMarkup(createElement(Markdown, { text, streaming }));

describe("markdown", () => {
  it("renders the AI's usual markdown", () => {
    expect(html("Made it **four times** denser, with *smoother* `curves`.")).toBe(
      '<div class="markdown"><p>Made it <strong>four times</strong> denser, with <em>smoother</em> <code>curves</code>.</p></div>',
    );
    expect(html("Changes:\n\n- teal center\n- pink ring")).toContain("<ul><li>teal center</li><li>pink ring</li></ul>");
    expect(html("1. one\n2. two")).toContain("<ol><li>one</li><li>two</li></ol>");
  });

  it("renders only finished paragraphs while streaming", () => {
    const out = html("Done with **the ring**.\n\nNow the **cen", true);
    expect(out).toContain("<strong>the ring</strong>");
    expect(out).toContain('<p class="writing">Now the **cen</p>');
  });

  it("never passes markup or unsafe links through", () => {
    expect(html("<img src=x onerror=alert(1)>")).toContain("&lt;img");
    expect(html("[click](javascript:alert(1))")).not.toContain("href");
    expect(html("[docs](https://example.com)")).toContain('href="https://example.com"');
  });
});

/**
 * The little markdown the AI writes: paragraphs, headings, lists, **bold**, *italic*, `code` and links. Built as
 * React elements, never as HTML, so model text can't inject markup. While streaming, only finished paragraphs render;
 * the one still being written stays plain text, so markers never flash half-parsed.
 */
import { Fragment, type ReactNode } from "react";

const INLINE = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("**") || part.startsWith("__")) return <strong key={i}>{inline(part.slice(2, -2))}</strong>;
    if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith("[")) {
      const [, label, href] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part)!;
      const safe = /^https?:\/\//.test(href!);
      return safe ? (
        <a key={i} href={href} target="_blank" rel="noreferrer">
          {inline(label!)}
        </a>
      ) : (
        label
      );
    }
    return <em key={i}>{inline(part.slice(1, -1))}</em>;
  });
}

const ITEM = /^\s*(?:[-*•]|\d+[.)])\s+/;

function block(text: string, key: number): ReactNode {
  const lines = text.split("\n");
  const heading = /^(#{1,6})\s+(.*)$/.exec(lines[0]!);
  if (heading && lines.length === 1) return <h4 key={key}>{inline(heading[2]!)}</h4>;
  if (lines.every((line) => ITEM.test(line))) {
    const List = /^\s*\d/.test(lines[0]!) ? "ol" : "ul";
    return (
      <List key={key}>
        {lines.map((line, i) => (
          <li key={i}>{inline(line.replace(ITEM, ""))}</li>
        ))}
      </List>
    );
  }
  return (
    <p key={key}>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {inline(line)}
        </Fragment>
      ))}
    </p>
  );
}

export function Markdown({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const blocks = text.split(/\n{2,}/);
  const open = streaming ? blocks.pop() : undefined;
  return (
    <div className="markdown">
      {blocks.filter((b) => b.trim()).map((b, i) => block(b.trim(), i))}
      {open?.trim() && <p className="writing">{open}</p>}
    </div>
  );
}

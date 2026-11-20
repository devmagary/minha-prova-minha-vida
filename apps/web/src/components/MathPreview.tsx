"use client";

import React, { useMemo } from "react";
import katex from "katex";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function MathPreview({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  const html = useMemo(() => {
    const src = text || "";
    const pattern = /(\$\$[\s\S]+?\$\$|\$[^$\n]+\$)/g;
    let out = "";
    let last = 0;
    for (const match of src.matchAll(pattern)) {
      const idx = match.index ?? 0;
      if (idx > last) {
        out += escapeHtml(src.slice(last, idx));
      }
      const token = match[0];
      const isDisplay = token.startsWith("$$");
      const expr = isDisplay ? token.slice(2, -2) : token.slice(1, -1);
      try {
        out += katex.renderToString(expr.trim(), {
          displayMode: isDisplay,
          throwOnError: false,
        });
      } catch {
        out += escapeHtml(token);
      }
      last = idx + token.length;
    }
    if (last < src.length) {
      out += escapeHtml(src.slice(last));
    }
    return out.replace(/\n/g, "<br/>");
  }, [text]);

  return (
    <span
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

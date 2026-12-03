from __future__ import annotations

import base64
import os
import re
import uuid
from typing import Any


def escape_typst_text(text: str) -> str:
    """Escapa caracteres especiais da marcacao Typst fora do modo matematico."""
    replacements = {
        "\\": "\\\\",
        "/": "\\/",
        "#": "\\#",
        "$": "\\$",
        "*": "\\*",
        "_": "\\_",
        "[": "\\[",
        "]": "\\]",
        "<": "\\<",
        ">": "\\>",
        "@": "\\@",
        "`": "\\`",
    }
    out: list[str] = []
    for ch in text:
        out.append(replacements.get(ch, ch))
    return "".join(out)


def _extract_braced(expr: str, start: int) -> tuple[str, int]:
    """Extrai conteudo entre chaves balanceadas {...} iniciando em start."""
    if start >= len(expr) or expr[start] != "{":
        return "", start
    depth = 0
    buf: list[str] = []
    i = start
    while i < len(expr):
        ch = expr[i]
        if ch == "{":
            if depth > 0:
                buf.append(ch)
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return "".join(buf), i + 1
            buf.append(ch)
        else:
            buf.append(ch)
        i += 1
    return "".join(buf), len(expr)


def latex_to_typst_math(latex: str) -> str:
    """Converte expressoes LaTeX comuns (frac, sqrt, operadores, gregas) para sintaxe matematica Typst."""
    s = latex.strip()
    if not s:
        return ""

    # \frac{a}{b} e \dfrac{a}{b}
    for cmd in ("\\dfrac", "\\tfrac", "\\frac"):
        while cmd in s:
            idx = s.find(cmd)
            pos = idx + len(cmd)
            while pos < len(s) and s[pos].isspace():
                pos += 1
            num, pos = _extract_braced(s, pos)
            while pos < len(s) and s[pos].isspace():
                pos += 1
            den, pos = _extract_braced(s, pos)
            if num or den:
                rep = f"frac({latex_to_typst_math(num)}, {latex_to_typst_math(den)})"
                s = s[:idx] + rep + s[pos:]
            else:
                break

    # \sqrt[n]{x} e \sqrt{x}
    while "\\sqrt" in s:
        idx = s.find("\\sqrt")
        pos = idx + len("\\sqrt")
        while pos < len(s) and s[pos].isspace():
            pos += 1
        root_deg = None
        if pos < len(s) and s[pos] == "[":
            end_b = s.find("]", pos)
            if end_b != -1:
                root_deg = s[pos + 1:end_b]
                pos = end_b + 1
        while pos < len(s) and s[pos].isspace():
            pos += 1
        radicand, pos = _extract_braced(s, pos)
        if root_deg:
            rep = f"root({latex_to_typst_math(root_deg)}, {latex_to_typst_math(radicand)})"
        else:
            rep = f"sqrt({latex_to_typst_math(radicand)})"
        s = s[:idx] + rep + s[pos:]

    # \text{...} -> "..."
    while "\\text{" in s:
        idx = s.find("\\text{")
        inner, end_pos = _extract_braced(s, idx + len("\\text"))
        s = s[:idx] + f'"{inner}"' + s[end_pos:]

    # \begin{pmatrix}...\end{pmatrix} e \begin{bmatrix}...\end{bmatrix} -> mat(delim: ..., ...)
    for env_name, delim in (("pmatrix", "("), ("bmatrix", "[")):
        open_tag = f"\\begin{{{env_name}}}"
        close_tag = f"\\end{{{env_name}}}"
        while open_tag in s and close_tag in s:
            start_idx = s.find(open_tag)
            end_idx = s.find(close_tag, start_idx + len(open_tag))
            if end_idx < 0:
                break
            body = s[start_idx + len(open_tag) : end_idx].strip()
            rows = [r.strip() for r in body.split("\\\\") if r.strip()]
            typst_rows = []
            for r in rows:
                cols = [latex_to_typst_math(c.strip()) for c in r.split("&")]
                typst_rows.append(", ".join(cols))
            rep = f'mat(delim: "{delim}", {"; ".join(typst_rows)})'
            s = s[:start_idx] + rep + s[end_idx + len(close_tag) :]

    # Subscritos/sobrescritos com chaves ^{...} e _{...}
    s = re.sub(r"\^\{([^{}]+)\}", r"^(\1)", s)
    s = re.sub(r"_\{([^{}]+)\}", r"_(\1)", s)

    symbol_map = {
        "\\left(": "(",
        "\\right)": ")",
        "\\left[": "[",
        "\\right]": "]",
        "\\left\\{": "{",
        "\\right\\}": "}",
        "\\cdot": "dot.op",
        "\\times": "times",
        "\\div": "div",
        "\\pm": "plus.minus",
        "\\mp": "minus.plus",
        "\\leq": "<=",
        "\\le": "<=",
        "\\geq": ">=",
        "\\ge": ">=",
        "\\neq": "!=",
        "\\ne": "!=",
        "\\approx": "approx",
        "\\equiv": "equiv",
        "\\infty": "infinity",
        "\\sum": "sum",
        "\\prod": "product",
        "\\int": "integral",
        "\\rightarrow": "arrow.r",
        "\\to": "arrow.r",
        "\\Rightarrow": "arrow.r.double",
        "\\alpha": "alpha",
        "\\beta": "beta",
        "\\gamma": "gamma",
        "\\delta": "delta",
        "\\Delta": "Delta",
        "\\theta": "theta",
        "\\lambda": "lambda",
        "\\mu": "mu",
        "\\pi": "pi",
        "\\sigma": "sigma",
        "\\Sigma": "Sigma",
        "\\omega": "omega",
        "\\Omega": "Omega",
        "\\sin": "sin",
        "\\cos": "cos",
        "\\tan": "tan",
        "\\log": "log",
        "\\ln": "ln",
        "\\lim": "lim",
        "\\degree": "degree",
        "\\circ": "degree",
        "\\triangle": "triangle",
        "\\in": "in",
        "\\notin": "in.not",
        "\\subset": "subset",
        "\\cup": "union",
        "\\cap": "sect",
        "\\forall": "forall",
        "\\exists": "exists",
    }
    for k, v in symbol_map.items():
        s = s.replace(k, v)

    # Remover delimitadores restantes sem barra e comandos LaTeX desconhecidos
    s = s.replace("{", "(").replace("}", ")")
    s = re.sub(r"\\([a-zA-Z]+)", r"\1", s)
    s = re.sub(r"\^([a-zA-Z]+)", r"^(\1)", s)
    return s


def inline_text_with_math_to_typst(text: str) -> str:
    """Converte texto puro contendo trechos $...$ ou $$...$$ para markup Typst."""
    if not text:
        return ""
    pattern = re.compile(r"(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)")
    out: list[str] = []
    last = 0
    for m in pattern.finditer(text):
        if m.start() > last:
            out.append(escape_typst_text(text[last:m.start()]))
        token = m.group(0)
        if token.startswith("$$"):
            inner = latex_to_typst_math(token[2:-2])
            out.append(f"$ {inner} $")
        else:
            inner = latex_to_typst_math(token[1:-1])
            out.append(f"${inner}$")
        last = m.end()
    if last < len(text):
        out.append(escape_typst_text(text[last:]))
    return "".join(out)


def _save_data_uri_image(src: str, assets_dir: str) -> str | None:
    if src.startswith("data:image/"):
        header, _, b64 = src.partition(",")
        ext = "png"
        if "jpeg" in header or "jpg" in header:
            ext = "jpg"
        elif "svg" in header:
            ext = "svg"
        elif "webp" in header:
            ext = "webp"
        filename = f"img_{uuid.uuid4().hex[:10]}.{ext}"
        path = os.path.join(assets_dir, filename)
        with open(path, "wb") as f:
            f.write(base64.b64decode(b64))
        return filename
    return None


def _render_tiptap_inline(nodes: list[dict[str, Any]], assets_dir: str) -> str:
    parts: list[str] = []
    for node in nodes:
        ntype = node.get("type")
        if ntype == "text":
            txt = inline_text_with_math_to_typst(str(node.get("text") or ""))
            marks = {m.get("type") for m in (node.get("marks") or []) if isinstance(m, dict)}
            if "code" in marks:
                raw_txt = str(node.get("text") or "").replace("`", "")
                txt = f"`{raw_txt}`"
            else:
                if "bold" in marks:
                    txt = f"#strong[{txt}]"
                if "italic" in marks:
                    txt = f"#emph[{txt}]"
                if "underline" in marks:
                    txt = f"#underline[{txt}]"
                if "strike" in marks:
                    txt = f"#strike[{txt}]"
            parts.append(txt)
        elif ntype == "hardBreak":
            parts.append("\\\n")
        elif ntype in ("mathInline", "inlineMath"):
            latex = str((node.get("attrs") or {}).get("latex") or "")
            parts.append(f"${latex_to_typst_math(latex)}$")
        elif ntype == "image":
            attrs = node.get("attrs") or {}
            src = str(attrs.get("src") or "")
            saved = _save_data_uri_image(src, assets_dir)
            if saved:
                width = attrs.get("width")
                width_arg = f", width: {int(width)}pt" if str(width).isdigit() else ", width: 70%"
                parts.append(f'\n#align(center)[#image("{saved}"{width_arg})]\n')
    return "".join(parts)


def tiptap_or_text_to_typst(
    doc: dict[str, Any] | None,
    fallback_text: str,
    assets_dir: str,
) -> str:
    """Converte TipTap JSON ou fallback_text em blocos Typst prontos."""
    if not doc or not isinstance(doc.get("content"), list) or len(doc["content"]) == 0:
        paragraphs = [p for p in (fallback_text or "").splitlines()]
        if not paragraphs:
            return ""
        return "\n\n".join(inline_text_with_math_to_typst(p) for p in paragraphs)

    blocks: list[str] = []
    for node in doc["content"]:
        ntype = node.get("type")
        children = node.get("content") or []
        if ntype in ("paragraph", "heading"):
            rendered = _render_tiptap_inline(children, assets_dir)
            if ntype == "heading":
                blocks.append(f"#strong[{rendered}]")
            else:
                blocks.append(rendered)
        elif ntype == "bulletList":
            items: list[str] = []
            for li in children:
                li_blocks = tiptap_or_text_to_typst({"type": "doc", "content": li.get("content") or []}, "", assets_dir)
                items.append(f"- {li_blocks}")
            blocks.append("\n".join(items))
        elif ntype == "orderedList":
            items = []
            for li in children:
                li_blocks = tiptap_or_text_to_typst({"type": "doc", "content": li.get("content") or []}, "", assets_dir)
                items.append(f"+ {li_blocks}")
            blocks.append("\n".join(items))
        elif ntype in ("mathBlock", "blockMath"):
            latex = str((node.get("attrs") or {}).get("latex") or "")
            blocks.append(f"$ {latex_to_typst_math(latex)} $")
        elif ntype == "image":
            attrs = node.get("attrs") or {}
            src = str(attrs.get("src") or "")
            saved = _save_data_uri_image(src, assets_dir)
            if saved:
                width = attrs.get("width")
                width_arg = f", width: {int(width)}pt" if str(width).isdigit() else ", width: 75%"
                blocks.append(f'#align(center)[#image("{saved}"{width_arg})]')

    rendered = "\n\n".join(b for b in blocks if b != "")
    if not rendered and fallback_text:
        return inline_text_with_math_to_typst(fallback_text)
    return rendered

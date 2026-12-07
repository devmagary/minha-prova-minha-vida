use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::OnceLock;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use regex::Regex;
use serde_json::Value;

static ASSET_SEQ: AtomicUsize = AtomicUsize::new(1);

pub fn escape_typst_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 8);
    for ch in text.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '/' => out.push_str("\\/"),
            '#' => out.push_str("\\#"),
            '$' => out.push_str("\\$"),
            '*' => out.push_str("\\*"),
            '_' => out.push_str("\\_"),
            '[' => out.push_str("\\["),
            ']' => out.push_str("\\]"),
            '<' => out.push_str("\\<"),
            '>' => out.push_str("\\>"),
            '@' => out.push_str("\\@"),
            '`' => out.push_str("\\`"),
            _ => out.push(ch),
        }
    }
    out
}

fn extract_braced(expr: &str, start: usize) -> (String, usize) {
    let bytes = expr.as_bytes();
    if start >= bytes.len() || bytes[start] != b'{' {
        return (String::new(), start);
    }
    let mut depth = 0i32;
    let mut buf = String::new();
    let mut i = start;
    for (offset, ch) in expr[start..].char_indices() {
        let abs_i = start + offset;
        if ch == '{' {
            if depth > 0 {
                buf.push(ch);
            }
            depth += 1;
        } else if ch == '}' {
            depth -= 1;
            if depth == 0 {
                return (buf, abs_i + 1);
            }
            buf.push(ch);
        } else {
            buf.push(ch);
        }
        i = abs_i + ch.len_utf8();
    }
    (buf, i.max(expr.len()))
}

fn skip_ws(s: &str, mut pos: usize) -> usize {
    while pos < s.len() {
        if let Some(ch) = s[pos..].chars().next() {
            if ch.is_whitespace() {
                pos += ch.len_utf8();
                continue;
            }
        }
        break;
    }
    pos
}

pub fn latex_to_typst_math(latex: &str) -> String {
    let mut s = latex.trim().to_string();
    if s.is_empty() {
        return String::new();
    }

    // \frac{a}{b}, \dfrac{a}{b}, \tfrac{a}{b}
    for cmd in ["\\dfrac", "\\tfrac", "\\frac"] {
        while let Some(idx) = s.find(cmd) {
            let mut pos = skip_ws(&s, idx + cmd.len());
            let (num, after_num) = extract_braced(&s, pos);
            pos = skip_ws(&s, after_num);
            let (den, after_den) = extract_braced(&s, pos);
            if !num.is_empty() || !den.is_empty() {
                let rep = format!(
                    "frac({}, {})",
                    latex_to_typst_math(&num),
                    latex_to_typst_math(&den)
                );
                s.replace_range(idx..after_den, &rep);
            } else {
                break;
            }
        }
    }

    // \sqrt[n]{x} and \sqrt{x}
    while let Some(idx) = s.find("\\sqrt") {
        let mut pos = skip_ws(&s, idx + "\\sqrt".len());
        let mut root_deg: Option<String> = None;
        if s[pos..].starts_with('[') {
            if let Some(rel_end) = s[pos..].find(']') {
                root_deg = Some(s[pos + 1..pos + rel_end].to_string());
                pos = pos + rel_end + 1;
            }
        }
        pos = skip_ws(&s, pos);
        let (radicand, after_rad) = extract_braced(&s, pos);
        if radicand.is_empty() && after_rad == pos {
            break;
        }
        let rep = match root_deg {
            Some(deg) => format!(
                "root({}, {})",
                latex_to_typst_math(&deg),
                latex_to_typst_math(&radicand)
            ),
            None => format!("sqrt({})", latex_to_typst_math(&radicand)),
        };
        s.replace_range(idx..after_rad, &rep);
    }

    // \text{...} -> "..."
    while let Some(idx) = s.find("\\text{") {
        let (inner, end_pos) = extract_braced(&s, idx + "\\text".len());
        let rep = format!("\"{}\"", inner.replace('"', "\\\""));
        s.replace_range(idx..end_pos, &rep);
    }

    // \begin{pmatrix}...\end{pmatrix} and \begin{bmatrix}...\end{bmatrix}
    for (env_name, delim) in [("pmatrix", "("), ("bmatrix", "[")] {
        let open_tag = format!("\\begin{{{env_name}}}");
        let close_tag = format!("\\end{{{env_name}}}");
        while let Some(start_idx) = s.find(&open_tag) {
            let search_from = start_idx + open_tag.len();
            let Some(rel_end) = s[search_from..].find(&close_tag) else {
                break;
            };
            let end_idx = search_from + rel_end;
            let body = s[search_from..end_idx].trim();
            let mut typst_rows: Vec<String> = Vec::new();
            for row in body.split("\\\\") {
                let row = row.trim();
                if row.is_empty() {
                    continue;
                }
                let cols: Vec<String> = row
                    .split('&')
                    .map(|c| latex_to_typst_math(c.trim()))
                    .collect();
                typst_rows.push(cols.join(", "));
            }
            let rep = format!("mat(delim: \"{delim}\", {})", typst_rows.join("; "));
            s.replace_range(start_idx..(end_idx + close_tag.len()), &rep);
        }
    }

    static RE_SUP_BRACE: OnceLock<Regex> = OnceLock::new();
    static RE_SUB_BRACE: OnceLock<Regex> = OnceLock::new();
    static RE_CMD: OnceLock<Regex> = OnceLock::new();
    static RE_SUP_ALPHA: OnceLock<Regex> = OnceLock::new();

    let re_sup = RE_SUP_BRACE.get_or_init(|| Regex::new(r"\^\{([^{}]+)\}").unwrap());
    let re_sub = RE_SUB_BRACE.get_or_init(|| Regex::new(r"_\{([^{}]+)\}").unwrap());
    let re_cmd = RE_CMD.get_or_init(|| Regex::new(r"\\([a-zA-Z]+)").unwrap());
    let re_sup_alpha = RE_SUP_ALPHA.get_or_init(|| Regex::new(r"\^([a-zA-Z]+)").unwrap());

    s = re_sup.replace_all(&s, "^($1)").into_owned();
    s = re_sub.replace_all(&s, "_($1)").into_owned();

    let symbol_map = [
        ("\\left(", "("),
        ("\\right)", ")"),
        ("\\left[", "["),
        ("\\right]", "]"),
        ("\\left\\{", "{"),
        ("\\right\\}", "}"),
        ("\\cdot", "dot.op"),
        ("\\times", "times"),
        ("\\div", "div"),
        ("\\pm", "plus.minus"),
        ("\\mp", "minus.plus"),
        ("\\leq", "<="),
        ("\\le", "<="),
        ("\\geq", ">="),
        ("\\ge", ">="),
        ("\\neq", "!="),
        ("\\ne", "!="),
        ("\\approx", "approx"),
        ("\\equiv", "equiv"),
        ("\\infty", "infinity"),
        ("\\sum", "sum"),
        ("\\prod", "product"),
        ("\\int", "integral"),
        ("\\rightarrow", "arrow.r"),
        ("\\to", "arrow.r"),
        ("\\Rightarrow", "arrow.r.double"),
        ("\\alpha", "alpha"),
        ("\\beta", "beta"),
        ("\\gamma", "gamma"),
        ("\\delta", "delta"),
        ("\\Delta", "Delta"),
        ("\\theta", "theta"),
        ("\\lambda", "lambda"),
        ("\\mu", "mu"),
        ("\\pi", "pi"),
        ("\\sigma", "sigma"),
        ("\\Sigma", "Sigma"),
        ("\\omega", "omega"),
        ("\\Omega", "Omega"),
        ("\\sin", "sin"),
        ("\\cos", "cos"),
        ("\\tan", "tan"),
        ("\\log", "log"),
        ("\\ln", "ln"),
        ("\\lim", "lim"),
        ("\\degree", "degree"),
        ("\\circ", "degree"),
        ("\\triangle", "triangle"),
        ("\\in", "in"),
        ("\\notin", "in.not"),
        ("\\subset", "subset"),
        ("\\cup", "union"),
        ("\\cap", "sect"),
        ("\\forall", "forall"),
        ("\\exists", "exists"),
    ];
    for (k, v) in symbol_map {
        if s.contains(k) {
            s = s.replace(k, v);
        }
    }

    s = s.replace('{', "(").replace('}', ")");
    s = re_cmd.replace_all(&s, "$1").into_owned();
    s = re_sup_alpha.replace_all(&s, "^($1)").into_owned();
    s
}

pub fn inline_text_with_math_to_typst(text: &str) -> String {
    if text.is_empty() {
        return String::new();
    }
    static RE_MATH: OnceLock<Regex> = OnceLock::new();
    let pattern = RE_MATH.get_or_init(|| Regex::new(r"(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)").unwrap());

    let mut out = String::new();
    let mut last = 0usize;
    for m in pattern.find_iter(text) {
        if m.start() > last {
            out.push_str(&escape_typst_text(&text[last..m.start()]));
        }
        let token = m.as_str();
        if token.starts_with("$$") && token.len() >= 4 {
            let inner = latex_to_typst_math(&token[2..token.len() - 2]);
            out.push_str(&format!("$ {inner} $"));
        } else if token.len() >= 2 {
            let inner = latex_to_typst_math(&token[1..token.len() - 1]);
            out.push_str(&format!("${inner}$"));
        }
        last = m.end();
    }
    if last < text.len() {
        out.push_str(&escape_typst_text(&text[last..]));
    }
    out
}

pub fn save_data_uri_image(src: &str, assets: &mut HashMap<String, Vec<u8>>) -> Option<String> {
    if !src.starts_with("data:image/") {
        return None;
    }
    let (header, b64) = src.split_once(',')?;
    let ext = if header.contains("jpeg") || header.contains("jpg") {
        "jpg"
    } else if header.contains("svg") {
        "svg"
    } else if header.contains("webp") {
        "webp"
    } else {
        "png"
    };
    let clean_b64: String = b64.chars().filter(|c| !c.is_whitespace()).collect();
    let bytes = STANDARD.decode(clean_b64).ok()?;
    let seq = ASSET_SEQ.fetch_add(1, Ordering::Relaxed);
    let filename = format!("img_{seq}.{ext}");
    assets.insert(filename.clone(), bytes);
    Some(filename)
}

fn render_tiptap_inline(nodes: &[Value], assets: &mut HashMap<String, Vec<u8>>) -> String {
    let mut parts = Vec::new();
    for node in nodes {
        let ntype = node.get("type").and_then(Value::as_str).unwrap_or("");
        match ntype {
            "text" => {
                let raw_text = node.get("text").and_then(Value::as_str).unwrap_or("");
                let mut txt = inline_text_with_math_to_typst(raw_text);
                let mut marks: HashSet<&str> = HashSet::new();
                if let Some(arr) = node.get("marks").and_then(Value::as_array) {
                    for m in arr {
                        if let Some(t) = m.get("type").and_then(Value::as_str) {
                            marks.insert(t);
                        }
                    }
                }
                if marks.contains("code") {
                    txt = format!("`{}`", raw_text.replace('`', ""));
                } else {
                    if marks.contains("bold") {
                        txt = format!("#strong[{txt}]");
                    }
                    if marks.contains("italic") {
                        txt = format!("#emph[{txt}]");
                    }
                    if marks.contains("underline") {
                        txt = format!("#underline[{txt}]");
                    }
                    if marks.contains("strike") {
                        txt = format!("#strike[{txt}]");
                    }
                }
                parts.push(txt);
            }
            "hardBreak" => parts.push("\\\n".to_string()),
            "mathInline" | "inlineMath" => {
                let latex = node
                    .get("attrs")
                    .and_then(|a| a.get("latex"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                parts.push(format!("${}$", latex_to_typst_math(latex)));
            }
            "image" => {
                let attrs = node.get("attrs").cloned().unwrap_or(Value::Null);
                let src = attrs.get("src").and_then(Value::as_str).unwrap_or("");
                if let Some(saved) = save_data_uri_image(src, assets) {
                    let width_arg = match attrs.get("width") {
                        Some(Value::Number(n)) if n.as_u64().is_some() => {
                            format!(", width: {}pt", n.as_u64().unwrap())
                        }
                        Some(Value::String(s)) if s.parse::<u64>().is_ok() => {
                            format!(", width: {}pt", s)
                        }
                        _ => ", width: 70%".to_string(),
                    };
                    parts.push(format!(
                        "\n#align(center)[#image(\"{saved}\"{width_arg})]\n"
                    ));
                }
            }
            _ => {}
        }
    }
    parts.join("")
}

pub fn tiptap_or_text_to_typst(
    doc: Option<&Value>,
    fallback_text: &str,
    assets: &mut HashMap<String, Vec<u8>>,
) -> String {
    let content = doc
        .and_then(|d| d.get("content"))
        .and_then(Value::as_array)
        .filter(|arr| !arr.is_empty());

    let Some(nodes) = content else {
        let paragraphs: Vec<&str> = fallback_text.lines().collect();
        if paragraphs.is_empty() {
            return String::new();
        }
        return paragraphs
            .into_iter()
            .map(inline_text_with_math_to_typst)
            .collect::<Vec<_>>()
            .join("\n\n");
    };

    let mut blocks: Vec<String> = Vec::new();
    for node in nodes {
        let ntype = node.get("type").and_then(Value::as_str).unwrap_or("");
        let children = node
            .get("content")
            .and_then(Value::as_array)
            .map(|v| v.as_slice())
            .unwrap_or(&[]);

        match ntype {
            "paragraph" | "heading" => {
                let rendered = render_tiptap_inline(children, assets);
                if ntype == "heading" {
                    blocks.push(format!("#strong[{rendered}]"));
                } else if !rendered.is_empty() {
                    blocks.push(rendered);
                }
            }
            "bulletList" => {
                let mut items = Vec::new();
                for li in children {
                    let li_doc = serde_json::json!({
                        "type": "doc",
                        "content": li.get("content").cloned().unwrap_or_else(|| Value::Array(vec![]))
                    });
                    let li_blocks = tiptap_or_text_to_typst(Some(&li_doc), "", assets);
                    items.push(format!("- {li_blocks}"));
                }
                blocks.push(items.join("\n"));
            }
            "orderedList" => {
                let mut items = Vec::new();
                for li in children {
                    let li_doc = serde_json::json!({
                        "type": "doc",
                        "content": li.get("content").cloned().unwrap_or_else(|| Value::Array(vec![]))
                    });
                    let li_blocks = tiptap_or_text_to_typst(Some(&li_doc), "", assets);
                    items.push(format!("+ {li_blocks}"));
                }
                blocks.push(items.join("\n"));
            }
            "mathBlock" | "blockMath" => {
                let latex = node
                    .get("attrs")
                    .and_then(|a| a.get("latex"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                blocks.push(format!("$ {} $", latex_to_typst_math(latex)));
            }
            "image" => {
                let attrs = node.get("attrs").cloned().unwrap_or(Value::Null);
                let src = attrs.get("src").and_then(Value::as_str).unwrap_or("");
                if let Some(saved) = save_data_uri_image(src, assets) {
                    let width_arg = match attrs.get("width") {
                        Some(Value::Number(n)) if n.as_u64().is_some() => {
                            format!(", width: {}pt", n.as_u64().unwrap())
                        }
                        Some(Value::String(s)) if s.parse::<u64>().is_ok() => {
                            format!(", width: {}pt", s)
                        }
                        _ => ", width: 75%".to_string(),
                    };
                    blocks.push(format!("#align(center)[#image(\"{saved}\"{width_arg})]"));
                }
            }
            _ => {}
        }
    }

    let rendered = blocks
        .into_iter()
        .filter(|b| !b.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n");
    if rendered.is_empty() && !fallback_text.is_empty() {
        return inline_text_with_math_to_typst(fallback_text);
    }
    rendered
}

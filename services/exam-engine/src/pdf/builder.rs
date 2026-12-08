use std::collections::{BTreeMap, HashMap};
use std::io::Cursor;
use std::sync::Arc;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use lopdf::{dictionary, Document, Object, ObjectId};
use typst::layout::PagedDocument;
use typst_pdf::PdfOptions;

use crate::models::{
    AnswerSheetOnlyRequest, ExamCompileRequest, HeaderConfig, LayoutConfig, VariationQuestionModel,
};
use crate::pdf::omr_svg::{
    normalize_omr_questions_from_spec, normalize_omr_questions_from_variation, render_omr_block_svg,
};
use crate::pdf::richtext::{escape_typst_text, tiptap_or_text_to_typst};
use crate::pdf::typst_world::{FontLibrary, InMemoryTypstWorld};

const LETTERS: [&str; 8] = ["a", "b", "c", "d", "e", "f", "g", "h"];

#[derive(Clone, Copy)]
struct LabelsI18n {
    professor: &'static str,
    discipline: &'static str,
    student: &'static str,
    enrollment: &'static str,
    class_label: &'static str,
    date: &'static str,
    score: &'static str,
    instructions: &'static str,
    omr_hint: &'static str,
    check_at: &'static str,
    page: &'static str,
    of: &'static str,
    question_prefix: &'static str,
    cut_here: &'static str,
}

fn labels_for(lang: &str) -> LabelsI18n {
    match lang {
        "en" => LabelsI18n {
            professor: "Teacher",
            discipline: "Subject",
            student: "Student",
            enrollment: "Student ID",
            class_label: "Class",
            date: "Date",
            score: "Score",
            instructions: "Instructions",
            omr_hint: "Fill each bubble completely with dark blue or black ink.",
            check_at: "Check your result at",
            page: "Page",
            of: "of",
            question_prefix: "Q.",
            cut_here: "Answer Sheet",
        },
        "es" => LabelsI18n {
            professor: "Profesor(a)",
            discipline: "Asignatura",
            student: "Estudiante",
            enrollment: "Matrícula",
            class_label: "Grupo",
            date: "Fecha",
            score: "Nota",
            instructions: "Instrucciones",
            omr_hint: "Rellene completamente el círculo de cada alternativa.",
            check_at: "Consulte su resultado en",
            page: "Página",
            of: "de",
            question_prefix: "P.",
            cut_here: "Hoja de Respuestas",
        },
        _ => LabelsI18n {
            professor: "Professor(a)",
            discipline: "Disciplina",
            student: "Aluno(a)",
            enrollment: "Matrícula",
            class_label: "Turma",
            date: "Data",
            score: "Nota",
            instructions: "Instruções",
            omr_hint: "Marque o gabarito preenchendo completamente o círculo da alternativa.",
            check_at: "Confira seu resultado em",
            page: "Página",
            of: "de",
            question_prefix: "Q.",
            cut_here: "Cartão-Resposta",
        },
    }
}

fn paper_typst_name(paper_size: &str) -> &'static str {
    match paper_size {
        "letter" => "us-letter",
        "legal" => "us-legal",
        "a5" => "a5",
        _ => "a4",
    }
}

fn paper_dimensions_pt(paper_size: &str) -> (f64, f64) {
    match paper_size {
        "letter" => (612.0, 792.0),
        "legal" => (612.0, 1008.0),
        "a5" => (419.5276, 595.2756),
        _ => (595.2756, 841.8898),
    }
}

fn font_tuple(font_family: &str) -> &'static str {
    match font_family {
        "inter" => "(\"Inter\", \"Segoe UI\", \"Liberation Sans\", \"DejaVu Sans\", \"New Computer Modern\")",
        "times" => "(\"Liberation Serif\", \"Times New Roman\", \"Libertinus Serif\", \"New Computer Modern\")",
        "arial" => "(\"Liberation Sans\", \"Arial\", \"Segoe UI\", \"DejaVu Sans\", \"New Computer Modern\")",
        "atkinson" => "(\"Atkinson Hyperlegible\", \"Segoe UI\", \"Liberation Sans\", \"DejaVu Sans\", \"New Computer Modern\")",
        _ => "(\"New Computer Modern\", \"Latin Modern Roman\", \"Libertinus Serif\", \"Times New Roman\")",
    }
}

fn save_base64_asset(
    data_uri_or_b64: Option<&str>,
    prefix: &str,
    assets: &mut HashMap<String, Vec<u8>>,
) -> Option<String> {
    let raw_input = data_uri_or_b64?.trim();
    if raw_input.is_empty() {
        return None;
    }
    let mut ext = "png";
    let b64_part = if let Some((header, rest)) = raw_input.split_once(',') {
        if raw_input.starts_with("data:image/") {
            if header.contains("jpeg") || header.contains("jpg") {
                ext = "jpg";
            } else if header.contains("svg") {
                ext = "svg";
            }
            rest
        } else {
            raw_input
        }
    } else {
        raw_input
    };
    let clean_b64: String = b64_part.chars().filter(|c| !c.is_whitespace()).collect();
    let bytes = STANDARD.decode(clean_b64).ok()?;
    let filename = format!("{prefix}.{ext}");
    assets.insert(filename.clone(), bytes);
    Some(filename)
}

fn build_header_typst(
    header: &HeaderConfig,
    exam_title: &str,
    total_score: f64,
    layout: &LayoutConfig,
    student_name: Option<&str>,
    student_code: Option<&str>,
    assets: &mut HashMap<String, Vec<u8>>,
    idx: usize,
) -> String {
    let t = labels_for(&layout.exam_language);
    if let Some(custom_img) = save_base64_asset(
        header.custom_header_base64.as_deref(),
        &format!("custom_hdr_{idx}"),
        assets,
    ) {
        let mut parts = vec![format!(
            "#block(width: 100%, below: 0.45em)[#image(\"{custom_img}\", width: 100%)]"
        )];
        if let Some(sname) = student_name {
            if !sname.is_empty() {
                parts.push(format!(
                    "#text(size: 0.9em)[*{}:* {}  #h(1fr) *{}:* {}]",
                    t.student,
                    escape_typst_text(sname),
                    t.enrollment,
                    escape_typst_text(student_code.unwrap_or(""))
                ));
            }
        }
        return parts.join("\n");
    }

    let logo_file = save_base64_asset(
        header.logo_base64.as_deref(),
        &format!("logo_{idx}"),
        assets,
    );
    let compact = layout.compact_header || layout.preset == "ultra_compact";

    let student_val = match student_name {
        Some(n) if !n.is_empty() => escape_typst_text(n),
        _ => "#box(width: 1fr, line(length: 100%, stroke: 0.5pt))".to_string(),
    };
    let code_val = match student_code {
        Some(c) if !c.is_empty() => escape_typst_text(c),
        _ => "#box(width: 2.6cm, line(length: 100%, stroke: 0.5pt))".to_string(),
    };
    let class_val = if !header.class_name.is_empty() {
        escape_typst_text(&header.class_name)
    } else {
        "#box(width: 2.0cm, line(length: 100%, stroke: 0.5pt))".to_string()
    };
    let date_val = if !header.date_label.is_empty() {
        escape_typst_text(&header.date_label)
    } else {
        "\\_\\_ \\/ \\_\\_ \\/ \\_\\_\\_\\_".to_string()
    };

    if compact {
        let inst_part = if !header.institution.is_empty() {
            format!("*{}* — ", escape_typst_text(&header.institution))
        } else {
            String::new()
        };
        let disc_part = if !header.discipline.is_empty() {
            format!(" | {}", escape_typst_text(&header.discipline))
        } else {
            String::new()
        };
        let prof_part = if !header.professor.is_empty() {
            format!(" | {}: {}", t.professor, escape_typst_text(&header.professor))
        } else {
            String::new()
        };
        let instr_part = if !header.instructions.is_empty() {
            format!(
                "\n#v(0.2em)#text(size: 0.85em)[*{}:* {}]",
                t.instructions,
                escape_typst_text(&header.instructions)
            )
        } else {
            String::new()
        };
        return format!(
            r##"
#block(width: 100%, stroke: 0.6pt + luma(140), inset: 4.5pt, radius: 2pt, below: 0.55em)[
  #text(size: 0.92em)[{inst_part}*{title}*{disc_part}{prof_part} #h(1fr) *{score_lbl}: {total_score:.2}*]
  #v(0.25em)
  #grid(
    columns: (1fr, auto),
    column-gutter: 8pt,
    row-gutter: 3pt,
    [*{stu_lbl}:* {student_val}],
    [*{enr_lbl}:* {code_val}],
    [*{cls_lbl}:* {class_val}],
    [*{dat_lbl}:* {date_val}],
  ){instr_part}
]
"##,
            title = escape_typst_text(exam_title),
            score_lbl = t.score,
            stu_lbl = t.student,
            enr_lbl = t.enrollment,
            cls_lbl = t.class_label,
            dat_lbl = t.date,
        );
    }

    let logo_cell = logo_file
        .as_ref()
        .map(|f| format!("#image(\"{f}\", width: 1.5cm)"))
        .unwrap_or_default();
    let instr_block = if !header.instructions.is_empty() {
        format!(
            "#v(0.35em)#block(width: 100%, stroke: 0.5pt + luma(170), inset: 4pt, radius: 2pt)[#text(size: 0.9em)[*{}:* {}]]",
            t.instructions,
            escape_typst_text(&header.instructions)
        )
    } else {
        String::new()
    };

    let mut meta_lines = Vec::new();
    if !header.institution.is_empty() {
        meta_lines.push(format!("#strong[{}]", escape_typst_text(&header.institution)));
    }
    let dept_course: Vec<&str> = [&header.department, &header.course]
        .into_iter()
        .filter(|s| !s.is_empty())
        .map(|s| s.as_str())
        .collect();
    if !dept_course.is_empty() {
        meta_lines.push(escape_typst_text(&dept_course.join(" — ")));
    }
    meta_lines.push(format!("*{}*", escape_typst_text(exam_title)));
    if !header.discipline.is_empty() || !header.professor.is_empty() {
        let mut sub = Vec::new();
        if !header.discipline.is_empty() {
            sub.push(format!(
                "*{}:* {}",
                t.discipline,
                escape_typst_text(&header.discipline)
            ));
        }
        if !header.professor.is_empty() {
            sub.push(format!(
                "*{}:* {}",
                t.professor,
                escape_typst_text(&header.professor)
            ));
        }
        meta_lines.push(sub.join("  |  "));
    }
    let header_body = meta_lines.join(" \\\n");
    let logo_col = if logo_file.is_some() { "1.7cm, " } else { "" };
    let logo_grid_item = if logo_file.is_some() {
        format!("[{logo_cell}],")
    } else {
        String::new()
    };

    format!(
        r##"
#block(width: 100%, stroke: 0.7pt + luma(120), inset: 7pt, radius: 3pt, below: 0.7em)[
  #grid(
    columns: ({logo_col}1fr, 2.5cm),
    column-gutter: 8pt,
    {logo_grid_item}
    [{header_body}],
    [#align(center + top)[#box(width: 100%, stroke: 0.6pt + luma(120), inset: 5pt)[*{score_lbl}* #v(0.8em) #text(size: 0.85em)[\/ {total_score:.2}]]]],
  )
  #v(0.45em)
  #grid(
    columns: (1fr, auto),
    column-gutter: 10pt,
    row-gutter: 4pt,
    [*{stu_lbl}:* {student_val}],
    [*{enr_lbl}:* {code_val}],
    [*{cls_lbl}:* {class_val}],
    [*{dat_lbl}:* {date_val}],
  )
  {instr_block}
]
"##,
        score_lbl = t.score,
        stu_lbl = t.student,
        enr_lbl = t.enrollment,
        cls_lbl = t.class_label,
        dat_lbl = t.date,
    )
}

fn render_question_typst(
    q: &VariationQuestionModel,
    layout: &LayoutConfig,
    assets: &mut HashMap<String, Vec<u8>>,
) -> String {
    let t = labels_for(&layout.exam_language);
    let stem = tiptap_or_text_to_typst(q.stem_doc.as_ref(), &q.stem_text, assets);
    let below = if layout.preset == "ultra_compact" {
        "0.55em"
    } else {
        "0.85em"
    };
    let mut lines = vec![
        format!("#block(breakable: false, below: {below})["),
        format!(
            "  *{}{} ({:.2})* — {stem}",
            t.question_prefix, q.order, q.points
        ),
    ];

    if q.question_type == "mc" && !q.options.is_empty() {
        lines.push("  #v(0.25em)".to_string());
        for (idx, opt) in q.options.iter().enumerate() {
            let letter = LETTERS
                .get(idx)
                .map(|s| (*s).to_string())
                .unwrap_or_else(|| (idx + 1).to_string());
            let opt_txt = tiptap_or_text_to_typst(opt.doc.as_ref(), &opt.text, assets);
            lines.push(format!("  {letter}) {opt_txt} \\"));
        }
    } else if q.question_type == "tf" && !q.options.is_empty() {
        lines.push("  #v(0.25em)".to_string());
        for (idx, opt) in q.options.iter().enumerate() {
            let letter = LETTERS
                .get(idx)
                .map(|s| (*s).to_string())
                .unwrap_or_else(|| (idx + 1).to_string());
            let opt_txt = tiptap_or_text_to_typst(opt.doc.as_ref(), &opt.text, assets);
            lines.push(format!("  ( ) *{letter})* {opt_txt} \\"));
        }
    } else if q.question_type == "open" {
        if q.discursive_lines > 0 {
            lines.push("  #v(0.3em)".to_string());
            for _ in 0..q.discursive_lines {
                lines.push("  #line(length: 100%, stroke: 0.4pt + luma(160)) #v(0.85em)".to_string());
            }
        }
        if q.drawing_box_lines > 0 {
            let box_h_cm = (q.drawing_box_lines as f64 * 0.45).max(1.0);
            lines.push(format!(
                "  #v(0.3em)#box(width: 100%, height: {box_h_cm:.2}cm, stroke: 0.5pt + luma(160), radius: 2pt)[]"
            ));
        }
    }

    lines.push("]".to_string());
    lines.join("\n")
}

fn page_preamble(
    layout: &LayoutConfig,
    watermark_mode: &str,
    watermark_label: Option<&str>,
) -> String {
    let paper = paper_typst_name(&layout.paper_size);
    let font_t = font_tuple(&layout.font_family);
    let m = &layout.margins_cm;
    let t = labels_for(&layout.exam_language);
    let lang = if layout.exam_language == "pt-BR" {
        "pt"
    } else {
        layout.exam_language.as_str()
    };

    let wm_bg = if watermark_mode != "none" {
        let stamp = watermark_label
            .map(|s| s.to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                format!(
                    "USO EDUCACIONAL GRATUITO · {}",
                    chrono::Local::now().format("%Y-%m-%d %Hh")
                )
            });
        let wm_escaped = escape_typst_text(&stamp);
        format!(
            "\n  background: rotate(-32deg)[#text(size: 22pt, weight: \"bold\", fill: luma(224))[{wm_escaped}]],"
        )
    } else {
        String::new()
    };

    let leading = (layout.line_height - 0.65).max(0.35);
    format!(
        r##"
#set page(
  paper: "{paper}",
  margin: (top: {top}cm, right: {right}cm, bottom: {bottom}cm, left: {left}cm),{wm_bg}
  footer: context {{
    let p = counter(page).display()
    let tot = counter(page).final().first()
    text(size: 7.5pt, fill: luma(110))[
      #h(1fr) {page_lbl} #p {of_lbl} #tot #h(1fr)
    ]
  }},
)
#set text(font: {font_t}, size: {size}pt, lang: "{lang}")
#set par(leading: {leading:.2}em, justify: false)
"##,
        top = m.top,
        right = m.right,
        bottom = m.bottom,
        left = m.left,
        page_lbl = t.page,
        of_lbl = t.of,
        size = layout.font_size_pt,
    )
}

fn compile_typst_to_paged(
    fonts: Arc<FontLibrary>,
    markup: String,
    assets: HashMap<String, Vec<u8>>,
) -> Result<PagedDocument, String> {
    let world = InMemoryTypstWorld::new(fonts, markup, assets);
    let warned = typst::compile::<PagedDocument>(&world);
    match warned.output {
        Ok(doc) => Ok(doc),
        Err(errs) => {
            let msgs: Vec<String> = errs.iter().map(|d| d.message.to_string()).collect();
            Err(format!("Falha ao compilar Typst: {}", msgs.join(" | ")))
        }
    }
}

fn paged_to_pdf_bytes(doc: &PagedDocument) -> Result<Vec<u8>, String> {
    typst_pdf::pdf(doc, &PdfOptions::default()).map_err(|errs| {
        let msgs: Vec<String> = errs.iter().map(|d| d.message.to_string()).collect();
        format!("Falha ao exportar PDF Typst: {}", msgs.join(" | "))
    })
}

fn resolve_inherited_page_attr(doc: &Document, page_id: ObjectId, key: &[u8]) -> Option<Object> {
    let mut cur_id = Some(page_id);
    while let Some(oid) = cur_id {
        let Ok(obj) = doc.get_object(oid) else {
            break;
        };
        let Ok(dict) = obj.as_dict() else {
            break;
        };
        if let Ok(val) = dict.get(key) {
            return Some(val.clone());
        }
        cur_id = dict.get(b"Parent").ok().and_then(|o| o.as_reference().ok());
    }
    None
}

fn merge_pdfs_with_optional_duplex(
    docs: &[PagedDocument],
    duplex: bool,
    paper_size: &str,
) -> Result<(Vec<u8>, usize), String> {
    let mut per_var_pdfs: Vec<(Vec<u8>, usize)> = Vec::with_capacity(docs.len());
    for doc in docs {
        let bytes = paged_to_pdf_bytes(doc)?;
        per_var_pdfs.push((bytes, doc.pages.len()));
    }

    if per_var_pdfs.len() == 1 {
        let (ref bytes, pcount) = per_var_pdfs[0];
        if !duplex || pcount % 2 == 0 {
            return Ok((bytes.clone(), pcount));
        }
    }

    let (w_pt, h_pt) = paper_dimensions_pt(paper_size);
    let mut merged = Document::with_version("1.7");
    let mut max_id = 1u32;
    let mut kids: Vec<Object> = Vec::new();

    for (pdf_bytes, var_pages) in &per_var_pdfs {
        let mut src = Document::load_mem(pdf_bytes)
            .map_err(|e| format!("Falha ao carregar PDF parcial no lopdf: {e}"))?;

        let pages_map = src.get_pages();
        // Materialize inherited MediaBox & Resources on each page before detaching old tree
        let page_ids_orig: Vec<ObjectId> = pages_map.values().copied().collect();
        for &pid in &page_ids_orig {
            let media_box = resolve_inherited_page_attr(&src, pid, b"MediaBox");
            let resources = resolve_inherited_page_attr(&src, pid, b"Resources");
            if let Ok(Object::Dictionary(ref mut d)) = src.get_object_mut(pid) {
                if !d.has(b"MediaBox") {
                    if let Some(mb) = media_box {
                        d.set("MediaBox", mb);
                    }
                }
                if !d.has(b"Resources") {
                    if let Some(res) = resources {
                        d.set("Resources", res);
                    }
                }
            }
        }

        src.renumber_objects_with(max_id);
        max_id = src.max_id + 1;

        let renumbered_pages: BTreeMap<u32, ObjectId> = src.get_pages();
        let catalog_id = src
            .trailer
            .get(b"Root")
            .ok()
            .and_then(|o| o.as_reference().ok());

        let mut old_pages_nodes = Vec::new();
        for (oid, obj) in &src.objects {
            if Some(*oid) == catalog_id {
                continue;
            }
            if let Object::Dictionary(d) = obj {
                if d.get(b"Type").and_then(|o| o.as_name()).ok() == Some(b"Pages") {
                    old_pages_nodes.push(*oid);
                    continue;
                }
            }
            merged.objects.insert(*oid, obj.clone());
        }
        let _ = old_pages_nodes;

        for &pid in renumbered_pages.values() {
            kids.push(Object::Reference(pid));
        }

        if duplex && (var_pages % 2 == 1) {
            let blank_id = (max_id, 0);
            max_id += 1;
            let blank_dict = dictionary! {
                "Type" => "Page",
                "MediaBox" => vec![0.0.into(), 0.0.into(), (w_pt as f32).into(), (h_pt as f32).into()],
                "Resources" => dictionary! {},
            };
            merged.objects.insert(blank_id, Object::Dictionary(blank_dict));
            kids.push(Object::Reference(blank_id));
        }
    }

    let pages_id = (max_id, 0);
    max_id += 1;
    let total_pages = kids.len();

    for kid in &kids {
        if let Ok(pid) = kid.as_reference() {
            if let Some(Object::Dictionary(ref mut d)) = merged.objects.get_mut(&pid) {
                d.set("Parent", Object::Reference(pages_id));
            }
        }
    }

    merged.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Count" => total_pages as i64,
            "Kids" => kids,
        }),
    );

    let catalog_id = (max_id, 0);
    max_id += 1;
    merged.objects.insert(
        catalog_id,
        Object::Dictionary(dictionary! {
            "Type" => "Catalog",
            "Pages" => Object::Reference(pages_id),
        }),
    );

    merged.trailer.set("Root", Object::Reference(catalog_id));
    merged.max_id = max_id;
    merged.compress();

    let mut out = Cursor::new(Vec::new());
    merged
        .save_to(&mut out)
        .map_err(|e| format!("Falha ao serializar PDF final no lopdf: {e}"))?;
    Ok((out.into_inner(), total_pages))
}

pub fn compile_single_variation_doc(
    req: &ExamCompileRequest,
    v_idx: usize,
    fonts: Arc<FontLibrary>,
) -> Result<PagedDocument, String> {
    let var = req
        .variations
        .get(v_idx)
        .ok_or_else(|| "Variação não encontrada".to_string())?;
    let layout = &req.layout;
    let t = labels_for(&layout.exam_language);
    let mut assets: HashMap<String, Vec<u8>> = HashMap::new();
    let mut doc_parts = vec![page_preamble(
        layout,
        &req.watermark_mode,
        req.watermark_label.as_deref(),
    )];

    let st_name = var.student.as_ref().map(|s| s.name.as_str());
    let st_code = var.student.as_ref().map(|s| s.code.as_str());

    let header_typst = build_header_typst(
        &req.header,
        &req.exam_title,
        req.total_score,
        layout,
        st_name,
        st_code,
        &mut assets,
        v_idx,
    );

    let obj_qs = normalize_omr_questions_from_variation(&var.questions);
    let qr_text = var
        .qr_text
        .clone()
        .unwrap_or_else(|| format!("{}?code={}", req.result_portal_url, var.variation_code));
    let (omr_svg, omr_spec) = render_omr_block_svg(
        &var.variation_code,
        &qr_text,
        &obj_qs,
        t.omr_hint,
        st_name,
    );
    let svg_name = format!("omr_{v_idx}.svg");
    assets.insert(svg_name.clone(), omr_svg.into_bytes());

    let (pw_pt, ph_pt) = paper_dimensions_pt(&layout.paper_size);
    let pw_mm = pw_pt * 25.4 / 72.0;
    let ph_mm = ph_pt * 25.4 / 72.0;
    let avail_w_mm = (pw_mm - (layout.margins_cm.left + layout.margins_cm.right) * 10.0).max(60.0);
    let avail_h_mm = (ph_mm - (layout.margins_cm.top + layout.margins_cm.bottom) * 10.0 - 26.0).max(45.0);
    let svg_ratio = (omr_spec.card_w_mm as f64) / (omr_spec.card_h_mm.max(1.0) as f64);
    let fitted_w_mm = avail_w_mm.min(avail_h_mm * svg_ratio).max(45.0);

    let omr_block_typst = format!(
        r##"
#block(breakable: false, width: 100%, above: 0.6em, below: 0.5em)[
  #align(center)[#image("{svg_name}", width: {fitted_w_mm:.2}mm)]
  #align(center)[#text(size: 7.5pt, fill: luma(90))[{check_at}: {portal}?code={code}]]
]
"##,
        check_at = t.check_at,
        portal = escape_typst_text(&req.result_portal_url),
        code = escape_typst_text(&var.variation_code),
    );

    let rendered_questions = var
        .questions
        .iter()
        .map(|q| render_question_typst(q, layout, &mut assets))
        .collect::<Vec<_>>()
        .join("\n");

    let questions_section = if layout.columns == 2 {
        format!(
            "\n#columns(2, gutter: {}cm)[\n  {}\n]\n",
            layout.column_gap_cm, rendered_questions
        )
    } else {
        rendered_questions
    };

    doc_parts.push(header_typst);

    match layout.answer_sheet_position.as_str() {
        "first_page" => {
            if !obj_qs.is_empty() {
                doc_parts.push(omr_block_typst);
            }
            doc_parts.push(questions_section);
        }
        "separate_sheet" => {
            doc_parts.push(questions_section);
            if !obj_qs.is_empty() {
                doc_parts.push("#pagebreak()".to_string());
                doc_parts.push(format!(
                    "#text(size: 1.05em)[*{}* — {} ({})]",
                    escape_typst_text(&req.exam_title),
                    t.cut_here,
                    escape_typst_text(&var.variation_code)
                ));
                if let Some(sname) = st_name.filter(|s| !s.is_empty()) {
                    doc_parts.push(format!(
                        " \\\n*{}:* {} ({})",
                        t.student,
                        escape_typst_text(sname),
                        escape_typst_text(st_code.unwrap_or(""))
                    ));
                }
                doc_parts.push(omr_block_typst);
            }
        }
        _ => {
            doc_parts.push(questions_section);
            if !obj_qs.is_empty() {
                doc_parts.push(omr_block_typst);
            }
        }
    }

    compile_typst_to_paged(fonts, doc_parts.join("\n"), assets)
}

pub fn compile_exam_pdf(
    req: &ExamCompileRequest,
    fonts: Arc<FontLibrary>,
) -> Result<(Vec<u8>, usize, Vec<PagedDocument>), String> {
    if req.variations.is_empty() {
        return Err("Nenhuma variação enviada para compilação.".to_string());
    }
    let mut docs = Vec::with_capacity(req.variations.len());
    for v_idx in 0..req.variations.len() {
        docs.push(compile_single_variation_doc(req, v_idx, fonts.clone())?);
    }
    let (pdf_bytes, total_pages) =
        merge_pdfs_with_optional_duplex(&docs, req.layout.duplex, &req.layout.paper_size)?;
    Ok((pdf_bytes, total_pages, docs))
}

pub fn compile_answer_sheets_only_pdf(
    req: &AnswerSheetOnlyRequest,
    fonts: Arc<FontLibrary>,
) -> Result<(Vec<u8>, usize, PagedDocument), String> {
    if req.variations.is_empty() {
        return Err("Nenhuma variação enviada para Só Gabarito.".to_string());
    }
    let layout = &req.layout;
    let t = labels_for(&layout.exam_language);
    let per_page = layout.answer_sheets_per_page.max(1);
    let obj_qs = normalize_omr_questions_from_spec(&req.questions_spec);

    let mut assets: HashMap<String, Vec<u8>> = HashMap::new();
    let mut doc_parts = vec![page_preamble(
        layout,
        &req.watermark_mode,
        req.watermark_label.as_deref(),
    )];
    let custom_hdr_file = save_base64_asset(
        req.header.custom_header_base64.as_deref(),
        "sheet_custom_hdr",
        &mut assets,
    );

    let (pw_pt, ph_pt) = paper_dimensions_pt(&layout.paper_size);
    let pw_mm = pw_pt * 25.4 / 72.0;
    let ph_mm = ph_pt * 25.4 / 72.0;
    let avail_w_mm = (pw_mm - (layout.margins_cm.left + layout.margins_cm.right) * 10.0).max(60.0);
    let avail_h_mm = (ph_mm - (layout.margins_cm.top + layout.margins_cm.bottom) * 10.0).max(80.0);
    let cols = if per_page == 4 { 2 } else { 1 };
    let rows_on_page = per_page.div_ceil(cols);
    let slot_w_mm = (avail_w_mm - ((cols - 1) as f64) * 3.0) / (cols as f64) - 5.0;
    let overhead_per_card = if custom_hdr_file.is_some() { 29.0 } else { 18.0 };
    let slot_h_mm = ((avail_h_mm - 7.0 - ((rows_on_page - 1) as f64) * 3.5) / (rows_on_page as f64)
        - overhead_per_card)
        .max(32.0);

    let mut cards_typst = Vec::with_capacity(req.variations.len());
    for (idx, var) in req.variations.iter().enumerate() {
        let qr_text = var
            .qr_text
            .clone()
            .unwrap_or_else(|| var.variation_code.clone());
        let st_name = var.student.as_ref().map(|s| s.name.as_str());
        let st_code = var.student.as_ref().map(|s| s.code.as_str());
        let instr = if req.instructions.is_empty() {
            t.omr_hint
        } else {
            req.instructions.as_str()
        };
        let (omr_svg, omr_spec) = render_omr_block_svg(
            &var.variation_code,
            &qr_text,
            &obj_qs,
            instr,
            st_name,
        );
        let svg_name = format!("sheet_{idx}.svg");
        assets.insert(svg_name.clone(), omr_svg.into_bytes());

        let svg_ratio = (omr_spec.card_w_mm as f64) / (omr_spec.card_h_mm.max(1.0) as f64);
        let fitted_w_mm = slot_w_mm.min(slot_h_mm * svg_ratio).max(40.0);

        let student_line = match st_name {
            Some(n) if !n.is_empty() => format!(
                "*{}:* {} ({})",
                t.student,
                escape_typst_text(n),
                escape_typst_text(st_code.unwrap_or(""))
            ),
            _ => format!(
                "*{}:* #box(width: 1fr, line(length: 100%, stroke: 0.4pt))  *{}:* #box(width: 2.2cm, line(length: 100%, stroke: 0.4pt))",
                t.student, t.enrollment
            ),
        };

        let hdr_img_typst = custom_hdr_file
            .as_ref()
            .map(|f| format!("#align(center)[#image(\"{f}\", width: 100%, height: 1.3cm, fit: \"contain\")]\n  #v(0.15em)"))
            .unwrap_or_default();

        let card = format!(
            r##"
#block(width: 100%, stroke: (paint: luma(150), thickness: 0.6pt, dash: "dashed"), inset: 6pt, radius: 3pt)[
  {hdr_img_typst}
  #text(size: 0.9em)[*{title}* #h(1fr) {cut}: {code}]
  #v(0.2em)
  #text(size: 0.8em)[{student_line}]
  #v(0.25em)
  #align(center)[#image("{svg_name}", width: {fitted_w_mm:.2}mm)]
]
"##,
            title = escape_typst_text(&req.exam_title),
            cut = t.cut_here,
            code = escape_typst_text(&var.variation_code),
        );
        cards_typst.push(card);
    }

    let col_spec = vec!["1fr"; cols].join(", ");
    for (chunk_idx, chunk) in cards_typst.chunks(per_page).enumerate() {
        if chunk_idx > 0 {
            doc_parts.push("#pagebreak()".to_string());
        }
        let inner = chunk
            .iter()
            .map(|c| format!("[{c}]"))
            .collect::<Vec<_>>()
            .join(",\n");
        doc_parts.push(format!("#grid(columns: ({col_spec}), gutter: 8pt, {inner})"));
    }

    let doc = compile_typst_to_paged(fonts, doc_parts.join("\n"), assets)?;
    let pages = doc.pages.len();
    let pdf_bytes = paged_to_pdf_bytes(&doc)?;
    Ok((pdf_bytes, pages, doc))
}

pub fn render_doc_pages_png(doc: &PagedDocument, max_pages: usize, pixel_per_pt: f32) -> Result<Vec<Vec<u8>>, String> {
    let limit = doc.pages.len().min(max_pages);
    let mut out = Vec::with_capacity(limit);
    for idx in 0..limit {
        let pixmap = typst_render::render(&doc.pages[idx], pixel_per_pt);
        let png = pixmap
            .encode_png()
            .map_err(|e| format!("Falha ao codificar preview PNG: {e}"))?;
        out.push(png);
    }
    Ok(out)
}

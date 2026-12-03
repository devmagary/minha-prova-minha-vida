"use client";

import React, { useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { Bold, ImagePlus, Italic, List, ListOrdered, Sigma } from "lucide-react";
import type { RichTextDoc } from "@mpmv/core";
import { compressImageUnderLimit } from "@/lib/imageCompression";
import { MathPreview } from "./MathPreview";

const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: 220,
        renderHTML: (attrs) => ({
          style: `width: ${attrs.width || 220}px; max-width: 100%; height: auto;`,
        }),
      },
    };
  },
});

const LATEX_SHORTCUTS: Array<{ label: string; snippet: string }> = [
  { label: "Fração", snippet: "\\frac{a}{b}" },
  { label: "Raiz", snippet: "\\sqrt{x}" },
  { label: "Potência", snippet: "x^{2}" },
  { label: "Subscrito", snippet: "x_{1}" },
  { label: "Somatório", snippet: "\\sum_{i=1}^{n} x_{i}" },
  { label: "Integral", snippet: "\\int_{a}^{b} f(x) dx" },
  { label: "Gregas", snippet: "\\alpha + \\beta = \\Delta\\theta" },
  { label: "Matriz", snippet: "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}" },
];

export function RichTextEditor({
  initialDoc,
  initialText,
  onChange,
}: {
  initialDoc?: RichTextDoc;
  initialText?: string;
  onChange: (doc: RichTextDoc, plainText: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [imageWidthPt, setImageWidthPt] = useState(220);
  const [latexDraft, setLatexDraft] = useState("");
  const [imageStatus, setImageStatus] = useState<string | null>(null);

  const initialContent: RichTextDoc =
    initialDoc && initialDoc.content && initialDoc.content.length > 0
      ? initialDoc
      : {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: initialText ? [{ type: "text", text: initialText }] : [],
            },
          ],
        };

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit, ResizableImage],
    content: initialContent,
    onUpdate: ({ editor: ed }) => {
      const json = ed.getJSON() as RichTextDoc;
      onChange(json, ed.getText());
    },
    editorProps: {
      attributes: {
        class:
          "min-h-[120px] p-3 text-sm text-slate-900 focus:outline-none prose prose-sm max-w-none",
      },
    },
  });

  function insertLatex(formula = latexDraft) {
    if (!editor || !formula.trim()) return;
    editor.chain().focus().insertContent(` $${formula.trim()}$ `).run();
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !editor) return;
    setImageStatus("Preparando imagem...");
    try {
      const compressed = await compressImageUnderLimit(file);
      editor
        .chain()
        .focus()
        .setImage({ src: compressed.dataUri })
        .updateAttributes("image", { width: imageWidthPt })
        .run();
      setImageStatus("Imagem adicionada com sucesso.");
    } catch (err) {
      setImageStatus(err instanceof Error ? err.message : "Erro ao processar imagem.");
    }
  }

  return (
    <div className="border border-slate-300 rounded-lg overflow-hidden bg-white">
      <div className="bg-slate-50 border-b border-slate-200 px-2.5 py-2 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleBold().run()}
            className={`p-1.5 rounded text-slate-700 hover:bg-slate-200 ${
              editor?.isActive("bold") ? "bg-indigo-100 text-indigo-700" : ""
            }`}
            title="Negrito"
          >
            <Bold className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleItalic().run()}
            className={`p-1.5 rounded text-slate-700 hover:bg-slate-200 ${
              editor?.isActive("italic") ? "bg-indigo-100 text-indigo-700" : ""
            }`}
            title="Itálico"
          >
            <Italic className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
            className="p-1.5 rounded text-slate-700 hover:bg-slate-200"
            title="Lista"
          >
            <List className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            className="p-1.5 rounded text-slate-700 hover:bg-slate-200"
            title="Lista Numerada"
          >
            <ListOrdered className="w-4 h-4" />
          </button>

          <div className="h-5 w-px bg-slate-300 mx-1" />

          <div className="flex items-center gap-1">
            <input
              type="text"
              value={latexDraft}
              onChange={(e) => setLatexDraft(e.target.value)}
              placeholder="Fórmula (opcional)"
              className="text-xs border border-slate-300 rounded px-2 py-1 w-36 font-mono bg-white"
            />
            <button
              type="button"
              onClick={() => insertLatex()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-xs font-medium text-slate-800"
            >
              <Sigma className="w-3.5 h-3.5" />
              Inserir Fórmula
            </button>
          </div>

          <div className="h-5 w-px bg-slate-300 mx-1" />

          <div className="flex items-center gap-1.5">
            <label className="text-[11px] text-slate-600">Largura da imagem:</label>
            <input
              type="range"
              min={90}
              max={360}
              step={10}
              value={imageWidthPt}
              onChange={(e) => {
                const next = Number(e.target.value);
                setImageWidthPt(next);
                if (editor?.isActive("image")) {
                  editor.chain().focus().updateAttributes("image", { width: next }).run();
                }
              }}
              className="w-20"
            />
            <span className="text-[11px] font-mono text-slate-600">
              {Math.round((imageWidthPt / 220) * 100)}%
            </span>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-xs font-medium text-indigo-700"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              Imagem
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              onChange={(e) => void handleImageUpload(e)}
              className="hidden"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-200/70">
          <span className="text-[11px] font-semibold text-slate-500 mr-1">Fórmulas Matemáticas:</span>
          {LATEX_SHORTCUTS.map((sc) => (
            <button
              key={sc.label}
              type="button"
              onClick={() => {
                setLatexDraft(sc.snippet);
                insertLatex(sc.snippet);
              }}
              className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50 text-[11px] font-medium text-slate-700"
              title={sc.snippet}
            >
              {sc.label}
            </button>
          ))}
          {latexDraft.trim() ? (
            <span className="ml-auto text-[11px] text-slate-600 bg-white border border-slate-200 rounded px-2 py-0.5 inline-flex items-center gap-1">
              <span>Prévia:</span>
              <MathPreview text={`$${latexDraft}$`} />
            </span>
          ) : null}
        </div>

        {imageStatus ? (
          <div className="text-[11px] text-indigo-700 font-medium">{imageStatus}</div>
        ) : null}
      </div>

      <EditorContent editor={editor} />
    </div>
  );
}

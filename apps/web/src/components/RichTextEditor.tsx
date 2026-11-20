"use client";

import React, { useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { Bold, ImagePlus, Italic, List, ListOrdered, Sigma } from "lucide-react";
import type { RichTextDoc } from "@mpmv/core";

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
  const [latexDraft, setLatexDraft] = useState("\\frac{a}{b}");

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

  function insertLatex() {
    if (!editor || !latexDraft.trim()) return;
    editor.chain().focus().insertContent(` $${latexDraft.trim()}$ `).run();
  }

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !editor) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUri = typeof reader.result === "string" ? reader.result : "";
      if (!dataUri) return;
      editor
        .chain()
        .focus()
        .setImage({ src: dataUri })
        .updateAttributes("image", { width: imageWidthPt })
        .run();
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  return (
    <div className="border border-slate-300 rounded-lg overflow-hidden bg-white">
      <div className="bg-slate-50 border-b border-slate-200 px-2.5 py-2 flex flex-wrap items-center gap-1.5">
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
            placeholder="Fórmula LaTeX"
            className="text-xs border border-slate-300 rounded px-2 py-1 w-32 font-mono"
          />
          <button
            type="button"
            onClick={insertLatex}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-xs font-medium text-slate-800"
          >
            <Sigma className="w-3.5 h-3.5" />
            Inserir LaTeX
          </button>
        </div>

        <div className="h-5 w-px bg-slate-300 mx-1" />

        <div className="flex items-center gap-1.5">
          <label className="text-[11px] text-slate-600">Largura:</label>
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
          <span className="text-[11px] font-mono text-slate-600">{imageWidthPt}pt</span>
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
            onChange={handleImageUpload}
            className="hidden"
          />
        </div>
      </div>

      <EditorContent editor={editor} />
    </div>
  );
}

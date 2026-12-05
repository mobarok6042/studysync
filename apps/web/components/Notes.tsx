"use client";

import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect } from "react";
import { usePeers, useRoom } from "@/lib/room";

export function Notes() {
  const { doc, provider } = useRoom();
  const me = usePeers().find((p) => p.isSelf)?.user;

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      // Yjs keeps its own undo history (per user), so turn off ProseMirror's.
      StarterKit.configure({ undoRedo: false }),
      Placeholder.configure({ placeholder: "Start writing shared notes… Try # for a heading or - for a list." }),
      // The document lives in the room's Y.Doc as an XML fragment called "notes".
      Collaboration.configure({ document: doc, field: "notes" }),
      CollaborationCaret.configure({ provider, user: me ?? { name: "Anonymous", color: "#64748b" } }),
    ],
    editorProps: {
      attributes: { class: "tiptap prose-slate", "aria-label": "Shared notes" },
    },
  }, [doc, provider]);

  // Keep the caret label in sync if the name/colour changes.
  useEffect(() => {
    if (editor && me) editor.commands.updateUser(me);
  }, [editor, me]);

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-3xl px-4 py-6">
        {editor && <Toolbar editor={editor} />}
        <div className="mt-3 rounded-xl border border-slate-200 bg-white px-8 py-8 shadow-sm md:px-12">
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      strike: editor.isActive("strike"),
      code: editor.isActive("code"),
      h1: editor.isActive("heading", { level: 1 }),
      h2: editor.isActive("heading", { level: 2 }),
      bullet: editor.isActive("bulletList"),
      ordered: editor.isActive("orderedList"),
      quote: editor.isActive("blockquote"),
      codeBlock: editor.isActive("codeBlock"),
    }),
  });

  const c = () => editor.chain().focus();
  const groups: { label: string; title: string; active?: boolean; run: () => void; className?: string }[][] = [
    [
      { label: "H1", title: "Heading 1", active: s.h1, run: () => c().toggleHeading({ level: 1 }).run() },
      { label: "H2", title: "Heading 2", active: s.h2, run: () => c().toggleHeading({ level: 2 }).run() },
    ],
    [
      { label: "B", title: "Bold (Ctrl+B)", active: s.bold, run: () => c().toggleBold().run(), className: "font-bold" },
      { label: "I", title: "Italic (Ctrl+I)", active: s.italic, run: () => c().toggleItalic().run(), className: "italic" },
      { label: "S", title: "Strikethrough", active: s.strike, run: () => c().toggleStrike().run(), className: "line-through" },
      { label: "</>", title: "Inline code", active: s.code, run: () => c().toggleCode().run(), className: "font-mono text-xs" },
    ],
    [
      { label: "• List", title: "Bullet list", active: s.bullet, run: () => c().toggleBulletList().run() },
      { label: "1. List", title: "Numbered list", active: s.ordered, run: () => c().toggleOrderedList().run() },
      { label: "❝", title: "Quote", active: s.quote, run: () => c().toggleBlockquote().run() },
      { label: "{ }", title: "Code block", active: s.codeBlock, run: () => c().toggleCodeBlock().run(), className: "font-mono text-xs" },
    ],
    [
      { label: "↶", title: "Undo your last change (Ctrl+Z)", run: () => c().undo().run() },
      { label: "↷", title: "Redo (Ctrl+Shift+Z)", run: () => c().redo().run() },
    ],
  ];

  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white/90 p-1.5 shadow-sm backdrop-blur">
      {groups.map((g, gi) => (
        <div key={gi} className="flex items-center gap-0.5 border-slate-200 pr-1 [&:not(:last-child)]:border-r">
          {g.map((b) => (
            <button
              key={b.title}
              title={b.title}
              aria-label={b.title}
              aria-pressed={b.active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={b.run}
              className={`min-w-8 rounded-md px-2 py-1 text-sm transition ${
                b.active ? "bg-brand-100 text-brand-700" : "text-slate-600 hover:bg-slate-100"
              } ${b.className ?? ""}`}
            >
              {b.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

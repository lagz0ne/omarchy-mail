import { useRun } from "@tinkered/react";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, useEditorState, type Editor as Tiptap } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

import { type Draft, ui } from "@/ui";

const hints: Record<Draft["mode"], string> = {
  reply: "Write your reply",
  all: "Write your reply to everyone",
  forward: "Add a note",
  new: "Write your message",
};

export function Editor({ draft }: { draft: Draft }) {
  const edit = useRun(ui.editDraft);
  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          heading: false,
          codeBlock: false,
          code: false,
          horizontalRule: false,
          link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
        }),
        Placeholder.configure({ placeholder: hints[draft.mode] }),
      ],
      content: draft.html,
      editable: draft.phase !== "sending",
      autofocus: draft.mode === "new" ? false : "end",
      immediatelyRender: true,
      shouldRerenderOnTransaction: false,
      editorProps: {
        attributes: { class: "editor-body", "aria-label": "Message text", "data-ui": "body" },
        handleKeyDown: (view, event) => {
          if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return false;
          view.dom.closest("form")?.requestSubmit();
          return true;
        },
      },
      onUpdate: ({ editor: now }) =>
        edit.run({
          input: {
            html: now.isEmpty ? "" : now.getHTML(),
            text: now.getText({ blockSeparator: "\n\n" }),
          },
        }),
    },
    [draft.key],
  );

  return (
    <div className="editor" data-ui="editor">
      <Marks editor={editor} />
      <EditorContent editor={editor} />
    </div>
  );
}

function Marks({ editor }: { editor: Tiptap }) {
  const on = useEditorState({
    editor,
    selector: ({ editor: now }) => ({
      bold: now.isActive("bold"),
      italic: now.isActive("italic"),
      underline: now.isActive("underline"),
      bullets: now.isActive("bulletList"),
      numbers: now.isActive("orderedList"),
      quote: now.isActive("blockquote"),
    }),
  });

  return (
    <div className="marks" role="toolbar" aria-label="Formatting" data-ui="marks">
      <button
        type="button"
        className="mark"
        title="Bold (Ctrl+B)"
        aria-pressed={on.bold}
        data-ui="bold"
        onClick={() => editor.chain().focus().toggleBold().run()}
      >
        <b>B</b>
      </button>
      <button
        type="button"
        className="mark"
        title="Italic (Ctrl+I)"
        aria-pressed={on.italic}
        data-ui="italic"
        onClick={() => editor.chain().focus().toggleItalic().run()}
      >
        <i>I</i>
      </button>
      <button
        type="button"
        className="mark"
        title="Underline (Ctrl+U)"
        aria-pressed={on.underline}
        data-ui="underline"
        onClick={() => editor.chain().focus().toggleUnderline().run()}
      >
        <u>U</u>
      </button>
      <span className="sep" />
      <button
        type="button"
        className="mark"
        title="Bulleted list (Ctrl+Shift+8)"
        aria-pressed={on.bullets}
        data-ui="bullets"
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      >
        •
      </button>
      <button
        type="button"
        className="mark"
        title="Numbered list (Ctrl+Shift+7)"
        aria-pressed={on.numbers}
        data-ui="numbers"
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
      >
        1.
      </button>
      <button
        type="button"
        className="mark"
        title="Quote (Ctrl+Shift+B)"
        aria-pressed={on.quote}
        data-ui="quote"
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
      >
        “
      </button>
    </div>
  );
}

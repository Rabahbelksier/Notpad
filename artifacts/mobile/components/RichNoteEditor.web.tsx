import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import type { EditorCommand, RichNoteEditorHandle } from './RichNoteEditor';

interface Props {
  initialHtml: string;
  color: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  style?: StyleProp<ViewStyle>;
  onChange: (html: string, text: string) => void;
  onHeightChange: (height: number) => void;
}

type EditableDivProps = React.HTMLAttributes<HTMLDivElement> &
  React.RefAttributes<HTMLDivElement>;
const EditableDiv = 'div' as unknown as React.ComponentType<EditableDivProps>;

const ALLOWED_TAGS = new Set([
  'A', 'B', 'BLOCKQUOTE', 'BR', 'CODE', 'DEL', 'DIV', 'EM', 'FONT',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'I', 'IMG', 'LI', 'MARK',
  'OL', 'P', 'PRE', 'S', 'SPAN', 'STRIKE', 'STRONG', 'SUB', 'SUP',
  'TABLE', 'TBODY', 'TD', 'TH', 'THEAD', 'TR', 'U', 'UL',
]);
const ALLOWED_STYLES = new Set([
  'background-color', 'color', 'font-family', 'font-size', 'font-style',
  'font-weight', 'text-align', 'text-decoration', 'vertical-align',
]);

function safeUrl(value: string, image: boolean): boolean {
  const normalized = value.trim();
  if (/^(https?:|mailto:|tel:|\/|#|\.\/|\.\.\/)/i.test(normalized)) return true;
  return image && /^data:image\/(png|gif|jpeg|webp|bmp);base64,/i.test(normalized);
}

function sanitizeHtml(markup: string): string {
  const template = document.createElement('template');
  template.innerHTML = markup;
  template.content
    .querySelectorAll('script,style,iframe,object,embed,svg,math,form,meta,link,base')
    .forEach((node) => node.remove());

  template.content.querySelectorAll('*').forEach((node) => {
    if (!ALLOWED_TAGS.has(node.tagName)) {
      node.replaceWith(...Array.from(node.childNodes));
      return;
    }
    if (node.tagName === 'FONT') {
      const font = node as HTMLElement;
      const legacy = node as HTMLElement & { color?: string; face?: string; size?: string };
      if (legacy.color) font.style.color = legacy.color;
      if (legacy.face) font.style.fontFamily = legacy.face;
      const size = Number(legacy.size);
      if (size >= 1 && size <= 7) {
        font.style.fontSize = [0, 10, 13, 16, 18, 24, 32, 48][size] + 'px';
      }
    }
    const element = node as HTMLElement;
    const align = element.getAttribute('align')?.toLowerCase();
    if (align && ['left', 'center', 'right', 'justify'].includes(align)) {
      element.style.textAlign = align;
    }

    Array.from(element.attributes).forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      if (name === 'style') {
        const safeStyles = Array.from(element.style)
          .filter((property) => ALLOWED_STYLES.has(property))
          .filter((property) => {
            const value = element.style.getPropertyValue(property);
            return !/url\s*\(|expression|javascript:|@import|behavior/i.test(value);
          })
          .map((property) => `${property}:${element.style.getPropertyValue(property)}`)
          .join(';');
        if (safeStyles) element.setAttribute('style', safeStyles);
        else element.removeAttribute(name);
      } else if (name === 'href' || name === 'src') {
        if (!safeUrl(attribute.value, element.tagName === 'IMG' && name === 'src')) {
          element.removeAttribute(name);
        }
      } else if (
        !['alt', 'title', 'width', 'height', 'colspan', 'rowspan', 'dir', 'align'].includes(name)
      ) {
        element.removeAttribute(name);
      }
    });
  });
  return template.innerHTML;
}

export const RichNoteEditor = forwardRef<RichNoteEditorHandle, Props>(
  function RichNoteEditor(
    { initialHtml, color, fontSize, fontWeight, style, onChange, onHeightChange },
    ref,
  ) {
    const editorRef = useRef<HTMLDivElement>(null);
    const savedRangeRef = useRef<Range | null>(null);
    const onChangeRef = useRef(onChange);
    const onHeightChangeRef = useRef(onHeightChange);
    onChangeRef.current = onChange;
    onHeightChangeRef.current = onHeightChange;

    const emitChange = () => {
      const editor = editorRef.current;
      if (!editor) return;
      onChangeRef.current(
        sanitizeHtml(editor.innerHTML),
        (editor.innerText || editor.textContent || '').replace(/\u200b/g, ''),
      );
      onHeightChangeRef.current(Math.max(300, editor.scrollHeight + 16));
    };

    const rememberSelection = () => {
      const editor = editorRef.current;
      const selection = window.getSelection();
      if (editor && selection?.rangeCount && editor.contains(selection.anchorNode)) {
        savedRangeRef.current = selection.getRangeAt(0).cloneRange();
      }
    };

    const restoreSelection = () => {
      const editor = editorRef.current;
      const selection = window.getSelection();
      if (!editor || !selection) return;
      if (savedRangeRef.current && editor.contains(savedRangeRef.current.commonAncestorContainer)) {
        selection.removeAllRanges();
        selection.addRange(savedRangeRef.current);
      } else {
        const endRange = document.createRange();
        endRange.selectNodeContents(editor);
        endRange.collapse(false);
        selection.removeAllRanges();
        selection.addRange(endRange);
        savedRangeRef.current = endRange.cloneRange();
      }
      editor.focus();
    };

    const execute = (command: EditorCommand) => {
      const editor = editorRef.current;
      if (!editor) return;
      restoreSelection();
      const selection = window.getSelection();
      if (!selection?.rangeCount) return;
      const range = selection.getRangeAt(0);
      if (command.type === 'bold' || command.type === 'italic' || command.type === 'underline') {
        document.execCommand(command.type, false);
      } else {
        const property = command.type === 'color' ? 'color' : 'fontSize';
        const value = command.type === 'color' ? command.value : `${command.value}px`;
        if (range.collapsed) {
          const marker = document.createElement('span');
          marker.style[property] = value;
          marker.appendChild(document.createTextNode('\u200b'));
          range.insertNode(marker);
          range.setStart(marker.firstChild!, 1);
          range.collapse(true);
        } else {
          const wrapper = document.createElement('span');
          wrapper.style[property] = value;
          wrapper.appendChild(range.extractContents());
          range.insertNode(wrapper);
          range.selectNodeContents(wrapper);
        }
        selection.removeAllRanges();
        selection.addRange(range);
        savedRangeRef.current = range.cloneRange();
      }
      emitChange();
    };

    useImperativeHandle(ref, () => ({ execute }), []);

    useEffect(() => {
      const editor = editorRef.current;
      if (!editor) return;
      editor.innerHTML = sanitizeHtml(initialHtml);
      emitChange();
      document.addEventListener('selectionchange', rememberSelection);
      return () => document.removeEventListener('selectionchange', rememberSelection);
    }, []);

    const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
      event.preventDefault();
      restoreSelection();
      const html = event.clipboardData.getData('text/html');
      const text = event.clipboardData.getData('text/plain');
      const selection = window.getSelection();
      if (!selection?.rangeCount) return;
      const range = selection.getRangeAt(0);
      range.deleteContents();
      const fragment = document.createDocumentFragment();
      if (html) {
        const template = document.createElement('template');
        template.innerHTML = sanitizeHtml(html);
        fragment.append(...Array.from(template.content.childNodes));
      } else {
        fragment.appendChild(document.createTextNode(text));
      }
      const lastNode = fragment.lastChild;
      range.insertNode(fragment);
      if (lastNode) {
        range.setStartAfter(lastNode);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      savedRangeRef.current = range.cloneRange();
      emitChange();
    };

    const editorStyle: React.CSSProperties = {
      minHeight: 300,
      lineHeight: 1.65,
      outline: 'none',
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
      textAlign: 'start',
      unicodeBidi: 'plaintext',
      color,
      fontSize,
      fontWeight: fontWeight === 'bold' ? 'bold' : 'normal',
      ...(StyleSheet.flatten(style) as React.CSSProperties),
    };

    return (
      <EditableDiv
        ref={editorRef}
        contentEditable
        dir="auto"
        suppressContentEditableWarning
        spellCheck
        onInput={() => {
          const editor = editorRef.current;
          editor?.querySelectorAll('span').forEach((span) => {
            if (span.textContent && span.textContent.length > 1) {
              span.textContent = span.textContent.replace(/\u200b/g, '');
            }
          });
          emitChange();
        }}
        onPaste={handlePaste}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('a[href]')) event.preventDefault();
        }}
        onKeyUp={rememberSelection}
        onMouseUp={rememberSelection}
        style={editorStyle}
        role="textbox"
        aria-multiline="true"
      />
    );
  },
);


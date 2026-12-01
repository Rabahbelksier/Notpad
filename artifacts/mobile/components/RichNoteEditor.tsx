import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import WebView, {
  type WebViewMessageEvent,
  type WebViewProps,
} from 'react-native-webview/index';

export type EditorCommand =
  | { type: 'bold' }
  | { type: 'italic' }
  | { type: 'underline' }
  | { type: 'color'; value: string }
  | { type: 'fontSize'; value: number };

export interface RichNoteEditorHandle {
  execute: (command: EditorCommand) => void;
}

interface Props {
  initialHtml: string;
  color: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  style?: StyleProp<ViewStyle>;
  onChange: (html: string, text: string) => void;
  onHeightChange: (height: number) => void;
}

function createEditorDocument(
  initialHtml: string,
  color: string,
  fontSize: number,
  fontWeight: 'normal' | 'bold',
) {
  const encodedInitialHtml = encodeURIComponent(initialHtml);
  const safeColor = /^#[\da-f]{3,8}$/i.test(color) ? color : '#1A202C';
  const safeFontSize = Number.isFinite(fontSize)
    ? Math.max(10, Math.min(72, fontSize))
    : 16;

  return `<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: transparent; }
    body { color: ${safeColor}; font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: ${safeFontSize}px; line-height: 1.65; }
    #editor { min-height: 300px; outline: none; overflow-wrap: anywhere; white-space: pre-wrap; text-align: start; unicode-bidi: plaintext; font-weight: ${fontWeight === 'bold' ? 700 : 400}; }
    #editor img { max-width: 100%; height: auto; }
    #editor table { max-width: 100%; border-collapse: collapse; }
  </style>
</head>
<body>
  <div id="editor" contenteditable="true" dir="auto" spellcheck="true"></div>
  <script>
    (function () {
      var editor = document.getElementById('editor');
      var savedRange = null;
      var allowedTags = new Set(['A','B','BLOCKQUOTE','BR','CODE','DEL','DIV','EM','FONT','H1','H2','H3','H4','H5','H6','HR','I','IMG','LI','MARK','OL','P','PRE','S','SPAN','STRIKE','STRONG','SUB','SUP','TABLE','TBODY','TD','TH','THEAD','TR','U','UL']);
      var allowedStyles = new Set(['background-color','color','font-family','font-size','font-style','font-weight','text-align','text-decoration','vertical-align']);
      var initialMarkup = decodeURIComponent('${encodedInitialHtml}');

      function safeUrl(value, image) {
        var compact = String(value || '').trim();
        if (/^(https?:|mailto:|tel:|\\/|#|\\.\\/|\\.\\.\\/)/i.test(compact)) return true;
        return image && /^data:image\\/(png|gif|jpeg|webp|bmp);base64,/i.test(compact);
      }

      function cleanStyle(value) {
        return String(value || '').split(';').map(function (rule) {
          var parts = rule.split(':');
          var property = (parts.shift() || '').trim().toLowerCase();
          var styleValue = parts.join(':').trim();
          if (!allowedStyles.has(property) || !styleValue || /url\\s*\\(|expression|javascript:|@import|behavior/i.test(styleValue)) return '';
          return property + ':' + styleValue;
        }).filter(Boolean).join(';');
      }

      function sanitize(markup) {
        var template = document.createElement('template');
        template.innerHTML = markup;
        Array.from(template.content.querySelectorAll('script,style,iframe,object,embed,svg,math,form,meta,link,base')).forEach(function (node) {
          node.remove();
        });
        Array.from(template.content.querySelectorAll('*')).forEach(function (node) {
          if (!allowedTags.has(node.tagName)) {
            node.replaceWith.apply(node, Array.from(node.childNodes));
            return;
          }
          if (node.tagName === 'FONT') {
            if (node.hasAttribute('color')) node.style.color = node.getAttribute('color');
            if (node.hasAttribute('face')) node.style.fontFamily = node.getAttribute('face');
            var legacySize = Number(node.getAttribute('size'));
            if (legacySize >= 1 && legacySize <= 7) {
              node.style.fontSize = [0,10,13,16,18,24,32,48][legacySize] + 'px';
            }
          }
          if (node.hasAttribute('align')) {
            var alignment = node.getAttribute('align').toLowerCase();
            if (['left','center','right','justify'].includes(alignment)) {
              node.style.textAlign = alignment;
            }
          }
          Array.from(node.attributes).forEach(function (attribute) {
            var name = attribute.name.toLowerCase();
            if (name === 'style') {
              var safe = cleanStyle(attribute.value);
              if (safe) node.setAttribute('style', safe);
              else node.removeAttribute(name);
            } else if (name === 'href' || name === 'src') {
              if (!safeUrl(attribute.value, node.tagName === 'IMG' && name === 'src')) node.removeAttribute(name);
            } else if (!['alt','title','width','height','colspan','rowspan','dir','align'].includes(name)) {
              node.removeAttribute(name);
            }
          });
        });
        return template.innerHTML;
      }

      function postChange() {
        var markup = sanitize(editor.innerHTML);
        var plainText = (editor.innerText || editor.textContent || '').replace(/\\u200b/g, '');
        var height = Math.max(300, Math.min(6000, editor.scrollHeight + 16));
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'change', html: markup, text: plainText, height: height }));
      }

      function rememberSelection() {
        var selection = window.getSelection();
        if (selection && selection.rangeCount && editor.contains(selection.anchorNode)) {
          savedRange = selection.getRangeAt(0).cloneRange();
        }
      }

      function restoreSelection() {
        var selection = window.getSelection();
        if (!selection) return;
        if (savedRange && editor.contains(savedRange.commonAncestorContainer)) {
          selection.removeAllRanges();
          selection.addRange(savedRange);
        } else {
          var endRange = document.createRange();
          endRange.selectNodeContents(editor);
          endRange.collapse(false);
          selection.removeAllRanges();
          selection.addRange(endRange);
          savedRange = endRange.cloneRange();
        }
        editor.focus();
      }

      function selectRange(range) {
        var selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        savedRange = range.cloneRange();
      }

      function applyInlineStyle(property, value) {
        var selection = window.getSelection();
        if (!selection || !selection.rangeCount) return;
        var range = selection.getRangeAt(0);
        if (range.collapsed) {
          var marker = document.createElement('span');
          marker.style[property] = value;
          marker.appendChild(document.createTextNode('\\u200b'));
          range.insertNode(marker);
          range.setStart(marker.firstChild, 1);
          range.collapse(true);
          selectRange(range);
          return;
        }
        var wrapper = document.createElement('span');
        wrapper.style[property] = value;
        wrapper.appendChild(range.extractContents());
        range.insertNode(wrapper);
        range.selectNodeContents(wrapper);
        selectRange(range);
      }

      editor.innerHTML = sanitize(initialMarkup);
      document.addEventListener('selectionchange', rememberSelection);
      editor.addEventListener('input', function () {
        Array.from(editor.querySelectorAll('span')).forEach(function (span) {
          if (span.textContent && span.textContent.indexOf('\\u200b') !== -1 && span.textContent.length > 1) {
            span.textContent = span.textContent.replace(/\\u200b/g, '');
          }
        });
        postChange();
      });
      editor.addEventListener('keyup', rememberSelection);
      editor.addEventListener('mouseup', rememberSelection);
      editor.addEventListener('click', function (event) {
        if (event.target.closest && event.target.closest('a[href]')) event.preventDefault();
      });
      editor.addEventListener('paste', function (event) {
        var clipboard = event.clipboardData;
        if (!clipboard) return;
        var html = clipboard.getData('text/html');
        var text = clipboard.getData('text/plain');
        event.preventDefault();
        restoreSelection();
        if (html) document.execCommand('insertHTML', false, sanitize(html));
        else document.execCommand('insertText', false, text);
        postChange();
      });

      window.__noteEditorCommand = function (command) {
        restoreSelection();
        if (command.type === 'color') applyInlineStyle('color', command.value);
        else if (command.type === 'fontSize') applyInlineStyle('fontSize', command.value + 'px');
        else if (command.type === 'bold' || command.type === 'italic' || command.type === 'underline') {
          document.execCommand('styleWithCSS', false, 'true');
          document.execCommand(command.type, false, null);
        }
        rememberSelection();
        postChange();
      };
      postChange();
    })();
  </script>
</body>
</html>`;
}

export const RichNoteEditor = forwardRef<RichNoteEditorHandle, Props>(
  function RichNoteEditor(
    { initialHtml, color, fontSize, fontWeight, style, onChange, onHeightChange },
    ref,
  ) {
    const NativeWebView = WebView as unknown as React.ComponentType<
      WebViewProps & React.RefAttributes<WebView>
    >;
    const webViewRef = useRef<WebView>(null);
    const sourceRef = useRef<{ html: string } | null>(null);
    if (sourceRef.current === null) {
      sourceRef.current = {
        html: createEditorDocument(initialHtml, color, fontSize, fontWeight),
      };
    }

    useImperativeHandle(ref, () => ({
      execute(command) {
        const serialized = JSON.stringify(command);
        webViewRef.current?.injectJavaScript(
          `window.__noteEditorCommand && window.__noteEditorCommand(${serialized}); true;`,
        );
      },
    }), []);

    const handleMessage = (event: WebViewMessageEvent) => {
      try {
        const message = JSON.parse(event.nativeEvent.data) as {
          type?: string;
          html?: string;
          text?: string;
          height?: number;
        };
        if (message.type !== 'change') return;
        onChange(message.html ?? '', message.text ?? '');
        if (typeof message.height === 'number') onHeightChange(message.height);
      } catch {
        // Ignore messages that do not match the editor's JSON protocol.
      }
    };

    return (
      <NativeWebView
        ref={webViewRef}
        source={sourceRef.current}
        style={[styles.webView, style]}
        containerStyle={styles.container}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled={false}
        scrollEnabled={false}
        hideKeyboardAccessoryView
        onMessage={handleMessage}
        automaticallyAdjustContentInsets={false}
        setSupportMultipleWindows={false}
      />
    );
  },
);

const styles = StyleSheet.create({
  container: { backgroundColor: 'transparent' },
  webView: { backgroundColor: 'transparent' },
});

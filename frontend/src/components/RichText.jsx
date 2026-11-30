import { useMemo, useRef, useState } from 'react';
import { CKEditor } from '@ckeditor/ckeditor5-react';
import {
  Autoformat,
  BlockQuote,
  Bold,
  ClassicEditor,
  Essentials,
  FontFamily,
  FontSize,
  Heading,
  Image,
  ImageCaption,
  ImageInsertViaUrl,
  ImageResize,
  ImageStyle,
  ImageToolbar,
  Italic,
  Link,
  List,
  MediaEmbed,
  Paragraph,
  Plugin,
  RemoveFormat,
  Strikethrough,
  Underline,
} from 'ckeditor5';
import 'ckeditor5/ckeditor5.css';
import viTranslations from 'ckeditor5/translations/vi.js';
import { mediaEmbedSrc, normalizeRichTextMedia } from '../lib/media';

/**
 * Khi con trỏ đang đứng trong một đoạn văn/tiêu đề mà người dùng chọn cỡ chữ,
 * áp dụng cho cả khối thay vì chỉ đổi thuộc tính cho ký tự gõ tiếp theo. Nhờ vậy
 * thao tác “Cỡ chữ” luôn nhìn thấy kết quả ngay.
 */
class BlockFontSize extends Plugin {
  static get pluginName() {
    return 'BlockFontSize';
  }

  static get requires() {
    return [FontSize];
  }

  init() {
    const editor = this.editor;
    const command = editor.commands.get('fontSize');
    if (!command) return;

    const originalExecute = command.execute.bind(command);
    const blockNames = new Set(['paragraph', 'heading2', 'heading3', 'heading4', 'blockQuote', 'listItem']);

    command.execute = (options) => {
      const selection = editor.model.document.selection;
      const collapsed = selection.isCollapsed;
      const originalPosition = collapsed ? selection.getFirstPosition() : null;

      if (collapsed) {
        let node = selection.getFirstPosition()?.parent;
        while (node && !(node.is('element') && blockNames.has(node.name))) node = node.parent;
        if (node) {
          editor.model.change((writer) => writer.setSelection(node, 'in'));
        }
      }

      try {
        return originalExecute(options);
      } finally {
        // Trả con trỏ về chỗ cũ sau khi đổi cỡ chữ cả khối, tránh việc gõ
        // tiếp lại thay thế toàn bộ đoạn văn đang được bôi chọn.
        if (originalPosition) {
          editor.model.change((writer) => writer.setSelection(originalPosition));
        }
      }
    };
  }
}

/**
 * Bộ công cụ soạn thảo dùng chung cho mô tả dự án và bản tin.
 * Ảnh/video chỉ được chèn bằng URL (không upload file) để nội dung nhẹ và
 * đồng nhất với bộ lọc HTML ở backend.
 */
const EDITOR_PLUGINS = [
  Autoformat,
  BlockFontSize,
  BlockQuote,
  Bold,
  Essentials,
  FontFamily,
  FontSize,
  Heading,
  Image,
  ImageCaption,
  ImageInsertViaUrl,
  ImageResize,
  ImageStyle,
  ImageToolbar,
  Italic,
  Link,
  List,
  MediaEmbed,
  Paragraph,
  RemoveFormat,
  Strikethrough,
  Underline,
];

const EDITOR_CONFIG = {
  licenseKey: 'GPL',
  plugins: EDITOR_PLUGINS,
  language: 'vi',
  translations: [viTranslations],
  toolbar: {
    items: [
      'undo', 'redo', '|',
      'heading', '|',
      'fontFamily', 'fontSize', '|',
      'bold', 'italic', 'underline', 'strikethrough', '|',
      'bulletedList', 'numberedList', '|',
      'link', 'mediaEmbed', 'insertImage', '|',
      'blockQuote', 'removeFormat',
    ],
    // Giữ toàn bộ nút trên thanh công cụ, không ẩn video vào mục “Xem thêm”.
    shouldNotGroupWhenFull: true,
  },
  heading: {
    options: [
      { model: 'paragraph', title: 'Đoạn văn', class: 'ck-heading_paragraph' },
      { model: 'heading2', view: 'h2', title: 'Tiêu đề lớn (32px)', class: 'ck-heading_heading2' },
      { model: 'heading3', view: 'h3', title: 'Tiêu đề nhỏ (20px)', class: 'ck-heading_heading3' },
    ],
  },
  fontFamily: {
    options: [
      'default',
      'Be Vietnam Pro, sans-serif',
      'Arial, Helvetica, sans-serif',
      'Times New Roman, Times, serif',
      'Georgia, serif',
      'Tahoma, Geneva, sans-serif',
      'Courier New, Courier, monospace',
    ],
    supportAllValues: true,
  },
  fontSize: {
    options: [12, 14, 'default', 16, 18, 20, 24, 32],
    supportAllValues: true,
  },
  image: {
    styles: { options: ['inline', 'block', 'side'] },
    toolbar: [
      'imageStyle:inline', 'imageStyle:block', 'imageStyle:side', '|',
      'toggleImageCaption', 'imageTextAlternative', '|',
      'resizeImage',
    ],
  },
  mediaEmbed: { previewsInData: false },
  link: {
    addTargetToExternalLinks: true,
    defaultProtocol: 'https://',
  },
};

export function RichTextEditor({ value = '', onChange, disabled = false, minHeight = 220, placeholder = '' }) {
  const config = useMemo(() => ({ ...EDITOR_CONFIG, placeholder }), [placeholder]);
  const editorRef = useRef(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoError, setVideoError] = useState('');

  const insertVideo = () => {
    const url = videoUrl.trim();
    if (!url) {
      setVideoError('Dán liên kết video YouTube, Vimeo hoặc Dailymotion.');
      return;
    }
    if (!mediaEmbedSrc(url)) {
      setVideoError('Liên kết chưa hợp lệ. Chỉ hỗ trợ YouTube, Vimeo hoặc Dailymotion.');
      return;
    }
    const editor = editorRef.current;
    if (!editor) {
      setVideoError('Trình soạn thảo chưa sẵn sàng, vui lòng thử lại.');
      return;
    }
    try {
      const root = editor.model.document.getRoot();
      editor.model.change((writer) => writer.setSelection(writer.createPositionAt(root, 'end')));
      editor.editing.view.focus();
      editor.execute('mediaEmbed', url);
      setVideoUrl('');
      setVideoError('');
    } catch {
      setVideoError('Không chèn được video. Kiểm tra lại liên kết rồi thử lại.');
    }
  };

  return (
    <div className="rich-editor" style={{ '--rich-editor-min-height': `${minHeight}px` }}>
      <CKEditor
        editor={ClassicEditor}
        config={config}
        data={value || ''}
        disabled={disabled}
        onReady={(editor) => {
          editorRef.current = editor;
        }}
        onChange={(_event, editor) => {
          const html = editor.getData();
          if (html !== value) onChange?.(html);
        }}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          className="input min-w-0 flex-1 text-xs"
          value={videoUrl}
          onChange={(event) => {
            setVideoUrl(event.target.value);
            if (videoError) setVideoError('');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              insertVideo();
            }
          }}
          placeholder="Dán link video YouTube/Vimeo để chèn vào bài đăng…"
          disabled={disabled}
          aria-label="Liên kết video cần chèn"
        />
        <button
          type="button"
          className="btn-ghost text-xs disabled:opacity-60"
          onClick={insertVideo}
          disabled={disabled || !videoUrl.trim()}
        >
          Chèn video
        </button>
      </div>
      {videoError && <p className="mt-1 text-[11px] text-red-600">{videoError}</p>}
      <p className="mt-1 text-[11px] text-slate-400">
        Đặt con trỏ trong đoạn văn rồi chọn “Cỡ chữ” để đổi cỡ chữ cho cả đoạn. Tiêu đề lớn 32px, tiêu đề nhỏ 20px.
        Chèn video bằng ô phía trên hoặc biểu tượng media trên thanh công cụ.
      </p>
    </div>
  );
}

/** Hiển thị HTML đã được lọc ở backend. */
export function RichText({ html, className = '' }) {
  const content = useMemo(() => normalizeRichTextMedia(html), [html]);
  if (!content) return null;
  return <div className={`rich-text ${className}`} dangerouslySetInnerHTML={{ __html: content }} />;
}

/** Chuyển HTML sang văn bản thuần để đếm ký tự và kiểm tra nội dung tối thiểu. */
export function richTextToPlain(value) {
  if (!value) return '';
  if (typeof value !== 'string') return String(value);
  if (!value.includes('<')) return value.trim();
  if (typeof DOMParser === 'undefined') {
    return value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const doc = new DOMParser().parseFromString(value, 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

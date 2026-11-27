import { useMemo } from 'react';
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
  RemoveFormat,
  Strikethrough,
  Underline,
} from 'ckeditor5';
import 'ckeditor5/ckeditor5.css';
import viTranslations from 'ckeditor5/translations/vi.js';
import { normalizeRichTextMedia } from '../lib/media';

/**
 * Bộ công cụ soạn thảo dùng chung cho mô tả dự án và bản tin.
 * Ảnh/video chỉ được chèn bằng URL (không upload file) để nội dung nhẹ và
 * đồng nhất với bộ lọc HTML ở backend.
 */
const EDITOR_PLUGINS = [
  Autoformat,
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
  toolbar: [
    'undo', 'redo', '|',
    'heading', '|',
    'fontFamily', 'fontSize', '|',
    'bold', 'italic', 'underline', 'strikethrough', '|',
    'bulletedList', 'numberedList', '|',
    'link', 'insertImage', 'mediaEmbed', 'blockQuote', '|',
    'removeFormat',
  ],
  heading: {
    options: [
      { model: 'paragraph', title: 'Đoạn văn', class: 'ck-heading_paragraph' },
      { model: 'heading2', view: 'h2', title: 'Tiêu đề lớn', class: 'ck-heading_heading2' },
      { model: 'heading3', view: 'h3', title: 'Tiêu đề nhỏ', class: 'ck-heading_heading3' },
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

export function RichTextEditor({ value = '', onChange, disabled = false, minHeight = 220 }) {
  const config = useMemo(() => EDITOR_CONFIG, []);
  return (
    <div className="rich-editor" style={{ '--rich-editor-min-height': `${minHeight}px` }}>
      <CKEditor
        editor={ClassicEditor}
        config={config}
        data={value || ''}
        disabled={disabled}
        onChange={(_event, editor) => {
          const html = editor.getData();
          if (html !== value) onChange?.(html);
        }}
      />
      <p className="mt-1 text-[11px] text-slate-400">
        Hỗ trợ đổi phông chữ, cỡ chữ, in đậm, in nghiêng, danh sách, liên kết; chèn ảnh và video bằng URL (YouTube/Vimeo).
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

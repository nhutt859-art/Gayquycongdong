import sanitizeHtml from 'sanitize-html';

const RICH_TEXT_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'mark', 'span',
  'h2', 'h3', 'h4', 'blockquote', 'ul', 'ol', 'li', 'a', 'img', 'figure',
  'figcaption', 'hr', 'pre', 'code', 'iframe', 'video', 'source',
];

const RICH_TEXT_ATTRIBUTES = {
  a: ['href', 'target', 'rel', 'title'],
  img: ['src', 'alt', 'title', 'width', 'height', 'loading'],
  iframe: ['src', 'title', 'width', 'height', 'allow', 'allowfullscreen', 'frameborder', 'loading', 'referrerpolicy'],
  video: ['src', 'controls', 'width', 'height', 'poster'],
  source: ['src', 'type'],
  span: ['class', 'style'],
  '*': ['class'],
};

/**
 * Chỉ cho phép các thuộc tính style do bộ chọn phông chữ/cỡ chữ của CKEditor
 * sinh ra. Mọi style khác (position, background-image, url…) đều bị loại.
 */
const RICH_TEXT_STYLES = {
  span: {
    'font-size': [/^\d{1,3}(?:\.\d+)?(?:px|pt|em|rem|%)$/i],
    'font-family': [/^[\p{L}\p{N}\s,'"()._-]+$/u],
  },
};

/**
 * Chuyển URL video do CKEditor MediaEmbed lưu dưới dạng <oembed url="…">
 * thành iframe nhúng an toàn. Chỉ chấp nhận các nhà cung cấp phổ biến.
 */
function mediaEmbedSrc(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const host = url.hostname.replace(/^www\./i, '').toLowerCase();

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    const id =
      url.searchParams.get('v') ||
      url.pathname.match(/^\/(?:shorts|embed|v|live)\/([\w-]+)/)?.[1];
    if (id) return `https://www.youtube.com/embed/${id}`;
  }
  if (host === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0];
    if (id) return `https://www.youtube.com/embed/${id}`;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = url.pathname.match(/(\d+)/)?.[1];
    if (id) return `https://player.vimeo.com/video/${id}`;
  }
  if (host === 'dailymotion.com' || host === 'dai.ly') {
    const id = url.pathname.match(/(?:video\/)?([a-zA-Z0-9]+)\/?$/)?.[1];
    if (id) return `https://www.dailymotion.com/embed/video/${id}`;
  }
  return null;
}

/** Lấy URL nhúng hợp lệ đầu tiên khi `src` iframe bị dính nhiều URL. */
function firstMediaEmbedSrc(rawSrc) {
  const candidates = String(rawSrc || '')
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const candidate of candidates) {
    const src = mediaEmbedSrc(candidate);
    if (src) return src;
  }
  return null;
}

/**
 * Lọc HTML từ CKEditor trước khi lưu. Chỉ giữ các thẻ định dạng cơ bản,
 * ảnh và video nhúng từ YouTube/Vimeo. Mọi script/style/thuộc tính nguy hiểm
 * đều bị loại bỏ.
 */
export function sanitizeRichText(value) {
  return sanitizeHtml(String(value || ''), {
    allowedTags: RICH_TEXT_TAGS,
    allowedAttributes: RICH_TEXT_ATTRIBUTES,
    allowedStyles: RICH_TEXT_STYLES,
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: {
      img: ['http', 'https'],
      iframe: ['https'],
      video: ['http', 'https'],
      source: ['http', 'https'],
    },
    allowedIframeHostnames: [
      'www.youtube.com',
      'youtube.com',
      'www.youtube-nocookie.com',
      'player.vimeo.com',
      'www.vimeo.com',
      'www.dailymotion.com',
    ],
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }),
      oembed: (_tagName, attribs) => {
        const src = mediaEmbedSrc(attribs.url);
        if (!src) return { tagName: 'span', text: '' };
        return {
          tagName: 'iframe',
          attribs: {
            src,
            title: 'Video',
            frameborder: '0',
            allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
            allowfullscreen: 'true',
          },
        };
      },
      iframe: (_tagName, attribs) => {
        const src = firstMediaEmbedSrc(attribs.src);
        if (!src) return { tagName: 'span', text: '' };
        return {
          tagName: 'iframe',
          attribs: {
            ...attribs,
            src,
            title: attribs.title || 'Video',
            frameborder: '0',
            allow: attribs.allow || 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
            allowfullscreen: 'true',
          },
        };
      },
    },
    disallowedTagsMode: 'discard',
  }).trim();
}

/**
 * Chuyển HTML thành văn bản thuần để gửi cho mô hình AI hoặc hiển thị ở nơi
 * không hỗ trợ HTML.
 */
export function stripHtml(value) {
  return sanitizeHtml(String(value || ''), { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

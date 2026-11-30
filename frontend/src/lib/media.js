/**
 * Chuẩn hóa video nhúng trong nội dung soạn thảo.
 *
 * CKEditor MediaEmbed lưu video dưới dạng `<oembed url="…">` (thẻ không chuẩn),
 * nên trình duyệt không hiển thị được ở bước xem lại. Hàm dưới đây đổi thẻ đó
 * thành `<iframe>` đúng chuẩn, đồng thời sửa các iframe cũ bị dính nhiều URL
 * trong thuộc tính `src` (lỗi thường gặp khi dán nhiều link liên tiếp).
 */

const YOUTUBE_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);

export function mediaEmbedSrc(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  const host = url.hostname.replace(/^www\./i, '').toLowerCase();
  if (YOUTUBE_HOSTS.has(host)) {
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

/** URL xem trực tiếp để dự phòng khi iframe bị trình duyệt chặn. */
export function mediaWatchUrl(embedSrc) {
  let url;
  try {
    url = new URL(String(embedSrc || ''));
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./i, '').toLowerCase();
  if (host === 'youtube.com') {
    const id = url.pathname.match(/^\/embed\/([\w-]+)/)?.[1];
    return id ? `https://www.youtube.com/watch?v=${id}` : null;
  }
  if (host === 'player.vimeo.com') {
    const id = url.pathname.match(/\/video\/(\d+)/)?.[1];
    return id ? `https://vimeo.com/${id}` : null;
  }
  if (host === 'dailymotion.com') {
    return embedSrc;
  }
  return null;
}

function fallbackLabel(embedSrc) {
  const host = String(embedSrc || '').toLowerCase();
  if (host.includes('youtube')) return 'Mở video trên YouTube ↗';
  if (host.includes('vimeo')) return 'Mở video trên Vimeo ↗';
  return 'Mở video gốc ↗';
}

/** Lấy URL nhúng hợp lệ đầu tiên trong một chuỗi có thể chứa nhiều URL. */
export function firstMediaEmbedSrc(rawSrc) {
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

/** Trả về HTML đã đổi `<oembed>` thành iframe và sửa `src` iframe bị lỗi. */
export function normalizeRichTextMedia(html) {
  if (!html) return '';
  const source = String(html);
  if (typeof DOMParser === 'undefined' || !/<(?:oembed|iframe)\b/i.test(source)) return source;

  const doc = new DOMParser().parseFromString(source, 'text/html');

  for (const node of [...doc.querySelectorAll('oembed')]) {
    const src = mediaEmbedSrc(node.getAttribute('url'));
    if (!src) {
      node.remove();
      continue;
    }
    const iframe = doc.createElement('iframe');
    iframe.setAttribute('src', src);
    iframe.setAttribute('title', 'Video');
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute(
      'allow',
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
    );
    iframe.setAttribute('allowfullscreen', 'true');
    iframe.setAttribute('loading', 'lazy');
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    node.replaceWith(iframe);
  }

  for (const node of [...doc.querySelectorAll('iframe')]) {
    const src = firstMediaEmbedSrc(node.getAttribute('src'));
    if (!src) {
      node.remove();
      continue;
    }
    node.setAttribute('src', src);
    node.removeAttribute('width');
    node.removeAttribute('height');
    if (!node.getAttribute('title')) node.setAttribute('title', 'Video');
    if (!node.hasAttribute('allowfullscreen')) node.setAttribute('allowfullscreen', 'true');
    if (!node.getAttribute('loading')) node.setAttribute('loading', 'lazy');

    const watchUrl = mediaWatchUrl(src);
    const next = node.nextElementSibling;
    if (watchUrl && !(next && next.classList.contains('rich-video-fallback'))) {
      const fallback = doc.createElement('span');
      fallback.className = 'rich-video-fallback';
      const link = doc.createElement('a');
      link.href = watchUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = fallbackLabel(src);
      fallback.appendChild(link);
      node.insertAdjacentElement('afterend', fallback);
    }
  }

  return doc.body.innerHTML;
}

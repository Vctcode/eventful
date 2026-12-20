import { env } from '../config/env';

export interface ShareableEvent {
  _id: { toString(): string };
  title: string;
  venue: string;
  startsAt: Date;
}

export function buildShareLinks(event: ShareableEvent) {
  const id = event._id.toString();
  // /share serves OG tags, then redirects to the client app
  const url = `${env.appUrl}/share/events/${id}`;
  const text = `${event.title} — ${new Date(event.startsAt).toDateString()} at ${event.venue}. Get your ticket on Eventful!`;
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(text);
  return {
    url,
    eventPage: `${env.clientUrl}/events/${id}`,
    text,
    links: {
      x: `https://twitter.com/intent/tweet?url=${u}&text=${t}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
      linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${u}`,
      whatsapp: `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`,
      telegram: `https://t.me/share/url?url=${u}&text=${t}`,
      email: `mailto:?subject=${encodeURIComponent(event.title)}&body=${encodeURIComponent(`${text}\n\n${url}`)}`,
    },
  };
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function renderSharePage(event: ShareableEvent & { description?: string; coverImage?: string }) {
  const share = buildShareLinks(event);
  const title = esc(event.title);
  const desc = esc((event.description || share.text).slice(0, 200));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title} | Eventful</title>
<meta property="og:type" content="website"><meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}"><meta property="og:url" content="${esc(share.url)}">
${event.coverImage ? `<meta property="og:image" content="${esc(event.coverImage)}">` : ''}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<meta http-equiv="refresh" content="0; url=${esc(share.eventPage)}"></head>
<body><a href="${esc(share.eventPage)}">View ${title} on Eventful</a></body></html>`;
}

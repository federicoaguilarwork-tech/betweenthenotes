// Shared helpers used by both pages. Loaded before share.js / feed.js.
const API = '/api';
const TRACK_RE = /open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/([A-Za-z0-9]{22})/;

function embedEl(trackId) {
  const f = document.createElement('iframe');
  f.src = 'https://open.spotify.com/embed/track/' + trackId;
  f.width = '100%';
  f.height = '152';
  f.setAttribute('frameborder', '0');
  f.allow = 'encrypted-media';
  f.loading = 'lazy';
  return f;
}

function timeAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 3600) return Math.max(1, Math.floor(s / 60)) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  return Math.floor(s / 86400) + ' d ago';
}

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    let msg = 'Something went wrong. Try again.';
    try {
      const data = await res.json();
      if (typeof data.detail === 'string') msg = data.detail;
      else if (Array.isArray(data.detail)) msg = 'Check your input and try again.';
    } catch (e) { /* keep default message */ }
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

// Highlight the nav link for the current page
document.querySelectorAll('nav a').forEach(a => {
  a.classList.toggle('active', a.dataset.page === document.body.dataset.page);
});
document.documentElement.classList.add('js');

const grid = document.getElementById('feed-grid');
const empty = document.getElementById('feed-empty');
const emptyTitle = empty.querySelector('h2');
const feedErr = document.getElementById('feed-err');
const chips = document.querySelectorAll('.chip[data-filter]');

const LIKED_KEY = 'bn-liked';
const SAVED_KEY = 'bn-saved';

function readSet(key) {
  try { return new Set(JSON.parse(localStorage.getItem(key) || '[]')); }
  catch (e) { return new Set(); }
}
function writeSet(key, set) {
  try { localStorage.setItem(key, JSON.stringify([...set])); }
  catch (e) { /* storage blocked: still works for this visit */ }
}

const liked = readSet(LIKED_KEY);   // post IDs this browser has liked
const saved = readSet(SAVED_KEY);   // post IDs this browser has saved
const seen = new Set();             // cards already shown once (no re-animation)
let posts = [];
let filter = 'all';

// Fade each card in as it scrolls into view
const reveal = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('in');
      reveal.unobserve(entry.target);
    }
  });
}, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });

function icon(kind, filled) {
  const ns = 'http://www.w3.org/2000/svg';
  const d = kind === 'heart'
    ? 'M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.5-9.5 9-9.5 9z'
    : 'M6 3h12v18l-6-4-6 4z';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  svg.appendChild(path);
  return svg;
}

// Every action button is: [icon][label]
function actionButton(iconKind) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'act';
  b.append(icon(iconKind, false), document.createElement('span'));
  return b;
}

function paintLike(p, btn) {
  const on = liked.has(p.id);
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', String(on));
  btn.setAttribute('aria-label', on ? 'Unlike this note' : 'Like this note');
  btn.replaceChild(icon('heart', on), btn.firstChild);
  btn.lastChild.textContent = String(p.likes);
}

function paintSave(p, btn) {
  const on = saved.has(p.id);
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', String(on));
  btn.replaceChild(icon('bookmark', on), btn.firstChild);
  btn.lastChild.textContent = on ? 'SAVED' : 'SAVE';
}

function renderPost(p, index) {
  const art = document.createElement('article');
  art.className = 'post-card' + (index === 0 ? ' featured' : '');

  if (seen.has(p.id)) {
    art.classList.add('in');
  } else {
    seen.add(p.id);
    art.style.transitionDelay = ((index % 3) * 80) + 'ms';
    reveal.observe(art);
  }

  const emb = document.createElement('div');
  emb.className = 'embedbox';
  emb.appendChild(embedEl(p.track_id));

  const body = document.createElement('div');
  body.className = 'post-body';

  const no = document.createElement('div');
  no.className = 'post-no';
  no.textContent = 'NO. ' + String(index + 1).padStart(3, '0');

  const txt = document.createElement('p');
  txt.className = 'post-msg';
  txt.textContent = p.message;

  const who = document.createElement('div');
  who.className = 'post-who';
  const name = p.is_anonymous ? 'ANONYMOUS' : (p.display_name || 'ANONYMOUS').toUpperCase();
  who.textContent = name + ' · ' + timeAgo(p.created_at).toUpperCase();

  // Like: shared count, one like per browser
  const like = actionButton('heart');
  like.addEventListener('click', async () => {
    const undo = liked.has(p.id);
    like.disabled = true;
    try {
      const data = await api(`/posts/${p.id}/like${undo ? '?undo=true' : ''}`, { method: 'POST' });
      p.likes = data.likes;
      if (undo) liked.delete(p.id); else liked.add(p.id);
      writeSet(LIKED_KEY, liked);
      paintLike(p, like);
    } catch (err) {
      feedErr.textContent = err.message;
    } finally {
      like.disabled = false;
    }
  });
  paintLike(p, like);

  // Save: a favorite kept in this browser only
  const save = actionButton('bookmark');
  save.addEventListener('click', () => {
    if (saved.has(p.id)) saved.delete(p.id); else saved.add(p.id);
    writeSet(SAVED_KEY, saved);
    paintSave(p, save);
    if (filter === 'saved') render();
  });
  paintSave(p, save);

  // Report
  const report = document.createElement('button');
  report.type = 'button';
  report.className = 'link-btn';
  report.textContent = 'REPORT';
  report.addEventListener('click', async () => {
    report.disabled = true;
    try {
      await api(`/posts/${p.id}/report`, { method: 'POST' });
      report.textContent = 'REPORTED';
    } catch (err) {
      report.disabled = false;
      feedErr.textContent = err.message;
    }
  });

  const actions = document.createElement('div');
  actions.className = 'post-actions';
  const group = document.createElement('div');
  group.className = 'group';
  group.append(like, save);
  actions.append(group, report);

  body.append(no, txt, who, actions);
  art.append(emb, body);
  return art;
}

function render() {
  [...grid.children].forEach(el => { if (el !== empty) el.remove(); });

  let list = posts.slice();
  if (filter === 'loved') list.sort((a, b) => b.likes - a.likes);
  if (filter === 'saved') list = list.filter(p => saved.has(p.id));

  empty.hidden = list.length > 0;
  emptyTitle.textContent = filter === 'saved' ? 'Nothing saved yet' : 'No notes yet';
  list.forEach((p, i) => grid.insertBefore(renderPost(p, i), empty));
}

chips.forEach(chip => {
  chip.addEventListener('click', () => {
    filter = chip.dataset.filter;
    chips.forEach(c => c.classList.toggle('on', c === chip));
    render();
  });
});

async function loadFeed() {
  feedErr.textContent = '';
  try {
    posts = await api('/posts');
    render();
  } catch (err) {
    feedErr.textContent = "Couldn't load the wall. Refresh to try again.";
  }
}

loadFeed();
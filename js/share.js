const linkInput = document.getElementById('link');
const previewBtn = document.getElementById('previewBtn');
const previewBox = document.getElementById('preview');
const linkErr = document.getElementById('err-link');
const msgInput = document.getElementById('msg');
const nameInput = document.getElementById('name');
const anonInput = document.getElementById('anon');
const postBtn = document.getElementById('postBtn');
const postErr = document.getElementById('err-post');
const formBox = document.getElementById('share-form');
const confirmBox = document.getElementById('confirm');
const tokenBox = document.getElementById('token');
const copyBtn = document.getElementById('copyBtn');

previewBtn.addEventListener('click', () => {
  linkErr.textContent = '';
  const m = linkInput.value.trim().match(TRACK_RE);
  if (!m) {
    linkErr.textContent = "That doesn't look like a Spotify track link.";
    previewBox.textContent = 'Song preview appears here';
    return;
  }
  previewBox.replaceChildren(embedEl(m[1]));
});

anonInput.addEventListener('change', () => {
  nameInput.disabled = anonInput.checked;
});

postBtn.addEventListener('click', async () => {
  postErr.textContent = '';
  postBtn.disabled = true;
  postBtn.textContent = 'Posting…';
  try {
    const data = await api('/posts', {
      method: 'POST',
      body: JSON.stringify({
        track_url: linkInput.value.trim(),
        message: msgInput.value,
        name: nameInput.value.trim() || null,
        anonymous: anonInput.checked,
      }),
    });
    tokenBox.textContent = data.delete_code;
    formBox.hidden = true;
    confirmBox.hidden = false;
    confirmBox.scrollIntoView({ behavior: 'smooth' });
    msgInput.value = '';
    nameInput.value = '';
    anonInput.checked = false;
    nameInput.disabled = false;
  } catch (err) {
    postErr.textContent = err.message;
  } finally {
    postBtn.disabled = false;
    postBtn.textContent = 'Post to the wall';
  }
});

copyBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(tokenBox.textContent);
    copyBtn.textContent = 'Copied';
  } catch (e) {
    copyBtn.textContent = 'Select and copy manually';
  }
});
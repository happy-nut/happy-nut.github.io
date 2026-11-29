/* Tags page: filter as you type (matches highlighted), switch order, and preview a tag's
   posts in the strip above the cloud. The strip keeps the last tag so you can reach its links. */
(() => {
  const cloud = document.getElementById('tags');
  const tools = document.getElementById('tag-tools');
  if (!cloud || !tools) return;

  const input = tools.querySelector('input');
  const total = tools.querySelector('.tag-total');
  const empty = document.querySelector('.tag-empty');
  const peek = document.querySelector('.tag-peek');
  const peekName = peek.querySelector('.tag-peek-name');
  const peekPosts = peek.querySelector('.tag-peek-posts');
  const buttons = [...tools.querySelectorAll('[data-sort]')];
  const tags = [...cloud.querySelectorAll('.tag-word')];
  const hovers = matchMedia('(hover: hover)').matches;

  const order = {
    count: (a, b) => b.dataset.count - a.dataset.count || a.dataset.name.localeCompare(b.dataset.name, 'ko'),
    name: (a, b) => a.dataset.name.localeCompare(b.dataset.name, 'ko'),
  };

  const replay = () => {
    cloud.classList.remove('is-in');
    void cloud.offsetWidth; // restart the entrance animation
    cloud.classList.add('is-in');
  };

  const sortBy = (key) => {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sort === key)));
    [...tags].sort(order[key]).forEach((t, i) => {
      t.style.setProperty('--i', Math.min(i, 40));
      cloud.appendChild(t);
    });
    replay();
  };

  const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  const filter = () => {
    const q = input.value.trim().toLowerCase();
    let shown = 0;
    tags.forEach((t) => {
      const name = t.dataset.name;
      const at = q ? name.toLowerCase().indexOf(q) : -1;
      const hit = !q || at >= 0;
      t.hidden = !hit;
      t.querySelector('.tag-name').innerHTML = at >= 0
        ? `${esc(name.slice(0, at))}<mark>${esc(name.slice(at, at + q.length))}</mark>${esc(name.slice(at + q.length))}`
        : esc(name);
      if (hit) shown += 1;
    });
    total.textContent = shown;
    empty.hidden = shown > 0;
  };

  const show = (t) => {
    if (peek.dataset.tag === t.dataset.name) return;
    peek.dataset.tag = t.dataset.name;
    const titles = JSON.parse(t.dataset.titles);
    const urls = JSON.parse(t.dataset.urls);
    peekName.href = t.href;
    peekName.innerHTML = `<span>#</span>${esc(t.dataset.name)}<sup>${titles.length}</sup>`;
    peekPosts.innerHTML = titles
      .slice(0, 4)
      .map((title, i) => `<li><a href="${esc(urls[i])}">${esc(title)}</a></li>`)
      .join('');
    peek.classList.remove('is-swap');
    void peek.offsetWidth;
    peek.classList.add('is-swap');
  };

  if (hovers) {
    tags.forEach((t) => {
      t.addEventListener('mouseenter', () => show(t));
      t.addEventListener('focus', () => show(t));
    });
  }

  buttons.forEach((b) => b.addEventListener('click', () => sortBy(b.dataset.sort)));
  input.addEventListener('input', filter);
  sortBy('count');
  if (hovers && tags.length) show(cloud.querySelector('.tag-word')); // open on the most-used tag
})();

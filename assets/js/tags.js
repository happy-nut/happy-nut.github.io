/* Tags page: filter as you type, and switch between most-used and alphabetical order. */
(() => {
  const cloud = document.getElementById('tags');
  const tools = document.getElementById('tag-tools');
  if (!cloud || !tools) return;

  const input = tools.querySelector('input');
  const total = tools.querySelector('.tag-total');
  const empty = document.querySelector('.tag-empty');
  const buttons = [...tools.querySelectorAll('[data-sort]')];
  const tags = [...cloud.querySelectorAll('.tag')];

  const order = {
    count: (a, b) => b.dataset.count - a.dataset.count || a.dataset.name.localeCompare(b.dataset.name, 'ko'),
    name: (a, b) => a.dataset.name.localeCompare(b.dataset.name, 'ko'),
  };

  const sortBy = (key) => {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sort === key)));
    [...tags].sort(order[key]).forEach((t, i) => {
      t.style.setProperty('--i', Math.min(i, 30));
      cloud.appendChild(t);
    });
    cloud.classList.remove('is-shuffling');
    void cloud.offsetWidth; // restart the entrance animation
    cloud.classList.add('is-shuffling');
  };

  const filter = () => {
    const q = input.value.trim().toLowerCase();
    let shown = 0;
    tags.forEach((t) => {
      const hit = !q || t.dataset.name.toLowerCase().includes(q);
      t.hidden = !hit;
      if (hit) shown += 1;
    });
    total.textContent = `${shown}개`;
    empty.hidden = shown > 0;
  };

  buttons.forEach((b) => b.addEventListener('click', () => sortBy(b.dataset.sort)));
  input.addEventListener('input', filter);
  sortBy('count');
})();

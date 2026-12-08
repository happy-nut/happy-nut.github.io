// Paste into drive.mjs --eval on an open /admin/ editor: pastes a 240x160 PNG from a synthetic clipboard into
// whichever body is showing (the live editor, or the #body textarea in MD mode), the way a phone's Paste does.
(async () => {
  const cv = Object.assign(document.createElement('canvas'), { width: 240, height: 160 });
  const cx = cv.getContext('2d');
  cx.fillStyle = '#e25c3b'; cx.fillRect(0, 0, 240, 160);
  cx.fillStyle = '#fff'; cx.font = '28px sans-serif'; cx.fillText('붙여넣기', 40, 90);
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  const dt = new DataTransfer();
  dt.items.add(new File([blob], 'image.png', { type: 'image/png' }));
  const t = document.querySelector('#body:not([hidden])') || document.querySelector('.ProseMirror');
  t.focus();
  t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  return `pasted into ${t.id || t.className}`;
})()

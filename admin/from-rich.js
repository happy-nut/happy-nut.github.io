// Tidies the markdown the live editor writes before it is saved. Shared by app.js and the verify skill's
// editor-roundtrip.js so both judge the same output.
(() => {
  const IMG = String.raw`!\[[^\]\n]*\]\([^)\s]*\)`;
  const prose = (s) => s
    .replace(new RegExp(`(${IMG})[ \\t]*(\\*[^*\\n]+\\*|_[^_\\n]+_)`, 'g'), '$1\n$2') // 사진 캡션은 바로 다음 줄
    .replace(new RegExp(`^(${IMG})(?![ \\t]*(\\{|$))`, 'gm'), '$1\n\n'); // 그 밖에 붙은 글은 다음 문단. {: w=… } 속성은 사진에 둔다
  // 코드 블록 안은 건드리지 않는다
  const outsideCode = (md, f) => md.split(/(^```[^\n]*\n[\s\S]*?^```[ \t]*$)/m).map((s, i) => (i % 2 ? s : f(s))).join('');
  window.fromRich = (md) => outsideCode(md, prose)
    .replace(/(\n(> ?)*([-*+]|\d+\.)[ \t]*)+\s*$/, '') // 끝에 남은 빈 목록 항목
    .trimEnd();
})();

// Tidies the markdown the live editor writes before it is saved. Shared by app.js and the verify skill's
// editor-roundtrip.js so both judge the same output.
(() => {
  const IMG = String.raw`!\[[^\]\n]*\]\([^)\s]*\)`;
  // 편집기는 연달은 사진과 뒤 글을 한 줄(`![](a)![](b)글`)로 내보낸다. 줄 맨 앞 사진을 하나씩 떼어 낸다.
  // 붙은 글은 다음 문단으로 보내고, {: w=… } 속성은 사진에 둔다.
  const head = new RegExp(`^(${IMG})(?![ \\t]*(\\{|$))[ \\t]*`);
  const splitLine = (line) => { const m = line.match(head); return m ? `${m[1]}\n\n${splitLine(line.slice(m[0].length))}` : line; };
  const prose = (s) => s
    .replace(new RegExp(`(${IMG})[ \\t]*(\\*[^*\\n]+\\*|_[^_\\n]+_)`, 'g'), '$1\n$2') // 사진 캡션은 바로 다음 줄
    .replace(/^.*$/gm, splitLine);
  // 코드 블록 안은 건드리지 않는다
  const outsideCode = (md, f) => md.split(/(^```[^\n]*\n[\s\S]*?^```[ \t]*$)/m).map((s, i) => (i % 2 ? s : f(s))).join('');
  window.fromRich = (md) => outsideCode(md, prose)
    .replace(/(\n(> ?)*([-*+]|\d+\.)[ \t]*)+\s*$/, '') // 끝에 남은 빈 목록 항목
    .trimEnd();
})();

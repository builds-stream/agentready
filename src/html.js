// Tiny forgiving HTML parser. No DOM, no dependencies. Nodes keep source offsets so
// files can be edited surgically instead of being re-serialised.
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const AUTOCLOSE = { p: ['p'], li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], tr: ['tr', 'td', 'th'], td: ['td', 'th'], th: ['td', 'th'], option: ['option'] };
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };

export const decode = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return NAMED[e] ?? m;
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : m;
});
export const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const squash = s => String(s).replace(/\s+/g, ' ').trim();

export function parse(html) {
  const root = { tag: '#root', attrs: {}, children: [], start: 0, openEnd: 0, closeStart: html.length, end: html.length };
  root.comments = [];
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const text = (from, to, raw) => {
    if (to > from) top().children.push({ tag: '#text', value: raw ? html.slice(from, to) : decode(html.slice(from, to)), start: from, end: to });
  };
  const token = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\?[^>]*>|<(\/?)([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let last = 0, m;
  while ((m = token.exec(html))) {
    text(last, m.index);
    last = token.lastIndex;
    if (!m[2]) {
      if (m[0].startsWith('<!--') && m[0].endsWith('-->')) root.comments.push({ start: m.index, end: last });
      continue;
    }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag !== tag) continue;
        for (const open of stack.splice(i)) { open.closeStart = m.index; open.end = m.index; }
        stack.at(-1).children.at(-1).end = last;
        break;
      }
      continue;
    }
    while (AUTOCLOSE[tag]?.includes(top().tag)) Object.assign(stack.pop(), { closeStart: m.index, end: m.index });
    const attrs = Object.create(null);
    for (const a of m[3].matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
      attrs[a[1].toLowerCase()] ??= decode(a[2] ?? a[3] ?? a[4] ?? '');
    }
    const node = { tag, attrs, children: [], start: m.index, openEnd: last, closeStart: last, end: last };
    top().children.push(node);
    if (VOID.has(tag) || m[3].endsWith('/') && tag !== 'script') continue;
    if (RAW.has(tag)) {
      const close = new RegExp(`</${tag}\\s*>`, 'ig');
      close.lastIndex = last;
      const found = close.exec(html);
      node.closeStart = found ? found.index : html.length;
      node.end = found ? close.lastIndex : html.length;
      if (node.closeStart > last) {
        const raw = html.slice(last, node.closeStart);
        node.children.push({ tag: '#text', value: tag === 'script' || tag === 'style' ? raw : decode(raw), start: last, end: node.closeStart });
      }
      last = token.lastIndex = node.end;
      continue;
    }
    stack.push(node);
  }
  text(last, html.length);
  for (const open of stack.slice(1)) open.closeStart = open.end = html.length;
  return root;
}

export function* walk(node, skip) {
  for (const child of node.children || []) {
    if (skip?.(child)) continue;
    yield child;
    yield* walk(child, skip);
  }
}
export const find = (node, test) => { for (const n of walk(node)) if (test(n)) return n; return null; };
export const findAll = (node, test) => [...walk(node)].filter(test);
export const textOf = node => node.tag === '#text' ? node.value
  : ['script', 'style', 'template'].includes(node.tag) ? ''
    : node.tag === 'img' ? ` ${node.attrs.alt || ''} `
      : node.children.map(textOf).join(['span', 'em', 'strong', 'b', 'i', 'a', 'code'].includes(node.tag) ? '' : ' ');

/** Apply [{ start, end, text }] edits to a string. */
export function splice(source, edits) {
  return edits.sort((a, b) => b.start - a.start || b.end - a.end)
    .reduce((s, e) => s.slice(0, e.start) + e.text + s.slice(e.end), source);
}

// Minimal shell tokenizer for policy checks. Not a full shell parser: it is
// deliberately conservative, and callers treat anything it cannot classify as unsafe.

/** Split a command line into segments (on ; && || | & newlines, and subshell markers). */
export function segments(command) {
  const segs = [];
  let cur = [];
  let tok = '';
  let quote = null;
  let hasTok = false;
  const pushTok = () => {
    if (hasTok) cur.push(tok);
    tok = '';
    hasTok = false;
  };
  const pushSeg = () => {
    pushTok();
    if (cur.length) segs.push(cur);
    cur = [];
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"' && i + 1 < command.length) tok += command[++i];
      else tok += c;
      continue;
    }
    if (c === "'" || c === '"') { quote = c; hasTok = true; continue; }
    if (c === '\\' && i + 1 < command.length) { tok += command[++i]; hasTok = true; continue; }
    if (c === '$' && command[i + 1] === '(') { pushSeg(); i++; continue; }
    if (c === '`' || c === '(' || c === ')' || c === '{' || c === '}') { pushSeg(); continue; }
    if (c === ';' || c === '\n' || c === '|' || c === '&') {
      // keep redirections like 2>&1 / &> intact as tokens
      if (c === '&' && (tok.endsWith('>') || command[i + 1] === '>')) { tok += c; hasTok = true; continue; }
      pushSeg();
      continue;
    }
    if (/\s/.test(c)) { pushTok(); continue; }
    tok += c;
    hasTok = true;
  }
  if (quote) throw new Error('unbalanced quotes in command');
  pushSeg();
  return segs;
}

/** Strip leading env assignments (FOO=bar cmd) and wrappers like `command`, `exec`, `time`, `sudo`. */
export function stripPrefix(seg) {
  let i = 0;
  while (i < seg.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(seg[i])) i++;
  while (i < seg.length && ['command', 'exec', 'time', 'nohup', 'sudo', 'env'].includes(seg[i])) i++;
  return seg.slice(i);
}

/** Redirection targets in a segment (> file, >> file, &> file, 2> file). */
export function redirections(seg) {
  const targets = [];
  for (let i = 0; i < seg.length; i++) {
    const m = seg[i].match(/^(?:\d*|&)>>?&?(.*)$/);
    if (!m) continue;
    if (m[1] === '' || /^\d$/.test(m[1])) {
      if (seg[i].endsWith('&')) continue; // 2>&1
      if (seg[i + 1] !== undefined && !/^\d$/.test(m[1])) targets.push(seg[++i]);
    } else if (!/^\d+$/.test(m[1])) {
      targets.push(m[1]);
    }
  }
  return targets;
}

export const SHELL_WRAPPERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'eval', 'xargs', 'source', '.']);

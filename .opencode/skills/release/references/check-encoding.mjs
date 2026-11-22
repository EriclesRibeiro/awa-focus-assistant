import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const output = Buffer.concat([
  execFileSync('git', ['ls-files', '-z'], { encoding: 'buffer' }),
  execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], {
    encoding: 'buffer',
  }),
]);
const files = output.toString('utf8').split('\0').filter(Boolean);
const textExtensions = /\.(ts|tsx|js|mjs|cjs|css|html|json|md|yml|yaml|txt|ps1|sh|svg)$/i;
const skip = /(^|\/)(node_modules|out|release|coverage|dist)\//;
const decoder = new TextDecoder('utf-8', { fatal: true });
const issues = [];
let scanned = 0;

for (const file of new Set(files)) {
  if (!existsSync(file) || !textExtensions.test(file) || skip.test(file)) {
    continue;
  }
  const buffer = readFileSync(file);
  if (buffer.includes(0)) {
    continue;
  }
  scanned += 1;
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    issues.push({ file, kind: 'utf8-bom' });
  }
  let text;
  try {
    text = decoder.decode(buffer);
  } catch (error) {
    issues.push({ file, kind: 'invalid-utf8', detail: String(error) });
    continue;
  }
  if (text.includes('\uFFFD')) {
    issues.push({ file, kind: 'replacement-char' });
  }
  const mojibake = text.match(
    /[ÃÂ][\u0080-\u00BF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018\u2019\u201A\u201C\u201D\u201E\u2020\u2021\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]/g,
  );
  if (mojibake) {
    issues.push({ file, kind: 'mojibake', detail: [...new Set(mojibake)].join('') });
  }
}

console.log(JSON.stringify({ scanned, issues }, null, 2));
if (issues.length > 0) {
  process.exitCode = 1;
}

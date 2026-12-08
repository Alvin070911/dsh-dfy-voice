// dsh-voice-studio · 文本切分与校验
//
// 切分口径（复核意见 4.2）：按段落/句号切，每段 200–300 字、最多 500 字。
// 不再按 60 字切——GPT 每个请求有约 8 秒固定开销，切太碎会明显变慢。
// 段内由服务端（text_split_method=cut5）再按标点切；Edge TTS 与 Studio 转换都按同一粒度走。

const PRIMARY = new Set(['。', '！', '？', '!', '?', '；', ';', '…', '\n']);
const SECONDARY = new Set(['，', ',', '、', '：', ':']);
// 句末标点后可能跟着收尾符号，要一起算进这一句
const TRAILERS = new Set(['”', '’', '"', "'", '）', ')', '】', ']', '》', '」', '』']);

export class TextError extends Error {
  constructor(message, code = 'TEXT_INVALID') {
    super(message);
    this.name = 'TextError';
    this.code = code;
  }
}

/** 展开 CRLF、压缩行内空白与连续空行；保留段落换行。 */
export function normalizeText(input) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/\r\n?/g, '\n')
    .replace(/[\t\u00a0\u3000]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 按字符（code point）计长度，不会把 emoji / 代理对切成两半。 */
export function charLength(text) {
  return [...String(text ?? '')].length;
}

function* iterateSentences(text) {
  let buf = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    buf += ch;
    let isEnd = PRIMARY.has(ch);
    // 英文句号只在后面是空白或结尾时算句末，避免切坏 3.14 / Mr.
    if (!isEnd && ch === '.' && (i + 1 >= text.length || /\s/.test(text[i + 1]))) isEnd = true;
    if (!isEnd) continue;
    while (i + 1 < text.length && PRIMARY.has(text[i + 1])) buf += text[(i += 1)];
    while (i + 1 < text.length && TRAILERS.has(text[i + 1])) buf += text[(i += 1)];
    yield buf;
    buf = '';
  }
  if (buf) yield buf;
}

/** 切成句子（每句自带句末标点）。 */
export function splitSentences(input) {
  const text = normalizeText(input);
  if (!text) return [];
  const out = [];
  for (const raw of iterateSentences(text)) {
    const sentence = raw.trim();
    if (sentence) out.push(sentence);
  }
  return out;
}

function hardSlice(text, max) {
  const chars = [...text];
  const out = [];
  for (let i = 0; i < chars.length; i += max) out.push(chars.slice(i, i + max).join(''));
  return out;
}

/** 在次级标点（逗号、顿号、冒号）处把超长句切成 <= max 的片段。 */
export function splitBySecondary(sentence, max) {
  const parts = [];
  let buf = '';
  for (const ch of sentence) {
    buf += ch;
    if (SECONDARY.has(ch)) {
      parts.push(buf);
      buf = '';
    }
  }
  if (buf) parts.push(buf);

  const out = [];
  let current = '';
  for (const part of parts) {
    if (charLength(part) > max) {
      if (current) {
        out.push(current);
        current = '';
      }
      out.push(...hardSlice(part, max));
      continue;
    }
    if (charLength(current) + charLength(part) > max) {
      if (current) out.push(current);
      current = part;
    } else {
      current += part;
    }
  }
  if (current) out.push(current);
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * 切分文本。
 * @param {string} input
 * @param {{targetChars?: number, hardMaxChars?: number}} [options]
 * @returns {string[]} 每段 <= hardMaxChars；正常情况按 targetChars 打包
 */
export function splitText(input, options = {}) {
  const target = Math.max(50, Math.trunc(options.targetChars ?? 300));
  const hardMax = Math.max(target, Math.trunc(options.hardMaxChars ?? 500));
  const sentences = splitSentences(input);
  if (!sentences.length) return [];

  const chunks = [];
  let current = '';

  const push = (value) => {
    const trimmed = value.trim();
    if (trimmed) chunks.push(trimmed);
  };

  for (const sentence of sentences) {
    const len = charLength(sentence);

    if (len > hardMax) {
      push(current);
      current = '';
      for (const piece of splitBySecondary(sentence, hardMax)) push(piece);
      continue;
    }

    if (!current) {
      current = sentence;
      continue;
    }
    if (charLength(current) + len <= target) {
      current += sentence;
      continue;
    }
    // 追加会超过目标长度：先收口。单句 <= hardMax，所以新段一定合规。
    push(current);
    current = sentence;
  }
  push(current);
  return chunks;
}

/** 校验并规范化待合成文本；失败抛出可读错误。 */
export function validateText(input, maxChars = 2000) {
  const text = normalizeText(input);
  if (!text) throw new TextError('text 为空：至少给 1 个字符', 'TEXT_EMPTY');
  const chars = charLength(text);
  if (chars > maxChars) {
    throw new TextError(`text 太长：${chars} 字，上限 ${maxChars} 字。请分段合成再自己拼接`, 'TEXT_TOO_LONG');
  }
  return { text, chars };
}

/** 给日志/返回值用的句子摘要，不泄露全文。 */
export function previewText(input, limit = 24) {
  const chars = [...String(input ?? '')];
  const head = chars.slice(0, limit).join('');
  return chars.length > limit ? `${head}…` : head;
}

import test from 'node:test';
import assert from 'node:assert/strict';

import { splitText, splitSentences, validateText, charLength, normalizeText, previewText, TextError } from '../lib/text.js';

const fill = (char, count) => char.repeat(count);
const lengths = (chunks) => chunks.map((chunk) => charLength(chunk));

test('短句不会被拆开', () => {
  const chunks = splitText('你好，我是大肥鱼。');
  assert.deepEqual(chunks, ['你好，我是大肥鱼。']);
});

test('200 字左右打包成一段（不再按 60 字切）', () => {
  const sentence = `${fill('啊', 48)}。`;
  const text = sentence.repeat(4); // 4 * 49 = 196
  const chunks = splitText(text);
  assert.equal(chunks.length, 1);
  assert.equal(charLength(chunks[0]), 196);
});

test('超过目标长度按句号打包，每段 <= 300', () => {
  const sentence = `${fill('啊', 48)}。`;
  const text = sentence.repeat(8); // 392 字
  const chunks = splitText(text);
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) assert.ok(charLength(chunk) <= 300, `段长 ${charLength(chunk)} 超过 300`);
  assert.equal(chunks.join(''), text);
});

test('单句超过 500 字时硬切，且不丢字', () => {
  const text = fill('啊', 650);
  const chunks = splitText(text);
  assert.deepEqual(lengths(chunks), [500, 150]);
  assert.equal(chunks.join(''), text);
});

test('超长句优先在逗号处切', () => {
  const clause = `${fill('啊', 49)}，`;
  const text = clause.repeat(14); // 700 字
  const chunks = splitText(text);
  for (const chunk of chunks) assert.ok(charLength(chunk) <= 500);
  assert.equal(chunks.join(''), text);
  for (const chunk of chunks.slice(0, -1)) assert.ok(chunk.endsWith('，'));
});

test('短段落合并成一段以省请求，长段落会切开', () => {
  // 两小段加起来远低于 300 字，合并（GPT 每个请求有固定开销，切太碎更慢）
  assert.deepEqual(splitText('第一段就这样结束。\n\n第二段也结束了。'), ['第一段就这样结束。第二段也结束了。']);

  const paragraph = `${fill('啊', 148)}。`; // 149 字
  const chunks = splitText(`${paragraph}\n\n${paragraph}\n\n${paragraph}`); // 447 字
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) assert.ok(charLength(chunk) <= 300);
  assert.equal(chunks.join('').replace(/\n/g, ''), `${paragraph}${paragraph}${paragraph}`);
});

test('句末收尾引号跟着句子走', () => {
  const sentences = splitSentences('他说：“今天天气不错。”然后走了。');
  assert.deepEqual(sentences, ['他说：“今天天气不错。”', '然后走了。']);
});

test('英文句末的句号能识别，小数点不误判', () => {
  const sentences = splitSentences('Pi is 3.14 roughly. That is fine.');
  assert.equal(sentences.length, 2);
  assert.match(sentences[0], /3\.14/);
});

test('硬上限小于目标长度时以目标长度兜底', () => {
  const chunks = splitText(fill('啊', 700), { targetChars: 300, hardMaxChars: 100 });
  for (const chunk of chunks) assert.ok(charLength(chunk) <= 300);
});

test('空文本切成空数组', () => {
  assert.deepEqual(splitText(''), []);
  assert.deepEqual(splitText('   \n\n  '), []);
});

test('validateText 拒绝空文本', () => {
  assert.throws(() => validateText('   '), (error) => {
    assert.ok(error instanceof TextError);
    assert.equal(error.code, 'TEXT_EMPTY');
    return true;
  });
});

test('validateText 拒绝超长文本并说明上限', () => {
  assert.throws(() => validateText(fill('啊', 2001), 2000), (error) => {
    assert.equal(error.code, 'TEXT_TOO_LONG');
    assert.match(error.message, /2000/);
    return true;
  });
});

test('validateText 返回规范化结果与字数', () => {
  const result = validateText('  你好，\r\n我是大肥鱼。  ');
  assert.equal(result.text, '你好，\n我是大肥鱼。');
  assert.equal(result.chars, 10);
});

test('charLength 按 code point 计数', () => {
  assert.equal(charLength('😀'), 1);
  assert.equal(charLength('𠮷'), 1);
  assert.equal(charLength('ab'), 2);
});

test('normalizeText 折叠多余空白但保留段落', () => {
  assert.equal(normalizeText('a\t\tb\r\n\r\n\r\nc'), 'a b\n\nc');
});

test('previewText 截断加省略号', () => {
  assert.equal(previewText('一二三四五六', 3), '一二三…');
  assert.equal(previewText('一二', 3), '一二');
});

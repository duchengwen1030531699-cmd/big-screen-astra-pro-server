import assert from 'node:assert/strict';
import { replyLanguage, needsChinese } from '../server/shared/workbench/agent/language.js';
import { localizedCompletion } from '../server/reply-language.js';
assert.equal(replyLanguage('What causes ocean tides?'), 'zh-CN');
assert.equal(replyLanguage('地球颜色改为红色'), 'zh-CN');
assert.equal(replyLanguage('请用中文回复'), 'zh-CN');
assert.equal(replyLanguage('Reply in English.'), 'follow-user');
assert.equal(replyLanguage('请用日语回答'), 'follow-user');
assert.equal(replyLanguage('Please respond in German.'), 'follow-user');
assert(needsChinese('The Earth is a planet in the solar system and the Moon orbits it.'));
assert(!needsChinese('已将地球主体改为红色，其他组件保持不变。'));
assert(!needsChinese('42'));
assert(!needsChinese('```js\nconst example = new THREE.Mesh(geometry, material);\n```'));
assert(needsChinese('これは日本語で書かれた説明です。'));
const answer = (content) => ({
  message: { role: 'assistant', content, tool_calls: [] },
  usage: { input_tokens: 2, output_tokens: 3 },
  finishReason: 'stop',
});
let calls = 0,
  resets = 0,
  shown = '';
const r = await localizedCompletion(
  async (messages, options) => {
    calls++;
    const text =
      calls === 1
        ? 'The globe is now red and all other components remain unchanged.'
        : '地球主体已改为红色，其他组件保持不变。';
    for (const chunk of text.match(/.{1,5}/g)) options.onDelta(chunk);
    return answer(text);
  },
  [],
  {
    onDelta: (t) => (shown += t),
    onReset: () => {
      resets++;
      shown = '';
    },
  }
);
assert.equal(calls, 2);
assert.equal(resets, 1);
assert.equal(shown, r.message.content);
assert(!shown.includes('The globe'));
assert.equal(r.usage.input_tokens, 4);
calls = 0;
const en = await localizedCompletion(
  async () => {
    calls++;
    return answer('The globe is now red and all other components remain unchanged.');
  },
  [],
  { requireChinese: false }
);
assert.equal(calls, 1);
assert(en.message.content.startsWith('The globe'));
calls = 0;
const toolReply = await localizedCompletion(async () => {
  calls++;
  return {
    ...answer('I will update the globe material and inspect its rendered color.'),
    message: { content: '', tool_calls: [{ id: 'a' }] },
  };
}, []);
assert.equal(calls, 1);
assert.equal(toolReply.message.tool_calls.length, 1);
await assert.rejects(
  localizedCompletion(
    async () => answer('The globe is red and all other components remain unchanged.'),
    []
  ),
  (e) => e.code === 'REPLY_LANGUAGE'
);
console.log(
  'Reply language: Chinese default, explicit foreign-language requests, code/numeric exceptions, non-Chinese draft suppression, streamed Chinese rewrite, tool-pass preservation and failed rewrite rejection passed.'
);

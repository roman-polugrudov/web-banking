// Which AI answers in the chat (D221): CHAT_PROVIDER picks Claude or
// Cloudflare, and the bot's own words about itself follow it.
import request = require('supertest');
import { afterEach, describe, expect, it } from '@jest/globals';
import { setLangfuseTracerProvider } from '@langfuse/tracing';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace-base';
import { planAssistantEval } from '../src/admin/assistant-eval-suite';
import { planEval } from '../src/admin/eval-plan';
import { loginFor } from '../src/admin/eval-wiring';
import { createChatModel } from '../src/chat-model';
import { chatRules, GEMMA } from '../src/chat-rules';
import { loadChat } from '../src/config-chat';
import * as limits from '../src/limits';
import { CLOUDFLARE_MODEL } from '../src/llm-cloudflare';
import { promptVersion, startTracing } from '../src/tracing';
import { fakeClaude } from './claude-helpers';
import { buildApp } from './helpers';

const claudeKey = ['sk', 'ant', 'test-only'].join('-');
const login = { accountId: '0123456789abcdef'.repeat(2), token: 'test-only-token' };
const cloudflare = {
  CHAT_PROVIDER: 'cloudflare',
  CHAT_CLOUDFLARE_ACCOUNT_ID: login.accountId,
  CHAT_CLOUDFLARE_API_TOKEN: login.token,
};

afterEach(() => {
  setLangfuseTracerProvider(null); // tracing off again
});

describe('CHAT_PROVIDER', () => {
  it('cloudflare: its login, and never the Claude key, so no assistant', () => {
    const chat = loadChat({ ...cloudflare, CHAT_ANTHROPIC_API_KEY: claudeKey });
    expect(chat.cloudflare).toEqual(login);
    expect(chat.chatKey).toBeUndefined();
    expect(chat.off.join('\n')).not.toMatch(/Chat is off/);
    expect(chat.off.join('\n')).toMatch(/The assistant is off.*CHAT_PROVIDER/);
  });

  it('unset, empty or claude: Claude, even with a Cloudflare login', () => {
    for (const provider of [undefined, '', 'claude']) {
      const env = { ...cloudflare, CHAT_PROVIDER: provider, CHAT_ANTHROPIC_API_KEY: claudeKey };
      const chat = loadChat(env);
      expect(chat.chatKey).toBe(claudeKey);
      expect(chat.cloudflare).toBeUndefined();
      expect(chat.off.join('\n')).not.toMatch(/Chat is off|assistant is off/);
    }
  });

  it.each([
    ['another name', { CHAT_PROVIDER: 'groq' }, 'CHAT_PROVIDER'],
    ['no account id', { CHAT_CLOUDFLARE_ACCOUNT_ID: '' }, 'CHAT_CLOUDFLARE_ACCOUNT_ID'],
    // It goes into the address, so a path in it could reach another API.
    ['a path as the id', { CHAT_CLOUDFLARE_ACCOUNT_ID: '../user/x' }, 'CHAT_CLOUDFLARE_ACCOUNT_ID'],
    ['no token', { CHAT_CLOUDFLARE_API_TOKEN: undefined }, 'CHAT_CLOUDFLARE_API_TOKEN'],
    ['a line break', { CHAT_CLOUDFLARE_API_TOKEN: 'test-only-token\n' }, 'CHAT_CLOUDFLARE_API_TOKEN'],
  ])('%s: chat is off, and the log names the setting only', (_name, bad, setting) => {
    const chat = loadChat({ ...cloudflare, CHAT_ANTHROPIC_API_KEY: claudeKey, ...bad });
    expect(chat.chatKey).toBeUndefined();
    expect(chat.cloudflare).toBeUndefined();
    expect(chat.off.join('\n')).toMatch(new RegExp(`Chat is off.*${setting}`));
    expect(chat.off.join('\n')).not.toMatch(/test-only|groq|\.\.\/user/);
  });
});

describe('the bot on Cloudflare', () => {
  it('its rules name Gemma, never Claude; Claude’s never name Gemma', () => {
    const rules = chatRules(limits, GEMMA);
    expect(rules).toContain('Gemma, an AI model made by Google');
    expect(rules).toContain('Cloudflare');
    expect(rules).not.toContain('Claude');
    expect(rules).toContain('one JSON object');
    expect(chatRules()).toContain('Claude, an AI made by Anthropic');
    expect(chatRules()).not.toMatch(/Gemma|Cloudflare/);
  });

  it('a visitor gets its answer; the trace names its model and prompt', async () => {
    const exporter = new InMemorySpanExporter();
    const baseUrl = 'https://langfuse.invalid';
    const processor = startTracing({ publicKey: 'pk', secretKey: 'sk', baseUrl }, exporter);
    const content = JSON.stringify({ kind: 'answered', answer: 'Hello.' });
    const choices = [{ message: { content }, finish_reason: 'stop' }];
    const usage = { prompt_tokens: 1, completion_tokens: 1 };
    const fake = fakeClaude({ status: 200, body: { choices, usage } });
    const { app } = await buildApp({}, createChatModel(login, { fetch: fake.fetch }));
    const res = await request(app).post('/api/chat/visitor').send({ message: 'Hi' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: 'answered', answer: 'Hello.' });
    const rules = chatRules(limits, GEMMA);
    expect(fake.calls[0]!.url).toMatch(/^https:\/\/api\.cloudflare\.com\//);
    expect(fake.calls[0]!.body.messages).toEqual([
      { role: 'system', content: rules },
      { role: 'user', content: 'Hi' },
    ]);
    await processor.forceFlush();
    expect(exporter.getFinishedSpans()[0]!.attributes).toMatchObject({
      'langfuse.observation.model.name': CLOUDFLARE_MODEL,
      'langfuse.trace.metadata.promptVersion': promptVersion(rules),
    });
  });

  it('the eval gives Gemma its own rules and settings, breaks too', () => {
    const plan = planEval(['cases', '--model', CLOUDFLARE_MODEL]);
    expect(plan.rules).toBe(chatRules(limits, GEMMA));
    // Part of a file name, so no `/`; its thinking is off, not "medium".
    expect(plan.settings).toBe(`${CLOUDFLARE_MODEL}_${plan.version}_no-thinking`);
    expect(plan.settings).not.toContain('/');
    const broken = planEval(['cases', '--model', CLOUDFLARE_MODEL, '--break', 'PASSCODE_TRIES=9']);
    expect(broken.rules).toBe(chatRules({ ...limits, PASSCODE_TRIES: 9 }, GEMMA));
    expect(broken.normal).toBe(plan.settings);
  });

  it('the eval never mixes the two up; the assistant never runs on Gemma', () => {
    expect(loginFor(CLOUDFLARE_MODEL, { cloudflare: login })).toBe(login);
    expect(loginFor('claude-haiku-5-5', { chatKey: claudeKey })).toBe(claudeKey);
    expect(() => loginFor(CLOUDFLARE_MODEL, { chatKey: claudeKey })).toThrow(/CHAT_PROVIDER/);
    expect(() => loginFor('claude-haiku-5-5', { cloudflare: login })).toThrow(/CHAT_PROVIDER/);
    expect(() => planAssistantEval(['cases', '--model', CLOUDFLARE_MODEL])).toThrow(/--model/);
  });
});

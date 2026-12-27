// E2E only (D217): stand-ins for the four services outside our server.
// Only the outside is fake: masking, traces, caps, cards and tokens run
// for real. start-api.mjs passes these to createApp; server.ts, the only
// file production starts, has no way to reach them.
//
// Both fake Claudes pick a reply by a word in the last question, so a test
// reads on its own: "weather" = off topic, "parking" = unknown, "outage" =
// Claude is down (503).
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const OFF_TOPIC = { kind: 'off_topic', answer: 'I can only help with banking.' };
const UNKNOWN = { kind: 'unknown', answer: 'I do not know that one.' };

/** The reply for these words, or undefined = a normal answer. */
function byWord(question, down) {
  if (/outage/i.test(question)) throw down();
  if (/weather/i.test(question)) return OFF_TOPIC;
  if (/parking/i.test(question)) return UNKNOWN;
  return undefined;
}

/** Keeps each mail as one JSON line in `file`, for e2e/mail.ts to read. */
export function fakeMailer(folder, file) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, '');
  const keep = (mail) => appendFileSync(file, `${JSON.stringify(mail)}\n`);
  return {
    sendPasscode: async (to, code) => keep({ to, code }),
    sendCallInvite: async (to, topic, link) => keep({ to, topic, link }),
  };
}

/** The visitors' FAQ bot (llm.ts). `Down` = LlmUnavailableError. */
export const fakeFaq = (Down) => ({
  async answer({ turns }) {
    const question = turns.at(-1)?.content ?? '';
    const reply = byWord(question, () => new Down('E2E: down'));
    const usage = { inputTokens: 1, outputTokens: 1 };
    return { ...(reply ?? { kind: 'answered', answer: `FAQ: ${question}` }), usage };
  },
});

/** The assistant's Claude: the one method its graph uses. "Send ₪1.50 to
 * a@b.com" asks for that transfer, "balance" reads the balance; after a
 * tool ran, it repeats what the tool returned. */
export function fakeAssistant({ AIMessage }) {
  const call = (name, args) =>
    new AIMessage({ content: '', tool_calls: [{ name, args, id: randomUUID(), type: 'tool_call' }] });
  const say = (reply) => new AIMessage(JSON.stringify(reply));
  async function invoke(messages) {
    const last = messages.at(-1);
    if (last.getType() === 'tool') return say({ kind: 'answered', answer: `Result: ${last.text}` });
    const question = last.text;
    const reply = byWord(question, () => new Error('E2E: down'));
    if (reply) return say(reply);
    const send = /send ₪(\d+)\.(\d{2}) to (\S+@\S+\.\w+)/i.exec(question);
    if (send) {
      const [, shekels, agorot, toEmail] = send;
      return call('send_money', { toEmail, amountAgorot: Number(shekels) * 100 + Number(agorot) });
    }
    if (/balance/i.test(question)) return call('get_balance', {});
    return say({ kind: 'answered', answer: `Assistant: ${question}` });
  }
  return { bindTools: () => ({ invoke }) };
}

/** Langfuse: takes every trace and score, and keeps none. The tracing code
 * runs for real, since an answer without a trace takes no vote (D145). */
export async function fakeLangfuse(port) {
  const server = createServer((req, res) => {
    req.resume(); // read the body to its end, or the sender waits
    req.on('end', () => res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}'));
  });
  await new Promise((ready) => server.listen(port, '127.0.0.1', ready));
  return { publicKey: 'pk-e2e', secretKey: 'sk-e2e', baseUrl: `http://127.0.0.1:${port}` };
}

/** A JaaS account that does not exist, with a key made for this run: our
 * tokens are signed for real, and 8x8 would refuse them. */
export function fakeCalls(mailTo) {
  const appId = 'vpaas-magic-cookie-e2e';
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { appId, keyId: `${appId}/e2e`, privateKey, mailTo };
}

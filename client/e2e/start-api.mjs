// E2E only (D110): the real API (server/dist) on a throwaway in-memory
// MongoDB, with test-only seed users (D98, D108) and fakes for the
// services outside it (D217, fakes.mjs). Atlas, Claude, Langfuse, JaaS and
// the mail provider are never reached.
// Playwright starts this (playwright.config.ts) and stops it after the run.
// `createRequire` = a CommonJS `require` that resolves from a given file.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { fakeAssistant, fakeCalls, fakeFaq, fakeLangfuse, fakeMailer } from './fakes.mjs';

// Only the server declares mongodb-memory-server, so resolve it from
// there, not from client/ (that worked only through npm hoisting).
const fromServer = createRequire(new URL('../../server/package.json', import.meta.url));
const { MongoMemoryReplSet } = fromServer('mongodb-memory-server');
const { createConnection } = fromServer('mongoose');
const built = (name) => fromServer(`./dist/src/${name}.js`);
// The mongod the server tests use, already cached. One version, kept in
// server/package.json ("config"), never copied here.
const { config: versions } = fromServer('./package.json');
process.env.MONGOMS_VERSION ??= versions.mongodbMemoryServer.version;
// Transactions (D101) need a replica set on wiredTiger.
const db = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
// Stop mongod with this process.
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => void db.stop().then(() => process.exit(0)));

const PORT = 3100; // port 3000 is taken by another server on this machine
// Throwaway values: nothing here is a real secret.
const config = {
  passcodeKey: 'e2e-only-passcode-key-0123456789-abcdefghijk',
  jwtSecret: 'e2e-only-jwt-secret-9876543210-ZYXWVUTSRQPON',
  secureCookies: false, // http on localhost
  appOrigin: 'http://localhost:4173', // vite preview: same site, other origin (D7)
};

// From here on, the steps of server.ts, in its order, with the fakes.
const { assistantOn, LEAKY_SETTINGS } = built('assistant/wiring');
// One of these in the developer's shell would make LangChain send or print
// every prompt; `createAssistant`, which refuses them, is not used here.
for (const name of LEAKY_SETTINGS) delete process.env[name];
const { startTracing, traceLlm } = built('tracing');
const langfuse = await fakeLangfuse(PORT + 1);
startTracing({ ...langfuse, environment: 'e2e' });
const connection = await createConnection(db.getUri('webbanking-e2e')).asPromise();
const store = await built('store/mongo/store').createMongoStore(connection);
const checkpointers = await built('store/mongo/checkpointers').openCheckpointers(connection);
if (!checkpointers) throw new Error('E2E: the assistant has no checkpointers');
await built('seed').seedUsers(store, {
  email: 'sender@example.com',
  receiverEmail: 'receiver@example.com',
  password: 'e2e seed password only',
});
const clock = built('clock').systemClock;
const sockets = built('sockets').createSockets({ config, clock });
const { notifier } = sockets;
const model = fakeAssistant(fromServer('@langchain/core/messages'));
const folder = fileURLToPath(new URL('./dist', import.meta.url));
const app = built('app').createApp({
  store,
  mailer: fakeMailer(folder, `${folder}/mails.jsonl`),
  clock,
  config,
  notifier,
  chat: {
    llm: traceLlm(fakeFaq(built('llm').LlmUnavailableError), 'e2e-fake'),
    rules: built('chat-rules').chatRules(),
  },
  scores: built('scores').createScoreSink(langfuse, 'e2e'),
  assistant: assistantOn({ store, clock, notifier }, model, checkpointers),
  calls: fakeCalls('support@example.com'),
});
const server = createServer(app);
sockets.attach(server);
server.listen(PORT, () => console.log(`E2E API on http://localhost:${PORT}/api`));

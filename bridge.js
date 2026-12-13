import { setupClients } from './clients.js';
export { setupClients };
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Worker } from 'node:worker_threads';
import { join } from 'node:path';

export function setupIndex(dir, profile, home) {
  const file = join(profile, 'research-e5-v1.sqlite');
  const config = {
    command: process.execPath,
    args: [join(dir, 'server.cjs'), file],
    env: { ELECTRON_RUN_AS_NODE: '1' },
  };
  const clients = setupClients(home, config);
  let worker,
    ticket = 0;
  const waiting = new Map();
  function start() {
    const instance = new Worker(join(dir, 'index-worker.cjs'), { workerData: file });
    instance.on('message', ({ ticket, value, error }) => {
      const callback = waiting.get(ticket);
      waiting.delete(ticket);
      if (!callback) return;
      if (error) callback.reject(Error('عملیات نمایه انجام نشد. فضای آزاد دستگاه را بررسی کنید.'));
      else callback.resolve(value);
    });
    instance.on('error', () => {});
    instance.on('exit', () => {
      if (instance !== worker) return;
      worker = null;
      for (const entry of waiting.values()) entry.reject(Error('اتصال به نمایه قطع شد.'));
      waiting.clear();
    });
    return instance;
  }
  return async (request) => {
    if (request.action === 'config') return config;
    if (request.action === 'client') return clients(request);
    if (request.action === 'test') {
      const client = new Client({ name: 'luma-check', version: LUMA_VERSION });
      const transport = new StdioClientTransport({ ...config, stderr: 'ignore' });
      try {
        await client.connect(transport, { timeout: 10000 });
        const list = await client.listTools();
        const result = await client.callTool({ name: 'list_books', arguments: {} });
        if (result.isError) throw Error('ابتدا دسترسی ایجنت‌ها را روشن کنید.');
        const books = result.structuredContent.results;
        const sample = books.find((book) => book.passages > 0);
        const probe = await client.callTool({
          name: 'search_books',
          arguments: { query: 'کتاب', limit: 1, ...(sample ? { bookId: sample.bookId } : {}) },
        });
        if (probe.isError || (sample && !probe.structuredContent?.results?.length))
          throw Error('سرور پاسخ می‌دهد، اما جست‌وجوی معنایی اجرا نشد. نصب برنامه را بررسی کنید.');
        return { tools: list.tools.length, books: books.length };
      } finally {
        await client.close();
      }
    }
    worker ??= start();
    return new Promise((resolve, reject) => {
      waiting.set(++ticket, { resolve, reject });
      worker.postMessage({ ticket, request });
    });
  };
}

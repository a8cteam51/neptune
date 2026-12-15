/** Gives Claude a set of tools over MCP: one HTTP address on this Mac that answers only who has the token. */
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

export type ToolResult = { isError?: boolean; content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] };
type Schema = { type?: string; enum?: string[]; description?: string; properties?: Record<string, Schema>; items?: Schema; required?: string[] };
export interface Tool {
  name: string;
  description: string;
  properties: Record<string, Schema>;
  required?: string[];
  run(args: any): Promise<ToolResult>;
}

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const MAX_BODY = 4 * 1024 * 1024;

/** What is wrong with a value, or null. */
function wrong(value: unknown, schema: Schema, at: string): string | null {
  const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  if (schema.type && type !== schema.type) return `${at} must be ${schema.type === 'object' || schema.type === 'array' ? 'an' : 'a'} ${schema.type}.`;
  if (schema.enum && !schema.enum.includes(value as string)) return `${at} must be one of ${schema.enum.join(', ')}.`;
  if (type === 'array') return (value as unknown[]).map((item, i) => wrong(item, schema.items ?? {}, `${at}[${i}]`)).find(Boolean) ?? null;
  if (type !== 'object') return null;
  const given = value as Record<string, unknown>;
  const missing = schema.required?.find((key) => given[key] === undefined);
  if (missing) return `${missing} is missing.`;
  return Object.entries(given).map(([key, item]) => (schema.properties?.[key] ? wrong(item, schema.properties[key], key) : `There is no ${key}.`)).find(Boolean) ?? null;
}

async function body(request: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > MAX_BODY) throw new Error('too large');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

export async function serveTools(name: string, tools: Tool[]): Promise<{ url: string; token: string; close(): void }> {
  const token = randomBytes(32).toString('hex');
  const schemas = new Map(tools.map((tool) => [tool.name, { type: 'object', properties: tool.properties, required: tool.required ?? [] }]));
  // There is one page, so calls run one after the other, whoever makes them.
  let last: Promise<unknown> = Promise.resolve();

  const call = ({ name: wanted, arguments: args = {} }: { name: string; arguments?: object }): Promise<ToolResult> => {
    const failed = (message: string): ToolResult => ({ isError: true, content: [{ type: 'text', text: message }] });
    const tool = tools.find((item) => item.name === wanted);
    if (!tool) return Promise.resolve(failed(`There is no tool ${wanted}.`));
    const problem = wrong(args, schemas.get(wanted)!, 'The input');
    if (problem) return Promise.resolve(failed(problem));
    const result = last.then(() => tool.run(args)).catch((error) => failed(error instanceof Error ? error.message : String(error)));
    last = result;
    return result;
  };

  const answer = async (method: string, params: any): Promise<object> => {
    if (method === 'initialize') return { protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name, version: '1.0.0' } };
    if (method === 'ping') return {};
    if (method === 'tools/list') return { tools: tools.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: schemas.get(tool.name), _meta: { 'anthropic/maxResultSizeChars': 60_000 } })) };
    if (method === 'tools/call') return call(params);
    throw Object.assign(new Error(`No method ${method}`), { code: -32601 });
  };

  const server = createServer(async (request, response) => {
    const end = (status: number, value?: object) => { response.writeHead(status, value ? { 'content-type': 'application/json' } : {}).end(value && JSON.stringify(value)); };
    if (request.headers.authorization !== `Bearer ${token}`) return end(401);
    if (request.method !== 'POST') return end(405);
    let message: { id?: string | number; method?: string; params?: unknown };
    try { message = JSON.parse(await body(request)); } catch { return end(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not a JSON message' } }); }
    // A notification, or an answer to something never asked: nothing to say.
    if (message.id === undefined || !message.method) return end(202);
    try {
      end(200, { jsonrpc: '2.0', id: message.id, result: await answer(message.method, message.params) });
    } catch (error) {
      end(200, { jsonrpc: '2.0', id: message.id, error: { code: (error as { code?: number }).code ?? -32603, message: (error as Error).message } });
    }
  });
  // A call can take two minutes; nothing here should give up on it first.
  server.requestTimeout = 0;
  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, token, close: () => { server.close(); server.closeAllConnections(); } };
}

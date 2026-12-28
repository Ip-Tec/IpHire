import { SERVER_INSTRUCTIONS } from './instructions';
import { tools } from './tools';
import { errorMessage } from '@/lib/utils';

// A small, stateless MCP server over Streamable HTTP: every request is one
// JSON-RPC message (or a batch) and every answer is plain JSON. No sessions
// and no server-sent events are needed for request/response tools.

export const SUPPORTED_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const SERVER_INFO = { name: 'iphire', title: 'IP Hire', version: '0.1.0' };

type Id = string | number | null;
interface RpcMessage {
  jsonrpc?: string;
  id?: Id;
  method?: string;
  params?: Record<string, unknown>;
}
export type RpcReply = { jsonrpc: '2.0'; id: Id } & ({ result: unknown } | { error: { code: number; message: string } });

const failure = (id: Id, code: number, message: string): RpcReply => ({ jsonrpc: '2.0', id, error: { code, message } });

async function callTool(userId: string, params: Record<string, unknown>) {
  const tool = tools.find((t) => t.name === params.name);
  if (!tool) return null;
  const args = params.arguments && typeof params.arguments === 'object' ? (params.arguments as Record<string, unknown>) : {};
  try {
    const output = await tool.run(userId, args);
    return {
      content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
      structuredContent: output,
      isError: false,
    };
  } catch (err) {
    console.error(`[MCP] ${tool.name} failed:`, err);
    return { content: [{ type: 'text', text: `IP Hire could not run ${tool.name}: ${errorMessage(err)}` }], isError: true };
  }
}

/** Answers one JSON-RPC message. Returns null for notifications, which get no answer. */
export async function handleMessage(userId: string, message: RpcMessage): Promise<RpcReply | null> {
  if (!message || typeof message !== 'object' || typeof message.method !== 'string') {
    return failure(message?.id ?? null, -32600, 'Invalid request');
  }
  const isNotification = message.id === undefined;
  if (isNotification) return null;

  const id = message.id ?? null;
  const params = message.params && typeof message.params === 'object' ? message.params : {};

  switch (message.method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: SERVER_INSTRUCTIONS,
        },
      };
    }
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: tools.map((t) => ({
            name: t.name,
            title: t.title,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: t.annotations,
          })),
        },
      };
    case 'tools/call': {
      const result = await callTool(userId, params);
      if (!result) return failure(id, -32602, `Unknown tool: ${String(params.name)}`);
      return { jsonrpc: '2.0', id, result };
    }
    default:
      return failure(id, -32601, `Method not found: ${message.method}`);
  }
}

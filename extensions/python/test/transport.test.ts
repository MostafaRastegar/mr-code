import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { JsonRpcConnection } from '../src/lsp/transport';

test('json rpc transport performs request/response round trip', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mrcode-lsp-transport-'));
  const serverScript = join(dir, 'server.js');
  // Simpler: verify request/response round trip with an inline echo server.
  writeFileSync(
    serverScript,
    `let buffer=Buffer.alloc(0);process.stdin.on('data',chunk=>{buffer=Buffer.concat([buffer,chunk]);for(;;){const i=buffer.indexOf('\\r\\n\\r\\n');if(i<0)return;const m=/Content-Length:\\s*(\\d+)/i.exec(buffer.subarray(0,i).toString());const len=Number(m[1]);const total=i+4+len;if(buffer.length<total)return;const msg=JSON.parse(buffer.subarray(i+4,total).toString());buffer=buffer.subarray(total);const send=o=>{const b=JSON.stringify(o);process.stdout.write('Content-Length: '+Buffer.byteLength(b)+'\\r\\n\\r\\n'+b)};if(msg.method==='initialize')send({jsonrpc:'2.0',id:msg.id,result:{capabilities:{}}});else if(msg.method==='echo')send({jsonrpc:'2.0',id:msg.id,result:msg.params});}});`
  );
  const connection = new JsonRpcConnection();
  connection.start(process.execPath, [serverScript], {});
  try {
    const result = await connection.request<{ capabilities: Record<string, unknown> }>('initialize', {});
    assert.deepEqual(result, { capabilities: {} });
    const echo = await connection.request<{ value: number }>('echo', { value: 42 });
    assert.deepEqual(echo, { value: 42 });
  } finally {
    connection.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

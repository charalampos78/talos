import { spawn } from 'node:child_process';
import { config } from '../config.js';

const [dockerBin, ...dockerPre] = config.dockerCmd.split(' ');

// Run a docker command; resolves { code, out }. onData streams output (build logs).
export function docker(args, { onData, timeoutMs = 15 * 60 * 1000, input } = {}) {
  return new Promise((resolve) => {
    const p = spawn(dockerBin, [...dockerPre, ...args], { env: { ...process.env, DOCKER_BUILDKIT: '1' } });
    let out = '';
    const push = (d) => { const s = d.toString(); out += s; onData?.(s); };
    p.stdout.on('data', push);
    p.stderr.on('data', push);
    const t = setTimeout(() => { p.kill('SIGKILL'); push('\n[talos] timed out\n'); }, timeoutMs);
    p.on('close', (code) => { clearTimeout(t); resolve({ code, out }); });
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, out: out + e.message }); });
    if (input) { p.stdin.write(input); p.stdin.end(); }
  });
}

export async function dockerOk(args, opts) {
  const r = await docker(args, opts);
  if (r.code !== 0) throw new Error(`docker ${args[0]} failed: ${r.out.slice(-2000)}`);
  return r.out.trim();
}

export async function containerState(name) {
  const r = await docker(['inspect', '-f', '{{.State.Status}}', name]);
  return r.code === 0 ? r.out.trim() : null; // running | exited | created | null
}

import fs from 'node:fs';
import path from 'node:path';

// Figures out how to run a project. Users (or their AI) can override with talos.json:
// { "runtime": "static|node|python|docker", "build": "npm run build", "start": "node server.js", "output": "dist" }
export function detectRuntime(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return null; } };
  let manifest = {};
  if (has('talos.json')) {
    try { manifest = JSON.parse(read('talos.json')); } catch { throw new Error('talos.json is not valid JSON'); }
  }

  if (manifest.runtime === 'docker' || (!manifest.runtime && has('Dockerfile'))) {
    return { runtime: 'docker', ...manifest };
  }

  if (manifest.runtime === 'node' || manifest.runtime === 'static-build' || (!manifest.runtime && has('package.json'))) {
    let pkg = {};
    try { pkg = JSON.parse(read('package.json') || '{}'); } catch { throw new Error('package.json is not valid JSON'); }
    const scripts = pkg.scripts || {};
    const start = manifest.start || (scripts.start ? 'npm start' : (pkg.main && has(pkg.main) ? `node ${pkg.main}` : (has('server.js') ? 'node server.js' : null)));
    const build = manifest.build ?? (scripts.build ? 'npm run build' : null);
    if (start && manifest.runtime !== 'static-build') {
      return { runtime: 'node', start, build };
    }
    if (build) {
      // A front-end project (Vite, CRA, Next export...) with no server: build it, serve the output.
      return { runtime: 'static-build', build, output: manifest.output || null };
    }
    if (has('index.html')) return { runtime: 'static', output: '.' };
    throw new Error('package.json has no "start" or "build" script and there is no server.js/index.html');
  }

  if (manifest.runtime === 'python' || (!manifest.runtime && (has('requirements.txt') || has('pyproject.toml') || has('app.py') || has('main.py')))) {
    let start = manifest.start;
    const procfile = read('Procfile');
    if (!start && procfile) start = procfile.match(/^web:\s*(.+)$/m)?.[1];
    if (!start) {
      const reqs = (read('requirements.txt') || '').toLowerCase();
      const entry = has('main.py') ? 'main' : has('app.py') ? 'app' : null;
      if (!entry) throw new Error('Python project needs main.py or app.py (or a "start" command in talos.json / Procfile)');
      if (reqs.includes('fastapi') || reqs.includes('uvicorn')) start = `uvicorn ${entry}:app --host 0.0.0.0 --port $PORT`;
      else if (reqs.includes('flask') && reqs.includes('gunicorn')) start = `gunicorn -b 0.0.0.0:$PORT ${entry}:app`;
      else start = `python ${entry}.py`;
    }
    return { runtime: 'python', start };
  }

  if (manifest.runtime === 'static' || has('index.html')) {
    return { runtime: 'static', output: manifest.output || '.' };
  }

  throw new Error('Could not detect app type. Include index.html (static site), package.json (Node), requirements.txt/main.py (Python), or a Dockerfile.');
}

const sh = (cmd) => JSON.stringify(['sh', '-c', cmd]);

export function dockerfileFor(spec) {
  if (spec.runtime === 'node') {
    return `FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY . .
${spec.build ? `RUN ${spec.build}` : ''}
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ${sh(spec.start)}
`;
  }
  if (spec.runtime === 'python') {
    return `FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PORT=3000
COPY . .
RUN if [ -f requirements.txt ]; then pip install --no-cache-dir -r requirements.txt; elif [ -f pyproject.toml ]; then pip install --no-cache-dir .; fi
EXPOSE 3000
CMD ${sh(spec.start)}
`;
  }
  return null;
}

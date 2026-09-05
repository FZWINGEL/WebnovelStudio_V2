import { access, mkdtemp, rm, stat } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(repoRoot, "dist", "src", "index.js");
const tempPrefix = "webnovel-studio-smoke-";
const pages = ["/", "/story-setup", "/chapter-desk", "/review-ledger", "/reader", "/model-picker"];
const requestTimeoutMs = 3_000;
const readyTimeoutMs = 15_000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function availablePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  if (!address || typeof address === "string") throw new Error("Unable to select a local port");
  return address.port;
}

function safeTempDir(directory) {
  const resolved = path.resolve(directory);
  return path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith(tempPrefix);
}

async function request(url) {
  return fetch(url, { signal: AbortSignal.timeout(requestTimeoutMs) });
}

function assetReferences(source, basePath) {
  const references = new Set();
  for (const match of source.matchAll(/\b(?:href|src)=["']([^"']+)["']/g)) references.add(match[1]);
  for (const match of source.matchAll(/\b(?:import|from)\s+["']([^"']+)["']/g)) references.add(match[1]);
  return [...references].flatMap((reference) => {
    try {
      const pathname = new URL(reference, `http://127.0.0.1${basePath}`).pathname;
      return pathname.startsWith("/") && /\.(?:css|js)$/.test(pathname) ? [pathname] : [];
    } catch {
      return [];
    }
  });
}

async function waitForHealth(baseUrl, childState, output) {
  const deadline = Date.now() + readyTimeoutMs;
  let lastError = "no response";
  while (Date.now() < deadline) {
    if (childState.closed) {
      throw new Error(`Compiled server exited before readiness (code=${childState.code}, signal=${childState.signal}).\n${output()}`);
    }
    try {
      const response = await request(`${baseUrl}/api/health`);
      const body = await response.json();
      if (response.ok && body.status === "healthy") return;
      lastError = `HTTP ${response.status}: ${JSON.stringify(body)}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await wait(100);
  }
  throw new Error(`Timed out waiting for compiled server health (${lastError}).\n${output()}`);
}

async function verifyPages(baseUrl) {
  const checkedAssets = new Set();
  for (const page of pages) {
    const response = await request(`${baseUrl}${page}`);
    const html = await response.text();
    if (!response.ok || !html.includes("<!DOCTYPE html>")) {
      throw new Error(`Page ${page} failed: HTTP ${response.status}`);
    }
    const pendingAssets = assetReferences(html, page);
    while (pendingAssets.length > 0) {
      const asset = pendingAssets.shift();
      if (!asset || checkedAssets.has(asset)) continue;
      checkedAssets.add(asset);
      const assetResponse = await request(`${baseUrl}${asset}`);
      const content = await assetResponse.text();
      if (!assetResponse.ok || content.length === 0) {
        throw new Error(`Asset ${asset} referenced by ${page} failed: HTTP ${assetResponse.status}`);
      }
      pendingAssets.push(...assetReferences(content, asset));
    }
  }
  return checkedAssets.size;
}

function childExitPromise(child, state) {
  return new Promise((resolve) => {
    child.once("close", (code, signal) => {
      state.closed = true;
      state.code = code;
      state.signal = signal;
      resolve();
    });
    child.once("error", (error) => {
      state.error = error;
    });
  });
}

async function stopChild(child, exit, state) {
  if (!state.closed) {
    child.kill("SIGTERM");
    await Promise.race([exit, wait(2_000)]);
  }
  if (!state.closed) {
    child.kill("SIGKILL");
    await Promise.race([exit, wait(2_000)]);
  }
  return state.closed;
}

function outputFor(stdout, stderr, state) {
  const lines = [`stdout:\n${stdout.join("").slice(-4_000)}`, `stderr:\n${stderr.join("").slice(-4_000)}`];
  if (state.error) lines.push(`spawn error: ${state.error.message}`);
  return lines.join("\n");
}

let tempDir;
let child;
let exit;
let state = { closed: false, code: null, signal: null, error: null };
const stdout = [];
const stderr = [];
let failure;

try {
  await access(entry);
  const port = await availablePort();
  tempDir = await mkdtemp(path.join(os.tmpdir(), tempPrefix));
  if (!safeTempDir(tempDir)) throw new Error(`Refusing to use unexpected temporary directory: ${tempDir}`);

  const env = { ...process.env, HOST: "127.0.0.1", PORT: String(port), DEFAULT_PROVIDER: "mock", DATABASE_PATH: path.join(tempDir, "smoke.db") };
  for (const key of ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY"]) delete env[key];
  child = spawn(process.execPath, [entry], { cwd: tempDir, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  child.stdout?.on("data", (chunk) => stdout.push(String(chunk)));
  child.stderr?.on("data", (chunk) => stderr.push(String(chunk)));
  exit = childExitPromise(child, state);

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForHealth(baseUrl, state, () => outputFor(stdout, stderr, state));
  const assetCount = await verifyPages(baseUrl);
  console.log(`Compiled smoke passed: ${pages.length} pages and ${assetCount} referenced assets`);
} catch (error) {
  failure = error instanceof Error ? error : new Error(String(error));
} finally {
  if (child && exit) {
    const stopped = await stopChild(child, exit, state);
    if (!stopped && !failure) failure = new Error("Unable to confirm compiled server exit; refusing cleanup");
  }
  if (tempDir && safeTempDir(tempDir) && (!child || state.closed)) {
    const details = await stat(tempDir).catch(() => null);
    if (details?.isDirectory()) await rm(tempDir, { recursive: true, force: true });
  }
}

if (failure) {
  console.error(`Compiled smoke failed: ${failure.message}`);
  if (state.closed) console.error(`child exit: code=${state.code}, signal=${state.signal}`);
  console.error(outputFor(stdout, stderr, state));
  process.exitCode = 1;
}

import { spawn, type ChildProcess } from "node:child_process";
import { z } from "zod";
import type { ModelProvider, ModelMessage, CompletionOptions, StreamCallbacks, DiscoveredModel } from "../types.js";
import { ProviderError } from "../types.js";
import { parseLenientJson } from "../json.extractor.js";

function abortProcessTree(proc: ChildProcess): void {
  if (!proc.pid) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    return;
  }
  proc.kill("SIGTERM");
}

export abstract class BaseCliProvider implements ModelProvider {
  abstract name: string;
  abstract executableName: string;
  protected defaultModelName: string = "default";

  abstract buildArgs(options?: CompletionOptions): string[];

  protected formatPrompt(messages: ModelMessage[]): string {
    return messages
      .map((m) => `[${m.role.toUpperCase()}]:\n${m.content}`)
      .join("\n\n");
  }

  async isAvailable(): Promise<boolean> {
    const isWindows = process.platform === "win32";
    const checkCmd = isWindows ? "where.exe" : "which";

    return new Promise<boolean>((resolve) => {
      try {
        const proc = spawn(checkCmd, [this.executableName], { stdio: "ignore" });
        proc.on("close", (code) => resolve(code === 0));
        proc.on("error", () => resolve(false));
      } catch {
        resolve(false);
      }
    });
  }

  async generateText(messages: ModelMessage[], options?: CompletionOptions): Promise<string> {
    let fullOutput = "";
    await this.streamText(
      messages,
      {
        onToken: (token) => {
          fullOutput += token;
        },
      },
      options
    );
    return fullOutput.trim();
  }

  async generateStructured<T>(messages: ModelMessage[], schema: z.ZodType<T>, options?: CompletionOptions): Promise<T> {
    const promptAddition = "\n\nCRITICAL: Respond ONLY with a valid JSON object matching the requested schema. Do not enclose in markdown fences or add commentary.";
    const updatedMessages = [...messages];
    const lastMsg = updatedMessages[updatedMessages.length - 1];
    if (lastMsg) {
      updatedMessages[updatedMessages.length - 1] = {
        ...lastMsg,
        content: lastMsg.content + promptAddition,
      };
    }

    const raw = await this.generateText(updatedMessages, options);
    const parsed = parseLenientJson(raw);
    return schema.parse(parsed);
  }

  async streamText(messages: ModelMessage[], callbacks: StreamCallbacks, options?: CompletionOptions): Promise<string> {
    const args = this.buildArgs(options);
    const promptText = this.formatPrompt(messages);
    let accumulatedText = "";

    return new Promise<string>((resolve, reject) => {
      let proc;
      try {
        proc = spawn(this.executableName, args, {
          shell: process.platform === "win32",
          env: {
            ...process.env,
            PAGER: "cat",
            CI: "1",
          },
        });
      } catch (err: unknown) {
        const error = err instanceof Error ? err : new Error(String(err));
        callbacks.onError?.(error);
        return reject(error);
      }

      // Stream stdout chunks
      proc.stdout.on("data", (data: Buffer) => {
        const chunk = data.toString("utf-8");
        accumulatedText += chunk;
        callbacks.onToken?.(chunk);
      });

      let errOutput = "";
      proc.stderr.on("data", (data: Buffer) => {
        errOutput += data.toString("utf-8");
      });

      proc.on("error", (err) => {
        const failure = new ProviderError({
          kind: "unknown",
          message: `Failed to spawn ${this.executableName} CLI: ${err.message}`,
          retryable: true,
          stdout: accumulatedText,
          partialText: accumulatedText,
          stderr: errOutput,
        }, { cause: err });
        callbacks.onError?.(failure);
        reject(failure);
      });

      proc.on("close", (code) => {
        if (options?.signal?.aborted) {
          const err = new ProviderError({
            kind: "aborted",
            message: `${this.executableName} aborted`,
            retryable: true,
            stdout: accumulatedText,
            stderr: errOutput,
            exitCode: code ?? undefined,
          });
          callbacks.onError?.(err);
          return reject(err);
        }
        if (code !== 0) {
          const err = new ProviderError({
            kind: "non_zero_exit",
            message: `${this.executableName} CLI exited with code ${code}: ${errOutput}`,
            retryable: true,
            exitCode: code ?? undefined,
            stdout: accumulatedText,
            stderr: errOutput,
          });
          callbacks.onError?.(err);
          return reject(err);
        }

        callbacks.onComplete?.(accumulatedText);
        resolve(accumulatedText);
      });

      // Pipe prompt directly into stdin to avoid argv/command-line buffer length limits
      try {
        proc.stdin.write(promptText);
        proc.stdin.end();
      } catch (writeErr: unknown) {
        const cause = writeErr instanceof Error ? writeErr : new Error(String(writeErr));
        const failure = new ProviderError({
          kind: "unknown",
          message: cause.message,
          retryable: true,
          stdout: accumulatedText,
          partialText: accumulatedText,
          stderr: errOutput,
        }, { cause });
        callbacks.onError?.(failure);
        reject(failure);
      }

      if (options?.signal) {
        const onAbort = () => abortProcessTree(proc);
        if (options.signal.aborted) onAbort();
        else options.signal.addEventListener("abort", onAbort, { once: true });
      }
    });
  }

  async listModels(): Promise<DiscoveredModel[]> {
    return [
      {
        id: `${this.name}-default`,
        name: `${this.name.toUpperCase()} (CLI Subprocess)`,
        provider: this.name,
        contextWindow: 200000,
        supportsThinking: true,
        isReasoningModel: false,
        recommendedFor: ["planning", "drafting", "audit"],
      },
    ];
  }
}

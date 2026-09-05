import type { Response } from "express";

export interface SSEResponse {
  sendToken: (token: string) => void;
  sendDelta: (delta: string) => void;
  sendEvent: (event: string, data: unknown) => void;
  sendError: (error: string) => void;
  sendWarning: (warning: string) => void;
  close: () => void;
}

export function initSSE(res: Response): SSEResponse {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "Access-Control-Allow-Origin": "*",
  });

  let closed = false;
  res.on("close", () => {
    closed = true;
  });
  res.write(": keepalive\n\n");

  const write = (event: string, data: unknown) => {
    if (closed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  return {
    sendToken: (token: string) => {
      write("delta", { delta: token, token });
      write("token", { token });
    },
    sendDelta: (delta: string) => {
      write("delta", { delta, token: delta });
      write("token", { token: delta });
    },
    sendEvent: (event: string, data: unknown) => {
      write(event, data);
    },
    sendError: (error: string) => {
      write("error", { error });
      write("failed", { error });
    },
    sendWarning: (warning: string) => {
      write("warning", { warning });
    },
    close: () => {
      if (closed || res.writableEnded) return;
      write("done", {});
      closed = true;
      res.end();
    },
  };
}

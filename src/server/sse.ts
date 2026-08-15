import type { Response } from "express";

export interface SSEResponse {
  sendToken: (token: string) => void;
  sendEvent: (event: string, data: unknown) => void;
  sendError: (error: string) => void;
  close: () => void;
}

export function initSSE(res: Response): SSEResponse {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "Access-Control-Allow-Origin": "*",
  });

  res.write(": keepalive\n\n");

  return {
    sendToken: (token: string) => {
      res.write(`event: token\ndata: ${JSON.stringify({ token })}\n\n`);
    },
    sendEvent: (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    sendError: (error: string) => {
      res.write(`event: error\ndata: ${JSON.stringify({ error })}\n\n`);
    },
    close: () => {
      res.write("event: done\ndata: {}\n\n");
      res.end();
    },
  };
}

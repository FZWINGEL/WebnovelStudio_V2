/**
 * Robust JSON extraction utility inspired by t3code's bracket-balancing parser.
 * Handles markdown fences, surrounding commentary, and thinking tags.
 */

export function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return trimmed;

  const start = trimmed.indexOf("{");
  if (start < 0) return trimmed;

  let depth = 0;
  let inString = false;
  let escaping = false;

  for (let index = start; index < trimmed.length; index += 1) {
    const char = trimmed[index];
    if (inString) {
      if (escaping) {
        escaping = false;
      } else if (char === "\\") {
        escaping = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === "{") {
      depth += 1;
      continue;
    }

    if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return trimmed.slice(start, index + 1);
      }
    }
  }

  return trimmed.slice(start);
}

export function extractJsonArray(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return trimmed;

  const start = trimmed.indexOf("[");
  if (start < 0) return trimmed;

  let depth = 0;
  let inString = false;
  let escaping = false;

  for (let index = start; index < trimmed.length; index += 1) {
    const char = trimmed[index];
    if (inString) {
      if (escaping) {
        escaping = false;
      } else if (char === "\\") {
        escaping = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === "[") {
      depth += 1;
      continue;
    }

    if (char === "]") {
      depth -= 1;
      if (depth === 0) {
        return trimmed.slice(start, index + 1);
      }
    }
  }

  return trimmed.slice(start);
}

export function parseLenientJson<T = unknown>(raw: string): T {
  // First attempt standard direct parse
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Clean markdown code blocks
    let cleaned = raw.replace(/```(?:json)?\s*([\s\S]*?)\s*```/g, "$1").trim();
    try {
      return JSON.parse(cleaned) as T;
    } catch {
      // Balanced bracket extraction for object or array
      const objCandidate = extractJsonObject(cleaned);
      try {
        return JSON.parse(objCandidate) as T;
      } catch {
        const arrCandidate = extractJsonArray(cleaned);
        return JSON.parse(arrCandidate) as T;
      }
    }
  }
}

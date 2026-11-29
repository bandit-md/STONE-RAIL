const MAX_LINES = 40;
const MAX_LINE = 200;
/** Truncates logs and masks long opaque values (keys, signatures, payloads, URLs with credentials). */
export function redactLogs(lines: readonly unknown[]): string[] {
  const out = lines.slice(0, MAX_LINES).map((l) =>
    String(l)
      .replace(/https?:\/\/\S+/g, "[url]")
      .replace(/sr_agt_[0-9a-f]+/g, "[token]")
      // keep "Program <id>" lines readable: public program ids are not sensitive
      .replace(/(?<!Program )\b[A-Za-z0-9+/]{43,}={0,2}/g, "[redacted]")
      .slice(0, MAX_LINE));
  if (lines.length > MAX_LINES) out.push(`… ${lines.length - MAX_LINES} more lines omitted`);
  return out;
}

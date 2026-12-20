import { redactDeep, showHidden } from "@tracedeck/core";

/** The only way data leaves the server, so nothing can skip redaction. */
export const safeJson = (data: unknown): string =>
  JSON.stringify(redactDeep(data), (_name, value: unknown) =>
    typeof value === "string" ? showHidden(value) : value,
  );

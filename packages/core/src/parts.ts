import { asRecord, type Json } from "./json.js";
import {
  blocksOf,
  textOf,
  typedTexts,
  wasDenied,
  type LogRow,
} from "./rows.js";

/** What a row adds to a session. The replay and the summary share this, so step numbers agree. */
export type RowPart =
  | { readonly kind: "prompt" | "reply"; readonly text: string }
  | {
      readonly kind: "api-error";
      readonly text: string;
      readonly limited: boolean;
    }
  | { readonly kind: "tool"; readonly tool: Json }
  | {
      readonly kind: "result";
      readonly result: Json;
      readonly failed: boolean;
    };

function userParts(row: LogRow): RowPart[] {
  const results = blocksOf(row, "tool_result");
  if (results.length > 0)
    return results.map((result) => ({
      kind: "result",
      result,
      failed: result["is_error"] === true && !wasDenied(row),
    }));
  const text = typedTexts(row)?.join("\n");
  return text ? [{ kind: "prompt", text }] : [];
}

function assistantParts(row: LogRow): RowPart[] {
  const message = asRecord(row.json["message"]);
  const text = textOf(message["content"]);
  if (row.json["isApiErrorMessage"] === true) {
    const limited = row.json["error"] === "rate_limit";
    return [{ kind: "api-error", text, limited }];
  }
  if (message["model"] === "<synthetic>") return [];
  return [
    ...(text ? [{ kind: "reply", text } as const] : []),
    ...blocksOf(row, "tool_use").map(
      (tool) => ({ kind: "tool", tool }) as const,
    ),
  ];
}

export function partsOf(row: LogRow): RowPart[] {
  if (row.type === "user") return userParts(row);
  return row.type === "assistant" ? assistantParts(row) : [];
}

/** Every part begins a step of the replay, except results that belong to the step of their call. */
export const beginsStep = (part: RowPart): boolean =>
  part.kind !== "result" || part.failed;

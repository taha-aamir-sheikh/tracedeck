import type { DailyUse } from "@tracedeck/core";
import {
  dailyRows,
  sessionRows,
  toCsv,
  toJson,
  type ExportRow,
} from "@tracedeck/core/export";
import type { SessionRow } from "@tracedeck/server";
import { useState } from "react";
import { apiPath, getJson, type Filter } from "../api.js";
import { useNames } from "../names.js";

type Format = "csv" | "json";

const FORMATS: readonly Format[] = ["csv", "json"];
const TYPES: Readonly<Record<Format, string>> = {
  csv: "text/csv",
  json: "application/json",
};

/** The browser makes the file itself, so nothing new leaves the server. */
function download(
  name: string,
  format: Format,
  rows: readonly ExportRow[],
): void {
  const text = format === "csv" ? toCsv(rows) : toJson(rows);
  const url = URL.createObjectURL(new Blob([text], { type: TYPES[format] }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `tracedeck-${name}.${format}`;
  link.click();
  URL.revokeObjectURL(url);
}

interface ExportButtonsProps {
  /** The sessions on this page, as filtered and searched. */
  readonly sessions: readonly SessionRow[];
  readonly filter: Filter;
}

export function ExportButtons({ sessions, filter }: ExportButtonsProps) {
  const names = useNames();
  // Follows "Hide names" until chosen here.
  const [choice, setHidesNames] = useState<boolean | null>(null);
  const hidesNames = choice ?? names.hidden;
  const [hasFailed, setHasFailed] = useState(false);
  const exportDays = (format: Format): void => {
    getJson<DailyUse[]>(apiPath("daily", filter)).then(
      (days) => {
        setHasFailed(false);
        download("daily-usage", format, dailyRows(days));
      },
      () => {
        setHasFailed(true);
      },
    );
  };
  return (
    <div className="exports">
      <label className="check">
        <input
          type="checkbox"
          checked={hidesNames}
          onChange={(event) => {
            setHidesNames(event.target.checked);
          }}
        />
        Hide names in export
      </label>
      {FORMATS.map((format) => (
        <button
          key={format}
          type="button"
          onClick={() => {
            download(
              "sessions",
              format,
              sessionRows(sessions, hidesNames ? names.hiding : undefined),
            );
          }}
        >
          Export {format.toUpperCase()}
        </button>
      ))}
      {FORMATS.map((format) => (
        <button
          key={format}
          type="button"
          onClick={() => {
            exportDays(format);
          }}
        >
          Daily usage {format.toUpperCase()}
        </button>
      ))}
      {hasFailed && (
        <p className="danger" role="alert">
          Could not load the daily usage.
        </p>
      )}
    </div>
  );
}

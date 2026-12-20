import { spawn } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The command that opens a private link file. Other users can see the arguments of a
 * program, so they hold the path of the file and never the link in it.
 */
export function openerFor(
  platform: NodeJS.Platform,
  file: string,
  systemRoot = "C:\\Windows",
): readonly [command: string, args: string[]] {
  if (platform === "darwin") return ["/usr/bin/open", [file]];
  if (platform !== "win32") return ["xdg-open", [file]];
  // The full path, because Windows would otherwise run a program from the current folder first.
  return [
    join(systemRoot, "System32", "rundll32.exe"),
    ["url.dll,FileProtocolHandler", pathToFileURL(file).href],
  ];
}

/** Returns whether the browser could be started. */
export function openBrowser(file: string): Promise<boolean> {
  const [command, args] = openerFor(
    process.platform,
    file,
    process.env["SystemRoot"],
  );
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: "ignore", windowsHide: true });
    child.once("error", () => {
      resolve(false);
    });
    child.once("exit", (code) => {
      resolve(code === 0);
    });
  });
}

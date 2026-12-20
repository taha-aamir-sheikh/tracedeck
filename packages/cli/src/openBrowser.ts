import { spawn } from "node:child_process";
import { join } from "node:path";

/** The command that opens a link, with fixed arguments so nothing goes through a shell string. */
export function openerFor(
  platform: NodeJS.Platform,
  url: string,
  systemRoot = "C:\\Windows",
): readonly [command: string, args: string[]] {
  if (platform === "darwin") return ["/usr/bin/open", [url]];
  if (platform !== "win32") return ["xdg-open", [url]];
  // The full path, because Windows would otherwise run a cmd.exe from the current folder first.
  return [join(systemRoot, "System32", "cmd.exe"), ["/c", "start", "", url]];
}

/** Returns whether the browser could be started. */
export function openBrowser(url: string): Promise<boolean> {
  const [command, args] = openerFor(
    process.platform,
    url,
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

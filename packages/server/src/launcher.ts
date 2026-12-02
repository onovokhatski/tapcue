// How the click-to-run app starts (ADR 0017): Tapcue.app or Tapcue.exe, started by a click, with no
// repository and no terminal. Its web app and demo stand lie next to the executable; the
// integrator's projects live in Documents/Tapcue, with the app's log; the editor opens in the
// default browser, and a start that fails opens a page that says why (issue #230).
// The app's entry is packaged.ts.
import { execFile } from 'node:child_process';
import { cpSync, existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { type AppLog, openAppLog, routeConsole, writeErrorPage } from './appLog';
import { defaultProjectsDir, parseConfig } from './config';
import { portInUse, quitServer, startErrorMessage, startServer } from './start';
import { startTray } from './tray';

/**
 * Where the web app and the demo stand are: in Contents/Resources inside a macOS app bundle,
 * otherwise in the executable's own folder (the Windows download is a folder with Tapcue.exe).
 */
export function resourcesDir(execPath: string, exists: (path: string) => boolean): string {
  const bundled = join(dirname(execPath), '..', 'Resources');
  return exists(join(bundled, 'web')) ? bundled : dirname(execPath);
}

/**
 * The project the app opens when it is given none and has opened none from the library: a copy of
 * the demo stand to start from, inside the library.
 */
export function defaultProjectDir(home: string): string {
  return join(defaultProjectsDir(home), 'demo-stand');
}

/**
 * On the first start, copies the demo stand into the default project folder. Only that folder: a
 * project the integrator names is never filled in.
 */
export function prepareDefaultProject(projectDir: string, defaultDir: string, demoDir: string) {
  if (projectDir === defaultDir && !existsSync(join(projectDir, 'project.json'))) {
    cpSync(demoDir, projectDir, { recursive: true });
  }
}

/** How each system opens a URL in the default browser. */
export function browserCommand(platform: NodeJS.Platform, url: string): [string, string[]] {
  if (platform === 'darwin') return ['open', [url]];
  // `start` is built into cmd; its first quoted argument is a window title, hence the "".
  if (platform === 'win32') return ['cmd', ['/c', 'start', '""', url]];
  return ['xdg-open', [url]];
}

/** How long the app waits for the browser to be opened before it exits; `start` takes far less. */
export const BROWSER_WAIT_MS = 5000;

/**
 * Opens the URL in the default browser, and resolves once the command that opens it has finished,
 * or after BROWSER_WAIT_MS. An app about to exit must wait for it: on Windows a child process is
 * killed when its parent exits, so `cmd` would die before opening the browser (issue #289).
 */
export function openBrowser(
  url: string,
  run: typeof execFile = execFile,
  waitMs = BROWSER_WAIT_MS,
): Promise<void> {
  // TAPCUE_NO_BROWSER: for tests and for a stand computer that starts Tapcue on its own.
  if (process.env['TAPCUE_NO_BROWSER']) {
    console.log(`Open ${url}`);
    return Promise.resolve();
  }
  const [command, args] = browserCommand(process.platform, url);
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, waitMs);
    // windowsHide: `cmd` would flash a console window of its own for a windowed Tapcue.exe.
    run(command, args, { windowsHide: true }, () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * Whether Tapcue itself answers on this port: a second click while it already runs. Another
 * program may accept the connection and never answer, hence the time limit.
 */
async function tapcueAnswers(port: number): Promise<boolean> {
  try {
    const health = await fetch(`http://localhost:${port}/api/health`, {
      signal: AbortSignal.timeout(2000),
    });
    return health.ok;
  } catch {
    return false;
  }
}

/**
 * The app's log, in Documents/Tapcue next to the projects, or in the system's temporary folder
 * when that cannot be written. Everything the console would print goes there.
 */
function startLog(): AppLog | null {
  const log = openAppLog(defaultProjectsDir(homedir())) ?? openAppLog(tmpdir());
  if (log) routeConsole(log);
  console.log(`\n--- Tapcue started ${new Date().toISOString()} ---`);
  return log;
}

/**
 * Opens the URL, if any, and only then exits: on Windows an exit before the browser is open would
 * take the command opening it down too (issue #289).
 */
export async function openThenExit(
  url: string | null,
  code: number,
  open: (url: string) => Promise<void> = openBrowser,
  exit: (code: number) => void = (code) => process.exit(code),
): Promise<void> {
  if (url) await open(url);
  exit(code);
}

/** With no terminal to print to, a start that fails writes a page that says why, to open. */
function startErrorPage(message: string, log: AppLog | null): string | null {
  return (
    writeErrorPage(log ? dirname(log.path) : tmpdir(), message, log?.path ?? null) ??
    writeErrorPage(tmpdir(), message, log?.path ?? null)
  );
}

export async function launch() {
  const log = startLog();
  const resources = process.env['TAPCUE_RESOURCES'] ?? resourcesDir(process.execPath, existsSync);
  const defaultDir = defaultProjectDir(homedir());
  let editor: string | null = null;
  try {
    const config = parseConfig(process.argv.slice(2), process.env, process.cwd(), {
      defaultProjectDir: defaultDir,
    });
    editor = `http://localhost:${config.port}/edit`;
    prepareDefaultProject(config.projectDir, defaultDir, join(resources, 'demo-stand'));
    const app = await startServer(config, join(resources, 'web'), {
      quittable: true,
      ...(log ? { log } : {}),
    });
    const editorUrl = editor;
    void openBrowser(editorUrl);
    // Windows: an icon in the notification area to open the editor or quit (issue #287). macOS
    // has no such icon yet; the editor's Quit Tapcue serves both.
    if (process.platform === 'win32') {
      startTray({
        parentPid: process.pid,
        iconPath: join(resources, 'tapcue.ico'),
        editorUrl,
        onOpen: () => void openBrowser(editorUrl),
        onQuit: () => quitServer(app, 'the tray icon'),
      });
    }
  } catch (error) {
    const port = portInUse(error);
    if (editor && port !== null && (await tapcueAnswers(port))) {
      // A second click while it already runs: show the editor again.
      console.log(`Tapcue is already running on port ${port}.`);
      await openThenExit(editor, 0);
      return;
    }
    const message =
      startErrorMessage(error) ??
      `Tapcue stopped on an unexpected error: ${error instanceof Error ? error.message : String(error)}`;
    console.error(message);
    if (error instanceof Error && startErrorMessage(error) === null) console.error(error.stack);
    await openThenExit(startErrorPage(message, log), 1);
  }
}

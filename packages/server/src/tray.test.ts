import type { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startTray, trayCommand, trayScript, type TrayOptions } from './tray';

const OPTIONS: TrayOptions = {
  parentPid: 4242,
  iconPath: 'C:\\Users\\ann\\Downloads\\Tapcue\\tapcue.ico',
  editorUrl: 'http://localhost:4000/edit',
  onOpen: () => {},
  onQuit: () => {},
};

describe('trayScript (issue #287)', () => {
  const script = trayScript(OPTIONS);

  it('shows the icon from the .ico next to the app, at the small tray size', () => {
    expect(script).toContain(
      "New-Object System.Drawing.Icon('C:\\Users\\ann\\Downloads\\Tapcue\\tapcue.ico', [System.Windows.Forms.SystemInformation]::SmallIconSize)",
    );
    expect(script).toContain("$tray.Text = 'Tapcue: http://localhost:4000/edit'");
  });

  it('offers Open editor and Quit Tapcue, each said as one word on the output', () => {
    expect(script).toContain("$menu.Items.Add('Open editor', $null, { & $say 'open' })");
    expect(script).toContain("$menu.Items.Add('Quit Tapcue', $null, { & $say 'quit';");
    expect(script).toContain("if ($click.Button -eq 'Left') { & $say 'open' }");
    expect(script).toContain('[Console]::Out.WriteLine($word); [Console]::Out.Flush()');
  });

  it('goes away within a second after the app’s process is gone', () => {
    expect(script.split('\n')).toContain('$watch.Interval = 1000');
    expect(script).toContain(
      'if (-not (Get-Process -Id 4242 -ErrorAction SilentlyContinue)) { [System.Windows.Forms.Application]::Exit() }',
    );
    expect(script.indexOf("& $say 'ready'")).toBeLessThan(script.indexOf('Application]::Run()'));
    expect(script.trimEnd().endsWith('$tray.Dispose()')).toBe(true);
  });

  it('quotes a path with an apostrophe, and has no double quotes for the command line to escape', () => {
    const tricky = trayScript({ ...OPTIONS, iconPath: "C:\\Users\\O'Neil\\tapcue.ico" });
    expect(tricky).toContain("Icon('C:\\Users\\O''Neil\\tapcue.ico',");
    expect(tricky).not.toContain('"');
  });

  it('keeps the tooltip within the 63 characters Windows allows', () => {
    const long = trayScript({ ...OPTIONS, editorUrl: `http://${'a'.repeat(80)}:4000/edit` });
    const tooltip = /\$tray\.Text = '(.*)'/.exec(long)?.[1] ?? '';
    expect(tooltip).toHaveLength(63);
    expect(tooltip.startsWith('Tapcue: http://aaa')).toBe(true);
  });
});

describe('trayCommand', () => {
  it('runs Windows’ own PowerShell, with no profile and nothing asked', () => {
    expect(trayCommand('script', { SystemRoot: 'C:\\Windows' })).toEqual([
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', 'script'],
    ]);
  });

  it('takes the Windows folder from windir too, and PATH only when neither is set', () => {
    expect(trayCommand('script', { windir: 'D:\\WIN' })[0]).toBe(
      'D:\\WIN\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    );
    expect(trayCommand('script', {})[0]).toBe('powershell.exe');
  });
});

/** A stand-in for PowerShell: its output and errors can be written to, and it can end or fail. */
function fakeChild() {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  });
  const calls: unknown[][] = [];
  const spawnIt = ((...args: unknown[]) => {
    calls.push(args);
    return child;
  }) as unknown as typeof spawn;
  return { child, calls, spawnIt };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('startTray', () => {
  afterEach(() => vi.restoreAllMocks());

  it('starts PowerShell hidden, reading its output', () => {
    const { calls, spawnIt } = fakeChild();
    startTray(OPTIONS, spawnIt);
    const [command, args] = trayCommand(trayScript(OPTIONS));
    expect(calls).toEqual([
      [command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }],
    ]);
  });

  it('opens the editor and quits on the menu’s words, also when they come in pieces', async () => {
    const onOpen = vi.fn();
    const onQuit = vi.fn();
    const { child, spawnIt } = fakeChild();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    startTray({ ...OPTIONS, onOpen, onQuit }, spawnIt);
    child.stdout.write('ready\r\nop');
    child.stdout.write('en\r\nsomething else\r\n');
    await flush();
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onQuit).not.toHaveBeenCalled();
    child.stdout.write('quit\r\n');
    await flush();
    expect(onQuit).toHaveBeenCalledOnce();
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('logs that the icon is shown once PowerShell says so', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { child, spawnIt } = fakeChild();
    startTray(OPTIONS, spawnIt);
    expect(log).not.toHaveBeenCalled();
    child.stdout.write('ready\r\n');
    await flush();
    expect(log).toHaveBeenCalledWith('Tray icon shown');
  });

  it('logs why when PowerShell cannot be started, and Tapcue goes on', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { child, spawnIt } = fakeChild();
    startTray(OPTIONS, spawnIt);
    expect(() => child.emit('error', new Error('spawn powershell.exe ENOENT'))).not.toThrow();
    expect(error).toHaveBeenCalledWith('Tray icon not shown: spawn powershell.exe ENOENT');
  });

  it('logs PowerShell’s errors when the script fails, and nothing when it ends well', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { child, spawnIt } = fakeChild();
    startTray(OPTIONS, spawnIt);
    child.emit('exit', 0);
    expect(error).not.toHaveBeenCalled();
    child.stderr.write('Add-Type : Cannot add type.\r\n');
    await flush();
    child.emit('exit', 1);
    expect(error).toHaveBeenCalledWith(
      'Tray icon not shown (PowerShell ended with 1): Add-Type : Cannot add type.',
    );
  });
});

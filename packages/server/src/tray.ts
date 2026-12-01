// The tray icon of the Windows app (issue #287): Tapcue runs in the background with no window
// (#230), so an icon in the notification area shows that it runs, and its menu opens the editor
// or quits. Windows draws it for a hidden PowerShell, which is on every Windows 10 and 11, so no
// native code or extra executable is needed. PowerShell writes a word on its output for each
// choice; the app opens the editor or quits. It watches the app's process and removes the icon
// within a second after the app stops, however it stops.
import { type ChildProcess, spawn as nodeSpawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export interface TrayOptions {
  /** The app's process, watched by the tray: the icon goes when it goes. */
  parentPid: number;
  /** The .ico the tray shows, next to Tapcue.exe. */
  iconPath: string;
  editorUrl: string;
  onOpen: () => void;
  onQuit: () => void;
}

/** A string inside single quotes in PowerShell, where only the quote itself is special. */
const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;

/**
 * The PowerShell that shows the icon. One statement per line, so a reader can follow it; no double
 * quotes, which the command line would have to escape.
 */
export function trayScript({ parentPid, iconPath, editorUrl }: TrayOptions): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
    // Every choice is one word on the output, read by the app.
    '$say = { param($word) [Console]::Out.WriteLine($word); [Console]::Out.Flush() }',
    '$tray = New-Object System.Windows.Forms.NotifyIcon',
    // The small size Windows asks for, from the .ico, so the icon stays sharp.
    `$tray.Icon = New-Object System.Drawing.Icon(${quoted(iconPath)}, [System.Windows.Forms.SystemInformation]::SmallIconSize)`,
    // A tooltip may hold 63 characters.
    `$tray.Text = ${quoted(`Tapcue: ${editorUrl}`.slice(0, 63))}`,
    '$menu = New-Object System.Windows.Forms.ContextMenuStrip',
    "[void]$menu.Items.Add('Open editor', $null, { & $say 'open' })",
    "[void]$menu.Items.Add('Quit Tapcue', $null, { & $say 'quit'; $tray.Visible = $false; [System.Windows.Forms.Application]::Exit() })",
    '$tray.ContextMenuStrip = $menu',
    // A left click opens the editor too, as the first thing someone tries.
    "$tray.add_MouseClick({ param($source, $click) if ($click.Button -eq 'Left') { & $say 'open' } })",
    '$tray.Visible = $true',
    '$watch = New-Object System.Windows.Forms.Timer',
    '$watch.Interval = 1000',
    `$watch.add_Tick({ if (-not (Get-Process -Id ${parentPid} -ErrorAction SilentlyContinue)) { [System.Windows.Forms.Application]::Exit() } })`,
    '$watch.Start()',
    "& $say 'ready'",
    '[System.Windows.Forms.Application]::Run()',
    '$tray.Visible = $false',
    '$tray.Dispose()',
  ].join('\n');
}

/**
 * How PowerShell is started for the script: from Windows' own folder, not found on PATH, which may
 * not list it (CI starts the app with System32 alone) and could hold another powershell.exe. No
 * profile, nothing asked, the script as the command.
 */
export function trayCommand(
  script: string,
  env: NodeJS.ProcessEnv = process.env,
): [string, string[]] {
  const windows = env['SystemRoot'] ?? env['windir'];
  const powershell = windows
    ? `${windows}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    : 'powershell.exe';
  return [powershell, ['-NoProfile', '-NonInteractive', '-Command', script]];
}

/**
 * Shows the tray icon and acts on its menu. If it cannot be shown (PowerShell missing, blocked, or
 * failing), Tapcue runs as before and the log says why: the editor's Quit Tapcue still works.
 */
export function startTray(options: TrayOptions, spawn: typeof nodeSpawn = nodeSpawn): ChildProcess {
  const [command, args] = trayCommand(trayScript(options));
  // windowsHide: PowerShell is a console program and would show a window of its own.
  const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let errors = '';
  child.stderr?.on('data', (chunk: Buffer) => (errors += chunk.toString()));
  child.on('error', (error) => console.error(`Tray icon not shown: ${error.message}`));
  child.on('exit', (code) => {
    if (code)
      console.error(`Tray icon not shown (PowerShell ended with ${code}): ${errors.trim()}`);
  });
  if (child.stdout) {
    createInterface({ input: child.stdout }).on('line', (line) => {
      // readline ends a line at Windows' \r\n too.
      if (line === 'ready') console.log('Tray icon shown');
      else if (line === 'open') options.onOpen();
      else if (line === 'quit') options.onQuit();
    });
  }
  return child;
}

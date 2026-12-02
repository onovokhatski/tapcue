# 0017. Click-to-run app as a single executable

Status: Accepted · Date: 2026-11-02

## Context
Tapcue starts with `npm start` (#123), which needs Node.js, a copy of the repository and
`npm install` on the stand computer. Integrators expect to click an icon and start working
([spec NFR-6](../spec.md#7-non-functional-requirements)). ADR [0001](0001-local-server.md)
left a desktop app open as later packaging around the same server. What runs the editor, a
browser or an app window, does not matter; tablets open the player in their browser either way.

## Decision
Tapcue is also shipped as one executable per platform, built with Node's single executable
application feature: `Tapcue.app` for macOS and `Tapcue.exe` for Windows.

- The executable contains Node.js, the server bundled into one JavaScript file, the web app's
  production build and the demo stand.
- A click starts the server on port 4000 and opens `http://localhost:4000/edit` in the default
  browser.
- Projects live in a normal folder, `Documents/Tapcue`; on first start the demo stand is copied
  there.
- CI builds both files on macOS and Windows; they are attached to each GitHub release.
- `npm start` and `npm run dev` stay as they are for people who work from the repository.

## Alternatives considered
- **Electron.** Its own window, dock icon and menus, but a separate shell to maintain and a
  larger download (about 150 MB against about 100 MB). Only the editor would use the window:
  players run in the tablets' browsers anyway.
- **A launcher script** (`.command` on macOS, `.bat` on Windows) running `npm start`. Clickable,
  but still needs Node.js and `npm install`.
- **No packaging, `npm start` only.** Simplest to build, but not what an integrator expects.

## Consequences
- An integrator downloads one file and clicks it; no Node.js, no terminal.
- The server must run without `tsx` and find everything it serves inside the package, which
  adds a bundle step and a folder for the user's projects.
- The apps are not code-signed at first: macOS warns about an unidentified developer (open with
  right-click → Open) and Windows SmartScreen warns too. Signing needs an Apple Developer
  account and a Windows certificate; it can be added later without changing the app.
- Two more CI jobs build the files for every release.

## Amendment (2026-11-24, issue #230): no console window
- **`Tapcue.exe` is marked as a windowed program.** As a copy of `node.exe` it was a console
  program, so Windows opened a command-prompt window for it, and closing that window stopped the
  stand. After `postject`, the build changes the PE header's Subsystem field from console (3) to
  Windows GUI (2) (`scripts/peSubsystem.ts`). The browser is started with `windowsHide`, so `cmd`
  flashes no window either.
- **The log goes to a file.** With no terminal on either system, the app writes the server's log
  and everything it would print to `Documents/Tapcue/tapcue.log`, appending (a second click adds to
  the running one's log), synchronously (the last lines survive an exit), and keeping a log grown
  past 1 MB once as `tapcue.old.log`. When that folder cannot be written, the system's temporary
  folder is used.
- **A start that fails says why in the browser.** The app writes `tapcue-error.html` with the
  reason and the log's path, and opens it. Without it a port taken by another program would make
  the app fail silently.
- **Stopping** is Quit Tapcue in the editor, as before; closing a console window is no longer a
  way, nor a way to stop the stand by mistake.

## Amendment (2026-11-30, issue #286): Tapcue's name and icon on Windows
- **`Tapcue.exe` says it is Tapcue.** As a copy of `node.exe` it carried Node's version
  information and icon, so Task Manager listed the background app as "Node.js JavaScript Runtime"
  with Node's icon. Before the blob is injected, the build removes Node's icon and version
  resources and writes Tapcue's: description and product "Tapcue", the version from
  `package.json`, and `docs/design/brand/tapcue.ico` (`scripts/exeIdentity.ts`).
- **resedit, a JavaScript library, edits the resources**, so no Windows-only tool (`rcedit`) is
  needed and the change is tested on any system. Node's signature is dropped with the change; it
  would not match the changed file anyway.
- **The build checks the finished file.** After the injection rewrites it, the build reads the
  name, version and icon back from `Tapcue.exe`, and stops unless they are there and are the only
  icon group and version resource left.
- **The icon is a committed `.ico`**, made once from `icon-512.png` in ten sizes from 16 to 256 px:
  32-bit bitmaps up to 128 px and PNG at 256 px, as Windows' icon guidelines ask (Task Manager
  showed no icon when the small sizes were PNG). The Windows build has no tool to resize images,
  as macOS has with `sips`.

## Amendment (2026-11-30, issue #287): a tray icon on Windows
- **While `Tapcue.exe` runs, an icon sits in the notification area.** A click opens the editor;
  its menu has Open editor and Quit Tapcue, the same quit as the editor's. A background program
  with no window is expected there on Windows; before, getting back meant starting the app again,
  and stopping it meant Settings or Task Manager.
- **A hidden PowerShell shows it** with `System.Windows.Forms.NotifyIcon` (`src/tray.ts`), started
  from Windows' own folder (`%SystemRoot%`), not looked up on PATH.
  PowerShell is on every Windows 10 and 11, so there is no native module or extra executable to
  build and ship. It writes one word on its output per choice (`open`, `quit`), which the app acts
  on. The script is passed as `-Command`, in plain text: an encoded or hidden-policy PowerShell is
  what antivirus programs look for.
- **The icon goes when the app goes, however it stops.** The script checks every second that the
  app's process still runs, and removes the icon when it does not, also after Task Manager ends
  the app. Quit Tapcue in the menu removes it at once.
- **If the icon cannot be shown**, PowerShell missing or blocked by a policy, Tapcue runs as before
  and its log says why; Quit Tapcue in the editor still works. CI checks on Windows that the icon
  starts.
- **macOS keeps none for now.** A menu-bar item needs native code there; the app is listed as
  Tapcue and quits from the editor.

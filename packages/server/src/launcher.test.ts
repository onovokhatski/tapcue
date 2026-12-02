import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { execFile } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BROWSER_WAIT_MS,
  browserCommand,
  defaultProjectDir,
  openBrowser,
  openThenExit,
  prepareDefaultProject,
  resourcesDir,
} from './launcher';

describe('resourcesDir (ADR 0017)', () => {
  it('finds the web app in a macOS bundle’s Resources folder', () => {
    const exe = '/Applications/Tapcue.app/Contents/MacOS/tapcue';
    const exists = (path: string) => path === '/Applications/Tapcue.app/Contents/Resources/web';
    expect(resourcesDir(exe, exists)).toBe('/Applications/Tapcue.app/Contents/Resources');
  });

  it('otherwise uses the executable’s own folder, as in the Windows download', () => {
    expect(resourcesDir('/Downloads/Tapcue/Tapcue.exe', () => false)).toBe('/Downloads/Tapcue');
  });
});

describe('defaultProjectDir', () => {
  it('is a demo stand in Documents/Tapcue', () => {
    expect(defaultProjectDir('/Users/ann')).toBe('/Users/ann/Documents/Tapcue/demo-stand');
  });
});

describe('browserCommand', () => {
  it.each([
    ['darwin', ['open', ['http://localhost:4000/edit']]],
    ['win32', ['cmd', ['/c', 'start', '""', 'http://localhost:4000/edit']]],
    ['linux', ['xdg-open', ['http://localhost:4000/edit']]],
  ] as const)('opens the editor on %s', (platform, command) => {
    expect(browserCommand(platform, 'http://localhost:4000/edit')).toEqual(command);
  });
});

/** Whether a promise has settled, without waiting for it. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  void promise.then(() => (done = true));
  await Promise.resolve();
  await Promise.resolve();
  return done;
}

describe('openBrowser (issue #289)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  /** A stand-in for execFile that records the call and finishes when told to. */
  function fakeRun() {
    const calls: { command: string; args: readonly string[]; options: unknown }[] = [];
    let finish = () => {};
    const run = ((command: string, args: readonly string[], options: unknown, done: () => void) => {
      calls.push({ command, args, options });
      finish = done;
    }) as unknown as typeof execFile;
    return { run, calls, finish: () => finish() };
  }

  it('resolves only once the command opening the browser has finished', async () => {
    vi.stubEnv('TAPCUE_NO_BROWSER', '');
    const { run, calls, finish } = fakeRun();
    const opening = openBrowser('http://localhost:4000/edit', run);
    const [command, args] = browserCommand(process.platform, 'http://localhost:4000/edit');
    expect(calls).toEqual([{ command, args, options: { windowsHide: true } }]);
    expect(await settled(opening)).toBe(false);
    finish();
    expect(await settled(opening)).toBe(true);
  });

  it('gives up waiting after five seconds, so a stuck command never keeps the app', async () => {
    vi.useFakeTimers();
    vi.stubEnv('TAPCUE_NO_BROWSER', '');
    const opening = openBrowser('http://localhost:4000/edit', fakeRun().run);
    expect(BROWSER_WAIT_MS).toBe(5000);
    await vi.advanceTimersByTimeAsync(4999);
    expect(await settled(opening)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await settled(opening)).toBe(true);
  });

  it('opens nothing with TAPCUE_NO_BROWSER, for tests and stand computers', async () => {
    vi.stubEnv('TAPCUE_NO_BROWSER', '1');
    const { run, calls } = fakeRun();
    await openBrowser('http://localhost:4000/edit', run);
    expect(calls).toEqual([]);
  });
});

describe('openThenExit (issue #289)', () => {
  it('exits only after the browser is open', async () => {
    const steps: string[] = [];
    let opened = () => {};
    const open = (url: string) =>
      new Promise<void>((resolve) => {
        steps.push(`open ${url}`);
        opened = resolve;
      });
    const exiting = openThenExit('http://localhost:4000/edit', 0, open, (code) =>
      steps.push(`exit ${code}`),
    );
    await settled(exiting);
    expect(steps).toEqual(['open http://localhost:4000/edit']);
    opened();
    await exiting;
    expect(steps).toEqual(['open http://localhost:4000/edit', 'exit 0']);
  });

  it('exits at once when there is no page to open', async () => {
    const steps: string[] = [];
    await openThenExit(
      null,
      1,
      () => Promise.resolve(void steps.push('open')),
      (code) => steps.push(`exit ${code}`),
    );
    expect(steps).toEqual(['exit 1']);
  });
});

describe('prepareDefaultProject', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function folders() {
    const root = mkdtempSync(join(tmpdir(), 'tapcue-packaged-'));
    dirs.push(root);
    const demo = join(root, 'demo');
    mkdirSync(demo);
    writeFileSync(join(demo, 'project.json'), '{"name":"Demo stand"}');
    return { root, demo, defaultDir: join(root, 'Documents', 'Tapcue', 'demo-stand') };
  }

  it('copies the demo stand into the default folder on the first start', () => {
    const { demo, defaultDir } = folders();
    prepareDefaultProject(defaultDir, defaultDir, demo);
    expect(readFileSync(join(defaultDir, 'project.json'), 'utf8')).toBe('{"name":"Demo stand"}');
  });

  it('leaves a project that is there already', () => {
    const { demo, defaultDir } = folders();
    mkdirSync(defaultDir, { recursive: true });
    writeFileSync(join(defaultDir, 'project.json'), '{"name":"My stand"}');
    prepareDefaultProject(defaultDir, defaultDir, demo);
    expect(readFileSync(join(defaultDir, 'project.json'), 'utf8')).toBe('{"name":"My stand"}');
  });

  it('never fills in a folder the integrator named', () => {
    const { root, demo, defaultDir } = folders();
    const named = join(root, 'my-stand');
    prepareDefaultProject(named, defaultDir, demo);
    expect(() => readFileSync(join(named, 'project.json'))).toThrow();
  });
});

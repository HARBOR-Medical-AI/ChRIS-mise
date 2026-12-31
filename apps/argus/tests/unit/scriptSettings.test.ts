/**
 * @jest-environment jsdom
 */
/**
 * @file A script with settings on the script screen: it opens on SETTINGS,
 * reads nothing until what it needs is given, shows and sends each line with
 * the values in it, saves its accounts' passwords by command and never holds
 * one, runs whole, and keeps its own words when it is saved.
 */
import { afterEach, beforeEach, describe, it, expect } from '@jest/globals';
import type { QuietAnswer, ScriptHooks } from '../../src/features/script/hooks.js';
import { lines_build, script_render, stepLabel_derive } from '../../src/features/script/model.js';
import { ScriptScreen } from '../../src/features/script/screen.js';

const PATH: string = '/scripts/mine/domain.mise';
const TEXT: string = [
  '@name domain', '# What to call it.', '@param NAME', '@param PLANE = 1x8/24', '',
  'cluster new ${NAME} --plane ${PLANE}', 'cluster build ${NAME} --yes',
  'chris user add jorge --email jorge@example.org --on ${NAME} --yes', 'DOMAIN=$(cluster ${NAME})', '',
].join('\n');

const settle = async (ms: number = 0): Promise<void> => { for (let i: number = 0; i < 8; i++) await new Promise((resolve) => { setTimeout(resolve, ms / 8); }); };

describe('a script with settings', () => {
  let screen: ScriptScreen;
  let sent: string[];
  let asked: string[];
  let saved: boolean;
  let running: string | undefined;

  /** Opens the script on a fresh screen. */
  async function screen_open(): Promise<void> {
    sent = [];
    asked = [];
    const hooks: ScriptHooks = {
      run: async (line: string): Promise<boolean> => { sent.push(line); return true; },
      ask: async (line: string): Promise<QuietAnswer> => {
        asked.push(line);
        if (line.startsWith('cat ')) return { envelopes: [{ rendered: TEXT, status: 'ok' }] };
        const name: string | undefined = line.match(/^play .* --status .*NAME=(\w+)/)?.[1];
        if (name === undefined) return { envelopes: [{ rendered: '', status: 'ok' }] };
        const plane: string = line.match(/PLANE=(\S+)/)?.[1] ?? '1x8/24';
        const lines = [
          { number: 1, text: `cluster new ${name} --plane ${plane}`, state: 'done', detail: 'declared' },
          { number: 2, text: `cluster build ${name} --yes`, state: 'ready', detail: '', ...(running === undefined ? {} : { running }) },
          { number: 3, text: `chris user add jorge --email jorge@example.org --on ${name} --yes`, state: 'not yet', detail: '', password: saved ? 'saved' : 'asked' },
          { number: 4, text: `DOMAIN=$(cluster ${name})`, state: null, detail: '' },
        ];
        return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'manifest.status', data: { manifest: 'domain', lines } } }] };
      },
      stop: (): void => undefined,
      leave: (): void => undefined,
      manage_is: (): boolean | null => true,
      elevate_ask: null,
      voice: { pill: (): void => undefined, cue: (): void => undefined },
    };
    screen = new ScriptScreen(hooks);
    document.body.append(screen.root);
    screen.screen_show();
    await screen.open(PATH);
    await settle();
  }

  /** Types a setting's value. */
  function setting_type(name: string, value: string): void {
    const field: HTMLInputElement | null = screen.root.querySelector(`#ss-setting-${name}`);
    if (field === null) throw new Error(`no field ${name}`);
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  const button_find = (start: string): HTMLButtonElement | undefined => [...screen.root.querySelectorAll('button')].find((one): boolean => (one.textContent ?? '').trim().startsWith(start));

  beforeEach(async () => { window.localStorage.clear(); saved = false; running = undefined; await screen_open(); });
  afterEach(() => { screen.dispose(); screen.root.remove(); });

  it('opens on SETTINGS, says what it needs, and neither reads nor runs a line until it is given', async () => {
    expect(screen.view_get()).toBe('settings');
    expect(screen.root.querySelector('.tdc-condition-name')?.textContent).toBe('NEEDS SETTINGS');
    expect(screen.root.textContent).toContain('What to call it.');
    expect(asked.filter((line) => line.startsWith('play '))).toEqual([]);
    expect(button_find('RUN THE SCRIPT')?.textContent).toBe('RUN THE SCRIPT · NEEDS NAME');
    expect(button_find('RUN THE SCRIPT')?.disabled).toBe(true);
    button_find('CLUSTER BUILD')?.click();
    expect(button_find('RUN · NEEDS NAME')?.disabled).toBe(true);
    expect(sent).toEqual([]);
  });

  it('once given, shows each line as it will run and sends it so: alone without --yes, whole with the values', async () => {
    const field: Element | null = screen.root.querySelector('#ss-setting-NAME');
    setting_type('NAME', 'hub');
    setting_type('PLANE', '3x8/32');
    await settle(700);
    expect(screen.root.querySelector('#ss-setting-NAME')).toBe(field);
    expect(asked).toContain(`play ${PATH} --status --param NAME=hub --param PLANE=3x8/32`);
    expect(screen.root.querySelector('.ss-play-bills')?.textContent).toContain('cluster build hub is marked --yes');
    expect(screen.root.querySelector('.ss-play-waits')?.textContent).toContain('the password of jorge');
    button_find('RUN THE SCRIPT')?.click();
    await settle();
    expect(sent).toEqual([`play ${PATH} --param NAME=hub --param PLANE=3x8/32`]);
    button_find('CLUSTER BUILD')?.click();
    expect(screen.root.querySelector('.ss-line-text')?.textContent).toBe('cluster build hub --yes');
    button_find('RUN')?.click();
    await settle();
    expect(sent.at(-1)).toBe('cluster build hub');
  });

  it('saves a password by command, says when one is saved, and offers no whole run while a step runs', async () => {
    setting_type('NAME', 'hub');
    await settle(700);
    expect(screen.root.querySelector('.ss-password-state')?.textContent).toBe('NOT SET');
    saved = true;
    button_find('SET PASSWORD')?.click();
    await settle();
    expect(sent).toEqual(['chris user password jorge --on hub']);
    expect(screen.root.querySelector('.ss-password-state')?.textContent).toBe('SAVED');
    expect(screen.root.querySelector('.ss-play-waits')).toBeNull();
    running = '/proc/steps/1';
    setting_type('NAME', 'hub2');
    await settle(700);
    expect(button_find('RUN THE SCRIPT')?.textContent).toBe('RUN THE SCRIPT · A STEP IS RUNNING');
  });

  it('this browser gives the values back when the script is opened again', async () => {
    setting_type('NAME', 'hub');
    screen.dispose();
    screen.root.remove();
    await screen_open();
    expect((screen.root.querySelector('#ss-setting-NAME') as HTMLInputElement | null)?.value).toBe('hub');
    expect(asked.some((line) => line === `play ${PATH} --status --param NAME=hub`)).toBe(true);
  });

  it('saved, the script keeps its own words; a line that keeps an answer is named by it', () => {
    const lines = lines_build(TEXT, [{ number: 1, text: 'cluster new hub --plane 1x8/24', state: 'done', detail: '' }], true);
    expect(lines[0]?.text).toBe('cluster new hub --plane 1x8/24');
    expect(script_render(lines, TEXT)).toContain('cluster new ${NAME} --plane ${PLANE}');
    expect(stepLabel_derive('DOMAIN=$(cluster hub)')).toBe('DOMAIN');
  });
});

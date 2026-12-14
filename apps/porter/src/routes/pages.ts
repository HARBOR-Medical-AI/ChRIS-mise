/**
 * @file The door's pages: its health, its root, the login page, the device page, the greet, and the greeter's modules.
 *
 * - `GET /healthz` — the door's own version beside its sessions.
 * - `GET /` — the session a browser's cookie names, or the door.
 * - `GET /login` — the door: a username and a password, nothing else; with `?code=…` it says which chell it is for.
 * - `GET /device` — where a human types the code chell showed.
 * - `GET /greet/<key>` — the greeter: the brain awake and the boot rows arriving, until `ready` hands the browser
 *   to the session.
 * - `GET /greeter/logo/brain.js`, `/greeter/ansi/ansi.js` — the wire package's own modules, served from where they
 *   are installed, with the modules they import (`ansi/grammar.js`, `ansi/plain.js`, …) at the paths the package lays
 *   them out in, so the greeter draws the brain and the rows from the same source the console does.
 *
 * Key components:
 * - pageRoutes_register: registers the pages on an application.
 *
 * Typical usage:
 * ```ts
 * pageRoutes_register(app, door);
 * ```
 *
 * Dependencies: node:fs, node:url (the greeter's modules, read once); the greeter's renderers; the door's context.
 *
 * @module
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { FAVICON_SVG } from '../favicon.js';
import { greetPage_render, loginPage_render } from '../greeter.js';
import type { SessionEntry } from '../registry.js';
import { porterVersion_read } from '../versions.js';
import type { DoorContext } from './context.js';

/** A page module the greeter loads: what it is served as, and its text. */
interface GreeterModule {
  /** Its content type. */
  type: string;
  /** Its source. */
  source: string;
}

/** What `/healthz` answers. */
interface HealthAnswer {
  /** Always true: the door answered. */
  ok: true;
  /** The CUBE this door serves. */
  cube: string;
  /** How many sessions it knows. */
  sessions: number;
  /** Porter's own version. */
  version: string;
}

/**
 * Registers the greet and the greeter's modules.
 *
 * @param app - The application.
 * @param door - The door's context.
 * @param heading - The frame's heading: ChRIS at a porter, TUG at a tug.
 * @param enter - The query the session is entered with once it is ready.
 *
 * @example
 * ```ts
 * greeterRoutes_register(app, door, 'TUG', TUG_ENTER);
 * ```
 */
export function greeterRoutes_register(app: FastifyInstance, door: DoorContext, heading: string = 'ChRIS', enter: string = '?door'): void {
  const { config } = door;
  app.get('/greet/:key', async (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
    const key: string = (request.params as { key: string }).key;
    if (door.requestKey_read(request) !== key) {
      return reply.redirect('/login', 302);
    }
    void reply.type('text/html; charset=utf-8');
    return greetPage_render(config.cubeUrl, key, heading, enter);
  });

  const greeterModules: Record<string, GreeterModule> = greeterModules_read();
  app.get('/greeter/*', async (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
    const name: string = (request.params as Record<string, string>)['*'] ?? '';
    const served: GreeterModule | undefined = greeterModules[name];
    if (served === undefined) {
      return reply.code(404).send({ error: 'no such greeter module' });
    }
    void reply.type(served.type);
    return served.source;
  });
}

/** The wire package's modules the greeter loads, and those they import, at their paths in its build. */
const GREETER_MENU_MODULES: ReadonlyArray<string> = [
  'logo/brain.js', 'ansi/ansi.js', 'ansi/grammar.js', 'ansi/plain.js', 'ansi/chunkings.js', 'ansi/terminalState.js',
];

/**
 * The greeter's modules: the wire package's own, from where they are
 * installed, each at its path in the package's build so the imports between
 * them resolve in the browser as they do on disk; and the door's mark. Read
 * once; a porter does not restart for a menu upgrade.
 *
 * @returns The modules, by their path under `/greeter/`.
 */
function greeterModules_read(): Record<string, GreeterModule> {
  const built: string = dirname(dirname(fileURLToPath(import.meta.resolve('@fnndsc/menu/ansi'))));
  const modules: Record<string, GreeterModule> = {
    // The door wears the surface's own mark on its tab.
    'favicon.svg': { type: 'image/svg+xml', source: FAVICON_SVG },
  };
  for (const module of GREETER_MENU_MODULES) {
    modules[module] = { type: 'text/javascript; charset=utf-8', source: readFileSync(join(built, module), 'utf-8') };
  }
  return modules;
}

/**
 * Registers the door's pages.
 *
 * @param app - The application.
 * @param door - The door's context.
 *
 * @example
 * ```ts
 * pageRoutes_register(app, door);
 * ```
 */
export function pageRoutes_register(app: FastifyInstance, door: DoorContext): void {
  const { config, registry, codes } = door;
  // Its own version beside its sessions: a deploy that would replace porter says which version it replaces and what it ends.
  const version: string = porterVersion_read();
  app.get('/healthz', async (): Promise<HealthAnswer> => ({ ok: true, cube: config.cubeUrl, sessions: registry.all().length, version }));

  app.get('/', async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const key: string | null = door.requestKey_read(request);
    const entry: SessionEntry | null = key === null ? null : registry.get(key);
    await reply.redirect(entry === null ? '/login' : `/s/${entry.key}/?door`, 302);
  });

  app.get('/login', async (request: FastifyRequest, reply: FastifyReply): Promise<string> => {
    const query = request.query as { reason?: unknown; code?: unknown };
    const reason: string | null = typeof query.reason === 'string' && query.reason.length > 0 ? query.reason : null;
    void reply.type('text/html; charset=utf-8');
    if (typeof query.code === 'string' && query.code.length > 0) {
      // The device-code variant: the same door, saying which chell it is for.
      const host: string | null = codes.host_find(query.code);
      if (host === null) return loginPage_render(config.cubeUrl, `the code ${query.code} is not waiting (ten minutes, once); run chell auth login again`);
      return loginPage_render(config.cubeUrl, reason, { code: query.code, host });
    }
    return loginPage_render(config.cubeUrl, reason);
  });

  // Where a human types the code chell showed: the login page with a code field.
  app.get('/device', async (request: FastifyRequest, reply: FastifyReply): Promise<string> => {
    const reason: unknown = (request.query as { reason?: unknown }).reason;
    void reply.type('text/html; charset=utf-8');
    return loginPage_render(config.cubeUrl, typeof reason === 'string' && reason.length > 0 ? reason : null, 'ask');
  });

  greeterRoutes_register(app, door);
}

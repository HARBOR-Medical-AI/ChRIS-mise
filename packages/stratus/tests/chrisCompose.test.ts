/**
 * @file The compose file, byte for byte: `compose_render` for the minimal
 * profile and for a profile naming every service in another order, each
 * with no target, a host, a porter, and a porter with berths, against the
 * texts it wrote when it was one function (tests/fixtures/compose). The
 * services come out in the profile's order, porter and the launcher after.
 */
import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compose_render, type ChrisTarget } from '../src/chris/compose.js';
import { CHRIS_PROFILES, type ChrisProfile } from '../src/chris/profiles.js';

const FIXTURES: string = join(process.cwd(), 'tests', 'fixtures', 'compose');

/** A profile naming every service the compose file knows, in an order of its own. */
const EVERY: ChrisProfile = { name: 'every', summary: '', floor: { vcpu: 1, memory: 1, data: 1 }, services: ['caddy', 'pfcon', 'scheduler', 'worker-periodic', 'worker-background', 'worker-heavy', 'worker-register', 'worker-mains', 'chris', 'migrate', 'files-fix', 'nats', 'cache', 'dragonfly', 'db'] };

/** The targets, by the fixture's name for them. */
const TARGETS: ReadonlyArray<[string, ChrisTarget | null]> = [
  ['none', null],
  ['host', { host: 'cube.example.org', address: '203.0.113.10' }],
  ['porter', { host: 'cube.example.org', address: '203.0.113.10', porter: 'porter.example.org' }],
  ['berths', { host: 'cube.example.org', address: '203.0.113.10', porter: 'porter.example.org', berths: { dockerGid: 998 } }],
];

/** A fixture's text. */
const golden = (name: string): string => readFileSync(join(FIXTURES, `${name}.yml`), 'utf-8');

describe('compose_render', () => {
  for (const profile of [CHRIS_PROFILES['minimal'] as ChrisProfile, EVERY]) {
    for (const [name, target] of TARGETS) {
      it(`writes ${profile.name} with ${name} as it did`, () => {
        expect(compose_render(profile, target)).toBe(golden(`${profile.name}-${name}`));
      });
    }
  }

  it('runs no porter without a host, berths or not', () => {
    expect(compose_render(CHRIS_PROFILES['minimal'] as ChrisProfile, { host: null, address: '203.0.113.10', porter: 'porter.example.org', berths: { dockerGid: 5 } })).toBe(golden('minimal-none'));
  });

  it('refuses a profile naming a service there is none of', () => {
    expect(() => compose_render({ ...EVERY, name: 'odd', services: ['db', 'pman'] })).toThrow('the profile odd names pman, which is not a service');
  });
});

/**
 * @file The `stratus.hosts` model: a declared host and the CUBEs found on
 * it, each marked found; and `chris status` carrying them beside the ChRIS
 * stratus deployed.
 */
import { describe, it, expect } from '@jest/globals';
import { chrisStatusModelSchema } from '../src/script.js';
import { hostsModelSchema, STRATUS_HOSTS_MODEL_KIND } from '../src/substrate.js';

/** A CUBE found on a lab box. */
const FOUND = { host: 'lab', container: 'chris', image: 'fnndsc/cube:6.11.0', version: '6.11.0', port: 8000, url: 'http://lab:8000/api/v1/', status: 200, up: true, origin: 'found' };

describe('the stratus.hosts model', () => {
  it('reads a host as read, and one shown from its record alone', () => {
    expect(STRATUS_HOSTS_MODEL_KIND).toBe('stratus.hosts');
    const read = { name: 'lab', reach: 'ssh', address: 'lab', user: 'ops', key: null, declared: '2026-12-12T00:00:00Z', read: '2026-12-12T01:00:00Z', reachable: true, why: null, engine: { name: 'docker', version: '27.3.1' }, cubes: [FOUND] };
    const record = { ...read, reach: 'local', address: 'localhost', user: null, read: null, reachable: null, engine: null, cubes: [] };
    expect(hostsModelSchema.safeParse({ hosts: [read, record] }).success).toBe(true);
  });

  it('refuses a CUBE not marked found, and an engine it does not know', () => {
    const host = { name: 'lab', reach: 'ssh', address: 'lab', user: 'ops', key: null, declared: 'x', read: null, reachable: null, why: null, engine: null, cubes: [] };
    expect(hostsModelSchema.safeParse({ hosts: [{ ...host, cubes: [{ ...FOUND, origin: 'deployed' }] }] }).success).toBe(false);
    expect(hostsModelSchema.safeParse({ hosts: [{ ...host, engine: { name: 'lxc', version: null } }] }).success).toBe(false);
  });

  it('lets chris status carry the found CUBEs, and an older daemon none', () => {
    expect(chrisStatusModelSchema.safeParse({ chris: [], found: [FOUND] }).success).toBe(true);
    expect(chrisStatusModelSchema.safeParse({ chris: [] }).success).toBe(true);
  });
});

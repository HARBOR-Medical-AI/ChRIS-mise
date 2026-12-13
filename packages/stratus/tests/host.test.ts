/**
 * @file `host`: hosts stratus did not build. `host new` declares one reached
 * over ssh or this machine, `host forget` drops the record, `host status`
 * reads each, read-only: whether it answers, its engine, and the CUBEs
 * running there, found and never managed. `chris status` lists those CUBEs;
 * the home holds a file per host. The reach is injected: no ssh, no socket
 * and no network but a socket a suite serves itself.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { envelopeHandler_get } from '@fnndsc/brasa/core';
import { ansi_strip, chrisStatusModelSchema, hostsModelSchema, type HostsModel } from '@fnndsc/menu';
import { stratusBackend_make } from '../src/backend.js';
import { FakeDriver, fakeCloud_sample } from '../src/cloud/fake/driver.js';
import { hostReach_fake } from '../src/cloud/fake/host.js';
import { ClusterStore } from '../src/cluster/state.js';
import type { HostCommandContext } from '../src/commands/host.js';
import { cubes_find, dockerPs_parse, engineApi_parse, podmanPs_parse, probeAnswer_parse } from '../src/host/engine.js';
import { hostReach_default, PROBE_SCRIPT, sshHostArgs_build, type HostReach } from '../src/host/probe.js';
import { engineSocket_get, engineSockets_derive } from '../src/host/socket.js';
import { HostStore, sshTarget_parse } from '../src/host/state.js';
import { NetStore } from '../src/net/state.js';
import { VmStore } from '../src/vm/state.js';
import { host_run } from './support/commandRun.js';

/** `docker ps --format '{{json .}}'` on a host running miniChRIS, beside an unrelated container. */
const DOCKER_PS: string = [
  '{"Command":"\\"/entrypoint.sh /etc…\\"","Image":"registry:2","Names":"registry","Ports":"0.0.0.0:5000->5000/tcp, [::]:5000->5000/tcp","State":"running"}',
  '{"Command":"\\"/usr/local/bin/uvicorn…\\"","Image":"ghcr.io/fnndsc/cube:6.11.0","Names":"minichris-chris-1","Ports":"0.0.0.0:8000->8000/tcp, [::]:8000->8000/tcp","State":"running"}',
  '{"Command":"\\"celery -A core work…\\"","Image":"ghcr.io/fnndsc/cube:6.11.0","Names":"minichris-worker-1","Ports":"","State":"running"}',
  'not json',
].join('\n');

/** `podman ps --format json` on a host running CUBE untagged and a database. */
const PODMAN_PS: string = JSON.stringify([
  { Names: ['cube'], Image: 'docker.io/fnndsc/cube', Command: ['uvicorn', 'config.asgi:application'], Ports: [{ host_ip: '', container_port: 8000, host_port: 8100, range: 1, protocol: 'tcp' }], State: 'running' },
  { Names: ['db'], Image: 'docker.io/library/postgres:16', Command: null, Ports: null, State: 'running' },
]);

/**
 * A reach whose ssh answers with what it is given, and whose CUBEs answer as told.
 *
 * @param stdout - What the probe prints over ssh.
 * @param code - ssh's exit.
 * @returns The reach, and the URLs it was asked.
 */
function reach_make(stdout: string, code: number = 0): { reach: HostReach; asked: string[] } {
  const asked: string[] = [];
  const reach: HostReach = {
    refusal_get: (): string | null => null,
    ssh_run: async () => ({ code, stdout, stderr: code === 255 ? 'ssh: connect to host lab.example.org port 22: No route to host\n' : '' }),
    socket_get: async () => ({ error: 'ENOENT' }),
    sockets: [{ engine: 'docker', path: '/none/docker.sock' }],
    status_get: async (url: string): Promise<number | null> => { asked.push(url); return url.includes(':8000/') ? 200 : null; },
  };
  return { reach, asked };
}

/**
 * The model a `host` answer carries.
 *
 * @param model - The envelope's model.
 * @returns It, read as `stratus.hosts`.
 */
function hosts_of(model: unknown): HostsModel {
  const kind: unknown = typeof model === 'object' && model !== null && 'kind' in model ? model.kind : null;
  expect(kind).toBe('stratus.hosts');
  return hostsModelSchema.parse(typeof model === 'object' && model !== null && 'data' in model ? model.data : null);
}

describe('what an engine lists', () => {
  it('reads docker ps one object a line, its ports once each, a line that is not JSON left out', () => {
    const containers = dockerPs_parse(DOCKER_PS);
    expect(containers.map((one) => one.name)).toEqual(['registry', 'minichris-chris-1', 'minichris-worker-1']);
    expect(containers[1]?.ports).toEqual([{ hostPort: 8000, containerPort: 8000 }]);
    // CUBE's API is a CUBE; its worker runs the same image under celery and is not one.
    expect(cubes_find(containers)).toEqual([{ container: 'minichris-chris-1', image: 'ghcr.io/fnndsc/cube:6.11.0', version: '6.11.0', port: 8000 }]);
  });

  it('reads podman ps as one array, an untagged image read as latest', () => {
    const containers = podmanPs_parse(PODMAN_PS);
    expect(containers.map((one) => one.name)).toEqual(['cube', 'db']);
    expect(cubes_find(containers)).toEqual([{ container: 'cube', image: 'docker.io/fnndsc/cube', version: 'latest', port: 8100 }]);
    expect(podmanPs_parse('')).toEqual([]);
    expect(podmanPs_parse('{"not":"an array"}')).toEqual([]);
  });

  it('reads the engine API\'s listing, and a CUBE that publishes no port', () => {
    const containers = engineApi_parse([
      { Names: ['/chris'], Image: 'fnndsc/cube:6.10.0@sha256:abc123', Command: 'uvicorn', Ports: [{ PrivatePort: 8000, Type: 'tcp' }] },
      { Names: ['/web'], Image: 'nginx', Ports: [{ PrivatePort: 80, PublicPort: 8080, Type: 'tcp' }, { PrivatePort: 53, PublicPort: 53, Type: 'udp' }] },
      { Image: 42 },
    ]);
    expect(containers).toEqual([
      { name: 'chris', image: 'fnndsc/cube:6.10.0@sha256:abc123', command: 'uvicorn', ports: [] },
      { name: 'web', image: 'nginx', command: '', ports: [{ hostPort: 8080, containerPort: 80 }] },
    ]);
    expect(cubes_find(containers)).toEqual([{ container: 'chris', image: 'fnndsc/cube:6.10.0@sha256:abc123', version: '6.10.0', port: null }]);
    expect(engineApi_parse({})).toEqual([]);
  });

  it('reads the probe\'s answer: the engine that listed, or why none did', () => {
    expect(probeAnswer_parse(`stratus-engine docker 27.3.1\n${DOCKER_PS}\n`).engine).toEqual({ name: 'docker', version: '27.3.1' });
    expect(probeAnswer_parse(`stratus-engine podman 5.2.0\n${PODMAN_PS}\n`).containers).toHaveLength(2);
    expect(probeAnswer_parse('stratus-refused docker permission denied while trying to connect\nstratus-engine none\n')).toEqual({ engine: null, why: 'docker: permission denied while trying to connect', containers: [] });
    expect(probeAnswer_parse('stratus-engine none\n').why).toBe('no docker or podman answers there');
  });
});

describe('the probe script', () => {
  let bin: string;

  beforeEach(() => { bin = mkdtempSync(path.join(tmpdir(), 'stratus-probe-')); });
  afterEach(() => { rmSync(bin, { recursive: true, force: true }); });

  /**
   * A stand-in for an engine's program.
   *
   * @param name - Its name.
   * @param body - Its shell body.
   */
  function program_write(name: string, body: string): void {
    writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(path.join(bin, name), 0o755);
  }

  /**
   * Runs the script as ssh runs it, `sh -s` with the script on stdin.
   *
   * @returns What it printed.
   */
  function script_run(): string {
    return spawnSync('sh', ['-s'], { input: PROBE_SCRIPT, encoding: 'utf-8', env: { PATH: `${bin}:/usr/bin:/bin` } }).stdout;
  }

  it('prints docker\'s listing under its header when docker lists', () => {
    program_write('docker', `case "$1" in ps) printf '%s\\n' '${DOCKER_PS.split('\n')[1] ?? ''}';; version) echo 27.3.1;; esac`);
    program_write('podman', 'exit 1');
    const read = probeAnswer_parse(script_run());
    expect(read.engine).toEqual({ name: 'docker', version: '27.3.1' });
    expect(cubes_find(read.containers)).toHaveLength(1);
  });

  it('says why docker did not list, and goes on to podman', () => {
    program_write('docker', 'echo "permission denied while trying to connect to the Docker daemon socket" >&2; exit 1');
    program_write('podman', `case "$1" in ps) printf '%s\\n' '${PODMAN_PS}';; version) echo 5.2.0;; esac`);
    const printed: string = script_run();
    expect(printed).toContain('stratus-refused docker permission denied');
    expect(probeAnswer_parse(printed).engine).toEqual({ name: 'podman', version: '5.2.0' });
  });
});

describe('host', () => {
  let root: string;
  let hosts: HostStore;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'stratus-host-'));
    hosts = new HostStore(path.join(root, 'hosts'));
  });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  it('declares a host over ssh, kept beside the other records, and says it unchanged or changed', async () => {
    const context: HostCommandContext = { hosts, reach: reach_make('').reach };
    const made = await host_run(context, ['new', 'lab', '--ssh', 'rudolph@lab.example.org', '--key', '/keys/lab']);
    expect(made.status).toBe('ok');
    expect(ansi_strip(made.rendered)).toContain('lab: declared\nlab  ssh rudolph@lab.example.org  key /keys/lab');
    expect(hosts_of(made.model).hosts[0]).toMatchObject({ name: 'lab', reach: 'ssh', address: 'lab.example.org', user: 'rudolph', key: '/keys/lab', read: null });
    const kept = JSON.parse(readFileSync(path.join(root, 'hosts', 'lab', 'state.json'), 'utf-8')) as { spec: string };
    expect(JSON.parse(kept.spec)).toEqual({ reach: 'ssh', user: 'rudolph', address: 'lab.example.org', key: '/keys/lab' });
    expect((await host_run(context, ['new', 'lab', '--ssh', 'rudolph@lab.example.org', '--key', '/keys/lab'])).rendered).toBe('lab: unchanged\n');
    expect(ansi_strip((await host_run(context, ['new', 'lab', '--ssh', 'ops@10.0.0.7'])).rendered)).toContain('lab: changed (it was ssh rudolph@lab.example.org  key /keys/lab)');
    expect(hosts.host_read('lab')?.spec).toEqual({ reach: 'ssh', user: 'ops', address: '10.0.0.7' });
  });

  it('declares this machine once, and refuses a line that does not say one way to reach a host', async () => {
    const context: HostCommandContext = { hosts, reach: reach_make('').reach };
    expect((await host_run(context, ['new', 'laptop', '--local'])).status).toBe('ok');
    expect(hosts.host_read('laptop')?.spec).toEqual({ reach: 'local' });
    const refusals: ReadonlyArray<readonly [string[], string]> = [
      [['new', 'again', '--local'], 'this machine is declared already, as laptop'],
      [['new', 'both', '--local', '--ssh', 'a@b'], 'one way'],
      [['new', 'neither'], 'one way'],
      [['new', 'keyed', '--local', '--key', '/k'], '--key is for a host reached over ssh'],
      [['new', 'bad', '--ssh', 'x@-oProxyCommand=x'], 'not <user>@<address>'],
      [['new', 'Bad_Name', '--ssh', 'a@b'], 'a host\'s name is lower-case'],
    ];
    for (const [words, said] of refusals) {
      const answer = await host_run(context, words);
      expect(answer.status).toBe('error');
      expect(answer.renderedErr).toContain(said);
    }
    expect(hosts.names_list()).toEqual(['laptop']);
  });

  it('forgets a host\'s record and nothing else, and refuses one not declared', async () => {
    const context: HostCommandContext = { hosts, reach: reach_make('').reach };
    await host_run(context, ['new', 'lab', '--ssh', 'rudolph@lab.example.org']);
    const forgot = await host_run(context, ['forget', 'lab']);
    expect(forgot.rendered).toContain('lab: forgotten; nothing on the host was touched');
    expect(hosts.names_list()).toEqual([]);
    expect(existsSync(path.join(root, 'hosts', 'lab', 'state.json'))).toBe(false);
    expect((await host_run(context, ['forget', 'lab'])).renderedErr).toContain('lab: no such host');
  });

  it('reads a host over ssh: its engine, and a CUBE found there, asked at its address with no credential', async () => {
    const { reach, asked } = reach_make(`stratus-engine docker 27.3.1\n${DOCKER_PS}\n`);
    const context: HostCommandContext = { hosts, reach };
    await host_run(context, ['new', 'lab', '--ssh', 'rudolph@lab.example.org']);
    const status = await host_run(context, ['status']);
    const text: string = ansi_strip(status.rendered);
    expect(text).toContain('  answers  docker 27.3.1');
    expect(text).toContain('  cube minichris-chris-1  ghcr.io/fnndsc/cube:6.11.0  http://lab.example.org:8000/api/v1/  answers 200  found: not deployed by stratus, read-only');
    expect(asked).toEqual(['http://lab.example.org:8000/api/v1/']);
    const host = hosts_of(status.model).hosts[0];
    expect(host).toMatchObject({ name: 'lab', reachable: true, why: null, engine: { name: 'docker', version: '27.3.1' } });
    expect(host?.cubes).toEqual([{ host: 'lab', container: 'minichris-chris-1', image: 'ghcr.io/fnndsc/cube:6.11.0', version: '6.11.0', port: 8000, url: 'http://lab.example.org:8000/api/v1/', status: 200, up: true, origin: 'found' }]);
    // `host <name>` is that one's status.
    expect((await host_run(context, ['lab'])).rendered).toBe(status.rendered);
  });

  it('reads podman over ssh, a CUBE that does not answer said so', async () => {
    const context: HostCommandContext = { hosts, reach: reach_make(`stratus-engine podman 5.2.0\n${PODMAN_PS}\n`).reach };
    await host_run(context, ['new', 'box', '--ssh', 'ops@fe80::1']);
    const status = await host_run(context, ['status', 'box']);
    expect(ansi_strip(status.rendered)).toContain('cube cube  docker.io/fnndsc/cube  http://[fe80::1]:8100/api/v1/  does not answer');
    expect(hosts_of(status.model).hosts[0]?.cubes[0]).toMatchObject({ version: 'latest', status: null, up: false });
  });

  it('says a host that does not answer, and why, with nothing found', async () => {
    const context: HostCommandContext = { hosts, reach: reach_make('', 255).reach };
    await host_run(context, ['new', 'lab', '--ssh', 'rudolph@lab.example.org']);
    const status = await host_run(context, ['status']);
    expect(ansi_strip(status.rendered)).toContain('  does not answer: ssh: connect to host lab.example.org port 22: No route to host');
    expect(hosts_of(status.model).hosts[0]).toMatchObject({ reachable: false, engine: null, cubes: [] });
  });

  it('reads this machine\'s engine on its socket, and says a session that may not read hosts', async () => {
    const context: HostCommandContext = { hosts, reach: hostReach_fake() };
    await host_run(context, ['new', 'laptop', '--local']);
    const status = await host_run(context, ['status']);
    expect(ansi_strip(status.rendered)).toContain('laptop  this machine (local)');
    const host = hosts_of(status.model).hosts[0];
    expect(host).toMatchObject({ address: 'localhost', reachable: true, engine: { name: 'podman', version: '5.2.0' } });
    expect(host?.cubes[0]).toMatchObject({ url: 'http://localhost:8010/api/v1/', up: true, origin: 'found' });
    const refused = await host_run({ hosts, reach: { ...hostReach_fake(), refusal_get: () => 'host status: no programs here' } }, ['status']);
    expect(ansi_strip(refused.rendered)).toContain('  not read: host status: no programs here');
    expect(hosts_of(refused.model).hosts[0]).toMatchObject({ read: null, reachable: null });
  });

  it('says there are none, and refuses a host not declared', async () => {
    const context: HostCommandContext = { hosts, reach: reach_make('').reach };
    const none = await host_run(context, []);
    expect(none.rendered).toContain('no hosts: host new <name> --ssh <user>@<address>');
    expect(hosts_of(none.model).hosts).toEqual([]);
    expect((await host_run(context, ['status', 'ghost'])).renderedErr).toContain('ghost: no such host (none declared)');
  });
});

describe('a host\'s reach', () => {
  let root: string;

  beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), 'stratus-reach-')); });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  it('reaches over ssh with the key named and no other, the host key kept in its folder', () => {
    const hosts: HostStore = new HostStore(path.join(root, 'hosts'));
    const host = hosts.host_declare('lab', { reach: 'ssh', user: 'rudolph', address: 'lab.example.org', key: '/keys/lab' });
    expect(sshHostArgs_build(hosts, host)).toEqual([
      '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile=${path.join(root, 'hosts', 'lab', 'known_hosts')}`,
      '-o', 'IdentityFile=/keys/lab', '-o', 'IdentitiesOnly=yes', 'rudolph@lab.example.org',
    ]);
    expect(sshTarget_parse('nobody')).toBeNull();
    expect(hostReach_default(hosts).sockets[0]?.engine).toBe('docker');
  });

  it('tries Docker\'s socket first, then Podman\'s', () => {
    expect(engineSockets_derive({ DOCKER_HOST: 'unix:///srv/docker.sock', XDG_RUNTIME_DIR: '/run/user/7' })).toEqual([
      { engine: 'docker', path: '/srv/docker.sock' }, { engine: 'podman', path: '/run/user/7/podman/podman.sock' }, { engine: 'podman', path: '/run/podman/podman.sock' },
    ]);
    expect(engineSockets_derive({}).map((socket) => socket.path)).toEqual(['/var/run/docker.sock', '/run/podman/podman.sock']);
  });

  it('GETs from an engine\'s socket, and says why one is not there', async () => {
    const socket: string = path.join(root, 'engine.sock');
    const server: Server = createServer((ask, answer) => { answer.writeHead(200, { 'content-type': 'application/json' }); answer.end(ask.url === '/version' ? '{"Version":"29.8.2"}' : '[]'); });
    await new Promise<void>((resolve) => { server.listen(socket, resolve); });
    try {
      expect(await engineSocket_get(socket, '/version')).toEqual({ status: 200, body: '{"Version":"29.8.2"}' });
    } finally {
      await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
    }
    expect(await engineSocket_get(path.join(root, 'none.sock'), '/version')).toEqual({ error: 'ENOENT' });
  });
});

describe('found CUBEs in the session', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'stratus-found-'));
    mkdirSync(path.join(root, 'clusters'));
  });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  it('are listed by chris status, marked found, and each host is a read-only file in the home', async () => {
    const made = stratusBackend_make({
      driver: new FakeDriver(fakeCloud_sample()), configDir: path.join(root, 'config'), store: new ClusterStore(path.join(root, 'clusters')),
      nets: new NetStore(path.join(root, 'nets')), vms: new VmStore(path.join(root, 'vms')), hostReach: hostReach_fake(),
    });
    await made.backend.session.init();
    await envelopeHandler_get('host')!(['new', 'lab', '--ssh', 'rudolph@lab.example.org']);
    await envelopeHandler_get('host')!(['new', 'gone', '--ssh', 'rudolph@unreachable.example.org']);
    expect(made.hosts.root).toBe(path.join(root, 'hosts'));
    const chris = await envelopeHandler_get('chris')!(['status']);
    expect(ansi_strip(chris.rendered)).toBe('lab  cube minichris-chris-1  fnndsc/cube:6.11.0  http://lab.example.org:8000/api/v1/  answers 200  found: not deployed by stratus, read-only\n');
    const model = chrisStatusModelSchema.parse((chris.model as { data: unknown }).data);
    expect(model).toEqual({ chris: [], found: [{ host: 'lab', container: 'minichris-chris-1', image: 'fnndsc/cube:6.11.0', version: '6.11.0', port: 8000, url: 'http://lab.example.org:8000/api/v1/', status: 200, up: true, origin: 'found' }] });
    const files = made.backend.files!;
    expect((await files.read('/home/rudolph/hosts/lab')).toString()).toMatch(/^lab {2}ssh rudolph@lab\.example\.org\n {2}declared .*, not built by stratus: host status lab reads it\n$/);
    await expect(files.write!('/home/rudolph/hosts/lab', Buffer.from('x'))).rejects.toThrow('a record changes through host');
    const listing = await made.backend.vfs!.dispatcher.list('/home/rudolph/hosts');
    expect(listing.ok && listing.value.map((item) => item.name)).toEqual(['gone', 'lab']);
  });
});

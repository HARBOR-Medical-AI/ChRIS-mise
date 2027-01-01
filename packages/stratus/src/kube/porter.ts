/**
 * @file porter on a cluster (docs/stratus.adoc, "porter on a cluster"): the
 * web interface people sign in to, beside CUBE in its namespace, in every
 * profile. One pod runs the published porter, installed as the pod starts at
 * the version npm named when the deploy ran; the router serves it at
 * `porter.<the cluster's apps domain>`, and it reaches CUBE by its service.
 *
 * With berths, each person's session is a pod of their own (`berths.ts`), and
 * porter asks their launcher for it. Without, every session runs in porter's
 * one pod, as the one user OpenShift gives it, so a program one person started
 * there could read another's saved login. Those sessions start no program and open no file of the
 * pod's: `CALYPSO_NO_PTY` takes away the terminal, whose shell would run on
 * porter's side, and a session's host control is off unless asked for, which
 * porter never does.
 *
 * Key components:
 * - `porterObjects_build`: the claim, the secret, the network policy, the service, the route and the deployment.
 * - `porter_ensure`: them, made or brought to what they should be.
 * - `porterJourney_run`: the test user signed in through the public address, until the session opens.
 *
 * Typical usage:
 * ```ts
 * await porter_ensure(call);
 * const said: string = await porterJourney_run(call, python, trust);
 * ```
 *
 * Dependencies: the cluster's Kubernetes API, npm's registry for the
 * version, and the smoke journey's Python on the host for the sign-in.
 *
 * @module
 */

import { randomBytes } from 'node:crypto';

import { BERTH_LAUNCHER_SECRET_FILE, STUDIES_GIB } from '@fnndsc/menu';
import { z } from 'zod';

import { berths_ensure, berths_remove, launcherAddress_derive } from './berths.js';
import { CUBE_TLS_SECRET, type PlacedObject } from './certManager.js';
import type { ChrisCall, HostResult } from './chris.js';
import { object_apply, object_find, type KubeObject } from './objects.js';
import { PORTER_APP, porterInstaller_build } from './porterInstall.js';
import { CHRIS_IMAGES, PORTER_DIST_TAG } from '../chris/profiles.js';
import { DEPLOY_TASKS } from '../chris/tasks.js';
import { json_read } from '../read.js';

/** The workload porter adds, after `<release>-`. */
export const PORTER_DEPLOYMENT: string = 'porter';

/** The secret porter signs its cookies with, under the ChRIS's `auth/`. */
export const PORTER_SECRET_FILE: string = 'porter-secret';

/** The disk of porter's sessions, in GiB: the least a block volume has on this cloud. */
export const PORTER_STATE_GIB: number = STUDIES_GIB.least;

/** The port porter listens on in its pod. */
const PORTER_PORT: number = 4180;

/** Where porter's sessions, and the secret it carries to the berth launcher, are mounted in its pod. */
const PORTER_HOME: string = '/var/lib/porter';
const PORTER_KEYS: string = '/run/porter';

/** The pods' addresses on a cluster that does not say its own: OpenShift's default. */
const POD_NETWORK_DEFAULT: string = '10.128.0.0/14';

/** The secret porter carries to the berth launcher, in porter's own namespace. */
const BERTHS_SECRET: string = 'berth-launcher';

/** What the journey's answer line starts with. */
const PORTER_MARK: string = 'stratus-porter';

/** npm's answer for a package's tag, as far as it is read. */
const npmTagSchema = z.object({ version: z.string().regex(/^\d+\.\d+\.\d+[\w.+-]*$/) });

/** The cluster's network, as far as it is read. */
const networkSchema = z.looseObject({ status: z.looseObject({ clusterNetwork: z.array(z.looseObject({ cidr: z.string() })).optional() }).optional() });

/** The journey's answer: the step that failed and why, or neither; and whether the session came up in a berth, null when it ran already. */
const journeySchema = z.object({ failed: z.string().nullable(), why: z.string().nullable(), berth: z.boolean().nullable().optional(), seconds: z.number() });

/**
 * What porter's objects are made from.
 *
 * @example
 * ```ts
 * const ask: PorterAsk = { release: CHRIS_RELEASE, host: 'porter.apps.harbor.example.org', version: '0.15.2', secret, trusted: false, podNetworks: ['10.128.0.0/14'], launcherSecret: null };
 * ```
 */
export interface PorterAsk {
  /** The release it stands beside, and its namespace. */
  readonly release: ChrisCall['release'];
  /** Its public host. */
  readonly host: string;
  /** The version of `@fnndsc/porter` it runs. */
  readonly version: string;
  /** What it signs its cookies with. */
  readonly secret: string;
  /** Whether its route serves the certificate made with CUBE's, or the router's own. */
  readonly trusted: boolean;
  /** The addresses the router comes from: the forwarded headers porter believes. */
  readonly podNetworks: ReadonlyArray<string>;
  /** The secret porter carries to the berth launcher, when each person has a berth; null when sessions share porter's pod. */
  readonly launcherSecret: string | null;
}

/**
 * The version of porter npm names as its latest.
 *
 * @returns The version.
 * @throws {Error} When npm does not answer with one.
 *
 * @example
 * ```ts
 * await porterLatest_fetch(); // '0.15.2'
 * ```
 */
export async function porterLatest_fetch(): Promise<string> {
  const answer: Response = await fetch(`https://registry.npmjs.org/@fnndsc/porter/${PORTER_DIST_TAG}`, { signal: AbortSignal.timeout(30_000) });
  if (!answer.ok) throw new Error(`npm did not say porter's latest version: HTTP ${String(answer.status)}`);
  return json_read(await answer.text(), npmTagSchema, 'npm\'s answer for porter').version;
}

/**
 * porter's container.
 *
 * @param ask - What it is made from.
 * @returns The container.
 */
function porterContainer_build(ask: PorterAsk): Record<string, unknown> {
  const { namespace, release } = ask.release;
  const env: Record<string, string> = {
    HOME: PORTER_HOME,
    PORTER_CUBE_URL: `http://${release}-server.${namespace}.svc:8000/api/v1/`,
    PORTER_STATE_DIR: `${PORTER_HOME}/sessions`,
    PORTER_HOST: '0.0.0.0',
    PORTER_PORT: String(PORTER_PORT),
    PORTER_PUBLIC_ORIGIN: `https://${ask.host}`,
    PORTER_TRUSTED_PROXIES: ask.podNetworks.join(','),
    ...(ask.launcherSecret !== null
      ? { PORTER_BERTHS: 'launcher', PORTER_LAUNCHER: launcherAddress_derive(namespace), PORTER_LAUNCHER_SECRET_FILE: `${PORTER_KEYS}/${BERTH_LAUNCHER_SECRET_FILE}` }
      // Every session shares this pod and its user: none gets a shell in it.
      : { CALYPSO_NO_PTY: '1' }),
  };
  return {
    name: 'porter', image: `${CHRIS_IMAGES.node}-slim`,
    command: ['node', `${PORTER_APP}/node_modules/@fnndsc/porter/dist/porter.js`],
    env: [
      ...Object.entries(env).map(([name, value]: [string, string]) => ({ name, value })),
      { name: 'PORTER_SECRET', valueFrom: { secretKeyRef: { name: `${release}-porter`, key: 'secret' } } },
    ],
    ports: [{ name: 'http', containerPort: PORTER_PORT, protocol: 'TCP' }],
    readinessProbe: { httpGet: { path: '/healthz', port: 'http' }, periodSeconds: 5 },
    livenessProbe: { httpGet: { path: '/healthz', port: 'http' }, initialDelaySeconds: 30, periodSeconds: 20, timeoutSeconds: 10, failureThreshold: 6 },
    securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } },
    // Each open session is a process of its own.
    resources: { requests: { cpu: '250m', memory: '1Gi' }, limits: { memory: '8Gi' } },
    volumeMounts: [
      { name: 'app', mountPath: PORTER_APP, subPath: 'app', readOnly: true },
      { name: 'state', mountPath: PORTER_HOME, subPath: 'state' },
      ...(ask.launcherSecret !== null ? [{ name: 'app', mountPath: PORTER_KEYS, subPath: 'keys', readOnly: true }] : []),
    ],
  };
}

/**
 * porter's deployment: one pod, replaced and never doubled, since its disk is one node's at a time.
 *
 * @param ask - What it is made from.
 * @param labels - Its pod's labels.
 * @returns The deployment.
 */
function deployment_build(ask: PorterAsk, labels: Readonly<Record<string, string>>): KubeObject {
  const name: string = `${ask.release.release}-${PORTER_DEPLOYMENT}`;
  return {
    apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name, namespace: ask.release.namespace },
    spec: {
      replicas: 1, strategy: { type: 'Recreate' }, selector: { matchLabels: labels },
      template: {
        metadata: { labels },
        spec: {
          // Nothing in this pod speaks to the cluster, so it holds no key to it.
          automountServiceAccountToken: false,
          enableServiceLinks: false,
          // A session that ends leaves processes to its pod's first one, which then clears them.
          shareProcessNamespace: true,
          securityContext: { runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' }, fsGroupChangePolicy: 'OnRootMismatch' },
          initContainers: [porterInstaller_build(ask.version, { state: true, ...(ask.launcherSecret !== null ? { secret: BERTHS_SECRET } : {}) })],
          containers: [porterContainer_build(ask)],
          volumes: [{ name: 'app', emptyDir: {} }, { name: 'state', persistentVolumeClaim: { claimName: name } }],
        },
      },
    },
  };
}

/**
 * porter's way in: its policy, which lets only the router reach it, its service and its route.
 *
 * @param ask - What they are made from.
 * @param labels - Its pod's labels.
 * @returns The three objects.
 */
function wayIn_build(ask: PorterAsk, labels: Readonly<Record<string, string>>): PlacedObject[] {
  const { namespace } = ask.release;
  const name: string = `${ask.release.release}-${PORTER_DEPLOYMENT}`;
  // The router runs on its node's own network or in pods of its own, as the cluster was installed.
  const routers = ['ingress', 'host-network'].map((group: string) => ({ namespaceSelector: { matchLabels: { [`policy-group.network.openshift.io/${group}`]: '' } } }));
  // The router writes who asked itself: what a browser says of that is dropped. A session's stream may stay quiet for long.
  const annotations: Record<string, string> = { 'haproxy.router.openshift.io/set-forwarded-headers': 'replace', 'haproxy.router.openshift.io/timeout': '1h' };
  const routeMetadata = { name, namespace, annotations };
  return [
    {
      collection: `/apis/networking.k8s.io/v1/namespaces/${namespace}/networkpolicies`,
      object: {
        apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata: { name: `${name}-ways-in`, namespace },
        spec: { podSelector: { matchLabels: labels }, policyTypes: ['Ingress'], ingress: [{ from: routers, ports: [{ protocol: 'TCP', port: PORTER_PORT }] }] },
      },
    },
    {
      collection: `/api/v1/namespaces/${namespace}/services`,
      object: { apiVersion: 'v1', kind: 'Service', metadata: { name, namespace }, spec: { selector: labels, ports: [{ name: 'http', port: PORTER_PORT, protocol: 'TCP', targetPort: 'http' }] } },
    },
    {
      collection: `/apis/route.openshift.io/v1/namespaces/${namespace}/routes`,
      object: {
        apiVersion: 'route.openshift.io/v1', kind: 'Route', metadata: routeMetadata,
        spec: {
          host: ask.host, to: { kind: 'Service', name }, port: { targetPort: 'http' },
          tls: { termination: 'edge', insecureEdgeTerminationPolicy: 'Redirect', ...(ask.trusted ? { externalCertificate: { name: CUBE_TLS_SECRET } } : {}) },
        },
      },
    },
  ];
}

/**
 * porter's objects, in the order they are made: its secret and its way in before the pod they are for.
 *
 * @param ask - What they are made from.
 * @returns Each object with its collection.
 *
 * @example
 * ```ts
 * porterObjects_build(ask).map((one) => one.object.kind); // ['Secret', 'NetworkPolicy', 'Service', 'Route', 'Deployment']
 * ```
 */
export function porterObjects_build(ask: PorterAsk): PlacedObject[] {
  const { namespace, release } = ask.release;
  const labels: Record<string, string> = { 'app.kubernetes.io/instance': release, 'app.kubernetes.io/name': PORTER_DEPLOYMENT };
  return [
    {
      collection: `/api/v1/namespaces/${namespace}/secrets`,
      object: { apiVersion: 'v1', kind: 'Secret', metadata: { name: `${release}-porter`, namespace }, data: { secret: Buffer.from(ask.secret).toString('base64') } },
    },
    ...(ask.launcherSecret === null ? [] : [{
      collection: `/api/v1/namespaces/${namespace}/secrets`,
      object: { apiVersion: 'v1', kind: 'Secret', metadata: { name: BERTHS_SECRET, namespace }, data: { secret: Buffer.from(ask.launcherSecret).toString('base64') } },
    }]),
    ...wayIn_build(ask, labels),
    { collection: `/apis/apps/v1/namespaces/${namespace}/deployments`, object: deployment_build(ask, labels) },
  ];
}

/**
 * The secret porter signs its cookies with: the one kept with the ChRIS, or a new one kept there.
 *
 * @param call - The step.
 * @returns The secret.
 */
function porterSecret_ensure(call: ChrisCall): string {
  const held: string = call.secret_read(PORTER_SECRET_FILE)?.trim() ?? '';
  if (held !== '') return held;
  const made: string = randomBytes(32).toString('base64url');
  call.secret_write(PORTER_SECRET_FILE, `${made}\n`);
  return made;
}

/**
 * The disk porter keeps its sessions on, made once: a claim that stands is never changed.
 *
 * @param call - The step.
 */
async function porterClaim_ensure(call: ChrisCall): Promise<void> {
  const { namespace, release } = call.release;
  const collection: string = `/api/v1/namespaces/${namespace}/persistentvolumeclaims`;
  const name: string = `${release}-${PORTER_DEPLOYMENT}`;
  if (await object_find(call.kube, `${collection}/${name}`) !== null) return;
  await object_apply(call.kube, collection, {
    apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: { name, namespace },
    spec: { accessModes: ['ReadWriteOnce'], resources: { requests: { storage: `${String(PORTER_STATE_GIB)}Gi` } } },
  });
}

/**
 * The networks the router's requests come from, as the cluster says them.
 *
 * @param call - The step.
 * @returns The address ranges.
 */
async function podNetworks_read(call: ChrisCall): Promise<string[]> {
  const said = networkSchema.safeParse(await object_find(call.kube, '/apis/config.openshift.io/v1/networks/cluster'));
  const ranges: string[] = (said.success ? said.data.status?.clusterNetwork ?? [] : []).map((one): string => one.cidr);
  return ranges.length === 0 ? [POD_NETWORK_DEFAULT] : ranges;
}

/**
 * Puts porter up beside CUBE, at the version npm names now, and keeps where
 * it answers and what it runs. A deploy that finds a newer version replaces
 * the pod, which ends the sessions open in it.
 *
 * @param call - The step, after the chart.
 * @throws {Error} When npm names no version, or the cluster refuses an object.
 *
 * @example
 * ```ts
 * await porter_ensure(call);
 * ```
 */
export async function porter_ensure(call: ChrisCall): Promise<void> {
  const host: string = call.porterHost;
  const version: string = await call.porterLatest_read();
  await porterClaim_ensure(call);
  const berths: boolean = call.berths && call.files !== undefined;
  if (berths) call.tasks?.task_start(DEPLOY_TASKS.berths);
  const launcherSecret: string | null = berths && call.files !== undefined ? await berths_ensure(call, call.files, version) : null;
  const ask: PorterAsk = { release: call.release, host, version, secret: porterSecret_ensure(call), trusted: call.address.acme !== null, podNetworks: await podNetworks_read(call), launcherSecret };
  call.tasks?.task_start(DEPLOY_TASKS.signIn);
  for (const one of porterObjects_build(ask)) await object_apply(call.kube, one.collection, one.object);
  // Once porter no longer asks for them.
  if (!berths) await berths_remove(call);
  call.porter_keep?.({ url: `https://${host}/`, version });
  call.log(`porter ${version} at https://${host}/; its pod installs it as it starts`);
}

/**
 * The journey's program, for the host's Python: the test user signed in at
 * porter's public address, its session followed until it opens, its page
 * read, and signed out.
 */
const JOURNEY_PROGRAM: string = `
import http.cookiejar, json, os, ssl, time, urllib.error, urllib.request
base = os.environ["PORTER_URL"].rstrip("/")
trust = ssl.create_default_context(cafile=os.environ.get("SMOKE_CA_BUNDLE"))
if os.environ.get("SMOKE_INSECURE"):
    trust.check_hostname = False
    trust.verify_mode = ssl.CERT_NONE
web = urllib.request.build_opener(urllib.request.HTTPSHandler(context=trust), urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
begun = time.time()

def ask(path, body=None, timeout=60):
    headers = {"Accept": "application/json", "Origin": base}
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode()
    return web.open(urllib.request.Request(base + path, data=data, headers=headers), timeout=timeout)

def until(look, seconds):
    end = time.time() + seconds
    while True:
        try:
            return look()
        except (urllib.error.URLError, OSError) as error:
            if time.time() >= end:
                raise RuntimeError(str(error))
            time.sleep(3)

step = "porter answers"
failed = None
why = None
berth = None
try:
    until(lambda: ask("/healthz").read(), 120)
    step = "the test user signs in"
    with open(os.environ["CHRIS_SMOKE_PASSWORD_FILE"]) as kept:
        password = kept.read().strip()
    let_in = json.load(ask("/login", {"username": os.environ["CHRIS_SMOKE_USER"], "password": password}, 120))
    step = "the session opens"
    if let_in["state"] != "attached":
        berth = False
        with ask("/boot/" + let_in["key"], timeout=300) as boot:
            for line in boot:
                berth = berth or b"berth answers" in line
                if line.startswith(b"event: ready"):
                    break
                if line.startswith(b"event: failed"):
                    raise RuntimeError("porter could not start it")
            else:
                raise RuntimeError("porter ended its start without a word")
    until(lambda: ask(let_in["mount"]).read(), 30)
    ask("/logout", {}).read()
except urllib.error.HTTPError as error:
    failed = step
    why = f"HTTP {error.code}: {error.read()[:200].decode(errors='replace')}"
except Exception as error:
    failed = step
    why = str(error)
print("${PORTER_MARK} " + json.dumps({"failed": failed, "why": why, "berth": berth, "seconds": round(time.time() - begun)}))
`;

/**
 * The sign-in journey: the test user, from this host, through porter's public address.
 *
 * @param call - The step.
 * @param python - The Python that runs it, the smoke journey's.
 * @param env - The test user and what the address's certificate is trusted by, as the smoke journey takes them.
 * @returns What passed, in words.
 * @throws {Error} When a step failed, with it and why; or when the program gave no answer.
 *
 * @example
 * ```ts
 * await porterJourney_run(call, python, env); // 'the test user signed in at porter.apps.… in 14 s'
 * ```
 */
export async function porterJourney_run(call: ChrisCall, python: string, env: Readonly<Record<string, string>>): Promise<string> {
  const host: string = call.porterHost;
  call.log(`porter: the test user signs in at https://${host}/`);
  const answer: HostResult = await call.host(python, ['-'], { cwd: call.folder, signal: call.signal, stdin: JOURNEY_PROGRAM, env: { ...env, PORTER_URL: `https://${host}/` } });
  const line: string | undefined = answer.stdout.split('\n').find((each: string): boolean => each.startsWith(`${PORTER_MARK} `));
  if (answer.code !== 0 || line === undefined) throw new Error(`the sign-in test could not run: ${(answer.stderr || answer.stdout).trim().split('\n').at(-1) ?? ''}`);
  const said = json_read(line.slice(PORTER_MARK.length + 1), journeySchema, 'the sign-in test\'s answer');
  if (said.failed !== null) throw new Error(`the sign-in test failed at "${said.failed}": ${said.why ?? ''}`);
  const berths: boolean = call.berths && call.files !== undefined;
  if (berths && said.berth === false) throw new Error('the sign-in test got a session, but not in a berth of its own');
  return `the test user signed in at ${host} in ${String(said.seconds)} s${berths && said.berth === true ? ', in a berth of its own' : ''}`;
}

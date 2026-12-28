/**
 * @file The PACS side of ChRIS on a cluster, what the `complete` profile adds
 * (docs/stratus.adoc, D16): Orthanc keeps the studies, PFDCM asks it for them
 * on CUBE's behalf, and oxidicom receives what it sends and registers it in
 * CUBE. The chart installs the three; this file gives Orthanc its password,
 * closes the ways between them to everything else, and proves the chain with
 * one made-up image.
 *
 * Neither DICOM nor PFDCM's API asks for a login, and plugins, which are
 * people's own code, run in the same namespace. So each of the three takes
 * connections from the one that needs it alone.
 *
 * Key components:
 * - `pacs_prepare`: Orthanc's password and the network policies, before the chart.
 * - `pacsHelm_args`: the profile's values, and where Orthanc keeps its index and its studies.
 * - `pacsJourney_run`: an image made in Orthanc, found and retrieved through CUBE.
 *
 * Typical usage:
 * ```ts
 * await pacs_prepare(call);
 * const said: string = await pacsJourney_run(call, (program) => work.cubePython_run(call, program));
 * ```
 *
 * Dependencies: the cluster's Kubernetes API, and CUBE's server pod for the journey.
 *
 * @module
 */

import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { STUDIES_GIB, type StudiesPlace } from '@fnndsc/menu';
import { z } from 'zod';

import type { ChrisCall, HostResult } from './chris.js';
import { object_apply, type KubeObject } from './objects.js';
import { json_read } from '../read.js';

/** The chart's values for the PACS side, shipped beside `dist/`. */
export const PACS_VALUES: string = fileURLToPath(new URL('../../chris/values-openshift-pacs.yaml', import.meta.url));

/** The password of Orthanc's one account, under the ChRIS's `auth/`. */
export const ORTHANC_PASSWORD_FILE: string = 'orthanc-password';

/** Orthanc's one account, and its name as a PACS in CUBE: the values file's. */
const ORTHANC_USER: string = 'chris';
const ORTHANC_AET: string = 'ORTHANC';

/** The disk of Orthanc's index, in GiB: the least a block volume has on this cloud. SQLite is not safe over NFS, so the index is never on the file store. */
export const ORTHANC_INDEX_GIB: number = STUDIES_GIB.least;

/** Orthanc's folder on ChRIS's file store, the only one it mounts, and the volume's name in its pod. */
const STUDIES_FOLDER: string = 'orthanc';
const STUDIES_VOLUME: string = 'studies';

/** Where the chart's Orthanc writes its studies. */
const STUDIES_MOUNT: string = '/var/lib/orthanc/storage';

/** The workloads the PACS side adds, after `<release>-`. */
export const PACS_DEPLOYMENTS: ReadonlyArray<string> = ['orthanc', 'chris-pfdcm', 'oxidicom'];

/** What the journey's answer line starts with. */
const PACS_MARK: string = 'stratus-pacs';

/** The journey's answer: the step that failed and why, or neither. */
const journeySchema = z.object({ failed: z.string().nullable(), why: z.string().nullable(), seconds: z.number(), left: z.array(z.string()) });

/**
 * The `helm` arguments that place Orthanc's studies: a disk of its own, or
 * its own folder of ChRIS's file store and nothing else of it. A store only
 * one node can mount takes Orthanc to that node.
 *
 * @param studies - Where they go.
 * @param release - The release, whose storebase claim is the file store's.
 * @param node - The node ChRIS is pinned to, or null when any node mounts the store.
 * @returns The arguments.
 */
function studiesHelm_args(studies: StudiesPlace, release: string, node: string | null): string[] {
  if (studies !== 'shared') return ['--set', 'orthanc.persistence.storage.enabled=true', '--set-string', `orthanc.persistence.storage.size=${String(studies)}Gi`];
  return [
    '--set', 'orthanc.persistence.storage.enabled=false',
    '--set-string', `orthanc.extraVolumes[0].name=${STUDIES_VOLUME}`,
    '--set-string', `orthanc.extraVolumes[0].persistentVolumeClaim.claimName=${release}-storebase`,
    '--set-string', `orthanc.extraVolumeMounts[0].name=${STUDIES_VOLUME}`,
    '--set-string', `orthanc.extraVolumeMounts[0].mountPath=${STUDIES_MOUNT}`,
    '--set-string', `orthanc.extraVolumeMounts[0].subPath=${STUDIES_FOLDER}`,
    ...(node === null ? [] : ['--set-string', `orthanc.nodeSelector.kubernetes\\.io/hostname=${node}`]),
  ];
}

/**
 * The `helm` arguments the PACS side adds.
 *
 * @param studies - Where Orthanc keeps its studies.
 * @param release - The release's name.
 * @param node - The node ChRIS is pinned to, or null.
 * @returns The arguments, after the values they go over.
 *
 * @example
 * pacsHelm_args('shared', 'chris', null); // ['--values', '…/values-openshift-pacs.yaml', '--set-string', 'orthanc.persistence.index.size=50Gi', …]
 */
export function pacsHelm_args(studies: StudiesPlace, release: string, node: string | null): string[] {
  return ['--values', PACS_VALUES, '--set-string', `orthanc.persistence.index.size=${String(ORTHANC_INDEX_GIB)}Gi`, ...studiesHelm_args(studies, release, node)];
}

/** One way in that a network policy leaves open. */
interface WayIn {
  /** The labels of the pods that may come. */
  readonly from: Readonly<Record<string, string>>;
  /** The port they may come to. */
  readonly port: number;
}

/**
 * A policy that closes a workload to all but the ways in it names.
 *
 * @param release - The release and its namespace.
 * @param app - The workload's `app.kubernetes.io/name`.
 * @param ways - The ways in.
 * @returns The policy.
 */
function waysPolicy_build(release: ChrisCall['release'], app: string, ways: ReadonlyArray<WayIn>): KubeObject {
  const instance: Record<string, string> = { 'app.kubernetes.io/instance': release.release };
  const policy = {
    apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
    metadata: { name: `${release.release}-${app}-ways-in`, namespace: release.namespace },
    spec: {
      podSelector: { matchLabels: { ...instance, 'app.kubernetes.io/name': app } },
      policyTypes: ['Ingress'],
      ingress: ways.map((way: WayIn): unknown => ({
        from: [{ podSelector: { matchLabels: { ...instance, ...way.from } } }],
        ports: [{ protocol: 'TCP', port: way.port }],
      })),
    },
  };
  return policy;
}

/**
 * The policies of the PACS side: PFDCM is CUBE's to ask, Orthanc's DICOM port
 * is PFDCM's and its web port CUBE's server's, and oxidicom is Orthanc's to send to.
 *
 * @param release - The release and its namespace.
 * @returns The three policies.
 *
 * @example
 * pacsPolicies_build(CHRIS_RELEASE).map((one) => one.metadata.name); // ['chris-chris-pfdcm-ways-in', 'chris-orthanc-ways-in', 'chris-oxidicom-ways-in']
 */
export function pacsPolicies_build(release: ChrisCall['release']): KubeObject[] {
  return [
    waysPolicy_build(release, 'chris-pfdcm', [{ from: { 'app.kubernetes.io/component': 'backend', 'app.kubernetes.io/part-of': 'chris' }, port: 4005 }]),
    waysPolicy_build(release, 'orthanc', [
      { from: { 'app.kubernetes.io/name': 'chris-pfdcm' }, port: 4242 },
      { from: { 'app.kubernetes.io/name': 'chris-server' }, port: 8042 },
    ]),
    waysPolicy_build(release, 'oxidicom', [{ from: { 'app.kubernetes.io/name': 'orthanc' }, port: 11111 }]),
  ];
}

/**
 * Orthanc's password: the one kept with the ChRIS, or a new one kept there.
 *
 * @param call - The step.
 * @returns The password.
 */
function orthancPassword_ensure(call: ChrisCall): string {
  const held: string = call.secret_read(ORTHANC_PASSWORD_FILE)?.trim() ?? '';
  if (held !== '') return held;
  const made: string = randomBytes(18).toString('base64url');
  call.secret_write(ORTHANC_PASSWORD_FILE, `${made}\n`);
  call.log(`made Orthanc's password, saved with this ChRIS (auth/${ORTHANC_PASSWORD_FILE})`);
  return made;
}

/**
 * Before the chart: Orthanc's password, in a secret its pod reads, and the
 * network policies, there before the pods they close.
 *
 * @param call - The step.
 *
 * @example
 * await pacs_prepare(call);
 */
export async function pacs_prepare(call: ChrisCall): Promise<void> {
  const { namespace, release } = call.release;
  const secret = {
    apiVersion: 'v1', kind: 'Secret', metadata: { name: `${release}-orthanc-auth`, namespace },
    data: { password: Buffer.from(orthancPassword_ensure(call)).toString('base64') },
  };
  await object_apply(call.kube, `/api/v1/namespaces/${namespace}/secrets`, secret);
  for (const policy of pacsPolicies_build(call.release)) await object_apply(call.kube, `/apis/networking.k8s.io/v1/namespaces/${namespace}/networkpolicies`, policy);
  call.log('closed Orthanc, PFDCM and oxidicom to all but each other and CUBE');
}

/**
 * The journey's program, for CUBE's server pod: a small image made in
 * Orthanc, found through CUBE and PFDCM, asked for, and waited on until
 * oxidicom has registered it in CUBE. It takes away what it made, whether it
 * passed or not, and names what it could not.
 *
 * @param ask - Orthanc's address, account and AE title, and how long to wait for each answer.
 * @param ask.orthanc - Orthanc's web address in the cluster.
 * @param ask.user - Its account.
 * @param ask.password - The account's password.
 * @param ask.aet - Its AE title, its name among CUBE's PACS.
 * @param ask.waitSeconds - How long each wait is.
 * @returns The Python program.
 *
 * @example
 * await program_run(pacsJourneyProgram_render({ orthanc: 'http://chris-orthanc:8042', user, password, aet: 'ORTHANC', waitSeconds: 300 }));
 */
export function pacsJourneyProgram_render(ask: { /** Orthanc's web address. */ orthanc: string; /** Its account. */ user: string; /** The account's password. */ password: string; /** Its AE title. */ aet: string; /** How long each wait is. */ waitSeconds: number }): string {
  const carried: string = Buffer.from(JSON.stringify(ask), 'utf-8').toString('base64');
  return `
import base64, json, struct, time, zlib
import requests
from django.contrib.auth.models import User
from rest_framework.authtoken.models import Token
ask = json.loads(base64.b64decode('${carried}').decode('utf-8'))
begun = time.time()
patient = "STRATUS" + time.strftime("%Y%m%d%H%M%S")
orthanc = requests.Session()
orthanc.auth = (ask["user"], ask["password"])
cube = requests.Session()
cube.headers.update({"Accept": "application/json", "Authorization": "Token " + Token.objects.get_or_create(user=User.objects.get(username="chris"))[0].key})
api = "http://localhost:8000/api/v1/"
step = "start"
instance = None
query = None
uid = None
left = []

def read(answer):
    if not answer.ok:
        raise RuntimeError(f"{answer.request.method} {answer.url.split('?')[0]} answered {answer.status_code}: {answer.text[:200]}")
    return answer.json() if answer.content else None

def wait(what, look):
    until = time.time() + ask["waitSeconds"]
    while time.time() < until:
        found = look()
        if found:
            return found
        time.sleep(3)
    raise RuntimeError(f"{what} did not happen in {ask['waitSeconds']} s")

def png():
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    rows = b"".join(b"\\0" + bytes((x + y) * 8 for x in range(16)) for y in range(16))
    return b"\\x89PNG\\r\\n\\x1a\\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 16, 16, 8, 0, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")

def series():
    return read(cube.get(api + "pacs/series/search/", params={"SeriesInstanceUID": uid}))["results"]

def away(what, act):
    try:
        read(act())
    except Exception as error:
        left.append(f"{what}: {error}")

failed = None
why = None
try:
    step = "CUBE lists Orthanc"
    pacs = wait("CUBE listing Orthanc", lambda: [one for one in read(cube.get(api + "pacs/", params={"limit": 100}))["results"] if one["identifier"] == ask["aet"]])[0]
    step = "Orthanc keeps an image"
    tags = {"PatientName": "STRATUS^SMOKE", "PatientID": patient, "StudyDescription": "stratus smoke", "SeriesDescription": "stratus smoke", "Modality": "OT", "SOPClassUID": "1.2.840.10008.5.1.4.1.1.7"}
    instance = read(orthanc.post(ask["orthanc"] + "/tools/create-dicom", json={"Tags": tags, "Content": "data:image/png;base64," + base64.b64encode(png()).decode()}))["ID"]
    uid = read(orthanc.get(f"{ask['orthanc']}/instances/{instance}/simplified-tags"))["SeriesInstanceUID"]
    step = "CUBE finds it through PFDCM"
    query = read(cube.post(f"{api}pacs/{pacs['id']}/queries/", json={"title": "stratus smoke " + patient, "query": json.dumps({"PatientID": patient})}))
    done = wait("the query's end", lambda: [one for one in [read(cube.get(query["url"]))] if one["status"] in ("succeeded", "errored")])[0]
    if done["status"] == "errored":
        raise RuntimeError("PFDCM did not answer the query")
    step = "Orthanc sends it and oxidicom registers it"
    read(cube.post(query["retrieve_list"], json={}))
    wait("the series reaching CUBE", series)
except Exception as error:
    failed = step
    why = str(error)
if uid is not None:
    try:
        for one in series():
            away("the series in CUBE", lambda: cube.delete(one["url"]))
    except Exception as error:
        left.append(f"the series in CUBE: {error}")
if query is not None:
    away("the query in CUBE", lambda: cube.delete(query["url"]))
if instance is not None:
    away("the image in Orthanc", lambda: orthanc.delete(f"{ask['orthanc']}/instances/{instance}"))
print("${PACS_MARK} " + json.dumps({"failed": failed, "why": why, "seconds": round(time.time() - begun), "left": left}))
`;
}

/**
 * The PACS journey: runs its program and reads how it ended.
 *
 * @param call - The step.
 * @param runner - How a program runs in CUBE's server pod.
 * @returns What passed, in words.
 * @throws {Error} When a step failed, with it and why; or when the program gave no answer.
 *
 * @example
 * await pacsJourney_run(call, (program) => work.cubePython_run(call, program)); // 'an image went from Orthanc to CUBE through PFDCM and oxidicom in 14 s'
 */
export async function pacsJourney_run(call: ChrisCall, runner: (program: string) => Promise<HostResult>): Promise<string> {
  const password: string = call.secret_read(ORTHANC_PASSWORD_FILE)?.trim() ?? '';
  if (password === '') throw new Error('no Orthanc password yet: the deploy phase has not run with this profile');
  call.log('pacs: an image made in Orthanc, found and retrieved through CUBE');
  const answer: HostResult = await runner(pacsJourneyProgram_render({ orthanc: `http://${call.release.release}-orthanc:8042`, user: ORTHANC_USER, password, aet: ORTHANC_AET, waitSeconds: 300 }));
  const line: string | undefined = answer.stdout.split('\n').find((each: string): boolean => each.startsWith(`${PACS_MARK} `));
  if (answer.code !== 0 || line === undefined) throw new Error(`the PACS journey could not run: ${(answer.stderr || answer.stdout).trim().split('\n').at(-1) ?? ''}`);
  const said = json_read(line.slice(PACS_MARK.length + 1), journeySchema, 'the PACS journey\'s answer');
  for (const left of said.left) call.log(`pacs: could not take away ${left}`);
  if (said.failed !== null) throw new Error(`the PACS journey failed at "${said.failed}": ${said.why ?? ''}`);
  return `an image went from Orthanc to CUBE through PFDCM and oxidicom in ${String(said.seconds)} s`;
}

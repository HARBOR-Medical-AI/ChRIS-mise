/**
 * @file A ChRIS on a host with Docker (docs/stratus.adoc, D16): the compose
 * file, its two environment files and Caddy's, rendered from a profile, the
 * deploy's secrets and the name it answers to. CUBE runs in production
 * (uvicorn on 8000, migrations as their own run), its broker Dragonfly, its
 * shared cache on a Dragonfly of its own, a Celery worker per class of queue
 * as CUBE's own compose maps them, and pfcon in-network beside it, starting
 * plugins and each job's data operations through the host's Docker on the
 * shared files volume it finds by its own label. Caddy is the one thing
 * on 80 and 443: with a host it obtains the certificate, without one it
 * serves plain HTTP on the address. CUBE also answers on 127.0.0.1:8000 for
 * the deploy's own checks, never outside.
 *
 * With a porter, the door to mise (porter, its chell, calypso and ARGUS) runs
 * beside them, built on the VM from the latest npm release, its session
 * folders in a volume; Caddy serves its name too, and answers to CUBE's name
 * inside the network, so porter's sessions reach CUBE by its public name
 * without leaving the VM.
 *
 * With berths (docs/berths.adoc), porter starts each person's session in a
 * container of its own, through the berth launcher beside it: the same
 * image, the one service given Docker's socket, on no network, answering on
 * a unix socket in `berth/run/` with a secret both read from
 * `berth/launcher.secret` (0600, the image's `node` user). Each berth
 * reaches CUBE by its public name at cube-net's gateway, where Caddy's
 * ports are published.
 *
 * Every file lands in `/srv/data/chris/` on the VM, on the data volume, so a
 * rebuilt machine finds them with the database and the files; Docker's own
 * folder is on the data volume too, and the named volumes with it.
 *
 * @module
 */
import { BERTH_LAUNCHER_SECRET_FILE, BERTH_POLICY_FILE, PORTER_DEFAULT_PORT, type BerthLauncherEnvName, type PorterEnvName } from '@fnndsc/menu';
import * as yaml from 'js-yaml';
import { z } from 'zod';

import { CHRIS_IMAGES, PORTER_DIST_TAG, type ChrisProfile } from './profiles.js';

/** What a deploy keeps secret, generated once and reused by every replay. */
export interface ChrisSecrets {
  djangoKey: string;
  postgresPassword: string;
  pfconSecretKey: string;
  pfconPassword: string;
  /** The `chris` superuser's password. */
  adminPassword: string;
  /** Signs porter's cookies; made by the first deploy with a porter. */
  porterSecret?: string;
  /** What porter carries to the berth launcher; made by the first deploy with berths. */
  launcherSecret?: string;
}

/** A deploy's secrets as they are kept, read back by their shape (a refusal never quotes them). */
export const chrisSecretsSchema = z.looseObject({
  djangoKey: z.string(),
  postgresPassword: z.string(),
  pfconSecretKey: z.string(),
  pfconPassword: z.string(),
  adminPassword: z.string(),
  porterSecret: z.string().optional(),
  launcherSecret: z.string().optional(),
});

/** Berths behind porter, as a deploy puts them up. */
export interface ChrisBerths {
  /** The group that owns Docker's socket on the VM, given to the launcher alone. */
  readonly dockerGid: number;
}

/** What a deploy is told. */
export interface ChrisTarget {
  /** The name it answers to (`cube.chrisproject.org`), or null to answer on the address over plain HTTP. */
  readonly host: string | null;
  /** The VM's public address. */
  readonly address: string;
  /** The name porter answers to (`porter.chrisproject.org`), or null for no porter; needs a host. */
  readonly porter?: string | null;
  /** Berths behind porter, or null for none; needs a porter. */
  readonly berths?: ChrisBerths | null;
}

/** Where everything lands on the VM. */
export const CHRIS_DIR: string = '/srv/data/chris';

/** The compose project's name: the containers, volumes and network carry it. */
export const CHRIS_PROJECT: string = 'chris';

/**
 * pfcon's name inside the compose network. CUBE stores the compute's URL in
 * a Django URL field, which refuses a one-label host (`http://pfcon:5005/`),
 * so pfcon also answers to a name with a dot, as CUBE's own compose does.
 */
export const PFCON_HOST: string = 'pfcon.local';

/** The user pfcon reaches its compute as. */
export const PFCON_USER: string = 'pfcon';

/** Where porter keeps its session folders, in the container (a volume). */
export const PORTER_STATE: string = '/var/lib/porter/sessions';

/**
 * The link between Caddy and porter: a network of its own that only those
 * two are on, with an address each that the files can name. porter believes
 * forwarded headers from Caddy's address on it and from nothing else, so no
 * other container (a berth, a plugin's job) can say who a visitor is.
 */
export const DOOR_NETWORK: string = 'door';

/** The door link's range: room for the two of them. */
export const DOOR_SUBNET: string = '10.213.76.0/29';

/** Caddy's address on the door link. */
export const DOOR_CADDY_ADDRESS: string = '10.213.76.2';

/** porter's address on the door link. */
export const DOOR_PORTER_ADDRESS: string = '10.213.76.3';

/** The berth launcher's files on the VM: its secret, its policy and the folder of its socket. */
export const BERTH_DIR: string = `${CHRIS_DIR}/berth`;

/** Where the launcher's files are, in porter's and the launcher's containers. */
export const BERTH_MOUNT: string = '/srv/berth';

/** The launcher's socket, in both containers. */
export const BERTH_SOCKET: string = `${BERTH_MOUNT}/run/launcher.sock`;

/** The uid and gid of the image's `node` user, which porter and the launcher run as, and which owns the launcher's files. */
export const PORTER_UID: number = 1000;

/** Porter's container as compose names it: the launcher joins it to each berth's wire. */
export const PORTER_CONTAINER: string = `${CHRIS_PROJECT}-porter-1`;

/** The launcher's container as compose names it: the deploy waits for its health. */
export const LAUNCHER_CONTAINER: string = `${CHRIS_PROJECT}-berth-launcher-1`;

/**
 * Whether a target puts berths up.
 *
 * @param target - The target.
 * @returns Whether it has berths (and so porter).
 */
export function berths_has(target: ChrisTarget | null): target is ChrisTarget & { berths: ChrisBerths } {
  return target !== null && target.berths !== undefined && target.berths !== null && target.porter !== undefined && target.porter !== null && target.host !== null;
}

/**
 * The URL CUBE answers on, as clients reach it.
 *
 * @param target - The host or the address.
 * @returns `https://cube.chrisproject.org/api/v1/` or `http://129.153.33.80/api/v1/`.
 */
export function apiUrl_derive(target: ChrisTarget): string {
  return target.host !== null ? `https://${target.host}/api/v1/` : `http://${target.address}/api/v1/`;
}

/**
 * CUBE's environment, production.
 *
 * @param target - The host or the address.
 * @param secrets - The secrets.
 * @returns `cube.env`.
 */
export function cubeEnv_render(target: ChrisTarget, secrets: ChrisSecrets): string {
  const hosts: string[] = target.host !== null ? [target.host, 'localhost', '127.0.0.1', 'chris'] : ['*'];
  const pairs: Array<[string, string]> = [
    ['DJANGO_SETTINGS_MODULE', 'config.settings.production'],
    ['DJANGO_SECRET_KEY', secrets.djangoKey],
    ['DJANGO_ALLOWED_HOSTS', hosts.join(',')],
    ['DJANGO_CORS_ALLOW_ALL_ORIGINS', 'true'],
    ['DJANGO_SECURE_PROXY_SSL_HEADER', target.host !== null ? 'HTTP_X_FORWARDED_PROTO,https' : ''],
    ['DJANGO_USE_X_FORWARDED_HOST', 'true'],
    ['CHRIS_SUPERUSER_PASSWORD', secrets.adminPassword],
    ['CHRIS_STORE_URL', apiUrl_derive(target)],
    ['POSTGRES_DB', 'chris'],
    ['POSTGRES_USER', 'chris'],
    ['POSTGRES_PASSWORD', secrets.postgresPassword],
    ['DATABASE_HOST', 'db'],
    ['DATABASE_PORT', '5432'],
    ['DATABASE_CONN_POOL', 'false'],
    ['STORAGE_ENV', 'fslink'],
    ['MEDIA_ROOT', '/data'],
    ['CELERY_BROKER_URL', 'redis://dragonfly:6379/0'],
    // CUBE 6.12 refuses to start without its shared cache, and refuses the broker's host and port for it.
    ['CACHE_URL', 'redis://cache:6379/0'],
    ['NATS_ADDRESS', 'nats:4222'],
    ['PFDCM_ADDRESS', 'http://pfdcm:4005'],
    ['AUTH_LDAP', 'false'],
    ['DISABLE_USER_ACCOUNT_CREATION', 'true'],
  ];
  return `${pairs.map(([key, value]): string => `${key}=${value}`).join('\n')}\n`;
}

/**
 * pfcon's environment: in-network, files linked, plugins on the host's Docker.
 *
 * @param secrets - The secrets.
 * @returns `pfcon.env`.
 */
export function pfconEnv_render(secrets: ChrisSecrets): string {
  const pairs: Array<[string, string]> = [
    ['SECRET_KEY', secrets.pfconSecretKey],
    ['PFCON_USER', PFCON_USER],
    ['PFCON_PASSWORD', secrets.pfconPassword],
    ['PFCON_INNETWORK', 'true'],
    ['STORAGE_ENV', 'fslink'],
    ['STOREBASE_MOUNT', '/var/local/storeBase'],
    ['CONTAINER_ENV', 'docker'],
    ['COMPUTE_VOLUME_TYPE', 'docker_local_volume'],
    ['ENABLE_HOME_WORKAROUND', 'yes'],
    ['REMOVE_JOBS', 'yes'],
    ['JOB_LABELS', 'org.chrisproject.stratus=plugininstance'],
    // pfcon 6 runs each in-network job's copy, upload and delete in a container of this image; pinned, never its untagged latest.
    ['PFCON_OP_IMAGE', CHRIS_IMAGES.pfconOpJob],
  ];
  return `${pairs.map(([key, value]): string => `${key}=${value}`).join('\n')}\n`;
}

/**
 * porter's environment: the one CUBE it serves, by its public name, and the
 * secret that signs its cookies.
 *
 * @param target - The host.
 * @param secrets - The secrets, with porter's.
 * @returns `porter.env`.
 * @throws Error - When the target has no host or the secrets no porter secret.
 */
export function porterEnv_render(target: ChrisTarget, secrets: ChrisSecrets): string {
  if (target.host === null || secrets.porterSecret === undefined) throw new Error('porter needs the host name CUBE answers on and its own secret');
  if (berths_has(target) && secrets.launcherSecret === undefined) throw new Error('berths need the launcher\'s secret');
  const pairs: Array<[PorterEnvName, string]> = [
    ['PORTER_CUBE_URL', apiUrl_derive(target)],
    ['PORTER_STATE_DIR', PORTER_STATE],
    ['PORTER_HOST', '0.0.0.0'],
    ['PORTER_PORT', String(PORTER_DEFAULT_PORT)],
    // What browsers reach this porter as: the name Caddy serves it under, over HTTPS. The porter takes a
    // password, and anything on its cookie, only from a page of that origin.
    ...(target.porter !== undefined && target.porter !== null ? [['PORTER_PUBLIC_ORIGIN', `https://${target.porter}`]] as Array<[PorterEnvName, string]> : []),
    // Who a visitor is, is Caddy's word and nobody else's: Caddy reaches porter over the door link, from
    // the one address named here.
    ['PORTER_TRUSTED_PROXIES', DOOR_CADDY_ADDRESS],
    ['PORTER_SECRET', secrets.porterSecret],
    ...(berths_has(target) ? [['PORTER_BERTHS', 'launcher'], ['PORTER_LAUNCHER', BERTH_SOCKET], ['PORTER_LAUNCHER_SECRET_FILE', `${BERTH_MOUNT}/${BERTH_LAUNCHER_SECRET_FILE}`]] as Array<[PorterEnvName, string]> : []),
  ];
  return `${pairs.map(([key, value]): string => `${key}=${value}`).join('\n')}\n`;
}

/**
 * The berth launcher's environment: its socket and secret, the policy, the
 * profile whose floor it keeps, porter's container to join to each wire,
 * and CUBE's name, which each berth resolves to cube-net's gateway.
 *
 * @param profile - The profile.
 * @param target - The host.
 * @returns `launcher.env`.
 */
export function launcherEnv_render(profile: ChrisProfile, target: ChrisTarget): string {
  const pairs: Array<[BerthLauncherEnvName, string]> = [
    ['BERTH_LAUNCHER_LISTEN', BERTH_SOCKET],
    ['BERTH_LAUNCHER_SECRET_FILE', `${BERTH_MOUNT}/${BERTH_LAUNCHER_SECRET_FILE}`],
    ['BERTH_POLICY_FILE', `${BERTH_MOUNT}/${BERTH_POLICY_FILE}`],
    ['BERTH_PROFILE', profile.name],
    ['BERTH_PORTER_CONTAINER', PORTER_CONTAINER],
    ...(target.host !== null ? [['BERTH_CUBE_HOST', target.host] as [BerthLauncherEnvName, string]] : []),
  ];
  return `${pairs.map(([key, value]): string => `${key}=${value}`).join('\n')}\n`;
}

/**
 * Caddy's file: the host with its certificate, or plain HTTP on any address;
 * porter's name beside it when there is one.
 *
 * @param target - The host or the address, and porter's name.
 * @returns `Caddyfile`.
 */
export function caddyfile_render(target: ChrisTarget): string {
  const site: string = target.host !== null ? target.host : ':80';
  const porter: string = target.porter !== undefined && target.porter !== null ? `\n${target.porter} {\n\treverse_proxy ${DOOR_PORTER_ADDRESS}:${PORTER_DEFAULT_PORT}\n}\n` : '';
  return `${site} {\n\treverse_proxy chris:8000\n}\n${porter}`;
}

/** The name porter's image has on the VM; each deploy builds it again under the same name. */
export const PORTER_IMAGE: string = `stratus/porter:${PORTER_DIST_TAG}`;

/** The label on porter's image, by which a deploy removes the builds a newer one replaced. */
export const PORTER_IMAGE_LABEL: string = 'org.fnndsc.stratus.image=porter';

/** porter's image, built on the VM: Node, then the latest release from npm. */
const PORTER_DOCKERFILE: string = [
  `FROM ${CHRIS_IMAGES.node}`,
  `LABEL ${PORTER_IMAGE_LABEL}`,
  `RUN npm install -g @fnndsc/porter@${PORTER_DIST_TAG} && npm cache clean --force`,
  `RUN install -d -o node -g node -m 0750 ${PORTER_STATE}`,
  'USER node',
  'WORKDIR /home/node',
  'CMD ["porter"]',
  '',
].join('\n');

/**
 * A Celery worker, one per class of CUBE's queues, as CUBE 6.12's own
 * compose maps them (`core/celery.py` names the queues). The two that
 * register outputs and delete stop with a cold shutdown after a short wait,
 * which gives the broker their running registrations back at once.
 */
interface CubeWorker {
  /** Its compose service. */
  readonly name: string;
  /** Its processes (`-c`). */
  readonly concurrency: number;
  /** The queues it consumes (`-Q`). */
  readonly queues: string;
  /** Whether a slot takes a second task behind its running one; never for tasks of minutes. */
  readonly prefetch: boolean;
  /** Whether it stops with a cold shutdown, giving its late-acknowledged tasks back. */
  readonly coldShutdown: boolean;
}

/** CUBE's workers, by the queues each consumes. */
const CUBE_WORKERS: ReadonlyArray<CubeWorker> = [
  { name: 'worker-mains', concurrency: 4, queues: 'submit,status', prefetch: true, coldShutdown: false },
  { name: 'worker-register', concurrency: 2, queues: 'register', prefetch: false, coldShutdown: true },
  { name: 'worker-heavy', concurrency: 4, queues: 'register_large,delete', prefetch: false, coldShutdown: true },
  { name: 'worker-background', concurrency: 2, queues: 'cleanup,pacs', prefetch: false, coldShutdown: false },
  { name: 'worker-periodic', concurrency: 2, queues: 'periodic', prefetch: true, coldShutdown: false },
];

/** What a cold-shutdown worker is given: SIGTERM taken as SIGQUIT after ten seconds, inside compose's 30 seconds before it kills. */
const COLD_SHUTDOWN_ENTRIES: ReadonlyArray<[string, unknown]> = [
  ['environment', { REMAP_SIGTERM: 'SIGQUIT', CUBE_CELERY_SOFT_SHUTDOWN_TIMEOUT: '10' }],
  ['stop_grace_period', '30s'],
];

/** The cold shutdown, as compose keys a service. */
const COLD_SHUTDOWN: Record<string, unknown> = Object.fromEntries(COLD_SHUTDOWN_ENTRIES);

/**
 * The services CUBE runs on: its database, broker, cache and bus, its files'
 * permissions, its migrations, the API, its workers and scheduler, and pfcon.
 *
 * @returns The services, by name.
 */
function cubeServices_build(): Record<string, unknown> {
  const cubeDepends: Record<string, unknown> = { migrate: { condition: 'service_completed_successfully' }, dragonfly: { condition: 'service_started' }, cache: { condition: 'service_started' }, nats: { condition: 'service_started' } };
  const cube = (command: string[] | null, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    image: CHRIS_IMAGES.cube,
    ...(command !== null ? { command } : {}),
    env_file: ['cube.env'],
    volumes: ['files:/data'],
    restart: 'unless-stopped',
    depends_on: cubeDepends,
    ...extra,
  });
  const workers: Record<string, unknown> = Object.fromEntries(CUBE_WORKERS.map((worker: CubeWorker): [string, unknown] => [worker.name, cube(
    ['celery', '-A', 'core', 'worker', '-c', String(worker.concurrency), '-l', 'info', '-Q', worker.queues, ...(worker.prefetch ? [] : ['--disable-prefetch'])],
    {
      ...(worker.coldShutdown ? COLD_SHUTDOWN : {}),
      // The submissions go to pfcon: their worker starts after it.
      ...(worker.queues.includes('submit') ? { depends_on: { ...cubeDepends, pfcon: { condition: 'service_started' } } } : {}),
    },
  )]));
  return {
    db: {
      image: CHRIS_IMAGES.postgres,
      env_file: ['cube.env'],
      environment: { POSTGRES_INITDB_ARGS: '--auth-host=scram-sha-256' },
      volumes: ['db:/var/lib/postgresql/data'],
      restart: 'unless-stopped',
      healthcheck: { test: ['CMD-SHELL', 'pg_isready -U chris -d chris'], interval: '5s', timeout: '4s', retries: 10, start_period: '60s' },
    },
    // The broker keeps one snapshot of its queues in its volume, loaded at the next start.
    dragonfly: { image: CHRIS_IMAGES.dragonfly, command: ['--version_check=false', '--dbfilename=dump'], volumes: ['broker:/data'], restart: 'unless-stopped', ulimits: { memlock: -1 } },
    // CUBE's shared cache: evicts when full, keeps nothing; its /data in memory, so no volume piles up.
    cache: { image: CHRIS_IMAGES.dragonfly, command: ['--version_check=false', '--cache_mode=true', '--dbfilename=', '--proactor_threads=1', '--maxmemory=256mb'], tmpfs: ['/data'], restart: 'unless-stopped', ulimits: { memlock: -1 } },
    nats: { image: CHRIS_IMAGES.nats, restart: 'unless-stopped' },
    'files-fix': { image: CHRIS_IMAGES.alpine, user: 'root', command: ['chmod', 'g+rwx', '/data'], volumes: ['files:/data'], restart: 'no' },
    migrate: {
      image: CHRIS_IMAGES.cube,
      command: ['python', 'manage.py', 'migrate', '--noinput'],
      env_file: ['cube.env'],
      volumes: ['files:/data'],
      restart: 'no',
      depends_on: { db: { condition: 'service_healthy' }, 'files-fix': { condition: 'service_completed_successfully' } },
    },
    chris: cube(null, { ports: ['127.0.0.1:8000:8000'] }),
    ...workers,
    scheduler: cube(['celery', '-A', 'core', 'beat', '-l', 'info', '--scheduler', 'django_celery_beat.schedulers:DatabaseScheduler']),
    pfcon: {
      image: CHRIS_IMAGES.pfcon,
      env_file: ['pfcon.env'],
      volumes: ['files:/var/local/storeBase', '/var/run/docker.sock:/var/run/docker.sock'],
      labels: { 'org.chrisproject.role': 'pfcon' },
      networks: { default: { aliases: [PFCON_HOST] } },
      userns_mode: 'host',
      restart: 'unless-stopped',
      depends_on: { 'files-fix': { condition: 'service_completed_successfully' } },
    },
  };
}

/**
 * The services at the door: Caddy, porter and the berth launcher. The
 * compose file lists porter and the launcher only when they run.
 *
 * @param target - The host and porter's name.
 * @param porter - Whether porter runs.
 * @param berths - Whether porter starts berths.
 * @returns The services, by name.
 */
function doorServices_build(target: ChrisTarget | null, porter: boolean, berths: boolean): Record<string, unknown> {
  const porterBuild = { build: { context: '.', dockerfile_inline: PORTER_DOCKERFILE }, image: PORTER_IMAGE };
  return {
    caddy: {
      image: CHRIS_IMAGES.caddy,
      ports: ['80:80', '443:443'],
      volumes: ['./Caddyfile:/etc/caddy/Caddyfile:ro', 'caddy-data:/data', 'caddy-config:/config'],
      ...(porter ? { networks: { default: { aliases: [target?.host as string] }, [DOOR_NETWORK]: { ipv4_address: DOOR_CADDY_ADDRESS } } } : {}),
      restart: 'unless-stopped',
      depends_on: { chris: { condition: 'service_started' } },
    },
    porter: {
      ...porterBuild,
      env_file: ['porter.env'],
      networks: { default: {}, [DOOR_NETWORK]: { ipv4_address: DOOR_PORTER_ADDRESS } },
      volumes: ['porter:/var/lib/porter', ...(berths ? [`./berth/${BERTH_LAUNCHER_SECRET_FILE}:${BERTH_MOUNT}/${BERTH_LAUNCHER_SECRET_FILE}:ro`, `./berth/run:${BERTH_MOUNT}/run`] : [])],
      restart: 'unless-stopped',
      depends_on: { caddy: { condition: 'service_started' }, ...(berths ? { 'berth-launcher': { condition: 'service_started' } } : {}) },
    },
    // The one service given Docker's socket: on no network, it answers porter on a unix socket alone.
    'berth-launcher': {
      ...porterBuild,
      command: ['berth-launcher'],
      env_file: ['launcher.env'],
      group_add: [String(berths_has(target) ? target.berths.dockerGid : 0)],
      network_mode: 'none',
      volumes: ['/var/run/docker.sock:/var/run/docker.sock', `./berth/${BERTH_LAUNCHER_SECRET_FILE}:${BERTH_MOUNT}/${BERTH_LAUNCHER_SECRET_FILE}:ro`, `./berth/${BERTH_POLICY_FILE}:${BERTH_MOUNT}/${BERTH_POLICY_FILE}:ro`, `./berth/run:${BERTH_MOUNT}/run`],
      restart: 'unless-stopped',
      healthcheck: { test: ['CMD', 'test', '-S', BERTH_SOCKET], interval: '5s', timeout: '3s', retries: 12, start_period: '10s' },
    },
  };
}

/**
 * The compose file for a profile.
 *
 * @param profile - The profile.
 * @param target - The host and porter's name; porter runs when it has one.
 * @returns `compose.yml`.
 */
export function compose_render(profile: ChrisProfile, target: ChrisTarget | null = null): string {
  const porter: boolean = target !== null && target.host !== null && target.porter !== undefined && target.porter !== null;
  const berths: boolean = berths_has(target);
  const all: Record<string, unknown> = { ...cubeServices_build(), ...doorServices_build(target, porter, berths) };
  const names: string[] = [...profile.services, ...(porter ? ['porter'] : []), ...(berths ? ['berth-launcher'] : [])];
  const services: Record<string, unknown> = Object.fromEntries(names.map((name: string): [string, unknown] => {
    const service: unknown = all[name];
    if (service === undefined) throw new Error(`the profile ${profile.name} names ${name}, which is not a service`);
    return [name, service];
  }));
  const volumes: Record<string, null> = { files: null, db: null, broker: null, 'caddy-data': null, 'caddy-config': null, ...(porter ? { porter: null } : {}) };
  return `# ChRIS, profile ${profile.name}${porter ? `, with porter${berths ? ' and berths' : ''}` : ''}: written by stratus's chris deploy; replay the script to change it.\n${yaml.dump({ name: CHRIS_PROJECT, services, volumes, ...(porter ? { networks: { [DOOR_NETWORK]: { internal: true, ipam: { config: [{ subnet: DOOR_SUBNET }] } } } } : {}) }, { lineWidth: -1, noRefs: true })}`;
}

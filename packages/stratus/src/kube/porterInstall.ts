/**
 * @file How a pod on a cluster gets porter's package: a container that
 * installs it from npm into the pod's own folder before the pod's program
 * starts, and writes the files the program wants closed to everyone else.
 * porter's pod and the berth launcher's both start this way.
 *
 * Key components:
 * - `porterInstaller_build`: the container.
 *
 * Typical usage:
 * ```ts
 * const initContainers = [porterInstaller_build('0.16.0', { secret: 'berth-launcher' })];
 * ```
 *
 * Dependencies: npm's registry, reached from the pod.
 *
 * @module
 */

import { BERTH_LAUNCHER_SECRET_FILE, BERTH_POLICY_FILE } from '@fnndsc/menu';

import { CHRIS_IMAGES } from '../chris/profiles.js';

/** Where the package is mounted in the pod's program. */
export const PORTER_APP: string = '/opt/porter';

/**
 * What the container readies beside the package.
 *
 * @example
 * ```ts
 * const ready: InstallerReady = { state: true, secret: 'berth-launcher' };
 * ```
 */
export interface InstallerReady {
  /** Whether the pod's `state` volume gets a folder closed to its group. */
  readonly state?: boolean;
  /** The secret whose `secret` key is written to `keys/`, closed: a mounted secret is open to the pod's group, which porter refuses. */
  readonly secret?: string;
  /** The launcher's policy, written beside it. */
  readonly policy?: string;
}

/**
 * The container that installs porter's package in the pod's `app` volume,
 * under `app/`, and writes `keys/` beside it.
 *
 * @param version - porter's version.
 * @param ready - What else it readies.
 * @returns The container.
 *
 * @example
 * ```ts
 * porterInstaller_build('0.16.0', {})['name']; // 'install'
 * ```
 */
export function porterInstaller_build(version: string, ready: InstallerReady): Record<string, unknown> {
  const script: string = [
    'set -eu',
    'umask 022',
    'mkdir -p /stage/app',
    // What an earlier pod left may have been opened to the group as the volume was mounted again.
    ...(ready.state === true ? ['mkdir -p /claim/state', 'chmod -R go-rwx /claim/state'] : []),
    ...(ready.secret !== undefined ? [`(umask 077; mkdir -p /stage/keys; printf '%s\\n' "$LAUNCHER_SECRET" > /stage/keys/${BERTH_LAUNCHER_SECRET_FILE}; chmod 0700 /stage/keys)`] : []),
    ...(ready.policy !== undefined ? [`printf '%s\\n' "$LAUNCHER_POLICY" > /stage/keys/${BERTH_POLICY_FILE}`] : []),
    'npm install --prefix /stage/app --cache /tmp/npm --omit=optional --no-audit --no-fund --no-update-notifier "@fnndsc/porter@$PORTER_RELEASE"',
    'chmod -R go-w /stage/app',
  ].join('\n');
  return {
    name: 'install', image: `${CHRIS_IMAGES.node}-slim`, command: ['sh', '-c', script],
    env: [
      { name: 'PORTER_RELEASE', value: version }, { name: 'HOME', value: '/tmp' },
      ...(ready.secret !== undefined ? [{ name: 'LAUNCHER_SECRET', valueFrom: { secretKeyRef: { name: ready.secret, key: 'secret' } } }] : []),
      ...(ready.policy !== undefined ? [{ name: 'LAUNCHER_POLICY', value: ready.policy }] : []),
    ],
    securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } },
    resources: { requests: { cpu: '100m', memory: '512Mi' } },
    volumeMounts: [{ name: 'app', mountPath: '/stage' }, ...(ready.state === true ? [{ name: 'state', mountPath: '/claim' }] : [])],
  };
}

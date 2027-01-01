#!/usr/bin/env node
/**
 * @file The `stratus` command: hosts a substrate session as a calypso daemon.
 *
 * stratus ships its own launcher (docs/stratus.adoc, D2): it composes the
 * engine with the stratus backend over the OCI driver and hands it to
 * calypso's `daemon_launch`; calypso itself knows nothing of stratus. The
 * daemon runs on the bastion, the host that holds the cloud credential.
 *
 * Usage:
 *   stratus [--profile NAME] [--config FILE] [--region REGION]
 *           [--host-control[=TIERS]] [--expose-host-control]
 *   stratus --fake            a session over the fake cloud, for tests
 *
 * @module
 */
import { promises as dnsPromises } from 'node:dns';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { engine_create, type BrasaEngine } from '@fnndsc/brasa/core';
import { daemon_launch, daemonConsole_run, hostControl_parseArgv, packageWebRoot_find, type DaemonLaunchInfo, type HostControlPolicy } from '@fnndsc/calypso';
import { home_expand } from '@fnndsc/fond';

import { stratusArgs_parse, type StratusArgs } from './args.js';
import { keptStores_settle, stratusBackend_make, type StratusBackend, type StratusBackendOptions } from './backend.js';
import type { CloudDriver } from './cloud/driver.js';
import { FakeBuildWorld, FakeCloudBuilder, FakeInstaller } from './cloud/fake/builder.js';
import { FakeChrisFleet, FakeChrisVm, chrisReach_fake } from './cloud/fake/chris.js';
import { FakeDriver, fakeCloud_foundAdd, fakeCloud_sample } from './cloud/fake/driver.js';
import { hostReach_fake } from './cloud/fake/host.js';
import { ociApi_make } from './cloud/oci/api.js';
import { ociBuildApi_make } from './cloud/oci/buildApi.js';
import { OciBuilder, sshKeyMissing_describe } from './cloud/oci/builder.js';
import { regionApi_memoize } from './cloud/oci/clients.js';
import { OciDriver } from './cloud/oci/driver.js';
import { ociKeepApi_make } from './cloud/oci/keepApi.js';
import { rmApi_make } from './cloud/oci/rmApi.js';
import { SPEC_DEFAULT } from './cluster/spec.js';
import { fileAccount_make } from './installer/account.js';
import { AssistedInstaller, serviceAccount_read } from './installer/assisted.js';
import { fakeChrisWork_make, worldReach_make } from './kube/fakeKube.js';

/** How long each job of a pretend deploy takes, so its screen can be watched. */
const FAKE_JOB_MS: number = 3_000;

const USAGE: string = [
  'stratus: a mise session over the cloud substrate a Trusted Domain runs on.',
  '',
  'Usage: stratus [--profile NAME] [--config FILE] [--region REGION]',
  '               [--redhat-account FILE] [--ssh-key FILE]',
  '               [--host-control[=shell,files,pipes,tasks]] [--expose-host-control]',
  '       stratus --fake',
  '',
  '  --profile NAME   the ~/.oci/config profile (DEFAULT)',
  '  --config FILE    the OCI configuration file (~/.oci/config)',
  '  --region REGION  the region the session works in (the profile\'s)',
  '  --host-control=tasks',
  '                   let the session start jobs that change the cloud and bill;',
  '                   never granted by a bare --host-control',
  '  --redhat-account FILE',
  '                   the Red Hat service account the builds use (~/.config/ocm/service-account.env)',
  '  --ssh-key FILE   the public key the nodes take (~/.ssh/id_ed25519.pub)',
  '  --fake           host a session over the fake cloud, for tests',
].join('\n');

/**
 * OCI's build parts: Resource Manager, the build's other calls, the
 * installer, and the files they read on this host, as `harbor-oci` kept them.
 *
 * @param driver - The read driver.
 * @param args - The launch's arguments.
 * @returns The builder and installer.
 */
function oci_buildParts(driver: CloudDriver, args: StratusArgs): Pick<StratusBackendOptions, 'builder' | 'installer' | 'account'> {
  const sshKeyFile: string = home_expand(args.sshKey ?? '~/.ssh/id_ed25519.pub');
  const accountFile: string = home_expand(args.redhatAccount ?? '~/.config/ocm/service-account.env');
  const sshPublicKey = (): string | null => (existsSync(sshKeyFile) ? readFileSync(sshKeyFile, 'utf-8') : null);
  const resolver: dnsPromises.Resolver = new dnsPromises.Resolver();
  resolver.setServers(['8.8.8.8']);
  return {
    builder: new OciBuilder({
      // Each region's API once: an API holds SDK clients whose circuit-breaker timers run until closed (regionApi_memoize).
      rm: regionApi_memoize((region: string) => rmApi_make({ configFile: args.configFile, profile: args.profile, region })),
      api: regionApi_memoize((region: string) => ociBuildApi_make({ configFile: args.configFile, profile: args.profile, region })),
      keep: regionApi_memoize((region: string) => ociKeepApi_make({ configFile: args.configFile, profile: args.profile, region })),
      driver,
      sshPublicKey,
      sshKeyPath: sshKeyFile,
      nameservers_resolve: (zone: string): Promise<string[]> => resolver.resolveNs(zone),
    }),
    account: fileAccount_make(accountFile),
    installer: new AssistedInstaller({
      account: () => serviceAccount_read(readFileSync(accountFile, 'utf-8')),
      sshPublicKey: (): string => { const key: string | null = sshPublicKey(); if (key === null) throw new Error(`SSH key: ${sshKeyMissing_describe(sshKeyFile)}`); return key; },
    }),
  };
}

/**
 * Hosts the daemon.
 */
async function stratus_start(): Promise<void> {
  const parsed = stratusArgs_parse(process.argv.slice(2));
  if ('error' in parsed) {
    console.error(`[!] ${parsed.error}`);
    process.exit(1);
  }
  if (parsed.args.help) {
    console.log(USAGE);
    return;
  }
  // The fake cloud builds over a fake installer on a clock, so a build is seen moving; a real cloud's build half is not written yet.
  const tickMs: number = Number(process.env['STRATUS_FAKE_TICK_MS'] ?? 700);
  // How many ticks an apply takes (STRATUS_FAKE_APPLY_TICKS): a walk that leaves mid-apply and comes back sees it run.
  const world: FakeBuildWorld = new FakeBuildWorld(tickMs, Number(process.env['STRATUS_FAKE_APPLY_TICKS'] ?? 3));
  // The fake tenancy answers what the fake builder applied, as a real one answers what was built.
  // A cluster found in the fake tenancy (one another host built), for a walk that adopts it: STRATUS_FAKE_FOUND=<name>.
  const foundName: string | undefined = parsed.args.fake ? process.env['STRATUS_FAKE_FOUND'] : undefined;
  const sample = foundName === undefined || foundName === '' ? fakeCloud_sample() : fakeCloud_foundAdd(fakeCloud_sample(), foundName, world, SPEC_DEFAULT);
  const driver: CloudDriver = parsed.args.fake
    ? new FakeDriver(sample).built_see(world)
    : new OciDriver({ api: ociApi_make({ configFile: parsed.args.configFile, profile: parsed.args.profile }) });
  const made: StratusBackend = stratusBackend_make({
    driver,
    region: parsed.args.region,
    ...(parsed.args.fake
      ? {
        builder: new FakeCloudBuilder(world), installer: new FakeInstaller(world), baseDomain: 'fake.example', waits: { pollMs: tickMs, hostsWaitMs: tickMs * 60, installWaitMs: tickMs * 120, verifyWaitMs: tickMs * 30, chrisWaits: { pollMs: 0, rolloutWaitMs: 0, seedWaitMs: 0, dnsWaitMs: 0, operatorWaitMs: 0, certificateWaitMs: 0 } },
        chris: fakeChrisWork_make(new FakeChrisVm(), FAKE_JOB_MS),
        // ChRIS on a fake VM: the VM answers the deploy's lines, CUBE's API its accounts; no DNS is written.
        chrisReach: chrisReach_fake(new FakeChrisFleet(tickMs), tickMs),
        // Declared hosts answer as lab boxes running miniChRIS would; one whose address names it unreachable does not.
        hostReach: hostReach_fake(),
        // The fake cluster a fake build made answers verify: its hosts, healthy, and its day-2 workers' signing requests.
        verifyReach: worldReach_make(world),
      }
      // OCI builds through Resource Manager and Red Hat's Assisted Installer; the credentials stay files on this host.
      : oci_buildParts(driver, parsed.args)),
  });
  // The daemon's own stores, settled once before anything reads them: legacy spec.yaml files folded in, one way.
  keptStores_settle([made.store, made.nets, made.vms]);
  const engine: BrasaEngine = await engine_create(made.backend);
  if (made.session.identity === null) {
    console.error(`[!] Not connected to ${driver.cloud}: ${made.session.disconnectedReason ?? 'no credential'}; hosting offline.`);
  } else {
    console.error(`[+] ${made.session.identity.user}@${made.session.identity.tenancy} on ${driver.cloud}, region ${made.session.region}.`);
  }

  const parsedPolicy = hostControl_parseArgv(process.argv, process.env);
  if ('error' in parsedPolicy) {
    console.error(`[!] ${parsedPolicy.error}`);
    process.exit(1);
  }
  const policy: HostControlPolicy = parsedPolicy.policy;
  const info: DaemonLaunchInfo = await daemon_launch(engine, undefined, {
    hostControl: policy,
    webRoot: packageWebRoot_find('@fnndsc/argus'),
  });
  if (process.stdin.isTTY === true && process.stdout.isTTY === true) {
    await daemonConsole_run({ identity: info.identity, url: info.url, token: info.token });
  }
}

const currentFile: string = fileURLToPath(import.meta.url);
let isMain: boolean = false;
try {
  isMain = realpathSync(process.argv[1]) === realpathSync(currentFile);
} catch {
  // Not invoked as a script.
}

if (isMain) {
  stratus_start().catch((error: unknown): void => {
    console.error(`[!] stratus: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}

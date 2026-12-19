/**
 * @file A cluster's spec: written and read in harbor-oci's shape, sized from
 * `cluster new`'s options, and placed one node per zone.
 */
import { describe, it, expect } from '@jest/globals';
import { clusterSpec_diff, FIPS_REFUSAL, fipsChange_check, fipsFixed_read, poolArg_parse, SPEC_DEFAULT, specInstall_derive, specNodes_build, specOptions_apply, specYaml_parse, specYaml_render, sshKeyFips_check, workersInstalled_count, type ClusterSpec } from '../src/cluster/spec.js';

describe('the spec', () => {
  it('writes harbor-oci\'s shape and reads it back', () => {
    const text: string = specYaml_render(SPEC_DEFAULT);
    expect(text).toContain('family: E5');
    expect(text).toContain('controlPlane:\n  count: 3');
    expect(text).toContain('# 0: compact cluster');
    const read = specYaml_parse(text);
    expect(read).toEqual({ spec: SPEC_DEFAULT });
  });

  it('reads harbor-oci\'s own spec.yaml, comments and all', () => {
    const text: string = [
      '# harbor-oci deployment spec', '', 'family: E5                # CPU family', '', 'controlPlane:', '  count: 3', '  vcpu: 8', '  ramGib: 24', '  bootGib: 200', '  bootTier: ultra         # etcd latency',
      '', 'workers:', '  count: 2', '  vcpu: 16', '  ramGib: 64', '  bootGib: 120', '  bootTier: balanced', '', 'chris:', '  dataGib: 100', '  databaseGib: 5', '  queueGib: 1',
    ].join('\n');
    const read = specYaml_parse(text) as { spec: ClusterSpec };
    expect(read.spec.workers).toEqual({ count: 2, vcpu: 16, ramGib: 64, bootGib: 120, bootTier: 'balanced' });
    expect(read.spec.chris.dataGib).toBe(100);
  });

  it('makes a new cluster\'s spec FIPS off, refuses --fips on with the reason, and writes and reads FIPS back either way', () => {
    // A new spec starts from the default, never from a file: FIPS off, since the hosted installer cannot install FIPS.
    expect(SPEC_DEFAULT.fips).toBe(false);
    expect((specOptions_apply(SPEC_DEFAULT, new Map()) as { spec: ClusterSpec }).spec.fips).toBe(false);
    const off: ClusterSpec = (specOptions_apply(SPEC_DEFAULT, new Map([['--fips', 'off']])) as { spec: ClusterSpec }).spec;
    expect(off.fips).toBe(false);
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['--fips', 'on']]))).toEqual({ error: `--fips on is refused: ${FIPS_REFUSAL}` });
    expect(FIPS_REFUSAL).toContain("Red Hat's hosted Assisted Installer cannot install a FIPS cluster (see issue #1681)");
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['--fips', 'yes']]))).toEqual({ error: "--fips takes on or off, not 'yes'" });
    // A spec written with FIPS on (an earlier stratus wrote one) still reads and writes as it was.
    const on: ClusterSpec = { ...SPEC_DEFAULT, fips: true };
    expect(specYaml_render(on)).toMatch(/^fips: on\b/m);
    expect(specYaml_render(off)).toMatch(/^fips: off\b/m);
    expect(specYaml_parse(specYaml_render(on))).toEqual({ spec: on });
    expect(specYaml_parse(specYaml_render(off))).toEqual({ spec: off });
    expect(specYaml_parse('fips: maybe\n')).toEqual({ error: "line 1: fips: wants on or off, not 'maybe'" });
    expect(clusterSpec_diff(on, off)).toEqual(['fips on → off']);
  });

  it('takes an RSA or ECDSA key for a FIPS cluster, and refuses any other type, naming the ones that work', () => {
    expect(sshKeyFips_check('ssh-rsa AAAA me')).toBeNull();
    for (const type of ['ecdsa-sha2-nistp256', 'ecdsa-sha2-nistp384', 'ecdsa-sha2-nistp521']) expect(sshKeyFips_check(`  ${type} AAAA me\n`)).toBeNull();
    expect(sshKeyFips_check('ssh-ed25519 AAAA me')).toBe('the key is ssh-ed25519, which a FIPS cluster refuses; use an RSA or ECDSA key (ssh-rsa, ecdsa-sha2-nistp256, ecdsa-sha2-nistp384, ecdsa-sha2-nistp521)');
    expect(sshKeyFips_check('')).toContain('the key is empty');
  });

  it('reads a kept spec without a fips line as FIPS off: it was written before the line, for a cluster installed without FIPS', () => {
    const kept: string = specYaml_render(SPEC_DEFAULT).split('\n').filter((line: string): boolean => !line.startsWith('fips:')).join('\n');
    expect((specYaml_parse(kept) as { spec: ClusterSpec }).spec).toEqual({ ...SPEC_DEFAULT, fips: false });
  });

  it('fixes FIPS once the installer has made the cluster, and refuses another with no override', () => {
    expect(fipsFixed_read({ ids: {} })).toBe(false);
    expect(fipsFixed_read({ ids: { clusterId: 'c-1' } })).toBe(true);
    expect(fipsFixed_read({ ids: {}, adopted: { from: 'the tenancy', at: '' } })).toBe(true);
    expect(fipsFixed_read({ ids: { clusterId: 'c-1' }, gone: '2026-12-01T00:00:00Z' })).toBe(false);
    expect(fipsChange_check('solo', true, false, false)).toBeNull();
    expect(fipsChange_check('solo', true, true, true)).toBeNull();
    expect(fipsChange_check('solo', true, false, true)).toBe("solo: FIPS is set at install, and solo was installed with FIPS on; FIPS off needs a rebuild (the cluster's file store keeps ChRIS's files across a rebuild)");
  });

  it('refuses a line it cannot read, by its number', () => {
    expect(specYaml_parse('family: E5\nflavour: mint\n')).toEqual({ error: 'line 2: flavour: not a spec field' });
    expect(specYaml_parse('toString:\n')).toEqual({ error: 'line 1: toString: not a spec field' });
    expect(specYaml_parse('controlPlane:\n  colour: red\n')).toEqual({ error: 'line 2: colour: not a field of controlPlane' });
    expect(specYaml_parse('workers:\n  count: many\n')).toEqual({ error: "line 2: count: wants a whole number, not 'many'" });
    expect(specYaml_parse('- a list\n')).toEqual({ error: 'line 1: not a key: value line' });
    expect(specYaml_parse('  vcpu: 3\n')).toEqual({ error: 'line 1: vcpu: not a field of the spec' });
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['toString', '1']]))).toEqual({ error: 'toString: unknown option' });
  });

  it('sizes from cluster new\'s options', () => {
    expect(poolArg_parse('2x8/32')).toEqual({ count: 2, vcpu: 8, ramGib: 32 });
    expect(poolArg_parse('two')).toBeNull();
    const sized = specOptions_apply(SPEC_DEFAULT, new Map([['--family', 'A2'], ['--workers', '2x16/64'], ['--plane', '3x4/16'], ['--data', '100'], ['--database', '10'], ['--queue', '2']])) as { spec: ClusterSpec };
    expect(sized.spec).toMatchObject({ family: 'A2', workers: { count: 2, vcpu: 16, ramGib: 64 }, controlPlane: { count: 3, vcpu: 4, ramGib: 16 }, chris: { dataGib: 100, databaseGib: 10, queueGib: 2 } });
    expect(SPEC_DEFAULT.workers.count).toBe(0);
    const solo = specOptions_apply(SPEC_DEFAULT, new Map([['--plane', '1x8/24']])) as { spec: ClusterSpec };
    expect(solo.spec.controlPlane).toMatchObject({ count: 1, vcpu: 8, ramGib: 24 });
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['--plane', '3x8/24']]))).toHaveProperty('spec');
    for (const count of ['2', '4', '0']) {
      const refused = specOptions_apply(SPEC_DEFAULT, new Map([['--plane', `${count}x8/24`]])) as { error: string };
      expect(refused.error).toBe(`--plane: the control plane is 1 or 3 nodes, not ${count}: etcd needs most of its members up, so 3 survive losing one, and 2 stop when either fails`);
    }
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['--workers', 'lots']]))).toEqual({ error: "--workers takes <count>x<vCPU>/<GiB>, as 3x8/24, not 'lots'" });
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['--data', '-1']]))).toEqual({ error: "--data wants a whole number of GiB, not '-1'" });
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['--colour', 'red']]))).toEqual({ error: '--colour: unknown option' });
  });

  it('takes workers beside one node or three, in either order, as day-2 workers: the control plane installs alone', () => {
    // COMPACT (1 + 1) and BASIC (1 + 2): the spec holds them; the install's spec holds none.
    for (const options of [new Map([['--plane', '1x8/24'], ['--workers', '2x4/40']]), new Map([['--workers', '2x4/40'], ['--plane', '1x8/24']])]) {
      const read = specOptions_apply(SPEC_DEFAULT, options);
      if (!('spec' in read)) throw new Error(read.error);
      expect(read.spec.workers).toMatchObject({ count: 2, vcpu: 4, ramGib: 40 });
      expect(workersInstalled_count(read.spec)).toBe(0);
      expect(specInstall_derive(read.spec, workersInstalled_count(read.spec)).workers.count).toBe(0);
      expect(read.spec.workers.count).toBe(2);
    }
    // Beside three too (STANDARD): none install with it. An older cluster keeps what it was installed with: its pin, or, planned before any pin, all its workers.
    const standard = specOptions_apply(SPEC_DEFAULT, new Map([['--plane', '3x8/24'], ['--workers', '3x4/40']]));
    if (!('spec' in standard)) throw new Error(standard.error);
    expect(workersInstalled_count(standard.spec)).toBe(0);
    expect(workersInstalled_count(standard.spec, undefined, true)).toBe(3);
    expect(workersInstalled_count({ ...standard.spec, workers: { ...standard.spec.workers, count: 5 } }, '3')).toBe(3);
    expect(workersInstalled_count(standard.spec, 'nonsense')).toBe(0);
    // A spec.yaml says its workers join later, and reads back.
    const compact: ClusterSpec = { ...SPEC_DEFAULT, controlPlane: { ...SPEC_DEFAULT.controlPlane, count: 1 }, workers: { ...SPEC_DEFAULT.workers, count: 1, vcpu: 4, ramGib: 40 } };
    const text: string = specYaml_render(compact);
    expect(text).toContain('# join once the control plane is installed (day-2)');
    expect(specYaml_parse(text)).toEqual({ spec: compact });
  });

  it('writes and reads a single-node spec, and refuses a spec.yaml of two', () => {
    const solo: ClusterSpec = { ...SPEC_DEFAULT, controlPlane: { ...SPEC_DEFAULT.controlPlane, count: 1 } };
    const text: string = specYaml_render(solo);
    expect(text).toContain('count: 1                # single-node OpenShift, in one availability domain');
    expect(text).toContain('# 0: the one node runs everything');
    expect(specYaml_parse(text)).toEqual({ spec: solo });
    expect((specYaml_parse(text.replace('count: 1', 'count: 2')) as { error: string }).error).toMatch(/^controlPlane: the control plane is 1 or 3 nodes, not 2: etcd/);
  });

  it('places a single control-plane node in the first zone, and its workers over the zones', () => {
    const solo: ClusterSpec = { ...SPEC_DEFAULT, controlPlane: { ...SPEC_DEFAULT.controlPlane, count: 1 } };
    expect(specNodes_build('solo', solo, 3).map((node) => `${node.name}@${node.zoneIndex}`)).toEqual(['solo-cp-0@0']);
    // Where workers would stand beside a single node, once they can join it: from the first zone on.
    const joined: ClusterSpec = { ...solo, workers: { ...SPEC_DEFAULT.workers, count: 2 } };
    expect(specNodes_build('solo', joined, 3).map((node) => `${node.name}@${node.zoneIndex}`)).toEqual(['solo-cp-0@0', 'solo-w-0@0', 'solo-w-1@1']);
  });

  it('refuses a node smaller than Red Hat\'s minimum, the one ARGUS marks; no workers is no node to hold to it', () => {
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['--plane', '3x2/16']]))).toEqual({ error: '--plane: each control-plane node needs at least 4 vCPU and 16 GiB (Red Hat\'s minimum), not 2 vCPU and 16 GiB' });
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['--plane', '3x4/12']]))).toHaveProperty('error');
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['--workers', '2x2/4']]))).toEqual({ error: '--workers: each worker node needs at least 2 vCPU and 8 GiB (Red Hat\'s minimum), not 2 vCPU and 4 GiB' });
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['--workers', '2x2/8'], ['--plane', '3x4/16']]))).toHaveProperty('spec');
    expect(specOptions_apply(SPEC_DEFAULT, new Map([['--workers', '0x0/0']]))).toHaveProperty('spec');
  });

  it('places the nodes one per zone in turn', () => {
    const spec: ClusterSpec = (specOptions_apply(SPEC_DEFAULT, new Map([['--workers', '2x8/32']])) as { spec: ClusterSpec }).spec;
    expect(specNodes_build('trial', spec, 3).map((node) => `${node.name}@${node.zoneIndex}`)).toEqual(['trial-cp-0@0', 'trial-cp-1@1', 'trial-cp-2@2', 'trial-w-0@0', 'trial-w-1@1']);
    expect(specNodes_build('one', SPEC_DEFAULT, 0).every((node) => node.zoneIndex === 0)).toBe(true);
  });
});

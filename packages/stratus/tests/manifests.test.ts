/**
 * @file The manifests stratus ships: `tenant.mise` read from the package
 * (shown in the home, so `play ~/tenant.mise` finds it: tests/home.test.ts).
 */
import { describe, it, expect } from '@jest/globals';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { shippedManifests_read, TENANT_MANIFEST, type ShippedManifest } from '../src/cluster/manifests.js';
import { BUILD_STEPS } from '../src/cluster/steps.js';

describe('the manifests stratus ships', () => {
  it('reads tenant.mise from the package: its name and CUBE\'s host, the procedure, and what it answers', () => {
    const shipped: ShippedManifest[] = shippedManifests_read();
    expect(shipped.map((manifest: ShippedManifest): string => manifest.name)).toEqual([TENANT_MANIFEST]);
    const text: string = shipped[0]?.text ?? '';
    const directives: string[] = text.split('\n').filter((line: string): boolean => line.startsWith('@'));
    expect(directives.filter((line: string): boolean => line.startsWith('@param')).map((line: string): string => line.split(/\s+/)[1] ?? '')).toEqual(['NAME', 'CUBE_HOST', 'PORTER_HOST', 'ACME_EMAIL', 'ISSUER']);
    // CUBE's address is empty unless given, and an empty one leaves its option off the line: a replay keeps the record's, a first deploy the cluster's own.
    for (const param of ['CUBE_HOST', 'PORTER_HOST', 'ACME_EMAIL', 'ISSUER']) expect(directives).toContain(`@param        ${param} =`);
    expect(directives).toContain('@answers      TENANT');
    const lines: string[] = text.split('\n').map((line: string): string => line.trim()).filter((line: string): boolean => line !== '' && !line.startsWith('#') && !line.startsWith('@'));
    // The size is the spec's: the procedure never writes one.
    expect(lines.some((line: string): boolean => line.startsWith('cluster new'))).toBe(false);
    expect(lines).toContain('cluster build ${NAME}');
    expect(lines).toContain('chris deploy ${NAME} --on ${NAME} --profile minimal ${CUBE_HOST:+--cube-host ${CUBE_HOST}} ${PORTER_HOST:+--porter-host ${PORTER_HOST}} ${ACME_EMAIL:+--acme-email ${ACME_EMAIL}} ${ISSUER:+--issuer ${ISSUER}}');
    expect(text).not.toMatch(/\bkept\b/);
    expect(lines.at(-1)).toBe('TENANT=$(cluster ${NAME})');
    // Every claim is one the cluster subject reads, of a step the build has.
    for (const claim of lines.filter((line: string): boolean => line.startsWith('expect '))) {
      const [, subject, target, property, ...rest] = claim.split(/\s+/);
      expect([subject, target]).toEqual(['cluster', '${NAME}']);
      expect(['step', 'verify', 'class', 'cost']).toContain(property);
      if (property === 'step') expect(BUILD_STEPS).toContain(rest[0]);
    }
  });

  it('leaves out a manifest it cannot read', () => {
    const folder: string = mkdtempSync(join(tmpdir(), 'stratus-manifests-'));
    try {
      expect(shippedManifests_read(pathToFileURL(`${folder}/`))).toEqual([]);
      writeFileSync(join(folder, TENANT_MANIFEST), '@param NAME\n');
      expect(shippedManifests_read(pathToFileURL(`${folder}/`))).toEqual([{ name: TENANT_MANIFEST, text: '@param NAME\n' }]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

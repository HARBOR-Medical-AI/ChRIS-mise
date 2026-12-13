/**
 * @file What a spec costs an hour for each of the cost tiers: COMPACT and
 * BASIC on a single control-plane node, STANDARD on three, every worker at
 * 4 vCPU / 40 GiB and every control-plane node at 8 vCPU / 24 GiB.
 */
import { describe, it, expect } from '@jest/globals';

import type { CloudPrice, CloudShape, ServicePrices } from '../src/cloud/driver.js';
import { specCost_compute, specCostWhole_compute } from '../src/cluster/sizing.js';
import { SPEC_DEFAULT, type ClusterSpec } from '../src/cluster/spec.js';

/** The E5 shape, as the price list names it. */
const SHAPE: CloudShape = { name: 'VM.Standard.E5.Flex', family: 'E5', flexible: true, vcpuPerCore: 2, cores: { min: 1, max: 94 }, memoryGib: { min: 1, max: 1049 } };

/** Round prices, so each figure can be worked by hand. */
const PRICES: CloudPrice[] = [{ shape: SHAPE.name, vcpuHour: 0.01, gibHour: 0.001, currency: 'USD' }];

/** Storage and balancers at round prices. */
const SERVICES: ServicePrices = { volumeGibMonth: 0.0, vpuGibMonth: 0.0, balancerHour: 0.01, balancerMbpsHour: 0.0, currency: 'USD' };

/**
 * A tier's spec.
 *
 * @param planes - Control-plane nodes, 1 or 3.
 * @param workers - Workers.
 * @returns The spec.
 */
function tier_spec(planes: number, workers: number): ClusterSpec {
  return { ...SPEC_DEFAULT, controlPlane: { ...SPEC_DEFAULT.controlPlane, count: planes, vcpu: 8, ramGib: 24 }, workers: { ...SPEC_DEFAULT.workers, count: workers, vcpu: 4, ramGib: 40 } };
}

describe('the cost tiers', () => {
  it('prices COMPACT (1 + 1), BASIC (1 + 2) and STANDARD (3 + 3) by the nodes each has', () => {
    const compact = specCost_compute(tier_spec(1, 1), SHAPE, PRICES);
    expect(compact?.covers).toContain('(12 vCPU, 64 GiB)');
    expect(compact?.hourly).toBeCloseTo(12 * 0.01 + 64 * 0.001);
    const basic = specCost_compute(tier_spec(1, 2), SHAPE, PRICES);
    expect(basic?.covers).toContain('(16 vCPU, 104 GiB)');
    expect(basic?.hourly).toBeCloseTo(16 * 0.01 + 104 * 0.001);
    const standard = specCost_compute(tier_spec(3, 3), SHAPE, PRICES);
    expect(standard?.covers).toContain('(36 vCPU, 192 GiB)');
    expect(standard?.hourly).toBeCloseTo(36 * 0.01 + 192 * 0.001);
  });

  it('adds the three load balancers Oracle\'s stack makes, whatever the control plane\'s size', () => {
    const single = specCostWhole_compute(tier_spec(1, 0), SHAPE, PRICES, SERVICES);
    expect(single?.covers).toBe('compute and memory (8 vCPU, 24 GiB), the boot and ChRIS volumes, and 3 load balancers');
    expect(single?.hourly).toBeCloseTo(8 * 0.01 + 24 * 0.001 + 3 * 0.01);
    const three = specCostWhole_compute(tier_spec(3, 3), SHAPE, PRICES, SERVICES);
    expect(three?.hourly).toBeCloseTo(36 * 0.01 + 192 * 0.001 + 3 * 0.01);
  });
});

#!/usr/bin/env node
/**
 * @file What one build of the berth image is made from, read at the build:
 * the calypso and chell latest published on npm (the ones the latest porter
 * brings, so a berth and the porter a deploy installs speak the same wire),
 * the latest Node of the line a stratus deploy runs porter on
 * (`CHRIS_IMAGES.node` in packages/stratus/src/chris/profiles.ts), and the
 * latest upstream Neovim, Go and Julia, each with the SHA-256 its project
 * records for the Linux tarballs, checked against the download in the build. Nothing here is a version kept in source: each
 * build takes what is latest, and names it exactly so the image records it.
 *
 * Prints `NAME=value` lines, one build argument each, for `--build-arg` or
 * `$GITHUB_OUTPUT`.
 *
 * Usage: node images/mise-berth/pins.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const profiles = readFileSync(join(root, 'packages/stratus/src/chris/profiles.ts'), 'utf-8');

/**
 * One match from the profiles source, or a refusal naming what was missing.
 *
 * @param pattern - The pattern, its first group the value.
 * @param what - What it is, for the refusal.
 * @returns The value.
 */
function profileValue_read(pattern, what) {
  const found = pattern.exec(profiles);
  if (found === null) throw new Error(`pins: ${what} not found in packages/stratus/src/chris/profiles.ts`);
  return found[1];
}

/**
 * The latest published version of a package: what npm's `latest` names.
 *
 * @param name - The package.
 * @returns The exact version.
 */
function versionLatest_read(name) {
  const answer = JSON.parse(execFileSync('npm', ['view', name, 'version', '--json'], { encoding: 'utf-8' }));
  if (typeof answer !== 'string' || !/^\d+\.\d+\.\d+/.test(answer)) throw new Error(`pins: npm names no latest version of ${name}`);
  return answer;
}

const nodeImage = profileValue_read(/node: '([^']+)'/, 'CHRIS_IMAGES.node');
const nodeLine = /:([0-9]+)\.[0-9.]+-/.exec(nodeImage)?.[1];
if (nodeLine === undefined) throw new Error(`pins: no Node version in ${nodeImage}`);

/**
 * A JSON document at an address.
 *
 * @param url - The address.
 * @returns What it holds.
 */
function json_fetch(url) {
  return JSON.parse(execFileSync('curl', ['-fsSL', url], { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 }));
}

const nodeVersion = json_fetch('https://nodejs.org/dist/index.json').find((one) => one.version.startsWith(`v${nodeLine}.`))?.version.slice(1);
if (nodeVersion === undefined) throw new Error(`pins: nodejs.org lists no Node ${nodeLine}`);

const goRelease = json_fetch('https://go.dev/dl/?mode=json').find((one) => one.stable);
const juliaReleases = json_fetch('https://julialang-s3.julialang.org/bin/versions.json');
const juliaVersion = Object.keys(juliaReleases).filter((one) => juliaReleases[one].stable)
  .sort((one, other) => one.localeCompare(other, undefined, { numeric: true })).at(-1);

/**
 * The SHA-256 a project records for one of its tarballs, or a refusal.
 *
 * @param files - The release's files.
 * @param name - The tarball's name.
 * @returns The hex digest.
 */
function fileDigest_read(files, name) {
  const digest = (files ?? []).find((one) => one.filename === name || one.url?.endsWith(`/${name}`))?.sha256;
  if (!/^[0-9a-f]{64}$/.test(digest ?? '')) throw new Error(`pins: no SHA-256 recorded for ${name}`);
  return digest;
}

const goVersion = goRelease?.version.replace(/^go/, '');
const juliaFiles = juliaReleases[juliaVersion]?.files;
const languages = [
  ['GO_VERSION', goVersion],
  ['GO_SHA256_X86_64', fileDigest_read(goRelease?.files, `go${goVersion}.linux-amd64.tar.gz`)],
  ['GO_SHA256_ARM64', fileDigest_read(goRelease?.files, `go${goVersion}.linux-arm64.tar.gz`)],
  ['JULIA_VERSION', juliaVersion],
  ['JULIA_SHA256_X86_64', fileDigest_read(juliaFiles, `julia-${juliaVersion}-linux-x86_64.tar.gz`)],
  ['JULIA_SHA256_ARM64', fileDigest_read(juliaFiles, `julia-${juliaVersion}-linux-aarch64.tar.gz`)],
];
const calypsoVersion = versionLatest_read('@fnndsc/calypso');
const chellVersion = versionLatest_read('@fnndsc/chell');
// A token, when the environment has one (CI's), keeps GitHub's API from rate-limiting a shared runner.
const auth = process.env['GH_TOKEN'] ? ['-H', `Authorization: Bearer ${process.env['GH_TOKEN']}`] : [];
const nvimRelease = JSON.parse(execFileSync('curl', ['-fsSL', ...auth, 'https://api.github.com/repos/neovim/neovim/releases/latest'], { encoding: 'utf-8' }));
const nvimVersion = nvimRelease.tag_name;
if (typeof nvimVersion !== 'string') throw new Error('pins: the latest Neovim release did not answer with a tag');

/**
 * The SHA-256 GitHub records for one of the release's assets.
 *
 * @param name - The asset's name.
 * @returns The hex digest.
 */
function nvimDigest_read(name) {
  const asset = (nvimRelease.assets ?? []).find((one) => one.name === name);
  const digest = typeof asset?.digest === 'string' ? /^sha256:([0-9a-f]{64})$/.exec(asset.digest)?.[1] : undefined;
  if (digest === undefined) throw new Error(`pins: Neovim ${nvimVersion} records no SHA-256 for ${name}`);
  return digest;
}

for (const [name, value] of [['NODE_VERSION', nodeVersion], ['CALYPSO_VERSION', calypsoVersion], ['CHELL_VERSION', chellVersion], ['NVIM_VERSION', nvimVersion], ['NVIM_SHA256_X86_64', nvimDigest_read('nvim-linux-x86_64.tar.gz')], ['NVIM_SHA256_ARM64', nvimDigest_read('nvim-linux-arm64.tar.gz')], ...languages]) {
  process.stdout.write(`${name}=${value}\n`);
}

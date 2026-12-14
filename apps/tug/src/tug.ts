#!/usr/bin/env node
/**
 * @file The `tug` command: TUG Unlocks Ground (docs/tug.adoc).
 *
 * A thin launcher. tug is porter in its stratus-only mode, run in this process with tug's defaults: loopback, port
 * 4182, this account's own cloud credentials, a read-only start. It prints the one-time address to open; run again
 * while one is up, it prints a fresh address for that one instead of starting a second.
 *
 * Key components:
 * - the command line handed to porter's tug entry (`tug_start`), with the environment.
 *
 * Typical usage:
 * ```sh
 * tug --fake --port 4190
 * ```
 *
 * Dependencies: porter's tug entry.
 *
 * @module
 */

import { tug_start } from '@fnndsc/porter/tug';

void tug_start(process.argv.slice(2), process.env);

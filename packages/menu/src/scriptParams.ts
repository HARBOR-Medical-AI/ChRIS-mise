/**
 * @file The settings a script asks for: its `@param` lines, read once for
 * the engine that plays it and for a surface that draws a field for each.
 *
 * Key components:
 * - `scriptParam_parse`: one `@param` directive.
 * - `scriptParams_read`: every one in a script, each with what its author
 *   wrote above it.
 *
 * Typical usage:
 * ```ts
 * const params: ScriptParam[] = scriptParams_read(text);
 * ```
 *
 * Dependencies: none.
 */

/**
 * A setting a script declares.
 *
 * @example
 * ```ts
 * const param: ScriptParam = { name: 'PLANE', fallback: '1x8/24' };
 * ```
 */
export interface ScriptParam {
  /** Its name, as `${NAME}` refers to it. */
  name: string;
  /** Its default, `''` when the script allows it empty; absent when it must be given. */
  fallback?: string;
}

/**
 * A setting with what its author wrote about it.
 *
 * @example
 * ```ts
 * const param: ScriptParamAbout = { name: 'NAME', about: 'What to call the cluster.' };
 * ```
 */
export interface ScriptParamAbout extends ScriptParam {
  /** The comment directly above it, as one text; `''` for none. */
  about: string;
}

/**
 * Reads what follows `@param`: a name, and its default after `=`.
 *
 * @param value - The text after `@param`.
 * @returns The setting.
 *
 * @example
 * ```ts
 * scriptParam_parse('LABEL = draft'); // { name: 'LABEL', fallback: 'draft' }
 * ```
 */
export function scriptParam_parse(value: string): ScriptParam {
  const equals: number = value.indexOf('=');
  if (equals === -1) return { name: value.trim() };
  return { name: value.slice(0, equals).trim(), fallback: value.slice(equals + 1).trim() };
}

/**
 * Reads a script's settings, each with the comment directly above it.
 *
 * @param text - The script.
 * @returns The settings, in the script's order.
 *
 * @example
 * ```ts
 * scriptParams_read('# What to call it.\n@param NAME\n'); // [{ name: 'NAME', about: 'What to call it.' }]
 * ```
 */
export function scriptParams_read(text: string): ScriptParamAbout[] {
  const params: ScriptParamAbout[] = [];
  let above: string[] = [];
  for (const line of text.split('\n').map((one: string): string => one.trim())) {
    if (line.startsWith('#')) {
      above.push(line.replace(/^#+\s*/, ''));
      continue;
    }
    if (/^@param\s+\S/.test(line)) params.push({ ...scriptParam_parse(line.slice('@param'.length)), about: above.join(' ').trim() });
    above = [];
  }
  return params;
}

/** Reads `--name value` and `--flag` options. Anything else is a positional argument. */
export function parseArgs(argv: readonly string[]): {
  options: Record<string, string>;
  positional: string[];
} {
  const options: Record<string, string> = {};
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const [name, inline] = arg.slice(2).split("=", 2);
    const next = argv[index + 1];
    if (inline !== undefined) options[name] = inline;
    else if (next !== undefined && !next.startsWith("--")) {
      options[name] = next;
      index += 1;
    } else options[name] = "true";
  }
  return { options, positional };
}

export type Command = {
  summary: string;
  run(argv: string[]): Promise<number> | number;
};

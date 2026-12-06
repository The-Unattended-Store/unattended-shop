import { commands } from "./commands";

/**
 * `npm run harness -- <command> [options]`
 *
 * Every command is a plain script: it fetches, counts or checks, and prints.
 * None of them uses an agent. Exit code 0 means fine, 1 means a check failed,
 * 2 means the command was used wrongly.
 */
async function main(argv: string[]): Promise<number> {
  // Keys live in .env.local on the owner's machine. Values already set in the
  // environment (a pipeline's variables, say) are left alone.
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // No .env.local: commands report each missing key themselves.
  }
  const [name, ...rest] = argv;
  const command = commands[name ?? ""];
  if (!command) {
    console.log("Usage: npm run harness -- <command> [options]\n");
    for (const [key, value] of Object.entries(commands))
      console.log(`  ${key.padEnd(14)} ${value.summary}`);
    return name && name !== "help" ? 2 : 0;
  }
  return command.run(rest);
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(
      `harness: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  },
);

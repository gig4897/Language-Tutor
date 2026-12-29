/**
 * Run the model qualification exam against one model and (re)build docs/models/README.md and
 * public/models/board.json. Every option is described at the top of ./cli.ts.
 *
 *   pnpm exec tsx scripts/qualify/run.ts --base-url <url> --model <id> [--key-env NAME] [--langs es,fr] [--quick|--full]
 */
import { runCli } from './cli';

runCli(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    const e = error as { name?: string; code?: string; message?: string };
    process.stdout.write(`FAILED ${e?.name ?? 'Error'}${e?.code ? ` [${e.code}]` : ''}: ${e?.message ?? String(error)}\n`);
    process.exit(1);
  },
);

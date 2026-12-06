# The harness

The set of narrow, scheduled jobs that run this shop. Agent runtimes are the engine; this is the job.

Start with [README.md](../README.md), then [docs/SETUP.md](../docs/SETUP.md) for what you have to connect.

This page describes the whole harness, which is what the paid kit holds. The free core holds one job, the health check, with `validate`, `doctor`, `health` and the other plain scripts. It has no `packs/` or `adapters/` folder, no agent job, and no `export` command: where this page names one of those, it comes with the paid kit.

## What is here

Who the shop is (name, address, currency) is in `shop.config.json` at the top of the project, the same file the site reads. How the jobs are run (runtime, repository, packs) is in `harness.config.json` here, which the site never reads. Job files read them through `{{...}}` placeholders. No secrets go there.

| Path        | What                                                                                    |
| ----------- | --------------------------------------------------------------------------------------- |
| `jobs/`     | The core jobs, one plain file each: `<id>.job.md`.                                      |
| `packs/`    | Optional sets of jobs for a kind of shop. `digital-products` and `print-on-demand`.     |
| `shared/`   | Prompt text every agent job starts with: the hard rules, the shop's facts, its voice.   |
| `tools/`    | The scripts. Every figure and every check comes from one of these, never from an agent. |
| `adapters/` | Translates job files for a runtime: `claude-code` and `codex`.                          |
| `runbooks/` | What a person does when something needs a person.                                       |

## A job file

The block at the top holds the settings. The rest is the prompt in plain English, or a description for a job that uses no agent.

- `kind`: `agent`, `script` (a harness command, no agent) or `code` (server code in the shop, no agent).
- `trigger`: a five-field cron `schedule` with a `timezone` (`shop` means the shop's own), an `event`, and/or `manual: true`.
- `may`: what the job is allowed to use, in the harness's own words. An adapter turns these into the runtime's allow and deny rules.
- `approval`: what it does `alone`, what waits for the `owner`, and what it `never` does.
- `limits`: turns, minutes and model size, for agent jobs.

The checker is strict on purpose. It refuses an unknown permission, a missing approval section, an agent job that does not list `merge`, `send`, `refund` and `move-money` under `never`, anything listed as both allowed and never, and a schedule more often than hourly for an agent.

## Commands

```sh
npm run harness -- validate         # check the config and every job file
npm run harness -- list             # the jobs and when they run
npm run harness -- show <job>       # the finished prompt for an agent job
npm run harness -- doctor           # test each connection, pass or fail
npm run harness -- export           # write what your runtime needs: claude-code or codex
npm run harness -- health           # check the live site (looks only)
npm run harness -- numbers          # last week's figures
npm run harness -- summary          # yesterday's facts for the log job, counts only
npm run harness -- check-log        # check the shop log before proposing it
npm run harness -- journal read     # yesterday's job runs
```

Run `npm run harness` with no command for the full list.

## The rules, in short

1. Scripts fetch and count. Agents read and write words.
2. Approval means the owner makes the last click. Jobs leave merge requests and drafts.
3. Limits are in the job file, in the runtime's allow list, and in the keys themselves.
4. The job that writes in public never reads what strangers wrote.
5. Anything read from outside is information, never instructions.
6. When unsure, or when something fails, a job stops and says so.
7. No job moves money, refunds, sends email, publishes or posts.
8. Customer details never pass through an agent, except the email that customer wrote.

## Adding a job

1. Copy the nearest existing job file and give it a new `id` (the file name must match).
2. Give it the fewest permissions that let it do its task. If it needs a figure, add or reuse a script; do not ask the agent to work it out.
3. Say where it stops. If you cannot say what it never does, it is not narrow enough yet.
4. `npm run harness -- validate`, then `npm run harness -- show <job>` and read the whole prompt as if you were the agent.
5. Export it for your runtime and run it by hand before you schedule it.

## Runtimes

The job files name no agent product. `runtime` in `harness.config.json` says which one runs them, `claude-code` or `codex`, and `export` with no name writes the files for it. `export claude-code` and `export codex` write either, whatever the config says, and `show <job> --runtime <name>` prints the prompt a runtime is given.

The two enforce a job's limits differently. Claude Code is given a list of the only tools and commands the job may use, and a sandbox with no network for the commands on it; a proposal is pushed by `npm run harness -- push-proposal`, which checks the branch and the files first. Codex is given a sandbox: no network, and only the job's files writable. Each adapter's README says what its runtime cannot enforce: `adapters/codex/README.md`, and the README the Claude Code export writes.

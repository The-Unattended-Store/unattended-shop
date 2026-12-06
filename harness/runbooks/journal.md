# The journal

The journal is the private record of what each job did: one line of counts and references per run. Jobs read it to know what other jobs did. The daily log and the weekly numbers are written from it.

It lives on its own branch, `ops`, so that recording a run never deploys the site.

## Set it up once

```sh
git switch --orphan ops
git commit --allow-empty -m "journal: start"
git push -u origin ops
git switch -
git worktree add .harness/ops ops
```

`.harness/` is ignored by git on the main branch. If your host builds every branch, tell it to skip `ops`.

## Using it

- A job ends with `npm run harness -- journal append --job <id> --run ok --counts a=1,b=2 --refs mr:14`.
- `npm run harness -- journal read --day yesterday` prints a day's lines.
- `npm run harness -- journal sync` commits and pushes new lines.

A line can hold named whole numbers and short references such as `mr:14`. It has no field for a sentence, and the command refuses anything else. That is deliberate: it is what keeps anything a customer wrote out of the public log.

# AGENTS.md: working in `devkit`

This package is the repo-level tooling the train's repositories share, and
nothing else: checkers, and a signing key generator. Each repository installs it
as a devDependency and calls its commands from its own `package.json`; that file
is the home of which commands a repository runs. What each command does, and
every `devkit.config.mjs` key, is in README.md.

Tooling that both an agent repository and a gate repository need belongs here,
and not in a package only one side runs on.

This repository also holds the release protocol every package of the train calls,
which is not in the package: "The release protocol", below.

It exists because this tooling used to be a private copy in each repository, and
fixes made to one copy never reached the others. A fix made here reaches
every repository with one version bump, so a fix made anywhere else is the
problem this package was built to remove.

---

## The rules

**1. Node builtins and `semver`, nothing more, at runtime.**
This package lands in the dev tree of every repository in the train, and
g2a-protocol is one of them. A dependency added here is installed by all of
them. `devDependencies` are free: they never leave this repository.

**2. What differs by repository is config, never a branch here.**
A checker reads its repository's `devkit.config.mjs`, and a repository that
needs a different verdict says so there, with its reason beside it. A checker
that tests which repository it is running in has turned a rule into a list of
exceptions that nobody outside this package can read.

**3. A checker takes its repository from the working directory.**
`src/lib/repo.mjs` says why: `npm run` puts every command at the root of the
repository whose script is running, and that is the only input an installed bin
has. Never resolve a path from this package's own location.

---

## Changing a check

A consumer installs `^0.x`, which npm reads as `0.x.*` only, so a minor is a range
every repository has to move by hand. It is kept for a change a repository's own
`check` cannot report, which is the line dev-skills' `releases` skill holds for every
package of the train:

- **Patch** for anything `check` either passes or names: a clearer message, a fix
  to a false failure, a new optional config key, and a new check or one that now
  reads more, which fails naming what it found. It reaches each repository on its
  next install, so it is tried against each before it is released.
- **Minor** for what `check` cannot report: a config key that changed meaning, so a
  repository's config asks for something else and nothing fails, and the Node floor.

Bump with `npm version patch` or `npm version minor`, not by hand, so
`package-lock.json` follows. How the bump publishes, and how to try a change in
another repository before it does, is README.md, "Releasing".

---

## The release protocol

`.github/workflows/npm-release.yml` is how every package of the train publishes,
in both workspaces. Each calls it at `main`, so **merging a change to it ships
that change to every package at once**, with no version bump and no range to
hold anyone back. Its comments are the home of each guard and the reason for it.

- **It takes no inputs.** What differs by package is that package's own
  `release.yml`, `prepack` or `prepublishOnly`.
- **Never rename or move it** without moving every caller first: a caller whose
  `uses:` names nothing fails to start, and publishes nothing.

---

## Working here

```bash
npm run check   # prettier, eslint
npm test        # node:test, every checker against fixture repositories
```

Fixture repositories are built in a temporary directory, never committed:
`test/helpers.mjs` says why.

---

## Copilot reviews a pull request once

Opening a pull request ready for review gets it one Copilot review, requested
automatically, and that is the only one it gets. A push asks for nothing, and a
second review happens only when a person requests one by hand.

So **never wait for a second review**: once Copilot's review has landed, answer
it and hand over, because polling for another waits on something that will not
come. Never request one either, since every review is billed. The workspace's
AGENTS.md, under "Pull requests", has how to tell a review has landed and how to
answer it.

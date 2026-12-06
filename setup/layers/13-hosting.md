---
id: hosting
order: 13
title: Code and hosting
who: owner
model: small
needs: ["checkout"]
open: []
checks:
  - "signoff:repository"
  - "signoff:host"
---

# Code and hosting

A private home for the code, somewhere to run the site, and the domain.

**Ask first.** Before doing any of this for the owner, ask whether they want it set up for them, and say what will be created and in which account. Ask once for each thing: the repository, the host. A yes for one is not a yes for the next. No answer means you give the steps and they do them.

**The repository**

Private. The main branch protected so that nothing but the owner can merge to it. Every change a job proposes arrives as a merge request.

**The host**

Vercel is the supported host. The project is connected to the repository, the settings from `.env.example` that have been chosen so far are entered there by the owner, and the domain is pointed at it.

Nothing here goes live to customers: `ALLOW_INDEXING` stays unset and payments stay in test mode.

**Done when**

The owner confirms each: `npm run setup -- signoff repository` and `npm run setup -- signoff host`.

# ChatGPT Pro architecture handoff

Open [the architecture prompt](CHATGPT_PRO_ARCHITECTURE_PROMPT.md) and copy its contents into the conversation. Attach the documents listed below. The source documents are the authoritative handoff; a previously generated local `CHATGPT_PRO_CONTEXT.zip` is an optional snapshot and is intentionally excluded from Git.

The priority attachments are [the proposal](../../V3_RUST_REWRITE_PROPOSAL.md), [PRODUCT.md](../../PRODUCT.md), and all four files in [NewResearch](../../NewResearch/). [CURRENT_STATE_REVIEW.md](../../CURRENT_STATE_REVIEW.md) and the [screenshots](evidence/README.md) supply V2 background. The prompt asks the reviewer to distinguish reported source/test evidence from independent verification; attach source separately if a later review requires it.

The prompt asks for `V3_ARCHITECTURE_REFINED.md` and `V3_FIRST_SLICE_PLAN.md`. It separates fixed user requirements from technical candidates and focuses scrutiny on document authority, scoped edits, autosave races, undo, narrative-state commits, provider interruption, and migration.

The archive contains a snapshot of selected documentation and mock-fixture screenshots. It excludes databases, credentials, source code, and unrelated workspace files. The original files remain in place.

The prompt uses explicit objectives, constraints, examples, context, and output requirements, following the structure described in [OpenAI's prompting guidance](https://developers.openai.com/api/docs/guides/prompt-engineering). It makes no assumption about which underlying model a ChatGPT Pro conversation uses.

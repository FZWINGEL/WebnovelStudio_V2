# WebnovelStudio product direction

<!-- impeccable:product-schema 1 -->

This record captures the user's V3 requirements on 2026-09-05. It is a proposal input, not a claim about shipped V2 behavior or a replacement for the repository's documentation authority.

## Platform

web

This value describes the interface technology. The required delivery is an **installed desktop application with its own window**, like Tauri or Electron. A browser-hosted application does not meet the user's requirement.

## Stack

Confirmed: Rust core. Interface technology selection is delegated to the proposal, prioritizing the editing experience. Tauri, React, and Tiptap are recommendations to evaluate, not an implemented stack.

## Users

Authors developing and writing web novels, including managing several projects and returning to unfinished creative work. The repository's domain includes serialized English and Chinese fiction, worldbuilding, character continuity, terminology, and progression.

## Product Purpose

Make it easy to create a project, develop its story, write chapters, and revise them with assistance while retaining author control.

## Operating Context

The user wants to move freely among worldbuilding, main characters, themes, hooks, and other writing activities. Neither the order nor these particular categories should be mandatory. Project creation and switching need to be first-class experiences.

After a chapter is created, the user wants a chat for overall feedback and feedback on selected words, sentences, or paragraphs, potentially through a right-click menu.

## Capabilities and Constraints

- V3 is currently a rewrite proposal; implementation has not been requested in this phase.
- The user finds the current experience too close to code and internal workflow details.
- Preserve local-first storage, explicit author acceptance, and simple engineering from the repository's mission.
- Choosing a desktop Rust architecture is explicitly authorized for V3; existing V2 constraints still govern V2 implementation.
- Open decisions: visual style, supported operating systems beyond the current Windows environment, and release sequencing after the proposal is reviewed.

## Evidence on Hand

Current V2 source and tests, `CURRENT_STATE_REVIEW.md`, `UX_WORKFLOW.md`, and the four files in `NewResearch/`. Research reports distinguish source inspection and design recommendations from executed quality experiments. There is no author usability study or Rust editor qualification result yet.

## Product Principles

1. Organize around the author's projects and creative intentions.
2. Offer guidance without imposing a single writing sequence.
3. Keep accepted story material under explicit author control.
4. Make broad and precise feedback part of the writing experience.
5. Keep technical evidence available without making it the everyday interface.

<div align="center">

# Harness Learning System

**A governed learning layer for Pi**

[![CI](https://github.com/joaquincampo/harness-learning-system/actions/workflows/ci.yml/badge.svg)](https://github.com/joaquincampo/harness-learning-system/actions/workflows/ci.yml)
![Status](https://img.shields.io/badge/status-experimental-F59E0B?style=flat-square)
![Node](https://img.shields.io/badge/Node.js-26-3C873A?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?style=flat-square)
[![License](https://img.shields.io/badge/license-MIT-0F172A?style=flat-square)](LICENSE)

</div>

Coding agents solve problems, but most of what they learn disappears when the task ends. Harness Learning System explores how Pi can turn experience into durable, reusable lessons without allowing a single run to silently rewrite future behavior.

> [!IMPORTANT]
> This is an early research implementation, not an installable product. The Pi extension currently reports runtime health only. It does not capture lessons, change agent behavior, or apply learning effects.

## Why this exists

Persistent learning creates a trust problem. A useful observation might deserve to become a reusable rule, while a plausible but incorrect one could quietly degrade every task that follows.

Harness Learning System separates those two concerns. The agent can collect evidence and propose a lesson, but adoption is a governed decision. Every lesson is intended to carry its evidence, scope, expected effect, and conditions for revision or retirement, so learning remains inspectable and reversible.

## The approach

The system is being designed around a deliberate lifecycle:

1. **Observe:** capture an outcome and the evidence behind it.
2. **Propose:** turn repeated or significant evidence into a scoped learning candidate.
3. **Validate:** test whether the candidate is correct, useful, and safe to reuse.
4. **Adopt:** let a human approve the resulting behavior change.
5. **Reconsider:** measure the effect, then retain, revise, or retire the lesson.

Execution stays independent from this lifecycle. If the learning system is unavailable, inconsistent, or incomplete, Pi must remain usable and no learning effect should be applied.

## What exists today

The repository currently provides the safety and determinism foundation for that model:

- An intentionally inert Pi extension with fail-closed Node.js and SQLite capability checks.
- Closed, versioned TypeScript types and runtime schemas for learning records.
- Path-hardened private files, a strict SQLite connection policy, and atomic recovery primitives.
- Canonical JSON, deterministic binary framing, projection envelopes, and record checksums.
- Independent checksum vectors, adversarial boundary tests, and isolated-profile smoke tests.

The durable repository, generation switching, conflict handling, governance interface, effect application, and real-profile installation are still under development.

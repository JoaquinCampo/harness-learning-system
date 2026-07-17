<div align="center">

# Harness Learning System

**A governed learning control plane for Pi**

[![CI](https://github.com/joaquincampo/harness-learning-system/actions/workflows/ci.yml/badge.svg)](https://github.com/joaquincampo/harness-learning-system/actions/workflows/ci.yml)
![Status](https://img.shields.io/badge/status-experimental-F59E0B?style=flat-square)
![Node](https://img.shields.io/badge/Node.js-26-3C873A?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?style=flat-square)
[![License](https://img.shields.io/badge/license-MIT-0F172A?style=flat-square)](LICENSE)

</div>

AI coding harnesses can finish a task and still pay the same learning cost next time. Harness Learning System explores how Pi can turn experience into durable competence without letting runtime evidence silently rewrite future behavior.

> [!IMPORTANT]
> This is an early research implementation, not an installable product. The checked-in Pi extension is intentionally inert: it reports runtime health but cannot capture learning, alter behavior, or apply effects.

## The model

Execution and learning are separate loops. The execution loop completes the current task. The evolution loop decides whether an outcome contains a reusable lesson, validates it, and gives a human control over adoption.

```mermaid
flowchart LR
    subgraph E[Execution loop]
        T[Task] --> A[Action] --> O[Outcome]
    end

    subgraph L[Evolution loop]
        X[Experience] --> H[Hypothesis] --> V[Validation]
        V --> K[Validated lesson] --> G[Governed adoption]
        G --> M[Measured result]
        M -->|retain| K
        M -->|revise or retire| H
    end

    O --> X
    G -. approved influence .-> A

    classDef execution fill:#eef2ff,stroke:#6366f1,color:#1e1b4b
    classDef learning fill:#ecfdf5,stroke:#10b981,color:#064e3b
    classDef governance fill:#fff7ed,stroke:#f97316,color:#7c2d12
    class T,A,O execution
    class X,H,V,K,M learning
    class G governance
```

A lesson carries its evidence, scope, expected behavior change, and reconsideration conditions. Authority grows only with stronger evidence, narrower scope, reversibility, and acceptable risk.

## What exists today

The repository contains the safety and determinism foundation for that model:

- An inert Pi extension with fail-closed Node and SQLite capability checks.
- Closed, versioned TypeScript types and runtime schemas for learning records.
- Path-hardened private files, SQLite connection policy, and atomic recovery primitives.
- Canonical JSON, deterministic binary framing, projection envelopes, and record checksums.
- Independent checksum vectors, adversarial boundary tests, and isolated memory checks.

The durable repository, generation switching, conflict handling, governance interface, effect application, and real-profile installation are still under development.

## Design principles

1. **Evidence is not authority.** An observation can propose a lesson, but it cannot change the harness by itself.
2. **Learning stays reversible.** Adoption, revision, contradiction, and retirement are explicit lifecycle decisions.
3. **Bytes are deterministic.** Canonical payloads and checksums make persisted meaning reviewable and reproducible.
4. **Failure is contained.** Learning infrastructure must never make Pi unusable.
5. **Boundaries are honest.** The current filesystem model protects private local state from accidents and common races, not from a hostile same-user process.

## Explore the code

```text
src/
├── core/          Closed record types, schemas, and canonical JSON
├── environment/   Runtime capability gates
├── extension/     Intentionally inert Pi integration
└── store/         Private files, SQLite policy, framing, checksums, recovery

tests/
├── integration/   Extension loading and containment
├── smoke/         Isolated profile and package checks
├── unit/          Security, determinism, and boundary coverage
└── vectors/       Independent checksum reference implementation
```

## Development

Requires Node.js 26.

```bash
npm ci
npm test
npm run verify
```

`npm test` builds the package and runs the unit and integration suites. `npm run verify` adds formatting, linting, type checks, package auditing, and an isolated-profile smoke test.

## Contributing

The architecture is intentionally conservative because this system governs future agent behavior. Issues and focused pull requests are welcome, especially around threat modeling, deterministic storage, lifecycle design, and evaluation. Please avoid presenting the current extension as production-ready.

## License

MIT © 2026 Joaquin Campo

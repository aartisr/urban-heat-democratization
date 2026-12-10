# Architecture audit — 2026-12-10

## Result

The repository now has a single, fail-closed release contract for every
catalog city. City identity, jurisdiction, boundary, thermal evidence, map
layers, independent-sensor review, scoped spectral review, runtime capability
advertising, and deployment assets are validated through shared contracts.
No city-specific branch was added to the shared runtime path.

The audit also repaired three stale checksum-bound artifacts:

- Bengaluru independent-sensor review dossier and reviewer packet.
- London independent-sensor review dossier and reviewer packet.
- Bengaluru temporal-replication plan's primary-promotion checksum.

These repairs changed metadata integrity only. They did not promote new
scientific outputs, alter layer geometry, or convert review-only evidence into
citywide production evidence.

## Architectural guarantees

- Runtime onboarding uses a single-flight, fingerprinted cache; deep geometry
  validation remains available as an explicit CI/research operation.
- Scoped spectral preflight has a bounded fast path and an explicit deep path.
- Every active manifest path is resolved inside its registered city root.
- Review-only layers remain visibly scoped and cannot silently become bundled
  citywide capabilities.
- Deployment asset validation checks include-file size, catalog coverage,
  checksums, and staged PWA assets before deployment.
- Independent-sensor and replication artifacts are checksum-bound; stale
  evidence is invalid rather than silently accepted.
- Relative and absolute repository roots are normalized at contract boundaries.

## Verified checks

- 9 canonical cities and 16 aliases pass catalog validation.
- All 9 catalog release states pass the shared release-state validator.
- Deployment asset validation passes for all 6 bundled cities.
- Bengaluru replication, independent-sensor review, and reviewer packet pass.
- London independent-sensor review and reviewer packet pass.
- Architecture, release, artifact, middleware, and scoped-preflight tests pass.

## Explicit exceptions that remain

- New York City, Chicago, Los Angeles, and Houston are valid legacy
  thermal-only releases. Their manifests intentionally do not advertise
  spectral or Action Readiness capability and warn that thermal promotion
  should be modernized with a checksum-bound record.
- London and Tokyo are valid scoped-review releases. Their candidate layers
  are usable for review but are not citywide production claims.
- Tokyo does not yet have promoted thermal evidence in its onboarding contract;
  its independent-sensor comparison is intentionally insufficient and remains
  non-promoted.
- Bengaluru is fully released, but its independent-sensor and replication
  artifacts remain evidence/review records; they do not promote additional
  layers.

These are product and evidence states, not hidden failures. The UI and API
must preserve these distinctions rather than showing a generic success state.

## Follow-up work

1. Re-run thermal promotion for the four legacy thermal-only cities if modern
   checksum-bound thermal provenance is required.
2. Complete Tokyo's thermal acquisition/promotion and the accountable review
   gates before changing its release stage.
3. Keep `make quality` in CI and treat any checksum, manifest, or release-state
   failure as a deployment blocker.

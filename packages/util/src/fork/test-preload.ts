// fork_change - new file
//
// The one test preload every package's bunfig points at.
//
// Three fork behaviours are on by default in a real run and must be off in tests:
//
//   - The provider lock removes every provider but Genix from the provider map,
//     so upstream's provider pipeline tests would see an empty catalogue.
//   - The managed key file is read from a fixed system path, so a developer or
//     CI host that has actually been provisioned would leak a live credential
//     into test expectations.
//   - Push notifications refuse Anomaly's relays (./relays.ts), and upstream's push
//     tests register phones on that relay's URL (they never reach it).
//
// v1 only needed this in `packages/core` and `packages/opencode`. v2 spreads the
// same pipeline across core, server, cli, tui and app, so this lives in one
// module rather than as a copy per package — a copy that drifts is a test suite
// that silently starts exercising the lock.
//
// Tests that need a key file (key-file, key-seal) override GENIXCODE_FORK_KEY_FILE
// with a temp path of their own.
//
// The CLI updater is off by default too, but it is gated on a build-time
// `define` rather than the environment, so it cannot be switched here — see
// packages/cli/src/fork/policy.ts and packages/cli/test/fork-run.ts.

process.env.GENIXCODE_FORK_DISABLE_PROVIDER_LOCK = "1"
process.env.GENIXCODE_FORK_KEY_FILE = "/nonexistent/fork-test/kilo.key"
process.env.GENIXCODE_FORK_ALLOW_UPSTREAM_PUSH_RELAYS = "1"

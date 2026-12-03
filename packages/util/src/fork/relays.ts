// fork_change - new file
//
// Third-party relays upstream v2.4 reaches by default, and this fork doesn't. See FORK.md § Remote access is off.
//
// - Push notifications: upstream accepts a phone's callback URL on Anomaly's own relays
//   (`PushList.relays` in packages/core/src/push/list.ts) and posts every notification there. This fork accepts
//   only relays the server's operator names in OPENCODE_EXPERIMENTAL_PUSH_RELAYS.
// - Machines: upstream binds the home's Iroh endpoint on n0's public relays and address lookup
//   (packages/core/src/machine/iroh.ts). This fork never does, so machines connect over WebSockets only, to URLs
//   the user gave.
//
// The push switch exists for upstream's own tests, whose fixtures post to Anomaly's relay URL (without reaching it):
// packages/util/src/fork/test-preload.ts turns it on, the same way it turns the provider lock off. The fork's tests
// turn it back off to pin the refusal.

/** Whether a phone may register a callback on upstream's default push relays. Off unless the test override is set. */
export function upstreamPushRelaysAllowed(): boolean {
  return process.env.GENIXCODE_FORK_ALLOW_UPSTREAM_PUSH_RELAYS === "1"
}

/** Whether the machines feature may bind on n0's public Iroh relays. Never, in this fork. */
export function publicIrohRelaysAllowed(): boolean {
  return false
}

# Online snapshot performance

The bundled PeerJS 1.5.5 BinaryPack codec recursively walks every property in an
ordinary snapshot and every object in a 25-second replay. Profiling the actual
bundle found a large synchronous stall at replay transfer, in addition to its
per-snapshot work. This is main-thread codec work, independently measurable
without transport latency; it does not establish every reported two-FPS cause.

Online protocol v10 keeps PeerJS reliable ordering, chunking, identity assignment,
input edges and per-peer two-snapshot ACK windows. It carries each snapshot as one
native UTF-8 JSON byte buffer rather than a BinaryPack object tree. A host caches
that buffer across recipients, encodes only when sending and retains the existing
latest-pending-state behavior. The app opts into deferred decoding: guest packet
callbacks keep the bytes opaque until a render frame consumes the newest state.
One-time replay data survives coalescing. Full time remains immediate. Malformed
UTF-8/JSON, mismatched headers and oversized payloads are refused.

The local test page runs two actual Game renderers and OnlineSession state/input
paths over real local RTCPeerConnection data channels. It uses the bundled codec
and a test-only connection/chunking wrapper with in-page signaling, without public
matchmaking, accounts or a backend. Both clients share one physical Mac/event loop;
these measurements are not evidence of two physical devices, weaker mobile CPU,
public queue connectivity or an authenticated match. A narrow guest canvas tests
layout only. The fixture reports work times, display intervals and codec time
separately instead of changing or hiding a frame counter.

No football simulation, account authority, progress, reward or receipt rules are
changed. The production game and older engine archives remain the baseline for
physics; the new wire helper has no simulation state or clock.

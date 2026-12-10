// REQ-004 (ADV-008): run the flightdeck mod's button-coverage check in the hooks suite, so
// `node --test tests/hooks/*.test.mjs` fails when a keyed Button in the parity goldens is pressed by no test.
import '../../core/extras/claude/mods/adlc-flightdeck/tests/golden/buttons.test.mjs'

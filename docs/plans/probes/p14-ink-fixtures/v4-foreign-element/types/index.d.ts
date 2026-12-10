// P14 v4 fixture's state contract.
export type P14Attempt = string | null

declare module 'claude-code' {
  interface PluginState {
    'p14-v4-foreign-element': { attempt: P14Attempt }
  }
}

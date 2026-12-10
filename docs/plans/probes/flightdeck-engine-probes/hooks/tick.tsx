// P11: a surface module that ticks on its own frame clock. The band's hooks
// module draws it once; every advance after that is this module's alone, so a
// counter that moves while the band's render count stands still means the
// band need not redraw to animate.
//
// `failAt` (a number) makes the module throw from its drawing once its counter
// reaches it: the `p11-fault` fixture, to see what reaches `ui.fault`.
import type { ClientModule } from 'claude-code'

type Props = { label: string; failAt: number | null }
type Ref = { ticks: number; calls: number }
type State = { ref: Ref }

const Tick: ClientModule<Props, State> = (props, surface) => {
  const { Text } = surface.elements
  const ref = surface.state?.ref ?? { ticks: 0, calls: 0 }
  ref.calls += 1

  // Started once, while there is no state yet (ClientSurface.every).
  if (surface.state === undefined) {
    surface.setState({ ref })
    surface.every(1000, () => {
      ref.ticks += 1
      surface.setState({ ref })
    })
  }

  if (props.failAt !== null && ref.ticks >= props.failAt) {
    throw new Error(`p11 tick module threw on purpose at tick ${ref.ticks}`)
  }

  return (
    <Text>
      {props.label} tick {ref.ticks} (module calls {ref.calls})
    </Text>
  )
}

export default Tick

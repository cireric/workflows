import * as plugin from '../index.js'

export const todo = (content, status) => ({ content, status })
export const SINGLE_ACTIVE_DESCRIPTION = 'While work remains, keep exactly one todo `in_progress`. '
export const PARALLEL_DESCRIPTION = 'While work remains, keep the todos being worked on `in_progress`, several only when work runs in parallel. '

export function toolStepWith(description) {
  return { declarations: [{ name: 'todo_write', description }] }
}

export function contextWith(session, description = SINGLE_ACTIVE_DESCRIPTION) {
  return { agent: { session }, scope: {}, toolStep: toolStepWith(description) }
}

export const inboxSpliced = message => ({
  type: 'agent/inbox/spliced',
  data: { target: 'next-step', start: 0, inserted: [message] },
})

// Legacy behavior tests call mount() without config and need gate/guard exercised.
export async function mount(config = { audit: true, guard: true }, options = {}) {
  const cells = new Map()
  const handlers = new Map()
  const sections = new Map()
  const contexts = new Map()
  const warnings = []
  const disposers = []
  const eventLog = new Map()
  let definition
  let projectionRegistered = false

  const stateOf = (session) => {
    if (!cells.has(session)) cells.set(session, definition.init())
    return cells.get(session)
  }

  const ctx = {
    logger: { warn: (...args) => warnings.push(args.join(' ')) },
    tools: options.tools ?? { get: (name) => name === 'todo_write'
      ? { name, description: options.description ?? SINGLE_ACTIVE_DESCRIPTION }
      : undefined },
    sessionProjections: {
      register: async (def) => {
        definition = def
        projectionRegistered = true
        disposers.push(() => { projectionRegistered = false })
        return { stateOf, dispose: async () => { projectionRegistered = false } }
      },
    },
    systemPrompt: {
      getContextOrder: () => 100,
      getSectionOrder: () => 2400,
      context: (def) => {
        contexts.set(def.name, def)
        const off = () => contexts.delete(def.name)
        disposers.push(off)
        return off
      },
      section: (def) => {
        sections.set(def.name, def)
        const off = () => sections.delete(def.name)
        disposers.push(off)
        return off
      },
    },
    on: (name, handler) => {
      handlers.set(name, handler)
      const off = () => handlers.delete(name)
      disposers.push(off)
      return off
    },
  }

  await plugin.apply(ctx, config)

  const drive = (session, event) => {
    cells.set(session, definition.apply(stateOf(session), event))
    if (!eventLog.has(session)) eventLog.set(session, [])
    eventLog.get(session).push(event)
  }
  const eventsOf = session => eventLog.get(session) ?? []
  const attempt = async (session, todos, options = {}) => {
    const preExecute = handlers.get('tools/pre-execute')
    let nextCalls = 0
    const agent = { session }
    const name = options.name ?? 'todo_write'
    const description = options.description ?? SINGLE_ACTIVE_DESCRIPTION
    const exec = { name, arguments: { todos }, agent }
    if (options.definition !== null) {
      exec.definition = options.definition ?? { name, description }
    }
    if (options.toolStep !== null) {
      exec.toolStep = options.toolStep ?? toolStepWith(description)
    }
    const next = async () => {
      nextCalls += 1
      drive(session, { type: 'todo/write', data: { todos } })
      return { kind: 'allow' }
    }
    const decision = preExecute === undefined
      ? await next()
      : await preExecute(exec, next)
    return { decision, nextCalls }
  }
  const dispose = () => {
    for (const off of disposers.splice(0).reverse()) off()
  }

  return {
    definition,
    stateOf,
    drive,
    eventsOf,
    attempt,
    dispose,
    warnings,
    handlers,
    sections,
    contexts,
    projectionRegistered: () => projectionRegistered,
  }
}

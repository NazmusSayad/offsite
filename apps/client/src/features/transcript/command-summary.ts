import type { Item } from '@offsite/core/items'

type Command = Extract<Item, { kind: 'command' }>

export function commandSummary(command: string) {
  const wrapped =
    /^(?:\S*\/)?(?:bash|zsh|sh|fish) -(?:l?c|cl) (?:'((?:[^']|'\\''|'"'"')*)'|"([^"]*)")$/s.exec(
      command
    )
  return (
    wrapped?.[1]?.replaceAll(/'\\''|'"'"'/g, "'") ?? wrapped?.[2] ?? command
  )
}

export function commandLabel(item: Command) {
  const actions = item.actions ?? []
  if (actions.length > 0) {
    if (actions.every((action) => action.type === 'read')) {
      return {
        title: 'Read',
        detail: actions.map((action) => action.name).join(', '),
      }
    }
    if (actions.every((action) => action.type === 'search')) {
      const queries = actions
        .map((action) => action.query ?? action.path)
        .filter(Boolean)
      return {
        title: 'Search',
        detail: queries.join(', ') || commandSummary(item.command),
      }
    }
    if (actions.every((action) => action.type === 'listFiles')) {
      const paths = actions.map((action) => action.path).filter(Boolean)
      return {
        title: 'List files',
        detail: paths.join(', ') || commandSummary(item.command),
      }
    }
  }
  return { title: 'Shell', detail: commandSummary(item.command) }
}

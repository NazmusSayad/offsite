import type { Prompt } from '@offsite/core/items'
import { skills } from './accounts.ts'
import type { AppServer } from './app-server.ts'
import { imageInputs } from './items.ts'
import type { UserInput } from './types.ts'

export async function turnInput(
  run: { server: AppServer; cwd: string; sessionId: string },
  prompt: Prompt
): Promise<UserInput[]> {
  const match = /^\/(\S+)\s*([\s\S]*)$/.exec(prompt.text)
  const skill =
    match === null
      ? undefined
      : (await skills(run.server, run.cwd)).find(
          (item) => item.name === match[1]
        )
  const text = skill === undefined || match === null ? prompt.text : match[2]
  return [
    ...(skill === undefined
      ? []
      : [{ type: 'skill' as const, name: skill.name, path: skill.path }]),
    ...(text === ''
      ? []
      : [{ type: 'text' as const, text, text_elements: [] as [] }]),
    ...(await imageInputs(run.sessionId, prompt.images)),
  ]
}

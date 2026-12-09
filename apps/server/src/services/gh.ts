import { execFile } from 'node:child_process'
import { promisify, stripVTControlCharacters } from 'node:util'
import { gitError } from './git.ts'

const run = promisify(execFile)
const ENV_LIFETIME = 60_000
const envs = new Map<string, { at: number; env: Promise<NodeJS.ProcessEnv> }>()

export async function gh(cwd: string, args: string[], timeout = 0) {
  try {
    return (
      await run('gh', args, {
        cwd,
        env: {
          ...(await projectEnv(cwd)),
          GH_PROMPT_DISABLED: '1',
          NO_COLOR: '1',
        },
        maxBuffer: 64 * 1024 * 1024,
        timeout,
      })
    ).stdout
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new Error(
        'GitHub CLI (gh) is not installed. Install it and run gh auth login.',
        { cause: error }
      )
    }
    throw gitError(error)
  }
}

function projectEnv(cwd: string) {
  const cached = envs.get(cwd)
  if (cached !== undefined && Date.now() - cached.at < ENV_LIFETIME) {
    return cached.env
  }
  const env = direnv(cwd)
  envs.set(cwd, { at: Date.now(), env })
  env.catch(() => {
    if (envs.get(cwd)?.env === env) {
      envs.delete(cwd)
    }
  })
  return env
}

async function direnv(cwd: string) {
  let output
  try {
    output = await run('direnv', ['export', 'json'], {
      cwd,
      env: { ...process.env, DIRENV_LOG_FORMAT: '' },
    })
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return process.env
    }
    const stderr =
      error instanceof Error && 'stderr' in error
        ? stripVTControlCharacters(String(error.stderr)).trim()
        : ''
    throw new Error(stderr === '' ? String(error) : stderr, { cause: error })
  }
  const env = { ...process.env }
  if (output.stdout.trim() === '') {
    return env
  }
  const changes: Record<string, string | null> = JSON.parse(output.stdout)
  for (const name of Object.keys(changes)) {
    const value = changes[name]
    if (value === null) {
      delete env[name]
    } else {
      env[name] = value
    }
  }
  return env
}

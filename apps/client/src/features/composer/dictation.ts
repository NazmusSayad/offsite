import { useEffect, useRef, useState } from 'react'
import { useHotkeys } from 'react-hotkeys-hook'
import { call } from '@/api/connection'
import { readBase64 } from '@/api/upload'
import { logger } from '@/lib/log'
import { getState, useStore } from '@/lib/store'
import { errorMessage, touch } from '@/lib/utils'
import {
  composerCaret,
  focusedComposer,
  hasComposer,
  moveComposerCaret,
} from './composer-input'
import { editDraft, getDraft } from './drafts'

const log = logger.withTag('dictation')

export type ActiveDictation = Exclude<DictationState, { kind: 'idle' }>

type DictationState =
  | { kind: 'idle' }
  | {
      kind: 'recording'
      started: number
      analyser: AnalyserNode
      stream: MediaStream
    }
  | { kind: 'paused' }
  | { kind: 'transcribing' }
  | {
      kind: 'failed'
      label: string
      title: string
      detail: string | null
      action: 'retry' | 'restart' | null
    }

type Microphone = {
  context: AudioContext
  analyser: AnalyserNode
  destination: MediaStreamAudioDestinationNode
  source: MediaStreamAudioSourceNode | null
}

export type Dictation = ReturnType<typeof useDictation>

export function useDictation(draft: string, main: boolean) {
  const [state, setState] = useState<DictationState>({ kind: 'idle' })
  const recorder = useRef<MediaRecorder | null>(null)
  const microphone = useRef<Microphone | null>(null)
  const recording = useRef<{
    machine: string
    key: string
    audio: string
  } | null>(null)
  const attempt = useRef(0)

  const selection = useStore((store) => store.selection)
  const escapable = state.kind === 'recording' || state.kind === 'failed'

  useEffect(
    () => () => {
      const media = recorder.current
      recorder.current = null
      media?.stop()
      setState((current) =>
        current.kind === 'transcribing' ? current : { kind: 'idle' }
      )
    },
    [selection?.machine, selection?.projectId, selection?.sessionId]
  )

  useEffect(() => {
    if (!escapable) {
      return
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.isComposing) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      const media = recorder.current
      if (media !== null) {
        media.stop()
        return
      }
      recording.current = null
      setState({ kind: 'idle' })
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [escapable])

  const recordingStream = state.kind === 'recording' ? state.stream : null

  useEffect(() => {
    if (recordingStream === null) {
      return
    }
    function pause() {
      const media = recorder.current
      if (media?.state !== 'recording' || microphone.current === null) {
        return
      }
      media.pause()
      disconnect(microphone.current)
      setState({ kind: 'paused' })
    }
    function onVisibility() {
      if (document.visibilityState === 'hidden' && touch.matches) {
        pause()
      }
    }
    let lock: WakeLockSentinel | null = null
    let active = true
    async function keepScreenOn() {
      if (document.visibilityState !== 'visible') {
        return
      }
      try {
        const next = await navigator.wakeLock.request('screen')
        if (!active) {
          void next.release()
          return
        }
        lock = next
      } catch (error) {
        log.warn("The screen can't be kept on", errorMessage(error))
      }
    }
    void keepScreenOn()
    const tracks = recordingStream.getAudioTracks()
    for (const track of tracks) {
      track.addEventListener('mute', pause)
      track.addEventListener('ended', pause)
    }
    document.addEventListener('visibilitychange', onVisibility)
    document.addEventListener('visibilitychange', keepScreenOn)
    return () => {
      active = false
      void lock?.release()
      for (const track of tracks) {
        track.removeEventListener('mute', pause)
        track.removeEventListener('ended', pause)
      }
      document.removeEventListener('visibilitychange', onVisibility)
      document.removeEventListener('visibilitychange', keepScreenOn)
    }
  }, [recordingStream])

  function fail(
    label: string,
    title: string,
    detail: string | null,
    action: 'retry' | 'restart' | null
  ) {
    log.warn(title, detail)
    setState({ kind: 'failed', label, title, detail, action })
  }

  async function start() {
    recording.current = null
    if (!window.isSecureContext) {
      fail(
        'Needs https',
        'Dictation needs a secure connection',
        'Open offsite over https or localhost to use the microphone',
        null
      )
      return
    }
    const thread = getState().selection
    if (thread === null) {
      fail(
        'No thread',
        'No thread is open',
        'Open a thread to dictate into it',
        null
      )
      return
    }
    const machine = dictationMachine()
    if (machine === undefined) {
      fail(
        'No machine',
        'No machine is online',
        'Dictation is transcribed by OiPer on a connected machine',
        'restart'
      )
      return
    }
    if (!(await call(machine.id, 'dictation.ping', undefined))) {
      fail(
        'OiPer is off',
        `OiPer isn't running on ${machine.name}`,
        'Open the OiPer app on that machine, then try again',
        'restart'
      )
      return
    }
    if (!MediaRecorder.isTypeSupported('audio/webm')) {
      fail(
        'No WebM',
        "This browser can't record WebM audio",
        'Dictation needs a browser that records WebM, such as Chrome, Edge or Firefox',
        'restart'
      )
      return
    }
    const stream = await openMicrophone()
    if (stream === null) {
      return
    }
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 1024
    const session: Microphone = {
      context,
      analyser,
      destination: context.createMediaStreamDestination(),
      source: null,
    }
    connect(session, stream)
    microphone.current = session
    const media = new MediaRecorder(session.destination.stream, {
      mimeType: 'audio/webm',
      audioBitsPerSecond: 32_000,
    })
    const chunks: Blob[] = []
    const started = Date.now()
    media.addEventListener('dataavailable', (event) => chunks.push(event.data))
    media.addEventListener('stop', async () => {
      disconnect(session)
      void context.close()
      if (microphone.current === session) {
        microphone.current = null
      }
      if (recorder.current !== media) {
        return
      }
      recorder.current = null
      const current = attempt.current
      setState({ kind: 'transcribing' })
      const blob = new Blob(chunks, { type: media.mimeType })
      let audio: string
      try {
        if (blob.size === 0) {
          throw new Error('The recording has no audio')
        }
        audio = await readBase64(blob)
      } catch (error) {
        if (attempt.current === current) {
          fail(
            'Bad audio',
            "The recording couldn't be read",
            errorMessage(error),
            'restart'
          )
        }
        return
      }
      if (attempt.current !== current) {
        return
      }
      recording.current = { machine: machine.id, key: draft, audio }
      await transcribe()
    })
    media.start()
    recorder.current = media
    setState({ kind: 'recording', started, analyser, stream })
  }

  async function resume() {
    const media = recorder.current
    const session = microphone.current
    if (media?.state !== 'paused' || session === null) {
      throw new Error('No paused recording to resume')
    }
    const resumed = session.context.resume()
    const stream = await openMicrophone()
    if (stream === null) {
      return
    }
    if (recorder.current !== media) {
      for (const track of stream.getTracks()) {
        track.stop()
      }
      return
    }
    await resumed
    connect(session, stream)
    media.resume()
    setState({
      kind: 'recording',
      started: Date.now(),
      analyser: session.analyser,
      stream,
    })
  }

  async function openMicrophone() {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        fail(
          'Mic blocked',
          'Microphone access is blocked',
          'Allow the microphone for this site in your browser settings, then try again',
          'restart'
        )
        return null
      }
      if (error instanceof DOMException && error.name === 'NotFoundError') {
        fail(
          'No mic',
          'No microphone found',
          'Connect a microphone, then try again',
          'restart'
        )
        return null
      }
      if (error instanceof DOMException && error.name === 'NotReadableError') {
        fail(
          'Mic busy',
          'The microphone is unavailable',
          'Another app may be using it, or the system blocked it',
          'restart'
        )
        return null
      }
      fail(
        'Mic failed',
        "The microphone couldn't start",
        errorMessage(error),
        'restart'
      )
      return null
    }
  }

  async function transcribe() {
    const saved = recording.current
    if (saved === null) {
      throw new Error('No recording is saved to transcribe')
    }
    const current = attempt.current
    setState({ kind: 'transcribing' })
    let text: string
    try {
      text = await call(saved.machine, 'dictation.transcribe', {
        audio: saved.audio,
      })
    } catch (error) {
      if (attempt.current === current) {
        fail(
          'Failed',
          "OiPer couldn't transcribe the recording",
          errorMessage(error),
          'retry'
        )
      }
      return
    }
    if (attempt.current !== current) {
      return
    }
    if (text.trim() === '') {
      fail(
        'No speech',
        'No speech was heard',
        'OiPer returned no text for this recording',
        'restart'
      )
      return
    }
    try {
      insert(text.trim(), saved.key)
    } catch (error) {
      fail(
        'Not added',
        "The transcript couldn't be added",
        errorMessage(error),
        'retry'
      )
      return
    }
    recording.current = null
    setState({ kind: 'idle' })
  }

  async function toggle() {
    if (state.kind === 'transcribing') {
      return
    }
    if (state.kind === 'recording') {
      recorder.current?.stop()
      return
    }
    try {
      await (recorder.current?.state === 'paused' ? resume() : start())
    } catch (error) {
      fail('Failed', "Dictation couldn't start", errorMessage(error), 'restart')
    }
  }

  function cancel() {
    attempt.current += 1
    const media = recorder.current
    recorder.current = null
    media?.stop()
    recording.current = null
    setState({ kind: 'idle' })
  }

  useHotkeys(
    'mod+shift+d',
    () => {
      const focused = focusedComposer()
      if (focused === null ? main : focused === draft) {
        void toggle()
      }
    },
    {
      enableOnFormTags: true,
      enableOnContentEditable: true,
      preventDefault: true,
    }
  )

  return {
    state,
    toggle,
    cancel,
    retry: () => void transcribe(),
  }
}

function dictationMachine() {
  const state = getState()
  const online = state.machines.filter((machine) => machine.status === 'online')
  return (
    online.find((machine) => machine.id === state.selection?.machine) ??
    online.at(0)
  )
}

function insert(value: string, key: string) {
  if (!hasComposer(key)) {
    editDraft(key, (current) => ({
      ...current,
      text: `${current.text}${/(^|\s)$/.test(current.text) ? '' : ' '}${value} `,
    }))
    return
  }
  const at = composerCaret(key)
  const text = getDraft(key).text
  const before = /(^|\s)$/.test(text.slice(0, at)) ? '' : ' '
  const after = /^\s/.test(text.slice(at)) ? '' : ' '
  const inserted = `${before}${value}${after}`
  const position = at + inserted.length
  editDraft(key, (current) => ({
    ...current,
    text: `${current.text.slice(0, at)}${inserted}${current.text.slice(at)}`,
  }))
  requestAnimationFrame(() => moveComposerCaret(key, position, !touch.matches))
}

function connect(session: Microphone, stream: MediaStream) {
  const source = session.context.createMediaStreamSource(stream)
  source.connect(session.analyser)
  source.connect(session.destination)
  session.source = source
}

function disconnect(session: Microphone) {
  if (session.source === null) {
    return
  }
  session.source.disconnect()
  for (const track of session.source.mediaStream.getTracks()) {
    track.stop()
  }
  session.source = null
}

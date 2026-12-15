/** Server-only providers for recorded speech transcription. */

export interface TranscriptionInput {
  /** Signed URL or bytes of the recorded audio (m4a). */
  audioUrl?: string;
  bytes?: Uint8Array;
  mimeType?: string;
  /** Optional language hint (e.g. 'hi', 'en'); providers may ignore it. */
  languageHint?: string | null;
}

export interface TranscriptionResult {
  available: boolean;
  /** Present only when `available` is true. Preserves the spoken language. */
  text?: string;
  /** Detected language when the provider reports it. Never translated. */
  language?: string | null;
  /** true => a mock/demo provider produced this (label it in the UI). */
  simulated: boolean;
  provider: string;
}

export interface TranscriptionProvider {
  readonly name: string;
  transcribeAudio(input: TranscriptionInput): Promise<TranscriptionResult>;
}

/** No provider configured. Honest "unavailable" — never a fake transcript. */
class NoTranscriptionProvider implements TranscriptionProvider {
  readonly name = 'none';
  async transcribeAudio(): Promise<TranscriptionResult> {
    return { available: false, simulated: false, provider: 'none' };
  }
}

class OpenAiTranscriptionProvider implements TranscriptionProvider {
  private readonly maxBytes = 3_500_000;
  constructor(
    readonly name: string,
    private readonly endpoint: string,
    private readonly keyEnv: string,
    private readonly defaultModel: string,
  ) {}

  async transcribeAudio(input: TranscriptionInput): Promise<TranscriptionResult> {
    const unavailable = { available: false, simulated: false, provider: this.name };
    const apiKey = process.env.TRANSCRIBE_API_KEY || process.env[this.keyEnv];
    if (!apiKey) return unavailable;
    let bytes = input.bytes;
    if (!bytes && input.audioUrl) {
      const source = await fetch(input.audioUrl, { signal: AbortSignal.timeout(10_000) });
      if (!source.ok || Number(source.headers.get('content-length')) > this.maxBytes) return unavailable;
      bytes = new Uint8Array(await source.arrayBuffer());
    }
    if (!bytes?.byteLength || bytes.byteLength > this.maxBytes) return unavailable;
    const form = new FormData();
    form.set('file', new Blob([Uint8Array.from(bytes)], { type: 'audio/mp4' }), 'recording.m4a');
    form.set('model', process.env.TRANSCRIBE_MODEL || this.defaultModel);
    form.set('prompt', 'Indian coal mine field report. Transcribe spoken Hindi and English, including mixed Hindi-English. Preserve the original language and technical terms such as conveyor, methane, interlock, highwall, roof bolt, sparking and haulage.');
    if (input.languageHint === 'hi' || input.languageHint === 'en') form.set('language', input.languageHint);
    const response = await fetch(this.endpoint, {
      method: 'POST', headers: { Authorization: 'Bearer ' + apiKey }, body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) return unavailable;
    const result = await response.json() as { text?: unknown };
    const text = typeof result.text === 'string' ? result.text.trim() : '';
    return text ? { ...unavailable, available: true, text } : unavailable;
  }
}

let singleton: TranscriptionProvider | null = null;

export function getTranscriptionProvider(): TranscriptionProvider {
  if (singleton) return singleton;
  const provider = (process.env.TRANSCRIBE_PROVIDER ?? 'none').toLowerCase();
  switch (provider) {
    case 'openai':
      singleton = new OpenAiTranscriptionProvider('openai', 'https://api.openai.com/v1/audio/transcriptions', 'OPENAI_API_KEY', 'gpt-4o-mini-transcribe');
      return singleton;
    case 'groq':
      // Whisper large-v3-turbo: same multilingual model family (Hindi, English, Hinglish), much faster.
      singleton = new OpenAiTranscriptionProvider('groq', 'https://api.groq.com/openai/v1/audio/transcriptions', 'GROQ_API_KEY', 'whisper-large-v3-turbo');
      return singleton;
    case 'none':
    default:
      singleton = new NoTranscriptionProvider();
      return singleton;
  }
}

/** For tests. */
export function __resetTranscriptionProvider(): void {
  singleton = null;
}

/** Keep the stage and native explanation together across Expo promise boundaries. */
export class RecognitionPipelineError extends Error {
  readonly stage: string;
  readonly cause: unknown;
  constructor(stage: string, cause: unknown) {
    const detail =
      cause instanceof Error
        ? cause.message
        : typeof cause === 'object' && cause && 'message' in cause
          ? String(cause.message)
          : String(cause);
    super(`Scanner [${stage}] : ${detail}`);
    this.name = 'RecognitionPipelineError';
    this.stage = stage;
    this.cause = cause;
  }
}
export async function atRecognitionStage<T>(
  stage: string,
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof RecognitionPipelineError) throw error;
    throw new RecognitionPipelineError(stage, error);
  }
}

export interface ILogger {
  info(message: string, metadata?: Record<string, unknown>): void;
  error(message: string, metadata?: Record<string, unknown>): void;
  child(metadata: Record<string, unknown>): ILogger;
}

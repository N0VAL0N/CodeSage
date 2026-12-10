export interface IdeStatus {
  isReady: boolean;
  isRunning: boolean;
  error: string | null;
}

export interface CommandResult {
  exitCode: number;
  output: string;
}
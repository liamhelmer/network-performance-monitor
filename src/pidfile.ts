import * as fs from 'fs';
import * as path from 'path';
import { config } from './config';

export class PidFile {
  private pidPath: string;

  constructor() {
    this.ensureDirectoryExists();
    this.pidPath = path.join(config.pid.directory, config.pid.filename);
  }

  private ensureDirectoryExists(): void {
    if (!fs.existsSync(config.pid.directory)) {
      fs.mkdirSync(config.pid.directory, { recursive: true });
    }
  }

  write(): void {
    const pid = process.pid;
    fs.writeFileSync(this.pidPath, pid.toString());
  }

  read(): number | null {
    try {
      const pidStr = fs.readFileSync(this.pidPath, 'utf-8');
      return parseInt(pidStr, 10);
    } catch (error) {
      return null;
    }
  }

  remove(): void {
    try {
      fs.unlinkSync(this.pidPath);
    } catch (error) {
      // Ignore error if file doesn't exist
    }
  }

  isProcessRunning(pid: number): boolean {
    try {
      // Send signal 0 to check if process exists
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return false;
    }
  }

  isDaemonRunning(): boolean {
    const pid = this.read();
    if (pid === null) {
      return false;
    }
    return this.isProcessRunning(pid);
  }

  exists(): boolean {
    return fs.existsSync(this.pidPath);
  }
}
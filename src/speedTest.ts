import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { Database } from './database';
import { logTestResult, logger } from './logger';
import * as fs from 'fs';
import * as os from 'os';

const execAsync = promisify(exec);

// Determine speedtest-cli path based on OS
function getSpeedtestPath(): string {
  const paths = [
    '/opt/homebrew/bin/speedtest-cli',  // macOS with Homebrew
    '/usr/local/bin/speedtest-cli',      // Common Unix path
    '/usr/bin/speedtest-cli',            // System path
    'speedtest-cli'                      // Fallback to PATH
  ];
  
  for (const path of paths) {
    if (path === 'speedtest-cli' || fs.existsSync(path)) {
      return path;
    }
  }
  
  return 'speedtest-cli'; // Default fallback
}

const SPEEDTEST_PATH = getSpeedtestPath();

export interface SpeedTestResult {
  downloadSpeed: number | null; // Mbps
  uploadSpeed: number | null; // Mbps
  ping: number | null; // ms
  server: string | null;
  error: string | null;
  success: boolean;
  triggerReason: string;
}

export class SpeedTest {
  private db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  private async runSpeedTestWithSpawn(): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(SPEEDTEST_PATH, ['--json', '--no-pre-allocate'], {
        env: { 
          ...process.env, 
          PYTHONUNBUFFERED: '1',
          NO_COLOR: '1',
          TERM: 'dumb',
          FORCE_COLOR: '0',
          PYTHONWARNINGS: 'ignore::DeprecationWarning'
        }
      });

      let stdout = '';
      let stderr = '';
      const timeout = setTimeout(() => {
        child.kill();
        reject(new Error('Speedtest timed out after 2 minutes'));
      }, 120000);

      child.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      child.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      child.on('close', (code) => {
        clearTimeout(timeout);
        if (code !== 0) {
          logger.debug('Speedtest-cli exited with code:', code);
          logger.debug('Stderr:', stderr);
        }
        resolve(stdout);
      });

      child.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });
  }

  async runTest(triggerReason: string, networkName: string): Promise<SpeedTestResult> {
    logger.debug(`Running speedtest with path: ${SPEEDTEST_PATH}`);
    
    const result: SpeedTestResult = {
      downloadSpeed: null,
      uploadSpeed: null,
      ping: null,
      server: null,
      error: null,
      success: false,
      triggerReason
    };

    try {
      let stdout: string;
      
      try {
        // Try with exec first
        const execResult = await execAsync(`${SPEEDTEST_PATH} --json --no-pre-allocate`, {
          timeout: 120000, // 2 minute timeout
          env: { 
            ...process.env, 
            PYTHONUNBUFFERED: '1',
            NO_COLOR: '1',
            TERM: 'dumb',
            FORCE_COLOR: '0',
            PYTHONWARNINGS: 'ignore::DeprecationWarning'
          }
        });
        stdout = execResult.stdout;
        
        if (!stdout || stdout.trim().length === 0) {
          logger.debug('Exec produced no stdout, trying spawn method');
          stdout = await this.runSpeedTestWithSpawn();
        }
      } catch (execError) {
        logger.debug('Exec failed, trying spawn method:', execError);
        stdout = await this.runSpeedTestWithSpawn();
      }

      // Log raw output for debugging
      if (!stdout || stdout.trim().length === 0) {
        throw new Error('No output from speedtest-cli');
      }
      
      // Strip any ANSI escape codes and filter out any non-JSON content
      const lines = stdout
        .replace(/\u001b\[[0-9;]*m/g, '') // Remove ANSI codes
        .split('\n')
        .map(line => line.trim())
        .filter(line => line.length > 0);
      
      // Find the JSON line (should start with {)
      const jsonLine = lines.find(line => line.startsWith('{') && line.endsWith('}'));
      
      if (!jsonLine) {
        logger.debug('No JSON found in speedtest output:', { 
          lineCount: lines.length,
          firstFewLines: lines.slice(0, 5),
          lastFewLines: lines.slice(-5)
        });
        throw new Error('No valid JSON output from speedtest-cli');
      }
      
      try {
        const data = JSON.parse(jsonLine);
        
        // Convert from bits/s to Mbps
        result.downloadSpeed = data.download / 1000000;
        result.uploadSpeed = data.upload / 1000000;
        result.ping = data.ping;
        result.server = `${data.server.name} (${data.server.sponsor})`;
        result.success = true;

        logTestResult(
          'SPEEDTEST', 
          'speedtest-cli', 
          true, 
          result.ping || undefined,
          undefined
        );
      } catch (parseError) {
        logger.error('Failed to parse speedtest JSON:', { 
          error: parseError instanceof Error ? parseError.message : 'Unknown error',
          jsonLine: jsonLine.substring(0, 200) // First 200 chars for debugging
        });
        throw new Error('Failed to parse speedtest-cli output');
      }
    } catch (error) {
      result.error = error instanceof Error ? error.message : 'Unknown error';
      logTestResult('SPEEDTEST', 'speedtest-cli', false, undefined, result.error);
    }

    // Store in database
    await this.db.insertSpeedTest(
      result.downloadSpeed,
      result.uploadSpeed,
      result.ping,
      result.server,
      result.error,
      result.triggerReason,
      networkName
    );

    return result;
  }

  formatResult(result: SpeedTestResult): string {
    if (result.success) {
      return `Speed Test Results (${result.triggerReason}):
  Download: ${result.downloadSpeed?.toFixed(2)} Mbps
  Upload: ${result.uploadSpeed?.toFixed(2)} Mbps
  Ping: ${result.ping} ms
  Server: ${result.server}`;
    } else {
      return `Speed Test Failed (${result.triggerReason}): ${result.error}`;
    }
  }
}
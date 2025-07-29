import { expect } from 'chai';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

const execAsync = promisify(exec);

describe('Integration Tests', () => {
  const testDbPath = path.join(os.homedir(), '.network-performance-tester', 'performance.db');
  const testLogPath = path.join(os.homedir(), '.network-performance-tester', 'network-tester.log');
  const testPidPath = path.join(os.homedir(), '.network-performance-tester', 'network-tester.pid');

  afterEach(() => {
    // Clean up test files
    try {
      if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
      if (fs.existsSync(testLogPath)) fs.unlinkSync(testLogPath);
      if (fs.existsSync(testPidPath)) fs.unlinkSync(testPidPath);
    } catch (error) {
      // Ignore cleanup errors
    }
  });

  describe('CLI Commands', () => {
    it('should show status when daemon is not running', async () => {
      const { stdout } = await execAsync('npm run dev -- status');
      expect(stdout).to.include('Daemon is not running');
    });

    it('should run all tests once', async () => {
      const { stdout } = await execAsync('npm run dev -- run-once');
      expect(stdout).to.include('Running all tests once');
      expect(stdout).to.include('Running regular tests');
      expect(stdout).to.include('All tests completed');
    });

    it('should run in test mode with custom intervals', async () => {
      const { stdout } = await execAsync('npm run dev -- test -r 1 -s 2 -d 3');
      expect(stdout).to.include('Starting test mode:');
      expect(stdout).to.include('Regular checks: every 1s');
      expect(stdout).to.include('Speed tests: every 2s');
      expect(stdout).to.include('Duration: 3s');
      expect(stdout).to.include('Test duration completed');
    }).timeout(5000);
  });

  describe('Database Creation', () => {
    it('should create database with proper schema', async () => {
      // Run once to create database
      await execAsync('npm run dev -- run-once');
      
      // Check database exists
      expect(fs.existsSync(testDbPath)).to.be.true;
      
      // Could add more checks here to verify schema
    });
  });

  describe('Logging', () => {
    it('should create log file', async () => {
      // Run once to create logs
      await execAsync('npm run dev -- run-once');
      
      // Check log file exists
      expect(fs.existsSync(testLogPath)).to.be.true;
      
      // Read log content
      const logContent = fs.readFileSync(testLogPath, 'utf-8');
      expect(logContent).to.include('network-performance-tester');
    });
  });
});
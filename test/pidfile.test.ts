import { expect } from 'chai';
import { PidFile } from '../src/pidfile';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

describe('PidFile Tests', () => {
  let pidFile: PidFile;
  const testPidPath = path.join(os.homedir(), '.network-performance-tester', 'network-tester.pid');
  
  beforeEach(() => {
    pidFile = new PidFile();
    // Clean up any existing pidfile
    if (fs.existsSync(testPidPath)) {
      fs.unlinkSync(testPidPath);
    }
  });

  afterEach(() => {
    // Clean up
    if (fs.existsSync(testPidPath)) {
      fs.unlinkSync(testPidPath);
    }
  });

  describe('PID file operations', () => {
    it('should write and read PID', () => {
      pidFile.write();
      
      const pid = pidFile.read();
      expect(pid).to.equal(process.pid);
    });

    it('should return null when no PID file exists', () => {
      const pid = pidFile.read();
      expect(pid).to.be.null;
    });

    it('should remove PID file', () => {
      pidFile.write();
      expect(fs.existsSync(testPidPath)).to.be.true;
      
      pidFile.remove();
      expect(fs.existsSync(testPidPath)).to.be.false;
    });

    it('should handle remove when file does not exist', () => {
      // Should not throw
      expect(() => pidFile.remove()).to.not.throw();
    });
  });

  describe('Process checking', () => {
    it('should detect running process', () => {
      // Current process is always running
      const isRunning = pidFile.isProcessRunning(process.pid);
      expect(isRunning).to.be.true;
    });

    it('should detect non-existent process', () => {
      // PID 99999 is unlikely to exist
      const isRunning = pidFile.isProcessRunning(99999);
      expect(isRunning).to.be.false;
    });

    it('should check if daemon is running', () => {
      // No PID file, should return false
      expect(pidFile.isDaemonRunning()).to.be.false;
      
      // Write current PID
      pidFile.write();
      expect(pidFile.isDaemonRunning()).to.be.true;
      
      // Write non-existent PID
      fs.writeFileSync(testPidPath, '99999');
      expect(pidFile.isDaemonRunning()).to.be.false;
    });
  });

  describe('File existence checking', () => {
    it('should check if PID file exists', () => {
      expect(pidFile.exists()).to.be.false;
      
      pidFile.write();
      expect(pidFile.exists()).to.be.true;
      
      pidFile.remove();
      expect(pidFile.exists()).to.be.false;
    });
  });

  describe('Directory creation', () => {
    it('should create directory if it does not exist', () => {
      const testDir = path.join(os.tmpdir(), 'test-network-tester-' + Date.now());
      const testPidFile = path.join(testDir, 'test.pid');
      
      // Override config for this test
      const originalConfig = require('../src/config').config;
      require('../src/config').config.pid.directory = testDir;
      require('../src/config').config.pid.filename = 'test.pid';
      
      // Create new PidFile instance which will create the directory
      const tempPidFile = new PidFile();
      
      expect(fs.existsSync(testDir)).to.be.true;
      
      // Cleanup
      if (fs.existsSync(testPidFile)) {
        fs.unlinkSync(testPidFile);
      }
      fs.rmdirSync(testDir);
      
      // Restore original config
      require('../src/config').config.pid = originalConfig.pid;
    });
  });
});
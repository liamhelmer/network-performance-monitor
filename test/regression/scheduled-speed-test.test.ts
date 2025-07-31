import { expect } from 'chai';
import { spawn, exec } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';
import * as fs from 'fs';
import { Database } from '../../src/database';

const execAsync = promisify(exec);

describe('Scheduled Speed Test Regression', function() {
  this.timeout(180000); // 3 minutes timeout for speed tests
  
  let daemonProcess: any;
  let db: Database;
  const testDbPath = path.join(process.cwd(), 'test-performance.db');
  
  before(async function() {
    // Clean up any existing test database
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    
    // Set test database path
    process.env.DB_PATH = testDbPath;
    
    // Initialize database for querying
    db = new Database(testDbPath);
    await db.initialize();
  });
  
  after(async function() {
    // Stop daemon if still running
    if (daemonProcess && !daemonProcess.killed) {
      daemonProcess.kill('SIGTERM');
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    
    // Clean up test database
    if (db) {
      db.close();
    }
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    
    // Clean up environment
    delete process.env.DB_PATH;
  });
  
  it('should run scheduled speed test immediately in test mode', async function() {
    // Start daemon in test mode with 10 second interval
    daemonProcess = spawn('node', [
      path.join(process.cwd(), 'dist/src/daemon.js'),
      '--test-mode',
      '--speed-test-interval', '10000',
      '--port', '3001'
    ], {
      detached: false,
      stdio: 'pipe'
    });
    
    // Wait for daemon to start and run initial scheduled test
    await new Promise(resolve => setTimeout(resolve, 30000)); // 30 seconds for startup + speed test
    
    // Query database for scheduled speed test
    const results = await new Promise<any[]>((resolve, reject) => {
      db.db.all(
        `SELECT * FROM speed_tests WHERE trigger_reason = 'scheduled' ORDER BY timestamp DESC LIMIT 1`,
        (err, rows) => {
          if (err) reject(err);
          else resolve(rows);
        }
      );
    });
    
    expect(results).to.have.lengthOf(1);
    const speedTest = results[0];
    
    // Verify the speed test completed successfully
    expect(speedTest.trigger_reason).to.equal('scheduled');
    expect(speedTest.download_speed).to.be.a('number');
    expect(speedTest.download_speed).to.be.greaterThan(0);
    expect(speedTest.upload_speed).to.be.a('number');
    expect(speedTest.upload_speed).to.be.greaterThan(0);
    expect(speedTest.ping).to.be.a('number');
    expect(speedTest.ping).to.be.greaterThan(0);
    expect(speedTest.error).to.be.null;
  });
  
  it('should run multiple scheduled speed tests at configured interval', async function() {
    // Continue from previous test - daemon should still be running
    
    // Wait for another interval (10 seconds)
    await new Promise(resolve => setTimeout(resolve, 15000));
    
    // Query database for all scheduled speed tests
    const results = await new Promise<any[]>((resolve, reject) => {
      db.db.all(
        `SELECT * FROM speed_tests WHERE trigger_reason = 'scheduled' ORDER BY timestamp DESC`,
        (err, rows) => {
          if (err) reject(err);
          else resolve(rows);
        }
      );
    });
    
    expect(results.length).to.be.at.least(2);
    
    // Verify all scheduled tests completed successfully
    results.forEach(speedTest => {
      expect(speedTest.trigger_reason).to.equal('scheduled');
      expect(speedTest.download_speed).to.be.a('number');
      expect(speedTest.download_speed).to.be.greaterThan(0);
      expect(speedTest.upload_speed).to.be.a('number');
      expect(speedTest.upload_speed).to.be.greaterThan(0);
      expect(speedTest.ping).to.be.a('number');
      expect(speedTest.ping).to.be.greaterThan(0);
      expect(speedTest.error).to.be.null;
    });
  });
  
  it('should handle speedtest-cli stderr output correctly', async function() {
    // This test verifies that Python warnings don't interfere with JSON parsing
    // The daemon is already running from previous tests
    
    // Trigger a manual speed test via API to compare with scheduled
    const response = await execAsync('curl -s -X POST http://localhost:3001/api/trigger-speed-test -H "Content-Type: application/json"');
    const result = JSON.parse(response.stdout);
    
    expect(result.success).to.be.true;
    expect(result.downloadSpeed).to.be.a('number');
    expect(result.uploadSpeed).to.be.a('number');
    
    // Both manual and scheduled tests should work identically
  });
});
import { expect } from 'chai';
import * as sinon from 'sinon';
import { Database } from '../../src/database';
import { Scheduler } from '../../src/scheduler';
import * as fs from 'fs';
import * as path from 'path';

describe('Scheduler Intervals Regression Tests', () => {
  let db: Database;
  let scheduler: Scheduler;
  let clock: sinon.SinonFakeTimers;
  let testDbPath: string;

  beforeEach(async () => {
    // Use fake timers
    clock = sinon.useFakeTimers();
    
    // Create test database
    testDbPath = path.join(__dirname, '..', 'test-intervals.db');
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    
    db = new Database(testDbPath);
    await db.initialize();
  });

  afterEach(async () => {
    if (scheduler && scheduler.isActive()) {
      await scheduler.stop();
    }
    if (db) {
      db.close();
    }
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    clock.restore();
  });

  describe('Initial Test Execution', () => {
    it('should run all tests immediately on startup', async () => {
      const runRegularTestsSpy = sinon.spy();
      const runSpeedTestSpy = sinon.spy();
      
      scheduler = new Scheduler(db, {
        regularCheckInterval: 60000,
        speedTestInterval: 3600000,
        testMode: true
      });

      // Stub private methods
      (scheduler as any).runRegularTests = runRegularTestsSpy;
      (scheduler as any).runSpeedTest = runSpeedTestSpy;

      await scheduler.start();

      // Verify tests ran immediately
      expect(runRegularTestsSpy.calledOnce).to.be.true;
      expect(runSpeedTestSpy.calledOnce).to.be.true;
      expect(runSpeedTestSpy.firstCall.args[0]).to.equal('scheduled');
    });
  });

  describe('Regular Test Intervals', () => {
    it('should run regular tests every 60 seconds by default', async () => {
      const runRegularTestsSpy = sinon.spy();
      
      scheduler = new Scheduler(db, {
        regularCheckInterval: 60000, // 60 seconds
        speedTestInterval: 3600000,
        testMode: true
      });

      (scheduler as any).runRegularTests = runRegularTestsSpy;
      (scheduler as any).runSpeedTest = sinon.spy();

      await scheduler.start();

      // Initial call
      expect(runRegularTestsSpy.callCount).to.equal(1);

      // After 60 seconds
      await clock.tickAsync(60000);
      expect(runRegularTestsSpy.callCount).to.equal(2);

      // After another 60 seconds
      await clock.tickAsync(60000);
      expect(runRegularTestsSpy.callCount).to.equal(3);
    });

    it('should respect custom regular test intervals', async () => {
      const runRegularTestsSpy = sinon.spy();
      
      scheduler = new Scheduler(db, {
        regularCheckInterval: 30000, // 30 seconds custom
        speedTestInterval: 3600000,
        testMode: true
      });

      (scheduler as any).runRegularTests = runRegularTestsSpy;
      (scheduler as any).runSpeedTest = sinon.spy();

      await scheduler.start();

      // Initial call
      expect(runRegularTestsSpy.callCount).to.equal(1);

      // After 30 seconds
      await clock.tickAsync(30000);
      expect(runRegularTestsSpy.callCount).to.equal(2);

      // After another 30 seconds
      await clock.tickAsync(30000);
      expect(runRegularTestsSpy.callCount).to.equal(3);
    });
  });

  describe('Speed Test Intervals', () => {
    it('should run speed tests at configured intervals in test mode', async () => {
      const runSpeedTestSpy = sinon.spy();
      
      scheduler = new Scheduler(db, {
        regularCheckInterval: 60000,
        speedTestInterval: 10000, // 10 seconds for testing
        testMode: true
      });

      (scheduler as any).runRegularTests = sinon.spy();
      (scheduler as any).runSpeedTest = runSpeedTestSpy;

      await scheduler.start();

      // Initial call
      expect(runSpeedTestSpy.callCount).to.equal(1);

      // After 10 seconds
      await clock.tickAsync(10000);
      expect(runSpeedTestSpy.callCount).to.equal(2);

      // After another 10 seconds
      await clock.tickAsync(10000);
      expect(runSpeedTestSpy.callCount).to.equal(3);
    });
  });

  describe('Anomaly-Triggered Speed Tests', () => {
    it('should trigger speed test when anomaly is detected', async () => {
      const runSpeedTestSpy = sinon.spy();
      
      scheduler = new Scheduler(db, {
        regularCheckInterval: 60000,
        speedTestInterval: 3600000,
        testMode: true
      });

      // Mock anomaly detection
      const dnsTest = (scheduler as any).dnsTest;
      const pingTest = (scheduler as any).pingTest;
      const websiteTest = (scheduler as any).websiteTest;

      sinon.stub(dnsTest, 'testAllServers').resolves([]);
      sinon.stub(pingTest, 'testAllHosts').resolves([]);
      sinon.stub(websiteTest, 'testAllWebsites').resolves([]);
      
      // Simulate anomaly detection
      sinon.stub(dnsTest, 'checkForAnomalies').resolves(true);
      sinon.stub(pingTest, 'checkForAnomalies').resolves(false);
      sinon.stub(websiteTest, 'checkForAnomalies').resolves(false);

      (scheduler as any).runSpeedTest = runSpeedTestSpy;

      await scheduler.start();

      // Initial scheduled speed test
      expect(runSpeedTestSpy.callCount).to.equal(1);
      expect(runSpeedTestSpy.firstCall.args[0]).to.equal('scheduled');

      // Regular tests should trigger anomaly speed test
      await clock.tickAsync(60000);
      
      // Wait for async operations
      await new Promise(resolve => setImmediate(resolve));
      
      expect(runSpeedTestSpy.callCount).to.equal(2);
      expect(runSpeedTestSpy.secondCall.args[0]).to.equal('anomaly');
    });
  });

  describe('Configuration File Support', () => {
    it('should load custom intervals from config file', async () => {
      const configPath = path.join(process.cwd(), 'network-tester.config.json');
      const customConfig = {
        intervals: {
          regularCheck: 30000,
          speedTest: 1800000
        }
      };

      // Write custom config
      fs.writeFileSync(configPath, JSON.stringify(customConfig, null, 2));

      try {
        // Import fresh to get new config
        delete require.cache[require.resolve('../../src/configLoader')];
        const { loadConfig } = require('../../src/configLoader');
        const config = loadConfig();

        expect(config.intervals.regularCheck).to.equal(30000);
        expect(config.intervals.speedTest).to.equal(1800000);
      } finally {
        // Clean up
        if (fs.existsSync(configPath)) {
          fs.unlinkSync(configPath);
        }
      }
    });
  });

  describe('Data Collection Validation', () => {
    it('should save test results to database', async () => {
      scheduler = new Scheduler(db, {
        regularCheckInterval: 60000,
        speedTestInterval: 3600000,
        testMode: true
      });

      // Mock test implementations to return data
      const dnsTest = (scheduler as any).dnsTest;
      const pingTest = (scheduler as any).pingTest;
      const websiteTest = (scheduler as any).websiteTest;
      const speedTest = (scheduler as any).speedTest;

      const dnsResults = [{
        server: '8.8.8.8',
        success: true,
        responseTime: 20,
        timestamp: new Date()
      }];

      const pingResults = [{
        host: '8.8.8.8',
        success: true,
        latency: 15,
        packetLoss: 0,
        timestamp: new Date()
      }];

      const websiteResults = [{
        url: 'https://www.google.com',
        success: true,
        statusCode: 200,
        responseTime: 100,
        timestamp: new Date()
      }];

      const speedResult = {
        success: true,
        downloadSpeed: 100,
        uploadSpeed: 50,
        ping: 20,
        timestamp: new Date(),
        triggerReason: 'scheduled'
      };

      sinon.stub(dnsTest, 'testAllServers').resolves(dnsResults);
      sinon.stub(pingTest, 'testAllHosts').resolves(pingResults);
      sinon.stub(websiteTest, 'testAllWebsites').resolves(websiteResults);
      sinon.stub(speedTest, 'runTest').resolves(speedResult);
      
      sinon.stub(dnsTest, 'checkForAnomalies').resolves(false);
      sinon.stub(pingTest, 'checkForAnomalies').resolves(false);
      sinon.stub(websiteTest, 'checkForAnomalies').resolves(false);

      await scheduler.start();

      // Wait for async operations
      await new Promise(resolve => setImmediate(resolve));

      // Verify data was saved
      const dnsCount = await new Promise<number>((resolve, reject) => {
        db.db.get('SELECT COUNT(*) as count FROM dns_tests', (err, row: any) => {
          if (err) reject(err);
          else resolve(row.count);
        });
      });

      const pingCount = await new Promise<number>((resolve, reject) => {
        db.db.get('SELECT COUNT(*) as count FROM ping_results', (err, row: any) => {
          if (err) reject(err);
          else resolve(row.count);
        });
      });

      const websiteCount = await new Promise<number>((resolve, reject) => {
        db.db.get('SELECT COUNT(*) as count FROM website_tests', (err, row: any) => {
          if (err) reject(err);
          else resolve(row.count);
        });
      });

      const speedCount = await new Promise<number>((resolve, reject) => {
        db.db.get('SELECT COUNT(*) as count FROM speed_tests', (err, row: any) => {
          if (err) reject(err);
          else resolve(row.count);
        });
      });

      expect(dnsCount).to.be.greaterThan(0);
      expect(pingCount).to.be.greaterThan(0);
      expect(websiteCount).to.be.greaterThan(0);
      expect(speedCount).to.be.greaterThan(0);
    });
  });
});
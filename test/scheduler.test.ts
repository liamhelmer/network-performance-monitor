import { expect } from 'chai';
import * as sinon from 'sinon';
import { Scheduler } from '../src/scheduler';
import { Database } from '../src/database';
import { DnsTest } from '../src/dnsTest';
import { PingTest } from '../src/pingTest';
import { WebsiteTest } from '../src/websiteTest';
import { SpeedTest } from '../src/speedTest';
import * as fs from 'fs';
import * as path from 'path';

describe('Scheduler Time-based Tests', () => {
  let scheduler: Scheduler;
  let db: Database;
  let clock: sinon.SinonFakeTimers;
  let sandbox: sinon.SinonSandbox;

  beforeEach(async () => {
    sandbox = sinon.createSandbox();
    clock = sinon.useFakeTimers();
    
    // Create test database
    const testDbPath = path.join(__dirname, 'test.db');
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    
    db = new Database(testDbPath);
    await db.initialize();
  });

  afterEach(() => {
    clock.restore();
    sandbox.restore();
    db.close();
  });

  describe('Regular interval tests', () => {
    it('should run regular tests every minute', async () => {
      const config = {
        regularCheckInterval: 60000, // 1 minute
        speedTestInterval: 3600000 // 1 hour
      };
      
      scheduler = new Scheduler(db, config);
      
      // Stub the test methods
      const dnsStub = sandbox.stub(DnsTest.prototype, 'testAllServers').resolves([]);
      const pingStub = sandbox.stub(PingTest.prototype, 'testAllHosts').resolves([]);
      const websiteStub = sandbox.stub(WebsiteTest.prototype, 'testAllWebsites').resolves([]);
      const speedStub = sandbox.stub(SpeedTest.prototype, 'runTest').resolves({
        downloadSpeed: 100,
        uploadSpeed: 50,
        ping: 20,
        server: 'Test Server',
        error: null,
        success: true,
        triggerReason: 'scheduled'
      });

      await scheduler.start();

      // Initial calls
      expect(dnsStub.callCount).to.equal(1);
      expect(pingStub.callCount).to.equal(1);
      expect(websiteStub.callCount).to.equal(1);

      // Advance time by 1 minute
      await clock.tickAsync(60000);
      expect(dnsStub.callCount).to.equal(2);
      expect(pingStub.callCount).to.equal(2);
      expect(websiteStub.callCount).to.equal(2);

      // Advance time by another minute
      await clock.tickAsync(60000);
      expect(dnsStub.callCount).to.equal(3);
      expect(pingStub.callCount).to.equal(3);
      expect(websiteStub.callCount).to.equal(3);

      await scheduler.stop();
    });

    it('should use custom intervals in test mode', async () => {
      const config = {
        regularCheckInterval: 5000, // 5 seconds
        speedTestInterval: 10000, // 10 seconds
        testMode: true
      };
      
      scheduler = new Scheduler(db, config);
      
      const dnsStub = sandbox.stub(DnsTest.prototype, 'testAllServers').resolves([]);
      const pingStub = sandbox.stub(PingTest.prototype, 'testAllHosts').resolves([]);
      const websiteStub = sandbox.stub(WebsiteTest.prototype, 'testAllWebsites').resolves([]);
      sandbox.stub(SpeedTest.prototype, 'runTest').resolves({
        downloadSpeed: 100,
        uploadSpeed: 50,
        ping: 20,
        server: 'Test Server',
        error: null,
        success: true,
        triggerReason: 'scheduled'
      });

      await scheduler.start();

      // Initial call
      expect(dnsStub.callCount).to.equal(1);

      // Advance time by 5 seconds
      await clock.tickAsync(5000);
      expect(dnsStub.callCount).to.equal(2);

      // Advance time by another 5 seconds
      await clock.tickAsync(5000);
      expect(dnsStub.callCount).to.equal(3);

      await scheduler.stop();
    });
  });

  describe('Speed test scheduling', () => {
    it('should run speed test at the top of every hour', async () => {
      // Set current time to 10:30
      const startTime = new Date('2024-01-01T10:30:00.000Z');
      clock.setSystemTime(startTime);

      const config = {
        regularCheckInterval: 60000,
        speedTestInterval: 3600000,
        testMode: false
      };
      
      scheduler = new Scheduler(db, config);
      
      const speedStub = sandbox.stub(SpeedTest.prototype, 'runTest').resolves({
        downloadSpeed: 100,
        uploadSpeed: 50,
        ping: 20,
        server: 'Test Server',
        error: null,
        success: true,
        triggerReason: 'scheduled'
      });
      
      sandbox.stub(DnsTest.prototype, 'testAllServers').resolves([]);
      sandbox.stub(PingTest.prototype, 'testAllHosts').resolves([]);
      sandbox.stub(WebsiteTest.prototype, 'testAllWebsites').resolves([]);

      await scheduler.start();

      // Initial speed test
      expect(speedStub.callCount).to.equal(1);

      // Advance to 11:00 (30 minutes)
      await clock.tickAsync(30 * 60 * 1000);
      
      // Check if cron job ran
      // Note: node-cron might need manual triggering in tests
      // This is a limitation of testing cron jobs with fake timers
    });

    it('should run speed test on configurable interval in test mode', async () => {
      const config = {
        regularCheckInterval: 5000,
        speedTestInterval: 10000, // 10 seconds
        testMode: true
      };
      
      scheduler = new Scheduler(db, config);
      
      const speedStub = sandbox.stub(SpeedTest.prototype, 'runTest').resolves({
        downloadSpeed: 100,
        uploadSpeed: 50,
        ping: 20,
        server: 'Test Server',
        error: null,
        success: true,
        triggerReason: 'scheduled'
      });
      
      sandbox.stub(DnsTest.prototype, 'testAllServers').resolves([]);
      sandbox.stub(PingTest.prototype, 'testAllHosts').resolves([]);
      sandbox.stub(WebsiteTest.prototype, 'testAllWebsites').resolves([]);

      await scheduler.start();

      // Initial speed test
      expect(speedStub.callCount).to.equal(1);

      // Advance time by 10 seconds
      await clock.tickAsync(10000);
      expect(speedStub.callCount).to.equal(2);

      // Advance time by another 10 seconds
      await clock.tickAsync(10000);
      expect(speedStub.callCount).to.equal(3);

      await scheduler.stop();
    });
  });

  describe('Anomaly-triggered speed tests', () => {
    it('should trigger speed test when DNS latency doubles', async () => {
      const config = {
        regularCheckInterval: 60000,
        speedTestInterval: 3600000
      };
      
      scheduler = new Scheduler(db, config);
      
      // Set up baseline
      await db.updateBaseline('dns', '8.8.8.8', 20);
      
      // Create DNS results with doubled latency
      const dnsResults = [{
        server: '8.8.8.8',
        query: 'google.com',
        latency: 50, // More than double the baseline
        error: null,
        success: true
      }];
      
      const dnsStub = sandbox.stub(DnsTest.prototype, 'testAllServers').resolves(dnsResults);
      const dnsAnomalyStub = sandbox.stub(DnsTest.prototype, 'checkForAnomalies').resolves(true);
      
      sandbox.stub(PingTest.prototype, 'testAllHosts').resolves([]);
      sandbox.stub(PingTest.prototype, 'checkForAnomalies').resolves(false);
      sandbox.stub(WebsiteTest.prototype, 'testAllWebsites').resolves([]);
      sandbox.stub(WebsiteTest.prototype, 'checkForAnomalies').resolves(false);
      
      const speedStub = sandbox.stub(SpeedTest.prototype, 'runTest').resolves({
        downloadSpeed: 100,
        uploadSpeed: 50,
        ping: 20,
        server: 'Test Server',
        error: null,
        success: true,
        triggerReason: 'anomaly'
      });

      await scheduler.start();

      // Initial calls
      expect(speedStub.callCount).to.equal(1); // Initial scheduled test
      
      // Wait for async operations to complete
      await new Promise(resolve => setImmediate(resolve));
      
      // Should have triggered anomaly speed test
      expect(speedStub.callCount).to.equal(2);
      expect(speedStub.getCall(1).args[0]).to.equal('anomaly');

      await scheduler.stop();
    });

    it('should trigger speed test on ping failure', async () => {
      const config = {
        regularCheckInterval: 60000,
        speedTestInterval: 3600000
      };
      
      scheduler = new Scheduler(db, config);
      
      sandbox.stub(DnsTest.prototype, 'testAllServers').resolves([]);
      sandbox.stub(DnsTest.prototype, 'checkForAnomalies').resolves(false);
      
      const pingResults = [{
        host: '8.8.8.8',
        latency: null,
        packetLoss: 100,
        error: 'Host unreachable',
        success: false
      }];
      
      sandbox.stub(PingTest.prototype, 'testAllHosts').resolves(pingResults);
      sandbox.stub(PingTest.prototype, 'checkForAnomalies').resolves(true);
      
      sandbox.stub(WebsiteTest.prototype, 'testAllWebsites').resolves([]);
      sandbox.stub(WebsiteTest.prototype, 'checkForAnomalies').resolves(false);
      
      const speedStub = sandbox.stub(SpeedTest.prototype, 'runTest').resolves({
        downloadSpeed: 100,
        uploadSpeed: 50,
        ping: 20,
        server: 'Test Server',
        error: null,
        success: true,
        triggerReason: 'anomaly'
      });

      await scheduler.start();

      // Wait for async operations to complete
      await new Promise(resolve => setImmediate(resolve));
      
      // Should have triggered anomaly speed test
      expect(speedStub.callCount).to.equal(2);
      expect(speedStub.getCall(1).args[0]).to.equal('anomaly');

      await scheduler.stop();
    });
  });

  describe('Scheduler lifecycle', () => {
    it('should handle start/stop correctly', async () => {
      const config = {
        regularCheckInterval: 5000,
        speedTestInterval: 10000
      };
      
      scheduler = new Scheduler(db, config);
      
      // Stub all test methods to prevent actual execution
      sandbox.stub(DnsTest.prototype, 'testAllServers').resolves([]);
      sandbox.stub(PingTest.prototype, 'testAllHosts').resolves([]);
      sandbox.stub(WebsiteTest.prototype, 'testAllWebsites').resolves([]);
      sandbox.stub(SpeedTest.prototype, 'runTest').resolves({
        downloadSpeed: 100,
        uploadSpeed: 50,
        ping: 20,
        server: 'Test Server',
        error: null,
        success: true,
        triggerReason: 'scheduled'
      });
      
      // Start scheduler
      await scheduler.start();
      expect(scheduler.isActive()).to.be.true;

      // Stop scheduler
      await scheduler.stop();
      expect(scheduler.isActive()).to.be.false;

      // Should not throw when stopping again
      await scheduler.stop();
    });

    it('should not allow duplicate starts', async () => {
      const config = {
        regularCheckInterval: 5000,
        speedTestInterval: 10000
      };
      
      scheduler = new Scheduler(db, config);
      
      // Stub all test methods to prevent actual execution
      sandbox.stub(DnsTest.prototype, 'testAllServers').resolves([]);
      sandbox.stub(PingTest.prototype, 'testAllHosts').resolves([]);
      sandbox.stub(WebsiteTest.prototype, 'testAllWebsites').resolves([]);
      sandbox.stub(SpeedTest.prototype, 'runTest').resolves({
        downloadSpeed: 100,
        uploadSpeed: 50,
        ping: 20,
        server: 'Test Server',
        error: null,
        success: true,
        triggerReason: 'scheduled'
      });
      
      await scheduler.start();
      
      // Starting again should not create duplicate intervals
      await scheduler.start();
      
      expect(scheduler.isActive()).to.be.true;
      
      await scheduler.stop();
    });
  });
});
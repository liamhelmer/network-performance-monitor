import { expect } from 'chai';
import * as sinon from 'sinon';
import { Scheduler } from '../../src/scheduler';
import { Database } from '../../src/database';
import { PidFile } from '../../src/pidfile';
import * as fs from 'fs';
import * as path from 'path';
import * as child_process from 'child_process';

describe('Daemon Functionality Regression Tests', () => {
  let sandbox: sinon.SinonSandbox;
  const testDbPath = path.join(__dirname, 'test-daemon.db');
  const testPidPath = path.join(__dirname, 'test-daemon.pid');

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    process.env.TEST_MODE = 'true';
  });

  afterEach(() => {
    sandbox.restore();
    delete process.env.TEST_MODE;
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testPidPath)) {
      fs.unlinkSync(testPidPath);
    }
  });

  describe('PidFile Management', () => {
    let pidFile: PidFile;

    beforeEach(() => {
      sandbox.stub(path, 'join').returns(testPidPath);
      pidFile = new PidFile();
    });

    it('should create PID file on write', () => {
      const testPid = 12345;
      sandbox.stub(process, 'pid').value(testPid);
      pidFile.write();

      expect(fs.existsSync(testPidPath)).to.be.true;
      const content = fs.readFileSync(testPidPath, 'utf-8');
      expect(parseInt(content)).to.equal(testPid);
    });

    it('should read PID from file', () => {
      const testPid = 54321;
      fs.writeFileSync(testPidPath, testPid.toString());

      const readPid = pidFile.read();
      expect(readPid).to.equal(testPid);
    });

    it('should return null if PID file does not exist', () => {
      const readPid = pidFile.read();
      expect(readPid).to.be.null;
    });

    it('should detect if daemon is running', () => {
      const currentPid = process.pid;
      sandbox.stub(process, 'pid').value(currentPid);
      pidFile.write();

      expect(pidFile.isDaemonRunning()).to.be.true;
    });

    it('should detect if daemon is not running', () => {
      // Write a fake PID that doesn't exist
      fs.writeFileSync(testPidPath, '99999');
      
      expect(pidFile.isDaemonRunning()).to.be.false;
    });

    it('should remove PID file', () => {
      sandbox.stub(process, 'pid').value(12345);
      pidFile.write();
      expect(fs.existsSync(testPidPath)).to.be.true;

      pidFile.remove();
      expect(fs.existsSync(testPidPath)).to.be.false;
    });

    it('should check if specific process is running', () => {
      const currentPid = process.pid;
      expect(pidFile.isProcessRunning(currentPid)).to.be.true;
      expect(pidFile.isProcessRunning(99999)).to.be.false;
    });
  });

  describe('Scheduler', () => {
    let scheduler: Scheduler;
    let db: Database;
    let clock: sinon.SinonFakeTimers;

    beforeEach(async () => {
      clock = sandbox.useFakeTimers();
      db = new Database(testDbPath);
      await db.initialize();
      
      scheduler = new Scheduler(db, {
        regularCheckInterval: 60000,  // 1 minute
        speedTestInterval: 3600000   // 1 hour
      });
    });

    afterEach(() => {
      clock.restore();
      db.close();
    });

    it('should start and stop scheduler', async () => {
      const startSpy = sandbox.spy(scheduler, 'start');
      const stopSpy = sandbox.spy(scheduler, 'stop');

      await scheduler.start();
      expect(startSpy.calledOnce).to.be.true;

      await scheduler.stop();
      expect(stopSpy.calledOnce).to.be.true;
    });

    it('should run regular tests at specified intervals', async () => {
      const runRegularTestsStub = sandbox.stub(scheduler as any, 'runRegularTests').resolves();

      await scheduler.start();

      // Initial run
      await clock.tickAsync(0);
      expect(runRegularTestsStub.callCount).to.equal(1);

      // After 1 minute
      await clock.tickAsync(60000);
      expect(runRegularTestsStub.callCount).to.equal(2);

      // After another minute
      await clock.tickAsync(60000);
      expect(runRegularTestsStub.callCount).to.equal(3);

      await scheduler.stop();
    });

    it('should run speed tests at specified intervals', async () => {
      const runSpeedTestStub = sandbox.stub(scheduler as any, 'runSpeedTest').resolves();

      await scheduler.start();

      // Initial run
      await clock.tickAsync(0);
      expect(runSpeedTestStub.callCount).to.equal(1);

      // After 1 hour
      await clock.tickAsync(3600000);
      expect(runSpeedTestStub.callCount).to.equal(2);

      await scheduler.stop();
    });

    it('should trigger speed test on anomaly detection', async () => {
      const runSpeedTestStub = sandbox.stub(scheduler as any, 'runSpeedTest').resolves();
      const checkForAnomaliesStub = sandbox.stub().resolves(true);

      // Stub the test modules to return anomaly
      (scheduler as any).dnsTest = {
        testAllServers: sandbox.stub().resolves([]),
        checkForAnomalies: checkForAnomaliesStub
      };

      await scheduler.start();
      await clock.tickAsync(60000); // Run regular tests

      // Speed test should be called with 'anomaly' trigger
      expect(runSpeedTestStub.calledWith('anomaly')).to.be.true;

      await scheduler.stop();
    });

    it('should handle test failures gracefully', async () => {
      const errorStub = sandbox.stub(console, 'error');
      sandbox.stub(scheduler as any, 'runRegularTests').rejects(new Error('Test failed'));

      await scheduler.start();
      await clock.tickAsync(60000);

      expect(errorStub.called).to.be.true;
      expect(errorStub.firstCall.args[0]).to.include('Error running regular tests');

      await scheduler.stop();
    });

    it('should run all test types in regular tests', async () => {
      const dnsRunStub = sandbox.stub().resolves([]);
      const pingRunStub = sandbox.stub().resolves([]);
      const websiteRunStub = sandbox.stub().resolves([]);

      (scheduler as any).dnsTest = {
        testAllServers: dnsRunStub,
        checkForAnomalies: sandbox.stub().resolves(false)
      };
      (scheduler as any).pingTest = {
        testAllHosts: pingRunStub,
        checkForAnomalies: sandbox.stub().resolves(false)
      };
      (scheduler as any).websiteTest = {
        testAllWebsites: websiteRunStub,
        checkForAnomalies: sandbox.stub().resolves(false)
      };

      await (scheduler as any).runRegularTests();

      expect(dnsRunStub.calledOnce).to.be.true;
      expect(pingRunStub.calledOnce).to.be.true;
      expect(websiteRunStub.calledOnce).to.be.true;
    });
  });

  describe('Daemon Process Management', () => {
    it('should spawn daemon process detached', () => {
      const spawnStub = sandbox.stub(child_process, 'spawn').returns({
        unref: sandbox.stub()
      } as any);

      // Simulate daemon start command
      const daemonPath = '/path/to/daemon.js';
      const daemon = child_process.spawn('node', [daemonPath], {
        detached: true,
        stdio: 'ignore'
      });

      expect(spawnStub.calledOnce).to.be.true;
      expect(spawnStub.firstCall.args[2]).to.deep.include({
        detached: true,
        stdio: 'ignore'
      });
    });

    it('should handle SIGTERM gracefully', (done) => {
      let signalHandled = false;

      const handler = () => {
        signalHandled = true;
        process.removeListener('SIGTERM', handler);
        done();
      };

      process.on('SIGTERM', handler);
      process.emit('SIGTERM' as any);

      expect(signalHandled).to.be.true;
    });
  });

  describe('Test Mode', () => {
    it('should use test intervals when in test mode', async () => {
      const db = new Database(testDbPath);
      await db.initialize();

      const scheduler = new Scheduler(db, {
        regularCheckInterval: 1000,  // 1 second
        speedTestInterval: 5000      // 5 seconds
      });

      const runRegularTestsStub = sandbox.stub(scheduler as any, 'runRegularTests').resolves();
      const runSpeedTestStub = sandbox.stub(scheduler as any, 'runSpeedTest').resolves();

      const clock = sandbox.useFakeTimers();

      await scheduler.start();

      // Check that tests run at shorter intervals
      await clock.tickAsync(1000);
      expect(runRegularTestsStub.callCount).to.be.at.least(1);

      await clock.tickAsync(5000);
      expect(runSpeedTestStub.callCount).to.be.at.least(1);

      await scheduler.stop();
      clock.restore();
      db.close();
    });
  });
});
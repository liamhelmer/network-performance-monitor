import { expect } from 'chai';
import * as sinon from 'sinon';
import { Database } from '../../src/database';
import { DnsTest } from '../../src/dnsTest';
import { PingTest } from '../../src/pingTest';
import { WebsiteTest } from '../../src/websiteTest';
import { SpeedTest } from '../../src/speedTest';
import * as dns from 'dns';
import * as ping from 'ping';
import axios from 'axios';
import { exec } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import request from 'supertest';

describe('Core Features Regression Tests', () => {
  let db: Database;
  let sandbox: sinon.SinonSandbox;
  const testDbPath = path.join(__dirname, 'test-regression.db');
  const TEST_NETWORK = 'TestNetwork';

  beforeEach(async () => {
    sandbox = sinon.createSandbox();
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    db = new Database(testDbPath);
    await db.initialize();
  });

  afterEach(() => {
    sandbox.restore();
    db.close();
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
  });

  describe('DNS Test Feature', () => {
    let dnsTest: DnsTest;
    let resolveDnsStub: sinon.SinonStub;

    beforeEach(() => {
      dnsTest = new DnsTest(db);
      resolveDnsStub = sandbox.stub(dns.promises, 'resolve4');
    });

    it('should successfully test multiple DNS servers', async () => {
      resolveDnsStub
        .withArgs('google.com', { resolver: sinon.match.any })
        .resolves(['142.250.80.46']);

      const results = await dnsTest.testAllServers(TEST_NETWORK);

      expect(results).to.have.lengthOf(3); // 3 DNS servers
      expect(results[0]).to.include({
        server: '8.8.8.8',
        query: 'google.com',
        success: true
      });
      expect(results[0].latency).to.be.a('number').and.be.at.least(0);
    });

    it('should handle DNS resolution failures', async () => {
      resolveDnsStub.rejects(new Error('DNS timeout'));

      const results = await dnsTest.testAllServers(TEST_NETWORK);

      expect(results).to.have.lengthOf(3);
      results.forEach((result: any) => {
        expect(result.success).to.be.false;
        expect(result.error).to.include('DNS timeout');
        expect(result.latency).to.be.null;
      });
    });

    it('should store results in database', async () => {
      resolveDnsStub.resolves(['142.250.80.46']);

      await dnsTest.testAllServers(TEST_NETWORK);

      const queryResult = await new Promise((resolve, reject) => {
        (db as any).db.all('SELECT * FROM dns_queries', (err: Error, rows: any[]) => {
          if (err) reject(err);
          else resolve(rows);
        });
      });

      expect(queryResult).to.have.length.at.least(3);
    });

    it('should update baselines for successful queries', async () => {
      resolveDnsStub.resolves(['142.250.80.46']);

      await dnsTest.testAllServers(TEST_NETWORK);

      const baseline = await db.getBaseline('dns', '8.8.8.8');
      expect(baseline).to.be.a('number').and.be.at.least(0);
    });
  });

  describe('Ping Test Feature', () => {
    let pingTest: PingTest;
    let pingStub: sinon.SinonStub;

    beforeEach(() => {
      pingTest = new PingTest(db);
      pingStub = sandbox.stub(ping.promise, 'probe');
    });

    it('should successfully ping multiple hosts', async () => {
      pingStub.resolves({
        alive: true,
        time: 15.5,
        packetLoss: '0'
      });

      const results = await pingTest.testAllHosts(TEST_NETWORK);

      expect(results).to.have.lengthOf(3); // 3 hosts
      expect(results[0]).to.include({
        host: '8.8.8.8',
        latency: 15.5,
        packetLoss: 0,
        success: true
      });
    });

    it('should handle ping failures', async () => {
      pingStub.resolves({
        alive: false,
        time: 'unknown',
        packetLoss: '100'
      });

      const results = await pingTest.testAllHosts(TEST_NETWORK);

      expect(results).to.have.lengthOf(3);
      results.forEach((result: any) => {
        expect(result.success).to.be.false;
        expect(result.packetLoss).to.equal(100);
        expect(result.latency).to.be.null;
      });
    });

    it('should detect high packet loss', async () => {
      pingStub.resolves({
        alive: true,
        time: 20,
        packetLoss: '25'
      });

      const results = await pingTest.testAllHosts(TEST_NETWORK);

      expect(results[0].packetLoss).to.equal(25);
      expect(results[0].success).to.be.true;
    });

    it('should store results in database', async () => {
      pingStub.resolves({
        alive: true,
        time: 15.5,
        packetLoss: '0'
      });

      await pingTest.testAllHosts(TEST_NETWORK);

      const queryResult = await new Promise((resolve, reject) => {
        (db as any).db.all('SELECT * FROM ping_results', (err: Error, rows: any[]) => {
          if (err) reject(err);
          else resolve(rows);
        });
      });

      expect(queryResult).to.have.length.at.least(3);
    });
  });

  describe('Website Test Feature', () => {
    let websiteTest: WebsiteTest;
    let axiosStub: sinon.SinonStub;

    beforeEach(() => {
      websiteTest = new WebsiteTest(db);
      axiosStub = sandbox.stub(axios, 'get');
    });

    it('should successfully test multiple websites', async () => {
      axiosStub.resolves({
        status: 200,
        statusText: 'OK',
        data: '<html>...</html>'
      });

      const results = await websiteTest.testAllWebsites(TEST_NETWORK);

      expect(results).to.have.lengthOf(3); // 3 websites
      expect(results[0]).to.include({
        url: 'https://www.google.com',
        statusCode: 200,
        success: true
      });
      expect(results[0].latency).to.be.a('number').and.be.at.least(0);
    });

    it('should handle different HTTP status codes', async () => {
      axiosStub
        .onFirstCall().resolves({ status: 200 })
        .onSecondCall().resolves({ status: 301 })
        .onThirdCall().rejects({ response: { status: 503 } });

      const results = await websiteTest.testAllWebsites(TEST_NETWORK);

      expect(results[0].statusCode).to.equal(200);
      expect(results[0].success).to.be.true;
      
      expect(results[1].statusCode).to.equal(301);
      expect(results[1].success).to.be.true;
      
      expect(results[2].statusCode).to.equal(503);
      expect(results[2].success).to.be.false;
    });

    it('should handle network timeouts', async () => {
      axiosStub.rejects(new Error('ETIMEDOUT'));

      const results = await websiteTest.testAllWebsites(TEST_NETWORK);

      results.forEach((result: any) => {
        expect(result.success).to.be.false;
        expect(result.error).to.include('ETIMEDOUT');
        expect(result.latency).to.be.null;
      });
    });

    it('should measure response time accurately', async () => {
      let callCount = 0;
      axiosStub.callsFake(() => {
        return new Promise(resolve => {
          setTimeout(() => {
                resolve({ status: 200 });
          }, 50); // 50ms delay
        });
      });

      const results = await websiteTest.testAllWebsites(TEST_NETWORK);

      results.forEach((result: any) => {
        expect(result.latency).to.be.at.least(40); // Allow some variance
        expect(result.latency).to.be.at.most(100);
      });
    });
  });

  describe('Speed Test Feature', () => {
    let speedTest: SpeedTest;
    let execStub: sinon.SinonStub;

    beforeEach(() => {
      speedTest = new SpeedTest(db);
      execStub = sandbox.stub(require('child_process'), 'exec');
    });

    it('should successfully run speed test', async () => {
      const mockOutput = JSON.stringify({
        download: 104857600, // 100 Mbps in bytes/s
        upload: 52428800,    // 50 Mbps in bytes/s
        ping: 20.5,
        server: {
          name: 'Test Server',
          location: 'Test Location'
        }
      });

      execStub.callsArgWith(1, null, mockOutput);

      const result = await speedTest.runTest('scheduled', TEST_NETWORK);

      expect(result).to.deep.include({
        downloadSpeed: 100,
        uploadSpeed: 50,
        ping: 20.5,
        server: 'Test Server - Test Location',
        success: true,
        triggerReason: 'scheduled'
      });
    });

    it('should handle speed test failures', async () => {
      execStub.callsArgWith(1, new Error('speedtest-cli not found'));

      const result = await speedTest.runTest('manual', TEST_NETWORK);

      expect(result).to.include({
        success: false,
        triggerReason: 'manual'
      });
      expect(result.error).to.include('speedtest-cli not found');
      expect(result.downloadSpeed).to.be.null;
      expect(result.uploadSpeed).to.be.null;
    });

    it('should handle invalid JSON output', async () => {
      execStub.callsArgWith(1, null, 'Invalid JSON output');

      const result = await speedTest.runTest('anomaly', TEST_NETWORK);

      expect(result.success).to.be.false;
      expect(result.error).to.include('Failed to parse');
    });

    it('should convert speeds to Mbps correctly', async () => {
      const mockOutput = JSON.stringify({
        download: 1048576,   // 1 Mbps in bytes/s
        upload: 524288,      // 0.5 Mbps in bytes/s
        ping: 15
      });

      execStub.callsArgWith(1, null, mockOutput);

      const result = await speedTest.runTest('scheduled', TEST_NETWORK);

      expect(result.downloadSpeed).to.equal(1);
      expect(result.uploadSpeed).to.equal(0.5);
    });

    it('should store results with trigger reason', async () => {
      const mockOutput = JSON.stringify({
        download: 104857600,
        upload: 52428800,
        ping: 20.5
      });

      execStub.callsArgWith(1, null, mockOutput);

      await speedTest.runTest('anomaly', TEST_NETWORK);

      const queryResult: any[] = await new Promise((resolve, reject) => {
        (db as any).db.all('SELECT * FROM speed_tests', (err: Error, rows: any[]) => {
          if (err) reject(err);
          else resolve(rows);
        });
      });

      expect(queryResult).to.have.lengthOf(1);
      expect(queryResult[0].trigger_reason).to.equal('anomaly');
    });
  });

  describe('Database Integration', () => {
    it('should initialize all required tables', async () => {
      const tables = await new Promise<string[]>((resolve, reject) => {
        (db as any).db.all(
          "SELECT name FROM sqlite_master WHERE type='table'",
          (err: Error, rows: any[]) => {
            if (err) reject(err);
            else resolve(rows.map(r => r.name));
          }
        );
      });

      expect(tables).to.include.members([
        'dns_queries',
        'ping_results',
        'website_tests',
        'speed_tests',
        'latency_baselines'
      ]);
    });

    it('should handle concurrent writes', async () => {
      const promises = [];
      
      for (let i = 0; i < 10; i++) {
        promises.push(db.insertDnsQuery('8.8.8.8', 'test.com', 20 + i, null, TEST_NETWORK));
        promises.push(db.insertPingResult('1.1.1.1', 15 + i, 0, null, TEST_NETWORK));
      }

      await Promise.all(promises);

      const dnsCount: any = await new Promise((resolve, reject) => {
        (db as any).db.get('SELECT COUNT(*) as count FROM dns_queries', (err: Error, row: any) => {
          if (err) reject(err);
          else resolve(row.count);
        });
      });

      const pingCount: any = await new Promise((resolve, reject) => {
        (db as any).db.get('SELECT COUNT(*) as count FROM ping_results', (err: Error, row: any) => {
          if (err) reject(err);
          else resolve(row.count);
        });
      });

      expect(dnsCount).to.equal(10);
      expect(pingCount).to.equal(10);
    });
  });
});
import { expect } from 'chai';
import { Database } from '../src/database';
import { DnsTest } from '../src/dnsTest';
import { PingTest } from '../src/pingTest';
import { WebsiteTest } from '../src/websiteTest';
import * as fs from 'fs';
import * as path from 'path';

describe('Anomaly Detection Tests', () => {
  let db: Database;
  let dnsTest: DnsTest;
  let pingTest: PingTest;
  let websiteTest: WebsiteTest;
  
  beforeEach(async () => {
    // Create test database
    const testDbPath = path.join(__dirname, 'test-anomaly.db');
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    
    db = new Database(testDbPath);
    await db.initialize();
    
    dnsTest = new DnsTest(db);
    pingTest = new PingTest(db);
    websiteTest = new WebsiteTest(db);
  });

  afterEach(() => {
    db.close();
  });

  describe('DNS Anomaly Detection', () => {
    it('should detect anomaly when latency doubles', async () => {
      // Set baseline
      await db.updateBaseline('dns', '8.8.8.8', 20);
      
      const results = [{
        server: '8.8.8.8',
        query: 'google.com',
        latency: 45, // More than double
        error: null,
        success: true
      }];
      
      const hasAnomaly = await dnsTest.checkForAnomalies(results);
      expect(hasAnomaly).to.be.true;
    });

    it('should not detect anomaly when latency is normal', async () => {
      // Set baseline
      await db.updateBaseline('dns', '8.8.8.8', 20);
      
      const results = [{
        server: '8.8.8.8',
        query: 'google.com',
        latency: 25, // Within threshold
        error: null,
        success: true
      }];
      
      const hasAnomaly = await dnsTest.checkForAnomalies(results);
      expect(hasAnomaly).to.be.false;
    });

    it('should skip anomaly check when no baseline exists', async () => {
      const results = [{
        server: '8.8.8.8',
        query: 'google.com',
        latency: 100,
        error: null,
        success: true
      }];
      
      const hasAnomaly = await dnsTest.checkForAnomalies(results);
      expect(hasAnomaly).to.be.false;
    });
  });

  describe('Ping Anomaly Detection', () => {
    it('should detect anomaly on failure', async () => {
      const results = [{
        host: '8.8.8.8',
        latency: null,
        packetLoss: 100,
        error: 'Host unreachable',
        success: false
      }];
      
      const hasAnomaly = await pingTest.checkForAnomalies(results);
      expect(hasAnomaly).to.be.true;
    });

    it('should detect anomaly when latency doubles', async () => {
      // Set baseline
      await db.updateBaseline('ping', '8.8.8.8', 15);
      
      const results = [{
        host: '8.8.8.8',
        latency: 35, // More than double
        packetLoss: 0,
        error: null,
        success: true
      }];
      
      const hasAnomaly = await pingTest.checkForAnomalies(results);
      expect(hasAnomaly).to.be.true;
    });
  });

  describe('Website Anomaly Detection', () => {
    it('should detect anomaly on HTTP error', async () => {
      const results = [{
        url: 'https://www.google.com',
        latency: 100,
        statusCode: 503,
        error: 'HTTP 503 Service Unavailable',
        success: false
      }];
      
      const hasAnomaly = await websiteTest.checkForAnomalies(results);
      expect(hasAnomaly).to.be.true;
    });

    it('should detect anomaly when response time doubles', async () => {
      // Set baseline
      await db.updateBaseline('website', 'https://www.google.com', 200);
      
      const results = [{
        url: 'https://www.google.com',
        latency: 450, // More than double
        statusCode: 200,
        error: null,
        success: true
      }];
      
      const hasAnomaly = await websiteTest.checkForAnomalies(results);
      expect(hasAnomaly).to.be.true;
    });
  });

  describe('Baseline Calculation', () => {
    it('should calculate running average for baseline', async () => {
      // First measurement
      await db.updateBaseline('dns', '8.8.8.8', 20);
      let baseline = await db.getBaseline('dns', '8.8.8.8');
      expect(baseline).to.equal(20);
      
      // Second measurement
      await db.updateBaseline('dns', '8.8.8.8', 30);
      baseline = await db.getBaseline('dns', '8.8.8.8');
      expect(baseline).to.equal(25); // (20 + 30) / 2
      
      // Third measurement
      await db.updateBaseline('dns', '8.8.8.8', 40);
      baseline = await db.getBaseline('dns', '8.8.8.8');
      expect(baseline).to.be.closeTo(30, 0.1); // (25*2 + 40) / 3
    });

    it('should maintain separate baselines for different targets', async () => {
      await db.updateBaseline('dns', '8.8.8.8', 20);
      await db.updateBaseline('dns', '1.1.1.1', 15);
      
      const baseline1 = await db.getBaseline('dns', '8.8.8.8');
      const baseline2 = await db.getBaseline('dns', '1.1.1.1');
      
      expect(baseline1).to.equal(20);
      expect(baseline2).to.equal(15);
    });

    it('should maintain separate baselines for different test types', async () => {
      await db.updateBaseline('dns', '8.8.8.8', 20);
      await db.updateBaseline('ping', '8.8.8.8', 15);
      
      const dnsBaseline = await db.getBaseline('dns', '8.8.8.8');
      const pingBaseline = await db.getBaseline('ping', '8.8.8.8');
      
      expect(dnsBaseline).to.equal(20);
      expect(pingBaseline).to.equal(15);
    });
  });
});
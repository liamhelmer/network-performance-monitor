import { expect } from 'chai';
import * as sinon from 'sinon';
import express from 'express';
import request from 'supertest';
import { WebServer } from '../../src/webServer';
import { Database } from '../../src/database';
import * as fs from 'fs';
import * as path from 'path';

describe('Web UI and API Regression Tests', () => {
  let webServer: WebServer;
  let db: Database;
  let app: express.Application;
  let sandbox: sinon.SinonSandbox;
  const testDbPath = path.join(__dirname, 'test-webui.db');
  const TEST_NETWORK = 'TestNetwork';

  beforeEach(async () => {
    sandbox = sinon.createSandbox();
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    
    db = new Database(testDbPath);
    await db.initialize();
    
    // Insert test data
    await insertTestData(db);
    
    webServer = new WebServer(db, 3001);
    app = (webServer as any).app;
  });

  afterEach(() => {
    sandbox.restore();
    db.close();
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
  });

  async function insertTestData(database: Database) {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 3600000);
    const oneDayAgo = new Date(now.getTime() - 86400000);
    const oneWeekAgo = new Date(now.getTime() - 604800000);

    // Insert ping data
    await database.insertPingResult('8.8.8.8', 15.5, 0, null, TEST_NETWORK);
    await database.insertPingResult('1.1.1.1', 12.3, 0, null, TEST_NETWORK);
    await database.insertPingResult('208.67.222.222', 18.7, 0, null, TEST_NETWORK);

    // Insert historical ping data
    const pingTimestamps = [oneHourAgo, oneDayAgo, oneWeekAgo];
    for (const timestamp of pingTimestamps) {
      await new Promise((resolve, reject) => {
        (database as any).db.run(
          `INSERT INTO ping_results (timestamp, host, latency, packet_loss, success, network_name) 
           VALUES (?, ?, ?, ?, ?, ?)`,
          [timestamp.toISOString(), '8.8.8.8', 14 + Math.random() * 6, 0, 1, TEST_NETWORK],
          (err: Error) => err ? reject(err) : resolve(undefined)
        );
      });
    }

    // Insert speed test data
    await database.insertSpeedTest(100.5, 50.2, 20.1, 'Test Server', null, 'scheduled', TEST_NETWORK);
    await database.insertSpeedTest(95.3, 48.7, 22.5, 'Test Server', null, 'scheduled', TEST_NETWORK);

    // Insert historical speed data
    for (const timestamp of pingTimestamps) {
      await new Promise((resolve, reject) => {
        (database as any).db.run(
          `INSERT INTO speed_tests (timestamp, download_speed, upload_speed, ping, success, trigger_reason, network_name) 
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [timestamp.toISOString(), 90 + Math.random() * 20, 45 + Math.random() * 10, 18 + Math.random() * 5, 1, 'scheduled', TEST_NETWORK],
          (err: Error) => err ? reject(err) : resolve(undefined)
        );
      });
    }
  }

  describe('Static File Serving', () => {
    it('should serve index.html', async () => {
      const response = await request(app)
        .get('/')
        .expect(200);

      expect(response.type).to.include('text/html');
    });

    it('should serve CSS files', async () => {
      const response = await request(app)
        .get('/style.css')
        .expect(200);

      expect(response.type).to.include('text/css');
    });

    it('should serve JavaScript files', async () => {
      const response = await request(app)
        .get('/app.js')
        .expect(200);

      expect(response.type).to.include('application/javascript');
    });
  });

  describe('Ping Data API', () => {
    it('should return all ping data without date parameters', async () => {
      const response = await request(app)
        .get('/api/ping-data')
        .expect(200);

      expect(response.body).to.be.an('array');
      expect(response.body.length).to.be.at.least(6); // 3 recent + 3 historical
      expect(response.body[0]).to.have.all.keys('timestamp', 'host', 'latency', 'packet_loss');
    });

    it('should filter ping data by date range', async () => {
      const twoDaysAgo = new Date(Date.now() - 172800000);
      const now = new Date();

      const response = await request(app)
        .get('/api/ping-data')
        .query({
          start: twoDaysAgo.toISOString(),
          end: now.toISOString()
        })
        .expect(200);

      expect(response.body).to.be.an('array');
      response.body.forEach((item: any) => {
        const itemDate = new Date(item.timestamp);
        expect(itemDate.getTime()).to.be.at.least(twoDaysAgo.getTime());
        expect(itemDate.getTime()).to.be.at.most(now.getTime());
      });
    });

    it('should handle invalid date parameters gracefully', async () => {
      const response = await request(app)
        .get('/api/ping-data')
        .query({
          start: 'invalid-date',
          end: 'also-invalid'
        })
        .expect(200);

      expect(response.body).to.be.an('array');
    });

    it('should return data sorted by timestamp', async () => {
      const response = await request(app)
        .get('/api/ping-data')
        .expect(200);

      for (let i = 1; i < response.body.length; i++) {
        const prevTime = new Date(response.body[i - 1].timestamp).getTime();
        const currTime = new Date(response.body[i].timestamp).getTime();
        expect(currTime).to.be.at.least(prevTime);
      }
    });
  });

  describe('Speed Data API', () => {
    it('should return all speed data without date parameters', async () => {
      const response = await request(app)
        .get('/api/speed-data')
        .expect(200);

      expect(response.body).to.be.an('array');
      expect(response.body.length).to.be.at.least(5); // 2 recent + 3 historical
      expect(response.body[0]).to.have.all.keys('timestamp', 'download_speed', 'upload_speed', 'ping');
    });

    it('should filter speed data by date range', async () => {
      const twoHoursAgo = new Date(Date.now() - 7200000);
      const now = new Date();

      const response = await request(app)
        .get('/api/speed-data')
        .query({
          start: twoHoursAgo.toISOString(),
          end: now.toISOString()
        })
        .expect(200);

      expect(response.body).to.be.an('array');
      response.body.forEach((item: any) => {
        const itemDate = new Date(item.timestamp);
        expect(itemDate.getTime()).to.be.at.least(twoHoursAgo.getTime());
        expect(itemDate.getTime()).to.be.at.most(now.getTime());
      });
    });
  });

  describe('Averages API', () => {
    it('should return 30-day averages', async () => {
      const response = await request(app)
        .get('/api/averages')
        .expect(200);

      expect(response.body).to.have.all.keys('avgPingLatency', 'avgDownloadSpeed', 'avgUploadSpeed');
      expect(response.body.avgPingLatency).to.be.a('number').and.be.at.least(0);
      expect(response.body.avgDownloadSpeed).to.be.a('number').and.be.at.least(0);
      expect(response.body.avgUploadSpeed).to.be.a('number').and.be.at.least(0);
    });

    it('should handle empty data gracefully', async () => {
      // Clear all data
      await new Promise((resolve, reject) => {
        (db as any).db.run('DELETE FROM ping_results', (err: Error) => err ? reject(err) : resolve(undefined));
      });
      await new Promise((resolve, reject) => {
        (db as any).db.run('DELETE FROM speed_tests', (err: Error) => err ? reject(err) : resolve(undefined));
      });

      const response = await request(app)
        .get('/api/averages')
        .expect(200);

      expect(response.body.avgPingLatency).to.equal(0);
      expect(response.body.avgDownloadSpeed).to.equal(0);
      expect(response.body.avgUploadSpeed).to.equal(0);
    });
  });

  describe('Data Range API', () => {
    it('should return the correct data range', async () => {
      const response = await request(app)
        .get('/api/data-range')
        .expect(200);

      expect(response.body).to.have.all.keys('start', 'end');
      expect(response.body.start).to.be.a('string');
      expect(response.body.end).to.be.a('string');

      const start = new Date(response.body.start);
      const end = new Date(response.body.end);
      expect(end.getTime()).to.be.at.least(start.getTime());
    });
  });

  describe('Error Handling', () => {
    it('should handle database errors gracefully', async () => {
      // Stub database method to throw error
      sandbox.stub((db as any).db, 'all').callsArgWith(2, new Error('Database error'));

      const response = await request(app)
        .get('/api/ping-data')
        .expect(500);

      expect(response.body).to.have.property('error');
      expect(response.body.error).to.include('Failed to fetch ping data');
    });

    it('should handle 404 for non-existent routes', async () => {
      await request(app)
        .get('/api/non-existent')
        .expect(404);
    });
  });

  describe('Performance and Load', () => {
    it('should handle multiple concurrent requests', async () => {
      const requests = [];
      
      for (let i = 0; i < 10; i++) {
        requests.push(request(app).get('/api/ping-data'));
        requests.push(request(app).get('/api/speed-data'));
        requests.push(request(app).get('/api/averages'));
      }

      const responses = await Promise.all(requests);
      
      responses.forEach((response: any) => {
        expect(response.status).to.equal(200);
      });
    });

    it('should efficiently query large datasets', async () => {
      // Insert a large amount of test data
      const promises = [];
      for (let i = 0; i < 1000; i++) {
        const timestamp = new Date(Date.now() - i * 60000); // Every minute
        promises.push(
          new Promise((resolve, reject) => {
            (db as any).db.run(
              `INSERT INTO ping_results (timestamp, host, latency, packet_loss, success) 
               VALUES (?, ?, ?, ?, ?)`,
              [timestamp.toISOString(), '8.8.8.8', 10 + Math.random() * 20, 0, 1],
              (err: Error) => err ? reject(err) : resolve(undefined)
            );
          })
        );
      }
      await Promise.all(promises);

      const startTime = Date.now();
      const response = await request(app)
        .get('/api/ping-data')
        .expect(200);

      const duration = Date.now() - startTime;
      expect(duration).to.be.below(1000); // Should complete within 1 second
      expect(response.body.length).to.be.at.least(1000);
    });
  });

  describe('Date Filtering Edge Cases', () => {
    it('should handle future dates correctly', async () => {
      const futureDate = new Date(Date.now() + 86400000); // Tomorrow

      const response = await request(app)
        .get('/api/ping-data')
        .query({
          start: futureDate.toISOString(),
          end: futureDate.toISOString()
        })
        .expect(200);

      expect(response.body).to.be.an('array').with.lengthOf(0);
    });

    it('should handle very old dates correctly', async () => {
      const veryOldDate = new Date('1970-01-01');
      const oldDate = new Date(Date.now() - 365 * 86400000); // 1 year ago

      const response = await request(app)
        .get('/api/ping-data')
        .query({
          start: veryOldDate.toISOString(),
          end: oldDate.toISOString()
        })
        .expect(200);

      // Should only return data older than 1 year (which we don't have)
      expect(response.body).to.be.an('array');
      response.body.forEach((item: any) => {
        const itemDate = new Date(item.timestamp);
        expect(itemDate.getTime()).to.be.below(oldDate.getTime());
      });
    });
  });
});
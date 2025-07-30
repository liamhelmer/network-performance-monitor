import express from 'express';
import { Database } from './database';
import * as path from 'path';
import { logger } from './logger';
import { NetworkDetector } from './networkInfo';
import { SpeedTest } from './speedTest';

export class WebServer {
  private app: express.Application;
  private db: Database;
  private port: number;
  private server: any;
  private networkDetector: NetworkDetector;
  private speedTest: SpeedTest;

  constructor(db: Database, port: number = 3000) {
    this.db = db;
    this.port = port;
    this.app = express();
    this.app.use(express.json()); // Add JSON body parser
    this.networkDetector = NetworkDetector.getInstance();
    this.speedTest = new SpeedTest(db);
    this.setupRoutes();
  }

  private setupRoutes(): void {
    // Serve static files
    this.app.use(express.static(path.join(__dirname, '..', '..', 'public')));

    // API endpoints
    this.app.get('/api/ping-data', async (req, res) => {
      try {
        const { start, end, network } = req.query;
        const data = await this.getPingData(
          start ? new Date(start as string) : undefined,
          end ? new Date(end as string) : undefined,
          network as string | undefined
        );
        res.json(data);
      } catch (error) {
        logger.error('Error fetching ping data:', error);
        res.status(500).json({ error: 'Failed to fetch ping data' });
      }
    });

    this.app.get('/api/speed-data', async (req, res) => {
      try {
        const { start, end, network } = req.query;
        const data = await this.getSpeedData(
          start ? new Date(start as string) : undefined,
          end ? new Date(end as string) : undefined,
          network as string | undefined
        );
        res.json(data);
      } catch (error) {
        logger.error('Error fetching speed data:', error);
        res.status(500).json({ error: 'Failed to fetch speed data' });
      }
    });

    this.app.get('/api/website-data', async (req, res) => {
      try {
        const { start, end, network } = req.query;
        const data = await this.getWebsiteData(
          start ? new Date(start as string) : undefined,
          end ? new Date(end as string) : undefined,
          network as string | undefined
        );
        res.json(data);
      } catch (error) {
        logger.error('Error fetching website data:', error);
        res.status(500).json({ error: 'Failed to fetch website data' });
      }
    });

    this.app.get('/api/averages', async (req, res) => {
      try {
        const { network, start, end } = req.query;
        const averages = await this.getAverages(
          network as string | undefined,
          start ? new Date(start as string) : undefined,
          end ? new Date(end as string) : undefined
        );
        res.json(averages);
      } catch (error) {
        logger.error('Error fetching averages:', error);
        res.status(500).json({ error: 'Failed to fetch averages' });
      }
    });

    this.app.get('/api/data-range', async (req, res) => {
      try {
        const range = await this.getDataRange();
        res.json(range);
      } catch (error) {
        logger.error('Error fetching data range:', error);
        res.status(500).json({ error: 'Failed to fetch data range' });
      }
    });

    this.app.get('/api/networks', async (req, res) => {
      try {
        const networks = await this.db.getNetworkNames();
        res.json(networks);
      } catch (error) {
        logger.error('Error fetching networks:', error);
        res.status(500).json({ error: 'Failed to fetch networks' });
      }
    });

    this.app.get('/api/current-network', async (req, res) => {
      try {
        // Use cached network info for UI to avoid excessive detection
        const networkInfo = await this.networkDetector.getCurrentNetwork(false);
        res.json(networkInfo);
      } catch (error) {
        logger.error('Error fetching current network:', error);
        res.status(500).json({ error: 'Failed to fetch current network' });
      }
    });

    this.app.post('/api/trigger-speed-test', async (req, res) => {
      try {
        logger.info('Manual speed test triggered via UI');
        
        // Get current network info (use cache for manual tests)
        const networkInfo = await this.networkDetector.getCurrentNetwork(false);
        const networkName = networkInfo.name;
        
        // Run speed test
        const result = await this.speedTest.runTest('manual', networkName);
        
        // Format the result
        const formattedResult = {
          success: !result.error,
          downloadSpeed: result.downloadSpeed,
          uploadSpeed: result.uploadSpeed,
          ping: result.ping,
          server: result.server,
          timestamp: new Date().toISOString(),
          network: networkName,
          error: result.error
        };
        
        logger.info(this.speedTest.formatResult(result));
        res.json(formattedResult);
      } catch (error) {
        logger.error('Error running manual speed test:', error);
        res.status(500).json({ error: 'Failed to run speed test', details: error instanceof Error ? error.message : 'Unknown error' });
      }
    });
  }

  private async getPingData(start?: Date, end?: Date, network?: string): Promise<any[]> {
    return new Promise((resolve, reject) => {
      let query = 'SELECT timestamp, host, latency, packet_loss, network_name FROM ping_results WHERE success = 1';
      const params: any[] = [];

      if (network) {
        query += ' AND network_name = ?';
        params.push(network);
      }

      if (start || end) {
        // Convert dates to UTC string format that matches database storage
        query += ' AND datetime(timestamp) BETWEEN datetime(?) AND datetime(?)';
        params.push(
          start ? start.toISOString().replace('T', ' ').replace('Z', '') : '1970-01-01 00:00:00',
          end ? end.toISOString().replace('T', ' ').replace('Z', '') : new Date().toISOString().replace('T', ' ').replace('Z', '')
        );
      }

      query += ' ORDER BY timestamp ASC';

      (this.db as any).db.all(query, params, (err: Error, rows: any[]) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  private async getWebsiteData(start?: Date, end?: Date, network?: string): Promise<any[]> {
    return new Promise((resolve, reject) => {
      let query = 'SELECT timestamp, url, latency, status_code, network_name FROM website_tests WHERE success = 1';
      const params: any[] = [];

      if (network) {
        query += ' AND network_name = ?';
        params.push(network);
      }

      if (start || end) {
        // Convert dates to UTC string format that matches database storage
        query += ' AND datetime(timestamp) BETWEEN datetime(?) AND datetime(?)';
        params.push(
          start ? start.toISOString().replace('T', ' ').replace('Z', '') : '1970-01-01 00:00:00',
          end ? end.toISOString().replace('T', ' ').replace('Z', '') : new Date().toISOString().replace('T', ' ').replace('Z', '')
        );
      }
      
      query += ' ORDER BY timestamp ASC';
      
      (this.db as any).db.all(query, params, (err: Error, rows: any[]) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  private async getSpeedData(start?: Date, end?: Date, network?: string): Promise<any[]> {
    return new Promise((resolve, reject) => {
      let query = 'SELECT timestamp, download_speed, upload_speed, ping, server, trigger_reason, network_name FROM speed_tests WHERE success = 1';
      const params: any[] = [];

      if (network) {
        query += ' AND network_name = ?';
        params.push(network);
      }

      if (start || end) {
        // Convert dates to UTC string format that matches database storage
        query += ' AND datetime(timestamp) BETWEEN datetime(?) AND datetime(?)';
        params.push(
          start ? start.toISOString().replace('T', ' ').replace('Z', '') : '1970-01-01 00:00:00',
          end ? end.toISOString().replace('T', ' ').replace('Z', '') : new Date().toISOString().replace('T', ' ').replace('Z', '')
        );
      }

      query += ' ORDER BY timestamp ASC';

      (this.db as any).db.all(query, params, (err: Error, rows: any[]) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  private async getAverages(network?: string, start?: Date, end?: Date): Promise<any> {
    // Default to last 30 days if no time range specified
    if (!start && !end) {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      start = thirtyDaysAgo;
      end = new Date();
    } else {
      // Ensure both start and end are defined
      if (!start) {
        start = new Date('1970-01-01');
      }
      if (!end) {
        end = new Date();
      }
    }

    return new Promise((resolve, reject) => {
      // Build queries with optional network filter and time range
      let pingQuery = `
        SELECT AVG(latency) as avg_latency 
        FROM ping_results 
        WHERE success = 1 AND datetime(timestamp) BETWEEN datetime(?) AND datetime(?)
      `;
      let speedQuery = `
        SELECT 
          AVG(download_speed) as avg_download,
          AVG(upload_speed) as avg_upload
        FROM speed_tests 
        WHERE success = 1 AND datetime(timestamp) BETWEEN datetime(?) AND datetime(?)
      `;
      let websiteQuery = `
        SELECT AVG(latency) as avg_website_latency 
        FROM website_tests 
        WHERE success = 1 AND datetime(timestamp) BETWEEN datetime(?) AND datetime(?)
      `;

      const pingParams = [
        start.toISOString().replace('T', ' ').replace('Z', ''),
        end.toISOString().replace('T', ' ').replace('Z', '')
      ];
      const speedParams = [
        start.toISOString().replace('T', ' ').replace('Z', ''),
        end.toISOString().replace('T', ' ').replace('Z', '')
      ];
      const websiteParams = [
        start.toISOString().replace('T', ' ').replace('Z', ''),
        end.toISOString().replace('T', ' ').replace('Z', '')
      ];

      if (network) {
        pingQuery += ' AND network_name = ?';
        speedQuery += ' AND network_name = ?';
        websiteQuery += ' AND network_name = ?';
        pingParams.push(network);
        speedParams.push(network);
        websiteParams.push(network);
      }

      const result: any = {};

      (this.db as any).db.get(pingQuery, pingParams, (err: Error, row: any) => {
        if (err) return reject(err);
        result.avgPingLatency = row?.avg_latency || 0;

        (this.db as any).db.get(speedQuery, speedParams, (err: Error, row: any) => {
          if (err) return reject(err);
          result.avgDownloadSpeed = row?.avg_download || 0;
          result.avgUploadSpeed = row?.avg_upload || 0;

          (this.db as any).db.get(websiteQuery, websiteParams, (err: Error, row: any) => {
            if (err) return reject(err);
            result.avgWebsiteLatency = row?.avg_website_latency || 0;
            resolve(result);
          });
        });
      });
    });
  }

  private async getDataRange(): Promise<any> {
    return new Promise((resolve, reject) => {
      const query = `
        SELECT 
          MIN(min_ts) as start,
          MAX(max_ts) as end
        FROM (
          SELECT MIN(timestamp) as min_ts, MAX(timestamp) as max_ts FROM ping_results
          UNION ALL
          SELECT MIN(timestamp) as min_ts, MAX(timestamp) as max_ts FROM speed_tests
        )
      `;

      (this.db as any).db.get(query, (err: Error, row: any) => {
        if (err) reject(err);
        else resolve({ start: row.start, end: row.end });
      });
    });
  }

  start(): void {
    this.server = this.app.listen(this.port, () => {
      logger.info(`Web UI server running at http://localhost:${this.port}`);
      console.log(`Web UI available at http://localhost:${this.port}`);
    });
  }

  stop(): void {
    if (this.server) {
      this.server.close(() => {
        logger.info('Web UI server stopped');
      });
    }
  }
}
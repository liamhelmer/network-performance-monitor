import * as ping from 'ping';
import { config } from './config';
import { Database } from './database';
import { logTestResult } from './logger';

export interface PingTestResult {
  host: string;
  latency: number | null;
  packetLoss: number | null;
  error: string | null;
  success: boolean;
}

export class PingTest {
  private db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  async testHost(host: string, networkName: string): Promise<PingTestResult> {
    const result: PingTestResult = {
      host,
      latency: null,
      packetLoss: null,
      error: null,
      success: false
    };

    try {
      const res = await ping.promise.probe(host, {
        timeout: 10,
        extra: ['-c', '4'] // Send 4 packets
      });

      if (res.alive) {
        result.latency = res.avg ? parseFloat(res.avg) : null;
        result.packetLoss = res.packetLoss ? parseFloat(res.packetLoss) : 0;
        result.success = true;
      } else {
        result.error = 'Host unreachable';
      }
    } catch (error) {
      result.error = error instanceof Error ? error.message : 'Unknown error';
    }

    // Log the result
    logTestResult('PING', host, result.success, result.latency || undefined, result.error || undefined);

    // Store in database
    await this.db.insertPingResult(host, result.latency, result.packetLoss, result.error, networkName);

    // Update baseline if successful
    if (result.success && result.latency !== null) {
      await this.db.updateBaseline('ping', host, result.latency);
    }

    return result;
  }

  async testAllHosts(networkName: string): Promise<PingTestResult[]> {
    const results: PingTestResult[] = [];
    
    // Use DNS servers as ping targets
    for (const server of config.dns.servers) {
      const result = await this.testHost(server, networkName);
      results.push(result);
    }

    return results;
  }

  async checkForAnomalies(results: PingTestResult[]): Promise<boolean> {
    let anomalyDetected = false;

    for (const result of results) {
      if (!result.success || result.latency === null) {
        // Any failure is an anomaly
        anomalyDetected = true;
        continue;
      }

      const baseline = await this.db.getBaseline('ping', result.host);
      if (baseline !== null && result.latency > baseline * config.thresholds.latencyMultiplier) {
        anomalyDetected = true;
        logTestResult('PING_ANOMALY', result.host, false, result.latency, `Latency ${result.latency}ms exceeds threshold (baseline: ${baseline}ms)`);
      }
    }

    return anomalyDetected;
  }
}
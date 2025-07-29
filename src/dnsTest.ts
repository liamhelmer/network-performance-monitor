import * as dns from 'dns/promises';
import { config } from './config';
import { Database } from './database';
import { logTestResult } from './logger';

export interface DnsTestResult {
  server: string;
  query: string;
  latency: number | null;
  error: string | null;
  success: boolean;
}

export class DnsTest {
  private db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  async testServer(server: string, query: string, networkName: string): Promise<DnsTestResult> {
    const resolver = new dns.Resolver();
    resolver.setServers([server]);
    
    const startTime = Date.now();
    const result: DnsTestResult = {
      server,
      query,
      latency: null,
      error: null,
      success: false
    };

    try {
      await resolver.resolve4(query);
      result.latency = Date.now() - startTime;
      result.success = true;
    } catch (error) {
      result.error = error instanceof Error ? error.message : 'Unknown error';
    }

    // Log the result
    logTestResult('DNS', server, result.success, result.latency || undefined, result.error || undefined);

    // Store in database
    await this.db.insertDnsQuery(server, query, result.latency, result.error, networkName);

    // Update baseline if successful
    if (result.success && result.latency !== null) {
      await this.db.updateBaseline('dns', server, result.latency);
    }

    return result;
  }

  async testAllServers(networkName: string): Promise<DnsTestResult[]> {
    const results: DnsTestResult[] = [];
    
    for (const server of config.dns.servers) {
      const result = await this.testServer(server, config.dns.query, networkName);
      results.push(result);
    }

    return results;
  }

  async checkForAnomalies(results: DnsTestResult[]): Promise<boolean> {
    let anomalyDetected = false;

    for (const result of results) {
      if (!result.success || result.latency === null) continue;

      const baseline = await this.db.getBaseline('dns', result.server);
      if (baseline !== null && result.latency > baseline * config.thresholds.latencyMultiplier) {
        anomalyDetected = true;
        logTestResult('DNS_ANOMALY', result.server, false, result.latency, `Latency ${result.latency}ms exceeds threshold (baseline: ${baseline}ms)`);
      }
    }

    return anomalyDetected;
  }
}
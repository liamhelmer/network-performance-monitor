import axios from 'axios';
import { config } from './config';
import { Database } from './database';
import { logTestResult } from './logger';

export interface WebsiteTestResult {
  url: string;
  latency: number | null;
  statusCode: number | null;
  error: string | null;
  success: boolean;
}

export class WebsiteTest {
  private db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  async testWebsite(url: string, networkName: string): Promise<WebsiteTestResult> {
    const result: WebsiteTestResult = {
      url,
      latency: null,
      statusCode: null,
      error: null,
      success: false
    };

    const startTime = Date.now();

    try {
      const response = await axios.get(url, {
        timeout: 30000, // 30 second timeout
        validateStatus: () => true, // Don't throw on any status code
        maxRedirects: 5
      });

      result.latency = Date.now() - startTime;
      result.statusCode = response.status;
      result.success = response.status >= 200 && response.status < 400;

      if (!result.success) {
        result.error = `HTTP ${response.status} ${response.statusText}`;
      }
    } catch (error) {
      result.latency = Date.now() - startTime;
      
      if (axios.isAxiosError(error)) {
        if (error.code === 'ECONNABORTED') {
          result.error = 'Request timeout';
        } else if (error.code === 'ENOTFOUND') {
          result.error = 'DNS lookup failed';
        } else if (error.code === 'ECONNREFUSED') {
          result.error = 'Connection refused';
        } else {
          result.error = error.message;
        }
      } else {
        result.error = error instanceof Error ? error.message : 'Unknown error';
      }
    }

    // Log the result
    logTestResult('WEBSITE', url, result.success, result.latency || undefined, result.error || undefined);

    // Store in database
    await this.db.insertWebsiteTest(url, result.latency, result.statusCode, result.error, networkName);

    // Update baseline if successful
    if (result.success && result.latency !== null) {
      await this.db.updateBaseline('website', url, result.latency);
    }

    return result;
  }

  async testAllWebsites(networkName: string): Promise<WebsiteTestResult[]> {
    const results: WebsiteTestResult[] = [];
    
    for (const url of config.websites) {
      const result = await this.testWebsite(url, networkName);
      results.push(result);
    }

    return results;
  }

  async checkForAnomalies(results: WebsiteTestResult[]): Promise<boolean> {
    let anomalyDetected = false;

    for (const result of results) {
      if (!result.success || result.latency === null) {
        // Any failure is an anomaly
        anomalyDetected = true;
        continue;
      }

      const baseline = await this.db.getBaseline('website', result.url);
      if (baseline !== null && result.latency > baseline * config.thresholds.latencyMultiplier) {
        anomalyDetected = true;
        logTestResult('WEBSITE_ANOMALY', result.url, false, result.latency, `Latency ${result.latency}ms exceeds threshold (baseline: ${baseline}ms)`);
      }
    }

    return anomalyDetected;
  }
}
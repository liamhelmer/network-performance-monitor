import { exec } from 'child_process';
import { promisify } from 'util';
import * as os from 'os';

const execAsync = promisify(exec);

export interface NetworkInfo {
  name: string;
  isWifi: boolean;
  interface: string;
  gateway: string;
}

export class NetworkDetector {
  private static instance: NetworkDetector;
  private currentNetwork: NetworkInfo | null = null;
  private lastCheck: number = 0;
  private readonly CACHE_DURATION = 60000; // 1 minute cache

  static getInstance(): NetworkDetector {
    if (!NetworkDetector.instance) {
      NetworkDetector.instance = new NetworkDetector();
    }
    return NetworkDetector.instance;
  }

  async getCurrentNetwork(): Promise<NetworkInfo> {
    const now = Date.now();
    if (this.currentNetwork && (now - this.lastCheck) < this.CACHE_DURATION) {
      return this.currentNetwork;
    }

    this.currentNetwork = await this.detectNetwork();
    this.lastCheck = now;
    return this.currentNetwork;
  }

  private async detectNetwork(): Promise<NetworkInfo> {
    const platform = os.platform();
    
    if (platform === 'darwin') {
      return this.detectNetworkMacOS();
    } else if (platform === 'linux') {
      return this.detectNetworkLinux();
    } else if (platform === 'win32') {
      return this.detectNetworkWindows();
    } else {
      return {
        name: 'Unknown Network',
        isWifi: false,
        interface: 'unknown',
        gateway: 'unknown'
      };
    }
  }

  private async detectNetworkMacOS(): Promise<NetworkInfo> {
    try {
      // Get default route
      const { stdout: routeOutput } = await execAsync('route -n get default');
      const gatewayMatch = routeOutput.match(/gateway:\s+(\S+)/);
      const interfaceMatch = routeOutput.match(/interface:\s+(\S+)/);
      
      if (!gatewayMatch || !interfaceMatch) {
        throw new Error('Could not determine default route');
      }

      const gateway = gatewayMatch[1];
      const iface = interfaceMatch[1];

      // Try multiple methods to detect WiFi SSID
      let ssid: string | null = null;
      
      // Method 1: Try system_profiler (most reliable)
      try {
        const { stdout: profilerOutput } = await execAsync('system_profiler SPAirPortDataType 2>/dev/null');
        const lines = profilerOutput.split('\n');
        let foundCurrentNetwork = false;
        
        for (const line of lines) {
          if (line.includes('Current Network Information:')) {
            foundCurrentNetwork = true;
          } else if (foundCurrentNetwork && line.match(/^\s+\S+:$/) && !line.includes('Current Network Information:')) {
            // This is the SSID line (indented, ends with colon)
            const ssidMatch = line.match(/^\s+(.+):$/);
            if (ssidMatch && ssidMatch[1]) {
              ssid = ssidMatch[1].trim();
              break;
            }
          }
        }
      } catch {
        // Ignore errors and try next method
      }
      
      // Method 2: Try networksetup
      if (!ssid) {
        try {
          const { stdout: networkOutput } = await execAsync(`networksetup -getairportnetwork ${iface} 2>/dev/null`);
          const networkMatch = networkOutput.match(/Current Wi-Fi Network:\s+(.+)/);
          if (networkMatch && networkMatch[1]) {
            ssid = networkMatch[1].trim();
          }
        } catch {
          // Ignore errors and try next method
        }
      }
      
      // Method 3: Try deprecated airport command as fallback
      if (!ssid) {
        try {
          const { stdout: airportOutput } = await execAsync('/System/Library/PrivateFrameworks/Apple80211.framework/Versions/Current/Resources/airport -I 2>/dev/null');
          const ssidMatch = airportOutput.match(/\s+SSID:\s+(.+)/);
          if (ssidMatch && ssidMatch[1]) {
            ssid = ssidMatch[1].trim();
          }
        } catch {
          // Ignore errors
        }
      }

      if (ssid) {
        // It's Wi-Fi, use SSID as network name
        return {
          name: ssid,
          isWifi: true,
          interface: iface,
          gateway: gateway
        };
      } else {
        // Not Wi-Fi or couldn't detect SSID, use interface and gateway
        return {
          name: `${iface} (${gateway})`,
          isWifi: false,
          interface: iface,
          gateway: gateway
        };
      }
    } catch (error) {
      console.error('Error detecting network on macOS:', error);
      return {
        name: 'Unknown Network',
        isWifi: false,
        interface: 'unknown',
        gateway: 'unknown'
      };
    }
  }

  private async detectNetworkLinux(): Promise<NetworkInfo> {
    try {
      // Get default route
      const { stdout: routeOutput } = await execAsync('ip route show default');
      const routeMatch = routeOutput.match(/default via (\S+) dev (\S+)/);
      
      if (!routeMatch) {
        throw new Error('Could not determine default route');
      }

      const gateway = routeMatch[1];
      const iface = routeMatch[2];

      // Check if it's Wi-Fi
      try {
        const { stdout: iwOutput } = await execAsync(`iwconfig ${iface} 2>/dev/null`);
        const ssidMatch = iwOutput.match(/ESSID:"([^"]+)"/);
        
        if (ssidMatch && ssidMatch[1]) {
          // It's Wi-Fi, use SSID as network name
          return {
            name: ssidMatch[1],
            isWifi: true,
            interface: iface,
            gateway: gateway
          };
        }
      } catch {
        // Not Wi-Fi or iwconfig not available
      }

      // Not Wi-Fi, use interface and gateway
      return {
        name: `${iface} (${gateway})`,
        isWifi: false,
        interface: iface,
        gateway: gateway
      };
    } catch (error) {
      console.error('Error detecting network on Linux:', error);
      return {
        name: 'Unknown Network',
        isWifi: false,
        interface: 'unknown',
        gateway: 'unknown'
      };
    }
  }

  private async detectNetworkWindows(): Promise<NetworkInfo> {
    try {
      // Get default gateway
      const { stdout: routeOutput } = await execAsync('route print 0.0.0.0');
      const lines = routeOutput.split('\n');
      let gateway = '';
      let iface = '';

      for (const line of lines) {
        if (line.includes('0.0.0.0') && !line.includes('On-link')) {
          const parts = line.trim().split(/\s+/);
          if (parts.length >= 3) {
            gateway = parts[2];
            break;
          }
        }
      }

      // Get Wi-Fi info
      try {
        const { stdout: wifiOutput } = await execAsync('netsh wlan show interfaces');
        const ssidMatch = wifiOutput.match(/\s+SSID\s+:\s+(.+)/);
        
        if (ssidMatch && ssidMatch[1]) {
          // It's Wi-Fi, use SSID as network name
          return {
            name: ssidMatch[1].trim(),
            isWifi: true,
            interface: 'Wi-Fi',
            gateway: gateway || 'unknown'
          };
        }
      } catch {
        // Not Wi-Fi or command failed
      }

      // Not Wi-Fi
      return {
        name: `Ethernet (${gateway || 'unknown'})`,
        isWifi: false,
        interface: 'Ethernet',
        gateway: gateway || 'unknown'
      };
    } catch (error) {
      console.error('Error detecting network on Windows:', error);
      return {
        name: 'Unknown Network',
        isWifi: false,
        interface: 'unknown',
        gateway: 'unknown'
      };
    }
  }
}
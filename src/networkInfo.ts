import { exec } from 'child_process';
import { promisify } from 'util';
import * as os from 'os';
import { logger } from './logger';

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

  async getCurrentNetwork(forceRefresh: boolean = false): Promise<NetworkInfo> {
    const now = Date.now();
    if (!forceRefresh && this.currentNetwork && (now - this.lastCheck) < this.CACHE_DURATION) {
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
      // Get default route - this is the authoritative source
      const { stdout: routeOutput } = await execAsync('route -n get default');
      const gatewayMatch = routeOutput.match(/gateway:\s+(\S+)/);
      const interfaceMatch = routeOutput.match(/interface:\s+(\S+)/);
      
      if (!gatewayMatch || !interfaceMatch) {
        throw new Error('Could not determine default route');
      }

      const gateway = gatewayMatch[1];
      const iface = interfaceMatch[1];
      
      logger.debug(`Detected default route: interface=${iface}, gateway=${gateway}`);

      // Check if this interface is a WiFi interface
      let isWifi = false;
      let ssid: string | null = null;
      
      // First, check if the interface is actually a WiFi interface
      // WiFi interfaces on macOS are typically en0, en1, etc.
      // We need to verify this is actually WiFi before trying to get SSID
      
      // Method 1: Check with networksetup to see if this interface is WiFi
      try {
        // Get network service order which includes device mapping
        const { stdout: orderOutput } = await execAsync('networksetup -listnetworkserviceorder');
        const lines = orderOutput.split('\n');
        
        let currentService = '';
        for (const line of lines) {
          // Parse service name
          const serviceMatch = line.match(/^\(\d+\)\s+(.+)$/);
          if (serviceMatch) {
            currentService = serviceMatch[1];
          }
          
          // Check if this line contains our interface
          const deviceMatch = line.match(/Device:\s+(\S+)/);
          if (deviceMatch && deviceMatch[1] === iface) {
            logger.debug(`Found service "${currentService}" for interface ${iface}`);
            
            // Check if this service is a WiFi service
            if (currentService.toLowerCase().includes('wi-fi') || currentService.toLowerCase().includes('wifi') || currentService.toLowerCase().includes('airport')) {
              isWifi = true;
              logger.debug(`Service "${currentService}" is a WiFi service`);
              
              // Now try to get the SSID for this WiFi service
              try {
                const { stdout: wifiOutput } = await execAsync(`networksetup -getairportnetwork "${currentService}" 2>/dev/null`);
                const wifiMatch = wifiOutput.match(/Current Wi-Fi Network:\s+(.+)/);
                if (wifiMatch && wifiMatch[1]) {
                  ssid = wifiMatch[1].trim();
                  logger.debug(`Got SSID: ${ssid}`);
                }
              } catch {
                // Continue to next method
              }
            }
            break;
          }
        }
      } catch {
        // If networksetup fails, continue to other methods
      }
      
      // Method 2: If we think it's WiFi but don't have SSID yet, try airport command on the specific interface
      if (isWifi && !ssid) {
        try {
          const { stdout: airportOutput } = await execAsync(`/System/Library/PrivateFrameworks/Apple80211.framework/Versions/Current/Resources/airport ${iface} -I 2>/dev/null`);
          const ssidMatch = airportOutput.match(/\s+SSID:\s+(.+)/);
          if (ssidMatch && ssidMatch[1]) {
            ssid = ssidMatch[1].trim();
          }
        } catch {
          // Ignore errors
        }
      }
      
      // Method 3: Check system_profiler as a fallback
      if (!ssid && (isWifi || iface.match(/^en\d+$/))) {
        try {
          const { stdout: profilerOutput } = await execAsync('system_profiler SPAirPortDataType 2>/dev/null');
          // Look for the section that contains our interface
          const lines = profilerOutput.split('\n');
          let inInterfaceSection = false;
          let foundOurInterface = false;
          
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            
            // Check if we're in an interface section that matches ours
            if (line.includes(`Interfaces:`) || line.match(/^\s+\w+:$/)) {
              inInterfaceSection = true;
            }
            
            if (inInterfaceSection && line.includes(`BSD Device Name: ${iface}`)) {
              foundOurInterface = true;
              isWifi = true;
            }
            
            if (foundOurInterface && line.includes('Current Network Information:')) {
              // The next non-empty line should be the SSID
              for (let j = i + 1; j < lines.length; j++) {
                const nextLine = lines[j].trim();
                if (nextLine && !nextLine.includes(':') || (nextLine.match(/^(.+):$/) && !nextLine.includes('Current Network Information'))) {
                  const ssidMatch = nextLine.match(/^(.+):$/);
                  if (ssidMatch && ssidMatch[1]) {
                    ssid = ssidMatch[1].trim();
                    break;
                  }
                }
              }
              break;
            }
          }
        } catch {
          // Ignore errors
        }
      }

      // Return appropriate network info based on what we found
      if (isWifi && ssid) {
        logger.debug(`Returning WiFi network: ${ssid} on ${iface}`);
        return {
          name: ssid,
          isWifi: true,
          interface: iface,
          gateway: gateway
        };
      } else if (isWifi) {
        // WiFi but no SSID detected
        logger.debug(`Returning WiFi without SSID on ${iface}`);
        return {
          name: `WiFi (${iface})`,
          isWifi: true,
          interface: iface,
          gateway: gateway
        };
      } else {
        // Not WiFi (Ethernet, VPN, etc.)
        logger.debug(`Returning non-WiFi network on ${iface}`);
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